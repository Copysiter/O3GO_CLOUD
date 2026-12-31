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
  *Проверено ещё раз 31.12:* запустили Android-овский
  `/vendor/bin/hw/hostapd` 2.11-devel-13 из `wifi1` (не Ubuntu hostapd
  2.10) с `-dd -B -P ...` **до** пути конфига — тот же
  `nl80211: NEW_KEY`, `kernel reports: key addition failed`,
  `set_key failed; err=-2`. Значит, это не особенность Ubuntu-сборки
  hostapd. После теста восстановили open AP через maintainer.
- [~] **SIM/сотовый слой.** Добавить `TelephonyManager`-хуки (как в
  `wifi3-hooks`): feature-флаги, оператор страны прокси (для TG —
  Togo Cell `61501`), `sim_state=READY`, LTE. Не подменять сам Wi-Fi —
  настоящий Wi-Fi остаётся.
  *Сделано 31.12:* в `wifi1-radio` добавлены telephony-only хуки
  `framework.jar`, `zz_redro_profile.rc` и telephony feature XML
  (seed `wifi1-radio` выбрал Moov Togo 61503). App-проба:
  `telephony_feature=true`, `network_operator=61503`, `sim_state=5`,
  Wi-Fi остался настоящим (`active_interface=wlan0`). Для будущего
  пересоздания собран образ `cloudphones/exp:13-google-root-wifi-sim`.
  *Важно 31.12:* это видно **app-UID зонду**, но Android Settings
  (`com.android.settings`, uid 1000) показывает **No SIM** — redro
  telephony-хуки закрыты UID-гейтом `UserHandle.isApp` и не действуют
  на системный UID. Для SIM в UI нужен отдельный SubscriptionManager-
  слой (см. журнал 11:10–11:27).
- [ ] **Скрыть `wan0`.** `eth0→wan0` убирает Ethernet из netd, но
  `NetworkInterface.getNetworkInterfaces()` / `getifaddrs()` всё ещё видят
  `wan0`. Проверить и закрыть: отдельный namespace/фильтр app-UID интерфейсов.
  *Проверка 31.12:* app-UID видит `["wlan1","eth0","wlan0","lo"]` (в т.ч.
  AP-интерфейс `wlan1`). Пара `eth0→wan0` не делалась на тот момент;
  позже перенесена (см. журнал 14:35–14:46), но `wan0`/`wlan1` всё ещё
  видны app UID, поэтому пункт не закрыт.
  Пытались отфильтровать app-UID в `java.net.NetworkInterface.getAll()`
  внутри `core-oj.jar` (оставлять только `wlan0`/`lo`), но патч не
  загрузился: в `/system/framework/x86_64/boot.art` лежит старая
  компиляция, а `odrefresh --force-compile` (запущен с env zygote)
  артефакты создал, но после следующего `stop;start`/ребута они не
  использовались (каталог очищен). `core-oj.jar` возвращён в исходное
  состояние. Нужен другой механизм скрытия (например, плоский
  namespace-фильтр или корректная пересборка boot image).
- [ ] **Не светить реализацию.** Проверить, не видны ли app UID hostapd/
  `wpa_supplicant` (лишние процессы, `logcat`, `/proc`), не светятся ли
  `redroid`-имена, имена файлов/сервисов, `hostapd`/`simulated_hostapd`.
- [~] **Персональная LAN-сеть.** Сейчас в PoC `192.168.77.82`, шлюз
  `192.168.77.1`, DNS `8.8.8.8` — одинаковый шаблон. Выводить подсеть,
  адрес и шлюз из имени телефона (`192.168.0.x`/`1.x`/`10.0.0.x` и т.п.),
  типичный DNS шлюза/провайдера. Не использовать один `192.168.77.0/24`.
  *Сделано 31.12 (wifi1):* вывод из sha256 имени:
  `третий_октет = sha256(name) % 254 + 1` → `192.168.94.0/24`,
  шлюз `192.168.94.1`, клиент `192.168.94.82`, DHCP 94.50–94.150.
  После пересоздания радио клиент получил `.94.82` (DHCPNAK старого
  `.77.82` → discover → ack), сеть снова VALIDATED, ping ок.
  Формула пока зафиксирована вручную в конфигах стенда; в код панели
  ещё не перенесена.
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

