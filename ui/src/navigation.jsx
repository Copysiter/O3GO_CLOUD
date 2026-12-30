import { useEffect, useRef, useState } from 'react'
import {
  Archive,
  BookOpen,
  Box,
  CalendarDays,
  Check,
  Clock,
  CodeXml,
  FlaskConical,
  Globe,
  History,
  KeyRound,
  Layers,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Pencil,
  Plus,
  Settings,
  Shield,
  Smartphone,
  Sun,
  UserRound,
  Users,
  X,
} from 'lucide-react'
import { IconButton, Segment } from './controls'
import { AccountMenu, Brand } from './auth'
import { pref, remember } from './api'

export const pages = {
  phones: [
    'Телефоны',
    Smartphone,
    'view',
    'Управление устройствами, запуск и выбор нескольких телефонов',
    'Устройства',
  ],
  templates: ['Шаблоны', Layers, 'view', 'Сохранённые конфигурации для создания телефонов'],
  archives: ['Архив', Archive, 'archive', 'Архивация, восстановление и удаление копий'],
  proxy: ['Прокси', Globe, 'proxy', 'Все адреса, проверка IP и назначение прокси телефонам', 'Все прокси'],
  pool: [
    'Свободные прокси',
    Check,
    'proxy',
    'Импорт, проверка и распределение свободных адресов',
    'Свободные',
  ],
  apps: ['Приложения', Box, 'view', 'Библиотека установочных файлов Android', 'Библиотека'],
  installed: ['Установленные приложения', Smartphone, 'apps', 'Приложения по устройствам', 'На телефонах'],
  checks: ['Проверки', FlaskConical, 'checks', 'Тестирование приложений на временных телефонах'],
  keys: ['Ключи API', KeyRound, 'api_keys', 'Права и лимиты внешних программ'],
  leases: ['Брони', Clock, 'api_keys', 'Телефоны, временно занятые программами'],
  requests: ['Журнал API', History, 'api_keys', 'История вызовов внешнего API'],
  users: ['Пользователи', Users, 'users', 'Учётные записи, доступ и смена паролей'],
  roles: ['Роли', Shield, 'users', 'Наборы разрешений для команды'],
  rights: ['Права доступа', KeyRound, 'users', 'Назначение разрешений ролям', 'Права'],
  events: ['Журнал', CalendarDays, 'view', 'События панели, предупреждения и ошибки'],
  doc: ['База знаний', BookOpen, '@admin', 'Сводка, инструкции, история и эксперименты', 'Документы'],
  note: ['Заметки', Pencil, '@admin', 'Общие записи администратора'],
  diary: ['Дневник', Clock, '@admin', 'История изменений проекта'],
  profile: ['Мой профиль', UserRound, null, 'Пароль и активные сеансы'],
}

const sections = [
  ['', [['phones', 'templates', 'archives'], ['proxy', 'pool'], ['apps', 'installed'], ['checks']]],
  [
    'Управление',
    [
      ['keys', 'leases', 'requests'],
      ['users', 'roles', 'rights', 'profile'],
      ['events'],
      ['doc'],
    ],
  ],
]
const descriptions = { checks: 'Тестирование приложений', events: 'История действий' }
const colors = ['#93b7f9', '#77cebf', '#f4c27e', '#c4a6ee', '#ed9999']
export const allowed = (me, id) => {
  const need = pages[id][2]
  if (need === '@admin') return me.role === 'admin'
  return !need || me.perms.includes(need)
}

export function phoneGroups(phones, savedGroups) {
  const counts = new Map(savedGroups.map((name) => [name, 0]))
  for (const phone of phones) {
    if (phone.group) counts.set(phone.group, (counts.get(phone.group) || 0) + 1)
  }
  const groups = [...counts].sort(([a], [b]) => a.localeCompare(b, 'ru'))
  return new Map(groups.map(([name, count], i) => [name, { count, color: colors[i % colors.length] }]))
}

