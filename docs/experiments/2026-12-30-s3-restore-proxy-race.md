---
id: experiment-s3-restore-proxy-race
title: "S3-восстановление dev-google: гонка TUN-интерфейса прокси"
section: experiments
status: current
updated: 2026-12-30
order: 16
date: 2026-12-30
result: solved
---

# S3-восстановление dev-google: гонка TUN-интерфейса прокси

**Симптом.** После архивации `dev-google` в S3 восстановление упало на этапе
«Создание контейнера» с `Сбой на этапе «Создание контейнера» (UserError)`.

**Что показали журналы.**

- задания архива: `restore`, `stage` дошёл до «Создание контейнера», ошибка
  `UserError` без текста;
- Docker в это время контейнер `cp-dev-google` не создавал;
- журнал `cloudphone-proxy@5609`: сервис запустился, но через 25 секунд упал в
  `proxies.attach()` на команде
  `ip route replace default dev cpt5609 table 5609`:
  `UserError: Error: Device for nexthop is not up.`

**Причина.** `attach()` ждал только появления `/sys/class/net/cpt5609`, но TUN
появляется раньше, чем получает флаг `IFF_UP`. После архивации (когда прокси-сервис
был выключен) _первый_ запуск поймал это окно. Ошибка возникала до `docker create`,
поэтому подпись стадии «Создание контейнера» вводила в заблуждение.

**Исправление.**

- ждать не наличие файла, а `IFF_UP` в `/sys/class/net/cpt<порт>/flags` (до 20 с);
- разделить стадии «Подключение прокси» и «Создание контейнера»;
- показывать текст `proxies.UserError` в задании вместо общего
  `Сбой на этапе ... (UserError)`.

**Проверка.** Повторное восстановление того же S3-снимка прошло: контейнер
`cp-dev-google` создан на порту 5609, Android загрузился (`sys.boot_completed=1`),
`ro.product.model=SM-S911B`, `ro.hardware=qcom`. Маркер `restored` стоит у снимка,
сам снимок остался в архиве.

**Связи.** [Руководство по архиву](../guides/archive.md),
[работа с прокси](../architecture/overview.md).
