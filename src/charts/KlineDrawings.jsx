import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  DRAWING_TOOLS,
  DRAWING_WIDTHS,
  drawingAnchor,
  drawingEnd,
  drawingPosition,
  drawingCache,
} from './kline-drawings.js'

export default function KlineDrawings({ chartContext, chartKey, rows, children, mobileOpen }) {
  const storageKey = 'amm-community:draw:' + chartKey
  const [drawings, setDrawings] = useState(() => drawingCache.get(storageKey) || [])
  const [tool, setTool] = useState('')
  const [color, setColor] = useState('#e6b957')
  const [width, setWidth] = useState(2)
  const [bounds, setBounds] = useState(null)
  const committed = useRef(drawings)
  const gesture = useRef(null)
  const overlayRef = useRef(null)
  const drawingLayer = chartContext?.drawingLayer

  // A hidden drawing tool must never intercept a pan after collapsing the palette or rotating the phone.
  useLayoutEffect(() => {
    if (mobileOpen || !tool) return
    const phone = window.matchMedia('(max-width:720px)')
    const reset = () => {
      if (phone.matches) setTool('')
    }
    reset()
    phone.addEventListener('change', reset)
    return () => phone.removeEventListener('change', reset)
  }, [mobileOpen, tool])

  useEffect(() => {
    if (!chartContext) return
    const { chart } = chartContext
    const chartElement = chart.chartElement()
    const scale = chart.timeScale()
    const pane = chart.panes()[0].getHTMLElement()
    function syncBounds() {
      if (!chartElement.isConnected) return
      const size = chart.paneSize(0)
      const left = chart.priceScale('left', 0).width()
      setBounds((old) =>
        old?.width === size.width && old.height === size.height && old.left === left
          ? old
          : { width: size.width, height: size.height, left },
      )
    }
    const observer = new ResizeObserver(syncBounds)
    if (pane) observer.observe(pane)
    scale.subscribeSizeChange(syncBounds)
    syncBounds()
    return () => {
      observer.disconnect()
      scale.unsubscribeSizeChange(syncBounds)
    }
  }, [chartContext])

  useLayoutEffect(() => {
    drawingLayer?.update(committed.current)
  }, [drawingLayer])

  function commit(next) {
    gesture.current = null
    committed.current = next
    drawingLayer?.update(next)
    setDrawings(next)
    if (next.length) drawingCache.set(storageKey, next)
    else drawingCache.delete(storageKey)
  }

  const ready = Boolean(chartContext && bounds?.width && bounds?.height)
  useLayoutEffect(() => {
    const element = overlayRef.current
    if (!ready || !tool || !element) return
    const { chart, candles, drawingLayer } = chartContext
    const scale = chart.timeScale()
    const view = element.ownerDocument.defaultView

    function localPoint(event, rect) {
      return { x: event.clientX - rect.left, y: event.clientY - rect.top }
    }

    function strokeAt(active, event) {
      const origin = drawingPosition(active.drawing.start, chart, candles)
      if (!origin) return null
      const rect = element.getBoundingClientRect()
      const pixel = drawingEnd(tool, origin, localPoint(event, rect), rect)
      const end = pixel && drawingAnchor(pixel, scale, candles, rows)
      return end && { ...active.drawing, end }
    }

    function begin(event) {
      if (!event.isPrimary || event.button !== 0 || gesture.current?.pointerId != null) return
      if (!gesture.current) {
        const start = drawingAnchor(
          localPoint(event, element.getBoundingClientRect()),
          scale,
          candles,
          rows,
        )
        if (!start) return
        gesture.current = { drawing: { type: tool, start, color, width } }
      }
      const active = gesture.current
      active.pointerId = event.pointerId
      active.preview = strokeAt(active, event)
      drawingLayer.update(committed.current, active.preview ?? active.drawing)
      event.preventDefault()
      element.setPointerCapture(event.pointerId)
    }

    function move(event) {
      const active = gesture.current
      if (!active || !event.isPrimary) return
      if (active.pointerId === null ? event.target !== element : event.pointerId !== active.pointerId)
        return
      active.preview = strokeAt(active, event)
      drawingLayer.update(committed.current, active.preview ?? active.drawing)
    }

    function finish(event) {
      const active = gesture.current
      if (!active || event.pointerId !== active.pointerId) return
      const stroke = strokeAt(active, event) ?? active.preview
      if (stroke) {
        commit([...committed.current, stroke])
      } else {
        // A stationary first click fixes the start. The next click fixes the end.
        active.pointerId = null
        drawingLayer.update(committed.current, active.drawing)
      }
    }

    function cancel() {
      if (!gesture.current) return
      gesture.current = null
      drawingLayer.update(committed.current)
    }
    function cancelPointer(event) {
      if (event.pointerId === gesture.current?.pointerId) cancel()
    }
    // The overlay can lose capture before release. Keep following this pointer until
    // its actual up/cancel, including when it finishes over a different chart pane.
    const listeners = new AbortController()
    const options = { capture: true, signal: listeners.signal }
    element.addEventListener('pointerdown', begin, options)
    view.addEventListener('pointermove', move, options)
    view.addEventListener('pointerup', finish, options)
    view.addEventListener('pointercancel', cancelPointer, options)
    view.addEventListener('blur', cancel, { signal: listeners.signal })
    return () => {
      listeners.abort()
      cancel()
    }
  }, [ready, tool, chartContext, rows, color, width])

  const overlay = ready && tool && (
    <div ref={overlayRef} className="kline-drawing-overlay" aria-hidden="true" style={bounds} />
  )

  return (
    <>
      {ready && (
        <div className="kline-drawing-controls" role="group" aria-label="K线标注">
          <div className="kline-drawing-tools">
            {[['', '浏览'], ...DRAWING_TOOLS].map(([type, label]) => (
              <button
                key={type}
                type="button"
                aria-pressed={tool === type}
                onClick={() => setTool(type)}
              >
                {label}
              </button>
            ))}
          </div>
          <label>
            颜色{' '}
            <input
              type="color"
              aria-label="标注颜色"
              value={color}
              onInput={(event) => setColor(event.currentTarget.value)}
            />
          </label>
          <label>
            线宽{' '}
            <select
              aria-label="标注线宽"
              value={width}
              onChange={(event) => setWidth(Number(event.target.value))}
            >
              {DRAWING_WIDTHS.map((value) => (
                <option key={value} value={value}>
                  {value} px
                </option>
              ))}
            </select>
          </label>
          <div className="kline-drawing-tools">
            <button
              type="button"
              disabled={!drawings.length}
              onClick={() => commit(committed.current.slice(0, -1))}
            >
              撤销上一笔
            </button>
            <button
              type="button"
              disabled={!drawings.length}
              title="清空当前标的、周期和价格口径的全部标注"
              onClick={() => commit([])}
            >
              清空标注
            </button>
          </div>
          {tool && (
            <span className="kline-drawing-hint">
              按住拖动，或依次点击起点和终点。点「浏览」退出绘制。
            </span>
          )}
        </div>
      )}
      {children(overlay)}
    </>
  )
}
