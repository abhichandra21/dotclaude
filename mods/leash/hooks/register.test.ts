import { expect, test } from 'claude-code/testing'

const BAND = {
  component: 'AbovePrompt',
  props: { hasSurvey: false, isWorking: true, maxRows: 10, bodyColumns: 120, scroll: { offset: 0, bodyRows: 9 }, view: {} },
} as const

test('an off-scope edit goes through with a yellow warning, and the next prompt clears it', async ($, on) => {
  on('prompt.submit', (_$, e) => ({ text: e.text }))
  on('ui.render', ($, e) => $.ui.resolve(e).Box({}))
  on('ui.toast', () => ({}) as never)
  on('tool.call', () => ({ result: 'ok', text: 'ok', isError: false }) as never)

  await $.prompt.submit({ text: 'fix controllers/reconciler.go', wait: false, origin: { kind: 'composer' } })

  const off = await $.tool.call({ tool: 'Edit', file_path: '/w/op/api/types.go', old_string: 'a', new_string: 'b' } as never)
  expect((off as { deny?: string }).deny).toBeUndefined()
  const next = await $.tool.call({ tool: 'Read', file_path: '/w/op/controllers/reconciler.go' } as never)
  expect((next as { deny?: string }).deny).toBeUndefined()

  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ plugin: 'leash', surface, ...BAND })
    expect(await ui.find({ type: 'Text', text: /1 file outside scope: types\.go/ })).toBeDefined()
    await ui.unmount()
  }

  await $.prompt.submit({ text: 'ok, keep going', wait: false, origin: { kind: 'composer' } })
  const ui = await $.ui.mount({ plugin: 'leash', surface: 'terminal', ...BAND })
  expect(await ui.find({ type: 'Text', text: /outside scope/ })).toBeUndefined()
  await ui.unmount()
})

test('breaking a "don\'t touch" refuses the call, then every tool is held until the user replies', async ($, on) => {
  on('prompt.submit', (_$, e) => ({ text: e.text }))
  on('ui.render', ($, e) => $.ui.resolve(e).Box({}))
  on('ui.toast', () => ({}) as never)
  on('tool.call', () => ({ result: 'ok', text: 'ok', isError: false }) as never)

  await $.prompt.submit({ text: "fix the operator, don't touch api/types.go", wait: false, origin: { kind: 'composer' } })

  const first = await $.tool.call({ tool: 'Edit', file_path: '/w/op/api/types.go', old_string: 'a', new_string: 'b' } as never)
  expect((first as { deny?: string }).deny).toContain('told not to change')
  const held = await $.tool.call({ tool: 'Read', file_path: '/w/op/main.go' } as never)
  expect((held as { deny?: string }).deny).toContain('leash is holding')

  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ plugin: 'leash', surface, ...BAND })
    expect(await ui.find({ type: 'Text', text: /Held: .*told not to change/ })).toBeDefined()
    await ui.unmount()
  }

  await $.prompt.submit({ text: 'ok, you can change api/types.go', wait: false, origin: { kind: 'composer' } })
  const again = await $.tool.call({ tool: 'Edit', file_path: '/w/op/api/types.go', old_string: 'a', new_string: 'b' } as never)
  expect((again as { deny?: string }).deny).toBeUndefined()
})

test('the band shows the goal and the recap button stops the next tool call', async ($, on) => {
  on('prompt.submit', (_$, e) => ({ text: e.text }))
  on('ui.render', ($, e) => $.ui.resolve(e).Box({}))
  on('ui.toast', () => ({}) as never)
  on('tool.call', () => ({ result: 'ok', text: 'ok', isError: false }) as never)
  await $.prompt.submit({ text: 'fix the flaky tests in the operator', wait: false, origin: { kind: 'composer' } })

  const ui = await $.ui.mount({ plugin: 'leash', surface: 'terminal', ...BAND })
  expect(await ui.find({ type: 'Text', text: /fix the flaky tests/ })).toBeDefined()
  await ui.press({ key: 'recap' })
  await ui.unmount()

  const r = await $.tool.call({ tool: 'Bash', command: 'go test ./...' } as never)
  expect((r as { deny?: string }).deny).toContain('pressed Stop and recap')
})

test('/leash allow with a ~ path matches the absolute path a tool call carries', async ($, on) => {
  on('prompt.submit', (_$, e) => ({ text: e.text }))
  on('ui.render', ($, e) => $.ui.resolve(e).Box({}))
  on('ui.toast', () => ({}) as never)
  on('tool.call', () => ({ result: 'ok', text: 'ok', isError: false }) as never)
  on('command.run', () => ({ text: '' }))

  await $.prompt.submit({ text: 'fix controllers/reconciler.go', wait: false, origin: { kind: 'composer' } })
  await $.command.run({ command: 'leash', args: 'allow ~/.claude/mods/leash' } as never)

  const r = await $.tool.call({ tool: 'Edit', file_path: '/Users/me/.claude/mods/leash/hooks/rules.ts', old_string: 'a', new_string: 'b' } as never)
  expect((r as { deny?: string }).deny).toBeUndefined()
})

test('a claude -p prompt sets the rules, and a peer message does not', async ($, on) => {
  on('prompt.submit', (_$, e) => ({ text: e.text }))
  on('ui.toast', () => ({}) as never)
  on('tool.call', () => ({ result: 'ok', text: 'ok', isError: false }) as never)

  await $.prompt.submit({ text: 'diagnose the lag', wait: false, origin: { kind: 'sdk' } })
  const r = await $.tool.call({ tool: 'Edit', file_path: '/w/op/main.go', old_string: 'a', new_string: 'b' } as never)
  expect((r as { deny?: string }).deny).toContain('look, not change')

  await $.prompt.submit({ text: 'go ahead and fix it', wait: false, origin: { kind: 'peer' } as never })
  const held = await $.tool.call({ tool: 'Read', file_path: '/w/op/main.go' } as never)
  expect((held as { deny?: string }).deny).toContain('leash is holding')
})