- [~] **Самодостаточный init-сервис внутри контейнера**: создание радио,
  hostapd, адрес/маршрут, проверка состояния. Панель/maintain не должна
  быть обязательной для работы Wi-Fi.
  *Частично 31.12:* радио теперь создаются **внутри netns** через
  `mac80211_create_radios 2 4660` (бинарник из Android 13 emulator,
  ранее не был скопирован в нашу harvest-выборку). Из контейнера удалено
  старое host-moved `wlan0`, созданы `wlan0` (клиент) и `wlan1` (AP);
  hostapd/dnsmasq запускаются в netns через `nsenter`, NAT внутри
  контейнера в `eth0`. Без init-сервиса/автозапуска это ещё не
  переживает рестарт контейнера.
  *Обновлено 31.12:* добавлен host-systemd maintainer
  `cloudphones-wifi1-lab-maintain.service` (пока вне кода панели),
  который после рестарта контейнера создаёт радио, восстанавливает AP,
  dnsmasq, NAT и включает Wi‑Fi; после двух реальных `docker restart`
  снова получилось `VALIDATED WIFI` + ping. Он же реагирует на
  пропажу hostapd/dnsmasq (проверка `iw info`/pgrep). Конфиги лежат в
  `/etc/cloudphones-wifi1-lab/`. Это уже автовосстановление на стенде,
  но ещё не встроено в `maintain`/образ панели.
  *Интеграция 31.12 (первый срез):* появился `cloudphones/wifi.py`
  (`ensure`, `maintain_all`, identity в `state/<phone>/wifi.json`) и
  отдельный 5-секундный поток `wifi.maintain_all` в `panel.py`.
  `wifi.ensure` делает то же, что systemd-maintainer: создаёт радио,
  hostapd/dnsmasq/NAT, проверяет ifindex и пере-утверждает hairpin
  маршрут. В `meta` добавлен bool `wifi`; у `wifi1-radio` он включён.
  Код развёрнут в `/opt/o3go_cloud/.runtime` и панель перезапущена;
  старые systemd-юниты отключены, их host-процессы оставлены живыми.
  Проверено без systemd: ломали таблицу netd → поток за ≤5 с вернул
  `default via 10.77.0.1` и сеть снова VALIDATED; убили
  hostapd/dnsmasq → `wifi.ensure` пересоздал их и сеть вернулась.
  Пока не сделаны: штатная сборка образа, UI-переключатель и
  создание нового телефона с этого образа.
- [~] Сторож: проверять `wi-fi VALIDATED`, `wpa_supplicant` жив, маршрут
  через таблицу порта; перезапускать с backoff; никакого fallback на
  прямой интернет. Blackhole остаётся защитой от утечки.
  *Частично 31.12:* установлен системный сервис
  `cloudphones-wifi1-lab-route.service` (`/usr/local/sbin/cloudphones-wifi1-lab-route.sh`),
  который каждые 5 с возвращает таблицу 1003 на `default via 10.77.0.1
  dev eth0` и link-route `10.77.0.0/24`. Сам route-guard проверяет только
  наличие `wlan0`; полный health/restart делает maintainer (ниже).
  *Исправлено 31.12:* таблица теперь вычисляется как
  `1000 + ifindex(wlan0)` (после пересоздания радио ifindex изменился
  3→5, старый 1003 больше не работал); если таблицы правильные, Wi‑Fi
  валидируется. `KillMode=process` в systemd-юнитах — иначе
  перезапуск maintainer убивал hostapd/dnsmasq (они в его cgroup).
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

### 31.12, продолжение — in-container Wi-Fi (по архитектуре Паши)

- Нашёл причину, почему host-side PoC не был как у Паши: в образе не
  было `vendor/bin/mac80211_create_radios`. Он есть в Android 13
  emulator vendor image; извлёк его через `debugfs` и доставил в
  `wifi1-radio`.
- `mac80211_create_radios 2 4660` создал в netns контейнера два новых
  радио (`wlan1`, `wlan2`) с MAC `02:12:34:00:00:00/…01:00`;
  старый host-moved `wlan0` удалён, новые переименованы в
  `wlan0`(клиент)/`wlan1`(AP), MAC-адреса заменены на наши
  Samsung/TP-Link OUI. Теперь оба радио внутри netns — как у Паши.
- hostapd запускается в netns контейнера через
  `nsenter -t <pid> -n /usr/sbin/hostapd`, dnsmasq — так же; внутри
  контейнера включён `ip_forward` и NAT
  `192.168.77.0/24 → eth0`. Это дало IP и ассоциацию.
- Подтвердилась «hairpin-петля» из дневника Паши: без правки дефолта
  в таблице netd (`1003`, ifindex+1000) сеть не валидировалась.
  Рабочая последовательность:
  `ip route add 10.77.0.0/24 dev eth0 scope link table 1003` и
  `ip route replace default via 10.77.0.1 dev eth0 table 1003`.
  При установлении пришлось повторять её ~20 раз с интервалом 2 с
  (watcher); после этого сеть стала `VALIDATED`, ping 8.8.8.8 прошёл,
  а маршрут остался после остановки watcher. Это и есть прообраз
  будущего сторожа.
- WPA2 снова не поднялся; с `-dd` видно: hostapd падает на
  `nl80211: NEW_KEY ... broadcast key → key addition failed,
  err=-2` при инициализации GTK. Это не лечение, но точная точка для
  дальнейшего разбора; сеть по-прежнему открытая.
- Текущее состояние `wifi1-radio`: настоящий `wlan0` (создан внутри
  контейнера), `WIFI` VALIDATED, ping через прокси-таблицу, SIM и
  RSSI-хуки на месте. `wifi2`/`wifi3` не трогали.
- Следующая проверка подтвердила, что WPA2 не поднимается и на паре
  in-container радио (та же ошибка broadcast GTK `NEW_KEY`). После
  отката на open Wi-Fi подключился не сразу: Android заблокировал сеть
  после auth-failure. Помогли remove/re-add suggestion + scan, затем
  снова потребовался route watcher. Установлен постоянный systemd
  route-сторож (выше); без него netd периодически возвращает default
  через локальный AP (hairpin).

### 31.12, ночь — автовосстановление и попытка скрыть интерфейсы

- Написан host-systemd maintainer `cloudphones-wifi1-lab-maintain.service`
  (Python `/usr/local/sbin/cloudphones-wifi1-lab-maintain.py`): после
  рестарта контейнера находит отсутствие `wlan0`/`wlan1`, запускает
  `mac80211_create_radios 2 4660`, переименовывает/задаёт MAC, поднимает
  hostapd/dnsmasq/NAT, включает Wi‑Fi. Два реальных `docker restart
  cp-wifi1-radio` прошли автоматически: снова `VALIDATED WIFI`, ping ок.
