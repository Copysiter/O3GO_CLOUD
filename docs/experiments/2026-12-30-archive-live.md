---
id: experiment-archive-live
title: "Живой round-trip архива: локально и S3"
section: experiments
status: current
updated: 2026-12-30
order: 17
date: 2026-12-30
result: solved
---

# Живой round-trip архива: локально и S3

**Что проверяли.** Полный цикл «архив → удаление контейнера/данных → восстановление»
на расходном телефоне `arch-live-1`, Android 13, профиль Galaxy A04s (без прокси,
Google и Root). До начала — `android_id=b70855392d9050b7`,
fingerprint `samsung/a04sxx/a04s:13/TP1A.220624.014/A047FXXU6CWF1:user/release-keys`,
`ro.hardware=exynos850`, `ro.soc.model=exynos850`, `MemTotal 3858759 kB`.
В `/data` положили маркер `live-marker.txt`.

**Локальное хранилище.**

1. `archive` (storage local) освободил контейнер, `data/` и `state/`; снимок
   `520dccdd…` — 3 238 764 байта.
2. `restore` поднял контейнер и Android; после загрузки все поля из блока выше,
   Android ID и файл-маркер совпали с исходными.
3. Копия после восстановления осталась — её удалили только после проверки.

**S3 (Яндекс Object Storage, `cloudphones/archives`).**

1. Второй `archive` с `storage=s3` загрузил снимок
   `709dce73…` — 3 702 040 байт; после публикации локальные `data/` и `state/`
   удалены.
2. `restore` из S3: Android ID `b70855392d9050b7`, fingerprint, `ro.hardware`,
   `ro.soc.model`, `/proc/meminfo` и маркер снова совпали.

**Чип в этом же прогоне.** `/proc/cpuinfo` после применения профиля: 8 строк
`processor`, `CPU implementer: 0x41`, `CPU part: 0xd05`, `CPU variant: 0x1`,
`Hardware: Samsung EXYNOS 850`. Это подтверждает исправленную таблицу профиля.

**Уборка.** После проверки удалены оба снимка, тестовый телефон и его файлы.
Данные других телефонов не менялись.

**Связи.** [Руководство по архиву](../guides/archive.md),
[гонка TUN-интерфейса](2026-12-30-s3-restore-proxy-race.md).
