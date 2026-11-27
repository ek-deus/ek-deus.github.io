---
title: 'Yandex Cloud с нуля: от одной ВМ до стенда с GitLab, Runner и Prometheus'
description: 'Два развёртывания в Yandex Cloud с Terraform и Ansible. Команды, реальные скриншоты, схемы Archify, DuckDNS, Let’s Encrypt, Nginx Proxy Manager, GitLab CI и мониторинг.'
youtubeId: '2lCV_q7pRDU'
pubDate: '2026-11-27'
tags: ['DevOps', 'Yandex Cloud', 'Terraform', 'Ansible', 'GitLab', 'Prometheus', 'Nginx Proxy Manager']
---

Я последовательно развернул два профиля учебного проекта **EK Deus · Облачная лаборатория**. На одной ВМ довёл демо до публичного HTTPS. Затем удалил её и поднял пять ВМ с одним внешним IPv4, GitLab, Runner, Grafana и Prometheus. В финале тестовый pipeline сохранил артефакт `smoke.txt`, а Prometheus видел **5/5 целей в состоянии UP**.

Ниже команды для повторения и кадры из реального прогона. Я начал запись с пустого каталога Compute Cloud. Сам каталог, приватный бакет Object Storage, локальные ключи и имена DuckDNS были подготовлены заранее. После мастер-класса демо-облако удалил. Адреса на кадрах относятся к записи, а в командах подставляется имя вашего стенда.

## Два профиля и граница между ними

| | `minimal` | `recommended` |
|---|---|---|
| Где начинается Terraform | `terraform/` | `terraform/recommended/` |
| Машины | Одна Ubuntu с демо и NPM | `edge`, `gitlab`, `runner`, `monitoring`, `app` |
| Вход из интернета | HTTPS на единственной ВМ, SSH с разрешённого IPv4 | HTTPS на `edge`, SSH на приватные ВМ через `edge` |
| Приложение | На той же ВМ | На `app` в приватной подсети |
| Что проверяем | DNS, сертификат, `/healthz`, локальную панель NPM | Публикацию сервисов, CI, метрики и разделение доступа |

Первый профиль удобен, когда нужно проверить весь путь от Terraform до браузера с минимумом ресурсов. Второй показывает, как вынести приложение и сервисы в отдельные ВМ и собрать внешние маршруты на одном входе. Дополнительные узлы приложения задаются через `extra_apps`. Базовый рекомендуемый профиль развёрнут в одной зоне и рассчитан на обучение. `edge` остаётся единой точкой входа.

<picture>
  <source media="(prefers-color-scheme: light)" srcset="/images/yandex-cloud-terraform-ansible-lab/yandex-public-npm.svg">
  <img src="/images/yandex-cloud-terraform-ansible-lab/yandex-public-npm-dark.svg" alt="Схема Archify: браузер обращается по HTTPS к NPM на edge, который направляет запросы к приложению, GitLab и мониторингу в приватной подсети">
</picture>

**Схемы Archify.** Одна ВМ [тёмная](/images/yandex-cloud-terraform-ansible-lab/yandex-one-vm-dark.svg) · [светлая](/images/yandex-cloud-terraform-ansible-lab/yandex-one-vm.svg) · Пять ВМ [тёмная](/images/yandex-cloud-terraform-ansible-lab/yandex-five-plus-vms-dark.svg) · [светлая](/images/yandex-cloud-terraform-ansible-lab/yandex-five-plus-vms.svg) · Публичный NPM [тёмная](/images/yandex-cloud-terraform-ansible-lab/yandex-public-npm-dark.svg) · [светлая](/images/yandex-cloud-terraform-ansible-lab/yandex-public-npm.svg)

