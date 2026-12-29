export async function api(path, body, signal) {
  const request =
    body === undefined
      ? {}
      : {
          method: 'POST',
          headers: {
            'X-Panel': '1',
            'Content-Type': body instanceof File ? 'application/octet-stream' : 'application/json',
          },
          body: body instanceof File ? body : JSON.stringify(body),
        }
  let response
  try {
    response = await fetch('/api/' + path, { ...request, signal, cache: 'no-store' })
  } catch (error) {
    if (signal?.aborted) throw error
    throw new Error(`Нет связи с панелью. Проверьте порт ${location.port}.`)
  }
  if (response.status === 401 && path !== 'me') window.dispatchEvent(new Event('cp:auth'))
  const value = await response.json().catch(() => null)
  if (!response.ok || !value) throw new Error(value?.error || 'Сервер не ответил на запрос')
  return value
}
export const command = (name, action, fields = {}, signal) =>
  api('phones/' + encodeURIComponent(name), { action, ...fields }, signal)
export const sendFile = (name, file) => api('phones/' + encodeURIComponent(name) + '/apk', file)
export const notifyError = (e) => e.message || 'Ошибка запроса'
export const pref = (key, fallback) => {
  try {
    return localStorage.getItem('cp.' + key) ?? fallback
  } catch {
    return fallback
  }
}
export function remember(key, value) {
  try {
    localStorage.setItem('cp.' + key, String(value))
  } catch {}
}
export const stateName = {
  running: 'В сети',
  exited: 'Выключен',
  created: 'Создан',
  restarting: 'Перезапуск',
  paused: 'Пауза',
  dead: 'Остановлен',
}
export function stateText(p) {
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
export const streamModes = [
  ['fast', 'Быстрее'],
  ['auto', 'Авто'],
  ['still', 'Снимок'],
]
// HTTPS serves the panel and player on the same origin. SSH uses two ports.
export const streamOrigin =
  location.protocol === 'https:'
    ? location.origin
    : location.port === '28200'
      ? 'http://127.0.0.1:28000'
      : 'http://127.0.0.1:8000'
export function streamURL(phone, mode, audio) {
  const url = new URL('/phone.html', streamOrigin)
  const params = { device: '127.0.0.1:' + phone.port, deviceKind: 'phone', audio: String(audio) }
  if (mode === 'fast')
    Object.assign(params, { codec: 'h264', maxFps: '30', bitrate: '2000000', maxSize: '832' })
  url.search = new URLSearchParams(params)
  return url.href
}
