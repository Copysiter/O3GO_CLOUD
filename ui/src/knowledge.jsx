import { useState, useRef, useEffect } from 'react'
import { BookOpen, ChevronRight, History, Pencil, Plus, Search, Trash2, X } from 'lucide-react'
import { api } from './api'
import { Button } from './ui/button'
import { IconButton, Field, Message } from './controls'
import { useData, Input, Editor } from './resources'
import { Empty } from './dashboard'

const sections = { doc: 'Документация', note: 'Заметки команды', diary: 'Дневник разработки' }
const titles = { doc: 'База знаний', note: 'Заметки', diary: 'Дневник' }
const date = (item) =>
  new Date(item.time * 1000).toLocaleDateString('ru-RU', { year: 'numeric', month: 'long', day: 'numeric' })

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
      const file = url.split('#')[0].split('/').pop()
      const to = articles.find((a) => a.file && a.file === file)
      return to ? (
        <button key={i} className="doc-link" onClick={() => read(to)}>
          {label}
        </button>
      ) : (
        label
      )
    })
  const blocks = []
  const lines = item.text.replace(/\r/g, '').split('\n')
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

export function Knowledge({ page, navigate, can, notify, initialArticle = '' }) {
  const [data, error, reload] = useData('knowledge')
  const [needle, search] = useState(''),
    [id, pick] = useState(initialArticle),
    [modal, edit] = useState(null)
  const article = useRef(null)
  const q = needle.toLowerCase().trim()
  const found = (data || []).filter((a) =>
    q ? [a.title, a.text, sections[a.kind]].join(' ').toLowerCase().includes(q) : a.kind === page
  )
  const current = found.find((item) => item.id === id) || found[0]
  const Icon = current?.kind === 'note' ? Pencil : current?.kind === 'diary' ? History : BookOpen
  const writable = can('settings')
  const close = () => edit(null)
  useEffect(() => {
    search('')
  }, [page])
  function read(item, link = false) {
    if (link) {
      search('')
      navigate(item.kind)
    }
    pick(item.id)
    requestAnimationFrame(() => {
      if (
        article.current?.parentElement.clientWidth < 690 ||
        article.current?.getBoundingClientRect().top < 80
      ) {
        article.current.scrollIntoView({ block: 'start' })
      }
    })
  }
  return (
    <>
      <div className="row page-title justify-between">
        <h1>{titles[page]}</h1>
        {writable && (
          <Button variant="primary" icon={Plus} onClick={() => edit({})}>
            Новая запись
          </Button>
        )}
      </div>
      <div className="sv-library">
        <div className="search">
          <Search />
          <input
            type="search"
            aria-label="Поиск по всей базе знаний"
            title="Поиск по тексту документов, дневника и заметок"
            placeholder="Поиск по всей базе знаний"
            value={needle}
            onChange={(e) => search(e.target.value)}
          />
          {needle && <IconButton label="Очистить поиск" icon={X} onClick={() => search('')} />}
        </div>
        <Message error={!!error}>{error || (!data ? 'Загружаем материалы…' : '')}</Message>
        {data && !current && (
          <Empty
            icon={q ? Search : BookOpen}
            title={
              q ? 'Ничего не найдено' : page === 'note' ? 'Здесь будут ваши записи' : 'Материалов пока нет'
            }
            text={q ? 'Попробуйте другое слово или очистите поиск.' : undefined}
          />
        )}
        {current && (
          <div id="sv-reading">
            <div className="sv-index" aria-label="Статьи" role="navigation">
              {found.map((a) => (
                <button key={a.id} onClick={() => read(a)} aria-current={a.id === current.id} title={a.title}>
                  <span>
                    {a.title}
                    {(q || a.kind !== 'doc') && <small>{q ? sections[a.kind] : date(a)}</small>}
                  </span>
                  <ChevronRight />
                </button>
              ))}
            </div>
            <article className="panel sv-article" ref={article}>
              <div className="row justify-between">
                <small className="row">
                  <Icon />
                  {sections[current.kind]}
                  {current.kind !== 'doc' && ' · ' + date(current)}
                </small>
                {writable && current.kind === 'note' && (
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
              <ArticleText item={current} articles={data} read={(a) => read(a, true)} />
            </article>
          </div>
        )}
      </div>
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
            <p className="break-all">«{modal.title}» исчезнет из базы знаний команды.</p>
          </Editor>
        ) : (
          <Editor
            wide
            title={modal.id ? 'Изменить запись' : 'Новая запись'}
            onClose={close}
            onSave={async (v) => {
              const result = await api('knowledge', { ...v, id: modal.id || '' })
              pick(result.id)
              search('')
              reload()
              navigate('note')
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
            <p className="helper">
              Запись видна команде. Доступны заголовки, ссылки, выделение и код Markdown.
            </p>
          </Editor>
        ))}
    </>
  )
}
