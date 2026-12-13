import React, { useMemo, useRef, useState } from 'react'
import MapCanvas from './charts/MapCanvas.jsx'
import {
  PERIODS,
  pct,
  fmt,
  sign,
  periodName,
  value,
  summary,
  color,
  groupRows,
  matches,
  sortStocks,
  partition,
} from './charts/market-model.js'
import { iso } from './data.js'
import { Frame, Empty, Stats, Select } from './ui.jsx'

export function Home({ data, open, choose }) {
  const stats = summary(data.stocks, '1')
  const ungrouped = data.local && data.stocks.length && data.stocks.every((a) => a.l1 === '未分类')
  const groups = ungrouped
    ? [...data.stocks].sort((a, b) => (b.amount ?? 0) - (a.amount ?? 0)).slice(0, 12)
        .map((a) => ({ name: a.name, code: a.code, value: a.pct, equal: 1, cap: a.amount }))
    : groupRows(data.stocks, 'l1', '1')
  const weight = groups.every((g) => g.cap > 0) ? 'cap' : 'equal'
  const tiles = partition(
    groups
      .sort((a, b) => b[weight] - a[weight])
      .slice(0, 12)
      .map((g) => ({ ...g, weight: g[weight] })),
    0,
    0,
    100,
    66,
  )
  return (
    <div className="hero">
      <div>
        <small className="eyebrow">ASHARE MARKET MAP　/　社区版</small>
        <h1>
          <span>AMM，</span>
          <br />
          你的 A 股<br />
          复盘地图
        </h1>
        <p>从全市场云图出发，沿同一时间轴观察个股、板块、大盘和资金的变化。</p>
        <div className="toolbar">
          <button className="primary" onClick={() => choose('')}>
            进入看板　↗
          </button>
          <button onClick={open}>{globalThis.ammLocal ? (data.local ? '管理行情' : '获取真实行情') : '导入数据'}</button>
        </div>
        <Stats
          items={[
            [data.demo ? '模拟个股' : '本地个股', stats.total],
            ['上涨', stats.up, 1],
            ['下跌', stats.down, -1],
          ]}
        />
      </div>
      <section className="panel preview">
        <div className="line">
          <h2>市场云图</h2>
          <small>{iso(data.last)}</small>
        </div>
        {tiles.length ? (
          <div className="tiles">
            {tiles.map((g, i) => (
              <button
                key={g.code || g.name}
                style={{
                  top: (g.y / 66) * 100 + '%',
                  left: g.x + '%',
                  width: g.w + '%',
                  height: (g.h / 66) * 100 + '%',
                  background: color(g.value),
                  animationDelay: i * 22 + 'ms',
                }}
                onClick={() => choose(ungrouped ? '' : g.name, g.code)}
                title={g.name + ' ' + pct(g.value)}
              >
                <strong>{g.name}</strong>
                {pct(g.value)}
              </button>
            ))}
          </div>
        ) : (
          <Empty>导入个股日线后可查看行业云图</Empty>
        )}
        <small>{ungrouped ? (weight === 'cap' ? '按成交额显示最多 12 只股票' : '等面积显示最多 12 只股票') + ' · 点击查看 K 线' :
          '按' + (weight === 'cap' ? '市值' : '数量') + '取前 12 个行业 · 点击查看成分股'}</small>
      </section>
    </div>
  )
}

