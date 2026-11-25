# Movies and Books: Spec

Status: **Draft v0.2, for Daniela's review**. Last updated 2026-11-25.

This file is the source of truth for what the app does. Tests are written from it,
and code is written to pass those tests. When the spec and the code disagree, the
spec wins until the spec is deliberately changed.

## 1. Problem

People recommend movies, books and videos to me. I forget what they recommended,
who recommended it, and where I can watch or read it. I often don't know a movie's
exact title, and finding out where it is streaming in each country I live in is
manual work I don't want to do.

## 2. Who it's for

Just me. One user, no sign-in, no sharing. I use it two ways:

- **In the browser** on my laptop.
- **By chatting with Claude** ("add the movie Ana recommended", "what's next on my list?").

Both work on the same list.

## 3. What v1 does

### 3.1 Items

Each item on the list has:

| Field | Who fills it in | Notes |
|---|---|---|
| Title | Me, **checked by the app** | **Required.** See 3.2. |
| Type | Me, default *Movie* | Movie, Book, Video, Other. v1 focuses on movies. |
| Year | **The app** (movies) | Release year, from the movie database. |
| Genre | **The app** (movies) | From the movie database. |
| Recommended by | Me, optional, **nudged** | Free text: "Ana", "a podcast". See 3.4. |
| Where I heard about it | Me, optional | Free text: "dinner at Ana's", "Guardian review". |
| Link | Me, optional | e.g. a YouTube or article URL. |
| Notes | Me, optional | Anything else: why it was recommended, what it's about. |
| Where to watch | **The app** (movies) | See 3.6. |
| Date added, date last edited | Automatic | |

### 3.2 Title check: "Did you mean…?"

I often don't know a movie's exact title (a missing "The", a misspelling), and
different movies can share a title.

- When I add a movie, the app **searches the movie database** for what I typed.
- It shows the **closest matches with their year** (and a poster where available),
  and I **pick the right one**. Example: "Little Women: 2019 or 1994?"
- The chosen movie's **official title, year and genre** are saved.
- If **nothing matches**, I can save it as typed. It is marked **"not verified"**
  and I can check it again later.
- The same check happens when I add a movie **by chatting with Claude**: Claude
  shows me the matches and asks which one I mean.

### 3.3 Two lists: "To watch / read" and "Done"

- New items go on the **To watch / read** list.
- Marking an item **done** moves it to the **Done** list. It is not deleted; it
  stays as my history.
- When marking done, I can *optionally* add:
  - the date I watched or read it,
  - a rating from 1 to 5,
  - "would recommend": yes or no.
- I can move an item back from Done to To watch / read (e.g. if I marked it by mistake).

### 3.4 The "who recommended it?" nudge

- If an item has no **Recommended by**, the app asks **at most twice**:
  1. when I save the item, and
  2. when I mark it done. *(Open question 8.2.)*
- Each time I can answer or **Skip**. After two skips it never asks again for that
  item. I can still add a recommender any time by editing the item.

### 3.5 Order: my own priority

- The **To watch / read** list is in **my priority order**: the first item is the
  one I want to watch or read first.
- I can move any item **up or down**, and the order is saved.
- **New items are added at the bottom** and stay there until I move them.
- The **Done** list is ordered by date done, newest first.

### 3.6 Where to watch

- For each movie, the app shows **where it's available in my three countries**:
  **United Kingdom** (home, shown first), **Spain** and **Bulgaria**.
- For each country: streaming services (e.g. Netflix, Prime Video), rent/buy
  options, and cinema where that information exists.
- **Any other country on demand:** I pick a country and the app looks it up.
- Each result shows **when it was last checked**, and I can **refresh** it.
- If nothing is found for a country, the app says so plainly; it never guesses.
- Source: **TMDB** (The Movie Database), a public movie database with an API.
  Requires a free TMDB account and API key, which Daniela creates. Terms of use
  to be read before relying on it. Coverage for Bulgaria to be checked early.

### 3.7 Edit and delete

- I can edit any field of any item.
- I can delete an item. The app asks for confirmation first.

### 3.8 Chatting with Claude

Through Claude, I can:

- **add** an item (with the title check in 3.2 and the nudge in 3.4),
- **list** what's on To watch / read or Done,
- **mark** an item done (with the optional date, rating and "would recommend"),
- **reorder** ("move Past Lives to the top"),
- **ask where** something is available.

Claude changes the list only through these actions, so the same rules apply as
in the browser. Deleting through Claude asks for confirmation, as in the browser.

## 4. Examples (acceptance criteria)

These become the first tests. *(Daniela is adding more.)*

1. **Add with only a title.** I add "Past Lives" and pick the 2023 match. The app
   asks who recommended it; I click Skip. "Past Lives (2023)" appears at the
   **bottom** of To watch / read, type Movie, no recommender.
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
10. **Near-miss title.** I type "Grand Budapest Hotel". The app offers
    "The Grand Budapest Hotel (2014)". I pick it, and that title is saved.
11. **Same title, different years.** I type "Little Women". The app shows several
    matches, including 2019 and 1994. I pick 1994; year 1994 is saved.
12. **No match.** I type a made-up title. No matches are found. I save it anyway;
    it is marked "not verified".
13. **Nudge twice, then stop.** I add an item and skip the nudge. When I mark it
    done, I'm asked again and skip. The app never asks again for that item.
14. **Three countries.** For a movie streaming on Netflix in the UK only, the UK
    shows Netflix, and Spain and Bulgaria each show "not found", each with the
    date it was checked.

## 5. Not in v1 (later)

- **Phone access.** Needs the app hosted online plus sign-in, a real step up in
  security work. (Chatting with Claude from the phone depends on this too.)
- **Books and videos beyond the Type field.** e.g. title check and where to buy
  or borrow a book.
- **Search and filters**, e.g. "everything Ana recommended". Partly covered by
  asking Claude.

## 6. Constraints

- **Runs on my laptop**, opened in a web browser.
- **Written in TypeScript.**
- **Data lives in a small database: SQLite.** A real database that is a single file
  on the laptop. Nothing to install or run separately.
- **My list stays private.** The database file is **not** in the project folder
  and **never** goes to GitHub. Only the code and this spec do.
- **Automatic backup, nothing to remember.** The app copies the database to a
  backup folder in my Google Drive, at least once a day and after changes, keeping
  the last 30 copies. The live database itself is **not** kept in Google Drive.
- **Every change is checked automatically:** type checker, linter and tests run on
  every push via GitHub Actions, and nothing merges unless they pass.

## 7. Build plan

| Slice | What | Done when |
|---|---|---|
| 0 | Project setup: TypeScript, linter, test runner, GitHub Actions | `npm test` runs in CI and passes |
| 1 | Core list in the browser: add, edit, delete, nudge, priority order, done/undo, SQLite, backup | Examples 1–9 and 13 pass (title check stubbed) |
| 2 | Movie database (TMDB): title check, year, genre, where to watch in 3 countries + on demand | Examples 10–12 and 14 pass |
| 3 | Chatting with Claude: add, list, mark done, reorder, where to watch | The same examples pass when done through Claude |

## 8. Open questions

1. **App display name.** What the app calls itself on screen. Not urgent.
2. **When is the second nudge?** Draft: when marking done. Alternative: the next
   time I open the app.
3. **Where to watch for non-movies.** YouTube videos already have a link; books
   need a different source. Deferred.
