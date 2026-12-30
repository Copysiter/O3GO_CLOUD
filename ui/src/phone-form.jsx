import { useState } from 'react'
import { Eye, EyeOff, Globe, Palette, Repeat2 } from 'lucide-react'
import { Choice, Field, IconButton, Message, Modal, Toggle } from './controls'
import { Editor, Input, useData } from './resources'
import { Results } from './operations'
import { types } from './proxy'
import { Button } from './ui/button'
import { api, command } from './api'

const PLACES = {
  JP: ['Asia/Tokyo', 'ja-JP'],
  MX: ['America/Mexico_City', 'es-MX'],
  NL: ['Europe/Amsterdam', 'nl-NL'],
  DE: ['Europe/Berlin', 'de-DE'],
  US: ['America/New_York', 'en-US'],
  GB: ['Europe/London', 'en-GB'],
  FR: ['Europe/Paris', 'fr-FR'],
  ES: ['Europe/Madrid', 'es-ES'],
  IT: ['Europe/Rome', 'it-IT'],
  PL: ['Europe/Warsaw', 'pl-PL'],
  RU: ['Europe/Moscow', 'ru-RU'],
  KZ: ['Asia/Almaty', 'ru-KZ'],
  UA: ['Europe/Kyiv', 'uk-UA'],
  BY: ['Europe/Minsk', 'ru-BY'],
  TR: ['Europe/Istanbul', 'tr-TR'],
  BR: ['America/Sao_Paulo', 'pt-BR'],
  CA: ['America/Toronto', 'en-CA'],
  CZ: ['Europe/Prague', 'cs-CZ'],
  AT: ['Europe/Vienna', 'de-AT'],
  SE: ['Europe/Stockholm', 'sv-SE'],
  FI: ['Europe/Helsinki', 'fi-FI'],
  AE: ['Asia/Dubai', 'ar-AE'],
  IN: ['Asia/Kolkata', 'en-IN'],
}

function Background({ value, onChange, palette, count, creating }) {
  const [last, setLast] = useState(creating ? 'auto' : palette.next)
  const auto = value === 'auto'
  const selected = auto ? palette?.next : value
  const color = palette?.colors.find((p) => p.id === selected)
  return (
    <div className="grid gap-2">
      <Toggle
        icon={Palette}
        label="Однотонный фон"
        checked={!!value}
        onChange={(on) => {
          if (value) setLast(value)
          onChange(on ? last : null)
        }}
      />
      {value && palette && (
        <>
          <div className="flex items-center justify-between gap-2">
            {creating && (
              <button
                type="button"
                className="home-auto"
                aria-pressed={auto}
                onClick={() => onChange('auto')}
              >
                <Repeat2 size={15} /> По очереди
              </button>
            )}
            <span className="text-right text-xs text-sub" aria-live="polite">
              {auto && count > 1 && 'Первый фон — «'}
              {color?.title ?? value}
              {auto && count > 1 && '»'}
            </span>
          </div>
          <div className="home-colors" role="group" aria-label="Цвет рабочего стола">
            {palette.colors.map(({ id, title, hex }) => (
              <button
                type="button"
                key={id}
                title={title}
                aria-label={title}
                aria-pressed={selected === id}
                onClick={() => onChange(id)}
              >
                <span style={{ backgroundColor: hex }} />
              </button>
            ))}
          </div>
          <p className="helper">
            {count > 1 && (auto ? 'У каждого телефона свой фон.' : 'Один фон для всей группы.')}
            {count === 1 &&
              (auto ? 'Каждый новый телефон получит следующий цвет.' : 'Цвет закреплён за телефоном.')}
          </p>
        </>
      )}
    </div>
  )
}

const languages = [...new Set([...Object.values(PLACES).map((x) => x[1]), 'kk-KZ'])]
const zones = [
  ...new Set(['UTC', ...(Intl.supportedValuesOf?.('timeZone') || Object.values(PLACES).map((x) => x[0]))]),
]
const timers = [
  [0, 'Никогда'],
  [15, 'Через 15 минут'],
  [30, 'Через 30 минут'],
  [60, 'Через 1 час'],
  [180, 'Через 3 часа'],
  [720, 'Через 12 часов'],
]

