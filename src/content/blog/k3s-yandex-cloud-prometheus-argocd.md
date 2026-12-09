---
title: 'K3s в Yandex Cloud с Prometheus, Grafana и Argo CD'
description: 'Разворачиваем K3s через Terraform и Ansible, устанавливаем kube-prometheus-stack и Argo CD через Helm, проверяем внешний HTTPS и метрики, затем удаляем стенд.'
youtubeId: '0wfBLF3oQ2M'
pubDate: '2026-12-06'
tags: ['K3s', 'Kubernetes', 'Yandex Cloud', 'Terraform', 'Ansible', 'Helm', 'Prometheus', 'Grafana', 'Argo CD']
---

На одной ВМ в Yandex Cloud я развернул K3s, установил `kube-prometheus-stack` и Argo CD, проверил HTTPS через внешний IP и собрал метрики Argo CD в Prometheus. Ниже — команды в порядке выполнения, кадры из cmux и экраны входа в Grafana и Argo CD. В финале Terraform удалил восемь ресурсов, после чего я отдельно проверил диск, Object Storage и сервисный аккаунт через API облака.

## Записи демонстрации

- K3s, Prometheus и Grafana · 5:33
- Argo CD, вход и удаление стенда · 3:26
- [Исходники стенда · Terraform, Ansible, Helm values и манифесты](/downloads/k3s-yandex-cloud-prometheus-argocd/k3s-stack-source.zip)

## Схема стенда и доступ

| Компонент | Параметры демонстрации |
| --- | --- |
| ВМ | Ubuntu 24.04 LTS, 2 vCPU, 8 ГиБ RAM, HDD 30 ГиБ, `ru-central1-d` |
| K3s | `v1.36.7+k3s1`, одна server-нода с SQLite, Traefik и ServiceLB отключены |
| Terraform | Terraform 1.11+, провайдер Yandex `0.244.0`, S3 с версионированием и `use_lockfile` |
| Мониторинг | Helm chart `kube-prometheus-stack` `94.5.0`, Prometheus Operator `v0.95.2` |
| Argo CD | Helm chart `10.20.4`, приложение `v3.6.4`, конфигурация без HA |

| Маршрут | Назначение |
| --- | --- |
| Mac → ВМ `22/TCP` | SSH по ключу. Kubernetes API доступен на Mac через туннель `127.0.0.1:16443` |
| Mac → внешний IP `30443/TCP` | NodePort → NGINX с mTLS → Prometheus ClusterIP |
| Mac → внешний IP `30444/TCP` | NodePort → Argo CD с собственным TLS-сертификатом и экраном входа |
| Mac → `127.0.0.1:13000` | `kubectl port-forward` до Grafana |

<figure class="archify-diagram">
  <img src="/images/k3s-yandex-cloud-prometheus-argocd/k3s-monitoring-access-archify.svg" alt="Маршруты доступа к K3s, мониторингу и Argo CD" width="995" height="488" loading="lazy" decoding="async">
  <figcaption>Та же схема в Archify · <a href="/images/k3s-yandex-cloud-prometheus-argocd/k3s-monitoring-access-archify.svg">открыть SVG</a></figcaption>
</figure>

Для короткой демонстрации достаточно одного внешнего IP и двух TLS NodePort. В постоянном окружении балансировщик с DNS и управляемым TLS упрощает обновление сертификатов и централизует правила доступа. Здесь одна ВМ держит control plane и локальные данные. Настройки не предусматривают HA.

