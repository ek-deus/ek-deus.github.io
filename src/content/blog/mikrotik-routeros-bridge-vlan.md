---
title: 'Bridge VLAN Filtering на MikroTik: trunk, access и CPU port'
description: 'Матрица VLAN, типы кадров на портах, доступ к CPU и проверка hardware offload в RouterOS 7.'
youtubeId: ''
pubDate: '2026-12-08'
tags: ['MikroTik', 'RouterOS', 'Сети', 'VLAN']
---

[Серия MikroTik RouterOS 7](/blog/mikrotik-routeros-practice/) · Выпуск 02

Собираем один VLAN-aware bridge. Через trunk проходят VLAN 20 и 99. На access-порту USERS трафик приходит без тега и классифицируется по PVID 20. CPU получает VLAN 99 для управления. VLAN 20 изолирован на L2 от MGMT, и в этом выпуске для VLAN 20 на R1 нет L3-интерфейса.

## Матрица портов

| Интерфейс | Назначение | VLAN 20 | VLAN 99 |
| --- | --- | --- | --- |
| `ether2` | Trunk | Tagged | Tagged |
| `ether3` | USERS | Untagged / PVID 20 | — |
| `ether4` | MGMT | — | Untagged / PVID 99 |
| `br-lan` | CPU port | — | Tagged |

Пример предназначен для изолированного стенда с консолью. Проверьте, что `ether2–ether4` свободны и отсутствуют в других bridge. На устройстве с действующим bridge переносите порты по согласованной матрице с резервным доступом. До включения VLAN filtering проверьте правила L3 firewall, сервисы RouterOS и ограничения MAC WinBox, MAC Telnet и Neighbor Discovery. Тег на кадре сам по себе не ограничивает сервисы управления.

## Настройка

Выполните первый блок из консоли. На время подготовки оставьте кабели продуктива отключёнными. Для каждой VLAN с untagged-портами задайте отдельную строку.

```routeros
/interface bridge
add name=br-lan vlan-filtering=no protocol-mode=rstp frame-types=admit-only-vlan-tagged ingress-filtering=yes
/interface bridge port
add bridge=br-lan interface=ether2 frame-types=admit-only-vlan-tagged ingress-filtering=yes
add bridge=br-lan interface=ether3 pvid=20 frame-types=admit-only-untagged-and-priority-tagged ingress-filtering=yes
add bridge=br-lan interface=ether4 pvid=99 frame-types=admit-only-untagged-and-priority-tagged ingress-filtering=yes
/interface bridge vlan
add bridge=br-lan vlan-ids=20 tagged=ether2 untagged=ether3
add bridge=br-lan vlan-ids=99 tagged=br-lan,ether2 untagged=ether4
/interface vlan
add interface=br-lan name=vlan99-mgmt vlan-id=99
/ip address
add address=10.99.0.1/24 interface=vlan99-mgmt
```

В Safe Mode проверьте таблицу, а затем включите фильтрацию. Параметры `frame-types` и `ingress-filtering` применяются к VLAN-aware bridge после включения `vlan-filtering`. Сначала подключите администратора на `ether4` с адресом `10.99.0.10/24` и откройте новую сессию управления. Затем проверяйте trunk.

```routeros
/interface bridge vlan print detail where bridge=br-lan
/interface bridge set [find where name="br-lan"] vlan-filtering=yes
/interface bridge vlan print detail where bridge=br-lan
/interface bridge port print where bridge=br-lan
/interface bridge host print where bridge=br-lan
```

Поля `current-tagged` и `current-untagged` показывают фактическое членство. PVID может создавать динамические записи. Флаг `H` на физическом устройстве проверяйте вместе с моделью switch chip и набором включённых функций. В CHR этот тест показывает поведение VLAN, аппаратный путь нужно проверять на железе.

| Проверка | Ожидаемый результат |
| --- | --- |
| Админ на ether4 → 10.99.0.1 | Открывается разрешённый сервис управления |
| Клиент на ether3 → тестовый узел за trunk в VLAN 20 | Связь есть |
| Клиент на ether3 с tagged VLAN 99 | Доступ к MGMT через этот порт отсутствует |
| Управление через VLAN 99 со стороны trunk | Работает только по согласованной политике |

Если управление пропало, используйте консоль и откатите изменение в Safe Mode. Не переключайте `vlan-filtering` в `no` на включённой рабочей сети для быстрой диагностики: это снимает L2-изоляцию.

- [Bridging and Switching — RouterOS Manual](https://manual.mikrotik.com/docs/bridging-and-switching/)
- [Bridge VLAN Table — документация MikroTik](https://help.mikrotik.com/docs/spaces/ROS/pages/28606465/Bridge%20VLAN%20Table)

Дальше — [Packet Flow и firewall](/blog/mikrotik-routeros-packet-flow/).
