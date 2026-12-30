import { ClipboardPaste, HardDrive } from 'lucide-react'
import { Upload, validApk } from './resources'
import { useRef, useState } from 'react'
import { AudioLines, Copy, Cpu, ExternalLink, Info, PanelTop } from './icons'
import { Button } from './ui/button'
import { Choice, Field, IconButton, Message, Modal, Segment, Toggle } from './controls'
import { api, command, notifyError, sendFile, streamModes } from './api'

const versions = ['12', '13', '14', '15', '16']
const androidOptions = versions.map((v) => [v, 'Android ' + v])
const noFilter = { version: 'all', route: 'all', sort: 'default' }
export { noFilter }
const labels = {
  filters: ['Фильтры и сортировка', 'Применить'],
  settings: ['Настройки', 'Сохранить'],
  text: ['Ввод текста', 'Ввести'],
  url: ['Открыть ссылку', 'Открыть'],
  apk: ['Установка APK', 'Установить'],
  delete: ['Удалить телефон?', 'Удалить'],
  reset: ['Сбросить телефон?', 'Сбросить'],
  clear: ['Очистить журнал?', 'Очистить'],
  code: ['Регистрация Google', 'Получить код'],
}
const busyNames = {
  apk: 'Устанавливаем приложение…',
  reset: 'Пересоздаём телефон…',
}
const doneNames = {
  text: 'Текст передан',
  url: 'Ссылка открыта',
  apk: 'Приложение установлено',
  reset: 'Телефон сброшен',
  delete: 'Телефон удалён',
  clear: 'Журнал очищен',
  settings: 'Настройки сохранены',
}
export default function Form({
  spec,
  admin,
  storage,
  preferences,
  previewScale,
  setPreferences,
  filters,
  setFilters,
  onClose,
  refresh,
  notify,
}) {
  const kind = spec.kind
  const [packages, setPackages] = useState([])
  const name = spec.phone?.name
  const display = spec.phone?.title || name
  const [busy, setBusy] = useState(''),
    [error, setError] = useState(''),
    [code, setCode] = useState('')
  const [prefs, setPrefs] = useState(preferences),
    [filter, setFilter] = useState(filters)
  const textInput = useRef(null)
  async function pasteFromComputer() {
    const input = textInput.current
    try {
      // Only read after a click. Keep the text in the dialog for review.
      const value = (await navigator.clipboard.readText()).replace(/\r\n?/g, '\n')
      if (!input.isConnected) return
      if (!value) return setError('В буфере обмена нет текста')
      if (value.length + input.value.length - (input.selectionEnd - input.selectionStart) > input.maxLength)
        return setError('Текст может содержать до 5 000 символов')
      input.setRangeText(value, input.selectionStart, input.selectionEnd, 'end')
      setError('')
    } catch {
      setError('Нет доступа к буферу обмена. Вставьте текст вручную с помощью Ctrl+V или ⌘V.')
    } finally {
      input.focus()
    }
  }
  const action = kind
  const [title, ok] = labels[action]
  const destructive = ['delete', 'reset', 'clear'].includes(action)
  const finish = (text) => {
    onClose()
    if (text) notify(text)
  }
  async function submit(e) {
    e.preventDefault()
    if (busy) return
    const values = Object.fromEntries(new FormData(e.currentTarget))
    if (action === 'filters') {
      setFilters(filter)
      onClose()
      return
    }
    if (action === 'settings') {
      setPreferences({ ...prefs, scale: spec.scale ?? prefs.scale })
      finish(doneNames.settings)
      return
    }
    const op = action
    setBusy(op)
    setError('')
    try {
      let result = {}
      if (op === 'clear') {
        await api('events', { action: 'clear' })
      } else if (op === 'apk') {
        const f = packages[0]
        if (!f?.size || !/\.(apk|apks|xapk|apkm)$/i.test(f.name) || f.size > 1073741824)
          throw new Error('Выберите непустой пакет Android размером до 1 ГБ.')
        await sendFile(name, f)
      } else if (op === 'code') {
        const answer = await command(name, 'code')
        setCode(String(answer.code))
        return
      } else {
        result = await command(
          name,
          op,
          op === 'text' ? { text: values.text } : op === 'url' ? { url: values.url.trim() } : {}
        )
      }
      finish(result.ip ? 'IP телефона: ' + result.ip : doneNames[op])
    } catch (err) {
      setError(notifyError(err))
    } finally {
      setBusy('')
      refresh()
    }
  }
  return (
    <Modal title={title} busy={!!busy} onClose={onClose}>
      <form id={kind} onSubmit={submit} autoComplete="off" className="fields">
        <fieldset className="fields" disabled={!!busy}>
          {action === 'filters' && (
            <>
              <Choice
                label="Сортировка"
                value={filter.sort}
                options={[
                  ['default', 'По имени'],
                  ['android', 'Сначала новые версии Android'],
                  ['state', 'Сначала включённые'],
                ]}
                onChange={(sort) => setFilter({ ...filter, sort })}
              />
              <Choice
                label="Система"
                value={filter.version}
                options={[['all', 'Все версии'], ...androidOptions]}
                onChange={(version) => setFilter({ ...filter, version })}
              />
              <Choice
                label="Подключение"
                value={filter.route}
                options={[
                  ['all', 'Все подключения'],
                  ['proxy', 'С прокси'],
                  ['direct', 'Без прокси'],
                ]}
                onChange={(route) => setFilter({ ...filter, route })}
              />
            </>
          )}
          {action === 'settings' && (
            <>
              <div className="field">
                <span className="field-title">Масштаб интерфейса</span>
                <Segment
                  label="Масштаб интерфейса"
                  items={[
                    ['compact', 'Компактный'],
                    ['large', 'Крупный'],
                  ]}
                  value={spec.scale ?? prefs.scale}
                  onChange={previewScale}
                />
              </div>
              <Choice
                label="Режим экрана по умолчанию"
                value={prefs.mode}
                options={streamModes}
                onChange={(mode) => setPrefs({ ...prefs, mode })}
              />
              <Toggle
                icon={AudioLines}
                label="Звук в видеопотоке"
                checked={prefs.audio}
                onChange={(audio) => setPrefs({ ...prefs, audio })}
              />
              <Toggle
                icon={Cpu}
                label="Нагрузка на сервер"
                checked={prefs.stats}
                onChange={(stats) => setPrefs({ ...prefs, stats })}
              />
              <Toggle
                icon={PanelTop}
                label="Обновлять превью телефонов"
                checked={prefs.tiles}
                onChange={(tiles) => setPrefs({ ...prefs, tiles })}
              />
              <Toggle
                icon={Info}
                label="Подсказки при наведении"
                checked={prefs.hints}
                onChange={(hints) => setPrefs({ ...prefs, hints })}
              />
              {admin && (
                <Button icon={HardDrive} onClick={storage}>
                  Хранилище архивов
                </Button>
              )}
              <p className="helper">
                В режиме «Быстрее» используется H.264, до 30 кадров/с. Во время управления телефоном фоновые
                снимки приостанавливаются. Подсказки появляются только при наведении мыши на настольном
                устройстве и не показываются на сенсорных экранах.
              </p>
            </>
          )}
          {action === 'text' && (
            <Field id="send-text" label={'Текст для ' + display}>
              <textarea
                required
                name="text"
                className="control multiline"
                id="send-text"
                ref={textInput}
                maxLength={5000}
                rows={5}
                placeholder="Введите текст"
              />
              <Button
                icon={ClipboardPaste}
                onClick={pasteFromComputer}
                disabled={!!busy}
                title="Вставить текст из буфера обмена в поле для проверки. Переносы строк сохранятся."
              >
                Вставить с компьютера
              </Button>
              <p className="helper">
                Поставьте курсор в нужное поле Android. Можно ввести несколько строк и табуляцию. Для
                переносов строк и не-ASCII используется временная клавиатура ADB Keyboard.
              </p>
            </Field>
          )}
          {action === 'url' && (
            <Field id="send-url" label={'Ссылка для ' + display}>
              <input
                id="send-url"
                className="control"
                name="url"
                required
                type="url"
                pattern="https?://.+"
                maxLength={4096}
                placeholder="https://example.org"
              />
            </Field>
          )}
          {action === 'apk' && <Upload files={packages} setFiles={setPackages} />}
          {action === 'code' && (
            <div className="grid gap-3">
              <p>
                Получите код Android для регистрации <b>{display}</b> в Google. После сброса он изменится.
              </p>
              {code && (
                <>
                  <div className="note row justify-between">
                    <output className="select-all font-mono text-sm">{code}</output>
                    <IconButton
                      icon={Copy}
                      label="Скопировать"
                      onClick={() =>
                        navigator.clipboard
                          .writeText(code)
                          .then(() => notify('Код скопирован'))
                          .catch(() => setError('Выделите код и скопируйте его.'))
                      }
                    />
                  </div>
                  <a
                    className="row text-blue"
                    href="https://www.google.com/android/uncertified/"
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Открыть регистрацию Google <ExternalLink />
                  </a>
                  <p className="helper">
                    После регистрации через 10–15 минут выключите и снова включите телефон.
                  </p>
                </>
              )}
            </div>
          )}
          {action === 'clear' && <p>Все записи журнала будут удалены. Телефоны и их настройки сохранятся.</p>}
          {action === 'reset' && (
            <p>
              Все данные на устройстве <b>{display}</b> будут стёрты. Сохранятся версия Android, параметры
              Google и Root, а также прокси.
            </p>
          )}
          {action === 'delete' && (
            <p>
              Телефон <b>{display}</b> будет удалён вместе со всеми приложениями и данными. Это действие
              нельзя отменить.
            </p>
          )}
        </fieldset>
        <Message error={!!error}>{error || (busy && (busyNames[busy] || 'Выполняем команду…'))}</Message>
        <div className="form-end">
          {action === 'filters' && (
            <Button
              variant="ghost"
              className="mr-auto !px-1"
              onClick={() => {
                setFilters(noFilter)
                onClose()
              }}
            >
              Сбросить
            </Button>
          )}
          <Button variant="ghost" disabled={!!busy} onClick={onClose}>
            {code ? 'Закрыть' : 'Отмена'}
          </Button>
          {!code && (
            <Button
              type="submit"
              disabled={!!busy || (action === 'apk' && !validApk(packages))}
              variant={destructive ? 'remove' : 'primary'}
            >
              {ok}
            </Button>
          )}
        </div>
      </form>
    </Modal>
  )
}
