// The only data boundary. Adapters yield records, never SQL, credentials or URLs.
import { PERIODS } from './charts/market-model.js'

export const fields =
  'kind,code,name,sector,date,open,high,low,close,volume,amount,cap,adj_factor,flow,limit_up,limit_down,shares,nav,finance,short,rate,fx'.split(
    ',',
  )
export const kinds = { stock: '个股', board: '板块', index: '指数', etf: 'ETF' }
export const iso = (d) => (d ? [d.slice(0, 4), d.slice(4, 6), d.slice(6)].join('-') : '—')
export const change = (a, b) => (a > 0 && b > 0 ? (b / a - 1) * 100 : null)
export const adjusted = (row, field = 'close') =>
  row?.[field] > 0 && row.adj_factor > 0 ? row[field] * row.adj_factor : null
export const MAX_BYTES = 32 * 1024 * 1024

// One record per line. Quoted commas and doubled quotes are supported.
function split(line) {
  const values = []
  let s = '',
    quoted = false,
    closed = false
  for (let i = 0; i < line.length; i++) {
    const c = line[i]
    if (quoted) {
      if (c !== '"') s += c
      else if (line[i + 1] === '"') {
        s += '"'
        i++
      } else {
        quoted = false
        closed = true
      }
    } else if (c === ',') {
      values.push(s.trim())
      s = ''
      closed = false
    } else if (c === '"' && !s && !closed) quoted = true
    else if (closed || c === '"') throw Error('引号格式错误')
    else s += c
    if (values.length > fields.length || s.length > 256) throw Error('列数或字段长度超限')
  }
  if (quoted) throw Error('不支持跨行字段，请检查引号')
  return [...values, s.trim()]
}
export function* csvRecords(text) {
  let newlines = 0
  for (let i = 0; i < text.length; i++)
    if (text[i] === '\n' && ++newlines > 200001) throw Error('超过 20 万行，请缩小范围')
  const lines = text
    .replace(/^\uFEFF/, '')
    .trim()
    .split(/\r?\n/)
  const header = split(lines.shift())
  if (!['code', 'name', 'date', 'open', 'high', 'low', 'close'].every((c) => header.includes(c)))
    throw Error('缺少必填列，请下载 CSV 模板核对表头')
  if (new Set(header).size !== header.length || header.some((c) => !fields.includes(c)))
    throw Error('列名重复或未知，请按模板填写')
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i].trim()) continue
    let cells
    try {
      cells = split(lines[i])
    } catch (err) {
      throw Error('第 ' + (i + 2) + ' 行 · ' + err.message)
    }
    if (cells.length !== header.length) throw Error('第 ' + (i + 2) + ' 行 · 列数与表头不同')
    yield { ...Object.fromEntries(header.map((key, j) => [key, cells[j]])), line: i + 2 }
  }
}
export function dataset(records, demo = false) {
  const byId = new Map(),
    sessions = new Set(),
    macro = new Map()
  let count = 0
  for (const raw of records) {
    const fail = (msg) => {
      throw Error('第 ' + (raw.line || count + 1) + ' 行 · ' + msg)
    }
    if (++count > 200000) fail('超过 20 万行，请缩小范围')
    const day = String(raw.date ?? '').trim()
    const d = day.replaceAll('-', '')
    if (
      !/^(\d{8}|\d{4}-\d{2}-\d{2})$/.test(day) ||
      !Number.isFinite(Date.parse(iso(d))) ||
      new Date(iso(d)).toISOString().slice(0, 10) !== iso(d) ||
      d < '19000101'
    )
      fail('日期无效')
    function num(key, required = false, positive = false, signed = false) {
      const s = String(raw[key] ?? '').trim()
      if (!s && !required) return null
      const n = Number(s)
      if (
        // CSV must use decimal text. Tiny numeric amounts from the local JSON API
        // may stringify with an exponent; validate the original number directly.
        (typeof raw[key] !== 'number' && !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(s)) ||
        !Number.isFinite(n) ||
        Math.abs(n) > 1e15 ||
        (positive && n < 1e-8) ||
        (!signed && n < 0)
      )
        fail(key + ' 数值无效')
      return n
    }
    const kind = raw.kind || 'stock'
    if (kind === 'market') {
      if (macro.has(d)) fail('宏观记录日期重复')
      const point = {
        finance: num('finance'),
        short: num('short'),
        rate: num('rate', false, false, true),
        fx: num('fx', false, true),
      }
      if (!Object.values(point).some(Number.isFinite)) fail('宏观记录缺少指标')
      macro.set(d, point)
      continue
    }
    if (!Object.hasOwn(kinds, kind)) fail('未知标的类型')
    const code = String(raw.code ?? '')
      .trim()
      .toUpperCase()
    const name = String(raw.name ?? '').trim(),
      l1 = String(raw.sector || '未分类').trim()
    if (
      !/^[A-Z0-9][A-Z0-9._-]{0,23}$/.test(code) ||
      !name ||
      name.length > 50 ||
      !l1 ||
      l1.length > 50 ||
      /[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/.test(name + l1)
    )
      fail('代码、名称或板块不合法')
    const id = kind + ':' + code
    if (!byId.has(id)) {
      if (byId.size >= 10000) fail('标的数量超过一万')
      byId.set(id, { kind, id, name, code, l1, byDate: new Map() })
    }
    const a = byId.get(id)
    if (a.name !== name || a.l1 !== l1) fail('同一标的名称或板块不一致')
    if (a.byDate.has(d)) fail('同一标的存在重复日期')
    const open = num('open', true, true),
      high = num('high', true, true),
      low = num('low', true, true),
      close = num('close', true, true)
    if (high < Math.max(open, close, low) || low > Math.min(open, close)) fail('开高低收价格不一致')
    const row = {
      trade_date: d,
      open,
      high,
      low,
      close,
      vol: num('volume'),
      cap: num('cap'),
      amount: num('amount'),
      flow: num('flow', false, false, true),
      adj_factor: num('adj_factor', false, true),
      limit_up: num('limit_up', false, true),
      limit_down: num('limit_down', false, true),
      shares: num('shares'),
      nav: num('nav', false, true),
    }
    if (row.limit_down > row.low || (row.limit_up != null && row.limit_up < row.high))
      fail('实际价格超出涨跌停价')
    if ((kind === 'stock' || kind === 'etf') && row.adj_factor != null) a.hasFactors = true
    a.byDate.set(d, row)
    sessions.add(d)
  }
  if (!byId.size) throw Error('没有日线，请至少导入一个标的')
  const days = [...sessions].sort(),
    last = days.at(-1),
    assets = [...byId.values()]
  const start = days.find((d) => d.slice(0, 4) === last.slice(0, 4))
  // Without a prior-year anchor, a short import cannot stand for the entire YTD.
  const anchor = days[days.indexOf(start) - 1]
  const ytd = anchor && Number(anchor.slice(0, 4)) === Number(last.slice(0, 4)) - 1 ? anchor : null
  for (const a of assets) {
    a.rows = [...a.byDate.values()].sort((x, y) => x.trade_date.localeCompare(y.trade_date))
    // If the entire series lacks factors, treat prices as raw and label it.
    // A missing factor in an otherwise adjusted series stays missing.
    if (!a.hasFactors) for (const row of a.rows) row.adj_factor = 1
    a.equal = 1
    a.now = a.byDate.get(last)
    for (const key of ['close', 'cap', 'amount', 'flow']) a[key] = a.now?.[key] ?? null
    for (const [p] of PERIODS) {
      const from =
        p === 'all' ? a.rows[0].trade_date : p === 'ytd' ? ytd : days[days.length - 1 - Number(p)]
      a[p === '1' ? 'pct' : 'r' + p] =
        from && from !== last ? change(adjusted(a.byDate.get(from)), adjusted(a.now)) : null
    }
  }
  const stocks = assets.filter((a) => a.kind === 'stock')
  const hasRaw = assets.some((a) => ['stock', 'etf'].includes(a.kind) && !a.hasFactors)
  const hasGaps = assets.some((a) => a.hasFactors && a.rows.some((r) => r.adj_factor == null))
  return { demo, assets, byId, days, last, stocks, macro, hasRaw, hasGaps, count }
}

export function parseCSV(text) {
  return dataset(csvRecords(text))
}
export function sampleCSV(records) {
  const escape = (s) => '"' + String(s ?? '').replaceAll('"', '""') + '"'
  return (
    '\uFEFF' +
    fields.join(',') +
    '\r\n' +
    [...records].map((r) => fields.map((k) => escape(r[k])).join(',')).join('\r\n')
  )
}
