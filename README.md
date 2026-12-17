# dotclaude

My Claude Code configuration: behavior rules, an output style, custom skills, hooks, mods, slash commands, MCP servers, and a status line.

## What this changes

Out of the box, Claude Code is capable but generic. This configuration makes it opinionated:

- **It doesn't act without understanding.** Before touching code, it checks git history, reads the existing pattern, and understands the why. When asked to diagnose something, it stops after analysis and waits.
- **It keeps the change small.** It finds the smallest change that does the job, says how it will know the change worked, and flags extra work as a question instead of quietly doing it.
- **It thinks about blast radius.** Destructive operations get a pause and a confirmation. For Kubernetes, every mutating command must name its context explicitly.
- **It doesn't pile on changes.** One file, one change, test it, move on. If something fails three times the same way, it stops instead of trying a fourth approach.
- **It argues back on constraints.** When told "we can't change X," it separates impossible from just-needs-approval and presents options.
- **It talks plainly.** The Feynman output style makes replies short and easy to follow on first read, with the answer first and jargon explained.

The full ruleset lives in [CLAUDE.md](CLAUDE.md). The writing rules live in [output-styles/feynman.md](output-styles/feynman.md).

## Output style

[output-styles/feynman.md](output-styles/feynman.md) tells Claude to write for a smart colleague who hasn't been following along: lead with the answer, short paragraphs, plain words, one idea per sentence. `settings.json` turns it on with `"outputStyle": "Feynman"`.

## Skills

| Skill | What it does |
|---|---|
| `ac-scoped-design` | Checklist for keeping a design to the size of the ask: intent, ordering, compatibility, complexity budget |
| `code-review-copilot` | Multi-model code review through the GitHub Copilot CLI. Sends the diff to several models and merges their findings |
| `custom-compact` | Writes the one-line `/compact` command to run, so the next context window keeps what it needs |
| `promptheus` | Refines prompts using the Promptheus MCP server |
| `review-board` | Document review board powered by multiple LLM CLIs |
| `review-board-copilot` | Same as above, run through Copilot |
| `writing-assistant` | Context-aware rephrasing and editing |

Not included: work-specific skills, personal ones, and anything downloaded from a marketplace or plugin.

## Slash commands

| Command | What it does |
|---|---|
| `/review-docs <path>` | Reviews a doc for clarity, completeness and missing diagrams |
| `/weekly-recap [start] [end]` | Builds a weekly accomplishment recap from Claude Code session logs. Edit its personal-project list and output path for your machine |

## Hooks

| Hook | When it runs | What it does |
|---|---|---|
| [aws-prod-ask.sh](hooks/aws-prod-ask.sh) | Before an AWS MCP call | Asks for confirmation when the call names a profile containing `prod` or `demo` |
| [copilot-review-watch.sh](hooks/copilot-review-watch.sh) | After a PR is created | Waits up to 20 minutes for GitHub Copilot's review and wakes Claude when it lands. Set `COPILOT_WATCH_AUTHOR` to your GitHub username |

`settings.json` also runs `ruff check` on every Python file Claude edits.

## Mods

Two small plugins in [mods/](mods/), published as a local marketplace called `my-mods`:

- **leash**: hard-stops Claude when it drifts out of scope or breaks an instruction from your prompt.
- **token-weather**: shows a live forecast of the context window above the prompt.

## Plugins

`settings.json` enables these. The four extra marketplaces are listed there too.

| Plugin | Marketplace | What it does |
|---|---|---|
| `superpowers` | `claude-plugins-official` | Workflow skills: brainstorming, TDD, systematic debugging, plan writing, verification |
| `aws-core` | `claude-plugins-official` | AWS MCP server and AWS skills |
| `claude-md-management` | `claude-plugins-official` | Audit and improve CLAUDE.md files |
| `gopls-lsp`, `pyright-lsp`, `swift-lsp` | `claude-plugins-official` | Language servers for Go, Python and Swift |
| `feature-dev`, `pr-review-toolkit`, `security-guidance` | `anthropic-plugin-directory` | Feature development, PR review and security checks |
| `frontend-design`, `playground`, `skill-creator` | `anthropic-plugin-directory` | UI design, interactive playgrounds, skill authoring |
| `hookify`, `keep-awake`, `platform-skills`, `ai-adoption` | `anthropic-plugin-directory` | Hook rules, keep the Mac awake, platform skills, usage analysis |
| `claude-hud` | `claude-hud` | Status line |
| `codex` | `openai-codex` | OpenAI Codex CLI integration |
| `claude-council` | `hex-plugins` | Ask several other AI models for a second opinion |
| `claude-session-driver`, `episodic-memory` | `superpowers-marketplace` | Drive other Claude sessions; search past conversations |

## MCP servers

Listed in [config/mcp.json](config/mcp.json) with placeholder keys:

| Server | What it does |
|---|---|
| `context7` | Up-to-date library and API documentation |
| `github` | GitHub issues, PRs and code |
| `codegraph` | Code graph queries for indexed repos |
| `drawio` | Create draw.io diagrams |
| `playwright` | Browser automation |
| `grafana` | Grafana dashboards, Prometheus and Loki queries |
| `promptheus` | Prompt refinement |

## Status line

`settings.json` uses the `claude-hud` plugin.
[statusline-command.sh](statusline-command.sh) is a plain-bash alternative that mirrors a Powerlevel10k prompt: directory, AWS/EKS session, virtualenv, git branch with dirty/ahead/behind marks, model, and context usage colored green, yellow, then red.

```
~/Data/Codebase/my-project | λ dev | main* | claude-sonnet-4-6 | 34%
```

It reads `~/.aws_sessions` for the EKS marker. Edit the `case` block to match your profile names.

## Setup

```bash
git clone https://github.com/abhichandra21/dotclaude.git
cd dotclaude

cp CLAUDE.md settings.json statusline-command.sh ~/.claude/
mkdir -p ~/.claude/{output-styles,hooks,commands,skills,mods}
cp output-styles/* ~/.claude/output-styles/
cp hooks/* ~/.claude/hooks/
cp commands/* ~/.claude/commands/
cp -r skills/* ~/.claude/skills/
cp -r mods/. ~/.claude/mods/
```

Then:

- **MCP servers**: add each server from `config/mcp.json` with `claude mcp add`, filling in your own keys and paths.
- **Mods**: run `/plugin marketplace add ~/.claude/mods`, then install `leash` and `token-weather`.
- **Hooks**: set `COPILOT_WATCH_AUTHOR` to your GitHub username.
- **CLAUDE.md**: remove the "This Repo (dotclaude)" section at the bottom. It only applies to maintaining this repo.
- **settings.json**: adjust the permissions to the tools you use.

## Notes

- Everything here is something I wrote. Downloaded skills and plugins install separately.
- Work names, usernames and personal paths have been replaced with placeholders.
- Never commit real keys. Keep your real values in your local config.

## Contributing and license

Issues and focused pull requests are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md).
Report security problems privately as described in [SECURITY.md](SECURITY.md), not in a public issue.
Released under the [MIT License](LICENSE).
