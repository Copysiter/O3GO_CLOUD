import { useEffect, useRef, useState } from 'react'
import {
  Accessibility,
  Activity,
  Archive,
  ArrowLeft,
  ChevronRight,
  CircleStop,
  Download,
  FolderOpen,
  Layers,
  Lock,
  LoaderCircle,
  MousePointerClick,
  Network,
  Package,
  Puzzle,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  SquareStack,
  Trash2,
  Upload,
  Video,
  Wrench,
} from 'lucide-react'
import { api, command, notifyError } from './api'
import { Choice, Field, IconButton, Modal, Toggle } from './controls'
import { Button } from './ui/button'

const time = (seconds) => new Date(seconds * 1000).toLocaleString('ru-RU')
const size = (n) =>
  n < 1024 ? n + ' Б' : n < 1048576 ? Math.ceil(n / 1024) + ' КБ' : (n / 1048576).toFixed(1) + ' МБ'

function Rows({ data, children, empty = 'Список пуст' }) {
  const [limit, setLimit] = useState(30)
  return data.length ? (
    <>
      {data.slice(0, limit).map((item, i) => (
        <div className="tool-item" key={i}>
          {children(item)}
        </div>
      ))}
      {limit < data.length && (
        <Button onClick={() => setLimit(limit + 30)}>Показать ещё · {data.length - limit}</Button>
      )}
    </>
  ) : (
    <p className="tool-hint">{empty}</p>
  )
}

function UploadFile({ module, onFile }) {
  const input = useRef(null)
  return (
    <>
      <input
        type="file"
        hidden
        ref={input}
        accept={module ? '.zip' : undefined}
        onChange={(e) => {
          const file = e.target.files[0]
          e.target.value = ''
          if (file) onFile(file)
        }}
      />
      <Button
        icon={Upload}
        title={module ? 'Установить доверенный модуль из ZIP' : 'Скопировать файл в папку Download телефона'}
        onClick={() => input.current.click()}
      >
        {module ? 'Выбрать ZIP' : 'Отправить файл'}
      </Button>
    </>
  )
}

function Conditions({ data, phone, can, execute }) {
  const [values, setValues] = useState(phone.conditions || {})
  const [event, setEvent] = useState(Object.keys(data.events)[0])
  return (
    <>
      {can('settings') && (
        <>
          {data.choices.map(({ id, title, options }) => (
            <Choice
              key={id}
              name={id}
              label={title}
              value={values[id] || 'default'}
              options={options.map((o) => [o.id || 'default', o.title])}
              onChange={(v) => setValues({ ...values, [id]: v === 'default' ? '' : v })}
            />
          ))}
          <div className="row">
            <Button
              variant="primary"
              onClick={() => execute('conditions', { set: values }, 'Условия применены')}
            >
              Применить
            </Button>
            <Button onClick={() => execute('conditions', { set: {} }, 'Условия сброшены')}>Сбросить</Button>
          </div>
        </>
      )}
      {can('control') && (
        <>
          <Choice
            label="Событие для текущего приложения"
            value={event}
            options={Object.entries(data.events)}
            onChange={setEvent}
          />
          <Button onClick={() => execute('event', { event }, 'Событие выполнено')}>Вызвать событие</Button>
        </>
      )}
    </>
  )
}

function Diagnostics({ data, base, name }) {
  const { numbers: n, failures } = data
  return (
    <>
      <h4>Приложение на экране</h4>
      {n ? (
        <div className="tool-item">
          <strong>{n.app}</strong>
          <span>Версия {n.version || '—'}</span>
          <span>Память · {n.memory == null ? '—' : size(n.memory * 1024)}</span>
          <span>
            Кадры · {n.frames ?? '—'}, медленные · {n.slow ?? '—'}
          </span>
        </div>
      ) : (
        <p className="tool-hint">{data.error}</p>
      )}
      <a
        className="btn normal"
        href={'/api/' + base + 'logcat'}
        download={name + '-logcat.txt'}
        title="Скачать системный журнал Android"
      >
        <Download />
        Скачать logcat
      </a>
      <h4>Сбои и зависания · {failures.length}</h4>
      <Rows data={failures} empty="Сбоев после запуска не найдено">
        {(f) => (
          <>
            <strong>{f.app}</strong>
            <span>
              {time(f.time)} · {f.kind === 'crash' ? 'Сбой' : 'Зависание'}
              {!f.own && ' · системное'}
            </span>
            <span>{f.reason}</span>
          </>
        )}
      </Rows>
    </>
  )
}

