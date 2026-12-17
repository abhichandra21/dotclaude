import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'

import type { Sample } from '../types'
import { CHART_TURNS, formatTokens, lastTurnDelta, percentOf, sparkline, weatherFor } from './forecast'

const samples = atom({ plugin: 'token-weather', key: 'samples' } as const, [] as Sample[])

export const register: Register = on => {
  // Fires after each main-thread turn; `tokens` is absent right after a compaction until the next response.
  on('session.measure', async ($, e, next) => {
    const { tokens, window } = e.context
    if (e.changed.includes('context') && tokens !== undefined) {
      // One extra sample so the oldest charted turn still has a delta.
      await update($, samples, all => [...all, { tokens, window }].slice(-(CHART_TURNS + 1)))
    }

    return next(e)
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    // Draw beneath the other bands' lines rather than replacing them.
    const beneath = await next(e)
    const all = await read($, samples)
    const last = all[all.length - 1]
    if (e.props.hasSurvey || last === undefined) {
      return beneath
    }

    const { Box, Text } = $.ui.resolve(e)
    const percent = percentOf(last)
    const weather = weatherFor(percent)
    const delta = lastTurnDelta(all)

    const mine = (
      <Box key="token-weather">
        <Text color={weather.color} bold>
          {weather.icon} {weather.word}
        </Text>
        <Text>
          {'  '}
          {Math.round(percent)}% {formatTokens(last.tokens)} / {formatTokens(last.window)}
        </Text>
        <Text color={weather.color}>
          {'  '}
          {sparkline(all)}
        </Text>
        {delta && (
          <Text dimColor>
            {'  '}
            {delta}
          </Text>
        )}
      </Box>
    )

    return beneath ? (
      <Box flexDirection="column">
        {beneath}
        {mine}
      </Box>
    ) : (
      mine
    )
  })
}
