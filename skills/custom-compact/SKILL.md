---
name: custom-compact
description: >
  Write the one-line /compact command the user should run, so the next
  context window can continue without mistakes. Works for any kind of
  session: code and PRs, deployments, cluster or infrastructure work,
  debugging, incidents, writing docs, research, data analysis, planning.
  Use when the user asks for a compact command, asks what to compact
  with, says they want to compact, or invokes /custom-compact. It works
  out what the session is about, checks the live state of whatever that
  work touches, keeps only what the next session would get wrong without
  being told, and returns a single copy-ready line.
---

# custom-compact

The user runs `/compact <focus>`. The focus text is the only steer the summarizer gets.
Your job is to write that text so the next window picks up exactly where this one is, does not repeat mistakes the user already corrected, and does not redo or reopen finished work.

Output a command, not a report. Do not run `/compact` yourself.

## The one test

For every candidate line, ask: **"Without this line, would the next session do something wrong, redo something, touch something it shouldn't, or ask the user something they already answered?"**
If not, drop it.
The summary keeps the general flow anyway. The focus is for what it would otherwise lose or get wrong.

## Step 1. Work out what this session is

Read back over the conversation and name, for yourself:
- **The goal**: what the user is trying to get done, in their words if they gave them.
- **The kind of work.** It can be more than one: code/PR, deployment or rollout, cluster or infrastructure change, debugging or incident, writing or editing docs, research or analysis, planning or design, coordinating other sessions or people, or something else. Don't force a category. If it fits none, reason from the goal.
- **What it touches**: repos, branches, files, clusters, contexts, namespaces, cloud accounts, tickets, documents, other sessions, people.
- **Where it stopped**: the last thing done, and what the user was about to decide or approve.

Everything after this adapts to what you found. Don't carry over assumptions from one kind of work to another. A docs session has no PRs to check, and a deployment session's most important fact may be which cluster is read-only.

## Step 2. Verify the live state, read-only

The conversation's picture drifts. A PR merged since, a pod restarted, a file was edited in another window, a ticket moved.
For each item you are about to call done, in progress or next, check it with the cheapest read-only call the session's own tools allow. Use only commands the session already used or that are plainly read-only.

| Kind of work | What to check |
|---|---|
| Code / PRs | `git status -sb`, uncommitted changes, stashes, worktrees you created, branch vs remote; PR and CI state; tags and releases |
| Deployment / rollout | What is actually running (versions, replicas, revision, sync state) vs what the plan says; which steps ran; backups taken and where; current health against the baseline |
| Cluster / infra | Object state with get/describe only, with an explicit context; resources created this session and their cleanup state |
| Debugging / incident | Is the symptom still present; is the last fix applied; the current error or metric |
| Docs / writing | The file exists, where it is, saved vs unsaved edits, which sections are drafted |
| Research / analysis | Sources gathered and their paths or links; output files written |
| Tickets / tracking | Status of the tickets or tracker items the session moved |
| Other sessions or people | Who owns which track; what was handed off and whether a reply is pending |

Never change anything to verify it. Respect every read-only contract the session set, for example "prod is read-only". If a check fails or you can't reach something, say so in your reply and mark that item unverified in the command. Never guess.
Batch the checks into as few calls as you can.

## Step 3. Collect, in this priority order

