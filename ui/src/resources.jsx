import { useState, useEffect, useCallback } from 'react'
import {
  FileUp,
  PackageCheck,
  Plus,
  Trash2,
  Box,
  KeyRound,
  Globe2,
  ScrollText,
  CalendarClock,
  LayoutTemplate,
  Copy,
  RefreshCw,
  Pencil,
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
export function Upload({ onChange }) {
  const [file, setFile] = useState(null),
    [drag, setDrag] = useState(false)
  return (
    <label
      className={'upload-zone' + (drag ? ' drag' : '')}
      onDragEnter={() => setDrag(true)}
      onDragLeave={() => setDrag(false)}
      onDrop={() => setDrag(false)}
    >
      <span>{file ? <PackageCheck /> : <FileUp />}</span>
      <strong>{file ? file.name : 'Перетащите файл или выберите его'}</strong>
      <small className="helper">
        {file ? size(file.size) + ' · Заменить файл' : 'APK, XAPK, APKS или APKM · до 1 ГБ'}
      </small>
      <input
        id="upload-apk"
        type="file"
        aria-label="Файл приложения"
        required
        name="file"
        accept=".apk,.xapk,.apks,.apkm"
        onChange={(e) => {
          const f = e.target.files[0]
          setFile(f)
          onChange?.(f)
        }}
      />
    </label>
  )
}
export function Input({ label, name, ...props }) {
  return (
    <Field label={label} id={'f-' + name}>
      <input className="control" id={'f-' + name} name={name} {...props} />
    </Field>
  )
}
export function Editor({ title, children, onClose, onSave, submit = 'Сохранить', danger, blocked = false }) {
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
    <Modal title={title} busy={busy} onClose={onClose}>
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
          label={p.name}
          checked={names.includes(p.name)}
          onChange={(on) => setNames(on ? [...names, p.name] : names.filter((n) => n !== p.name))}
        />
      ))}
    </div>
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
  pool: ['Добавить прокси', 'Добавьте адреса для назначения телефонам.'],
  apps: ['Загрузить приложение', 'Загрузите приложение для проверки и установки на телефоны.'],
  keys: ['Создать ключ', 'Создайте отдельный ключ для каждой программы.'],
  leases: ['', 'Сейчас у программ нет занятых телефонов.'],
  requests: ['', 'Здесь появятся обращения программ к API.'],
  templates: ['Новый шаблон', 'Выберите существующий телефон и сохраните его настройки.'],
  doc: ['', 'Документация не установлена.'],
  diary: ['', 'В дневнике пока нет записей.'],
  note: ['Добавить заметку', 'Запишите инструкции или договорённости команды.'],
}
export function Resources({ page, phones, can, form, notify, refresh }) {
  const keys = ['keys', 'leases', 'requests'].includes(page),
    articles = ['doc', 'diary', 'note'].includes(page)
  const path = keys ? 'keys' : articles ? 'knowledge' : page
  const [data, error, reload] = useData(path, keys ? 10000 : 0)
  const [modal, edit] = useState(null),
    [secret, reveal] = useState(''),
    [filter, search] = useState(''),
    [working, mark] = useState('')
  const [add, empty] = info[page],
    allow = page === 'apps' ? can('apps') : ['templates', 'note'].includes(page) ? can('settings') : true
  const rows =
    (keys
      ? data?.[page === 'requests' ? 'journal' : page]
      : articles
        ? data?.filter((x) => x.kind === page)
        : data) || []
  const filtered = rows.filter((x) => JSON.stringify(x).toLowerCase().includes(filter.toLowerCase().trim()))
  const mutate = async (body) => {
    const answer = await api(path, body)
    reload()
    if (answer.key) reveal(answer.key)
    if (answer.added !== undefined) notify('Добавлено ' + answer.added + ' · Повторов ' + answer.repeated)
    if (body.release || body.revoke) refresh()
  }
  const check = async (id) => {
    mark(id)
    try {
      const r = await api('pool', { check: id })
      notify(status(r))
    } catch (e) {
      notify(e.message, true)
    } finally {
      mark('')
      reload()
    }
  }
  const checkAll = async () => {
    let completed = 0,
      failed = 0
    mark('all')
    try {
      await eachLimit(filtered, async (item) => {
        try {
          await api('pool', { check: item.id })
        } catch {
          failed++
        }
        mark('all-' + ++completed)
      })
      notify('Проверено ' + completed + ' · Ошибок ' + failed, !!failed)
    } finally {
      mark('')
      reload()
    }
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
        {page === 'pool' && filtered.length > 0 && (
          <Button
            className="ml-auto"
            onClick={checkAll}
            disabled={!!working}
            title="Проверить все адреса в текущей выборке"
          >
            {working.startsWith('all')
              ? 'Проверено ' + (working.split('-')[1] || 0) + ' из ' + filtered.length
              : 'Проверить все'}
          </Button>
        )}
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
          if (page === 'pool')
            return (
              <Row
                key={key}
                icon={Globe2}
                title={x.proxy}
                detail={
                  <>
                    {status(x.seen)}
                    <br />
                    {x.phones.join(', ') || 'Свободен'}
                  </>
                }
              >
                <Button disabled={!!working} onClick={() => check(x.id)}>
                  {working === x.id ? 'Проверяем…' : 'Проверить'}
                </Button>
                <Button disabled={!phones.length} onClick={() => form('assign', x, reload)}>
                  Назначить
                </Button>
                {remove(x.id, x.proxy)}
              </Row>
            )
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
          return (
            <details className="panel p-4" key={key}>
              <summary className="cursor-pointer font-medium">
                {x.title} <small className="text-muted-foreground ml-2">{dt(x.time)}</small>
              </summary>
              {page === 'note' && allow && (
                <div className="row mt-3">
                  <Button icon={Pencil} onClick={() => edit(x)}>
                    Изменить
                  </Button>
                  {remove(x.id, x.title)}
                </div>
              )}
              <pre className="knowledge-body mt-4">{x.text}</pre>
            </details>
          )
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
                  : page === 'pool'
                    ? 'Подключения уже настроенных телефонов сохранятся.'
                    : 'Эту операцию нельзя отменить.'}
            </p>
          </Editor>
        ) : (
          <Editor
            title={modal.id ? 'Изменить заметку' : add}
            onClose={close}
            onSave={async (v) => {
              if (page === 'apps') {
                await api('apps?name=' + encodeURIComponent(v.file.name), v.file)
                reload()
              } else
                await mutate(
                  page === 'keys'
                    ? { ...v, phones: Number(v.phones) }
                    : page === 'note'
                      ? { ...v, id: modal.id || '' }
                      : v
                )
            }}
          >
            {page === 'apps' && <Upload />}
            {page === 'pool' && (
              <>
                <Choice
                  label="Протокол"
                  name="type"
                  options={[
                    ['socks5', 'SOCKS5'],
                    ['http', 'HTTP'],
                  ]}
                  value={modal.type || 'socks5'}
                  onChange={(type) => edit({ ...modal, type })}
                />
                <Field id="lines" label="По одному адресу на строку">
                  <textarea
                    id="lines"
                    name="add"
                    className="control multiline"
                    rows={6}
                    required
                    placeholder="host:port:login:password"
                  />
                </Field>
              </>
            )}
            {page === 'keys' && (
              <>
                <Input name="name" label="Программа" required maxLength={40} />
                <Choice
                  label="Права ключа"
                  name="rights"
                  options={Object.entries(rights)}
                  value={modal.rights || 'view'}
                  onChange={(rights) => edit({ ...modal, rights })}
                />
                <Input name="group" label="Группа" placeholder="Все группы" maxLength={40} />
                <Input
                  name="phones"
                  label="Одновременно телефонов"
                  type="number"
                  min={1}
                  max={100}
                  defaultValue={1}
                  required
                />
              </>
            )}
            {page === 'note' && (
              <>
                <Input name="title" label="Заголовок" defaultValue={modal.title} required maxLength={120} />
                <Field label="Текст" id="note-content">
                  <textarea
                    name="text"
                    id="note-content"
                    className="control multiline"
                    required
                    maxLength={50000}
                    rows={8}
                    defaultValue={modal.text}
                  />
                </Field>
              </>
            )}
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
