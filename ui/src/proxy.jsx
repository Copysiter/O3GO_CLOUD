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

export const types = [
  ['socks5', 'SOCKS5'],
  ['http', 'HTTP'],
]
const regions = new Intl.DisplayNames(['ru'], { type: 'region', style: 'short' })
const codes =
  'AM AR AT AE AU AZ BE BG BR BY CA CH CN CZ DE DK EE ES FI FR GB GE GR HK HU ID IE IL IN IT JP KG KZ LT LV MD MX MY NL NO PH PL PT RO RS RU SE SG TH TR UA US UZ VN ZA'.split(
    ' '
  )
export function countryOptions(current) {
  return [...new Set([current, ...codes].filter(Boolean))]
    .map((c) => [c, regions.of(c)])
    .sort((a, b) => a[1].localeCompare(b[1], 'ru'))
}
function Empty({ icon: Icon, title, text, children }) {
  return (
    <div className="section-empty">
      <Icon aria-hidden />
      <h2>{title}</h2>
      <p>{text}</p>
      {children}
    </div>
  )
}
function codeOf(p) {
  const code = p.seen?.country || p.region || p.country
  return /^[A-Z]{2}$/.test(code) ? code : ''
}
function country(p) {
  const code = codeOf(p)
  return code ? regions.of(code) : p.seen?.ip ? 'Страна не определена' : 'Страна не указана'
}
const address = (p) => p.host + ':' + p.port
const title = (p) => p.title || p.host
const protocol = (p) => p.type.toUpperCase()
const flags = {
  MX: (
    <>
      <path fill="#006847" d="M0 0h6v12H0z" />
      <path fill="#ce1126" d="M12 0h6v12h-6z" />
      <path fill="#966b38" d="M7.6 4.5l1.5.4 1.5-.6-.8 1.6.6 1-1.6-.4-.8.5.4-1.5z" />
      <path fill="none" stroke="#548350" strokeWidth=".55" d="M7.1 6a1.9 1.9 0 0 0 3.8 0" />
    </>
  ),
  JP: (
    <>
      <circle cx="9" cy="6" r="3.5" fill="#c53e59" />
    </>
  ),
  NL: (
    <>
      <path fill="#b63743" d="M0 0h18v4H0z" />
      <path fill="#3058a3" d="M0 8h18v4H0z" />
    </>
  ),
  DE: (
    <>
      <path fill="#292a2f" d="M0 0h18v4H0z" />
      <path fill="#dc4645" d="M0 4h18v4H0z" />
      <path fill="#f3c952" d="M0 8h18v4H0z" />
    </>
  ),
  FI: (
    <>
      <path fill="#325793" d="M5 0h3v12H5zM0 4.5h18v3H0z" />
    </>
  ),
  US: (
    <>
      <path stroke="#d95356" d="M0 .5h18M0 2.4h18M0 4.2h18M0 6h18M0 7.9h18M0 9.7h18M0 11.5h18" />
      <path fill="#3c598e" d="M0 0h8v6H0z" />
      <path stroke="white" strokeWidth=".7" strokeDasharray=".9 1" d="M.8 1.5h7M.8 3h7M.8 4.5h7" />
    </>
  ),
  FR: (
    <>
      <path fill="#335891" d="M0 0h6v12H0z" />
      <path fill="#de5351" d="M12 0h6v12h-6z" />
    </>
  ),
  SE: (
    <>
      <path fill="#2675af" d="M0 0h18v12H0z" />
      <path fill="#ffe479" d="M5 0h2v12H5zM0 5h18v2H0z" />
    </>
  ),
}
function Flag({ item }) {
  const code = codeOf(item)
  if (flags[code])
    return (
      <svg
        className="px-country"
        aria-label={country(item)}
        role="img"
        viewBox="0 0 18 12"
        preserveAspectRatio="none"
      >
        <path fill="#f9fafc" d="M0 0h18v12H0z" />
        {flags[code]}
      </svg>
    )
  return code ? (
    <span className="px-flag" role="img" aria-label={country(item)}>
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
export function Details({ item: p }) {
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
      {p.seen?.country && (p.region || p.country) && p.seen.country !== (p.region || p.country) && (
        <p className="px-warning">
          Страна по IP — {country(p)}. В настройках указана другая страна —{' '}
          {regions.of(p.region || p.country)}.
        </p>
      )}
      {(p.rotation || p.seen?.changes) && (
        <p className="px-warning">IP может меняться при каждом подключении.</p>
      )}
    </div>
  )
}

function Import({ close, mutate }) {
  const [lines, setLines] = useState(''),
    [type, setType] = useState('socks5'),
    [preview, show] = useState(null)
  useEffect(() => {
    show(null)
    if (!lines.trim()) return
    const request = new AbortController()
    const timer = setTimeout(async () => {
      try {
        const r = await api('pool', { preview: lines, type }, request.signal)
        if (!request.signal.aborted) show(r)
      } catch (e) {
        if (!request.signal.aborted) show({ error: e.message })
      }
    }, 230)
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
      blocked={!preview?.added}
      onSave={() => mutate({ add: lines, type })}
    >
      <Choice label="Протокол для строк без префикса" options={types} value={type} onChange={setType} />
      <Field id="lines" label="По одному адресу в строке · до 500">
        <textarea
          id="lines"
          autoFocus
          autoComplete="off"
          className="control multiline"
          rows={7}
          spellCheck={false}
          required
          value={lines}
          onChange={(e) => {
            show(null)
            setLines(e.target.value)
          }}
          placeholder={'host:port:логин:пароль\nлогин:пароль@host:port\nhttp://host:port\nsocks5://host:port'}
        />
      </Field>
      <div className="row justify-between px-import">
        <span className={preview?.error ? 'text-destructive' : 'helper'} aria-live="polite">
          {preview?.error ||
            (preview
              ? preview.added
                ? 'Новых — ' + preview.added + ' · повторов — ' + preview.repeated
                : 'Все прокси уже есть в списке.'
              : lines.trim()
                ? 'Проверяем строки…'
                : '')}
        </span>
        <Button
          icon={FileText}
          variant="ghost"
          disabled={!!lines.trim()}
          title="Вставить пример с тестовыми адресами"
          onClick={() => {
            setLines('192.0.2.78:1080\nhttp://198.51.100.22:8080\n192.0.2.78:1080:example_c_SE:demo')
            document.getElementById('lines').focus()
          }}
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
  const [region, setRegion] = useState(item?.region || 'none')
  const countries = [['none', 'Автоматически'], ...countryOptions(item?.region || codeOf(item || {}))]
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
      <p className="helper">Ротацию IP и смену страны обеспечивает провайдер.</p>
      {!!item?.phones.length && (
        <p className="note">
          При смене адреса или данных входа связанные телефоны переподключатся. Адрес используют{' '}
          {item.phones.join(', ')}.
        </p>
      )}
    </Editor>
  )
}

function Assign({ item, phones, rows, close, done, notify }) {
  const eligible = phones.filter(
    (p) => !p.lease && !p.archiving && !p.checking && !item.phones.includes(p.name)
  )
  const [phone, choose] = useState(eligible[0]?.name || '')
  const [region, setRegion] = useState(item.country || '')
  const info = (
    <>
      <Details item={item} />
      {!!item.phones.length && (
        <p className="helper">Уже используют этот адрес — {item.phones.join(', ')}.</p>
      )}
    </>
  )
  if (!eligible.length)
    return (
      <Modal title="Назначение прокси" onClose={close}>
        {info}
        <p className="helper">Нет других доступных телефонов.</p>
        <Done close={close} />
      </Modal>
    )
  return (
    <Editor
      title="Назначить прокси"
      submit="Назначить"
      onClose={close}
      blocked={!eligible.some((p) => p.name === phone)}
      onSave={async () => {
        try {
          const result = await command(phone, 'pool', { id: item.id, country: region })
          notify('Прокси назначен · ' + phone + (result.ip ? ' · ' + result.ip : ''))
        } finally {
          done()
        }
      }}
    >
      {info}
      <Choice
        label="Телефон"
        value={phone}
        onChange={choose}
        options={eligible.map((p) => [
          p.name,
          p.name + ' · ' + (rows.find((x) => x.phones.includes(p.name))?.title || p.proxy || 'Без прокси'),
        ])}
      />
      {item.country && (
        <Choice
          label="Страна подключения"
          value={region}
          options={countryOptions(item.country)}
          onChange={setRegion}
        />
      )}
      <p className="helper">Выбранное подключение заменит текущее только на этом телефоне.</p>
    </Editor>
  )
}

function Done({ close }) {
  return (
    <div className="form-end">
      <Button variant="primary" onClick={close}>
        Готово
      </Button>
    </div>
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
        <DropdownMenuItem variant="destructive" onSelect={() => open('remove', item)}>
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
  const close = () => edit(null)
  function open(action, item) {
    if (
      action === 'edit' &&
      item?.phones.some((name) =>
        phones.some((p) => p.name === name && (p.lease || p.checking || p.archiving))
      )
    ) {
      notify('Дождитесь завершения операции с телефоном', true)
      return
    }
    edit({ action, item })
  }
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
    if (body.add || (!body.remove && !body.save?.id)) search('')
    notify(
      body.add
        ? 'Добавлено ' + result.added + ' · Повторов ' + result.repeated
        : body.remove
          ? 'Прокси убран из списка'
          : 'Прокси сохранён'
    )
  }
  async function check(one) {
    if (one) {
      mark(one.id)
      try {
        const seen = await api('pool', { check: one.id })
        notify('Прокси работает · ' + seen.ip)
      } catch (e) {
        notify(e.message, true)
      } finally {
        mark('')
        reload()
      }
      return
    }
    const items = shown
    let completed = 0,
      failed = 0
    mark('0 / ' + items.length)
    try {
      await eachLimit(items, async (x) => {
        try {
          await api('pool', { check: x.id })
        } catch {
          failed++
        }
        mark(++completed + ' / ' + items.length)
      })
      notify('Проверено ' + items.length + ' · Ошибок ' + failed, !!failed)
    } finally {
      mark('')
      reload()
    }
  }
  return (
    <>
      <div className="page-title row justify-between px-heading">
        <h1>{free ? 'Свободные прокси' : 'Прокси'}</h1>
        <div className="row title-actions flex-wrap">
          <Button icon={Upload} title="Добавить список адресов" onClick={() => open('import')}>
            Импорт
          </Button>
          <Button
            icon={Plus}
            title="Добавить HTTP или SOCKS5 в общий список"
            variant="primary"
            onClick={() => open('edit')}
          >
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
                          title="Посмотреть строку подключения, внешний IP и связанные телефоны"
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
                            title={
                              'Назначить ещё одному телефону. Используют адрес — ' + item.phones.join(', ')
                            }
                            onClick={() => open('assign', item)}
                          >
                            {item.phones[0]}
                            {item.phones.length > 1 && <span className="tag">+{item.phones.length - 1}</span>}
                          </button>
                        ) : (
                          <Button
                            variant="ghost"
                            className="px-assign"
                            title="Выбрать телефон для подключения"
                            icon={Plus}
                            onClick={() => open('assign', item)}
                          >
                            Назначить
                          </Button>
                        )}
                      </td>
                      <td>
                        <div className="row justify-end actions">
                          <Button
                            disabled={!!busy}
                            title="Проверить доступность и внешний IP"
                            onClick={() => check(item)}
                          >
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
      {modal?.action === 'assign' && (
        <Assign item={p} phones={phones} rows={data} notify={notify} close={close} done={done} />
      )}
      {modal?.action === 'info' && (
        <Modal title="Сведения о прокси" onClose={close}>
          <Details item={p} />
          <div className="px-line">
            <div className="legend">Телефоны</div>
            <span>{p.phones.join(', ') || 'Нет назначений'}</span>
          </div>
          <details className="px-line">
            <summary title="Раскрыть адрес без учётных данных">Показать строку</summary>
            <code>
              {p.type}://{p.auth ? '••••:••••@' : ''}
              {address(p)}
            </code>
            {p.auth && <p className="helper">Логин и пароль скрыты.</p>}
          </details>
          <Done close={close} />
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
          <p>
            Прокси <strong>{title(p)}</strong> исчезнет из общего списка.{' '}
            {p.phones.length ? 'Подключения сохранятся на телефонах — ' + p.phones.join(', ') + '.' : ''}
          </p>
        </Editor>
      )}
    </>
  )
}
