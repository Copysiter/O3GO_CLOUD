import {
  Archive,
  Clock,
  LockKeyhole,
  ShieldCheck,
  Settings,
  Globe,
  Plus,
  LayoutTemplate,
  PackagePlus,
  RotateCw,
  CheckCheck,
  TriangleAlert,
} from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  Expand,
  Cpu,
  Ellipsis,
  Globe2,
  HardDrive,
  Image,
  KeyRound,
  LayoutGrid,
  List,
  LoaderCircle,
  MemoryStick,
  Power,
  PowerOff,
  RefreshCcw,
  Search,
  Shield,
  SlidersHorizontal,
  Smartphone,
  Trash2,
  Wifi,
  X,
} from './icons'
import { Bulk, SelectAll } from './bulk'
import { Flag, flagCodes, regions } from './flag'
import { Checkbox } from './ui/checkbox'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from './ui/dropdown'
import { IconButton, PhoneStatus, PhoneThumb, Segment } from './controls'
import { Button } from './ui/button'
import { status as checkStatus } from './resources'
import { api, command, stateName, stateText } from './api'
import { Preview } from './screen'

function graph(values, color) {
  if (!values.length) return <span />
  // Keep the trace centred even when load barely changes. Don't amplify small fluctuations.
  const min = Math.min(...values)
  const max = Math.max(...values)
  const range = Math.max(0.1, max - min, max * 0.45)
  const points = values.map((v, i) => [
    values.length === 1 ? 122 : 2 + (i * 120) / (values.length - 1),
    15 - ((v - (max + min) / 2) / range) * 23,
  ])
  // A horizontal tangent at each sample rounds the line without inventing peaks.
  const path = points.reduce((path, [x, y], i) => {
    if (!i) return 'M' + x + ' ' + y
    const [prevX, prevY] = points[i - 1]
    const dx = (x - prevX) * 0.46
    return path + ' C' + (prevX + dx) + ' ' + prevY + ' ' + (x - dx) + ' ' + y + ' ' + x + ' ' + y
  }, '')
  return (
    <svg
      viewBox="0 0 124 30"
      className="spark -translate-y-px self-center"
      preserveAspectRatio="none"
      style={{ color }}
      aria-hidden
    >
      <path d={path + ' V30 H' + points[0][0] + ' Z'} fill="currentColor" opacity=".085" />
      <path
        d={path}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.65"
        vectorEffect="non-scaling-stroke"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {points.length === 1 && <circle cx="122" cy={points[0][1]} r="1.9" fill="currentColor" />}
    </svg>
  )
}
function meter(ratio, color, count) {
  const filled = ratio > 0 ? Math.max(1, Math.round(ratio * count)) : 0
  return (
    <div className="meter" aria-hidden>
      {Array.from({ length: count }, (_, i) => (
        <i key={i} style={{ background: i < filled ? color : 'var(--meter)' }} />
      ))}
    </div>
  )
}
const number = (n, d = 1) => (n == null ? '—' : n.toLocaleString('ru-RU', { maximumFractionDigits: d }))
const gb = (n) => (n == null ? null : n / 1024 ** 3)
export function Summary() {
  const [m, setMetrics] = useState({})
  const summary = useRef(null)
  const [ticks, setTicks] = useState(0)
  useLayoutEffect(() => {
    const root = summary.current
    const meters = [...root.querySelectorAll('.meter')]
    // Fit whole ticks in the narrower meter. Keep the same pitch and count in both.
    const fit = () => {
      const scale = window.devicePixelRatio || 1
      const width = Math.round(3 * scale) / scale
      const gap = Math.round(2 * scale) / scale
      root.style.setProperty('--tick-width', width + 'px')
      root.style.setProperty('--tick-gap', gap + 'px')
      const available = Math.min(...meters.map((el) => el.getBoundingClientRect().width))
      setTicks(Math.floor((available + gap) / (width + gap)))
    }
    const observer = new ResizeObserver(fit)
    meters.forEach((el) => observer.observe(el))
    window.addEventListener('resize', fit)
    fit()
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', fit)
    }
  }, [])
  useEffect(() => {
    let timer
    const controller = new AbortController()
    async function read() {
      if (!document.hidden) {
        try {
          const value = await api('metrics', undefined, controller.signal)
          setMetrics(value)
        } catch {
          if (!controller.signal.aborted) setMetrics({})
        }
      }
      if (!controller.signal.aborted) timer = setTimeout(read, 2000)
    }
    read()
    return () => {
      controller.abort()
      clearTimeout(timer)
    }
  }, [])
  const series = (k) => (m.recent || [m]).map((h) => h[k]).filter((x) => x != null)
  const blue = 'var(--sky)',
    aqua = 'var(--aqua)'
  const data = [
    [Cpu, 'Процессор', m.cpu == null ? '—' : number(m.cpu) + '%', null, graph(series('cpu'), blue)],
    [
      MemoryStick,
      'Оперативная память',
      number(gb(m.memory)),
      m.memoryTotal ? '/ ' + number(gb(m.memoryTotal)) + ' ГБ' : '',
      meter(m.memory / m.memoryTotal, blue, ticks),
    ],
    [
      HardDrive,
      'Хранилище',
      number(gb(m.disk)),
      m.diskTotal ? '/ ' + number(gb(m.diskTotal), 0) + ' ГБ' : '',
      meter(m.disk / m.diskTotal, aqua, ticks),
    ],
    [Wifi, 'Сеть', number(m.network, m.network < 1 ? 2 : 1), 'Мбит/с', graph(series('network'), aqua)],
  ]
  return (
    <section ref={summary} className="panel summary" aria-label="Нагрузка на локальный сервер">
      {data.map(([Icon, label, val, unit, chart]) => (
        <div key={label} className="metric">
          <div className="label">
            <Icon />
            {Icon === MemoryStick ? (
              <span className="memory-label">
                <span>Оперативная </span>
                память
              </span>
            ) : (
              label
            )}
          </div>
          <b>
            {val}
            {unit && <small>{unit}</small>}
          </b>
          {chart}
        </div>
      ))}
    </section>
  )
}

