// Synthetic sessions, identifiers, disclosures and amounts. No provider calls.
const sectors = [
  '光电',
  '新材料',
  '软件',
  '医药',
  '消费',
  '智造',
  '金融',
  '能源',
  '通信',
  '运输',
  '农业',
  '环保',
]
const names = [
  '星屿',
  '澄川',
  '云帆',
  '岚山',
  '晴光',
  '青石',
  '白桦',
  '望舒',
  '逐日',
  '知夏',
  '森海',
  '林泉',
]
const round = (n, p = 2) => Number(n.toFixed(p))

export function* demoRows({ sessions = 520, groups = 12, members = 12 } = {}) {
  let seed = 23789
  const random = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296
  const prices = new Map(),
    sizes = new Map()
  let day = Date.UTC(2023, 0, 2)
  for (let t = 0; t < sessions; day += 86400000) {
    if ([6, 0].includes(new Date(day).getUTCDay())) continue
    const date = new Date(day).toISOString().slice(0, 10)
    const market = (random() - 0.489) * 0.027 + Math.sin(t / 37) * 0.002
    function next(kind, code, name, base, ret, sector = '') {
      const prev = prices.get(code) ?? base,
        p = base < 3 ? 4 : 2
      const limit_up = round(prev * 1.1, p),
        limit_down = round(prev * 0.9, p)
      const clamp = (x) => Math.min(limit_up, Math.max(limit_down, round(x, p)))
      const open = clamp(prev * (1 + (random() - 0.5) * 0.009)),
        close = clamp(prev * (1 + ret))
      const low = clamp(Math.min(open, close) * (1 - random() * 0.011))
      const high = clamp(Math.max(open, close) * (1 + random() * 0.011))
      prices.set(code, close)
      const volume = Math.floor((random() + 0.06) * (kind === 'stock' ? 200000 : 1100000))
      const amount = round((((open + close) / 2) * volume) / 1e6, 4)
      if (!sizes.has(code)) sizes.set(code, 2 + random() ** 3 * 75)
      return {
        date,
        kind,
        code,
        name,
        sector,
        open,
        high,
        low,
        close,
        volume,
        amount,
        ...(kind === 'stock'
          ? {
              limit_up,
              limit_down,
              cap: round(close * sizes.get(code)),
              adj_factor: 1,
              flow: round(amount * (0.055 * Math.sign(ret) + (random() - 0.5) * 0.32), 4),
            }
          : {}),
      }
    }
    for (let i = 0; i < groups; i++) {
      const part = market + (random() - 0.5) * 0.034
      for (let j = 0; j < members; j++) {
        const tail = random()
        const ret = tail < 0.022 ? -0.1 : tail > 0.97 ? 0.1 : part + (random() - 0.5) * 0.055
        yield next(
          'stock',
          'SIM' + String(i * members + j + 1).padStart(3, '0'),
          names[j] + sectors[i],
          9 + random() * 63,
          ret,
          sectors[i],
        )
      }
      yield next('board', 'SEC' + (i + 1), sectors[i] + '示例指数', 1200, part, sectors[i])
    }
    yield next('index', 'IDX01', '模拟综合指数', 3100, market)
    yield next('index', 'IDX02', '模拟成长指数', 1850, market * 1.24 + (random() - 0.5) * 0.013)
    for (let k = 0; k < 2; k++) {
      const row = next(
        'etf',
        'FUND0' + (k + 1),
        k ? '星屿成长 ETF' : '星屿宽基 ETF',
        1.23,
        market * (1 + k * 0.25) + (random() - 0.5) * 0.008,
      )
      yield {
        ...row,
        nav: round(row.close * (1 + (random() - 0.5) * 0.004), 4),
        shares: round(240 + k * 55 + Math.sin(t / 42 + k) * 28 + random() * 2 + t * 0.05, 4),
      }
    }
    yield {
      kind: 'market',
      date,
      finance: round(13000 + 850 * Math.cos(t / 72) + 1.3 * t + random() * 100),
      short: round(480 + 71 * Math.sin(t / 34) + random() * 8),
      fx: round(7 + 0.16 * Math.sin(t / 88) + random() * 0.012, 4),
      rate: round(2.3 + 0.55 * Math.cos(t / 84) + random() * 0.06, 3),
    }
    t++
  }
}
