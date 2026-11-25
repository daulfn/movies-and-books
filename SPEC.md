# Movies and Books: Spec

Status: **Draft v0.1, for Daniela's review**. Last updated 2026-11-25.

This file is the source of truth for what the app does. Tests are written from it,
and code is written to pass those tests. When the spec and the code disagree, the
spec wins until the spec is deliberately changed.

## 1. Problem

People recommend movies, books and videos to me. I forget what they recommended,
who recommended it, and where I can watch or read it. Finding out where something
is streaming in my country is manual work I don't want to do.

## 2. Who it's for

Just me, on my laptop. One user, no sign-in, no sharing.

## 3. What v1 does

### 3.1 Items

Each item on the list has:

| Field | Required? | Notes |
|---|---|---|
| Title | **Yes** | e.g. "Past Lives" |
| Type | Yes, default *Movie* | Movie, Book, Video, Other. v1 focuses on movies, but the field exists from day one. |
| Recommended by | Optional, **nudged** | Free text: "Ana", "a podcast". See 3.3. |
| Where I heard about it | Optional | Free text: "dinner at Ana's", "Guardian review". |
| Link | Optional | e.g. a YouTube or article URL. |
| Notes | Optional | Free text. |
| Where to watch | **Filled in by the app** (slice 2) | See 3.5. |
| Date added | Automatic | |
| Date last edited | Automatic | |

### 3.2 Two lists: "To watch / read" and "Done"

- New items go on the **To watch / read** list.
- Marking an item **done** moves it to the **Done** list. It is not deleted; it
  stays as my history.
- When marking done, I can *optionally* add:
  - the date I watched or read it,
  - a rating from 1 to 5,
  - "would recommend": yes or no.
- I can move an item back from Done to To watch / read (e.g. if I marked it by mistake).

### 3.3 The "who recommended it?" nudge

- If I save an item without **Recommended by**, the app asks once:
  "Who recommended this?", with a field and a **Skip** button.
- Skipping saves the item with no recommender. The app does not ask again for that item.

### 3.4 Order: my own priority

- The **To watch / read** list is shown in **my manual priority order** by default.
- I can move any item **up or down**, and the order is saved.
- New items are added at the **top** of the list. *(Open question 7.3.)*
- Until I have reordered anything, the list is ordered by **date last edited**,
  newest first.
- The **Done** list is ordered by date done, newest first.

### 3.5 Where to watch (slice 2)

- For movies, the app looks up **where the movie is available in my country**:
  streaming services (e.g. Netflix, Prime Video), rent/buy options, and whether it
  is still in cinemas, where that information exists.
- Source: **TMDB** (The Movie Database), a public movie database with an API.
  Requires a free TMDB account and API key, which Daniela creates.
  Terms of use to be read before relying on it.
- Each lookup shows **when it was last checked**, and I can **refresh** it.
- My country is a setting (default: United Kingdom).
- If nothing is found, the app says so plainly; it never guesses.

### 3.6 Edit and delete

- I can edit any field of any item.
- I can delete an item. The app asks for confirmation first.

## 4. Examples (acceptance criteria)

These become the first tests.

1. **Add with only a title.** I add "Past Lives". The app asks who recommended it;
   I click Skip. "Past Lives" appears at the top of To watch / read, type Movie,
   no recommender.
2. **Add with a recommender.** I add "Perfect Days", recommended by "Ana". No nudge
   appears. The item shows "Recommended by Ana".
3. **Empty title is refused.** I try to save an item with a blank title. It is not
   saved, and the app tells me a title is needed.
4. **Reorder.** To watch / read is: A, B, C. I move C up twice. The list is now
   C, A, B, and it is still C, A, B after I close and reopen the app.
5. **Mark done.** I mark B done with rating 4 and "would recommend: yes". B
   disappears from To watch / read and appears at the top of Done with its rating.
6. **Mark done with no extras.** I mark A done without a date or rating. It moves
   to Done; the rating shows as blank, not as 0.
7. **Undo done.** I move B back from Done. It returns to To watch / read.
8. **Data survives a restart.** I add three items, close the app and reopen it.
   All three are there, in the same order.
9. **Delete asks first.** I delete C and cancel: C is still there. I delete C and
   confirm: C is gone.

## 5. Not in v1 (later slices)

- **Phone access.** Needs the app hosted online plus sign-in, a real step up in
  security work.
- **Adding by chatting with Claude.** "Add the movie Ana recommended" from a chat.
- **Books and videos beyond the Type field.** e.g. where to buy or borrow a book.
- **Search and filters**, e.g. "everything Ana recommended".

## 6. Constraints

- **Runs on my laptop**, opened in a web browser.
- **Written in TypeScript.**
- **My list stays private.** The data file lives on my laptop and is **not**
  stored in the GitHub repo. Only the code and this spec go to GitHub.
- **The data is backed up** separately (e.g. an export button). *(Open question 7.4.)*
- **Every change is checked automatically:** type checker, linter and tests run on
  every push via GitHub Actions, and nothing merges unless they pass.

## 7. Open questions

1. **App display name.** What the app calls itself on screen. Not urgent.
2. **Rating.** Keep both a 1–5 rating *and* "would recommend: yes/no", or just one?
   Draft assumes both, both optional.
3. **Where new items go.** Top of the list (draft) or bottom?
4. **Backing up the data.** Export button, or keep the data file in a synced
   folder such as Google Drive?
5. **Where to watch for non-movies.** e.g. YouTube videos already have a link;
   books might need a different source. Deferred until after slice 2.

## 8. Build plan

| Slice | What | Done when |
|---|---|---|
| 0 | Project setup: TypeScript, linter, test runner, GitHub Actions | `npm test` runs in CI and passes on an empty test |
| 1 | Core list: add, edit, delete, nudge, priority order, done/undo, saved data | Examples 1–9 pass |
| 2 | Where to watch via TMDB | Lookup, last-checked date and refresh work for movies |
