export const dt = (t) =>
  t ? new Date(t * 1000).toLocaleString('ru-RU', { dateStyle: 'short', timeStyle: 'short' }) : '—'
export const size = (n) =>
  n < 1048576
    ? Math.ceil(n / 1024) + ' КБ'
    : (n / 1048576).toLocaleString('ru-RU', { maximumFractionDigits: 1 }) + ' МБ'
