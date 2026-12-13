import React, { useEffect, useState } from 'react'
import { kinds } from './data.js'
import { pct, sign } from './charts/market-model.js'

export function Select({ label, options, value, onChange }) {
  return (
    <label className="field">
      {label}
      <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map(([id, name]) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </select>
    </label>
  )
}
export function Stats({ items }) {
  return (
    <div className="stats">
      {items.map(([label, value, number]) => (
        <div key={label}>
          <small>{label}</small>
          <strong className={sign(number)}>{value}</strong>
        </div>
      ))}
    </div>
  )
}
export function Empty({ children }) {
  return <div className="empty">{children}</div>
}
export function Frame({ title, children, extra }) {
  const [full, set] = useState(false)
  useEffect(() => {
    if (!full) return
    function escape(e) {
      if (e.key === 'Escape') set(false)
    }
    document.addEventListener('keydown', escape)
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', escape)
      document.body.style.overflow = ''
    }
  }, [full])
  return (
    <section className={'panel ' + (full ? 'full' : '')}>
      <div className="line">
        <h2>{title}</h2>
        {extra}
        <button
          className="screen"
          title={full ? '退出全屏' : '全屏'}
          aria-label={full ? '退出全屏' : '全屏'}
          onClick={() => set(!full)}
        >
          {full ? (
            '退出全屏'
          ) : (
            <svg width="16" height="16" viewBox="0 0 20 20" aria-hidden="true">
              <path
                d="M2 8V2h6m4 0h6v6m0 4v6h-6m-4 0H2v-6"
                stroke="currentColor"
                strokeWidth="1.5"
                fill="none"
              />
            </svg>
          )}
        </button>
      </div>
      {children}
    </section>
  )
}
export function Picker({ assets, selected, pick, multi = false }) {
  const [kind, setKind] = useState('all'),
    [q, query] = useState(''),
    [max, more] = useState(80)
  const options = Object.entries(kinds).filter(([k]) => assets.some((a) => a.kind === k))
  const found = assets.filter(
    (a) =>
      (kind === 'all' || kind === a.kind) &&
      (a.code + ' ' + a.name + ' ' + a.l1).toLowerCase().includes(q.trim().toLowerCase()),
  )
  return (
    <aside className="picker">
      <h2>标的选择</h2>
      {options.length > 1 && (
        <Select
          label="类型"
          options={[['all', '全部类型'], ...options]}
          value={kind}
          onChange={setKind}
        />
      )}
      <input
        type="search"
        placeholder="名称、代码或行业"
        aria-label="搜索标的"
        value={q}
        onChange={(e) => query(e.target.value)}
      />
      <small>{found.length} 个标的 · 当日涨跌幅</small>
      <div className="scroll-list">
        {found.slice(0, max).map((a) => (
          <button
            key={a.id}
            aria-pressed={selected.includes(a.id)}
            disabled={multi && selected.length >= 30 && !selected.includes(a.id)}
            onClick={() => pick(a)}
          >
            <span>
              {a.name}
              <small>
                {a.code} · {kinds[a.kind]}
              </small>
            </span>
            <b className={sign(a.pct)}>{pct(a.pct)}</b>
          </button>
        ))}
        {!found.length && <Empty>暂无匹配</Empty>}
        {found.length > max && <button onClick={() => more(max + 80)}>显示更多</button>}
      </div>
    </aside>
  )
}
