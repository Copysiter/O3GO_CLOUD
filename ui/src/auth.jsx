import { Fragment, useEffect, useId, useState } from 'react'
import {
  Check,
  ChevronDown,
  ChevronRight,
  Eye,
  EyeOff,
  KeyRound,
  LockKeyhole,
  LogIn,
  LogOut,
  Moon,
  Pencil,
  Plus,
  Search,
  ShieldCheck,
  ShieldPlus,
  SlidersHorizontal,
  Sun,
  Trash2,
  UserRound,
  UserRoundPlus,
  Users,
  X,
} from 'lucide-react'
import { Records, Record, Cell, RecordActions } from './records'
import { Button } from './ui/button'
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuItem,
} from './ui/dropdown'
import { IconButton, Choice, Field, Message, Modal, Toggle, Toast } from './controls'
import { api, remember } from './api'

function refreshSession() {
  window.dispatchEvent(new Event('cp:auth'))
}

export function AuthGate({ children }) {
  const [me, setMe] = useState()
  const [error, setError] = useState('')
  useEffect(() => {
    let controller
    async function refresh() {
      controller?.abort()
      controller = new AbortController()
      const { signal } = controller
      try {
        const data = await api('me', undefined, signal)
        if (signal.aborted) return
        if (data.authenticated === false) setMe(null)
        else if (data.name && data.role && Array.isArray(data.perms))
          setMe((prev) => (JSON.stringify(data) === JSON.stringify(prev) ? prev : data))
        else throw new Error('Панель не подтвердила вход')
        setError('')
      } catch (err) {
        if (!signal.aborted) setError(err.message)
      }
    }
    const visible = () => {
      if (!document.hidden) refresh()
    }
    refresh()
    const timer = setInterval(visible, 60000)
    document.addEventListener('visibilitychange', visible)
    window.addEventListener('cp:auth', refresh)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', visible)
      window.removeEventListener('cp:auth', refresh)
      controller?.abort()
    }
  }, [])
  if (error)
    return (
      <div className="account-wait">
        <Message error>{error}</Message>
        <Button onClick={refreshSession}>Повторить</Button>
      </div>
    )
  if (me === undefined)
    return (
      <div className="account-wait">
        <Message>Проверяем вход…</Message>
      </div>
    )
  if (!me || me.must_change) return <Login key={me?.name || ''} me={me} />
  return <Fragment key={me.name}>{children(me)}</Fragment>
}

export function Brand() {
  return (
    <span className="row brand">
      <svg className="brand-mark" viewBox="0 0 44 38" fill="none" aria-hidden>
        <path d="M8.2 7.6A5 5 0 0 1 13 4h7.6l-7.9 29H5.4A3.5 3.5 0 0 1 2 28.6z" fill="#648cec" />
        <path
          d="M21.2 7.6A5 5 0 0 1 26 4h12.5a3.5 3.5 0 0 1 3.4 4.4l-5.8 21a5 5 0 0 1-4.8 3.6H14.2z"
          fill="var(--blue)"
        />
        <path d="M24.4 28.3h4.8" stroke="var(--bar)" strokeWidth="2.15" strokeLinecap="round" />
      </svg>
      <span>cloudephones</span>
    </span>
  )
}

