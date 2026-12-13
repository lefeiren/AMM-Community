import { adjusted, change, iso } from './data.js'

// An explicit blank interrupts a cumulative curve. Missing days never become zero flows.
export function etfFlows(asset, days) {
  let total = 0,
    missing = 0
  const points = []
  for (let i = 1; i < days.length; i++) {
    const row = asset.byDate.get(days[i]),
      prev = asset.byDate.get(days[i - 1])
    const known = Number.isFinite(row?.shares) && Number.isFinite(prev?.shares) && row.nav > 0
    const value = known ? (row.shares - prev.shares) * row.nav : null
    if (known) total += value
    else missing++
    points.push({ date: iso(days[i]), flow: value, total: known ? total : null })
  }
  return { points, missing }
}

export function breadth(stocks, days) {
  const points = []
  // Linear in rows, including when the input is a sparse panel.
  const counters = new Map(days.map((d) => [d, { date: iso(d), up: 0, n: 0, ut: 0, dt: 0, u: 0, d: 0 }]))
  const prior = new Map(days.map((d, i) => [d, days[i - 1]]))
  for (const stock of stocks)
    for (const row of stock.rows) {
      const c = counters.get(row.trade_date)
      if (!c) continue
      const prev = stock.byDate.get(prior.get(row.trade_date))
      const pct = change(adjusted(prev), adjusted(row))
      if (pct != null) {
        c.n++
        if (pct > 0) c.up++
      }
      if (row.limit_up != null) {
        c.ut++
        if (row.close === row.limit_up) c.u++
      }
      if (row.limit_down != null) {
        c.dt++
        if (row.close === row.limit_down) c.d++
      }
    }
  for (const c of counters.values())
    points.push({
      ...c,
      ratio: c.n ? (100 * c.up) / c.n : null,
      upper: c.ut ? c.u : null,
      lower: c.dt ? c.d : null,
    })
  return points
}

// Independent signals only. No portfolio simulation, no forward fills, no automated trading.
export function evaluate(asset, days, { rule, fast, slow, hold, bp }) {
  if (
    !['cross', 'break'].includes(rule) ||
    ![fast, slow, hold, bp].every(Number.isInteger) ||
    fast < 1 ||
    slow < 2 ||
    slow > 250 ||
    (rule === 'cross' && fast >= slow) ||
    hold < 1 ||
    hold > 60 ||
    bp < 0 ||
    bp > 500
  )
    throw Error('参数范围有误，快线应短于慢线')
  const price = days.map((d) => adjusted(asset.byDate.get(d)))
  const mean = (i, n) => price.slice(i + 1 - n, i + 1).reduce((a, b) => a + b, 0) / n
  const events = []
  let eligible = 0
  for (let i = slow; i < days.length; i++) {
    const window = price.slice(i - slow, i + 1)
    if (!window.every(Number.isFinite)) continue
    eligible++
    const signal =
      rule === 'cross'
        ? mean(i, fast) > mean(i, slow) && mean(i - 1, fast) <= mean(i - 1, slow)
        : price[i] > Math.max(...window.slice(0, -1))
    if (!signal) continue
    const entry = days[i + 1],
      exit = days[i + 1 + hold]
    const buy = asset.byDate.get(entry),
      sell = asset.byDate.get(exit)
    const item = { date: days[i], entry, exit, net: null, status: '待观察' }
    if (entry) {
      if (!adjusted(buy, 'open') || buy.vol === 0) item.status = '买入数据不足'
      else if (buy.limit_up != null && buy.open >= buy.limit_up) item.status = '开盘涨停'
      else if (exit) {
        if (!adjusted(sell) || sell.vol === 0) item.status = '卖出数据不足'
        else if (sell.limit_down != null && sell.close <= sell.limit_down) item.status = '收盘跌停'
        else {
          item.net = change(adjusted(buy, 'open') * (1 + bp / 10000), adjusted(sell) * (1 - bp / 10000))
          item.status = '可计算'
        }
      }
    }
    events.push(item)
  }
  const done = events.filter((r) => r.net != null)
  return {
    events,
    eligible,
    done: done.length,
    mean: done.length ? done.reduce((a, r) => a + r.net, 0) / done.length : null,
    win: done.length ? (100 * done.filter((r) => r.net > 0).length) / done.length : null,
  }
}
