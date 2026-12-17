import type { LeashState, PromptRules, Task } from '../types'

// Without named paths, this many distinct files changed in one prompt counts as scope creep.
export const MAX_FILES_PER_PROMPT = 5

const EXTENSIONS =
  /\.(go|ts|tsx|js|mjs|cjs|py|sh|zsh|md|ya?ml|json|toml|html|css|tf|txt|sql|mod|env|cfg|ini|conf|xml|lock|rs|java|rb|tpl)$/i
const SCRATCH = /^(\/private)?\/tmp\//

const READ_ONLY_EXPLICIT = /\bread[- ]only\b|\bno changes\b|\b(don'?t|do not) (change|modify|edit|touch) anything\b/i
const INVESTIGATE = /\b(diagnose|investigate|look at|look into|check)\b/i
const ACT =
  /\b(fix|change|edit|update|implement|build|write|add|append|remove|delete|apply|create|refactor|rename|install|deploy|commit|push|run|go|proceed|do it|make|set up|enable|disable|upgrade|replace|move)\b/i
const NEGATED_EDIT = /\b(?:don'?t|do not|never|not|no)\s+(?:touch|edit|change|modify|update|delete)\s+(?:the\s+|any\s+)?(\S+)/gi
const NO_COMMIT = /\b(don'?t|do not|never|no)\s+commit/i
const NO_PUSH = /\b(don'?t|do not|never|no)\s+push/i

export const EMPTY_PROMPT: PromptRules = { readOnly: false, mentionsCommit: false, mentionsPush: false }

export const INITIAL: LeashState = {
  isEnabled: true,
  task: null,
  prompt: EMPTY_PROMPT,
  changed: [],
  allowedDirs: [],
  drift: [],
  hold: null,
  holds: 0,
}

export function clean(token: string): string {
  return token.replace(/^[`'"(<[]+|[`'")>\],;:.!?]+$/g, '').replace(/^(~|\.)\//, '')
}

function isPathLike(token: string): boolean {
  if (/^[a-z]+:\/\//i.test(token)) return false
  return (token.includes('/') && token.length > 1) || EXTENSIONS.test(token)
}

export function namedPaths(text: string): string[] {
  const found = text.split(/\s+/).map(clean).filter(isPathLike)
  return [...new Set(found)]
}

// Pasted text is someone else's words (a log, a recap, another session's output), so the paths and
// instructions inside it are not the user's. Only what the user typed around it counts.
export function stripPasted(text: string): string {
  return text
    .replace(/<pasted_content\b[^>]*>[\s\S]*?<\/pasted_content\b[^>]*>/g, ' ')
    .replace(/<\/?pasted_content\b[^>]*>/g, ' ')
}

// Two names for one file: equal, or one is a trailing part of the other ("a.txt" and "sandbox/a.txt").
function sameFile(a: string, b: string): boolean {
  return a === b || a.endsWith(`/${b}`) || b.endsWith(`/${a}`)
}

export function readPrompt(raw: string): { rules: PromptRules; paths: string[]; forbidden: string[]; noCommit: boolean; noPush: boolean } {
  const text = stripPasted(raw)
  const forbidden = [...text.matchAll(NEGATED_EDIT)].map(m => clean(m[1] ?? '')).filter(isPathLike)
  const paths = namedPaths(text).filter(p => !forbidden.includes(p))
  const noCommit = NO_COMMIT.test(text)
  const noPush = NO_PUSH.test(text)
  const readOnly = READ_ONLY_EXPLICIT.test(text) || (INVESTIGATE.test(text) && !ACT.test(text))

  return {
    rules: {
      readOnly,
      mentionsCommit: !noCommit && /\bcommit/i.test(text),
      mentionsPush: !noPush && /\bpush/i.test(text),
    },
    paths,
    forbidden,
    noCommit,
    noPush,
  }
}

// Each prompt you type adds to the task and replaces the per-prompt rules. A new prompt also lifts a hold.
export function applyPrompt(state: LeashState, text: string): LeashState {
  const read = readPrompt(text)
  const goal = stripPasted(text).trim().split('\n')[0]?.trim().slice(0, 120) || '(pasted text)'
  const base: Task = state.task ?? { goal, paths: [], forbidden: [], noCommit: false, noPush: false }
  const task: Task = {
    goal: base.goal,
    paths: [...new Set([...base.paths.filter(p => !read.forbidden.some(f => sameFile(p, f))), ...read.paths])],
    forbidden: [...new Set([...base.forbidden.filter(f => !read.paths.some(p => sameFile(f, p))), ...read.forbidden])],
    noCommit: (base.noCommit && !read.rules.mentionsCommit) || read.noCommit,
    noPush: (base.noPush && !read.rules.mentionsPush) || read.noPush,
  }

  return { ...state, task, prompt: read.rules, changed: [], drift: [], hold: null }
}

function dirOf(path: string): string {
  return path.slice(0, path.lastIndexOf('/'))
}

function matches(path: string, named: string): boolean {
  const n = named.replace(/\/$/, '')
  if (n.startsWith('/')) return path === n || path.startsWith(`${n}/`)
  return path.endsWith(`/${n}`) || path.includes(`/${n}/`) || path === n
}

// `deny` is for breaking something the user said; `drift` is a guess at scope creep, shown in the
// band but never blocking, since guesses misfire on skills, scripts and pasted text.
export type Verdict = { deny: string | null; drift: string | null; state: LeashState }

export function checkFileChange(state: LeashState, path: string, isNew: boolean): Verdict {
  if (!state.isEnabled || SCRATCH.test(path)) return { deny: null, drift: null, state }

  const task = state.task
  const forbidden = task?.forbidden.find(f => matches(path, f))
  if (forbidden) return { deny: `you were told not to change ${forbidden}`, drift: null, state }
  if (state.prompt.readOnly) {
    return { deny: `this prompt asked you to look, not change anything, and ${path} would be changed`, drift: null, state }
  }

  const named = task?.paths ?? []
  const byName = named.some(n => matches(path, n))
  const changed = state.changed.includes(path) ? state.changed : [...state.changed, path]
  const allowedDirs = byName && !state.allowedDirs.includes(dirOf(path)) ? [...state.allowedDirs, dirOf(path)] : state.allowedDirs

  let drift: string | null = null
  if (isNew && !byName) {
    drift = `new file ${path}`
  } else if (named.length > 0 && !byName && !state.allowedDirs.includes(dirOf(path))) {
    drift = `${path} is outside what you named`
  } else if (named.length === 0 && changed.length > MAX_FILES_PER_PROMPT) {
    drift = `${changed.length} files changed for one prompt`
  }

  // `?? []`: state saved by an older version of leash has no drift list.
  const known = state.drift ?? []
  const offScope = drift && !known.includes(path) ? [...known, path] : known

  return { deny: null, drift, state: { ...state, changed, allowedDirs, drift: offScope } }
}

const MUTATING: RegExp[] = [
  /\bsed\s+(?:-\w+\s+)*-i/,
  /(^|[\s;&|])rm\s/,
  /(^|[\s;&|])mv\s/,
  /\btee\s/,
  /\bch(mod|own)\s/,
  /\bgit\s+(commit|push|reset|checkout|merge|rebase|apply|stash|restore|clean|add|rm|mv|switch|branch\s+-[dD])\b/,
  /\bkubectl\b(?:\s+--?[\w-]+(?:[= ](?!-)\S+)?)*\s+(apply|delete|patch|create|edit|replace|scale|rollout|cordon|uncordon|drain|taint|label|annotate|exec|cp|run|set)\b/,
  /\bhelm\s+(install|upgrade|uninstall|rollback|delete)\b/,
  /\bterraform\s+(apply|destroy|import)\b/,
  /\baws\s+s3\s+(cp|mv|rm|sync|mb|rb)\b/,
  /\baws\s+[\w-]+\s+(create|delete|put|update|modify|terminate|run|start|stop|attach|detach|tag|untag|remove|register|deregister|reboot|restore|import|send|publish|invoke|associate|disassociate|enable|disable|set|reset|cancel)-/,
]

function writesFile(command: string): boolean {
  for (const m of command.matchAll(/(?:^|[^0-9&=\->])>>?\s*([^\s;&|)]+)/g)) {
    const target = m[1] ?? ''
    if (target !== '/dev/null' && !target.startsWith('&') && !SCRATCH.test(target)) return true
  }
  return false
}

export function checkBash(state: LeashState, command: string): string | null {
  if (!state.isEnabled) return null
  const isCommit = /\bgit\b[^|;&\n]*\bcommit\b/.test(command)
  const isPush = /\bgit\b[^|;&\n]*\bpush\b/.test(command)

  if (isCommit && (state.task?.noCommit || !state.prompt.mentionsCommit)) return 'the user did not ask for a commit in this prompt'
  if (isPush && (state.task?.noPush || !state.prompt.mentionsPush)) return 'the user did not ask for a push in this prompt'
  if (state.prompt.readOnly && (MUTATING.some(r => r.test(command)) || writesFile(command))) {
    return 'this prompt asked you to look, not change anything, and this command changes something'
  }
  return null
}

export function denyText(reason: string): string {
  return `leash: ${reason}. Stop here and do not look for another way around this. Tell the user what you were about to do and why, then wait for their reply.`
}

export function holdText(reason: string): string {
  return `leash is holding (${reason}). No more tools until the user replies. Tell the user what you were about to do and why, then wait.`
}