export function Frame({ me, page, navigate, settings, groups, group, newGroup, archiveCount, children }) {
  const [fold, setFold] = useState(pref('sidebar', 'open') === 'closed')
  const [drawer, setDrawer] = useState(false)
  const [theme, setTheme] = useState(document.documentElement.classList.contains('dark') ? 'dark' : 'light')
  const menuButton = useRef(null)
  const rail = useRef(null)
  const change = (v) => {
    document.documentElement.classList.toggle('dark', v === 'dark')
    setTheme(v)
    remember('theme', v)
  }
  const go = (id, name) => {
    navigate(id, name)
    setDrawer(false)
  }
  useEffect(() => {
    if (!drawer) return
    const wide = matchMedia('(min-width: 861px)')
    const close = () => setDrawer(false)
    const esc = (e) => {
      if (e.key === 'Escape') close()
    }
    const trigger = menuButton.current
    rail.current.querySelector('button').focus()
    wide.addEventListener('change', close)
    window.addEventListener('keydown', esc)
    return () => {
      wide.removeEventListener('change', close)
      window.removeEventListener('keydown', esc)
      trigger?.focus({ preventScroll: true })
    }
  }, [drawer])
  const menu = sections.map(([title, areas]) => [
    title,
    areas
      .map((ids) => ({
        area: ids[0],
        tabs: ids.filter((id) => allowed(me, id)),
      }))
      .filter(({ tabs }) => tabs.length),
  ])
  const areas = menu.flatMap(([, items]) => items)
  const tabs = areas.find(({ tabs }) => tabs.includes(page))?.tabs || []
  const first = areas[0]?.tabs[0] || 'profile'
  const home = (className) => (
    <button
      className={className}
      title="На главную"
      aria-label="cloudephones, на главную"
      onClick={() => go(first)}
    >
      <Brand />
    </button>
  )
  return (
    <div className={'workspace' + (fold ? ' folded' : '') + (drawer ? ' expanded' : '')}>
      {drawer && <button aria-label="Закрыть меню" className="veil" onClick={() => setDrawer(false)} />}
      <aside ref={rail} className="rail" aria-label="Разделы" id="sections">
        <div className="row rail-brand">
          {home('rail-home')}
          <IconButton icon={X} className="mobile-toggle" label="Закрыть" onClick={() => setDrawer(false)} />
        </div>
        <nav aria-label="Основное меню">
          {menu.map(([title, areas]) => {
            const links = areas.filter(({ tabs }) => tabs[0] !== 'profile')
            if (!links.length) return null
            return (
              <div key={title} className="side-section">
                {title && <div className="side-caption">{title}</div>}
                {links.map(({ area, tabs }) => {
                  const [name, Icon, , hint] = pages[area]
                  const label = area === 'keys' ? 'API' : name
                  const Symbol = area === 'keys' ? CodeXml : Icon
                  return (
                    <button
                      key={area}
                      aria-label={label}
                      title={label + ' · ' + hint}
                      aria-current={tabs.includes(page) ? 'page' : undefined}
                      onClick={() => go(tabs[0])}
                    >
                      <Symbol />
                      <span>{label}</span>
                    </button>
                  )
                })}
              </div>
            )
          })}
          {allowed(me, 'phones') && (
            <div className="side-section group-section">
              <div className="side-caption">
                Группы
                {newGroup && (
                  <IconButton
                    icon={Plus}
                    label="Создать группу телефонов"
                    onClick={() => {
                      setDrawer(false)
                      newGroup()
                    }}
                  />
                )}
              </div>
              {[...groups].map(([name, { count, color }]) => (
                <button
                  key={name}
                  title={'Показать телефоны группы «' + name + '»'}
                  aria-label={'Группа ' + name}
                  aria-pressed={group === name}
                  onClick={() => go('phones', group === name ? '' : name)}
                >
                  <i className="group-mark" style={{ background: color }} />
                  <span className="truncate">{name}</span>
                  <small>{count}</small>
                </button>
              ))}
              {!groups.size && <span className="group-empty">Нет групп</span>}
            </div>
          )}
        </nav>
        <div className="rail-bottom">
          <button
            onClick={() => {
              setFold(!fold)
              remember('sidebar', fold ? 'open' : 'closed')
            }}
            aria-label={fold ? 'Развернуть меню' : 'Свернуть меню'}
            title={fold ? 'Развернуть меню' : 'Свернуть меню'}
          >
            {fold ? <PanelLeftOpen /> : <PanelLeftClose />}
            <span>Свернуть меню</span>
          </button>
        </div>
      </aside>
      <div className="workspace-main" inert={drawer}>
        <header className="bar">
          <div className="shell row">
            <button
              type="button"
              ref={menuButton}
              className="square mobile-toggle"
              aria-label="Меню"
              aria-expanded={drawer}
              aria-controls="sections"
              title="Открыть меню"
              onClick={() => setDrawer(true)}
            >
              <Menu />
            </button>
            {home('mobile-name')}
            <nav className="row subnav" aria-label="Подразделы">
              {descriptions[page] ? (
                <span className="crumb" title={pages[page][3]}>
                  {descriptions[page]}
                </span>
              ) : (
                tabs.map((id) => {
                  const [name, Icon, , hint, tab = name] = pages[id]
                  return (
                    <button
                      key={id}
                      title={hint}
                      aria-label={tab}
                      className="tab"
                      aria-current={id === page ? 'page' : undefined}
                      onClick={() => go(id)}
                    >
                      <Icon />
                      {tab}
                      {id === 'archives' && archiveCount != null && <small>{archiveCount}</small>}
                    </button>
                  )
                })
              )}
            </nav>
            <div className="row ml-auto header-options">
              <Segment
                className="theme"
                value={theme}
                items={[
                  ['light', 'Светлая тема', Sun],
                  ['dark', 'Тёмная тема', Moon],
                ]}
                onChange={change}
                label="Тема"
              />
              <IconButton icon={Settings} label="Настройки" onClick={settings} />
              <span className="header-separator" />
              <AccountMenu me={me} navigate={go} />
            </div>
          </div>
        </header>
        {children}
      </div>
    </div>
  )
}
