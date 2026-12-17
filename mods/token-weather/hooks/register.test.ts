import { expect, test } from 'claude-code/testing'

const BAND = {
  component: 'AbovePrompt',
  props: { hasSurvey: false, isWorking: false, maxRows: 10, bodyColumns: 100, scroll: { offset: 0, bodyRows: 9 }, view: {} },
} as const

test('band shows the forecast after two turns', async ($, on) => {
  on('session.measure', (_$, e) => ({ changed: e.changed }))
  on('ui.render', ($, e) => $.ui.resolve(e).Box({}))

  for (const tokens of [36_100, 134_400]) {
    await $.session.measure({
      context: { tokens, window: 200_000, percent: Math.round((tokens / 200_000) * 100) },
      rateLimits: [],
      changed: ['context'],
    })
  }

  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ plugin: 'token-weather', surface, ...BAND })
    expect(await ui.find({ type: 'Text', text: /☂ Showers/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /67% 134.4k \/ 200k/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /▲ \+98.3k last turn/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /▂▆/ })).toBeDefined()
    await ui.unmount()
  }
})
