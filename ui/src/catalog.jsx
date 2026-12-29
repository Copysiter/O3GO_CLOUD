import { useState } from 'react'
import { Box, CalendarDays, FlaskConical, PackagePlus, Play, Power, Smartphone, Trash2 } from 'lucide-react'
import { Modal, PhoneStatus, PhoneThumb } from './controls'
import { Records, Record, Cell, RecordActions } from './records'
import { Button } from './ui/button'
import { stateName, stateText } from './api'
import { dt, size } from './format'

export const appName = (file) => file.replace(/\.(apk|apkm|apks|xapk)$/i, '').replaceAll('_', ' ')

function Installations({ app, phones }) {
  const [visible, show] = useState(false)
  if (!app.installed) return <span title="Не удалось определить пакет Android">—</span>
  const count = app.installed.length
  const byName = visible && new Map(phones.map((p) => [p.name, p]))
  return (
    <>
      <button
        type="button"
        className="row min-h-8 gap-1.5 rounded-lg bg-[var(--quiet)] px-2.5 font-medium text-foreground tabular-nums hover:bg-[var(--active)]"
        title="Показать телефоны с этим пакетом"
        aria-label={'Где установлено ' + app.file}
        onClick={() => show(true)}
      >
        <Smartphone className="size-4" />
        {count}
        {!!app.unreadable && (
          <span className="text-muted-foreground" aria-label="Данные неполные">
            *
          </span>
        )}
      </button>
      {visible && (
        <Modal title="Установлено на телефонах" onClose={() => show(false)}>
          <div className="wrap-anywhere">
            <strong className="font-medium">{app.file}</strong>
            <p className="helper">{app.package} · все версии</p>
          </div>
          {!!count && (
            <ul className="max-h-[45dvh] divide-y overflow-auto">
              {app.installed.map((name) => {
                const phone = byName.get(name)
                return (
                  <li key={name} className="row py-2">
                    <PhoneThumb active={phone?.state === 'running'} />
                    <div className="min-w-0 flex-1 wrap-anywhere">
                      <div className="font-medium">{phone?.title || name}</div>
                      {phone && (
                        <div className="helper">
                          {['Android ' + phone.android, phone.group].filter(Boolean).join(' · ')}
                        </div>
                      )}
                    </div>
                    <span className="text-[13px] text-sub">{stateName[phone?.state] || '—'}</span>
                  </li>
                )
              })}
            </ul>
          )}
          {!count && <p className="text-sub">Пакет не найден на проверенных телефонах.</p>}
          {!!app.unreadable && (
            <p className="helper">
              Не удалось прочитать список пакетов на части телефонов ({app.unreadable}). Они не включены в
              счётчик.
            </p>
          )}
        </Modal>
      )}
    </>
  )
}

export function Catalog({ apps, phones, can, install, check, remove }) {
  const manage = can('apps')
  const headings = [
    'Приложение',
    'Размер',
    'Архитектура',
    'Загружено',
    ...(manage ? ['Телефоны'] : []),
    'Действия',
  ]
  return (
    <Records
      headings={headings}
      columns={
        manage
          ? '@min-[900px]/records:grid-cols-[minmax(0,1.8fr)_100px_minmax(110px,1fr)_158px_100px_auto]'
          : '@min-[900px]/records:grid-cols-[minmax(0,1.8fr)_100px_minmax(110px,1fr)_155px_auto]'
      }
    >
      {apps.map((app) => {
        const items = []
        if (can('checks'))
          items.push({
            text: 'Проверить ' + app.file,
            short: 'Проверить',
            icon: FlaskConical,
            onSelect: () => check(app.file),
          })
        if (manage)
          items.push({
            text: 'Удалить ' + app.file,
            short: 'Удалить из библиотеки',
            icon: Trash2,
            danger: true,
            onSelect: () => remove(app.file),
          })
        const architecture =
          app.cpus.map((cpu) => ({ 'arm64-v8a': 'ARM64', 'armeabi-v7a': 'ARMv7' })[cpu] || cpu).join(', ') ||
          'Любой CPU'
        const name = appName(app.file)
        return (
          <Record
            key={app.file}
            identity={
              <div className="row gap-3">
                <span className="iconbox size-9 bg-[var(--quiet)] text-blue">
                  <Box className="size-5" />
                </span>
                <div className="min-w-0">
                  <div className="line-clamp-2 wrap-anywhere text-[15px] font-medium" title={name}>
                    {name}
                  </div>
                  <div className="truncate text-[13px] text-muted-foreground" title={app.file}>
                    {app.file}
                  </div>
                </div>
              </div>
            }
            fields={
              <>
                <Cell className="tabular-nums @max-[900px]/records:row-start-1 @max-[900px]/records:col-start-1">
                  {size(app.size)}
                  {app.parts > 1 && (
                    <span className="text-[12px] text-muted-foreground @min-[900px]/records:block">
                      {' '}
                      <span className="@min-[900px]/records:hidden">· </span>
                      {app.parts} APK
                    </span>
                  )}
                </Cell>
                <Cell className="@max-[900px]/records:col-start-2 @max-[900px]/records:row-start-1 @max-[900px]/records:max-w-[43cqw] @max-[900px]/records:text-right">
                  {architecture}
                </Cell>
                <Cell className="text-[13px] text-muted-foreground tabular-nums @max-[900px]/records:col-span-full @max-[900px]/records:row-start-2">
                  <span className="row gap-1.5 whitespace-nowrap" title="Дата загрузки">
                    <CalendarDays className="size-4 @min-[900px]/records:hidden" />
                    <span>{dt(app.time)}</span>
                  </span>
                </Cell>
                {manage && (
                  <Cell className="@max-[900px]/records:col-start-2 @max-[900px]/records:row-start-2 @max-[900px]/records:justify-self-end">
                    <Installations app={app} phones={phones} />
                  </Cell>
                )}
              </>
            }
            actions={
              <>
                {manage && (
                  <Button
                    aria-label="Установить"
                    title={'Установить ' + app.file}
                    className="min-h-8! px-2.5! text-[13px]!"
                    onClick={() => install(app.file)}
                  >
                    <PackagePlus className="@min-[480px]/records:hidden" />
                    <span className="@max-[480px]/records:hidden">Установить</span>
                  </Button>
                )}
                {!!items.length && (
                  <RecordActions label={'Действия с приложением ' + app.file} items={items} />
                )}
                {!manage && !items.length && <span className="text-muted-foreground">—</span>}
              </>
            }
          />
        )
      })}
    </Records>
  )
}

