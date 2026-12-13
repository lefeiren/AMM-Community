export const KLINE_FREQUENCIES = [
  ['D', '日线'],
  ['W', '周线'],
  ['M', '月线'],
  ['Q', '季线'],
  ['Y', '年线'],
]
export const MA_PERIODS = [5, 10, 20, 30, 60, 120, 250]
export const RSI_PERIODS = [6, 12, 24]
export const INITIAL_KLINE_CONFIG = {
  assetId: '',
  frequency: 'D',
  adjustment: 'qfq',
  ma: true,
  volume: true,
  macd: true,
  rsi: true,
}
const positive = (value) => Number.isFinite(value) && value > 0
const iso = (day) => `${day.slice(0, 4)}-${day.slice(4, 6)}-${day.slice(6)}`
const validDay = (day) =>
  typeof day === 'string' &&
  /^\d{8}$/.test(day) &&
  Number.isFinite(Date.parse(iso(day))) &&
  new Date(iso(day)).toISOString().slice(0, 10) === iso(day)

export function periodKey(day, frequency) {
  if (frequency === 'D') return day
  if (frequency === 'M') return day.slice(0, 6)
  if (frequency === 'Q') return `${day.slice(0, 4)}Q${Math.floor((Number(day.slice(4, 6)) - 1) / 3) + 1}`
  if (frequency === 'Y') return day.slice(0, 4)
  const date = new Date(iso(day) + 'T00:00:00Z')
  date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7))
  return date.toISOString().slice(0, 10)
}

export function buildKlines(history, asset, frequency = 'D', adjustment = 'qfq', asOf = '99991231') {
  if (!KLINE_FREQUENCIES.some(([key]) => key === frequency)) throw Error('K线周期无效')
  const cutoff = asOf.replaceAll('-', ''),
    issues = {
      invalidDates: 0,
      duplicateDates: 0,
      invalidPrices: 0,
      missingFactors: 0,
      missingVolumes: 0,
    }
  const seen = new Set()
  const daily = [...(history?.rows || [])]
    .filter((row) => {
      if (!validDay(row.trade_date)) {
        issues.invalidDates++
        return false
      }
      if (row.trade_date > cutoff) return false
      if (seen.has(row.trade_date)) {
        issues.duplicateDates++
        throw Error('历史日线存在重复日期，暂不合成K线。')
      }
      seen.add(row.trade_date)
      return true
    })
    .sort((a, b) => a.trade_date.localeCompare(b.trade_date))
  const adjusted = ['stock', 'etf'].includes(asset.kind) && adjustment === 'qfq'
  const anchor = adjusted ? [...daily].reverse().find((row) => positive(row.adj_factor)) : null
  const groups = new Map()
  for (const row of daily) {
    const factor =
      adjusted && positive(row.adj_factor) && anchor
        ? row.adj_factor / anchor.adj_factor
        : adjusted
          ? null
          : 1
    if (adjusted && factor == null) issues.missingFactors++
    const valid =
      [row.open, row.high, row.low, row.close].every(positive) &&
      row.high >= Math.max(row.open, row.close, row.low) &&
      row.low <= Math.min(row.open, row.close)
    if (!valid) issues.invalidPrices++
    const values =
      valid && positive(factor) ? ['open', 'high', 'low', 'close'].map((key) => row[key] * factor) : null
    const prices = values?.every(positive) ? values : null
    const volume = Number.isFinite(row.vol) && row.vol >= 0 ? row.vol : null
    if (volume == null) issues.missingVolumes++
    const key = periodKey(row.trade_date, frequency),
      previous = groups.get(key)
    if (!previous) {
      groups.set(key, {
        time: iso(row.trade_date),
        start: row.trade_date,
        end: row.trade_date,
        count: 1,
        open: prices?.[0] ?? null,
        high: prices?.[1] ?? null,
        low: prices?.[2] ?? null,
        close: prices?.[3] ?? null,
        volume,
        rawClose: positive(row.close) ? row.close : null,
        valid: Boolean(prices),
      })
    } else {
      previous.time = iso(row.trade_date)
      previous.end = row.trade_date
      previous.count++
      previous.valid = previous.valid && Boolean(prices)
      previous.high = prices && previous.high != null ? Math.max(previous.high, prices[1]) : null
      previous.low = prices && previous.low != null ? Math.min(previous.low, prices[2]) : null
      previous.close = prices?.[3] ?? null
      previous.rawClose = positive(row.close) ? row.close : null
      previous.volume = previous.volume != null && volume != null ? previous.volume + volume : null
    }
  }
  const bars = [...groups.values()].map((bar) =>
    bar.valid ? bar : { ...bar, open: null, high: null, low: null, close: null },
  )
  return { bars, issues, volumeUnit: '手', adjusted, anchorDate: anchor?.trade_date ?? null }
}

function movingAverage(values, period) {
  const result = Array(values.length).fill(null)
  let sum = 0,
    count = 0
  for (let i = 0; i < values.length; i++) {
    if (!Number.isFinite(values[i])) {
      sum = 0
      count = 0
      continue
    }
    sum += values[i]
    count++
    if (count > period) sum -= values[i - period]
    if (count >= period) result[i] = sum / period
  }
  return result
}

function rsi(values, period) {
  const result = Array(values.length).fill(null)
  let count = 0,
    gain = 0,
    loss = 0
  for (let i = 1; i < values.length; i++) {
    if (!Number.isFinite(values[i]) || !Number.isFinite(values[i - 1])) {
      count = 0
      gain = 0
      loss = 0
      continue
    }
    const change = values[i] - values[i - 1],
      up = Math.max(change, 0),
      down = Math.max(-change, 0)
    count++
    if (count <= period) {
      gain += up
      loss += down
      if (count === period) {
        gain /= period
        loss /= period
      }
    } else {
      gain = (gain * (period - 1) + up) / period
      loss = (loss * (period - 1) + down) / period
    }
    if (count >= period)
      result[i] = gain === 0 && loss === 0 ? 50 : loss === 0 ? 100 : 100 - 100 / (1 + gain / loss)
  }
  return result
}

export function klineIndicators(bars) {
  const closes = bars.map((bar) => bar.close),
    ma = Object.fromEntries(MA_PERIODS.map((period) => [period, movingAverage(closes, period)]))
  const relativeStrength = Object.fromEntries(RSI_PERIODS.map((period) => [period, rsi(closes, period)]))
  let fast = null,
    slow = null,
    signal = null,
    count = 0
  return bars.map((bar, index) => {
    let dif = null,
      dea = null,
      macd = null
    if (Number.isFinite(bar.close)) {
      count++
      fast = fast == null ? bar.close : fast + (2 / 13) * (bar.close - fast)
      slow = slow == null ? bar.close : slow + (2 / 27) * (bar.close - slow)
      const difference = fast - slow
      signal = signal == null ? difference : signal + (2 / 10) * (difference - signal)
      if (count >= 26) dif = difference
      if (count >= 34) {
        dea = signal
        macd = 2 * (difference - signal)
      }
    } else {
      fast = null
      slow = null
      signal = null
      count = 0
    }
    return {
      ...bar,
      ...Object.fromEntries(MA_PERIODS.map((period) => ['ma' + period, ma[period][index]])),
      dif,
      dea,
      macd,
      ...Object.fromEntries(
        RSI_PERIODS.map((period) => ['rsi' + period, relativeStrength[period][index]]),
      ),
    }
  })
}

export function financialSeries(rows, field) {
  return rows.map((row) =>
    Number.isFinite(row[field]) ? { time: row.time, value: row[field] } : { time: row.time },
  )
}
