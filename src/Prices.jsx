import React, { useState, useMemo } from 'react'
import KlineChart from './charts/KlineChart.jsx'
import ComparisonChart from './charts/ComparisonChart.jsx'
import {
  KLINE_FREQUENCIES,
  INITIAL_KLINE_CONFIG,
  buildKlines,
  klineIndicators,
} from './charts/kline-model.js'
import {
  comparisonColors,
  comparisonAxis,
  comparisonQuoteLookup,
  buildComparison,
  toggleComparisonAsset,
} from './charts/comparison-model.js'
import { pct, sign } from './charts/market-model.js'
import { iso } from './data.js'
import { Frame, Empty, Picker, Select } from './ui.jsx'
import './charts/kline.css'
import './charts/comparison.css'

export function Prices({ data, asset, pick, compare }) {
  const [cfg, set] = useState(INITIAL_KLINE_CONFIG),
    [tone, palette] = useState('red-up')
  const [ranges, save] = useState({})
  const update = (k) => (v) => set((prev) => ({ ...prev, [k]: v }))
  const freq = cfg.frequency,
    adj = asset.hasFactors ? cfg.adjustment : 'raw'
  const key = asset.id + '/' + freq + '/' + adj
  const result = useMemo(() => buildKlines(asset, asset, freq, adj), [asset, freq, adj])
  const rows = useMemo(() => klineIndicators(result.bars), [result])
  return (
    <div className="split kline-module">
      <Picker assets={data.assets} selected={[asset.id]} pick={pick} />
      <Frame
        title={asset.name + ' · ' + asset.code}
        extra={<button onClick={() => compare(asset)}>走势对照 ↗</button>}
      >
        <div className="toolbar">
          <div className="segments">
            {KLINE_FREQUENCIES.map(([k, label]) => (
              <button key={k} aria-pressed={freq === k} onClick={() => update('frequency')(k)}>
                {label}
              </button>
            ))}
          </div>
          {[
            ['ma', '均线'],
            ['volume', '成交量'],
            ['macd', 'MACD'],
            ['rsi', 'RSI'],
          ].map(([k, name]) => (
            <label key={k}>
              <input type="checkbox" checked={cfg[k]} onChange={(e) => update(k)(e.target.checked)} />{' '}
              {name}
            </label>
          ))}
          <Select
            label="配色"
            value={tone}
            onChange={palette}
            options={[
              ['red-up', '红涨绿跌'],
              ['green-up', '绿涨红跌'],
            ]}
          />
          {asset.hasFactors ? (
            <Select
              label="价格"
              value={adj}
              onChange={update('adjustment')}
              options={[
                ['qfq', '前复权'],
                ['raw', '不复权'],
              ]}
            />
          ) : (
            <small>{['stock', 'etf'].includes(asset.kind) ? '原始价格' : '指数点位'}</small>
          )}
        </div>
        {rows.some((r) => r.valid) ? (
          <KlineChart
            key={key}
            rows={rows}
            asset={asset}
            config={cfg}
            chartKey={key}
            priceAxis={{
              value: ranges[key] || null,
              save: (v) => save((prev) => ({ ...prev, [key]: v })),
            }}
            preferenceScope="tab"
            tone={tone}
          />
        ) : (
          <Empty>暂无有效价格</Empty>
        )}
        <small>
          {rows.length} 根 · {iso(rows[0]?.start)} 至 {iso(rows.at(-1)?.end)} ·
          标注仅在当前数据集和标签页内保留。
          {result.issues.missingFactors > 0 ? '缺失复权因子的周期留空。' : ''}
        </small>
      </Frame>
    </div>
  )
}

export function Compare({ data, ids, change }) {
  const [start, from] = useState(iso(data.days[0])),
    [end, to] = useState(iso(data.last))
  const [visible, show] = useState()
  const assets = useMemo(() => ids.map((id) => data.byId.get(id)), [ids, data])
  const { result, quotes, spec } = useMemo(() => {
    const loads = Object.fromEntries(
      assets.map((a) => [
        a.id,
        {
          status: 'ready',
          history: {
            rows: a.rows,
            start: a.rows[0].trade_date,
            end: a.rows.at(-1).trade_date,
          },
        },
      ]),
    )
    const days = data.days.filter((day) => start <= iso(day) && iso(day) <= end)
    const result = buildComparison(assets, loads, days)
    const spec = {
      ...comparisonAxis(result.rows, result.series),
      fields: result.series.map((s) => s.key),
      colors: comparisonColors(ids),
    }
    return { result, spec, quotes: comparisonQuoteLookup(assets, loads) }
  }, [data, assets, ids, start, end])
  function pick(a) {
    change(toggleComparisonAsset(ids, a.id))
    show(undefined)
  }
  return (
    <div className="split">
      <Picker multi assets={data.assets} selected={ids} pick={pick} />
      <Frame title="个股、板块、大盘走势对照" extra={<small>已选 {ids.length}/30</small>}>
        <div className="toolbar">
          <input
            type="date"
            aria-label="起始日期"
            value={start}
            onChange={(e) => from(e.target.value)}
          />
          至 <input type="date" aria-label="结束日期" value={end} onChange={(e) => to(e.target.value)} />
          <button
            onClick={() => {
              from(iso(data.days[0]))
              to(iso(data.last))
            }}
          >
            全部可用
          </button>
          <button
            disabled={!ids.length}
            onClick={() => {
              change([])
              show(undefined)
            }}
          >
            清空
          </button>
        </div>
        <div className="toolbar">
          {assets.map((a) => {
            const v = result.summaries.find((s) => s.id === a.id)?.return
            return (
              <button key={a.id} onClick={() => pick(a)}>
                {a.name} <span className={sign(v)}>{pct(v)}</span> ×
              </button>
            )
          })}
        </div>
        {!ids.length ? (
          <Empty>从标的列表选择最多 30 只个股、板块、指数或 ETF。</Empty>
        ) : !start || !end || start > end ? (
          <Empty>请检查起止日期。</Empty>
        ) : result.rows.length < 2 ? (
          <Empty>区间内没有共同基期或不足两日，请检查所选标的及日期。</Empty>
        ) : (
          <>
            <small>共同起点 {result.commonBase} = 100 · 悬停查看原始收盘价 · 点击图例切换曲线</small>
            <ComparisonChart
              key={ids.join(',') + start + end}
              rows={result.rows}
              series={result.series}
              spec={spec}
              quotes={quotes}
              height={460}
              visibleSeries={visible}
              onVisibleSeriesChange={show}
            />
          </>
        )}
      </Frame>
    </div>
  )
}
