---
name: code-review-copilot
description: >
  Multi-model code review board powered by GitHub Copilot CLI. Reviews PRs,
  branches, commits, or uncommitted changes by sending review targets to
  multiple AI models (GPT, Claude, Gemini) via Copilot CLI. Models fetch
  diffs and browse isolated repo snapshots, then Claude synthesizes
  findings through optional self-reflection, rebuttal, and consensus
  rounds. Uses Copilot
  subscription tokens instead of separate API keys.
  Trigger phrases include "code review copilot", "copilot code review",
  "review this PR", "review my changes", "review this branch",
  "copilot debate code", or any request for Copilot-powered code review
  or code-focused design debate.
---

# Code Review Board (Copilot Multi-Model)

Multi-round code review process using GitHub Copilot CLI with different models as independent reviewers and Claude as the synthesizer and moderator. Each model acts as a separate reviewer on the panel. Round 1 always runs. Later rounds are optional and should be used only when they add signal.

Unlike the document review skill, models here receive a **review target** (PR number, branch, commit, or "uncommitted") and use their own tools to fetch diffs, browse files, and investigate the codebase. The orchestrator, not the model, is responsible for materializing the correct git state before each review.

## Why Copilot

- Single CLI, single subscription -- no separate API keys for OpenAI, Google, Anthropic
- Access to 16+ models across GPT, Claude, and Gemini families
- Token cost covered by Copilot subscription
- Consistent CLI interface regardless of model

## Available Models (Weekly Cached Candidates)

Do NOT rely on `gh copilot -- --help` to list model IDs. In current Copilot CLI versions, help output often exposes `--model` but does not enumerate the actual accepted values.

Use a weekly-refreshed candidate cache stored next to this skill:

- `~/.claude/skills/code-review-copilot/model-candidates.json` -- candidate model IDs derived from GitHub's supported-models page
- `~/.claude/skills/code-review-copilot/model-success-cache.json` -- model IDs that have already succeeded in this environment
- `~/.claude/skills/code-review-copilot/model-refresh.log` -- optional short refresh log

**Authoritative source for candidate families:**
- `https://docs.github.com/en/copilot/reference/ai-models/supported-models`

This page is the Copilot-supported superset. It is not a guarantee that every listed model is available in the current account, plan, or org policy. Runtime validation is still required.

**Refresh policy:**
- Refresh `model-candidates.json` if it does not exist.
- Refresh it if `last_refreshed_at` is older than 7 days.
- If refresh fails, keep using the existing cache and emit one short warning.
- Do NOT scrape the page on every review.

**During refresh:**
- Read only models listed as supported in **Copilot CLI**.
- Normalize display names from the page into Copilot CLI model IDs.
- Rebuild provider family ladders in the candidate cache.
- Overwrite the cache atomically only after a successful parse.

**Categorize candidate models by provider:**
- `gpt-*` -- OpenAI
- `claude-*` -- Anthropic
- `gemini-*` -- Google
- `o*` (e.g. `o3`, `o4-mini`) -- OpenAI reasoning

**OpenAI ranking principle:**
- Prefer explicit frontier generations first by parsing the numeric generation from `gpt-*` model IDs (for example, higher `major.minor` beats lower `major.minor`).
- Within the same generation, prefer non-mini general-purpose frontier variants over older `codex`-branded or other specialized suffix variants unless benchmark evidence for this skill shows otherwise.
- Use suffix-based heuristics only as fallback when the generation is unclear or when no plain frontier variant exists.

**Candidate family ladders should follow these defaults:**
- OpenAI default / max depth -- latest non-mini `gpt-*`, then older non-mini `gpt-*`, then specialized `codex`, then `o*`, then mini
- Anthropic default -- latest `claude-sonnet-*`
- Anthropic max depth -- latest `claude-opus-*`
- Google default / max depth -- latest non-flash `gemini-* pro`, then older `pro`
- Quick mode -- `gpt-*-mini`, `claude-haiku-*`, `gemini-* flash`

**Selection order at runtime:**
1. Explicit user-provided model IDs
2. Recently successful model IDs from `model-success-cache.json`
3. Weekly-refreshed candidates from `model-candidates.json`
4. Minimal fallback probing within the chosen provider family

**Critical runtime rule:**
- Do NOT brute-force dozens of `--model` probes.
- Try only the top candidate per provider family.
- If that fails, try the next candidate in that same family.
- Stop on first success and record it in `model-success-cache.json`.

## Prerequisites

GitHub Copilot CLI must be installed:
```bash
gh copilot -- --version 2>/dev/null
```

If not available, report the error and stop.

## Model Selection

### Step 0: Discover Models and Choose the Panel

Use this order:

1. If the user explicitly provided exact model IDs, use them and skip cache refresh and probing.
2. Otherwise, check `model-candidates.json` in the skill directory.
3. If the file is missing or older than 7 days, refresh it from the GitHub supported-models page.
4. Load `model-success-cache.json` if present.
5. Build provider-specific candidate lists by preferring recent local successes over refreshed candidates.
6. Probe only the top candidate needed for each provider slot. If it fails, fall back within that provider family.
7. Once a model succeeds in this workflow, reuse it for later rounds and update `model-success-cache.json`.

**Then ask** the user how they want to compose the review panel using `AskUserQuestion`. Show the actual model names in each preset using the resolved top candidates:

```
How should I compose the review panel?
1) Default panel (<best-gpt>, <best-sonnet>, <best-gemini>) -- one from each provider (Recommended)
2) Pick models -- I'll show you the full list of <N> available models
3) All providers, max depth -- <best-openai>, <best-opus>, <best-gemini>
4) Quick review -- <best-mini>, <best-haiku> (fast, two models)
```

If the user chooses "Pick models", present the resolved candidate list from the weekly cache and let them select 2-4 models using a multi-select `AskUserQuestion`.

**If no candidate succeeds for a provider:**
- Omit that provider from the panel.
- Continue with the providers that did succeed.
- Note the omission in the user-facing panel summary.

Store the selected models for use in all rounds.

## Review Targets (4 Input Types)

This skill reviews code changes, not documents. Detect the review target from the invocation arguments:

### Detection Rules

1. **PR review** -- argument matches `#<number>` or contains `github.com/.*/pull/<number>`. Extract the PR number.
2. **Commit review** -- argument is a 7-40 character hex string (matches `^[0-9a-f]{7,40}$`). Verify with `git rev-parse --verify <arg>`.
3. **Uncommitted changes** -- argument is literally `uncommitted`.
4. **Branch review** -- anything else. Verify the branch exists with `git rev-parse --verify <arg>`.

**If ambiguous** (e.g., a branch name that looks like a hex string), ask the user via `AskUserQuestion`: "Is `abc1234` a commit SHA or a branch name?"

**If no argument provided**, ask the user what to review via `AskUserQuestion` with options: PR number, branch name, commit SHA, or uncommitted changes.

### Gathering Change Metadata

After detecting the target, gather metadata for the context preamble:

- **PR:** `gh pr view <number> --json title,body,additions,deletions,changedFiles,baseRefName,headRefName,headRefOid,files`
  - If the user supplies a draft PR description (the pre-PR review CLAUDE.md requires), use it as the Change Summary and add a constraint: "Check that the PR description matches what the diff actually does."
- **Branch:** first resolve the default branch (see "Resolved Baseline" below), then `git log --oneline <default_branch>..<branch>` for commit list and `git diff --stat <default_branch>...<branch>` for file stats
- **Commit:** `git log -1 --format='%s%n%n%b' <sha>` for message, `git diff --stat <sha>^..<sha>` for file stats
- **Uncommitted:** `git diff --stat` for staged+unstaged, `git status --short` for untracked files

