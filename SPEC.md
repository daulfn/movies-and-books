# Movies and Books: Spec

Status: **Draft v0.3, for Daniela's review**. Last updated 2026-12-04.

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
  2. when I mark it done.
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

These become the tests. How to read them:

- Examples are **grouped by rule**, matching section 3.
- Each has an **ID** (e.g. ORDER-1), so tests and reviews can point to it.
- Each is written as **Given** (starting state) / **When** (one action) /
  **Then** (what I see).
- *(slice N)* says which build slice it belongs to (section 7).
- ***(proposed)*** means Claude suggested it and Daniela hasn't approved it yet.
- Each rule should have a normal case, edge cases and, where relevant, a failure
  case. Questions that came up are in section 8.

*(Daniela is adding more.)*

### ADD: adding items (3.1)

**ADD-1: New items go to the bottom** *(slice 1)*
- **Given** To watch / read is A, B
- **When** I add "Past Lives"
- **Then** the list is A, B, Past Lives

**ADD-2: Type defaults to Movie** *(slice 1)*
- **Given** I don't choose a type
- **When** I add "Past Lives"
- **Then** its type is Movie

**ADD-3: Blank title is refused** *(slice 1)*
- **Given** the title field is empty
- **When** I try to save
- **Then** nothing is saved, and the app says a title is needed

**ADD-4: Title of only spaces is refused** *(slice 1)* ***(proposed)***
- **Given** the title is just spaces
- **When** I try to save
- **Then** nothing is saved, the same as ADD-3

**ADD-5: First item on an empty list** *(slice 1)* ***(proposed)***
- **Given** To watch / read is empty
- **When** I add "Past Lives"
- **Then** it is the only item on the list

### TITLE: title check (3.2)

**TITLE-1: Near-miss title** *(slice 2)*
- **Given** I'm adding a movie
- **When** I type "Grand Budapest Hotel"
- **Then** the app offers "The Grand Budapest Hotel (2014)"
- **And** when I pick it, that title, year 2014 and its genre are saved

**TITLE-2: Same title, different years** *(slice 2)*
- **Given** I'm adding a movie
- **When** I type "Little Women"
- **Then** the app shows several matches, including 2019 and 1994
- **And** when I pick 1994, year 1994 is saved

**TITLE-3: No match** *(slice 2)*
- **Given** I'm adding a movie
- **When** I type a made-up title and no matches are found
- **Then** I can save it anyway, and it is marked "not verified"

**TITLE-4: Movie database unreachable** *(slice 2)* ***(proposed)***
- **Given** the movie database can't be reached (e.g. no internet)
- **When** I add a movie
- **Then** the app says it couldn't check the title
- **And** I can save it, marked "not verified"

### NUDGE: who recommended it? (3.4)

**NUDGE-1: Asked when saving, can skip** *(slice 1)*
- **Given** I'm adding "Past Lives" with no recommender
- **When** I save
- **Then** the app asks "Who recommended this?"
- **And** when I click Skip, the item is saved with no recommender

**NUDGE-2: No question when I gave a recommender** *(slice 1)*
- **Given** I'm adding "Perfect Days", recommended by "Ana"
- **When** I save
- **Then** no question appears, and the item shows "Recommended by Ana"

**NUDGE-3: Asked again when done, then never again** *(slice 1)*
- **Given** "Past Lives" has no recommender, and I skipped the question once
- **When** I mark it done
- **Then** the app asks once more
- **And** if I skip again, it never asks about this item again

**NUDGE-4: Answering the second question** *(slice 1)*
- **Given** "Past Lives" has no recommender, and I skipped the question once
- **When** I mark it done and answer "Ana"
- **Then** it is saved as "Recommended by Ana"

**NUDGE-5: Recommender added by editing** *(slice 1)* ***(proposed)***
- **Given** I skipped the question, then later edited the item to add "Ana"
- **When** I mark it done
- **Then** no question appears

### ORDER: my priority (3.5)

**ORDER-1: Move an item up** *(slice 1)*
- **Given** To watch / read is A, B, C
- **When** I move C up twice
- **Then** the list is C, A, B
- **And** it is still C, A, B after I close and reopen the app

**ORDER-2: Move an item down** *(slice 1)*
- **Given** To watch / read is A, B, C
- **When** I move A down once
- **Then** the list is B, A, C

**ORDER-3: Top item can't go higher** *(slice 1)* ***(proposed)***
- **Given** To watch / read is A, B, C
- **When** I try to move A up
- **Then** nothing changes, and no error appears

**ORDER-4: Done list is newest first** *(slice 1)*
- **Given** I marked A done yesterday and B done today
- **When** I look at Done
- **Then** B is above A

### DONE: marking done (3.3)

**DONE-1: Done with rating** *(slice 1)*
- **Given** B is on To watch / read
- **When** I mark B done with rating 4 and "would recommend: yes"
- **Then** B is no longer on To watch / read
- **And** B is at the top of Done, showing rating 4 and "would recommend: yes"

**DONE-2: Done with no extras** *(slice 1)*
- **Given** A is on To watch / read
- **When** I mark A done without a date, rating or "would recommend"
- **Then** A moves to Done, and its rating shows as blank, not 0

