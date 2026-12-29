import { useState } from 'react'
import {
  CircleCheck,
  Download,
  FileText,
  Globe2,
  LoaderCircle,
  Play,
  RefreshCw,
  Smartphone,
  Square,
  Trash2,
} from 'lucide-react'
import { api } from './api'
import { Choice, IconButton, Message, Modal, Toggle } from './controls'
import { dt, Editor, Input, useData } from './resources'
import { Button } from './ui/button'

const stateName = { running: 'Идёт проверка', done: 'Завершена', stopped: 'Остановлена', failed: 'Ошибка' }
const issueName = { small: 'Мелкая кнопка', unnamed: 'Кнопка без подписи', empty: 'Пустой экран' }
const reportUrl = (id) => '/api/checks/' + encodeURIComponent(id) + '/report.html'

function StartCheck({ variants, me, onClose, onStart, initialFile = '' }) {
  const [apps, error] = useData('apps')
  const [duration, setDuration] = useState('3')
  const [language, setLanguage] = useState('default')
  const [picked, setPicked] = useState(['usual'])
  const [file, setFile] = useState(initialFile)
  const [proxied, setProxied] = useState(false)
  const selected = file || apps?.[0]?.file
  const canStart = apps?.some((app) => app.file === selected) && !!picked.length && !error
  return (
    <Editor
      wide
      title="Новая проверка"
      onClose={onClose}
      submit="Запустить"
      blocked={!canStart}
      onSave={(v) =>
        onStart({
          file: selected,
          variants: picked,
          minutes: Number(duration === 'custom' ? v.minutes : duration),
          locale: language === 'custom' ? v.locale.trim() : language === 'default' ? '' : language,
          proxied,
        })
      }
    >
      <Message error={!!error}>{error || (!apps ? 'Загружаем приложения…' : '')}</Message>
      {apps &&
        (apps.length ? (
          <Choice
            label="Приложение из библиотеки"
            options={apps.map((a) => [a.file, a.file])}
            value={selected}
            onChange={setFile}
          />
        ) : (
          <p className="note">
            {me.perms.includes('apps')
              ? 'Загрузите файл в разделе «Приложения», затем вернитесь к проверке.'
              : 'В библиотеке пока нет приложений. Попросите администратора загрузить сборку.'}
          </p>
        ))}
      <div className="form-pair">
        <Choice
          label="Время обхода"
          options={[
            [1, '1 минута'],
            [3, '3 минуты'],
            [5, '5 минут'],
            [10, '10 минут'],
            ['custom', 'Другое время'],
          ]}
          value={duration}
          onChange={setDuration}
        />
        <Choice
          label="Язык по умолчанию"
          options={[
            ['default', 'Как в системе'],
            ['ru-RU', 'Русский'],
            ['en-US', 'Английский'],
            ['custom', 'Другой язык'],
          ]}
          value={language}
          onChange={setLanguage}
        />
      </div>
      {duration === 'custom' && (
        <Input name="minutes" label="Обход, мин" type="number" min="1" max="15" defaultValue="3" required />
      )}
      {language === 'custom' && (
        <Input
          name="locale"
          label="Язык Android"
          placeholder="ru-RU"
          pattern="[a-z]{2,3}-[A-Z]{2}"
          title="Код языка и страны, например ru-RU"
          maxLength={6}
          required
        />
      )}
      <div>
        <h3 className="row justify-between mb-2 font-medium">
          Временные телефоны <span className="tag">{picked.length} из 5</span>
        </h3>
        <div className="form-pair check-variants">
          {variants.map((v) => (
            <Toggle
              key={v.id}
              label={v.title}
              checked={picked.includes(v.id)}
              disabled={picked.length >= 5 && !picked.includes(v.id)}
              onChange={(on) =>
                setPicked((prev) => (on ? [...prev, v.id] : prev.filter((id) => id !== v.id)))
              }
            />
          ))}
        </div>
      </div>
      {(picked.includes('german') || picked.includes('arabic')) && (
        <p className="helper">В языковых сценариях используется язык выбранного сценария.</p>
      )}
      {me.perms.includes('proxy') && (
        <Toggle
          label="Свободный прокси для каждого телефона"
          icon={Globe2}
          checked={proxied}
          onChange={setProxied}
        />
      )}
      <p className="note">
        Запускайте только тестовые сборки с разрешённым автоматическим управлением. Панель будет нажимать
        кнопки и сохранять снимки. На временных телефонах панель запишет IP-адреса подключений приложения без
        содержимого трафика. Загрузка Android займёт дополнительное время. После проверки телефоны удалятся.
      </p>
    </Editor>
  )
}

