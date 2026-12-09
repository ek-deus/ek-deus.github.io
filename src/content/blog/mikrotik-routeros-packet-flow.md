---
title: 'Packet Flow на MikroTik: где искать пакет в firewall'
description: 'Цепочки input, forward и output, порядок dstnat и srcnat, новые соединения и влияние FastTrack.'
youtubeId: ''
pubDate: '2026-12-08'
tags: ['MikroTik', 'RouterOS', 'Сети', 'Firewall']
---

[Серия MikroTik RouterOS 7](/blog/mikrotik-routeros-practice/) · Выпуск 03

У клиента открывается HTTPS на сервере за маршрутизатором, а SSH на самом R1 недоступен. Эти два запроса проходят через разные цепочки. Для диагностики достаточно сначала выяснить адрес назначения после `dstnat`, затем проверить выбор маршрута и нужный счётчик.

## Путь маршрутизируемого IPv4-пакета

```text
Вход → prerouting / dstnat → решение маршрутизации → input → сервис R1
                                                  └→ forward → postrouting / srcnat → выход

Локальный процесс R1 → output → postrouting → выход
```

Схема сокращена до точек, которые нужны в этой проверке. Чистый L2-трафик внутри bridge может обрабатываться без IP firewall. При анализе L2 используйте VLAN-таблицу и учитывайте hardware offload.

## Два новых потока

На стенде оставьте действующие правила защиты и две разрешённые проверки. С `10.99.0.10` откройте SSH к `10.99.0.1`. Из USERS с `10.20.0.10` откройте тестовый HTTPS на `10.30.0.10`. Для второго теста понадобится L3-интерфейс USERS на R1, маршрут к удалённой сети и разрешение в обе стороны согласно выбранной политике соединений. В выводе сравните дельты счётчиков до и после каждого запроса.

```routeros
/ip firewall filter print stats where chain=input
/ip firewall filter print stats where chain=forward
/ip firewall nat print stats
/ip firewall connection print detail where protocol=tcp
/ip route print detail where dst-address=10.30.0.0/24
```

| Поток | Где искать |
| --- | --- |
| Новый SSH с MGMT на адрес R1 | `input`, разрешение для management-сети и IP service |
| Новый HTTPS через R1 к серверу | `forward`, активный маршрут, политика transit и обратный путь |
| Новый DNAT к серверу | Счётчик NAT для нового соединения, затем `forward` с адресом сервера |
| Ping, запущенный с R1 | Локальный `output`, исходный адрес и маршрут из контекста R1 |

NAT использует решение для первого пакета соединения. После смены правила сформируйте новый поток с другим исходным портом или дождитесь завершения старой записи conntrack. Не очищайте таблицу целиком ради одного теста. Проверяя DNAT, держите сервер в изолированном WAN-стенде и ограничьте разрешение известным тестовым источником.

## Когда счётчик растёт медленнее ожидаемого

FastTrack позволяет многим пакетам активного соединения обходить часть штатной обработки. Проверяйте флаг `F` в conntrack, счётчик первого пакета и сопоставимость теста до и после запуска диагностических инструментов. При необходимости исключите только тестовый поток из FastTrack на стенде и создайте новое соединение. Глобальное отключение в продуктиве может изменить загрузку CPU и исказить эксперимент.

- [Packet Flow in RouterOS — RouterOS Manual](https://manual.mikrotik.com/docs/firewall-and-quality-of-service/packet-flow-in-routeros/)
- [Connection tracking — RouterOS Manual](https://manual.mikrotik.com/docs/firewall-and-quality-of-service/connection-tracking/)

Дальше — [WireGuard: диагностика после handshake](/blog/mikrotik-routeros-wireguard-diagnostics/).
