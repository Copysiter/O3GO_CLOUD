import { useState, useEffect, useRef } from 'react'
import { Download } from 'lucide-react'
import {
  ArrowUpRight,
  AudioLines,
  ChevronLeft,
  ChevronRight,
  Home,
  CornerDownLeft,
  Delete,
  Expand,
  Ellipsis,
  Globe2,
  Grip,
  Keyboard,
  Link,
  LoaderCircle,
  Package,
  Power,
  RefreshCw,
  Shield,
  Recent,
  Back,
} from './icons'
import { Modal, IconButton, Segment } from './controls'
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuCheckboxItem,
} from './ui/dropdown'
import { Button } from './ui/button'
import { command, streamModes, streamOrigin, streamURL } from './api'

// Each visible card has at most one capture in flight. Thumbnails never queue
// behind all the other phones, and the foreground snapshot needs no free slot.
let activeThumbs = 0
function useCapture(name, thumb, enabled = true, wake) {
  const host = useRef(null),
    image = useRef(null)
  const [phase, setPhase] = useState('waiting')
  useEffect(() => {
    if (!enabled) {
      setPhase('waiting')
      return
    }
    let disposed = false,
      visible = !thumb,
      request,
      timer,
      objectUrl,
      burstUntil = performance.now() + 1500,
      nextAt = 0
    const node = image.current
    const eligible = () => !disposed && visible && !document.hidden
    function schedule(delay) {
      clearTimeout(timer)
      if (eligible()) timer = setTimeout(capture, delay)
    }
    async function capture() {
      if (!eligible() || request) return
      if (thumb && activeThumbs >= 2) {
        schedule(200 + Math.random() * 180)
        return
      }
      if (thumb) activeThumbs++
      const controller = (request = new AbortController())
      const start = performance.now()
      const timeout = setTimeout(() => controller.abort(), 12500)
      let delay = thumb ? 12000 : 0
      try {
        const res = await fetch(
          '/api/phones/' + encodeURIComponent(name) + '/screen?format=' + (thumb ? 'thumb' : 'jpeg'),
          { signal: controller.signal, cache: 'no-store' }
        )
        if (!res.ok || !res.headers.get('content-type')?.startsWith('image/')) throw Error()
        const frame = await res.blob()
        if (!eligible() || controller.signal.aborted) return
        const url = URL.createObjectURL(frame),
          prev = objectUrl
        objectUrl = url
        node.src = url
        if (prev) URL.revokeObjectURL(prev)
        await node.decode()
        if (eligible()) setPhase('ready')
        if (!thumb) {
          // Pull JPEGs at interactive speed only during a short burst. Idle
          // captures still show changes, but avoid running screencap at 10 Hz.
          const now = performance.now()
          nextAt = start + 100
          delay = Math.max(0, (now < burstUntil ? nextAt : start + 1000) - now)
        }
      } catch {
        if (eligible()) {
          setPhase('retry')
          delay = thumb ? 3800 : 1000
        }
      } finally {
        clearTimeout(timeout)
        if (thumb) activeThumbs--
        request = null
        schedule(delay)
      }
    }
    function sync() {
      if (!eligible()) {
        clearTimeout(timer)
        request?.abort()
      } else if (!request) schedule(0)
    }
    if (wake) {
      wake.current = () => {
        const now = performance.now()
        burstUntil = now + 1500
        if (!request) schedule(Math.max(0, nextAt - now))
      }
    }
    const observer = thumb
      ? new IntersectionObserver(([entry]) => {
          visible = entry.isIntersecting
          sync()
        })
      : null
    if (observer) observer.observe(host.current)
    document.addEventListener('visibilitychange', sync)
    sync()
    return () => {
      disposed = true
      if (wake) wake.current = null
      observer?.disconnect()
      clearTimeout(timer)
      request?.abort()
      document.removeEventListener('visibilitychange', sync)
      if (objectUrl) URL.revokeObjectURL(objectUrl)
      node?.removeAttribute('src')
    }
  }, [name, thumb, enabled, wake])
  return { host, image, phase }
}

