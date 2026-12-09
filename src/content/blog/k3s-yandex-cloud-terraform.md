---
title: 'K3s в Yandex Cloud через Terraform и Ansible'
description: 'Разворачиваем K3s на Ubuntu 24.04 в Yandex Cloud, затем добавляем приватный worker через Terraform-модуль. Object Storage для state, SSH ProxyJump, проверка ClusterIP и очистка стенда.'
youtubeId: 'hxWhbI6FQ1g'
pubDate: '2026-12-05'
tags: ['K3s', 'Kubernetes', 'Yandex Cloud', 'Terraform', 'Ansible', 'DevOps']
---

Сначала поднимем одну ВМ с K3s server и SQLite. После проверки добавим `worker-1` с помощью того же Terraform-модуля. У worker будет только приватный IP, а Kubernetes API останется внутри VPC. В конце разместим HTTP-сервер и клиент на разных нодах и проверим запрос через ClusterIP Service.

Здесь важны три отдельные проверки. План Terraform должен показать создание ровно одной ВМ при добавлении worker. Kubernetes должен перевести обе ноды в `Ready`. Запрос через Service должен дойти с одной ноды на другую. У каждой проверки своя команда и свой результат.

В статье использую кадры подготовки проекта в cmux и редакторе fresh. На записи прошли `terraform validate` и три теста с mock-провайдером. Скриншоты показывают код и эти локальные проверки. Результаты команд для облачного запуска приведены как ожидаемые. [Скачать исходники стенда](/downloads/k3s-yandex-cloud-terraform.zip)

## Архитектура стенда

<picture>
  <source media="(prefers-color-scheme: light)" srcset="/images/k3s-yandex-cloud-terraform/k3s-topology.svg">
  <img src="/images/k3s-yandex-cloud-terraform/k3s-topology-dark.svg" alt="K3s в Yandex Cloud. Оператор подключается по SSH к server, SSH до worker идёт через ProxyJump. Worker обращается к API server по TCP 6443 и выходит через NAT Gateway. Terraform хранит state в Object Storage.">
</picture>

*Схема сети в Archify. Доступ оператора, соединение worker с API и хранение Terraform state идут разными маршрутами.*

