import React, { useEffect, useMemo, useRef, useState } from 'react'
import { createChart, LineSeries, CrosshairMode } from 'lightweight-charts'
import { comparisonCanvasPoints } from './charts/comparison-model.js'
import { fixedAutoscale, horizontalScaleOptions } from './charts/chart-range.js'
import { fmt, pct, sign } from './charts/market-model.js'
import { iso } from './data.js'
import { breadth, etfFlows } from './analysis.js'
import { Select, Stats, Frame, Empty } from './ui.jsx'

// Separate units get separate panes, all sharing the same time scale.
function Trend({ model }) {
  const { rows, lines } = model
  const host = useRef(null),
    api = useRef(null)
  const [hover, point] = useState(null)
  const active = useMemo(
    () => lines.filter(([key]) => rows.some((r) => Number.isFinite(r[key]))),
    [model],
  )
  useEffect(() => {
    point(null)
    if (!active.length || !host.current) return
    const theme = () => {
      const s = getComputedStyle(host.current)
      return { layout: { background: { color: s.backgroundColor }, textColor: s.color } }
    }
    const chart = createChart(host.current, {
      ...theme(),
      autoSize: true,
      handleScale: horizontalScaleOptions,
      crosshair: { mode: CrosshairMode.Normal },
      grid: { vertLines: { visible: false }, horzLines: { color: '#8090ab22' } },
      timeScale: { minBarSpacing: 0.01, borderVisible: false },
      rightPriceScale: { borderVisible: false },
    })
    api.current = chart
    active.forEach(([key, title, color], pane) => {
      const line = chart.addSeries(
        LineSeries,
        {
          color,
          title,
          lineWidth: 2,
          priceLineVisible: false,
          priceFormat: {
            type: 'price',
            precision: key === 'fx' ? 4 : 2,
            minMove: key === 'fx' ? 0.0001 : 0.01,
          },
          pointMarkersVisible: rows.length < 24,
          autoscaleInfoProvider: fixedAutoscale(rows, [key]),
        },
        pane,
      )
      line.setData(comparisonCanvasPoints(rows, key))
    })
    chart.timeScale().fitContent()
    const byDay = new Map(rows.map((r) => [r.date, r]))
    chart.subscribeCrosshairMove((e) => point(byDay.get(e.time) || null))
    const observer = new MutationObserver(() => chart.applyOptions(theme()))
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-app-theme'] })
    return () => {
      observer.disconnect()
      api.current = null
      chart.remove()
    }
  }, [model, active])
  if (!active.length) return <Empty>缺少对应数据，请按模板导入。</Empty>
  const r = hover || rows.at(-1)
  return (
    <>
      <div className="toolbar">
        <b>{r.date}</b>
        {lines.map(([key, title, color]) => (
          <span key={key}>
            <i className="swatch" style={{ background: color }} />
            {title} {fmt(r[key], key === 'fx' ? 4 : 2)}
          </span>
        ))}
        <button onClick={() => api.current?.timeScale().fitContent()}>完整区间</button>
      </div>
      <div
        className="trend"
        ref={host}
        style={{ height: 170 * active.length + 90 }}
        role="img"
        aria-label="时间轴联动图"
      />
    </>
  )
}
export function Leaders({ data, pick }) {
  const { stocks, days } = data
  const model = useMemo(
    () => ({
      rows: breadth(stocks, days),
      lines: [
        ['ratio', '上涨占比 %', '#5792f2'],
        ['upper', '涨停家数', '#ef626a'],
        ['lower', '跌停家数', '#16b791'],
      ],
    }),
    [data],
  )
  const last = model.rows.at(-1)
  const [mode, set] = useState('rise')
  const field = ['rise', 'fall'].includes(mode) ? 'pct' : 'flow'
  const dir = ['rise', 'in'].includes(mode) ? 1 : -1
  const rank = stocks
    .filter((a) => Number.isFinite(a[field]) && dir * a[field] > 0)
    .sort((a, b) => dir * (b[field] - a[field]))
    .slice(0, 100)
  if (!stocks.length) return <Empty>请导入个股日线</Empty>
  return (
    <div className="columns">
      <Frame title="市场情绪">
        <Stats
          items={[
            ['上涨占比', last.n ? fmt(last.ratio, 1) + '%' : '—'],
            ['涨停', last.upper ?? '—', 1],
            ['跌停', last.lower ?? '—', -1],
          ]}
        />
        <Trend model={model} />
        <small>
          当日可算涨跌幅 {last.n}/{stocks.length} 只 · 有涨停价 {last.ut} 只 · 有跌停价 {last.dt}{' '}
          只。只统计收盘封板，未提供限价时留空。
        </small>
      </Frame>
      <section className="panel">
        <h2>
          当日榜单　<small>前 100 名</small>
        </h2>
        <div className="segments">
          {[
            ['rise', '涨幅'],
            ['fall', '跌幅'],
            ['in', '净流入'],
            ['out', '净流出'],
          ].map(([k, l]) => (
            <button key={k} aria-pressed={mode === k} onClick={() => set(k)}>
              {l}
            </button>
          ))}
        </div>
        <div className="scroll-list rank">
          {rank.map((a, i) => (
            <button key={a.id} onClick={() => pick(a)}>
              <span>
                <small>{i + 1}　</small>
                {a.name}
              </span>
              <b className={sign(a[field])}>{field === 'pct' ? pct(a.pct) : fmt(a.flow, 4) + ' 亿'}</b>
            </button>
          ))}
        </div>
        {!rank.length && (
          <Empty>
            {stocks.some((a) => a[field] != null)
              ? '没有符合方向的标的'
              : '数据不足，请提供对应字段或前一交易日'}
          </Empty>
        )}
      </section>
    </div>
  )
}
const metrics = [
  ['total', 'ETF 累计估算净申赎 · 亿元'],
  ['shares', 'ETF 份额 · 亿份'],
  ['finance', '融资余额 · 亿元'],
  ['short', '融券余额 · 亿元'],
  ['rate', '利率 · %'],
  ['fx', '汇率'],
]
export function Macro({ data }) {
  const funds = data.assets.filter((a) => a.kind === 'etf'),
    indices = data.assets.filter((a) => a.kind === 'index')
  const available = metrics.filter(([k]) =>
    ['total', 'shares'].includes(k) ? funds.length : [...data.macro.values()].some((r) => r[k] != null),
  )
  const [id, set] = useState(funds[0]?.id || ''),
    [key, metric] = useState(available[0]?.[0] || '')
  const [index, benchmark] = useState(indices[0]?.id || '')
  const fund = data.byId.get(id),
    etf = ['total', 'shares'].includes(key)
  const model = useMemo(() => {
    if (!key) return
    const base = data.byId.get(index)
    const days = [...new Set([...data.days, ...data.macro.keys()])].sort()
    const window = etf
      ? data.days.filter((d) => d >= fund.rows[0].trade_date && d <= fund.rows.at(-1).trade_date)
      : days
    const result = etf ? etfFlows(fund, window) : null
    const rows = window.map((d, i) => ({
      date: iso(d),
      reference: base?.byDate.get(d)?.close,
      ...(etf ? { ...result.points[i - 1], shares: fund.byDate.get(d)?.shares } : data.macro.get(d)),
    }))
    const lines = [[key, metrics.find((m) => m[0] === key)[1], '#e3a03a']]
    if (base) lines.push(['reference', base.name + ' · 点', '#548cf5'])
    return { rows, lines, missing: result?.missing }
  }, [data, id, key, index])
  if (!model) return <Empty>请导入 ETF 日线、份额和净值，或提供 market 宏观记录。</Empty>
  return (
    <Frame title="宏观与资金">
      <div className="toolbar">
        <Select label="指标" options={available} value={key} onChange={metric} />
        {etf && (
          <Select
            label="ETF"
            value={id}
            options={funds.map((a) => [a.id, a.name + ' · ' + a.code])}
            onChange={set}
          />
        )}
        <Select
          label="对照指数"
          value={index}
          onChange={benchmark}
          options={[['', '无'], ...indices.map((a) => [a.id, a.name])]}
        />
      </div>
      {model.rows.some((r) => r[key] != null) ? (
        <Trend model={model} />
      ) : (
        <Empty>当前标的缺少可计算的数据</Empty>
      )}
      <small>
        {key === 'total'
          ? '按相邻份额变化 × 当日净值累加，只计已知日，缺 ' +
            model.missing +
            ' 段。未处理份额折算，无法据此判断任何机构的买卖。'
          : '按数据记录日期展示，缺失留空。'}{' '}
        指标和指数共用日期轴，纵轴独立。
      </small>
    </Frame>
  )
}
