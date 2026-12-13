export const MAX_COMPARISONS = 30
export const COMPARISON_CHART_ID = 'comparison-trend-lines'
export const COMPARISON_PERIODS = [
  ['all', '全部可用'],
  ['custom', '自定义'],
]
export const COMPARISON_PALETTE = [
  '#4285f4',
  '#e5484d',
  '#169c80',
  '#e49a18',
  '#a363d9',
  '#12a9ba',
  '#db5a9e',
  '#84a934',
  '#5969cf',
  '#d86c32',
  '#94715b',
  '#6c91a5',
  '#c458bf',
  '#309d5c',
  '#b7a622',
  '#2e78a6',
  '#e47b88',
  '#7994de',
  '#c17a24',
  '#45a99e',
  '#bd5848',
  '#a28bd4',
  '#6c9d6c',
  '#b76ca0',
  '#729dba',
  '#bd8b54',
  '#7975b8',
  '#d296a5',
  '#6b9f96',
  '#9c8a48',
]
export const comparisonField = (asset) => asset.kind + ':' + asset.code
export const comparisonLabel = (asset) => `${asset.name} · ${asset.code}`

export function comparisonAxis(rows, series) {
  let high = 100
  for (const row of rows)
    for (const { key } of series) {
      const value = row[key]
      if (Number.isFinite(value)) high = Math.max(high, value)
    }
  const top = (Math.floor(high / 50) + 1) * 50
  return { yDomain: [0, top], yTickCount: top / 50 + 1 }
}

export function comparisonPriceTicks(bottom, top, height) {
  const capacity = Math.max(1, Math.floor(height / 19))
  const step = 50 * Math.max(1, Math.ceil((top - bottom) / (50 * capacity)))
  const ticks = []
  for (let price = bottom; price <= top; price += step) ticks.push(price)
  return ticks
}

export function comparisonCanvasPoints(rows, field) {
  return rows.map((row, index) => {
    const time = row.date,
      value = row[field]
    if (!Number.isFinite(value)) return { time }
    // The pinned line renderer uses each point's color for its outgoing segment.
    const beforeGap = index + 1 < rows.length && !Number.isFinite(rows[index + 1][field])
    return beforeGap ? { time, value, color: 'transparent' } : { time, value }
  })
}

// Index real, unadjusted closes separately from normalized plot rows. Tooltip
// lookups stay constant-time and do not enlarge the 30-series chart payload.
export function comparisonQuoteLookup(assets, loads) {
  return new Map(
    assets.map((asset) => [
      comparisonField(asset),
      {
        asset,
        closes: new Map(
          (loads[asset.id]?.status === 'ready' ? loads[asset.id].history.rows : []).map((row) => [
            row.trade_date,
            Number.isFinite(row.close) && row.close > 0 ? row.close : null,
          ]),
        ),
      },
    ]),
  )
}
const iso = (day) => `${day.slice(0, 4)}-${day.slice(4, 6)}-${day.slice(6)}`
const normalize = (text) =>
  String(text || '')
    .normalize('NFKC')
    .trim()
    .toLowerCase()
const validDay = (day) =>
  /^\d{8}$/.test(day) &&
  Number.isFinite(Date.parse(iso(day))) &&
  new Date(iso(day)).toISOString().slice(0, 10) === iso(day)

export function searchComparisonAssets(catalog, query, kind = 'all', taxonomy = 'all') {
  const tokens = normalize(query)
    .split(/\s+/)
    .filter(Boolean)
    .map((t) => t.replace(/^(sh|sz|bj)(\d{6})$/, '$2.$1'))
  const phrase = tokens.join('')
  const rank = (asset) =>
    [normalize(asset.name), normalize(asset.code), normalize(asset.code).split('.')[0]].includes(phrase)
      ? 0
      : 1
  return catalog
    .filter(
      (a) =>
        (kind === 'all' || a.kind === kind) &&
        (kind !== 'board' || taxonomy === 'all' || a.taxonomy === taxonomy) &&
        tokens.every((t) => normalize(`${a.name} ${a.code}`).includes(t)),
    )
    .sort(
      (a, b) =>
        rank(a) - rank(b) ||
        (b.cap || 0) - (a.cap || 0) ||
        a.name.localeCompare(b.name, 'zh-CN') ||
        a.id.localeCompare(b.id),
    )
}

