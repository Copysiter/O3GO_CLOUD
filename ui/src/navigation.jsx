import { useEffect, useState } from 'react'
import {
  Archive,
  BookOpen,
  Boxes,
  CalendarDays,
  FileText,
  FlaskConical,
  Globe2,
  KeyRound,
  LayoutTemplate,
  List,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  Smartphone,
  Sun,
  Users,
  X,
} from 'lucide-react'
import { IconButton, Segment } from './controls'
import { AccountMenu } from './auth'
import { pref, remember } from './api'

export const pages = {
  phones: ['Телефоны', Smartphone, 'view', 'Управление устройствами, запуск и выбор нескольких телефонов'],
  templates: ['Шаблоны', LayoutTemplate, 'view', 'Сохранённые конфигурации для создания телефонов'],
  archives: ['Архив', Archive, 'archive', 'Архивация, восстановление и удаление копий'],
  proxy: ['Подключения', Globe2, 'proxy', 'Проверка IP и настройка подключения каждого телефона'],
  pool: ['Список прокси', List, 'proxy', 'Импорт, проверка и распределение свободных адресов'],
  apps: ['Приложения', Boxes, 'view', 'Библиотека установочных файлов Android'],
  checks: ['Проверки', FlaskConical, 'checks', 'Тестирование приложений на временных телефонах'],
  keys: ['Ключи API', KeyRound, 'api_keys', 'Права и лимиты внешних программ'],
  leases: ['Аренды', KeyRound, 'api_keys', 'Телефоны, временно занятые программами'],
  requests: ['Запросы', List, 'api_keys', 'История вызовов внешнего API'],
  events: ['Журнал', CalendarDays, 'view', 'События панели, предупреждения и ошибки'],
  users: ['Пользователи', Users, 'users', 'Учётные записи, доступ и смена паролей'],
  roles: ['Роли', Users, 'users', 'Наборы разрешений для команды'],
  rights: ['Права', Users, 'users', 'Назначение разрешений ролям'],
  doc: ['Документация', BookOpen, 'view', 'Руководства по работе с панелью'],
  note: ['Заметки', FileText, 'view', 'Общие записи команды'],
  diary: ['Дневник', CalendarDays, 'view', 'История изменений проекта'],
  profile: ['Профиль', Users, null, 'Пароль и активные сеансы'],
}
const groups = [
  ['Телефоны', ['phones', 'templates', 'archives']],
  ['Прокси', ['proxy', 'pool']],
  ['Приложения', ['apps', 'checks']],
  ['API', ['keys', 'leases', 'requests']],
  ['Журнал', ['events']],
  ['Пользователи', ['users', 'roles', 'rights']],
  ['Знания', ['doc', 'note', 'diary']],
]
export const allowed = (me, id) => !pages[id][2] || me.perms.includes(pages[id][2])
export function Frame({ me, page, navigate, settings, children }) {
  const [fold, setFold] = useState(pref('sidebar', 'open') === 'closed')
  const [drawer, setDrawer] = useState(false)
  const [theme, setTheme] = useState(document.documentElement.classList.contains('dark') ? 'dark' : 'light')
  const change = (v) => {
    document.documentElement.classList.toggle('dark', v === 'dark')
    setTheme(v)
    remember('theme', v)
  }
  const go = (id) => {
    navigate(id)
    setDrawer(false)
  }
  useEffect(() => {
    const esc = (e) => {
      if (e.key === 'Escape') setDrawer(false)
    }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [])
  const menu = groups
    .map(([label, ids]) => [label, ids.filter((id) => allowed(me, id))])
    .filter(([, ids]) => ids.length)
  const tabs = menu.find(([, ids]) => ids.includes(page))?.[1] || []
  const first = menu[0]?.[1][0] || 'profile'
  return (
    <div className={'workspace' + (fold ? ' folded' : '') + (drawer ? ' expanded' : '')}>
      {drawer && <button aria-label="Закрыть меню" className="veil" onClick={() => setDrawer(false)} />}
      <aside className="rail" aria-label="Разделы">
        <div className="row rail-brand">
          <button title="На главную" className="row brand" onClick={() => go(first)}>
            <svg className="brand-mark" viewBox="0 0 44 38" aria-hidden>
              <path d="M8.2 7.6A5 5 0 0 1 13 4h7.6l-7.9 29H5.4A3.5 3.5 0 0 1 2 28.6z" fill="#648cec" />
              <path
                d="M21.2 7.6A5 5 0 0 1 26 4h12.5a3.5 3.5 0 0 1 3.4 4.4l-5.8 21a5 5 0 0 1-4.8 3.6H14.2z"
                fill="var(--blue)"
              />
            </svg>
            <span>cloudephones</span>
          </button>
          <IconButton icon={X} className="mobile-toggle" label="Закрыть" onClick={() => setDrawer(false)} />
        </div>
        <nav aria-label="Основное меню">
          {menu.map(([label, ids]) => {
            const [, Icon, , hint] = pages[ids[0]]
            return (
              <button
                key={label}
                aria-label={label}
                title={hint}
                aria-current={ids.includes(page) ? 'page' : undefined}
                onClick={() => go(ids[0])}
              >
                <Icon />
                <span>{label}</span>
              </button>
            )
          })}
        </nav>
        <div className="rail-bottom">
          <button
            onClick={() => {
              setFold(!fold)
              remember('sidebar', fold ? 'open' : 'closed')
            }}
            title={fold ? 'Развернуть меню' : 'Свернуть меню'}
          >
            {fold ? <PanelLeftOpen /> : <PanelLeftClose />}
            <span>Свернуть меню</span>
          </button>
        </div>
      </aside>
      <div className="workspace-main">
        <header className="bar">
          <div className="shell row">
            <IconButton className="mobile-toggle" label="Меню" icon={Menu} onClick={() => setDrawer(true)} />
            <nav className="row subnav" aria-label="Подразделы">
              {tabs.length > 1 &&
                tabs.map((id) => (
                  <button
                    key={id}
                    title={pages[id][3]}
                    className="tab"
                    aria-current={id === page ? 'page' : undefined}
                    onClick={() => go(id)}
                  >
                    {id === 'phones' ? 'Устройства' : pages[id][0]}
                  </button>
                ))}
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
              <AccountMenu me={me} navigate={go} />
            </div>
          </div>
        </header>
        {children}
      </div>
    </div>
  )
}
