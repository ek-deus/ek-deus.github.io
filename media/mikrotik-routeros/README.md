# MikroTik RouterOS 7 на практике

Шесть выпусков на одном стенде. В каждом — статья с командами, горизонтальный учебный ролик и вертикальный Short с одним диагностическим приёмом. Видео без звуковой дорожки, с авторскими схемами, экранными командами и отдельными русскими субтитрами.

[Оглавление серии и схема стенда](../../src/content/blog/mikrotik-routeros-practice.md)

## Статьи и видео

| Выпуск | Статья | 16:9 | Short 9:16 |
| --- | --- | --- | --- |
| 01. Безопасные изменения | [Safe Mode](../../src/content/blog/mikrotik-routeros-safe-mode.md) | [MP4](out/01-safe-mode-main.mp4) · [сценарий](out/01-safe-mode-main.md) · [SRT](out/01-safe-mode-main.srt) | [MP4](out/01-safe-mode-short.mp4) · [сценарий](out/01-safe-mode-short.md) · [SRT](out/01-safe-mode-short.srt) |
| 02. Сегментация | [Bridge VLAN Filtering](../../src/content/blog/mikrotik-routeros-bridge-vlan.md) | [MP4](out/02-bridge-vlan-main.mp4) · [сценарий](out/02-bridge-vlan-main.md) · [SRT](out/02-bridge-vlan-main.srt) | [MP4](out/02-bridge-vlan-short.mp4) · [сценарий](out/02-bridge-vlan-short.md) · [SRT](out/02-bridge-vlan-short.srt) |
| 03. Фильтрация | [Packet Flow](../../src/content/blog/mikrotik-routeros-packet-flow.md) | [MP4](out/03-packet-flow-main.mp4) · [сценарий](out/03-packet-flow-main.md) · [SRT](out/03-packet-flow-main.srt) | [MP4](out/03-packet-flow-short.mp4) · [сценарий](out/03-packet-flow-short.md) · [SRT](out/03-packet-flow-short.srt) |
| 04. Туннели | [Диагностика WireGuard](../../src/content/blog/mikrotik-routeros-wireguard-diagnostics.md) | [MP4](out/04-wireguard-main.mp4) · [сценарий](out/04-wireguard-main.md) · [SRT](out/04-wireguard-main.srt) | [MP4](out/04-wireguard-short.mp4) · [сценарий](out/04-wireguard-short.md) · [SRT](out/04-wireguard-short.srt) |
| 05. Отказ канала | [Dual WAN](../../src/content/blog/mikrotik-routeros-dual-wan.md) | [MP4](out/05-dual-wan-main.mp4) · [сценарий](out/05-dual-wan-main.md) · [SRT](out/05-dual-wan-main.srt) | [MP4](out/05-dual-wan-short.mp4) · [сценарий](out/05-dual-wan-short.md) · [SRT](out/05-dual-wan-short.srt) |
| 06. Пакетная диагностика | [Torch и Packet Sniffer](../../src/content/blog/mikrotik-routeros-traffic-diagnostics.md) | [MP4](out/06-traffic-main.mp4) · [сценарий](out/06-traffic-main.md) · [SRT](out/06-traffic-main.srt) | [MP4](out/06-traffic-short.mp4) · [сценарий](out/06-traffic-short.md) · [SRT](out/06-traffic-short.srt) |

В `out/` рядом с каждым роликом находится JPG с первым кадром, сценарий с таймкодами и описанием для YouTube, а также субтитры SRT. MP4 содержат видеопоток H.264. Темы и экранные команды хранятся в [src/episodes.mjs](src/episodes.mjs). Тайминги и текст субтитров хранятся в [src/timing.json](src/timing.json).

## Сборка видео

Потребуются Node.js, npm, Python 3, FFmpeg и шрифты Arial и Courier New из macOS. Команды запускаются из этой папки.

```bash
npm ci
npm run prepare:materials
npm run studio
```

Для экспорта всех выпусков:

```bash
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
npm run render
```

Для экспорта одной пары:

```bash
npm run render -- safe-mode-main safe-mode-short
```

Remotion Studio воспроизводит эпизоды с сохранёнными таймингами. Экспорт растеризует тот же набор сцен через Pillow и собирает видео через FFmpeg. `out/` и промежуточные файлы генерируются локально и исключены из Git. MP4 лежат вне Astro `public/`. URL для встраивания появятся после размещения роликов на YouTube.

## Плейлисты из запроса

Ссылки с `list` открывают плейлист целиком. Названия восьми подборок сверены по странице канала, ещё два курса — по их страницам. Для структуры серии использованы примеры тематической разбивки в `firewall`, `theory`, `vpn` и коротких разборов в `short`. Плейлист `short` на канале содержит в том числе обычные ролики длиной несколько минут. Вертикальные видео этой серии спроектированы отдельно. Команды и поведение RouterOS проверялись по первичной документации, на которую ссылаются статьи.

| Плейлист | Что учтено |
| --- | --- |
| [Wi-Fi](https://www.youtube.com/playlist?list=PLg90hRDCH9A6zv7sVuQ4aBcN0hYu2QpQh) | Отдельная беспроводная ветка тем |
| [firewall](https://www.youtube.com/playlist?list=PLg90hRDCH9A5kf570Y_l8jIrB-9eROxXs) | Разбор цепочек, действий и FastTrack |
| [vpn](https://www.youtube.com/playlist?list=PLg90hRDCH9A5aTlRK523GKOVGWJslrYRA) | Тематическая группа по VPN |
| [L3](https://www.youtube.com/playlist?list=PLg90hRDCH9A64F-fT6HVnlMC8-0z_W_fl) | Маршрутизация как отдельная группа |
| [security](https://www.youtube.com/playlist?list=PLg90hRDCH9A7chPm1P-12ezpQf5NMCC3C) | Безопасность и эксплуатация |
| [theory](https://www.youtube.com/playlist?list=PLg90hRDCH9A4Buon8-tXpZLHjpPQR4i1v) | Разбор схемы Packet Flow |
| [short](https://www.youtube.com/playlist?list=PLg90hRDCH9A7HkDxJYAnDn4VRnnMKL5tB) | Один вопрос на ролик |
| [Главная](https://www.youtube.com/playlist?list=PLg90hRDCH9A5TlwaXO2sB5AQP8yNmkiBn) | Обзор тем канала |
| [Администрирование сетевых устройств MikroTik, расширенный MTCNA](https://www.youtube.com/playlist?list=PL4p9O5LPYFNsYq_4vbFerUIJ3P4UjNabI) | Ориентир по структуре более длинного курса |
| [Основы MikroTik](https://www.youtube.com/playlist?list=PL0GBgFk1udVf7I3aEMMvwwVHJYZJEWNJO) | Ориентир по входному уровню |

Канал — [MikroTik Training](https://www.youtube.com/@MikrotikTraining/featured). Два тематических референса — [разбор Packet Flow](https://www.youtube.com/watch?v=hFwqnH8c7A0) и [настройка WireGuard](https://www.youtube.com/watch?v=f8r5BEi72yo).