Обе ВМ находятся в одной сети, одной подсети `10.60.64.0/24` и по умолчанию в зоне `ru-central1-a`. У server включён публичный NAT. Из интернета группа безопасности допускает только SSH с IPv4 оператора с маской `/32`. На worker заходим через `ProxyJump`. Для скачивания пакетов и образов worker использует маршрут по умолчанию через управляемый NAT Gateway. ВМ server выходит через собственный публичный NAT. [Как работает NAT Gateway в Yandex Cloud](https://yandex.cloud/ru/docs/vpc/concepts/gateways)

| Откуда и куда | Протокол | Зачем |
| --- | --- | --- |
| Оператор → server | TCP 22 с одного `/32` | SSH и запуск `kubectl` на server |
| Server → worker | TCP 22 | Конфигурация worker по SSH через server |
| Ноды → server | TCP 6443 | Kubernetes API и K3s supervisor |
| Между нодами | UDP 8472 | Flannel VXLAN |
| Между нодами | TCP 10250 | Kubelet и метрики |

`TCP 6443` разрешён группе нод, правила VXLAN и kubelet ссылаются на ту же группу. Опасно открывать VXLAN наружу. Внутренние диапазоны K3s `10.42.0.0/16` для Pod и `10.43.0.0/16` для Service отделены от подсети VPC. Traefik и ServiceLB отключены, поэтому демонстрация использует только внутренний Service. [Сетевые требования K3s](https://docs.k3s.io/installation/requirements#networking) · [Параметры сети K3s](https://docs.k3s.io/networking/basic-network-options)

В этой схеме одна точка отказа control plane и SQLite. Worker добавляет ресурсы для workload и помогает проверить распределение Pod между ВМ. Если нужен отдельный SSH-вход, можно вынести его на bastion и убрать публичный адрес с server. Цена такой изоляции для стенда — дополнительная ВМ. Для HA отдельно проектируют несколько server-нод, отказоустойчивый datastore и стабильную точку входа в Kubernetes API. [Архитектура K3s](https://docs.k3s.io/architecture)

## Как устроен Terraform-модуль

Terraform управляет сетью, security groups и ВМ. Cloud-init создаёт пользователя `k3sops` с вашим публичным SSH-ключом. Ansible устанавливает и проверяет K3s после применения инфраструктуры.

В `modules/compute-node` находится одна реализация ВМ. В обоих вызовах используются Ubuntu 24.04 LTS, 2 vCPU, 4 ГБ памяти и SSD 30 ГБ. Корневой модуль задаёт роль, security groups и наличие публичного NAT.

![В cmux открыт main.tf в редакторе fresh. Видны два вызова модуля compute-node и for_each для worker.](/images/k3s-yandex-cloud-terraform/01-terraform-modules.webp)

*Одна реализация ВМ, два способа её подключить в корневой конфигурации.*

```hcl
module "server" {
  source = "./modules/compute-node"

  name               = "${var.name}-server"
  zone               = var.zone
  image_id           = var.image_id
  subnet_id          = yandex_vpc_subnet.cluster.id
  security_group_ids = [yandex_vpc_security_group.nodes.id, yandex_vpc_security_group.server.id]
  ssh_public_key     = var.ssh_public_key
  public_nat         = true
}

module "worker" {
  source   = "./modules/compute-node"
  for_each = var.workers

  name               = "${var.name}-${each.key}"
  zone               = var.zone
  image_id           = var.image_id
  subnet_id          = yandex_vpc_subnet.cluster.id
  security_group_ids = [yandex_vpc_security_group.nodes.id, yandex_vpc_security_group.worker.id]
  ssh_public_key     = var.ssh_public_key
}
```

На первом этапе множество `workers` пустое. На втором появляется ключ `worker-1`. Этот ключ входит в адрес ресурса Terraform, поэтому добавление другого имени не сдвинет адрес уже существующего worker. Переименование ключа в работающем окружении требует отдельного решения по миграции адреса ресурса. [Ключи `for_each` в Terraform](https://developer.hashicorp.com/terraform/language/meta-arguments/for_each)

Версия провайдера Yandex зафиксирована как `0.244.0`. Файл `.terraform.lock.hcl` содержит контрольные суммы для macOS ARM64 и Linux AMD64. ВМ используют конкретный `image_id`. Если каждый план заново выбирает последний образ семейства, появление нового образа может внести замену ВМ в план, который был задуман только для добавления worker.

## Подготовить каталог, образ и SSH

Понадобятся Terraform от 1.11, Yandex Cloud CLI, Ansible, Python 3, OpenSSH и `jq`. Для вспомогательной команды создания и удаления временного backend также нужен AWS CLI. Проверьте активный биллинг и доступ к Compute Cloud и VPC, в том числе к NAT Gateway. На две ВМ нужно суммарно 4 vCPU, 8 ГБ памяти и 60 ГБ SSD. Публичный IPv4 требуется одной ВМ. [Квоты Yandex Cloud](https://yandex.cloud/ru/docs/quota-manager/operations/read-quotas) · [Права для работы с NAT Gateway](https://yandex.cloud/ru/docs/vpc/operations/create-nat-gateway)

Распакуйте архив и выполняйте команды из каталога `k3s`. Уточните каталог активного профиля и получите ID готового образа.

```bash
yc config get folder-id

yc --folder-id standard-images compute image get-latest-from-family ubuntu-2404-lts \
  --format json | jq -er '.id'
```

Для отдельного SSH-ключа создайте закрытый локальный каталог. Если у ключа есть парольная фраза, загрузите ключ в `ssh-agent` перед запуском Ansible.

```bash
mkdir -m 700 -p .local
ssh-keygen -t ed25519 -a 64 -f .local/id_ed25519 -C k3s-yc-demo
cp terraform.tfvars.example terraform.tfvars
```

В `terraform.tfvars` задайте `folder_id`, `image_id`, содержимое `.local/id_ed25519.pub` и текущий внешний IPv4 машины оператора с маской `/32`. Если действующий SSH-ключ хранится в другом месте, задайте `K3S_SSH_KEY` и подставьте соответствующий публичный ключ. При смене публичного IP обновите правило через Terraform до следующей попытки подключения.

При первом SSH-подключении сценарий принимает новый host key и сохраняет его в `.local/known_hosts` с привязкой к ID ВМ. Последующее изменение ключа для того же ID вызовет ошибку. Для окружения с проверенной цепочкой доверия заранее разложите host keys или используйте SSH CA.

## Хранить Terraform state в Object Storage

State хранится в приватном бакете с версионированием. Terraform блокирует запись через `use_lockfile = true`. Версии самого state нужны для восстановления, а объект с суффиксом `.tflock` координирует конкурирующие Terraform-процессы. Yandex Object Storage поддерживает условный `PutObject` с `If-None-Match: *`. [Документация Terraform S3 backend](https://developer.hashicorp.com/terraform/language/backend/s3) · [Условные операции Object Storage](https://yandex.cloud/en/docs/storage/concepts/object#conditional-writes)

![Настройка Terraform S3 backend в fresh. Указаны endpoint Yandex Object Storage, ru-central1 и use_lockfile.](/images/k3s-yandex-cloud-terraform/02-s3-backend.webp)

*Провайдер Compute и VPC использует IAM-токен, S3 backend использует отдельные учётные данные.*

Если есть выделенный приватный бакет, скопируйте пример и задайте `bucket` и уникальный `key`. Настройте отдельный AWS-профиль или передайте credentials через безопасный механизм окружения. Для работы Terraform нужны права на чтение и запись state и чтение, создание и удаление его lockfile. При наличии `YC_TOKEN` обёртка использует его, в обычном интерактивном запуске получает токен через `yc`.

```bash
cp backend.hcl.example backend.hcl.local
# Задайте bucket и key в backend.hcl.local, настройте S3 credentials.
bin/tf init -backend-config=backend.hcl.local
bin/tf validate
```

Для собственного временного бакета проект содержит `bin/demo-backend create <folder-id>`. Он создаёт бакет с версионированием, отдельный сервисный аккаунт, ограниченную bucket policy и S3-ключ. После этого выполните те же `init` и `validate`. Файл с временным ключом остаётся в закрытом каталоге `.local`. Удаляйте этот backend после уничтожения инфраструктуры.

## Этап 1. Установить K3s server

В новом каталоге до первого плана оставьте `workers` пустым. Файл `workers.auto.tfvars` появится на следующем этапе.

```bash
bin/tf plan -lock-timeout=2m -out=.local/server.tfplan
bin/tf apply .local/server.tfplan
bin/k3s configure
bin/k3s ctl get nodes -o wide
```

Terraform выводит сведения о ВМ, а генератор инвентаря сохраняет SSH-конфигурацию в `.local/ssh_config`. Ansible ждёт SSH и завершения cloud-init, скачивает установщик выбранного релиза, сверяет SHA-256 и устанавливает K3s `v1.36.7+k3s1`. Параметры server лежат в стандартном `/etc/rancher/k3s/config.yaml`, права на административный kubeconfig — `0600`. При стандартных настройках одного server K3s использует SQLite. [Релиз K3s](https://github.com/k3s-io/k3s/releases/tag/v1.36.7%2Bk3s1) · [Datastore K3s](https://docs.k3s.io/datastore)

![Playbook в fresh. Видны конфигурация K3s server, node-ip, отдельный agent-token-file и шифрование Secrets.](/images/k3s-yandex-cloud-terraform/03-k3s-server-config.webp)

*Настройки K3s задаёт Ansible. В Terraform state остаются сведения об инфраструктуре.*

Ожидаемый результат `get nodes` — одна нода `k3s-demo-server` со статусом `Ready`. Команда `bin/k3s ctl` подключается по SSH и выполняет `sudo -n k3s kubectl` на server. Административный kubeconfig остаётся на ВМ.

## Этап 2. Добавить один приватный worker

Изменение инфраструктуры — одно дополнительное имя в `workers.auto.tfvars`.

```hcl
workers = ["worker-1"]
```

![В fresh открыт workers.auto.tfvars.example с единственным worker-1.](/images/k3s-yandex-cloud-terraform/04-worker-tfvars.webp)

*Из примера создаём активный файл переменных. Прежнее состояние server остаётся в том же backend.*

```bash
cp workers.auto.tfvars.example workers.auto.tfvars

bin/tf plan -lock-timeout=2m -out=.local/worker.tfplan
bin/tf show -json .local/worker.tfplan | jq -r '
  .resource_changes[]
  | select(.change.actions != ["no-op"])
  | [.address, (.change.actions | join(","))]
  | @tsv'
```

Для второго этапа ожидается одно действие `create` по адресу `module.worker["worker-1"].yandex_compute_instance.node`. Если план показывает замену server, загрузочного диска или изменение сети, проверьте `image_id`, версию провайдера и изменения входных параметров до применения.

```bash
bin/tf apply .local/worker.tfplan
bin/k3s configure
bin/k3s ctl get nodes -o wide
```

Ansible подключается к worker по приватному адресу через SSH server. Для join используется отдельный **agent token**. Server генерирует credential на своей стороне, K3s добавляет к нему хэш CA, а Ansible передаёт готовый secure token агенту в файл с правами `0600`. Задачи передачи запускаются с `no_log`. Токен server даёт более широкие права, в этом сценарии он остаётся на server. Агент обращается к приватному адресу server на `6443`. [Форматы и назначения токенов K3s](https://docs.k3s.io/cli/token)

![Ansible-конфигурация K3s agent в fresh. Видны приватный endpoint server и путь к файлу join-token.](/images/k3s-yandex-cloud-terraform/05-k3s-agent-config.webp)

*Параметр `server` содержит внутренний адрес. В кадре виден только путь к файлу токена.*

Ожидаем две ноды `Ready`. У worker в колонке `ROLES` может быть `<none>`. Для тестового размещения в конфигурации задана метка `workload.k3s-demo/role=worker`, а для server используется соответствующая метка со значением `server`.

## Проверить запрос между нодами

Запустите smoke-тест после того, как обе ноды перешли в `Ready`.

```bash
bin/smoke
```

Внутри скрипта три проверки.

1. Дождаться rollout HTTP Deployment на worker и готовности клиентского Pod на server.
2. Показать `get pods -o wide` и убедиться, что в колонке `NODE` указаны разные ВМ.
3. Из клиентского Pod отправить HTTP-запрос на `http://web:8080` и сравнить ответ с `ok from worker`.

![Скрипт smoke-теста открыт в fresh. Видны ожидание готовности, вывод размещения Pod и HTTP-запрос на web:8080.](/images/k3s-yandex-cloud-terraform/06-smoke-test.webp)

*Проверка использует DNS-имя внутреннего Service и сравнивает тело HTTP-ответа.*

Если проверка прошла, один запрос подтвердил резолвинг имени Service, доставку на его endpoint и прохождение трафика между нодами. Отдельно проверяйте восстановление данных и поведение при отказе server. [Kubernetes Service](https://kubernetes.io/docs/concepts/services-networking/service/) · [DNS для Service и Pod](https://kubernetes.io/docs/concepts/services-networking/dns-pod-service/)

### Если worker или приложение не готовы

| Симптом | Что проверить |
| --- | --- |
| SSH не проходит до server | Совпадает ли публичный IPv4 оператора с `ssh_source_cidr`. Назначен ли публичный адрес server |
| SSH до server работает, до worker — нет | Есть ли у worker приватный адрес в `.local/ssh_config`, указан ли `ProxyJump` и разрешён ли порт 22 от группы server |
| Worker отсутствует в `get nodes` | `journalctl -u k3s-agent`, доступность приватного API по TCP 6443 и регистрация с правильным agent token |
| Pod в `Pending` | `describe pod`, соответствие `nodeSelector`, ресурсы и taints |
| Service не отдаёт ответ | `EndpointSlice`, readiness HTTP Pod, CoreDNS и доступность UDP 8472 между нодами |

```bash
bin/k3s ctl get nodes -o wide
bin/k3s ctl -n k3s-smoke get pods -o wide
bin/k3s ctl -n k3s-smoke get endpointslice
bin/k3s ctl -n kube-system get pods
ssh -F .local/ssh_config k3s-demo-worker-1 'sudo journalctl -u k3s-agent -n 100 --no-pager'
```

Если заменяете ВМ под тем же именем, старый объект Node может удерживать регистрационный пароль K3s. Перед плановой заменой выполните drain и удалите старый объект Node после остановки прежнего агента. [Как K3s регистрирует агент](https://docs.k3s.io/architecture#how-agent-node-registration-works)

## Проверить повторный план и удалить стенд

Сначала проверьте, сходится ли Terraform с текущей инфраструктурой.

```bash
bin/tf plan -lock-timeout=2m -detailed-exitcode
```

Код `0` означает отсутствие изменений. Код `2` означает, что план содержит изменения. Код `1` указывает на ошибку. Это проверка инфраструктуры, а состояние Kubernetes проверяется командами из предыдущего раздела.

![Терминал cmux после реального локального запуска terraform validate и terraform test. Все три теста прошли.](/images/k3s-yandex-cloud-terraform/07-terraform-local-tests.webp)

*На кадре локальные проверки с mock-провайдером. Так проверяются форма конфигурации, ключ worker и защита от пересечения подсетей.*

Для временного стенда сохраните и проверьте destroy plan. Удаление ВМ уничтожает их загрузочные диски и локальные данные. Если хотите восстановить тренировочный кластер, заранее сохраните SQLite, исходный server token и данные приложений. [Резервное копирование и восстановление K3s](https://docs.k3s.io/datastore/backup-restore)

```bash
bin/tf plan -destroy -lock-timeout=2m -out=.local/destroy.tfplan
bin/tf show .local/destroy.tfplan
bin/tf apply .local/destroy.tfplan
bin/tf state list
```

Команда `state list` должна вернуть пустой список. Для выделенного backend, созданного скриптом проекта, после завершения всех Terraform-процессов выполните `bin/demo-backend delete`. Он удалит версии state и lockfile, бакет и его сервисный аккаунт. Общий бакет команды или организации остаётся под управлением владельца этого backend.

Критерий завершения стенда простой. После первого плана есть одна server-нода. После второго плана добавляется одна ВМ, обе ноды становятся `Ready`, а клиент на server получает `ok from worker` через внутренний Service.