Store: change summary, file count, additions/deletions, affected areas.

### Resolved Baseline

Do NOT hardcode `main` as the comparison base.

Resolve the default branch once at the start of the workflow:

```bash
DEFAULT_BRANCH="$(git symbolic-ref --short refs/remotes/origin/HEAD 2>/dev/null | sed 's#^origin/##')"
```

If that fails:
1. Use `main` if `git rev-parse --verify main` succeeds.
2. Else use `master` if `git rev-parse --verify master` succeeds.
3. Else ask the user which branch should be the review baseline.

Use the resolved default branch everywhere a branch baseline is required.

### File Filtering

Before sending diffs to reviewers, exclude files that produce noise rather than signal. Add this instruction to the review prompt so models skip them too.

**Always skip these patterns** (generated code, vendored deps, lockfiles):
- `vendor/`, `node_modules/`, `third_party/`
- `*.pb.go`, `*_pb2.py`, `*.pb.h`, `*.pb.cc` (protobuf generated)
- `*_generated.*`, `*_gen.go`, `*.gen.ts`
- `*.lock`, `package-lock.json`, `yarn.lock`, `go.sum`, `Cargo.lock`
- `*.min.js`, `*.min.css` (minified assets)
- `*.snap` (test snapshots)
- `swagger_*.go`, `*_swagger.json`, `openapi_*.yaml` (API spec generated)
- `mocks/*`, `*_mock.go`, `mock_*.py` (generated mocks)

The review prompts below already carry the full list. Count the changed files that match it, so the Scope section can report the skipped count.

**When gathering change metadata**, also count how many files are skipped so the user knows the effective review scope.

## Mode Detection

This skill supports two top-level modes and three review submodes.

### Top-Level Modes

- **Review mode** (default): runs one of the review submodes below.
- **Debate mode**: `/code-review-copilot debate <target> "question1" "question2"` -- focused design debate on specific code questions.

### Review Submodes

- **Default**: `/code-review-copilot <target>` or `/code-review-copilot default <target>` -- bug-focused merge-gate review.
- **Extended**: `/code-review-copilot extended <target>` -- broader maintainability, readability, testability, operability, and architecture review.
- **Dual**: `/code-review-copilot dual <target>` -- run the merge-gate review first, then a second extended-quality pass, then produce one combined report.

**Detection rule:**
- If the first argument is literally `debate`, enter debate mode and parse remaining arguments as `<target> "question1" "question2" ...`.
- Otherwise, enter review mode.
- Within review mode:
  - If the first argument is `default`, `extended`, or `dual`, store it as `REVIEW_SUBMODE` and treat the next argument as the review target.
  - Otherwise, set `REVIEW_SUBMODE=default` and treat the first argument as the review target.

**If invoked as just `/code-review-copilot debate` with no further arguments**, ask for the review target and debate questions via `AskUserQuestion`.

Everything below the mode split -- CLI invocation, model discovery, directory access, background tasks, context preamble, cleanup -- is shared between both modes.

## Review Focus (Optional)

The user can optionally specify a focus area after the target:
- `/code-review-copilot #42 "focus on the authentication changes"`
- `/code-review-copilot extended uncommitted "focus on error handling"`

If present, this gets added to the review prompt as a focus directive.

Default focus by review submode:
- `default` -- bug-focused merge-gate review
- `extended` -- broader quality review, still surfacing directly verified merge blockers
- `dual` -- merge-gate review plus a second extended-quality pass

## File Organization

All intermediate files go in a temp working directory at the project root. Final deliverables go in a `.code-reviews/` directory at the project root.

**Temp directory:** `$PROJECT_DIR/.code-review-copilot-<target>/`
  - `<target>` = `pr-42`, `branch-feature-x`, `commit-abc1234`, or `uncommitted`

Create this directory at the start of the workflow.

**Final deliverables** (in `$PROJECT_DIR/.code-reviews/`):
- `<target>-review.md` -- always produced (review mode, engineer-facing main review)
- `<target>-review-diagnostics.md` -- always produced (review mode, maintainer-facing diagnostics)
- `<target>-consensus.md` -- only if Round 3 runs (review mode)
- `<target>-decisions.md` -- only if Round 4 runs (review mode)
- `<target>-debate.md` -- always produced (debate mode)

**Temp files** (in the working directory, cleaned up at the end):
- `context-preamble.md` -- project context and change metadata for reviewers
- `review-merge-gate-<model>.json` -- merge-gate review from each model (`default` and `dual`)
- `review-extended-<model>.json` -- extended-quality review from each model (`extended` and `dual`)
- `self-reflection-merge-gate-<model>.json` -- self-reflection for merge-gate findings
- `self-reflection-extended-<model>.json` -- self-reflection for extended findings
- `rebuttal.md` -- Claude's rebuttal for challenged findings (review mode, Round 3)
- `rebuttal-<model>.md` -- each model's response to the rebuttal (review mode, Round 3)
- `worktrees/<model>/` -- isolated per-model git worktree for PR, branch, and commit review
- `debate-<model>-q<N>.md` -- raw argument from each model per question (debate mode)
- `counter-<model>-q<N>.md` -- counterargument responses from Round 2 (debate mode)

**Cleanup:** When the workflow completes, ask the user whether to keep or delete the temp working directory. Default: delete.

### Setup Commands

```bash
mkdir -p "$PROJECT_DIR/.code-review-copilot-<target>"
mkdir -p "$PROJECT_DIR/.code-review-copilot-<target>/worktrees"
mkdir -p "$PROJECT_DIR/.code-reviews"
```

## CLI Invocation Details

All reviews go through a single CLI: `gh copilot`.

**Important shell details:**
- Use `-p` for non-interactive prompt execution.
- Use `-s` (silent) to suppress stats and get clean output.
- Use `--model` to select the specific model for each reviewer.
- Use `--add-dir` to give the model access to the materialized review workspace.
- Use `--allow-all-tools` to let the model browse files, run git commands, etc. without prompting.
- Use `--no-custom-instructions` to prevent repo-local instructions from biasing the review.
- Run all models as background Bash tasks (`run_in_background: true`) concurrently.
- Wait for each task's completion notification, then read its output file. Do not poll.
- Capture output with `2>&1 | tee "$OUTPUT_FILE"` -- do NOT use `> file 2>/dev/null` as some models (notably gemini) produce empty files with shell redirect.

### Working Directory

Use the git repository root as `$PROJECT_DIR`. Determine it with:
```bash
git rev-parse --show-toplevel
```

If not in a git repo, report error and stop (code review requires git).

### Materialized Review Workspaces (Critical)

The orchestrator MUST materialize the exact code state to review before invoking any model.
Do not rely on the model to switch branches or check out commits inside the shared repository.

Create one isolated workspace per model for PR, branch, and commit reviews:

- **PR:** fetch the PR head SHA, then create a detached worktree per model at that exact SHA.
- **Branch:** resolve the branch tip SHA, then create a detached worktree per model at that exact SHA. Do not check out the named branch in multiple worktrees.
- **Commit:** create a detached worktree per model at that exact SHA.
- **Uncommitted:** do not use worktrees. Review against the current working tree in `$PROJECT_DIR`, but explicitly forbid file edits, checkout, reset, stash, or any other git mutations.

Recommended commands:

```bash
TARGET_SHA="$(git rev-parse "$REF")"
git worktree add --detach "$WORKTREE" "$TARGET_SHA"
```

When the review ends, remove worktrees during cleanup:

```bash
git worktree remove --force "$WORKTREE"
```

### Directory Access (Critical)

External models need three things to browse the codebase:

