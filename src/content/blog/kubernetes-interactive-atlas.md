---
title: 'Kubernetes изнутри: интерактивная карта от kubectl до пакета'
description: 'Интерактивные схемы Archify и лабораторная: разбираем Kubernetes API, scheduler, kubelet, DNS, Service, CNI, Gateway, хранение, безопасность и эксплуатацию на одном HTTP-приложении.'
youtubeId: ''
pubDate: '2026-12-07'
tags: ['Kubernetes', 'Архитектура', 'Сети', 'DevOps', 'Archify']
---

Когда вы пишете «запусти две копии моего приложения», Kubernetes сначала сохраняет это пожелание. Потом одни компоненты создают описания будущих Pod, другие выбирают машины, а kubelet запускает процессы. Запрос браузера приходит своим маршрутом. Даже если Kubernetes API временно недоступен, уже настроенный сетевой путь до работающего приложения может продолжать действовать.

Представьте библиотеку. Читатель заказывает книгу у стойки выдачи, а сотрудник заранее решает, на какую полку её поставить. План расстановки и путь читателя к книге связаны, но выполняются в разное время. В Kubernetes «план» живёт в API, «полки» — это ноды, а «книга» — запущенный экземпляр приложения. Дальше разберём, где заканчивается аналогия и начинаются реальные объекты и пакеты.

## Интерактивная карта Kubernetes

[Открыть большую карту Archify](/images/kubernetes-interactive-atlas/overview.html) · [Скачать карту, исходники схем и лабораторную](/downloads/kubernetes-interactive-atlas.zip)

[![Обзорная карта Kubernetes. Запросы управления сходятся в Kubernetes API, а входящий HTTP проходит от клиента через Gateway и Service к Pod. Щелчок открывает полноэкранную интерактивную карту.](/images/kubernetes-interactive-atlas/overview.svg)](/images/kubernetes-interactive-atlas/overview.html)

1. **Наведите мышь на блок.** Карта подсветит входящие и исходящие связи. У блока есть подсказка с именем и ролью. На стрелке можно увидеть, какие два компонента она связывает.
2. **Нажмите «Статика»** на панели карты, чтобы переключиться на «Динамику». Сигналы пройдут вдоль стрелок. Наведение выделит связи выбранного компонента. Движение иллюстрирует схему, поэтому скорость сигналов не связана с сетевыми задержками.
3. **Щёлкните по блоку.** Например, `Service data plane` откроет схему DNS, ClusterIP, EndpointSlice и доставки к Pod IP. Кнопка «Назад» вернёт к общей карте. Alt+клик оставляет вас на карте и открывает карточку с объяснением и связями. С клавиатуры переходите к блокам клавишей Tab.
4. Нажмите **«Маршрут»**, затем выберите **«HTTP-клиент»** и **«Pod»**. Карта оставит выделенным полный путь запроса. Кнопка «Проход» проиграет его от клиента до Pod. Для запуска приложения по очереди откройте **kubectl / GitOps**, **«Контроллеры»**, **kube-scheduler** и **kubelet**.

| Что хотите проследить | Детальная схема |
| --- | --- |
| Что происходит после отправки YAML | [API server и etcd](/images/kubernetes-interactive-atlas/api.html) |
| Откуда берётся Pod и кто выбирает ноду | [Workloads и scheduling](/images/kubernetes-interactive-atlas/workloads.html) |
| Кто скачивает образ и запускает процесс | [Kubelet, CRI, CNI и контейнер](/images/kubernetes-interactive-atlas/node.html) |
| Как запрос внутри кластера доходит до Pod | [DNS, Service и EndpointSlice](/images/kubernetes-interactive-atlas/network.html) |
| Как запрос снаружи попадает в кластер | [Gateway API и backend](/images/kubernetes-interactive-atlas/ingress.html) |
| Где лежат файлы приложения | [PVC, PV и CSI](/images/kubernetes-interactive-atlas/storage.html) |
| Кто проверяет права и ограничивает трафик | [Безопасность API, процесса и сети](/images/kubernetes-interactive-atlas/security.html) |
| Откуда берутся дополнительные Pod и ноды | [HPA и node autoscaling](/images/kubernetes-interactive-atlas/scaling.html) |
| Где смотреть события, логи и метрики | [Диагностика и эксплуатация](/images/kubernetes-interactive-atlas/operations.html) |

