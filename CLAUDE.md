# Working in this repo

SPEC.md is the source of truth for what this app does. Read it before any change. This file says how to work with it.

## Build from the spec

- Build one slice at a time, in the order of the build plan (SPEC.md section 7). A slice is done when all its examples pass.
- For each example, write the test first, named with the example's ID and title, e.g. `ADD-6: Duplicate, then no`. Then write the code that makes it pass.
- In each test, note the requirements it covers, as the example lists them (e.g. `REQ-ADD-3`).
- Use the words in the spec's Definitions table, exactly, in code, tests and on screen. No synonyms.
- Use the exact text of on-screen messages as SPEC.md quotes them.
- Slice 3 chat examples: test the actions Claude uses automatically. Daniela checks what Claude says by hand (section 7).

## When the spec doesn't say

- **[OPEN Qn]** marks something that isn't decided (section 8). Don't build that part, and don't guess. Ask Daniela, or leave it out and say so.
- Anything marked ***(proposed)*** isn't approved yet. Treat it as open.
- If you find a case the spec doesn't cover, stop and ask. Don't fill the gap yourself.
- Never build anything listed in section 5 (Not in v1).

## When the spec and the code disagree

- The spec wins. Change the code, not the spec.
- Change SPEC.md only when Daniela asks. Mark anything you suggest as ***(proposed)***.
- Never change or reuse an ID (`REQ-…`, `CON-…`, examples such as `ADD-6`). If one is removed, keep it in place, marked removed, like EDIT-12.

## Privacy and security

- The database and the TMDB key never go into this repository (`CON-4`, `CON-5`).

## Before saying a change is done

- The type checker, linter and tests all pass (`CON-9`).

## Working with Daniela

- Daniela says what to change in plain words. Draft a spec example only when there's a real decision in it (not look and feel), show the exact text, and add it only after a yes.
- Before building a slice, give a short, plain plan and wait for an OK.
- Keep messages short and plain. Don't use requirement IDs without saying what they mean.
- When a slice is done, say how to try it and open a pull request. Never merge it.
