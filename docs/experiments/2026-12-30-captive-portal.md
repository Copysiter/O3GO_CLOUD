---
id: experiment-captive-portal
title: "CAPTIVE_PORTAL и NETWORK_ERROR после регистрации Google"
section: experiments
status: current
updated: 2026-12-30
order: 10
date: 2026-12-30
result: solved
---

# `CAPTIVE_PORTAL` и `NETWORK_ERROR`

**Вопрос.** Почему после принятия условий Google аккаунт создан, а в Android не
добавляется: GMS пишет `NETWORK_ERROR`?

**Наблюдение.**

- `dumpsys connectivity` на `dev-google`: активная сеть `eth0` имеет
  `CAPTIVE_PORTAL`, но не `VALIDATED`;
- в logcat одновременно `AuthCodeToLongLivedTokenExchangeCallback ... Connectivity
  error`, `signIn() -> NETWORK_ERROR`, `AddAccountTask Failed ... NETWORK_ERROR`;
- при этом веб-страницы Google открываются, Chrome на компьютере в аккаунт входит.

**Гипотеза.** Проверка captive portal через прокси не завершается; Android не
считает сеть валидной, и GMS не пропускает обмен authCode.

**Что меняли.**

```text
settings put global captive_portal_mode 0
reboot
```

**Результат.** Сеть стала `INTERNET&VALIDATED` без `CAPTIVE_PORTAL`. После
следующего SMS-аккаунта (`phonescloud885@gmail.com`) Play добавил его в Android:
`Accounts: 1`, Play Store вошёл. Это было **исправление, решающее проблему**, а не
просто догадка.

**Где теперь в коде.** `cloudphones/meta.py` (`apply_settings`) один раз ставит
`captive_portal_mode=0` для телефона и перезапускает его; дальше настройка
сохраняется. Это не должно было входить в перенос Паши — это наш отдельный баг.

**Что осталось.** Если сеть перестанет быть `VALIDATED`, смотреть в первую
очередь `dumpsys connectivity`; диагностический рецепт выше.