export function Market({ data, pick, sector, setSector }) {
  const [p, period] = useState('1'),
    [q, search] = useState(''),
    [layer, level] = useState('stocks')
  const [area, size] = useState(data.stocks.every((a) => a.cap > 0) ? 'cap' : 'equal')
  const [sort, order] = useState('cap'),
    [precision, setPrecision] = useState(false)
  const canvas = useRef(null)
  const groups = useMemo(() => groupRows(data.stocks, 'l1', p).sort((a, b) => b.cap - a.cap), [data, p])
  const rows = useMemo(
    () => data.stocks.filter((a) => (!sector || a.l1 === sector) && matches(a, q)),
    [data, sector, q],
  )
  const s = summary(rows, p),
    n = rows.filter((a) => a[area] > 0).length
  const jump = (name) => {
    setSector(name)
    level('stocks')
    search('')
  }
  if (!data.stocks.length) return <Empty>需要至少一只个股日线。其他标的可在「个股指标」查看。</Empty>
  return (
    <div className="split">
      <aside className="picker">
        <h2>板块导航</h2>
        <Select
          label="行业"
          value={sector}
          onChange={jump}
          options={[['', '全部板块'], ...groups.map((g) => [g.name, g.name + ' · ' + pct(g.value)])]}
        />
        <input
          type="search"
          placeholder="名称、代码或行业"
          value={q}
          onChange={(e) => search(e.target.value)}
          aria-label="搜索个股"
        />
        <Select
          label="排序"
          value={sort}
          onChange={order}
          options={[
            ['cap', '市值优先'],
            ['up', '涨幅优先'],
            ['down', '跌幅优先'],
            ['name', '按名称'],
          ]}
        />
        <small>
          {s.total} 只 · {periodName(p)}涨跌幅
        </small>
        <StockList rows={rows} pick={pick} sort={sort} p={p} key={q + sector} />
      </aside>
      <Frame
        title={sector || '全市场云图'}
        extra={sector && <button onClick={() => jump('')}>全市场 ↗</button>}
      >
        <div className="toolbar">
          <Select label="周期" value={p} onChange={period} options={PERIODS} />
          <Select
            label="面积"
            value={area}
            onChange={size}
            options={[
              ['cap', '总市值'],
              ['amount', '成交额'],
              ['equal', '等面积'],
            ]}
          />
          <Select
            label="视图"
            value={layer}
            onChange={level}
            options={[
              ['stocks', '个股'],
              ['sectors', '板块'],
            ]}
          />
          <label>
            <input
              type="checkbox"
              checked={precision}
              onChange={(e) => setPrecision(e.target.checked)}
            />{' '}
            精确选点
          </label>
        </div>
        <Stats
          items={[
            [periodName(p) + '上涨占比', s.known ? fmt(s.ratio, 1) + '%' : '—'],
            ['上涨', s.up, 1],
            ['下跌', s.down, -1],
            ['持平', s.flat],
            ['缺失', s.missing],
          ]}
        />
        <div className="bar">
          {[s.up, s.down, s.flat, s.missing].map((v, i) => (
            <span key={i} style={{ flex: v }} />
          ))}
        </div>
        {n ? (
          <MapCanvas
            rows={rows}
            period={p}
            area={area}
            layer={layer}
            groupField="l1"
            settings={{ limit: 3, tone: 'cn', labels: true }}
            canvasRef={canvas}
            onSelect={(code) => pick(data.byId.get('stock:' + code))}
            onSector={jump}
            resetToken={JSON.stringify([sector, area, layer, q])}
            getPath={(code) => ({
              close: data.byId
                .get('stock:' + code)
                ?.rows.slice(-40)
                .map((r) => r.close),
            })}
            boxMode={false}
            precision={precision}
            dual={false}
            periodB="20"
            split={50}
          />
        ) : (
          <Empty>{rows.length ? '没有有效权重，请选择等面积' : '没有匹配的个股'}</Empty>
        )}
        <small>
          红涨绿跌 · 灰色为持平或缺失 · 板块按有效市值加权，无市值时等权。面积有效 {n}/{s.total}{' '}
          只，统计包含全部筛选结果。
        </small>
      </Frame>
    </div>
  )
}
function StockList({ rows, pick, p, sort }) {
  const [max, more] = useState(80)
  return (
    <div className="scroll-list">
      {sortStocks(rows, p, sort)
        .slice(0, max)
        .map((a) => (
          <button key={a.id} onClick={() => pick(a)}>
            <span>
              {a.name}
              <small>{a.code}</small>
            </span>
            <b className={sign(value(a, p))}>{pct(value(a, p))}</b>
          </button>
        ))}
      {rows.length > max && <button onClick={() => more(max + 80)}>显示更多</button>}
    </div>
  )
}