На карте — типовой Linux-кластер с kube-apiserver и etcd. Для сети показываю Kubernetes Service и отдельный пример внешнего входа. Дистрибутивы и managed-платформы могут скрывать control plane, заменять kube-proxy, выбирать другой dataplane или включать дополнительные компоненты. В лабораторной ниже достаточно ClusterIP и DNS. Gateway, HPA и постоянный том разобраны отдельно. [Компоненты кластера](https://kubernetes.io/docs/concepts/architecture/)

## 1. Две независимые цепочки

| Что хотим получить | Цепочка | Наблюдаемый результат |
| --- | --- | --- |
| Две копии приложения | kubectl → API → контроллеры → scheduler → kubelet | Два готовых Pod, если хватает ресурсов |
| HTTP-ответ от одной копии | DNS → адрес Service → сетевые правила → Pod IP → процесс | Ответ от приложения и имя экземпляра |

Управляющая плоскость хранит и изменяет описания. Плоскость данных переносит трафик приложения. Связь между ними — настройка. Контроллеры обновляют EndpointSlice, а реализация Service использует эти данные для программирования сетевых правил. Когда клиент отправляет обычный HTTP-запрос к ClusterIP, пакет обрабатывают уже настроенные компоненты сети.

С объектом `Pod` и его контейнерами похожая история. Pod существует в API ещё до запуска, Pod IP появляется позже, а готовность принимать запросы может появиться ещё позже. Команды `kubectl get`, `kubectl describe` и реальный HTTP-запрос отвечают на три разных вопроса.

## 2. Что делает Kubernetes API

Предположим, вы применяете Deployment, Service и Pod клиента из одного файла. Для Kubernetes это отдельные объекты. Если одна запись принята, а следующая отклонена, первая уже может существовать. После ошибки выясните, какие объекты были созданы, и повторите применение исправленного файла.

1. **Клиент отправляет запрос.** При server-side apply kubectl передаёт API описание полей и имя field manager. API может вернуть конфликт, если другой менеджер уже владеет полем с отличающимся значением.
2. **Аутентификация определяет субъекта.** Например, API проверяет клиентский сертификат или токен.
3. **Авторизация сверяет права.** Для RBAC запрос разбирается по субъекту, операции, API group, ресурсу и namespace. Разрешение читать Pod не даёт права его изменять.
4. **Admission применяет политики.** Для подходящих запросов изменения допускаются мутация и проверка. Например, admission webhook может добавить поле, а политика Pod Security — запрещать привилегированные настройки. Обычному GET достаточно пройти проверку личности и прав.
5. **API сохраняет принятую запись.** В типовом кластере постоянным хранилищем объектов служит etcd. В etcd лежит описание Deployment. HTTP-ответы сайта и файлы контейнера хранятся в других местах.
6. **Компоненты наблюдают состояние.** Клиент получает список ресурсов и подписывается на изменения. Watch доставляет события по уже открытому соединению. Если история требуемого `resourceVersion` недоступна, клиент перечитывает актуальное состояние. Значение `resourceVersion` следует передавать API как непрозрачное.

У объекта часто есть `spec` и `status`. В `spec` Deployment записано, что нужны две копии. В `status` контроллер сообщает, сколько экземпляров увидел и сколько готово. Между этими записями проходит время. Одни ресурсы составляют желаемое состояние, другие, например Lease и Events, нужны для наблюдения и координации. [Концепции Kubernetes API](https://kubernetes.io/docs/reference/using-api/api-concepts/) · [Server-side apply](https://kubernetes.io/docs/reference/using-api/server-side-apply/) · [Admission controllers](https://kubernetes.io/docs/reference/access-authn-authz/admission-controllers/)

## 3. Как из Deployment получается Pod

Контроллер похож на человека, который регулярно сверяет список с полкой. Ему сказали держать две книги, а на полке одна. Он добавит ещё одну. Если полку перенесли и связь с ней потерялась, для восстановления сначала нужно понять, где можно разместить новый экземпляр.

| Компонент | Что наблюдает | Что меняет |
| --- | --- | --- |
| Deployment controller | Deployment и его ReplicaSet | Версии ReplicaSet и нужное число копий по стратегии rollout |
| ReplicaSet controller | ReplicaSet и Pod | Создаёт недостающие Pod и удаляет лишние |
| Scheduler | Pod без назначения, ноды и ограничения | Назначает конкретную ноду |
| Kubelet | Pod, назначенные его ноде | Запускает и проверяет контейнеры, публикует статус |
| EndpointSlice controller | Service с selector и подходящие Pod | Поддерживает адреса и conditions backend |

После создания Deployment появляются ReplicaSet и Pod с owner references. Контроллеры читают и меняют ресурсы через API. Стрелки между объектами на схеме показывают причинную связь. Например, Deployment controller не вызывает процесс ReplicaSet напрямую.

При scheduling сначала исключаются неподходящие ноды. У Pod может быть request 1 CPU, а на каждой ноде остаётся по 500 millicores доступных для назначения. Суммарно места хватает, но один Pod нельзя размазать по двум машинам. Scheduler также учитывает taints и tolerations, affinity, topology spread constraints и ограничения томов. Подходящие ноды оцениваются, затем выбранное назначение записывается через binding. Scheduler использует учтённые requests и allocatable. Текущее значение CPU с графика — другой сигнал.

При изменении `spec.template` Deployment управляет новым ReplicaSet и постепенно заменяет старые Pod. `maxSurge: 1` позволяет держать дополнительный Pod во время обновления. `maxUnavailable: 0` требует, чтобы прежнее число доступных экземпляров сохранялось по правилам rollout. Если нового Pod негде разместить или он не проходит readiness, обновление может остановиться в ожидании. [Deployment](https://kubernetes.io/docs/concepts/workloads/controllers/deployment/) · [Scheduler](https://kubernetes.io/docs/concepts/scheduling-eviction/kube-scheduler/) · [Requests и limits](https://kubernetes.io/docs/concepts/configuration/manage-resources-containers/)

### Как выбрать workload

| Ресурс | Когда нужен | Пример |
| --- | --- | --- |
| Deployment | Взаимозаменяемые экземпляры с rollout | HTTP API |
| StatefulSet | Стабильная идентичность экземпляра, иногда отдельный PVC | Члены кластера БД |
| DaemonSet | По экземпляру на каждой подходящей ноде | Агент сбора логов |
| Job | Завершить работу с заданными правилами повторов | Пересчитать отчёт |
| CronJob | Создавать Job по расписанию | Периодический экспорт |
| Pod | Запустить группу контейнеров как единицу размещения | Временный клиент лабораторной |

StatefulSet помогает со стабильными именами и томами. Репликацию базы проектирует сама база или её оператор. Job может запускать попытку повторно, поэтому операция, выполняемая им, должна выдерживать повтор. [Управление workloads](https://kubernetes.io/docs/concepts/workloads/controllers/)

## 4. Что происходит на Linux-ноде

Kubelet видит назначенный Pod и запускает локальную сверку. Для обычного Pod на Linux полезно представить следующую цепочку.

1. Kubelet получает нужную спецификацию и готовит подключаемые данные, включая тома и ссылки на ConfigMap или Secret.
2. Через **CRI** kubelet связывается с runtime, например containerd или CRI-O. Для sandbox runtime организует общее пространство Pod. В обычной конфигурации runtime вызывает **CNI**, который подключает сеть и назначает адрес.
3. Когда нужен новый образ, runtime тянет его из registry согласно `imagePullPolicy`. Порядок загрузки отдельных образов и подготовки томов не стоит выводить из одной линейной картинки.
4. Runtime запускает контейнеры. Обычно запуск процесса выполняет OCI runtime. Типичные ограничения задают namespaces и cgroups. Контейнеры одного Pod разделяют сеть и могут обращаться друг к другу через `localhost`. Файлами они делятся через общий том, если он смонтирован в оба контейнера.
5. Kubelet проверяет состояние контейнеров и публикует статус. Если контейнер завершился и политика допускает перезапуск, kubelet может запустить его снова в том же Pod. Если исчез сам Pod Deployment, ReplicaSet может создать новый с другим UID и IP.

Обычные init-контейнеры выполняются по очереди до старта приложения. Нативные sidecar-контейнеры, объявленные как restartable init containers, имеют особые правила запуска и завершения. Namespace контейнера и Kubernetes Namespace — два разных понятия. Первый относится к изоляции процессов на Linux, второй группирует API-объекты. [Container Runtime Interface](https://kubernetes.io/docs/concepts/containers/cri/) · [Жизненный цикл Pod](https://kubernetes.io/docs/concepts/workloads/pods/pod-lifecycle/) · [Sidecar containers](https://kubernetes.io/docs/concepts/workloads/pods/sidecar-containers/)

### Три вопроса к работающему процессу

| Probe | Вопрос | Когда провал важен |
| --- | --- | --- |
| Startup | «Ты уже успел запуститься?» | До успеха блокирует readiness и liveness. Серия провалов приводит к перезапуску контейнера |
| Readiness | «Можешь обслужить новый запрос?» | Готовность Pod меняется. Для обычного Service этот backend становится непригодным для нового трафика |
| Liveness | «У тебя состояние, из которого нужен перезапуск?» | Серия провалов приводит к перезапуску контейнера |

В лабораторной `/readyz` и `/healthz` проверяют, что NGINX отвечает. Реальное приложение может не принимать запросы до прогрева кеша или получения обязательной конфигурации. При этом включать каждую внешнюю зависимость в liveness обычно вредно. Краткий сбой базы иначе вызовет перезапуск всех процессов, хотя сам код приложения исправен. [Конфигурация probes](https://kubernetes.io/docs/tasks/configure-pod-container/configure-liveness-readiness-startup-probes/)

## 5. Как бежит пакет внутри кластера

Возьмём условные адреса, чтобы было видно, что меняется. Они иллюстрируют один типовой путь с трансляцией адреса назначения.

| Участник | Адрес в примере |
| --- | --- |
| Клиентский Pod A | `10.244.1.25` |
| Service `atlas-web` | `10.96.40.12:80` |
| Готовый Pod B | `10.244.2.17:8080` |
| Второй готовый Pod | `10.244.2.29:8080` |

1. Приложение в Pod A открывает `http://atlas-web/`. Резолвер использует настройки DNS Pod. В том же namespace короткого имени обычно достаточно. Полное имя в кластере со стандартным доменом выглядит как `atlas-web.k8s-atlas-lab.svc.cluster.local`.
2. DNS возвращает `10.96.40.12`, адрес Service. На этом DNS-обмен заканчивается. Для headless Service с `clusterIP: None` DNS может вернуть адреса подходящих endpoints.
3. Ядро подготавливает TCP SYN с адресом назначения `10.96.40.12:80` и временным портом источника. На типовом пути правила Service выбирают готовый endpoint и привязывают новое соединение к `10.244.2.17:8080`. Тип правил и момент трансляции зависят от реализации, например kube-proxy или eBPF.
4. Сеть Pod доставляет трафик на нужную ноду и в сетевое пространство Pod B. В разных кластерах здесь будут маршруты, туннели overlay или сеть облака. Если Pod находятся на одной ноде, межузлового участка нет.
5. Приложение отвечает по TCP-соединению. Реализация учитывает выполненную трансляцию и состояние потока, чтобы клиент видел ответ как часть своего соединения. Исходный адрес, видимый backend, может зависеть от SNAT, сетевой политики и точки входа.

Трафик Service обычно направляется на уровне соединения. Десять запросов по одному HTTP keep-alive могут обслуживаться одним экземпляром. Проверка несколькими отдельными `wget` не гарантирует равномерное чередование реплик. [Модель сети](https://kubernetes.io/docs/concepts/services-networking/) · [Виртуальные IP и Service proxy](https://kubernetes.io/docs/reference/networking/virtual-ips/) · [DNS для Service и Pod](https://kubernetes.io/docs/concepts/services-networking/dns-pod-service/)

### Откуда взялся Pod IP в правилах

Service выбирает Pod по labels. Контроллер EndpointSlice публикует адреса и признаки состояния, например `ready`, `serving` и `terminating`. Dataplane наблюдает изменения через API и постепенно обновляет правила. При rollout следите и за адресами, и за conditions. Появление нового Pod в списке ещё не доказывает, что он принимает трафик. Для завершающихся endpoints и специальных настроек, например `publishNotReadyAddresses`, есть отдельные правила. [EndpointSlice](https://kubernetes.io/docs/concepts/services-networking/endpoint-slices/)

### Как читать порты в YAML

```yaml
# Фрагмент Service. HTTP-клиент подключается к порту 80 этого Service.
ports:
  - name: http
    port: 80
    targetPort: http  # Именованный порт в шаблоне Pod.
```

```yaml
# Фрагмент контейнера. Сам NGINX слушает 8080 согласно nginx.conf.
ports:
  - name: http
    containerPort: 8080
```

`containerPort` описывает порт. Сам сокет открывает приложение. `targetPort` связывает Service с сокетом приложения, здесь по имени. Путь `kubectl port-forward` удобен для ручной проверки, но он использует API и выбранный Pod. Для проверки обычного ClusterIP data plane выполните HTTP-запрос **изнутри** кластера. [Service](https://kubernetes.io/docs/concepts/services-networking/service/) · [kubectl port-forward](https://kubernetes.io/docs/reference/kubectl/generated/kubectl_port-forward/)

## 6. Что добавляется для входа снаружи

Представим, что платформа уже выдаёт внешний или приватный адрес и установлен контроллер Gateway API. Тогда один возможный маршрут выглядит так.

```text
Клиент
  → DNS имени приложения
  → адрес балансировщика
  → TLS и HTTP на входном прокси
  → backend, выбранный по имени хоста и пути
  → Service ClusterIP или Pod IP напрямую
```

Здесь DNS — отдельный обмен перед соединением. В детальной схеме показан L4 Load Balancer, TLS на Gateway и отдельное соединение Gateway → Pod. TLS может завершаться в другом месте, а между Gateway и backend может быть свой TLS. Когда прокси использует Pod IP напрямую, Service всё равно удобно использовать как ссылку для выбора backend в конфигурации маршрута.

| Объект или компонент | Роль |
| --- | --- |
| GatewayClass | Выбирает реализацию контроллера |
| Gateway | Описывает listeners и правила присоединения маршрутов |
| HTTPRoute | Сопоставляет hostname и путь с backendRefs |
| Gateway controller | Следит за объектами и обновляет конфигурацию |
| Gateway data plane | Реально принимает и проксирует запросы |
| Ingress | Другой API описания HTTP(S)-входа, которому также нужен контроллер |
| Service типа LoadBalancer | Запрашивает адрес/балансировщик у поддерживающей реализации |

```yaml
# Фрагмент spec HTTPRoute. Нужны CRD Gateway API и настроенный Gateway.
parentRefs:
  - name: internal-gateway
hostnames: ["atlas.example.test"]
rules:
  - matches:
      - path:
          type: PathPrefix
          value: /
    backendRefs:
      - name: atlas-web
        port: 80  # Порт Service. У контейнера по-прежнему 8080.
```

Для другого namespace понадобятся разрешения на присоединение маршрута и, если backend находится в другом namespace, подходящий ReferenceGrant. Если ответ 404, начните с hostname, path и статусов маршрута. Если 503 — с backendRefs, EndpointSlice и логов прокси. Один и тот же код может возвращать и само приложение. [Введение в Gateway API](https://gateway-api.sigs.k8s.io/guides/getting-started/introduction/) · [HTTPRoute](https://gateway-api.sigs.k8s.io/reference/api-types/httproute/) · [Ingress](https://kubernetes.io/docs/concepts/services-networking/ingress/)

## 7. Где живут файлы, конфигурация и секреты

| Потребность | Объект или механизм | Срок жизни |
| --- | --- | --- |
| Временное общее место для файлов | `emptyDir` | Живёт с Pod и переживает перезапуск его контейнера |
| Обычная конфигурация | `ConfigMap` | Существует отдельно от Pod |
| Чувствительные данные | `Secret` или внешний провайдер | Зависит от объекта и способа выдачи |
| Постоянный том | `PersistentVolumeClaim` и `PersistentVolume` | Зависит от claim, тома, policy и backend |

PVC говорит «мне нужен том такого размера и класса». PV представляет подходящий том. StorageClass определяет способ выдачи и политику привязки. При динамическом выделении CSI provisioner просит backend создать реальный том, после чего Kubernetes связывает PV и PVC. При `WaitForFirstConsumer` выбор топологии может начинаться вместе с размещением Pod. Иначе том способен оказаться в зоне, где Pod разместить нельзя.

Когда Pod назначен, Kubernetes и CSI по необходимости подключают и публикуют том на ноде. Kubelet монтирует его в контейнер. После этого приложение пишет в путь вроде `/var/lib/app` обычными системными вызовами. Вызова Kubernetes API для записи каждого файла нет. `ReadWriteOnce` означает доступ на запись с одной ноды и допускает несколько Pod на этой ноде. Для единственного Pod существует `ReadWriteOncePod`, если его поддерживает CSI и параметры кластера. Reclaim policy `Delete` может удалить реальное хранилище после удаления claim. `Retain` оставляет том для отдельного жизненного цикла. Оба режима требуют самостоятельной стратегии резервного копирования.

ConfigMap можно читать из файлов или переменных окружения. Проекция файла при обычном mount может обновиться с задержкой, но приложение должно перечитать файл. `subPath` и env из ConfigMap не получают такие автоматические обновления. В лабораторной для новой конфигурации NGINX можно применить новый ConfigMap и явно запустить rollout. В GitOps часто используют имя ConfigMap с хешем содержимого и меняют ссылку в шаблоне Pod. [PersistentVolume](https://kubernetes.io/docs/concepts/storage/persistent-volumes/) · [StorageClass](https://kubernetes.io/docs/concepts/storage/storage-classes/) · [ConfigMap](https://kubernetes.io/docs/concepts/configuration/configmap/)

## 8. Четыре границы безопасности

1. **Кто может вызвать API.** Для оператора, CI и GitOps нужны отдельные идентичности и минимальные разрешения. Для конкретных workload выдавайте отдельные ServiceAccount. Если приложению Kubernetes API не нужен, отключите автоматическое монтирование токена.
2. **Что можно записать.** Pod Security Admission в режиме `restricted` проверяет ряд полей Pod. Для других требований, например допустимых registry, подходят дополнительные политики admission. Политика namespace и права на её изменение — отдельные настройки.
3. **Что может процесс.** Запускайте его без root, убирайте capabilities, применяйте `RuntimeDefault`, ограничивайте ресурсы и выделяйте нужные writable mounts. В лабораторной root filesystem доступна только для чтения, а NGINX пишет временные файлы в `emptyDir`.
4. **Куда идёт трафик.** NetworkPolicy выражает правила L3/L4, которые должен применить поддерживающий CNI. Политики складываются. Если оба конца изолированы, нужны разрешения egress источника и ingress назначения. При изоляции egress предусмотрите DNS и необходимые внешние зависимости.

Например, роль может дать Pod право читать конкретный вид объектов через API, а NetworkPolicy отдельно определит, сможет ли он вообще установить нужное соединение. Политики по labels действуют в пределах правил namespace. Тот, кто может создавать Pod с произвольными labels в этом namespace, способен создавать Pod, попадающие в такой селектор. Секреты в YAML не храните открыто. Кодирование base64 не шифрует данные. Для Secret продумайте ограничение доступа, encryption at rest, ротацию и запись секретов в логи. [RBAC](https://kubernetes.io/docs/reference/access-authn-authz/rbac/) · [Pod Security Standards](https://kubernetes.io/docs/concepts/security/pod-security-standards/) · [NetworkPolicy](https://kubernetes.io/docs/concepts/services-networking/network-policies/) · [Хорошие практики для Secret](https://kubernetes.io/docs/concepts/security/secrets-good-practices/)

## 9. Как прибавляются копии и ноды

HPA с доступным Metrics API периодически сравнивает измеренное значение с целевым. Для простого примера есть две реплики со средней загрузкой CPU 80% от request и цель 50%. Базовая рекомендация — округлить вверх `2 × 80 / 50`. Получается четыре реплики. В реальности HPA учитывает пропущенные измерения, неполную готовность Pod, допустимые границы и правила стабилизации. Для CPU utilization задайте CPU requests нужным контейнерам.

HPA меняет `replicas` через подресурс scale. Deployment и ReplicaSet добавляют Pod. Если их негде разместить, установленный node autoscaler может добавить вместимость, если новая нода решит причину unschedulable. После регистрации ноды scheduler снова попробует назначить Pod. Ни одна новая реплика не обязана сразу стать готовой для балансировки. В GitOps согласуйте управление полем `replicas` между HPA и контроллером синхронизации.

| Цикл | Что меняется | Важное следствие |
| --- | --- | --- |
| HPA | Число реплик | Нужны метрики и разумная цель |
| VPA, если установлен | Рекомендации и/или requests Pod | Практический режим обновления зависит от установки и возможностей кластера |
| Node autoscaling | Вместимость кластера | Добавление ноды зависит от провайдера, ограничений и причин scheduling |

[Horizontal Pod Autoscaling](https://kubernetes.io/docs/concepts/workloads/autoscaling/horizontal-pod-autoscale/) · [Node autoscaling](https://kubernetes.io/docs/concepts/cluster-administration/node-autoscaling/) · [Vertical Pod Autoscaling](https://kubernetes.io/docs/concepts/workloads/autoscaling/vertical-pod-autoscale/)

## 10. Как расширения связываются с системой

| Расширение | Что делает | Пример |
| --- | --- | --- |
| CRD + контроллер | Добавляет тип API-объекта и реализует его желаемое состояние | Оператор базы или сертификатов |
| Admission webhook | Применяет проверку или мутацию на пути запроса | Проверка политики образов |
| API aggregation | Добавляет API, обслуживаемый отдельным сервером | API ресурсных метрик |
| Cloud Controller Manager | Интегрирует control plane с облаком там, где используется | Адреса нод, маршруты, балансировщики |
| GitOps controller | Сравнивает декларацию в Git с состоянием API | Argo CD |
| CNI, CSI, CRI | Подключают реализацию сети, хранилища и runtime | Сетевой плагин, драйвер диска, containerd |

CRD добавляет форму и доступность ресурса в API. Чтобы, например, по объекту `Database` реально появилась база, должен работать контроллер, понимающий его `spec`. Внешние расширения могут зависеть от облачного API, registry или сети. Для диагностики это самостоятельные точки отказа. [Custom resources](https://kubernetes.io/docs/concepts/extend-kubernetes/api-extension/custom-resources/) · [Cloud Controller Manager](https://kubernetes.io/docs/concepts/architecture/cloud-controller/) · [API aggregation](https://kubernetes.io/docs/concepts/extend-kubernetes/api-extension/apiserver-aggregation/)

## 11. Лабораторная с двумя HTTP-репликами

[Скачайте архив](/downloads/kubernetes-interactive-atlas.zip) и откройте каталог `lab/`. Полный `app.yaml` содержит ConfigMap для NGINX, Deployment с двумя репликами, ClusterIP Service и внутренний Pod-клиент с BusyBox. Нужен выделенный тестовый Linux-кластер с DNS, работающим runtime и доступом к одобренному registry. Манифесты фиксируют образы NGINX и BusyBox по digest. Для закрытого окружения используйте эквивалентные образы из своего registry.

У лабораторной две проверки. Server-side dry-run подтверждает принятие запроса API, включая admission. Затем обычное применение и HTTP-запрос из Pod проверяют фактический запуск и сетевую доставку. На одной ноде можно повторить весь сценарий. Чтобы доказать межузловой путь, подтвердите, что клиент и backend из HTTP-ответа действительно размещены на разных нодах.

### Создайте приложение

Выполняйте фрагмент в Bash после выбора **тестового** контекста. Если namespace уже существует, `create` остановит этот фрагмент. Так можно проверить имя и избежать изменений в чужом namespace.

```bash
set -euo pipefail
context=my-lab-context   # Подставьте имя из kubectl config get-contexts.
namespace=k8s-atlas-lab
k=(kubectl --context "$context")

"${k[@]}" create namespace "$namespace"
"${k[@]}" label namespace "$namespace" pod-security.kubernetes.io/enforce=restricted

# Только проверка API. Файл содержит объекты, которые допускают отдельную проверку.
"${k[@]}" -n "$namespace" apply --server-side --field-manager=k8s-atlas \
  --dry-run=server -f app.yaml

# Реальное создание объектов в выделенном namespace.
"${k[@]}" -n "$namespace" apply --server-side --field-manager=k8s-atlas -f app.yaml
"${k[@]}" -n "$namespace" rollout status deployment/atlas-web --timeout=180s
"${k[@]}" -n "$namespace" wait --for=condition=Ready pod/atlas-client --timeout=120s
```

Server-side dry-run требует права на соответствующую операцию. Он не ждёт загрузки образов и не вызывает rollout. Ошибка `Forbidden` на создании namespace означает, что выделение namespace должен выполнить администратор или выбран другой тестовый контекст. [Dry-run в Kubernetes API](https://kubernetes.io/docs/reference/using-api/api-concepts/#dry-run)

### Свяжите объекты с тем, что видите в сети

```bash
# Цепочка владельцев и выбранные ноды.
"${k[@]}" -n "$namespace" get deployment,rs,pods -l app=atlas-web -o wide
"${k[@]}" -n "$namespace" get pod atlas-client -o wide

# Адрес Service и набор backend.
"${k[@]}" -n "$namespace" get service atlas-web
"${k[@]}" -n "$namespace" get endpointslice \
  -l kubernetes.io/service-name=atlas-web -o yaml

# Отдельно DNS, затем HTTP.
"${k[@]}" -n "$namespace" exec atlas-client -- nslookup atlas-web
"${k[@]}" -n "$namespace" exec atlas-client -- wget -qO- -T 5 http://atlas-web/
```

Ожидайте два Pod приложения в `Ready`, ClusterIP у Service, адреса реплик в EndpointSlice и ответ вида `hello from atlas-web-xxxxx-yyyyy`. Это пример результата, не захват из кластера. По имени в ответе можно найти ноду выбранной реплики.

Чтобы взглянуть на события одного экземпляра, возьмите его полное имя из `get pods`. Команда `logs --previous` имеет смысл после перезапуска контейнера, пока доступно предыдущее выполнение.

```bash
pod=atlas-web-xxxxx-yyyyy  # Замените именем из фактического вывода.
"${k[@]}" -n "$namespace" describe pod "$pod"
"${k[@]}" -n "$namespace" logs "$pod" -c nginx --tail=30
```

### Проверьте реакцию на исчезновение реплики

В одном терминале наблюдайте `get pods -l app=atlas-web -w`. В другом после проверки имени удалите один Pod **только в namespace лабораторной**. Дождитесь остановки команды watch через Ctrl+C, когда увидите новый готовый экземпляр.

```bash
# Укажите только существующий Pod именно этого тестового Deployment.
pod=atlas-web-xxxxx-yyyyy
"${k[@]}" -n "$namespace" delete pod "$pod" --wait=true
"${k[@]}" -n "$namespace" get pods -l app=atlas-web -o wide
"${k[@]}" -n "$namespace" get endpointslice -l kubernetes.io/service-name=atlas-web
"${k[@]}" -n "$namespace" exec atlas-client -- wget -qO- -T 5 http://atlas-web/
```

Посмотрите на новое имя и UID. ReplicaSet сохранил желаемое число реплик, scheduler назначил ноду, kubelet запустил контейнеры. Со временем EndpointSlice отражает новый набор backend. Изменения распространяются асинхронно, поэтому один такой опыт не доказывает отсутствие кратковременных ошибок соединения. Поведение активного соединения зависит от shutdown приложения, таймаутов и сетевой реализации.

В архиве есть `networkpolicy.yaml` для отдельного опыта. Поддерживающий CNI должен пропускать TCP 8080 внутрь `atlas-web` от Pod с label `app=atlas-client` в этом namespace. Перед этим проверьте исходный доступ. После применения проверьте и разрешённого клиента, и второй Pod с другой меткой. При уже существующих политиках учитывайте их объединение. Кластерный администратор может определить дополнительные правила на другом уровне. [NetworkPolicy](https://kubernetes.io/docs/concepts/services-networking/network-policies/)

После экспериментов удалите специально созданный namespace.

```bash
"${k[@]}" delete namespace "$namespace"
```

## 12. Как найти первый сломанный участок

| Симптом | Сначала проверьте | Следующий участок |
| --- | --- | --- |
| API возвращает 401 или 403 | Тело ошибки, текущий контекст, `kubectl auth can-i` | Учётные данные, RBAC или admission |
| Нет ReplicaSet либо нет Pod | Deployment conditions, Events, label selectors | Контроллеры, quota, политика Pod |
| Pod Pending и нет назначенной ноды | `describe pod`, `FailedScheduling`, `get pvc` | Requests, taints, affinity, topology и PVC |
| Есть нода, но контейнер не стартует | Pod Events и container state | Runtime, CNI, registry, том |
| Pod Running, а Ready=false | Readiness и порт приложения | Health endpoint и зависимости |
| Service не работает по имени | `nslookup` из того же Pod и namespace | Резолвер, CoreDNS, доступ к DNS |
| DNS вернул IP, а HTTP не работает | Порты Service, EndpointSlice, NetworkPolicy | Правила Service, сеть Pod, приложение |
| Снаружи таймаут или 503 | Listener, условия маршрута, адрес входа, логи прокси | Балансировщик, firewall, backend |
| Приложение перезапускается | `lastState`, `describe pod`, `logs --previous` | Код, liveness, OOM, конфигурация |
| Нода надолго исчезла | `Node` conditions, Lease, taints, Pod tolerations | Связность, runtime, контроллеры, вместимость для замены |

У событий ограниченный срок хранения, а локальные логи привязаны к наличию файлов и доступности ноды. Для расследований нужны сбор и хранение логов, история метрик и корреляция трасс с идентификаторами запросов. Prometheus и Metrics Server часто живут рядом, но решают разные задачи. Metrics Server предоставляет ресурсные метрики для клиентов вроде HPA и `kubectl top`. Prometheus обычно используется для временных рядов, запросов и алертов. [Мониторинг кластера](https://kubernetes.io/docs/tasks/debug/debug-cluster/resource-usage-monitoring/) · [Архитектура логирования](https://kubernetes.io/docs/concepts/cluster-administration/logging/)

### Отказоустойчивость проверяют по слоям

- **API и etcd.** Для HA нужны доступная точка входа и кворум etcd. Три члена выдерживают потерю одного при сохранённой связности оставшихся. Снимок etcd и проверенное восстановление нужны независимо от количества членов.
- **Workloads.** Реплики должны оказаться на подходящих нодах или в разных зонах, если такой отказ предусмотрен. Для распределения применяют topology spread или affinity с учётом доступной ёмкости и томов.
- **Добровольные работы.** PodDisruptionBudget ограничивает добровольные выселения через Eviction API. Сбой ноды, прямое удаление Pod и rolling update имеют свои правила.
- **Данные приложения.** Восстановление объектов API из etcd не восстанавливает содержимое внешних томов. Для базы и файлов отдельно проектируют snapshots, бэкапы, проверку целостности и восстановление.

Практический вопрос на любой стрелке карты — «какое наблюдение подтверждает, что этот переход состоялся?» Принятый YAML проверяется ответом API, назначение — полем `spec.nodeName`, готовность — condition Pod, подбор backend — EndpointSlice, доставка — запросом из нужной точки сети. Так можно разбирать чужой кластер даже при другой реализации сети и другом облаке. [Эксплуатация etcd](https://kubernetes.io/docs/tasks/administer-cluster/configure-upgrade-etcd/) · [Pod disruptions](https://kubernetes.io/docs/concepts/workloads/pods/disruptions/) · [Topology spread constraints](https://kubernetes.io/docs/concepts/scheduling-eviction/topology-spread-constraints/)

[Вернуться к интерактивной карте](/images/kubernetes-interactive-atlas/overview.html) · [Стенд K3s в Yandex Cloud](/blog/k3s-yandex-cloud-terraform/) · [Prometheus и Argo CD на K3s](/blog/k3s-yandex-cloud-prometheus-argocd/)
