import { useState } from 'react'
import { Eye, EyeOff, Globe, Pencil, RefreshCw } from 'lucide-react'
import { api, command } from './api'
import { Choice, Field, IconButton, Message, Modal } from './controls'
import { Button } from './ui/button'
import { Editor, useData } from './resources'
import { countryOptions, Details, types } from './proxy'

const connectionLabel = (p) =>
  [p.title, p.type.toUpperCase(), p.host + ':' + p.port].filter(Boolean).join(' · ')

export function PhoneProxy({ phone, onClose, refresh, notify }) {
  const name = phone.name
  const path = 'phones/' + encodeURIComponent(name) + '/proxy'
  const [pool, poolError] = useData('pool')
  const [saved, savedError] = useData(path + '?summary')
  const [choice, choose] = useState(null)
  const [line, setLine] = useState('')
  const [type, setType] = useState('socks5')
  const [show, reveal] = useState(false)
  const [tested, test] = useState(null)
  const [working, work] = useState(false)
  const [issue, warn] = useState('')
  const [country, changeCountry] = useState('')
  const [rotating, rotate] = useState(false)
  const heading = 'Прокси для ' + (phone.title || name)
  const problem = poolError || savedError
  if (problem || !saved || !pool)
    return (
      <Modal title={heading} onClose={onClose}>
        <Message error={!!problem}>{problem || 'Загружаем подключение…'}</Message>
      </Modal>
    )
  const current = saved.connection
  const oldId = current ? current.id || 'current' : 'direct'
  const id = choice ?? oldId
  const manual = id === 'manual'
  const direct = id === 'direct'
  const selected = id === oldId ? current : pool.find((x) => x.id === id)
  const candidate = tested || selected
  const options = [
    ['direct', 'Без прокси · IP сервера'],
    ...(current && !pool.some((p) => p.id === current.id) ? [[oldId, connectionLabel(current)]] : []),
    ...pool.map((x) => [x.id, connectionLabel(x)]),
    ['manual', 'Ввести строку прокси…'],
  ]
  function reset() {
    test(null)
    warn('')
    reveal(false)
  }
  async function editCurrent() {
    work(true)
    try {
      const data = await api(path)
      setLine(data.line)
      setType(data.type)
      choose('manual')
      reset()
    } catch (e) {
      warn(e.message)
    } finally {
      work(false)
    }
  }
  async function check() {
    work(true)
    reset()
    try {
      if (manual) test(await api('pool', { probe: line.trim(), type }))
      else {
        const seen = id === oldId ? await command(name, 'check') : await api('pool', { check: id })
        test({ ...selected, seen })
      }
    } catch (e) {
      warn(e.message)
    } finally {
      work(false)
    }
  }
  async function apply(action, fields) {
    try {
      const result = await command(name, action, fields)
      notify(result.ip ? 'IP телефона: ' + result.ip : 'Подключение обновлено')
    } finally {
      refresh()
    }
  }
  if (rotating)
    return (
      <Editor
        title="Сменить страну прокси"
        submit="Применить"
        blocked={!country}
        onClose={() => rotate(false)}
        onSave={async () => {
          await apply('country', { country })
          onClose()
        }}
      >
        <Details item={current} />
        <Choice
          label="Новая страна"
          value={country}
          options={countryOptions(current.country).filter(([c]) => c !== current.country)}
          onChange={changeCountry}
        />
        <p className="helper">Изменится подключение только на телефоне {phone.title || name}.</p>
      </Editor>
    )
  const removing = direct && !!current
  return (
    <Editor
      title={heading}
      submit={removing ? 'Убрать прокси' : 'Сохранить'}
      danger={removing}
      onClose={onClose}
      blocked={working || id === oldId || (manual && !line.trim())}
      onSave={() =>
        manual
          ? apply('proxy', { proxy: line.trim(), type })
          : direct
            ? apply('proxy', { proxy: '' })
            : apply('pool', { id })
      }
    >
      <Choice
        label="Подключение"
        value={id}
        disabled={working}
        options={options}
        onChange={(v) => {
          choose(v)
          reset()
        }}
      />
      {manual && (
        <>
          <Choice
            label="Протокол"
            value={type}
            options={types}
            disabled={working}
            onChange={(v) => {
              setType(v)
              reset()
            }}
          />
          <Field label="Строка прокси" id="proxy-value">
            <div className="control row !pr-1">
              <input
                id="proxy-value"
                className="min-w-0 flex-1 outline-none"
                autoComplete="off"
                spellCheck={false}
                type={show ? 'text' : 'password'}
                required
                maxLength={700}
                disabled={working}
                placeholder="host:port:логин:пароль"
                value={line}
                onChange={(e) => {
                  setLine(e.target.value)
                  test(null)
                  warn('')
                }}
              />
              <IconButton
                label={show ? 'Скрыть адрес' : 'Показать адрес'}
                icon={show ? EyeOff : Eye}
                className="size-7"
                onClick={() => reveal(!show)}
              />
            </div>
          </Field>
        </>
      )}
      {direct ? (
        <div className="px-details">Телефон будет выходить в сеть напрямую с IP сервера.</div>
      ) : (
        candidate && <Details item={candidate} />
      )}
      {!direct && (
        <div className="row px-route-actions">
          <Button
            icon={RefreshCw}
            disabled={working || (manual && !line.trim())}
            onClick={check}
            title="Проверить внешний IP без смены подключения"
          >
            {working ? 'Подождите…' : 'Проверить'}
          </Button>
          {id === oldId && (
            <Button
              icon={Pencil}
              variant="ghost"
              disabled={working}
              onClick={editCurrent}
              title="Загрузить текущие реквизиты в поле редактирования"
            >
              Изменить текущий
            </Button>
          )}
          {id === oldId && current?.country && (
            <Button icon={Globe} variant="ghost" disabled={working} onClick={() => rotate(true)}>
              Сменить страну
            </Button>
          )}
        </div>
      )}
      <Message error>{issue}</Message>
      <p className="helper">
        {direct
          ? 'При прямом подключении приложения видят IP сервера.'
          : manual
            ? 'Ручное подключение будет доступно только на этом телефоне.'
            : 'Если прокси не ответит, доступ в интернет на телефоне будет заблокирован.'}
      </p>
    </Editor>
  )
}
