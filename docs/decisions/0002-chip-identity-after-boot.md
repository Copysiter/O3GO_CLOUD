---
id: adr-0002-chip-identity-after-boot
title: "ADR 0002 — Идентичность чипа меняется после загрузки"
section: decisions
status: current
updated: 2026-12-30
order: 11
---

# ADR 0002 — Идентичность чипа меняется после загрузки

**Контекст.** `ro.hardware` нельзя передавать аргументом загрузки: графический
HAL redroid завязан на `redroid` и уходит в цикл перезапуска поверхности.

**Решение.** Телефон штатно стартует как redroid. После загрузки `resetprop`
выставляет `ro.hardware`, `ro.boot.hardware`, `ro.board.platform`,
`ro.soc.manufacturer`, `ro.soc.model`, `ro.debuggable=0`; затем один раз
перезапускается framework. Перезапуска нет, если resetprop не подтвердил
значения; повтор — через 30 минут.

**Последствия.** `Build.HARDWARE` и `Build.*` после рестарта показывают SoC
профиля; `/proc` остаётся смонтированным. Если механизм сломается, видимый
признак — `ro.hardware=redroid`. Ротация `ro.hardware` обратно на `redroid`
без перезагрузки контейнера не требуется.

**Связи.** [Идентичность устройства](../architecture/device-identity.md),
[различия версий](../migration/pasha-versions.md#идентичность-чипа).
