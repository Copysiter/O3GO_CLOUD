# Cloudephones Home

Небольшой лаунчер для Android 12 и новее. Цвет рисуется самим приложением. Лаунчер не загружает обои и не запрашивает сетевые разрешения. Исходный APK для установки лежит в `cloudphones/home.apk`.

Для сборки нужны JDK, Android SDK Platform 35, Build Tools 35.0.0 и zip. Задайте `ANDROID_HOME`, путь к закрытому хранилищу подписи в `HOME_KEYSTORE` и пароль в `HOME_STOREPASS`. Запустите `./launcher/build.sh`. Держите ключ вне Git и сохраняйте его для обновления уже установленных копий.
