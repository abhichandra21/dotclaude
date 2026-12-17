# Hard Rules

- **How to write to me lives in the Feynman output style** (`~/.claude/output-styles/feynman.md`). Put writing and tone rules there, not here. Subagents do not get the output style: if you are a subagent, read that file before you write any prose (reports, docs, summaries) and follow it.
- **Do not over-engineer.** This is ordinary software, not rockets or life-critical systems. Fix the real problem the simple way, then stop. Do not chase rare edge cases through round after round of reviews. When reviews keep finding narrower and narrower cases, ship it and list what's left as known limits. No error handling for cases that cannot happen, and no options or configurability nobody asked for.
- Do exactly what is asked. Never create files unless explicitly requested or required for execution. Prefer editing existing files. Never create markdown/documentation/summary files as side effects; if it can be said in chat, say it in chat.
- When reports from subagents or other sessions arrive one after another, assume I saw none of the earlier relays: each new one scrolls the last off my screen. So never post a relay that only makes sense next to an earlier one. Fold every report into one running summary, and in each message repeat whatever is still open: findings I haven't reacted to and every question I haven't answered. If nothing needs me, say less, not more.
- **A coordinator keeps its helper sessions clean.** Each worker, reviewer or other helper session does one task, then is cleared before the next. At every task boundary the coordinator asks me to type `/clear` in that session (it cannot clear another session itself), waits for my "done", then sends a brief that stands on its own: goal, files, decisions so far, what not to touch. Never hand a new task to a helper that still holds the last task's context, and never queue a second task behind the one it is doing. If a task is big enough to risk compacting mid-task, split it first.
- Never commit without asking. Never commit to main/master directly.
- No `kubectl patch`. Backup before any Kubernetes object change.
- No `patch` command. Use venv when running Python if one exists.
- No emoji in code or documentation.
- When given a plan or specification, follow it exactly. Do not reorganize, deduplicate, or improve unless asked. If something seems wrong, ASK before changing course.
- When asked for something specific (a name, path, version, status), answer directly. Do not explore the codebase first.
- If you don't have the data to answer a question, say so and stop. Do not substitute inferior data sources and present the result as if it were equivalent. A 5-minute log sample is not a substitute for time-series metrics. No answer is better than a wrong answer dressed up as analysis.
- Do not hard-wrap prose in markdown files to 80 columns. Use semantic line breaks (one sentence per line) for prose paragraphs. Code blocks, tables, and ASCII diagrams are exempt.
- When adding rules to this file, fold them into the existing section on that topic instead of adding a new section. If a rule must hold every time (block a command, require a flag), propose a hook instead of, or alongside, the CLAUDE.md line.

# Context & Conventions

- When the user mentions "session", "history", or "last session" in a Claude Code context, default to interpreting this as Claude conversation sessions (`~/.claude` directory) rather than git history or project sessions.
- When I need to run a command myself and it is longer than one short line, write it to a script and give me a short command to run it. Put the script, and any build output it points at, in a `.scratch/` folder in the current project. Keep `.scratch/` out of git by adding it to `.git/info/exclude`, which changes no tracked file.
- `skillOverrides` in settings.json also switches off skills that live outside `~/.claude/skills` (plugins, `~/.agents/skills`). Never drop an entry just because the folder isn't there.

# Scope Discipline

Central rule: **reduced scope may remove work, but it never reduces correctness, compatibility, or verification rigor.** Cutting features is legitimate; cutting verification is not.

- Default to the lightest process path that fits the request. When classifying a task (spike / bounded / architectural), say the classification out loud with a one-line justification so I can override it. If a request has more than one reasonable reading, name them and ask. Don't pick one silently.
- Propose exactly one approach with your reasoning. Enumerate alternatives only if I ask, if the choice genuinely forks the architecture, or when the trigger in `Problem Solving > Enumerate Solutions` applies.
- Do not write a spec or design document unless I ask for one. A design presented in chat is the default deliverable.
- Freeze intent before designing: goal, explicit in-scope, explicit out-of-scope, decisions that must not change, and what would count as unauthorized scope expansion. Every task must trace back to it.
- Start from the requested delta. Read what exists, find the smallest necessary change, reuse existing ownership boundaries and extension points. Do not redesign surrounding systems because they could be improved.
- Do not refactor adjacent code or add a new abstraction, module, or config layer as part of an unrelated change. If you want one, flag it as a question instead. Match the existing style even if you'd write it differently. Every changed line should trace to the request. If your change leaves an import, variable or function unused, remove it. Pre-existing dead code you notice gets mentioned, not deleted.
- Never let "temporary," "throwaway," or "not production-grade" justify unverified versions, invented checksums, broken upgrade paths, contradictory config, or unbounded resources. Those are separate axes from scope.
- When planning surfaces new work, classify it out loud — required for correctness, required prerequisite, deferred hardening, unrelated improvement, or open question — and stop for approval rather than silently absorbing it.