export function InstalledList({ list, names, launch, actions, read, loading, refresh }) {
  const control = actions.can('control')
  return (
    <Records
      headings={['Телефон', 'Состояние', 'Приложения', 'Действия']}
      columns="@min-[900px]/records:grid-cols-[minmax(190px,1fr)_160px_minmax(0,2fr)_auto]"
    >
      {list.map(({ phone: p, packages }) => {
        const online = p.state === 'running'
        const ready = online && p.ready !== false && !actions.busy.has(p.name)
        const title = p.title || p.name
        const status = p.lease ? 'Бронь API' : stateText(p)
        return (
          <Record
            key={p.name}
            identity={
              <div className="row gap-3">
                <PhoneThumb active={online} />
                <div className="min-w-0">
                  <div className="truncate text-[15px] font-medium" title={title}>
                    {title}
                  </div>
                  <div className="truncate text-[13px] text-muted-foreground">
                    Android {p.android}
                    {p.group && ' · ' + p.group}
                  </div>
                </div>
              </div>
            }
            fields={
              <>
                <Cell className="@max-[900px]/records:col-span-full">
                  <PhoneStatus active={online}>{status}</PhoneStatus>
                </Cell>
                <Cell className="flex flex-wrap gap-1.5 @max-[900px]/records:col-span-full">
                  {packages?.map((id) => {
                    const label = names.get(id) || id
                    const style =
                      'inline-flex min-w-0 items-center gap-1.5 rounded-lg bg-[var(--quiet)] px-2.5 py-1.5 text-left text-[13px] wrap-anywhere'
                    return ready && control ? (
                      <button
                        className={style + ' hover:bg-[var(--active)] hover:text-foreground'}
                        title={'Открыть ' + id}
                        key={id}
                        onClick={() => launch(p, id)}
                      >
                        <Play className="size-3.5 shrink-0" />
                        <span>{label}</span>
                      </button>
                    ) : (
                      <span className={style} key={id} title={id}>
                        {label}
                      </span>
                    )
                  })}
                  {packages?.length === 0 && <span className="text-muted-foreground">Нет приложений</span>}
                  {!packages &&
                    (ready ? (
                      <button className="text-blue" disabled={!!loading} onClick={() => read(p)}>
                        {loading === p.name ? 'Запрашиваем…' : 'Запросить у Android'}
                      </button>
                    ) : (
                      <span className="text-muted-foreground">Список недоступен</span>
                    ))}
                </Cell>
              </>
            }
            actions={
              ready || (!online && control && !p.wanted && !actions.busy.has(p.name)) ? (
                <Button
                  className="min-h-8! text-[13px]!"
                  aria-label={(online ? 'Установить на ' : 'Включить ') + title}
                  onClick={() =>
                    online ? actions.form('install', p, { reload: refresh }) : actions.power([p], true)
                  }
                >
                  {online ? (
                    <PackagePlus className="@min-[480px]/records:hidden" />
                  ) : (
                    <Power className="@min-[480px]/records:hidden" />
                  )}
                  <span className="@max-[480px]/records:hidden">{online ? 'Установить' : 'Включить'}</span>
                </Button>
              ) : (
                <span className="text-muted-foreground">—</span>
              )
            }
          />
        )
      })}
    </Records>
  )
}
