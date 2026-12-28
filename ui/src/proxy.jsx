import { useEffect, useState } from 'react'
import {
  Ellipsis,
  FileText,
  Globe,
  Info,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Smartphone,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import { api, command } from './api'
import { Button } from './ui/button'
import { Choice, Field, IconButton, Message, Modal, Toggle } from './controls'
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from './ui/dropdown'
import { dt, eachLimit, Editor, Input, useData } from './resources'
import { Empty } from './dashboard'

const types = [
  ['socks5', 'SOCKS5'],
  ['http', 'HTTP'],
]
const regions = new Intl.DisplayNames(['ru'], { type: 'region' })
function codeOf(p) {
  const code = p.region || p.seen?.country || p.country
  return /^[A-Z]{2}$/.test(code) ? code : ''
}
function country(p) {
  const code = codeOf(p)
  return code ? regions.of(code) : 'Не указана'
}
const address = (p) => p.host + ':' + p.port
const title = (p) => p.title || p.host
const protocol = (p) => p.type.toUpperCase()
function Flag({ item }) {
  const code = codeOf(item)
  return code ? (
    <span className="px-flag" aria-hidden>
      {String.fromCodePoint(...[...code].map((c) => 127397 + c.charCodeAt(0)))}
    </span>
  ) : (
    <Globe />
  )
}
function Status({ seen }) {
  if (!seen) return <span className="text-muted-foreground">Не проверен</span>
  return (
    <div>
      <span className={'px-status' + (seen.ip ? '' : ' px-bad')}>
        <i className={'dot' + (seen.ip ? ' online' : '')} />
        {seen.ip || 'Нет ответа'}
      </span>
      <small>{dt(seen.time)}</small>
    </div>
  )
}
function Details({ item: p }) {
  return (
    <div className="px-details">
      <div className="row">
        <Flag item={p} />
        <strong>{title(p)}</strong>
      </div>
      <div className="pair">
        <span>{country(p)}</span>
        <b>{protocol(p)}</b>
      </div>
      <div className="pair">
        <span>Адрес</span>
        <b>{address(p)}</b>
      </div>
      <div className="pair">
        <span>Внешний IP</span>
        <b>{p.seen?.ip || (p.seen ? 'Нет ответа' : 'Не проверен')}</b>
      </div>
      {(p.rotation || p.seen?.changes) && (
        <p className="px-warning">IP может меняться при каждом подключении.</p>
      )}
      {!!p.phones.length && <p className="helper">Используют адрес · {p.phones.join(', ')}</p>}
    </div>
  )
}

function Import({ close, mutate }) {
  const [lines, setLines] = useState(''),
    [type, setType] = useState('socks5'),
    [preview, show] = useState('')
  useEffect(() => {
    show('')
    if (!lines.trim()) return
    const request = new AbortController()
    const timer = setTimeout(async () => {
      try {
        const r = await api('pool', { preview: lines, type }, request.signal)
        if (!request.signal.aborted) show('Новых — ' + r.added + ' · повторов — ' + r.repeated)
      } catch (e) {
        if (!request.signal.aborted) show(e.message)
      }
    }, 420)
    return () => {
      clearTimeout(timer)
      request.abort()
    }
  }, [lines, type])
  return (
    <Editor
      title="Импорт прокси"
      submit="Добавить"
      onClose={close}
      blocked={!lines.trim()}
      onSave={() => mutate({ add: lines, type })}
    >
      <Choice label="Протокол для строк без префикса" options={types} value={type} onChange={setType} />
      <Field id="lines" label="По одному адресу в строке · до 500">
        <textarea
          id="lines"
          className="control multiline"
          rows={7}
          spellCheck={false}
          required
          value={lines}
          onChange={(e) => setLines(e.target.value)}
          placeholder={'host:port:логин:пароль\nлогин:пароль@host:port\nhttp://host:port\nsocks5://host:port'}
        />
      </Field>
      <div className="row justify-between px-import">
        <span className="helper" aria-live="polite">
          {preview}
        </span>
        <Button
          icon={FileText}
          variant="ghost"
          disabled={!!lines.trim()}
          title="Вставить пример с тестовыми адресами"
          onClick={() => setLines('192.0.2.45:1080\nhttp://203.0.113.8:8080')}
        >
          Пример
        </Button>
      </div>
      <p className="helper">
        Совпадения по адресу, порту и протоколу пропускаются. Если есть ошибка, весь список останется без
        изменений.
      </p>
    </Editor>
  )
}

function Profile({ item, close, mutate }) {
  const [type, setType] = useState(item?.type || 'socks5'),
    [port, setPort] = useState(String(item?.port || 1080))
  const [rotation, setRotation] = useState(!!item?.rotation),
    [clearAuth, clear] = useState(false)
  const [region, setRegion] = useState(codeOf(item || {}) || 'none')
  const codes = [
    ...new Set(
      [
        codeOf(item || {}),
        ...'AM AR AT AE AU AZ BE BG BR BY CA CH CN CZ DE DK EE ES FI FR GB GE GR HK HU ID IE IL IN IT JP KG KZ LT LV MD MX MY NL NO PH PL PT RO RS RU SE SG TH TR UA US UZ VN ZA'.split(
          ' '
        ),
      ].filter(Boolean)
    ),
  ]
  const countries = [
    ['none', 'Не указана'],
    ...codes.map((c) => [c, regions.of(c)]).sort((a, b) => a[1].localeCompare(b[1], 'ru')),
  ]
  return (
    <Editor
      title={item ? 'Изменить прокси' : 'Новый прокси'}
      submit={item ? 'Сохранить' : 'Добавить'}
      onClose={close}
      onSave={(values) =>
        mutate({
          save: {
            ...values,
            id: item?.id,
            type,
            port,
            rotation,
            clearAuth,
            region: region === 'none' ? '' : region,
          },
        })
      }
    >
      <Input
        name="title"
        label="Название"
        maxLength={40}
        defaultValue={item?.title}
        placeholder="Например, Берлин"
      />
      <div className="px-fields">
        <Choice label="Страна" value={region} options={countries} onChange={setRegion} />
        <Choice
          label="Протокол"
          options={types}
          value={type}
          onChange={(v) => {
            setType(v)
            if (['1080', '8080'].includes(port)) setPort(v === 'http' ? '8080' : '1080')
          }}
        />
      </div>
      <div className="px-fields address-fields">
        <Input
          name="host"
          label="IP или домен"
          required
          maxLength={253}
          placeholder="192.0.2.45"
          defaultValue={item?.host}
        />
        <Input
          name="port"
          label="Порт"
          required
          type="number"
          min={1}
          max={65535}
          value={port}
          onChange={(e) => setPort(e.target.value)}
        />
      </div>
      {!clearAuth && (
        <div className="px-fields">
          <Input name="login" label="Логин" maxLength={100} placeholder="Необязательно" autoComplete="off" />
          <Input
            name="password"
            label="Пароль"
            maxLength={200}
            type="password"
            autoComplete="new-password"
            placeholder="Необязательно"
          />
        </div>
      )}
      {item?.auth && (
        <>
          <p className="helper">
            При пустых полях текущие данные входа сохранятся для того же адреса. Для замены введите оба
            значения.
          </p>
          <Toggle label="Отключить авторизацию" checked={clearAuth} onChange={clear} />
        </>
      )}
      <Toggle label="Ротация IP и выбор страны" checked={rotation} onChange={setRotation} />
      <p className="helper">
        Страна и ротация описывают адрес в списке. Доступные режимы подключения зависят от провайдера.
      </p>
      {!!item?.phones.length && (
        <p className="note">
          При смене адреса или данных входа связанные телефоны переподключатся. Адрес используют{' '}
          {item.phones.join(', ')}.
        </p>
      )}
    </Editor>
  )
}

function Assign({ item, phones, close, done }) {
  const eligible = phones.filter(
    (p) => !p.lease && !p.archiving && !p.checking && !item.phones.includes(p.name)
  )
  const [phone, choose] = useState('')
  const [region, setRegion] = useState(item.country || '')
  const name = phone || eligible[0]?.name
  return (
    <Editor
      title="Назначить прокси"
      submit="Назначить"
      onClose={close}
      blocked={!eligible.some((p) => p.name === name)}
      onSave={async () => {
        try {
          await command(name, 'pool', { id: item.id, country: region })
        } finally {
          done()
        }
      }}
    >
      <Details item={item} />
      {eligible.length ? (
        <>
          <Choice
            label="Телефон"
            value={name}
            onChange={choose}
            options={eligible.map((p) => [p.name, p.name + ' · ' + (p.proxy || 'Без прокси')])}
          />
          {item.country && (
            <Input
              label="Код страны подключения"
              name="country"
              value={region}
              maxLength={2}
              onChange={(e) => setRegion(e.target.value.toUpperCase())}
            />
          )}
          <p className="helper">Подключение заменит текущее только на выбранном телефоне.</p>
        </>
      ) : (
        <p className="helper">Нет других доступных телефонов.</p>
      )}
    </Editor>
  )
}

function Actions({ item, open }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className="square"
        title="Действия с прокси"
        aria-label={'Действия с прокси ' + title(item)}
      >
        <Ellipsis />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" sideOffset={5} collisionPadding={10}>
        <DropdownMenuItem onSelect={() => open('info', item)}>
          <Info />
          Сведения о прокси
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => open('assign', item)}>
          <Smartphone />
          Назначить телефону
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => open('edit', item)}>
          <Pencil />
          Изменить прокси
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem className="text-destructive" onSelect={() => open('remove', item)}>
          <Trash2 />
          Убрать из списка
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export function Proxies({ free, phones, navigate, refresh, notify }) {
  const [data, error, reload] = useData('pool', 15000)
  const [query, search] = useState(''),
    [modal, edit] = useState(null),
    [busy, mark] = useState('')
  const open = (action, item) => edit({ action, item }),
    close = () => edit(null)
  const p = modal?.item
  const rows = (Array.isArray(data) ? data : []).filter((item) => !free || !item.phones.length)
  const q = query.trim().toLowerCase()
  const shown = rows.filter((x) =>
    [x.title, address(x), x.proxy, x.type, x.seen?.ip, country(x), codeOf(x), ...x.phones]
      .join(' ')
      .toLowerCase()
      .includes(q)
  )
  function done() {
    reload()
    refresh()
  }
  async function mutate(body) {
    const result = await api('pool', body)
    done()
    search('')
    notify(
      body.add
        ? 'Добавлено ' + result.added + ' · Повторов ' + result.repeated
        : body.remove
          ? 'Прокси убран из списка'
          : 'Прокси сохранён'
    )
  }
  async function check(one) {
    const items = one ? [one] : shown
    let completed = 0,
      failed = 0
    mark(one?.id || '0 / ' + items.length)
    try {
      await eachLimit(items, async (x) => {
        try {
          await api('pool', { check: x.id })
        } catch {
          failed++
        }
        if (!one) mark(++completed + ' / ' + items.length)
      })
      notify('Проверено ' + items.length + ' · Ошибок ' + failed, !!failed)
    } finally {
      mark('')
      reload()
    }
  }
  return (
    <>
      <div className="page-title row justify-between">
        <h1>{free ? 'Свободные прокси' : 'Прокси'}</h1>
        <div className="row flex-wrap">
          <Button icon={Upload} title="Добавить список адресов" onClick={() => open('import')}>
            Импорт
          </Button>
          <Button icon={Plus} variant="primary" onClick={() => open('edit')}>
            Добавить прокси
          </Button>
        </div>
      </div>
      <Message error={!!error}>{error || (!data ? 'Загружаем прокси…' : '')}</Message>
      {data &&
        !rows.length &&
        (free && data.length ? (
          <Empty
            icon={Globe}
            title="Нет свободных прокси"
            text="Все подключения из списка уже назначены телефонам."
          >
            <Button onClick={() => navigate('proxy')}>Все прокси</Button>
          </Empty>
        ) : (
          <Empty
            icon={Globe}
            title="Пока нет прокси"
            text="Добавьте один адрес или импортируйте список подключений."
          />
        ))}
      {!!rows.length && (
        <>
          <div className="row justify-between px-controls">
            <div className="search">
              <Search />
              <input
                type="search"
                aria-label="Поиск прокси"
                title="Найти адрес, страну, протокол или телефон"
                value={query}
                onChange={(e) => search(e.target.value)}
                placeholder="Поиск по прокси или телефону"
              />
              {query && <IconButton icon={X} label="Очистить поиск" onClick={() => search('')} />}
            </div>
            <div className="row">
              <small>
                {' '}
                {q ? 'Найдено' : 'Всего'} {shown.length}
              </small>
              <Button icon={RefreshCw} disabled={!shown.length || !!busy} onClick={() => check()}>
                {busy.includes('/') ? busy : q ? 'Проверить найденные' : 'Проверить все'}
              </Button>
            </div>
          </div>
          {!shown.length ? (
            <Empty
              icon={Search}
              title="Прокси не найдены"
              text="Попробуйте другой адрес, страну или название телефона."
            >
              <Button onClick={() => search('')}>Сбросить поиск</Button>
            </Empty>
          ) : (
            <div className="table-wrap px-grid">
              <table>
                <thead>
                  <tr>
                    {['Прокси', 'Адрес', 'Внешний IP', 'Телефоны', 'Действия'].map((h) => (
                      <th key={h}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {shown.map((item) => (
                    <tr key={item.id}>
                      <td>
                        <button
                          className="row px-link"
                          title="Сведения о прокси"
                          onClick={() => open('info', item)}
                        >
                          <Flag item={item} />
                          <span>
                            <strong>{title(item)}</strong>
                            <small>{country(item)}</small>
                          </span>
                        </button>
                      </td>
                      <td data-field="Адрес">
                        <div>
                          {address(item)}
                          <small>
                            {protocol(item)}
                            {(item.rotation || item.seen?.changes) && ' · Ротация IP'}
                          </small>
                        </div>
                      </td>
                      <td data-field="Внешний IP">
                        <Status seen={item.seen} />
                      </td>
                      <td data-field="Телефоны">
                        {item.phones.length ? (
                          <button
                            className="row px-link"
                            title={item.phones.join(', ')}
                            onClick={() => open('assign', item)}
                          >
                            {item.phones[0]}
                            {item.phones.length > 1 && <span className="tag">+{item.phones.length - 1}</span>}
                          </button>
                        ) : (
                          <Button
                            variant="ghost"
                            className="px-assign"
                            icon={Plus}
                            onClick={() => open('assign', item)}
                          >
                            Назначить
                          </Button>
                        )}
                      </td>
                      <td>
                        <div className="row justify-end actions">
                          <Button disabled={!!busy} onClick={() => check(item)}>
                            {busy === item.id ? 'Проверяем…' : 'Проверить'}
                          </Button>
                          <Actions item={item} open={open} />
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
      {modal?.action === 'import' && <Import close={close} mutate={mutate} />}
      {modal?.action === 'edit' && <Profile item={p} close={close} mutate={mutate} />}
      {modal?.action === 'assign' && <Assign item={p} phones={phones} close={close} done={done} />}
      {modal?.action === 'info' && (
        <Modal title="Сведения о прокси" onClose={close}>
          <Details item={p} />
          {!p.phones.length && <p className="helper">Нет назначений</p>}
          <details className="px-line">
            <summary>Показать строку</summary>
            <code>
              {p.type}://{p.auth ? '••••:••••@' : ''}
              {address(p)}
            </code>
          </details>
        </Modal>
      )}
      {modal?.action === 'remove' && (
        <Editor
          title="Убрать прокси из списка?"
          danger
          onClose={close}
          submit="Убрать"
          onSave={() => mutate({ remove: p.id })}
        >
          <p>{title(p)} исчезнет из общего списка. Подключения на телефонах сохранятся.</p>
        </Editor>
      )}
    </>
  )
}
