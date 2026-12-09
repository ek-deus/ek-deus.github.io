---
title: 'MikroTik RouterOS 7 на практике'
description: 'Шесть лабораторных работ по эксплуатации MikroTik: Safe Mode, VLAN, firewall, WireGuard, два WAN и диагностика трафика.'
youtubeId: ''
pubDate: '2026-12-08'
tags: ['MikroTik', 'RouterOS', 'Сети']
---

Серия разбирает эксплуатацию пограничного маршрутизатора по наблюдаемым признакам: состоянию маршрута, счётчику правила, handshake, новому TCP-соединению. В каждом выпуске есть условия воспроизведения, критерий успеха и способ возврата к исходному состоянию.

## Выпуски

| Выпуск | Практика | Критерий проверки |
| --- | --- | --- |
| [01. Safe Mode и откат](/blog/mikrotik-routeros-safe-mode/) | Применить небольшое изменение и проверить rollback | Новая сессия управления доступна, тестовое изменение исчезло при откате |
| [02. Bridge VLAN Filtering](/blog/mikrotik-routeros-bridge-vlan/) | Развести USERS и MGMT, проверить trunk, access и CPU port | Каждый порт принимает ожидаемые кадры, управление доступно из MGMT |
| [03. Packet Flow и firewall](/blog/mikrotik-routeros-packet-flow/) | Разделить локальный и транзитный трафик | Новые соединения попали в ожидаемые цепочки |
| [04. Диагностика WireGuard](/blog/mikrotik-routeros-wireguard-diagnostics/) | Разобрать случай «handshake есть, сервиса нет» | TCP-сервис на удалённом узле доступен по разрешённому маршруту |
| [05. Dual WAN и failover](/blog/mikrotik-routeros-dual-wan/) | Смоделировать отказ upstream при поднятом линке | Новый трафик выходит по WAN2 и возвращается на WAN1 после восстановления |
| [06. Torch и Packet Sniffer](/blog/mikrotik-routeros-traffic-diagnostics/) | Найти границу, за которой пропадает TCP-ответ | Два наблюдения локализовали проблемный участок |

## Стенд

```text
                           WAN1 emulator ─── upstream A
                          /
USERS ── access VLAN 20 ─ R1 (RouterOS 7) ─── WG ─── R2 ─── remote LAN
MGMT  ── access VLAN 99 ─/          \
                                    WAN2 emulator ─── upstream B
```

Для виртуального варианта подойдут два CHR, изолированные виртуальные сети и Linux-узлы. Нужна консоль гипервизора, чтобы продолжить работу при потере сети. Дополнительный LAN-порт R1 используется как trunk. В выпуске про VLAN поведение аппаратного offload и флаг `H` проверяются на физическом MikroTik подходящей модели.

| Сегмент | Адресный план |
| --- | --- |
| USERS / VLAN 20 | `10.20.0.0/24`, R1 `10.20.0.1` |
| MGMT / VLAN 99 | `10.99.0.0/24`, R1 `10.99.0.1`, админ `10.99.0.10` |
| WireGuard | R1 `10.200.0.1/30`, R2 `10.200.0.2/30` |
| Удалённая LAN | `10.30.0.0/24`, тестовый сервер `10.30.0.10:443` |
| Плечи WAN | `192.0.2.0/24` и `198.51.100.0/24` в изолированной сети |

Перед серией сохраните снимки CHR и версию RouterOS. Адреса TEST-NET предназначены для примеров. Маршрутизацию к контрольным адресам в лаборатории обеспечивают эмуляторы провайдеров.

## Связанные материалы

- [WireGuard между Linux и MikroTik](/blog/wireguard-linux-mikrotik/)
- [Сетевой траблшутинг на Linux](/blog/network-troubleshooting/)
- [Packet Flow в руководстве RouterOS](https://manual.mikrotik.com/docs/firewall-and-quality-of-service/packet-flow-in-routeros/)
