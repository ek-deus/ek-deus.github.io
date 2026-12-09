---
title: 'Docker и Podman изнутри: от команды до HTTP-запроса'
description: 'Интерактивный атлас Archify и лабораторная по Docker и Podman. Сравниваем dockerd и Libpod, OCI-образы, публикацию портов, DNS, тома, rootless, Compose и Quadlet.'
youtubeId: ''
pubDate: '2026-12-07'
tags: ['Docker', 'Podman', 'Контейнеры', 'Сети', 'Linux', 'DevOps', 'Archify']
---

Три действия, которые часто сливаются в одно: собрать образ, запустить процесс и доставить к нему запрос. Сборщик читает файлы и выдаёт образ. Движок готовит окружение и запускает программу. После этого пакет идёт по уже настроенной сети. Если `docker ps` или `podman ps` показывает `Up`, программа запущена, а доступность HTTP ещё предстоит проверить.

Для сравнения возьмём один образ с BusyBox HTTP-сервером. В контейнере сервер слушает `0.0.0.0:8080`. С хоста мы зайдём на `127.0.0.1:18080` через Docker и на `127.0.0.1:18081` через Podman. Из соседнего контейнера откроем тот же сервер по имени, а после замены контейнера прочитаем прежний файл из тома.

## Интерактивная карта

[Открыть интерактивную карту Archify](/images/docker-podman-atlas/overview.html) · [Скачать офлайн-карту, исходники и лабораторную](/downloads/docker-podman-atlas.zip)

[![Обзорная карта Docker и Podman. Отдельные стрелки показывают сборку образа, запуск процесса и доставку HTTP-запроса к приложению. Щелчок открывает интерактивную карту.](/images/docker-podman-atlas/overview.svg)](/images/docker-podman-atlas/overview.html)

- **Наведите курсор на блок.** Карта подсветит входящие и исходящие связи. При наведении или фокусе можно увидеть роль компонента.
- **Переключите «Статику» на «Динамику».** По стрелкам пойдут световые сигналы. Они иллюстрируют направление связей. Скорость анимации условная.
- **Щёлкните по блоку с угловой меткой.** Откроется отдельная схема. Кнопка «Назад» вернёт на обзор. Alt+клик открывает карточку на текущей карте. Для перехода к узлу с клавиатуры используйте Tab.
- **Откройте «Маршрут» → «HTTP-клиент» → «Приложение».** Выделится цепочка от `curl` до слушающего процесса. Кнопка «Проход» проиграет её по шагам.

| Что хотите проследить | Детальная схема |
| --- | --- |
| Как Docker обрабатывает `run` | [Docker API, dockerd, containerd и runc](/images/docker-podman-atlas/docker.html) |
| Кто следит за процессом после выхода Podman CLI | [Libpod, conmon и OCI runtime](/images/docker-podman-atlas/podman.html) |
| Как из Containerfile получаются слои и манифест | [Сборка, registry и rootfs](/images/docker-podman-atlas/images.html) |
| Как запрос проходит через host port и где участвует DNS | [Публикация порта и сеть](/images/docker-podman-atlas/network.html) |
| Что переживёт удаление контейнера | [Слой записи, том, bind mount и tmpfs](/images/docker-podman-atlas/storage.html) |
| Кто задаёт ограничения процесса и права движка | [Rootless и изоляция](/images/docker-podman-atlas/security.html) |
| Как процессы в Podman pod делят localhost | [Pod и общий namespace](/images/docker-podman-atlas/pods.html) |
| Кто поднимает сервис после перезагрузки | [Compose, Quadlet и systemd](/images/docker-podman-atlas/operations.html) |