- По пути выявлены и исправлены три грабли: (1) systemd по умолчанию
  убивает hostapd/dnsmasq из control group при `systemctl restart`
  maintainer — добавлен `KillMode=process`; (2) после пересоздания
  радио `ifindex wlan0` меняется 3→5, поэтому route-guard должен
  вычислять таблицу `1000+ifindex`, а не хардкодить 1003;
  (3) первый `cmd wifi set-wifi-enabled enabled` после boot гоняется
  со стартом WifiService и теряется — health-loop повторяет enable/scan.
  Конфиги hostapd/dnsmasq вынесены в `/etc/cloudphones-wifi1-lab/`,
  чтобы пережить ребут хоста (ребут хоста не тестировали).
- `NetworkInterface` app-UID: измерено, что приложение с INTERNET
  разрешением видит `["wlan1","eth0","wlan0","lo"]` (AP-интерфейс
  `wlan1` и `eth0` утекают). Спатчил `core-oj.jar` — фильтр
  `NetworkInterface.getAll()` для UID>=10000 оставляет `wlan0`+`lo`.
  Патч не загрузился: в `/system/framework/x86_64/boot.art` старая
  компиляция; `odrefresh --force-compile` с env zygote создал
  data-артефакты, но после `stop;start`/ребута они не использовались.
  Обе копии `core-oj.jar` возвращены в исходное состояние. Пункт
  «скрыть интерфейсы» остаётся открытым; вариант — корректная
  пересборка boot image или другой фильтр.
- Инцидент: после `systemctl restart maintainer` wifi1 на время остался
  без hostapd/dnsmasq, и ADB стал `offline` (нет валидного default
  network). После починки route-guard/healthloop ADB вернулся в
  `device` без отдельного рестарта.

### 31.12, 01:10–01:13 — персональная LAN и чистка дублей

- Применил LAN из имени для wifi1: `192.168.94.0/24` (SHA256 имени
  даёт 94), клиент `.94.82`, шлюз `.94.1`. После повторного setup
  dnsmasq отдал DHCPACK на `.94.82`, Android WIFI снова `VALIDATED`,
  ping 8.8.8.8 проходит. DHCPNAK старому `.77.82` → discover → ack
  виден в логе.
- Нашёл источник проблем с перезапуском `maintainer`/`docker restart`:
  от старых запусков оставались несколько `hostapd`/`dnsmasq` в разных
  (уже не связанных) netns, `pgrep` видел их, и health-check считал,
  что всё живо. Исправил `kill_old`: убивает ВСЕ процессы своего
  конфига (`pkill -f '/usr/sbin/hostapd .*hostapd.conf'`), а не только
  pid из pid-файла. После чистки осталось ровно 1 hostapd и 1 dnsmasq.
- Попутно выяснилось, что `docker restart` не всегда создаёт новую
  сетевой namespace (висящие host-процессы держат старый), поэтому
  поменять LAN без принудительного `kill dnsmasq`/setup было нельзя.
  После того как health-check снова сработал, setup пересоздал радио и
  поднял LAN 94.
- `docker stats --no-stream` на 01:13: wifi1 1010 MiB, wifi2 966.7 MiB,
  wifi3 1.158 GiB; это общий RSS контейнеров (не PSS), сравнение с
  Ethernet-базой не делалось. CPU: wifi1 2.6% (момент перестройки),
  остальные ~0.04%.

### 31.12, 01:15 — Android hostapd 2.11

- Проверили альтернативный драйверный путь из статьи Паши:
  `/vendor/bin/hw/hostapd` (Android 13, v2.11-devel-13) внутри
  контейнера. У него bionic getopt, поэтому все опции надо ставить до
  конфига (`hostapd -dd -B -P ... /data/local/tmp/wpa.conf`); сначала
  получилось, что `-P` принят за второй конфиг.
- После правильного порядка — та же ошибка GTK:
  `nl80211: NEW_KEY`, `kernel reports: key addition failed`, err=-2.
  Значит, дело не в Ubuntu-сборке hostapd 2.10. Откатили на open AP,
  maintainer поднял сеть, DHCP снова отдал 192.168.94.82, ping ок.

### 31.12, 01:17–01:20 — первый код в панели

- Добавил `cloudphones/wifi.py`: персистентная identity
  (`state/<phone>/wifi.json`, у wifi1 — текущие TP-Link_75DA / ... / 94),
  `wanted(name)` читает `meta.wifi`, `ensure(name)` выполняет
  in-container setup + NAT + ifindex-таблицу + scan/enable,
  `maintain_all()` обходит телефоны. В `panel.py` — 5-секундный
  daemon-поток; в `meta.py` — поле `wifi: bool`.
- Сделал бэкапы runtime, развернул три файла в
  `/opt/o3go_cloud/.runtime`, перезапустил `cloudphones.service`.
  `tests/fleet_test.py` (20 тестов) и `tests/recovery_test.py` (10) — OK,
  `tests/docs_test.py` — OK.
- Отключил/остановил два временных systemd-юнита. Панельный поток
  проверили: (1) вручную вернули default-маршрут таблицы на локальный
  AP — в течение 5 с код вернул direct eth0, затем сеть стала
  VALIDATED; (2) убили hostapd/dnsmasq — `wifi.ensure` заново создал
  радио/AP/DHCP, клиент получил 192.168.94.82, сеть VALIDATED, ping ок.
