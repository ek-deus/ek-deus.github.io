const scene = (title, takeaway, flow, code) => ({title, takeaway, flow, code});

export const episodes = [
  {
    id: 'safe-mode', label: 'Safe Mode', article: 'safe-mode', accent: '#7df0bb',
    title: 'Как менять MikroTik с откатом',
    shortTitle: 'Как проверить откат Safe Mode',
    main: [
      scene('Сессия открыта. Новый вход работает?', 'Проверяйте доступ отдельным подключением.', ['Консоль A', 'Изменение', 'Сессия B']),
      scene('Зафиксируйте исходное состояние', 'Экспорт для сравнения. Backup для восстановления.', ['Версия', 'Экспорт', 'Хранилище'],
        '/system resource print\n/export file=before-maintenance'),
      scene('Проверьте импорт на снимке', 'dry-run проверяет синтаксис.', ['Снимок CHR', 'dry-run', 'Полный прогон'],
        '/import file-name=change.rsc verbose=yes dry-run'),
      scene('Включите Safe Mode', 'Ctrl+X → приглашение <SAFE>.', ['Терминал A', '<SAFE>', 'Тестовый список'],
        '/interface list add name=LAB-SAFE-MODE'),
      scene('Проверьте откат и фиксацию', 'Ctrl+D откатывает. Ctrl+X фиксирует.', ['Ctrl+D', 'Чтение в B', 'Ctrl+X'],
        '/interface list print where name="LAB-SAFE-MODE"'),
      scene('Приёмка изменения', 'Новый сеанс плюс прикладная проверка.', ['Новый вход', 'Тест сервиса', 'Фиксация']),
    ],
    short: [
      scene('Терминал ещё открыт?', 'Откройте новую сессию.', ['Сессия A', 'Новый вход']),
      scene('Ctrl+X → <SAFE>', 'Внесите одно тестовое изменение.', ['Сейф-мод', 'Один объект']),
      scene('Ctrl+D → откат', 'Ctrl+X фиксирует изменения.', ['Откат', 'Повторный print']),
    ],
  },
  {
    id: 'bridge-vlan', label: 'Bridge VLAN Filtering', article: 'bridge-vlan', accent: '#69e6ff',
    title: 'Trunk, access и порт CPU на MikroTik',
    shortTitle: 'Почему VLAN доходит до trunk, но не до CPU',
    main: [
      scene('Один bridge, две VLAN', 'USERS и MGMT разделены на L2.', ['USERS 20', 'br-lan', 'MGMT 99']),
      scene('Разберите роли портов', 'Trunk несёт теги. Access классифицирует untagged.', ['ether2 · trunk', 'ether3 · 20', 'ether4 · 99']),
      scene('Добавьте путь к CPU', 'br-lan получает tagged VLAN 99.', ['ether4', 'br-lan / CPU', 'vlan99-mgmt'],
        'vlan-ids=99 tagged=br-lan,ether2 untagged=ether4'),
      scene('Фильтрация включается последней', 'Начните из консоли в Safe Mode.', ['Матрица', 'Safe Mode', 'vlan-filtering=yes'],
        '/interface bridge vlan print detail'),
      scene('Проверьте и разрешения, и запреты', 'Два положительных и один отрицательный тест.', ['MGMT → R1', 'USERS → trunk', 'Tagged 99 → drop']),
      scene('Проверьте аппаратный путь', 'На физическом устройстве смотрите флаг H.', ['Модель', 'Switch chip', 'Флаг H'],
        '/interface bridge port print where bridge=br-lan'),
    ],
    short: [
      scene('Trunk работает, WinBox молчит?', 'Проверьте членство CPU.', ['Trunk · OK', 'CPU ?']),
      scene('br-lan в tagged для VLAN 99', 'Проверьте VLAN-интерфейс поверх bridge.', ['VLAN 99', 'br-lan / CPU']),
      scene('Проверьте новый вход', 'Сверьте current-tagged и правила input.', ['Таблица VLAN', 'Новая сессия']),
    ],
  },
  {
    id: 'packet-flow', label: 'Packet Flow', article: 'packet-flow', accent: '#c4b6ff',
    title: 'Где искать пакет в firewall RouterOS',
    shortTitle: 'INPUT или FORWARD за 30 секунд',
    main: [
      scene('Один роутер, два запроса', 'Назначение определяет цепочку.', ['SSH к R1', 'Маршрутизация', 'HTTPS за R1']),
      scene('Сначала dstnat, затем маршрут', 'Смотрите адрес после трансляции.', ['prerouting', 'dstnat', 'route lookup']),
      scene('Локальный и транзитный пути', 'input → R1. forward → другой узел.', ['input', 'RouterOS', 'forward']),
      scene('Сравните дельты счётчиков', 'Один новый поток, один замер до и после.', ['Снимок A', 'Новый запрос', 'Снимок B'],
        '/ip firewall filter print stats where chain=forward'),
      scene('Новый NAT требует нового потока', 'Ищите запись conntrack и флаг F.', ['NAT', 'conntrack', 'FastTrack'],
        '/ip firewall connection print detail where protocol=tcp'),
      scene('Зафиксируйте путь пакета', 'Назначение → маршрут → цепочка → ответ.', ['Адрес', 'Правило', 'Обратный путь']),
    ],
    short: [
      scene('Куда направлен пакет?', 'Проверьте адрес после dstnat.', ['dstnat', 'Решение маршрута']),
      scene('К роутеру → input', 'К серверу через роутер → forward.', ['input · R1', 'forward · сервер']),
      scene('Проверьте новый поток', 'Сравните дельту счётчика правила.', ['Новый запрос', 'Счётчик']),
    ],
  },
  {
    id: 'wireguard', label: 'WireGuard site-to-site', article: 'wireguard-diagnostics', accent: '#ffd18b',
    title: 'Handshake есть, HTTPS не открывается',
    shortTitle: 'WireGuard: handshake есть, а доступа нет',
    main: [
      scene('Handshake есть. Где HTTPS?', 'Разделите три уровня проверки.', ['Внешний UDP', 'Туннель', 'Приложение']),
      scene('Проверьте внешний UDP', 'Смотрите возраст handshake, endpoint и RX/TX.', ['Endpoint', 'Handshake', 'RX / TX'],
        '/interface wireguard peers print detail where interface=wg-site'),
      scene('Сверьте allowed-address и маршруты', 'У каждого пира свой непересекающийся префикс.', ['LAN R1', 'wg-site', 'LAN R2']),
      scene('Проверьте туннельный адрес', 'Ping между роутерами проверяет путь до R2.', ['10.200.0.1', 'wg-site', '10.200.0.2'],
        '/ping address=10.200.0.2 src-address=10.200.0.1 count=3'),
      scene('Воспроизведите разрыв обратного пути', 'Отключите только маршрут R2 → USERS.', ['SYN → сервер', 'SYN-ACK', 'Обратный маршрут ?']),
      scene('Проверяйте сервис из нужной сети', 'Правило: источники, назначения и TCP 443.', ['USERS', 'forward', 'HTTPS /health']),
    ],
    short: [
      scene('Handshake свежий?', 'Проверьте запрос из LAN.', ['Handshake · OK', 'HTTPS ?']),
      scene('Как возвращается ответ?', 'Проверьте маршрут с R2 к сети клиента.', ['R2', 'LAN клиента']),
      scene('Новый запрос на TCP 443', 'Сверьте forward и ответ сервера.', ['forward', '/health']),
    ],
  },
  {
    id: 'dual-wan', label: 'Dual WAN', article: 'dual-wan', accent: '#ffb991',
    title: 'Failover при поднятом Ethernet',
    shortTitle: 'Почему running на WAN не проверяет интернет',
    main: [
      scene('Линк поднят, трафик пропал', 'Отказ за первым шлюзом.', ['R1', 'Шлюз · OK', 'Upstream ×']),
      scene('У каждого WAN собственный probe', 'Два маршрута /32 через разные шлюзы.', ['WAN1 · .11', 'Раздельные пути', 'WAN2 · .22']),
      scene('Рекурсия и приоритет', 'Host scope 10 → default target-scope 11.', ['Host /32', 'Default route', 'immediate-gw'],
        '/ip route print detail where dst-address=0.0.0.0/0'),
      scene('Отказ без отключения порта', 'Оставьте Ethernet и ближайший шлюз живыми.', ['WAN1 running', 'Probe ×', 'WAN2 active']),
      scene('Новые и старые сессии', 'Измеряйте их отдельно.', ['Новый запрос', 'NAT', 'Старый TCP']),
      scene('Восстановите WAN1 и проверьте возврат', 'Повторите тест с новым соединением.', ['Probe · OK', 'WAN1 active', 'HTTPS · OK']),
    ],
    short: [
      scene('WAN1 running, интернета нет?', 'Шлюз может отвечать при отказе выше.', ['Линк · OK', 'Upstream ×']),
      scene('Своя проверка на каждом WAN', 'Закрепите каждый probe маршрутом /32.', ['Probe A → WAN1', 'Probe B → WAN2']),
      scene('Проверьте новое соединение', 'Маршрут и HTTPS измеряйте отдельно.', ['WAN2 active', 'Новый HTTPS']),
    ],
  },
  {
    id: 'traffic', label: 'Torch и Packet Sniffer', article: 'traffic-diagnostics', accent: '#90e4e1',
    title: 'Как найти пропавший TCP-ответ',
    shortTitle: 'Один SYN на двух точках захвата',
    main: [
      scene('Клиент видит тайм-аут', 'Локализуйте последний видимый запрос.', ['Клиент', 'R1 / R2', 'Сервер']),
      scene('Сначала маршрут и счётчики', 'Сравните показания до и после.', ['Маршрут', 'forward', 'conntrack'],
        '/ip firewall filter print stats where chain=forward'),
      scene('Torch на границе USERS', 'Проверьте пару адресов и направление.', ['USERS', 'Torch', 'RX / TX'],
        '/tool torch interface=vlan20-users ip-protocol=tcp port=443'),
      scene('Sniffer на туннеле или сервере', 'Сопоставьте направление, адреса и время.', ['SYN →', 'wg-site', '← SYN-ACK'],
        '/tool sniffer quick interface=wg-site ip-protocol=tcp port=443'),
      scene('Запрос виден. Ответ вышел?', 'Проверьте listener и обратный путь.', ['SYN', 'Listener', 'SYN-ACK']),
      scene('Учитывайте FastTrack и switch chip', 'Повторите проверку вне точки наблюдения CPU.', ['FastTrack', 'CPU visibility', 'Host capture']),
    ],
    short: [
      scene('HTTPS зависает?', 'Создайте одно новое TCP-соединение.', ['Клиент', 'Сервер']),
      scene('Найдите SYN в двух точках', 'Сопоставьте адреса и направление.', ['SYN · USERS', 'SYN · сервер']),
      scene('SYN-ACK вышел с сервера?', 'Если вышел, проследите обратный путь.', ['SYN-ACK', 'Обратный путь']),
    ],
  },
];

export const fps = 30;
export const formats = {
  main: {width: 1920, height: 1080},
  short: {width: 1080, height: 1920},
};