// Short-lived visual feedback for gestures. The markings are presentation-only
// and never take pointer events; the actual input path stays unchanged.
function useTouchFx() {
  const sequence = useRef(0),
    timers = useRef(new Set())
  const [marks, setMarks] = useState([])
  useEffect(
    () => () => {
      for (const timer of timers.current) clearTimeout(timer)
      timers.current.clear()
    },
    []
  )
  function add(mark, lifetime = 600) {
    const id = ++sequence.current
    setMarks((current) => [...current, { ...mark, id }])
    const timer = setTimeout(() => {
      setMarks((current) => current.filter((item) => item.id !== id))
      timers.current.delete(timer)
    }, lifetime)
    timers.current.add(timer)
    return id
  }
  function remove(id) {
    if (id) setMarks((current) => current.filter((item) => item.id !== id))
  }
  return { marks, add, remove }
}
function TouchFx({ marks }) {
  return (
    <div className="touch-fx" aria-hidden="true">
      {marks.map((mark) =>
        mark.kind === 'line' ? (
          <i
            key={mark.id}
            className="touch-line"
            style={{
              left: mark.x,
              top: mark.y,
              width: mark.length,
              transform: `rotate(${mark.angle}deg)`,
            }}
          />
        ) : (
          <i key={mark.id} className={'touch-mark ' + mark.kind} style={{ left: mark.x, top: mark.y }} />
        )
      )}
    </div>
  )
}
function touchRelease(fx, a, b, ms, distance) {
  if (distance >= 12) {
    fx.add({ kind: 'tap', x: a.vx, y: a.vy })
    fx.add({ kind: 'tap', x: b.vx, y: b.vy })
    const dx = b.vx - a.vx,
      dy = b.vy - a.vy
    fx.add({
      kind: 'line',
      x: a.vx,
      y: a.vy,
      length: Math.hypot(dx, dy),
      angle: (Math.atan2(dy, dx) * 180) / Math.PI,
    })
  } else if (ms < 400) fx.add({ kind: 'tap', x: a.vx, y: a.vy })
  else fx.add({ kind: 'hold', x: a.vx, y: a.vy })
}
export function Preview({ p, paused, onOpen }) {
  const { host, image, phase } = useCapture(p.name, true, !paused)
  const ready = !paused && phase === 'ready'
  return (
    <button
      ref={host}
      className={ready ? 'preview' : 'preview off'}
      onClick={onOpen}
      aria-label={'Открыть ' + (p.title || p.name)}
    >
      <img alt="" ref={image} hidden={!ready} draggable="false" />
      {ready ? (
        <span className="hover-open">
          <Expand />
        </span>
      ) : (
        <>
          <span className="power-disk">{paused ? <Expand /> : <Ellipsis className="preview-dots" />}</span>
          {paused ? 'Открыть экран' : phase === 'retry' ? 'Ожидание Android' : 'Загрузка снимка…'}
        </>
      )}
    </button>
  )
}
function Snapshot({ phone, send, wake }) {
  const { host, image, phase } = useCapture(phone.name, false, true, wake)
  const fx = useTouchFx()
  const down = useRef(null)
  const wheel = useRef({ busy: false, next: 0 })
  function point(e) {
    const img = image.current,
      b = img.getBoundingClientRect()
    const scale = Math.min(b.width / img.naturalWidth, b.height / img.naturalHeight)
    const offset = (v, size, px) =>
      Math.max(0, Math.min(px - 1, Math.round((v - (size - px * scale) / 2) / scale)))
    return {
      x: offset(e.clientX - b.left, b.width, img.naturalWidth),
      y: offset(e.clientY - b.top, b.height, img.naturalHeight),
    }
  }
  function press(e) {
    if (!send || !e.isPrimary || e.button !== 0 || phase !== 'ready') return
    e.currentTarget.setPointerCapture(e.pointerId)
    const box = e.currentTarget.getBoundingClientRect()
    down.current = {
      ...point(e),
      id: e.pointerId,
      t: performance.now(),
      vx: e.clientX - box.left,
      vy: e.clientY - box.top,
    }
    down.current.press = fx.add({ kind: 'press', x: down.current.vx, y: down.current.vy }, 30000)
  }
  function release(e) {
    const a = down.current
    if (!a || e.pointerId !== a.id) return
    down.current = null
    fx.remove(a.press)
    const box = e.currentTarget.getBoundingClientRect()
    const vb = { vx: e.clientX - box.left, vy: e.clientY - box.top }
    if (!send || phase !== 'ready') return
    const b = point(e),
      ms = Math.round(Math.max(50, Math.min(3000, performance.now() - a.t)))
    const distance = Math.hypot(a.x - b.x, a.y - b.y)
    touchRelease(fx, a, vb, ms, distance)
    if (distance < 12 && ms < 400) send({ action: 'tap', x: a.x, y: a.y })
    else send({ action: 'swipe', x1: a.x, x2: b.x, y1: a.y, y2: b.y, ms })
  }
  function cancel() {
    if (down.current) fx.remove(down.current.press)
    down.current = null
  }
  useEffect(() => {
    if (!send || phase !== 'ready') return
    const node = image.current
    async function scroll(e) {
      if (e.ctrlKey || (!e.deltaX && !e.deltaY)) return
      e.preventDefault()
      // Only the JPEG fallback needs ADB gestures. The video SDK sends
      // Android scroll events itself. Do not accumulate a backlog of swipes.
      const state = wheel.current
      const now = performance.now()
      if (down.current || state.busy || state.next > now) return
      const { x, y } = point(e)
      const w = node.naturalWidth,
        h = node.naturalHeight
      const step = Math.round(Math.min(w, h) * 0.3)
      const horizontal = Math.abs(e.deltaX) > Math.abs(e.deltaY)
      const end = (pos, delta, size) => Math.max(0, Math.min(size - 1, pos - Math.sign(delta) * step))
      const x2 = horizontal ? end(x, e.deltaX, w) : x
      const y2 = horizontal ? y : end(y, e.deltaY, h)
      if (x2 === x && y2 === y) return
      state.next = now + 130
      state.busy = true
      try {
        await send({ action: 'swipe', x1: x, y1: y, x2, y2, ms: 120 })
      } finally {
        state.busy = false
      }
    }
    node.addEventListener('wheel', scroll, { passive: false })
    return () => node.removeEventListener('wheel', scroll)
  }, [send, phase, image])
  return (
    <div id="viewer" className="device-screen" ref={host}>
      <img
        ref={image}
        alt="Экран телефона"
        title={send ? 'Нажимайте, перетаскивайте или прокручивайте колесом мыши' : 'Только просмотр'}
        id="screen"
        className={send ? 'cursor-crosshair' : ''}
        draggable="false"
        onPointerDown={press}
        onPointerUp={release}
        onPointerCancel={cancel}
        onContextMenu={(e) => e.preventDefault()}
        hidden={phase !== 'ready'}
      />
      <TouchFx marks={fx.marks} />
      {phase !== 'ready' && (
        <div className="absolute inset-0 grid place-items-center text-sub">
          {phase === 'retry' ? 'Ожидание Android…' : 'Получение снимка…'}
        </div>
      )}
    </div>
  )
}

