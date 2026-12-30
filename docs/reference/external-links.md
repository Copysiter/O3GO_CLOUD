---
id: reference-external-links
section: reference
status: current
updated: 2026-12-30
order: 20
---

# Ссылки

Просмотрено около 75 проектов на GitHub. У отобранных прочитаны описания и часть жалоб, полный код не проверялся.

## Используем в проекте

| Проект | Зачем |
|---|---|
| https://github.com/remote-android/redroid-doc | Redroid: Android в Docker, основа всего |
| https://github.com/SagerNet/sing-box | Туннель через прокси, версия 1.14.11 |
| https://github.com/MindTheGapps | Google-сервисы для Android 13-16, ARM64 |
| https://github.com/ayasa520/redroid-script | Способ установки Magisk в Redroid. MIT, наш `magisk.rc` взят оттуда |
| https://github.com/ayasa520/Magisk | Форк Magisk 31.1 для контейнеров, который ставит панель |
| https://github.com/topjohnwu/Magisk | Официальный Magisk, для справки: в контейнер напрямую не ставится |
| https://github.com/bilbospocketses/ws-scrcpy-web | Живой видеопоток (0.5.13), отдельным сервисом; лицензия GPL-3.0 |
| https://github.com/LawnchairLauncher/lawnchair | Лаунчер Lawnchair 16 Beta 1 для test-1 и test-2; открытый, без рекламы |

## Полезно на будущее

| Проект | Что взять |
|---|---|
| https://github.com/NetrisTV/ws-scrcpy | Другой проект того же типа |
| https://github.com/Genymobile/scrcpy | Экран и управление телефоном с ПК |
| https://github.com/droidrun/mobilerun | Команды телефону обычным текстом. MIT |
| https://github.com/KILORAY/kiloray | Идеи: клонирование, резервные копии, шаблоны. Целиком не брать: молодой проект, неподписанный установщик, полные права на сервере |
| https://github.com/shamanec/GADS | Удалённый доступ к своим Samsung через браузер |
| https://github.com/AppiumTestDistribution/appium-device-farm | Управление сессиями на реальных телефонах |

## Найдены при поиске про root, подробно не изучены

| Проект | Описание автора |
|---|---|
| https://github.com/rishi058/REDROID | Инструкция по root в Redroid на Oracle Cloud ARM64 |
| https://github.com/heryandp/rooted-android-x86-docker | Android 12 с root, Magisk, GApps и ws-scrcpy |
| https://github.com/SakuraPuare/Hydra | Управление группой Android на Redroid |
| https://github.com/sorubedo/redroid-helper | Добавляет Magisk в образы Redroid |

## Не подошли

| Проект | Почему |
|---|---|
| https://github.com/hqw700/ScrcpyOverWebRTC | Лицензия не указана, код использовать нельзя |
| https://github.com/hqw700/redroid-pve | Нужен Proxmox, готовый образ для x86 |
| https://github.com/akwin1234/damru | Главная задача - скрываться от антибот-систем |

## Важные обсуждения

**Redroid**
| Ссылка | О чём |
|---|---|
| https://github.com/remote-android/redroid-doc/issues/920 | Android 15 на ARM64 падает при показе видео |
| https://github.com/remote-android/redroid-doc/issues/942 | Похожее падение на видео в Play Маркете |
| https://github.com/remote-android/redroid-doc/issues/869 | Android 16 на AWS ARM, проблема с управлением через scrcpy |
| https://github.com/remote-android/redroid-doc/issues/934 | Android 16 падает при загрузке (закрыто) |
| https://github.com/remote-android/redroid-doc/issues/933 | ARM-приложения вылетают на x86 |
| https://github.com/remote-android/redroid-doc/issues/947 | Графика Android 13 на ARM |
| https://github.com/remote-android/redroid-doc/issues/207 | Большое обсуждение Magisk |
| https://github.com/remote-android/redroid-doc/issues/379 | Zygisk и папка `/data` |
| https://github.com/remote-android/redroid-doc/issues/700 | Просьба о поддержке KernelSU |

**redroid-script**
| Ссылка | О чём |
|---|---|
| https://github.com/ayasa520/redroid-script/issues/74 | Magisk удалял сам себя, исправлено в ноябре 2026 |
| https://github.com/ayasa520/redroid-script/issues/62 | `abnormal state`, помогло удаление `/system/xbin/su` |
| https://github.com/ayasa520/redroid-script/issues/64 | Zygisk не запускался на ARM64, Android 12 |
| https://github.com/ayasa520/redroid-script/issues/72 | Приложения не видят root |
| https://github.com/ayasa520/redroid-script/pull/71 | Обход чёрного экрана с MindTheGapps |
| https://github.com/ayasa520/redroid-script/issues/60 | Просьба о поддержке Android 15 и 16 |

## Google

- https://www.google.com/android/uncertified/ - регистрация телефона
- https://support.google.com/android/answer/7165974 - что такое сертификация
- https://wiki.lineageos.org/gapps/ - Google-сервисы на сборках без сертификации

## Серверы

- https://console.hetzner.cloud - консоль Hetzner
- https://www.hetzner.com/cloud/cost-optimized/ - цены CAX
- https://docs.hetzner.com/cloud/billing/faq/ - почему выключенный сервер оплачивается
- https://docs.hetzner.com/robot/dedicated-server/server-lines/apple-rx-server/ - Hetzner: серверы RX (RX170, RX220) больше не продаются
- https://console.aws.amazon.com/ec2/ - AWS EC2
- https://www.netcup.com/en/server/arm-server - netcup ARM
- https://unihost.com/dedicated/ - Unihost
- https://handyhost.ru/servers/moscow.html - Handyhost
- https://ru.fornex.com/dedicated-servers/ds-arm-ampere-m128-30-sof/ - Fornex
- https://www.oracle.com/cloud/free/ - Oracle Cloud
- https://ggami.net/en/posts/282 - Redroid на Oracle Cloud
- https://powervps.net/ - PowerVPS, только x86
- https://powervps.net/legal/terms.pdf - их условия возврата
- https://www.trustpilot.com/review/powervps.net - отзывы о PowerVPS
