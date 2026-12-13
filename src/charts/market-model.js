export const PERIODS = [
  ['1', '当天'],
  ['2', '2天'],
  ['3', '3天'],
  ['5', '5天'],
  ['10', '10天'],
  ['20', '20天'],
  ['60', '60天'],
  ['120', '120天'],
  ['250', '250天'],
  ['500', '500天'],
  ['ytd', '年初至今'],
  ['all', '全部可用'],
]
export const RETURN_BANDS = [
  [-Infinity, -3],
  [-3, -1],
  [-1, -0.3],
  [-0.3, 0.3],
  [0.3, 1],
  [1, 3],
  [3, Infinity],
]
export const fmt = (v, n = 2) =>
  v == null || !Number.isFinite(Number(v))
    ? '—'
    : Number(v).toLocaleString('zh-CN', { maximumFractionDigits: n, minimumFractionDigits: n })
export const pct = (v) => (v == null || !Number.isFinite(v) ? '—' : `${v > 0 ? '+' : ''}${fmt(v)}%`)
export const periodName = (p) => PERIODS.find((r) => r[0] === String(p))?.[1] || p
export const value = (r, p) => r?.[p === '1' ? 'pct' : `r${p}`] ?? null
export function returnBandRows(rows, p, index) {
  const band = RETURN_BANDS[index]
  if (!band) return []
  const [lo, hi] = band
  return rows.filter((r) => {
    const v = value(r, p)
    return Number.isFinite(v) && (index === 0 ? v <= hi : v > lo && v <= hi)
  })
}
export const sign = (v) => (v == null ? 'missing' : v > 0 ? 'rise' : v < 0 ? 'fall' : 'flat')
export function summary(rows, p) {
  const values = rows
    .map((r) => value(r, p))
    .filter((v) => Number.isFinite(v))
    .sort((a, b) => a - b)
  return {
    total: rows.length,
    known: values.length,
    missing: rows.length - values.length,
    up: values.filter((v) => v > 0).length,
    down: values.filter((v) => v < 0).length,
    flat: values.filter((v) => v === 0).length,
    ratio: values.length ? (values.filter((v) => v > 0).length / values.length) * 100 : null,
    median: quantile(values, 0.5),
    q1: quantile(values, 0.25),
    q3: quantile(values, 0.75),
  }
}
export function quantile(sorted, q) {
  if (!sorted.length) return null
  const i = (sorted.length - 1) * q,
    a = Math.floor(i)
  return sorted[a] + (sorted[Math.ceil(i)] - sorted[a]) * (i - a)
}
export function weighted(rows, p) {
  let weight = 0,
    total = 0
  for (const r of rows) {
    const v = value(r, p)
    if (v != null && r.cap > 0) {
      weight += r.cap
      total += r.cap * v
    }
  }
  if (weight) return total / weight
  const known = rows.map((r) => value(r, p)).filter(Number.isFinite)
  return known.length && !rows.some((r) => r.cap > 0)
    ? known.reduce((a, b) => a + b, 0) / known.length
    : null
}
function availableSum(rows, key) {
  const known = rows.filter((r) => Number.isFinite(r[key]))
  return known.length ? known.reduce((s, r) => s + r[key], 0) : null
}
export function groupRows(rows, field, p) {
  const groups = new Map()
  for (const r of rows) {
    const name = r[field] || '未分类'
    if (!groups.has(name)) groups.set(name, [])
    groups.get(name).push(r)
  }
  return [...groups].map(([name, items]) => ({
    name,
    items,
    equal: items.length,
    cap: availableSum(items, 'cap'),
    amount: availableSum(items, 'amount'),
    value: weighted(items, p),
    ...summary(items, p),
  }))
}
export function matches(r, query) {
  return query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .every((t) =>
      `${r.name} ${r.code} ${r.l1 || ''} ${r.l2 || ''} ${r.l3 || ''}`.toLowerCase().includes(t),
    )
}
export function partition(items, x, y, w, h, out = []) {
  if (!items.length || w <= 0 || h <= 0) return out
  if (items.length === 1) {
    out.push({ ...items[0], x, y, w, h })
    return out
  }
  const total = items.reduce((s, r) => s + r.weight, 0)
  if (!(total > 0)) return out
  let sum = 0,
    split = 1
  for (let i = 0; i < items.length - 1; i++) {
    sum += items[i].weight
    split = i + 1
    if (sum >= total / 2) break
  }
  const k = sum / total
  if (w >= h) {
    partition(items.slice(0, split), x, y, w * k, h, out)
    partition(items.slice(split), x + w * k, y, w * (1 - k), h, out)
  } else {
    partition(items.slice(0, split), x, y, w, h * k, out)
    partition(items.slice(split), x, y + h * k, w, h * (1 - k), out)
  }
  return out
}
export function layout(rows, area, p, w, h, layer = 'stocks', field = 'l1') {
  const groups = groupRows(
    rows.filter((r) => r[area] > 0),
    field,
    p,
  )
    .map((g) => ({ ...g, weight: g[area] }))
    .sort((a, b) => b.weight - a.weight)
  const boxes = partition(groups, 0, 0, w, h),
    cells = []
  for (const box of boxes) {
    if (layer === 'sectors') {
      cells.push({ ...box, code: `sector:${box.name}`, isSector: true })
      continue
    }
    const header = box.h > 38 ? 21 : 0
    const gap = Math.min(1, box.w / 4, (box.h - header) / 4)
    cells.push(
      ...partition(
        box.items.map((r) => ({ ...r, weight: r[area] })).sort((a, b) => b.weight - a.weight),
        box.x + gap,
        box.y + header + gap,
        box.w - gap * 2,
        box.h - header - gap * 2,
      ),
    )
  }
  return { groups: boxes, cells }
}
export function color(v, limit = 3, tone = 'cn') {
  if (v == null || !Number.isFinite(v)) return '#4b5360'
  if (v === 0) return '#3c444e'
  const positive = tone === 'cn' ? v > 0 : v < 0,
    t = Math.min(1, Math.abs(v) / limit)
  const base = positive ? [93, 43, 51] : [31, 72, 61],
    end = positive ? [211, 54, 66] : [15, 151, 106]
  return `rgb(${base.map((a, i) => Math.round(a + (end[i] - a) * t)).join(',')})`
}
function compareReturns(a, b, sort) {
  const knownA = Number.isFinite(a),
    knownB = Number.isFinite(b)
  if (!knownA || !knownB) return knownA ? -1 : knownB ? 1 : 0
  return sort === 'down' ? a - b : b - a
}
export function sortStocks(rows, p, sort = 'cap') {
  return [...rows].sort((a, b) =>
    sort === 'name'
      ? a.name.localeCompare(b.name, 'zh-CN')
      : ['up', 'down'].includes(sort)
        ? compareReturns(value(a, p), value(b, p), sort)
        : (b[sort] || 0) - (a[sort] || 0),
  )
}
export function sortBoards(rows, sort = 'cap') {
  return [...rows].sort((a, b) =>
    sort === 'name'
      ? a.name.localeCompare(b.name, 'zh-CN')
      : ['up', 'down'].includes(sort)
        ? compareReturns(a.value, b.value, sort)
        : (b.cap || 0) - (a.cap || 0),
  )
}
export const worldPoint = (view, p) => ({ x: (p.x - view.x) / view.zoom, y: (p.y - view.y) / view.zoom })
export function zoomView(view, factor, p) {
  const zoom = Math.max(1, Math.min(20, view.zoom * factor))
  return zoom === view.zoom
    ? view
    : {
        zoom,
        x: p.x - ((p.x - view.x) * zoom) / view.zoom,
        y: p.y - ((p.y - view.y) * zoom) / view.zoom,
      }
}
export const intersects = (a, b) =>
  a.x + a.w >= b.x && a.x <= b.x + b.w && a.y + a.h >= b.y && a.y <= b.y + b.h