// When vtouch is enabled the iframe's scrcpy touch layer must not receive pointer
// events.  This transparent layer turns the browser gestures into down/move/up
// commands which the panel delivers to the uinput device instead.
function HardwareTouch({ phone, send }) {
  const queue = useRef([]),
    sending = useRef(false),
    active = useRef(false),
    stroke = useRef(null),
    wheelBusy = useRef(false),
    lastWheel = useRef(0)
  const fx = useTouchFx()
  const width = phone.screen?.width || phone.width || 720
  const height = phone.screen?.height || phone.height || 1520
  function point(e) {
    const b = e.currentTarget.getBoundingClientRect()
    return {
      x: Math.max(0, Math.min(width - 1, Math.round(((e.clientX - b.left) / b.width) * width))),
      y: Math.max(0, Math.min(height - 1, Math.round(((e.clientY - b.top) / b.height) * height))),
    }
  }
  function push(command) {
    const q = queue.current
    if (command.phase === 'move' && q.length && q[q.length - 1].phase === 'move')
      q[q.length - 1] = command
    else q.push(command)
    if (sending.current) return
    sending.current = true
    ;(async () => {
      try {
        while (q.length) {
          const next = q.shift()
          await send({ action: 'gesture', ...next })
        }
      } finally {
        sending.current = false
        if (q.length) push(q.shift())
      }
    })()
  }
  function up() {
    if (!active.current) return
    active.current = false
    push({ phase: 'up' })
  }
  function down(e) {
    if (!e.isPrimary || e.button !== 0 || active.current) return
    e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
    active.current = true
    const p = point(e),
      box = e.currentTarget.getBoundingClientRect()
    stroke.current = {
      x: p.x,
      y: p.y,
      t: performance.now(),
      vx: e.clientX - box.left,
      vy: e.clientY - box.top,
    }
    stroke.current.press = fx.add({ kind: 'press', x: stroke.current.vx, y: stroke.current.vy }, 30000)
    push({ phase: 'down', ...p })
  }
  function move(e) {
    if (!active.current) return
    e.preventDefault()
    push({ phase: 'move', ...point(e) })
  }
  function end(e) {
    if (!active.current) return
    e.preventDefault()
    try {
      e.currentTarget.releasePointerCapture(e.pointerId)
    } catch {
      // The browser may have already released it after a cancelled pointer.
    }
    const a = stroke.current
    if (a) {
      const p = point(e),
        box = e.currentTarget.getBoundingClientRect()
      const ms = Math.round(Math.max(50, Math.min(3000, performance.now() - a.t)))
      fx.remove(a.press)
      touchRelease(
        fx,
        a,
        { vx: e.clientX - box.left, vy: e.clientY - box.top },
        ms,
        Math.hypot(a.x - p.x, a.y - p.y)
      )
      stroke.current = null
    }
    up()
  }
  function cancel() {
    if (stroke.current) fx.remove(stroke.current.press)
    stroke.current = null
    up()
  }
  function wheel(e) {
    if (e.ctrlKey || (!e.deltaX && !e.deltaY) || wheelBusy.current || active.current
        || queue.current.length || sending.current) return
    e.preventDefault()
    const now = performance.now()
    if (now - lastWheel.current < 110) return
    lastWheel.current = now
    const p = point(e),
      horizontal = Math.abs(e.deltaX) > Math.abs(e.deltaY),
      step = Math.round(Math.min(width, height) * 0.3),
      end = (v, delta, size) => Math.max(0, Math.min(size - 1, v - Math.sign(delta) * step))
    const x2 = horizontal ? end(p.x, e.deltaX, width) : p.x
    const y2 = horizontal ? p.y : end(p.y, e.deltaY, height)
    if (x2 === p.x && y2 === p.y) return
    wheelBusy.current = true
    send({ action: 'swipe', x1: p.x, y1: p.y, x2, y2, ms: 120 }).finally(() => {
      setTimeout(() => {
        wheelBusy.current = false
      }, 80)
    })
  }
  return (
    <>
      <div
        className="hardware-touch"
        role="application"
        aria-label="Касания через vtouch"
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={end}
        onPointerCancel={cancel}
        onLostPointerCapture={cancel}
        onWheel={wheel}
        onContextMenu={(e) => e.preventDefault()}
        style={{ position: 'absolute', inset: 0, zIndex: 2, touchAction: 'none', cursor: 'crosshair' }}
      />
      <TouchFx marks={fx.marks} />
    </>
  )
}

