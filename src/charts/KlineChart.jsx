import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  createChart,
  CandlestickSeries,
  HistogramSeries,
  LineSeries,
  ColorType,
  CrosshairMode,
  LineStyle,
} from 'lightweight-charts'
import { financialSeries, MA_PERIODS, RSI_PERIODS } from './kline-model.js'
import { fixedAutoscale, horizontalScaleOptions } from './chart-range.js'
import { klinePalette, listenToKlinePriceAxis, sameKlinePreference } from './kline-preferences.js'
import KlineDrawings from './KlineDrawings.jsx'
import { createDrawingLayer } from './kline-drawings.js'

const COLORS = ['#e6b957', '#6298ec', '#b28cdb', '#db8f51', '#38bdb2', '#d77ca4', '#a4b868']
const klineScaleOptions = {
  ...horizontalScaleOptions,
  axisPressedMouseMove: { ...horizontalScaleOptions.axisPressedMouseMove, price: true },
  axisDoubleClickReset: { ...horizontalScaleOptions.axisDoubleClickReset, price: true },
}
const number = (value, digits = 4) =>
  Number.isFinite(value)
    ? value.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: digits })
    : '—'
const volume = (value) =>
  !Number.isFinite(value)
    ? '—'
    : value >= 1e8
      ? `${(value / 1e8).toFixed(2)}亿`
      : value >= 1e4
        ? `${(value / 1e4).toFixed(2)}万`
        : value.toLocaleString('zh-CN', { maximumFractionDigits: 2 })
const timeKey = (value) =>
  typeof value === 'string'
    ? value
    : value && typeof value === 'object'
      ? `${value.year}-${String(value.month).padStart(2, '0')}-${String(value.day).padStart(2, '0')}`
      : ''