Основная архитектура показана для Linux. Docker Desktop и Podman Machine на macOS или Windows помещают Linux-движок в VM. В этом случае `127.0.0.1` на рабочей станции, на Linux-хосте и внутри контейнера — три разных точки. Доступ через `localhost` на рабочей станции зависит от того, как конкретный Desktop или VM перенаправляет порт. [Сеть Docker Desktop](https://docs.docker.com/desktop/features/networking/) · [Podman Machine](https://docs.podman.io/en/stable/markdown/podman-machine.1.html)

## 1. От команды run до процесса

### Docker

1. **Docker CLI находит endpoint.** Контекст может указывать на локальный Unix-сокет, на Desktop или на другой хост по SSH. Поэтому два похожих вывода `docker ps` могут описывать разные машины.
2. **`dockerd` принимает запрос.** Он проверяет параметры, подготавливает сеть и монтирования, ведёт конфигурацию объекта контейнера. Если нужного образа нет, вступает в действие политика pull.
3. **`containerd` управляет задачей.** Обычный путь запуска идёт через containerd shim. Docker Engine по умолчанию использует `runc` как OCI runtime, допускает другие runtime и умеет подключать альтернативные shim. В новых версиях есть экспериментальный режим, в котором сервер containerd встроен в процесс `dockerd`. На карте показана обычная отдельная служба.
4. **OCI runtime запускает приложение.** Он применяет OCI-конфигурацию и создаёт процесс с заданной изоляцией. Shim остаётся для сопровождения задачи. Runtime, shim и `dockerd` отвечают за разные части жизненного цикла. [Docker contexts](https://docs.docker.com/engine/manage-resources/contexts/) · [Docker runtime](https://docs.docker.com/engine/daemon/alternative-runtimes/) · [containerd Runtime v2](https://github.com/containerd/containerd/blob/main/core/runtime/v2/README.md) · [Embedded containerd](https://docs.docker.com/engine/daemon/embedded-containerd/)

### Podman

1. **На Linux локальная команда входит в Libpod.** Она читает свою конфигурацию, подготавливает контейнер и сохраняет его состояние. Постоянный API-сервис для этого сценария не нужен.
2. **`conmon` сопровождает контейнер.** Подстраховывает его жизненный цикл между движком и OCI runtime, ведёт ввод и вывод, фиксирует завершение. При `podman run -d` оболочка получает управление обратно, а приложение продолжает работать.
3. **OCI runtime создаёт процесс.** Это может быть `crun` или `runc`. Фактическое значение показывает `podman info`.
4. **Удалённый режим добавляет API.** `podman system service` предоставляет нативный Libpod API и совместимый с Docker API слой. Сокет может активироваться через systemd. В macOS и Windows клиент обычно обращается к сервису Podman внутри Linux VM. [Podman](https://docs.podman.io/en/stable/markdown/podman.1.html) · [conmon](https://github.com/containers/conmon) · [Podman API service](https://docs.podman.io/en/stable/markdown/podman-system-service.1.html)

`run` совмещает создание и старт. Если нужно изучить границу, выполните `create`, затем `inspect` и только потом `start` на одном движке. До `start` конфигурация уже существует, а процесс приложения ещё не запущен. `exec` запускает дополнительный процесс в работающем контейнере. `stop` посылает настроенный сигнал завершения и по истечении таймаута может завершить контейнер принудительно. Exec-форма `CMD ["httpd", "..."]` запускает сервер напрямую, без промежуточной оболочки. В лабораторной PID 1 занимает минимальный init-процесс. Он передаёт SIGTERM серверу и собирает завершившиеся дочерние процессы. При проверке BusyBox без init в роли PID 1 дождался принудительного завершения вместо выхода по SIGTERM. [Docker CLI create](https://docs.docker.com/reference/cli/docker/container/create/) · [Dockerfile CMD и ENTRYPOINT](https://docs.docker.com/reference/dockerfile/#entrypoint) · [Docker run и init](https://docs.docker.com/reference/cli/docker/container/run/#init) · [Podman run и init](https://docs.podman.io/en/stable/markdown/podman-run.1.html#init)

## 2. От Containerfile до конкретного образа

Сборщик получает рецепт и **контекст**. `COPY index.html /www/index.html` берёт файл из контекста. В архиве `.dockerignore` и `.containerignore` разрешают передать только файлы сборки. Это упрощает аудит на CI, особенно когда рядом лежат конфиги, Git-метаданные и артефакты.

| Что лежит в registry | Что это даёт |
| --- | --- |
| Тег, например `1.37.0` | Удобное имя. Владелец репозитория может переназначить тег |
| OCI image index или Docker manifest list | Список ссылок на варианты образа для разных платформ |
| Манифест платформы | Ссылки на конфигурацию и слои конкретного варианта |
| Digest `sha256:…` | Идентификатор содержимого. Ссылка на digest индекса по-прежнему позволяет выбирать подходящую платформу |
| Blob | Хранимый по digest объект, например слой или конфигурация |

Docker Buildx использует BuildKit. `podman build` использует возможности Buildah. Шаги из простого Containerfile переносятся, параметры кеширования, экспорт и возможности синтаксиса стоит сверять с каждым сборщиком. У свежих установок Docker Engine 29+ containerd image store используется по умолчанию. При обновлении существующей установки может сохраниться старый storage driver. `docker info` и `podman info` покажут фактическую конфигурацию. [Docker Build](https://docs.docker.com/build/concepts/overview/) · [Podman build](https://docs.podman.io/en/stable/markdown/podman-build.1.html) · [OCI image index](https://github.com/opencontainers/image-spec/blob/main/image-index.md) · [OCI manifest](https://github.com/opencontainers/image-spec/blob/main/manifest.md) · [Docker containerd image store](https://docs.docker.com/engine/storage/containerd/)

В CI используйте закреплённый базовый образ, публикуйте результат и передавайте в deploy ссылку на **digest результата**. Сверяйте происхождение образа, сканируйте его и обновляйте закреплённую версию контролируемым ревью. Секреты сборки передавайте через secret mount. При копировании секрета в образ удаление файла следующей инструкцией может оставить его в предыдущем слое. [Docker build secrets](https://docs.docker.com/build/building/secrets/) · [Podman build и `--secret`](https://docs.podman.io/en/stable/markdown/podman-build.1.html)

## 3. Как запрос проходит от хоста

Возьмём `--publish 127.0.0.1:18080:8080`. Левая часть относится к хосту движка, правая — к приложению в контейнере. `EXPOSE 8080/tcp` в Containerfile документирует ожидаемый порт. Для доступа с хоста мы задаём публикацию явно. Сервер слушает `0.0.0.0:8080` внутри контейнера. Если привязать его только к loopback контейнера, подключение к адресу контейнера на интерфейсе сети обычно не дойдёт до слушающего сокета. [Публикация портов Docker](https://docs.docker.com/engine/network/port-publishing/) · [Dockerfile EXPOSE](https://docs.docker.com/reference/dockerfile/#expose) · [Podman publish](https://docs.podman.io/en/stable/markdown/podman-run.1.html)

**Типовой rootful Linux bridge.** Клиент открывает TCP-соединение к адресу и порту публикации. Опубликованный порт обслуживается правилами перенаправления и фильтрации либо прокси, в зависимости от движка и конфигурации. Дальше пакет идёт к интерфейсу контейнера через bridge и veth, попадает в его сетевой namespace и передаётся HTTP-серверу. Обратный трафик учитывает правила трансляции соединения или путь прокси. При изучении firewall сначала выясните, создаёт ли движок правила через iptables либо nftables. Само наличие или отсутствие слушающего процесса в `ss` на хосте не объясняет публикацию, реализованную правилами ядра. [Docker bridge](https://docs.docker.com/engine/network/drivers/bridge/) · [Пакетная фильтрация Docker](https://docs.docker.com/engine/network/packet-filtering-firewalls/) · [Netavark](https://github.com/containers/netavark)

**Rootless и Desktop.** В Docker rootless свой сетевой слой создаётся через RootlessKit. В Podman режимы вроде `pasta` и пользовательская bridge-сеть могут предъявлять разную конфигурацию и давать разное поведение исходного адреса клиента. В Desktop добавляется граница VM и перенаправление между хостом и VM. Ориентируйтесь на `info`, `inspect`, фактический TCP-тест и логи приложения. [Docker rootless](https://docs.docker.com/engine/security/rootless/) · [Сеть Podman](https://docs.podman.io/en/stable/markdown/podman-network.1.html) · [Сетевые параметры Podman](https://docs.podman.io/en/stable/markdown/podman-create.1.html)

### Запрос из соседнего контейнера

В пользовательской bridge-сети сосед идёт на `http://atlas-web:8080/`. Сначала резолвер получает адрес по имени; затем HTTP открывает TCP-соединение с этим адресом и **портом контейнера**. Опубликованный порт `18080` в этом пути не участвует. Docker поддерживает DNS имён в пользовательской bridge-сети. Podman использует Netavark и, если включён DNS сети, aardvark-dns. Слабое место любого примера с IP из `inspect` — адрес может измениться при замене контейнера. Имя или сетевой alias оставляет маршрут читаемым. [DNS в Docker bridge](https://docs.docker.com/engine/network/drivers/bridge/) · [DNS в Podman](https://docs.podman.io/en/stable/markdown/podman-network.1.html) · [Aardvark DNS](https://github.com/containers/aardvark-dns)

## 4. Где живут файлы

| Место записи | Что происходит при замене контейнера |
| --- | --- |
| Слой записи rootfs | При удалении контейнера изменения исчезают. При обычном stop/start того же экземпляра остаются |
| Именованный том | Новый контейнер увидит данные, если подключить тот же том в том же движке и контексте |
| Bind mount | Новый контейнер увидит каталог хоста при сохранённых пути, правах и нужной метке |
| tmpfs | Записи исчезнут при остановке контейнера или размонтировании |

Mount закрывает файлы образа в своей точке монтирования. С пустым томом движок также может перенести в него существующее содержимое каталога согласно настройкам. В лабораторной файл пишется в подготовленный том отдельной командой. HTTP-контейнер получает том только для чтения и отдаёт файл после замены. Тома Docker и rootless Podman имеют независимые метаданные, даже если их имена совпадают. Для миграции стейтфул-сервиса восстановите согласованный бэкап и проверьте UID/GID, метки SELinux и чтение данных новым process UID. [Docker volumes](https://docs.docker.com/engine/storage/volumes/) · [Docker bind mounts](https://docs.docker.com/engine/storage/bind-mounts/) · [Podman volumes](https://docs.podman.io/en/stable/markdown/podman-volume-create.1.html)

## 5. От чего защищает rootless

**Rootless** ограничивает полномочия движка и его задач на хосте. User namespace отображает UID/GID контейнера в диапазоны, доступные обычному пользователю. **Ненулевой UID процесса** задаёт, что приложение может делать уже внутри контейнера. Поэтому можно запустить rootless-движок и дополнительно задать `USER 65532:65532`.

- `cap_drop: [ALL]` уменьшает набор полномочий приложения. Для внутреннего порта 8080 в примере дополнительные capabilities не нужны.
- `no-new-privileges` блокирует получение новых полномочий при `execve`. Держите в силе штатные профили seccomp и LSM.
- `read_only` ограничивает запись в rootfs. В доступные на запись тома или tmpfs процесс по-прежнему может писать при подходящих правах.
- Cgroups ограничивают CPU, память и число процессов. Для rootless на Linux важна делегация контроллеров. Если ограничения недоступны, скрипт покажет ошибку вместо запуска ослабленной конфигурации.
- Rootful Docker socket даёт полномочия управления всем демоном. Rootless Podman API даёт управление контейнерами пользователя и возможности его учётной записи. Сокеты выдавайте только тем инструментам, которым действительно нужно управление движком. [Docker rootless](https://docs.docker.com/engine/security/rootless/) · [Docker daemon attack surface](https://docs.docker.com/engine/security/) · [Podman rootless](https://docs.podman.io/en/stable/markdown/podman.1.html) · [Безопасность Podman API](https://docs.podman.io/en/stable/markdown/podman-system-service.1.html)

## 6. Pod, Compose и Quadlet

У Podman pod есть общий сетевой namespace при стандартной настройке. В нём HTTP-сервер, слушающий `:8080`, доступен второму контейнеру по `127.0.0.1:8080`. Оба процесса видят один набор портов, поэтому попытка занять одинаковый адрес и порт приведёт к конфликту. Управление контейнерами внутри pod остаётся на данном хосте. Порт публикуют для pod. Обмениваться файлами участники могут через явно подключённый том. [Podman pod create](https://docs.podman.io/en/stable/markdown/podman-pod-create.1.html)

Проверить это можно с тем же образом из каталога `lab/`. Второй контейнер обращается к серверу по loopback pod, а `curl` на хосте использует опубликованный порт.

```bash
(
  set -e
  image=localhost/docker-podman-atlas:lab
  podman build -f Containerfile -t "$image" .
  pod=$(podman pod create --publish 127.0.0.1:18082:8080)
  trap 'podman pod rm -f "$pod"' EXIT
  podman run -d --init --pod "$pod" --pull=never --read-only --cap-drop=ALL \
    --security-opt=no-new-privileges "$image"
  curl --noproxy '*' --retry 5 --retry-connrefused --fail http://127.0.0.1:18082/
  podman run --rm --pod "$pod" --pull=never --read-only --cap-drop=ALL \
    --security-opt=no-new-privileges "$image" wget -T 5 -qO- http://127.0.0.1:8080/
)
```

| Вариант | Что берёт на себя | Что проверить |
| --- | --- | --- |
| Docker Compose | Создаёт и обновляет контейнеры, сети и тома проекта через Docker Engine | Проект и контекст, healthcheck, зависимости и политика перезапуска |
| Podman Compose | Вызывает внешний Compose-провайдер, например `docker-compose` или `podman-compose` | Какой provider выбран и какие свойства файла он поддерживает |
| Podman Quadlet | Генерирует службы systemd из `.container`, `.pod`, `.network` и других деклараций | macOS/Windows требуют Linux-гостя, user unit требует нужного user manager и cgroups v2 |

Для переносимого стека на Docker и в CI удобен Compose. Если сервис закреплён за одним Linux-хостом с Podman и уже эксплуатируется через systemd, Quadlet даёт тот же привычный цикл деплоя и диагностики: `systemctl --user`, зависимости юнитов и journal. В Quadlet за повторный запуск процесса отвечает systemd. В Compose это часто restart policy движка. Неуспех healthcheck и завершение PID 1 — разные события. Автоматическое восстановление после health failure требует отдельной настройки. [Compose services](https://docs.docker.com/reference/compose-file/services/) · [Podman Compose](https://docs.podman.io/en/stable/markdown/podman-compose.1.html) · [Podman Quadlet](https://docs.podman.io/en/stable/markdown/podman-systemd.unit.5.html)

## 7. Лабораторная

[Скачайте архив](/downloads/docker-podman-atlas.zip) и распакуйте его. В `lab/` находятся Containerfile, HTTP-страница, smoke-скрипт и две декларации сервиса. Для полного прогона нужна Linux-среда с доступным движком, поддержкой ограничений ресурсов и `curl`. Docker Desktop и Podman Machine позволяют повторить проверки, если пробрасывают loopback-порт из VM. Учебный HTTP работает только на локальном адресе. Скрипт проверяет ответ приложения, чтение по DNS-алиасу из контейнера, UID/GID, read-only rootfs, остановку по SIGTERM и сохранность файла после замены контейнера. При выходе он убирает созданные контейнер, локальный тег, сеть и том.

```bash
cd lab
bash smoke.sh docker
bash smoke.sh podman

# Если порт занят, выберите свободный локальный порт.
ATLAS_PORT=28081 bash smoke.sh podman
```

Скрипт сначала запускает отдельный контейнер без сети. Тот записывает `/www/data/status.txt` в свежий том и завершается. Затем HTTP-контейнер монтирует том с `:ro`. С хоста скрипт читает `/data/status.txt`, проверяет публикацию и проверяет DNS через отдельного клиента в общей сети. В конце он сохраняет первый ID, создаёт второй контейнер с тем же томом и повторяет HTTP-проверку. Успех означает, что пережили замену **данные на томе**.

### Docker Compose

```bash
docker compose --project-name atlas-web config --quiet
docker compose --project-name atlas-web up --build --wait
curl --noproxy '*' --fail http://127.0.0.1:18080/
docker compose --project-name atlas-web ps
docker compose --project-name atlas-web down
```

`--wait` дожидается состояния, которое сообщает движок, а отдельный `curl` проверяет пользовательский путь. Порт можно переопределить через `ATLAS_PORT`. Повторный запуск использует тот же Compose project name и сверяет существующие ресурсы.

### Podman Quadlet

На Linux выполните от имени пользователя, который будет запускать сервис. При использовании Podman Machine выполните в Linux-госте из каталога, которому доступны файлы лабораторной.

```bash
podman build -f Containerfile -t localhost/docker-podman-atlas:lab .
install -D -m 0644 atlas-web.container "$HOME/.config/containers/systemd/atlas-web.container"
systemctl --user daemon-reload
systemctl --user start atlas-web.service
systemctl --user status atlas-web.service
curl --noproxy '*' --retry 5 --retry-connrefused --fail http://127.0.0.1:18081/
journalctl --user -u atlas-web.service -n 30 --no-pager
```

`[Install]` в `.container` подключает генерируемый сервис к нужному target. Для автоматического запуска после перезагрузки без интерактивного входа Linux-пользователя настройте linger согласно политике хоста. Для завершения лабораторной остановите юнит, уберите скопированный `.container` и выполните `systemctl --user daemon-reload`. Генерируемый юнит редактируется через исходный Quadlet. [Quadlet и поиск пользовательских юнитов](https://docs.podman.io/en/stable/markdown/podman-systemd.unit.5.html) · [loginctl enable-linger](https://www.freedesktop.org/software/systemd/man/latest/loginctl.html)

## 8. Диагностика по симптомам

| Симптом | Что проверить первым |
| --- | --- |
| CLI не подключается | `docker context show`, `docker info`, `podman system connection list`, `podman info`. Сверьте хост, сокет и rootless-пользователя |
| Состояние Created или Exited | `inspect` и поле `State`, exit code, `logs`. Проверьте `CMD`, пользователя, права на mount и лимит памяти |
| Контейнер Up, а с хоста connection refused | `engine port`, нужный адрес публикации, порт процесса в контейнере и проброс через VM. Подставьте `docker` или `podman` вместо `engine` |
| С хоста работает, по имени внутри сети нет | Общая пользовательская сеть, имя или alias, DNS этой сети и порт приложения |
| Работает на Docker, падает под rootless Podman | Mapping UID/GID, SELinux при bind mount, поддержка rootless cgroups, семантика порта и версия Compose-провайдера |
| После замены пустой каталог | Какой mount скрывает каталог, имя и источник тома, имя Compose-проекта, контекст или пользователь движка |
| Healthcheck зелёный, клиент не получает ответ | Healthcheck выполняется внутри контейнера. Отдельно проверьте опубликованный TCP-порт, входной proxy и фактический HTTP-маршрут |

Перед заменой движка на production-хосте повторите проверки на целевом Linux. Сравните digest и платформу образа, UID/GID, семантику restart, health, доступ к данным и сетевой путь. Для разработки можно оставить один Containerfile и один минимальный smoke-тест. Параметры жизненного цикла сервиса имеет смысл хранить рядом с выбранным супервизором.

