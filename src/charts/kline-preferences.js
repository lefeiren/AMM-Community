const RED = '#ef5d6c',
  GREEN = '#13b58b'
export function klinePalette(tone) {
  return tone === 'green-up' ? { up: GREEN, down: RED } : { up: RED, down: GREEN }
}

export function sameKlinePreference(a, b) {
  return (
    a === b ||
    (a != null &&
      b != null &&
      typeof a === 'object' &&
      typeof b === 'object' &&
      a.from === b.from &&
      a.to === b.to)
  )
}

export function listenToKlinePriceAxis(host, pane, scale, onChange) {
  const view = host.ownerDocument.defaultView
  const listeners = new AbortController()
  const options = { capture: true, signal: listeners.signal }
  let gesture = null

  function onAxis(event) {
    const bounds = pane.getHTMLElement()?.getBoundingClientRect()
    const width = scale.width()
    return (
      bounds &&
      width > 0 &&
      event.clientX >= bounds.right - width &&
      event.clientX < bounds.right &&
      event.clientY >= bounds.top &&
      event.clientY < bounds.bottom
    )
  }

  function start(event) {
    if (event.button !== 0 || gesture || !onAxis(event)) return
    const before = scale.getVisibleRange()
    if (validRange(before)) gesture = { pointerId: event.pointerId, before }
  }

  function finish(event) {
    if (!gesture || gesture.pointerId !== event.pointerId) return
    const { before } = gesture
    gesture = null
    if (event.type !== 'pointerup') return
    const after = scale.getVisibleRange()
    if (validRange(after) && (after.from !== before.from || after.to !== before.to)) onChange(after)
  }

  host.addEventListener('pointerdown', start, options)
  host.addEventListener(
    'dblclick',
    (event) => {
      if (event.button === 0 && onAxis(event)) onChange(null)
    },
    options,
  )
  view.addEventListener('pointerup', finish, options)
  view.addEventListener('pointercancel', finish, options)
  view.addEventListener(
    'blur',
    () => {
      gesture = null
    },
    { signal: listeners.signal },
  )
  return () => listeners.abort()
}
