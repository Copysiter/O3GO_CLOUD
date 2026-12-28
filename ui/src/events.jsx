import { useState } from 'react'
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  Info,
  List,
  Search,
  SlidersHorizontal,
  TriangleAlert,
  X,
} from './icons'
import { Button } from './ui/button'
import { IconButton } from './controls'
import { Empty } from './dashboard'
import { cn } from './ui/cn'

const eventNames = {
  restart: 'Перезапуск',
  record: 'Запись экрана',
  log: 'Журнал сети',
  screen: 'Размер экрана',
  accessibility: 'Специальные возможности',
  install: 'Установка из библиотеки',
  clear: 'Очистка приложения',
  meta: 'Настройки телефона',
  pool: 'Назначение прокси',
  country: 'Страна прокси',
  conditions: 'Условия тестирования',
  event: 'Тестовое событие',
  module: 'Модуль Root',
  apps: 'Открытие приложений',
  tap_text: 'Нажатие по надписи',
  create: 'Создание телефона',
  start: 'Включение',
  stop: 'Выключение',
  proxy: 'Настройка прокси',
  direct: 'Отключение прокси',
  check: 'Проверка прокси',
  reset: 'Сброс данных',
  delete: 'Удаление телефона',
  apk: 'Установка APK',
  text: 'Ввод текста',
  url: 'Открытие ссылки',
  code: 'Получение кода Google',
}

const levels = {
  all: { label: 'Все уровни', Icon: List },
  info: { label: 'Инфо', Icon: Info },
  warning: { label: 'Предупреждение', Icon: TriangleAlert },
  error: { label: 'Ошибка', Icon: CircleAlert },
}
const weekdays = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс']
const fullDate = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' })
const shortDate = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long' })
const clock = new Intl.DateTimeFormat('ru-RU', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
const monthName = new Intl.DateTimeFormat('ru-RU', { month: 'long' })
const plural = new Intl.PluralRules('ru-RU')
const amount = (n) =>
  n + ' ' + ({ one: 'запись', few: 'записи', many: 'записей' }[plural.select(n)] || 'записей')
// Local calendar dates must match the browser's clock, including across midnight and DST.
const midnight = (d) => +new Date(d.getFullYear(), d.getMonth(), d.getDate())
const firstOfMonth = (d) => new Date(d.getFullYear(), d.getMonth(), 1)
const pad = (n) => String(n).padStart(2, '0')
const dayId = (d) => [d.getFullYear(), pad(d.getMonth() + 1), pad(d.getDate())].join('-')
function formatDay(day, now) {
  const date = new Date(day)
  const title = date.getFullYear() === now.getFullYear() ? shortDate.format(date) : fullDate.format(date)
  if (day === midnight(now)) return 'Сегодня, ' + title
  if (day === +new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1)) return 'Вчера, ' + title
  return title
}
function Calendar({ now, month, setMonth, selected, setSelected, counts }) {
  const year = month.getFullYear(),
    m = month.getMonth()
  const offset = (month.getDay() + 6) % 7
  const daysInMonth = new Date(year, m + 1, 0).getDate()
  const length = Math.ceil((daysInMonth + offset) / 7) * 7
  const today = midnight(now)
  function pick(date) {
    setSelected(+date === selected ? null : +date)
    setMonth(firstOfMonth(date))
  }
  return (
    <section className="calendar" aria-label="Календарь журнала">
      <div className="row justify-between mb-3">
        <IconButton
          className="size-7"
          label="Предыдущий месяц"
          icon={ChevronLeft}
          onClick={() => setMonth(new Date(year, m - 1, 1))}
        />
        <h2 className="text-sm font-medium first-letter:uppercase" aria-live="polite">
          {monthName.format(month)} {year}
        </h2>
        <IconButton
          className="size-7"
          label="Следующий месяц"
          icon={ChevronRight}
          disabled={+month >= +firstOfMonth(now)}
          onClick={() => setMonth(new Date(year, m + 1, 1))}
        />
      </div>
      <div className="grid grid-cols-7 place-items-center gap-y-1">
        {weekdays.map((d) => (
          <span key={d} className="mb-1 text-[11px] text-muted-foreground" aria-hidden>
            {d}
          </span>
        ))}
        {Array.from({ length }, (_, i) => {
          const d = new Date(year, m, i - offset + 1),
            count = counts.get(+d) || 0
          return (
            <button
              type="button"
              className="day"
              data-day={dayId(d)}
              key={+d}
              data-other={d.getMonth() !== m}
              disabled={+d > today}
              aria-label={fullDate.format(d)}
              aria-current={+d === today ? 'date' : undefined}
              aria-pressed={selected === +d}
              title={fullDate.format(d) + ' · ' + amount(count)}
              onClick={() => pick(d)}
            >
              {d.getDate()}
              {count > 0 && <i aria-hidden />}
            </button>
          )
        })}
      </div>
      <div className="row mt-3 justify-between">
        <button
          className="calendar-link"
          aria-pressed={selected === null}
          onClick={() => {
            setSelected(null)
            setMonth(firstOfMonth(now))
          }}
        >
          Все даты
        </button>
        <button
          className="calendar-link"
          aria-pressed={selected === today}
          onClick={() => {
            setSelected(today)
            setMonth(firstOfMonth(now))
          }}
        >
          Сегодня
        </button>
      </div>
    </section>
  )
}