function Illustration() {
  return (
    <div className="auth-visual">
      <Brand />
      <svg className="auth-art" viewBox="0 0 640 580" fill="none" aria-hidden="true">
        <defs>
          <pattern id="authMesh" width="22" height="22" patternUnits="userSpaceOnUse">
            <circle cx="2" cy="2" r="1.1" fill="var(--art-mesh)" opacity=".25" />
          </pattern>
          <clipPath id="screenMask">
            <rect width="161" height="325" rx="22" />
          </clipPath>
          <g id="wirephone" stroke="var(--art-outline)" strokeWidth="1.25">
            <rect y="6" x="5" width="170" height="335" rx="26" fill="var(--art-side)" />
            <rect width="170" height="335" rx="26" fill="var(--art-rear)" />
            <rect x="7" y="7" width="156" height="321" rx="20" strokeOpacity=".44" />
            <path d="M66 20h38M61 315h48" strokeWidth="4" strokeLinecap="round" />
            <rect
              x="25"
              y="228"
              width="120"
              height="27"
              rx="13"
              fill="#77849c"
              fillOpacity=".26"
              strokeOpacity=".6"
            />
            <g fill="#7f8ea7" stroke="none">
              <circle cx="39" cy="281" r="12" />
              <circle cx="85" cy="281" r="12" />
              <circle cx="131" cy="281" r="12" />
            </g>
            <circle cx="85" cy="114" r="37" fill="#8496b5" fillOpacity=".14" />
            <path d="M85 90v24l15 8" strokeLinecap="round" strokeWidth="4" />
          </g>
        </defs>
        <circle cx="320" cy="294" r="272" fill="url(#authMesh)" />
        <g stroke="var(--art-orbit)" strokeWidth="1.25">
          <ellipse cx="320" cy="312" rx="285" ry="153" transform="rotate(-23 320 312)" strokeOpacity=".34" />
          <ellipse
            cx="320"
            cy="312"
            rx="307"
            ry="179"
            transform="rotate(-23 320 312)"
            strokeOpacity=".44"
            strokeDasharray="4 7"
          />
          <path d="M110 101v30m-15-15h30M538 434v24m-12-12h24" strokeWidth="2.5" strokeLinecap="round" />
          <circle cx="569" cy="187" r="5" fill="var(--art-dot)" />
          <circle cx="144" cy="443" r="4" fill="var(--art-speck)" />
        </g>
        <use href="#wirephone" transform="translate(67 227) rotate(-17) scale(.77)" opacity=".74" />
        <use href="#wirephone" transform="translate(435 94) rotate(17) scale(.81)" opacity=".9" />
        <g transform="translate(181 124) rotate(-11 100 180) skewY(-6) scale(1.22)">
          <rect
            x="7"
            y="8"
            width="179"
            height="344"
            rx="29"
            fill="#434e63"
            stroke="#8491a4"
            strokeWidth="1.25"
          />
          <path d="M185 78v32m0 14v20" stroke="#d7e0ee" strokeWidth="3" strokeLinecap="round" />
          <rect width="179" height="344" rx="29" fill="#171b23" stroke="var(--art-rim)" strokeWidth="3" />
          <g transform="translate(9 9)" clipPath="url(#screenMask)">
            <rect width="161" height="325" fill="#788fc3" />
            <path d="M-50 150Q75 224 220 70v300H-50" fill="#b4d7e8" opacity=".47" />
            <path d="M-24 117Q129 168 183 311v40H-30" fill="#50679b" />
            <path d="M-20 240Q71 186 172 217v125H-20" fill="#26334f" opacity=".68" />
            <circle cx="80" cy="13" r="4" fill="#222835" />
            <g transform="translate(39 66) scale(1.9)">
              <path d="M8 8a5 5 0 0 1 5-4h8l-8 29H5a3 3 0 0 1-3-4z" fill="#cedfff" />
              <path d="M22 8a5 5 0 0 1 5-4h12a3.5 3.5 0 0 1 3 4l-6 21a5 5 0 0 1-5 4H15z" fill="white" />
              <path d="M25 28h5" stroke="#7097ea" strokeWidth="2.5" strokeLinecap="round" />
            </g>
            <g fill="#dbe9ff">
              <circle cx="26" cy="232" r="13" />
              <circle cx="62" cy="232" r="13" />
              <circle cx="98" cy="232" r="13" />
              <circle cx="134" cy="232" r="13" />
            </g>
            <g stroke="#4869ac" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="m22 227 9 10m-9 0 9-10M56 228h12v8h-12zM130 228h8v8h-8z" />
              <circle cx="98" cy="232" r="5" />
            </g>
            <rect x="12" y="260" width="137" height="28" fill="#202c40" rx="14" />
            <circle cx="27" cy="273" r="5" stroke="#c6dcff" strokeWidth="1.8" />
            <path
              d="m31 277 4 4m93-9v5m4-8v10m4-7v5"
              stroke="#c6dcff"
              strokeWidth="1.7"
              strokeLinecap="round"
            />
            <path d="M59 314h43" stroke="white" strokeWidth="3" strokeLinecap="round" />
          </g>
        </g>
        <g transform="translate(404 307) rotate(9)">
          <path
            d="M55 8 105 27v33q0 49-50 71Q5 109 5 60V27Z"
            fill="#4c918d"
            stroke="var(--art-seal-edge)"
            strokeWidth="1.5"
          />
          <path
            d="M50 0 100 19v33q0 49-50 71Q0 101 0 52V19Z"
            fill="var(--art-seal)"
            stroke="var(--art-seal-line)"
            strokeWidth="2"
          />
          <path
            d="m30 59 14 14 27-32"
            stroke="#244d51"
            strokeWidth="8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>
        <g fill="var(--art-cloud)" stroke="var(--art-cloud-line)" strokeWidth="1.6">
          <path d="M426 99q-20 0-20-20a20 20 0 0 1 20-20 29 29 0 0 1 56-3q24-2 24 22 0 21-23 21Z" />
          <path d="M97 390a16 16 0 0 1 2-32 24 24 0 0 1 46-3c26 0 26 35 0 35Z" />
        </g>
      </svg>
      <div className="auth-caption">
        Облачные телефоны <span>·</span> Локальная панель
      </div>
    </div>
  )
}