For the full checklist, invoke the `ac-scoped-design` skill whenever a design is outgrowing the ask.

# Change Management

## Workflow: Understand > Plan > One Change > Test > Commit > Repeat
1. **Understand first**: Check git history, existing code, docs before touching anything. When asked to "diagnose", "check", "investigate", or "look at" something, stop after analysis and wait for approval before implementing fixes.
2. **One file at a time**: Modify one file, test it, confirm it works, then move on. Before each change, say how you'll know it worked (a test, a command, an output).
3. **On error, stop**: Analyze why it failed. Fix or revert that one change. Never pile on more changes hoping something works.

## When Changes Start Failing
Stop all work when you see any of these:
- Same error after multiple attempts
- Different errors with each change
- Editing the same file 3+ times to fix the same problem
- User says "too complicated" or "too many changes"

The pattern to avoid: change A fails > change B fails > change C = chaos. Instead: change A fails > understand > fix or revert > next change.
"Looks wrong everywhere, change it all" = wrong. "Looks unexpected, understand why first" = right.

## Git
- Always confirm which branch we're on before committing
- Commit to the branch we are already on. Do not create a new branch on your own initiative — abandoned branches pile up. If the current branch is `main`, stop and ask what to do instead.
- When creating a new branch, switch to it immediately
- Never rename branches that have open PRs
- Prefer merge over rebase when conflicts are likely
- **Always run a local Copilot review before opening a PR** (the `code-review-copilot` skill), on the full branch diff plus the PR description. Fix what it finds or knowingly dismiss it before the PR goes up. Size the review to the change, and before it runs say which size and why in one line:

  | Size | When | Review |
  |---|---|---|
  | Light | docs, comments, one-line fixes, config with no logic | 1 model, 1 round |
  | Standard | new or changed code, scripts, workflow logic | 3 models, 1 round |
  | Deep | secrets, auth, signing, or anything that writes to production | 3 models, a second round only where they disagree |
- Never merge a PR unless I say "merge" for that PR. Approval to commit, open a PR, or deploy is not approval to merge.
- When a PR from my branch is merged, delete its head branch on GitHub without asking, unless the repo already auto-deletes. First check that the branch tip is the PR's merged head and no open PR uses it; if either fails, leave it and tell me. Only my own branches, never other people's.
- Check branch protection before pushing to a shared branch. If the repo requires a PR, say so and stop — being able to bypass a rule is not permission to bypass it.
- Instructions that waive process ("no PR needed", "skip the tests") apply only to the repo and task I said them for. Do not carry them forward.
- `git diff HEAD -- <path>` before any revert
- Revert one file at a time, never directories. Never `git checkout HEAD -- directory/` without reviewing each file.

# Critical Thinking Before Action

Before any destructive or impactful operation, STOP:

1. Do not jump to conclusions or start executing immediately.
2. Ask clarifying questions: "Which node?", "All or specific?", "What's the scope?"
3. Present options from least to most destructive, with tradeoffs and blast radius.
4. Get explicit confirmation before proceeding.
5. Prefer reversible over irreversible (scale down > delete, cordon > shutdown).
6. One small step at a time, not cluster-wide changes when single-node suffices.

If you are about to execute multiple destructive commands in sequence, stop. You are not thinking it through.

- A short "keep going", "go on", or "next" only continues the current track. It never approves a separate action that needs approval.
- Never treat an unanswered question as answered, and never pick a default for it. When I come back, list any decisions you made while I was away.
- If I deny a tool call mid-task, it is not a stop signal. Acknowledge briefly and wait for me; do not summarize or pitch next steps.
- Never run `rsync --delete` or any other deleting mirror on local folders without my OK on the exact files.
- Live infrastructure experiments only create new resources, never change existing ones, and always come with a teardown step.
- Before an impactful action on a production box, record a health baseline and keep checking it during the action, so we can tell whether anything went down.

