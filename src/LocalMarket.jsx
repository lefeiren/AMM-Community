import React, { useEffect, useRef, useState } from 'react'
import { dataset, iso } from './data.js'

export const service = globalThis.ammLocal
export const sourceTitle = (source) => source === 'tencent' ? '腾讯' : 'Tushare'

export async function localData() {
  const { rows, source, mode, report } = await service.records()
  if (!rows.length) return null
  return { ...dataset(rows), local: { source, mode, report } }
}

function Report({ state }) {
  const { config, report, error, progress, hasToken, configured } = state
  if (error) return <p role="alert">{error}</p>
  if (progress) return <div className="sync-state" role="status">正在更新　{progress}<progress /></div>
  if (!configured) return null
  const market = config.mode === 'market'
  return (
    <div className="sync-state" role="status">
      <b>{sourceTitle(config.source)} · {market ? '全市场' : config.codes.length + ' 个标的'}　
        {config.auto ? '自动更新已开启' : '手动更新'}</b>
      {report.target && (
        <small>
          目标 {iso(report.target)} · 当日取得 {report.checked}{market ? ' 只股票' : ' 个标的'} ·
          本轮最新 {iso(report.latest)}
          <br />{report.finished ? '检查于 ' + report.finished : '上次更新未完成'}（北京时间）
        </small>
      )}
      {report.target && !report.current && (
        <small className="caution">本轮未全部取得目标日行情。节假日、停牌或发布延迟均可能导致缺失，已有记录保留。</small>
      )}
      {report.issues?.length > 0 && (
        <details><summary>查看更新情况 · {report.issues.length} 项</summary>
          {report.issues.map((text, i) => <small key={i}>{text}</small>)}
        </details>
      )}
      {config.source === 'tushare' && !hasToken && (
        <small>可查看本机历史。恢复更新需要重新提供个人 Token。</small>
      )}
    </div>
  )
}

export default function LocalMarket({ replace, dialog }) {
  const [state, set] = useState(null)
  const [draft, edit] = useState(null)
  const [message, error] = useState('')
  const [busy, wait] = useState(false)
  const input = useRef(null)
  const active = useRef(true)
  useEffect(() => () => { active.current = false }, [])
  const change = (patch) => edit((old) => ({ ...old, ...patch }))
  useEffect(() => {
    if (busy) return
    let active = true, timer
    async function check() {
      try {
        const result = await service.status()
        if (!active) return
        set(result)
        edit((current) => current || {
          ...result.config,
          auto: !result.configured || result.config.auto,
          codes: result.lastList.join('  '),
        })
        timer = setTimeout(check, result.progress ? 750 : 3500)
      } catch (err) {
        if (active) error(err.message)
      }
    }
    check()
    return () => { active = false; clearTimeout(timer) }
  }, [busy])
  async function act(task) {
    wait(true)
    error('')
    try {
      const next = await task()
      if (next) set(next)
    } catch (err) {
      error(err.message)
    } finally {
      wait(false)
    }
  }
  async function view() {
    const next = await localData()
    if (!next) throw Error('当前范围尚无可用行情。请检查更新情况或调整代码。')
    if (active.current && dialog.current?.open) replace(next)
  }
  async function save() {
    const token = input.current?.value.trim()
    if (ts && !token && !state.hasToken) throw Error('请先提供个人 Tushare Token')
    if (input.current) input.current.value = ''
    const result = await service.update({ ...draft, token })
    set(result)
    change({ force: false })
    while (active.current && dialog.current?.open && result.progress) {
      await new Promise((resolve) => setTimeout(resolve, 800))
      if (!active.current || !dialog.current?.open) return
      const next = await service.status()
      set(next)
      if (!next.progress) {
        if (!next.error && next.report.current) await view()
        return
      }
    }
  }
  if (!state || !draft) return <p role="status">{message || '读取本地配置…'}</p>
  const ts = draft.source === 'tushare'
  const market = draft.mode === 'market'
  const locked = busy || !!state.progress
  return (
    <div className="local-market">
      <Report state={state} />
      {state.configured && (
        <div className="local-actions">
          <button disabled={locked} onClick={() => act(view)}>查看已存行情</button>
          {state.config.auto && (
            <button disabled={locked} onClick={() => act(async () => {
              const next = await service.pause()
              change({ auto: false })
              return next
            })}>暂停自动更新</button>
          )}
          {state.hasToken && (
            <button disabled={locked} onClick={() => act(service.forget)}>清除本次密钥</button>
          )}
        </div>
      )}
      <fieldset disabled={locked}>
        <div className="segments">
          <button aria-pressed={!ts} onClick={() => change({source:'tencent', mode:'list'})}>腾讯行情 · 免密钥</button>
          <button aria-pressed={ts} onClick={() => change({source:'tushare'})}>个人 Tushare</button>
        </div>
        {ts && (
          <label>个人 Token
            <input type="password" ref={input} autoComplete="off" spellCheck="false"
              maxLength={512} placeholder={state.hasToken ? '已配置，留空沿用' : '粘贴自己的 Tushare Token'} />
            <small>只在本机服务运行期间保留，直接向 Tushare 请求。重启后可从环境变量读取。</small>
          </label>
        )}
        <div className="form-pair">
          <label>行情范围
            <select value={draft.mode} onChange={(e) => change({mode:e.target.value})}>
              <option value="list">自选股票与指数</option>
              {ts && <option value="market">全市场个股</option>}
            </select>
          </label>
          {!market ? (
            <label>历史窗口
              <select value={draft.years} onChange={(e) => change({years:Number(e.target.value)})}>
                {[1, 2, 5].map((n) => <option key={n} value={n}>近 {n} 年</option>)}
              </select>
            </label>
          ) : <span>近 20 个有行情日</span>}
        </div>
        {!market ? (
          <label>证券代码 · 最多 100 个
            <textarea rows="3" maxLength={3000} spellCheck="false" value={draft.codes}
              onChange={(e) => change({codes:e.target.value})} placeholder="600519  000001.SZ  000001.SH" />
            <small>用空格或逗号分隔。000001 是平安银行，000001.SH 是上证指数。</small>
          </label>
        ) : <small>按日批量获取个股，以实际返回数量为准。名称与行业取决于账号权限。</small>}
        {!market && (
          <div className="quick-indices">
            {Object.entries(state.indices).map(([code, name]) => {
              const codes = draft.codes.trim().toUpperCase().split(/[,，;；\s]+/).filter(Boolean)
              const on = codes.includes(code)
              return <button key={code} title={code} aria-pressed={on}
                onClick={() => change({codes: (on ? codes.filter((c) => c !== code) : [...codes, code]).join('  ')})}>
                {name}
              </button>
            })}
          </div>
        )}
        <label className="schedule">
          <input type="checkbox" checked={draft.auto} onChange={(e) => change({auto:e.target.checked})} />
          周一至周五 18:30 自动更新 · 北京时间
        </label>
        <small>网页可关闭。服务重启后补查，数据未齐时 21:30 再试。</small>
        {state.configured && <label className="schedule">
          <input type="checkbox" checked={!!draft.force} onChange={(e) => change({force:e.target.checked})} />
          本次重新检查整个历史窗口
        </label>}
        <button className="primary" onClick={() => act(save)}>{locked ? '正在处理…' : '保存并更新'}</button>
      </fieldset>
      {message && <p role="alert">{message}</p>}
      <small>{ts ? '个股与指数接口权限可能不同。' : '支持沪深个股及上方指数。腾讯未提供行业分类。'}
        只取收盘日线，不复权。切换数据会清除当前画线，不删除已存行情。</small>
    </div>
  )
}
