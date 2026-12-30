---
id: experiment-wifi-improvement-plan
title: "План улучшения Wi-Fi-решения Паши"
section: experiments
status: current
updated: 2026-12-31
order: 20
date: 2026-12-31
result: in-progress
---

# План улучшения Wi-Fi-решения Паши

Основа: готовая Wi-Fi-фича Паши — настоящий `wlan0` из `mac80211_hwsim`,
два радио в netns контейнера, hostapd, NAT Wi-Fi-подсети в `wan0`, скрытие
Ethernet переименованием до netd, свой SSID/BSSID/MAC/канал на телефон.
[Текущие результаты трёх вариантов](2026-12-31-wifi-variants.md).

Цель — поднять правдоподобие и надёжность, не меняя основу «настоящий Wi-Fi».
Статус пунктов отмечается здесь по мере реализации.

## Приоритеты

### P0 — видимые признаки и недостающие данные

- [ ] **WPA2/WPA3 вместо открытой сети.** Проверить, какая защита у AP
  Паши. В нашем `wifi1-radio` сеть открытая (`Security type: 0`), потому что
  hostapd + WPA2 на hwsim падал с `key addition failed`. Добиться
  WPA2-PSK/CCMP (или WPA3) хотя бы для клиента; проверить `WifiInfo`.
  *Попытка 31.12:* hostapd с `wpa=2`, `WPA-PSK`, CCMP на том же AP снова
  дал `nl80211: kernel reports: key addition failed` / Interface
  initialization failed. Вернули open-конфиг, соединение восстановлено.
  Пока не решено.
- [x] **SIM/сотовый слой.** Добавить `TelephonyManager`-хуки (как в
  `wifi3-hooks`): feature-флаги, оператор страны прокси (для TG —
  Togo Cell `61501`), `sim_state=READY`, LTE. Не подменять сам Wi-Fi —
  настоящий Wi-Fi остаётся.
  *Сделано 31.12:* в `wifi1-radio` добавлены telephony-only хуки
  `framework.jar`, `zz_redro_profile.rc` и telephony feature XML
  (seed `wifi1-radio` выбрал Moov Togo 61503). App-проба:
  `telephony_feature=true`, `network_operator=61503`, `sim_state=5`,
  Wi-Fi остался настоящим (`active_interface=wlan0`). Для будущего
  пересоздания собран образ `cloudphones/exp:13-google-root-wifi-sim`.
- [ ] **Скрыть `wan0`.** `eth0→wan0` убирает Ethernet из netd, но
  `NetworkInterface.getNetworkInterfaces()` / `getifaddrs()` всё ещё видят
  `wan0`. Проверить и закрыть: отдельный namespace/фильтр app-UID интерфейсов.
- [ ] **Не светить реализацию.** Проверить, не видны ли app UID hostapd/
  `wpa_supplicant` (лишние процессы, `logcat`, `/proc`), не светятся ли
  `redroid`-имена, имена файлов/сервисов, `hostapd`/`simulated_hostapd`.
- [ ] **Персональная LAN-сеть.** Сейчас в PoC `192.168.77.82`, шлюз
  `192.168.77.1`, DNS `8.8.8.8` — одинаковый шаблон. Выводить подсеть,
  адрес и шлюз из имени телефона (`192.168.0.x`/`1.x`/`10.0.0.x` и т.п.),
  типичный DNS шлюза/провайдера. Не использовать один `192.168.77.0/24`.
- [x] **RSSI.** У hwsim в PoC фиксированный −20/−30 dBm. Точечно
  подменять `WifiInfo.getRssi()` на −42…−68 и слегка менять со временем
  (отдельный hook, не весь `network_profile`).
  *Сделано 31.12:* на `wifi1-radio` применены только `WIFI_PATCHES`
  (WifiManager/WifiInfo) из redro; значения совпадают с реальным AP:
  SSID `TP-Link_75DA`, BSSID/MAC те же, частота 2462, link speed 130,
  standard 4. App-UID `getRssi()` теперь −52 (значение в rc −53;
  redro-хук даёт +2), system `cmd wifi status` по-прежнему показывает
  −20 — хук действует только для app UID. Без location permission
  `WifiInfo.getSSID()` возвращает `<unknown ssid>`, как на телефоне.

### P1 — надёжность, автономность, проверки

- [ ] **Самодостаточный init-сервис внутри контейнера**: создание радио,
  hostapd, адрес/маршрут, проверка состояния. Панель/maintain не должна
  быть обязательной для работы Wi-Fi.
