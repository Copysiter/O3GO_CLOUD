import { useState } from 'react'
import { Choice, Field, Message, Modal, Toggle } from './controls'
import { Button } from './ui/button'
import { api, command } from './api'
import { eachLimit, Input, Editor, TargetList, useData } from './resources'
import { ArchiveDialog, StorageSettings } from './archives'

const PLACES = {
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
const ids = (items) => items.map((p) => [p.name, p.name])
const fileOpts = (items) => items.map((x) => [x.file, x.file])
const titles = {
  group: 'Создать группу телефонов',
  meta: 'Настройки телефона',
  template: 'Сохранить шаблон',
  install: 'Установить приложение',
}
function from(p) {
  return Array.isArray(p) ? p : p ? [p] : []
}
export function Operations({ spec, phones, can, me, onClose, refresh, notify }) {
  const { kind, phone: p, pick } = spec
  const list = from(p),
    chosen = list.map((p) => p.name)
  const [names, setNames] = useState(chosen)
  const batch = kind === 'batch'
  const action = batch ? pick.id : kind === 'group' ? 'meta' : kind
  const [apps, appError] = useData(['template', 'install'].includes(action) ? 'apps' : null)
  const [screens, screenError] = useData(kind === 'meta' ? 'screens' : null)
  const [pool, proxyError] = useData(action === 'pool' ? 'pool' : null)
  const [source, setSource] = useState(chosen[0] || '')
  const [screen, setScreen] = useState(p?.screen?.id || 'basic')
  const [files, choose] = useState([])
  const [file, setFile] = useState((kind === 'install' && pick) || '')
  const [locale, setLocale] = useState(p?.locale || '')
  const [zone, setZone] = useState(p?.timezone || '')
  const place = PLACES[p?.seen?.country]
  const [mode, setMode] = useState('normal')
  const [conditions] = useData(action === 'network' ? 'conditions' : null)
  const [service, setService] = useState(false)
  const [result, setResult] = useState([])
  const [plan, setPlan] = useState('each')
  const currentFile = file || apps?.[0]?.file
  const free = pool?.filter((x) => !x.phones.length)
  const shared = pool?.find((x) => x.id === plan)
  const enough = plan === 'each' ? free?.length >= names.length : !!shared
  const proxyTitle = (x) => (x?.title ? x.title + ' · ' + x.proxy : x?.proxy || 'Нет адреса')
  const danger = ['reset', 'delete', 'direct', 'accessibility'].includes(action)
  const [confirm, setConfirm] = useState(false)
  if (kind === 'storage') return <StorageSettings onClose={onClose} />
  if (kind === 'archive') return <ArchiveDialog names={chosen} onQueued={() => refresh()} onClose={onClose} />
  const finish = () => {
    if (typeof pick === 'function') pick()
    refresh()
  }
  const save = async (values) => {
    if (kind === 'group') {
      if (!values.group.trim()) throw Error('Укажите название группы')
      await api('groups', { name: values.group })
      if (!names.length) {
        finish()
        notify('Группа создана')
        return
      }
    }
    if (kind === 'meta') {
      if (screen !== (p.screen?.id || 'basic') && !confirm)
        throw Error('Подтвердите перезапуск при смене экрана')
      const { group, tags, note, locale, timezone, idle } = values
      await command(p.name, 'meta', {
        group,
        tags: tags
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean),
        note,
        locale,
        timezone,
        idle: Number(idle),
      })
      if (screen !== (p.screen?.id || 'basic')) await command(p.name, 'screen', { screen })
      notify('Параметры сохранены')
      finish()
      return
    }
    if (kind === 'template') {
      await api('templates', { phone: source, title: values.title, apps: files })
      notify('Шаблон сохранён')
      finish()
      return
    }
    if (action === 'install' && !currentFile) throw Error('Сначала загрузите приложение в библиотеку')
    if (action === 'pool' && !enough) throw Error('Недостаточно свободных прокси')
    if (danger && !confirm) throw Error('Подтвердите операцию')
    const outcomes = []
    await eachLimit(names, async (name, i) => {
      try {
        const commands = {
          pool: ['pool', { id: shared?.id || free?.[i]?.id, exclusive: plan === 'each' }],
          direct: ['proxy', { proxy: '' }],
          country: ['country', { country: values.country }],
          meta: ['meta', { group: values.group }],
          idle: ['meta', { idle: Number(values.idle) }],
          add_tag: ['meta', { add_tag: values.tag }],
          home: ['key', { key: 'home' }],
          back: ['key', { key: 'back' }],
          network: ['conditions', { set: { network: mode === 'normal' ? '' : mode } }],
          normal: ['conditions', { set: {} }],
          install: ['install', { file: currentFile }],
          accessibility: ['accessibility', { package: values.package, on: service }],
          text: ['text', { text: values.text }],
          tap_text: ['tap_text', { text: values.text }],
          url: ['url', { url: values.url }],
        }
        const [op, fields] = commands[action] || [action, {}]
        const response = await command(name, op, fields)
        outcomes.push({ name, detail: [response.ip, response.country].filter(Boolean).join(' · ') })
      } catch (e) {
        outcomes.push({ name, error: e.message })
      }
      setResult([...outcomes])
    })
    finish()
    if (outcomes.length === 1 && !outcomes[0].error) {
      notify(names[0] + ' · ' + (outcomes[0].detail || 'Готово'))
      return
    }
    return false
  }
  const error = appError || screenError || proxyError
  const eligible = phones.filter(
    (p) => !p.lease && !p.archiving && !p.checking && (kind !== 'install' || p.state === 'running')
  )
  const done = result.length > 0 && result.length === names.length
  if (done)
    return (
      <Modal
        title={'Готово · ' + result.filter((x) => !x.error).length + ' из ' + names.length}
        onClose={onClose}
      >
        <Results items={result} />
        <Button onClick={onClose}>Закрыть</Button>
      </Modal>
    )
  return (
    <Editor
      title={batch ? pick.title : titles[kind]}
      onSave={save}
      onClose={onClose}
      danger={danger}
      blocked={
        !!error ||
        (action === 'pool' && !enough) ||
        (!['template', 'meta', 'group'].includes(kind) && !names.length)
      }
      submit={batch ? pick.title : kind === 'install' ? 'Установить' : 'Сохранить'}
    >
      <Message error>{error}</Message>
      {kind === 'group' && (
        <>
          <Input name="group" label="Название группы" required maxLength={40} />
          <p className="helper">
            Телефоны можно добавить позже. Выбранные устройства выйдут из прежних групп.
          </p>
          <TargetList phones={eligible} names={names} setNames={setNames} />
        </>
      )}
      {kind === 'template' && (
        <>
          <Input label="Название шаблона" name="title" required maxLength={40} />
          <Choice label="Исходный телефон" value={source} options={ids(phones)} onChange={setSource} />
          <p className="helper">
            Копируются версия Android, Google, Root, экран, группа, метки, язык, часовой пояс и таймер. Данные
            и прокси останутся на исходном телефоне.
          </p>
          {can('apps') && !!apps?.length && (
            <div className="grid gap-2">
              <strong>Установить при запуске</strong>
              {apps.map((x) => (
                <Toggle
                  key={x.file}
                  label={x.file}
                  checked={files.includes(x.file)}
                  onChange={(on) => choose(on ? [...files, x.file] : files.filter((f) => f !== x.file))}
                />
              ))}
            </div>
          )}
        </>
      )}
      {kind === 'meta' && (
        <>
          <strong>{p.name}</strong>
          <Input name="group" list="phone-groups" label="Группа" defaultValue={p.group} maxLength={40} />
          <Input name="tags" label="Метки через запятую" defaultValue={p.tags?.join(', ')} />
          <Field label="Заметка" id="device-note">
            <textarea
              className="control multiline"
              id="device-note"
              name="note"
              maxLength={1000}
              defaultValue={p.note}
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Input
              name="locale"
              label="Язык"
              placeholder="ru-RU"
              value={locale}
              onChange={(e) => setLocale(e.target.value)}
            />
            <Input
              name="timezone"
              label="Часовой пояс"
              placeholder="Europe/Moscow"
              value={zone}
              onChange={(e) => setZone(e.target.value)}
            />
          </div>
          {place && (
            <Button
              onClick={() => {
                setZone(place[0])
                setLocale(place[1])
              }}
              title="Подставить язык и пример часового пояса. Сверьте регион перед сохранением."
            >
              Подставить по стране прокси · {p.seen.country}
            </Button>
          )}
          <Input
            name="idle"
            label="Выключение при простое, мин"
            type="number"
            min={0}
            max={1440}
            defaultValue={p.idle || 0}
          />
          <p className="helper">
            0 отключает таймер. Допустимо от 5 до 1440 минут. Новый язык может потребовать перезапуска
            Android.
          </p>
          {screens && (
            <Choice
              label="Размер экрана"
              value={screen}
              options={screens.map((x) => [x.id, [x.maker, x.model, x.width + ' × ' + x.height].join(' ')])}
              onChange={setScreen}
            />
          )}
          {screen !== (p.screen?.id || 'basic') && (
            <Toggle
              label="Пересоздать контейнер с сохранением данных"
              checked={confirm}
              onChange={setConfirm}
            />
          )}
        </>
      )}
      {batch && (
        <>
          <div className="batch-context">
            <strong>Выбрано телефонов · {names.length}</strong>
            <p className="helper">{names.join(', ')}</p>
          </div>
          <p className="helper">{pick.help}</p>
          {action === 'add_tag' && <Input name="tag" label="Метка" required maxLength={30} />}
          {action === 'idle' && (
            <Input
              name="idle"
              label="Простой в минутах от 5 до 1440, 0 отключает таймер"
              type="number"
              min={0}
              max={1440}
              required
            />
          )}
          {action === 'network' && (
            <Choice
              label="Сеть"
              options={
                conditions?.choices
                  ?.find((x) => x.id === 'network')
                  ?.options.map((x) => [x.id || 'normal', x.title]) || [['normal', 'Обычная']]
              }
              value={mode}
              onChange={setMode}
            />
          )}
          {action === 'accessibility' && (
            <>
              <Input name="package" label="Пакет Android" required />
              <Toggle label="Включить службу" checked={service} onChange={setService} />
              <p className="helper">
                Служба получает возможность читать интерфейс и управлять устройствами. Используйте доверенное
                приложение с одной службой.
              </p>
            </>
          )}
          {action === 'url' && <Input name="url" label="Ссылка" type="url" pattern="https?://.+" required />}
          {['text', 'tap_text'].includes(action) && (
            <Input
              name="text"
              label={action === 'text' ? 'Текст для активного поля' : 'Надпись на кнопке'}
              required
              maxLength={2000}
            />
          )}
          {action === 'country' && (
            <Input
              name="country"
              label="Код страны для совместимых прокси"
              placeholder="DE"
              required
              pattern="[a-zA-Z]{2}"
            />
          )}
          {action === 'pool' && (
            <>
              <Choice
                label="Подключение"
                value={plan}
                onChange={setPlan}
                options={[
                  ['each', 'Каждому свой свободный · ' + (free?.length || 0)],
                  ...(pool || []).map((x) => [x.id, proxyTitle(x)]),
                ]}
              />
              <div className="batch-plans">
                {names.map((name, i) => (
                  <div key={name}>
                    <span>{name}</span>
                    <b>{proxyTitle(shared || free?.[i])}</b>
                  </div>
                ))}
              </div>
              <p className="helper">
                {!pool
                  ? 'Загружаем прокси…'
                  : !enough
                    ? 'Недостаточно свободных адресов.'
                    : shared
                      ? 'Все выбранные телефоны будут использовать один прокси.'
                      : 'Назначения заменят предыдущие подключения.'}
              </p>
            </>
          )}
          {action === 'meta' && (
            <Input
              name="group"
              list="phone-groups"
              label="Группа"
              maxLength={40}
              placeholder="Пустое поле уберёт из группы"
            />
          )}
          {danger && (
            <Toggle
              checked={confirm}
              onChange={setConfirm}
              label={
                action === 'accessibility'
                  ? 'Подтверждаю изменение на выбранных телефонах'
                  : action === 'direct'
                    ? 'Разрешить прямой выход в интернет'
                    : 'Удалить данные выбранных телефонов безвозвратно'
              }
            />
          )}
        </>
      )}
      {action === 'install' &&
        (apps?.length ? (
          <Choice label="Из библиотеки" value={currentFile} onChange={setFile} options={fileOpts(apps)} />
        ) : (
          <p className="helper">Сначала загрузите приложение в библиотеку.</p>
        ))}
      {kind === 'install' && (
        <>
          <p className="helper">Выберите телефоны в сети.</p>
          <TargetList phones={eligible} names={names} setNames={setNames} />
        </>
      )}
      <Results items={result} />
    </Editor>
  )
}
export function Results({ items }) {
  return (
    <div className="grid gap-1">
      {items.map((x) => (
        <p key={x.name} className={'text-sm break-words ' + (x.error ? 'text-destructive' : 'text-good')}>
          {x.name} · {x.error || x.detail || 'Готово'}
        </p>
      ))}
    </div>
  )
}
