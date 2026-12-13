import React, { useRef, useState, useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import { parseCSV, sampleCSV, dataset, MAX_BYTES, iso } from './data.js'
import { demoRows } from './demo.js'
import { drawingCache } from './charts/kline-drawings.js'
import notice0 from '../licenses/TradingView-NOTICE.txt?raw'
import notice1 from '../licenses/react.txt?raw'
import notice2 from '../licenses/react-dom.txt?raw'
import notice3 from '../licenses/scheduler.txt?raw'
import notice4 from '../licenses/lightweight-charts.txt?raw'
import notice5 from '../licenses/fancy-canvas.txt?raw'
import { Home, Market } from './Market.jsx'
import { Prices, Compare } from './Prices.jsx'
import { Leaders, Macro } from './Trends.jsx'
import Research from './Research.jsx'
import LocalMarket, { service, sourceTitle, localData } from './LocalMarket.jsx'
import './theme.css'

const sections = {
  map: '全市场云图',
  price: '个股指标',
  rank: '榜单与情绪',
  compare: '走势对照',
  macro: '宏观与资金',
  research: '策略研究',
}
const notices = {
  'TradingView-NOTICE': notice0,
  react: notice1,
  'react-dom': notice2,
  scheduler: notice3,
  'lightweight-charts': notice4,
  'fancy-canvas': notice5,
}
const demo = () => dataset(demoRows(), true)

function download() {
  const sample = sampleCSV(demoRows({ sessions: 70, groups: 3, members: 3 }))
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([sample], { type: 'text/csv;charset=utf-8' }))
  link.download = 'amm-example.csv'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 2000)
}
function Import({ data, dialog, replace, opened, close }) {
  const [tab, switchTab] = useState(service ? 'local' : 'csv')
  const input = useRef(null),
    [message, error] = useState(''),
    [busy, wait] = useState(false)
  async function load(e) {
    const file = e.target.files[0]
    e.target.value = ''
    if (!file) return
    error('')
    wait(true)
    try {
      if (file.size > MAX_BYTES) throw Error('文件超过 32 MiB')
      let text
      try {
        text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())
      } catch {
        throw Error('读取失败，请使用 UTF-8 编码的 CSV')
      }
      replace(parseCSV(text))
    } catch (err) {
      error(err.message + '。当前数据未变。')
    } finally {
      wait(false)
    }
  }
  return (
    <dialog
      aria-label="本地数据"
      ref={dialog}
      onCancel={(e) => {
        if (busy) e.preventDefault()
      }}
      onClose={() => { error(''); close() }}
    >
      <div className="line">
        <h2>本地数据</h2>
        <button disabled={busy} aria-label="关闭" onClick={() => dialog.current.close()}>
          ×
        </button>
      </div>
      {service && <div className="toolbar">
        <button disabled={busy} aria-pressed={tab === 'local'} onClick={() => switchTab('local')}>本机行情库</button>
        <button disabled={busy} aria-pressed={tab === 'csv'} onClick={() => switchTab('csv')}>CSV 与演示</button>
      </div>}
      {tab === 'local' && opened && <LocalMarket dialog={dialog} replace={replace} />}
      {tab === 'csv' && <>
      <b>
        {data.local ? sourceTitle(data.local.source) : data.demo ? '模拟数据' : '本地导入'} · {data.assets.length} 个标的 ·{' '}
        {data.count.toLocaleString()} 条记录
      </b>
      <p>
        选择自己的 UTF-8
        CSV，无需账号或数据库。导入成功会替换本页数据和图表标注。文件仅在本标签页内处理，刷新后恢复本机行情或演示。
      </p>
      <small>
        32 MiB 以内，最多 20 万行。必填列为 code、name、date、open、high、low、close。完整字段见模板。
      </small>
      <input type="file" ref={input} accept=".csv,text/csv" onChange={load} hidden />
      <div className="toolbar">
        <button className="primary" disabled={busy} onClick={() => input.current.click()}>
          {busy ? '读取中…' : '选择 CSV'}
        </button>
        <button onClick={download}>下载示例 CSV</button>
        {!data.demo && (
          <button disabled={busy} onClick={() => replace(demo())}>
            恢复演示
          </button>
        )}
      </div>
      {message && <p role="alert">{message}</p>}
      {!service && <p className="offline-hint">想自动获取真实行情？在完整解压的社区版中打开「启动社区版.command」（Mac）或 Start-AMM.bat（Windows），需要 Python 3.9+。单文件版始终离线。</p>}
      </>}
    </dialog>
  )
}