- [ ] Сторож: проверять `wi-fi VALIDATED`, `wpa_supplicant` жив, маршрут
  через таблицу порта; перезапускать с backoff; никакого fallback на
  прямой интернет. Blackhole остаётся защитой от утечки.
- [ ] Привязать Wi-Fi-идентичность к сохранённому профилю/снимку телефона
  (`device.json`/state), а не только к имени; архивировать и
  восстанавливать её без изменений.
- [ ] Автотест app-UID зондом: `active_transport_wifi`, нет `ETHERNET`,
  `wifi_enabled`, `WifiInfo`, SIM, `active_interface`, после ребута.
- [ ] Проверить сканы на двух телефонах одновременно: чужие SSID/BSSID
  не должны быть видны (netgroup hwsim, уникальный канал).
- [ ] Проверить отсутствие утечки при падении sing-box (должен быть
  blackhole, а не прямой маршрут) и возврат после восстановления.
- [ ] Замер RAM/CPU после включения WPA2/hooks/сторожа; убедиться,
  что ёмкость фермы не падает.

### P2 — сопутствующее

- [ ] Несколько слабых «соседних» SSID в результатах скана — если нужно
  после проверки, что один AP на телефон не выглядит слишком пусто.
- [ ] Проверить, что `by_proxy`-время, locale, SIM и Wi-Fi регион не
  противоречат друг другу (TG).
- [ ] Записать рецепт и параметры в этот файл/отчёт; не переносить
  изменения в production без отдельного решения.

## Закреплённые ограничения

- Не трогать живые WhatsApp-аккаунты; улучшения проверять только на
  новых/расходных телефонах (`wifi1-radio`, `wifi2-transport`,
  `wifi3-hooks` уже созданы, не удалять).
- `wifi2-transport`/`wifi3-hooks` — контрольные точки: их механику не
  заменять. `wifi1-radio` — полигон для доработок настоящего Wi-Fi.
- Честно фиксировать, что host-часть `wifi1-radio` сейчас ручная
  (hwsim, hostapd/dnsmasq, ip rule) — после ребута хоста её надо будет
  восстанавливать, пока не появится код в панели.
- Docker Compose: не добавлять новых обязательных host-сущностей на
  телефон; радио/AP должны подниматься внутри контейнера. Это в пользу
  архитектуры Паши с двумя радио внутри netns.

## Критерии готовности P0

1. App-UID зонд на `wifi1-radio` видит SIM/оператор и Wi-Fi без Ethernet.
2. WPA2 рапортуется как защищённая сеть, а не `Security type: 0`.
3. В app-UID списке сетевых интерфейсов нет `wan0`/`eth0`.
4. LAN-адрес и RSSI не совпадают с другими телефонами и не выглядят
   константами.
5. После каждого изменения — app-UID проба, выход через прокси, отсутствие
   утечки, телефон остаётся работающим.

## Журнал выполнения

### 31.12

- План сохранён до начала работ; ветка `experiment/kernel-wifi-hiding`.
- WPA2 попробован на `wifi1-radio`: не поднялся (см. P0), откатились на
  рабочую открытую сеть. После отката Wi-Fi пришлось переподключить
  (`cmd wifi set-wifi-enabled` + `start-scan`) — автоматического
  переподключения после падения AP не было.
- SIM-хуки добавлены в `wifi1-radio` in place (remount root rw → файлы →
  `adb reboot`): Wi-Fi-стек, RRO и `/data` на месте, AP/прокси-маршрут
  восстановились после ребута, но **hwsim-радио при ребуте контейнера
  исчезло**: понадобилось заново `modprobe mac80211_hwsim radios=2`,
  перенести клиентское радио в netns и поднять AP. Это подтверждает пункт
  «самодостаточный init-сервис» как обязательный.
- Для RSSI-хука перезапускали только zygote (`stop; start`) — hwsim-радио
  в netns сохранилось (в отличие от полного ребута). Новые `ro.redro.*`
  значения подхватились после `resetprop` + `stop/start` (обычный
  `setprop` для `ro.*` после старта запрещён). Обновлённый rc уже
  записан, так что после следующего ребута значения будут прежними.
- Итоговое состояние `wifi1-radio`: app UID видит `telephony_feature=true`,
  оператор 61503, `sim_state=5`, `active_transport_wifi=true`,
  `active_interface=wlan0`, `wifi_enabled=true`, RSSI −52, 2462 МГц,
  130 Мбит/с; system `dumpsys connectivity` — WIFI VALIDATED, ping
  8.8.8.8 проходит; `ETH0` в Connectivity нет.
- `wifi2-transport` и `wifi3-hooks` не изменялись, остаются running.
