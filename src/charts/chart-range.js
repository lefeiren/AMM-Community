export const horizontalScaleOptions = {
  mouseWheel: true,
  pinch: true,
  axisPressedMouseMove: { time: true, price: false },
  axisDoubleClickReset: { time: true, price: false },
}

export function chartValueRange(rows, fields, anchors = []) {
  let minValue = Infinity,
    maxValue = -Infinity
  function include(value) {
    if (!Number.isFinite(value)) return
    minValue = Math.min(minValue, value)
    maxValue = Math.max(maxValue, value)
  }
  for (const anchor of anchors) include(anchor)
  for (const row of rows) for (const field of fields) include(row[field])
  return minValue === Infinity ? null : { minValue, maxValue }
}

export function fixedAutoscale(rows, fields, anchors) {
  const priceRange = chartValueRange(rows, fields, anchors)
  // Keep engine autoscaling enabled so panning a chart cannot drag the price axis.
  return priceRange ? () => ({ priceRange }) : undefined
}