1. **CWD set to the materialized workspace** -- `cd "$REVIEW_ROOT"` before invoking `gh copilot`.
2. **`--add-dir` for explicit path whitelisting** -- still pass `--add-dir "$REVIEW_ROOT"` as a safety net.
3. **Workspace path in the prompt** -- explicitly tell the model where the reviewable code lives.

### Code State Constraint (Critical)

The model must treat the provided workspace as authoritative.
Do not ask the model to run `git checkout`, `git switch`, `git reset`, `git stash`, or any other state-changing git command.

Build a git constraint instruction based on review type:

- **PR / Branch / Commit:** `IMPORTANT: The orchestrator already materialized the exact code state to review in this workspace. Do NOT switch branches or check out another ref. All file reads and git commands must stay inside this workspace.`
- **Uncommitted:** `IMPORTANT: You are reviewing the user's live working tree. Do NOT edit files, check out refs, reset, stash, or otherwise mutate git state. Read only.`

Include this instruction in ALL prompts sent to external models (review, self-reflection, rebuttal, debate, counterargument).

### Invocation Pattern (Code Review)

Unlike document review, no file content is piped into the prompt. Models fetch their own diffs.

For each model on the panel:
```bash
cd "$REVIEW_ROOT" && gh copilot -- -p "${PROMPT}" --model "$MODEL" --add-dir "$REVIEW_ROOT" --allow-all-tools --no-custom-instructions -s 2>&1 | tee "$OUTPUT_FILE"
```

The `$PROMPT` includes the context preamble and review instructions. Models use git commands and file browsing to investigate the changes.

### Display Names

In all output files, use the model ID as the reviewer name (e.g., "gpt-5.2", "claude-sonnet-4.5"). This is clearer than inventing aliases when all reviews come from the same CLI.

---

## Round 1: Initial Review + Synthesis

This round always runs.

### Step 1: Parse the Review Target

Parse the invocation arguments to detect the review target type (PR, branch, commit, or uncommitted) using the detection rules above. If no argument or ambiguous, ask via `AskUserQuestion`.

Also extract the optional focus area if provided (quoted string after the target).

### Step 2: Validate and Setup

1. Verify this is a git repository: `git rev-parse --show-toplevel`. If not, stop.
2. Verify the review target exists:
   - PR: `gh pr view <number> --json number` must succeed
   - Branch: `git rev-parse --verify <branch>` must succeed
   - Commit: `git rev-parse --verify <sha>` must succeed
   - Uncommitted: `git status --short` must show changes (if clean working tree, report "nothing to review" and stop)
3. Verify Copilot CLI: `gh copilot -- --version 2>/dev/null`. If not available, stop.
4. Run model selection (Step 0 above) if not already done.
5. Resolve the default branch using the "Resolved Baseline" rules above.
6. Gather change metadata (see "Gathering Change Metadata" section above).
7. Create the temp working directory and `.code-reviews/` directory.
8. Materialize one review workspace per model:
   - **PR:** fetch the PR head SHA and create a detached worktree at that SHA for each model.
   - **Branch:** compute `MERGE_BASE="$(git merge-base "$DEFAULT_BRANCH" "$BRANCH")"` and `BRANCH_SHA="$(git rev-parse "$BRANCH")"`, then create a detached worktree per model at `BRANCH_SHA`.
   - **Commit:** create a detached worktree per model at the commit SHA.
   - **Uncommitted:** use `$PROJECT_DIR` directly for all models, but mark the review as read-only and forbid mutations.
9. Store `REVIEW_ROOT_<MODEL>` for each model.
10. Tell the user: "Review panel: <list of models>. Target: <description>." No confirmation needed.

### Step 2.5: Build Context Preamble

External models receive only the review prompt -- they have no knowledge of the project, repo, or constraints. Claude DOES have this context from the current session. Use it.

**Generate a context preamble** and write it to `<workdir>/context-preamble.md`.

Build the preamble by gathering what you know from the conversation and the filesystem. Run `ls` on the project root to discover structure. Check for README, go.mod, package.json, Makefile, Dockerfile, etc. to identify tech stack.

Use this template:

```markdown
## Context for Reviewers

> This context describes the project and the changes under review.
> Use it to calibrate your review.

**Project:** <what this project is>
**Tech Stack:** <languages, frameworks, key dependencies>
**Environment:** <where it runs>

**Change Summary:** <what this PR/branch/commit does, from PR description or commit message>
**Changed Files:** <count> files, <additions>+/<deletions>-
**Key Areas Affected:** <which packages/modules/components are touched>
**Resolved Baseline:** <default branch / merge base / commit parent / working tree>

**Known Constraints:**
- <constraints that affect the review>

**Reviewer Probe:** <omit this field unless the change summary describes a fix for prior review findings; if it does, write: "This is a fix commit. Verify the fix is correct AND that it does not introduce interaction bugs with pre-existing code in modified functions -- e.g., a new merge path that double-counts with an existing increment, a new data transfer that silently drops a category, or a new ID that collides under concurrent use.">

**Review Focus:** <if user specified a focus area, state it here; otherwise use the default for REVIEW_SUBMODE: "Bug-focused merge-gate review", "Extended quality review", or "Dual review: merge-gate then extended quality">

---
```

**Rules:**
- Keep it under 25 lines.
- Only include facts you're confident about.
- Omit sections you have no information for -- a shorter, accurate preamble beats a padded one.
- The constraints section is the most important -- it guides what reviewers focus on.
- Omit the `Reviewer Probe` field entirely unless the change is explicitly a fix for prior review findings.
- If the change involves cross-process or cross-boundary data transfer, add a constraint listing every data category the sender is expected to transfer (e.g., "Worker snapshots include: <counter groups>, <timing data>, <peak values>"). This gives reviewers a checklist to verify the receiver handles each one.

### Step 3: Collect Reviews

Round 1 collection depends on `REVIEW_SUBMODE`. Build the target instruction the same way in all submodes. Replace `$REVIEW_ROOT`, `$TARGET_INSTRUCTION`, and `$PREAMBLE_FILE` with actual values.

**Build the target instruction based on review type:**

- **PR:** `Review Pull Request #<number>. Run 'gh pr diff <number>' to see the full diff. Run 'gh pr view <number> --json title,body,baseRefName,headRefName' for PR metadata.`
- **Branch:** `Review branch '<branch>' relative to merge base '<merge_base>' with '<default_branch>'. Run 'git diff <merge_base>..HEAD' to see the full diff. Run 'git log --oneline <merge_base>..HEAD' for the commit history.`
- **Commit:** `Review commit <sha>. Run 'git show --stat --patch <sha>' to see the full diff and commit message. IMPORTANT: For each function modified by this commit, also read the full call site in the caller file -- not just the function itself. Check for interactions between your changes and pre-existing surrounding code (e.g., an existing increment that overlaps with a new merge path, a category your receiver skips that the sender includes).`
- **Uncommitted:** `Review all uncommitted changes in the working tree. Run 'git diff' for unstaged changes, 'git diff --cached' for staged changes, and 'git status --short' to see untracked files. Review ALL of these.`

Use this JSON schema for every review pass:

```
{
  "investigation_log": "free-form text: your investigation trace -- what you checked, what you found, what contradicted your initial read. Write this BEFORE writing findings. Do not summarize the code -- describe what you tested and what broke or held.",
  "findings": [
    {
      "review_track": "merge_gate | extended",
      "category": "correctness | reliability | security | performance | compatibility | maintainability | readability | testability | operability | architecture | other",
      "title": "short finding title",
      "severity": 7,
      "confidence_score": 0.9,
      "location": {
        "file": "path/from/repo/root",
        "start_line": 42,
        "end_line": 48
      },
      "trigger_scenario": "when/how this manifests",
      "why_it_matters": "impact in one short paragraph",
      "suggested_fix": "concrete fix direction",
      "evidence": "specific call path, wrapper asymmetry, or lifecycle trace"
    }
  ],
  "overall_correctness": "patch is correct | patch is incorrect",
  "overall_explanation": "1-3 short sentences"
}
```

