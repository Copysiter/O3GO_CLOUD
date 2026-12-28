import {
  Archive,
  Settings,
  ListChecks,
  LayoutTemplate,
  PackagePlus,
  RotateCw,
  SquareCheck,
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
import { Checkbox } from './ui/checkbox'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from './ui/dropdown'
import { IconButton, Segment } from './controls'
import { Button } from './ui/button'
import { status as checkStatus } from './resources'
import { api, command, stateName } from './api'
import { Preview } from './screen'

function graph(values, color) {
  const max = Math.max(0.1, ...values)
  const points = values.map((v, i) => [
    values.length === 1 ? 122 : 2 + (i * 120) / (values.length - 1),
    27 - (v / max) * 22,
  ])
  if (!points.length) return <span />
  // A horizontal tangent at each sample rounds the line without inventing peaks.
  const path = points.reduce((path, [x, y], i) => {
    if (!i) return 'M' + x + ' ' + y
    const [prevX, prevY] = points[i - 1]
    const dx = (x - prevX) * 0.46
    return path + ' C' + (prevX + dx) + ' ' + prevY + ' ' + (x - dx) + ' ' + y + ' ' + x + ' ' + y
  }, '')
  return (
    <svg viewBox="0 0 124 30" className="spark" preserveAspectRatio="none" style={{ color }} aria-hidden>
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
              <span>
                <span className="max-[370px]:hidden">Оперативная </span>
                <span className="max-[370px]:capitalize">память</span>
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
      <DropdownMenuTrigger className="square !size-7" aria-label={'Действия · ' + p.name} title="Действия">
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
function ProxyButton({ p, actions }) {
  if (!actions.can('proxy') || actions.busy.has(p.name))
    return <span className="truncate">{p.proxy || 'Без прокси'}</span>
  return (
    <button
      className="row !gap-1.5 hover:text-blue truncate"
      onClick={() => actions.form('proxy', p)}
      aria-label={'Прокси · ' + p.name}
      title={p.proxy ? p.proxy + ' · ' + checkStatus(p.seen) : 'Настроить прокси'}
    >
      {p.proxy ? <Shield className="!size-3.5 text-good" /> : <Globe2 className="!size-3.5" />}
      <span className="truncate">{p.proxy || 'Без прокси'}</span>
    </button>
  )
}
function stateText(p) {
  return p.archiving
    ? 'Архивация'
    : p.lease
      ? 'Аренда · ' + p.lease.key
      : p.checking
        ? 'Проверка'
        : p.wanted && p.state !== 'running'
          ? 'В очереди'
          : p.state === 'running' && p.ready === false
            ? 'Загрузка Android'
            : stateName[p.state] || p.state
}
function Card({ p, actions: a, paused }) {
  const active = p.state === 'running',
    working = a.busy.has(p.name)
  const selected = a.names.includes(p.name)
  const select = () => {
    if (working) return
    if (a.selecting) a.toggle(p.name)
    else if (active) a.open(p)
    else if (!p.wanted && a.can('control')) a.power([p], true)
  }
  const detail =
    p.problem ||
    (working || (p.wanted && !active) || (p.ready === false && active)
      ? stateText(p)
      : [
          p.group,
          p.tags?.join(', '),
          p.load && p.load.cpu + '% · ' + p.load.memory,
          p.conditions_text?.join(', '),
        ]
          .filter(Boolean)
          .join(' · '))
  return (
    <article className="panel phone-card" data-phone={p.name} data-selected={selected}>
      <div className="row device-top h-[2.8125rem] justify-between pl-1">
        {a.selecting && (
          <Checkbox
            aria-label={'Выбрать ' + p.name}
            disabled={working}
            checked={selected}
            onCheckedChange={() => a.toggle(p.name)}
          />
        )}
        <button
          className="row max-w-full text-sm font-medium"
          disabled={working}
          title={[p.name, p.note, p.screen?.title, p.seen?.ip].filter(Boolean).join(' · ')}
          onClick={select}
        >
          <span className={'dot ' + (active ? 'online' : '')} />
          <span className="truncate">{p.name}</span>
        </button>
        {working ? <LoaderCircle className="mr-1 animate-spin" /> : <Operations p={p} actions={a} />}
      </div>
      {active ? (
        <Preview p={p} paused={paused} onOpen={select} />
      ) : (
        <button
          className="preview off gap-3"
          disabled={working || (!a.selecting && (p.wanted || !a.can('control')))}
          onClick={select}
        >
          <span className="grid size-11 place-items-center rounded-full bg-accent text-foreground">
            <Power className="!size-5" />
          </span>
          {working || p.wanted || !a.can('control') ? stateText(p) : 'Включить'}
        </button>
      )}
      <div className="row device-bottom h-[2.625rem] justify-between px-0.5 text-xs text-sub max-[500px]:text-[11px]">
        <span className="shrink-0">Android {p.android}</span>
        <ProxyButton p={p} actions={a} />
      </div>
      {detail && (
        <div title={detail} className={'phone-summary' + (p.problem ? ' issue' : '')}>
          {detail}
        </div>
      )}
    </article>
  )
}
function PhoneList({ list, actions: a }) {
  const { names, setNames } = a
  const chosen = list.filter((p) => names.includes(p.name))
  const all = chosen.length === list.length
  return (
    <>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th className="w-7 !pr-0">
                <Checkbox
                  aria-label="Выбрать все"
                  checked={all || (!!chosen.length && 'indeterminate')}
                  onCheckedChange={(v) => setNames(v ? list.map((p) => p.name) : [])}
                />
              </th>
              <th>Телефон</th>
              <th>Статус</th>
              <th className="max-[620px]:hidden">Система</th>
              <th className="max-[700px]:hidden">Прокси</th>
              <th className="max-[980px]:hidden">Google</th>
              <th className="max-[980px]:hidden">Root</th>
              <th className="text-right">Действия</th>
            </tr>
          </thead>
          <tbody>
            {list.map((p) => {
              const active = p.state === 'running',
                selected = names.includes(p.name)
              const open = () =>
                !a.busy.has(p.name) &&
                (active ? a.open(p) : !p.wanted && a.can('control') && a.power([p], true))
              return (
                <tr key={p.name} data-phone={p.name} data-selected={selected}>
                  <td className="!pr-0">
                    <Checkbox
                      aria-label={'Выбрать ' + p.name}
                      checked={selected}
                      disabled={a.busy.has(p.name)}
                      onCheckedChange={(v) =>
                        setNames(v ? [...names, p.name] : names.filter((n) => n !== p.name))
                      }
                    />
                  </td>
                  <td>
                    <button className="row font-medium text-foreground hover:text-blue" onClick={open}>
                      <span className="iconbox max-[540px]:hidden">
                        <Smartphone />
                      </span>
                      <span className="max-w-[24vw] truncate">{p.name}</span>
                    </button>
                    <small
                      className="block truncate max-w-[24vw] text-muted-foreground"
                      title={p.problem || p.note}
                    >
                      {p.problem ||
                        [p.group, p.tags?.join(', '), p.load && p.load.cpu + '% · ' + p.load.memory]
                          .filter(Boolean)
                          .join(' · ')}
                    </small>
                  </td>
                  <td>
                    <span className={'tag ' + (active ? 'online' : '')}>
                      <span className={'dot ' + (active ? 'online' : '')} />
                      {stateText(p)}
                    </span>
                  </td>
                  <td className="max-[620px]:hidden">Android {p.android}</td>
                  <td className="max-w-[24vw] max-[700px]:hidden">
                    <ProxyButton p={p} actions={a} />
                  </td>
                  <td className="max-[980px]:hidden">{p.google ? 'Вкл.' : '—'}</td>
                  <td className="max-[980px]:hidden">{p.root ? 'Вкл.' : '—'}</td>
                  <td>
                    <div className="row justify-end">
                      <Button
                        className="min-h-8 text-xs max-[540px]:hidden"
                        onClick={open}
                        disabled={a.busy.has(p.name) || (!active && (p.wanted || !a.can('control')))}
                      >
                        {active ? 'Открыть' : p.wanted || !a.can('control') ? stateText(p) : 'Включить'}
                      </Button>
                      <Operations p={p} actions={a} />
                    </div>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </>
  )
}
export function Devices({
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
}) {
  const [names, setNames] = useState([])
  const [selecting, setSelecting] = useState(false)
  const canSelect = ['control', 'apps', 'settings', 'proxy', 'archive', 'delete'].some(actions.can)
  const toggle = (n) => setNames((v) => (v.includes(n) ? v.filter((x) => x !== n) : [...v, n]))
  actions = { ...actions, names, setNames, selecting: selecting || names.length > 0, toggle }
  const online = phones.filter((p) => p.state === 'running').length
  const list = phones.filter(
    (p) =>
      (status === 'all' || (status === 'on') === (p.state === 'running')) &&
      (filters.version === 'all' || p.android === filters.version) &&
      (filters.route === 'all' || !!p.proxy === (filters.route === 'proxy')) &&
      [
        p.name,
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
  if (filters.sort === 'android') list.sort((a, b) => +b.android - +a.android)
  if (filters.sort === 'state')
    list.sort((a, b) => Number(b.state === 'running') - Number(a.state === 'running'))
  const active = filters.route !== 'all' || filters.version !== 'all' || filters.sort !== 'default'
  return (
    <>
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
          {canSelect && layout === 'grid' && (
            <IconButton
              label={actions.selecting ? 'Снять выделение' : 'Выбрать'}
              icon={ListChecks}
              className={'size-9 border border-input ' + (actions.selecting ? 'bg-accent text-blue' : '')}
              onClick={() => (actions.selecting ? clear() : setSelecting(true))}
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
          title="Пока нет телефонов"
          text="Создайте первый телефон, чтобы запустить Android."
        />
      ) : !list.length ? (
        <Empty title="Телефоны не найдены" icon={Search}>
          <Button onClick={reset}>Сбросить фильтры</Button>
        </Empty>
      ) : layout === 'list' ? (
        <PhoneList list={list} actions={actions} />
      ) : (
        <div className="fleet">
          {list.map((p) => (
            <Card key={p.name} p={p} actions={actions} paused={paused} />
          ))}
        </div>
      )}
      {canSelect && (chosen.length > 0 || selecting) && (
        <div className="bulk sticky bottom-4 mx-auto mt-4 flex w-fit max-w-full items-center gap-2 rounded-xl border bg-popover p-1.5 pl-3 shadow-md">
          <span className="text-xs">Выбрано {chosen.length}</span>
          <IconButton
            icon={SquareCheck}
            label="Выбрать все показанные"
            onClick={() => setNames(available.map((p) => p.name))}
          />
          {actions.can('control') && (
            <>
              <Button
                variant="ghost"
                disabled={!chosen.length}
                onClick={() => {
                  actions.power(chosen, true)
                  clear()
                }}
              >
                Включить
              </Button>
              <Button
                variant="ghost"
                disabled={!chosen.length}
                onClick={() => {
                  actions.power(chosen, false)
                  clear()
                }}
              >
                Выключить
              </Button>
            </>
          )}
          <Button disabled={!chosen.length} onClick={() => actions.form('batch', chosen)}>
            Ещё
          </Button>
          <IconButton icon={X} label="Отменить выбор" onClick={clear} />
        </div>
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
export function Proxies({ phones, actions }) {
  if (!phones.length)
    return (
      <Empty
        icon={Globe2}
        title="Пока нет подключений"
        text="Создайте телефон, чтобы назначить ему прокси."
      />
    )
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Телефон</th>
            <th>Подключение</th>
            <th className="text-right">Действия</th>
          </tr>
        </thead>
        <tbody>
          {phones.map((p) => (
            <tr key={p.name}>
              <td>
                <div className="row font-medium text-foreground">
                  <span className={'dot ' + (p.state === 'running' ? 'online' : '')} />
                  <span className="max-w-[22vw] truncate">{p.name}</span>
                </div>
              </td>
              <td className="max-w-[40vw]">
                <ProxyButton p={p} actions={actions} />
                {p.proxy && (
                  <small className="block text-muted-foreground truncate" title={checkStatus(p.seen)}>
                    {checkStatus(p.seen)}
                  </small>
                )}
              </td>
              <td>
                <div className="row justify-end">
                  {p.proxy && (
                    <IconButton
                      label={'Проверить · ' + p.name}
                      icon={RefreshCcw}
                      disabled={actions.busy.has(p.name)}
                      onClick={() => actions.check(p)}
                    />
                  )}
                  <IconButton
                    disabled={actions.busy.has(p.name)}
                    label={'Настроить · ' + p.name}
                    icon={SlidersHorizontal}
                    onClick={() => actions.form('proxy', p)}
                  />
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
