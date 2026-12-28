import { createRoot } from 'react-dom/client'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  CalendarDays,
  Globe2,
  LoaderCircle,
  Moon,
  Plus,
  RefreshCw,
  Settings,
  Smartphone,
  Sun,
  Trash2,
  WifiOff,
} from './icons'
import { Button } from './ui/button'
import { IconButton, Segment, Toast } from './controls'
import { Devices, Empty, Proxies, Summary } from './dashboard'
import { Events } from './events'
import Form, { noFilter } from './forms'
import { Player } from './screen'
import { api, command, notifyError, remember, pref } from './api'
import { cn } from './ui/cn'

const pages = {
  phones: ['Телефоны', Smartphone],
  proxy: ['Прокси', Globe2],
  events: ['Журнал', CalendarDays],
}
function Header({ page, navigate, settings }) {
  const [theme, setTheme] = useState(document.documentElement.classList.contains('dark') ? 'dark' : 'light')
  const change = (v) => {
    document.documentElement.classList.toggle('dark', v === 'dark')
    setTheme(v)
    remember('theme', v)
  }
  return (
    <header className="border-b bg-[var(--bar)]">
      <div className="shell grid h-[var(--header-height)] grid-cols-[1fr_auto_1fr] items-center gap-2 max-[850px]:grid-cols-[auto_1fr_auto] max-[701px]:h-auto max-[701px]:grid-cols-[1fr_auto] max-[701px]:py-2.5">
        <button className="row brand !gap-2.5 justify-self-start" onClick={() => navigate('phones')}>
          <svg className="brand-mark" viewBox="0 0 44 38" fill="none" aria-hidden>
            <path d="M8.2 7.6A5 5 0 0 1 13 4h7.6l-7.9 29H5.4A3.5 3.5 0 0 1 2 28.6z" fill="#648cec" />
            <path
              d="M21.2 7.6A5 5 0 0 1 26 4h12.5a3.5 3.5 0 0 1 3.4 4.4l-5.8 21a5 5 0 0 1-4.8 3.6H14.2z"
              fill="var(--blue)"
            />
            <path d="M24.4 28.3h4.8" stroke="var(--bar)" strokeWidth="2.15" strokeLinecap="round" />
          </svg>
          cloudephones
        </button>
        <nav
          aria-label="Основное меню"
          className="flex items-center justify-center gap-1 max-[701px]:col-span-2 max-[701px]:row-start-2"
        >
          {Object.entries(pages).map(([id, [label, Icon]]) => (
            <button
              key={id}
              className="tab max-[701px]:flex-1"
              aria-current={page === id ? 'page' : undefined}
              onClick={() => navigate(id)}
            >
              <Icon />
              {label}
            </button>
          ))}
        </nav>
        <div className="row header-options justify-self-end gap-3">
          <Segment
            className="theme"
            value={theme}
            items={[
              ['light', 'Светлая тема', Sun],
              ['dark', 'Тёмная тема', Moon],
            ]}
            onChange={change}
            label="Тема"
          />
          <div className="h-5 w-px bg-input max-sm:hidden" />
          <IconButton icon={Settings} label="Настройки" className="-mr-1.5" onClick={settings} />
        </div>
      </div>
    </header>
  )
}
function App() {
  const [page, setPage] = useState('phones'),
    [phones, setPhones] = useState(null),
    [events, setEvents] = useState([])
  const [filters, setFilters] = useState(noFilter),
    [status, setStatus] = useState('all'),
    [query, setQuery] = useState('')
  const [settings, setSettings] = useState(() => ({
    scale: pref('scale', 'large') === 'compact' ? 'compact' : 'large',
    stats: pref('stats', 'true') === 'true',
    audio: pref('audio', 'false') === 'true',
    mode: pref('mode', 'fast'),
    tiles: pref('tiles', 'true') === 'true',
  }))
  const [layout, setLayout] = useState(pref('layout', 'grid')),
    [notice, setNotice] = useState(null)
  const [spec, setSpec] = useState(null),
    [player, setPlayer] = useState(null),
    [error, setError] = useState('')
  // The dialog owns the preview. Dismissing it restores the saved scale, including for portals.
  const scale = spec?.scale ?? settings.scale
  useLayoutEffect(() => {
    document.documentElement.dataset.scale = scale
  }, [scale])
  const [busy, setBusy] = useState(new Set()),
    locked = useRef(new Set()),
    rev = useRef(0)
  const current = phones?.find((p) => p.name === player?.name && p.state === 'running')
  const reset = useCallback(() => {
    setQuery('')
    setStatus('all')
    setFilters(noFilter)
  }, [])
  const notify = useCallback((text, failed = false) => setNotice({ text, error: failed }), [])
  useEffect(() => {
    if (notice) {
      const id = setTimeout(() => setNotice(null), notice.error ? 8500 : 4000)
      return () => clearTimeout(id)
    }
  }, [notice])
  const refresh = useCallback(
    async (created = false) => {
      if (created === true) reset()
      const seq = ++rev.current
      try {
        const [list, records] = await Promise.all([api('phones'), page === 'events' ? api('events') : null])
        if (seq !== rev.current) return
        setError('')
        setPhones(list)
        if (records) setEvents(records)
        setPlayer((v) => (v && !list.some((p) => p.name === v.name && p.state === 'running') ? null : v))
      } catch (e) {
        if (seq === rev.current) setError(notifyError(e))
      }
    },
    [page, reset]
  )
  useEffect(() => {
    refresh()
    const sync = () => {
      if (!document.hidden) refresh()
    }
    const timer = setInterval(sync, 10000)
    document.addEventListener('visibilitychange', sync)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', sync)
    }
  }, [refresh])
  useEffect(() => {
    const key = (e) => {
      if (
        !player &&
        !spec &&
        e.key === '/' &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        document.getElementById('query') &&
        e.target.id !== 'query'
      ) {
        e.preventDefault()
        document.getElementById('query').focus()
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [player, spec])
  useEffect(() => {
    document.title = pages[page][0] + ' · cloudephones'
  }, [page])
  function navigate(id) {
    if (page !== id) reset()
    setPage(id)
    window.scrollTo(0, 0)
  }
  function form(kind, phone, pick) {
    setSpec({ kind, phone, pick })
  }
  function open(p, mode) {
    setPlayer({ name: p.name, mode })
  }
  async function run(p, action) {
    if (locked.current.has(p.name)) throw Error('Для ' + p.name + ' уже выполняется команда')
    locked.current.add(p.name)
    setBusy(new Set(locked.current))
    try {
      return await command(p.name, action)
    } finally {
      locked.current.delete(p.name)
      setBusy(new Set(locked.current))
    }
  }
  async function power(group, on) {
    const changes = group.filter((p) => (p.state === 'running') !== on)
    if (!changes.length) {
      notify('Состояние уже установлено')
      return
    }
    const failures = []
    if (current && changes.includes(current)) setPlayer(null)
    for (const p of changes) {
      try {
        await run(p, on ? 'start' : 'stop')
      } catch (e) {
        failures.push(p.name + ' · ' + e.message)
      }
    }
    await refresh()
    if (failures.length) notify(failures.join(' · '), true)
    else
      notify(
        changes.length === 1
          ? on
            ? 'Телефон включается'
            : 'Телефон выключен'
          : 'Обновлено телефонов — ' + changes.length
      )
  }
  async function check(p) {
    try {
      notify('IP телефона: ' + (await run(p, 'check')).ip)
    } catch (e) {
      notify(e.message, true)
    } finally {
      refresh()
    }
  }
  const actions = { power, open, form, check, busy }
  return (
    <>
      <Header page={page} navigate={navigate} settings={() => form('settings')} />
      <main className="shell pb-7 pt-[25px] max-sm:pt-5">
        <div className="row page-title mb-5 justify-between max-sm:mb-4">
          <h1>{pages[page][0]}</h1>
          {page === 'phones' && (
            <Button
              variant="primary"
              icon={Plus}
              disabled={!phones || !!error}
              onClick={() => form('create')}
            >
              Создать телефон
            </Button>
          )}
          {page === 'proxy' && !!phones?.length && (
            <Button variant="primary" icon={Plus} onClick={() => form('proxy', phones[0], true)}>
              Назначить прокси
            </Button>
          )}
          {page === 'events' && !!events.length && (
            <Button icon={Trash2} onClick={() => form('clear')}>
              Очистить
            </Button>
          )}
        </div>
        {error && (
          <div className="row mb-4 rounded-xl border bg-card px-4 py-2 text-sub" role="alert">
            <WifiOff />
            <span className="min-w-0 flex-1">{error}</span>
            <IconButton icon={RefreshCw} label="Повторить" onClick={() => refresh()} />
          </div>
        )}
        {!phones && !error && (
          <div className="row justify-center py-20 text-muted-foreground">
            <LoaderCircle className="animate-spin" />
            Загрузка телефонов…
          </div>
        )}
        {phones && page === 'phones' && (
          <>
            {settings.stats && <Summary />}
            <Devices
              {...{ phones, actions, layout, filters, reset, status, setStatus, query, setQuery }}
              setLayout={(v) => {
                remember('layout', v)
                setLayout(v)
              }}
              paused={!!current || !settings.tiles || !!error}
            />
          </>
        )}
        {phones && page === 'proxy' && <Proxies phones={phones} actions={actions} />}
        {phones && page === 'events' && <Events key={events.length ? 'filled' : 'empty'} events={events} />}
        <footer className="row mt-5 !gap-2 px-0.5 text-xs text-muted-foreground">
          <span className={cn('dot !size-1.5', phones && !error && 'online')} />
          {error ? 'Нет связи' : 'Локальный сервер'}
          <span className="mx-1 h-3 w-px bg-input" />
          {location.host}
          <IconButton className="!size-6" label="Обновить" icon={RefreshCw} onClick={() => refresh()} />
        </footer>
      </main>
      {current && (
        <Player
          phone={current}
          phones={phones}
          preferences={settings}
          initialMode={player.mode}
          onSelect={(p) => open(p, player.mode)}
          onForm={form}
          onClose={() => setPlayer(null)}
          onPower={() => power([current], false)}
        />
      )}
      {spec && (
        <Form
          spec={spec}
          phones={phones || []}
          preferences={settings}
          previewScale={(scale) => setSpec({ ...spec, scale })}
          setPreferences={(prefs) => {
            setSettings(prefs)
            Object.entries(prefs).forEach(([k, v]) => remember(k, v))
          }}
          {...{ filters, setFilters, refresh, notify }}
          onClose={() => setSpec(null)}
        />
      )}
      <Toast notice={notice} onClose={() => setNotice(null)} />
    </>
  )
}
createRoot(document.getElementById('root')).render(
  location.protocol === 'file:' ? (
    <div className="mx-auto max-w-lg p-5 pt-[12vh]">
      <Empty
        icon={Smartphone}
        title="cloudephones"
        text="Управление устройствами работает через локальную панель."
      >
        <a className="btn primary" href="http://127.0.0.1:8200/">
          Открыть панель
        </a>
      </Empty>
    </div>
  ) : (
    <App />
  )
)