function Operations({ p, actions: a }) {
  if (a.busy.has(p.name)) return <LoaderCircle className="animate-spin" />
  const running = p.state === 'running'
  const item = (Icon, label, handler, red = false) => (
    <DropdownMenuItem onSelect={handler} className={red ? 'text-destructive focus:text-destructive' : ''}>
      <Icon />
      {label}
    </DropdownMenuItem>
  )
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className="square !size-7"
        aria-label={'Действия · ' + (p.title || p.name)}
        title="Действия"
      >
        <Ellipsis />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" sideOffset={4} className="phone-menu w-[232px]" collisionPadding={10}>
        {running && a.can('control') && item(Expand, 'Поток', () => a.open(p, 'fast'))}
        {running && item(Image, 'Снимок', () => a.open(p, 'still'))}
        {a.can('control') &&
          item(running || p.wanted ? PowerOff : Power, running || p.wanted ? 'Выключить' : 'Включить', () =>
            a.power([p], !(running || p.wanted))
          )}
        {running &&
          a.can('control') &&
          item(RotateCw, 'Перезапустить', async () => {
            try {
              await command(p.name, 'restart')
              a.refresh()
            } catch (e) {
              a.notify(e.message, true)
            }
          })}
        {a.can('settings') && item(Settings, 'Настройки телефона', () => a.form('meta', p))}
        {a.can('settings') && item(LayoutTemplate, 'В шаблон', () => a.form('template', p))}
        {running && a.can('apps') && item(PackagePlus, 'Установить', () => a.form('install', p))}
        {a.can('archive') && item(Archive, 'В архив', () => a.form('archive', p))}
        <DropdownMenuSeparator />
        {a.can('proxy') && item(Globe2, 'Прокси', () => a.form('proxy', p))}
        {p.google && item(KeyRound, 'Код Google', () => a.form('code', p))}
        <DropdownMenuSeparator />
        {a.can('delete') && item(RefreshCcw, 'Сбросить', () => a.form('reset', p))}
        {a.can('delete') && item(Trash2, 'Удалить', () => a.form('delete', p), true)}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
function ProxyButton({ p, actions, compact = false }) {
  const country = p.seen?.country
  const label = !p.proxy ? 'Без прокси' : compact && flagCodes.has(country) ? regions.of(country) : p.proxy
  const title = p.proxy ? p.proxy + ' · ' + checkStatus(p.seen) : 'Настроить прокси'
  const content = (
    <>
      {p.proxy ? (
        <Flag code={country} fallback={<Shield className="!size-3.5 text-good" />} />
      ) : (
        <Globe className="!size-3.5" />
      )}
      <span className="truncate">{label}</span>
    </>
  )
  if (!actions.can('proxy') || actions.busy.has(p.name))
    return (
      <span className="row !gap-1.5 truncate" title={title}>
        {content}
      </span>
    )
  return (
    <button
      className="row !gap-1.5 hover:text-blue truncate"
      onClick={() => actions.form('proxy', p)}
      aria-label={'Прокси · ' + (p.title || p.name)}
      title={title}
    >
      {content}
    </button>
  )
}
function PhoneFlags({ p }) {
  if (!p.lease && !p.idle && !p.root) return null
  return (
    <span className="inline-flex shrink-0 items-center gap-2 text-muted-foreground max-sm:gap-1 [&_svg]:size-3.5">
      {p.lease && (
        <span title={'Бронь API · ' + p.lease.key}>
          <LockKeyhole aria-label="Бронь API" />
        </span>
      )}
      {!!p.idle && (
        <span title={'Автовыключение после ' + p.idle + ' мин бездействия'}>
          <Clock aria-label="Автовыключение" />
        </span>
      )}
      {p.root && (
        <span title="Включён Root (Magisk)">
          <ShieldCheck aria-label="Root" />
        </span>
      )}
    </span>
  )
}
function CardDetail({ p, detail, groupColor, showGroup }) {
  return (
    <div className="device-detail" title={detail}>
      {p.group ? (
        <button className="row" onClick={() => showGroup(p.group)} aria-label={'Показать группу ' + p.group}>
          <i className="group-mark" style={{ background: groupColor }} />
          <span className="truncate">{p.group}</span>
        </button>
      ) : (
        <span className="truncate">Без группы</span>
      )}
      <span className="flex-1" />
      <PhoneFlags p={p} />
    </div>
  )
}
function Card({ p, actions: a, paused, tiles, groupColor, showGroup }) {
  const active = p.state === 'running',
    working = a.busy.has(p.name)
  const selected = a.names.includes(p.name)
  const pending = working || (!active && p.wanted) || (active && p.ready === false)
  const disabled = working || (!active && !a.selecting && (p.wanted || !a.can('control')))
  const label =
    pending || (!active && !a.can('control')) ? stateText(p) : active ? 'Открыть экран' : 'Включить'
  const select = () => {
    if (working) return
    if (a.selecting) a.toggle(p.name)
    else if (active) a.open(p)
    else if (!p.wanted && a.can('control')) a.power([p], true)
  }
  const detail =
    p.problem ||
    (pending
      ? stateText(p)
      : [p.group, p.tags?.join(', '), p.conditions_text?.join(', ')].filter(Boolean).join(' · '))
  return (
    <article className="panel phone-card" data-phone={p.name} data-selected={selected}>
      <div className="row device-top h-[2.8125rem] justify-between pl-1">
        {a.selecting && (
          <Checkbox
            aria-label={'Выбрать ' + (p.title || p.name)}
            disabled={working}
            checked={selected}
            onCheckedChange={() => a.toggle(p.name)}
          />
        )}
        <button
          className="row max-w-full text-sm font-medium"
          disabled={working}
          title={[p.title !== p.name && p.title, p.name, p.note, p.screen?.title, p.seen?.ip]
            .filter(Boolean)
            .join(' · ')}
          onClick={select}
        >
          {!a.selecting && <span className={'dot ' + (active ? 'online' : '')} />}
          <span className="truncate">{p.title || p.name}</span>
        </button>
        {working ? <LoaderCircle className="mr-1 animate-spin" /> : <Operations p={p} actions={a} />}
      </div>
      {active && tiles ? (
        <Preview p={p} paused={paused} onOpen={select} />
      ) : (
        <button
          className="preview off"
          disabled={disabled}
          aria-label={active && !pending ? 'Открыть ' + (p.title || p.name) : undefined}
          onClick={select}
        >
          <span className="power-disk">
            {pending ? <LoaderCircle className="animate-spin" /> : active ? <Expand /> : <Power />}
          </span>
          {label}
        </button>
      )}
      <div className="row device-bottom h-[2.625rem] justify-between px-0.5 text-xs text-sub max-[500px]:text-[11px]">
        <span className="shrink-0">Android {p.android}</span>
        <ProxyButton p={p} actions={a} compact />
      </div>
      {p.problem && (
        <div className="row mb-2 text-xs text-destructive" title={p.problem}>
          <TriangleAlert className="size-3.5" />
          <span className="truncate">{p.problem}</span>
        </div>
      )}
      <CardDetail {...{ p, detail, groupColor, showGroup }} />
    </article>
  )
}
function PhoneList({ list, actions: a, groups }) {
  const { names, setNames } = a
  const available = list.filter((p) => !a.busy.has(p.name))
  const chosen = available.filter((p) => names.includes(p.name))
  return (
    <div className="table-wrap device-list">
      <table>
        <thead>
          <tr>
            <th className="check-col">{a.canSelect && <SelectAll {...{ available, chosen, setNames }} />}</th>
            <th>Телефон</th>
            <th>Статус</th>
            <th className="phone-os">Система</th>
            <th className="proxy-col">Прокси</th>
            <th className="load-col">CPU / ОЗУ</th>
            <th className="text-right">Действия</th>
          </tr>
        </thead>
        <tbody>
          {list.map((p) => {
            const active = p.state === 'running'
            const working = a.busy.has(p.name)
            const disabled = working || (!active && (p.wanted || !a.can('control')))
            const open = () => (active ? a.open(p) : a.power([p], true))
            const info = [p.group, p.tags?.join(', ')].filter(Boolean).join(' · ') || 'Без группы'
            const status =
              p.problem || (p.lease ? 'Бронь API · ' + p.lease.key : p.conditions_text?.join(', ') || p.note)
            const load = active && p.load ? p.load.cpu + '% · ' + p.load.memory : ''
            const label = active ? 'Открыть' : disabled ? stateText(p) : 'Включить'
            return (
              <tr key={p.name} data-phone={p.name} data-selected={names.includes(p.name)}>
                <td className="check-col">
                  {a.canSelect && (
                    <Checkbox
                      aria-label={'Выбрать ' + (p.title || p.name)}
                      checked={names.includes(p.name)}
                      disabled={working}
                      onCheckedChange={() => a.toggle(p.name)}
                    />
                  )}
                </td>
                <td>
                  <button
                    className="row list-phone"
                    onClick={open}
                    disabled={disabled}
                    title={label + ' · ' + (p.title || p.name)}
                    aria-label={label + ' ' + (p.title || p.name)}
                  >
                    <PhoneThumb active={active} />
                    <span className="min-w-0">
                      <span className="block truncate">{p.title || p.name}</span>
                      <span className="line2 flex! items-center gap-1.5" title={info}>
                        {p.group && (
                          <i
                            className="size-1.5 shrink-0 rounded-full"
                            style={{ background: groups.get(p.group)?.color }}
                          />
                        )}
                        <span className="truncate">{info}</span>
                        <PhoneFlags p={p} />
                      </span>
                    </span>
                  </button>
                </td>
                <td>
                  <PhoneStatus active={active}>{p.lease ? stateName[p.state] : stateText(p)}</PhoneStatus>
                  {load && !status && (
                    <small
                      className="line2 truncate min-[1231px]:hidden! max-[725px]:hidden!"
                      title="CPU / ОЗУ"
                    >
                      {load}
                    </small>
                  )}
                  {status && (
                    <small className="line2 truncate" title={status}>
                      {status}
                    </small>
                  )}
                </td>
                <td className="phone-os">
                  Android {p.android}
                  {p.google && <small className="line2">Google</small>}
                </td>
                <td className="proxy-col">
                  {working ? '—' : <ProxyButton p={p} actions={a} />}
                  {p.proxy && p.seen?.ip && <small className="line2">{p.seen.ip}</small>}
                </td>
                <td className="load-col">{load || '—'}</td>
                <td>
                  <div className="row justify-end">
                    {!working && (
                      <Button onClick={open} disabled={disabled}>
                        {label}
                      </Button>
                    )}
                    <Operations p={p} actions={a} />
                  </div>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
export function Devices({
  group,
  stats,
  offline,
  phones,
  actions,
  layout,
  setLayout,
  filters,
  reset,
  status,
  setStatus,
  query,
  setQuery,
  paused,
  tiles,
  groups,
  showGroup,
}) {
  const [names, setNames] = useState([])
  const [selecting, setSelecting] = useState(false)
  const canSelect = ['control', 'apps', 'settings', 'proxy', 'archive', 'delete'].some(actions.can)
  const toggle = (n) => setNames((v) => (v.includes(n) ? v.filter((x) => x !== n) : [...v, n]))
  actions = { ...actions, canSelect, names, setNames, selecting: selecting || names.length > 0, toggle }
  const online = phones.filter((p) => p.state === 'running').length
  const list = phones.filter(
    (p) =>
      (status === 'all' || (status === 'on') === (p.state === 'running')) &&
      (filters.version === 'all' || p.android === filters.version) &&
      (filters.route === 'all' || !!p.proxy === (filters.route === 'proxy')) &&
      [
        p.name,
        p.title,
        'Android ' + p.android,
        p.proxy || 'Без прокси',
        p.note,
        p.group,
        p.screen?.title,
        p.seen?.ip,
        ...(p.tags || []),
      ]
        .filter(Boolean)
        .some((v) => v.toLowerCase().includes(query.trim().toLowerCase()))
  )
  const available = list.filter((p) => !actions.busy.has(p.name))
  const chosen = available.filter((p) => names.includes(p.name))
  const clear = () => {
    setNames([])
    setSelecting(false)
  }
  if (filters.sort === 'default' && list.some((p) => p.title))
    list.sort((a, b) => (a.title || a.name).localeCompare(b.title || b.name, 'ru', { numeric: true }))
  if (filters.sort === 'android') list.sort((a, b) => +b.android - +a.android)
  if (filters.sort === 'state')
    list.sort((a, b) => Number(b.state === 'running') - Number(a.state === 'running'))
  const active = filters.route !== 'all' || filters.version !== 'all' || filters.sort !== 'default'
  return (
    <>
      <div className="row page-title justify-between">
        <h1>Телефоны</h1>
        <div className="row title-actions">
          {actions.can('create') && (
            <Button variant="primary" icon={Plus} disabled={offline} onClick={() => actions.form('create')}>
              Создать телефон
            </Button>
          )}
        </div>
      </div>
      {group && (
        <button className="row group-filter" title="Показать все телефоны" onClick={reset}>
          <span className="truncate">{group}</span> <X />
        </button>
      )}
      {stats && <Summary />}
      <div className="row controls justify-between mt-5 mb-4 !gap-3">
        <div className="row filters !gap-1" role="group" aria-label="Состояние телефонов">
          {[
            ['all', 'Все', phones.length],
            ['on', 'В сети', online],
            ['off', 'Выключены', phones.length - online],
          ].map(([k, label, n]) => (
            <button key={k} className="tab" aria-pressed={status === k} onClick={() => setStatus(k)}>
              {label}
              <span>{n}</span>
            </button>
          ))}
        </div>
        <div className="row">
          <div className="search">
            <Search />
            <input
              id="query"
              placeholder="Поиск"
              aria-label="Поиск телефонов"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') setQuery('')
              }}
            />
            {query ? (
              <IconButton className="size-5" icon={X} label="Очистить поиск" onClick={() => setQuery('')} />
            ) : (
              <kbd className="rounded border border-input px-1.5 font-sans text-xs max-sm:hidden">/</kbd>
            )}
          </div>
          <IconButton
            icon={SlidersHorizontal}
            label="Фильтры и сортировка"
            className={'size-9 border border-input ' + (active ? 'bg-accent text-blue' : '')}
            onClick={() => actions.form('filters')}
          />
          {canSelect && (
            <IconButton
              icon={CheckCheck}
              className="size-9 border border-input aria-pressed:bg-accent aria-pressed:text-blue"
              aria-pressed={actions.selecting}
              title={
                actions.selecting
                  ? 'Снять выделение'
                  : layout === 'list'
                    ? 'Выбрать все доступные телефоны'
                    : 'Выбрать телефоны для групповых действий'
              }
              label={actions.selecting ? 'Готово' : 'Выбрать'}
              disabled={!actions.selecting && !available.length}
              onClick={() => {
                if (actions.selecting) clear()
                else if (layout === 'list') setNames(available.map((p) => p.name))
                else setSelecting(true)
              }}
            />
          )}
          <Segment
            className="ml-1"
            items={[
              ['grid', 'Плитки', LayoutGrid],
              ['list', 'Список', List],
            ]}
            label="Вид телефонов"
            value={layout}
            onChange={setLayout}
          />
        </div>
      </div>
      {!phones.length ? (
        <Empty
          icon={Smartphone}
          title={group ? 'В группе ещё нет телефонов' : 'Пока нет телефонов'}
          text={
            group
              ? 'Укажите эту группу при создании телефона или в настройках устройства.'
              : 'Создайте первый телефон, чтобы запустить Android.'
          }
        >
          {group && actions.can('settings') && (
            <Button icon={Trash2} onClick={actions.removeEmptyGroup}>
              Удалить пустую группу
            </Button>
          )}
        </Empty>
      ) : !list.length ? (
        <Empty title="Телефоны не найдены" icon={Search}>
          <Button onClick={reset}>Сбросить фильтры</Button>
        </Empty>
      ) : layout === 'list' ? (
        <PhoneList list={list} actions={actions} groups={groups} />
      ) : (
        <div className="fleet">
          {list.map((p) => (
            <Card
              key={p.name}
              {...{ p, actions, paused, tiles, showGroup }}
              groupColor={groups.get(p.group)?.color}
            />
          ))}
        </div>
      )}
      {canSelect && (chosen.length > 0 || (selecting && layout === 'grid')) && (
        <Bulk grid={layout === 'grid'} {...{ actions, chosen, available, clear }} />
      )}
    </>
  )
}
export function Empty({ icon: Icon, title, text, children }) {
  return (
    <section className="panel flex flex-col items-center text-center gap-3 px-5 py-16">
      <Icon className="!size-7 text-muted-foreground" />
      <h2 className="text-base font-medium">{title}</h2>
      {text && <p className="text-muted-foreground">{text}</p>}
      {children}
    </section>
  )
}
