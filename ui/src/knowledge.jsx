import { useState, useRef, useEffect } from 'react'
import { ArrowLeft, BookOpen, FlaskConical, History, Pencil, Plus, Search, Trash2, X } from 'lucide-react'
import { api } from './api'
import { Button } from './ui/button'
import { IconButton, Field, Message } from './controls'
import { useData, Input, Editor } from './resources'
import { Empty } from './dashboard'

const SECTIONS = [
  ['overview', 'Сейчас'],
  ['guides', 'Инструкции'],
  ['architecture', 'Устройство'],
  ['migration', 'Перенос'],
  ['history', 'История'],
  ['experiments', 'Эксперименты'],
  ['decisions', 'Решения'],
  ['reference', 'Справочники'],
  ['archive', 'Архив'],
  ['notes', 'Заметки'],
]
const LABEL = Object.fromEntries(SECTIONS)
const STATUS = { current: 'актуально', partial: 'частично', historical: 'история', archived: 'архив', open: 'открыто' }
const date = (item) => {
  const value = item.updated || item.date || item.time
  const parsed = typeof value === 'number' ? new Date(value * 1000) : new Date(value)
  return Number.isNaN(parsed.getTime())
    ? ''
    : parsed.toLocaleDateString('ru-RU', { year: 'numeric', month: 'long', day: 'numeric' })
}

function normalize(path) {
  const out = []
  for (const part of path.split('/')) {
    if (!part || part === '.') continue
    if (part === '..') out.pop()
    else out.push(part)
  }
  return out.join('/')
}

function excerpt(item) {
  if (item.summary) return item.summary
  const line = (item.body || item.text || '')
    .split('\n')
    .map((x) => x.trim())
    .find((x) => x && !x.startsWith('#') && !x.startsWith('---') && !x.startsWith('|') && !x.startsWith('```'))
  return (line || '').replace(/^[-*] /, '')
}