function Details({ report, onClose }) {
  const [data, error] = useData('checks/' + report.id, report.state === 'running' ? 3000 : 0)
  const [selection, setSelection] = useState('')
  const phone = data?.phones.find((p) => p.name === selection) || data?.phones[0]
  const result = phone?.result
  return (
    <Modal title="Отчёт о проверке" onClose={onClose} style={{ '--form-width': '780px' }}>
      <Message error={!!error}>{error || (!data ? 'Загружаем результаты…' : '')}</Message>
      {phone && (
        <div className="fields">
          <div className="row flex-wrap">
            <div className="min-w-0 flex-auto">
              <h3 className="font-medium break-all">{data.file}</h3>
              <p className="helper">
                {[data.app, data.version, dt(data.time), stateName[data.state]].filter(Boolean).join(' · ')}
              </p>
            </div>
            <a
              href={reportUrl(data.id)}
              download={'check-' + data.id + '.html'}
              className="btn normal"
              title="Скачать отчёт со снимками всех телефонов"
            >
              <Download />
              Скачать HTML
            </a>
          </div>
          <Choice
            label="Телефон и условия"
            options={data.phones.map((p) => [p.name, p.title])}
            value={phone.name}
            onChange={setSelection}
          />
          <div className="row flex-wrap text-sub">
            <span className="tag">{phone.state}</span>
            {phone.locale && <span>{phone.locale}</span>}
            <span>{data.proxied ? 'Через прокси' : 'Без прокси'}</span>
          </div>
          <Message error>{phone.error}</Message>
          {result ? (
            <>
              <dl className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {[
                  [
                    'Запуск',
                    (result.start / 1000).toLocaleString('ru-RU', { maximumFractionDigits: 2 }) + ' с',
                  ],
                  ['Память', Math.round(result.memory / 1024) + ' МБ'],
                  ['Экраны', result.screens.length],
                  ['Действия', result.steps],
                ].map(([label, value]) => (
                  <div className="note" key={label}>
                    <dt>{label}</dt>
                    <dd className="text-base text-foreground font-medium">{value}</dd>
                  </div>
                ))}
              </dl>
              {result.blind && (
                <p className="helper">
                  Android не передал дерево элементов. Часть кнопок могла остаться без проверки.
                </p>
              )}
              {result.crashes.map((c, i) => (
                <div className="alert" key={i}>
                  <strong>
                    {c.kind === 'crash' ? 'Аварийное завершение' : 'Зависание'} · {c.reason}
                  </strong>
                  <p className="mt-1">{c.steps.join(' → ') || 'При запуске'}</p>
                </div>
              ))}
              {!!result.issues.length && (
                <details open>
                  <summary className="cursor-pointer font-medium">Замечания · {result.issues.length}</summary>
                  <ul className="mt-2 grid gap-1.5 text-sub max-h-48 overflow-auto">
                    {result.issues.map((v, i) => (
                      <li key={i}>
                        Экран {v.screen + 1} · {issueName[v.kind] || v.kind} · {v.what}{' '}
                        {v.size && '(' + v.size.join(' × ') + ' dp)'}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
              {!phone.error && !result.blind && !result.crashes.length && !result.issues.length && (
                <p className="row text-good">
                  <CircleCheck /> При обходе замечаний нет
                </p>
              )}
              {!!phone.sites.length && (
                <details>
                  <summary className="cursor-pointer font-medium">
                    IP-адреса приложения · {phone.sites.length}
                  </summary>
                  <p className="helper mt-2">{phone.sites.join(' · ')}</p>
                </details>
              )}
              {!!result.screens.length && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {result.screens.map((screen, i) => {
                    const url =
                      '/api/checks/' + data.id + '/' + encodeURIComponent(phone.name) + '/' + i + '.png'
                    return (
                      <figure key={url} className="min-w-0">
                        <a
                          href={url}
                          target="_blank"
                          rel="noopener noreferrer"
                          title="Открыть снимок в полном размере"
                        >
                          <img
                            className="w-full aspect-[9/16] object-contain rounded-lg bg-background"
                            loading="lazy"
                            src={url}
                            alt={'Экран ' + (i + 1)}
                          />
                        </a>
                        <figcaption className="helper mt-1.5">
                          {i + 1}. {screen.title || 'Без названия'}
                          {screen.after && ' · ' + screen.after}
                        </figcaption>
                      </figure>
                    )
                  })}
                </div>
              )}
            </>
          ) : (
            !phone.error && <p className="helper">Результаты появятся после обхода приложения.</p>
          )}
        </div>
      )}
    </Modal>
  )
}

export function Checks({ phones, me, notify, refresh, initialFile }) {
  const [modal, setModal] = useState(initialFile ? { action: 'new', file: initialFile } : null)
  const [data, error, reload] = useData('checks', 3000)
  const [stopping, setStopping] = useState(null)
  const current = data?.reports.find((r) => r.state === 'running')
  const empty = data?.reports.length === 0 && !error
  const running = phones.filter((p) => p.checking).length
  const close = () => setModal(null)
  async function mutate(body, message) {
    await api('checks', body)
    reload()
    notify(message)
    refresh()
  }
  return (
    <section className={empty ? 'checks-start' : 'grid gap-4 min-w-0'} aria-label="Проверки приложений">
      <div className={empty ? 'row justify-between page-title' : 'row justify-between flex-wrap'}>
        <h1>Проверки</h1>
        <div className="row">
          <IconButton icon={RefreshCw} label="Обновить отчёты" onClick={reload} />
          <Button
            variant="primary"
            icon={Play}
            title={
              current ? 'Дождитесь окончания текущей проверки' : 'Выбрать приложение и сценарии проверки'
            }
            disabled={!!current || !data}
            onClick={() => setModal({ action: 'new' })}
          >
            Новая проверка
          </Button>
        </div>
      </div>
      {data?.reports.length > 0 && (
        <p className="helper">
          {current ? 'Временных телефонов · ' + running : 'Хранятся последние 20 отчётов'}
        </p>
      )}
      <Message error={!!error}>{error || (!data ? 'Загружаем отчёты…' : '')}</Message>
      {empty && (
        <div className="section-empty">
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            width="32"
            height="32"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.45"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M9 3h6m-5 0v7L4 19q-1 2 2 2h12q3 0 2-2l-6-9V3M7 15h10" />
          </svg>
          <h2>Проверок пока нет</h2>
          <p>Выберите сборку из библиотеки и сравните её работу на временных телефонах.</p>
        </div>
      )}
      {data?.reports.map((r) => {
        const active = r.state === 'running'
        const sum = (key) => r.phones.reduce((n, p) => n + p[key], 0)
        const failures = r.phones.filter((p) => p.error).length
        return (
          <article className="panel min-w-0 p-4" key={r.id}>
            <div className="row flex-wrap gap-y-3">
              <span className="iconbox">
                {active ? <LoaderCircle className="animate-spin" /> : <FileText />}
              </span>
              <div className="flex-1 min-w-36">
                <h3 className="font-medium break-all">{r.file}</h3>
                <p className="helper mt-1">
                  {dt(r.time)} · {r.phones.length} тел. · до {r.minutes} мин
                </p>
              </div>
              <div className="row flex-wrap">
                <span className={'tag ' + (active ? 'online' : '')}>{stateName[r.state] || r.state}</span>
                <Button
                  title="Результаты, снимки экранов и отчёт HTML"
                  onClick={() => setModal({ action: 'details', report: r })}
                >
                  Отчёт
                </Button>
                {active ? (
                  <Button
                    title="Остановить все сценарии этой проверки"
                    icon={Square}
                    disabled={stopping === r.id}
                    onClick={() => setModal({ action: 'stop', report: r })}
                  >
                    {stopping === r.id ? 'Остановка…' : 'Остановить'}
                  </Button>
                ) : (
                  <IconButton
                    title="Удалить отчёт и снимки"
                    icon={Trash2}
                    label={'Удалить отчёт ' + r.file}
                    onClick={() => setModal({ action: 'remove', report: r })}
                  />
                )}
              </div>
            </div>
            {active ? (
              <div className="mt-3 pt-3 border-t grid gap-2 text-sub" aria-live="polite">
                {r.phones.map((p) => (
                  <div key={p.title} className="row flex-wrap justify-between">
                    <span className="row">
                      <Smartphone />
                      {p.title}
                    </span>
                    <span className={p.error ? 'text-destructive' : 'helper'}>{p.error || p.state}</span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="row flex-wrap text-xs text-sub mt-3">
                <span>Экранов · {sum('screens')}</span>
                <span className={sum('crashes') ? 'text-destructive' : ''}>Сбоев · {sum('crashes')}</span>
                <span>Замечаний · {sum('issues')}</span>
                {!!failures && <span className="text-destructive">Ошибок проверки · {failures}</span>}
              </div>
            )}
          </article>
        )
      })}
      {modal?.action === 'new' && current && (
        <Modal title="Уже идёт проверка" onClose={close}>
          Дождитесь окончания текущей проверки, чтобы запустить следующую.
        </Modal>
      )}
      {modal?.action === 'new' && data && !current && (
        <StartCheck
          me={me}
          initialFile={modal.file}
          variants={data.variants}
          onClose={close}
          onStart={(body) => mutate(body, 'Проверка запущена')}
        />
      )}
      {modal?.action === 'details' && <Details report={modal.report} onClose={close} />}
      {modal?.action === 'remove' && (
        <Editor
          title="Удалить отчёт?"
          submit="Удалить"
          danger
          onClose={close}
          onSave={() => mutate({ remove: modal.report.id }, 'Отчёт удалён')}
        >
          <p>
            Отчёт для {modal.report.file} от {dt(modal.report.time)} будет удалён вместе со снимками. Сборка
            останется в библиотеке.
          </p>
        </Editor>
      )}
      {modal?.action === 'stop' && (
        <Editor
          title="Остановить проверку?"
          submit="Остановить"
          danger
          onClose={close}
          blocked={current?.id !== modal.report.id}
          onSave={async () => {
            await mutate({ stop: true, id: modal.report.id }, 'Запрошена остановка проверки')
            setStopping(modal.report.id)
          }}
        >
          <p>
            Панель остановит проверку {modal.report.file} на всех временных телефонах и удалит их. Уже
            собранные результаты останутся в отчёте.
          </p>
        </Editor>
      )}
    </section>
  )
}
