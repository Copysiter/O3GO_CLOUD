---
id: experiment-test-6-play-protect
title: "test-6: Play Protect отклонил установку APK"
section: experiments
status: current
updated: 2026-12-30
order: 15
date: 2026-12-30
result: blocked
---

# `test-6`: Play Protect и `INSTALL_FAILED_VERIFICATION_FAILURE`

**Симптом.** При установке `app-site_net-release1.apk` (`ru.o3goteam.mobile`):

```text
Failure [INSTALL_FAILED_VERIFICATION_FAILURE: Install not allowed]
```

**Лог.** `Finsky` раздел `VerifyApps`:

```text
Install-time verification requested for package ru.o3goteam.mobile
... overallScanResult ... verdict: 3
... User selected REJECT for id=0
... Returning package verification result ... result=REJECT
PackageInstallerSession: ... failed: INSTALL_FAILED_VERIFICATION_FAILURE: Install not allowed
```

**Что это значит.** На самом телефоне показалось окно Play Protect, оно было
отклонено. `verifier_verify_adb_installs` и `package_verifier_enable` у test-6
равны `null` (поведение по умолчанию). `ro.hardware=redroid`, `ro.debuggable=1`,
профиль устройства не назначен — новые изменения идентичности к ошибке не
относятся.

**Варианты решения.**

1. Повторить установку и нажать на телефоне «Install anyway» / «More details».
2. Только на test-6 временно:
   `settings put global verifier_verify_adb_installs 0`
   (и при необходимости `package_verifier_enable 0`), установить, вернуть назад.

**Статус:** открыто; ждём решение пользователя. Ничего не меняли.