function TextField({ name, label, ...props }) {
  const id = useId()
  return (
    <Field label={label} id={id}>
      <input className="control" required name={name} id={id} maxLength={80} {...props} />
    </Field>
  )
}
function Password({ name, label, fresh = false }) {
  const id = useId()
  const [visible, toggle] = useState(false)
  return (
    <Field label={label} id={id}>
      <div className="pwd">
        <input
          className="control"
          id={id}
          name={name}
          type={visible ? 'text' : 'password'}
          required
          maxLength={200}
          minLength={fresh ? 15 : undefined}
          placeholder={fresh ? 'Не менее 15 знаков' : 'Введите пароль'}
          autoComplete={fresh ? 'new-password' : 'current-password'}
        />
        <IconButton
          icon={visible ? EyeOff : Eye}
          label={visible ? 'Скрыть пароль' : 'Показать пароль'}
          onClick={() => toggle(!visible)}
        />
      </div>
    </Field>
  )
}
function NewPassword({ temporary }) {
  return (
    <>
      <Password fresh name="password" label={temporary ? 'Временный пароль' : 'Новый пароль'} />
      <Password fresh name="again" label="Повторите пароль" />
    </>
  )
}
async function logout() {
  await api('logout', {})
  refreshSession()
}
function formValues(form) {
  const values = Object.fromEntries(new FormData(form))
  if (values.again !== undefined && values.password !== values.again) throw new Error('Пароли не совпадают')
  delete values.again
  return values
}
function Login({ me }) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [dark, setDark] = useState(document.documentElement.classList.contains('dark'))
  function changeTheme() {
    setDark(!dark)
    document.documentElement.classList.toggle('dark', !dark)
    remember('theme', !dark ? 'dark' : 'light')
  }
  useEffect(() => {
    document.title = 'cloudephones · Вход в панель'
  }, [])
  async function submit(event) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const data = formValues(event.currentTarget)
      if (me) await api('account/password', { old: data.old, new: data.password })
      else await api('login', data)
      refreshSession()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <main id="login">
      <Illustration />
      <div className="auth-panel">
        <div className="auth-corner">
          <span className="auth-brand-small">
            <Brand />
          </span>
          <IconButton
            icon={dark ? Sun : Moon}
            label={dark ? 'Светлая тема' : 'Тёмная тема'}
            onClick={changeTheme}
          />
        </div>
        <form id="loginForm" onSubmit={submit}>
          <div>
            <h1>{me ? 'Смена пароля' : 'Вход в панель'}</h1>
            <p className="muted text-sub">
              {me ? 'Замените временный пароль, чтобы продолжить.' : 'Введите данные своей учётной записи'}
            </p>
          </div>
          {me ? (
            <>
              <input name="username" autoComplete="username" type="hidden" value={me.name} />
              <Password name="old" label="Временный пароль" />
              <NewPassword />
            </>
          ) : (
            <>
              <TextField
                name="login"
                label="Логин"
                placeholder="Имя пользователя"
                maxLength={32}
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
              />
              <Password name="password" label="Пароль" />
            </>
          )}
          <Message error>{error}</Message>
          <Button type="submit" variant="primary" disabled={busy}>
            {busy ? 'Подождите…' : me ? 'Сменить пароль' : 'Войти'}
          </Button>
          {me && (
            <Button
              variant="ghost"
              icon={LogOut}
              disabled={busy}
              onClick={() => logout().catch((err) => setError(err.message))}
            >
              Выйти
            </Button>
          )}
        </form>
      </div>
    </main>
  )
}