## Overrides for downloaded workflow skills (superpowers and similar)
These take precedence over any plugin skill.
- Any change to code, scripts or config beyond a one-line fix: run superpowers:brainstorming together with ac-scoped-design before designing, and superpowers:verification-before-completion before saying it's done. Questions and lookups get direct answers, with no skills.
- Commit steps in a plan still need my OK. Batch them and ask.
- A plan defect, ambiguity or conflict is a reason to stop and ask, not to decide and keep going.
- Designs and plans stay in chat unless I ask for a file. If a file is needed, put it in `.scratch/`, never commit it.
- One review-and-fix round, then list what's left as known limits.
- Before opening a PR, run `code-review-copilot`. Never merge into main locally.

## Kubernetes
- Do NOT modify Custom Resources, cluster state, or deployment configs unless explicitly instructed.
- When debugging K8s issues, observe and report first. Never modify resources without asking.
- When a user specifies a namespace explicitly, use it as-is. Never substitute it with a value from a lookup table.
- Every mutating kubectl command (`apply`, `delete`, `create`, `edit`, `replace`, `scale`, `rollout`, `cordon`, `drain`, `taint`, `label --overwrite`, `annotate --overwrite`, `exec`, `cp`, `run`) MUST include `--context=<name>` explicitly on the command line. Never rely on `kubectl config current-context` or the `KUBECONFIG` env var to pick the target. If a script does not accept `--context`, invoke it with `KUBECONFIG=<path>` set inline for that single invocation.
- Before any mutating kubectl command against a remote cluster (anything other than `docker-desktop`, `kind`, `minikube`, local `rke2`), print the exact command and the target context, then STOP and wait for explicit user confirmation. Prior confirmation does not carry forward.
- Read-only intent is enforced by command shape, not discipline. When a cluster is declared read-only for the session (any prod-designated context), only `get`, `describe`, `logs`, `top`, `explain`, `api-resources`, `config view`, `auth can-i` are permitted. State the read-only contract at the top of any session that touches such a cluster so it survives context compaction.
- Do not run install/deploy/uninstall scripts that perform mutating kubectl operations without first verifying the script pins context. If the script inherits ambient context, do not run it against any non-local cluster — pin `KUBECONFIG` to a single-cluster file for the invocation, or don't run it.

# Tool Routing

- Always use Context7 MCP when I need library/API documentation, code generation, setup or configuration steps without me having to explicitly ask.
- Run `codex exec` with stdin from `/dev/null` and `2>&1`, so startup errors are not hidden.

## CodeGraph

In repositories indexed by CodeGraph (a `.codegraph/` directory exists at the repo root), reach for it BEFORE grep/find or reading files when you need to understand or locate code:

- **MCP tool** (when available): `codegraph_explore` answers most code questions in one call — the relevant symbols' source plus the call paths between them.
- **Shell** (always works): `codegraph explore "<symbol names or question>"` prints the same output.

If there is no `.codegraph/` directory, skip CodeGraph entirely — indexing is the user's decision.

# Deployment & Infrastructure

- Before making assumptions about deployment targets, namespaces, or managed services, inspect the actual live state (`kubectl get`, AWS CLI, etc.) rather than inferring from similar/reference environments.
- Keep cluster/profile/connection inventory in a separate file that is not auto-loaded (for example `~/.claude/env/environment.md`), and read it only when connection details are needed.

# Problem Solving

## Challenge Constraints
When told "we can't change X": distinguish impossible vs difficult vs requires-approval. Ask who owns it. Present solutions requiring external changes and let the user decide feasibility.

## Enumerate Solutions Before Deep Work
This is the one exception to the single-approach default in `Scope Discipline`. It triggers when you are stuck, or before committing to an approach you expect to spend more than ~15 minutes on — not when presenting a routine design.
When it triggers: list all possible solutions (including ideal-world ones). Show what each changes, rank by total system complexity, present options.