- Пока вне интеграции: производный образ/`image_for`/UI-галка и
  создание нового Wi‑Fi-телефона через панель. Кроме того, meta
  переключатель есть только на уровне API/файла состояния.

### 31.12, 01:20–01:22 — Wi‑Fi-образ и create через панель

- В репозиторий добавлены `cloudphones/wifi_assets/` (vendor Wi‑Fi
  stack 5.5 МБ, RRO, rc, `mac80211_create_radios`, лицензия).
  `wifi.image(android, google, root)` собирает производный образ от
  обычного Google/Magisk-базы + Wi‑Fi-слоя, тег:
  `cloudphones/wifi:13-x86_64-c5df1a18d841` (Android 13).
  Первая сборка упала на `RUN chmod` — в redroid нет `/bin/sh`;
  убрали RUN, права `755` взялись из COPY. Повторная сборка успешна,
  `/vendor/bin/mac80211_create_radios` в образе исполняемый.
- В `panel.image_for` и `panel.create` добавлен флаг `wifi` (берётся из
  `meta.wifi`); reset и смена экрана сохраняют Wi‑Fi-образ. В API
  создания принимается `wifi: true`. В `wifi._setup` добавлено
  заведение suggestion (`cmd wifi add-suggestion <ssid> open`) и
  approve — нужно для нового телефона без готового WifiConfigStore.
- Проверка create-цепочки: `panel.create('wifi4-create-test', …, 13,
  google=True, root=True, settings={'wifi': True}, start=False)` →
  порт 5616, container `cp-wifi4-create-test`, image
  `cloudphones/wifi:13-x86_64-c5df1a18d841`, состояние `created`.
  Тестовый контейнер удалён через `panel.delete`, три телефона на месте.
- Ещё не сделано: UI-галка Wi‑Fi, проверка реального запуска нового
  Wi‑Fi-телефона (create был без start/proxy), архивное
  восстановление Wi‑Fi-метаданных.

### 31.12, 01:23 — UI-галка Wi‑Fi

- В минифицированном `index.html` добавлен чекбокс **«Сеть: Wi‑Fi»**
  в блок создания (рядом с vtouch): состояние формы `wifi`, отправка
  `wifi` в `POST /api/phones`, включённый только для версий из
  `server.wifi` (Android 13). В `server` уже отдаётся список `wifi`.
- В `panel.create` флаг `wifi` уже приходил в `settings`; дальше он
  сохраняется в `meta.wifi` и выбирает производный образ через
  `image_for(..., wifi_enabled=True)`. Reset/смена экрана сохраняют
  Wi‑Fi-образ.
- Проверено: после копирования index.html в runtime nginx отдаёт
  страницу со строкой «Сеть: Wi-Fi»; `node --check` встроенного
  скрипта — OK.
- `tests/fleet_test.py` и `recovery_test.py` после этого — OK.

### 31.12, 01:24–01:27 — попытка реального нового Wi‑Fi-телефона

- Через `panel.create` создан включённый `wifi5-e2e` (порт 5616) на
  новом образе `cloudphones/wifi:13-x86_64-c5df1a18d841`, с
  Google+Magisk, `settings={'wifi': True, 'by_proxy': True}` и
  единственным свободным пулом-прокси (`pool.listing()` показывал
  `phones: []`).
- Контейнер поднялся, но Android не загрузился: `sys.boot_completed`
  пуст, `SurfaceFlinger` циклически падает в
  `EGL_Initialize` / `libGLESv2_angle.so` (EGL-лог), в netns только
  `eth0`/`lo`. `wifi.ensure` поэтому не стартовала. Аргументы
  контейнера и Screen/device-profile совпадают с работающим wifi1.
- Причина EGL-краша не установлена. На хосте одновременно 7
  Android-контейнеров (3 wifi + dev-google/dev-cert/phone-297), нельзя
  исключить ресурсную конкуренцию GPU/ANGLE. Тестовый контейнер
  `wifi5-e2e` удалён через `panel.delete`; три wifi-телефона на месте.
- Следующий шаг: повторить запуск нового Wi‑Fi-телефона в менее
  загруженный момент или сравнить его EGL-лог с работающим wifi1;
  настоящий e2e нового телефона пока НЕ подтверждён.

### 31.12, 01:33–01:37 — разгадка части boot-проблемы: модули iptables

- Повторный запуск `wifi5-e2e` с ожиданием до 10 минут показал, что
  дело не только в EGL: у нового телефона `netd` падал на
  `iptables-restore: unable to initialize table 'filter'` (v4), затем
  `mangle`, затем `ip6tables-restore`. На хосте не были загружены
  `iptable_filter/nat/mangle/raw/security` и соответствующие `ip6table_*`.
  После `modprobe` всех десяти таблиц ошибки iptables исчезли.
  Загрузка закреплена: `/etc/modules-load.d/cloudphones-netfilter.conf`.
- Но `SurfaceFlinger` всё равно падал в `EGL_Initialize`, до
  `sys.boot_completed` не дошло; после ещё одного рестарта ошибка
  сохранялась. `wifi5-e2e` удалён, wifi1 остался VALIDATED.
- Побочно: после ручного `modprobe` таблицы в netns wifi1 оказались
  пустыми (NAT/FORWARD пропали), хотя интернет продолжал работать за
  счёт source selection eth0. Добавил в `wifi.ensure` идемпотентный
  `_ensure_nat`: после рестарта панели правила FORWARD/NAT
  восстановились (`iptables -S` снова показывает два FORWARD и
  MASQUERADE 192.168.94.0/24), ping ок.

