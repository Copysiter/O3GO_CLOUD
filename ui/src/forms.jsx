import { useState } from 'react'
import { AudioLines, Copy, Cpu, ExternalLink, Eye, EyeOff, PanelTop, RefreshCw, Trash2 } from './icons'
import { Button } from './ui/button'
import { Choice, Field, IconButton, Message, Modal, Segment, Toggle } from './controls'
import { api, command, notifyError, sendFile, streamModes } from './api'

const versions = ['12', '13', '14', '15', '16']
const androidOptions = versions.map((v) => [v, 'Android ' + v])
const types = [
  ['socks5', 'SOCKS5'],
  ['http', 'HTTP'],
]
const noFilter = { version: 'all', route: 'all', sort: 'default' }
export { noFilter }
const labels = {
  create: ['Новый телефон', 'Создать'],
  proxy: ['Настройка прокси', 'Сохранить и проверить'],
  filters: ['Фильтры и сортировка', 'Применить'],
  settings: ['Настройки', 'Сохранить'],
  text: ['Ввод текста', 'Ввести'],
  url: ['Открыть ссылку', 'Открыть'],
  apk: ['Установка APK', 'Установить'],
  delete: ['Удалить телефон?', 'Удалить'],
  reset: ['Сбросить телефон?', 'Сбросить'],
  direct: ['Убрать прокси?', 'Убрать прокси'],
  clear: ['Очистить журнал?', 'Очистить'],
  code: ['Регистрация Google', 'Получить код'],
}
const busyNames = {
  create: 'Запуск Android. Первая загрузка образа может занять несколько минут.',
  apk: 'Устанавливаем приложение…',
  proxy: 'Настраиваем подключение…',
  check: 'Проверяем прокси…',
  reset: 'Пересоздаём телефон…',
}
const doneNames = {
  create: 'Телефон создан. Загрузка Android займёт около минуты.',
  direct: 'Прокси убран',
  text: 'Текст передан',
  url: 'Ссылка открыта',
  apk: 'Приложение установлено',
  reset: 'Телефон сброшен',
  delete: 'Телефон удалён',
  clear: 'Журнал очищен',
  settings: 'Настройки сохранены',
}
export default function Form({
  spec,
  phones,
  preferences,
  previewScale,
  setPreferences,
  filters,
  setFilters,
  onClose,
  refresh,
  notify,
}) {
  const kind = spec.kind
  const [name, setName] = useState(spec.phone?.name || phones[0]?.name || '')
  const phone = phones.find((p) => p.name === name)
  const [android, setAndroid] = useState('13'),
    [google, setGoogle] = useState(false),
    [root, setRoot] = useState(false)
  const [proxy, setProxy] = useState(''),
    [type, setType] = useState(phone?.proxy?.startsWith('HTTP ') ? 'http' : 'socks5')
  const [show, setShow] = useState(false),
    [busy, setBusy] = useState(''),
    [error, setError] = useState(''),
    [code, setCode] = useState('')
  const [prefs, setPrefs] = useState(preferences),
    [filter, setFilter] = useState(filters)
  const [remove, setRemove] = useState(false)
  const action = remove ? 'direct' : kind
  const [title, ok] = labels[action]
  const destructive = ['direct', 'delete', 'reset', 'clear'].includes(action)
  const changeAndroid = (v) => {
    setAndroid(v)
    if (+v < 13) setGoogle(false)
    if (+v > 14) setRoot(false)
  }
  const finish = (text) => {
    onClose()
    if (text) notify(text)
  }
  async function submit(e, check = false) {
    e.preventDefault()
    if (busy) return
    const values = check ? {} : Object.fromEntries(new FormData(e.currentTarget))
    if (action === 'filters') {
      setFilters(filter)
      onClose()
      return
    }
    if (action === 'settings') {
      setPreferences({ ...prefs, scale: spec.scale ?? prefs.scale })
      finish(doneNames.settings)
      return
    }
    const op = check ? 'check' : action
    setBusy(op)
    setError('')
    try {
      let result = {}
      if (op === 'create') {
        result = await api('phones', {
          name: values.name.trim(),
          android,
          google,
          root,
          type,
          proxy: proxy.trim(),
        })
      } else if (op === 'proxy' || op === 'direct') {
        if (op === 'proxy' && !proxy.trim()) throw new Error('Введите адрес прокси.')
        result = await command(name, 'proxy', { type, proxy: op === 'direct' ? '' : proxy.trim() })
      } else if (op === 'clear') {
        await api('events', { action: 'clear' })
      } else if (op === 'apk') {
        const f = values.file
        if (!f?.size || !f.name.toLowerCase().endsWith('.apk') || f.size > 1073741824)
          throw new Error('Выберите непустой файл .apk размером до 1 ГБ.')
        await sendFile(name, f)
      } else if (op === 'code') {
        const answer = await command(name, 'code')
        setCode(String(answer.code))
        return
      } else {
        result = await command(
          name,
          op,
          op === 'text' ? { text: values.text } : op === 'url' ? { url: values.url.trim() } : {}
        )
      }
      if (result.warning) {
        onClose()
        notify('Телефон создан. ' + result.warning, true)
      } else
        finish(
          result.ip
            ? (op === 'create' ? 'Телефон создан. IP через прокси: ' : 'IP телефона: ') + result.ip
            : doneNames[op]
        )
    } catch (err) {
      setError(notifyError(err))
    } finally {
      setBusy('')
      refresh(op === 'create')
    }
  }
  const proxyFields = (
    <>
      <Choice label="Протокол" name="type" options={types} value={type} onChange={setType} />
      <Field
        label={kind === 'create' ? 'Прокси · необязательно' : 'Адрес прокси'}
        id="proxy-value"
        className="col-span-full"
      >
        <div className="control row !pr-1">
          <input
            id="proxy-value"
            className="min-w-0 flex-1 outline-none"
            autoComplete="off"
            spellCheck={false}
            type={show ? 'text' : 'password'}
            placeholder="host:port:логин:пароль"
            name="proxy"
            value={proxy}
            onChange={(e) => setProxy(e.target.value)}
          />
          <IconButton
            label={show ? 'Скрыть адрес' : 'Показать адрес'}
            icon={show ? EyeOff : Eye}
            className="size-7"
            onClick={() => setShow(!show)}
          />
        </div>
      </Field>
    </>
  )
  return (
    <Modal title={title} busy={!!busy} onClose={onClose}>
      <form id={kind} onSubmit={submit} autoComplete="off" className="fields">
        <fieldset className="fields" disabled={!!busy}>
          {action === 'create' && (
            <>
              <Field label="Имя телефона" id="device-name">
                <input
                  id="device-name"
                  placeholder="Например, pixel-01"
                  className="control"
                  required
                  name="name"
                  maxLength={24}
                  pattern="[a-z0-9][a-z0-9\-]{0,23}"
                  title="Строчные латинские буквы, цифры и дефис. Первый символ — буква или цифра."
                />
                <p className="helper">До 24 символов. Строчные латинские буквы, цифры и дефис.</p>
              </Field>
              <div className="grid min-w-0 grid-cols-2 gap-3">
                <Choice
                  name="android"
                  label="Версия Android"
                  options={androidOptions}
                  value={android}
                  onChange={changeAndroid}
                />
                {proxyFields}
              </div>
              <div className="grid gap-2 border-t pt-3">
                <Toggle
                  label="Сервисы Google"
                  name="google"
                  checked={google}
                  disabled={+android < 13}
                  onChange={setGoogle}
                />
                <Toggle
                  label="Root (Magisk)"
                  name="root"
                  checked={root}
                  disabled={+android > 14}
                  onChange={setRoot}
                />
                <p className="helper">
                  {+android < 13
                    ? 'Сервисы Google доступны с Android 13.'
                    : +android > 14
                      ? 'Root доступен на Android 12–14.'
                      : 'Эти параметры задаются при создании телефона.'}
                </p>
                {root && (
                  <p id="rootNote" className="note">
                    Устанавливайте только проверенные модули. Через права root они могут получить доступ к
                    серверу и другим телефонам.
                  </p>
                )}
              </div>
            </>
          )}
          {action === 'proxy' && (
            <>
              {spec.pick ? (
                <Choice
                  label="Телефон"
                  name="phone"
                  options={phones.map((p) => [p.name, p.name])}
                  value={name}
                  onChange={(n) => {
                    setName(n)
                    setType(phones.find((p) => p.name === n)?.proxy?.startsWith('HTTP ') ? 'http' : 'socks5')
                    setError('')
                  }}
                />
              ) : null}
              <div className="note grid gap-1">
                <strong className="truncate">{name}</strong>
                <span className="break-all">{phone?.proxy || 'Без прокси · прямое подключение'}</span>
              </div>
              {proxyFields}
              {phone?.proxy && (
                <div className="flex flex-wrap gap-2">
                  <Button icon={RefreshCw} onClick={(e) => submit(e, true)}>
                    Проверить текущий
                  </Button>
                  <Button
                    className="text-destructive"
                    variant="ghost"
                    icon={Trash2}
                    onClick={() => {
                      setRemove(true)
                      setError('')
                    }}
                  >
                    Убрать прокси
                  </Button>
                </div>
              )}
            </>
          )}
          {action === 'filters' && (
            <>
              <Choice
                label="Сортировка"
                value={filter.sort}
                options={[
                  ['default', 'По имени'],
                  ['android', 'Сначала новые версии Android'],
                  ['state', 'Сначала включённые'],
                ]}
                onChange={(sort) => setFilter({ ...filter, sort })}
              />
              <Choice
                label="Система"
                value={filter.version}
                options={[['all', 'Все версии'], ...androidOptions]}
                onChange={(version) => setFilter({ ...filter, version })}
              />
              <Choice
                label="Подключение"
                value={filter.route}
                options={[
                  ['all', 'Все подключения'],
                  ['proxy', 'С прокси'],
                  ['direct', 'Без прокси'],
                ]}
                onChange={(route) => setFilter({ ...filter, route })}
              />
            </>
          )}
          {action === 'settings' && (
            <>
              <div className="field">
                <span className="field-title">Масштаб интерфейса</span>
                <Segment
                  label="Масштаб интерфейса"
                  items={[
                    ['compact', 'Компактный'],
                    ['large', 'Крупный'],
                  ]}
                  value={spec.scale ?? prefs.scale}
                  onChange={previewScale}
                />
              </div>
              <Choice
                label="Режим экрана по умолчанию"
                value={prefs.mode}
                options={streamModes}
                onChange={(mode) => setPrefs({ ...prefs, mode })}
              />
              <Toggle
                icon={AudioLines}
                label="Звук в видеопотоке"
                checked={prefs.audio}
                onChange={(audio) => setPrefs({ ...prefs, audio })}
              />
              <Toggle
                icon={Cpu}
                label="Нагрузка на сервер"
                checked={prefs.stats}
                onChange={(stats) => setPrefs({ ...prefs, stats })}
              />
              <Toggle
                icon={PanelTop}
                label="Обновлять превью телефонов"
                checked={prefs.tiles}
                onChange={(tiles) => setPrefs({ ...prefs, tiles })}
              />
              <p className="helper">
                В режиме «Быстрее» используется H.264, до 30 кадров/с. Во время управления телефоном фоновые
                снимки приостанавливаются.
              </p>
            </>
          )}
          {action === 'text' && (
            <Field id="send-text" label={'Текст для ' + name}>
              <input
                required
                name="text"
                className="control"
                id="send-text"
                maxLength={2000}
                pattern="[ -~]+"
                title="Латиница, цифры и знаки"
                placeholder="Введите текст"
              />
              <p className="helper">
                Поставьте курсор в нужное поле Android. Поддерживаются латиница, цифры и знаки.
              </p>
            </Field>
          )}
          {action === 'url' && (
            <Field id="send-url" label={'Ссылка для ' + name}>
              <input
                id="send-url"
                className="control"
                name="url"
                required
                type="url"
                pattern="https?://.+"
                maxLength={4096}
                placeholder="https://example.org"
              />
            </Field>
          )}
          {action === 'apk' && (
            <Field id="upload-apk" label={'Файл приложения для ' + name}>
              <input
                id="upload-apk"
                className="control !h-auto py-2 file:mr-2 file:cursor-pointer file:rounded-md file:bg-accent file:px-2 file:py-1"
                type="file"
                name="file"
                required
                accept=".apk"
              />
              <p className="helper">
                Файл .apk размером до 1 ГБ. Устанавливайте только приложения из надёжных источников.
              </p>
            </Field>
          )}
          {action === 'code' && (
            <div className="grid gap-3">
              <p>
                Получите код Android для регистрации <b>{name}</b> в Google. После сброса он изменится.
              </p>
              {code && (
                <>
                  <div className="note row justify-between">
                    <output className="select-all font-mono text-sm">{code}</output>
                    <IconButton
                      icon={Copy}
                      label="Скопировать"
                      onClick={() =>
                        navigator.clipboard
                          .writeText(code)
                          .then(() => notify('Код скопирован'))
                          .catch(() => setError('Выделите код и скопируйте его.'))
                      }
                    />
                  </div>
                  <a
                    className="row text-blue"
                    href="https://www.google.com/android/uncertified/"
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Открыть регистрацию Google <ExternalLink />
                  </a>
                  <p className="helper">
                    После регистрации через 10–15 минут выключите и снова включите телефон.
                  </p>
                </>
              )}
            </div>
          )}
          {action === 'direct' && (
            <p>
              Телефон <b>{name}</b> будет выходить в сеть напрямую с IP сервера.
            </p>
          )}
          {action === 'clear' && <p>Все записи журнала будут удалены. Телефоны и их настройки сохранятся.</p>}
          {action === 'reset' && (
            <p>
              Все данные на устройстве <b>{name}</b> будут стёрты. Сохранятся версия Android, параметры Google
              и Root, а также прокси.
            </p>
          )}
          {action === 'delete' && (
            <p>
              Телефон <b>{name}</b> будет удалён вместе со всеми приложениями и данными. Это действие нельзя
              отменить.
            </p>
          )}
        </fieldset>
        <Message error={!!error}>{error || (busy && (busyNames[busy] || 'Выполняем команду…'))}</Message>
        <div className="form-end">
          {action === 'filters' && (
            <Button
              variant="ghost"
              className="mr-auto !px-1"
              onClick={() => {
                setFilters(noFilter)
                onClose()
              }}
            >
              Сбросить
            </Button>
          )}
          <Button variant="ghost" disabled={!!busy} onClick={onClose}>
            {code ? 'Закрыть' : 'Отмена'}
          </Button>
          {!code && (
            <Button type="submit" disabled={!!busy} variant={destructive ? 'remove' : 'primary'}>
              {ok}
            </Button>
          )}
        </div>
      </form>
    </Modal>
  )
}
