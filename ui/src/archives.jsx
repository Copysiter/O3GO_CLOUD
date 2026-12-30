import { useEffect, useRef, useState } from 'react'
import {
  Archive,
  ArchiveRestore,
  Check,
  Cloud,
  HardDrive,
  LoaderCircle,
  Search,
  Settings2,
  Smartphone,
  Trash2,
  X,
} from 'lucide-react'
import { api, notifyError } from './api'
import { Choice, Field, IconButton, Message, Modal, PhoneStatus, PhoneThumb } from './controls'
import { Button } from './ui/button'

const destinations = [
  ['local', 'На сервере'],
  ['s3', 'В S3'],
]
const title = { archive: 'Архивация', restore: 'Восстановление', delete: 'Удаление' }
const date = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium', timeStyle: 'short' })
const bytes = (n) => {
  const scale = n ? Math.min(4, Math.floor(Math.log(n) / Math.log(1024))) : 0
  return (
    (n / 1024 ** scale).toLocaleString('ru-RU', { maximumFractionDigits: 1 }) +
    ' ' +
    ['Б', 'КБ', 'МБ', 'ГБ', 'ТБ'][scale]
  )
}

function useIndex(poll = false, onChange) {
  const [data, setData] = useState()
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(0)
  const last = useRef()
  const onComplete = useRef(onChange)
  onComplete.current = onChange
  useEffect(() => {
    const controller = new AbortController()
    let timer
    async function read() {
      let delay = 15000
      try {
        const value = await api('archives', undefined, controller.signal)
        if (controller.signal.aborted) return
        setData(value)
        setError('')
        if (value.jobs.some((j) => j.busy)) delay = 1600
        const result = value.jobs
          .filter((j) => !j.busy)
          .map((j) => j.started)
          .join(',')
        if (last.current !== undefined && last.current !== result) onComplete.current?.()
        last.current = result
      } catch (e) {
        if (!controller.signal.aborted) setError(notifyError(e))
      }
      if (poll && !controller.signal.aborted) timer = setTimeout(read, delay)
    }
    read()
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [poll, revision])
  return { data, error, refresh: () => setRevision((v) => v + 1) }
}

function useSubmit() {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  async function submit(body, done) {
    if (busy) return
    setBusy(body.action)
    setError('')
    try {
      await api('archives', body)
    } catch (e) {
      setError(notifyError(e))
      return
    } finally {
      setBusy('')
    }
    done()
  }
  return { busy, error, submit }
}

export function StorageSettings({ onClose }) {
  const index = useIndex()
  const { busy, error, submit } = useSubmit()
  const [draft, setDraft] = useState()
  const [tested, setTested] = useState(false)
  const cfg = draft || index.data?.settings
  function edit(field, value) {
    setDraft({ ...cfg, [field]: value })
    setTested(false)
  }
  return (
    <Modal title="Хранилище архивов" onClose={onClose} busy={!!busy}>
      {cfg ? (
        <form
          className="fields"
          onSubmit={(e) => {
            e.preventDefault()
            submit({ ...cfg, action: 'configure' }, onClose)
          }}
        >
          <Choice
            label="Куда сохранять по умолчанию"
            value={cfg.storage}
            options={destinations}
            disabled={!!busy}
            onChange={(v) => edit('storage', v)}
          />
          <div className="archive-separator">
            <h3 className="row font-medium">
              <Cloud /> Подключение S3
            </h3>
            <p className="helper mt-1.5">
              Для Яндекс Object Storage: адрес <code>https://storage.yandexcloud.net</code>, регион{' '}
              <code>ru-central1</code>. Если ключи не заполнены, используются права сервера (роль IAM).
            </p>
          </div>
          {[
            ['bucket', 'Бакет', 'my-phone-backups'],
            ['region', 'Регион', 'ru-central1'],
            ['prefix', 'Папка в бакете', 'cloudphones'],
            ['endpoint', 'Адрес S3 (endpoint)', 'https://storage.yandexcloud.net'],
            ['access_key_id', 'Access key ID', 'Ключ сервисного аккаунта'],
            ['secret_access_key', 'Secret access key', 'Секретный ключ'],
          ].map(([field, label, placeholder]) => (
            <Field key={field} label={label} id={'storage-' + field}>
              <input
                id={'storage-' + field}
                type={field === 'secret_access_key' ? 'password' : 'text'}
                className="control"
                disabled={!!busy}
                placeholder={
                  field === 'secret_access_key' && cfg.secret_saved
                    ? 'Сохранён. Оставьте пустым, чтобы не менять'
                    : placeholder
                }
                value={cfg[field]}
                onChange={(e) => edit(field, e.target.value)}
                autoComplete={field === 'secret_access_key' ? 'new-password' : 'off'}
                spellCheck={false}
                required={field === 'bucket' && cfg.storage === 's3'}
              />
            </Field>
          ))}
          <p className="helper">
            Сохранённый secret access key не показывается; оставьте поле пустым, чтобы не менять его.
            Изменения затронут только новые копии. При архивации можно выбрать другое хранилище.
          </p>
          {cfg.bucket && (
            <p className="note">
              После первой архивации сохраните резервную копию ключа проверки отдельно от сервера. Без него
              восстановление из S3 невозможно. Инструкция есть в документации архива.
            </p>
          )}
          {tested && (
            <span role="status" className="row text-good">
              <Check /> Запись, чтение и удаление в S3 работают
            </span>
          )}
          <Message error>{error}</Message>
          <div className="form-end">
            <Button
              className="mr-auto"
              disabled={!!busy || !cfg.bucket.trim()}
              title="Записать, прочитать и удалить тестовый объект в S3"
              onClick={() => submit({ ...cfg, action: 'test' }, () => setTested(true))}
            >
              {busy === 'test' ? 'Проверяем…' : 'Проверить S3'}
            </Button>
            <Button type="submit" variant="primary" title="Применить для новых архивов" disabled={!!busy}>
              Сохранить
            </Button>
          </div>
        </form>
      ) : (
        <Message error={!!index.error || !!index.data}>
          {index.error || (index.data ? 'Доступно только администратору' : 'Загрузка настроек…')}
        </Message>
      )}
    </Modal>
  )
}

export function ArchiveDialog({ names, labels = names, onClose, onQueued }) {
  const { data, error: loadError } = useIndex()
  const { busy, error, submit } = useSubmit()
  const [selected, setSelected] = useState()
  const storage = selected || data?.storage
  const many = names.length > 1
  const queue = () =>
    submit({ action: 'archive', names, storage }, () => {
      onQueued?.()
      onClose()
    })
  return (
    <Modal
      title={many ? 'Перенести телефоны в архив?' : 'Перенести телефон в архив?'}
      busy={!!busy}
      onClose={onClose}
    >
      <div className="fields">
        <div className="note max-h-28 overflow-auto">{labels.join(', ')}</div>
        {data && (
          <Choice
            label="Хранилище"
            options={data.s3 ? destinations : [destinations[0]]}
            value={storage}
            onChange={setSelected}
            disabled={!!busy}
          />
        )}
        <p className="text-sub">
          Панель выключит {many ? 'телефоны по очереди' : 'телефон'} и сохранит данные Android, настройки и
          прокси. После проверки копии панель освободит порт и удалит исходные данные.
        </p>
        <p className="helper">
          {storage === 's3'
            ? 'Копия останется в S3. Для проверки сервер прочитает её целиком.'
            : 'Сжатая копия останется на диске сервера.'}{' '}
          Ход операции виден в разделе «Архив».
        </p>
        <Message error>{loadError || error}</Message>
        <div className="form-end">
          <Button variant="ghost" onClick={onClose} disabled={!!busy}>
            Отмена
          </Button>
          <Button
            variant="primary"
            icon={Archive}
            onClick={queue}
            disabled={!storage || !!busy}
            title="Выключить и сохранить в выбранном хранилище"
          >
            В архив{many ? ' · ' + names.length : ''}
          </Button>
        </div>
      </div>
    </Modal>
  )
}

function SnapshotDialog({ item, action, onClose, onQueued }) {
  const { busy, error, submit } = useSubmit()
  const restore = action === 'restore'
  const deleting = action === 'delete'
  const title = restore ? 'Восстановить телефон?' : deleting ? 'Удалить копию?' : 'Сведения об архиве'
  const rows = [
    ['Сохранено', date.format(item.created * 1000)],
    ['Хранилище', item.storage === 's3' ? 'S3' : 'Сервер'],
    ['Размер копии', bytes(item.size)],
    ['До сжатия', bytes(item.original)],
    [
      'Система',
      ['Android ' + item.android, item.google && 'Google', item.root && 'Root'].filter(Boolean).join(' · '),
    ],
    ['Экран', item.screen === 'basic' ? 'Обычный' : item.screen],
    ['Порт ADB', item.port],
    ['Прокси', item.proxy ? item.country || 'Настроен' : 'Нет'],
  ]
  return (
    <Modal title={title} onClose={onClose} busy={!!busy}>
      <div className="fields">
        <div className="note">
          <strong className="row text-foreground mb-2">
            <Smartphone />
            {item.title || item.name}
          </strong>
          <dl className="archive-rows">
            {rows.slice(0, deleting ? 3 : rows.length).map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        </div>
        {deleting ? (
          <p>
            Копия будет удалена из хранилища.{' '}
            {item.active
              ? 'Рабочий телефон останется без изменений.'
              : 'Восстановить телефон из этой копии больше не получится.'}
          </p>
        ) : restore ? (
          <>
            <p>
              Панель проверит контрольную сумму и запустит Android. Если исходный порт занят, панель выберет
              свободный. Копия останется в архиве.
            </p>
            <p className="helper">
              Внешний IP может измениться. Некоторые приложения могут запросить повторный вход.
            </p>
          </>
        ) : (
          <>
            <div className="helper">
              SHA-256 · формат {item.version}
              <div className="mt-1 break-all font-mono">{item.sha256}</div>
            </div>
            {item.active && (
              <p>Телефон уже есть в рабочем списке. Повторный запуск той же копии заблокирован.</p>
            )}
          </>
        )}
        <Message error>{error}</Message>
        <div className="form-end">
          <Button variant="ghost" onClick={onClose} disabled={!!busy}>
            {action === 'info' ? 'Закрыть' : 'Отмена'}
          </Button>
          {action !== 'info' && (
            <Button
              variant={restore ? 'primary' : 'remove'}
              disabled={!!busy}
              icon={restore ? ArchiveRestore : Trash2}
              onClick={() => submit({ action, id: item.id }, onQueued)}
              title={restore ? 'Восстановить без замены рабочего телефона' : 'Удалить эту копию из хранилища'}
            >
              {restore ? 'Восстановить' : 'Удалить копию'}
            </Button>
          )}
        </div>
      </div>
    </Modal>
  )
}

export function Archives({ admin = false, onChange, onCount }) {
  const { data, error, refresh } = useIndex(true, onChange)
  useEffect(() => {
    if (data) onCount?.(data.archives.length)
  }, [data, onCount])
  const [modal, setModal] = useState()
  const [search, setSearch] = useState('')
  const [hidden, setHidden] = useState([])
  function finish() {
    setModal(null)
    refresh()
  }
  const items = data?.archives || []
  const jobs = data?.jobs || []
  const visible = items.filter((a) =>
    [a.title, a.name, a.country, a.storage, a.android, a.screen]
      .join(' ')
      .toLowerCase()
      .includes(search.trim().toLowerCase())
  )
  const total = (storage) => bytes(items.reduce((n, a) => (a.storage === storage ? n + a.size : n), 0))
  const busy = new Set(jobs.filter((j) => j.busy).map((j) => j.name))
  const metrics = [
    [Archive, 'Сохранено копий', items.length],
    [ArchiveRestore, 'Восстановлено', items.filter((a) => a.restored).length],
    [HardDrive, 'На сервере', total('local')],
    [Cloud, 'В S3', total('s3')],
  ]
  return (
    <section className="archive-page" aria-label="Архив телефонов">
      {data && (
        <div className="panel summary">
          {metrics.map(([Icon, label, value]) => (
            <div className="metric" key={label}>
              <span className="label">
                <Icon />
                {label}
              </span>
              <b>{value}</b>
            </div>
          ))}
        </div>
      )}
      <Message error>{error}</Message>
      {!data && !error && <Message>Загружаем архив…</Message>}
      {jobs
        .filter((j) => (j.busy || j.error) && !hidden.includes(j.started))
        .map((j) => (
          <div
            key={j.name}
            className={j.busy ? 'progress row' : 'alert row'}
            role={j.busy ? 'status' : 'alert'}
          >
            {j.busy && <LoaderCircle className="animate-spin" />}
            <span className="flex-1">
              {title[j.action]} · <b>{j.name}</b> · {j.error || j.stage}
            </span>
            {!j.busy && (
              <IconButton
                icon={X}
                className="size-6"
                label="Скрыть ошибку"
                onClick={() => setHidden((v) => [...v, j.started])}
              />
            )}
          </div>
        ))}
      <div className="row flex-wrap">
        <h2 className="mr-auto text-base font-medium">Сохранённые копии</h2>
        <label className="search">
          <Search />
          <input
            aria-label="Поиск по архиву"
            type="search"
            placeholder="Поиск по архиву"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
        {admin && (
          <Button
            icon={Settings2}
            title="Настроить локальное хранение и S3"
            onClick={() => setModal({ action: 'settings' })}
          >
            Хранилище
          </Button>
        )}
      </div>
      {visible.length ? (
        <div className="table-wrap">
          <table className="archive-table">
            <thead>
              <tr>
                <th>Телефон</th>
                <th>Состояние</th>
                <th>Дата архивации</th>
                <th>Размер</th>
                <th className="text-right">Действия</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((a) => {
                const open = (action) => () => setModal({ item: a, action })
                const Location = a.storage === 's3' ? Cloud : HardDrive
                const locked = a.active || (a.root && !admin)
                return (
                  <tr key={a.id}>
                    <td>
                      <button
                        className="row text-left w-full"
                        title="Параметры и контрольная сумма копии"
                        onClick={open('info')}
                      >
                        <PhoneThumb active={a.active} />
                        <span className="min-w-0">
                          <span className="block truncate text-foreground font-medium">
                            {a.title || a.name}
                          </span>
                          <span className="helper">
                            Android {a.android}
                            {a.country && ' · ' + a.country}
                          </span>
                        </span>
                      </button>
                    </td>
                    <td>
                      <PhoneStatus active={a.active}>
                        {a.active ? 'Есть в работе' : a.restored ? 'Восстановлен' : 'В архиве'}
                      </PhoneStatus>
                    </td>
                    <td>
                      <time dateTime={new Date(a.created * 1000).toISOString()}>
                        {date.format(a.created * 1000)}
                      </time>
                    </td>
                    <td>
                      <div className="row">
                        <Location title={a.storage === 's3' ? 'Хранилище S3' : 'Диск сервера'} />
                        {bytes(a.size)}
                      </div>
                      <span className="helper">{a.storage === 's3' ? 'S3' : 'Сервер'}</span>
                    </td>
                    <td>
                      <div className="row justify-end">
                        <Button
                          icon={locked ? undefined : ArchiveRestore}
                          disabled={busy.has(a.name)}
                          onClick={open(locked ? 'info' : 'restore')}
                          title={
                            locked
                              ? a.active
                                ? 'Уже есть в рабочем списке'
                                : 'Для восстановления с Root нужен администратор'
                              : 'Вернуть телефон в рабочий список'
                          }
                        >
                          {locked ? 'Подробнее' : 'Восстановить'}
                        </Button>
                        <IconButton
                          icon={Trash2}
                          label={'Удалить копию ' + (a.title || a.name)}
                          disabled={busy.has(a.name)}
                          className="hover:text-destructive"
                          onClick={open('delete')}
                        />
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      ) : (
        data && (
          <div className="panel py-12 px-4 text-center">
            <span className="iconbox mx-auto mb-3">
              <Archive />
            </span>
            <p className="font-medium">{items.length ? 'Совпадений нет' : 'Архив пуст'}</p>
            <p className="helper mt-1">
              {items.length
                ? 'Измените запрос или очистите строку поиска.'
                : 'Откройте меню телефона и выберите «В архив».'}
            </p>
          </div>
        )
      )}
      <p className="helper">
        При выключении данные и порт остаются у телефона. Архивация освобождает порт и место на диске. Копия
        хранится до ручного удаления.
      </p>
      {modal &&
        (modal.action === 'settings' ? (
          <StorageSettings onClose={finish} />
        ) : (
          <SnapshotDialog {...modal} onQueued={finish} onClose={() => setModal(null)} />
        ))}
    </section>
  )
}