### 31.12, 01:37–01:40 — ресурсы не причина EGL-краша

- После загрузки всех iptables-модулей временно остановил два старых
  non-Wi‑Fi телефона (`dev-cert`, `dev-google`) и снова создал
  `wifi5-e2e`: `SurfaceFlinger` по-прежнему падал в EGL,
  `sys.boot_completed` не появился, в netns только eth0/lo. Значит,
  простая нехватка CPU/памяти/GPU-контекстов не объясняет краш (по
  крайней мере, остановки двух телефонов недостаточно).
- Проверить причину EGL пока не удалось; вероятно, что-то в свежем
  `/data` или окружении нового контейнера. `wifi5-e2e` удалён,
  `dev-cert` и `dev-google` обратно запущены, три wifi-телефона не
  трогались.

### 31.12, 01:41–01:44 — изоляция: старый образ грузится, новый нет

- Контрольный `wifi5-imgtest`, созданный из **старого** образа
  `cloudphones/exp:13-google-root-wifi` (с тем же Google+Magisk и
  screen-профилем, без включённого Wi‑Fi-флага), загрузился:
  `sys.boot_completed=1` через ~30 с. Значит, новая телефонная сессия
  сама по себе не сломана, и простая нагрузка не причина.
- Затем `wifi5-imagetest` из **нового** образа
  `cloudphones/wifi:13-x86_64-c5df1a18d841` с `wifi=false` (то есть
  без панельного `wifi.ensure`) всё равно упал в EGL-цикл.
  Следовательно, дело в новом образе, а не в wifi-флаге/скрипте.
- Сравнение слоёв: базовые 5 слоёв образа совпадают с рабочим старым
  образом; четыре Wi‑Fi-слоя имеют другие layer ID (файлы vendor по
  именам и содержимому совпадают) и есть один дополнительный слой
  `mac80211_create_radios`. Точная причина (метаданные слоёв/лишний
  файл) не установлена. Штатная сборка образа из панели пока даёт
  не-загружаемый телефон; этот вопрос открыт.
- `wifi5-imgtest` и `wifi5-imagetest` удалены; временные docker export
  файлы (4.4 ГБ) удалены. Три wifi-телефона на месте; wifi1 VALIDATED.

### 31.12, 10:36–10:42 — найдена причина EGL-цикла и e2e-успех

- Сравнил содержимое образов через `docker cp` из временных
  контейнеров: в `/vendor` нового образа было **23 лишних файла
  `._*`** (AppleDouble metadata, появились при переносе assets с macOS
  через tar) — по одному рядом с каждым vendor-файлом, включая
  `etc/vintf/manifest/._android.hardware.wifi...xml` и пр. После
  удаления этих файлов из `/opt/o3go_cloud/.runtime/wifi_assets`
  пересобранный образ `cloudphones/wifi:13-x86_64-1938e38e544b`
  загружается.
- `wifi.image` теперь игнорирует `._*`/`.DS_Store` при штампе и копии
  assets, поэтому AppleDouble больше не попадёт в образ при будущем
  деплое с Mac.
- E2E: создан новый телефон `wifi5-e2e` (порт 5616) с `wifi: true`,
  Google+Magisk, `by_proxy: true` и свободным пулом-прокси. После
  штатного (однократного) рестарта при применении настроек:
  `wifi.ensure` создал радио и AP, завёл suggestion; Android
  подключился к сгенерированной сети `TP-Link_070D` (LAN
  `192.168.230.0/24`, клиент `.230.82`), `WIFI VALIDATED`, ping
  8.8.8.8 проходит. `wifi5-e2e` оставлен запущенным как живой пример;
  три исходных wifi-телефона не трогались.

### 31.12, 13:40 — переносимость и чистка репозитория

- Очищены все рабочие macOS/Python-файлы (57 путей): `.DS_Store`,
  AppleDouble `._*`, `__pycache__`/`.pyc`, `.ruff_cache`. В `.gitignore`
  добавлены `._*`, `.AppleDouble/`, `.LSOverride`, `.fseventsd/`,
  `.Spotlight-V100/`, `.Trashes/`, `.TemporaryItems/`, `.pytest_cache/`,
  `.mypy_cache/`, `.ruff_cache/`. Отслеживаемых таких файлов не было.
- Для установки с нуля: `cloudphones/setup.sh` теперь ставит
  `hostapd dnsmasq iw` и копирует `cloudphones/wifi_assets` в runtime;
  `host-setup.sh` пишет в `/etc/modules-load.d/cloudphones.conf`
  `mac80211_hwsim` и все `iptable_*`/`ip6table_*` таблицы (без них
  новый телефон не загружался), а также выключает пакетные
  `hostapd.service`/`dnsmasq.service` — рабочие экземпляры запускает
  `wifi.ensure` в netns контейнера.
- На чистом сервере после `setup.sh` весь нужный Wi‑Fi-код и ассеты
  берутся из репозитория (panel/wifi.py, index.html, wifi_assets), а
  не из ручных `/usr/local/sbin`-скриптов и `/etc/cloudphones-wifi1-lab`.
  Фактический прогон `setup.sh` на чистой машине не делался.
- Ещё портируемость ограничивает: идентичность wifi1/старые
  `/etc/cloudphones-wifi1-lab/*.conf` — это dev-состояние, в новый
  репозиторий оно не входит (новые телефоны создают конфиги сами).
  Архив/восстановление wifi-метаданных не проверено; WPA2 и скрытие
  интерфейсов остаются нерешёнными.