function Identity({ title, subtitle, icon: Icon }) {
  return (
    <div className="row !gap-3">
      <span className="account-avatar">{Icon ? <Icon /> : title.charAt(0).toUpperCase()}</span>
      <div className="min-w-0">
        <div className="font-medium break-words">{title}</div>
        <div className="account-hint">{subtitle}</div>
      </div>
    </div>
  )
}
export function AccountMenu({ me, navigate }) {
  const [error, setError] = useState(null)
  const display = me.display || me.name
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          className="row account-trigger"
          title={display + ' · ' + me.role_title}
          aria-label={'Меню пользователя · ' + display}
        >
          <span className="account-avatar">{display.charAt(0).toUpperCase()}</span>
          <span className="account-details">
            <strong className="truncate">{display === me.role_title ? me.name : display}</strong>
            <small className="truncate">{me.role_title}</small>
          </span>
          <ChevronDown />
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          sideOffset={7}
          className="phone-menu w-[245px]"
          collisionPadding={10}
        >
          <DropdownMenuLabel>
            <Identity title={display} subtitle={me.role_title} />
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => navigate('profile')}>
            <UserRound />
            Мой профиль
          </DropdownMenuItem>
          {me.perms.includes('users') && (
            <DropdownMenuItem onSelect={() => navigate('users')}>
              <Users />
              Пользователи
            </DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem
            variant="destructive"
            onSelect={() => logout().catch((err) => setError({ text: err.message, error: true }))}
          >
            <LogOut />
            Выйти
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <Toast notice={error} onClose={() => setError(null)} />
    </>
  )
}

const headings = {
  users: ['Пользователи', 'Добавить пользователя', UserRoundPlus],
  roles: ['Роли', 'Создать роль', ShieldPlus],
  rights: ['Права доступа', 'Добавить право', Plus],
  profile: ['Мой профиль'],
}
const collection = { users: 'users', roles: 'roles', rights: 'permissions' }
const subjects = { users: 'пользователя', roles: 'роль', rights: 'право' }
const date = (value) =>
  value
    ? new Date(value * 1000).toLocaleString('ru-RU', { dateStyle: 'short', timeStyle: 'short' })
    : 'Ещё не входил'
const canEdit = (me, role) =>
  me.role === 'admin' ||
  (role &&
    role.name !== 'admin' &&
    role.name !== me.role &&
    role.perms.every((p) => me.perms.includes(p) && p !== 'users'))