**Critical instruction about investigation_log:** The investigation log is your scratchpad, not your conclusion. When you check something and it looks fine, try to disprove your "looks fine" conclusion before moving on. For each targeted check below, trace the FULL path end-to-end -- do not stop at the first level that looks correct. For example, if a merge function handles a field correctly, still trace that field forward to every output that consumes it.

**Focus directive** (inserted only if user specified a focus area):
```
FOCUS: The reviewer has asked you to pay special attention to: "<focus area>".
Prioritize this area but still note critical issues elsewhere.
```

#### Default Submode (`REVIEW_SUBMODE=default`)

Use this merge-gate prompt and save each output to `<workdir>/review-merge-gate-<model>.json`:

```
You are a principal engineer performing a merge-gate code review.

$(cat "$PREAMBLE_FILE")

$TARGET_INSTRUCTION

IMPORTANT: The review workspace is your current working directory ($REVIEW_ROOT).
You MUST use git commands and file browsing to investigate the changes.
Fetch the diff first. Read the diff carefully. Then browse the relevant files and nearby code before writing findings.

$GIT_CONSTRAINT_INSTRUCTION

$FOCUS_DIRECTIVE

Skip these files entirely -- do not review generated code, vendored dependencies, or lockfiles:
vendor/, node_modules/, third_party/, *.pb.go, *_pb2.py, *_generated.*, *_gen.go,
*.lock, package-lock.json, yarn.lock, go.sum, Cargo.lock, *.min.js, *.min.css,
*.snap, swagger_*.go, *_swagger.json, openapi_*.yaml, mocks/*, *_mock.go, mock_*.py

A finding is valid only if ALL of the following are true:
1. It materially affects correctness, reliability, security, performance, or compatibility.
2. It is discrete and actionable.
3. It was introduced by this change.
4. It is provable from the diff plus inspected code, not speculation.
5. It names the concrete trigger scenario or environment where it manifests.
6. It cites the exact location and, when relevant, the affected call path or lifecycle.
7. It is not just style, docs, naming, or generic cleanup.

Required targeted checks -- investigate each one end-to-end and record your trace in `investigation_log`. Do not conclude "looks fine" at the first level. Trace through to the final output or consumer.

- **Wrapper symmetry:** for each new or modified externally invoked function or method, inspect sibling call sites and compare retry, circuit-breaker, and error-handling wrappers.
- **Lifecycle alignment:** for any newly introduced timestamp, flag, counter, config field, or stateful object, trace initialization to first operational use AND to every downstream consumer. Check both directions: can something consume the state before it is ready, and does the state arrive correctly at every place that reads it?
- **Aggregation consistency:** for any new counter increment or merge path, trace forward to every output that aggregates it (JSON artifact, CSV row, log line, metric endpoint). List every key that feeds into each final total. If two different keys contribute the same underlying work to the same sum, file a finding. Do not stop at verifying keys are "distinct" -- check what those distinct keys actually count and whether they overlap in the final aggregation. When a merge path transfers an entire collector or snapshot, also trace backward: use grep/search to find ALL code that writes to that collector in the source context -- do not rely on browsing files from the diff. For example, grep the source tree for the collector's write method to find every caller, then check which ones run in the worker process with the worker's collector instance.
- **Payload completeness:** for any new cross-boundary data transfer, enumerate every category the sender includes (read the sender's serialization function, not just the receiver). Then verify the receiver handles each category. Check at EVERY level -- the result dict, AND each nested structure within it (e.g., a snapshot dict inside the result dict may have its own categories that are silently skipped).
- **Concurrent-use safety:** for any new filesystem path, directory, ID, lock name, or resource identifier derived from runtime state (timestamp, hostname, PID), verify what happens when two instances of this code run simultaneously and produce the same value. Second-resolution timestamps are a common collision source.

Do NOT flag the following:
- Missing docstrings, comments, or type annotations on unchanged code
- Import ordering or grouping style
- Variable naming preferences unless the change itself becomes ambiguous
- Suggesting more specific exception types when current handling is already correct
- Logging preferences, whitespace, formatting, or line-length issues
- Test-only commentary unless the missing test hides a concrete regression path

For every finding, set:
- `review_track` = `merge_gate`
- `category` = one of `correctness`, `reliability`, `security`, `performance`, `compatibility`, or `other`

If you claim a change could break something elsewhere, you MUST identify the specific affected code path.
If you file a timing, state, or lifecycle bug, you MUST describe the concrete sequence that makes it fail.
If you cannot name the trigger scenario, affected path, or evidence, do not file the finding.

Severity scale:
- 9-10: data loss, security breach, or production outage
- 7-8: bug likely under normal usage
- 5-6: edge-case bug, lifecycle bug, or incorrect error handling
- 3-4: significant test gap, performance issue, or compatibility concern
- 1-2: low-value maintainability feedback

Confidence scale:
- 0.9-1.0: directly verified in code
- 0.7-0.8: strong evidence, minor runtime uncertainty
- 0.4-0.6: plausible but still assumption-sensitive
- 0.1-0.3: speculative

Output EXACTLY the JSON schema shown above and nothing else.

Be direct. No praise, no filler, no speculative “might be a problem” language.
```

#### Extended Submode (`REVIEW_SUBMODE=extended`)

Use this broader quality-review prompt and save each output to `<workdir>/review-extended-<model>.json`:

```
You are a principal engineer performing an extended code-quality review.

$(cat "$PREAMBLE_FILE")

$TARGET_INSTRUCTION

IMPORTANT: The review workspace is your current working directory ($REVIEW_ROOT).
You MUST use git commands and file browsing to investigate the changes.
Fetch the diff first. Read the diff carefully. Then browse the relevant files and nearby code before writing findings.

$GIT_CONSTRAINT_INSTRUCTION

$FOCUS_DIRECTIVE

Skip these files entirely -- do not review generated code, vendored dependencies, or lockfiles:
vendor/, node_modules/, third_party/, *.pb.go, *_pb2.py, *_generated.*, *_gen.go,
*.lock, package-lock.json, yarn.lock, go.sum, Cargo.lock, *.min.js, *.min.css,
*.snap, swagger_*.go, *_swagger.json, openapi_*.yaml, mocks/*, *_mock.go, mock_*.py

Your primary goal is to surface introduced maintainability, readability, testability, operability, and architecture issues that are concrete and worth acting on.
You may still file directly verified merge-blocking bugs when they are obvious from the code.

A finding is valid only if ALL of the following are true:
1. It was introduced by this change.
2. It is discrete and actionable.
3. It is provable from the diff plus inspected code.
4. It materially increases maintenance cost, ambiguity, operational risk, future defect probability, or directly creates a merge-blocking bug.
5. It cites the exact location and the concrete downstream cost, operator impact, or trigger scenario.
6. It is not just style, formatting, or personal preference.

Do NOT flag:
- Whitespace, formatting, or import-order preferences
- Naming preferences unless the change becomes materially ambiguous
- Pure comment/docstring requests without a real comprehension or operator cost
- Abstract architecture opinions with no code-level consequence

For every finding, set:
- `review_track` = `merge_gate` for directly verified correctness/reliability/security/performance/compatibility bugs
- `review_track` = `extended` for maintainability, readability, testability, operability, architecture, or other non-merge-gate concerns
- `category` accordingly

If you file an extended finding, you MUST explain why it will cost engineers or operators time later.
If you cannot explain the cost, ambiguity, or downstream risk, do not file it.

Severity scale:
- 9-10: production outage, security issue, or data-loss bug
- 7-8: merge-blocking bug or severe operational/design risk
- 5-6: meaningful maintainability, readability, testability, operability, or architecture issue
- 3-4: secondary but still actionable quality issue
- 1-2: low-value feedback that should usually be omitted unless it is unusually concrete

Confidence scale:
- 0.9-1.0: directly verified in code
- 0.7-0.8: strong evidence, minor runtime uncertainty
- 0.4-0.6: plausible but still assumption-sensitive
- 0.1-0.3: speculative

Output EXACTLY the JSON schema shown above and nothing else.

Be direct. No praise, no filler.
```

