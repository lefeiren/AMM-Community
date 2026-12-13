import React, { useEffect, useMemo, useRef, useState } from 'react'
import { ColorType, CrosshairMode, LineSeries, LineStyle, createChart } from 'lightweight-charts'
import ComparisonTooltip from './ComparisonTooltip.jsx'
import { horizontalScaleOptions } from './chart-range.js'
import { comparisonCanvasPoints, comparisonPriceTicks } from './comparison-model.js'

const grid = 'rgba(128,140,155,.16)'
const border = 'rgba(128,140,155,.3)'
const edgePaddingRatio = 0.04
const sameRange = (a, b) => a?.start === b?.start && a?.end === b?.end
const clamp = (value, min, max) => Math.max(min, Math.min(max, value))

function dateKey(time) {
  if (typeof time === 'string') return time
  if (typeof time === 'number') return new Date(time * 1000).toISOString().slice(0, 10)
  return time
    ? `${time.year}-${String(time.month).padStart(2, '0')}-${String(time.day).padStart(2, '0')}`
    : null
}

function fullComparisonRange(count) {
  const padding = count * edgePaddingRatio
  return { from: -padding, to: count - 1 + padding }
}

function restoreViewport(scale, rows, range) {
  const first = rows[0].date,
    last = rows.at(-1).date
  const from = range?.start >= first ? range.start : first
  const to = range?.end <= last ? range.end : last
  if (from >= to || (from === first && to === last))
    scale.setVisibleLogicalRange(fullComparisonRange(rows.length))
  else scale.setVisibleRange({ from, to })
}

