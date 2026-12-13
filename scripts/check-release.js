// Fail closed before handing out an offline build. This is a regression check, not a substitute for review.
import { readFileSync, readdirSync, lstatSync } from 'node:fs'
import assert from 'node:assert/strict'
import { sampleCSV } from '../src/data.js'
import { demoRows } from '../src/demo.js'
const text = (file) => readFileSync(file, 'utf8')
const html = text('dist/index.html')
assert.deepEqual(readdirSync('dist'), ['index.html'])
assert.match(html, /Content-Security-Policy.*connect-src 'none'/)
assert.doesNotMatch(
  html,
  /<script[^>]*\bsrc=|<link[^>]*(?:stylesheet|preload)|sourceMappingURL=|<iframe/i,
)
const hosts = new Set(['www.tradingview.com', 'www.apache.org', 'react.dev', 'www.w3.org'])
for (const [, host] of html.matchAll(/https?:\/\/([\w.-]+)/gi)) {
  assert.ok(hosts.has(host), 'Unexpected external host in build')
}
const { packages } = JSON.parse(text('package-lock.json'))
const runtime = Object.keys(packages)
  .filter((p) => p && !packages[p].dev)
  .sort()
assert.deepEqual(
  runtime,
  ['fancy-canvas', 'lightweight-charts', 'react', 'react-dom', 'scheduler'].map(
    (x) => 'node_modules/' + x,
  ),
)
assert.deepEqual(readdirSync('licenses').sort(), [
  'TradingView-NOTICE.txt',
  'fancy-canvas.txt',
  'lightweight-charts.txt',
  'react-dom.txt',
  'react.txt',
  'scheduler.txt',
])
for (const entry of readdirSync('licenses')) {
  assert.ok(
    html.includes(
      text('licenses/' + entry)
        .trim()
        .split('\n')[0]
        .trim(),
    ),
    'Missing attribution in HTML',
  )
}
const sanitize = (s) => s.replaceAll('\r\n', '\n')
assert.equal(
  sanitize(text('examples/example.csv')),
  sanitize(sampleCSV(demoRows({ sessions: 70, groups: 3, members: 3 }))),
)
const redact =
  /\/Users\/|\/home\/|\/api\/|\.sqlite\b|-----BEGIN [\w ]*PRIVATE KEY|(?:access[_-]?token|password|secret)\s*[:=]\s*["'][^"']+["']/i
assert.doesNotMatch(html, redact, 'Private data marker in build')
assert.doesNotMatch(html, /SIM001.{1,80}2023-01-02/, 'Example file should not be inlined')
assert.ok(!text('src/main.jsx').includes('example.csv?raw'))
for (const file of readdirSync('src', { recursive: true })) {
  const path = 'src/' + file,
    stat = lstatSync(path)
  if (stat.isDirectory()) continue
  assert.ok(stat.isFile() && /\.(js|jsx|css)$/.test(file))
  assert.doesNotMatch(text(path), redact)
  assert.doesNotMatch(
    text(path),
    /\b(?:fetch|XMLHttpRequest|WebSocket|sendBeacon|EventSource|localStorage|sessionStorage|indexedDB|dangerouslySetInnerHTML)\b/,
  )
}
console.log(
  'Offline release checked: one HTML, no external scripts, synthetic example and expected dependencies.',
)
