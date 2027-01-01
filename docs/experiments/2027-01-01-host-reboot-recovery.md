---
id: experiment-host-reboot-recovery
title: "После перезапуска host: hwsim не загрузился, ADB offline"
section: experiments
status: current
updated: 2027-01-01
order: 22
date: 2027-01-01
result: solved
---

# После перезапуска host: hwsim не загрузился, ADB offline

**Симптомы.** Утром оба телефона показывали «Ожидание Android», у
пользовательского `phone-2e48a996d4` в заметке было `Рабочий стол не
настроен: adb: device offline`, у `new-main` — `Геопозиция по прокси не
применилась: cmd: Can't find service: appops`. ADB показывал оба порта
`offline`; в логах cloudphones.service каждые 6 секунд:

```text
wifi new-main: RuntimeError('mac80211_create_radios: ')
wifi phone-2e48a996d4: RuntimeError('mac80211_create_radios: ')
```

**Причина.** Host-машина перезагрузилась. `ccm` из
`/etc/modules-load.d/cloudphones.conf` загрузился, но **`mac80211_hwsim`
не был записан в живой файл** (он был только в
`cloudphones/host-setup.sh`, а рабочий `/etc/modules-load.d/cloudphones.conf`
раньше создавали вручную). Поэтому `lsmod` не содержал `mac80211_hwsim`,
`/sys/class/ieee80211` был пуст, а helper `mac80211_create_radios` ничего
не создавал. Wi‑Fi не поднимался, `device.ready` не выставлялся, экран
был закрыт «Ожиданием Android». ADB-сервер после ребута сохранил старые
подключения как `offline`. `appops` ещё не существовал, потому что
system_server не успел завершить старт.

**Что сделано.**

- `sudo modprobe mac80211_hwsim`; добавил `mac80211_hwsim` в живой
  `/etc/modules-load.d/cloudphones.conf` (в `host-setup.sh` он уже был).
- Сбросил ADB-сервер (`adb reconnect offline`, затем `adb kill-server` /
  `start-server`) и переподключил 5601/5602 — оба стали `device`.
- `systemctl restart cloudphones.service`; оба телефона заново прошли
  `device.booted`, получили `ready=True`, `problem=None`.
- После старта `appops` снова доступен; geo-состояние `new-main` —
  `применена`, координаты Мексики; обоих телефонов Wi‑Fi подключён в
  WPA2 (`Security type: 2`, `wpa2-psk`), у `new-main` — `Xiaomi_EEDE`, у
  `phone-2e48a996d4` — `ASUS_0D06`.
- В `wifi._setup()` добавлен запасной `modprobe mac80211_hwsim`, если
  физических hwsim-радио нет: старый/неполный modules-load больше не
  оставит парк без Wi‑Fi после ребута.

**Проверка.** `/api/phones`: оба `state=running`, `ready=True`, `problem=None`;
`adb devices` — оба `device`; screenshots получаются (новый телефон —
720×1520, `new-main` — 1080×2340). Пользовательский телефон не удалялся
и его настройки не менялись.

**Вывод.** Это регрессия host-развёртывания, а не поломка Android-образов:
после ребута не хватало `mac80211_hwsim`, а ADB и appops — ложные
симптомы того же незавершённого старта.
