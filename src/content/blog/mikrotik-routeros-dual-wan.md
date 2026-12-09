---
title: 'Dual WAN на MikroTik: failover при живом линке'
description: 'Рекурсивные default routes, независимые контрольные адреса и испытание отказа провайдера в RouterOS 7.'
youtubeId: ''
pubDate: '2026-12-08'
tags: ['MikroTik', 'RouterOS', 'Сети', 'Маршрутизация']
---

[Серия MikroTik RouterOS 7](/blog/mikrotik-routeros-practice/) · Выпуск 05

WAN1 показывает `running` и отвечает на ARP, но дальше шлюза провайдера трафик не проходит. Используем два default route разной дистанции, каждый разрешается через собственный контрольный адрес. Для статических шлюзов это даёт переключение средствами маршрутизации. Netwatch пригодится, если решение должно зависеть от TCP или HTTP-пробы либо требует отдельного журнала событий.

## Топология стенда

| Плечо | Интерфейс | Адрес R1 | Шлюз | Контрольный адрес |
| --- | --- | --- | --- | --- |
| WAN1 | `ether1` | `192.0.2.2/24` | `192.0.2.1` | `203.0.113.11` |
| WAN2 | `ether5` | `198.51.100.2/24` | `198.51.100.1` | `203.0.113.22` |

Пример предполагает, что оба WAN-адреса уже назначены, а эмуляторы доставляют ICMP к своим probe-адресам. Для измерения прикладной доступности пригодится отдельный HTTPS-узел, доступный через оба эмулятора. Перед изменением найдите существующие default routes и их источники. Динамический default от DHCP/PPPoE с меньшей дистанцией перекроет этот план. Перенос рекурсии на динамические шлюзы требует отдельного управления маршрутами при смене lease или сессии.

## Маршруты

Добавьте маршруты из резервной сессии в Safe Mode, предварительно проверив отсутствие дублей и конфликтующих правил policy routing.

```routeros
/ip route
add dst-address=203.0.113.11/32 gateway=192.0.2.1 scope=10 comment="lab: probe WAN1"
add dst-address=203.0.113.22/32 gateway=198.51.100.1 scope=10 comment="lab: probe WAN2"
add dst-address=0.0.0.0/0 gateway=203.0.113.11 distance=1 target-scope=11 check-gateway=ping comment="lab: default WAN1"
add dst-address=0.0.0.0/0 gateway=203.0.113.22 distance=2 target-scope=11 check-gateway=ping comment="lab: default WAN2"
```

Host routes двигают каждый probe по своему плечу. `scope=10` делает их пригодными для разрешения шлюзов default route с `target-scope=11`. Проверьте `immediate-gw`: у активного WAN1 он должен указывать на `192.0.2.1%ether1`. Для выхода клиентов проверьте srcnat и firewall на обоих WAN. При статических адресах задавайте согласованный src-nat на каждом исходящем интерфейсе и ограничивайте его клиентскими сетями.

```routeros
/ip route print detail where dst-address=0.0.0.0/0
/routing nexthop print detail
/routing settings print
```

## Испытание отказа

1. С USERS отправляйте отдельные HTTPS-запросы с тайм-аутом. Зафиксируйте рабочий маршрут и egress на WAN1.
2. На эмуляторе A оборвите путь за первым шлюзом, оставив Ethernet и сам шлюз R1 доступными.
3. Сверьте время первого неуспешного запроса, перехода активного маршрута на WAN2 и первого успешного нового запроса. По возможности подтвердите источник или выходной интерфейс по логам эмулятора.
4. Восстановите путь A и повторите проверку возврата на WAN1. Дополнительно отключите физический линк в отдельном тесте.
5. Для отката верните исходный default route и удалите четыре маршрута по заранее проверенным комментариям либо восстановите снимок лаборатории.

Существующие NAT-сессии зависят от прежнего исходящего адреса и состояния conntrack. Выносите время восстановления **новых** соединений и поведение уже установленных сессий в разные метрики. Один внешний probe оценивает достижимость одной точки. В рабочей схеме выбирайте подходящие и независимые контрольные адреса, отдельно измеряйте доступность нужных приложений.

- [Failover (WAN Backup) — RouterOS Manual](https://manual.mikrotik.com/docs/high-availability-solutions/load-balancing/failover-wan-backup/)
- [Routing Decision — RouterOS Manual](https://manual.mikrotik.com/docs/user-guides/routing-and-networking-protocols/routing-decision/)
- [Netwatch — RouterOS Manual](https://manual.mikrotik.com/docs/diagnostics-monitoring-and-troubleshooting/netwatch/)

Дальше — [Torch и Packet Sniffer](/blog/mikrotik-routeros-traffic-diagnostics/).