function UserList({ data, me, open }) {
  const [filter, setFilter] = useState('')
  const users = data.users.filter((user) =>
    (user.name + ' ' + user.display).toLowerCase().includes(filter.trim().toLowerCase())
  )
  return (
    <>
      <div className="account-search">
        <Search />
        <input
          className="control"
          type="search"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          aria-label="Поиск пользователей"
          placeholder="Найти по имени или логину"
        />
      </div>
      {users.length ? (
        <Records
          headings={['Пользователь', 'Роль', 'Доступ', 'Последний вход', 'Действия']}
          columns="@min-[900px]/records:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)_minmax(0,1fr)_170px_155px]"
        >
          {users.map((user) => {
            const mine = user.name === me.name
            const role = data.roles.find((r) => r.name === user.role)
            const status = !user.enabled ? 'Заблокирован' : user.must_change ? 'Временный пароль' : 'Активен'
            return (
              <Record
                key={user.name}
                identity={<Identity title={user.display} subtitle={user.name + (mine ? ' · Вы' : '')} />}
                fields={
                  <>
                    <Cell>
                      {role ? (
                        <button
                          type="button"
                          className="role-lookup"
                          title={'Посмотреть права роли «' + role.title + '»'}
                          aria-haspopup="dialog"
                          onClick={() => open('inspect', role)}
                        >
                          <span>{role.title}</span>
                          <ChevronRight />
                        </button>
                      ) : (
                        user.role
                      )}
                    </Cell>
                    <Cell className="@max-[900px]/records:justify-self-end">
                      <span
                        className={
                          'tag ' +
                          (!user.enabled ? 'text-destructive' : user.must_change ? 'level-warning' : 'online')
                        }
                      >
                        {status}
                      </span>
                    </Cell>
                    <Cell className="text-muted-foreground tabular-nums @max-[900px]/records:col-span-full @max-[900px]/records:flex @max-[900px]/records:justify-between @max-[900px]/records:text-[13px]">
                      <span className="@min-[900px]/records:hidden">Последний вход</span>
                      <span>{date(user.last_login)}</span>
                    </Cell>
                  </>
                }
                actions={
                  mine ? (
                    <Button
                      aria-label="Профиль"
                      variant="ghost"
                      icon={UserRound}
                      onClick={() => open('profile')}
                    >
                      <span className="@max-[400px]/records:hidden">Профиль</span>
                    </Button>
                  ) : canEdit(me, role) ? (
                    <RecordActions
                      label={'Действия с пользователем ' + user.name}
                      items={[
                        {
                          text: 'Изменить пользователя ' + user.name,
                          short: 'Изменить',
                          icon: Pencil,
                          onSelect: () => open('edit', user),
                        },
                        {
                          text: 'Сбросить пароль ' + user.name,
                          short: 'Сбросить пароль',
                          icon: KeyRound,
                          onSelect: () => open('password', user),
                        },
                        {
                          text: 'Удалить пользователя ' + user.name,
                          short: 'Удалить пользователя',
                          icon: Trash2,
                          danger: true,
                          onSelect: () => open('remove', user),
                        },
                      ]}
                    />
                  ) : (
                    <LockKeyhole aria-label="Управляет администратор" />
                  )
                }
              />
            )
          })}
        </Records>
      ) : (
        <p className="panel text-sub p-6 text-center">Пользователи не найдены</p>
      )}
    </>
  )
}

function RoleList({ data, me, open }) {
  return (
    <div className="account-cards">
      {data.roles.map((role) => {
        const used = data.users.filter((user) => user.role === role.name).length
        const editable = !role.builtin && canEdit(me, role)
        return (
          <section className="panel account-card" key={role.name}>
            <div className="row justify-between">
              <Identity icon={ShieldCheck} title={role.title} subtitle={role.name} />
              {editable ? (
                <IconButton
                  icon={Trash2}
                  label={used ? 'Сначала назначьте пользователям другую роль' : 'Удалить роль ' + role.title}
                  disabled={!!used}
                  onClick={() => open('remove', role)}
                />
              ) : (
                <LockKeyhole aria-label="Роль защищена" />
              )}
            </div>
            <div className="row justify-between border-t pt-4">
              <span className="text-sub">Пользователи</span>
              {used}
            </div>
            <div className="row justify-between">
              <span className="text-sub">Права доступа</span>
              {role.perms.length} из {data.rights.length}
            </div>
            <div className="account-bars">
              {data.rights.map((right) => (
                <span
                  key={right.name}
                  title={right.title + (role.perms.includes(right.name) ? ' · Разрешено' : ' · Запрещено')}
                  data-on={role.perms.includes(right.name)}
                />
              ))}
            </div>
            <Button
              icon={editable ? SlidersHorizontal : Eye}
              onClick={() => open(editable ? 'edit' : 'inspect', role)}
            >
              {editable ? 'Изменить права' : 'Посмотреть права'}
            </Button>
          </section>
        )
      })}
    </div>
  )
}