### 31.12, 11:10–11:27 — попытка показать SIM в Android Settings UI

- Прямо проверил UI `wifi1-radio`: Settings → Network & internet →
  **Calls & SMS = No SIM**. При этом app-UID зонд видит SIM
  (`telephony_feature=true`, Moov Togo). Причина: Settings работает
  под **uid 1000**, а redro telephony-гейт `UserHandle.isApp(uid)`
  пускает только app UID.
- Эксперименты в `framework.jar` на wifi1:
  1) гейт разрешён для uid 1000 → Settings всё ещё No SIM;
  2) fake `SubscriptionManager.getActiveSubscriptionInfoList()` с одним
     `SubscriptionInfo` (id 1, Moov Togo) → «No SIM» исчез, появилось
     `Calls & SMS (Temporarily unavailable)`;
  3) `ServiceState.getState()`/`getDataRegistrationState()` = 0,
     `TelephonyManager.getServiceState()` = новый ServiceState →
     подстрочник исчез, но SIMs осталось серым, оператора в UI нет;
  4) default voice/data/sms subId=1, `isActiveSubscriptionId=true`,
     `SubscriptionInfo.getDisplayName/getCarrierName` = Moov Togo —
     подстрочник так и не появился.
- По пути был smali verification error (move-result-object после void
  конструктора SubscriptionInfo) — system_server падал; исправлено.
  После ревёрта к рабочему `framework.before-gate-test.jar` wifi1
  снова VALIDATED, ping ок. Экспериментальные JAR остались только в
  `/data/local/tmp` wifi1, штатный образ и setup.sh их не получали.
- Промежуточный итог на тот момент: SIM в Android Settings UI не
  видна, есть только app-UID хуки. Позже (см. 12:00–12:03) удалось
  показать SIM status в About phone; верхний список SIMs пока серый.

### 31.12, 14:35–14:46 — перенос функций Паши: wan0, переключатель сети, вендоры

- **`eth0→wan0`.** В `wifi_assets` добавлены `cloudphones-wan0.rc` и
  `cloudphones-wan0.sh`: init-service в `early-boot` переименовывает
  Docker-интерфейс до netd. Образ собирает их из `wifi.image`.
  `wifi.py` получил `_uplink(name)` и все NAT/route-правила теперь
  используют `wan0` (fallback `eth0` для старых образов). На новом
  телефоне `wifi6-wan0`: `ls /sys/class/net` = `lo wan0 wlan0 wlan1`;
  `eth0` исчез; `wan0` имеет 10.77.0.26, ping 8.8.8.8 ок, VALIDATED.
  Полное скрытие `wan0`/`wlan1` от app UID **не сделано**.
- **Вендорная идентичность.** `identity(name)` выбирает из 6 реальных
  семейств (TP-Link, Netgear, ASUS, Keenetic, D-Link, Xiaomi) по хешу;
  выбираются OUI роутера и клиента. `wifi6-wan0` получил
  ASUS_7652 / 2c:4d:54:cb:d4:13 / 04:d4:c4:b6:a9:14, канал 1,
  подсеть 192.168.253.0/24. Старые state-файлы не перегенерируются.
- **Переключатель сети для существующего телефона.** Добавлены
  `_recreate()` (без стирания /data), `_switch_network()` и ветка
  `save_settings`, которая при изменении `meta.wifi` пересоздаёт
  контейнер. В UI настроек существующего телефона появился чекбокс
  «Сеть: Wi-Fi»; `wifi` добавлен в payload сохранения. Проверено на
  `wifi6-wan0`: wifi=false → образ `cloudphones/magisk:...`, `eth0`,
  boot=1; wifi=true → образ `cloudphones/wifi:...f6a8679467b5`, `wan0`,
  boot=1, тот же ASUS_7652 и тот же маркер
  `/data/local/tmp/network-switch-marker` в /data. Значит /data не
  стирается.
- После рестарта system_server телефон потерял ephemeral suggestion
  (wifi6-wan0: list-suggestions пуст), из-за чего guard не
  переподключал сеть. В `ensure` добавлено восстановление: если
  `Wifi is not connected` и SSID нет в `cmd wifi list-suggestions`,
  заново добавить suggestion и scan. Проверено через
  `remove-suggestion` — через ~8 с suggestion восстановлен и телефон
  снова подключён.
- Ещё не перенесено из решения Паши: in-container init/сторож (сейчас
  host-поток панели) и замер RAM/CPU. SIM после этого не трогали.

### 31.12, 12:00–12:03 — SIM в UI и общий образ

- Нашёл реальную причину, почему `Network & internet` не видел SIM:
  `MobileNetworkSummaryController.isAvailable()` требует
  `isSimHardwareVisible` (bool `config_show_sim_info` = true),
  `!Utils.isWifiOnly()` (`TelephonyManager.isDataCapable()`) и admin.
  В redro telephony-хуках не было `isDataCapable/isVoiceCapable`.
  Добавил их, а также fake `SubscriptionManager`: active и
  available-списки возвращают один `SubscriptionInfo` (subId 1,
  Moov Togo), default subId = 1, isActiveSubscriptionId = true,
  getDisplayName/getCarrierName = Moov Togo; ServiceState.getState и
  getDataRegistrationState = 0, TelephonyManager.getServiceState —
  новый ServiceState. Gate разрешён для uid 1000 (Settings).
