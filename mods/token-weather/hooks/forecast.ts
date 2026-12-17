import type { Sample } from '../types'

export const CHART_TURNS = 12

const BARS = ['▁', '▂', '▃', '▄', '▅', '▆', '▇', '█']

export type Weather = { icon: string; word: string; color: string }

export function weatherFor(percent: number): Weather {
  if (percent < 25) return { icon: '☀', word: 'Clear', color: 'yellow' }
  if (percent < 50) return { icon: '☁', word: 'Cloudy', color: 'cyan' }
  if (percent < 75) return { icon: '☂', word: 'Showers', color: 'blue' }
  if (percent < 90) return { icon: '☇', word: 'Storm', color: 'magenta' }
  return { icon: '↯', word: 'Compact soon', color: 'red' }
}

export function percentOf(sample: Sample): number {
  return sample.window > 0 ? (sample.tokens / sample.window) * 100 : 0
}

// 134400 -> "134.4k", 200000 -> "200k", 1000000 -> "1M"
export function formatTokens(tokens: number): string {
  const trim = (n: number) => n.toFixed(1).replace(/\.0$/, '')
  if (Math.abs(tokens) >= 1_000_000) return `${trim(tokens / 1_000_000)}M`
  if (Math.abs(tokens) >= 1000) return `${trim(tokens / 1000)}k`
  return String(tokens)
}

// Bars are scaled to the window, not to the busiest turn, so a full bar means a full window.
export function sparkline(samples: Sample[]): string {
  return samples
    .slice(-CHART_TURNS)
    .map(s => BARS[Math.min(BARS.length - 1, Math.floor((percentOf(s) / 100) * BARS.length))])
    .join('')
}

export function lastTurnDelta(samples: Sample[]): string | null {
  const [prev, last] = samples.slice(-2)
  if (prev === undefined || last === undefined) return null
  const delta = last.tokens - prev.tokens
  return delta >= 0 ? `▲ +${formatTokens(delta)} last turn` : `▼ -${formatTokens(-delta)} last turn`
}
