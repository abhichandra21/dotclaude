import { describe, expect, test } from 'claude-code/testing'

import { formatTokens, lastTurnDelta, sparkline, weatherFor } from './forecast'

describe('forecast', () => {
  test('weather bands follow the thresholds', async () => {
    expect(weatherFor(0).word).toBe('Clear')
    expect(weatherFor(24.9).word).toBe('Clear')
    expect(weatherFor(25).word).toBe('Cloudy')
    expect(weatherFor(50).word).toBe('Showers')
    expect(weatherFor(75).word).toBe('Storm')
    expect(weatherFor(89.9).word).toBe('Storm')
    expect(weatherFor(90).word).toBe('Compact soon')
    expect(weatherFor(90).color).toBe('red')
  })

  test('tokens format like 134.4k / 200k', async () => {
    expect(formatTokens(134_400)).toBe('134.4k')
    expect(formatTokens(200_000)).toBe('200k')
    expect(formatTokens(1_000_000)).toBe('1M')
    expect(formatTokens(512)).toBe('512')
  })

  test('sparkline keeps the last 12 turns, scaled to the window', async () => {
    const window = 200_000
    const turns = Array.from({ length: 14 }, (_, i) => ({ tokens: i * 14_000, window }))
    const chart = sparkline(turns)
    expect([...chart].length).toBe(12)
    expect(sparkline([{ tokens: 0, window }, { tokens: window, window }])).toBe('▁█')
  })

  test('last turn delta, up and down', async () => {
    const window = 200_000
    expect(lastTurnDelta([{ tokens: 36_100, window }])).toBe(null)
    expect(lastTurnDelta([{ tokens: 36_100, window }, { tokens: 134_400, window }])).toBe('▲ +98.3k last turn')
    expect(lastTurnDelta([{ tokens: 150_000, window }, { tokens: 40_000, window }])).toBe('▼ -110k last turn')
  })
})
