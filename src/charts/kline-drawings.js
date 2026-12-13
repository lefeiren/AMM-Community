export const DRAWING_TOOLS = [
  ['line', '直线'],
  ['arrow', '箭头'],
  ['rectangle', '矩形'],
  ['circle', '圆形'],
]
export const DRAWING_WIDTHS = [1, 2, 3, 4, 5]

const clamp = (value, max) => Math.max(0, Math.min(max, value))
// Only alive for this dataset and tab.
export const drawingCache = new Map()

export function drawingAnchor(point, scale, series, rows) {
  const logical = scale.coordinateToLogical(point.x)
  const price = series.coordinateToPrice(point.y)
  if (!Number.isFinite(logical) || !Number.isFinite(price) || !rows.length) return null
  const index = clamp(logical, rows.length - 1)
  const center = scale.logicalToCoordinate(index)
  const spacing = scale.logicalToCoordinate(index + 1) - center
  if (!Number.isFinite(center) || spacing <= 0) return null
  return { time: rows[index].time, offset: (point.x - center) / spacing, price }
}

export function drawingEnd(type, start, pointer, bounds) {
  const end = { x: clamp(pointer.x, bounds.width), y: clamp(pointer.y, bounds.height) }
  const dx = end.x - start.x
  const dy = end.y - start.y
  if (type === 'circle') {
    const roomX = dx < 0 ? start.x : bounds.width - start.x
    const roomY = dy < 0 ? start.y : bounds.height - start.y
    const size = Math.min(Math.max(Math.abs(dx), Math.abs(dy)), roomX, roomY)
    return size >= 4
      ? { x: start.x + (dx < 0 ? -size : size), y: start.y + (dy < 0 ? -size : size) }
      : null
  }
  const size = type === 'rectangle' ? Math.min(Math.abs(dx), Math.abs(dy)) : Math.hypot(dx, dy)
  return size >= 4 ? end : null
}

export function drawingPosition(point, chart, series) {
  const scale = chart.timeScale()
  const index = scale.timeToIndex(point.time)
  if (index === null) return null
  // Lightweight Charts converts integer indices. Interpolate within the bar spacing.
  const center = scale.logicalToCoordinate(index)
  const spacing = scale.logicalToCoordinate(index + 1) - center
  const x = center + point.offset * spacing
  const y = series.priceToCoordinate(point.price)
  return Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null
}

function trace(context, type, start, end, width) {
  const dx = end.x - start.x
  const dy = end.y - start.y
  if (type === 'rectangle') {
    context.rect(start.x, start.y, dx, dy)
    return
  }
  if (type === 'circle') {
    context.ellipse(
      start.x + dx / 2,
      start.y + dy / 2,
      Math.abs(dx / 2),
      Math.abs(dy / 2),
      0,
      0,
      2 * Math.PI,
    )
    return
  }
  context.moveTo(start.x, start.y)
  context.lineTo(end.x, end.y)
  if (type !== 'arrow') return
  const angle = Math.atan2(dy, dx)
  const length = Math.min(8 + width * 1.5, Math.hypot(dx, dy) * 0.55)
  for (const offset of [-0.5, 0.5]) {
    context.moveTo(end.x, end.y)
    context.lineTo(end.x - length * Math.cos(angle + offset), end.y - length * Math.sin(angle + offset))
  }
}

export function createDrawingLayer() {
  let attached
  let drawings = []
  let draft = null
  const renderer = {
    draw(target) {
      if (!attached) return
      const { chart, series } = attached
      target.useMediaCoordinateSpace(({ context }) => {
        context.lineCap = 'round'
        context.lineJoin = 'round'
        for (const item of draft ? [...drawings, draft] : drawings) {
          const start = drawingPosition(item.start, chart, series)
          if (!start) continue
          if (!item.end) {
            context.beginPath()
            context.arc(start.x, start.y, Math.max(3, item.width), 0, 2 * Math.PI)
            context.fillStyle = item.color
            context.fill()
            continue
          }
          const end = drawingPosition(item.end, chart, series)
          if (!end) continue
          context.globalAlpha = item === draft ? 0.75 : 1
          context.strokeStyle = item.color
          context.lineWidth = item.width
          context.beginPath()
          trace(context, item.type, start, end, item.width)
          context.stroke()
        }
      })
    },
  }
  const views = [{ zOrder: () => 'top', renderer: () => renderer }]
  return {
    attached: (parameters) => {
      attached = parameters
    },
    detached: () => {
      attached = undefined
    },
    paneViews: () => views,
    update(next, preview = null) {
      drawings = next
      draft = preview
      attached?.requestUpdate()
    },
  }
}
