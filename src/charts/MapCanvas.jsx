import React, { useState, useMemo, useEffect, useRef, useCallback } from 'react'
import {
  layout,
  partition,
  value,
  weighted,
  color,
  fmt,
  pct,
  periodName,
  sign,
  zoomView,
  worldPoint,
  intersects,
} from './market-model.js'

function fitLabel(ctx, text, width) {
  if (ctx.measureText(text).width <= width) return text
  let label = text
  while (label && ctx.measureText(label + '…').width > width) label = label.slice(0, -1)
  return label ? label + '…' : ''
}

function Spark({ path }) {
  const values = (path?.close || []).filter(Number.isFinite)
  if (values.length < 2) return null
  const lo = Math.min(...values),
    hi = Math.max(...values),
    span = hi - lo || 1
  return (
    <svg viewBox="0 0 220 50" role="img" aria-label="近期收盘走势" className="amm-spark">
      <polyline
        points={values
          .map((v, i) => `${(i / (values.length - 1)) * 220},${46 - ((v - lo) / span) * 42}`)
          .join(' ')}
        fill="none"
        stroke={values.at(-1) >= values[0] ? '#ef6b72' : '#39bd91'}
        strokeWidth="1.8"
      />
    </svg>
  )
}

export default function MapCanvas(props) {
  const {
    rows,
    period,
    area,
    layer,
    groupField,
    settings,
    onSelect,
    onSector,
    onBasket,
    boxMode,
    precision,
    dual,
    periodB,
    split,
    canvasRef,
    getPath,
    selected,
    resetToken,
    boardGroups,
  } = props
  const host = useRef(null),
    view = useRef({ zoom: 1, x: 0, y: 0 }),
    drag = useRef(null),
    frame = useRef(0),
    hoverFrame = useRef(0),
    drawState = useRef(null),
    paintCount = useRef(0)
  const palette = useRef({ background: '#14191f', group: '#202a36', text: '#e3e9ef' })
  const [zoom, setZoom] = useState(1),
    [hover, setHover] = useState(null),
    [near, setNear] = useState(null),
    [box, setBox] = useState(null),
    [focus, setFocus] = useState(0),
    [size, setSize] = useState({ w: 800, h: 560 })
  useEffect(() => {
    if (!precision) setNear(null)
  }, [precision])
  const shapes = useMemo(() => {
    if (layer === 'sectors' && boardGroups) {
      const boxes = partition(
        boardGroups
          .filter((g) => g[area] > 0)
          .map((g) => ({ ...g, weight: g[area], isSector: true }))
          .sort((a, b) => b.weight - a.weight),
        0,
        0,
        size.w,
        size.h,
      )
      return { groups: boxes, cells: boxes }
    }
    return layout(rows, area, period, size.w, size.h, layer, groupField)
  }, [rows, area, period, size, layer, groupField, boardGroups])
  drawState.current = { ...props, shapes, size }

  const paint = useCallback(() => {
    frame.current = 0
    const c = canvasRef.current,
      s = drawState.current
    if (!c || !s) return
    const started = performance.now(),
      v = view.current,
      dpr = Math.min(3, window.devicePixelRatio || 1),
      { w, h } = s.size
    const width = Math.round(w * dpr),
      height = Math.round(h * dpr)
    if (c.width !== width || c.height !== height) {
      c.width = width
      c.height = height
    }
    const colors = palette.current
    const ctx = c.getContext('2d')
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.fillStyle = colors.background
    ctx.fillRect(0, 0, w, h)
    let painted = 0
    function draw(p, left, right) {
      const bounds = {
        x: (left - v.x) / v.zoom,
        y: -v.y / v.zoom,
        w: (right - left) / v.zoom,
        h: h / v.zoom,
      }
      ctx.save()
      ctx.beginPath()
      ctx.rect(left, 0, right - left, h)
      ctx.clip()
      ctx.translate(v.x, v.y)
      ctx.scale(v.zoom, v.zoom)
      for (const r of s.shapes.cells) {
        if (!intersects(r, bounds)) continue
        painted++
        const val = r.isSector ? weighted(r.items, p) : value(r, p)
        ctx.fillStyle = color(val, s.settings.limit, s.settings.tone)
        ctx.fillRect(r.x + 0.55, r.y + 0.55, Math.max(0, r.w - 1.1), Math.max(0, r.h - 1.1))
        if (s.selected === r.code) {
          ctx.strokeStyle = '#f4d382'
          ctx.lineWidth = 2 / v.zoom
          ctx.strokeRect(r.x + 1, r.y + 1, r.w - 2, r.h - 2)
        }
        const sw = r.w * v.zoom,
          sh = r.h * v.zoom
        if (sw > 50 && sh > 26 && s.settings.labels) {
          const fs = Math.min(19, Math.max(11, Math.min(sw / 6.5, sh / 4))),
            valueSize = Math.max(10, fs - 1),
            twoLines = sh > 42
          ctx.fillStyle = '#fafcff'
          ctx.textAlign = 'center'
          ctx.textBaseline = 'middle'
          ctx.font = `600 ${fs / v.zoom}px system-ui`
          ctx.fillText(
            fitLabel(ctx, r.name, (sw - 8) / v.zoom),
            r.x + r.w / 2,
            r.y + r.h / 2 - (twoLines ? (valueSize + 4) / 2 : 0) / v.zoom,
          )
          if (twoLines) {
            ctx.font = `${valueSize / v.zoom}px ui-monospace,monospace`
            const text = pct(val)
            if (ctx.measureText(text).width <= (sw - 8) / v.zoom)
              ctx.fillText(text, r.x + r.w / 2, r.y + r.h / 2 + (fs + 4) / 2 / v.zoom)
          }
        }
      }
      if (s.layer === 'stocks')
        for (const g of s.shapes.groups) {
          if (!intersects(g, bounds) || g.h <= 38 || g.w * v.zoom < 42) continue
          ctx.fillStyle = colors.group
          ctx.fillRect(g.x, g.y, g.w, 21)
          ctx.fillStyle = colors.text
          ctx.textAlign = 'left'
          ctx.textBaseline = 'alphabetic'
          ctx.font = `600 ${13 / v.zoom}px system-ui`
          ctx.fillText(fitLabel(ctx, g.name, g.w - 10 / v.zoom), g.x + 5 / v.zoom, g.y + 16 / v.zoom)
        }
      ctx.restore()
    }
    if (s.dual) {
      draw(s.period, 0, (w * s.split) / 100)
      draw(s.periodB, (w * s.split) / 100, w)
    } else draw(s.period, 0, w)
    c.dataset.zoom = String(v.zoom)
    c.dataset.panX = String(v.x)
    c.dataset.panY = String(v.y)
    c.dataset.paintCount = String(++paintCount.current)
    c.dataset.paintedCells = String(painted)
    c.dataset.paintMs = (performance.now() - started).toFixed(2)
    setZoom(v.zoom)
  }, [canvasRef])
  const schedule = useCallback(() => {
    if (!frame.current) frame.current = requestAnimationFrame(paint)
  }, [paint])
  useEffect(() => {
    function updatePalette() {
      const style = getComputedStyle(host.current)
      palette.current = {
        background: style.backgroundColor,
        group: style.colorScheme === 'dark' ? '#202a36' : '#e0e7ef',
        text: style.color,
      }
      schedule()
    }
    updatePalette()
    const observer = new MutationObserver(updatePalette)
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-color-scheme', 'data-app-theme', 'style'],
    })
    return () => observer.disconnect()
  }, [schedule])
  const reset = useCallback(() => {
    view.current = { zoom: 1, x: 0, y: 0 }
    drag.current = null
    setHover(null)
    setBox(null)
    setNear(null)
    schedule()
  }, [schedule])
  useEffect(() => {
    const observer = new ResizeObserver((entries) => {
      const { width, height } = entries[0].contentRect
      if (width > 0 && height > 0)
        setSize((old) => (old.w === width && old.h === height ? old : { w: width, h: height }))
    })
    observer.observe(host.current)
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    schedule()
  }, [shapes, period, periodB, dual, split, size, settings, selected, schedule])
  useEffect(() => {
    reset()
  }, [resetToken, reset])
  useEffect(
    () => () => {
      cancelAnimationFrame(frame.current)
      cancelAnimationFrame(hoverFrame.current)
    },
    [],
  )
  function point(e) {
    const rect = canvasRef.current.getBoundingClientRect()
    return { x: e.clientX - rect.left, y: e.clientY - rect.top }
  }
  function hit(p) {
    const q = worldPoint(view.current, p)
    return drawState.current.shapes.cells.find(
      (r) => q.x >= r.x && q.x < r.x + r.w && q.y >= r.y && q.y < r.y + r.h,
    )
  }
  const zoomAt = useCallback(
    (factor, p) => {
      const s = drawState.current
      const next = zoomView(view.current, factor, p || { x: s.size.w / 2, y: s.size.h / 2 })
      if (next === view.current) return
      view.current = next
      setHover(null)
      schedule()
    },
    [schedule],
  )
  useEffect(() => {
    const c = canvasRef.current
    const wheel = (e) => {
      e.preventDefault()
      if (drag.current) return
      const pixels =
        e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? drawState.current.size.h : 1)
      zoomAt(Math.exp(-Math.max(-400, Math.min(400, pixels)) * 0.0015), point(e))
    }
    c.addEventListener('wheel', wheel, { passive: false })
    return () => c.removeEventListener('wheel', wheel)
  }, [zoomAt, canvasRef])
  function activate(r) {
    if (!r) return
    if (r.isSector) onSector(r.scopeId || r.name, r.scopeId ? 'board' : groupField)
    else onSelect(r.code)
  }
  function cancel(e) {
    const d = drag.current
    drag.current = null
    setBox(null)
    if (d && e?.currentTarget?.hasPointerCapture?.(d.id)) e.currentTarget.releasePointerCapture(d.id)
  }
  useEffect(() => {
    const blur = () => cancel()
    window.addEventListener('blur', blur)
    return () => window.removeEventListener('blur', blur)
  }, [])
  function down(e) {
    if (e.button !== 0 || e.isPrimary === false || drag.current) return
    e.preventDefault()
    cancelAnimationFrame(hoverFrame.current)
    hoverFrame.current = 0
    const p = point(e)
    drag.current = { ...p, id: e.pointerId, pan: { ...view.current }, box: boxMode, moved: false }
    setHover(null)
    setNear(null)
    e.currentTarget.focus({ preventScroll: true })
    e.currentTarget.setPointerCapture(e.pointerId)
    if (boxMode) setBox({ ...p, w: 0, h: 0 })
  }
  function move(e) {
    const p = point(e),
      d = drag.current
    if (d) {
      if (e.pointerId !== d.id) return
      if (Math.hypot(p.x - d.x, p.y - d.y) > 5) d.moved = true
      if (d.box)
        setBox({
          x: Math.min(d.x, p.x),
          y: Math.min(d.y, p.y),
          w: Math.abs(d.x - p.x),
          h: Math.abs(d.y - p.y),
        })
      else if (d.moved) {
        view.current = { zoom: view.current.zoom, x: d.pan.x + p.x - d.x, y: d.pan.y + p.y - d.y }
        schedule()
      }
      return
    }
    cancelAnimationFrame(hoverFrame.current)
    hoverFrame.current = requestAnimationFrame(() => {
      hoverFrame.current = 0
      const r = hit(p)
      setHover(r ? { r, ...p } : null)
    })
  }
  function up(e) {
    const d = drag.current
    if (!d || e.pointerId !== d.id) return
    const p = point(e),
      v = view.current
    drag.current = null
    if (d.box && d.moved) {
      const a = worldPoint(v, { x: Math.min(d.x, p.x), y: Math.min(d.y, p.y) }),
        b = worldPoint(v, { x: Math.max(d.x, p.x), y: Math.max(d.y, p.y) })
      onBasket(
        shapes.cells
          .filter(
            (r) =>
              !r.isSector &&
              r.x + r.w / 2 >= a.x &&
              r.x + r.w / 2 <= b.x &&
              r.y + r.h / 2 >= a.y &&
              r.y + r.h / 2 <= b.y,
          )
          .map((r) => r.code),
      )
    } else if (!d.moved) {
      if (precision) {
        const q = worldPoint(v, p)
        setNear(
          [...shapes.cells]
            .sort(
              (a, b) =>
                Math.hypot(a.x + a.w / 2 - q.x, a.y + a.h / 2 - q.y) -
                Math.hypot(b.x + b.w / 2 - q.x, b.y + b.h / 2 - q.y),
            )
            .slice(0, 8),
        )
      } else activate(hit(p))
    }
    setBox(null)
    if (e.currentTarget.hasPointerCapture(e.pointerId))
      e.currentTarget.releasePointerCapture(e.pointerId)
  }
  function key(e) {
    if (
      [
        'ArrowRight',
        'ArrowDown',
        'ArrowLeft',
        'ArrowUp',
        'Home',
        'End',
        'Enter',
        ' ',
        '+',
        '-',
        'Escape',
      ].includes(e.key)
    )
      e.preventDefault()
    if (e.key === 'Enter') activate(shapes.cells[focus])
    else if (e.key === '+' || e.key === '=') zoomAt(1.3)
    else if (e.key === '-') zoomAt(1 / 1.3)
    else if (e.key === 'Escape') {
      setHover(null)
      setNear(null)
    } else {
      const i =
        e.key === 'Home'
          ? 0
          : e.key === 'End'
            ? Math.max(0, shapes.cells.length - 1)
            : e.key.startsWith('Arrow')
              ? Math.max(
                  0,
                  Math.min(
                    shapes.cells.length - 1,
                    focus + (['ArrowRight', 'ArrowDown'].includes(e.key) ? 1 : -1),
                  ),
                )
              : focus
      setFocus(i)
      const r = shapes.cells[i]
      if (r) setHover({ r, x: size.w / 2, y: size.h / 3 })
    }
  }
  const hoveredPeriod = dual && hover?.x > (size.w * split) / 100 ? periodB : period
  return (
    <div className="amm-canvas-host" ref={host}>
      <canvas
        ref={canvasRef}
        role="img"
        tabIndex={0}
        aria-label={`AMM市场云图，${shapes.cells.length}个色块。方向键选择，空格预览，回车打开详情，滚轮缩放。`}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={cancel}
        onLostPointerCapture={cancel}
        onPointerLeave={() => {
          cancelAnimationFrame(hoverFrame.current)
          if (!drag.current) setHover(null)
        }}
        onKeyDown={key}
        onDoubleClick={reset}
      />
      {hover && !drag.current && (
        <div
          className="amm-hover"
          role="tooltip"
          style={{
            left: Math.max(8, Math.min(size.w - 270, hover.x + 16)),
            top: Math.max(8, Math.min(size.h - 250, hover.y + 18)),
          }}
        >
          <div className="amm-hover-top">
            <strong>{hover.r.name}</strong>
            <b
              className={sign(
                hover.r.isSector
                  ? weighted(hover.r.items, hoveredPeriod)
                  : value(hover.r, hoveredPeriod),
              )}
            >
              {pct(
                hover.r.isSector
                  ? weighted(hover.r.items, hoveredPeriod)
                  : value(hover.r, hoveredPeriod),
              )}
            </b>
          </div>
          <small>
            {hover.r.isSector ? `${hover.r.items.length}只成分` : `${hover.r.code} · ${hover.r.l1}`}
          </small>
          <div className="amm-hover-grid">
            <span>
              收盘价
              <strong>
                {hover.r.isSector || hover.r.close == null ? '—' : '¥' + fmt(hover.r.close)}
              </strong>
            </span>
            <span>
              总市值<strong>{fmt(hover.r.cap, 1)}亿</strong>
            </span>
            <span>
              成交额<strong>{fmt(hover.r.amount, 1)}亿</strong>
            </span>
            <span>
              周期<strong>{periodName(hoveredPeriod)}</strong>
            </span>
          </div>
          {!hover.r.isSector && <Spark path={getPath(hover.r.code)} />}
          <small>点击查看 · {hoveredPeriod === 'all' ? '缺失保留灰色' : '当前数据集'}</small>
        </div>
      )}
      {near && (
        <div className="amm-point-picker">
          <div>
            附近股票 <button onClick={() => setNear(null)}>关闭</button>
          </div>
          {near.map((r) => (
            <button
              key={r.code}
              onClick={() => {
                activate(r)
                setNear(null)
              }}
            >
              {r.name}
              <span>{pct(r.isSector ? weighted(r.items, period) : value(r, period))}</span>
            </button>
          ))}
        </div>
      )}
      {box && (
        <div
          className="amm-selection-box"
          style={{ left: box.x, top: box.y, width: box.w, height: box.h }}
        />
      )}
      <div className="amm-zoom">
        <button aria-label="缩小云图" onClick={() => zoomAt(1 / 1.35)}>
          −
        </button>
        <button aria-label="重置云图位置" onClick={reset}>
          {Math.round(zoom * 100)}%
        </button>
        <button aria-label="放大云图" onClick={() => zoomAt(1.35)}>
          ＋
        </button>
        <span>滚轮缩放 · 拖动平移 · 双击复位</span>
      </div>
    </div>
  )
}