DuckDNS указывает на внешний IPv4. NPM выбирает upstream по HTTP-имени, приложение получает запрос на приватном адресе. Четыре приватные ВМ выходят за пакетами и образами через NAT Gateway. SSH идёт через бастион с проверенными host keys. [Как Yandex Cloud настраивает NAT Gateway](https://yandex.cloud/ru/docs/vpc/operations/create-nat-gateway)

## Что подготовить до запуска

| Где | Что понадобится |
|---|---|
| Yandex Cloud | Облако и каталог с активным биллингом, доступ к Compute и VPC, возможность читать последовательный порт ВМ |
| Object Storage | Приватный бакет с версионированием и статическая S3-пара для отдельного сервисного аккаунта |
| DuckDNS | По одному зарегистрированному имени на профиль и токен к API. В `duckdns_label` указывается только часть до `.duckdns.org` |
| Управляющая машина | `yc`, Terraform `>= 1.10, < 2.0`, Python 3, Make, Ansible, OpenSSH, `dig`, `curl`, `lego`. Для базовой конфигурации GitLab и Grafana также подготовьте внутренний CA и `htpasswd` для публичных маршрутов |
| SSH | Отдельный ключ, загруженный в агент, и публичный IPv4 сети, из которой выполняется администрирование |

Для пяти ВМ проверьте свободные квоты под **14 vCPU, 24 ГиБ RAM, 180 ГиБ SSD**, пять ВМ, одну VPC, две подсети, один внешний IPv4 и NAT Gateway. Числа относятся к базовому рекомендуемому профилю в выбранной зоне. [Квоты Yandex Cloud](https://yandex.cloud/ru/docs/quota-manager/operations/read-quotas)

IAM-токен `YC_TOKEN` используется провайдером Terraform для Compute и VPC. Переменные `AWS_ACCESS_KEY_ID` и `AWS_SECRET_ACCESS_KEY` авторизуют backend на S3-совместимом endpoint Yandex Object Storage. У профилей отдельные ключи `lab/yandex-ddns/minimal/terraform.tfstate` и `lab/yandex-ddns/recommended/terraform.tfstate`. Шаблоны включают `use_lockfile = true`. При настройке прав проверьте чтение и запись state и возможность создать, прочитать и удалить соответствующий `.tflock`. [Аутентификация Terraform в Yandex Cloud](https://yandex.cloud/en/docs/terraform/authentication) · [Object Storage для state](https://yandex.cloud/en/docs/terraform/tutorials/terraform-state-storage) · [Terraform S3 backend](https://developer.hashicorp.com/terraform/language/backend/s3)

Все команды ниже запускаются из корня проекта `lab-yandex-ddns` в Bash. Для ручного прогона сначала подготовьте окружение. Полученные в панели ключи вводите вне записи, секрет считывается без отображения в терминале.

```bash
yc init
yc config get cloud-id
yc config get folder-id
yc compute image get-latest-from-family ubuntu-2404-lts-oslogin --folder-id standard-images
export YC_TOKEN="$(yc iam create-token)"

read -r -p 'S3 access key ID: ' AWS_ACCESS_KEY_ID
read -r -s -p 'S3 secret access key: ' AWS_SECRET_ACCESS_KEY
printf '\n'
export AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY

mkdir -p ~/.ssh
test -f ~/.ssh/yc-lab-ddns || ssh-keygen -t ed25519 -f ~/.ssh/yc-lab-ddns
test -n "${SSH_AUTH_SOCK:-}" || eval "$(ssh-agent -s)"
ssh-add ~/.ssh/yc-lab-ddns
```

Для каждого нового профиля скопируйте шаблоны локальной конфигурации. Используйте `ROOT=terraform` для одной ВМ и `ROOT=terraform/recommended` для пяти.

```bash
ROOT=terraform
cp -n "$ROOT/backend.hcl.example" "$ROOT/backend.hcl"
cp -n "$ROOT/terraform.tfvars.example" "$ROOT/terraform.tfvars"
```

В `backend.hcl` замените только имя бакета. В `terraform.tfvars` задайте ID облака, каталога и образа, свой `admin_cidr` с маской `/32` и свой `duckdns_label`. В шаблонах используется `~/.ssh/yc-lab-ddns.pub`. При другом пути задайте его параметром `ssh_public_key_path`. При первом запуске проверьте в `yc`, что активен именно каталог стенда.

```bash
ansible-vault create ansible/vault.yml
```

В Vault укажите `duckdns_token` и `acme_email`. Для пяти ВМ понадобятся `gitlab_tls_key` и `grafana_admin_password`. Файлы `ansible/pki/gitlab.crt` и `ansible/pki/ca.crt` содержат серверный сертификат и доверенный CA соответственно. В SAN сертификата нужно имя `gitlab.lab.internal`. Закрытый ключ в PEM сохраните многострочным значением Vault. Токен проектного Runner добавляется позже. Если Vault уже создан, используйте `ansible-vault edit ansible/vault.yml`. [TLS для GitLab Runner](https://docs.gitlab.com/runner/configuration/tls-self-signed/)

## 1 ВМ. От пустого каталога до HTTPS

![Пустой каталог Compute Cloud перед первым развёртыванием](/images/yandex-cloud-terraform-ansible-lab/01-empty-catalog.webp)

*Старт записи. В каталоге стенда нет виртуальных машин.*

### Создать ВМ и проверить SSH

```bash
make deps
make init PROFILE=minimal
make plan PROFILE=minimal
```

В записи `terraform plan` показал **4 ресурса к созданию** — сеть, подсеть, security group и ВМ. HTTPS-слушатель и правило для него добавляются после запуска машины. `make plan` сохраняет `lab.tfplan` внутри выбранного корня, а `make apply` применяет именно этот файл.

![Terraform plan минимального профиля с четырьмя ресурсами к созданию](/images/yandex-cloud-terraform-ansible-lab/02-minimal-plan.webp)

```bash
make apply PROFILE=minimal
make outputs PROFILE=minimal

ROOT=terraform
PUBLIC_IP="$(terraform -chdir="$ROOT" output -raw public_ipv4)"
INSTANCE_ID="$(terraform -chdir="$ROOT" output -raw instance_id)"

yc compute instance get-serial-port-output --id "$INSTANCE_ID"
ssh -o HostKeyAlias="$INSTANCE_ID" -o StrictHostKeyChecking=ask "ubuntu@$PUBLIC_IP" true
```

Перед подтверждением запроса OpenSSH сравните ED25519-отпечаток с выводом последовательного порта. `HostKeyAlias` привязывает доверенную запись к ID ВМ. Ansible достаёт ID и адрес из Terraform outputs через динамический inventory и использует ту же запись `known_hosts`. После пересоздания ВМ ID и ключ нужно проверить заново. [Подключение к ВМ и проверка ключа](https://yandex.cloud/en/docs/compute/operations/vm-connect/ssh)

### Привязать имя, выпустить сертификат и открыть демо

```bash
FQDN="$(terraform -chdir=terraform output -raw fqdn)"
make dns-sync PROFILE=minimal
dig +short "$FQDN" A

# Для нового имени начните с проверки ACME через staging.
make cert PROFILE=minimal ACME_ENV=staging
make cert PROFILE=minimal ACME_ENV=production

make public-deploy PROFILE=minimal
printf '%s\n' 'enable_public_https = true' > terraform/public-https.auto.tfvars
make plan PROFILE=minimal
```

Сверьте, что `dig` возвращает IPv4 из outputs. DuckDNS может принять обновление раньше, чем новый адрес появится у вашего рекурсивного резолвера. Для проверки `DNS-01` lego создаёт проверочную TXT-запись, а Let’s Encrypt читает её. В записи использовался уже действующий сертификат. [DuckDNS API](https://www.duckdns.org/spec.jsp) · [Типы проверок Let’s Encrypt](https://letsencrypt.org/docs/challenge-types/)

Сопоставьте план с ожидаемым изменением security group и примените его. Для публичных проверок используйте внешнюю сеть и обычную проверку TLS.

```bash
make apply PROFILE=minimal
curl -fsS -o /dev/null -w 'HTTP %{http_code}\n' "https://$FQDN/"
curl -fsS "https://$FQDN/healthz"
```

Главная страница вернула `HTTP 200`, а `/healthz` — `ok`. Обе проверки повторили с телефона через мобильную сеть. Панель NPM открывается локально после `make admin-show` на `http://127.0.0.1:8181/`. `make admin-hide` завершает локальный туннель, сохраняя доступность демо.

![Демостраница EK Deus на одной ВМ в браузере по HTTPS](/images/yandex-cloud-terraform-ansible-lab/03-minimal-demo.webp)

Для ускоренного старта проект также поддерживает `make quickstart WEB_PROXY=npm CERT=production`. Он читает `LAB_BUCKET`, `LAB_DUCKDNS_LABEL` и `LAB_ADMIN_IPV4`, показывает план, сверяет SSH-ключ по последовательному порту и выполняет настройку. Публичный HTTPS-слушатель и правило security group включаются отдельными шагами выше.

## Переход между прогонами

В записи я удалил минимальный стенд перед запуском рекомендованного. Для обоих профилей порядок одинаковый. Сохраните нужные данные, убедитесь, что выбран правильный state, и проверьте DNS-имя в outputs. Очистите DDNS, пока имя ещё есть в state. Затем выполните план удаления и примените его после ревью.

```bash
export YC_TOKEN="$(yc iam create-token)"
export PROFILE=minimal
ROOT=terraform

make outputs
make dns-clear
terraform -chdir="$ROOT" plan -destroy -lock-timeout=60s -out=lab-destroy.tfplan

# После проверки сохранённого плана удаления.
terraform -chdir="$ROOT" apply -lock-timeout=60s lab-destroy.tfplan
terraform -chdir="$ROOT" state list
yc compute instance list
```

`terraform state list` должен стать пустым для удалённого профиля. В отдельном демо-каталоге проверьте также диски, адреса, VPC и NAT, если профиль их создавал. Сами DuckDNS-имена можно удалить отдельно через панель сервиса. Для рекомендованного профиля используйте `PROFILE=recommended` и `ROOT=terraform/recommended`.

## 5 ВМ. Один вход и четыре приватных узла

### Запланировать топологию и проверить пять SSH-входов

В `terraform/recommended/terraform.tfvars` задайте `public_demo_enabled = true` и `public_stack_npm = true`. План должен показать входящий HTTPS на `edge` и правила для его приватных соединений с приложением на `8082`, GitLab на `8443`, Grafana на `3000` и Prometheus на `9090`. Остальные ВМ получают исходящий доступ через NAT. Runner использует приватный адрес GitLab.

```bash
make init PROFILE=recommended
make plan PROFILE=recommended
```

![Terraform plan рекомендуемого профиля на 39 ресурсов к созданию](/images/yandex-cloud-terraform-ansible-lab/04-recommended-plan.webp)

В записи базовая топология с публичным NPM дала **39 ресурсов**, включая пять ВМ. Диски и адреса проверяйте по своему плану и outputs. Когда включены дополнительные узлы или меняются флаги, счётчик ресурсов изменится.

```bash
make apply PROFILE=recommended
make outputs PROFILE=recommended
yc compute instance list
```

![Пять ВМ в статусе Running, публичный IPv4 есть у edge](/images/yandex-cloud-terraform-ansible-lab/06-five-running-vms.webp)

Возьмите `EDGE_ID` из `nodes.edge.id` и `PUBLIC_IP` из `public_ipv4`. Подтвердите ключ `edge` тем же способом, что и ключ одиночной ВМ. Затем для каждого приватного узла подставьте его `NODE_ID` и `NODE_IP` из `nodes` и сверьте результат на первом соединении.

```bash
yc compute instance get-serial-port-output --id "$NODE_ID"
ssh -o HostKeyAlias="$NODE_ID" -o StrictHostKeyChecking=ask \
  -o "ProxyCommand=ssh -o HostKeyAlias=$EDGE_ID -o StrictHostKeyChecking=yes -W %h:%p ubuntu@$PUBLIC_IP" \
  "ubuntu@$NODE_IP" true
```

### Настроить сервисы и опубликовать четыре имени

Выпустите сертификат для главного имени и wildcard для имён уровнем ниже. У DuckDNS они используют общий TXT, поэтому выполняйте запросы ACME последовательно. Отдельные записи в панели DuckDNS для `gitlab.`, `monitoring.` и `prometheus.` в этом варианте не требуются. Публичный TLS на NPM и внутренний сертификат GitLab обслуживают разные соединения. [DuckDNS TXT API](https://www.duckdns.org/spec.jsp) · [DNS-01](https://letsencrypt.org/docs/challenge-types/)

```bash
ROOT=terraform/recommended
FQDN="$(terraform -chdir="$ROOT" output -raw fqdn)"
make dns-sync PROFILE=recommended
dig +short "$FQDN" A

make cert PROFILE=recommended ACME_ENV=production
make cert PROFILE=recommended ACME_ENV=production ACME_HOST=wildcard
make deploy PROFILE=recommended WEB_PROXY=nginx
```

`make deploy` выполняет базовую настройку пяти ВМ. На узле приложения работает upstream для демо. Публикацию хостов на `edge` выполняет отдельный плейбук. Для защищённых маршрутов подготовьте bcrypt-файл, вводя пароль интерактивно. Опцию `-c` используйте при первом создании файла.

```bash
umask 077
mkdir -p .local
htpasswd -cB .local/stack.htpasswd viewer
export LAB_STACK_HTPASSWD="$PWD/.local/stack.htpasswd"
make public-deploy PROFILE=recommended WEB_PROXY=npm
```

![Ansible PLAY RECAP для пяти узлов с failed=0 и unreachable=0](/images/yandex-cloud-terraform-ansible-lab/05-ansible-recap.webp)

*По всем пяти ВМ базовый Ansible-деплой завершился с `failed=0` и `unreachable=0`.*

| Маршрут на вашем стенде | Как проверить |
|---|---|
| `https://<label>.duckdns.org/` | Публичная демостраница. Через мобильную сеть откройте также `/healthz` |
| `https://gitlab.<label>.duckdns.org/users/sign_in` | HTTP Basic на NPM, затем отдельный вход в GitLab |
| `https://monitoring.<label>.duckdns.org/login` | HTTP Basic на NPM, затем отдельный вход в Grafana |
| `https://prometheus.<label>.duckdns.org/targets` | HTTP Basic на NPM и список целей |
| `http://127.0.0.1:8181/` | Панель NPM через локальный SSH-туннель на `edge` |

```bash
curl -fsS "https://$FQDN/healthz"

for path in "gitlab.$FQDN/users/sign_in" \
            "monitoring.$FQDN/login" \
            "prometheus.$FQDN/targets"; do
  curl -sS -o /dev/null -w "%{http_code} $path\n" "https://$path"
done

ssh -N -o ExitOnForwardFailure=yes -o StrictHostKeyChecking=yes \
  -o HostKeyAlias="$EDGE_ID" -L 127.0.0.1:8181:127.0.0.1:8181 "ubuntu@$FQDN"
```

Ожидаемые ответы без авторизации — `ok` для `/healthz` и `401` для каждого защищённого маршрута. После HTTP Basic проверьте вход в GitLab и Grafana с отдельными учётными записями ограниченных ролей. Администрирование NPM выполняется через SSH-туннель.

![Начальная форма настройки администратора NPM, открытая через SSH-туннель](/images/yandex-cloud-terraform-ansible-lab/08-npm-login.webp)

### Что сломалось в прямом прогоне

`edge` получил таймаут при загрузке `jc21/nginx-proxy-manager:2.17.1` из Docker Hub. Базовая инфраструктура и сервисы к этому моменту уже работали. Тот же зафиксированный образ загрузился на `monitoring` через исходящий NAT. Я перенёс его на `edge` в приватной сети, сверил идентификатор образа после `docker image load` и повторил `make public-deploy PROFILE=recommended WEB_PROXY=npm`. Состояние Terraform и работающие ВМ сохранились.

Для диагностики проверяйте исходящий маршрут к реестру с узла, где происходит pull. Если переносите образ между хостами, сверьте платформу и идентификатор после загрузки. Для регулярного развёртывания зафиксируйте digest и используйте доверенное зеркало. [Экспорт Docker-образа](https://docs.docker.com/reference/cli/docker/image/save/) · [Импорт Docker-образа](https://docs.docker.com/reference/cli/docker/image/load/)

### Довести проверку до CI и метрик

Создайте приватный тестовый проект в GitLab, добавьте закреплённый за ним Runner с тегом `yc-lab-smoke` и сохраните его токен аутентификации в Vault как `gitlab_runner_token`. Запустите `make runner PROFILE=recommended`. Признак готовности — Runner в состоянии online в настройках проекта. Внутреннее соединение идёт по TLS к `gitlab.lab.internal:8443`, с доверием к CA стенда. [Docker executor GitLab Runner](https://docs.gitlab.com/runner/executors/docker/)

Добавьте в корень тестового проекта `.gitlab-ci.yml`.

```yaml
smoke:
  image: alpine:3.24
  tags: [yc-lab-smoke]
  timeout: 10m
  script:
    - test -f .gitlab-ci.yml
    - printf 'runner ok\n' | tee smoke.txt
  artifacts:
    paths:
      - smoke.txt
    expire_in: 1 day
```

Первая попытка настройки Runner прервалась на SSH-таймауте. После восстановления SSH я повторил `make runner PROFILE=recommended`. Успешный job подтвердил, что Runner забрал задание, клонировал проект, запустил контейнер и загрузил `smoke.txt` в GitLab. Это самостоятельная проверка CI. В Prometheus отдельно убедился, что в группе `node` отображаются `edge`, `app`, `gitlab`, `runner` и `monitoring`, и все пять целей в состоянии `UP`.

![Prometheus Targets с пятью активными целями edge, app, gitlab, runner и monitoring](/images/yandex-cloud-terraform-ansible-lab/07-prometheus-targets.webp)

## Зачем держать оба сценария

По итогам одноузлового прогона я получил полный внешний путь **DuckDNS → HTTPS → демо**, с проверкой на телефоне. Прогон на пяти ВМ добавил изолированные сервисы, доступ через один NPM, выполнение job на отдельном Runner и метрики с каждого узла. Между прогонами обе конфигурации можно удалять по отдельности благодаря разным Terraform state.

Учебный проект переносим на другие облака. При переносе заменяются Terraform-ресурсы сети, ВМ, security groups и NAT и адаптируется структура outputs для inventory. Ansible-роли и тесты можно использовать с тем же контрактом имён, адресов и портов. Например, в AWS это VPC с публичной и приватной подсетями, EC2, Internet Gateway и NAT Gateway, а NPM и Docker Compose продолжают работать поверх тех же Ubuntu-хостов.

После записи я очистил DNS и удалил учебные ресурсы, включая выделенное облако и бакет со state. Для повторения используйте свой каталог, бакет и имена. Проект называется `lab-yandex-ddns`. [Репозитории EK Deus на GitHub](https://github.com/ek-deus?tab=repositories)
