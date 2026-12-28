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
scp -i $k -r ".\cloudphones" root@IP:/root/
ssh -i $k root@IP "bash /root/cloudphones/setup.sh"
```

**AWS (вход под ubuntu):**
```powershell
$k = "$env:USERPROFILE\.ssh\cloudphones_ed25519"
scp -i $k -r ".\cloudphones" ubuntu@IP:/home/ubuntu/
ssh -i $k ubuntu@IP "sudo bash /home/ubuntu/cloudphones/setup.sh"
```

Установщик остановится, если это не Ubuntu, если на сервере уже есть сайт или база, или если ядро не поддерживает binder.

**Обновление** делается теми же командами. Телефоны и данные сохраняются.

## 3. Вход в панель

```powershell
ssh -i $k -L 8200:127.0.0.1:8200 -L 8000:127.0.0.1:8000 root@IP
```
На AWS вместо `root` пиши `ubuntu`. Не закрывай это окно и открой http://127.0.0.1:8200. Из интернета панель не видна, пароля у неё нет: доступ защищает SSH.

## 4. Полезные команды на сервере

```bash
systemctl status cloudphones            # панель работает?
journalctl -u cloudphones -n 50         # ошибки панели
docker ps -a                            # телефоны
docker logs cp-ИМЯ                      # лог телефона
docker stats --no-stream                # память и процессор
systemctl status cloudphone-proxy@5601  # прокси телефона (номер порта)
```

## 5. После теста

Сервер надо **удалить**: Delete в Hetzner, Terminate в AWS. За выключенный деньги списываются дальше.