function RightList({ data, me, open }) {
  return (
    <section className="panel account-list">
      <div className="account-line right-line account-head">
        <span>Право</span>
        <span>Роли</span>
      </div>
      {data.rights.map((right) => (
        <div className="account-line right-line" key={right.name}>
          <Identity title={right.title} subtitle={right.name} icon={right.builtin ? LockKeyhole : KeyRound} />
          <div className="account-hint">
            {data.roles
              .filter((r) => r.perms.includes(right.name))
              .map((r) => r.title)
              .join(', ')}
          </div>
          <div className="account-actions row">
            {right.builtin || me.role !== 'admin' ? (
              <span className="account-hint">{right.builtin ? 'Системное' : 'Пользовательское'}</span>
            ) : (
              <>
                <IconButton
                  icon={Pencil}
                  label={'Изменить право ' + right.name}
                  onClick={() => open('edit', right)}
                />
                <IconButton
                  icon={Trash2}
                  label={'Удалить право ' + right.name}
                  onClick={() => open('remove', right)}
                />
              </>
            )}
          </div>
        </div>
      ))}
    </section>
  )
}

function Profile({ data, me, open }) {
  return (
    <div className="account-cards account-profile">
      <section className="panel account-card">
        <div className="row justify-between">
          <Identity title={me.display || me.name} subtitle={me.name} />
          <IconButton icon={Pencil} label="Изменить имя" onClick={() => open('edit', me)} />
        </div>
        <div className="row justify-between border-t pt-4">
          <span className="text-sub">Роль</span>
          {me.role_title}
        </div>
        <Button icon={ShieldCheck} onClick={() => open('inspect', me)}>
          Мои права ({data.rights.length})
        </Button>
      </section>
      <section className="panel account-card">
        <Identity
          icon={LockKeyhole}
          title="Безопасность"
          subtitle={'Последний вход · ' + date(me.last_login)}
        />
        <Button icon={KeyRound} onClick={() => open('password', me)}>
          Изменить пароль
        </Button>
        <Button icon={LogOut} variant="ghost" onClick={() => open('revoke', me)}>
          Завершить другие сеансы
        </Button>
      </section>
    </div>
  )
}