export function addComparisonAsset(ids, id) {
  if (ids.includes(id)) return ids
  if (ids.length >= MAX_COMPARISONS) throw Error(`最多同时对照${MAX_COMPARISONS}个标的，请先移除一个。`)
  return [...ids, id]
}

export function toggleComparisonAsset(ids, id) {
  return ids.includes(id) ? ids.filter((value) => value !== id) : addComparisonAsset(ids, id)
}

export function comparisonColors(ids, previous = {}) {
  const result = {},
    used = new Set()
  for (const id of ids) {
    const color = previous[id]
    if (COMPARISON_PALETTE.includes(color) && !used.has(color)) {
      result[id] = color
      used.add(color)
    }
  }
  for (const id of ids)
    if (!result[id]) {
      const color = COMPARISON_PALETTE.find((value) => !used.has(value))
      result[id] = color
      used.add(color)
    }
  return result
}

export function comparisonDates(calendar, period, asOf, start = '', end = '') {
  const cutoff = String(asOf).replaceAll('-', '')
  let days = [...new Set(calendar.filter((d) => /^\d{8}$/.test(d) && d <= cutoff))].sort()
  if (period === 'custom') {
    const first = start.replaceAll('-', ''),
      last = end.replaceAll('-', '')
    if (!validDay(first) || !validDay(last) || first > last)
      throw Error('请填写有效的起止日期，开始日期不能晚于结束日期。')
    if (last > cutoff) throw Error('结束日期不能晚于当前行情截止日。')
    return days.filter((d) => first <= d && d <= last)
  }
  if (period === 'ytd') return days.filter((d) => d >= cutoff.slice(0, 4) + '0101')
  if (period === 'all') return days
  const count = Number(period)
  return Number.isInteger(count) && count >= 1 ? days.slice(-count) : []
}

export function buildComparison(assets, loads, days, { includeEarlier = false } = {}) {
  const ready = assets.filter((a) => loads[a.id]?.status === 'ready' && loads[a.id].history.rows.length)
  const prices = new Map(
    ready.map((a) => [
      a.id,
      new Map(
        loads[a.id].history.rows.map((r) => {
          const factor = ['stock', 'etf'].includes(a.kind) ? r.adj_factor : 1
          const price = r.close * factor
          return [
            r.trade_date,
            Number.isFinite(r.close) &&
            r.close > 0 &&
            Number.isFinite(factor) &&
            factor > 0 &&
            Number.isFinite(price)
              ? price
              : null,
          ]
        }),
      ),
    ]),
  )
  const first = days.find(
    (d) => ready.length && ready.every((a) => Number.isFinite(prices.get(a.id).get(d))),
  )
  const visibleStart = includeEarlier
    ? days.find((d) => ready.some((a) => Number.isFinite(prices.get(a.id).get(d))))
    : first
  const dates = visibleStart ? days.filter((d) => d >= visibleStart) : []
  const series = assets.map((asset) => ({
    id: asset.id,
    key: comparisonField(asset),
    label: comparisonLabel(asset),
  }))
  const rows = dates.map((day) => ({
    date: iso(day),
    ...Object.fromEntries(series.map((s) => [s.key, null])),
  }))
  const summaries = []
  for (const asset of ready) {
    const history = loads[asset.id].history,
      map = prices.get(asset.id)
    const baseDay = first || dates.find((day) => Number.isFinite(map.get(day))),
      base = map.get(baseDay)
    const key = comparisonField(asset),
      points = dates.map((day, i) => {
        const value = map.get(day) > 0 && Number.isFinite(base) ? (map.get(day) / base) * 100 : null
        rows[i][key] = value
        return value
      })
    summaries.push({
      id: asset.id,
      observations: points.filter((value) => value != null).length,
      value: points.at(-1) ?? null,
      return: baseDay < dates.at(-1) && points.at(-1) != null ? points.at(-1) - 100 : null,
      actualEnd: history.end,
      actualStart: history.start,
      baseDay,
      complete: history.complete_listing_history,
    })
  }
  return {
    rows,
    dates,
    series,
    summaries,
    readyCount: ready.length,
    start: visibleStart ? iso(visibleStart) : null,
    end: dates.length ? iso(dates.at(-1)) : null,
    commonBase: first ? iso(first) : null,
  }
}