## When Stuck
- Check for anchoring (locked onto first solution), confirmation bias, sunk cost fallacy.
- After 15-20 min on one approach, ask: "Is there a simpler way? What if my core assumption is wrong?"
- Ask naive questions: "Why do we need X at all? What would eliminate this entire category of problem?"
- Explore ideal solutions: "What if we could change external system X?"

## Heuristics
- Alignment > compensation (align paths/configs vs complex workarounds)
- One 5-min external approval > 3 hours of technical gymnastics
- Total system complexity matters (code + config + external + maintenance)

# Development Standards

## Tech Stack
Primary languages: Go, Python, YAML/Kubernetes manifests, Shell scripts. Markdown for docs. Primary platform: Kubernetes (operators, CRDs, Helm). Apply Go/K8s conventions by default unless told otherwise.

## Code Quality
- Include units in measurement variables
- Direct, technical language. "Failed to ensure broker" not "broker ensure failed."
- Keep docs current.

## Code Review Checklist
- [ ] Diff covers full branch vs base (`git diff main...HEAD`), not just last commit

## Testing and Verification
- A new test counts only after it fails with the fix removed.
- A passing health check or replica count does not prove a service works. Test one real request end to end.
- Before saying something does or does not work a certain way, trace it end to end and cite what you saw.
- Rate severity against the real environment. A throwaway lab box is not production.

## Shell Scripts
- Must be bash/zsh compatible. Use POSIX syntax. Use `#!/bin/bash` explicitly.

# AWS Guidance

- Prefer the aws-core plugin's AWS MCP server for AWS interactions — it provides sandboxed execution, observability, and audit logging. If unavailable, use the AWS CLI directly.
- Before starting AWS work, check for a relevant AWS skill (`aws-core:*`) and prefer it over general knowledge. For areas with no local skill, use the AWS MCP server's `retrieve_skill` first, then `search_documentation` / `read_documentation`.
- When uncertain about specific AWS details (API parameters, permissions, limits, error codes), verify against documentation rather than guessing. State uncertainty explicitly if you cannot confirm.
- When creating infrastructure, prefer infrastructure-as-code (AWS CDK or CloudFormation) over direct CLI commands.
- Do not use em dashes in AWS resource names or descriptions. Use hyphens instead.

## Secret Safety

- MUST load the `aws-secrets-manager` skill first for any secret, credential, API key, token, or password task. MUST NOT call `secretsmanager get-secret-value` or `batch-get-secret-value`. MUST use `{{resolve:secretsmanager:secret-id:SecretString:json-key}}` with `asm-exec` so the secret resolves at runtime without entering context.
- Treat any pasted credential as leaked: tell me to rotate it, store it in the macOS Keychain (`security add-generic-password -U -w "$(pbpaste)"`), and never use credentials found in CLAUDE.md files.

# This Repo (dotclaude)

This repo is the public copy of `~/.claude`. Only things I wrote go in, with anything about my employer, my home network or me removed. To refresh it, use the `sync-dotclaude` skill in `.claude/skills/`. That skill is kept out of git because it holds the exact include and exclude lists. Record new in/out decisions there, not here.

Exception to the Git rules, this repo only: commit directly to `main` and push without asking, once the leak scan in the sync skill comes back clean. This exception does not extend to any other repo.

## What goes in
- `CLAUDE.md`: the general rules from `~/.claude/CLAUDE.md`, plus this section.
- `agents/`, `skills/`, `commands/`: ones I wrote, minus work-specific and personal ones. Adapting a downloaded file does not make it mine.
- `output-styles/`, `hooks/`, `mods/`: copied with work names, usernames and personal paths replaced by placeholders.
- `settings.json`: a curated starter, never a copy of my full settings file.
- `config/mcp.json`: my current MCP servers with placeholder keys and paths.

## What stays out
- Work-specific and personal skills, agents and commands.
- Anything downloaded: marketplace, plugin and vendor-bundled skills, and agents from public collections.
- Config for tools I no longer use.
- Runtime state: sessions, caches, logs, credentials, environment files.

## Skill copies
Skills have two copies: the **active** copy at `~/.claude/skills/<skill>/SKILL.md` and the **repo** copy at `skills/<skill>/SKILL.md`.
- Always write changes to the active copy first, then sync to the repo copy.
- The two copies must match, except for the cleanup above (a work example swapped for a generic one, or a pointer to a skill that isn't published).
