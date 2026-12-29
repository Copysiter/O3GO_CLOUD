import { useState, useEffect, useCallback } from 'react'
import {
  CloudUpload,
  Folder,
  Info,
  X,
  PackageCheck,
  Plus,
  Trash2,
  Box,
  KeyRound,
  ScrollText,
  CalendarClock,
  LayoutTemplate,
  Copy,
  RefreshCw,
} from 'lucide-react'
import { Button } from './ui/button'
import { Choice, Field, IconButton, Message, Modal, Toggle } from './controls'
import { api, command } from './api'

export async function eachLimit(items, task) {
  let cursor = 0
  async function worker() {
    while (cursor < items.length) {
      const index = cursor++
      await task(items[index], index)
    }
  }
  await Promise.all(Array.from({ length: Math.min(items.length, 4) }, worker))
}
export function useData(path, delay = 0) {
  const [value, setValue] = useState(null),
    [error, setError] = useState(''),
    [revision, next] = useState(0)
  const reload = useCallback(() => next((v) => v + 1), [])
  useEffect(() => {
    if (!path) return
    const c = new AbortController()
    let timer
    const read = async () => {
      try {
        if (!document.hidden || !delay || !timer) {
          const data = await api(path, undefined, c.signal)
          if (!c.signal.aborted) {
            setValue(data)
            setError('')
          }
        }
      } catch (e) {
        if (!c.signal.aborted) setError(e.message)
      } finally {
        if (delay && !c.signal.aborted) timer = setTimeout(read, delay)
      }
    }
    read()
    return () => {
      c.abort()
      clearTimeout(timer)
    }
  }, [path, revision, delay])
  return [value, error, reload]
}
export const dt = (t) =>
  t ? new Date(t * 1000).toLocaleString('ru-RU', { dateStyle: 'short', timeStyle: 'short' }) : '—'
export const size = (n) => (n < 1048576 ? Math.ceil(n / 1024) + ' КБ' : (n / 1048576).toFixed(1) + ' МБ')
function apkIssues(files, existing = []) {
  const names = new Set(existing.map((x) => x.file.toLowerCase()))
  return files.map((file) => {
    if (!/^.+\.(apk|xapk|apks|apkm)$/i.test(file.name)) return 'Неподдерживаемый формат'
    if (!file.size) return 'Файл пуст'
    if (file.size > 1073741824) return 'Размер превышает 1 ГБ'
    const name = file.name.toLowerCase()
    if (names.has(name)) return 'Сборка с таким именем уже добавлена'
    names.add(name)
    return ''
  })
}

export function Upload({ multiple = false, files, setFiles, existing }) {
  const [drag, setDrag] = useState(false)
  const [error, setError] = useState('')
  const issues = apkIssues(files, existing)
  const filled = files.length > 0
  const caption = multiple
    ? filled
      ? 'Добавить ещё'
      : 'Выбрать файлы'
    : filled
      ? 'Заменить файл'
      : 'Выбрать файл'
  function add(incoming) {
    setDrag(false)
    if (!incoming.length) return
    if (!multiple && incoming.length > 1) {
      setFiles([])
      setError('Для установки на телефон выберите один файл.')
      return
    }
    setError('')
    setFiles(multiple ? [...files, ...incoming] : [...incoming])
  }
  return (
    <>
      <label
        className={'apk-drop' + (drag ? ' drag' : '') + (filled ? ' filled' : '')}
        onDragOver={(e) => {
          e.preventDefault()
          setDrag(true)
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault()
          if (!e.currentTarget.querySelector('input').matches(':disabled')) add(e.dataTransfer.files)
        }}
      >
        <input
          id="upload-apk"
          type="file"
          aria-label={caption}
          aria-describedby="apk-formats apk-note"
          title={
            multiple
              ? 'Добавить одну или несколько сборок в библиотеку'
              : 'Выбрать сборку для установки на телефон'
          }
          accept=".apk,.xapk,.apks,.apkm"
          multiple={multiple}
          onChange={(e) => {
            add(e.target.files)
            e.target.value = ''
          }}
        />
        <span className="apk-symbol">
          <CloudUpload />
        </span>
        <strong>Перетащите {multiple ? 'файлы' : 'файл'} сюда</strong>
        <span className="apk-formats" id="apk-formats">
          APK, XAPK, APKS, APKM · до 1 ГБ{multiple ? ' каждый' : ''}
        </span>
        <span className="apk-choose">
          {filled && multiple ? <Plus /> : <Folder />}
          {caption}
        </span>
      </label>
      <ul className="apk-files" aria-live="polite" aria-label="Выбранные файлы">
        {files.map((file, i) => {
          const ext = file.name.match(/\.(apk|xapk|apks|apkm)$/i)?.[0] || ''
          return (
            <li key={file.name + i} className={issues[i] ? 'invalid' : ''}>
              <span className="iconbox">{issues[i] ? <Info /> : <Box />}</span>
              <div className="min-w-0">
                <div className="apk-name" title={file.name}>
                  <span className="truncate">{file.name.slice(0, file.name.length - ext.length)}</span>
                  {ext}
                </div>
                <small>{issues[i] || size(file.size)}</small>
              </div>
              <IconButton
                label={'Убрать ' + file.name}
                icon={X}
                onClick={() => setFiles(files.filter((_, index) => index !== i))}
              />
            </li>
          )
        })}
      </ul>
      {error && <Message error>{error}</Message>}
      <p className="helper apk-note" id="apk-note">
        <Info />
        Наборы с OBB не поддерживаются.
      </p>
    </>
  )
}
export const validApk = (files) => files.length === 1 && !apkIssues(files).some(Boolean)