export default function ComparisonChart({
  rows,
  series,
  quotes,
  spec,
  height,
  zoomRange,
  onZoomChange,
  visibleSeries,
  onVisibleSeriesChange,
}) {
  const host = useRef(null),
    engine = useRef(null),
    savedRange = useRef(zoomRange),
    timer = useRef(0)
  const onSaveRange = useRef(onZoomChange),
    pinned = useRef(false),
    dragStart = useRef(null)
  onSaveRange.current = onZoomChange
  const [hover, setHover] = useState(null),
    [locked, setLocked] = useState(false),
    [error, setError] = useState(false)
  const [selecting, setSelecting] = useState(false),
    [box, setBox] = useState(null)
  const [retry, setRetry] = useState(0)
  const fieldsKey = JSON.stringify(spec.fields || [spec.y])
  const colorsKey = JSON.stringify(spec.colors || {})
  const definitions = useMemo(() => {
    const fields = JSON.parse(fieldsKey),
      colors = JSON.parse(colorsKey)
    return fields.map((key) => {
      const entry = series.find((item) => item.key === key)
      return { ...entry, color: colors[key] || '#4285f4', points: comparisonCanvasPoints(rows, key) }
    })
  }, [series, rows, fieldsKey, colorsKey])
  const rowsByDate = useMemo(() => new Map(rows.map((row) => [row.date, row])), [rows])
  const [bottom, top] = spec.valueDomain || spec.yDomain
  const visibleKeys = visibleSeries?.filter((key) => definitions.some((entry) => entry.key === key))
  const visible = new Set(visibleKeys?.length ? visibleKeys : definitions.map((entry) => entry.key))

  function clearHover() {
    pinned.current = false
    setLocked(false)
    setHover(null)
  }

  useEffect(() => {
    let chart, themeObserver
    clearHover()
    setError(false)
    try {
      const element = host.current
      const appearance = () => {
        const style = getComputedStyle(element)
        return {
          background: { type: ColorType.Solid, color: style.backgroundColor },
          textColor: style.color,
        }
      }
      const layout = appearance()
      chart = createChart(element, {
        autoSize: true,
        height,
        layout: { ...layout, fontSize: 12, attributionLogo: true },
        grid: { vertLines: { color: grid }, horzLines: { visible: false } },
        leftPriceScale: {
          visible: true,
          minimumWidth: 64,
          borderColor: border,
          textColor: 'transparent',
          scaleMargins: { top: 0.035, bottom: 0.035 },
        },
        rightPriceScale: { visible: false },
        timeScale: { lockVisibleTimeRangeOnResize: true, borderColor: border, minBarSpacing: 0.02 },
        localization: { locale: 'zh-CN', dateFormat: 'yyyy-MM-dd' },
        crosshair: { mode: CrosshairMode.Normal, horzLine: { labelVisible: false } },
        handleScroll: {
          mouseWheel: true,
          pressedMouseMove: true,
          horzTouchDrag: true,
          vertTouchDrag: false,
        },
        handleScale: horizontalScaleOptions,
      })

      // Price lines look for an anchor at or after the visible start, even on an absolute price scale.
      const axis = chart.addSeries(LineSeries, {
        priceScaleId: 'left',
        lineVisible: false,
        priceLineVisible: false,
        lastValueVisible: false,
        crosshairMarkerVisible: false,
        priceFormat: { type: 'price', precision: 0, minMove: 1 },
      })
      axis.setData([
        { time: rows[0].date, value: bottom },
        { time: rows.at(-1).date, value: bottom },
      ])
      const labels = comparisonPriceTicks(bottom, top, height).map((price) =>
        axis.createPriceLine({
          price,
          color: grid,
          lineWidth: 1,
          lineStyle: LineStyle.Solid,
          axisLabelVisible: true,
          axisLabelColor: layout.background.color,
          axisLabelTextColor: layout.textColor,
        }),
      )

      const lines = new Map()
      for (const entry of definitions) {
        const line = chart.addSeries(LineSeries, {
          priceScaleId: 'left',
          color: entry.color,
          lineWidth: 1,
          priceLineVisible: false,
          lastValueVisible: false,
          crosshairMarkerBackgroundColor: entry.color,
          pointMarkersVisible: entry.points.filter((point) => point.value !== undefined).length === 1,
        })
        line.setData(entry.points)
        lines.set(entry.key, line)
      }
      chart.priceScale('left').setVisibleRange({ from: bottom, to: top })
      const scale = chart.timeScale()
      engine.current = { chart, lines }
      restoreViewport(scale, rows, savedRange.current)

      function readPoint(event) {
        const date = dateKey(event.time)
        return date && event.point ? { date, x: event.point.x + chart.priceScale('left').width() } : null
      }
      chart.subscribeCrosshairMove((event) => {
        if (pinned.current || timer.current) return
        const point = readPoint(event)
        setHover((previous) => (previous?.date === point?.date ? previous : point))
      })
      chart.subscribeClick((event) => {
        const point = readPoint(event)
        if (!point || pinned.current) {
          clearHover()
          return
        }
        pinned.current = true
        setLocked(true)
        setHover(point)
      })
      scale.subscribeVisibleLogicalRangeChange(() => {
        if (!timer.current && !pinned.current) setHover(null)
        clearTimeout(timer.current)
        timer.current = setTimeout(() => {
          timer.current = 0
          const view = scale.getVisibleRange()
          if (!view) return
          const start = dateKey(view.from),
            end = dateKey(view.to)
          const next = start === rows[0].date && end === rows.at(-1).date ? null : { start, end }
          if (sameRange(savedRange.current, next)) return
          savedRange.current = next
          onSaveRange.current?.(next)
        }, 180)
      })

      themeObserver = new MutationObserver(() => {
        const next = appearance()
        chart.applyOptions({ layout: next })
        for (const label of labels)
          label.applyOptions({
            axisLabelColor: next.background.color,
            axisLabelTextColor: next.textColor,
          })
      })
      themeObserver.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['data-app-theme', 'class', 'style'],
      })
    } catch {
      chart?.remove()
      chart = null
      engine.current = null
      setError(true)
    }
    return () => {
      clearTimeout(timer.current)
      timer.current = 0
      themeObserver?.disconnect()
      engine.current = null
      chart?.remove()
    }
  }, [rows, definitions, bottom, top, height, retry])

  useEffect(() => {
    if (sameRange(savedRange.current, zoomRange)) return
    savedRange.current = zoomRange
    const scale = engine.current?.chart.timeScale()
    if (scale) restoreViewport(scale, rows, zoomRange)
  }, [rows, zoomRange])

  useEffect(() => {
    for (const [key, line] of engine.current?.lines || [])
      line.applyOptions({ visible: visible.has(key) })
  }, [visibleSeries, definitions, retry])

  function zoom(factor) {
    const scale = engine.current?.chart.timeScale()
    const range = scale?.getVisibleLogicalRange()
    if (!range) return
    const full = fullComparisonRange(rows.length)
    const span = Math.max(1, (range.to - range.from) * factor)
    if (span >= full.to - full.from) {
      scale.setVisibleLogicalRange(full)
      return
    }
    const from = (range.from + range.to - span) / 2
    scale.setVisibleLogicalRange({ from, to: from + span })
  }

  function selectBox(event, done) {
    if (dragStart.current === null) return
    const rect = event.currentTarget.getBoundingClientRect()
    const end = clamp(event.clientX - rect.left, 0, rect.width)
    const left = Math.min(dragStart.current, end),
      right = Math.max(dragStart.current, end)
    if (!done) {
      setBox({ left, width: right - left })
      return
    }
    dragStart.current = null
    setBox(null)
    if (right - left < 8) return
    const scale = engine.current?.chart.timeScale()
    const from = scale?.coordinateToLogical(left),
      to = scale?.coordinateToLogical(right)
    if (from != null && to != null && to > from)
      scale.setVisibleLogicalRange({ from, to: Math.max(from + 1, to) })
    setSelecting(false)
  }

  function toggleLine(key, isolate) {
    let next
    if (isolate) next = visible.size === 1 && visible.has(key) ? undefined : [key]
    else if (visible.has(key))
      next = visible.size === 1 ? undefined : [...visible].filter((item) => item !== key)
    else next = [...visible, key]
    onVisibleSeriesChange?.(next?.length === definitions.length ? undefined : next)
  }

  const row = rowsByDate.get(hover?.date)
  const payload = row
    ? definitions
        .filter((entry) => visible.has(entry.key))
        .map((entry) => ({
          dataKey: entry.key,
          value: row[entry.key],
          color: entry.color,
          payload: row,
        }))
    : []
  const chartWidth = host.current?.clientWidth || 0
  const tooltipWidth = Math.min(300, chartWidth - 16)
  const tooltipLeft = hover
    ? clamp(
        hover.x > chartWidth / 2 ? hover.x - tooltipWidth - 12 : hover.x + 12,
        8,
        chartWidth - tooltipWidth - 8,
      )
    : 0
  const liveChart = engine.current?.chart

  return (
    <div
      className="comparison-native-chart"
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return
        clearHover()
        setSelecting(false)
        setBox(null)
        dragStart.current = null
        engine.current?.chart.clearCrosshairPosition()
      }}
    >
      <div className="comparison-zoom-tools" role="group" aria-label="走势缩放">
        <button type="button" onClick={() => zoom(1 / 0.7)}>
          缩小
        </button>
        <button type="button" onClick={() => zoom(0.7)}>
          放大
        </button>
        <button
          type="button"
          aria-pressed={selecting}
          onClick={() => {
            clearHover()
            setSelecting((value) => !value)
          }}
        >
          框选区间
        </button>
        <button
          type="button"
          onClick={() =>
            engine.current?.chart.timeScale().setVisibleLogicalRange(fullComparisonRange(rows.length))
          }
        >
          恢复完整区间
        </button>
      </div>
      {error && (
        <p role="alert">
          走势图加载失败。{' '}
          <button type="button" onClick={() => setRetry((value) => value + 1)}>
            重试
          </button>
        </p>
      )}
      <div className="comparison-native-stage">
        <div
          className="comparison-native-canvas"
          ref={host}
          style={{ height }}
          role="img"
          tabIndex={0}
          aria-label="个股、板块和大盘走势共用时间轴，滚轮缩放，拖动平移"
        />
        {selecting && liveChart && (
          <div
            className="comparison-box-overlay"
            style={{
              left: liveChart.priceScale('left').width(),
              bottom: liveChart.timeScale().height(),
            }}
            onPointerDown={(event) => {
              if (event.button !== 0) return
              event.currentTarget.setPointerCapture(event.pointerId)
              dragStart.current = event.clientX - event.currentTarget.getBoundingClientRect().left
              setBox({ left: dragStart.current, width: 0 })
            }}
            onPointerMove={(event) => selectBox(event, false)}
            onPointerUp={(event) => selectBox(event, true)}
            onPointerCancel={() => {
              dragStart.current = null
              setBox(null)
            }}
          >
            {box && <div className="comparison-box-selection" style={box} />}
          </div>
        )}
        {payload.some((item) => Number.isFinite(item.value)) && (
          <div className="comparison-native-tooltip" data-pinned={locked} style={{ left: tooltipLeft }}>
            <ComparisonTooltip active payload={payload} quotes={quotes} />
          </div>
        )}
      </div>
      {spec.showLegend !== false && (
        <div className="comparison-native-legend" aria-label="走势图图例">
          {definitions.map((entry) => (
            <button
              key={entry.key}
              type="button"
              aria-pressed={visible.has(entry.key)}
              onClick={(event) => {
                if (event.detail < 2) toggleLine(entry.key, event.shiftKey)
              }}
              onDoubleClick={() => toggleLine(entry.key, true)}
            >
              <i
                className="comparison-series-color"
                style={{ background: entry.color }}
                aria-hidden="true"
              />
              {spec.legend?.labels?.[entry.key] || entry.label}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
