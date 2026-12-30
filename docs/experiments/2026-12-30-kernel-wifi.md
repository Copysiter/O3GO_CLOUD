---
id: experiment-kernel-wifi
title: "Глубокая подмена и виртуальный Wi-Fi: исследование"
section: experiments
status: partial
updated: 2026-12-30
order: 18
date: 2026-12-30
result: open
---

# Глубокая подмена и виртуальный Wi-Fi

**Вопрос.** Можно ли убрать `ETHERNET`/`VPN` из ответов Android, получить
`wlan0` и подняться на уровень ядра (uname, RAM, ядра, ABI).

**Короткий итог.** `wlan0` с настоящей ассоциацией и DHCP реально получить
через `mac80211_hwsim` и Wi-Fi userspace из эмулятора Android 13. Это проверено
на расходном `wifi-lab` (потом удалён). Но пока `eth0` поднят, Android выбирает
Ethernet: у него балл сети 70 против 60 у Wi-Fi. `ip link set eth0 down` решает
выбор, но рвёт ADB панели. Нужен отдельный слой, который убирает Ethernet из
`ConnectivityService`, а не просто переименовывает интерфейс. Работы в
`dev/mvp-transfer` не вносились; эксперимент — в ветке
`experiment/kernel-wifi-hiding`.

## Что Android видит сейчас

На обычном телефоне:

- `ip link` — только `lo` и `eth0@if…`;
- `dumpsys connectivity` — `Active default network … Transports: ETHERNET`,
  `NOT_VPN`;
- `cmd wifi status` — `Wifi is disabled`; Wi-Fi интерфейса и подключения нет;
- Wi-Fi HAL в образе — заглушка: в `/vendor/etc/wifi/vendor_hals` пусто,
  `wpa_supplicant` отсутствует.

`VPN` в ручном тесте может появиться только от PCAPdroid, когда включён
журнал соединений. Прокси самой панели (sing-box на хосте) Android как VPN
не видит.

## Что проверено

1. На хосте `mac80211_hwsim` уже есть в ядре 6.8.0-155-generic. После
   `modprobe mac80211_hwsim radios=2` появляются `wlan0`/`wlan1`.
   `iw phy phy1 set netns <pid контейнера>` переносит радио в netns телефона;
   внутри оно переименовывается в `wlan0`. Это работает без правок ядра.
2. На обычном redroid-образе Android Wi-Fi включать всё ещё не умеет. Logcat:
   `failed to open /vendor/etc/wifi/vendor_hals`, `Wifi HAL start failed`,
   после чего Wi-Fi сам выключается.
