import { useRef, useState } from 'react'
import { UserRound } from 'lucide-react'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select'
import { useData } from './resources'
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
  open_app: 'Запуск приложения',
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
  all: { label: 'Все уровни', Icon: List, hint: 'Все события, включая предупреждения и ошибки' },
  info: { label: 'Инфо', Icon: Info, hint: 'Обычные действия и успешно завершённые операции' },
  warning: { label: 'Предупреждение', Icon: TriangleAlert, hint: 'События, которые требуют внимания' },
  error: { label: 'Ошибка', Icon: CircleAlert, hint: 'Операции, которые не удалось завершить' },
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
    <section className="calendar text-[13px]" aria-label="Календарь журнала">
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
    <section className="event-levels border-t px-3 py-3.5 text-[13px]" aria-label="Фильтр по уровню">
      <h2 className="mb-2 ml-2 font-medium">Уровень</h2>
      <div className="grid gap-1">
        {Object.entries(levels).map(([v, { label, Icon }]) => (
          <button
            key={v}
            className="row level-choice"
            type="button"
            aria-label={label}
            title={levels[v].hint}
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
function EventRows({ groups, now, filters, toggle }) {
  return Array.from(groups, ([day, rows]) => (
    <section className="panel overflow-hidden" key={day}>
      <div className="row border-b bg-[var(--field)] px-4 py-3 max-sm:px-3">
        <h2 className="font-medium">{formatDay(day, now)}</h2>
        <span className="ml-auto text-xs text-muted-foreground">{amount(rows.length)}</span>
      </div>
      <ul className="divide-y">
        {rows.map(({ at, name, level, title, actor, display }, idx) => {
          const { label, Icon, hint } = levels[level]
          return (
            <li key={at + '-' + idx} data-level={level} className="event-row">
              <time dateTime={new Date(at).toISOString()} className="tabular-nums text-muted-foreground">
                {clock.format(at)}
              </time>
              <button
                className={'event-level level-' + level}
                title={hint + (filters.level === level ? '. Показать все уровни' : '. Оставить этот уровень')}
                aria-label={'Уровень · ' + label}
                aria-pressed={filters.level === level}
                onClick={() => toggle('level', level)}
              >
                <Icon />
                <span>{label}</span>
              </button>
              <span className="event-name wrap-anywhere">{title}</span>
              <button
                className="event-device"
                title={name + (filters.target === name ? ' · Снять фильтр' : ' · Все действия с объектом')}
                aria-label={'Объект · ' + name}
                aria-pressed={filters.target === name}
                onClick={() => toggle('target', name)}
              >
                <span className="truncate">{name}</span>
              </button>
              <button
                className="event-who"
                title={[
                  display,
                  actor !== display && actor,
                  filters.actor === actor ? 'Все авторы' : 'Действия автора',
                ]
                  .filter(Boolean)
                  .join(' · ')}
                aria-label={'Автор · ' + display}
                aria-pressed={filters.actor === actor}
                onClick={() => toggle('actor', actor)}
              >
                <UserRound />
                <span className="truncate">{display}</span>
              </button>
            </li>
          )
        })}
      </ul>
    </section>
  ))
}

const defaults = { day: null, level: 'all', actor: '', target: '' }
const unknown = 'Без автора'
const normalized = (s) => s.toLocaleLowerCase('ru').replaceAll('ё', 'е')

export function Events({ events, me }) {
  const now = new Date()
  const [month, setMonth] = useState(() => firstOfMonth(now))
  const [filters, setFilters] = useState(defaults)
  const { day, level, actor, target } = filters
  const [query, setQuery] = useState('')
  const [expanded, setExpanded] = useState(false)
  const input = useRef(null)
  const [users] = useData(me.perms.includes('users') ? 'users' : null)
  const names = new Map((Array.isArray(users) ? users : [me]).map((u) => [u.name, u.display]))
  const displayName = (id) => names.get(id) || id
  const authors = new Set(events.map((e) => e.actor || unknown))
  if (actor) authors.add(actor)
  const terms = normalized(query.trim()).split(/\s+/)
  const counts = { all: 0, info: 0, warning: 0, error: 0 },
    days = new Map(),
    groups = new Map()
  const change = (key, value) => setFilters((prev) => ({ ...prev, [key]: value }))
  const toggle = (key, value) => change(key, filters[key] === value ? defaults[key] : value)
  const reset = () => {
    setQuery('')
    setMonth(firstOfMonth(now))
    setFilters(defaults)
    setExpanded(false)
    input.current?.focus({ preventScroll: true })
  }
  const chips = [
    ['day', day !== null && fullDate.format(day), 'дате'],
    ['level', level !== 'all' && levels[level].label, 'уровню'],
    ['actor', actor && displayName(actor), 'автору'],
    ['target', target, 'объекту'],
  ].filter(([, label]) => label)
  for (const entry of [...events].sort((a, b) => b.at - a.at)) {
    const who = entry.actor || unknown,
      name = entry.name || 'Панель'
    if ((actor && actor !== who) || (target && name !== target)) continue
    const severity = ['info', 'warning', 'error'].includes(entry.level)
      ? entry.level
      : entry.ok
        ? 'info'
        : 'error'
    const title =
      severity === 'warning' && entry.action === 'create'
        ? 'Телефон создан, прокси недоступен'
        : eventNames[entry.action] || entry.action
    const display = displayName(who)
    const text = normalized([name, title, who, display, levels[severity].label].join(' '))
    if (!terms.every((term) => text.includes(term))) continue
    const date = midnight(new Date(entry.at)),
      matches = level === 'all' || level === severity
    if (matches) days.set(date, (days.get(date) || 0) + 1)
    if (day !== null && day !== date) continue
    counts.all++
    counts[severity]++
    if (!matches) continue
    if (!groups.has(date)) groups.set(date, [])
    groups.get(date).push({ at: entry.at, title, level: severity, name, actor: who, display })
  }
  if (!events.length)
    return (
      <Empty
        icon={CalendarDays}
        title="Журнал пуст"
        text="Здесь появятся действия с телефонами, прокси и настройками панели."
      />
    )
  return (
    <section className="@container/journal" aria-label="История действий">
      <div className="event-layout">
        <div className="event-tools min-w-0">
          <div className="row">
            <div className="search min-w-0 flex-1">
              <Search className="size-4" />
              <input
                ref={input}
                id="query"
                aria-label="Поиск по журналу"
                placeholder="Поиск по журналу"
                title="Введите имя телефона, действие, автора или уровень"
                value={query}
                autoComplete="off"
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') query ? setQuery('') : input.current.blur()
                }}
              />
              {query ? (
                <IconButton
                  className="size-5"
                  icon={X}
                  label="Очистить поиск"
                  onClick={() => {
                    setQuery('')
                    input.current.focus()
                  }}
                />
              ) : (
                <kbd className="rounded border border-input px-1.5 font-sans text-xs max-sm:hidden">/</kbd>
              )}
            </div>
            <div className="event-author relative shrink-0">
              <Select value={actor || '*'} onValueChange={(v) => change('actor', v === '*' ? '' : v)}>
                <SelectTrigger aria-label="Автор действия" title={actor ? displayName(actor) : 'Все авторы'}>
                  <SelectValue>{actor ? displayName(actor) : 'Все авторы'}</SelectValue>
                </SelectTrigger>
                <SelectContent
                  position="popper"
                  collisionPadding={10}
                  align="end"
                  className="min-w-[min(270px,85vw)]!"
                >
                  <SelectItem value="*">Все авторы</SelectItem>
                  {[...authors]
                    .sort((a, b) => a.localeCompare(b, 'ru'))
                    .map((id) => (
                      <SelectItem key={id} value={id} className="wrap-anywhere">
                        {displayName(id)}
                        {displayName(id) !== id && ' · ' + id}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
              <UserRound className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            </div>
            <Button
              className="event-mobile"
              aria-label="Фильтры журнала"
              aria-controls="journal-filter"
              aria-expanded={expanded}
              icon={SlidersHorizontal}
              onClick={() => setExpanded(!expanded)}
            >
              <span className="@max-[625px]/journal:hidden">Фильтры</span>
            </Button>
          </div>
          {!!chips.length && (
            <div className="mt-2 flex flex-wrap gap-2">
              {chips.map(([key, label, desc]) => (
                <button
                  key={key}
                  className="log-chip max-w-full"
                  title={'Снять фильтр «' + label + '»'}
                  onClick={() => change(key, defaults[key])}
                  aria-label={'Снять фильтр по ' + desc}
                >
                  {key === 'day' && <CalendarDays />}
                  <span className="truncate">{label}</span>
                  <X />
                </button>
              ))}
              {(chips.length > 1 || query) && (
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
          className="panel log-sidebar"
          data-open={expanded}
        >
          <Calendar
            {...{ month, setMonth, now, selected: day, setSelected: (v) => change('day', v), counts: days }}
          />
          <LevelFilter {...{ level, setLevel: (v) => change('level', v), counts }} />
          <div className="event-mobile col-span-full border-t p-3">
            <Button variant="primary" className="w-full" onClick={() => setExpanded(false)}>
              Показать {amount(counts[level])}
            </Button>
          </div>
        </aside>
        <div className="log-rows grid min-w-0 content-start gap-3" aria-live="polite">
          {groups.size ? (
            <EventRows {...{ groups, now, filters, toggle }} />
          ) : (
            <Empty
              icon={CalendarDays}
              title="Записей не найдено"
              text="Измените запрос или выберите другие фильтры."
            >
              <Button onClick={reset}>Сбросить фильтры</Button>
            </Empty>
          )}
        </div>
      </div>
    </section>
  )
}