function LibraryUpload({ existing, reload, close }) {
  const [files, setFiles] = useState([])
  const [pending, setPending] = useState('')
  return (
    <Editor
      title="Загрузить приложения"
      submit="Добавить"
      onClose={close}
      blocked={!files.length || apkIssues(files, existing).some(Boolean)}
      onSave={async () => {
        try {
          for (const file of files) {
            setPending(file.name)
            await api('apps?name=' + encodeURIComponent(file.name), file)
            setFiles((list) => list.filter((f) => f !== file))
          }
        } finally {
          setPending('')
          reload()
        }
      }}
    >
      <Upload multiple files={files} setFiles={setFiles} existing={existing} />
      {pending && <p className="helper break-all">Загружаем {pending}</p>}
    </Editor>
  )
}
export function Input({ label, name, ...props }) {
  return (
    <Field label={label} id={'f-' + name}>
      <input className="control" id={'f-' + name} name={name} {...props} />
    </Field>
  )
}
export function Editor({
  wide,
  title,
  children,
  onClose,
  onSave,
  submit = 'Сохранить',
  danger,
  blocked = false,
}) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  const save = async (e) => {
    e.preventDefault()
    if (busy) return
    const data = Object.fromEntries(new FormData(e.currentTarget))
    setBusy(true)
    setError('')
    try {
      if ((await onSave(data)) !== false) onClose()
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal wide={wide} title={title} busy={busy} onClose={onClose}>
      <form className="fields" onSubmit={save} autoComplete="off">
        <fieldset disabled={busy} className="fields">
          {children}
        </fieldset>
        <Message error={!!error}>{error || (busy ? 'Выполняем операцию…' : '')}</Message>
        <div className="form-end">
          <Button variant="ghost" disabled={busy} onClick={onClose}>
            Отмена
          </Button>
          <Button type="submit" disabled={busy || blocked} variant={danger ? 'remove' : 'primary'}>
            {submit}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
function Row({ icon: Icon, title, detail, children }) {
  return (
    <article className="resource panel">
      <span className="iconbox">
        <Icon />
      </span>
      <div className="resource-copy">
        <strong>{title}</strong>
        <p>{detail}</p>
      </div>
      <div className="actions">{children}</div>
    </article>
  )
}
export function TargetList({ phones, names, setNames }) {
  return (
    <div className="grid gap-1.5 max-h-52 overflow-auto">
      {!phones.length && <p className="helper">Подходящих телефонов нет</p>}
      {phones.map((p) => (
        <Toggle
          key={p.name}
          label={p.title || p.name}
          checked={names.includes(p.name)}
          onChange={(on) => setNames(on ? [...names, p.name] : names.filter((n) => n !== p.name))}
        />
      ))}
    </div>
  )
}
export function Installed({ phones }) {
  const [selected, select] = useState('')
  const online = phones.filter((p) => p.state === 'running' && !p.lease && !p.archiving && !p.checking)
  const name = online.find((p) => p.name === selected)?.name || online[0]?.name
  if (!name)
    return <p className="panel p-8 text-center text-sub">Включите телефон, чтобы увидеть его приложения.</p>
  return (
    <section className="grid gap-4">
      <Choice
        label="Телефон"
        value={name}
        onChange={select}
        options={online.map((p) => [p.name, p.title || p.name])}
      />
      <Packages key={name} name={name} />
    </section>
  )
}

function Packages({ name }) {
  const [items, error, reload] = useData('phones/' + encodeURIComponent(name) + '/installed')
  const [query, search] = useState('')
  const matches = items?.filter((item) => item.package.toLowerCase().includes(query.trim().toLowerCase()))
  return (
    <>
      <div className="row">
        <input
          type="search"
          aria-label="Поиск по пакетам"
          placeholder="Поиск по пакетам"
          className="control"
          value={query}
          onChange={(e) => search(e.target.value)}
        />
        <IconButton label="Обновить список" icon={RefreshCw} onClick={reload} />
      </div>
      <Message error={!!error}>{error || (!items ? 'Загружаем приложения…' : '')}</Message>
      <div className="fleet-rows">
        {!error && matches?.length === 0 && (
          <p className="panel p-8 text-center text-sub">
            {query ? 'Совпадений нет' : 'На телефоне нет пользовательских приложений.'}
          </p>
        )}
        {matches?.map((item) => (
          <Row key={item.package} icon={PackageCheck} title={item.package} detail={name} />
        ))}
      </div>
    </>
  )
}
export const status = (x) =>
  x?.failed
    ? 'Ошибка проверки'
    : x?.ip
      ? [x.ip, x.country, x.changes ? 'IP меняется' : '', dt(x.time)].filter(Boolean).join(' · ')
      : 'Проверки ещё не было'
const rights = { view: 'Просмотр', control: 'Управление', create: 'Управление и создание' }
const info = {
  apps: ['Загрузить приложение', 'Загрузите приложение для проверки и установки на телефоны.'],
  keys: ['Создать ключ', 'Создайте отдельный ключ для каждой программы.'],
  leases: ['', 'Сейчас у программ нет занятых телефонов.'],
  requests: ['', 'Здесь появятся обращения программ к API.'],
  templates: ['Новый шаблон', 'Выберите существующий телефон и сохраните его настройки.'],
}
export function Resources({ page, phones, can, form, notify, refresh }) {
  const keys = ['keys', 'leases', 'requests'].includes(page)
  const path = keys ? 'keys' : page
  const [data, error, reload] = useData(path, keys ? 10000 : 0)
  const [modal, edit] = useState(null),
    [secret, reveal] = useState(''),
    [filter, search] = useState('')
  const [add, empty] = info[page],
    allow = page === 'apps' ? can('apps') : page === 'templates' ? can('settings') : true
  const rows = (keys ? data?.[page === 'requests' ? 'journal' : page] : data) || []
  const filtered = rows.filter((x) => JSON.stringify(x).toLowerCase().includes(filter.toLowerCase().trim()))
  const mutate = async (body) => {
    const answer = await api(path, body)
    reload()
    if (answer.key) reveal(answer.key)
    if (body.release || body.revoke) refresh()
  }
  const remove = (key, label, action = 'remove') => (
    <IconButton
      icon={Trash2}
      label={(action === 'revoke' ? 'Отозвать ' : 'Удалить ') + label}
      onClick={() => edit({ action, key, label })}
    />
  )
  const close = () => edit(null)
  return (
    <>
      <div className="action-strip">
        <div className="row">
          <input
            className="control max-w-[50vw]"
            type="search"
            aria-label="Поиск по разделу"
            placeholder="Поиск"
            value={filter}
            onChange={(e) => search(e.target.value)}
          />
          <IconButton label="Обновить список" icon={RefreshCw} onClick={reload} />
        </div>
        {add && allow && (
          <Button
            variant="primary"
            icon={Plus}
            disabled={page === 'templates' && !phones.length}
            onClick={() => (page === 'templates' ? form('template', phones[0], reload) : edit({ new: true }))}
          >
            {add}
          </Button>
        )}
      </div>
      <Message error={!!error}>{error || (!data ? 'Загружаем данные…' : '')}</Message>
      <div className="fleet-rows">
        {data && !filtered.length && (
          <p className="panel p-8 text-center text-sub">{filter ? 'Совпадений нет' : empty}</p>
        )}
        {filtered.map((x, i) => {
          const key = x.id || x.file || i
          if (page === 'templates')
            return (
              <Row
                key={key}
                icon={LayoutTemplate}
                title={x.title}
                detail={[
                  'Android ' + x.android,
                  x.screen,
                  x.google && 'Google',
                  x.root && 'Root',
                  x.group,
                  x.locale,
                  x.timezone,
                  ...x.tags,
                  ...x.apps,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              >
                {can('create') && <Button onClick={() => form('create', null, x.id)}>Создать телефон</Button>}
                {allow && remove(x.id, x.title)}
              </Row>
            )
          if (page === 'apps')
            return (
              <Row
                key={key}
                icon={Box}
                title={x.file}
                detail={[
                  size(x.size),
                  dt(x.time),
                  x.cpus.join(', ') || 'Все архитектуры',
                  x.parts > 1 && x.parts + ' частей',
                ]
                  .filter(Boolean)
                  .join(' · ')}
              >
                {allow && (
                  <>
                    <Button onClick={() => form('install', null, x.file)}>Установить</Button>
                    {remove(x.file, x.file)}
                  </>
                )}
              </Row>
            )
          if (page === 'keys')
            return (
              <Row
                key={key}
                icon={KeyRound}
                title={x.name}
                detail={[
                  rights[x.rights],
                  x.grp || 'Все группы',
                  'Лимит ' + x.phones,
                  'Последний вызов ' + dt(x.used),
                ].join(' · ')}
              >
                {remove(x.id, x.name, 'revoke')}
              </Row>
            )
          if (page === 'leases')
            return (
              <Row
                key={key}
                icon={CalendarClock}
                title={x.phone}
                detail={x.key + ' · до ' + dt(x.until) + (x.temporary ? ' · Разовый телефон' : '')}
              >
                <Button
                  onClick={() =>
                    edit({ action: 'release', key: x.id, label: x.phone, temporary: x.temporary })
                  }
                >
                  Освободить
                </Button>
              </Row>
            )
          if (page === 'requests')
            return (
              <Row
                key={i}
                icon={ScrollText}
                title={[x.key, x.phone, x.action].filter(Boolean).join(' · ')}
                detail={[dt(x.time), x.detail, x.result].filter(Boolean).join(' · ')}
              />
            )
          return null
        })}
      </div>
      {modal &&
        (modal.action ? (
          <Editor
            title={
              modal.action === 'release'
                ? 'Освободить телефон?'
                : modal.action === 'revoke'
                  ? 'Отозвать ключ?'
                  : 'Удалить запись?'
            }
            submit={
              modal.action === 'release' ? 'Освободить' : modal.action === 'revoke' ? 'Отозвать' : 'Удалить'
            }
            danger
            onClose={close}
            onSave={() => mutate({ [modal.action]: modal.key })}
          >
            <p className="break-all">{modal.label}</p>
            <p className="helper">
              {modal.temporary
                ? 'Разовый телефон будет удалён вместе с данными.'
                : modal.action === 'revoke'
                  ? 'Программа потеряет доступ. Аренды завершатся, разовые телефоны будут удалены.'
                  : 'Эту операцию нельзя отменить.'}
            </p>
          </Editor>
        ) : page === 'apps' ? (
          <LibraryUpload existing={rows} reload={reload} close={close} />
        ) : (
          <Editor
            title="Новый ключ API"
            submit="Создать ключ"
            onClose={close}
            onSave={(v) => mutate({ ...v, phones: Number(v.phones) })}
          >
            <Input
              name="name"
              label="Название программы"
              placeholder="Например, Проверка сборок"
              required
              maxLength={40}
            />
            <Choice
              label="Права ключа"
              name="rights"
              options={Object.entries(rights)}
              value={modal.rights || 'view'}
              onChange={(rights) => edit({ ...modal, rights })}
            />
            <p className="helper">
              {modal.rights === 'create'
                ? 'Можно создавать временные телефоны и управлять ими.'
                : modal.rights === 'control'
                  ? 'Можно управлять доступными телефонами.'
                  : 'Только просмотр состояния телефонов.'}
            </p>
            <Input
              name="group"
              list="phone-groups"
              label="Группа телефонов"
              placeholder="Все группы"
              maxLength={40}
            />
            <Input
              name="phones"
              label="Одновременных броней"
              type="number"
              min={1}
              max={100}
              defaultValue={1}
              required
            />
            <p className="helper">Без группы программа увидит все телефоны.</p>
          </Editor>
        ))}
      {secret && (
        <Modal title="Ключ создан" onClose={() => reveal('')}>
          <p className="helper">Скопируйте ключ в защищённое хранилище. Он показывается один раз.</p>
          <code className="note break-all select-all">{secret}</code>
          <Button
            icon={Copy}
            onClick={() =>
              navigator.clipboard
                .writeText(secret)
                .then(() => notify('Ключ скопирован'))
                .catch(() => notify('Скопируйте ключ вручную', true))
            }
          >
            Скопировать
          </Button>
        </Modal>
      )}
    </>
  )
}