#### Dual Submode (`REVIEW_SUBMODE=dual`)

Run two passes:
1. Run the **Default Submode** merge-gate prompt first and save to `<workdir>/review-merge-gate-<model>.json`.
2. Run this extended-only second pass and save to `<workdir>/review-extended-<model>.json`:

```
You are performing the second pass of a dual-track code review.
The merge-gate pass already looked for correctness, reliability, security, performance, and compatibility bugs.
This pass is only for extended-quality findings.

$(cat "$PREAMBLE_FILE")

$TARGET_INSTRUCTION

IMPORTANT: The review workspace is your current working directory ($REVIEW_ROOT).
Use git commands and file browsing to investigate the changes.

$GIT_CONSTRAINT_INSTRUCTION

$FOCUS_DIRECTIVE

Only file `review_track = "extended"` findings.
Do not repeat merge-gate bugs unless they are necessary to explain an extended concern.
Focus on maintainability, readability, testability, operability, and architecture issues introduced by the change.
Use the same validity rules as Extended Submode.
Output EXACTLY the JSON schema shown above and nothing else.
```

Run all models concurrently as background tasks for each active pass.
Save merge-gate results to `<workdir>/review-merge-gate-<model>.json` and extended results to `<workdir>/review-extended-<model>.json`.

**Capture timing:** Record `date +%s` before launching each model's background task. When its completion notification arrives, record the end time. Compute wall-clock seconds per model per pass. Store in variables for the Reviewer Stats table during synthesis.

If a model fails, log the error and proceed with the others.

### Step 4: Synthesize

Read the active review JSON files:
- `default` -- read `review-merge-gate-<model>.json`
- `extended` -- read `review-extended-<model>.json`
- `dual` -- read both sets

Start with each model's `investigation_log` -- these contain the traces of what each model checked and what it concluded. Look for places where a model wrote "looks fine" or "intentional" without tracing to the final output. If a model's investigation stopped short, note it in the diagnostics file.

Deduplicate findings that reference the same code location and same underlying concern. Note which models flagged each finding and how many agree.

With a single model, all findings are single-source. With 2+ models, note agreement counts -- findings flagged by multiple models are stronger.

**Cross-model verification for high-severity single-model findings:**

When a finding has severity 7+ and was flagged by only one model, do NOT trust it automatically -- regardless of reported confidence. The originating model may have misread the code. Instead of relying on the synthesizer to verify (the synthesizer is another LLM with the same blind spots), route it to a second model for targeted confirmation:

1. Pick any other model from the panel that did NOT flag the finding.
2. Send it a focused probe using the same CLI pattern and the same worktree. Use this prompt:

```
Another reviewer made the following claim about this code change:

Title: "<finding title>"
Location: <file>:<start_line>-<end_line>
Claim: "<why_it_matters>"
Evidence cited: "<evidence>"

The review workspace is your current working directory ($REVIEW_ROOT).
$GIT_CONSTRAINT_INSTRUCTION

Browse the cited location and surrounding code. Then answer:
1. Is the claim factually correct? (Does the code actually do what the reviewer says it does?)
2. Is the trigger scenario real? (Can the described failure actually happen?)
3. If incorrect, what does the code actually do?

Be specific. Cite line numbers. Do not speculate.
```

3. Based on the second model's response:
   - **Confirmed:** place in Must Fix with cross-model verification noted.
   - **Denied with evidence:** move to False Positives in the diagnostics file. Do not include in the main review.
   - **Ambiguous / partially confirmed:** place in Needs Investigation.

This is a quorum check, not a synthesizer judgment call. Run these probes as background tasks in parallel if there are multiple findings to verify.

When `REVIEW_SUBMODE=dual`, deduplicate across tracks too. If the same issue appears in both tracks, keep it in the merge-gate section and remove it from the extended section unless the extended framing adds distinct value.

Keep the main report user-friendly:
- Lead with merge recommendation, effective scope, and action-oriented findings.
- Keep the top-level sections concise; move reviewer-specific raw detail to the diagnostics sidecar.
- Prefer short issue titles and concrete trigger scenarios over long narrative prose.

For every review run, write two files:
- Main review: `<target>-review.md`
- Diagnostics sidecar: `<target>-review-diagnostics.md`

Use the main review for the patch author and reviewers:
- No reviewer stats table
- No signal-rate or wall-clock discussion
- No per-model dump in the main body
- No action-items section that duplicates the findings

Use the diagnostics sidecar for the review-system maintainer:
- Reviewer stats and timings
- Per-model findings
- Integration observations
- False positives and dropped findings
- Synthesis notes and any filtering decisions

#### Default Report (`REVIEW_SUBMODE=default`)

Write `<target>-review.md` (in `$PROJECT_DIR/.code-reviews/`):

```markdown
# Code Review: <target description>

Verdict: <Safe to merge / Needs fixes / Do not merge yet>

<2-4 sentence summary of the review outcome and the main risk areas.>

## Must Fix
Bugs or regressions that should block merge. Omit this section if empty.

#### 1. <Issue title>
**Location:** `path/to/file.go:42-55`
**Severity / Confidence:** High / 0.95
**Flagged by:** <model-a>, <model-b>
**Trigger scenario:** <when/how it manifests>
**Why it matters:** <what breaks>
**Evidence:** <call path, wrapper asymmetry, or lifecycle trace>
**Recommended fix:** <specific code-level suggestion>

## Should Fix
Valid findings that are important but not immediate merge blockers. Omit this section if empty.

#### 2. <Issue title>
**Location:** `path/to/file.go:88-95`
**Severity / Confidence:** Medium / 0.80
**Flagged by:** <model-b>
**Trigger scenario:** <when/how it manifests>
**Why it matters:** <what breaks or why this will cost engineers/operators time>
**Evidence:** <call path, wrapper asymmetry, lifecycle trace, or concrete downstream cost>
**Recommended fix:** <specific code-level suggestion>

## Needs Investigation
Potentially real issues with meaningful downside that need one more code check or runtime check before dismissal. Omit this section if empty.

#### N. <Issue title>
**Location:** `path/to/file.go:123-130`
**Severity / Confidence:** Medium / 0.55
**Flagged by:** <model-c>
**Why it is suspicious:** <plain-English concern>
**Why it is not final yet:** <what evidence is still missing>
**What would confirm it:** <specific code check, test, or runtime verification>

## Scope
- Target: <PR #42 / branch feature-x / commit abc1234 / uncommitted changes>
- Reviewed files: <n>
- Skipped generated/vendored/lockfiles: <n>
- Diagnostics: `<target>-review-diagnostics.md`
```

Write `<target>-review-diagnostics.md` alongside it:

```markdown
# Review Diagnostics: <target description>

- Review Panel: <list of model IDs>
- Synthesized by: Claude
- Mode: default
- Target: <PR #42 / branch feature-x / commit abc1234 / uncommitted changes>

## Reviewer Stats

| Model | Wall Clock | Findings | Avg Severity | Skipped (noise) | Signal Rate |
|-------|-----------|----------|-------------|-----------------|-------------|
| <model-a> | 45s | 12 | 5.8 | 3 | 75% |
| <model-b> | 62s | 8 | 6.2 | 1 | 88% |

## False Positives (Already Addressed)
| # | Flagged Issue | Model | Why It's Fine |
|---|---------------|-------|---------------|

## Synthesis Notes
- <dedup or filtering decision>

## Investigation Logs
- <model-a> -- <summary of what it checked and where it stopped>
- <model-b> -- <summary of what it checked and where it stopped>

## Per-Model Findings
- <model-a> -- <count> findings
- <model-b> -- <count> findings
```

Use these synthesis rules:
- Parse severity and confidence directly from the JSON findings.
- If multiple models flag the same finding, use the highest severity and highest confidence.
- Drop findings with severity 1-2 from the main report. Count them in "Skipped (noise)" in the diagnostics file.
- Do NOT automatically drop low-confidence single-model findings if severity is 5+ or if the downside is material. Move them to `Needs Investigation` unless you can disprove them by reading the code.
- Multi-model agreement raises confidence. For sev 7+ single-model findings, use the cross-model verification procedure described above before placing in Must Fix.
- Sort `Must Fix`, `Should Fix`, and `Needs Investigation` by severity descending, then by confidence descending.

#### Extended Report (`REVIEW_SUBMODE=extended`)

Write `<target>-review.md` with these main sections:

```markdown
# Code Review: <target description>

Verdict: <Safe to merge / Needs fixes / Safe to merge with follow-ups>

<2-4 sentence summary of the review outcome and the main quality risks.>

## Merge Gate Issues
Only directly verified correctness, reliability, security, performance, or compatibility problems.

## Maintainability
Concrete structural issues that will raise future change cost.

## Readability & API Clarity
Ambiguity, confusing call shapes, or misleading interfaces introduced by the change.

## Test Coverage & Safeguards
Missing or weakened protections that hide a realistic regression path.

## Operational Concerns
Observability, logging, cleanup, configuration, rollout, or operator-facing quality issues.

## Architecture & Design
Introduced coupling, boundary confusion, or premature complexity with concrete engineering cost.

## Needs Investigation
Potentially real issues with meaningful downside that need one more code or runtime check.

## Scope
- Target: <...>
- Reviewed files: <n>
- Skipped generated/vendored/lockfiles: <n>
- Diagnostics: `<target>-review-diagnostics.md`
```

Write `<target>-review-diagnostics.md` alongside it with:
- review panel, mode, and target
- reviewer stats
- false positives and dropped findings
- synthesis notes
- integration observations
- per-model findings

Use these synthesis rules:
- Keep directly verified merge blockers in `Merge Gate Issues`.
- Group `review_track = "extended"` findings by `category`.
- Drop only unsupported, preference-only, or purely stylistic findings.
- Do NOT automatically drop a concrete extended finding solely because severity is 1-2.
- Sort findings within each section by severity descending, then confidence descending.

#### Dual Report (`REVIEW_SUBMODE=dual`)

Write `<target>-review.md` with separate sections for the two passes:

```markdown
# Code Review: <target description>

Verdict: <Safe to merge / Needs fixes / Do not merge yet>

<2-4 sentence summary of the merge-gate outcome and the most important extended-quality concerns.>

## Merge-Gate Review
### Must Fix
### Should Fix
### Needs Investigation

## Extended Quality Review
### Maintainability
### Readability & API Clarity
### Test Coverage & Safeguards
### Operational Concerns
### Architecture & Design

## Scope
- Target: <...>
- Reviewed files: <n>
- Skipped generated/vendored/lockfiles: <n>
- Diagnostics: `<target>-review-diagnostics.md`
```

Write `<target>-review-diagnostics.md` alongside it with:
- review panel, mode, and target
- reviewer stats (per model per pass, or one row per model with both pass timings)
- false positives and dropped findings
- synthesis notes
- integration observations
- per-model findings

Use the default synthesis rules for the merge-gate section and the extended synthesis rules for the extended section.

### Step 5: Present and Ask

Report the summary to the user in chat. Then ask:

For `REVIEW_SUBMODE=default`:

```
Round 1 complete. You have five options:
1) Stop here -- work from the findings in the main review
2) Round 2: Self-reflection -- each model rescored its own findings and drops weak ones (Recommended)
3) Run extended pass -- keep the merge-gate review and add an extended-quality pass
4) Round 3: Advanced rebuttal -- challenge specific findings and escalate disagreements
5) Skip to fixing -- I'll apply the accepted fixes directly to the code
```

If the user chooses "Run extended pass", keep the existing merge-gate results, switch to the dual-mode extended pass, generate `review-extended-<model>.json`, and rewrite both review files in the `dual` format.

For `REVIEW_SUBMODE=extended` or `REVIEW_SUBMODE=dual`:

```
Round 1 complete. You have four options:
1) Stop here -- work from the findings in the main review
2) Round 2: Self-reflection -- each model rescored its own findings and drops weak ones (Recommended)
3) Round 3: Advanced rebuttal -- challenge specific findings and escalate disagreements
4) Skip to fixing -- I'll apply the accepted fixes directly to the code
```

If the user stops here, proceed to **Cleanup**.

---

## Round 2: Self-Reflection (Optional)

**What self-reflection can and cannot do:**
Self-reflection catches weak *reasoning* -- findings where the model hedged, cited no trigger scenario, or flagged style as a bug. It does NOT catch confident wrong *code readings* -- when a model misread the code and is still confident it read it correctly, self-reflection will keep the finding. For that failure mode, use the cross-model verification in Step 4 (for sev 7+ single-model findings) or Round 3 rebuttal (for contested findings the user wants to challenge).

### Step 6: Ask Each Model to Audit Its Own Findings

Send each model its own active Round 1 review JSON and ask it to rescore each finding.
This is a cheap filtering pass, not a debate round.

Track handling:
- `default` -- audit `review-merge-gate-<model>.json`
- `extended` -- audit `review-extended-<model>.json`
- `dual` -- audit both `review-merge-gate-<model>.json` and `review-extended-<model>.json` separately

Use this prompt:

```
You previously reviewed a code change and produced the following JSON findings:

$(cat "$ROUND1_REVIEW_FILE")

The review workspace is your current working directory ($REVIEW_ROOT).
If you need to re-check the code before rescoring a finding, browse the code in this workspace only.

$GIT_CONSTRAINT_INSTRUCTION

Audit your own findings. For each finding, choose one decision:
- `keep` -- still valid and worth surfacing
- `drop` -- weak, wrong, noisy, or not introduced by the change
- `needs_human` -- plausible and important, but static evidence is not decisive

Re-score each finding with an `impact_score` from 0 to 10.
Apply these hard caps:
- Docstring, comment, import-cleanup, unused-variable, or style-only suggestions => 0
- "Verify" / "ensure" / "consider" suggestions without a concrete failure path => max 7
- Missing-test-only suggestions without a concrete regression path => max 6
- Findings that cite no trigger scenario or no affected path => 0

Do not create new findings in this pass. Only evaluate the existing ones.

Output EXACTLY this JSON schema and nothing else:
{
  "reflections": [
    {
      "title": "finding title",
      "location": {
        "file": "path/from/repo/root",
        "start_line": 42,
        "end_line": 48
      },
      "decision": "keep | drop | needs_human",
      "impact_score": 8,
      "updated_confidence_score": 0.8,
      "why": "1-2 short sentences"
    }
  ]
}
```

