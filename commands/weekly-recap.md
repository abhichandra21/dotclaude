---
description: Generate a weekly accomplishment recap from Claude Code session logs (feeds quarterly/yearly reviews)
argument-hint: "[start-date] [end-date]   # ISO YYYY-MM-DD; default = current week (Mon–Sun)"
---

# Weekly Recap Generator

You are generating a weekly accomplishment recap. This recap feeds quarterly and yearly self-reviews, so the framing is **what did I accomplish**, not what activity occurred.

Arguments: `$ARGUMENTS`

## Argument handling

- **No args** → current week, Mon 00:00 → Sun 23:59:59 local time.
- **One ISO date** → the Mon–Sun week containing that date.
- **Two ISO dates** → custom range, inclusive on both ends, interpreted as local-day boundaries.

Local week boundaries (America/Chicago) define the *window the user thinks in*. But session `timestamp` fields are UTC (`...Z`). So:

1. Compute window bounds as local datetimes.
2. Convert to UTC ISO 8601 with `date -j -f "%Y-%m-%d %H:%M:%S %z" "..." -u +"%Y-%m-%dT%H:%M:%SZ"` (macOS).
3. Use the UTC `Z`-suffixed strings as lexicographic comparison values for `jq` filtering.

Never compare UTC `Z` timestamps against offset-bearing strings — lexicographic comparison silently mis-filters.

State the resolved window in one sentence before doing anything else.

## Pipeline

### Stage 1 — Index pass

Scan **only top-level session files**: `find ~/.claude/projects -maxdepth 2 -name '*.jsonl' -type f`. Exclude `*/subagents/*.jsonl` and any deeper paths — those are tactical scratchpads.

For each file, count entries whose `.timestamp` falls in `[start_utc, end_utc)`. Drop files with zero in-range entries. Use a single bash loop with `jq` — do NOT load files into your own context.

Output: a manifest of `{project_dir, session_file, in_range_msg_count, first_in_range_ts, last_in_range_ts}`, grouped by project_dir.

**Counting rules used later:**
- **Sessions** = count of session files with ≥1 in-range message.
- **Working days** = count of unique `YYYY-MM-DD` dates (local time) with ≥1 in-range message.

**If the window has zero in-range messages across all projects**, write a one-line digest saying so and stop. Do not fabricate.

### Stage 2 — Personal-project filter

Folder names are lossy (`my-app-operator` and `my/app/operator` collapse to the same folder). Read the cwd from the JSONL:

```bash
jq -r 'select(.cwd) | .cwd' "<session_file>" | head -1
```

If a project has multiple session files, prefer a cwd that exists on disk.

**Skip the project** if any of these hold:

- cwd is outside `~/Data/Codebase` (catches `~/Data/personal-finance`, `~/Library/Application Support/...`, etc.).
- cwd matches an entry in the personal-project denylist below.

Use the path denylist, not git remotes: many personal projects have no remote.

**Personal-project denylist** (paths relative to `~/Data/Codebase` unless noted):

```
home-automation
recipe-site
scratchPad/side-project
~/Data/personal-finance
```

Match by cwd prefix (e.g. `~/Data/Codebase/recipe-site` and `~/Data/Codebase/recipe-site/src` both match the `recipe-site` entry). Update this list directly in this file when new personal projects show up — don't try to re-derive it from git remotes.

Include everything else. Do not mention filtered projects anywhere in the digest — no "Filtered out" line, no reasons, no names. They're simply absent.

### Stage 3 — Per-project extraction + anchor capture

For each surviving project, slice in-range entries to `/tmp/weekly-recap-<week>-<project>.txt` using `jq`. Handle each block type:

- **`type == "user"`**: emit `[USER] <text>` from `.message.content` (string) or `.message.content[] | select(.type=="text").text` (array). Skip user blocks that are tool results.
- **`type == "assistant"`**: from `.message.content[]`:
  - `{type: "text"}` → `[ASSIST] <text>`.
  - `{type: "thinking"}` → drop entirely.
  - `{type: "tool_use"}` → `[tool] <name>: <≤120-char hint from input>`. Never emit the full `.input`.
- **`type == "summary"` or `isCompactSummary: true`** → `[SUMMARY] <text>`. Keep these — they're dense signal.
- **Skip entirely**: `isSidechain == true`, `type == "system"`, attachment entries, `tool_result` user blocks.

Token budget: ≤30k per project. If larger, sample by anchors below — never `head -N`/`tail -N` of the whole project (biases toward early debugging chatter).

**Anchor A — Stated goal.** Grep `[USER]` lines for purpose-stating phrases:

```
"we are going to" | "the goal is" | "we need to" | "POC for" | "prove or disprove"
| "the idea is" | "I want to" | "let's build" | "this is to" | "the purpose"
| "trying to" | "objective" | "we'll build" | "we're building"
```

Pull the strongest 1–2 lines verbatim. Fallback chain when nothing matches (common for sessions that start with a slash command):

1. Check the first 5 user messages for `<command-message>X</command-message>` or `Base directory for this skill: ...X...` — the invoked command/skill name is the goal (`ac-release-manager` → "cut a release").
2. Use the first substantive user message, skipping system-reminder, tool-result, and slash-command-wrapper noise.
3. Infer from the cluster of nouns in the first 5–10 user messages.

