import { ClipboardPaste, HardDrive, Layers3, ShieldCheck } from 'lucide-react'
import { Upload, Input, useData, validApk } from './resources'
import { Results } from './operations'
import { useRef, useState } from 'react'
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
  can,
  admin,
  storage,
  group,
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
  const [packages, setPackages] = useState([])
  const [name, setName] = useState(spec.phone?.name || phones[0]?.name || '')
  const phone = phones.find((p) => p.name === name)
  const creating = kind === 'create'
  const [server, serverError] = useData(creating ? 'server' : null)
  const [templates, templateError] = useData(creating ? 'templates' : null)
  const [screens, screenError] = useData(creating ? 'screens' : null)
  const [pool, poolError] = useData((creating || kind === 'proxy') && can('proxy') ? 'pool' : null)
  const [count, setCount] = useState(1),
    [template, setTemplate] = useState((creating && spec.pick) || 'none'),
    [screen, setScreen] = useState('basic')
  const [poolId, setPool] = useState('manual')
  const [results, setResults] = useState([])
  const free = pool?.filter((x) => !x.phones.length) || []
  const preset = templates?.find((x) => x.id === template)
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
  const textInput = useRef(null)
  async function pasteFromComputer() {
    const input = textInput.current
    try {
      // Only read after a click. Keep the text in the dialog for review.
      const value = (await navigator.clipboard.readText()).replace(/[\r\n\t]+/g, ' ')
      if (!input.isConnected) return
      if (!value) return setError('В буфере обмена нет текста')
      if (value.length + input.value.length - (input.selectionEnd - input.selectionStart) > input.maxLength)
        return setError('Одна строка может содержать до 5 000 символов')
      input.setRangeText(value, input.selectionStart, input.selectionEnd, 'end')
      setError('')
    } catch {
      setError('Нет доступа к буферу обмена. Вставьте текст вручную с помощью Ctrl+V или ⌘V.')
    } finally {
      input.focus()
    }
  }
  const action = remove ? 'direct' : kind
  const [title, ok] = labels[action]
  const destructive = ['direct', 'delete', 'reset', 'clear'].includes(action)
  const changeAndroid = (v) => {
    setAndroid(v)
    if (!server?.google?.includes(v)) setGoogle(false)
    if (!server?.root?.includes(v)) setRoot(false)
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
        if (template !== 'none' && !preset) throw Error('Не удалось получить шаблон. Откройте форму заново.')
        const base = values.name.trim()
        if (poolId === 'free' && free.length < count)
          throw Error('Недостаточно свободных прокси для всей группы')
        const names = Array.from({ length: count }, (_, i) =>
          count === 1 ? base : base + '-' + String(i + 1).padStart(2, '0')
        )
        if (names.some((n) => n.length > 24 || phones.some((p) => p.name === n)))
          throw Error('Проверьте длину имён и совпадения с существующими телефонами')
        const outcomes = []
        for (const [i, n] of names.entries()) {
          try {
            result = await api('phones', {
              name: n,
              android,
              google,
              root,
              screen,
              type,
              group: values.group,
              template: preset?.id,
              pool: poolId === 'free' ? free[i].id : poolId === 'manual' ? undefined : poolId,
              exclusive: poolId === 'free',
              proxy: poolId === 'manual' ? proxy.trim() : '',
            })
            outcomes.push({ name: n, error: result.warning })
          } catch (e) {
            if (count === 1) throw e
            outcomes.push({ name: n, error: e.message })
          }
          if (count > 1) setResults([...outcomes])
        }
        if (count > 1) return
      } else if (op === 'proxy' && poolId !== 'manual') {
        result = await command(name, 'pool', { id: poolId, country: values.country })
      } else if (op === 'proxy' || op === 'direct') {
        if (op === 'proxy' && !proxy.trim()) throw new Error('Введите адрес прокси.')
        result = await command(name, 'proxy', { type, proxy: op === 'direct' ? '' : proxy.trim() })
      } else if (op === 'clear') {
        await api('events', { action: 'clear' })
      } else if (op === 'apk') {
        const f = packages[0]
        if (!f?.size || !/\.(apk|apks|xapk|apkm)$/i.test(f.name) || f.size > 1073741824)
          throw new Error('Выберите непустой пакет Android размером до 1 ГБ.')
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
  if (results.length && !busy)
    return (
      <Modal title="Результаты создания" onClose={onClose}>
        <Results items={results} />
        <Button onClick={onClose}>Закрыть</Button>
      </Modal>
    )
  const loadError = serverError || templateError || screenError || poolError
  const proxyFields = can('proxy') && (
    <>
      {!!pool?.length && (
        <div className="col-span-full">
          <Choice
            label="Подключение"
            value={poolId}
            onChange={setPool}
            options={[
              ['manual', 'Вручную или без прокси'],
              ...(creating ? [['free', 'Каждому свой свободный · ' + free.length]] : []),
              ...pool.map((x) => [x.id, x.proxy + ' · ' + (x.phones.length ? 'занят' : 'свободен')]),
            ]}
          />
        </div>
      )}
      {pool?.find((x) => x.id === poolId)?.country && !creating && (
        <Input
          name="country"
          label="Страна"
          maxLength={2}
          defaultValue={pool.find((x) => x.id === poolId).country}
        />
      )}
      {poolId === 'manual' && (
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
      )}
    </>
  )
  return (
    <Modal title={title} busy={!!busy} onClose={onClose}>
      <form id={kind} onSubmit={submit} autoComplete="off" className="fields">
        <fieldset className="fields" disabled={!!busy}>
          {action === 'create' && (
            <>
              {!!templates?.length && (
                <Choice
                  label="Шаблон"
                  options={[['none', 'Без шаблона'], ...templates.map((t) => [t.id, t.title])]}
                  value={template}
                  onChange={setTemplate}
                />
              )}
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
                <Input
                  name="count"
                  label="Количество"
                  type="number"
                  min={1}
                  max={10}
                  defaultValue={1}
                  required
                  onChange={(e) => setCount(Number(e.target.value))}
                />
                <Input
                  key={template}
                  name="group"
                  maxLength={40}
                  label="Группа"
                  placeholder="Без группы"
                  defaultValue={group || preset?.group}
                  list="phone-groups"
                />
                {count > 1 && (
                  <p className="helper col-span-full">
                    К имени добавятся номера от -01 до -{String(count).padStart(2, '0')}.
                  </p>
                )}
                {preset ? (
                  <p className="note col-span-full">
                    Android {preset.android} ·{' '}
                    {screens?.find((x) => x.id === preset.screen)?.model || preset.screen} · Приложений{' '}
                    {preset.apps.length}
                  </p>
                ) : (
                  <>
                    <div className="col-span-full">
                      {screens?.length > 0 && (
                        <Choice
                          label="Размер экрана"
                          value={screen}
                          onChange={setScreen}
                          options={screens.map((x) => [
                            x.id,
                            [x.maker, x.model, x.width + ' × ' + x.height].join(' '),
                          ])}
                        />
                      )}
                    </div>
                    <Choice
                      name="android"
                      label="Версия Android"
                      options={server?.versions?.map((v) => [v, 'Android ' + v]) || androidOptions}
                      value={android}
                      onChange={changeAndroid}
                    />
                  </>
                )}
                {proxyFields}
              </div>
              {!preset && (
                <div className="grid gap-2 border-t pt-3">
                  <Toggle
                    icon={Layers3}
                    label="Сервисы Google"
                    name="google"
                    checked={google}
                    disabled={!server?.google?.includes(android)}
                    onChange={setGoogle}
                  />
                  <Toggle
                    icon={ShieldCheck}
                    label="Root (Magisk)"
                    name="root"
                    checked={root}
                    disabled={!admin || !server?.root?.includes(android)}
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
              )}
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
                    setProxy('')
                    setShow(false)
                    setPool('manual')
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
                  <Button
                    title="Заполнить форму текущими реквизитами, пароль останется скрыт"
                    onClick={async () => {
                      setBusy('load')
                      try {
                        const current = await api('phones/' + encodeURIComponent(name) + '/proxy')
                        setShow(false)
                        setPool('manual')
                        setProxy(current.line)
                        setType(current.type)
                        setError('')
                      } catch (e) {
                        setError(e.message)
                      } finally {
                        setBusy('')
                      }
                    }}
                  >
                    Изменить текущий
                  </Button>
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
              {admin && (
                <Button icon={HardDrive} onClick={storage}>
                  Хранилище архивов
                </Button>
              )}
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
                ref={textInput}
                maxLength={5000}
                placeholder="Введите текст"
              />
              <Button
                icon={ClipboardPaste}
                onClick={pasteFromComputer}
                disabled={!!busy}
                title="Вставить текст из буфера обмена в поле для проверки. Переносы строк станут пробелами."
              >
                Вставить с компьютера
              </Button>
              <p className="helper">
                Поставьте курсор в нужное поле Android. Для кириллицы и других символов используется временная
                клавиатура ADB Keyboard.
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
          {action === 'apk' && <Upload files={packages} setFiles={setPackages} />}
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
        <Results items={results} />
        <Message error={!!(error || loadError)}>
          {error || loadError || (busy && (busyNames[busy] || 'Выполняем команду…'))}
        </Message>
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
            <Button
              type="submit"
              disabled={
                !!busy ||
                (action === 'apk' && !validApk(packages)) ||
                (creating && (!server?.versions?.length || !!loadError))
              }
              variant={destructive ? 'remove' : 'primary'}
            >
              {ok}
            </Button>
          )}
        </div>
      </form>
    </Modal>
  )
}
