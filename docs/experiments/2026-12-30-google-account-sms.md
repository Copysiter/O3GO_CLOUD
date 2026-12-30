---
id: experiment-google-account-sms
title: "Создание Google-аккаунта по SMS: что пробовали"
section: experiments
status: current
updated: 2026-12-30
order: 11
date: 2026-12-30
result: partial
---

# Создание Google-аккаунта по SMS

**Задача.** Войти в Google Play на `dev-google` без QR-кода.

**Что происходило.**

- старый `vexler1985@gmail.com` после ввода email уходит в reCAPTCHA; чекбокс
  зависает, «другой способ» отвечает «No puedes acceder»;
- выяснили путь через Play → «Crear cuenta» → на шаге Gmail выбрать
  «Usar un número de teléfono celular» → SMS-код;
- несколько номеров onlinesim отклонены с «Este número de teléfono ya se usó»;
  один номер принят, аккаунт создан, но после условий GMS вернул `NETWORK_ERROR`;
- после исправления сети `CAPTIVE_PORTAL` следующий аккаунт
  `phonescloud885@gmail.com` **добавился в Android** и Play Store вошёл.

**Ограничения.** Создание аккаунта не решает последующие проверки Google/WhatsApp.
Обычный вход в Play с этим аккаунтом на телефоне после этого не проверялся.

**Где инструкция.** [Создание Google-аккаунта по SMS](../guides/google-account-sms.md).

**Связи.** [CAPTIVE_PORTAL](2026-12-30-captive-portal.md),
[WebView](2026-12-30-webview.md).