function Editor({ page, dialog: { action, item }, data, me, close, done }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const roles = data.roles?.filter((r) => canEdit(me, r))
  const [role, setRole] = useState(
    item?.role || roles?.find((r) => r.name === 'viewer')?.name || roles?.at(-1)?.name
  )
  const [enabled, setEnabled] = useState(item?.enabled ?? true)
  const [checked, setChecked] = useState(
    page === 'rights'
      ? data.roles.filter((r) => r.perms.includes(item?.name) || r.builtin).map((r) => r.name)
      : item?.perms || []
  )
  const subject = subjects[page]
  const profile = page === 'profile'
  const inspect = action === 'inspect'
  const destructive = action === 'remove'
  const title = {
    profile: 'Изменить имя',
    revoke: 'Завершить другие сеансы',
    inspect: 'Права доступа',
    password: profile ? 'Изменить пароль' : 'Сбросить пароль',
    remove: 'Удалить ' + subject,
    edit: profile ? 'Изменить имя' : item ? 'Изменить ' + subject : headings[page][1],
  }[action]
  function choice(row, disabled) {
    return (
      <Toggle
        key={row.name}
        label={row.title}
        checked={checked.includes(row.name)}
        disabled={disabled}
        onChange={(on) =>
          setChecked(on ? [...checked, row.name] : checked.filter((name) => name !== row.name))
        }
      />
    )
  }
  async function submit(event) {
    event.preventDefault()
    if (busy || inspect) return
    setBusy(true)
    setError('')
    try {
      const body = formValues(event.currentTarget)
      if (profile) {
        if (action === 'password') await api('account/password', { old: body.old, new: body.password })
        else await api('account/' + (action === 'revoke' ? 'revoke' : 'profile'), body)
      } else {
        const path = collection[page] + (item ? '/' + encodeURIComponent(item.name) : '')
        if (destructive) await api(path, { remove: true })
        else if (page === 'users' && action === 'edit')
          await api(path, { ...body, display: body.display.trim() || body.login || item.name, role, enabled })
        else if (page === 'roles') await api(path, { ...body, perms: checked })
        else if (page === 'rights') await api(path, { ...body, roles: checked })
        else await api(path, body)
      }
      done(
        destructive
          ? 'Запись удалена'
          : action === 'revoke'
            ? 'Другие сеансы завершены'
            : 'Изменения сохранены'
      )
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }
  const currentRole = roles?.find((r) => r.name === role)
  const selected = data.rights.filter((r) => checked.includes(r.name))
  return (
    <Modal wide={page === 'roles' && !destructive} title={title} onClose={close} busy={busy}>
      <form className="fields" onSubmit={submit}>
        {item && (
          <Identity
            title={item.display || item.title || item.name}
            subtitle={item.name}
            icon={
              page === 'roles' || (page === 'users' && inspect)
                ? ShieldCheck
                : page === 'rights'
                  ? KeyRound
                  : null
            }
          />
        )}
        {destructive ? (
          <p className="note">
            {page === 'users'
              ? 'Пользователь потеряет доступ. Все его сеансы завершатся.'
              : page === 'roles'
                ? 'Роль и её настройки будут удалены.'
                : 'Право исчезнет у всех ролей.'}{' '}
            Отменить действие нельзя.
          </p>
        ) : inspect && page === 'users' ? (
          <>
            <p className="account-hint">
              Разрешено {selected.length} из {data.rights.length}
            </p>
            <ul className="role-access">
              {data.rights.map((right) => {
                const granted = checked.includes(right.name)
                const status = granted ? 'Разрешено' : 'Нет доступа'
                return (
                  <li key={right.name} className="row" title={status}>
                    {granted ? <Check className="text-good" /> : <X className="text-muted-foreground" />}
                    <span className="sr-only">{status}</span>
                    <span className={granted ? '' : 'text-muted-foreground'}>{right.title}</span>
                  </li>
                )
              })}
            </ul>
            <p className="account-hint">
              Роль назначена для{' '}
              {data.users
                .filter((user) => user.role === item.name)
                .map((user) => user.name)
                .join(', ')}
              .
            </p>
          </>
        ) : inspect ? (
          <div className="fields">
            {selected.map((r) => (
              <div key={r.name} className="row">
                <Check className="text-good" />
                {r.title}
              </div>
            ))}
            {!selected.length && <p className="account-hint">У роли пока нет прав доступа.</p>}
          </div>
        ) : action === 'password' ? (
          <>
            {profile ? (
              <Password name="old" label="Текущий пароль" />
            ) : (
              <p className="note">
                Завершатся все сеансы пользователя. При следующем входе ему потребуется сменить пароль.
              </p>
            )}
            <NewPassword temporary={!profile} />
          </>
        ) : action === 'revoke' ? (
          <p className="note">На остальных устройствах потребуется войти заново.</p>
        ) : profile ? (
          <TextField label="Имя в панели" name="display" defaultValue={me.display} />
        ) : page === 'users' ? (
          <>
            {!item && (
              <TextField
                label="Логин"
                name="login"
                autoCapitalize="none"
                autoComplete="off"
                maxLength={32}
                placeholder="Например, alex"
              />
            )}
            <TextField
              label="Имя в панели"
              name="display"
              required={false}
              defaultValue={item?.display}
              placeholder="Как в логине"
            />
            <Choice
              label="Роль"
              name="role"
              options={roles.map((r) => [r.name, r.title])}
              value={role}
              onChange={setRole}
            />
            <p className="helper">
              {role === 'admin'
                ? 'Полный доступ к панели и управлению пользователями.'
                : data.rights
                    .filter((r) => currentRole?.perms.includes(r.name))
                    .map((r) => r.title)
                    .join(' · ') || 'Нет прав доступа.'}
            </p>
            {item ? (
              <Toggle label="Разрешить вход" icon={LogIn} checked={enabled} onChange={setEnabled} />
            ) : (
              <>
                <NewPassword temporary />
                <p className="account-hint">При первом входе пользователь задаст свой пароль.</p>
              </>
            )}
          </>
        ) : (
          <>
            {!item && (
              <TextField
                label="Код"
                name="name"
                autoCapitalize="none"
                autoComplete="off"
                maxLength={32}
                placeholder={page === 'roles' ? 'Например, support' : 'Например, reports.export'}
              />
            )}
            <TextField label="Название" name="title" defaultValue={item?.title} />
            {page === 'roles' ? (
              <>
                <p className="account-hint">
                  Права доступа · {checked.length} из {data.rights.length}
                </p>
                <div className="form-pair permissions">
                  {data.rights.map((r) =>
                    choice(r, me.role !== 'admin' && (r.name === 'users' || !me.perms.includes(r.name)))
                  )}
                </div>
              </>
            ) : (
              <>
                <p className="note">
                  Дополнительное право доступно для проверок в интеграциях. Для встроенных действий панель
                  проверяет системные права.
                </p>
                <p className="account-hint">Назначить ролям</p>
                {data.roles.map((r) => choice(r, r.builtin))}
              </>
            )}
          </>
        )}
        <Message error>{error}</Message>
        <div className="form-end">
          <Button onClick={close} disabled={busy} variant="ghost">
            {inspect ? 'Закрыть' : 'Отмена'}
          </Button>
          {!inspect && (
            <Button
              disabled={busy || (!role && page === 'users' && action === 'edit')}
              type="submit"
              variant={destructive ? 'remove' : 'primary'}
            >
              {busy
                ? 'Подождите…'
                : destructive
                  ? 'Удалить'
                  : action === 'revoke'
                    ? 'Завершить'
                    : item
                      ? 'Сохранить'
                      : 'Добавить'}
            </Button>
          )}
        </div>
      </form>
    </Modal>
  )
}

function AccountPage({ page, me, navigate }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(0)
  const [notice, setNotice] = useState(null)
  const [dialog, setDialog] = useState(null)
  const [title, label, Icon] = headings[page]
  const profile = page === 'profile'
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    setError('')
    const query = (path) => api(path, undefined, signal)
    if (profile)
      query('account/permissions')
        .then((rights) => setData({ rights }))
        .catch((err) => !signal.aborted && setError(err.message))
    else
      Promise.all(['users', 'roles', 'permissions'].map(query))
        .then(([users, roles, rights]) => setData({ users, roles, rights }))
        .catch((err) => !signal.aborted && setError(err.message))
    return () => controller.abort()
  }, [profile, revision, me])
  useEffect(() => {
    if (!notice) return
    const id = setTimeout(() => setNotice(null), 3000)
    return () => clearTimeout(id)
  }, [notice])
  const open = (action, item) => (action === 'profile' ? navigate('profile') : setDialog({ action, item }))
  function done(text) {
    setDialog(null)
    setNotice({ text })
    if (profile || page === 'rights') refreshSession()
    setRevision((r) => r + 1)
  }
  const Page = { users: UserList, roles: RoleList, rights: RightList, profile: Profile }[page]
  return (
    <div className="account-section">
      <div className="page-title row mb-0! justify-between flex-wrap">
        <h1>{title}</h1>
        {label && data && (page !== 'rights' || me.role === 'admin') && (
          <Button variant="primary" icon={Icon} title={label} onClick={() => open('edit')}>
            {page === 'users' ? (
              <>
                <span className="max-sm:hidden">{label}</span>
                <span className="sm:hidden" aria-hidden>
                  Добавить
                </span>
                <span className="sr-only sm:hidden">{label}</span>
              </>
            ) : (
              label
            )}
          </Button>
        )}
      </div>
      {error ? (
        <div className="row">
          <Message error>{error}</Message>
          <Button onClick={() => setRevision((r) => r + 1)}>Повторить</Button>
        </div>
      ) : data ? (
        <Page me={me} open={open} data={data} />
      ) : (
        <Message>Загружаем данные…</Message>
      )}
      {dialog && <Editor {...{ page, data, me, dialog, done }} close={() => setDialog(null)} />}
      <Toast notice={notice} onClose={() => setNotice(null)} />
    </div>
  )
}
export function Accounts(props) {
  return <AccountPage key={props.page} {...props} />
}
