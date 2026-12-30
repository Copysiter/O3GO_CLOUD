---
id: guide-install
section: guides
status: current
updated: 2026-12-30
order: 1
---

# Аренда сервера и установка

Нужен **отдельный пустой** сервер: Ubuntu 24.04, ARM64, KVM или физический, root-доступ. Для теста хватит 4 ядер и 8 ГБ. Не размещайте телефоны рядом с другими сервисами, так как контейнеры получают полный доступ к системе. На Windows не работает.

## 1. Аренда для теста

Создайте свой SSH-ключ и добавьте на сервер только открытый ключ из файла `cloudphones_ed25519.pub`.

```powershell
ssh-keygen -t ed25519 -f "$env:USERPROFILE\.ssh\cloudphones_ed25519"
```

### Вариант А: Hetzner
1. Открой https://console.hetzner.cloud и создай отдельный проект `cloudphones`.
2. **Add Server**: Nuremberg, Helsinki или Falkenstein; Ubuntu 24.04; Arm64 (Ampere); **CAX21**, если его нет - CAX31. CX и CPX не подходят, это x86.
3. Добавь SSH-ключ, включи Public IPv4, в Firewall разреши входящие только на TCP 22.
4. Имя `cloudphones-test`, затем **Create & Buy now**.

### Вариант Б: AWS
1. Регион **Frankfurt**. Создай бюджет на 20 $: это уведомление, а не ограничение.
2. EC2 → Key Pairs → Import key pair: вставь ключ.
3. Launch instance: Ubuntu 24.04, **64-bit (Arm)**, **t4g.xlarge**, SSH только с **My IP**, диск 80 ГБ gp3.

### Российская карта
У Handyhost указаны МИР и СБП, но сервер большой и дорогой. Сначала спроси про тест.

### Что спросить у любого хостера
> Процессор ARM64? Виртуализация KVM или физический сервер? Есть ли root и можно ли загружать модули ядра (binder_linux)? Есть ли Ubuntu 24.04 и возврат денег?

OpenVZ и LXC не подходят.

## 2. Установка

Команды для PowerShell на рабочем компьютере. Замени `IP`.

**Hetzner (вход под root):**
```powershell
$k = "$env:USERPROFILE\.ssh\cloudphones_ed25519"
scp -i $k -r ".\cloudphones" ".\docs" root@IP:/root/
ssh -i $k root@IP "bash /root/cloudphones/setup.sh"
```

**AWS (вход под ubuntu):**
```powershell
$k = "$env:USERPROFILE\.ssh\cloudphones_ed25519"
scp -i $k -r ".\cloudphones" ".\docs" ubuntu@IP:/home/ubuntu/
ssh -i $k ubuntu@IP "sudo bash /home/ubuntu/cloudphones/setup.sh"
```

Установщик остановится, если это не Ubuntu, если на сервере уже есть сайт или база, или если ядро не поддерживает binder.

**Обновление.** Сохраните резервную копию рабочего каталога и конфигурации Docker. Дождитесь окончания операций с архивами. Установите весь комплект, включая видеосервис. Установщик сохраняет данные и повторно использует существующую БД. При первом запуске панель запоминает, какие контейнеры были включены, и переводит их на последовательный запуск. Автозапуск Docker для этих контейнеров отключается.

На выделенном сервере с уже работающим Docker используйте `sudo bash cloudphones/setup.sh --existing-docker` из корня проекта. В этом режиме рабочий каталог находится в `/opt/o3go_cloud/.runtime`. Стандартная установка использует `/opt/cloudphones`. Повторяйте тот же режим при обновлении. Установщик копирует документы из соседнего с `cloudphones` каталога `docs` для раздела «Знания».

## 3. Вход в панель

```powershell
ssh -i $k -L 8200:127.0.0.1:8200 -L 8000:127.0.0.1:18000 root@IP
```
На AWS вместо `root` пиши `ubuntu`. Не закрывай это окно и открой http://127.0.0.1:8200. Панель требует входа и при подключении через SSH. Логин первого администратора — `admin`. На сервере выполните `sudo cat /opt/cloudphones/accounts/INITIAL-ADMIN-PASSWORD.txt` либо `sudo cat /opt/o3go_cloud/.runtime/accounts/INITIAL-ADMIN-PASSWORD.txt` для установки с существующим Docker. Смените временный пароль при входе. [Управление доступом](access.md).

По умолчанию архивы локальные. Для S3 настройте доступ службы и выполните проверку бакета в панели. [Инструкция по архивам](archive.md).

## 4. Полезные команды на сервере

```bash
systemctl status cloudphones            # панель работает?
journalctl -u cloudphones -n 50         # ошибки панели
systemctl list-timers 'cloudphones-*'   # периодические проверки
journalctl -b -u cloudphones-host -u dev-binderfs.mount
journalctl -b -u ws-scrcpy-web -u cloudphones-video-check
cat /run/cloudphones-host.status        # ok или причина ожидания
curl -fsS http://127.0.0.1:18000/healthz
docker ps -a                            # телефоны
docker logs cp-ИМЯ                      # лог телефона
docker stats --no-stream                # память и процессор
systemctl status cloudphone-proxy@5601  # прокси телефона (номер порта)
```

## 5. Восстановление после обновлений и перезагрузки

На Ubuntu с `linux-image-virtual` установщик добавляет `linux-image-generic` той же версии, если она есть в APT. Этот метапакет включает `linux-modules-extra` при обновлениях ядра. Загрузка Binder настроена в `/etc/modules-load.d/cloudphones.conf`, монтирование `/dev/binderfs` запланировано до Docker. Служба `cloudphones-adb` запускает локальный ADB.

`cloudphones-host` при старте и примерно раз в минуту проверяет устройства Binder, Docker, изоляцию сети телефонов и ADB. При необходимости она ставит отсутствующие системные утилиты и `linux-modules-extra` для запущенного ядра, загружает модуль, монтирует binderfs, создаёт отсутствующую сеть и запускает ADB. Для установки пакетов нужны доступные репозитории Ubuntu. Существующую сеть с другими параметрами служба сохраняет и сообщает о проблеме. Автоматический ремонт не перезапускает общий Docker и не перезагружает хост.

Пока проверка не пройдена или её результат старше трёх минут, очередь запуска Android ждёт. Причина видна на карточке телефона и в журнале панели. После восстановления запускаются только телефоны, отмеченные для включения. Просмотр панели при сбое Binder остаётся доступен. Порядок проверки видеосервиса описан в [инструкции по видео](../architecture/video.md).

## 6. После теста

Сервер надо **удалить**: Delete в Hetzner, Terminate в AWS. За выключенный деньги списываются дальше.