**Anchor B — Terminal state.** Read the **last 200–300 lines** of the chronologically-last session. Grep assistant text for: `Ready`, `complete(d)?`, `verified`, `merged`, `shipped`, `succeeded`, `passed`, `working`, `up`, `confirmed`, `PR #`, `tag `, `green`, `healthy`, `deploy.*successful`. Terminal state is usually the headline outcome and often shows up in 1–3 terse lines easy to miss against earlier debugging volume.

**Topic-drift sniff** — long sessions can pivot to unrelated topics near the end (release work that drifts into bio drafting). Count assistant lines mentioning project-relevant tokens (PRs, cluster names, error types) vs. unrelated tokens. Dominant theme wins. If drift dominates, extend the window backward until you find the project's actual terminal state.

If Anchor B contradicts Anchor A (goal "build edge cluster," terminal state "OS installed"), you under-sampled. Re-read the last session's tail in full before accepting the contradiction.

Keep Anchor A and Anchor B verbatim at the top of your working notes for Stage 4.

### Stage 4 — Per-project narrative

Produce an accomplishment-framed summary. NOT a chronological log.

**Framing rules — apply rigorously:**

- **Every bullet is an outcome statement.** What is true now that wasn't at the start of the window? Activity verbs (`read`, `discussed`, `edited`, `looked at`) are not outcomes.
- **The headline answers Anchor A at the level of Anchor B.** If Anchor A says "build/prove/migrate X" and your draft headline says "installed/configured/set up Y," your headline is one level too shallow. Reframe with X as the subject and Y as the means.
- **Bug-tracker sniff test.** Would this read as a Jira title or as an accomplishment in a self-review? Reject the Jira shape:
  - Bad: `mod-server bare-metal bring-up via iLO` — names the activity
  - Good: `Stood up new edge cluster POC on RKE2; first end-to-end request verified` — names what now exists
- **Verbose-prelude trap.** Volume of setup/debugging chatter must not pull the headline toward setup work when the real outcome is what the setup enabled. Late, terse confirmations usually carry the accomplishment.
- **Preserve concrete nouns.** Cluster names, CR names, service names, error types, PR/tag numbers. Quarterly aggregation needs these to detect patterns.
- **Status tags** (one per bullet): `[shipped]`, `[WIP]`, `[investigation]`, `[blocked]`, `[decided]`, `[documented]`.
- **WIP requires tangible progress** (a draft, a diagnosis, a partial implementation). "Started thinking about X" doesn't qualify.
- **A failed attempt with no learning** = drop. A failed attempt that produced "this approach won't work because Y" = keep as `[decided]`.
- **Light weeks produce light recaps.** Don't pad. Don't promote routine maintenance.
- **Don't invent.** If the transcript shows the user asked about X but no resolution emerged, don't claim X was done.

**Bullet budget per project:** one bullet per real outcome. If you have more, the surplus belongs in Open Threads or means you're describing activity instead of outcomes.

**Per-project format:**

```markdown
### {project name} — {one-line context: what this project is}

**Sessions:** N across D days   *(omit if 1 session and 1 day)*

- [shipped] {outcome with concrete nouns}
- [investigation] {outcome with concrete nouns}
- [WIP] {outcome with concrete nouns}
```

### Stage 5 — Cross-project synthesis

After per-project recaps, identify:

- **Focus areas** — multi-project threads (Kafka reliability, edge cluster ops, local LLM exploration). Not per-project topics.
- **Skills exercised** — incident response, root-cause analysis, architecture decisions, runbook authoring, performance benchmarking.
- **Recurring patterns** worth flagging for quarterly aggregation (e.g., "third week debugging the same dispatcher failure mode").
- **Open threads** with real momentum — investigations not concluded, designs in flight, decisions deferred. Skip stale leftovers and one-off questions.

### Stage 6 — Highlights

Write highlight bullets at the top of the file: only what the user would actually mention in a quarterly self-review.

Bias toward:
- Cross-cutting impact ("owned X for the week")
- Concrete shipped artifacts
- Significant diagnoses or decisions
- Multi-week initiative milestones

Three honest bullets beat seven padded ones. Light weeks get fewer highlights.

## Output

Write to `~/Data/Codebase/weekly-recap/YYYY-Www.md` (ISO week format like `2026-W19`). For custom ranges, use `YYYY-MM-DD_to_YYYY-MM-DD.md`.

**If the file exists**, append a timestamped `## Regenerated YYYY-MM-DD HH:MM` section rather than overwriting — preserves prior takes.

**File structure:**

```markdown
# Week of {start} to {end} (Mon–Sun)

**Active projects:** N (work) | **Sessions:** M | **Working days:** D / 7

## Highlights

- ...

## Accomplishments by project

### {project} — {context}
...

## Themes

**Focus areas:** ...
**Skills exercised:** ...
**Recurring patterns:** ...

## Open threads

- ...

---
*Generated {ISO timestamp}. Window: {start_ts} → {end_ts}. Source: ~/.claude/projects/.*
```

After writing, print to chat: the digest file path and the Highlights section verbatim. (Counts already live in the file header.)

Do not commit, push, or modify any file other than the digest.