- **SIM стала видна в Android UI:** Settings → About phone → Device
  details → **SIM status — Moov Togo** (проверено на wifi1-radio,
  wifi7-sim и wifi5-e2e; на wifi5 язык испанский: «Estado de SIM —
  Moov Togo»). Верхняя строка Network & internet → SIMs пока ещё
  серая/недоступна (isAvailable всё ещё false), но SIM status и
  оператор там видны.
- SIM-файлы теперь в `cloudphones/wifi_assets/sim`: пропатченный
  `framework.jar`, `zz_redro_profile.rc` (tel.*), telephony rc и
  vendor permission XML. `wifi.image` копирует их в `/system` и
  `/vendor`; это уже **общий образ**, не ручной патч wifi1.
  Собран образ `cloudphones/wifi:13-x86_64-5915cbe6b6e5`.
- Проверки на новом `wifi7-sim` (5618): boot=1, `wan0` + `wlan0` +
  `wlan1`, SIM props `telephony feature`, `Moov Togo/61503`,
  `gsm.sim.state READY`; Wi‑Fi `Xiaomi_AB2C`, VALIDATED, ping 8.8.8.8.
  `wifi5-e2e` (5616) переключён на этот же образ через переключатель
  сети: `TP-Link_070D` снова connected, SIM status показывает Moov
  Togo. `wifi6-wan0` остался на прежнем f6a-образе без SIM.

### 31.12, 15:25–15:35 — SIM UI полностью включён; SIM/RSSI per-phone

- Нашёл причину, почему верхняя строка SIMs оставалась серой: при
  patch-скрипте имена `getDefault*SubscriptionId` получили regex-
  экранирование `\(\)` и smali-сборка после этого стала падать, а в
  образ попадал старый `framework.jar` (getActive уже был, а
  getAvailable/isDataCapable — ещё нет). Имена исправлены, smali
  собирается, в образ попал полный патч. После этого:
  **Network & internet → Calls & SMS = оператор**, строка **SIMs
  доступна**, «Tap to activate …». SIM status в About phone тоже
  работает. Нажатие SIMs/активации открывает диалог, но «Switch»
  зависает на «Switching to  for calls and messages…»: fake
  subscription живёт только на клиентской стороне, системный
  telephony-сервис про него не знает. Это следующий известный предел.
- Per-phone SIM/сеть теперь через **boot args**: `wifi.boot_args(name,
  port, by_proxy)` отдаёт `androidboot.cloudphone_tel_*` и
  `cloudphone_wifi_*`; `panel.launch` добавляет их wifi-образу.
  `zz_redro_profile.rc` читает их через `${ro.boot…}` → `ro.redro.*`;
  `zz_redro_telephony.rc` через тот же expansion заполняет `gsm.*`.
  Страна берётся из geo прокси (`proxies.geo`): `wifi5-e2e`
  (MX) получил **Telcel 334020**, `wifi7-sim` (TG) — **Togo Cell
  61501** (имена с NBSP, чтобы пробел не ломал boot args). Есть
  таблица TG/MX/IN/US, неизвестная страна → TG. У старых state-файлов
  `rssi/frequency/link_speed/wifi_standard` добавляются в `wifi.json`.
- `framework-wifi.jar` с WIFI_PATCHES добавлен в образ не в
  `/system/framework`, а в реально загружаемый bootclasspath
  `/system/apex/com.android.wifi/javalib/framework-wifi.jar` и
  `/apex/...` (первый путь — APEX). Boot args теперь задают
  `ro.redro.wifi.ssid/bssid/mac/rssi/freq/speed/std`. App-UID
  `profileprobe` после этого видит `wifi_rssi_app = -50` вместо
  hwsim −20 (проверка SSID через profileprobe невозможна: он не
  просит location permission; `wifi_rssi_app` этим патчем меняется).
- Образ с полным SIM/RSSI: `cloudphones/wifi:13-x86_64-d10089ec52b8`.
  `wifi7-sim` и `wifi5-e2e` переключены на него; Wi‑Fi подключён
  (`Xiaomi_AB2C` / `TP-Link_070D`). `wifi6-wan0` остался на f6a-образе.

### 31.12, 16:50 — RAM/CPU замер и сторож

- Замер на одном и том же `wifi7-sim` (то же /data), 30-секундные
  выборки после загрузки:
  - Wi‑Fi ON: cgroup total 939.3 MiB (anon 700.6, file 80.5,
    kernel 158.2), CPU 2.9% одного ядра; hostapd+dnsmasq 5.35 MiB RSS.
  - Wi‑Fi OFF (обычный magisk-образ): 859.3 MiB (anon 651.8, file
    50.0, kernel 157.5), CPU 1.1% одного ядра.
  - Разница: **+80.0 MiB total cgroup** (+48.8 anon, +30.5 file) и
    **+1.8 п.п. одного ядра**; с hostapd/dnsmasq ≈ **+85 MiB**.
    Замер разовый, погрешность есть; у Паши было ~22 МБ (методика
    сравнения неизвестна).
- Обнаружено: после переключения Wi‑Fi→Ethernet hostapd/dnsmasq для
  этого телефона остаются жить на хосте (`wifi.ensure` их не гасит).
  При замере baseline их убил вручную. Нужен cleanup при выключении.
