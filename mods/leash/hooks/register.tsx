import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { LeashState } from '../types'
import { INITIAL, MAX_FILES_PER_PROMPT, applyPrompt, checkBash, checkFileChange, clean, denyText, holdText } from './rules'

const leash = atom({ plugin: 'leash', key: 'state' } as const, INITIAL as LeashState)

const FILE_TOOLS = new Set(['Edit', 'Write', 'NotebookEdit'])
// Asking the user is how Claude should respond to a hold, so it stays open.
const ALWAYS_ALLOWED = new Set(['AskUserQuestion'])

const USAGE = '/leash [on | off | allow <path> | new]'

async function trip($: EngineInterface, reason: string) {
  await update($, leash, s => ({ ...s, hold: reason, holds: s.holds + 1 }))
  $.ui.toast(`leash: stopped Claude, ${reason}`)
  return { deny: denyText(reason) }
}

export const register: Register = on => {

  on('session.start', async ($, e, next) => {
    await $.command.register({ name: 'leash', description: `Scope and instruction guard. ${USAGE}` })
    return next(e)
  })

  on('prompt.submit', async ($, e, next) => {
    // `sdk` is a `claude -p` run: a prompt from a script the user started, so it counts as theirs.
    const isPerson = e.origin.kind === 'composer' || e.origin.kind === 'bridge' || e.origin.kind === 'sdk'
    if (isPerson && !e.text.trimStart().startsWith('/')) {
      await update($, leash, s => applyPrompt(s, e.text))
    }
    return next(e)
  })

  on('tool.call', async ($, e, next) => {
    const state = await read($, leash)
    if (!state.isEnabled || ALWAYS_ALLOWED.has(e.tool)) return next(e)
    if (state.hold) return { deny: holdText(state.hold) }

    if (FILE_TOOLS.has(e.tool)) {
      const input = e as unknown as { file_path?: string; notebook_path?: string }
      const path = input.file_path ?? input.notebook_path ?? ''
      const isNew = e.tool === 'Write' && !(await $.fs.exists(path).catch(() => true))
      const verdict = checkFileChange(state, path, isNew)
      if (verdict.deny) return trip($, verdict.deny)
      await update($, leash, () => verdict.state)
      // Toast only the first drift of a prompt; the band keeps the full list.
      if (verdict.drift && (state.drift ?? []).length === 0) $.ui.toast(`leash: scope drift, ${verdict.drift}`)
    }

    if (e.tool === 'Bash') {
      const reason = checkBash(state, (e as unknown as { command: string }).command)
      if (reason) return trip($, reason)
    }

    return next(e)
  })

  on('command.run', { command: 'leash' }, async ($, e) => {
    const [verb = '', ...rest] = e.args.trim().split(/\s+/)
    if (verb === 'on' || verb === 'off') {
      await update($, leash, s => ({ ...s, isEnabled: verb === 'on', hold: null }))
      return { text: `leash is ${verb}.` }
    }
    if (verb === 'allow' && rest.length > 0) {
      // Cleaned like a path named in a prompt, so "~/x" matches the absolute path a tool call carries.
      const path = clean(rest.join(' '))
      await update($, leash, s => {
        const task = s.task ?? { goal: '(set by /leash allow)', paths: [], forbidden: [], noCommit: false, noPush: false }
        return { ...s, hold: null, task: { ...task, paths: [...new Set([...task.paths, path])], forbidden: task.forbidden.filter(f => f !== path) } }
      })
      return { text: `${path} is now in scope.` }
    }
    if (verb === 'new') {
      await update($, leash, s => ({ ...INITIAL, isEnabled: s.isEnabled, holds: s.holds }))
      return { text: 'Started a new task. Your next prompt sets the goal.' }
    }

    const s = await read($, leash)
    const lines = [
      `leash is ${s.isEnabled ? 'on' : 'off'}${s.hold ? `, holding: ${s.hold}` : ''}.`,
      `Goal: ${s.task?.goal ?? '(none yet)'}`,
      `In scope: ${s.task?.paths.join(', ') || `(nothing named; more than ${MAX_FILES_PER_PROMPT} files in one prompt shows as drift)`}`,
      `Drift this prompt (warned, not blocked): ${(s.drift ?? []).join(', ') || '(none)'}`,
      `Off limits: ${s.task?.forbidden.join(', ') || '(none)'}`,
      `This prompt: ${s.prompt.readOnly ? 'look only' : 'changes allowed'}; commit ${s.prompt.mentionsCommit && !s.task?.noCommit ? 'allowed' : 'blocked'}; push ${s.prompt.mentionsPush && !s.task?.noPush ? 'allowed' : 'blocked'}`,
      `Usage: ${USAGE}`,
    ]
    return { text: lines.join('\n') }
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const beneath = await next(e)
    const s = await read($, leash)
    if (e.props.hasSurvey || !s.isEnabled || s.task === null) return beneath

    const { Box, Button, Text } = $.ui.resolve(e)
    const scope = s.task.paths.length > 0 ? `scope ${s.task.paths.length} named` : `${s.changed.length}/${MAX_FILES_PER_PROMPT} files`
    const goalRoom = Math.max(20, e.props.bodyColumns - 60)
    const drift = s.drift ?? []
    const driftNames = drift.map(p => p.slice(p.lastIndexOf('/') + 1)).join(', ')

    const mine = (
      <Box key="leash">
        {s.hold ? (
          <Text color="red" bold wrap="truncate-end">
            ⛔ Held: {s.hold}
          </Text>
        ) : drift.length > 0 ? (
          <Text color="yellow" wrap="truncate-end">
            ⚠ {drift.length} {drift.length === 1 ? 'file' : 'files'} outside scope: {driftNames}
          </Text>
        ) : (
          <Text wrap="truncate-end">
            <Text color="green">⚓</Text> {s.task.goal.slice(0, goalRoom)}
            <Text dimColor>
              {'  '}
              {scope}
              {s.prompt.readOnly ? '  look only' : ''}
            </Text>
          </Text>
        )}
        {e.props.isWorking && !s.hold && (
          <Button key="recap" label="Stop and recap" onPress={() => update($, leash, st => ({ ...st, hold: 'the user pressed Stop and recap', holds: st.holds + 1 }))} />
        )}
      </Box>
    )

    return beneath ? (
      <Box flexDirection="column">
        {mine}
        {beneath}
      </Box>
    ) : (
      mine
    )
  })
}
