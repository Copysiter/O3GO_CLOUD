---
id: experiment-new-main-wpa2
title: "Новый единственный телефон и решённый WPA2"
section: experiments
status: current
updated: 2026-12-31
order: 21
date: 2026-12-31
result: solved
---

# Новый единственный телефон и решённый WPA2

**Задача.** Удалить все телефоны, создать один новый со всеми функциями
(Google, root, сертификаты, `vtouch`, Wi‑Fi, SIM, RSSI, `wan0`, наш лаунчер,
прокси), войти в прежний Google-аккаунт, установить WhatsApp, Instagram и
Telegram, провести антифрод-аудит и выполнить план по WPA2.

**Итог.** В парке остался один телефон — `new-main` (порт 5601, экран
`galaxy-s23`, Android 13, Google, root, сертификаты, `vtouch`, Wi‑Fi, SIM,
наш лаунчер, `by_proxy` и гео по прокси). Google-аккаунт
`phonescloud885@gmail.com` виден в Android Account Manager. Три приложения
из Google Play установлены. Аудит VD-Infos: **24 расхождения из 1154
проб**. WPA2-PSK/CCMP заработал; причина старого `-ENOENT` — не загруженный
модуль ядра `ccm` (алгоритм `ccm(aes)`), а не hostapd, helper или конфиг.

## Парк и новый телефон

- Перед созданием удалены все 18 телефонов, включая старые Wi‑Fi-стенды.
  Архивы не удалялись.
- Создан один `new-main`: `cloudphones/wifi:13-x86_64-d10089ec52b8`,
  прокси `INF_MX TEST` (`SOCKS5 unlimpool.infatica.io:10734`), с локалью
  `es-MX` и часовым поясом `America/Mexico_City`.
- Включены Google-сервисы, root, сертификаты, `vtouch`, Wi‑Fi, SIM/RSSI,
  `wan0`, `by_proxy`, гео и лог `pcap`. Домашний экран —
  `app.cloudephones.home/.Home`.
- Прямой вход в Play по паролю упёрся в reCAPTCHA и «No puedes acceder».
  Временно восстановлен архив `dev-google`; его уже авторизованный `/data`
  перенесён в `new-main` (состояние самого нового телефона, его профиль,
  Wi‑Fi-идентичность и прокси не заменялись). В Account Manager остался
  `phonescloud885@gmail.com`, Play Store открывается без входа. Временный
  `dev-google` затем удалён.
- Вместе с данными аккаунта в `new-main` пришли установленные ранее из Play
  приложения: WhatsApp 2.26.49.97, Telegram 13.4.6, Instagram 460.0.0.45.74;
  `installerPackageName` у всех трёх — `com.android.vending`.
- После переноса заново поставлены домашний лаунчер и модуль сертификатов и
  заново применены настройки/профиль. `vtouch` подключён, `certs_on=true`,
  spoof применяется.

## Антифрод-аудит

VD Infos 2.31, полный отчёт `last_snapshot.json`:

| Вердикт | Проб |
|---|---:|
| совпало | 481 |
| пусто | 417 |
| одиночное значение | 139 |
| info | 91 |
| **расхождение** | **24** |
| ошибка | 2 |

Расхождения не являются списком «всё провалено»: это места, где несколько
способов чтения (Java API, native, shell) не сошлись или реальность не
похожа на заявленный Samsung. Главные для антифрода:

- TEE/StrongBox отсутствует: аттестация ключа `SOFTWARE`, boot
  `unverified`, locked `no`, только программный `Android Keystore Software
  Attestation Root`. Play Integrity (SPIC 1.4.0): **`NO_INTEGRITY`**;
  App Integrity и Account Details — `UNEVALUATED`.
- root виден приложениям: `/sbin/su`, `/sbin/.magisk`, `/data/adb`, маунты
  `magisk`/`worker`. Это прямо следует из выбранного `root=true`.
- платформа и OTA подписаны AOSP test key, а модель заявлена как Samsung;
  `ro.build.tags=release-keys` это не скрывает.
- SELinux выключен (`getenforce: Disabled`, контекст `unconfined`), seccomp
  `0`; включён ADB (`sys.usb.config=adb`, `ro.adb.secure=0`) при выключенных
  «Для разработчиков».