3. Образ `cloudphones/wifi-lab:13` (временный, не production) собран по рецепту
   [re-x-inc/redroid-wifi](https://github.com/re-x-inc/redroid-wifi) из
   Android 13 emulator (`x86_64-33_r17.zip`): настоящий vendor Wi-Fi HAL,
   `wpa_supplicant`/`hostapd`, недостающие keystore-библиотеки и VINTF.
   После этого `cmd wifi set-wifi-enabled enabled` проходит,
   `Wifi is enabled`, а сканирование видит виртуальную точку.
4. На хосте временно подняты `hostapd` (`HOME-TEST-2.4G`, канал 6, open) и
   `dnsmasq` (192.168.77.50–150, GW 192.168.77.1), плюс NAT/forward для
   192.168.77.0/24. После отключения Ethernet телефон подключился к точке,
   получил 192.168.77.82 по DHCP и вышел в интернет (`ping google.com`).
5. В этот момент:

   ```text
   Active default network: 102
   NetworkAgentInfo … ni{WIFI CONNECTED}
   Transports: WIFI … NOT_VPN … IS_VALIDATED
   WifiInfo: SSID "HOME-TEST-2.4G", IP 192.168.77.82
   ```

   То есть это уже настоящий WIFI-транспорт, а не переименование.
6. После `ip link set eth0 up` Android сразу возвращает default network на
   Ethernet (score 70 против 60 у Wi-Fi), Wi-Fi остаётся connected/lingering.
   Экран Wi-Fi пишет: **«To switch networks, disconnect ethernet»**. Значит,
   полумера «просто добавить wlan0» не убирает `TRANSPORT_ETHERNET`.
7. `cmd wifi` в Android 13 не имеет `connect-network`. В тесте auto-join
   получился через `cmd wifi add-suggestion … open` и
   `cmd wifi network-suggestions-set-user-approved com.android.shell yes`,
   а также `adb root` (на обычном redroid это допустимо). Это экспериментальный
   путь, не production-механика.

**Уборка.** `wifi-lab`, hostapd, dnsmasq, правила iptables и модуль
`mac80211_hwsim` убраны; временный образ и `/tmp/redroid-wifi` оставлены для
следующего шага. Пакеты `iw`, `hostapd`, `dnsmasq` установлены на хосте для
эксперимента. Другие телефоны и production-код не менялись.

## Как убрать Ethernet из глаз Android

Балл Ethernet выше, чем у Wi-Fi, поэтому нужна конфигурация, а не гонка score.
Известные варианты:

- **убрать `eth0` из Ethernet-стека**: задать заведомо несовпадающий
  `config_ethernet_iface_regex` (например `^$`; пустую строку нельзя — в
  Android 13 пустой regex совпадает с любым именем) в `frameworks/base` и
  в модуле `com.android.tethering`. Так делает
  [fogelmanjg/redroid-wifi-patches](https://github.com/fogelmanjg/redroid-wifi-patches)
  для Android 15; в Android 13 это надо переносить в наш образ и проверять
  загрузку. Ethernet при этом можно оставить в netns как транспорт для ADB;
- **переопределить `config_ethernet_interfaces`** (transport/capabilities)
  через overlay — вариант из обсуждений Android; надо проверить, что
  `EthernetTracker` действительно перестанет выставлять Ethernet как
  default и не сломает доставку пакетов;
- **framework-подмена**: `NetworkCapabilities`/`NetworkInfo`/`WifiManager`
  отдают Wi-Fi поверх `eth0`, плюс поддельные SIM/оператор. Это уже делает
  [sissysvault/redro](https://github.com/sissysvault/redro) (`network_profile.py`),
  но через smali-правку jars и, как правило, для Android 14/15; порт на 13
  идёт отдельно. Это не даёт настоящий `wlan0`, зато закрывает API-проверки.

В Android 13 оба ключа (`config_ethernet_iface_regex`,
`config_ethernet_interfaces`) есть в `com.android.connectivity.resources`;
оба входят в overlayable-группу `ServiceConnectivityResourcesConfig`.
`EthernetTracker` принимает override transport `1` (Wi-Fi). Пример записи для
второго варианта (из [SteamOS #3161](https://github.com/ValveSoftware/SteamOS/issues/3161)):
`eth0;11,12,13,14,15,18,20,21,28;;1` — после такой записи стандартные
capabilities Ethernet не добавляются автоматически, их надо перечислить.

`ip link set eth0 down` — хороший способ для эксперимента (мы так и делали),
но не для панели: пропадает ADB к 127.0.0.1:порт. После отключения eth0
управлять телефоном в тесте приходилось через `docker exec`. Для production
нужно:

1. решить, как убрать Ethernet-транспорт, не уничтожая сетевой путь ADB;
2. направить трафик Wi-Fi через тот же прокси телефона. Сейчас proxy-таблица
   `ip rule from 10.77.0.N lookup <port>` привязана к адресу eth0; для
   адреса wlan0 понадобится отдельное правило (иначе выход уйдёт с IP сервера);
3. выдавать каждой точке свой SSID/BSSID и держать их стабильными. Один общий
   AP на все телефоны сразу выглядит подозрительно для антифрода.
4. При пересоздании контейнера PHY снова на хосте: перенос `iw phy … set netns`
   и перенос интерфейса надо делать до старта Android. Загрузку нескольких
   радио и их распределение нужно встроить в `panel.launch`.

Есть ещё один уровень: если приложение перечисляет `NetworkInterface`, то при
живом eth0 оно увидит оба интерфейса — `eth0` и `wlan0`, даже если
ConnectivityService уже не считает eth0 сетью. Чтобы убрать eth0 совсем,
его нужно перенести в отдельный netns после подключения Wi-Fi, а ADB перевести
на адрес wlan0 (или закрыть `NetworkInterface` хуком). Это надо решать вместе
с маршрутизацией; просто оставить eth0 «для ADB» недостаточно для строгой
проверки интерфейсов.

## Про «уровень ядра»

- У `linux`-хоста 6.8 есть UTS namespace, но он меняет только hostname/domain,
  а не `uname.machine/release`. Обычный namespace этого не умеет.
- `uname` можно подменить в userspace: [redro](https://github.com/sissysvault/redro)
  патчит bionic `libc.so` для app UID (`--uname-spoof`), отдельно правит
  `os.arch` и ABI. Это безопаснее и проще, но сырой syscall и часть проверок
  всё равно увидят хост.
- Настоящая kernel-level правка — kprobe/eBPF (`bpf_probe_write_user` из
  tracing-программы по возвращении `__x64_sys_newuname`) либо LKM, меняющий
  `newuname`/`sysinfo`. Это глобально для хоста, зависит от kABI, logирует
  предупреждения и легко ломается при обновлении Ubuntu. Для всех 20
  контейнеров нужен фильтр по cgroup, а `sysconf`/`getauxval`/CPUID/ABI/TEE
  всё равно придётся закрывать отдельно.
- KernelSU/SUSFS `CONFIG_KSU_SUSFS_SPOOF_UNAME` — патч Android-ядра; наш
  Android-процесс использует Ubuntu-ядро, поэтому это отдельная пересборка
  ядра, а не флаг. Ветка [redroid-wifi](https://github.com/re-x-inc/redroid-wifi)
  и [обсуждение virtual Wi-Fi](https://github.com/remote-android/redroid-doc/issues/791)
  показывают, что для сети достаточно `mac80211_hwsim`; трогать `uname` в
  ядре ради anti-fraud эффективнее через libc/framework.
- KVM/Cuttlefish с настоящим Android-ядром не вариант на этом сервере:
  `/dev/kvm` отсутствует.

## Что делать дальше (без production-изменений)

1. Довести Wi-Fi-образ до состояния `wlan0 + WIFI transport` при сохранённом
   eth0/ADB: сначала RRO-конфиг/`config_ethernet_iface_regex`, затем
   маршрутизация wlan0 через текущий прокси.
2. Сделать пер-телефонный AP (SSID/BSSID) на `mac80211_hwsim` + hostapd,
   проверить 2–3 телефона одновременно и повторный запуск.
3. Проверить, что `cmd wifi status`, `dumpsys connectivity` и обычное
   приложение видят `WIFI`, `NOT_VPN`, без `ETHERNET`, при сохраняющемся ADB.
4. Только после этого брать framework-подмену для `uname`/ABI/`sysinfo`
   (сначала port redro-подхода, не LKM) и отдельно решить про TEE/Play Integrity.

## Источники

- [mac80211_hwsim — Kernel docs](https://docs.kernel.org/networking/mac80211_hwsim/mac80211_hwsim.html)
- [re-x-inc/redroid-wifi](https://github.com/re-x-inc/redroid-wifi)
- [redroid: Discuss ways to improve Virtual Wifi (#791)](https://github.com/remote-android/redroid-doc/issues/791)
- [redroid: Question about Virtual Wifi (#746)](https://github.com/remote-android/redroid-doc/issues/746)
- [fogelmanjg/redroid-wifi-patches](https://github.com/fogelmanjg/redroid-wifi-patches)
- [sissysvault/redro](https://github.com/sissysvault/redro)
- [NetworkCapabilities — Android docs](https://developer.android.com/reference/android/net/NetworkCapabilities)
