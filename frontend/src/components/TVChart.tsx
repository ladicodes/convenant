import { useEffect, useRef, useState } from 'react'
import { useTheme, type Theme } from '../lib/theme'
import {
  CandlestickSeries,
  LineSeries,
  ColorType,
  CrosshairMode,
  LineStyle,
  createChart,
  type IChartApi,
  type ISeriesApi,
  type Time,
  type UTCTimestamp,
} from 'lightweight-charts'

export type Candle = { time: UTCTimestamp; open: number; high: number; low: number; close: number }

const BAR = 60 // 1-minute candles

/** Chart colours per theme; the canvas can't read CSS variables. */
const PALETTE: Record<Theme, { text: string; ink: string; label: string; up: string; down: string; strike: string }> = {
  dark: { text: '#8a857b', ink: '244,238,227', label: '#262420', up: '#3ddc97', down: '#ff5a73', strike: '#d4a253' },
  light: { text: '#6e685d', ink: '22,20,15', label: '#16140f', up: '#17a067', down: '#d93c58', strike: '#8f6526' },
}
const chartColors = (t: Theme) => {
  const c = PALETTE[t]
  return {
    layout: { textColor: c.text },
    grid: { vertLines: { color: `rgba(${c.ink},0.05)` }, horzLines: { color: `rgba(${c.ink},0.05)` } },
    crosshair: {
      vertLine: { color: `rgba(${c.ink},0.35)`, labelBackgroundColor: c.label },
      horzLine: { color: `rgba(${c.ink},0.35)`, labelBackgroundColor: c.label },
    },
    rightPriceScale: { borderColor: `rgba(${c.ink},0.1)` },
    timeScale: { borderColor: `rgba(${c.ink},0.1)` },
  }
}
const seriesColors = (t: Theme) => {
  const c = PALETTE[t]
  return { upColor: c.up, downColor: c.down, wickUpColor: c.up, wickDownColor: c.down }
}
const HISTORY = 6 * 60 // bars

/** Deterministic simulated 1m candles for the last 6h, ending at `end` (minute-aligned). */
export function makeCandles(seed: string, strike: number, end: number): Candle[] {
  let h = 0
  for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  const rnd = () => (h = (h * 1103515245 + 12345) >>> 0) / 2 ** 32 - 0.5
  const out: Candle[] = []
  let p = strike * 0.988
  for (let i = HISTORY - 1; i >= 0; i--) {
    const open = p
    const close = open + rnd() * strike * 0.0022 + (strike - open) * 0.012
    const high = Math.max(open, close) + Math.abs(rnd()) * strike * 0.0011
    const low = Math.min(open, close) - Math.abs(rnd()) * strike * 0.0011
    out.push({ time: (end - i * BAR) as UTCTimestamp, open, high, low, close })
    p = close
  }
  return out
}

const fmt2 = (v: number) => v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const minute = (t: number) => Math.floor(t / BAR) * BAR

/**
 * TradingView-style candlestick chart (lightweight-charts): zoom, pan, crosshair, OHLC legend.
 * Covenant overlays: strike price line, entry cutoff, settlement deadline and the covered zone after it.
 */
