import { useState, useEffect, useCallback } from 'react'
import {
  Box,
  CloudUpload,
  Folder,
  Info,
  X,
  Plus,
  Trash2,
  Search,
  LayoutTemplate,
  Copy,
  RefreshCw,
} from 'lucide-react'
import { Catalog, InstalledList, appName } from './catalog'
import { ApiEntries, Endpoint, rights } from './api-views'
import { dt, size } from './format'
import { Button } from './ui/button'
import { Choice, Field, IconButton, Message, Modal, Toggle } from './controls'
import { api } from './api'

export { dt, size }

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
function ResourceSearch({ filter, search, reload, placeholder, count }) {
  return (
    <div className="row mb-4">
      <div className="search h-10! min-w-0 w-full! max-w-sm text-[14px]">
        <Search />
        <input
          id="query"
          type="search"
          aria-label="Поиск по разделу"
          placeholder={placeholder}
          value={filter}
          onChange={(e) => search(e.target.value)}
        />
      </div>
      <IconButton label="Обновить список" icon={RefreshCw} onClick={reload} />
      {count != null && (
        <span className="ml-auto shrink-0 text-[13px] text-muted-foreground max-sm:hidden">
          {filter.trim() ? 'Найдено' : 'Всего'} {count}
        </span>
      )}
    </div>
  )
}

export function Installed({ phones, actions, run }) {
  const [inventory, error, reload] = useData('installed')
  const [library] = useData('apps?phones=1')
  const [filter, search] = useState('')
  const [live, setLive] = useState({})
  const [loading, setLoading] = useState('')
  const names = new Map((library || []).filter((x) => x.package).map((x) => [x.package, appName(x.file)]))
  const needle = filter.trim().toLocaleLowerCase('ru')
  const list = phones
    .map((p) => {
      const packages = live[p.name] ?? inventory?.[p.name]
      return { phone: p, packages }
    })
    .filter(({ phone: p, packages }) =>
      [p.name, p.title, p.group, ...(packages || []).flatMap((id) => [id, names.get(id)])]
        .join(' ')
        .toLocaleLowerCase('ru')
        .includes(needle)
    )
  const refresh = () => {
    setLive({})
    reload()
  }
  async function read(p) {
    setLoading(p.name)
    try {
      const result = await api('phones/' + encodeURIComponent(p.name) + '/installed')
      setLive((old) => ({ ...old, [p.name]: result.map((x) => x.package) }))
    } catch (e) {
      actions.notify(e.message, true)
    } finally {
      setLoading('')
    }
  }
  async function launch(p, id) {
    try {
      await run(p, 'open_app', { package: id })
      actions.open(p)
    } catch (e) {
      actions.notify(e.message, true)
    }
  }
  return (
    <>
      <ResourceSearch
        filter={filter}
        search={search}
        reload={refresh}
        placeholder="Телефон или приложение"
        count={inventory && list.length}
      />
      <Message error={!!error}>{error || (!inventory ? 'Загружаем приложения…' : '')}</Message>
      {inventory &&
        (list.length ? (
          <InstalledList {...{ list, names, launch, actions, read, loading, refresh }} />
        ) : (
          <p className="panel p-8 text-center text-sub">{needle ? 'Совпадений нет' : 'Пока нет телефонов'}</p>
        ))}
    </>
  )
}
export const status = (x) =>
  x?.failed
    ? 'Ошибка проверки'
    : x?.ip
      ? [x.ip, x.country, x.changes ? 'IP меняется' : '', dt(x.time)].filter(Boolean).join(' · ')
      : 'Проверки ещё не было'
const info = {
  apps: ['Загрузить приложение', 'Загрузите приложение для проверки и установки на телефоны.'],
  keys: ['Создать ключ', 'Создайте отдельный ключ для каждой программы.'],
  leases: ['', 'Сейчас у программ нет занятых телефонов.'],
  requests: ['', 'Здесь появятся обращения программ к API.'],
  templates: ['Новый шаблон', 'Выберите существующий телефон и сохраните его настройки.'],
}
export function Resources({ page, title, navigate, phones, can, form, notify, refresh }) {
  const keys = ['keys', 'leases', 'requests'].includes(page)
  const path = keys ? 'keys' : page
  const library = page === 'apps'
  const [data, error, reload] = useData(library && can('apps') ? 'apps?phones=1' : path, keys ? 10000 : 0)
  const [modal, edit] = useState(null),
    [secret, reveal] = useState(''),
    [filter, search] = useState('')
  const [add, empty] = info[page],
    allow = page === 'apps' ? can('apps') : page === 'templates' ? can('settings') : true
  const rows = (keys ? data?.[page === 'requests' ? 'journal' : page] : data) || []
  const needle = filter.toLocaleLowerCase('ru').trim()
  const filtered = rows.filter((x) =>
    [
      x.file,
      library ? appName(x.file) : '',
      x.package,
      x.cpus,
      x.name,
      x.title,
      x.grp,
      x.group,
      x.phone,
      x.key,
      x.action,
      x.detail,
      x.result,
      rights[x.rights],
      x.tags,
      x.apps,
      x.android,
    ]
      .join(' ')
      .toLocaleLowerCase('ru')
      .includes(needle)
  )
  const mutate = async (body) => {
    const answer = await api(path, body)
    reload()
    if (answer.key) reveal(answer.key)
    if (body.release || body.revoke) refresh()
  }
  const remove = (key, label) => (
    <IconButton
      icon={Trash2}
      label={'Удалить ' + label}
      onClick={() => edit({ action: 'remove', key, label })}
    />
  )
  const close = () => edit(null)
  return (
    <>
      <div className="row page-title justify-between">
        <h1>{title}</h1>
        {add && allow && (
          <Button
            variant="primary"
            icon={Plus}
            aria-label={add}
            disabled={page === 'templates' && !phones.length}
            onClick={() => (page === 'templates' ? form('template', phones[0], reload) : edit({ new: true }))}
          >
            {library ? (
              <>
                <span className="max-sm:hidden">{add}</span>
                <span className="sm:hidden">Загрузить</span>
              </>
            ) : (
              add
            )}
          </Button>
        )}
      </div>
      {page === 'keys' && data?.endpoint && (
        <Endpoint
          address={data.endpoint}
          notify={notify}
          docs={can('view') ? () => navigate('doc', '', 'doc-08-api') : null}
        />
      )}
      <ResourceSearch
        filter={filter}
        search={search}
        reload={reload}
        placeholder={library ? 'Поиск по файлу или пакету' : 'Поиск'}
        count={data && filtered.length}
      />
      <Message error={!!error}>{error || (!data ? 'Загружаем данные…' : '')}</Message>
      <div className="fleet-rows">
        {data && !filtered.length && (
          <p className="panel p-8 text-center text-sub">{filter ? 'Совпадений нет' : empty}</p>
        )}
        {!!filtered.length && library && (
          <Catalog
            apps={filtered}
            phones={phones}
            can={can}
            install={(file) => form('install', null, { file, reload })}
            check={(file) => navigate('checks', '', file)}
            remove={(file) => edit({ action: 'remove', key: file, label: file })}
          />
        )}
        {!!filtered.length && keys && <ApiEntries page={page} items={filtered} edit={edit} />}
        {page === 'templates' &&
          filtered.map((x) => {
            return (
              <Row
                key={x.id}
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
