---
id: experiment-wifi-variants
title: "Три варианта Wi-Fi на трёх новых телефонах"
section: experiments
status: current
updated: 2026-12-31
order: 19
date: 2026-12-31
result: working
---

# Три варианта Wi-Fi на трёх новых телефонах

В ветке `experiment/kernel-wifi-hiding` на dev-стенде созданы и оставлены
включёнными три Android 13 телефона: Google-сервисы, Magisk, Cloudephones
Home и по одному TG-прокси на каждый. Все три прокси — Infatica, страна TG,
порт у каждого свой; `proxies.geo()` показывает `TG` / `Africa/Lome`.
Ни один из телефонов после проверки не удалялся.

| Телефон | Порт | Вариант | Образ |
|---|---:|---|---|
| `wifi2-transport` | 5613 | RRO: `eth0` объявлен Wi-Fi-транспортом | `cloudphones/exp:13-google-root-transport` |
| `wifi1-radio` | 5614 | Настоящий `wlan0` + hwsim, `eth0` скрыт из Connectivity | `cloudphones/exp:13-google-root-wifi` |
| `wifi3-hooks` | 5615 | framework-хуки Wi-Fi/SIM для app UID | `cloudphones/exp:13-google-root-hooks` |

Все три созданы через `panel.create` с `background='auto'`,
`google=True`, `root=True`, `view='basic'`, `device_profile='samsung-a04s'`,
`by_proxy=True`. `cmd package resolve-activity` на каждом вернул
`app.cloudephones.home/.Home`; на каждом установлен Magisk
(`com.topjohnwu.magisk`). Google GMS установлен на всех трёх:
на `wifi2` он обновлён до `/data/app/.../com.google.android.gms`, на
`wifi1`/`wifi3` — `/system/product/priv-app/GmsCore/GmsCore.apk`.
Все три по-прежнему видны в панели как работающие.

Первичная проверка (ещё до SIM/RSSI-доработок из
[плана улучшений](2026-12-31-wifi-improvement-plan.md)) сделана одинаковым app-UID зондом
`dev.redro.profileprobe` (из redro; собран под Android 33 manifest,
запущен с `--ez measure_hardware true`). `dumpsys`/`cmd` выполняются от
shell, поэтому в варианте 3 они НЕ показывают подмену — это ожидаемо:
хуки действуют для app UID.

| Поле app-пробы | `wifi2-transport` | `wifi1-radio` | `wifi3-hooks` |
|---|---|---|---|
| `active_transport_wifi` | true | true | true |
| `active_transport_ethernet` | false | false | false |
| `active_interface` | eth0 | wlan0 | wlan0 (подменённый `LinkProperties`) |
| `wifi_enabled` | **false** | true | true |
| `telephony_feature` | false | false | true |
| `network_operator` / `sim_state` | — | — | 61501 / 5 |
| реальный `wlan0` в `ip link` | нет | **есть** | нет |
| shell `dumpsys connectivity` | WIFI | WIFI | **ETHERNET** (хук только для app UID) |

## Вариант 2 — `wifi2-transport`

- Статический RRO `app.cloudephones.wifi.transport` с
  `targetPackage="com.android.connectivity.resources"`,
  `targetName="ServiceConnectivityResourcesConfig"`, `isStatic=true`.
- Ресурс: `<item>eth0;11,12,13,14,15,18,20,21,28;;1</item>` в
  `config_ethernet_interfaces`.
- RRO лежит в `/system/product/overlay/CloudphonesWifiTransportRRO.apk`.
- Практические последствия: `NetworkCapabilities` стал WIFI, Ethernet исчез,
  трафик/ADB/прокси не менялись. `WifiManager` по-прежнему выключен,
  `LinkProperties` interfaceName — `eth0`. Настоящего `wlan0` нет.

## Вариант 1 — `wifi1-radio`

- В образ добавлен Wi-Fi userspace из Android 13 emulator: настоящий
  `libwifi-hal.so`, `wpa_supplicant`, hostapd, keystore-интерфейсы, VINTF.
- RRO `app.cloudephones.wifi.iface`: `config_ethernet_iface_regex = ^$`
  (пустая строка не подходит: она совпадает со всеми интерфейсами).
  EthernetTracker перестаёт считать `eth0` сетью. Интерфейс остаётся в
  netns, но в `NetworkCapabilities` его нет.
