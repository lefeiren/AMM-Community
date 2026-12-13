import React, { useMemo, useState } from 'react'
import { evaluate } from './analysis.js'
import { iso } from './data.js'
import { pct, sign } from './charts/market-model.js'
import { Picker, Stats, Empty, Select } from './ui.jsx'

export default function Research({ data, pick, initial }) {
  const [asset, choose] = useState(initial.kind === 'stock' ? initial : data.stocks[0])
  const [params, set] = useState({ rule: 'cross', fast: '5', slow: '20', hold: '5', bp: '10' })
  const update = (k) => (v) => set((prev) => ({ ...prev, [k]: v }))
  const [day, cut] = useState(data.last)
  const result = useMemo(() => {
    if (!asset) return
    if (
      [params.slow, params.hold, params.bp, ...(params.rule === 'cross' ? [params.fast] : [])].some(
        (v) => !v.trim(),
      )
    )
      return { error: '请填写全部参数' }
    try {
      return evaluate(
        asset,
        data.days.filter((d) => d <= day),
        {
          rule: params.rule,
          fast: +params.fast,
          slow: +params.slow,
          hold: +params.hold,
          bp: +params.bp,
        },
      )
    } catch (e) {
      return { error: e.message }
    }
  }, [asset, params, day, data])
  if (!asset) return <Empty>策略示例需要个股数据</Empty>
  const cross = params.rule === 'cross'
  function number(k, name, min, max) {
    return (
      <label className="field">
        {name}
        <input
          type="number"
          min={min}
          max={max}
          value={params[k]}
          onChange={(e) => update(k)(e.target.value)}
        />
      </label>
    )
  }
  return (
    <div className="split">
      <Picker assets={data.stocks} selected={[asset.id]} pick={choose} />
      <section className="panel">
        <div className="line">
          <h2>{asset.name} · 示例策略回测</h2>
          <button onClick={() => pick(asset)}>查看 K 线 ↗</button>
        </div>
        <div className="toolbar">
          <Select
            label="规则"
            value={params.rule}
            onChange={update('rule')}
            options={[
              ['cross', '均线上穿'],
              ['break', '收盘新高'],
            ]}
          />
          <Select
            label="截至"
            value={day}
            onChange={cut}
            options={data.days
              .slice()
              .reverse()
              .map((d) => [d, iso(d)])}
          />
          {cross && number('fast', '快线', 1, 249)}
          {number('slow', cross ? '慢线' : '前期天数', 2, 250)}
          {number('hold', '持有天数', 1, 60)}
          {number('bp', '单边费用 bp', 0, 500)}
        </div>
        <p>
          {cross ? '快均线从不高于慢均线变为高于慢均线。' : '当天收盘价超过此前指定天数内的最高收盘价。'}
          收盘产生信号，下一交易日开盘参考买入，持有 N 个交易日后收盘参考卖出，最早买入次日可卖。1 bp =
          0.01%。
        </p>
        {result.error ? (
          <p role="alert">{result.error}</p>
        ) : (
          <>
            <Stats
              items={[
                ['有效观察日', result.eligible],
                ['信号', result.events.length],
                ['可计算', result.done],
                ['正收益占比', pct(result.win).replace(/^\+/, '')],
                ['平均净收益', pct(result.mean), result.mean],
              ]}
            />
            <small>
              各信号独立统计，可重叠。开盘涨停、卖出日收盘跌停、零成交量和缺价等样本单列，不计入收益均值。缺限价或成交量时无法验证对应条件。未计滑点、排队和组合仓位。
            </small>
            {!result.events.length ? (
              <Empty>{result.eligible ? '观察期内无信号' : '连续行情不足，请缩短窗口或补充日线'}</Empty>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      {['信号日', '参考买入', '参考卖出', '状态', '净收益'].map((x) => (
                        <th key={x}>{x}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {result.events
                      .slice(-200)
                      .reverse()
                      .map((e) => (
                        <tr key={e.date}>
                          <td>{iso(e.date)}</td>
                          <td>{iso(e.entry)}</td>
                          <td>{iso(e.exit)}</td>
                          <td>{e.status}</td>
                          <td className={sign(e.net)}>{pct(e.net)}</td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            )}
            <small>列出最近 200 条信号 · 仅供演示，不代表真实成交或投资建议。</small>
          </>
        )}
      </section>
    </div>
  )
}
