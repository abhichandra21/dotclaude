export type Task = {
  goal: string
  paths: string[]
  forbidden: string[]
  noCommit: boolean
  noPush: boolean
}

export type PromptRules = {
  readOnly: boolean
  mentionsCommit: boolean
  mentionsPush: boolean
}

export type LeashState = {
  isEnabled: boolean
  task: Task | null
  prompt: PromptRules
  changed: string[]
  allowedDirs: string[]
  // Files changed this prompt that look like scope creep: shown in the band, never blocked.
  drift: string[]
  hold: string | null
  holds: number
}

declare module 'claude-code' {
  interface PluginState {
    leash: { state: LeashState }
  }
}