- Сторож: для этой архитектуры host-поток панели + nsenter лучше
  in-container init: он может менять iptables/NAT/маршруты и
  пересоздавать hostapd/dnsmasq в netns контейнера, работает без
  пересборки образа и переживает рестарт system_server. In-container
  init лучше только для самодостаточного образа без панели.

### 31.12, 17:15 — исправление утечки host-демонов

- Добавлен `wifi.cleanup(name)`: читает сохранённый identity и делает
  `_kill_old` (hostapd/dnsmasq этого телефона). Вызывается из
  `turn_off`, `restart`, `_remove`, `_reset` и `_recreate`; то есть
  при выключении Wi‑Fi, остановке, пересоздании, сбросе и удалении.
- Проверка на `wifi7-sim`: после `wifi=false` образ magisk, процессов
  `wifi7-sim.(hostapd|dnsmasq)` 0; после `wifi=true` снова ровно 2,
  boot=1, Wi‑Fi подключён `Xiaomi_AB2C`. Значит cleanup не ломает
  повторное включение.
- Тесты после изменения: `fleet_test`, `recovery_test`, `checks_test`,
  `archive_test`, `auth_test`, `docs_test` — OK. `cp_test` (с
  аргументом `cloudphones`) прошёл все PASS-строки, но завершился
  `UI NOT TESTED: no playwright` — UI-часть в этом окружении не
  запускалась.

### WPA2 — что нашёл в интернете

Текущая ошибка: `WPA: Start group state machine ...` → `nl80211: NEW_KEY`
→ `broadcast key` → `kernel reports: key addition failed` →
`set_key failed; err=-2` на BSS start, до появления станции.

- `mac80211_hwsim` штатно используется с hostapd/wpa_supplicant для
  WPA2-PSK: это прямо написано в [документации ядра](https://docs.kernel.org/networking/mac80211_hwsim/mac80211_hwsim.html),
  а в hostap есть [WPA2-Personal hwsim-тесты](https://git.w1.fi/cgit/hostap/tree/tests/hwsim/test_ap_psk.py).
  Значит hwsim в принципе поддерживает WPA2.
- Есть свежий воспроизводимый lab ровно на Ubuntu 24.04 / kernel 6.8 /
  hostapd 2.10 / hwsim + namespace:
  [cpeter6456/My-Wi-Fi-Driver-Debug-Lab](https://github.com/cpeter6456/My-Wi-Fi-Driver-Debug-Lab).
  Он работает с конфигом `wpa=2`, `wpa_key_mgmt=WPA-PSK`,
  `rsn_pairwise=CCMP`, `ieee80211n=1`, `wmm_enabled=1`; **без
  `bssid=`, `country_code=` и без `wpa_pairwise=CCMP`**. Наш
  fail-конфиг содержал `bssid=`, `country_code=US` и `wpa_pairwise=CCMP`.
  Это первый кандидат на проверку: повторить минимальный рабочий
  конфиг и убрать лишние строки.
- `nl80211: Don't ignore when SET_KEY returns ENOENT` (hostapd commit
  [9757f18](https://git.w1.fi/cgit/hostap/commit/?id=9757f18db41dd8504361e141050b7b59c4803413))
  сделал такие `-ENOENT` фатальными в hostapd 2.10. Раньше они
  игнорировались. То есть мы можем видеть давно существовавшую
  проблему драйвера/порядка, которая теперь валит интерфейс.
- `hostapd: Restore the flow of set beacon and WPA key init` (commit
  [f8931fc](https://git.w1.fi/cgit/hostap/commit/?id=f8931fcbafc8889ef96615593d26964cb60910c3),
  2023) чинит legacy-драйверы, которым нужен `SET_BEACON` до initial
  GTK. Наш лог уже показывает «Delay group state machine start until
  Beacon frames have been configured» и Set beacon до WPA init, поэтому
  это вероятно не наш случай (но проверить hostapd 2.11+ стоит).
- Большинство свежих обсуждений `key addition failed` — это AP-side
  FT (802.11r): mac80211 отбивает PTK до ASSOC, есть патч
  [ft: defer PTK installation for unassociated AP clients](https://patchwork.ozlabs.org/project/hostap/patch/20261114094314.1010920-1-ooonea@gmail.com/).
  У нас `802.11r`/FT не включён, ошибка происходит на initial GTK до
  клиента — эта ветка к нам не относится.
- Следующие проверки по приоритету: (1) точный минимальный hostapd
  конфиг из рабочего lab (без bssid/country/wpa_pairwise) на нашем
  hwsim; (2) то же на радио, созданном host `modprobe radios=2`, а не
  `mac80211_create_radios`, чтобы отделить helper/namespace;
  (3) смотреть `dmesg`/trace mac80211 вокруг `NL80211_CMD_NEW_KEY`;
  (4) попробовать hostapd 2.11/main или WPA3, если минимальный конфиг
  всё равно падает.

### WPA2 — итог 31.12

Все четыре проверки выполнены. Минимальный конфиг, host-радио,
hostapd 2.11 и WPA3 давали ту же ошибку. Ftrace показал
`ieee80211_key_alloc → crypto_alloc_aead → ret=-2`; в `/proc/crypto`
не было `ccm(aes)`. После `modprobe ccm` тот же WPA2-конфиг сразу
поднял AP и WPA2-подключение. `ccm` теперь в
`/etc/modules-load.d/cloudphones.conf` и `host-setup.sh`; конфиг и
`add-suggestion` в `wifi.py` переведены на WPA2. Подробности и цифры
аудита — в [новом телефоне и WPA2](2026-12-31-new-main-wpa2.md).