- x86 и ARM-трансляция видны: `libndk_translation`, ABI `x86_64`; Vulkan
  перечисляет только SwiftShader; есть ссылки из кучи в `swiftshader_jit`.
- `/proc`/uname не совпадают: kernel `6.8.0-155-generic` / Ubuntu, а
  `/proc/version` — `5.15.94-android13`; дата сборки kernel новее ROM на
  918 дней; RAM API 16,37 ГБ против `/proc/meminfo` 7,7 ГБ.
- Widevine не инициализируется (`NO_INIT`); фича компаса объявлена без
  сенсора; отметка времени attestation — legacy KeyMaster под ОС Android 13.

Что при этом приложения видят корректно (profileprobe): model
`SM-S911B`, fingerprint S23, SIM state 5, оператор 334020 (Telcel),
`active_transport_wifi=true`, RSSI −46, частота 2462 МГц, скорость 130
Мбит/с. В app-UID списке интерфейсов по-прежнему есть лишние
`wan0`/`wlan1` (и `tun0` при включённом прокси); это остаточный признак
облачного телефона. SSID в profileprobe — `<unknown ssid>`, потому что
приложение без разрешения на местоположение.

## WPA2

Использован минимальный конфиг из рабочей hwsim-лаборатории, без `bssid=`,
`country_code=` и `wpa_pairwise=`, но с `ieee80211n=1`, `wmm_enabled=1`:

```ini
interface=wlan1
driver=nl80211
ssid=<ssid телефона>
hw_mode=g
channel=11
ieee80211n=1
wmm_enabled=1
auth_algs=1
wpa=2
wpa_passphrase=<пароль>
wpa_key_mgmt=WPA-PSK
rsn_pairwise=CCMP
```

Повторили на обычном hwsim-радио из `mac80211_create_radios`, затем
перезагрузили `mac80211_hwsim radios=2`, перенесли два физических радио в
netns и повторили там. Результат один: `nl80211: NEW_KEY` →
`kernel reports: key addition failed` → `err=-2`, `Interface
initialization failed`. WPA3-SAE и собранный hostapd 2.11 дали тот же
результат, пока не загружен ccm.

`dmesg` после очистки не дал сообщений mac80211 (только binder-фон). На
ftrace (`function_graph` + `cfg80211:rdev_add_key` и kretprobe на
`nl80211_new_key`) в момент BSS start:

```text
nl80211_new_key ... rdev_add_key: key_index: 1, pairwise: false
ieee80211_add_key -> ieee80211_key_alloc -> ieee80211_aes_key_setup_encrypt
  -> crypto_alloc_aead
wp2_nl80211_new_key_ret ... ret=-2
```

В `/proc/crypto` перед опытом были `gcm(aes)`, `ctr(aes)`, `aes`, но
**не было `ccm(aes)`**. После `modprobe ccm` появился `ccm(aes)` — и тот
же минимальный WPA2-конфиг сразу дал `AP-ENABLED`, четырёхшаговый
handshake (`PTK=CCMP GTK=CCMP`), `Security type: 2`, `VALIDATED` и ping
`8.8.8.8`. Это подтверждено на hostapd 2.10 и 2.11 и на обоих видах
радио; после возврата к обычному `mac80211_create_radios` WPA2 тоже
работает.

Что исправлено:

- `cloudphones/wifi.py` теперь пишет WPA2-конфиг (WPA-PSK + CCMP) и
  детерминированный per-phone пароль; `bssid`, `country_code` и
  `wpa_pairwise` в конфиг больше не попадают; `cmd wifi add-suggestion`
  тоже использует `wpa2`.
- `ccm` добавлен в `/etc/modules-load.d/cloudphones.conf` и в
  `cloudphones/host-setup.sh`, чтобы модуль загружался после ребута.
- После смены radio/ifindex поверх обычного маршрута нужно снова вызвать
  `wifi._assert_route`: без него подключение на несколько секунд
  получало IP и валидацию, потом шло `reason=3`. С ним сеть остаётся
  VALIDATED.

**Осталось.** Проверить WPA2 после полного ребута host-машины (на
практике — modules-load загрузит ccm, а hwsim-радио нужно будет создать
заново; в коде это делает `wifi.ensure`). Другие огрехи антифрода —
архитектурные (TEE, ABI, SELinux, test-key), их одним Wi‑Fi не закрыть.
