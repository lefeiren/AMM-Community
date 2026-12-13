import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dataset, parseCSV, sampleCSV } from '../src/data.js'
import { demoRows } from '../src/demo.js'
import { breadth, etfFlows, evaluate } from '../src/analysis.js'
import { buildKlines, klineIndicators } from '../src/charts/kline-model.js'
import { summary, groupRows, layout } from '../src/charts/market-model.js'
import {
  buildComparison,
  toggleComparisonAsset,
  comparisonQuoteLookup,
} from '../src/charts/comparison-model.js'

const candles = (closes, extra = {}) =>
  closes.map((v, i) => ({
    code: 'X',
    name: '测试',
    date: new Date(Date.UTC(2024, 0, i + 1)).toISOString().slice(0, 10),
    open: v,
    close: v,
    high: v,
    low: v,
    volume: 5,
    ...extra,
  }))
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, a + ' != ' + b)
const breakout = { rule: 'break', fast: 1, slow: 2, hold: 1, bp: 10 }

test('reproducible fixture contains synthetic codes only', () => {
  const csv = readFileSync(new URL('../examples/example.csv', import.meta.url), 'utf8')
  assert.equal(
    csv.replace(/\r\n/g, '\n'),
    sampleCSV(demoRows({ sessions: 70, groups: 3, members: 3 })).replace(/\r\n/g, '\n'),
  )
  const data = parseCSV(csv)
  assert.equal(data.days.length, 70)
  assert.equal(data.stocks.length, 9)
  assert.equal(data.assets.length, 16)
  assert.equal(data.macro.size, 70)
  assert.equal(data.demo, false)
  assert.ok(data.assets.every((a) => /^(FUND|SIM|SEC|IDX)\d+$/.test(a.code)))
})
test('full simulation produces all 12 sectors, all selectable', () => {
  const data = dataset(demoRows(), true)
  assert.equal(data.days.length, 520)
  assert.equal(data.count, 83720)
  const chart = layout(data.stocks, 'cap', '1', 1200, 600)
  assert.equal(chart.cells.length, 144)
  assert.equal(chart.groups.length, 12)
  assert.ok(chart.groups.every((g) => g.items.length && Number.isFinite(g.value)))
  assert.ok(data.stocks.every((a) => Number.isFinite(a.r500)))
})
test('header, encoding, quotes, leading zeros and sorting are preserved', () => {
  const rows = candles([11, 12], { name: '含,符号"名"', code: '000001' })
  const data = parseCSV(sampleCSV(rows.reverse()))
  assert.equal(data.stocks[0].name, rows[0].name)
  assert.equal(data.stocks[0].code, '000001')
  assert.equal(data.stocks[0].close, 12)
  assert.throws(() => parseCSV('code,name\nA,B'), /必填/)
  assert.throws(() => parseCSV('code,name,date,open,high,low,close\nA,"B,42'), /第 2 行/)
})
test('reject duplicates, impossible prices, invalid dates, negatives and unknown types', () => {
  const rows = candles([10, 20])
  assert.throws(() => dataset([rows[0], rows[0]]), /重复日期/)
  for (const patch of [
    { high: 9 },
    { low: 11 },
    { open: 0 },
    { date: '2024-02-31' },
    { adj_factor: 0 },
    { close: 'NaN' },
    { kind: '__proto__' },
    { volume: -1 },
    { limit_down: 11 },
    { code: '@X' },
  ]) {
    assert.throws(() => dataset([{ ...rows[0], ...patch }]), /第 2 行/)
  }
})
test('missing records and factors do not simulate 0% or zero turnover', () => {
  const rows = candles([10, 11, 12], { adj_factor: 1 })
  rows[1].adj_factor = null
  const data = dataset([...rows, ...candles([12], { code: 'Y' })])
  const [s, y] = data.stocks
  assert.equal(s.pct, null)
  assert.equal(data.hasGaps, true)
  assert.equal(y.now, undefined)
  assert.equal(summary(data.stocks, '1').missing, 2)
  assert.equal(groupRows(data.stocks, 'l1', '1')[0].amount, null)
  assert.equal(buildKlines(s, s, 'D').bars[1].valid, false)
  assert.equal(buildKlines(s, s, 'M').bars[0].valid, false)
  assert.equal(buildKlines(s, s, 'D', 'raw').bars[1].close, 11)
  assert.equal(breadth(data.stocks, data.days).at(-1).upper, null)
})
test('no factor at all explicitly selects raw prices, missing cap enables equal areas', () => {
  const data = dataset(candles([10, 12]))
  assert.equal(data.hasRaw, true)
  near(data.stocks[0].pct, 20)
  assert.equal(layout(data.stocks, 'equal', '1', 100, 100).cells.length, 1)
  assert.equal(data.stocks[0].flow, null)
})
test('adjustment, volumes and indicator warm-up', () => {
  const rows = candles(
    Array.from({ length: 260 }, (_, i) => 20 + i),
    { adj_factor: 2 },
  )
  rows[0].adj_factor = 1
  const a = dataset(rows).stocks[0],
    bars = buildKlines(a, a).bars,
    indicators = klineIndicators(bars)
  assert.equal(bars[0].close, 10)
  assert.equal(buildKlines(a, a, 'W').bars[0].volume, 35)
  assert.equal(buildKlines(a, a, 'M').bars[0].volume, 155)
  assert.equal(buildKlines(a, a, 'Q').bars.length, 3)
  assert.equal(buildKlines(a, a, 'Y').bars[0].count, 260)
  assert.equal(indicators[3].ma5, null)
  assert.equal(indicators[4].ma5, 20)
  assert.equal(indicators[248].ma250, null)
  assert.equal(indicators[32].macd, null)
  assert.ok(Number.isFinite(indicators[33].macd))
  assert.equal(indicators[24].rsi24, 100)
})
test('common base, ETF adjustment and raw tooltip, no overlapping history', () => {
  const rows = candles([10, 11, 12]),
    funds = candles([22, 21, 12], { kind: 'etf', adj_factor: 1 }).slice(1)
  funds[1].adj_factor = 2
  const data = dataset([...rows, ...funds])
  const [x, y] = data.assets
  const loads = Object.fromEntries(data.assets.map((a) => [a.id, { status: 'ready', history: a }]))
  const result = buildComparison(data.assets, loads, data.days)
  assert.equal(result.commonBase, '2024-01-02')
  near(result.rows[0][x.id], 100)
  near(result.rows[1][y.id], (24 / 21) * 100)
  assert.equal(comparisonQuoteLookup(data.assets, loads).get(y.id).closes.get(data.last), 12)
  assert.equal(buildComparison(data.assets, loads, data.days.slice(0, 1)).rows.length, 0)
  const full = Array.from({ length: 30 }, (_, i) => String(i))
  assert.throws(() => toggleComparisonAsset(full, '30'), /30/)
  assert.equal(toggleComparisonAsset(full, '12').length, 29)
})
test('ETF flow uses the current NAV, missing shares interrupt two adjacent days', () => {
  const rows = candles([1, 1, 1, 1, 1], { kind: 'etf', nav: 2 })
  ;[1, 3, null, 2, 3].forEach((v, i) => (rows[i].shares = v))
  const data = dataset(rows),
    result = etfFlows(data.assets[0], data.days)
  assert.equal(result.missing, 2)
  assert.deepEqual(
    result.points.map((p) => p.total),
    [4, null, null, 6],
  )
})
test('D0 uses no future data, fee applied on both sides, earliest sale D2', () => {
  const data = dataset(candles([10, 9, 11, 12, 13]))
  const a = data.stocks[0],
    event = evaluate(a, data.days, breakout).events[0]
  assert.equal(event.date, '20240103')
  assert.equal(event.entry, '20240104')
  assert.equal(event.exit, '20240105')
  near(event.net, ((13 * 0.999) / (12 * 1.001) - 1) * 100)
  const partial = evaluate(a, data.days.slice(0, 3), breakout)
  assert.equal(partial.events[0].date, event.date)
  assert.equal(partial.done, 0)
  assert.equal(partial.win, null)
  assert.throws(() => evaluate(a, data.days, { ...breakout, hold: 0 }))
})
test('one-sided or unavailable trading cannot enter signal returns', () => {
  for (const [i, patch] of [
    [3, { volume: 0 }],
    [4, { volume: 0 }],
    [3, { limit_up: 12 }],
    [4, { limit_down: 13 }],
  ]) {
    const rows = candles([10, 9, 11, 12, 13])
    Object.assign(rows[i], patch)
    const data = dataset(rows)
    assert.equal(evaluate(data.stocks[0], data.days, breakout).done, 0)
  }
})
test('moving-average crossover fires once and does not look past gaps', () => {
  const data = dataset(candles([12, 10, 12, 14, 16]))
  const result = evaluate(data.stocks[0], data.days, { ...breakout, rule: 'cross' })
  assert.equal(result.events.length, 1)
  assert.equal(result.events[0].date, '20240103')
})

test('a partial year without a prior-year anchor is not a YTD return', () => {
  assert.equal(dataset(candles([10, 11])).stocks[0].rytd, null)
  const rows = candles([10, 11])
  rows[0].date = '2023-12-29'
  near(dataset(rows).stocks[0].rytd, 10)
  rows[0].date = '2022-12-30'
  assert.equal(dataset(rows).stocks[0].rytd, null)
})

test('tiny numeric local quote amounts survive JSON while CSV requires decimal text', () => {
  const rows = candles([10, 11], { amount: 5e-7 })
  assert.equal(dataset(JSON.parse(JSON.stringify(rows))).stocks[0].amount, 5e-7)
  assert.throws(() => parseCSV(sampleCSV(rows)), /amount 数值无效/)
  for (const amount of [-5e-7, Infinity, NaN, 1e16])
    assert.throws(() => dataset(candles([10], { amount })), /amount 数值无效/)
})