// Keep notes as text in React. Resolve links only to known project articles
// or explicit web addresses. No HTML, inline scripts or embedded resources.
function ArticleText({ item, articles, read }) {
  const inline = (line) =>
    line.split(/(`[^`]+`|\*\*[^*]+\*\*|\[[^\]]+\]\([^)]+\))/g).map((token, i) => {
      if (!(i % 2)) return token
      if (token.startsWith('`')) return <code key={i}>{token.slice(1, -1)}</code>
      if (token.startsWith('**')) return <strong key={i}>{token.slice(2, -2)}</strong>
      const [, label, url] = token.match(/^\[([^\]]+)\]\(([^)]+)\)$/)
      if (/^https?:\/\//i.test(url))
        return (
          <a key={i} href={url} target="_blank" rel="noopener noreferrer">
            {label}
          </a>
        )
      const path = url.split('#')[0]
      const sourceDir = item.path ? item.path.split('/').slice(0, -1).join('/') : ''
      const relative = normalize(sourceDir + '/' + path)
      const to =
        articles.find((a) => (a.path || '') === relative) ||
        articles.find((a) => (a.path || '').endsWith('/' + path.split('/').pop())) ||
        articles.find((a) => a.file === path.split('/').pop())
      return to ? (
        <button key={i} className="doc-link" onClick={() => read(to)}>
          {label}
        </button>
      ) : (
        label
      )
    })
  const blocks = []
  const lines = (item.body || item.text || '').replace(/\r/g, '').split('\n')
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i],
      key = i
    if (!line.trim() || (i === 0 && line === '# ' + item.title)) continue
    if (line.startsWith('```')) {
      const code = []
      while (++i < lines.length && !lines[i].startsWith('```')) code.push(lines[i])
      blocks.push(<pre key={key}>{code.join('\n')}</pre>)
    } else if (line.startsWith('|') && /^\|\s*:?--/.test(lines[i + 1] || '')) {
      const cells = (s) =>
        s
          .trim()
          .replace(/^\||\|$/g, '')
          .split('|')
          .map((v) => v.trim())
      const rows = []
      i++
      while (lines[i + 1]?.startsWith('|')) rows.push(cells(lines[++i]))
      blocks.push(
        <div className="table-wrap" key={key}>
          <table>
            <thead>
              <tr>
                {cells(line).map((text, j) => (
                  <th key={j}>{inline(text)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, j) => (
                <tr key={j}>
                  {row.map((text, k) => (
                    <td key={k}>{inline(text)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )
    } else if (/^#{1,6} /.test(line)) {
      blocks.push(<h3 key={key}>{inline(line.replace(/^#+ /, ''))}</h3>)
    } else
      blocks.push(
        <p key={key} className={!lines[i - 1]?.trim() ? 'sv-paragraph' : ''}>
          {inline(line.replace(/^[-*] /, '• '))}
        </p>
      )
  }
  return blocks
}

function ArticleCard({ item, onOpen }) {
  return (
    <button className="kb-card" onClick={() => onOpen(item)}>
      <span className="kb-card-meta">
        <span>{LABEL[item.section] || item.section}</span>
        <span>{date(item)}</span>
      </span>
      <strong>{item.title}</strong>
      <span className="kb-card-text">{excerpt(item)}</span>
    </button>
  )
}

export function Knowledge({ page, initialArticle = '', notify }) {
  const [data, error, reload] = useData('knowledge')
  const [needle, search] = useState('')
  const [id, pick] = useState(initialArticle)
  const [tab, setTab] = useState(page === 'note' ? 'notes' : page === 'diary' ? 'history' : 'overview')
  const [modal, edit] = useState(null)
  const article = useRef(null)
  const canWrite = true
  const q = needle.toLowerCase().trim()
  const docs = data || []
  const now = docs.find((a) => a.id === 'now') || docs.find((a) => a.section === 'overview')
  const current = docs.find((a) => a.id === id)
  const found = q
    ? docs.filter((a) => [a.title, a.text, LABEL[a.section], a.status].join(' ').toLowerCase().includes(q))
    : docs.filter((a) => a.section === tab)
  const categoryCounts = Object.fromEntries(SECTIONS.map(([key]) => [key, docs.filter((a) => a.section === key).length]))
  const visible = found.filter((a) => a.section !== 'index').sort((a, b) => (a.order || 999) - (b.order || 999))
  const close = () => edit(null)

  useEffect(() => {
    search('')
    pick('')
    setTab(page === 'note' ? 'notes' : page === 'diary' ? 'history' : 'overview')
  }, [page])

  useEffect(() => {
    if (initialArticle) pick(initialArticle)
  }, [initialArticle])

  function read(item) {
    setTab(item.section === 'index' ? 'overview' : item.section)
    search('')
    pick(item.id)
    window.scrollTo({ top: 0, behavior: 'instant' })
  }

  return (
    <>
      <div className="row page-title justify-between kb-title">
        <div>
          <h1>База знаний</h1>
          <p className="helper">Только для администратора · сводка, инструкции, история и эксперименты</p>
        </div>
        {canWrite && (
          <Button variant="primary" icon={Plus} onClick={() => edit({})}>
            Новая заметка
          </Button>
        )}
      </div>

      <div className="kb-tools">
        <div className="search">
          <Search />
          <input
            type="search"
            aria-label="Поиск по всей базе знаний"
            title="Поиск по тексту документов, истории и заметок"
            placeholder="Поиск по всей базе знаний"
            value={needle}
            onChange={(e) => search(e.target.value)}
          />
          {needle && <IconButton label="Очистить поиск" icon={X} onClick={() => search('')} />}
        </div>
      </div>

      <Message error={!!error}>{error || (!data ? 'Загружаем материалы…' : '')}</Message>

      {current && !q ? (
        <div id="kb-reading">
          <button className="kb-back" onClick={() => pick('')}>
            <ArrowLeft size={15} /> {LABEL[current.section] || 'База знаний'}
          </button>
          <article className="panel sv-article kb-article" ref={article}>
            <div className="row justify-between kb-meta-row">
              <small className="row">
                {current.section === 'history' ? <History /> : current.section === 'experiments' ? <FlaskConical /> : <BookOpen />}
                {LABEL[current.section] || current.section}
                {current.updated || current.date ? ' · ' + date(current) : ''}
              </small>
              <span className={'kb-status ' + (current.status || 'current')}>
                {STATUS[current.status] || current.status}
              </span>
              {canWrite && current.kind === 'note' && (
                <div className="row">
                  <IconButton label="Изменить запись" icon={Pencil} onClick={() => edit(current)} />
                  <IconButton
                    label="Удалить запись"
                    icon={Trash2}
                    onClick={() => edit({ ...current, remove: true })}
                  />
                </div>
              )}
            </div>
            <h2>{current.title}</h2>
            <ArticleText item={current} articles={docs} read={read} />
          </article>
        </div>
      ) : (
        <div className="kb-page">
          <nav className="kb-tabs" aria-label="Разделы базы знаний">
            {SECTIONS.map(([key, label]) => (
              <button
                key={key}
                className="kb-tab"
                aria-pressed={!q && tab === key}
                aria-label={label}
                onClick={() => {
                  search('')
                  setTab(key)
                }}
              >
                {label}
                {categoryCounts[key] ? <small>{categoryCounts[key]}</small> : null}
              </button>
            ))}
          </nav>

          {q ? (
            <>
              <p className="helper kb-result-line">
                Найдено {found.length} · {needle}
              </p>
              {found.length ? (
                <div className="kb-grid">
                  {found.map((a) => (
                    <ArticleCard key={a.id} item={a} onOpen={read} />
                  ))}
                </div>
              ) : (
                <Empty icon={Search} title="Ничего не найдено" text="Попробуйте другое слово или очистите поиск." />
              )}
            </>
          ) : tab === 'overview' ? (
            <>
              {now && (
                <article className="panel sv-article kb-article kb-summary">
                  <h2>{now.title}</h2>
                  <ArticleText item={now} articles={docs} read={read} />
                </article>
              )}
              <h3 className="kb-section-title">Разделы</h3>
              <div className="kb-grid kb-grid-compact">
                {SECTIONS.filter(([key]) => key !== 'overview').map(([key, label]) => (
                  <button key={key} className="kb-card kb-card-section" onClick={() => setTab(key)}>
                    <strong>{label}</strong>
                    <span className="kb-card-text">{categoryCounts[key]} материалов</span>
                  </button>
                ))}
              </div>
            </>
          ) : visible.length ? (
            <div className="kb-grid">
              {visible.map((a) => (
                <ArticleCard key={a.id} item={a} onOpen={read} />
              ))}
            </div>
          ) : (
            <Empty icon={BookOpen} title="Здесь пока пусто" />
          )}
        </div>
      )}

      {modal &&
        (modal.remove ? (
          <Editor
            title="Удалить запись?"
            submit="Удалить"
            danger
            onClose={close}
            onSave={async () => {
              await api('knowledge', { remove: modal.id })
              reload()
              notify('Запись удалена')
            }}
          >
            <p className="break-all">«{modal.title}» исчезнет из базы знаний.</p>
          </Editor>
        ) : (
          <Editor
            wide
            title={modal.id ? 'Изменить запись' : 'Новая заметка'}
            onClose={close}
            onSave={async (v) => {
              const result = await api('knowledge', { ...v, id: modal.id || '' })
              pick(result.id)
              search('')
              reload()
              notify('Запись сохранена')
            }}
          >
            <Input name="title" label="Заголовок" defaultValue={modal.title} required maxLength={120} />
            <Field label="Текст" id="note-content">
              <textarea
                name="text"
                id="note-content"
                className="control multiline"
                required
                maxLength={50000}
                rows={8}
                defaultValue={modal.text}
              />
            </Field>
            <p className="helper">Заметку видит только администратор. Доступны заголовки, ссылки, выделение и код Markdown.</p>
          </Editor>
        ))}
    </>
  )
}
