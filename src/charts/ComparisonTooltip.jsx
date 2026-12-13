import React from 'react'
import { comparisonLabel } from './comparison-model.js'

const normalizedNumber = new Intl.NumberFormat('zh-CN', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})
const quoteNumber = new Intl.NumberFormat('zh-CN', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 4,
})
function quoteDay(value) {
  if (typeof value === 'number' && Number.isFinite(value)) {
    const date = new Date(value)
    return Number.isFinite(date.getTime()) ? date.toISOString().slice(0, 10).replaceAll('-', '') : ''
  }
  const text = String(value ?? '')
  if (/^\d{8}$/.test(text)) return text
  return /^\d{4}-\d{2}-\d{2}(?:T|$)/.test(text) ? text.slice(0, 10).replaceAll('-', '') : ''
}

/** Compose the public tooltip; the shared chart keeps hover/pinning/selection. */
export default function ComparisonTooltip({
  active,
  payload = [],
  label,
  quotes,
  colors = {},
  daily = false,
  asOf,
}) {
  if (!active || !payload.length) return null
  const day = quoteDay(daily ? asOf : (payload[0]?.payload?.date ?? label))
  const rows = [],
    seen = new Set()
  for (const item of payload) {
    if (!Number.isFinite(item.value)) continue
    const entry = daily
      ? [...quotes.values()].find(({ asset }) => comparisonLabel(asset) === item.payload?.name)
      : quotes.get(String(item.dataKey))
    if (!entry || seen.has(entry.asset.id)) continue
    seen.add(entry.asset.id)
    const { asset, closes } = entry,
      close = closes.get(day)
    const unit = ['stock', 'etf'].includes(asset.kind) ? '元' : '点',
      caption = ['stock', 'etf'].includes(asset.kind) ? '收盘价' : '收盘点位'
    rows.push(
      <div key={asset.id} className="comparison-tooltip-row">
        <span className="comparison-tooltip-identity">
          <i
            style={{ background: item.color || colors[asset.id] || 'var(--chart-1)' }}
            aria-hidden="true"
          />
          <span>{comparisonLabel(asset)}</span>
        </span>
        <span className="comparison-tooltip-figures">
          <strong>
            {normalizedNumber.format(item.value)}
            {daily ? '%' : ''}
          </strong>
          <small>
            {caption} {Number.isFinite(close) ? `${quoteNumber.format(close)}${unit}` : '暂无报价'}
          </small>
        </span>
      </div>,
    )
  }
  if (!rows.length) return null
  const date = day ? `${day.slice(0, 4)}-${day.slice(4, 6)}-${day.slice(6)}` : label
  return (
    <div className="tip">
      <b>{date}</b>
      {rows}
    </div>
  )
}
