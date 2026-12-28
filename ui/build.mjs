// Produce one static, offline entry point. No npm or frontend server on the VM.
import { readFileSync as read, writeFileSync, mkdirSync, renameSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { build } from 'esbuild'
import { fileURLToPath } from 'node:url'
process.chdir(fileURLToPath(new URL('.', import.meta.url)))
mkdirSync('.build', { recursive: true })
const countries = JSON.parse(read('node_modules/flag-icons/country.json', 'utf8'))
const flagCodes = countries.filter((x) => x.iso || x.code === 'xk').map((x) => x.code.toUpperCase())
execFileSync(
  process.execPath,
  [
    'node_modules/@tailwindcss/cli/dist/index.mjs',
    '-i',
    'src/style.css',
    '-o',
    '.build/style.css',
    '--minify',
  ],
  { stdio: 'inherit' }
)
const result = await build({
  entryPoints: ['src/app.jsx'],
  bundle: true,
  jsx: 'automatic',
  platform: 'browser',
  format: 'iife',
  define: {
    'process.env.NODE_ENV': '"production"',
    __FLAG_CODES__: JSON.stringify(flagCodes),
    __FLAG_VERSION__: JSON.stringify(
      JSON.parse(read('node_modules/flag-icons/package.json', 'utf8')).version
    ),
  },
  charset: 'utf8',
  write: false,
  minify: true,
  legalComments: 'inline',
  target: 'es2022',
})
const js = result.outputFiles[0].text.replace(/<\/script/gi, '<\\/script')
const font = (name, range = '') =>
  '@font-face{font-family:Onest;src:url(data:font/woff2;base64,' +
  read('assets/' + name + '.woff2').toString('base64') +
  ') format("woff2");font-weight:300 800;font-display:swap;' +
  range +
  '}'
const fonts = font('latin') + font('cyr', 'unicode-range:U+0301,U+0400-045F,U+0490-0491,U+04B0-04B1,U+2116')
const notices = [
  'assets/OFL.txt',
  'assets/shadcn-LICENSE.txt',
  'node_modules/lucide-react/LICENSE',
  'node_modules/react/LICENSE',
  'node_modules/@radix-ui/react-select/LICENSE',
]
  .map((f) => read(f, 'utf8'))
  .join('\n')
const page = `<!doctype html>
<html lang="ru" class="dark">
<head>
<meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>cloudephones · Телефоны</title>
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 36 36'%3E%3Crect width='36' height='36' rx='10' fill='%23232730'/%3E%3Cpath d='M11 8h7l-6 20H5z' fill='%235b83e9'/%3E%3Cpath d='M20 8h10l-6 20H14z' fill='%23a3c4ff'/%3E%3C/svg%3E">
<script>if(location.origin==="http://localhost:8200")location.replace("http://127.0.0.1:8200/");try{document.documentElement.classList.toggle("dark",localStorage.getItem("cp.theme")!=="light")}catch{}</script>
<style>${fonts}${read('.build/style.css', 'utf8')}</style>
</head>
<body><div id="root"></div><script>${js}</script></body>
<!-- Licenses
${notices.replaceAll('--', '—')}
-->
</html>`
writeFileSync('../cloudphones/index.html.next', page)
renameSync('../cloudphones/index.html.next', '../cloudphones/index.html')
console.log('Built cloudphones/index.html · ' + Math.ceil(Buffer.byteLength(page) / 1024) + ' KiB')
