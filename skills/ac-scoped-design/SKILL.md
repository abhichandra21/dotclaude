---
name: ac-scoped-design
description: >
  Keep design and planning proportional to the requested change without
  letting rigor slip. Use when brainstorming, designing, or planning any
  change — especially alongside superpowers:brainstorming and
  superpowers:writing-plans, which bias toward the heavier path. Freezes
  intent first, starts from the requested delta, separates scope from
  rigor, and applies a complexity budget before implementation. Invoke
  when a design is growing beyond the ask, when a "simple" request is
  turning into a subsystem, or whenever you want the smallest correct
  change rather than the most general one.
---

# Scoped Design

## The Central Rule

> Reduced scope may remove work, but it never reduces correctness,
> compatibility, or verification rigor.

Cutting scope is legitimate. Cutting verification is not. These are
different axes and the skill exists to keep them from being confused.

## Relationship to superpowers

This skill layers on top of `superpowers:brainstorming` and
`superpowers:writing-plans` — it does not replace them. Their approval
gates still apply in full: nothing gets implemented until the human
partner says yes.

What changes is what fills those gates: the safeguards below resolve
ambiguity toward the smallest change that is provably correct. When
they and brainstorming disagree, this skill's complexity budget (safeguard 9) wins on
scope, and brainstorming's approval gate wins on process.

## Safeguards

Freeze the intent first; then apply the safeguards that fit the change
and skip the ones that don't.

### 1. Freeze the intent first

Before proposing anything, write a short intent contract:

- Goal and expected outcome.
- What is explicitly in scope.
- What is explicitly out of scope.
- Existing decisions that must remain unchanged.
- Constraints and accepted risks.
- What would constitute an unauthorized scope expansion.

Every design element and implementation task must trace back to this
contract.

### 2. Start with the requested delta

Inspect current source and runtime contracts before designing.

- Explain what already exists.
- Identify the smallest necessary change.
- Reuse existing ownership boundaries and extension points.
- Do not redesign surrounding systems merely because they could be
  improved.
- Treat examples and prior installations as evidence, not automatically
  as the desired architecture.

### 3. Separate scope from rigor

Distinguish these four statements and never let one stand in for
another:

- "We do not need this feature."
- "We accept this risk."
- "We have not verified this."
- "This is incorrect."

Statements such as "not defense-grade," "temporary," or "throwaway" may
justify deferring hardening. They must never justify unverified
versions, broken upgrade paths, contradictory configuration, unbounded
resources, or misleading security descriptions.

### 4. Classify every decision

For important names, values, and behavior, ask:

- Is this fixed product behavior or site-provided data?
- Which repository/component owns it?
- Who produces it and who consumes it?
- Is there already an authoritative contract?
- Are we creating a second way to represent the same thing?

This prevents redundant monitors, duplicate installers, and
configuration split-brain.

### 5. Check ordering and knowledge timing

For every required input:

- When does it become available?
- When is it validated?
- When is the first mutation?
- Can validation actually happen at the point claimed?
- What happens when the feature is disabled?

This is a required contradiction check, especially for cloned
configuration, credentials, prerequisites, and pipeline stages.

### 6. Evaluate actual runtime boundaries

Do not reason from names such as "localhost" or "internal." Verify:

- Network namespace and listener address.
- Exposed ports and collision behavior.
- Authentication boundary.
- Filesystem and Secret visibility.
- CPU, memory, persistent storage, and ephemeral storage.
- Failure and restart effects on unrelated workloads.

Accepted risks must be written accurately and separated from deferred
remediation.

### 7. Verify compatibility and retained contracts

Before pinning anything:

- Confirm artifacts exist.
- Verify checksums or immutable digests.
- Verify target architecture support.
- Verify API/CRD/library compatibility.
- Enumerate producers and all strict readers of changed schemas.
- Test retained evidence and backward compatibility.

Never invent a version, tag, checksum, or compatibility claim from
memory.

### 8. Audit operational wiring end to end

For every new input, check all paths:

- CLI and startup validation.
- `sudo --preserve-env`.
- Child-process environment stripping.
- Redaction of raw and encoded forms.
- Documentation and examples.
- Errors and remediation instructions.
- Reports and retained evidence.

A field should never appear in the contract without a named consumer.

### 9. Apply a complexity budget

Before finalizing, ask:

- Is the plan larger or more general than the requested change?
- Did we add a subsystem where an existing seam works?
- Did speculative future requirements enter the current design?
- Can any task, abstraction, configuration option, or validation layer
  be removed?
- Are deferred items clearly outside the implementation plan?

The plan should be complete, but proportional.

### 10. Control newly discovered work

When planning reveals additional work, classify it as:

- Required for correctness.
- Required prerequisite.
- Deferred hardening.
- Unrelated improvement.
- Open question requiring user approval.

Do not silently absorb deferred or unrelated work. Stop for approval
when a discovery materially changes scope or architecture.

### 11. Require a final cross-contract review

Before implementation:

- Review the completed plan against current source.
- Search for contradictions across sections, not just missing sections.
- Verify every task maps to the intent contract.
- Verify every excluded item remains excluded.
- Resolve blocking findings before implementation.
- Have an independent reviewer examine failure paths and unstated
  coupling.

Green tests are not substitutes for this review.

### 12. Keep implementation tethered to the plan

During implementation:

- Work on the correct branch/worktree.
- Implement one bounded task at a time.
- Add the focused proof specified by that task.
- Review the diff against the intent contract after each slice.
- If implementation needs behavior absent from the approved plan, stop
  and revise the plan.
- Do not claim structural tests, local acceptance, and production
  readiness as the same result.

## Red Flags

| Thought | Reality |
|---------|---------|
| "While I'm in here, I'll also fix..." | Unrelated improvement. Classify it (safeguard 10) and leave it out. |
| "It's throwaway, so the version doesn't need checking" | Throwaway defers hardening, never verification. Safeguard 3. |
| "This will need to be general eventually" | Speculative future requirement. Safeguard 9 removes it. |
| "The existing pattern is bad, so I'll introduce a better one" | Second way to represent the same thing. Safeguard 4. |
| "It's called localhost, so it isn't exposed" | Reason from the runtime boundary, not the name. Safeguard 6. |
| "I'm fairly sure that tag/checksum is right" | Never from memory. Confirm the artifact exists. Safeguard 7. |
| "Tests are green, so the plan is sound" | Green tests are not the cross-contract review. Safeguard 11. |
| "The plan didn't cover this, but it's obviously needed" | Stop and revise the plan. Safeguard 12. |
| "Scope is smaller now, so we can skip the compatibility check" | The central rule. Scope and rigor are different axes. |

## Final Instruction

> Optimize for the smallest correct change. Preserve the original
> intent, existing ownership boundaries, and explicit exclusions. Do not
> trade correctness for speed or turn accepted risk into an unverified
> assumption. Before implementation, prove ordering, compatibility,
> runtime boundaries, resource bounds, schema evolution, operational
> wiring, and retained-artifact behavior in proportion to the actual
> change.