Save responses to:
- `<workdir>/self-reflection-merge-gate-<model>.json` for merge-gate files
- `<workdir>/self-reflection-extended-<model>.json` for extended files

### Step 7: Apply Self-Reflection Filters

Update both review files using the self-reflection results:
- `drop` + low impact => remove from the active section and count as noise
- `keep` => keep in place
- `needs_human` => move to `Needs Investigation` unless independently validated by Claude
- If a finding was flagged by multiple models and only one drops it, keep it unless the code disproves it
- In `extended` and `dual`, do not drop a concrete extended finding solely because its impact score is low if it still describes a real maintainability, readability, testability, operability, or architecture cost

### Step 8: Present and Ask

Summarize what changed after self-reflection:
- Findings dropped as noise
- Findings that remain in merge-gate sections (`Must Fix` / `Should Fix`) if applicable
- Findings that remain in extended sections if applicable
- Findings moved to `Needs Investigation`

Then ask:

For `REVIEW_SUBMODE=default`:

```
Round 2 complete. Options:
1) Stop here -- work from the filtered findings in the main review
2) Run extended pass -- keep the merge-gate review and add the extended-quality pass
3) Round 3: Advanced rebuttal -- challenge specific findings and build consensus on the contested ones
4) Skip to fixing -- I'll apply the accepted fixes directly to the code
```

If the user chooses "Run extended pass", keep the filtered merge-gate results, generate `review-extended-<model>.json`, and rewrite both review files in the `dual` format.

For `REVIEW_SUBMODE=extended` or `REVIEW_SUBMODE=dual`:

```
Round 2 complete. Options:
1) Stop here -- work from the filtered findings in the main review
2) Round 3: Advanced rebuttal -- challenge specific findings and build consensus on the contested ones
3) Skip to fixing -- I'll apply the accepted fixes directly to the code
```

If the user stops here, proceed to **Cleanup**.

---

## Round 3: Advanced Rebuttal + Consensus (Optional)

### Step 9: Claude Investigates Challenged Findings

Only run this round for:
- Findings the user explicitly challenges
- High-severity findings where Claude believes the evidence is weak
- Genuine multi-model disagreements on material issues

Read the main review, the diagnostics file, and the actual code. For EACH challenged finding, classify it:
- **Accept** -- valid, keep it
- **Reject** -- invalid, explain why with code references
- **Partially Accept** -- concern is real but scope or fix is wrong
- **Defer** -- valid but intentionally not part of this change

Write to `<workdir>/rebuttal.md`:

```markdown
# Rebuttal: <target>

## Challenged Findings
| # | Finding | Location | Claude Position | Why |
|---|---------|----------|----------------|-----|

## Accepted
| # | Finding | Planned Fix |
|---|---------|-------------|

## Rejected
| # | Finding | Why It's Wrong |
|---|---------|----------------|

## Partially Accepted
| # | Finding | What We Accept | What We Reject |
|---|---------|----------------|----------------|

## Deferred
| # | Finding | Why Deferred |
|---|---------|--------------|
```

### Step 10: Send the Rebuttal Back to Models

Send only the challenged findings back to all models in parallel with this prompt:

```
You previously reviewed code changes and provided findings.
The author has challenged some of those findings.

$(cat "$REBUTTAL_FILE")

For each challenged finding:
- If Claude is right, withdraw it clearly.
- If you still disagree, explain why with specific code references and a concrete trigger scenario.
- Do not raise new findings.

The review workspace is your current working directory ($REVIEW_ROOT).
Browse the code to verify claims in the rebuttal.

$GIT_CONSTRAINT_INSTRUCTION

Be direct. If you were wrong, say so. If you still disagree, strengthen the technical case.
```

Save responses to `<workdir>/rebuttal-<model>.md` for each model.

### Step 11: Build Consensus Document

Classify challenged findings:
- **Consensus** -- all parties agree
- **Resolved** -- rebuttal accepted, finding withdrawn
- **Deadlocked** -- still materially disputed

For deadlocked items:
1. Note support count.
2. Run a short pre-mortem: what breaks if the finding is real and we ignore it?
3. Present 2-3 decision options with explicit tradeoffs.

Write `<target>-consensus.md`:

```markdown
# Consensus: <target>

## Consensus Items
| # | Item | Location | Resolution |
|---|------|----------|-----------|

## Resolved Items
| # | Item | Location | Why Resolved |
|---|------|----------|--------------|

## Deadlocked Items

### DL-1: <Issue Title>
**Location:** `path/to/file.go:42-55`
**Support:** <who still agrees / who withdrew>
**If ignored and real:** <concrete failure scenario>
**Options:**
1. <option A> -- Complexity: Low/Med/High -- Tradeoff: <...>
2. <option B> -- Complexity: Low/Med/High -- Tradeoff: <...>
3. <option C> -- Complexity: Low/Med/High -- Tradeoff: <...>
**Recommendation:** <best option and why>

## Final Action Items
- [ ] `path/to/file.go:42` -- <item> -- [Consensus / Resolved / Deadlocked]
```

### Step 12: Present and Ask

Present deadlocked items to the user and ask for decisions.
Then ask:

```
Round 3 complete. Options:
1) Stop here -- work from the final action items
2) Round 4: Decision Records
```

If the user stops here, proceed to **Cleanup**.

---

## Round 4: Decision Records (Optional)

### Step 13: Generate Decision Records

Write `<target>-decisions.md` (in `$PROJECT_DIR/.code-reviews/`):

```markdown
# Decision Records: <target>

## DR-001: <Decision Title>
**Status:** Accepted
**Location:** `path/to/file.go:42`
**Context:** <why this decision was needed>
**Options Considered:**
1. <option A> -- <pros/cons>
2. <option B> -- <pros/cons>
**Decision:** <what was decided>
**Consequences:** <what changes, what risks are accepted>
**Reviewed by:** <model list>, Claude, <user>
```

### Step 14: Final Report

Summarize the journey and list all output files. Proceed to **Cleanup**.

---

## Debate Mode

Focused design debate where external models argue specific code design questions and Claude synthesizes the arguments. Use this instead of full review mode for targeted questions like "Is this abstraction premature?" or "Should we use approach A or B for error handling?" or "Is the caching layer necessary?"

Debate mode reuses the same infrastructure as review mode: CLI invocation, model discovery, panel selection, context preamble, directory access, background tasks, and cleanup.

### Debate Round 1: Opening Arguments

#### Step D1: Parse Arguments

Extract the review target and 1-4 debate questions from the invocation arguments.

- Arguments follow the pattern: `debate <target> "question1" "question2" ...`
- If the target is provided but no questions, ask via `AskUserQuestion` with a free-text option: "What code design questions should the panel debate? (1-4 questions)"
- If neither target nor questions are provided, ask for both.
- Limit: 4 questions max per debate session. If more are provided, take the first 4 and inform the user.

#### Step D2: Validate and Setup

Same as review mode:

1. Verify git repository and review target (Step 2 from review mode).
2. Verify Copilot CLI.
3. Run model selection (Step 0) if not already done.
4. Resolve the default branch using the same baseline rules as review mode.
5. Gather change metadata.
6. Create the temp working directory and `.code-reviews/` directory.
7. Materialize one review workspace per model using the same worktree rules as review mode.
8. Build the context preamble (Step 2.5 from review mode).
9. Tell the user: "Debate panel: <list of models>. Target: <description>. Questions: <numbered list>".

#### Step D3: Collect Arguments

Send each question to all models in parallel. Build the target instruction the same way as review mode.

For each model, for each question, run as a background task:

```bash
cd "$REVIEW_ROOT" && gh copilot -- -p "You are a principal engineer participating in a code design debate.

$(cat "$PREAMBLE_FILE")

$TARGET_INSTRUCTION

IMPORTANT: The review workspace is your current working directory ($REVIEW_ROOT).
Use git commands to fetch the diff and browse the codebase to ground your arguments in the actual implementation.

$GIT_CONSTRAINT_INSTRUCTION

Answer this specific design question about the code:

\"<QUESTION>\"

Structure your response as:

## Position
State your position clearly: is this justified, over-engineered, under-engineered, or wrong approach?

## Arguments For (why this design choice is justified)
- Concrete technical arguments with references to specific files and line numbers
- What problems does it solve? What breaks without it?

## Arguments Against (why this might be unnecessary or wrong)
- What would be simpler? What's the cost of this complexity?
- Is there a real-world scenario where this matters, or is it theoretical?

## Verdict
Your recommendation: keep, simplify, remove, or replace with alternative.

Be direct. Take a clear position. Do not hedge." --model "$MODEL" --add-dir "$REVIEW_ROOT" --allow-all-tools --no-custom-instructions -s 2>&1 | tee "$OUTPUT_FILE"
```

Save output to: `<workdir>/debate-<model>-q<N>.md` (one file per model per question).

All models and all questions run concurrently as background tasks. Wait for each task's completion notification, then read its output file. Do not poll.

If a model fails on a question, log the error and proceed with the others.

#### Step D4: Synthesize

Read all debate argument files. For each question, classify the panel's position:

- **Consensus** -- all models agree on the same verdict (keep / remove / simplify / replace)
- **Split** -- models disagree -- present both sides with argument strength

Write `<target>-debate.md` (in `$PROJECT_DIR/.code-reviews/`):

```markdown
# Code Design Debate: <target>

Debate Panel: <list of model IDs>
Synthesized by: Claude
Target: <PR #42 / branch feature-x / commit abc1234 / uncommitted changes>

---

## Q1: <question text>

### Panel Positions
| Model | Position | Confidence |
|-------|----------|------------|
| <model-a> | Keep / Simplify / Remove / Replace | Strong / Moderate / Weak |
| <model-b> | Keep / Simplify / Remove / Replace | Strong / Moderate / Weak |
| <model-c> | Keep / Simplify / Remove / Replace | Strong / Moderate / Weak |

### Arguments For
<strongest arguments from models that support the design, with attribution and code references>

### Arguments Against
<strongest arguments from models that oppose the design, with attribution and code references>

### Claude's Assessment
<Claude's own technical judgment weighing both sides, referencing the code>

### Verdict: <Consensus: Keep / Split: 2 Keep, 1 Remove / etc.>

---

## Q2: <question text>

(repeat for each question)

---

## Summary
| # | Question | Verdict | Action |
|---|----------|---------|--------|
| 1 | <short question> | Consensus: Keep / Split: 2-1 | <recommended next step> |
| 2 | <short question> | ... | ... |
```

**Confidence scoring:** Infer confidence from how strongly a model argues its position:
- **Strong** -- clear position with multiple concrete arguments referencing specific code
- **Moderate** -- clear position but arguments are more theoretical
- **Weak** -- hedged position, "it depends", or thin argument

#### Step D5: Present and Ask

Report the summary to the user in chat. Then ask:

```
Debate complete. Options:
1) Stop here -- use the verdicts
2) Round 2: Counterarguments -- I'll challenge the minority position (or challenge consensus if I disagree), send back to models, see if anyone changes their mind
```

Use `AskUserQuestion` with these two options.

If the user stops here, proceed to **Cleanup**.

---

### Debate Round 2: Counterarguments (Optional)

#### Step D6: Claude Writes Counterarguments

For each question, identify which positions to challenge:

- **If models disagree (split):** Write a counterargument challenging the weaker/minority position. The goal is to stress-test whether the minority has a point or if the majority is right.
- **If all models agree but Claude disagrees:** Claude argues the opposing side directly. State why Claude disagrees and present the counter-case.
- **If all models agree and Claude agrees:** Skip this question in Round 2 -- the consensus is solid.

#### Step D7: Send Counterarguments to Models

For each question being challenged, send the counterargument to all models using the same background task pattern:

```
You previously argued the following position on a code design question:

Question: "<QUESTION>"
Your position: <model's original position summary>

Here is a counterargument challenging your position:

<counterargument text>

The review workspace is your current working directory ($REVIEW_ROOT).
Browse the code to verify or refute claims in the counterargument.

$GIT_CONSTRAINT_INSTRUCTION

Do you hold your position or change your mind?
- If you change: explain what convinced you and state your new position.
- If you hold: strengthen your argument -- address the counterargument directly with code references.

Be direct.
```

Save responses to: `<workdir>/counter-<model>-q<N>.md`

#### Step D8: Present Final Positions

Update the debate synthesis with Round 2 results. For each challenged question:

- Note who changed position and who held
- Update the verdict if the balance shifted
- Present the final summary

Append a `## Round 2: Counterarguments` section to `<target>-debate.md`:

```markdown
## Round 2: Counterarguments

### Q<N>: <question text>

**Challenge:** <summary of the counterargument sent>

| Model | Original Position | Final Position | Changed? |
|-------|------------------|----------------|----------|
| <model-a> | Keep | Keep | No -- strengthened argument |
| <model-b> | Remove | Keep | Yes -- convinced by X |
| <model-c> | Keep | Keep | No |

**Final Verdict:** <updated verdict>

---

## Final Summary
| # | Question | Round 1 Verdict | Round 2 Verdict | Action |
|---|----------|-----------------|-----------------|--------|
```

Proceed to **Cleanup**.

---

## Handling Strategic/Business Concerns

If models raise cost, training, capacity planning, or other strategic concerns:

1. **Acknowledge briefly** in the diagnostics file: "Note: Models flagged potential cost/training concerns. See individual reviews for details."

2. **Do NOT elevate to deadlock** unless the concern makes the solution technically infeasible:
   - Elevate: "This requires 500TB RAM per node" (when max is 100TB) -- blocks implementation
   - Don't elevate: "This might cost $10K/month more" -- business decision, not technical blocker

3. **Do NOT include** in pre-mortem analysis or final action items.

The review board focuses on engineering quality. Strategic concerns belong in separate analysis.

---

## Cleanup

1. If worktrees were created, remove them first:
   - `git worktree remove --force "<workdir>/worktrees/<model>"`
2. Ask: "Delete the intermediate review files in `<workdir>/`?"
3. If yes (default): `rm -rf "<workdir>"`
4. If no: tell the user the path.

Use `AskUserQuestion` with "Delete temp files (Recommended)" and "Keep temp files".

---

## Tools Used

| Tool | Purpose |
|------|---------|
| `AskUserQuestion` | Target selection, model selection, round/debate options, deadlocks, cleanup |
| `Read` | Read source files for rebuttal verification |
| `Bash` | Check CLI, git commands for metadata, create/delete directories |
| `Bash` (background) | Run `gh copilot` with different models in parallel (review and debate) |
| Background-task completion notifications | Collect results |
| `Write` | Save all output files (main reviews, diagnostics, debate synthesis, etc.) |

## Error Handling

- If not in a git repository, report error and stop
- If Copilot CLI is not installed, report error and stop
- If review target does not exist (bad PR number, nonexistent branch, invalid SHA), report error and stop
- If working tree is clean for "uncommitted" mode, report "nothing to review" and stop
- If a model fails, proceed with the others (note in output)
- If all models fail, report errors and stop that round
- If a model is not available in the user's Copilot subscription, skip with warning
- Capture output with `2>&1 | tee` (not `> file 2>/dev/null`)
