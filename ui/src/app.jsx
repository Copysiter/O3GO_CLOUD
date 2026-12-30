import { createRoot } from 'react-dom/client'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { LoaderCircle, RefreshCw, Smartphone, Trash2, WifiOff } from './icons'
import { Button } from './ui/button'
import { IconButton, Toast } from './controls'
import { Devices, Empty } from './dashboard'
import { Proxies } from './proxy'
import { PhoneProxy } from './phone-proxy'
import { Knowledge } from './knowledge'
import { Events } from './events'
import PhoneForm from './phone-form'
import Form, { noFilter } from './forms'
import { Player } from './screen'
import { api, command, notifyError, remember, pref } from './api'
import { cn } from './ui/cn'
import { useTooltips } from './tooltips'

import { Frame, allowed, pages, phoneGroups } from './navigation'
import { AuthGate, Accounts } from './auth'
import { Archives } from './archives'
import { Tools } from './tools'
import { Checks } from './checks'
import { Installed, Resources } from './resources'
import { Operations } from './operations'

function App({ me }) {
  const can = (right) => me.perms.includes(right)
  const admin = me.role === 'admin'
  const first = Object.keys(pages).find((id) => allowed(me, id))
  const [active, setPage] = useState(first)
  const [preset, setPreset] = useState('')
  const page = allowed(me, active) ? active : first
  const account = ['users', 'roles', 'rights', 'profile'].includes(page)
  const [phones, setPhones] = useState(null),
    [events, setEvents] = useState([])
  const [group, setGroup] = useState(''),
    [savedGroups, setSavedGroups] = useState([]),
    [archiveCount, setArchiveCount] = useState(null),
    [filters, setFilters] = useState(noFilter),
    [status, setStatus] = useState('all'),
    [query, setQuery] = useState('')
  const [settings, setSettings] = useState(() => ({
    scale: pref('scale', 'large') === 'compact' ? 'compact' : 'large',
    stats: pref('stats', 'true') === 'true',
    audio: pref('audio', 'false') === 'true',
    mode: pref('mode', 'fast'),
    tiles: pref('tiles', 'true') === 'true',
    hints: pref('hints', 'true') === 'true',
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
  useTooltips(settings.hints)
  const current = phones?.find(
    (p) => p.name === player?.name && p.state === 'running' && !p.archiving && !p.lease && !p.checking
  )
  const reset = useCallback(() => {
    setGroup('')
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
        const [list, records, navigation] = await Promise.all([
          me.perms.includes('view') ? api('phones') : [],
          page === 'events' ? api('events') : null,
          me.perms.includes('view') ? api('navigation').catch(() => null) : null,
        ])
        if (seq !== rev.current) return
        setError('')
        setPhones(list)
        if (navigation) {
          setSavedGroups(navigation.groups || [])
          if (page !== 'archives') setArchiveCount(navigation.archives)
        }
        if (records) setEvents(records)
        setPlayer((v) => (v && !list.some((p) => p.name === v.name && p.state === 'running') ? null : v))
      } catch (e) {
        if (seq === rev.current) setError(notifyError(e))
      }
    },
    [page, reset, me.perms.join(',')]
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
        !e.target.closest('input, textarea, [contenteditable]') &&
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
  const groups = phoneGroups(phones || [], savedGroups)
  async function removeEmptyGroup() {
    try {
      await api('groups', { name: group, remove: true })
      reset()
      refresh()
    } catch (e) {
      notify(notifyError(e), true)
    }
  }
  function navigate(id, name = '', initial = '') {
    setPreset(initial)
    if (page !== id || group !== name) reset()
    setGroup(name)
    setPage(id)
    window.scrollTo(0, 0)
  }
  function form(kind, phone, pick) {
    setNotice(null)
    setSpec({ kind, phone, pick })
  }
  function open(p, mode) {
    setPlayer({ name: p.name, mode: can('control') ? mode : 'still' })
  }
  async function run(p, action, fields) {
    if (locked.current.has(p.name)) throw Error('Для ' + p.name + ' уже выполняется команда')
    locked.current.add(p.name)
    setBusy(new Set(locked.current))
    try {
      return await command(p.name, action, fields)
    } finally {
      locked.current.delete(p.name)
      setBusy(new Set(locked.current))
    }
  }
  async function power(group, on) {
    const changes = group.filter((p) => (p.wanted ?? p.state === 'running') !== on)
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
        failures.push((p.title || p.name) + ' · ' + e.message)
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
  const busyPhones = new Set([
    ...busy,
    ...(phones || []).filter((p) => p.lease || p.archiving || p.checking).map((p) => p.name),
  ])
  const actions = { removeEmptyGroup, power, open, form, busy: busyPhones, can, notify, refresh }
  const common = { phones: phones || [], form, can, me, refresh, notify }
  const phoneForm = spec && ['create', 'meta'].includes(spec.kind)
  const custom = spec && ['archive', 'storage', 'group', 'template', 'install', 'batch'].includes(spec.kind)
  return (
    <>
      <Frame
        me={me}
        page={page}
        navigate={navigate}
        settings={() => form('settings')}
        groups={groups}
        group={group}
        archiveCount={archiveCount}
        newGroup={can('settings') ? () => form('group') : null}
      >
        <datalist id="phone-groups">
          {[...groups.keys()].map((name) => (
            <option key={name} value={name} />
          ))}
        </datalist>
        <main className="shell pb-7 pt-[25px] max-sm:pt-5">
          {!account && ['archives', 'installed', 'events'].includes(page) && (
            <div className="row page-title mb-5 justify-between max-sm:mb-4">
              <h1>{pages[page][0]}</h1>
              {page === 'events' && admin && !!events.length && (
                <Button icon={Trash2} onClick={() => form('clear')}>
                  Очистить
                </Button>
              )}
            </div>
          )}
          {account && <Accounts page={page} me={me} navigate={navigate} />}
          {page === 'archives' && <Archives admin={admin} onChange={refresh} onCount={setArchiveCount} />}
          {page === 'installed' && phones && <Installed phones={phones} actions={actions} run={run} />}
          {page === 'checks' && <Checks {...common} initialFile={preset} />}
          {['proxy', 'pool'].includes(page) && (
            <Proxies key={page} free={page === 'pool'} {...common} navigate={navigate} />
          )}
          {['doc', 'note', 'diary'].includes(page) && (
            <Knowledge initialArticle={preset} page={page} navigate={navigate} can={can} notify={notify} />
          )}
          {['keys', 'leases', 'requests', 'templates', 'apps'].includes(page) && (
            <Resources key={page} page={page} title={pages[page][0]} navigate={navigate} {...common} />
          )}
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
            <Devices
              key={group}
              group={group}
              stats={settings.stats}
              offline={!!error}
              phones={group ? phones.filter((p) => p.group === group) : phones}
              {...{ actions, layout, filters, reset, status, setStatus, query, setQuery }}
              setLayout={(v) => {
                remember('layout', v)
                setLayout(v)
              }}
              paused={!!current || !!error}
              tiles={settings.tiles}
              groups={groups}
              showGroup={(name) => navigate('phones', name)}
            />
          )}
          {phones && page === 'events' && (
            <Events me={me} key={events.length ? 'filled' : 'empty'} events={events} />
          )}
          <footer className="row mt-5 !gap-2 px-0.5 text-xs text-muted-foreground">
            <span className={cn('dot !size-1.5', phones && !error && 'online')} />
            {error ? 'Нет связи' : 'Локальный сервер'}
            <span className="mx-1 h-3 w-px bg-input" />
            {location.host}
            {page !== 'phones' && (
              <IconButton className="!size-6" label="Обновить" icon={RefreshCw} onClick={() => refresh()} />
            )}
          </footer>
        </main>
      </Frame>
      {current && (
        <Player
          phone={current}
          phones={phones.filter((p) => !busyPhones.has(p.name))}
          preferences={settings}
          initialMode={player.mode}
          onSelect={(p) => open(p, player.mode)}
          onForm={form}
          onClose={() => setPlayer(null)}
          canControl={can('control')}
          canInstall={can('apps')}
          canProxy={can('proxy')}
          tools={<Tools key={current.id || current.name} phone={current} {...common} />}
          onPower={can('control') ? () => power([current], false) : undefined}
        />
      )}
      {custom && <Operations key={spec.kind} {...common} spec={spec} onClose={() => setSpec(null)} />}
      {spec?.kind === 'proxy' && (
        <PhoneProxy phone={spec.phone} refresh={refresh} notify={notify} onClose={() => setSpec(null)} />
      )}
      {phoneForm && (
        <PhoneForm {...common} navigate={navigate} spec={spec} group={group} onClose={() => setSpec(null)} />
      )}
      {spec && !phoneForm && !custom && spec.kind !== 'proxy' && (
        <Form
          spec={spec}
          admin={admin}
          storage={() => form('storage')}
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
    <AuthGate>{(me) => <App me={me} />}</AuthGate>
  )
)