export default function PhoneForm(props) {
  const { spec, can, onClose } = props
  const creating = spec.kind === 'create'
  const [server, serverError] = useData('server')
  const [screens, screenError] = useData('screens')
  const [templates, templateError] = useData(creating ? 'templates' : null)
  const [pool, proxyError] = useData(can('proxy') ? 'pool' : null)
  const title = creating ? 'Новый телефон' : 'Настройки телефона'
  const error =
    serverError ||
    screenError ||
    templateError ||
    proxyError ||
    (creating && server && !server.versions?.length && 'Нет доступных образов Android')
  if (error || !server || !screens || (creating && !templates) || (can('proxy') && !pool))
    return (
      <Modal wide title={title} onClose={onClose}>
        <Message error={!!error}>{error || 'Загружаем настройки…'}</Message>
        <div className="form-end">
          <Button onClick={onClose}>Отмена</Button>
        </div>
      </Modal>
    )
  return (
    <PhoneEditor
      {...props}
      title={title}
      creating={creating}
      server={server}
      screens={screens}
      templates={templates || []}
      pool={pool || []}
    />
  )
}

function PhoneEditor({
  spec,
  phones,
  group,
  me,
  can,
  onClose,
  refresh,
  navigate,
  notify,
  title,
  creating,
  server,
  screens,
  templates,
  pool,
}) {
  const phone = spec.phone
  const initialRoute = phone?.proxy ? 'current' : 'direct'
  const [route, setRoute] = useState(initialRoute)
  const [type, setType] = useState('socks5')
  const [show, reveal] = useState(false)
  const [count, setCount] = useState(1)
  const [name, setName] = useState(phone?.title || phone?.name || '')
  const [start, setStart] = useState(true)
  const [results, setResults] = useState([])
  const [finished, finish] = useState(false)
  const [template, pick] = useState(spec.pick || 'none')
  const preset = templates.find((x) => x.id === template)
  const free = pool.filter((x) => !x.phones.length)
  const selected =
    route === 'current' ? pool.find((x) => x.phones.includes(phone.name)) : pool.find((x) => x.id === route)
  const country =
    (route === 'current' && phone.seen?.country) ||
    selected?.seen?.country ||
    selected?.region ||
    selected?.country
  const place = PLACES[country?.toUpperCase()]
  const canGoogle = (v) => server.google?.includes(v)
  const canRoot = (v) => me.role === 'admin' && server.root?.includes(v)
  const profiles = server.device_profiles || []
  function values(base) {
    const android = String(base?.android || (server.versions.includes('14') ? '14' : server.versions[0]))
    const screen = base?.screen?.id || base?.screen || 'basic'
    return {
      android,
      google: !!canGoogle(android) && (base?.google ?? true),
      root: !!canRoot(android) && !!base?.root,
      screen,
      device_profile:
        base?.device?.id ||
        profiles.find((p) => p.android === android && p.default_for?.includes(screen))?.id ||
        '',
      log_mode: base?.log_mode?.mode || 'off',
      certs: !!base?.certs,
      touch: false,
      idle: base?.idle || 0,
      group: base?.group ?? group ?? '',
      locale: base?.locale || '',
      timezone: base?.timezone || '',
      by_proxy: !!base?.by_proxy,
      geo: !!base?.geo,
      tags: (base?.tags || []).join(', '),
      background: base?.background !== undefined ? base.background : creating ? 'auto' : null,
    }
  }
  const [data, setData] = useState(() => values(phone || preset))
  const change = (part) => setData((d) => ({ ...d, ...part }))
  const bind = (key) => ({ name: key, value: data[key], onChange: (e) => change({ [key]: e.target.value }) })
  const { android, root, google, screen, idle, background, device_profile, log_mode, certs, touch, by_proxy, geo } = data
  const availableProfiles = profiles.filter((p) => p.android === android)
  const chosenProfile = profiles.find((p) => p.id === device_profile)
  const customIdle = !timers.some(([v]) => v === idle)
  const [custom, setCustom] = useState(customIdle)
  const numbered = count > 1
  const hint = [
    numbered &&
      'Имена будут пронумерованы от «' +
        (name.trim() || 'Телефон') +
        '-1» до «' +
        (name.trim() || 'Телефон') +
        '-' +
        count +
        '».',
    preset?.apps?.length > 0 && 'Установятся приложения · ' + preset.apps.join(', '),
  ]
    .filter(Boolean)
    .join(' ')
  const unavailable = creating && !server.versions.includes(android)
  const compatibility = creating
    ? [
        unavailable
          ? 'Выберите доступную на сервере версию Android.'
          : 'Система, Google и Root задаются при создании.',
        !canGoogle(android) &&
          (+android < 13 ? 'Google доступен с Android 13.' : 'Google недоступен для этого образа.'),
        !canRoot(android) &&
          (me.role !== 'admin' ? 'Root доступен администратору.' : 'Root недоступен для этого образа.'),
        device_profile &&
          'Android будет сообщать приложениям выбранную модель и отпечаток сборки. Это не влияет на ABI и TEE.',
        device_profile &&
          chosenProfile?.default_for?.length &&
          !chosenProfile.default_for.includes(screen) &&
          'Размер экрана не совпадает с выбранной моделью — это заметный признак для приложений.',
        certs &&
          'Сертификат будет доверен всем приложениям телефона, которые используют системное хранилище. Включайте только для своих тестов.',
        touch &&
          'Касания и свайпы пойдут через виртуальный аппаратный тачскрин. При включении телефон один раз перезапустит интерфейс.',
        root &&
          'Устанавливайте только проверенные модули. Они могут получить доступ к серверу и другим телефонам.',
      ]
        .filter(Boolean)
        .join(' ')
    : phone.wanted || phone.state === 'running'
      ? 'После изменения профиля экрана или языка телефон перезапустится с сохранением данных.'
      : 'Профиль экрана и язык применятся при следующем запуске.'

  async function save(form) {
    const base = name.trim()
    const titles = Array.from({ length: count }, (_, i) => (numbered ? base + '-' + (i + 1) : base))
    if (!base || titles.some((n) => n.length > 24 || /[\\/<>\x00-\x1f]/.test(n)))
      throw Error('Введите название до 24 символов с учётом номера, без служебных знаков.')
    const taken = titles.find((n) =>
      phones.some(
        (p) => p.name !== phone?.name && [p.name, p.title].some((t) => t?.toLowerCase() === n.toLowerCase())
      )
    )
    if (taken) throw Error('Имя «' + taken + '» уже занято.')
    if (template !== 'none' && !preset) throw Error('Выберите доступный шаблон.')
    if (route === 'free' && free.length < count)
      throw Error(
        'Свободных прокси — ' + free.length + '. Добавьте адреса или уменьшите количество телефонов.'
      )
    if (route === 'manual' && !form.address.trim()) throw Error('Укажите адрес прокси.')
    const connection =
      route === 'manual'
        ? { type, proxy: form.address.trim() }
        : route === 'direct'
          ? { proxy: '' }
          : { pool: route }
    const settings = {
      group: data.group.trim(),
      locale: data.locale.trim(),
      timezone: data.timezone.trim(),
      by_proxy,
      geo,
      tags: [
        ...new Set(
          data.tags
            .split(',')
            .map((t) => t.trim())
            .filter(Boolean)
        ),
      ],
      note: form.note.trim(),
      idle: custom ? Number(form.minutes) : idle,
    }
    if (!creating) {
      const result = await command(phone.name, 'meta', {
        ...settings,
        title: base,
        ...(screen !== phone.screen?.id ? { screen } : {}),
        ...(log_mode !== (phone.log_mode?.mode || 'off') ? { log_mode } : {}),
        ...(route !== initialRoute ? { connection } : {}),
        ...(background !== (phone.background ?? null) ? { background } : {}),
      })
      refresh()
      notify(result.warning ? 'Сохранено. ' + result.warning : 'Параметры сохранены', !!result.warning)
      return
    }
    const outcomes = []
    for (const [i, title] of titles.entries()) {
      try {
        const result = await api('phones', {
          ...settings,
          title,
          screen,
          android,
          google,
          root,
          device_profile: device_profile || '',
          log_mode,
          certs,
          touch,
          background,
          start,
          template: preset?.id,
          batch: numbered && i === 0 ? titles : undefined,
          ...(route === 'free' ? { pool: free[i].id, exclusive: true } : connection),
        })
        outcomes.push({
          name: title,
          detail: result.warning || (start ? 'Создан, запускается' : 'Создан, выключен'),
        })
        if (!numbered)
          notify(
            result.warning
              ? 'Телефон создан. ' + result.warning
              : start
                ? 'Телефон создан. Запускаем Android…'
                : 'Телефон создан и выключен',
            !!result.warning
          )
      } catch (err) {
        if (!i) throw err
        outcomes.push({ name: title, error: err.message })
      }
      if (numbered) setResults([...outcomes])
    }
    navigate('phones')
    refresh(true)
    if (numbered) {
      finish(true)
      return false
    }
  }
  if (finished)
    return (
      <Modal title="Результаты создания" onClose={onClose}>
        <Results items={results} />
        <div className="form-end">
          <Button onClick={onClose}>Закрыть</Button>
        </div>
      </Modal>
    )
  const nameInput = (
    <Input
      name="name"
      label="Название телефона"
      placeholder="Например, Pixel 8"
      maxLength={24}
      required
      value={name}
      onChange={(e) => setName(e.target.value)}
    />
  )
  return (
    <Editor
      wide
      title={title}
      onSave={save}
      onClose={onClose}
      submit={creating ? 'Создать' : 'Сохранить'}
      blocked={unavailable}
    >
      {creating ? (
        <>
          <div className="form-pair compact">
            {nameInput}
            <Input
              name="count"
              label="Количество"
              type="number"
              defaultValue={1}
              required
              min={1}
              max={10}
              onChange={(e) => setCount(Number(e.target.value))}
            />
          </div>
          <div className="form-pair">
            <Choice
              label="Шаблон"
              options={[['none', 'Без шаблона'], ...templates.map((t) => [t.id, t.title])]}
              value={template}
              onChange={(id) => {
                pick(id)
                const next = values(templates.find((t) => t.id === id))
                setData(next)
                setCustom(!timers.some(([v]) => v === next.idle))
              }}
            />
            <Choice
              label="Система"
              options={[
                ...(unavailable ? [[android, 'Android ' + android + ' · недоступно', true]] : []),
                ...server.versions.map((v) => [v, 'Android ' + v]),
              ]}
              value={android}
              onChange={(v) => {
                const fallback =
                  profiles.find((p) => p.android === v && p.default_for?.includes(screen))?.id || ''
                const compatible = profiles.some((p) => p.android === v && p.id === device_profile)
                change({
                  android: v,
                  google: !!canGoogle(v) && google,
                  root: !!canRoot(v) && root,
                  certs: !!canRoot(v) && root && certs,
                  device_profile: compatible ? device_profile : fallback,
                })
              }}
            />
          </div>
          {hint && <p className="helper">{hint}</p>}
        </>
      ) : (
        <>
          {nameInput}
          <p className="helper">
            Android {phone.android} · Google {phone.google ? 'вкл.' : 'выкл.'} · Root{' '}
            {phone.root ? 'вкл.' : 'выкл.'} · <span className="whitespace-nowrap">ADB {phone.port}</span>
          </p>
        </>
      )}
      <div className="form-pair">
        <Choice
          label="Профиль экрана"
          value={screen}
          onChange={(screen) => change({ screen })}
          options={screens.map((x) => [x.id, x.model + ' · ' + x.width + '×' + x.height])}
        />
        <Choice
          label="Прокси"
          disabled={!can('proxy')}
          value={route}
          onChange={(v) => {
            setRoute(v)
            reveal(false)
          }}
          options={[
            ['direct', 'Без прокси'],
            ...(phone?.proxy ? [['current', 'Текущий · ' + phone.proxy]] : []),
            ...(creating ? [['free', 'Каждому свой свободный · ' + free.length]] : []),
            ...pool.map((x) => [x.id, [x.title, x.proxy].filter(Boolean).join(' · ')]),
            ['manual', 'Указать вручную'],
          ]}
        />
      </div>
      {creating && (
        <Choice
          label="Модель для приложений"
          value={device_profile}
          onChange={(device_profile) => {
            const profile = profiles.find((p) => p.id === device_profile)
            change({
              device_profile,
              ...(profile?.default_for?.length ? { screen: profile.default_for[0] } : {}),
            })
          }}
          options={[
            ['', 'Без подмены · redroid'],
            ...availableProfiles.map((p) => [p.id, p.title + ' · Android ' + p.android]),
          ]}
        />
      )}
      {!creating && (
        <p className="helper">
          {phone.device
            ? 'Модель устройства: ' + phone.device.title + ' · ' + phone.device.model
            : 'Модель устройства не закреплена — приложения видят redroid. Смена экрана её не меняет.'}
        </p>
      )}
      <Choice
        label="Журнал соединений"
        value={log_mode}
        onChange={(log_mode) => change({ log_mode })}
        options={[
          ['off', 'Выключен'],
          ['proc', 'Лёгкий · /proc/net (без VPN)'],
          ['pcap', 'Глубокий · PCAPdroid (будет активен VPN)'],
          ['host', 'Хостовый захват · без VPN (опытный)'],
        ]}
      />
      {log_mode === 'pcap' && (
        <p className="helper">
          Android покажет активный VPN. Одновременно можно включить только один VPN.
        </p>
      )}
      {log_mode === 'host' && (
        <p className="helper">
          Пакеты снимаются на сервере. Приложение будет определено, когда удаётся сопоставить его с
          сокетом; для коротких потоков возможна пометка «не определено».
        </p>
      )}
      {route === 'manual' && (
        <div className="form-pair">
          <Choice label="Протокол" options={types} value={type} onChange={setType} />
          <Field label="Адрес прокси" id="custom-address">
            <div className="row control !pr-1">
              <input
                id="custom-address"
                name="address"
                className="min-w-0 flex-1 outline-none"
                autoComplete="new-password"
                spellCheck={false}
                required
                type={show ? 'text' : 'password'}
                placeholder="host:port:логин:пароль"
              />
              <IconButton
                label={show ? 'Скрыть адрес' : 'Показать адрес'}
                icon={show ? EyeOff : Eye}
                className="size-7"
                onClick={() => reveal(!show)}
              />
            </div>
          </Field>
        </div>
      )}
      <div className="form-pair">
        <Input
          {...bind('group')}
          label="Группа"
          list="phone-groups"
          placeholder="Без группы"
          maxLength={40}
        />
        <Choice
          label="Автовыключение"
          value={custom ? 'custom' : idle}
          options={[...timers, ['custom', 'Другое время']]}
          onChange={(v) => {
            setCustom(v === 'custom')
            if (v !== 'custom') change({ idle: Number(v) })
          }}
        />
      </div>
      {custom && (
        <Input
          key={template}
          name="minutes"
          label="Простой в минутах"
          type="number"
          min={5}
          max={1440}
          required
          defaultValue={idle || 30}
        />
      )}
      {creating && (
        <div className="form-toggles">
          <Toggle
            label="Сервисы Google"
            name="google"
            checked={google}
            disabled={!canGoogle(android)}
            onChange={(google) => change({ google })}
          />
          <Toggle
            label="Root (Magisk)"
            name="root"
            checked={root}
            disabled={!canRoot(android)}
            onChange={(root) => change({ root, certs: root && certs })}
          />
          <Toggle
            label="Доверять сертификатам · все приложения"
            name="certs"
            checked={certs}
            disabled={!root}
            onChange={(certs) => change({ certs })}
          />
          <Toggle
            label="Настоящие касания · vtouch"
            name="touch"
            checked={touch}
            onChange={(touch) => change({ touch })}
          />
        </div>
      )}
      {creating && root && (
        <p className="note" id="rootNote" role="note">
          Для обычных тестовых телефонов Root не нужен: с ним приложения видят телефон рутованным, и
          скрыть это на нашем redroid нельзя. Включайте, только если внутри Android действительно нужно
          root-приложение.
        </p>
      )}
      <p className="helper">{compatibility}</p>
      <details className="details-group" open={!creating}>
        <summary>Язык, часовой пояс и метки</summary>
        <div className="form-stack">
          <div className="form-pair">
            <Input
              {...bind('locale')}
              label="Язык"
              list="phone-languages"
              placeholder="ru-RU"
              maxLength={8}
            />
            <Input
              {...bind('timezone')}
              label="Часовой пояс"
              list="phone-zones"
              placeholder="Europe/Moscow"
              maxLength={48}
            />
          </div>
          <datalist id="phone-languages">
            {languages.map((x) => (
              <option key={x} value={x} />
            ))}
          </datalist>
          <datalist id="phone-zones">
            {zones.map((x) => (
              <option key={x} value={x} />
            ))}
          </datalist>
          <Toggle
            label="Часовой пояс и язык — авто по прокси"
            name="by_proxy"
            checked={by_proxy}
            onChange={(by_proxy) => change({ by_proxy })}
          />
          <Toggle
            label="Геопозиция (GPS) — по прокси"
            name="geo"
            checked={geo}
            onChange={(geo) => change({ geo })}
          />
          <p className="helper">
            Авторежим берёт часовой пояс, язык и координаты из страны выходного IP через туннель этого телефона.
            GPS будет помечен системой как mock; это известный предел без Magisk-хука.
          </p>
          <Button
            icon={Globe}
            disabled={!place}
            title={place ? country : 'Выберите прокси с известной страной'}
            onClick={() => change({ locale: place[1], timezone: place[0] })}
          >
            Подставить по стране прокси
          </Button>
          <Input {...bind('tags')} label="Метки через запятую" maxLength={320} placeholder="Тесты, дизайн" />
          <Field label="Заметка" id="device-note">
            <textarea
              className="control multiline"
              rows={3}
              id="device-note"
              name="note"
              maxLength={1000}
              defaultValue={phone?.note}
              placeholder="Что важно знать об этом телефоне"
            />
          </Field>
        </div>
      </details>
      {server.home && (
        <details className="details-group">
          <summary>Оформление экрана</summary>
          <Background
            key={template}
            value={background}
            creating={creating}
            onChange={(background) => change({ background })}
            palette={server.home}
            count={count}
          />
        </details>
      )}
      {creating && (
        <Toggle label="Включить после создания" name="start" checked={start} onChange={setStart} />
      )}
      {!!results.length && <Results items={results} />}
    </Editor>
  )
}