1. **Rules and corrections the user gave in this session.** These are the most expensive to lose, because the next session repeats the mistake. Examples: "don't pitch tags", "prod cluster is read-only", "one node at a time", "no parallel work". Keep each rule with a few words of why. Skip rules already in CLAUDE.md or a loaded memory, unless the user had to repeat them this session.
2. **Safety state.** This applies to any work that changes real systems. It includes the exact target (context, namespace, account, environment), what is read-only, backups and where they are, the rollback point, the health baseline, and anything left half-applied. A wrong target is the worst mistake the next session can make, so this comes before progress.
3. **Unanswered questions and pending approvals.** Name each one, so the next session asks again instead of picking a default.
4. **What comes next, and its gate.** Say what has to happen next, and who says go.
5. **Decisions made, with a short why.** This stops them being reopened. Include rejected options only if the next session would plausibly suggest them again.
6. **Done items as evidence, not story.** Give identifiers the next session can check, such as PR numbers, SHAs, tags, file paths, resource names, ticket keys, run IDs and timestamps. One clause each.
7. **Working hypotheses and what was ruled out.** This applies to debugging, incidents and research, so the next session doesn't re-test dead ends.
8. **Where state lives.** Plan files, trackers, docs, logs, and other sessions that own a track. Give pointers, not content.
9. **Half-done local work.** The branch, worktree, temp files and uncommitted edits, so they are neither lost nor redone.

## Step 4. Cut

- Resolved issues, failed attempts and back-and-forth. Keep a failure only if its lesson is a rule (goes under 1) or a ruled-out cause (goes under 7).
- Anything the next session can read from the repo, git history, files, tracker or memory. Point to it.
- Explanations the user asked for. They were for the user.
- Secrets, tokens, credentials, PHI, personal details. Never put them in the command, not even partially.

## Step 5. Write the line

- **One line**, so `/copy` and pasting work. No line breaks.
- **Short labeled parts** separated by `.` or `;`. Use only the labels that apply, in this order: `Goal:` · `Safety:` · `Done:` · `Next:` · `Decided:` · `Ruled out:` · `Open:` · `Rules:` · `Elsewhere:`. Invent a label if the work needs one, for example `Baseline:` for a rollout.
- Exact identifiers, absolute dates (`Nov 13`, not "today"), and times in the user's local timezone with a label.
- Plain words, written in the first person as the user ("only when I say so"), because the user is the one running it.
- **Aim for 500 to 1500 characters.** If it runs longer, you are keeping story. Cut by the test above, not by cramming words.

## Step 6. Reply

One sentence saying what you checked live, and anything you couldn't verify. Then the command in a code block:

```
/compact Goal: ... Safety: ... Done: ... Next: ... Open: ... Rules: ...
```

Then, only if you deliberately dropped something the user might expect, one line: `Left out: <what>, because <it lives in X / it is resolved>.`
Nothing more. No recap.

## Examples

**Code / PR session**
> /compact Goal: worklist build entries in the prod ledger (DISOPS-10129). Done Nov 13: #15 #16 #71 #72 merged; ledger-entry/v4.0.0 tagged on 1c334dc. Next, only when I say so: radai-nexus deploy.yml writes one build.completed per built image by digest. Open: nothing. Rules: the spine is Carlos and Nick's, never pitch tags; no parallel work; commit, merge and tag only on my word. Elsewhere: AIE lives in the AIE-coordinator session.

**Deployment session**
> /compact Goal: upgrade the payments operator to 1.9.2 on stage only. Safety: context stage-eks, namespace payments-stage; prod-eks is read-only; backup of the operator CR at sandbox/backups/payments-stage-1113/; baseline 16/16 ksvc Ready at 09:40 CST. Done: CRDs applied, operator rolled (revision 7). Next: wait for the reconcile, then compare ksvc Ready to the baseline; rollback is helm rollback to revision 6. Open: whether to restart the dispatcher if lag stays above 1000. Rules: one mutating command at a time, each confirmed; no --force.

**Debugging session**
> /compact Goal: find why store-transcode drops events on edge. Done: confirmed lag grows only after 02:00 UTC. Ruled out: KEDA scaling (replicas stay at max), broker disk (40% used). Hypothesis: the nightly cert rotation restarts the dispatcher; checking dispatcher restart times next. Rules: observe only, no restarts without my OK.

**Docs session**
> /compact Goal: the AIE build-and-deploy explainer for their architect, facts only. Done: aie-build-and-deploy.md sections 1-4 drafted; .docx export works. Next: section 5 (Lambda zips), then review. Decided: no recommendations in the doc, and diagrams via drawio. Rules: one sentence per line; plain words; no emoji.
