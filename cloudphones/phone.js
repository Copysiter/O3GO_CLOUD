// Served on the existing ws-scrcpy-web origin. No arbitrary WS target or parent.
(() => {
  const panel = location.port === '28000' ? 'http://127.0.0.1:28200' : 'http://127.0.0.1:8200'
  const params = new URLSearchParams(location.search)
  const device = params.get('device')
  const status = document.getElementById('status')
  let handle, ended = false
  function report(state, message, codec, resolution) {
    if (ended) return
    status.hidden = !message
    status.textContent = message || ''
    if (parent !== window) parent.postMessage({type:'cp-stream', state, device, codec, resolution}, panel)
  }
  if (!/^127\.0\.0\.1:(56(0[1-9]|[1-9]\d)|5700)$/.test(device)) {
    report('error', 'Неверный адрес телефона')
    return
  }
  try {
    handle = window.WsScrcpy.startStream(document.body, device, {
      deviceKind:'phone', audio:params.get('audio') === 'true', keyboard:true,
      ...(params.get('codec') === 'h264' ? {
        codec:'h264', maxFps:30, bitrate:2000000, fitToScreen:false, maxSize:832, iFrameInterval:1
      } : {}),
      onConnect:info => report('connected', '', info.codec, info.resolution),
      onDisconnect:() => report('error', 'Поток прерван'),
      onError:() => report('error', 'Не удалось открыть поток')
    })
  } catch {
    report('error','Ошибка видеоплеера')
  }
  addEventListener('pagehide', () => { ended = true; handle?.stop() }, {once:true})
})()