export default function KlineChart({ rows, asset, config, chartKey, tone, priceAxis, preferenceScope }) {
  const { value: priceRange, save: onPriceRangeChange } = priceAxis
  const host = useRef(null),
    api = useRef(null),
    candleApi = useRef(null),
    savedRange = useRef(null),
    activeKey = useRef('')
  const preferredAxis = useRef(null),
    appliedAxis = useRef(null)
  preferredAxis.current = { value: priceRange, onChange: onPriceRangeChange }
  const pointerActive = useRef(false)
  const [hover, setHover] = useState(null),
    [error, setError] = useState(''),
    [retry, setRetry] = useState(0)
  const [paneLabels, setPaneLabels] = useState([])
  const [drawingChart, setDrawingChart] = useState(null)
  const [mobilePanel, setMobilePanel] = useState('')
  const [rangeOpen, setRangeOpen] = useState(false)
  const review = config.reviewDay?.code === asset.code ? config.reviewDay : null
  const reviewIndex = useMemo(() => {
    if (!review) return -1
    const day = review.day.replaceAll('-', '')
    return rows.findIndex((row) => row.start <= day && day <= row.end)
  }, [review, rows])
  const indexed = useMemo(() => new Map(rows.map((row) => [row.time, row])), [rows])
  // Mouse-leave, a resize or a quote refresh can clear the chart's crosshair.
  // Keep a dated review anchored independently. A missing day has no fallback price.
  const pointed = hover && indexed.get(hover)
  const current = pointed || (review ? rows[reviewIndex] : rows.at(-1))
  const { up, down } = klinePalette(tone)
  const height = 370 + (config.volume ? 120 : 0) + (config.macd ? 165 : 0) + (config.rsi ? 150 : 0)
  useEffect(() => {
    if (!host.current || !rows.length) return
    let chart,
      candles,
      themeObserver,
      paneObserver,
      stopPriceAxis,
      stop = false
    const drawingLayer = createDrawingLayer()
    setError('')
    setHover(null)
    try {
      const style = getComputedStyle(host.current)
      const background = style.backgroundColor,
        color = style.color
      chart = createChart(host.current, {
        autoSize: true,
        height,
        layout: {
          background: { type: ColorType.Solid, color: background },
          textColor: color,
          fontSize: 13,
          attributionLogo: true,
          panes: {
            separatorColor: 'rgba(128,140,155,.22)',
            separatorHoverColor: 'rgba(128,140,155,.45)',
            enableResize: true,
          },
        },
        grid: {
          vertLines: { color: 'rgba(128,140,155,.12)' },
          horzLines: { color: 'rgba(128,140,155,.12)' },
        },
        rightPriceScale: { minimumWidth: 90, borderColor: 'rgba(128,140,155,.25)' },
        timeScale: {
          lockVisibleTimeRangeOnResize: true,
          borderColor: 'rgba(128,140,155,.25)',
          rightOffset: 3,
          minBarSpacing: 0.3,
          timeVisible: false,
        },
        crosshair: { mode: CrosshairMode.Normal },
        localization: { locale: 'zh-CN', dateFormat: 'yyyy-MM-dd' },
        handleScroll: {
          mouseWheel: true,
          pressedMouseMove: true,
          horzTouchDrag: true,
          vertTouchDrag: false,
        },
        handleScale: klineScaleOptions,
      })
      api.current = chart
      const autoPriceRange = fixedAutoscale(rows, [
        'low',
        'high',
        ...(config.ma ? MA_PERIODS.map((period) => 'ma' + period) : []),
      ])
      candles = chart.addSeries(
        CandlestickSeries,
        {
          upColor: up,
          downColor: down,
          borderUpColor: up,
          borderDownColor: down,
          wickUpColor: up,
          wickDownColor: down,
          priceLineVisible: false,
          lastValueVisible: true,
          priceFormat: { type: 'custom', minMove: 0.0001, formatter: (value) => number(value) },
          autoscaleInfoProvider: autoPriceRange,
        },
        0,
      )
      candleApi.current = candles
      candles.setData(
        rows.map((row) =>
          row.valid
            ? { time: row.time, open: row.open, high: row.high, low: row.low, close: row.close }
            : { time: row.time },
        ),
      )
      if (config.ma)
        for (const [i, period] of MA_PERIODS.entries()) {
          const line = chart.addSeries(
            LineSeries,
            {
              color: COLORS[i],
              lineWidth: 1,
              priceLineVisible: false,
              lastValueVisible: false,
              crosshairMarkerVisible: false,
              autoscaleInfoProvider: autoPriceRange,
            },
            0,
          )
          line.setData(financialSeries(rows, 'ma' + period))
        }
      let pane = 1
      if (config.volume) {
        const series = chart.addSeries(
          HistogramSeries,
          {
            priceLineVisible: false,
            lastValueVisible: false,
            priceFormat: { type: 'custom', minMove: 1, formatter: volume },
            autoscaleInfoProvider: fixedAutoscale(rows, ['volume'], [0]),
          },
          pane++,
        )
        series.setData(
          rows.map((row) =>
            Number.isFinite(row.volume)
              ? {
                  time: row.time,
                  value: row.volume,
                  color: !row.valid ? '#8a96a6' : row.close >= row.open ? up : down,
                }
              : { time: row.time },
          ),
        )
      }
      if (config.macd) {
        const macdRange = fixedAutoscale(rows, ['macd', 'dif', 'dea'], [0])
        const histogram = chart.addSeries(
          HistogramSeries,
          {
            priceLineVisible: false,
            lastValueVisible: false,
            priceFormat: { type: 'price', precision: 4, minMove: 0.0001 },
            autoscaleInfoProvider: macdRange,
          },
          pane,
        )
        histogram.setData(
          rows.map((row) =>
            Number.isFinite(row.macd)
              ? { time: row.time, value: row.macd, color: row.macd >= 0 ? up : down }
              : { time: row.time },
          ),
        )
        for (const [i, field] of ['dif', 'dea'].entries()) {
          const line = chart.addSeries(
            LineSeries,
            {
              color: COLORS[i],
              lineWidth: 1,
              priceLineVisible: false,
              lastValueVisible: false,
              priceFormat: { type: 'price', precision: 4, minMove: 0.0001 },
              autoscaleInfoProvider: macdRange,
            },
            pane,
          )
          line.setData(financialSeries(rows, field))
        }
        pane++
      }
      if (config.rsi) {
        const rsiRange = fixedAutoscale([], [], [0, 100])
        for (const [i, period] of RSI_PERIODS.entries()) {
          const line = chart.addSeries(
            LineSeries,
            {
              color: COLORS[i],
              lineWidth: 1,
              priceLineVisible: false,
              lastValueVisible: false,
              priceFormat: { type: 'price', precision: 2, minMove: 0.01 },
              autoscaleInfoProvider: rsiRange,
            },
            pane,
          )
          line.setData(financialSeries(rows, 'rsi' + period))
          if (i === 0)
            for (const value of [30, 70])
              line.createPriceLine({
                price: value,
                color: 'rgba(128,140,155,.5)',
                lineWidth: 1,
                lineStyle: LineStyle.Dashed,
                axisLabelVisible: true,
              })
        }
      }
      chart
        .panes()
        .forEach((item, index) =>
          item.setStretchFactor(index === 0 ? 3.4 : index === 1 && config.volume ? 1 : 1.4),
        )
      const names = [
        'K线' + (config.ma ? ' · 均线' : ''),
        config.volume && '成交量（手）',
        config.macd && 'MACD(12,26,9)',
        config.rsi && 'RSI(6,12,24)',
      ].filter(Boolean)
      function labelPanes() {
        if (stop || !host.current) return
        const top = host.current.getBoundingClientRect().top
        const labels = chart
          .panes()
          .map((item, index) => ({
            name: names[index],
            top: Math.max(0, (item.getHTMLElement()?.getBoundingClientRect().top ?? top) - top) + 6,
          }))
        setPaneLabels((old) => (JSON.stringify(old) === JSON.stringify(labels) ? old : labels))
      }
      paneObserver = new ResizeObserver(labelPanes)
      for (const item of chart.panes())
        if (item.getHTMLElement()) paneObserver.observe(item.getHTMLElement())
      labelPanes()
      if (activeKey.current === chartKey && savedRange.current && savedRange.current.from < rows.length)
        chart.timeScale().setVisibleLogicalRange(savedRange.current)
      else
        chart
          .timeScale()
          .setVisibleLogicalRange({ from: Math.max(0, rows.length - 120), to: rows.length + 2 })
      activeKey.current = chartKey
      const mainPriceAxis = chart.priceScale('right', 0),
        savedPriceRange = preferredAxis.current.value
      if (savedPriceRange) mainPriceAxis.setVisibleRange(savedPriceRange)
      appliedAxis.current = savedPriceRange
      stopPriceAxis = listenToKlinePriceAxis(host.current, chart.panes()[0], mainPriceAxis, (range) => {
        appliedAxis.current = range
        preferredAxis.current.onChange(range)
      })
      chart.subscribeCrosshairMove((event) => {
        // Mounting under a stationary mouse must not replace the requested signal date.
        if (stop || !pointerActive.current) return
        const day = event.point && event.time ? timeKey(event.time) : null
        setHover((old) => (old === day ? old : day))
      })
      themeObserver = new MutationObserver(() => {
        if (stop || !host.current) return
        const next = getComputedStyle(host.current)
        chart.applyOptions({
          layout: {
            background: { type: ColorType.Solid, color: next.backgroundColor },
            textColor: next.color,
          },
        })
      })
      themeObserver.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['data-app-theme', 'data-color-scheme', 'class', 'style'],
      })
      candles.attachPrimitive(drawingLayer)
      setDrawingChart({ chart, candles, drawingLayer, key: chartKey })
    } catch {
      stopPriceAxis?.()
      paneObserver?.disconnect()
      themeObserver?.disconnect()
      chart?.remove()
      api.current = null
      candleApi.current = null
      setDrawingChart(null)
      setError('K线图加载失败，请重新尝试。')
    }
    return () => {
      stop = true
      stopPriceAxis?.()
      paneObserver?.disconnect()
      themeObserver?.disconnect()
      if (api.current === chart && chart) {
        savedRange.current = chart.timeScale().getVisibleLogicalRange()
        api.current = null
        candleApi.current = null
        candles.detachPrimitive(drawingLayer)
        chart.remove()
      }
    }
  }, [
    rows,
    asset.id,
    chartKey,
    config.ma,
    config.volume,
    config.macd,
    config.rsi,
    height,
    retry,
    up,
    down,
    preferenceScope,
  ])
  useEffect(() => {
    pointerActive.current = !review
    if (!api.current || !review) return
    if (reviewIndex < 0) {
      api.current.clearCrosshairPosition()
      setHover(null)
      return
    }
    const i = reviewIndex
    api.current
      .timeScale()
      .setVisibleLogicalRange({ from: Math.max(-1, i - 45), to: Math.min(rows.length + 2, i + 21) })
    setHover(rows[i].time)
    const chart = api.current
    const frame = requestAnimationFrame(() => {
      if (pointerActive.current || chart !== api.current) return
      if (rows[i].valid) chart.setCrosshairPosition(rows[i].close, rows[i].time, candleApi.current)
      else chart.clearCrosshairPosition()
    })
    return () => cancelAnimationFrame(frame)
  }, [review, reviewIndex, chartKey, config.ma, config.volume, config.macd, config.rsi, retry, up, down])
  useEffect(() => {
    const axis = api.current?.priceScale('right', 0)
    if (!axis || sameKlinePreference(appliedAxis.current, priceRange)) return
    if (priceRange) axis.setVisibleRange(priceRange)
    else axis.setAutoScale(true)
    appliedAxis.current = priceRange
  }, [priceRange, chartKey])
  function show(count) {
    if (!api.current) return
    if (count === 'all') api.current.timeScale().fitContent()
    else
      api.current
        .timeScale()
        .setVisibleLogicalRange({ from: Math.max(0, rows.length - count), to: rows.length + 2 })
  }
  function move(direction) {
    const scale = api.current?.timeScale(),
      range = scale?.getVisibleLogicalRange()
    if (!range) return
    const span = range.to - range.from,
      from = Math.max(0, Math.min(rows.length - span, range.from + direction * span * 0.7))
    scale.setVisibleLogicalRange({ from, to: from + span })
  }
  function resetPriceRange() {
    api.current?.priceScale('right', 0).setAutoScale(true)
    appliedAxis.current = null
    onPriceRangeChange(null)
  }
  let priceAxisStatus = priceRange ? '手动纵轴' : '自动纵轴'
  function key(event) {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End', 'Escape'].includes(event.key) || !api.current) return
    event.preventDefault()
    if (event.key === 'Escape') {
      api.current.clearCrosshairPosition()
      setHover(null)
      return
    }
    const currentIndex = pointed
      ? rows.indexOf(pointed)
      : reviewIndex >= 0
        ? reviewIndex
        : rows.length - 1
    const next =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? rows.length - 1
          : Math.max(0, Math.min(rows.length - 1, currentIndex + (event.key === 'ArrowLeft' ? -1 : 1)))
    const row = rows[next]
    setHover(row.time)
    const scale = api.current.timeScale(),
      range = scale.getVisibleLogicalRange()
    if (range && (next < range.from || next > range.to)) {
      const span = range.to - range.from
      scale.setVisibleLogicalRange({
        from: Math.max(0, next - span / 2),
        to: Math.max(span, next + span / 2),
      })
    }
    if (row.valid) api.current.setCrosshairPosition(row.close, row.time, candleApi.current)
  }
  return (
    <div className="kline-chart" data-panel={mobilePanel}>
      {review && !rows[reviewIndex]?.valid && (
        <p role="status" className="kline-note">
          {review.day} 所在周期缺少有效 K 线，无法显示该期价格。
        </p>
      )}
      <div className="kline-quote-summary">
        {current && (
          <div className="kline-readout" aria-label="当前K线读数">
            <strong>
              {pointed ? '所指K线' : review ? '复盘K线' : '最近K线'} {current.time}
            </strong>
            <span>开 {number(current.open)}</span>
            <span>高 {number(current.high)}</span>
            <span>低 {number(current.low)}</span>
            <span>收 {number(current.close)}</span>
            <span>成交量 {volume(current.volume)}手</span>
            <small>
              {current.count}个实际交易日 ·{' '}
              {['stock', 'etf'].includes(asset.kind) ? '价格：元' : '指数：点'}
            </small>
          </div>
        )}
        <button
          type="button"
          className="kline-axis-toggle"
          aria-expanded={rangeOpen}
          onClick={() => setRangeOpen((open) => !open)}
        >
          区间与纵轴 {rangeOpen ? '⌃' : '⌄'}
        </button>
      </div>
      <div className="kline-mobile-tools">
        {[
          ['window', '区间与纵轴'],
          ['values', '指标读数'],
          ['drawing', '画线'],
        ].map(([key, label]) => (
          <button
            type="button"
            key={key}
            className="kline-mobile-toggle"
            aria-expanded={mobilePanel === key}
            onClick={() => setMobilePanel((current) => (current === key ? '' : key))}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="kline-window-controls" data-open={rangeOpen || undefined} aria-label="K线显示范围">
        {[60, 120, 250, 500].map((count) => (
          <button type="button" key={count} onClick={() => show(count)}>
            最近{count}根
          </button>
        ))}
        <button type="button" onClick={() => show('all')}>
          全部历史
        </button>
        <button type="button" onClick={() => move(-1)}>
          ← 前移
        </button>
        <button type="button" onClick={() => move(1)}>
          后移 →
        </button>
        <button type="button" onClick={resetPriceRange}>
          恢复自动纵轴
        </button>
        {
          <span className="kline-axis-status" role="status">
            {priceAxisStatus}
          </span>
        }
      </div>
      {current && (
        <div className="kline-indicator-readout">
          {mobilePanel === 'values' && !config.ma && !config.macd && !config.rsi && (
            <span className="kline-mobile-hint">
              在「指标设置」中勾选均线、MACD 或 RSI 后可查看读数。
            </span>
          )}
          {config.ma && (
            <span className="kline-ma-readout" aria-label="均线">
              {MA_PERIODS.map((period, i) => (
                <span
                  key={period}
                  className="kline-series-label"
                  style={{ '--series-color': COLORS[i] }}
                >
                  MA{period} {number(current['ma' + period])}
                </span>
              ))}
            </span>
          )}
          {config.macd && (
            <span>
              MACD(12,26,9)：
              <span className="kline-series-label" style={{ '--series-color': COLORS[0] }}>
                DIF {number(current.dif)}
              </span>{' '}
              ·{' '}
              <span className="kline-series-label" style={{ '--series-color': COLORS[1] }}>
                DEA {number(current.dea)}
              </span>{' '}
              · 柱 {number(current.macd)}
            </span>
          )}
          {config.rsi && (
            <span>
              RSI{' '}
              {RSI_PERIODS.map((period, i) => (
                <span
                  key={period}
                  className="kline-series-label"
                  style={{ '--series-color': COLORS[i] }}
                >
                  {period}：{number(current['rsi' + period], 2)}{' '}
                </span>
              ))}
            </span>
          )}
        </div>
      )}
      {error && (
        <p role="alert">
          {error}{' '}
          <button type="button" onClick={() => setRetry((n) => n + 1)}>
            重试
          </button>
        </p>
      )}
      <KlineDrawings
        key={chartKey}
        chartKey={chartKey}
        chartContext={drawingChart?.key === chartKey ? drawingChart : null}
        rows={rows}
        mobileOpen={mobilePanel === 'drawing'}
      >
        {(overlay) => (
          <div className="kline-stage">
            <div
              ref={host}
              className="kline-canvas"
              onPointerDownCapture={() => {
                pointerActive.current = true
              }}
              onPointerMoveCapture={(event) => {
                if (event.movementX || event.movementY || event.pointerType === 'touch')
                  pointerActive.current = true
              }}
              style={{ height }}
              role="img"
              tabIndex={0}
              onKeyDown={key}
              aria-label={`${asset.name}K线及技术指标，可用左右方向键逐根查看，Home和End跳至首尾，Escape退出十字线`}
            />
            <div className="kline-pane-labels" aria-hidden="true">
              {paneLabels.map((item) => (
                <span key={item.name} style={{ top: item.top }}>
                  {item.name}
                </span>
              ))}
            </div>
            {overlay}
          </div>
        )}
      </KlineDrawings>
    </div>
  )
}
