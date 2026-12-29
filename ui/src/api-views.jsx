import { BookOpen, Clock, Copy, KeyRound, Smartphone } from 'lucide-react'
import { IconButton, Timestamp } from './controls'
import { Button } from './ui/button'
import { dt } from './format'

export const rights = { view: 'Просмотр', control: 'Управление', create: 'Управление и создание' }

export function Endpoint({ address, docs, notify }) {
  async function copy() {
    try {
      await navigator.clipboard.writeText(address)
      notify('Адрес API скопирован')
    } catch {
      notify('Выделите адрес и скопируйте вручную', true)
    }
  }
  return (
    <div className="row mb-4 flex-wrap justify-between gap-1 rounded-xl border bg-card px-3 py-2 text-[14px]">
      <div className="row flex-wrap gap-y-0">
        <span className="text-sub max-sm:sr-only">API на сервере</span>
        <div className="row">
          <code
            className="select-all font-mono text-[13px] wrap-anywhere"
            title="Доступен на сервере или через SSH-туннель"
          >
            {address}
          </code>
          <IconButton icon={Copy} label="Скопировать адрес API" onClick={copy} />
        </div>
      </div>
      {docs && (
        <Button
          variant="ghost"
          className="px-1! text-[13px]! text-sub"
          icon={BookOpen}
          aria-label="Как работает API"
          title="Как работает API"
          onClick={docs}
        >
          <span className="max-sm:hidden">Как работает API</span>
        </Button>
      )}
    </div>
  )
}

function AccessCard({ icon: Icon, title, action, fields }) {
  return (
    <article className="panel @container/key px-4 py-3">
      <div className="row justify-between">
        <div className="row gap-2.5">
          <span className="iconbox bg-[var(--quiet)] text-blue">
            <Icon />
          </span>
          <h2 className="wrap-anywhere text-[15px] font-medium">{title}</h2>
        </div>
        {action}
      </div>
      <dl className="mt-3 grid grid-cols-2 gap-y-3 border-t pt-3 @min-[685px]/key:grid-cols-4">
        {fields.map(([name, value]) => (
          <div
            className="min-w-0 pr-3 even:border-l even:pl-3 even:pr-0 @min-[685px]/key:not-first:border-l @min-[685px]/key:not-first:pl-5 @min-[685px]/key:not-last:pr-4"
            key={name}
          >
            <dt className="text-[13px] text-muted-foreground">{name}</dt>
            <dd className="mt-1 wrap-anywhere text-[14px] tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
    </article>
  )
}

export function ApiEntries({ page, items, edit }) {
  if (page === 'requests')
    return (
      <ul className="panel @container/requests divide-y">
        {items.map((entry, i) => (
          <li
            key={i}
            className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 px-4 py-3 text-[14px] wrap-anywhere @min-[720px]/requests:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)_150px_minmax(75px,auto)]"
          >
            <div>
              <strong className="font-medium">{entry.key}</strong>
              {entry.phone && (
                <div className="row mt-0.5 gap-1 text-[13px] text-sub">
                  <Smartphone className="size-3.5" />
                  {entry.phone}
                </div>
              )}
            </div>
            <div className="text-sub @max-[720px]/requests:col-span-full @max-[720px]/requests:row-start-3">
              {entry.action}
              {entry.detail && ' · ' + entry.detail}
            </div>
            <time className="text-[13px] text-muted-foreground tabular-nums @max-[720px]/requests:col-span-full @max-[720px]/requests:row-start-2">
              {dt(entry.time)}
            </time>
            <span
              className={
                'tag justify-self-end @max-[720px]/requests:max-w-[38cqw] ' +
                (entry.result === 'ok' ? 'online' : 'text-destructive')
              }
            >
              {entry.result}
            </span>
          </li>
        ))}
      </ul>
    )
  return items.map((x) =>
    page === 'keys' ? (
      <AccessCard
        key={x.id}
        title={x.name}
        icon={KeyRound}
        fields={[
          ['Права', rights[x.rights]],
          ['Группа', x.grp || 'Все группы'],
          ['Занято / лимит', x.rights === 'view' ? '—' : (x.busy ?? '—') + ' / ' + x.phones],
          ['Последний запрос', x.used ? <Timestamp value={x.used} /> : 'Ещё не было'],
        ]}
        action={
          <Button
            className="min-h-8! text-[13px]! hover:text-destructive"
            title={'Отозвать ' + x.name}
            onClick={() => edit({ action: 'revoke', key: x.id, label: x.name })}
          >
            Отозвать
          </Button>
        }
      />
    ) : (
      <AccessCard
        key={x.id}
        title={x.phone || 'Подготовка телефона'}
        icon={Smartphone}
        fields={[
          ['Программа', x.key],
          ['Телефон', x.temporary ? 'Разовый' : 'Постоянный'],
          ['Завершение', <Timestamp value={x.until} />],
          [
            'Бронь',
            <span className="row gap-1.5">
              <Clock className="size-4 text-muted-foreground" />
              {x.until * 1000 <= Date.now() ? 'Завершается' : 'Активна'}
            </span>,
          ],
        ]}
        action={
          <Button
            className="min-h-8! text-[13px]!"
            onClick={() => edit({ action: 'release', key: x.id, label: x.phone, temporary: x.temporary })}
          >
            Освободить
          </Button>
        }
      />
    )
  )
}
