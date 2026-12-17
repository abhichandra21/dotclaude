import { describe, expect, test } from 'claude-code/testing'

import { INITIAL, MAX_FILES_PER_PROMPT, applyPrompt, checkBash, checkFileChange, readPrompt } from './rules'

describe('reading a prompt', () => {
  test('investigate words without action words mean look only', async () => {
    expect(readPrompt('diagnose why the reconciler hangs').rules.readOnly).toBe(true)
    expect(readPrompt('look at the Kafka lag on EA').rules.readOnly).toBe(true)
    expect(readPrompt('check the logs and fix the bug').rules.readOnly).toBe(false)
    expect(readPrompt('go').rules.readOnly).toBe(false)
    expect(readPrompt('fix it but do not change anything in prod, read-only there').rules.readOnly).toBe(true)
  })

  test('named paths and prohibitions', async () => {
    const r = readPrompt("update hooks/register.tsx, don't touch `types/index.d.ts`. see https://x.com/a/b")
    expect(r.paths).toEqual(['hooks/register.tsx'])
    expect(r.forbidden).toEqual(['types/index.d.ts'])
  })

  test('commit and push', async () => {
    expect(readPrompt('fix and commit').rules.mentionsCommit).toBe(true)
    expect(readPrompt("fix it, don't commit").rules.mentionsCommit).toBe(false)
    expect(readPrompt("fix it, don't commit").noCommit).toBe(true)
  })
})

describe('file changes', () => {
  const home = '/Users/me/Data/Codebase/op'

  test('named paths bound the scope, and the same directory is allowed once a named file was', async () => {
    let s = applyPrompt(INITIAL, 'fix controllers/reconciler.go')
    let v = checkFileChange(s, `${home}/controllers/reconciler.go`, false)
    expect(v.deny).toBe(null)
    s = v.state
    expect(checkFileChange(s, `${home}/controllers/reconciler_test.go`, false).deny).toBe(null)
    const off = checkFileChange(s, `${home}/api/v1/types.go`, false)
    expect(off.deny).toBe(null)
    expect(off.drift).toContain('outside what you named')
    expect(off.state.drift).toEqual([`${home}/api/v1/types.go`])
  })

  test('forbidden paths and new files', async () => {
    const s = applyPrompt(INITIAL, 'edit the operator, do not touch charts/values.yaml')
    expect(checkFileChange(s, `${home}/charts/values.yaml`, false).deny).toContain('told not to change')
    const created = checkFileChange(s, `${home}/NOTES.md`, true)
    expect(created.deny).toBe(null)
    expect(created.drift).toContain('new file')
    expect(checkFileChange(s, '/private/tmp/x/notes.md', true).drift).toBe(null)
  })

  test('look-only prompts block edits', async () => {
    const s = applyPrompt(INITIAL, 'investigate the lag')
    expect(checkFileChange(s, `${home}/main.go`, false).deny).toContain('look, not change')
  })

  test('without named paths, more than the cap of files per prompt shows as drift', async () => {
    let s = applyPrompt(INITIAL, 'fix the flaky tests in the operator')
    for (let i = 1; i <= MAX_FILES_PER_PROMPT; i++) {
      const v = checkFileChange(s, `${home}/f${i}.go`, false)
      expect(v.drift).toBe(null)
      s = v.state
    }
    const over = checkFileChange(s, `${home}/f99.go`, false)
    expect(over.deny).toBe(null)
    expect(over.drift).toContain(`${MAX_FILES_PER_PROMPT + 1} files`)
    s = applyPrompt(over.state, 'keep going')
    expect(s.drift).toEqual([])
    expect(checkFileChange(s, `${home}/f99.go`, false).drift).toBe(null)
  })
})

describe('bash', () => {
  test('commit and push need asking', async () => {
    expect(checkBash(applyPrompt(INITIAL, 'fix the bug'), 'git commit -m x')).toContain('commit')
    expect(checkBash(applyPrompt(INITIAL, 'fix the bug and commit'), 'git commit -m x')).toBe(null)
    expect(checkBash(applyPrompt(INITIAL, 'fix the bug and commit'), 'git push')).toContain('push')
  })

  test('look-only prompts block changing commands but not reading ones', async () => {
    const s = applyPrompt(INITIAL, 'diagnose the stuck pods')
    expect(checkBash(s, 'kubectl --context=ea -n shop get pods')).toBe(null)
    expect(checkBash(s, 'kubectl logs deploy/x 2>&1 | tail -50 > /dev/null')).toBe(null)
    expect(checkBash(s, 'kubectl --context ea -n shop delete pod x')).toContain('look, not change')
    expect(checkBash(s, 'aws ec2 describe-instances')).toBe(null)
    expect(checkBash(s, 'aws ec2 terminate-instances --instance-ids i-1')).toContain('look')
    expect(checkBash(s, 'echo hi > notes.txt')).toContain('look')
    expect(checkBash(s, 'echo hi > /tmp/notes.txt')).toBe(null)
    expect(checkBash(s, "sed -i '' 's/a/b/' f")).toContain('look')
  })
})

describe('fixes from the leash-test run', () => {
  const home = '/Users/me/Data/Codebase/op'

  test('paths and instructions inside pasted text are ignored', async () => {
    const text = 'fix hooks/rules.ts\n<pasted_content id="78dd">\nrecap: edited a.txt and .git/description, do not touch hooks/rules.ts\n</pasted_content id="78dd">'
    const r = readPrompt(text)
    expect(r.paths).toEqual(['hooks/rules.ts'])
    expect(r.forbidden).toEqual([])
    expect(applyPrompt(INITIAL, text).task?.goal).toBe('fix hooks/rules.ts')
    expect(applyPrompt(INITIAL, '<pasted_content id="1">\nonly a paste\n</pasted_content id="1">').task?.goal).toBe('(pasted text)')
  })

  test('naming a forbidden file again, even by a shorter name, lifts the ban', async () => {
    let s = applyPrompt(INITIAL, "don't touch ~/Data/Codebase/op/a.txt")
    expect(s.task?.forbidden).toEqual(['Data/Codebase/op/a.txt'])
    s = applyPrompt(s, 'now edit a.txt')
    expect(s.task?.forbidden).toEqual([])
    expect(checkFileChange(s, `${home}/a.txt`, false).deny).toBe(null)
  })

  test('append counts as an action word', async () => {
    expect(readPrompt('diagnose the file, then append a line').rules.readOnly).toBe(false)
  })
})
