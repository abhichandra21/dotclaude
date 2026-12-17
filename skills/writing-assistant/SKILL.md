---
name: writing-assistant
description: >
  Rephrase, correct, and expand writing with context-aware improvements.
  Use when the user needs help with (1) Rephrasing text for clarity, tone,
  or style improvements, (2) Correcting grammatical errors, typos, or spelling
  mistakes, (3) Expanding rough ideas, bullet points, or fragments into full prose.
  Trigger phrases include "rephrase this", "fix this text", "help me write",
  "expand this idea", or simply providing text that needs improvement.
---

# Writing Assistant

Improve text through rephrasing, correction, or expansion based on user intent and context.

## Modes

Determine which mode applies based on input analysis:

| Input Characteristics | Mode | Action |
|----------------------|------|--------|
| Mostly correct but could be clearer/better | Rephrase | Improve clarity, tone, style |
| Obvious errors (grammar, typos, spelling) | Correction | Fix errors, minimal changes |
| Fragments, bullets, rough ideas | Idea Expansion | Develop into full prose |

## Workflow

### 1. Analyze Input

Identify the mode that best matches the input. If ambiguous, ask the user which approach they prefer.

### 2. Gather Context

If the text will go out under the user's own name, apply your personal writing-style skill (such as `my-writing-style`, not included in this repo) for voice, if you have one, and don't ask about audience or tone that the profile already covers.
Ask only about things that would change the result and aren't already clear from the text or the request.
Skip the questions entirely for plain corrections (typos, grammar).
When you do ask, use the AskUserQuestion tool, not plain-text questions.

**For all modes**, ask about any of these that are unclear (in a single AskUserQuestion call):
- Audience: casual, professional, technical, executive?
- Tone: formal, friendly, assertive, neutral?
- Context: email, doc, slack, presentation?

**Additional for Idea Expansion**, add to the same call:
- Main point to convey?
- Specific details to include?
- Desired reader action?

### 3. Present Result

Show revised text, then briefly note the substantive changes. Ask if adjustments are needed.

## Examples

**Rephrase/Correction:**

Input: "i think we shoud move the meeting to tuesday becuase john cant make it monday"

Use AskUserQuestion tool with options like:
- Audience: [Casual team] [Formal/professional]
- Tone: [Direct] [Polite] [Neutral]
- Context: [Slack] [Email] [Other]

Output (casual, brief):
"Let's move the meeting to Tuesday - John isn't available Monday."

Changes:
- Fixed spelling (should, because)
- Made more direct
- Kept casual tone

---

**Idea Expansion:**

Input: "idea: need to tell team about new deployment process, its complicated, people keep messing it up"

Use AskUserQuestion tool with options like:
- Audience: [Team] [Leadership] [Mixed]
- Format: [Announcement] [Step-by-step guide] [Feedback request]
- Tone: [Casual] [Formal]

Output: [Full prose based on responses]

## Constraints

- Never change meaning or intent
- Preserve technical terms and proper nouns exactly
- Ask rather than assume when intent is unclear
- Keep corrections minimal - avoid over-editing
