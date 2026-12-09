---
title: 'Настройка агрегации каналов (Link Aggregation / Bonding) на MikroTik: Отказоустойчивость и балансировка'
description: 'Настройка агрегации каналов (Link Aggregation / Bonding) на MikroTik: Отказоустойчивость и балансировка'
youtubeId: ''
pubDate: '2026-11-19'
tags: ['DevOps', 'Mikrotik', 'Proxmox', 'Ubuntu']
heroImage: ''
---

## Настройка агрегации каналов (Link Aggregation / Bonding) на MikroTik: Отказоустойчивость и балансировка

Агрегация каналов (Bonding) объединяет несколько физических интерфейсов в один логический. Это решает две ключевые инфраструктурные задачи:
1. **Увеличение пропускной способности (Throughput):** Суммирование скорости каналов (при правильном выборе режима и настройке коммутатора).
2. **Отказоустойчивость (High Availability):** Мгновенное переключение трафика на резервный линк при обрыве кабеля или сбое порта.

Разберём настройку bonding-интерфейсов в MikroTik с фокусом на best practices для RouterOS v7.

---

### 🔧 Ключевые параметры и выбор режима (Mode)

Выбор режима `mode` диктует логику работы и требования к сетевому оборудованию (коммутатору) на другом конце кабеля.

| Режим (Mode) | Описание и сценарии использования | Требования к коммутатору |
| :--- | :--- | :--- |
| **`active-backup`** | **Рекомендуемый для отказоустойчивости.** Один порт активен, остальные в резерве. При сбое активного происходит мгновенное переключение. | **Не требуются.** Работает с любым неуправляемым или управляемым свитчем. |
| **`802.3ad`** | **Рекомендуемый для пропускной способности.** Стандартный протокол LACP. Динамически агрегирует линки, распределяя трафик по хешу. | **Обязательны.** Коммутатор должен поддерживать и быть настроен на LACP (Link Aggregation Control Protocol). |
| **`balance-tlb`** | Адаптивная балансировка *исходящего* трафика в зависимости от загрузки порта. Входящий трафик идет только через активный порт. | Не требуются. |
| **`balance-alb`** | Как `balance-tlb`, но с балансировкой и *входящего* трафика (через ARP-переговоры). | Не требуются. |
| **`balance-xor`** | Балансировка на основе хеша MAC/IP-адресов (Layer 2/3/4). Похож на LACP, но без протокола согласования. | Желательна поддержка EtherChannel (без LACP). |
| **`balance-rr`** | Round-robin: пакеты отправляются поочередно по всем портам. **Не рекомендуется** для TCP-трафика из-за риска out-of-order доставки пакетов. | Требуется специальная настройка (редко используется). |
| **`broadcast`** | Дублирование всех пакетов на все порты. Только для специфических задач отказоустойчивости, не для баланса. | Не требуются. |

> ⚠️ **Critical Best Practice:** Для режимов, зависящих от состояния линка (`active-backup`, `balance-tlb`, `balance-alb`), **обязательно** задавайте параметр `mii-monitor-interval` (например, `100ms`). По умолчанию он может быть отключен (`0`), из-за чего роутер не узнает об обрыве кабеля до нескольких минут.

---

### 💡 Use Case 1: Отказоустойчивый WAN (Active-Backup)
Идеально для подключения к двум разным провайдерам или двум разным портам одного провайдера без участия LACP.

```routeros
# Создаем bonding-интерфейс
/interface bonding
add name=bonding-wan \
    mode=active-backup \
    slaves=ether1,ether2 \
    primary=ether1 \
    mii-monitor-interval=100ms \
    link-monitoring=mii \
    comment="WAN Failover Link"

# Назначаем IP-адрес (получаемый от провайдера или статический)
/ip address
add address=10.0.0.2/24 interface=bonding-wan network=10.0.0.0
```
*Примечание: Параметр `primary=ether1` гарантирует, что при восстановлении обоих линков трафик вернется на предпочтительный порт.*

---

### 💡 Use Case 2: Агрегация для внутренней сети / Серверной (802.3ad LACP)
Используется для подключения к серверу или управляемому коммутатору для увеличения пропускной способности (например, 2x1Gbps = 2Gbps).

```routeros
# Создаем LACP-агрегацию
/interface bonding
add name=bonding-lan \
    mode=802.3ad \
    slaves=ether3,ether4,ether5 \
    lacp-rate=1s \
    mii-monitor-interval=100ms \
    comment="Server Uplink LACP"

# Назначаем IP-адрес шлюза
/ip address
add address=192.168.10.1/24 interface=bonding-lan network=192.168.10.0
```
> ⚠️ **Важно:** На коммутаторе порты 3, 4 и 5 должны быть объединены в Port-Channel (EtherChannel) с режимом `active` или `passive` (LACP). Без этого bonding останется в статусе `no-link` или не будет передавать трафик.

---

### ⚙️ Завершающая настройка: NAT и Firewall
После создания bonding-интерфейса он ведет себя как обычный сетевой интерфейс. Если `bonding-wan` смотрит в интернет, необходимо настроить маскарадинг и правила фаервола, указывая **именно имя bonding-интерфейса**, а не физические порты.

```routeros
# 1. NAT (Masquerade) для выхода в интернет
/ip firewall nat
add action=masquerade chain=srcnat out-interface=bonding-wan comment="NAT for Bonding WAN"

# 2. Базовая защита (Drop invalid, accept established)
/ip firewall filter
add action=accept chain=forward connection-state=established,related,untracked
add action=drop chain=forward connection-state=invalid
add action=drop chain=input in-interface=bonding-wan comment="Drop external access to router"
```

---

### 🔍 Верификация и Troubleshooting

После настройки всегда проверяйте статус агрегации:

1. **Проверка статуса bonding:**
   ```routeros
   /interface bonding print detail
   ```
   *Ищите статус `link-status: ok` и активные `slaves`.*

2. **Проверка статуса LACP (только для mode=802.3ad):**
   ```routeros
   /interface bonding lacp print
   ```
   *Статус `actor` и `partner` должен быть `in-sync`. Если `partner` отсутствует, коммутатор не настроен на LACP.*

3. **Проверка мониторинга линков:**
   ```routeros
   /interface ethernet print where slave=yes
   ```
   *Убедитесь, что `status` показывает `running` для активных портов.*

---

`#MikroTik`, `#NetworkEngineering`, `#DevOps`, `#HighAvailability`, `#RouterOS`, `#СетеваяИнфраструктура`, `#LACP`, `#СистемноеАдминистрирование`, `#LinkAggregation`.

---