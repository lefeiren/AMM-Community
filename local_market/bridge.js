// Injected by the loopback service only. The offline HTML retains connect-src 'none'.
(() => {
  const call = async (path, body) => {
    const result = await fetch(path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'X-AMM-Community': 'local', 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: 'omit', mode: 'same-origin', redirect: 'error', cache: 'no-store',
    }).catch(() => { throw Error('本机服务未连接，请重新启动社区版') })
    const data = await result.json()
    if (!result.ok) throw Error(data.error || '本机服务暂时不可用')
    return data
  }
  window.ammLocal = Object.freeze({
    status: () => call('/status'),
    records: () => call('/records'),
    update: body => call('/update', body),
    pause: () => call('/pause', {}),
    forget: () => call('/forget', {}),
  })
})()