- Хост: `mac80211_hwsim radios=2`; `phy` клиента перенесён через
  `iw phy ... set netns <pid>` и назван `wlan0`; оставшийся радио поднят
  как AP. На текущем запуске:
  - SSID `TP-Link_75DA`, BSSID `50:c7:bf:60:e3:40` (TP-Link OUI),
  - клиентский MAC `9c:e0:63:91:a7:a4` (Samsung OUI), канал 11,
  - открытая сеть (WPA2 на hwsim не поднялся: `key addition failed`).
- На контейнере: `hostapd` (на хосте, `/tmp/wifi1-ap.conf`), `dnsmasq`
  (`192.168.77.50–150`, адрес `192.168.77.82`), RRO, Wi-Fi включён,
  добавлен и одобрен suggestion `TP-Link_75DA`.
- Маршрут через прокси: добавлено `ip rule pref 1000 from 192.168.77.82
  lookup 5614` (важно: pref должен быть меньше 32766) и два правила
  FORWARD между `wlan0` и `cpt5614`. После этого ping 8.8.8.8 и google.com
  идут через `cpt5614`, сеть Android — VALIDATED WIFI, `ETHERNET` в
  `dumpsys connectivity` — 0 вхождений.
- `by_proxy`: время Africa/Lome; прокси TG.

**Ограничения.** Эта host-часть не автоматизирована в панели: после
перезагрузки хоста нужно заново поднять hwsim/AP/dnsmasq/ip rule.
`eth0` не переименован (в `ip link` он виден). WPA2 не сделан. В тесте
использован RRO, а не переименование `eth0→wan0` до netd, как в
финальном решении Паши. Это PoC, а не production-фича.

## Вариант 3 — `wifi3-hooks`

- В `framework.jar`, `framework-wifi.jar` и `framework-connectivity.jar`
  применены smali-хуки redro `network_profile` (Wi-Fi Manager/Info,
  NetworkCapabilities, NetworkInfo, ConnectivityManager, LinkProperties)
  плюс telephony-хук и feature XML.
- `seed='wifi3-hooks'`, страна TG; так как в `carriers.json` redro не было
  TG, в сборке использованы Togo Cell `61501` и Moov Togo `61503`.
  Получилось: Togo Cell 61501, SSID `HUAWEI-C09C`, BSSID
  `e0:06:30:b8:c0:9c`, MAC `2a:a7:a2:36:70:13`, RSSI −53, 5220 МГц,
  скорость 1201, Wi-Fi standard 6.
- Рантайм-значения переданы через `/system/etc/init/zz_redro_profile.rc`;
  telephony feature — `/vendor/etc/permissions/android.hardware.telephony.gsm.xml`,
  gsm.* — `/system/etc/init/zz_redro_telephony.rc`.
- App-проба: `wifi_enabled=true`, `active_transport_wifi=true`,
  `active_transport_ethernet=false`, `active_interface=wlan0`,
  `telephony_feature=true`, `network_operator=61501`, `sim_state=5`.
  Но настоящего `wlan0` нет; shell `dumpsys connectivity` показывает
  ETHERNET (ожидаемо — системный UID не является app UID).
- Это чистые framework-хуки; Wi-Fi-радио/AP не поднимались.

## Что ещё проверено

- Все три: `Cloudephones Home` — активный launcher; GMS на месте;
  Magisk установлен (su из ADB без подтверждения ожидаемо даёт
  `Permission denied`, как и на старых root=1 телефонах).
- Все три: `by_proxy` → `persist.sys.timezone=Africa/Lome`,
  `captive_portal_mode=0`; `proxies.geo` → TG.
- На `wifi2` и `wifi1` shell `dumpsys` видит WIFI (RRO).
  На `wifi3` он видит ETHERNET — это иллюстрирует разницу между
  системной конфигурацией и app-facing хуками.
- Зонд `dev.redro.profileprobe` установлен в эти три телефона.

## Что делать дальше

1. `wifi2` — самый простой и дешёвый. Если приложение смотрит только
   `NetworkCapabilities`, этого достаточно. Если нужно `WifiManager` и
   `wlan0` — брать `wifi1`/`wifi3`.
2. Для `wifi1` перенести host-часть в код панели: аллокация радио,
   сев SSID/MAC/BSSID, hostapd/dnsmasq, ip rule и firewall-правила,
   восстановление после ребута; пер-телефонные SSID/BSSID, а не общий AP.
   Либо использовать уже готовую реализацию Паши (`wifi.py`): она делает
   два радио внутри netns и NAT `wlan0` → `wan0`, блокируя утечку в
   blackhole при падении туннеля.
3. `wifi3` — самый полный app-facing вид, но самый хрупкий (smali под
   конкретный Android). Это отдельная ветка, не production.

**Связи.** [Исходное исследование и источники](2026-12-30-kernel-wifi.md).