function Workspace({ data, replace, startupError }) {
  const [opened, show] = useState(false)
  const [notice, notify] = useState(startupError)
  useEffect(() => {
    if (!service || opened) return
    let active = true
    const check = async () => {
      try {
        const status = await service.status()
        if (!active) return
        const report = status.report
        if (startupError && data.demo) notify(startupError)
        else if (status.progress) notify('本机行情正在更新')
        else if (status.error) notify(status.error)
        else if (status.configured && status.config.source === 'tushare' && !status.hasToken && status.config.auto)
          notify('自动更新等待个人 Token')
        else if (report.id && data.local && report.id !== data.local.report.id)
          notify(report.current ? '本机行情已更新，点击管理' : '本轮行情未到齐，点击查看')
        else if (!report.current && report.id && data.local) notify('部分行情未到齐，点击查看')
        else if (data.demo && status.configured && report.id) notify('查看本机更新情况')
        else notify('')
      } catch (err) {
        if (active) notify(err.message)
      }
    }
    check()
    const timer = setInterval(check, 15000)
    return () => { active = false; clearInterval(timer) }
  }, [opened, data, startupError])
  const [revision, increment] = useState(0)
  const [page, set] = useState('home'),
    [asset, select] = useState(data.stocks[0] || data.assets[0])
  const [sector, setSector] = useState('')
  const benchmark = data.assets.find((a) => a.kind === 'index')
  const [ids, change] = useState(data.demo ? [asset.id, benchmark.id] : [])
  const [theme, mode] = useState('系统')
  const dialog = useRef(null),
    licenses = useRef(null)
  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    function update() {
      document.documentElement.dataset.appTheme =
        theme === '深色' || (theme === '系统' && media.matches) ? 'dark' : 'light'
    }
    update()
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [theme])
  function navigate(p) {
    set(p)
    window.scrollTo(0, 0)
  }
  function pick(a) {
    select(a)
    navigate('price')
  }
  function compare(a) {
    change([...new Set([a.id, benchmark?.id].filter(Boolean))])
    navigate('compare')
  }
  function open() {
    show(true)
    dialog.current.showModal()
  }
  function load(next) {
    drawingCache.clear()
    dialog.current.close()
    setSector('')
    select(next.stocks[0] || next.assets[0])
    change(next.demo ? [next.stocks[0].id, next.assets.find((a) => a.kind === 'index').id] : [])
    increment((n) => n + 1)
    replace(next)
    navigate(next.stocks.length ? 'map' : 'price')
  }
  return (
    <div className={'shell ' + (page === 'home' ? 'front' : '')}>
      <header>
        <button className="brand" aria-label="AMM 首页" onClick={() => navigate('home')}>
          AMM <small>社区版</small>
        </button>
        <nav>
          {Object.entries(sections).map(([id, title]) => (
            <button
              key={id}
              onClick={() => navigate(id)}
              aria-current={page === id ? 'page' : undefined}
            >
              {title}
            </button>
          ))}
        </nav>
        <div className="right">
          <button className="badge" onClick={open}>
            {data.local ? sourceTitle(data.local.source) + ' · ' + iso(data.last) :
              data.demo ? (service ? '模拟数据 · 获取行情' : '模拟数据 · 离线') : '本地导入 · 非实时'}
          </button>
          <select aria-label="主题" value={theme} onChange={(e) => mode(e.target.value)}>
            {['系统', '浅色', '深色'].map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        </div>
      </header>
      {notice && <button className="local-notice" onClick={open}>{notice}　↗</button>}
      <main key={revision}>
        {page !== 'home' && (
          <div className="meta">
            <span>
              {iso(data.days[0])} — {iso(data.last)}　·　{data.assets.length} 个标的
            </span>
            {data.local && <span>{data.local.mode === 'list' ? '自选样本' : '全市场返回样本'} · {data.assets.filter((a) => a.now).length} 个标的有最新日行情</span>}
            {data.hasRaw && <span>无因子标的按原价</span>}
            {data.hasGaps && <span>部分因子缺失</span>}
            <button onClick={open}>管理数据</button>
          </div>
        )}
        {page === 'home' && (
          <Home
            data={data}
            open={open}
            choose={(s, code) => {
              if (code) return pick(data.byId.get('stock:' + code))
              if (!data.stocks.length) return navigate('price')
              setSector(s)
              navigate('map')
            }}
          />
        )}
        {page === 'map' && <Market data={data} pick={pick} sector={sector} setSector={setSector} />}
        {page === 'price' && <Prices data={data} asset={asset} pick={pick} compare={compare} />}
        {page === 'compare' && <Compare data={data} ids={ids} change={change} />}
        {page === 'rank' && <Leaders data={data} pick={pick} />}
        {page === 'macro' && <Macro data={data} />}
        {page === 'research' && <Research data={data} pick={pick} initial={asset} />}
      </main>
      <footer>
        <span>AMM · 0.2.0　{data.local ? '本机日线 · 仅统计已取得的行情' : data.demo ? '虚构行情与交易日，仅供演示' : '仅使用本次导入的本地记录'}</span>
        <span>
          TradingView Lightweight Charts™ · Copyright (с) 2025 TradingView, Inc.{' '}
          <a href="https://www.tradingview.com/" target="_blank" rel="noopener noreferrer">
            TradingView
          </a>
        </span>
        <button onClick={() => licenses.current.showModal()}>第三方许可</button>
      </footer>
      <Import opened={opened} close={() => show(false)} dialog={dialog} data={data} replace={load} />
      <dialog ref={licenses} aria-label="第三方许可">
        <div className="line">
          <h2>第三方许可</h2>
          <button onClick={() => licenses.current.close()}>关闭</button>
        </div>
        {Object.entries(notices).map(([file, text]) => (
          <details key={file}>
            <summary>{file}</summary>
            <pre>{text}</pre>
          </details>
        ))}
      </dialog>
    </div>
  )
}
function App() {
  const [data, set] = useState(() => service ? null : demo())
  const [problem, report] = useState('')
  useEffect(() => {
    if (!service) return
    localData().then((next) => set(next || demo())).catch((err) => {
      report(err.message)
      set(demo())
    })
  }, [])
  if (!data) return <p className="boot" role="status">AMM　正在读取本机日线…</p>
  return <Workspace data={data} replace={set} startupError={problem} />
}
createRoot(document.getElementById('root')).render(<App />)