**DONE-3: Undo done** *(slice 1)*
- **Given** B is on Done
- **When** I move B back
- **Then** B is on To watch / read again *(position: question 8.4)*

**DONE-4: Rating outside 1–5 is refused** *(slice 1)* ***(proposed)***
- **Given** I'm marking an item done
- **When** I enter a rating of 0 or 6
- **Then** it is not saved, and the app says the rating must be 1 to 5

### WATCH: where to watch (3.6)

**WATCH-1: Three countries** *(slice 2)*
- **Given** a movie is on Netflix in the UK only
- **When** I look at where to watch it
- **Then** the UK shows Netflix
- **And** Spain and Bulgaria each show "not found"
- **And** each country shows the date it was checked

**WATCH-2: Another country on demand** *(slice 2)*
- **Given** a movie on my list
- **When** I ask about France
- **Then** France's availability is shown, with the date it was checked

**WATCH-3: Refresh** *(slice 2)*
- **Given** where-to-watch was last checked a week ago
- **When** I click refresh
- **Then** the result is looked up again, and the date shows today

**WATCH-4: Refresh fails** *(slice 2)* ***(proposed)***
- **Given** the movie database can't be reached
- **When** I click refresh
- **Then** the previous result stays, still showing its old date
- **And** the app says the refresh failed

### EDIT: edit and delete (3.7)

**EDIT-1: Edit a field** *(slice 1)*
- **Given** "Past Lives" has no notes
- **When** I add the note "Ana says watch it in a cinema"
- **Then** the note is saved, and the item's "last edited" date updates

**EDIT-2: Delete, then cancel** *(slice 1)*
- **Given** C is on my list
- **When** I delete C and click Cancel
- **Then** C is still there

**EDIT-3: Delete, then confirm** *(slice 1)*
- **Given** C is on my list
- **When** I delete C and confirm
- **Then** C is gone

### DATA: saving and backup (section 6)

**DATA-1: Survives a restart** *(slice 1)*
- **Given** I added A, B, C
- **When** I close the app and reopen it
- **Then** A, B, C are there, in the same order

**DATA-2: Backup after a change** *(slice 1)*
- **Given** the Google Drive backup folder exists
- **When** I add an item
- **Then** a new backup copy appears in that folder

**DATA-3: Only the last 30 backups are kept** *(slice 1)*
- **Given** the backup folder has 30 copies
- **When** a new backup is made
- **Then** the oldest copy is removed, leaving 30

**DATA-4: My list never goes to GitHub** *(slice 1)*
- **Given** I've added items
- **When** I look in the project folder
- **Then** there is no list data in it

**DATA-5: Backup folder missing** *(slice 1)* ***(proposed)***
- **Given** the Google Drive backup folder doesn't exist
- **When** I add an item
- **Then** the item is saved as usual
- **And** the app shows a warning that the backup failed

### CHAT: through Claude (3.8)

**CHAT-1: Add with an ambiguous title** *(slice 3)* ***(proposed)***
- **Given** I'm chatting with Claude
- **When** I say "add Little Women, Ana recommended it"
- **Then** Claude shows the matches with their years and asks which one I mean
- **And** when I answer "the 1994 one", it is added at the bottom, recommended by Ana

**CHAT-2: What's next** *(slice 3)* ***(proposed)***
- **Given** To watch / read is A, B, C
- **When** I ask Claude "what's next on my list?"
- **Then** Claude says A

**CHAT-3: Mark done** *(slice 3)* ***(proposed)***
- **Given** A is on To watch / read
- **When** I tell Claude "I watched A, 4 stars"
- **Then** A moves to Done with rating 4

**CHAT-4: Reorder** *(slice 3)* ***(proposed)***
- **Given** To watch / read is A, B, C
- **When** I tell Claude "move C to the top"
- **Then** the list is C, A, B

**CHAT-5: Delete asks first** *(slice 3)* ***(proposed)***
- **Given** C is on my list
- **When** I tell Claude "delete C"
- **Then** Claude asks me to confirm, and C is only deleted after I say yes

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
| 1 | Core list in the browser: add, edit, delete, nudge, priority order, done/undo, SQLite, backup | All *(slice 1)* examples pass: ADD, NUDGE, ORDER, DONE, EDIT, DATA |
| 2 | Movie database (TMDB): title check, year, genre, where to watch in 3 countries + on demand | All *(slice 2)* examples pass: TITLE, WATCH |
| 3 | Chatting with Claude: add, list, mark done, reorder, where to watch | All *(slice 3)* examples pass: CHAT |

## 8. Open questions

1. **App display name.** What the app calls itself on screen. Not urgent.
2. **Where to watch for non-movies.** YouTube videos already have a link; books
   need a different source. Deferred.
3. **Duplicates.** If I add a movie that's already on To watch / read (or on
   Done), should the app warn me, refuse, or just add it?
4. **Undo position.** When an item moves back from Done (DONE-3), does it go to
   the bottom of To watch / read, or back to where it was?
5. **Editing a title.** If I change a movie's title, should the title check
   (3.2) run again?
6. **Title check for other types.** In v1, books, videos and "other" skip the
   movie-database check and are saved as typed. Correct?