async function loadSection(id, base, signal) {
  const get = (item) => api(base + item, undefined, signal)
  if (id === 'conditions') return api('conditions', undefined, signal)
  if (id === 'diagnostics') {
    // The launcher or a temporarily blank screen may have no foreground package.
    const [stats, failures] = await Promise.all([
      get('numbers')
        .then((numbers) => ({ numbers }))
        .catch((e) => ({ error: notifyError(e) })),
      get('failures'),
    ])
    return { ...stats, failures }
  }
  if (id === 'tap_text') return {}
  return get(id)
}

export function Tools({ phone, me, refresh, notify, form }) {
  const [section, setSection] = useState(''),
    [data, setData] = useState(null)
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false)
  const [confirmation, setConfirmation] = useState(null),
    [text, setText] = useState('')
  const [version, setVersion] = useState(0)
  const root = useRef(null)
  const name = phone.name
  const base = 'phones/' + encodeURIComponent(name) + '/'
  const can = (perm) => me.perms.includes(perm)
  const entries = [
    [
      'tap_text',
      'Нажать по тексту',
      MousePointerClick,
      can('control'),
      'Найти подпись на экране Android и нажать её',
    ],
    ['record', 'Запись экрана', Video, can('control'), 'Записать видео и скачать MP4'],
    ['files', 'Файлы', FolderOpen, can('files'), 'Передать файлы между компьютером и телефоном'],
    ['installed', 'Приложения', Package, can('apps'), 'Установленные пакеты и очистка их данных'],
    [
      'conditions',
      'Условия и события',
      SlidersHorizontal,
      can('settings') || can('control'),
      'Проверить приложение в разных условиях',
    ],
    ['diagnostics', 'Диагностика', Activity, can('view'), 'Память, кадры, сбои и журнал Android'],
    ['log', 'Соединения', Network, can('settings'), 'Метаданные сетевых соединений приложений'],
    ['masking', 'Модель и подмена', ShieldCheck, can('view'), 'Профиль устройства и файлы /proc'],
    ['certs', 'Сертификаты', Lock, me.role === 'admin' && phone.root && can('settings'),
      'Доверие установленным сертификатам для всех приложений телефона'],
    ['touch', 'Касания', MousePointerClick, can('settings') || can('control'),
      'Виртуальный аппаратный тачскрин: касания не выглядят как впрыснутые'],
    [
      'accessibility',
      'Спецвозможности',
      Accessibility,
      can('settings'),
      'Управлять установленными службами Android',
    ],
    [
      'modules',
      'Модули Magisk',
      Puzzle,
      me.role === 'admin' && phone.root,
      'Установить модуль или изменить его состояние',
    ],
  ].filter(([, , , allowed]) => allowed)
  const shortcuts = [
    ['meta', 'Карточка телефона', Wrench, 'settings'],
    ['install', 'Установка из библиотеки', Layers, 'apps'],
    ['template', 'Сохранить шаблон', SquareStack, 'settings'],
    ['archive', 'Архивировать', Archive, 'archive'],
  ].filter(([, , , right]) => can(right))
  const current = entries.find(([id]) => id === section)
  const label = current?.[1]
  function open(id) {
    setSection(id)
    setData(null)
    setError('')
    setText('')
    setConfirmation(null)
    root.current.parentElement.scrollTop = 0
  }
  function reload() {
    setData(null)
    setError('')
    setVersion((v) => v + 1)
  }
  useEffect(() => {
    if (!label) return
    if (section === 'masking') {
      setData({ device: phone.device, spoof: phone.spoof })
      return
    }
    if (section === 'certs') {
      setData({ on: !!phone.certs_on })
      return
    }
    if (section === 'touch') {
      setData(phone.touch || { wanted: false, state: 'выключено' })
      return
    }
    const controller = new AbortController()
    loadSection(section, base, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setData(result)
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(notifyError(e))
      })
    return () => controller.abort()
  }, [section, base, version, label, phone.touch, phone.device, phone.spoof, phone.certs_on])
  async function run(work, success) {
    if (busy) return
    setBusy(true)
    setConfirmation(null)
    setError('')
    try {
      await work()
      notify(success)
      await refresh()
      reload()
    } catch (e) {
      setError(notifyError(e))
      notify(notifyError(e), true)
    } finally {
      setBusy(false)
    }
  }
  const execute = (action, body, success) => run(() => command(name, action, body), success)
  const confirm = (title, details, button, action) => setConfirmation({ title, details, button, action })
  function upload(file) {
    const module = section === 'modules'
    if (file.size > (module ? 100 * 1024 ** 2 : 1024 ** 3) || !file.size) {
      setError(module ? 'Выберите ZIP до 100 МБ' : 'Выберите непустой файл до 1 ГБ')
      return
    }
    const send = () =>
      run(
        () => api(base + (module ? 'module' : 'file?name=' + encodeURIComponent(file.name)), file),
        module ? 'Модуль установлен. Перезапустите телефон.' : 'Файл загружен в Download'
      )
    if (module)
      confirm(
        'Установить модуль?',
        file.name + ' получит права root. Продолжайте только для доверенного ZIP.',
        'Установить',
        send
      )
    else if (data.some((item) => item.path === 'Download/' + file.name))
      confirm(
        'Заменить файл?',
        file.name + ' уже есть в Download. Старое содержимое будет потеряно.',
        'Заменить',
        send
      )
    else send()
  }
  return (
    <div className="phone-tools" ref={root}>
      {!current ? (
        <>
          {entries.map(([id, title, Icon, , hint]) => (
            <button type="button" className="tool-link" key={id} title={hint} onClick={() => open(id)}>
              <Icon />
              <span>{title}</span>
              <ChevronRight />
            </button>
          ))}
          {!!shortcuts.length && <h4>Управление</h4>}
          {shortcuts.map(([id, title, Icon]) => (
            <button
              type="button"
              className="tool-link"
              key={id}
              title={title}
              onClick={() => form(id, phone)}
            >
              <Icon />
              <span>{title}</span>
              <ChevronRight />
            </button>
          ))}
        </>
      ) : (
        <>
          <div className="tool-head">
            <IconButton
              label="К списку инструментов"
              icon={ArrowLeft}
              disabled={busy}
              onClick={() => open('')}
            />
            <strong>{label}</strong>
            {busy ? (
              <LoaderCircle className="animate-spin" />
            ) : (
              section !== 'tap_text' && (
                <IconButton label="Обновить данные" icon={RefreshCw} onClick={reload} />
              )
            )}
          </div>
          {error && (
            <div role="alert" className="alert">
              {error}
            </div>
          )}
          {!data && !error && (
            <p className="tool-hint" role="status">
              Загрузка…
            </p>
          )}
          {data && (
            <fieldset className="tool-fields" disabled={busy}>
              {section === 'conditions' && <Conditions {...{ data, phone, can, execute }} />}
              {section === 'diagnostics' && <Diagnostics {...{ data, base, name }} />}
              {section === 'tap_text' && (
                <form
                  className="tool-fields"
                  onSubmit={(e) => {
                    e.preventDefault()
                    if (text.trim()) execute('tap_text', { text: text.trim() }, 'Нажатие выполнено')
                  }}
                >
                  <Field label="Текст на экране" id="tap-text">
                    <input
                      id="tap-text"
                      className="control"
                      required
                      autoComplete="off"
                      value={text}
                      onChange={(e) => setText(e.target.value)}
                    />
                  </Field>
                  <p className="tool-hint">Поиск по тексту в интерфейсе Android занимает до пяти секунд.</p>
                  <Button type="submit" variant="primary" icon={MousePointerClick} disabled={!text.trim()}>
                    Найти и нажать
                  </Button>
                </form>
              )}
              {section === 'record' && (
                <>
                  <p className="tool-hint">
                    {data.on
                      ? 'Идёт запись. Android остановит её через три минуты после старта.'
                      : 'До трёх минут без звука. Новая запись заменит предыдущую.'}
                  </p>
                  {data.on ? (
                    <Button
                      icon={CircleStop}
                      variant="remove"
                      onClick={() => execute('record', { on: false }, 'Запись завершена')}
                    >
                      Остановить запись
                    </Button>
                  ) : (
                    <Button
                      icon={Video}
                      variant="primary"
                      onClick={() =>
                        confirm(
                          'Начать запись?',
                          'Предыдущая запись на телефоне будет заменена.',
                          'Начать',
                          () => execute('record', { on: true }, 'Запись началась')
                        )
                      }
                    >
                      Начать запись
                    </Button>
                  )}
                  {!data.on && data.available && (
                    <a
                      className="btn normal"
                      href={'/api/' + base + 'video'}
                      download={name + '.mp4'}
                      title="Скачать последнюю запись с этого телефона"
                    >
                      <Download />
                      Скачать MP4
                    </a>
                  )}
                </>
              )}
              {section === 'files' && (
                <>
                  <UploadFile onFile={upload} />
                  <p className="tool-hint">
                    Загрузка в Download, до 1 ГБ. Доступны файлы из общих папок Android.
                  </p>
                  <Rows data={data} empty="Нет доступных файлов">
                    {(file) => (
                      <a
                        href={'/api/' + base + 'file?path=' + encodeURIComponent(file.path)}
                        download={file.path.split('/').pop()}
                        title={'Скачать ' + file.path}
                      >
                        <strong>
                          <Download />
                          {file.path}
                        </strong>
                        <span>
                          {size(file.size)} · {time(file.time)}
                        </span>
                      </a>
                    )}
                  </Rows>
                </>
              )}
              {section === 'installed' && (
                <>
                  <Button icon={Layers} onClick={() => form('install', phone)}>
                    Установить из библиотеки
                  </Button>
                  <Rows data={data} empty="Нет пользовательских приложений">
                    {(app) => (
                      <>
                        <strong>{app.package}</strong>
                        <Button
                          icon={Trash2}
                          onClick={() =>
                            confirm(
                              'Очистить данные?',
                              app.package +
                                ' останется на телефоне. Данные, настройки и сеансы входа будут удалены безвозвратно.',
                              'Очистить',
                              () => execute('clear', { package: app.package }, 'Данные приложения очищены')
                            )
                          }
                        >
                          Очистить данные
                        </Button>
                      </>
                    )}
                  </Rows>
                </>
              )}
              {section === 'accessibility' && (
                <Rows data={data} empty="Нет установленных служб">
                  {(service) => (
                    <>
                      <strong>{service.component}</strong>
                      <Toggle
                        label={service.on ? 'Включена' : 'Выключена'}
                        checked={service.on}
                        onChange={(on) =>
                          confirm(
                            on ? 'Включить службу?' : 'Отключить службу?',
                            service.component +
                              (on
                                ? ' сможет читать содержимое экрана и выполнять действия от вашего имени. Включайте только доверенные службы.'
                                : ' потеряет доступ к экрану и управлению.'),
                            on ? 'Включить' : 'Отключить',
                            () =>
                              execute(
                                'accessibility',
                                { component: service.component, package: service.package, on },
                                'Состояние службы изменено'
                              )
                          )
                        }
                      />
                    </>
                  )}
                </Rows>
              )}
              {section === 'log' && (
                <>
                  {can('settings') && (
                    <Choice
                      label="Режим журнала"
                      value={phone.log_mode?.mode || 'off'}
                      options={[
                        ['off', 'Выключен'],
                        ['proc', 'Лёгкий · /proc/net (без VPN)'],
                        ['pcap', 'Глубокий · PCAPdroid (VPN)'],
                        ['host', 'Хостовый захват · без VPN (опытный)'],
                      ]}
                      onChange={(modeChoice) => {
                        const change = () => execute('log', { mode: modeChoice }, 'Режим журнала изменён')
                        if (modeChoice === 'pcap')
                          confirm(
                            'Включить глубокий журнал?',
                            'Android покажет активный VPN, и одновременно можно будет включить только один VPN.',
                            'Включить',
                            change
                          )
                        else change()
                      }}
                    />
                  )}
                  <p className="tool-hint">
                    {phone.log_mode?.title || 'Выключен'} · {phone.log || 'выключен'}.
                    {(phone.log_mode?.mode || 'off') === 'proc' &&
                      ' Снимки открытых сокетов раз в 30 секунд. Короткие соединения могут не попасть.'}
                    {(phone.log_mode?.mode || 'off') === 'pcap' &&
                      ' PCAPdroid пишет до 100 МБ на телефон; в ZIP будут .pcap и connections.json.'}
                    {(phone.log_mode?.mode || 'off') === 'host' &&
                      ' Пакеты снимаются на сервере, в ZIP будет raw .pcap. Приложение определяется по сокетам, короткие потоки могут быть без имени.'}
                  </p>
                  {!!data.length && (
                    <a
                      className="btn normal"
                      href={'/api/' + base + 'log.zip'}
                      download={name + '-connections.zip'}
                    >
                      <Download />
                      {['pcap', 'host'].includes(phone.log_mode?.mode) ? 'Скачать ZIP с PCAP' : 'Скачать ZIP'}
                    </a>
                  )}
                  <Rows data={data} empty="Нет записей">
                    {(entry) => (
                      <>
                        <strong>{entry.app}</strong>
                        <span>
                          {entry.protocol.toUpperCase()} · {entry.host} · порт {entry.port}
                        </span>
                        <span>{time(entry.time)}</span>
                      </>
                    )}
                  </Rows>
                </>
              )}
              {section === 'masking' && (
                <>
                  <h4>Модель для приложений</h4>
                  {data.device ? (
                    <div className="tool-item">
                      <strong>{data.device.title}</strong>
                      <span>{data.device.model} · {data.device.manufacturer}</span>
                      <span className="break-all">{data.device.fingerprint}</span>
                    </div>
                  ) : (
                    <p className="tool-hint">
                      Профиль не закреплён: приложения видят стандартный redroid. Смена экрана модель не меняет.
                    </p>
                  )}
                  <h4>/proc</h4>
                  <p className="tool-hint">
                    {data.spoof?.state || 'не применялась'}
                    {data.spoof?.error ? ' · ' + data.spoof.error : ''}. Это файлы, которые читают приложения;
                    sysinfo, uname, ABI и TEE остаются реальными и не скрываются.
                  </p>
                  {data.device && can('settings') && (
                    <Button
                      icon={RefreshCw}
                      onClick={() => execute('spoof', {}, 'Проверка /proc выполнена')}
                    >
                      Применить /proc снова
                    </Button>
                  )}
                </>
              )}
              {section === 'certs' && (
                <>
                  <Toggle
                    label="Доверять установленным сертификатам"
                    checked={!!phone.certs_on}
                    disabled={busy}
                    onChange={(on) =>
                      confirm(
                        on ? 'Доверять сертификатам?' : 'Отключить доверие?',
                        on
                          ? 'Все приложения телефона, которые используют системное хранилище, начнут доверять добавленным пользователем сертификатам. Это не действует на приложения с собственным certificate pinning. Не включайте на телефонах с рабочими аккаунтами.'
                          : 'Телефон перезапустит интерфейс. Установленный сертификат пользователя останется, но приложения перестанут доверять ему как системному.',
                        on ? 'Включить' : 'Отключить',
                        () =>
                          execute(
                            'certs',
                            { on },
                            on ? 'Доверие сертификатам включено' : 'Доверие сертификатам отключено'
                          )
                      )
                    }
                  />
                  <p className="tool-hint">
                    Модуль AlwaysTrustUserCerts включает доверие к установленным сертификатам для
                    всего телефона. Сертификат добавляется в настройках Android. После изменения
                    телефон перезапускает интерфейс.
                  </p>
                </>
              )}
              {section === 'touch' && (
                <>
                  <Toggle
                    label="Настоящие касания (vtouch)"
                    checked={!!phone.touch?.wanted}
                    disabled={!can('settings') || busy}
                    onChange={(on) =>
                      execute(
                        'touch',
                        { on },
                        on ? 'Касания переключаются на vtouch' : 'Касания возвращены в обычный режим'
                      )
                    }
                  />
                  <p className="tool-hint">
                    {phone.touch?.state || 'выключено'}
                    {phone.touch?.error ? ' · ' + phone.touch.error : ''}. После включения телефон один раз
                    перезапустит интерфейс Android. Касания API, проверок и браузера пойдут через
                    виртуальный аппаратный тачскрин, а не через input/scrcpy.
                  </p>
                </>
              )}
              {section === 'modules' && (
                <>
                  <UploadFile module onFile={upload} />
                  <p className="tool-hint">
                    Только доверенные ZIP до 100 МБ. После изменения модулей перезапустите телефон.
                  </p>
                  <Rows data={data} empty="Нет установленных модулей">
                    {(mod) => (
                      <>
                        <strong>
                          {mod.name || mod.id} {mod.version}
                        </strong>
                        <span>{mod.description}</span>
                        <span>
                          {
                            {
                              on: 'Включён',
                              off: 'Выключен',
                              remove: 'Ожидает удаления',
                              update: 'Ожидает обновления',
                            }[mod.state]
                          }
                        </span>
                        <div className="row">
                          <Button
                            onClick={() =>
                              execute(
                                'module',
                                { id: mod.id, change: mod.state === 'on' ? 'disable' : 'enable' },
                                'Состояние модуля изменено'
                              )
                            }
                          >
                            {mod.state === 'on'
                              ? 'Выключить'
                              : mod.state === 'remove'
                                ? 'Отменить удаление'
                                : 'Включить'}
                          </Button>
                          {mod.state !== 'remove' && (
                            <IconButton
                              label={'Удалить ' + mod.id}
                              icon={Trash2}
                              onClick={() =>
                                confirm(
                                  'Удалить модуль?',
                                  mod.id + ' будет удалён при перезапуске телефона.',
                                  'Удалить',
                                  () =>
                                    execute(
                                      'module',
                                      { id: mod.id, change: 'remove' },
                                      'Модуль отмечен для удаления'
                                    )
                                )
                              }
                            />
                          )}
                        </div>
                      </>
                    )}
                  </Rows>
                </>
              )}
            </fieldset>
          )}
          {confirmation && (
            <Modal title={confirmation.title} onClose={() => setConfirmation(null)}>
              <p className="note break-words">{confirmation.details}</p>
              <div className="form-end">
                <Button onClick={() => setConfirmation(null)}>Отмена</Button>
                <Button variant="remove" onClick={confirmation.action}>
                  {confirmation.button}
                </Button>
              </div>
            </Modal>
          )}
        </>
      )}
    </div>
  )
}