export function TVChart(p: {
  symbol: string
  candles: Candle[]
  live: number
  strike: number
  cutoff: number
  deadline: number
  rate: string
}) {
  const { symbol, candles, live, strike, cutoff, deadline, rate } = p
  const host = useRef<HTMLDivElement>(null)
  const chartRef = useRef<IChartApi | null>(null)
  const seriesRef = useRef<ISeriesApi<'Candlestick'> | null>(null)
  const [legend, setLegend] = useState<Candle | null>(null)
  const theme = useTheme()
  const strikeLine = useRef<ReturnType<ISeriesApi<'Candlestick'>['createPriceLine']> | null>(null)
  const [ov, setOv] = useState<{ cut: number | null; dl: number | null; right: number }>({ cut: null, dl: null, right: 0 })

  // build the chart once per market
  useEffect(() => {
    const el = host.current
    if (!el) return
    const chart = createChart(el, {
      autoSize: true,
      layout: {
        background: { type: ColorType.Solid, color: 'transparent' },
        textColor: PALETTE[theme].text,
        fontFamily: 'JetBrains Mono, ui-monospace, monospace',
        fontSize: 11,
        attributionLogo: false,
      },
      grid: {
        vertLines: { color: 'rgba(244,238,227,0.045)' },
        horzLines: { color: 'rgba(244,238,227,0.045)' },
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: { color: 'rgba(244,238,227,0.35)', labelBackgroundColor: '#262420' },
        horzLine: { color: 'rgba(244,238,227,0.35)', labelBackgroundColor: '#262420' },
      },
      rightPriceScale: { borderColor: 'rgba(244,238,227,0.1)', scaleMargins: { top: 0.12, bottom: 0.1 } },
      timeScale: { borderColor: 'rgba(244,238,227,0.1)', timeVisible: true, secondsVisible: false, rightOffset: 4 },
    })
    const series = chart.addSeries(CandlestickSeries, {
      ...seriesColors(theme),
      borderVisible: false,
      priceFormat: { type: 'price', precision: 2, minMove: 0.01 },
    })
    // bars, then empty slots up to past the deadline so the axis reaches it
    const last = candles[candles.length - 1].time as number
    const end = minute(deadline) + 45 * BAR
    const blanks = []
    for (let t = last + BAR; t <= end; t += BAR) blanks.push({ time: t as UTCTimestamp })
    series.setData(candles)
    // empty slots live on a hidden series, so the candle series can still take live updates
    const axis = chart.addSeries(LineSeries, { visible: false, lastValueVisible: false, priceLineVisible: false })
    axis.setData(blanks)
    strikeLine.current = series.createPriceLine({
      price: strike,
      color: PALETTE[theme].strike,
      lineWidth: 1,
      lineStyle: LineStyle.Dashed,
      axisLabelVisible: true,
      title: 'strike',
    })
    // On a phone the whole run to the deadline squeezes candles to slivers: start on the last hour.
    if (el.clientWidth < 600) chart.timeScale().setVisibleLogicalRange({ from: candles.length - 60, to: candles.length + 12 })
    else chart.timeScale().setVisibleLogicalRange({ from: candles.length - 150, to: candles.length + blanks.length })

    let dead = false
    const place = () => {
      if (dead) return
      const ts = chart.timeScale()
      setOv({
        cut: ts.timeToCoordinate(minute(cutoff) as Time),
        dl: ts.timeToCoordinate(minute(deadline) as Time),
        right: chart.priceScale('right').width(),
      })
    }
    chart.timeScale().subscribeVisibleLogicalRangeChange(place)
    chart.subscribeCrosshairMove((param) => {
      const d = param.seriesData.get(series) as Candle | undefined
      setLegend(d && 'open' in d ? d : null)
    })
    const ro = new ResizeObserver(place)
    ro.observe(el)
    requestAnimationFrame(place)

    chartRef.current = chart
    seriesRef.current = series
    return () => {
      dead = true
      ro.disconnect()
      chart.remove()
      chartRef.current = null
      seriesRef.current = null
    }
  }, [candles, strike, cutoff, deadline]) // eslint-disable-line react-hooks/exhaustive-deps

  // recolour in place on theme change (and once after build, to set grid and crosshair)
  useEffect(() => {
    chartRef.current?.applyOptions(chartColors(theme))
    seriesRef.current?.applyOptions(seriesColors(theme))
    strikeLine.current?.applyOptions({ color: PALETTE[theme].strike })
  }, [theme, candles, strike, cutoff, deadline])

  // live tick: update the newest candle's close
  const lastC = candles[candles.length - 1]
  const tick: Candle = {
    ...lastC,
    close: live,
    high: Math.max(lastC.high, live),
    low: Math.min(lastC.low, live),
  }
  useEffect(() => {
    seriesRef.current?.update(tick)
  }, [live]) // eslint-disable-line react-hooks/exhaustive-deps

  // zoom around the newest candle; mouse wheel, pinch, drag and the +/- keys also work
  const [range, setRange] = useState<string>(() => (typeof window !== 'undefined' && window.innerWidth < 600 ? '1h' : 'deadline'))
  const zoom = (f: number) => {
    const ts = chartRef.current?.timeScale()
    const r = ts?.getVisibleLogicalRange()
    if (!ts || !r) return
    const anchor = Math.min(r.to, candles.length - 1)
    const from = anchor - (anchor - r.from) * f
    if (anchor - from < 8 || anchor - from > candles.length * 1.5) return
    ts.setVisibleLogicalRange({ from, to: anchor + (r.to - anchor) * f })
    setRange('')
  }
  const show = (key: string) => {
    const ts = chartRef.current?.timeScale()
    if (!ts) return
    const n = candles.length
    const bars: Record<string, number> = { '15m': 15, '1h': 60, '3h': 180 }
    if (key === 'all') ts.fitContent()
    else if (key === 'deadline') ts.setVisibleLogicalRange({ from: n - 150, to: n + 60 * 8 })
    else ts.setVisibleLogicalRange({ from: n - bars[key], to: n + bars[key] * 0.2 })
    setRange(key)
  }
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === '+' || e.key === '=') zoom(0.7)
    else if (e.key === '-' || e.key === '_') zoom(1.4)
    else if (e.key === '0') show('deadline')
    else return
    e.preventDefault()
  }

  const L = legend ?? tick
  const chg = L.close - L.open
  const up = chg >= 0

  return (
    <div className="tv" tabIndex={0} onKeyDown={onKey} aria-label={`${symbol} chart. Plus and minus keys zoom.`}>
      <div className="tv-legend mono">
        <b>{symbol} · 1m</b>
        <span className={up ? 'ok-text' : 'late-text'}>
          O<i>{fmt2(L.open)}</i> H<i>{fmt2(L.high)}</i> L<i>{fmt2(L.low)}</i> C<i>{fmt2(L.close)}</i>{' '}
          {up ? '+' : ''}
          {fmt2(chg)} ({up ? '+' : ''}
          {((chg / L.open) * 100).toFixed(2)}%)
        </span>
      </div>
      <div className="tv-tools">
        <div className="tv-ranges" role="group" aria-label="Time range">
          {[
            ['15m', '15m'],
            ['1h', '1h'],
            ['3h', '3h'],
            ['all', '6h'],
            ['deadline', 'To deadline'],
          ].map(([k, l]) => (
            <button key={k} aria-pressed={range === k} onClick={() => show(k)}>
              {l}
            </button>
          ))}
        </div>
        <div className="tv-zoom" role="group" aria-label="Zoom">
          <button onClick={() => zoom(1.4)} aria-label="Zoom out" title="Zoom out (−)">
            <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden>
              <circle cx="7" cy="7" r="4.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
              <path d="M5 7h4M10.5 10.5 14 14" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            </svg>
          </button>
          <button onClick={() => zoom(0.7)} aria-label="Zoom in" title="Zoom in (+)">
            <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden>
              <circle cx="7" cy="7" r="4.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
              <path d="M5 7h4M7 5v4M10.5 10.5 14 14" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            </svg>
          </button>
        </div>
      </div>
      <div className="tv-host" ref={host}>
        <div className="tv-ov" style={{ right: ov.right }}>
          {ov.cut !== null && (
            <span className="tv-v cut" style={{ left: ov.cut }}>
              <em>Entry closes</em>
            </span>
          )}
          {ov.dl !== null && (
            <>
              <span className="tv-cover" style={{ left: ov.dl }}>
                <em>
                  covered <b>+{rate}/unit</b> if no result by here
                </em>
              </span>
              <span className="tv-v dl" style={{ left: ov.dl }}>
                <em>Results due</em>
              </span>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