function Video({ phone, mode, audio, onInfo, onFail, id, send }) {
  const ref = useRef(null)
  const [phase, setPhase] = useState('starting')
  const fx = useTouchFx()
  const src = streamURL(phone, mode, audio)
  useEffect(() => {
    setPhase('starting')
    onInfo('')
    let alive = true,
      deadline
    const frame = ref.current
    let touch = null
    const fail = () => {
      if (alive) {
        onFail(id)
        onInfo('')
      }
    }
    function receive(e) {
      if (e.origin !== streamOrigin || e.source !== frame.contentWindow) return
      if (e.data?.type === 'cp-touch' && e.data.device === '127.0.0.1:' + phone.port) {
        const box = frame.getBoundingClientRect()
        const point = { x: e.data.x, y: e.data.y, vx: e.data.x * box.width, vy: e.data.y * box.height }
        if (e.data.phase === 'down') {
          if (touch) fx.remove(touch.press)
          touch = { ...point, t: performance.now() }
          touch.press = fx.add({ kind: 'press', x: point.vx, y: point.vy }, 30000)
        } else if (e.data.phase === 'up' && touch) {
          const a = touch
          touch = null
          fx.remove(a.press)
          const ms = Math.round(Math.max(50, Math.min(3000, e.data.ms ?? performance.now() - a.t)))
          const distance = Math.hypot(
            (point.x - a.x) * (phone.screen?.width || phone.width || 720),
            (point.y - a.y) * (phone.screen?.height || phone.height || 1520)
          )
          touchRelease(fx, a, point, ms, distance)
        } else if (e.data.phase === 'cancel' && touch) {
          fx.remove(touch.press)
          touch = null
        }
        return
      }
      if (
        e.data?.type !== 'cp-stream' ||
        e.data.device !== '127.0.0.1:' + phone.port
      )
        return
      clearTimeout(deadline)
      if (e.data.state === 'paused' || e.data.state === 'starting') {
        setPhase(e.data.state)
        onInfo('')
        if (e.data.state === 'starting') deadline = setTimeout(fail, 14000)
      } else if (e.data.state === 'connected') {
        setPhase('ready')
        onInfo(
          [
            String(e.data.codec || '')
              .toUpperCase()
              .replace(/^H26/, 'H.26'),
            e.data.resolution?.replace('x', ' × '),
          ]
            .filter(Boolean)
            .join(' · ')
        )
      } else fail()
    }
    window.addEventListener('message', receive)
    const controller = new AbortController()
    deadline = setTimeout(fail, 14000)
    // Docker can be running a few seconds before adbd becomes available.
    // Retry transport discovery only, never a user input.
    let retry
    async function connect(attemptsLeft) {
      try {
        await command(phone.name, 'connect', {}, controller.signal)
        if (alive) frame.src = src
      } catch {
        if (!alive) return
        if (attemptsLeft > 0) retry = setTimeout(() => connect(attemptsLeft - 1), 950)
        else fail()
      }
    }
    connect(5)
    return () => {
      alive = false
      controller.abort()
      clearTimeout(deadline)
      clearTimeout(retry)
      if (touch) fx.remove(touch.press)
      window.removeEventListener('message', receive)
      frame.src = 'about:blank'
    }
  }, [src, id, phone.port, phone.name, onInfo, onFail])
  return (
    <div className="device-screen">
      <iframe
        id="streamFrame"
        title="Видеопоток телефона"
        ref={ref}
        allow="autoplay; fullscreen"
        allowFullScreen
      />
      {phase !== 'ready' && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-background text-center text-sub px-3 text-xs">
          <LoaderCircle className="animate-spin" />
          {phase === 'paused' ? 'Поток приостановлен' : 'Подключение…'}
        </div>
      )}
      {phone.touch?.wanted && (
        <HardwareTouch phone={phone} send={send} />
      )}
      <TouchFx marks={fx.marks} />
    </div>
  )
}
export function Player({
  phone,
  phones,
  preferences,
  onSelect,
  onForm,
  onClose,
  onPower,
  initialMode,
  tools,
  canControl = true,
  canInstall = canControl,
  canProxy = canControl,
}) {
  const [selectedMode, setMode] = useState(initialMode || preferences.mode),
    [audio, setAudio] = useState(preferences.audio)
  const mode = canControl ? selectedMode : 'still'
  const [section, setSection] = useState('main'),
    [failed, setFailed] = useState(''),
    wake = useRef(null)
  const [info, setInfo] = useState(''),
    [error, setError] = useState(''),
    [nonce, setNonce] = useState(0)
  const id = [phone.name, phone.port, mode, audio, nonce].join(':')
  const fallback = mode !== 'still' && failed === id
  const retry = () => setNonce((n) => n + 1)
  const showTools = tools && section === 'tools'
  const list = phones.filter((p) => p.state === 'running')
  const step = (i) => {
    const idx = list.findIndex((p) => p.name === phone.name)
    if (list.length > 1) {
      setError('')
      setFailed('')
      onSelect(list[(idx + i + list.length) % list.length])
    }
  }
  useEffect(() => {
    const key = (e) => {
      if (document.querySelector('[data-slot=dialog-content]:not(.player)')) return
      if (e.altKey && e.key === 'ArrowRight') step(1)
      if (e.altKey && e.key === 'ArrowLeft') step(-1)
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  async function send({ action, ...body }) {
    setError('')
    try {
      await command(phone.name, action, body)
      wake.current?.()
    } catch (e) {
      setError(e.message)
    }
  }
  const keys = [
    ['back', 'Назад', Back],
    ['home', 'Домой', Home],
    ['recent', 'Недавние', Recent],
  ]
  const actions = [
    [Keyboard, 'Ввод текста', () => onForm('text', phone)],
    [Link, 'Ссылка', () => onForm('url', phone)],
    ...(canInstall ? [[Package, 'Файл APK', () => onForm('apk', phone)]] : []),
    [Grip, 'Приложения', () => send({ action: 'apps' })],
  ]
  const width = phone.screen?.width || phone.width || 720,
    height = phone.screen?.height || phone.height || 1520
  const ProxyIcon = phone.proxy ? Shield : Globe2
  const extra = (
    <>
      {list.length > 1 && (
        <div className="row player-arrows">
          <IconButton label="Предыдущий телефон" icon={ChevronLeft} onClick={() => step(-1)} />
          <IconButton label="Следующий телефон" icon={ChevronRight} onClick={() => step(1)} />
        </div>
      )}
      <DropdownMenu>
        <DropdownMenuTrigger className="square player-more" aria-label="Ещё действия" title="Ещё действия">
          <Ellipsis />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" sideOffset={5} collisionPadding={8}>
          {mode !== 'still' && (
            <>
              {info && (
                <DropdownMenuLabel className="text-xs text-muted-foreground">{info}</DropdownMenuLabel>
              )}
              <DropdownMenuCheckboxItem checked={audio} onCheckedChange={setAudio}>
                <AudioLines />
                Звук
              </DropdownMenuCheckboxItem>
              <DropdownMenuItem onSelect={retry}>
                <RefreshCw />
                Переподключить
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <a href={streamURL(phone, mode, audio)} target="_blank" rel="noopener noreferrer">
                  <ArrowUpRight />
                  Открыть отдельно
                </a>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
            </>
          )}
          <DropdownMenuItem asChild>
            <a
              href={'/api/phones/' + encodeURIComponent(phone.name) + '/screen?format=png'}
              download={phone.name + '.png'}
              title="Скачать текущий экран Android в полном разрешении"
            >
              <Download />
              Скачать PNG
            </a>
          </DropdownMenuItem>
          {canControl &&
            [
              ['delete', 'Стереть', Delete],
              ['enter', 'Ввод', CornerDownLeft],
              ['power', 'Дисплей', Power],
            ].map(([id, label, Icon]) => (
              <DropdownMenuItem key={id} onSelect={() => send({ action: 'key', key: id })}>
                <Icon />
                {label}
              </DropdownMenuItem>
            ))}
          {canProxy && (
            <DropdownMenuItem className="viewer-proxy-menu" onSelect={() => onForm('proxy', phone)}>
              <ProxyIcon />
              Прокси
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  )
  return (
    <Modal
      player
      title={phone.title || phone.name}
      head={extra}
      onClose={onClose}
      style={{ '--device-ratio': width / height }}
    >
      <div className="viewer-body" id="streamDialog">
        <div className="stage">
          {mode === 'still' || fallback ? (
            <Snapshot key={phone.name} phone={phone} send={canControl ? send : null} wake={wake} />
          ) : (
            <Video
              key={id}
              id={id}
              phone={phone}
              mode={mode}
              audio={audio}
              send={send}
              onInfo={setInfo}
              onFail={setFailed}
            />
          )}
        </div>
        <section className="viewer-tools" aria-label="Управление телефоном">
          {tools && (
            <Segment
              className="viewer-tabs"
              items={[
                ['main', 'Экран'],
                ['tools', 'Инструменты'],
              ]}
              value={section}
              label="Инструменты телефона"
              onChange={setSection}
            />
          )}
          {showTools ? (
            <div className="viewer-extra" key={phone.name}>
              {tools}
            </div>
          ) : (
            <>
              <dl className="viewer-meta">
                <div>
                  <dt>Система</dt>
                  <dd>Android {phone.android}</dd>
                </div>
                <div>
                  <dt>Экран</dt>
                  <dd>
                    {width} × {height}
                  </dd>
                </div>
                <div>
                  <dt>Прокси</dt>
                  <dd>
                    {canProxy ? (
                      <button
                        title={phone.proxy || 'Настроить прокси'}
                        aria-label={'Прокси · ' + (phone.title || phone.name)}
                        onClick={() => onForm('proxy', phone)}
                      >
                        <ProxyIcon />
                        <span className="truncate">{phone.proxy || 'Без прокси'}</span>
                      </button>
                    ) : (
                      <span className="truncate">{phone.proxy || 'Без прокси'}</span>
                    )}
                  </dd>
                </div>
              </dl>
              {!canControl ? (
                <p className="helper">Только просмотр · снимки без звука</p>
              ) : (
                <>
                  <div className="viewer-divider" />
                  <div className="viewer-keys">
                    {keys.map(([id, label, Icon]) => (
                      <button
                        key={id}
                        className="key"
                        aria-label={label}
                        title={label}
                        onClick={() => send({ action: 'key', key: id })}
                      >
                        <Icon />
                      </button>
                    ))}
                  </div>
                  <div className="viewer-actions">
                    {actions.map(([Icon, label, run]) => (
                      <Button key={label} icon={Icon} onClick={run} aria-label={label} title={label}>
                        <span>{label}</span>
                      </Button>
                    ))}
                  </div>
                  <div className="viewer-divider" />
                  <div className="viewer-quality">
                    <span>Режим экрана</span>
                    <Segment
                      items={streamModes}
                      value={mode}
                      label="Режим экрана"
                      onChange={(v) => {
                        setMode(v)
                        setFailed('')
                        setError('')
                      }}
                    />
                    {fallback ? (
                      <button
                        type="button"
                        className="viewer-fallback"
                        onClick={retry}
                        title="Временно включены снимки без звука. Проверьте SSH-туннель и повторите подключение к видео."
                      >
                        <RefreshCw /> Снимки · вернуть видео
                      </button>
                    ) : (
                      <p className="helper" title={mode === 'still' ? 'Снимки по ADB без звука' : info}>
                        {mode === 'still'
                          ? 'Снимки · до 10 кадр/с'
                          : mode === 'fast'
                            ? 'H.264 · 30 кадр/с'
                            : info || 'Автовыбор кодека'}
                      </p>
                    )}
                    {phone.touch?.wanted && (
                      <p className="helper" title="Касания идут через виртуальный аппаратный тачскрин">
                        Ввод · vtouch
                      </p>
                    )}
                  </div>
                </>
              )}
              {error && (
                <div className="alert" role="alert">
                  {error}
                </div>
              )}
              {onPower && (
                <Button
                  className="viewer-power"
                  icon={Power}
                  aria-label="Выключить телефон"
                  title="Выключить телефон"
                  onClick={onPower}
                >
                  <span>Выключить телефон</span>
                </Button>
              )}
            </>
          )}
        </section>
      </div>
    </Modal>
  )
}