function LevelFilter({ level, setLevel, counts }) {
  return (
    <section className="border-t px-3 py-3.5" aria-label="Фильтр по уровню">
      <h2 className="mb-2 ml-2 font-medium">Уровень</h2>
      <div className="grid gap-1">
        {Object.entries(levels).map(([v, { label, Icon }]) => (
          <button
            key={v}
            className="row level-choice"
            type="button"
            aria-label={label}
            aria-pressed={level === v}
            onClick={() => setLevel(level === v ? 'all' : v)}
          >
            <Icon className={'level-' + v} />
            {label}
            <span className="ml-auto text-xs tabular-nums text-muted-foreground">{counts[v]}</span>
          </button>
        ))}
      </div>
    </section>
  )
}
function EventRows({ groups, now }) {
  return Array.from(groups, ([day, rows]) => (
    <section className="panel overflow-hidden" key={day}>
      <div className="row border-b bg-[var(--field)] px-4 py-3 max-sm:px-3">
        <h2 className="font-medium">{formatDay(day, now)}</h2>
        <span className="ml-auto text-xs text-muted-foreground">{amount(rows.length)}</span>
      </div>
      <ul className="divide-y">
        {rows.map(({ at, name, level, title, actor }, idx) => {
          const { label, Icon } = levels[level]
          return (
            <li key={at + '-' + idx} data-level={level} className="event-row">
              <time
                dateTime={new Date(at).toISOString()}
                className="tabular-nums text-xs text-muted-foreground"
              >
                {clock.format(at)}
              </time>
              <span className={'event-level level-' + level}>
                <Icon />
                {label}
              </span>
              <span className="event-name">{title}</span>
              <span className="event-device truncate text-sub" title={name}>
                {name}
                {actor && ' · ' + actor}
              </span>
            </li>
          )
        })}
      </ul>
    </section>
  ))
}

export function Events({ events }) {
  const now = new Date()
  const [selected, setSelected] = useState(null)
  const [month, setMonth] = useState(() => firstOfMonth(now))
  const [level, setLevel] = useState('all')
  const [query, setQuery] = useState('')
  const [expanded, setExpanded] = useState(false)
  const search = query.trim().toLocaleLowerCase('ru')
  const counts = { all: 0, info: 0, warning: 0, error: 0 },
    days = new Map(),
    groups = new Map()
  const reset = () => {
    setQuery('')
    setSelected(null)
    setMonth(firstOfMonth(now))
    setLevel('all')
  }
  const active = selected !== null || level !== 'all'
  for (const entry of events) {
    const severity = entry.level || (entry.ok ? 'info' : 'error')
    const title =
      severity === 'warning' && entry.action === 'create'
        ? 'Телефон создан, прокси недоступен'
        : eventNames[entry.action] || entry.action
    if (
      search &&
      !(entry.name + ' ' + title + ' ' + (entry.actor || '')).toLocaleLowerCase('ru').includes(search)
    )
      continue
    const day = midnight(new Date(entry.at)),
      matches = level === 'all' || level === severity
    if (matches) days.set(day, (days.get(day) || 0) + 1)
    if (selected !== null && day !== selected) continue
    counts.all++
    counts[severity]++
    if (!matches) continue
    if (!groups.has(day)) groups.set(day, [])
    groups.get(day).push({ ...entry, title, level: severity })
  }
  return (
    <div className="event-layout">
      <div className="event-tools">
        <div className="row">
          <div className="search !w-full flex-1">
            <Search className="!size-4" />
            <input
              id="query"
              aria-label="Поиск по журналу"
              placeholder="Поиск по телефону или действию"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') setQuery('')
              }}
            />
            {query ? (
              <IconButton className="size-5" icon={X} label="Очистить поиск" onClick={() => setQuery('')} />
            ) : (
              <kbd className="rounded border border-input px-1.5 font-sans text-xs max-sm:hidden">/</kbd>
            )}
          </div>
          <Button
            className="min-[850px]:hidden"
            aria-label="Фильтры журнала"
            aria-controls="journal-filter"
            aria-expanded={expanded}
            icon={SlidersHorizontal}
            onClick={() => setExpanded(!expanded)}
          >
            <span className="max-[450px]:hidden">{expanded ? 'Свернуть' : 'Фильтры'}</span>
          </Button>
        </div>
        {active && (
          <div className="mt-2 flex flex-wrap gap-2">
            {selected !== null && (
              <button
                className="log-chip"
                onClick={() => setSelected(null)}
                aria-label="Снять фильтр по дате"
              >
                <CalendarDays />
                {fullDate.format(selected)}
                <X />
              </button>
            )}
            {level !== 'all' && (
              <button
                className="log-chip"
                onClick={() => setLevel('all')}
                aria-label="Снять фильтр по уровню"
              >
                {levels[level].label}
                <X />
              </button>
            )}
            {selected !== null && level !== 'all' && (
              <button className="text-xs text-sub hover:text-foreground" onClick={reset}>
                Сбросить всё
              </button>
            )}
          </div>
        )}
      </div>
      <aside
        id="journal-filter"
        aria-label="Фильтры журнала"
        className={cn('panel log-sidebar', !expanded && 'max-[850px]:hidden')}
      >
        <Calendar {...{ month, setMonth, now, selected, setSelected, counts: days }} />
        <LevelFilter {...{ level, setLevel, counts }} />
        {expanded && (
          <div className="border-t p-3 min-[850px]:hidden">
            <Button variant="primary" className="w-full" onClick={() => setExpanded(false)}>
              Показать {amount(counts[level])}
            </Button>
          </div>
        )}
      </aside>
      <div className="log-rows grid min-w-0 content-start gap-3" aria-live="polite">
        {!events.length ? (
          <Empty
            icon={CalendarDays}
            title="Журнал пуст"
            text="Здесь появятся последние действия с телефонами и прокси."
          />
        ) : groups.size ? (
          <EventRows groups={groups} now={now} />
        ) : (
          <Empty icon={CalendarDays} title="Записей не найдено">
            <Button onClick={reset}>Сбросить фильтры</Button>
          </Empty>
        )}
      </div>
    </div>
  )
}