Режим `demo_public_access` разрешает подключения к двум TLS NodePort с любых исходных IPv4. Для SSH в командах ниже задаём отдельный `/32`. Доступ к `6443/TCP` остаётся внутри сети кластера, удалённый администратор подключается через SSH. [Доступ к кластеру K3s](https://docs.k3s.io/cluster-access)

## 1. Подготовить Object Storage для Terraform

Распакуйте архив в отдельную папку и выполняйте команды из её корня в одной Bash-сессии. Нужны `terraform`, `yc`, `aws`, `jq`, `python3`, `ansible-playbook`, `kubectl`, Helm 4 и OpenSSL 3. Для записи я использовал cmux, Fresh и OBS. Node.js нужен для браузерного relay в шаге 7.

Выберите каталог Yandex Cloud с правами на Compute, VPC и выделенный Object Storage. Сначала проверим CLI и создадим приватный бакет с версионированием.

```bash
umask 077
set -o pipefail
mkdir -p .local

export FOLDER_ID='<id-каталога>'
export STACK_NAME='k3s-demo-stack'
export BUCKET="k3s-demo-$(openssl rand -hex 5)-state"
export STATE_KEY='lab/terraform.tfstate'
export AWS_SHARED_CREDENTIALS_FILE="$PWD/.local/stack-aws-credentials"
export AWS_PROFILE=k3s-stack

yc iam create-token >/dev/null
yc --folder-id "$FOLDER_ID" storage bucket create \
  --name "$BUCKET" --default-storage-class standard --max-size 10485760
yc --folder-id "$FOLDER_ID" storage bucket update "$BUCKET" \
  --versioning versioning-enabled
```

Затем выпускаем временный S3-ключ текущего пользователя. Политика сессии ограничивает доступ выделенным бакетом и двумя объектами, state и `.tflock`. `Principal: "*"` относится к запросам с этим ключом. Параметры публичного доступа бакета управляются отдельно. В использованной версии YC CLI `--policy` принимает компактный JSON. [Временные ключи Yandex Cloud](https://yandex.cloud/en/docs/iam/operations/authentication/manage-ephemeral-keys) · [Terraform S3 backend](https://developer.hashicorp.com/terraform/language/backend/s3)

```bash
jq -n --arg arn "arn:aws:s3:::$BUCKET" --arg key "$STATE_KEY" '
  {Version:"2012-10-17", Statement:[
    {Effect:"Allow", Principal:"*",
     Action:["s3:ListBucket","s3:ListBucketVersions","s3:GetBucketLocation"],
     Resource:[$arn]},
    {Effect:"Allow", Principal:"*",
     Action:["s3:GetObject","s3:PutObject","s3:DeleteObject","s3:DeleteObjectVersion"],
     Resource:[($arn+"/"+$key),($arn+"/"+$key+".tflock")]}
  ]}
' > .local/stack-session-policy.json

yc --folder-id "$FOLDER_ID" iam access-key issue-ephemeral \
  --session-name k3s-stack-recording \
  --policy "$(jq -c . .local/stack-session-policy.json)" --duration 2h \
  --aws-profile "$AWS_PROFILE" --aws-credentials-file "$AWS_SHARED_CREDENTIALS_FILE"

printf 'bucket = "%s"\nkey = "%s"\n' "$BUCKET" "$STATE_KEY" > backend.hcl.local
bin/tf init -reconfigure -backend-config=backend.hcl.local
bin/tf validate
```

## 2. Развернуть K3s и получить доступ к API

Укажите свой внешний IPv4 с маской `/32`. Подготовьте отдельный SSH-ключ и добавьте его в агент, чтобы Ansible мог подключаться в `BatchMode`. Для Ubuntu фиксируем идентификатор образа в параметрах этого запуска.

```bash
export SSH_SOURCE_CIDR='<ваш-внешний-IPv4>/32'
ssh-keygen -t ed25519 -a 64 -f .local/id_ed25519 -C k3s-stack-demo
ssh-add .local/id_ed25519

IMAGE_ID="$(yc --folder-id standard-images compute image get-latest-from-family \
  ubuntu-2404-lts --format json | jq -er .id)"

jq -n --arg folder "$FOLDER_ID" --arg image "$IMAGE_ID" \
  --arg name "$STACK_NAME" --arg ssh_cidr "$SSH_SOURCE_CIDR" \
  --arg public "$(cat .local/id_ed25519.pub)" '
  {folder_id:$folder, image_id:$image, name:$name, ssh_source_cidr:$ssh_cidr,
   ssh_public_key:$public, demo_public_access:true, server_memory_gb:8,
   server_disk_type:"network-hdd", zone:"ru-central1-d"}
' > .local/stack.tfvars.json

bin/tf plan -input=false -lock-timeout=2m \
  -var-file=.local/stack.tfvars.json -out=.local/stack.tfplan
bin/tf show -no-color .local/stack.tfplan
bin/tf apply -input=false .local/stack.tfplan

bin/k3s configure
bin/k3s ctl get nodes -o wide
```

В записи первые попытки создать диск на 30 ГиБ в `ru-central1-a` вернули `ResourceExhausted`. Фактические лимиты в моём облаке составляли 10 ГиБ SSD и 20 ГиБ HDD. В `ru-central1-d` было доступно 40 ГиБ HDD. Terraform повторно использовал созданную сеть, заменил пустую подсеть и поднял ВМ в новой зоне. Перед повторным `apply` после ошибки нужен новый план с учётом уже записанного state.

```bash
yc quota-manager quota-limit list --service compute \
  --resource-type resource-manager.cloud --resource-id '<id-облака>' --format json \
  | jq -r '(.quota_limits // .)[] | select(.quota_id | test("(hdd|ssd)Disks")) |
    [.quota_id, .limit, .usage] | @tsv'
```

Ansible дождался SSH и cloud-init, установил зафиксированную версию K3s и завершился с `failed=0`. Нода перешла в `Ready`.

<figure>
  <img src="/images/k3s-yandex-cloud-prometheus-argocd/prometheus-01-k3s-ready.webp" alt="Вывод Ansible без ошибок и K3s server Ready в cmux" width="1920" height="1080" loading="lazy" decoding="async">
  <figcaption>Ansible завершился, одна нода доступна для Helm и kubectl.</figcaption>
</figure>

Открываем SSH-туннель и сохраняем kubeconfig в `.local`. Это административный kubeconfig, поэтому он остаётся в закрытой папке и не выводится в терминал. [Права K3s kubeconfig](https://docs.k3s.io/cluster-access)

```bash
SERVER="$(jq -er '.all.children.server.hosts | keys | first' .local/inventory.json)"
PUBLIC_IP="$(bin/tf output -json server | jq -er .public_ip)"

ssh -F .local/ssh_config -M -S .local/stack-ssh.sock -fN \
  -o ExitOnForwardFailure=yes -L 127.0.0.1:16443:127.0.0.1:6443 "$SERVER"
ssh -F .local/ssh_config "$SERVER" sudo -n cat /etc/rancher/k3s/k3s.yaml \
  | sed 's|https://127.0.0.1:6443|https://127.0.0.1:16443|' > .local/stack-kubeconfig
chmod 600 .local/stack-kubeconfig
export KUBECONFIG="$PWD/.local/stack-kubeconfig"
kubectl get --raw /readyz
```

## 3. Установить kube-prometheus-stack

В `prometheus/values.yaml` я выключил scrape для etcd, потому что выбран SQLite, и для встроенных компонентов с loopback-эндпоинтами. Для TSDB задан PVC на 5 ГиБ с `local-path` и retention `24h`. Том находится на ВМ стенда. Grafana, Alertmanager, exporters и kube-state-metrics остаются внутри кластера.

```bash
fresh --safe --simple --no-upgrade-check prometheus/values.yaml
```

<figure>
  <img src="/images/k3s-yandex-cloud-prometheus-argocd/prometheus-02-helm-values.webp" alt="values.yaml Prometheus в редакторе Fresh внутри cmux" width="1920" height="1080" loading="lazy" decoding="async">
  <figcaption>В Fresh видны отключённые scrape-цели, настройки TSDB и запрос на 5 ГиБ.</figcaption>
</figure>

```bash
helm upgrade --install monitoring \
  oci://ghcr.io/prometheus-community/charts/kube-prometheus-stack \
  --version 94.5.0 --namespace monitoring --create-namespace \
  -f prometheus/values.yaml --wait --timeout 12m

kubectl -n monitoring wait --for=create statefulset/prometheus-kps-prometheus --timeout=2m
kubectl -n monitoring rollout status statefulset/prometheus-kps-prometheus --timeout=5m
kubectl -n monitoring get pods,pvc
```

Prometheus Operator создаёт StatefulSet из объекта `Prometheus`, поэтому его готовность проверяем отдельно от Helm. В живом запуске Pod перешли в `Running`, а PVC — в `Bound`. Для будущего обновления релиза проверьте инструкции по CRD. [Документация chart](https://github.com/prometheus-community/helm-charts/blob/main/charts/kube-prometheus-stack/README.md) · [Порядок обновлений](https://github.com/prometheus-community/helm-charts/blob/main/charts/kube-prometheus-stack/UPGRADE.md)

<figure>
  <img src="/images/k3s-yandex-cloud-prometheus-argocd/prometheus-03-prometheus-pods-pvc.webp" alt="Компоненты мониторинга запущены, PVC Prometheus на local-path в статусе Bound" width="1920" height="1080" loading="lazy" decoding="async">
  <figcaption>Готовность Pod и связанный PVC подтверждают работу стека на этой ноде.</figcaption>
</figure>

## 4. Проверить Prometheus через внешний HTTPS

Скрипт из архива выпускает два серверных сертификата с IP SAN и отдельный клиентский сертификат оператора. NGINX требует клиентский сертификат на NodePort `30443`. Внутри кластера Grafana по-прежнему использует ClusterIP Prometheus.

```bash
bash prometheus/create-certificates.sh "$PUBLIC_IP"
TLS_DIR=.local/stack-tls

kubectl -n monitoring create secret tls prometheus-public-tls \
  --cert="$TLS_DIR/prometheus.crt" --key="$TLS_DIR/prometheus.key"
kubectl -n monitoring create secret generic prometheus-client-ca \
  --from-file=ca.crt="$TLS_DIR/ca.crt"
kubectl apply -f prometheus/public-https.yaml
kubectl -n monitoring rollout status deployment/prometheus-public --timeout=4m
kubectl -n monitoring get svc prometheus-public

PROM_URL="https://$PUBLIC_IP:30443"
curl --noproxy '*' -fsS --cacert "$TLS_DIR/ca.crt" \
  --cert "$TLS_DIR/operator.crt" --key "$TLS_DIR/operator.key" "$PROM_URL/-/ready"
curl --noproxy '*' -fsSG --cacert "$TLS_DIR/ca.crt" \
  --cert "$TLS_DIR/operator.crt" --key "$TLS_DIR/operator.key" \
  --data-urlencode 'query=count by (job) (up == 1)' "$PROM_URL/api/v1/query" \
  | jq -r '.data.result[] | [.metric.job,.value[1]] | @tsv'
curl --noproxy '*' -sS --cacert "$TLS_DIR/ca.crt" \
  -o /dev/null -w 'Без клиентского сертификата HTTP %{http_code}\n' "$PROM_URL/-/ready"
```

`/-/ready` подтвердил готовность Prometheus, а PromQL вернул активные цели `apiserver`, `kubelet` и `node-exporter`. Запрос без клиентского сертификата получил HTTP 400 от NGINX. У Prometheus в этой схеме используется mTLS, а экран входа по паролю есть у Grafana.

<figure>
  <img src="/images/k3s-yandex-cloud-prometheus-argocd/prometheus-04-prometheus-public-https.webp" alt="PromQL через внешний IP и отказ HTTP 400 при запросе без клиентского сертификата" width="1920" height="1080" loading="lazy" decoding="async">
  <figcaption>Положительная и отрицательная проверки внешнего HTTPS Prometheus.</figcaption>
</figure>

## 5. Войти в Grafana

В отдельной вкладке cmux запустите port-forward с kubeconfig стенда. Откройте `http://localhost:13000`. Войдите как `admin` с паролем из Secret релиза. Команду чтения пароля выполняйте в терминале вне записи.

```bash
KUBECONFIG="$PWD/.local/stack-kubeconfig" \
  kubectl -n monitoring port-forward --address 127.0.0.1 svc/monitoring-grafana 13000:80
```

```bash
kubectl -n monitoring get secret monitoring-grafana \
  -o jsonpath='{.data.admin-password}' | openssl base64 -d -A
```

<figure>
  <img src="/images/k3s-yandex-cloud-prometheus-argocd/prometheus-05-grafana-login.webp" alt="Grafana до входа, пустая форма Email or username и Password" width="1920" height="1080" loading="lazy" decoding="async">
  <figcaption>Grafana до входа. Поля формы пустые.</figcaption>
</figure>

После входа в `Dashboards` выберите `Kubernetes / Compute Resources / Cluster`. На кадре видны загрузка CPU и памяти и потребление по namespaces. Кадр снят после установки Argo CD, поэтому в таблице уже есть `argocd`.

<figure>
  <img src="/images/k3s-yandex-cloud-prometheus-argocd/prometheus-06-grafana-dashboard.webp" alt="Grafana после входа с метриками CPU и памяти кластера K3s" width="1920" height="1080" loading="lazy" decoding="async">
  <figcaption>Grafana после входа. Дашборд показывает данные живого кластера.</figcaption>
</figure>

## 6. Установить Argo CD и проверить внешнее API

В `argocd/values.yaml` включены ServiceMonitor для API server и application controller. Метка `release: monitoring` соответствует селектору Prometheus из нашего Helm-релиза. Устанавливаем Argo CD после мониторинга, когда CRD `ServiceMonitor` уже есть в кластере.

```bash
fresh --safe --simple --no-upgrade-check argocd/values.yaml
```

<figure>
  <img src="/images/k3s-yandex-cloud-prometheus-argocd/argocd-01-helm-values.webp" alt="values.yaml Argo CD с двумя ServiceMonitor и меткой release monitoring" width="1920" height="1080" loading="lazy" decoding="async">
  <figcaption>ServiceMonitor добавлены к API server и application controller.</figcaption>
</figure>

```bash
kubectl create namespace argocd --dry-run=client -o yaml | kubectl apply -f -
kubectl -n argocd create secret tls argocd-server-tls \
  --cert="$TLS_DIR/argocd.crt" --key="$TLS_DIR/argocd.key"

helm upgrade --install argocd oci://ghcr.io/argoproj/argo-helm/argo-cd \
  --version 10.20.4 --namespace argocd \
  -f argocd/values.yaml --wait --timeout 12m

kubectl -n argocd rollout status deployment/argocd-server --timeout=4m
kubectl -n argocd get pods
kubectl -n argocd get servicemonitor -l release=monitoring
```

<figure>
  <img src="/images/k3s-yandex-cloud-prometheus-argocd/argocd-02-argocd-running.webp" alt="Развёрнутый Argo CD, готовые Pod и два ServiceMonitor" width="1920" height="1080" loading="lazy" decoding="async">
  <figcaption>Helm-релиз Argo CD готов. Оба ServiceMonitor видны в API кластера.</figcaption>
</figure>

Argo CD загружает сертификат из `argocd-server-tls`. Отдельный Service направляет `30444/TCP` на HTTPS-порт `argocd-server`. При первом запросе NodePort может ещё не принимать соединения, поэтому в проверке readiness есть ограниченный повтор. [Argo CD Helm chart 10.20.4](https://github.com/argoproj/argo-helm/releases/tag/argo-cd-10.20.4) · [TLS в Argo CD](https://argo-cd.readthedocs.io/en/stable/operator-manual/tls/)

```bash
kubectl apply -f argocd/public-https.yaml
kubectl -n argocd get svc argocd-public
ARGO_URL="https://$PUBLIC_IP:30444"

curl --noproxy '*' --retry 4 --retry-connrefused -fsS \
  --cacert "$TLS_DIR/ca.crt" -w '\nHealth HTTP %{http_code}\n' "$ARGO_URL/healthz"
curl --noproxy '*' -sS --cacert "$TLS_DIR/ca.crt" \
  -o /dev/null -w 'API без сеанса HTTP %{http_code}\n' "$ARGO_URL/api/v1/applications"

kubectl -n argocd get secret argocd-initial-admin-secret -o json \
  | jq -c '{username:"admin",password:(.data.password | @base64d)}' \
  | curl --noproxy '*' -fsS --cacert "$TLS_DIR/ca.crt" \
      -H 'Content-Type: application/json' --data-binary @- "$ARGO_URL/api/v1/session" \
  | jq -er 'select(.token | type == "string" and length > 0) | "Сессия admin получена"'
```

Получил HTTP 200 на `/healthz`, HTTP 401 на запрос списка приложений без сеанса и успешное создание сессии `admin`. Последний pipeline передаёт пароль через stdin и показывает только факт получения токена.

<figure>
  <img src="/images/k3s-yandex-cloud-prometheus-argocd/argocd-03-argocd-public-https.webp" alt="Внешний HTTPS Argo CD, проверка HTTP 200 и 401, успешная сессия admin" width="1920" height="1080" loading="lazy" decoding="async">
  <figcaption>Проверка доступа через внешний IP с проверкой сертификата.</figcaption>
</figure>

## 7. Войти в Argo CD и проверить его метрики

Для браузерной записи я использовал локальный relay из архива. Браузер обращался к `localhost`, а relay отправлял запросы на внешний IP и проверял CA и IP SAN. Системное хранилище сертификатов менять не потребовалось. Relay слушает только `127.0.0.1` и используется на время демонстрации.

```bash
node argocd/browser-relay.mjs "$(bin/tf output -json server | jq -er .public_ip)"
```

В `http://localhost:18181` войдите как `admin` с временным паролем из `argocd-initial-admin-secret`. В показанном кластере Argo Application ещё не создавалось. После входа доступны рабочий раздел `Applications`, меню и кнопка `Log out`.

```bash
kubectl -n argocd get secret argocd-initial-admin-secret \
  -o jsonpath='{.data.password}' | openssl base64 -d -A
```

<figure>
  <img src="/images/k3s-yandex-cloud-prometheus-argocd/argocd-04-argocd-login.webp" alt="Argo CD до входа, пустые Username и Password" width="1920" height="1080" loading="lazy" decoding="async">
  <figcaption>Argo CD до входа. Форма снята до заполнения полей.</figcaption>
</figure>

<figure>
  <img src="/images/k3s-yandex-cloud-prometheus-argocd/argocd-05-argocd-applications.webp" alt="Argo CD после входа, раздел Applications и кнопка Log out" width="1920" height="1080" loading="lazy" decoding="async">
  <figcaption>Argo CD после входа. Раздел Applications открыт в авторизованной сессии.</figcaption>
</figure>

Появление ServiceMonitor в API ещё не означает, что Prometheus выполнил первый scrape. Если запрос пуст, подождите один-два интервала и проверьте ServiceMonitor и EndpointSlice. При повторе запроса в демонстрации обе цели вернули `up=1`.

```bash
curl --noproxy '*' -fsSG --cacert "$TLS_DIR/ca.crt" \
  --cert "$TLS_DIR/operator.crt" --key "$TLS_DIR/operator.key" \
  --data-urlencode 'query=up{namespace="argocd"}' "$PROM_URL/api/v1/query" \
  | jq -r '.data.result[] | [.metric.job,.value[1]] | @tsv'
```

Для проверки глазами откройте `http://localhost:19090/targets`. К этому внешнему HTTPS-порту relay дополнительно предъявляет клиентский сертификат оператора.

<figure>
  <img src="/images/k3s-yandex-cloud-prometheus-argocd/prometheus-07-prometheus-targets.webp" alt="Цели argocd-application-controller и argocd-server в состоянии UP на вкладке Prometheus Target health" width="1920" height="1080" loading="lazy" decoding="async">
  <figcaption>Обе цели Argo CD в Prometheus показывают UP.</figcaption>
</figure>

## 8. Удалить стенд и проверить облако

Остановите port-forward и relay. Если истёк временный S3-ключ, повторите выпуск ключа из шага 1 для существующего бакета и профиля. Перед удалением сохраните ID загрузочного диска для проверки. Команды ниже предполагают выделенный стенд с теми же `FOLDER_ID`, `STACK_NAME`, `BUCKET` и `STATE_KEY`.

```bash
BOOT_DISK_ID="$(yc --folder-id "$FOLDER_ID" compute instance get "$STACK_NAME-server" \
  --format json | jq -er .boot_disk.disk_id)"
kubectl get node "$STACK_NAME-server"

kubectl delete -f argocd/public-https.yaml -f prometheus/public-https.yaml
helm uninstall argocd -n argocd --wait --timeout 5m
helm uninstall monitoring -n monitoring --wait --timeout 5m
kubectl delete namespace argocd monitoring --wait --timeout=5m

bin/tf plan -destroy -input=false -lock-timeout=2m \
  -var-file=.local/stack.tfvars.json -out=.local/stack-destroy.tfplan
bin/tf show -no-color .local/stack-destroy.tfplan
```

В моём плане было восемь удалений, в том числе ВМ, подсеть и группы безопасности. Сверьте имена и состав сохранённого плана перед `apply`. CRD с политикой сохранения и локальные данные удаляются вместе с ВМ и её диском.

```bash
bin/tf apply -input=false .local/stack-destroy.tfplan
bin/tf state list
```

Если `state list` завершился успешно и ничего не вывел, можно удалить версии state и lock, а затем выделенный бакет. Скрипт останавливается при обнаружении постороннего ключа в бакете и проверяет результат повторным чтением списка версий.

```bash
(
  set -euo pipefail
  remaining="$(bin/tf state list)"
  test -z "$remaining"

  s3() {
    aws --no-cli-pager --endpoint-url https://storage.yandexcloud.net \
      --region ru-central1 s3api "$@"
  }

  s3 list-object-versions --bucket "$BUCKET" \
    | jq --arg key "$STATE_KEY" '
      [(.Versions // [])[], (.DeleteMarkers // [])[]]
      | if any(.Key != $key and .Key != ($key + ".tflock"))
        then error("Unexpected object in the dedicated state bucket")
        else {Objects:map({Key,VersionId}),Quiet:true} end
    ' > .local/stack-versions.json

  if jq -e '.Objects | length > 0' .local/stack-versions.json >/dev/null; then
    s3 delete-objects --bucket "$BUCKET" --delete file://.local/stack-versions.json \
      | jq -se 'all(.[]; ((.Errors // []) | length) == 0)' >/dev/null
  fi

  s3 list-object-versions --bucket "$BUCKET" \
    | jq -e '((.Versions // []) | length) == 0 and ((.DeleteMarkers // []) | length) == 0'
  yc --folder-id "$FOLDER_ID" storage bucket delete "$BUCKET"
)
```

При `Quiet:true` успешное пакетное удаление в этом запуске вернуло пустое тело. Поэтому здесь принимается пустой ответ без ошибок и отдельно проверяется, что список версий и delete markers пуст.

```bash
yc --folder-id "$FOLDER_ID" compute instance list --format json \
  | jq --arg name "$STACK_NAME-server" '[.[] | select(.name == $name)]'
yc --folder-id "$FOLDER_ID" compute disk list --format json \
  | jq --arg id "$BOOT_DISK_ID" '[.[] | select(.id == $id)]'
for resource in network subnet route-table security-group gateway; do
  yc --folder-id "$FOLDER_ID" vpc "$resource" list --format json \
    | jq --arg name "$STACK_NAME" '[.[] | select(.name == $name or (.name | startswith($name + "-")))]'
done
yc --folder-id "$FOLDER_ID" storage bucket list --format json \
  | jq --arg name "$BUCKET" '[.[] | select(.name == $name)]'
```

Контрольные запросы вернули нулевой остаток по ВМ, диску, VPC, подсети, таблице маршрутов, группам безопасности, NAT-шлюзу и бакету. В кадре также проверен временный сервисный аккаунт из ранней попытки настроить backend. Команды статьи используют ключ текущего пользователя. После проверки я остановил SSH-туннель и удалил локальные временные ключи, kubeconfig и планы.

<figure>
  <img src="/images/k3s-yandex-cloud-prometheus-argocd/argocd-06-cloud-cleanup.webp" alt="Terraform удалил восемь ресурсов, контрольные проверки Yandex Cloud показывают нули" width="1920" height="1080" loading="lazy" decoding="async">
  <figcaption>Terraform и облачные API подтвердили очистку временного стенда.</figcaption>
</figure>
