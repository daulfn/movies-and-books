# Movies and Books: Spec

Status: **v0.5, reviewed by Daniela**. Last updated 2026-12-27.

This file is the source of truth for what the app does. Tests are written from it, and code is written to pass those tests. When the spec and the code disagree, the spec wins until the spec is deliberately changed. How an AI agent should work with this spec is in CLAUDE.md.

## Definitions

Each term below means exactly this everywhere in the spec, the tests and the code. No synonyms. Where the screen uses different words, the definition says which.

| Term | Meaning | On screen |
| --- | --- | --- |
| **Item** | One movie, book, video, podcast or other thing on my list. | (not shown) |
| **Type** | What kind of item it is: Movie (a movie or TV show), Book, Video, Podcast or Other (3.1). | The type's name |
| **To watch / read** | The list of items I haven't done yet, in my priority order. | To watch / read |
| **Done** | I've finished the item: watched or read it. The format doesn't matter: watching includes listening, and listening to an audiobook counts as reading. Also the name of the list of done items. | The button says what it does: Mark as watched (Movie, Video, Podcast), Mark as read (Book), Mark as done (Other) |
| **Recommender** | The person or source who recommended the item, e.g. "Anna". | Recommended by Anna |
| **Slice** | One step of the build: a small, working piece of the app, finished and tested before the next starts (section 7). | (not shown) |
| **Close the tab** | Close the browser tab the app is shown in. Refreshing the tab counts as closing and reopening it. Chatting with Claude doesn't open or close a tab. | (not shown) |
| **Stop the app** | Stop the background program that holds my list (section 6). While it's stopped, neither the browser nor Claude can reach the list. It starts again when I log in, or when I start it myself, e.g. after restoring a backup or updating the app. | (not shown) |
| **TMDB** | The Movie Database, the public online database the app uses to check movie titles and find where to watch them (3.2, 3.6). | TMDB |
| **My list** | Both lists together: To watch / read and Done. | (not shown) |
| **Use my list** | Read or change my list in any way, in a browser tab or through Claude. Opening the app in a tab counts; a tab left open does nothing on its own. | (not shown) |
| **Requirement** | Something v1 must do, as written in section 3 (functional requirements). Each has an ID, e.g. `REQ-ADD-3`. Section 6 adds constraints: limits on how it's built and runs, with IDs such as `CON-4`. | (not shown) |
| **Example** | A concrete Given / When / Then case that shows a requirement (section 4). The examples are the acceptance criteria, and each one becomes a test. Each says which requirements it covers. | (not shown) |

## 1. Problem

People recommend movies, books and videos to me. I forget what they recommended, who recommended it, and where I can watch or read it. I often don't know a movie's exact title, and finding out where it is streaming in each country I live in is manual work I don't want to do.

## 2. Who it's for

Just me. One user, no sign-in, no sharing. I use it two ways:

- **In the browser** on my laptop.
- **By chatting with Claude** ("add the movie Anna recommended", "what's next on my list?").

Both work on the same list. I chat with Claude in the Claude desktop app on my laptop, which reaches my list through a small local connector the app provides (an MCP server). Claude on the web or on my phone can't reach it.

## 3. Requirements: what v1 does

Each requirement has an ID, e.g. `REQ-ADD-2`, so tests, examples and reviews can point to it. IDs never change and are never reused. **[OPEN Qn]** marks a part that isn't decided yet (section 8).

### 3.1 Items

`REQ-ADD-1` Each item on the list has:

| Field | Who fills it in | Notes |
| --- | --- | --- |
| Title | Me, **checked by the app (movies)** | **Required.** See 3.2. |
| Type | Me, default *Movie* | Movie, Book, Video, Podcast, Other. v1 focuses on movies. |
| Year | **The app** (movies), or me | Release year. The app fills it in for movies matched in TMDB; otherwise I type it. I can always change it (3.2). |
| Genre | **The app** (movies), or me | The app fills it in for movies matched in TMDB, with all the genres TMDB gives; otherwise I type it. I can always change it (3.2). |
| Recommender | Me, optional | Free text: "Anna", "Pivot podcast". |
| Link | Me, optional | e.g. a YouTube or article URL. Saved as I type it; clickable only if it’s a web address. |
| Notes | Me, optional | Anything else: why it was recommended, what it's about. |
| Date watched / read | Me, optional | Today's date when I mark it done (3.3). I can change or clear it. |
| Rating | Me, optional | 1 to 5, whole numbers only. Added when I mark it done (3.3), or later. |
| Would recommend | Me, optional | Yes or no. Added when I mark it done (3.3), or later. |
| Where to watch | **The app** (movies) | See 3.6. |
| Date added | Automatic |  |

`REQ-ADD-2` **Duplicates.** If I add an item with the same title and type as one already on To watch / read or Done (capitals don't matter; spaces at the start and end of a title are removed when it’s saved; for movies matched in TMDB, the year must match too; if either one has no TMDB year, only titles are compared), the app tells me where it already is and asks if I still want to add it. No → nothing is added. Yes → it is added as usual. For movies, the check runs after I pick a match, so it compares TMDB's official title and year, not what I typed. When adding, the questions come in this order: pick a match (3.2), then duplicates. If I close the tab before answering them all, the item is still added, so I never lose it: a duplicate question I didn’t answer counts as Yes, and a movie with no match picked is marked “pick a match” (3.2). The same goes for Claude: if I don't answer its questions, the item is still added the same way. If I give Claude a year in the future and don't answer its question about it, the item is added without the year.

`REQ-ADD-3` **Duplicates from other changes.** The same check runs when a change would make an item match another one: I change its title or type, or move it back from Done. The app tells me where the other one is and asks if I still want to make the change. No → the change isn't made. Yes → it's made as usual. For movies, as when adding, the check runs after I pick a match.

### 3.2 Title check: "Did you mean…?"

I often don't know a movie's exact title (a missing "The", a misspelling), and different movies can share a title.

- `REQ-TITLE-1` When I add a movie, the app **searches TMDB** for what I typed. If TMDB finds nothing, the app searches again with parts of the title (at most 9 more searches), and offers only titles spelled almost the same as mine. A movie can also be found by its original title, but the matches show only the English one. Titles TMDB marks as adult are offered like any others.
- `REQ-TITLE-2` **TV shows count as movies.** The app searches TMDB's movies and TV shows, and each match says which it is, e.g. "Dark (2017, TV show)". For a TV show, the year is the year it first aired, and it counts as done when I decide I've finished it.
- `REQ-TITLE-3` It shows the **closest matches with their year** (and a poster where available), and I **pick the right one**. If there is **only one match, and its title is the same as what I typed** (capitals, accents and punctuation don't matter), the app picks it for me when I add a movie or change its title, in the browser or through Claude. If a year is given, and **only one match has the same title and that year**, the app picks it, even if there are other matches. If TMDB lists the title I gave as another title of a movie, it counts as the same title. If several matches have the same title and that year, and one is at least 10 times as popular in TMDB as each of the others, the app picks that one; otherwise, I pick. If I typed a year that differs from TMDB's, I pick as usual. Example: "Little Women: 2019 or 1994?" It shows at most 20 matches. If none of them is right, I choose "None of these": the title is saved as I typed it and marked "can't find in TMDB", the same as when nothing matches. I can close the box without choosing, with Esc or by clicking outside it. The movie then shows a "pick a match" button, which opens the box again. When I'm adding the movie, the app still asks about duplicates, comparing only titles.
- `REQ-TITLE-4` The chosen movie's **official title, year and genre** are saved. For genre, all the genres TMDB gives are saved, e.g. “Crime, Drama, Thriller”.
- `REQ-TITLE-5` If **nothing matches**, it is saved as I typed it, with no question about the title, and the app tells me. It is marked **"can't find in TMDB"**. Nothing happens automatically: I can edit the title, or ask Claude to check it again.
- `REQ-TITLE-6` If **TMDB can't be reached**, it is saved as I typed it, with no question about the title, and the app tells me. It is marked **"not verified, TMDB unreachable"**. If TMDB says there are too many searches, the app waits and tries again by itself, a little longer each time, for about 30 seconds before it counts as unreachable.
- `REQ-TITLE-7` Movies marked "not verified, TMDB unreachable" are **checked again automatically** whenever I use my list, in the browser or through Claude. If TMDB still can't be reached, nothing changes. If TMDB finds matches, the movie is marked "pick a match" until I pick one, now or later. The label is a button that shows the matches; Claude can show them too. If it finds none, the movie is marked "can't find in TMDB". A movie marked “pick a match” isn’t checked again automatically: when I click the label, the app searches TMDB again, so the matches are up to date.
- `REQ-TITLE-8` **Once I've picked a match, it's settled.** The app doesn't check that movie again unless I change its title or year, or ask Claude to check it again.
- `REQ-TITLE-9` **Movies added before the title check existed** (in slice 1) are marked **"not checked yet"**. Once the check is built (slice 2), they are checked automatically the next time I use my list, exactly like movies marked "not verified, TMDB unreachable". A movie whose check hasn't finished, e.g. because the laptop was shut down, is marked the same way and checked the same way.
- `REQ-TITLE-10` Every such label says **why** the title isn't verified, never just "not verified".
- `REQ-TITLE-11` When a movie is saved without a match, I can type its **year and genre myself** (both optional). Where to watch shows **"unknown"**.
- `REQ-TITLE-12` The check runs again **whenever I change a movie's title**, whether I edit it myself or ask Claude to.
- `REQ-TITLE-13` **Outdated TMDB details are cleared.** If a movie's new title finds no match, or TMDB can't be reached, the year, genre and where to watch that came from TMDB are cleared, and the new title gets the usual label. If I change a movie's type to something else (e.g. Book), the TMDB year, genre, where to watch and label are cleared. Anything I typed myself always stays. If I change an item's type to Movie, the title check runs, as when I change a title. (Undo brings the old details back.) If a movie’s new title finds matches and I haven’t picked one yet, the old year, genre and where to watch are kept, with a warning that they may be for the old title, e.g. “These details may be for the old title. Pick a match to update them.” When I pick a match, its details replace them. If I type a different year before picking a match, the old details are cleared, and the movie shows only my title and year, with the "pick a match" button.
- `REQ-TITLE-14` Year and genre show **where they came from**: "from TMDB" or "added by me". A year can also show "suggested by Claude". Claude never adds or changes a genre on its own: it only saves one I gave, for example in a file, or agreed to. I can always type or change the year and genre myself, for any type of item; a value I give shows "added by me", whether I type it or tell Claude. A movie has one year: TMDB's if it's matched, otherwise mine. If TMDB has no year for it, mine stays. Until TMDB is built (slice 2), year and genre are only ever added by me. For a matched movie, if I clear a genre I typed, TMDB's comes back (for the year, see `REQ-TITLE-19`). If my genre differs from TMDB's, the app shows TMDB's next to it.
  - **Claude's years:** Claude may suggest a movie's year to find the right match, and tells me when it did. The year then shows "suggested by Claude", and next to it the app asks "Right year?", with Yes and No. Yes → the year shows "from TMDB", or "added by me" if the movie has no match. No → the app shows the matches, and once I pick one, the year shows "from TMDB". I don't have to answer. The app doesn't ask this while the movie says "pick a match", because picking one settles the year. For items that aren't movies, it never asks, because there are no matches to show. If Claude doesn't tell the app that a year came from me, it shows "suggested by Claude".
- `REQ-TITLE-15` When a movie I typed by hand **gets verified later**:
  - **Year:** when I pick a match, TMDB's year replaces mine, without asking.
  - **Genre:** genre is partly a matter of taste, so mine stays. The app shows TMDB's genre next to it ("TMDB calls this Comedy"), and I can switch to it if I want.
- `REQ-TITLE-16` **Only movies are checked.** Books, videos, podcasts and other items are saved as typed, with **no label**: the check doesn't apply to them, so nothing failed. (A book database could come in a later slice.)
- `REQ-TITLE-17` The same check happens when I add a movie **by chatting with Claude**: Claude shows me the matches and asks which one I mean.
- `REQ-TITLE-18` A matched movie's card shows its **poster** from TMDB, where TMDB has one, on To watch / read and on Done. Other items show none. The app saves the picture on my laptop, and gets it from TMDB only when it doesn't have it, or when the movie's details are looked up again after 6 months (`REQ-WATCH-6`). The poster is kept, replaced and cleared together with the year and genre from TMDB. Saved pictures aren't part of the backups.
- `REQ-TITLE-19` **Changing a movie's year** checks it in TMDB again, in the browser or through Claude. The app picks the match as when I add a movie with a year (`REQ-TITLE-3`). If it can't tell which one, I pick. If there is none and the movie had a match, the app asks if I'm sure (also for a year in the future; it doesn't ask about that as well). Yes → the year is saved, the details from TMDB are cleared, and the movie is marked "can't find in TMDB". No → nothing changes. If I delete the year, the app shows the matches, and I pick one; if there is only one match, with the same title, the app picks it. If there are no matches, the year I typed or Claude suggested is deleted, and nothing else changes. If I close the box without picking, nothing changes. If TMDB can't be reached when I change or delete the year, it works as when I change a title: the year or its deletion is saved, the details from TMDB are cleared, and the movie is checked again later. I can change a year from TMDB, but not delete it.

### 3.3 Two lists: "To watch / read" and "Done"

- `REQ-DONE-1` New items go on the **To watch / read** list.
- `REQ-DONE-2` Marking an item **done** moves it to the **Done** list at once, with one click. It is not deleted; it stays as my history.
- `REQ-DONE-3` Right after I mark an item done, the app shows these fields on it, in Done. They're optional, and save automatically. They close when I press Enter, click outside the card, or click Close, as the Edit form does. I can *optionally* add (and change them later, like any field I fill in):
  - the date I watched or read it (today's date, unless I pick another one in the calendar or clear it; the app doesn't check it),
  - a rating from 1 to 5 (whole numbers only),
  - "would recommend": yes or no.
- `REQ-DONE-4` I can move a done item back to To watch / read at any time (e.g. if I marked it by mistake last week). It goes to the bottom, and keeps its rating and "would recommend" in case I mark it done again. Its date is then the new day's. They aren’t shown on To watch / read; they show again when I mark it done, and I can change them then. Undo right after marking done is different: it puts the item back exactly where it was (3.7).

### 3.4 *(removed: the recommender is just an optional field, see `REQ-ADD-1`)*

- `REQ-NUDGE-1` *(removed)*
- `REQ-NUDGE-2` *(removed)*
- `REQ-NUDGE-3` *(removed)*

### 3.5 Order: my own priority

- `REQ-ORDER-1` The **To watch / read** list is in **my priority order**: the first item is the one I want to watch or read first.
- `REQ-ORDER-2` I can move any item on To watch / read **up or down**, or **straight to the top or bottom**, and the order is saved. If my tab hasn’t caught up yet with a change made elsewhere, a move uses the saved order, not the one on my screen, and my tab then shows the result.
- `REQ-ORDER-3` **New items are added at the bottom** and stay there until I move them.
- `REQ-ORDER-4` The **Done** list is ordered by when I marked each item done, not by the date watched / read. The most recently done item is at the bottom.

### 3.6 Where to watch

- `REQ-WATCH-1` For each movie, the app shows **where it's available in my three countries**: **United Kingdom** (home, shown first), **Spain** and **Bulgaria**.
- `REQ-WATCH-2` For each country: streaming, whether by subscription, free (with or without ads) or to rent (e.g. Netflix, BBC iPlayer, YouTube, Apple TV), shown together. If a service is listed under its own name, its version with ads and its Amazon or Apple TV channel aren't listed separately. Options to buy aren’t shown, and neither is cinema: TMDB has no cinema listings. For cinema, I ask Claude in a chat, and it searches the web itself.
- `REQ-WATCH-3` **Any other country on demand:** I pick a country and the app looks it up.
- `REQ-WATCH-4` The first lookup happens when I pick a match. Each result shows **when it was last checked**; after that, it's only looked up again **when I click refresh**, or when I ask Claude where it’s available (3.8), or by itself once it’s more than 6 months old (TMDB’s terms, below). Countries I've asked about on demand are remembered, with their dates. There is one refresh button per movie, and it looks up every country shown again, including the ones I asked about on demand. Refresh also updates the year and genre from TMDB. My genre stays.
- `REQ-WATCH-5` If nothing is found for a country, the app says so plainly; it never guesses.
- `REQ-WATCH-6` Source: **TMDB** (The Movie Database), a public movie database with an API. Requires a free TMDB account and API key, which Daniela creates. Its terms allow this app (free for personal, non-commercial use) on two conditions, except for chatting with Claude: they don't allow use with AI apps, and I accepted that risk (section 8). The app credits TMDB: an About section shows the TMDB logo and the line “This product uses the TMDB API but is not endorsed or certified by TMDB.” And TMDB data isn’t kept longer than 6 months: when a movie’s details from TMDB (year, genre, where to watch, poster) are more than 6 months old, the app looks the movie up again by itself. If TMDB can't be reached then, the old details stay, with their old date and a message that they are more than 6 months old, until it can. This is about the list the app uses. Backups, and a list kept after a restore, aren't updated, so they can have older details. If I restore an old backup, the app looks those movies up again. TMDB's streaming data comes from JustWatch, and the app must credit JustWatch on screen.

### 3.7 Edit and delete

- `REQ-EDIT-1` I can edit any field of any item that I fill in (3.1). Date added and where to watch are filled in by the app, so I can't edit them.
- `REQ-EDIT-2` I can delete an item. It is deleted at once, with no confirmation, and the app shows "Deleted C · Undo" until my next change or for 10 seconds, whichever comes first. Its Undo is the same as the Undo button.
- `REQ-EDIT-3` Every edit saves automatically, like Google Docs. There is no Save or Cancel button. Adding a new item is the one exception: I fill in the fields and click Add. If I close the Add form without clicking Add (with X, Esc or the plus), nothing is added, and the form is empty when I open it again. Clicking outside the form doesn't close it. If I close the tab while typing in an existing item's field, my text is saved. If I close it before answering a question about a change to an existing item (a duplicate, a year in the future, or a year TMDB doesn't have for that movie), the change isn't made.
- `REQ-EDIT-4` A title can't be blank. If I clear an item's title and leave the field, the app puts the old title back and says a title is needed.
- `REQ-EDIT-5` I can undo my changes one at a time, newest first, with the Undo button or Cmd+Z (Ctrl+Z on Windows or Linux). Undo restores exactly the previous state, including an item's position. If other items have moved since, undoing a move puts the item just below the item that was above it before (or at the top). If that item is no longer on the list, it goes just below the nearest item above it that still is (or at the top). Undo never asks about duplicates: if undoing brings back an item with the same title as another one, both stay. It remembers my last 100 changes. Undo history is cleared when I close the tab; after that, changes are permanent. If the app is open in two tabs, each tab has its own undo history and undoes only the changes made in that tab. Every change can be undone: adding, editing, deleting, reordering, marking done and moving back. While I'm typing in a field, the browser's own undo works on the text; when I leave the field, the edit counts as one change. Undo is separate for the browser and Claude, to avoid confusion: the Undo button and Cmd+Z undo only changes I made in the browser, and Claude undoes only its own changes, within the same conversation (3.8). Undo says what it undid. I can redo an undone change with the Redo button or Cmd+Shift+Z (Ctrl+Shift+Z on Windows or Linux). Making a new change after an undo clears what could be redone, and redo history is also cleared when I close the tab.
- `REQ-EDIT-6` Any change, made in another tab or through Claude, shows up in every open tab within 5 seconds, without reloading. Changes are checked **field by field**: if something else changes a different field of the same item (e.g. Claude changes the genre while I type the note), both changes are saved. If something else changes **the same field** I'm typing in:
  1. **While my cursor is in the field**, my text stays on screen, and a message appears under it naming the field, e.g. "Claude just changed this note. The text you're typing here won't be saved. Copy it now if you want to keep it." (or "This note was just changed in another tab…").
  2. **When I leave the field** (click elsewhere or press Tab), the field shows the other change, and my text is not saved. My text appears in a grey box under the field with a **Copy** button, until I close the box.
  3. If I close the tab, my text is gone for good.
  4. To keep my text, I copy it and paste it into the field: that is a new edit, saved and undoable as usual.

  If the item was deleted elsewhere while I'm typing in it, my change is not saved either: the app says "This item was deleted elsewhere. The text you're typing won't be saved. Copy it now if you want to keep it." When I leave the field, the item disappears from my tab, and my text stays in a grey box with a **Copy** button until I close the box. (Behind the scenes, every field has a version number that goes up with each change, including an undo, and never goes down (a restore starts afresh, section 6); a change based on an older version of that field is refused.)

  **Changes other than typing** (moving, marking done, moving back, deleting) work the same way. If the item itself was moved, marked done, moved back or deleted elsewhere before my tab caught up (a change to another field, such as its note, doesn't count), my change is not saved, my tab shows the latest, and the app says, e.g., "Heat was changed elsewhere. Here's the latest."
- `REQ-EDIT-7` **Undo after a change elsewhere.** If the field I edited was changed in another tab or through Claude since my edit, Undo in the browser changes nothing and says why: "Can't undo your edit to Heat: Claude changed it since." If only other fields of the item changed, Undo works as usual. Pressing Undo again shows the same message; it never moves on to another item by itself. If I have an earlier edit that can be undone, the message has a button for it: "Undo my earlier edit to Dune instead". Undoing an add, delete, move, marking done or moving back works the same way: if the item was changed elsewhere since, in any field, Undo changes nothing and says why, e.g. "Can't undo adding Heat: Claude changed it since."
- `REQ-EDIT-8` The Edit form closes when I press Enter in a field (in Notes, Enter starts a new line), click outside the card, or click Close. What I typed is saved, as always. If the app refuses what I typed or asks me to correct it, the form stays open.

### 3.8 Chatting with Claude

Through Claude, I can:

- `REQ-CHAT-1` **add** an item (with the title check in 3.2). If I leave out an optional field, such as who recommended the item, Claude doesn't ask for it.
- `REQ-CHAT-2` **list** what's on To watch / read or Done,
- `REQ-CHAT-3` **mark** an item done (with the optional date, rating and "would recommend"). Claude doesn't ask for these if I don't give them. If I don't say when, the date is today's.
- `REQ-CHAT-4` **move back** a done item to To watch / read ("I didn't actually finish Heat"); it goes to the bottom, as in 3.3,
- `REQ-CHAT-5` **reorder** ("move Past Lives to the top"),
- `REQ-CHAT-6` **ask where** something is available (Claude always looks it up again, gives the latest result with today’s date, and saves it in the app, so the browser shows the same),
- `REQ-CHAT-7` **edit** an item ("change the title to…"; a title change runs the check in 3.2),
- `REQ-CHAT-8` **check again** a movie's title against TMDB ("check Hete again"; as in 3.2). A movie that's already matched keeps its match until I pick another, even if TMDB finds nothing.
- `REQ-CHAT-9` **delete** an item (at once, as in 3.7),
- `REQ-CHAT-10` **undo** Claude's changes in this conversation, one at a time, newest first ("oh no, undo that"), or redo them ("redo that"),
- `REQ-CHAT-11` *(removed: no filters in v1, see section 5)*

`REQ-CHAT-12` Claude changes the list only through these actions, so the same requirements apply as in the browser. Deleting through Claude happens at once, as in the browser. I can ask Claude to undo it; Claude doesn't remind me each time. Claude can undo its own changes only within the same conversation; once I start a new chat, they're permanent. To make this work, each change Claude makes gets a number, which Claude sees in the chat. Claude undoes or redoes a change by giving the app its number. A new chat doesn’t have the numbers from earlier chats, so it can’t undo those changes. Chatting works even when no browser tab is open, as long as my laptop is on, the background program is running and the Claude desktop app is open. Any change, whether made through Claude or in another browser tab, shows up in every open tab within 5 seconds (3.7). Claude always reads the list fresh before answering or making a change, never from what it saw earlier in the chat. Before undoing one of its changes, Claude checks whether the item was changed elsewhere since, by the same rule as Undo in the browser (`REQ-EDIT-7`): an edit can be undone if only other fields changed; an add, delete, move, marking done or moving back can't be undone if any field changed. If it can't be undone, Claude says so and does nothing.

`REQ-CHAT-13` **Warnings.** If the TMDB key is missing or doesn't work, Claude tells me only when that stops something I asked for. If the daily backup didn't reach Google Drive, Claude tells me once in a chat.

## 4. Examples (acceptance criteria)

These become the tests. How to read them:

- Examples are **grouped by requirement**, matching section 3.
- Each has an **ID** (e.g. ORDER-1), so tests and reviews can point to it.
- Each says which requirements or constraints it **covers** (e.g. covers `REQ-ORDER-2`).
- Each is written as **Given** (starting state) / **When** (what I do, sometimes in a few steps) / **Then** (what I see).
- *(slice N)* says which build slice it belongs to (section 7).
- ***(proposed)*** means Claude suggested it and Daniela hasn't approved it yet.
- Each requirement should have a normal case, edge cases and, where relevant, a failure case. Questions that came up are in section 8.

### ADD: adding items (3.1)

**ADD-1: New items go to the bottom** *(slice 1a)* · covers `REQ-ORDER-3`, `REQ-DONE-1`

- **Given** To watch / read is A, B
- **When** I add "Past Lives"
- **Then** the list is A, B, Past Lives

**ADD-2: Type defaults to Movie** *(slice 1a)* · covers `REQ-ADD-1`

- **Given** I don't choose a type
- **When** I add "Past Lives"
- **Then** its type is Movie

**ADD-3: Blank title is refused** *(slice 1a)* · covers `REQ-ADD-1`

- **Given** the title field is empty
- **When** I click Add
- **Then** nothing is added, and the app says a title is needed

**ADD-4: Title of only spaces is refused** *(slice 1a)* · covers `REQ-ADD-1`

- **Given** the title is just spaces
- **When** I click Add
- **Then** nothing is added, the same as ADD-3

**ADD-5: First item on an empty list** *(slice 1a)* · covers `REQ-DONE-1`

- **Given** To watch / read is empty
- **When** I add "Past Lives"
- **Then** it is the only item on the list

**ADD-6: Duplicate, then no** *(slice 1a)* · covers `REQ-ADD-2`

- **Given** "Past Lives" is on To watch / read
- **When** I add "past lives"
- **Then** the app says it's already on To watch / read, and asks if I still want to add it
- **And** when I answer No, nothing is added

**ADD-7: Duplicate on Done, then yes** *(slice 1a)* · covers `REQ-ADD-2`

- **Given** "Past Lives" is on Done
- **When** I add "Past Lives"
- **Then** the app says it's already on Done, and asks if I still want to add it
- **And** when I answer Yes, “Past Lives” is added to the bottom of To watch / read

**ADD-8: Same title, different year is not a duplicate** *(slice 2)* · covers `REQ-ADD-2`

- **Given** "Little Women (1994)", matched in TMDB, is on To watch / read
- **When** I add "Little Women" and pick the 2019 match
- **Then** no duplicate question appears, and "Little Women (2019)" is added

**ADD-9: Notes over the limit are cut** *(slice 1a)* · covers `CON-10`

- **Given** I'm adding "Past Lives"
- **When** I paste a note longer than 10,000 characters and click Add
- **Then** "Past Lives" is added with the first 10,000 characters of the note, and the app warns that notes can be up to 10,000 characters

**ADD-10: The questions come in order** *(slice 2)* · covers `REQ-ADD-2`

- **Given** "Little Women (2019)", matched in TMDB, is on To watch / read
- **When** I add "Little Women"
- **Then** the app first asks which match I mean
- **And** when I pick 2019, it says "Little Women" is already on To watch / read, and asks if I still want to add it

**ADD-11: Closing the tab before answering** *(slice 1a)* · covers `REQ-ADD-2`

- **Given** "Past Lives" is on Done
- **When** I add "Past Lives", and close the tab while the app asks if I still want to add it
- **Then** when I open the app again, "Past Lives" is on Done and also at the bottom of To watch / read

**ADD-12: Title over the limit** *(slice 1a)* · covers `CON-10`

- **Given** I'm adding an item
- **When** I paste a title longer than 300 characters and click Add
- **Then** the item is added with the first 300 characters as its title, and the app warns that titles can be up to 300 characters

**ADD-13** *(removed: an unlikely case, not worth a test)*

**ADD-14: Renaming to a title already on my list** *(slice 1a)* · covers `REQ-ADD-3`

- **Given** the books "Piranesi" and "Piranesy" are on To watch / read
- **When** I change "Piranesy" to "Piranesi"
- **Then** the app says "Piranesi" is already on To watch / read, and asks if I still want to change it
- **And** when I answer Yes, both items are called “Piranesi”

**ADD-15: A movie with no TMDB year is compared by title** *(slice 2)* · covers `REQ-ADD-2`

- **Given** “Heat” is on To watch / read, marked “not verified, TMDB unreachable”, so it has no TMDB year
- **When** I add “Heat” and pick “Heat (1995)”
- **Then** the app says “Heat” is already on To watch / read, and asks if I still want to add it
- **And** when I answer No, nothing is added

**ADD-16: A space at the end doesn’t hide a duplicate** *(slice 1a)* · covers `REQ-ADD-2`

- **Given** “Past Lives” is on To watch / read
- **When** I add “Past Lives “ (with a space at the end)
- **Then** the app says “Past Lives” is already on To watch / read, and asks if I still want to add it
- **And** when I answer Yes, it is added as “Past Lives”, without the space

**ADD-17: Closing the matches box** *(slice 2)* · covers `REQ-ADD-2`, `REQ-TITLE-3`

- **Given** "Heat" is on To watch / read
- **When** I add "Heat" and close the box of matches without choosing
- **Then** the app says "Heat" is already on To watch / read, and asks if I still want to add it
- **And** when I answer No, nothing is added

**ADD-18: Closing the Add form without adding** *(slice 1a)* · covers `REQ-EDIT-3`

- **Given** I typed "Crucible" as the title in the Add form
- **When** I click X, and then open the form again
- **Then** the form is empty, and "Crucible" isn't on my list

### TITLE: title check (3.2)

**TITLE-1: Near-miss title** *(slice 2)* · covers `REQ-TITLE-1`, `REQ-TITLE-3`, `REQ-TITLE-4`

- **Given** I'm adding a movie
- **When** I type "Grand Budapest Hotel"
- **Then** the app offers "The Grand Budapest Hotel (2014)"
- **And** when I pick it, that title, year 2014 and its genre are saved

**TITLE-2: Same title, different years** *(slice 2)* · covers `REQ-TITLE-3`, `REQ-TITLE-4`

- **Given** I'm adding a movie
- **When** I type "Little Women"
- **Then** the app shows several matches, including 2019 and 1994
- **And** when I pick 1994, year 1994 is saved

**TITLE-3: No match** *(slice 2)* · covers `REQ-TITLE-5`

- **Given** I'm adding a movie
- **When** I type a made-up title and no matches are found
- **Then** it is saved as I typed it, with no question about the title, and it is marked "can't find in TMDB"

**TITLE-4: TMDB unreachable** *(slice 2)* · covers `REQ-TITLE-6`, `REQ-TITLE-10`

- **Given** TMDB can't be reached (e.g. no internet)
- **When** I add a movie
- **Then** the app says it couldn't check the title
- **And** it's saved, marked "not verified, TMDB unreachable"

**TITLE-5: No match, year and genre added by me** *(slice 2)* · covers `REQ-TITLE-11`, `REQ-TITLE-14`

- **Given** I'm adding a movie and TMDB finds no match
- **When** I add it with year 2021 and genre "Drama" typed myself
- **Then** it is marked "can't find in TMDB"
- **And** year and genre show "added by me", and where to watch shows "unknown"

**TITLE-6: Changing the title runs the check again** *(slice 2)* · covers `REQ-TITLE-12`

- **Given** "Grand Budapest" is saved, marked "can't find in TMDB"
- **When** I change its title to "Grand Budapest Hotel"
- **Then** the app offers "The Grand Budapest Hotel (2014)"
- **And** when I pick it, the label is removed

**TITLE-7: My year differs from TMDB's** *(slice 2)* · covers `REQ-TITLE-15`

- **Given** I added "The Grand Budapest Hotel" with 2015, and it has no match
- **When** I pick "The Grand Budapest Hotel (2014)"
- **Then** the year is 2014, shown "from TMDB", and the app doesn't ask about 2015

**TITLE-8: My genre differs from TMDB's** *(slice 2)* · covers `REQ-TITLE-15`

- **Given** I typed genre "Adventure" for an unverified movie
- **When** it is verified, and TMDB's genre is "Comedy"
- **Then** my genre stays "Adventure", shown "added by me"
- **And** the app shows "TMDB calls this Comedy", with an option to use it

**TITLE-9: Books aren't checked** *(slice 2)* · covers `REQ-TITLE-16`

- **Given** I'm adding the book "Piranesi"
- **When** I click Add
- **Then** no title check happens, and no verification label is shown

**TITLE-10: Unreachable movie is checked again automatically** *(slice 2)* · covers `REQ-TITLE-7`

- **Given** "Heat" is on my list, marked "not verified, TMDB unreachable"
- **And** TMDB can be reached now
- **When** I use my list (in the browser or through Claude)
- **Then** the app checks "Heat" again without my asking
- **And** if TMDB finds matches, even just one, the label becomes "pick a match", and nothing else changes until I pick

**TITLE-11: No match is not checked again automatically** *(slice 2)* · covers `REQ-TITLE-5`

- **Given** "Hete" is on my list, marked "can't find in TMDB"
- **When** I use my list again
- **Then** the app doesn't check it again, and the label stays

**TITLE-12: A TV show is found too** *(slice 2)* · covers `REQ-TITLE-2`

- **Given** I'm adding a movie
- **When** I type "Dark"
- **Then** the matches include "Dark (2017, TV show)"
- **And** when I pick it, its year is saved as 2017

**TITLE-13: None of the matches is right** *(slice 2)* · covers `REQ-TITLE-3`

- **Given** I'm adding a movie, I type "Heat", and TMDB shows matches
- **When** I choose "None of these"
- **Then** "Heat" is saved as I typed it, marked "can't find in TMDB"

**TITLE-14: Movies from slice 1 are checked** *(slice 2)* · covers `REQ-TITLE-9`

- **Given** "Heat" was added in slice 1 and is marked "not checked yet"
- **And** TMDB can be reached
- **When** I use my list
- **Then** the app checks "Heat", and the label becomes "pick a match" (or "can't find in TMDB" if there is no match)

**TITLE-15: Renamed to a title with no match** *(slice 2)* · covers `REQ-TITLE-13`

- **Given** "Heat" is matched in TMDB, with year 1995 and genre "Crime" from TMDB
- **When** I change its title to "Heet" and TMDB finds no match
- **Then** it is marked "can't find in TMDB", year and genre are blank, and where to watch shows "unknown"

**TITLE-16: Type changed from Movie to Book** *(slice 2)* · covers `REQ-TITLE-13`

- **Given** "Dune" is a movie matched in TMDB, with my note "Anna's favourite"
- **When** I change its type to Book
- **Then** the TMDB year, genre and where to watch are gone, no label is shown, and my note stays

**TITLE-17: Type changed to Movie** *(slice 2)* · covers `REQ-TITLE-13`

- **Given** "Dune" is on my list as a Book
- **When** I change its type to Movie
- **Then** the app searches TMDB for "Dune" and shows the matches
- **And** until I pick one, it is marked "pick a match"

**TITLE-18: The label shows the matches** *(slice 2)* · covers `REQ-TITLE-7`

- **Given** "Heat" is marked "pick a match"
- **When** I click the label
- **Then** the app shows the TMDB matches for "Heat", with their years
- **And** when I pick "Heat (1995)", the label is removed, and year 1995 and its genre are saved, shown "from TMDB"

**TITLE-19: A picked match isn't checked again** *(slice 2)* · covers `REQ-TITLE-8`

- **Given** "Heat (1995)" is matched in TMDB
- **When** I use my list again
- **Then** the app doesn't search TMDB for "Heat" again, and its year and genre stay as they are

**TITLE-20: “Pick a match” isn’t checked automatically** *(slice 2)* · covers `REQ-TITLE-7`

- **Given** “Heat” is marked “pick a match”
- **When** I use my list again
- **Then** the app doesn’t search TMDB for “Heat”, and the label stays
- **And** when I click the label, the app searches TMDB again and shows the matches it finds now

**TITLE-21: All of TMDB’s genres are saved** *(slice 2)* · covers `REQ-TITLE-4`

- **Given** TMDB gives “Heat (1995)” the genres Crime, Drama and Thriller
- **When** I add “Heat” and pick “Heat (1995)”
- **Then** its genre is “Crime, Drama, Thriller”, shown “from TMDB”

**TITLE-22: Renamed, matches not picked yet** *(slice 2)* · covers `REQ-TITLE-13`

- **Given** “Heat” is matched in TMDB, with year 1995 and genre “Crime”
- **When** I change its title to “Casino”, and the app shows matches, but I don’t pick one
- **Then** year 1995 and genre “Crime” are kept, with the warning “These details may be for the old title. Pick a match to update them.”
- **And** when I pick “Casino (1995)”, its year and genre replace them, and the warning is gone

**TITLE-23: A misspelled title** *(slice 2)* · covers `REQ-TITLE-1`

- **Given** I'm adding a movie, and TMDB finds nothing for "Litle Women"
- **When** I add "Litle Women"
- **Then** the app offers "Little Women (2019)"

**TITLE-24: TMDB is busy** *(slice 2)* · covers `REQ-TITLE-6`

- **Given** TMDB says there are too many searches
- **When** I add "Heat", and TMDB answers again a few seconds later
- **Then** the app shows the matches for "Heat" without my doing anything, and it is never marked "not verified, TMDB unreachable"

**TITLE-25: The app stops during a check** *(slice 2)* · covers `REQ-TITLE-9`

- **Given** I added "Heat", and the app stopped before TMDB answered
- **When** I start the app and use my list again
- **Then** "Heat" is on my list, and the app checks it without my asking

**TITLE-26: A typo in a one-word title** *(slice 2)* · covers `REQ-TITLE-1`

- **Given** I'm adding a movie, and TMDB finds nothing for "Oppenhiemer"
- **When** I add "Oppenhiemer"
- **Then** the app offers "Oppenheimer (2023)"

**TITLE-27: A wrong small word** *(slice 2)* · covers `REQ-TITLE-1`

- **Given** I'm adding a movie, and TMDB finds nothing for "Anatomy of the Fall"
- **When** I add "Anatomy of the Fall"
- **Then** the app offers "Anatomy of a Fall (2023)"

**TITLE-28: A title the app can't guess** *(slice 2)* · covers `REQ-TITLE-1`, `REQ-TITLE-5`

- **Given** I'm adding a movie, and neither TMDB nor the app's second try finds a title close to "Wiplash"
- **When** I add "Wiplash"
- **Then** it is saved as "Wiplash", marked "can't find in TMDB", with no question about the title
- **And** the app says "Just so you know, “Wiplash” isn't in TMDB. I saved it anyway. If you change the title, I'll check it again."

**TITLE-29: The card shows the poster** *(slice 2)* · covers `REQ-TITLE-18`

- **Given** TMDB has a poster for "Heat (1995)"
- **When** I add "Heat" and pick "Heat (1995)"
- **Then** its card shows that poster

**TITLE-30: TMDB has no poster** *(slice 2)* · covers `REQ-TITLE-18`

- **Given** TMDB has no poster for "Heat (1995)"
- **When** I add "Heat" and pick "Heat (1995)"
- **Then** the card shows its year, genre and where to watch as usual, and no picture

**TITLE-31: Movies I matched before posters were added** *(slice 2)* · covers `REQ-TITLE-18`

- **Given** "Heat" was matched before the app showed posters
- **When** I open my list after the update
- **Then** the app gets the poster by itself, and the card shows it

**TITLE-32: The poster is saved** *(slice 2)* · covers `REQ-TITLE-18`

- **Given** "Heat" is matched and its card shows a poster
- **When** I open my list again without internet
- **Then** the card still shows the poster

**TITLE-33: The poster goes when the title no longer matches** *(slice 2)* · covers `REQ-TITLE-18`

- **Given** "Heat" is matched and its card shows a poster
- **When** I change its title to one TMDB can't find
- **Then** the poster is gone, like the year and genre from TMDB

**TITLE-34: The poster couldn't be loaded yet** *(slice 2)* · covers `REQ-TITLE-18`

- **Given** I picked "Heat (1995)", but its picture couldn't be loaded
- **When** I look at its card
- **Then** the card shows its year, genre and where to watch as usual
- **And** there is no picture, and no broken-picture icon in its place
- **And** the next time I use my list, the app tries to get the picture again

**TITLE-35: Only one match, with the same title** *(slice 2)* · covers `REQ-TITLE-3`, `REQ-TITLE-4`

- **Given** TMDB's only match for "avatar 5" is "Avatar 5 (2031)"
- **When** I add "avatar 5"
- **Then** it's saved as "Avatar 5", with its year and genre from TMDB, and I'm not asked to pick a match

**TITLE-36: Only one match, with a different title** *(slice 2)* · covers `REQ-TITLE-3`

- **Given** the only match the app finds for "Oppenhiemer" is "Oppenheimer (2023)"
- **When** I add "Oppenhiemer"
- **Then** the app shows the match and asks me to pick it

**TITLE-37: The year I typed shows which match it is** *(slice 2)* · covers `REQ-TITLE-3`, `REQ-TITLE-14`

- **Given** TMDB has several matches for "Oppenheimer", and only one with that title is from 2023
- **When** I add "Oppenheimer" with the year 2023 in the browser
- **Then** that match is picked without asking me, and the year shows "from TMDB"

**TITLE-38: I delete the year** *(slice 3)* · covers `REQ-TITLE-19`

- **Given** Claude added "Oppenheimer" and suggested 2023, and TMDB has several movies with that title
- **When** I delete the year
- **Then** the app shows the matches with their years and asks which one I mean
- **And** if I close the box without picking, the year is still 2023

**TITLE-39: I correct the year, and that one exists** *(slice 2)* · covers `REQ-TITLE-19`

- **Given** "Oppenheimer" on my list is the one from 2023, and TMDB also has an "Oppenheimer" from 1980
- **When** I change the year to 1980
- **Then** the item on my list is now the one from 1980, with its poster, genre and where to watch

**TITLE-40: I change the year, and there's none from that year** *(slice 2)* · covers `REQ-TITLE-19`

- **Given** "Oppenheimer" on my list is the one from 2023, and TMDB has none from 1996
- **When** I change the year to 1996
- **Then** the app asks "TMDB has no “Oppenheimer” from 1996. Are you sure?"
- **And** if I say yes, the year is 1996, with no poster, genre or where to watch; if I say no, it's still the one from 2023

**TITLE-41: TMDB uses another title** *(slice 2)* · covers `REQ-TITLE-3`

- **Given** TMDB calls a movie "Dune" (2021), and lists "Dune: Part One" as another title for it
- **When** I add "Dune: Part One" with the year 2021
- **Then** the app picks it without asking me, and it's saved as "Dune"

**TITLE-42: Same title and year, and one is much more popular** *(slice 2)* · covers `REQ-TITLE-3`

- **Given** TMDB has three movies called "The Odyssey" from 2026, and one is at least 10 times as popular as each of the others
- **When** I add "The Odyssey" with the year 2026
- **Then** the app picks the popular one without asking me

**TITLE-43: Same title and year, and none is much more popular** *(slice 2)* · covers `REQ-TITLE-3`

- **Given** TMDB has two movies called "Heat" from 1986, and they're about equally popular
- **When** I add "Heat" with the year 1986
- **Then** the app shows the matches and asks me to pick

### NUDGE *(removed: the app doesn't ask who recommended an item)*

**NUDGE-1** *(removed)*

**NUDGE-2** *(removed)*

**NUDGE-3** *(removed)*

**NUDGE-4** *(removed)*

**NUDGE-5** *(removed)*

**NUDGE-6** *(removed)*

**NUDGE-7** *(removed)*

### ORDER: my priority (3.5)

**ORDER-1: Move an item up** *(slice 1a)* · covers `REQ-ORDER-2`

- **Given** To watch / read is A, B, C
- **When** I move C up twice
- **Then** the list is C, A, B
- **And** it is still C, A, B after I stop and start the app

**ORDER-2: Move an item down** *(slice 1a)* · covers `REQ-ORDER-2`

- **Given** To watch / read is A, B, C
- **When** I move A down once
- **Then** the list is B, A, C

**ORDER-3: Top item can't go higher** *(slice 1a)* · covers `REQ-ORDER-2`

- **Given** To watch / read is A, B, C
- **When** I try to move A up
- **Then** nothing changes, and no error appears

**ORDER-4: Done list is newest at the bottom** *(slice 1a)* · covers `REQ-ORDER-4`

- **Given** I marked A done yesterday and B done today
- **When** I look at Done
- **Then** B is below A

**ORDER-5: Bottom item can't go lower** *(slice 1a)* · covers `REQ-ORDER-2`

- **Given** To watch / read is A, B, C
- **When** I try to move C down
- **Then** nothing changes, and no error appears

**ORDER-6: Moving in a tab that hasn’t caught up** *(slice 1b)* · covers `REQ-ORDER-2`

- **Given** To watch / read is A, B, C, open in tab 1 and tab 2
- **And** in tab 2 I move C to the top, and tab 1 still shows A, B, C
- **When** in tab 1 I move B up
- **Then** To watch / read is C, B, A, in both tabs

**ORDER-7: Straight to the top or bottom** *(slice 1a)* · covers `REQ-ORDER-2`

- **Given** To watch / read is A, B, C
- **When** I click "Move to top" on C
- **Then** the list is C, A, B
- **And** when I click "Move to bottom" on C, the list is A, B, C again

**ORDER-8: No button that does nothing** *(slice 1a)* · covers `REQ-ORDER-2`

- **Given** To watch / read is A, B, C
- **When** I look at the buttons on each card
- **Then** A has only "Move to bottom", C has only "Move to top", and B has both

**ORDER-9: The item I drop next to is gone** *(slice 1b)* · covers `REQ-ORDER-2`

- **Given** To watch / read is A, B, C in two tabs, and I delete A in tab 2
- **When** in tab 1, which still shows A, I drag B above A
- **Then** the list is B, C, and the app says "A was changed elsewhere. Here's the latest."

### DONE: marking done (3.3)

**DONE-1: Done with rating** *(slice 1a)* · covers `REQ-DONE-2`, `REQ-DONE-3`

- **Given** B is on To watch / read
- **When** I mark B done with rating 4 and "would recommend: yes"
- **Then** B is no longer on To watch / read
- **And** B is on Done, showing rating 4 and "would recommend: yes"

**DONE-2: Done with no extras** *(slice 1a)* · covers `REQ-DONE-3`

- **Given** A is on To watch / read
- **When** I mark A done and add nothing else
- **Then** A moves to Done with today's date, and rating and "would recommend" show as blank

**DONE-3: Move back to To watch / read** *(slice 1a)* · covers `REQ-DONE-4`

- **Given** To watch / read is A, C, and B is on Done
- **When** I move B back to To watch / read
- **Then** To watch / read is A, C, B: a moved-back item goes to the bottom, like a new one

**DONE-4: Rating outside 1–5 is refused** *(slice 1a)* · covers `REQ-DONE-3`, `CON-10`

- **Given** I just marked an item done, and its optional fields are open
- **When** I enter a rating of 0 or 6
- **Then** the app says the rating must be 1 to 5, and the item stays on Done without a rating

**DONE-5: Undo right after marking done** *(slice 1b)* · covers `REQ-EDIT-5`

- **Given** To watch / read is A, B, C
- **When** I mark B done, then click Undo (or press Cmd+Z)
- **Then** To watch / read is A, B, C again, and B is not on Done

**DONE-6** *(removed: the app doesn't ask who recommended an item)*

**DONE-7: A moved-back item keeps its rating, hidden** *(slice 1a)* · covers `REQ-DONE-4`

- **Given** “Heat” is on Done with rating 4
- **When** I move it back to To watch / read
- **Then** “Heat” shows no rating on To watch / read
- **And** when I mark it done again, rating 4 is filled in, and I can change it

**DONE-8: One click is enough** *(slice 1a)* · covers `REQ-DONE-2`, `REQ-DONE-3`

- **Given** To watch / read is A, B, and C is on Done
- **When** I click "Mark as watched" on A, and close the tab without filling anything in
- **Then** when I open the app again, To watch / read is B, and Done is C, A, with today's date on A

**DONE-9: Another date, or none** *(slice 1a)* · covers `REQ-DONE-3`

- **Given** I just marked "Heat" done, and it shows today's date
- **When** I pick 20 December 2026 in the calendar
- **Then** "Heat" shows 20 December 2026
- **And** if I clear the date, "Heat" shows no date

### WATCH: where to watch (3.6)

**WATCH-1: Three countries** *(slice 2)* · covers `REQ-WATCH-1`, `REQ-WATCH-4`, `REQ-WATCH-5`

- **Given** a movie is on Netflix in the UK only
- **When** I look at where to watch it
- **Then** the UK shows Netflix
- **And** Spain and Bulgaria each show "not found"
- **And** each country shows the date it was checked

**WATCH-2: Another country on demand** *(slice 2)* · covers `REQ-WATCH-3`

- **Given** a movie on my list
- **When** I ask about France
- **Then** France's availability is shown, with the date it was checked

**WATCH-3: Refresh** *(slice 2)* · covers `REQ-WATCH-4`

- **Given** where-to-watch was last checked a week ago
- **When** I click refresh
- **Then** the result is looked up again, and the date shows today

**WATCH-4: Refresh fails** *(slice 2)* · covers `REQ-WATCH-4`

- **Given** TMDB can't be reached
- **When** I click refresh
- **Then** the previous result stays, still showing its old date
- **And** the app says the refresh failed

**WATCH-5: JustWatch is credited** *(slice 2)* · covers `REQ-WATCH-6`

- **Given** "Heat" has where-to-watch results
- **When** I look at where to watch it
- **Then** the app credits JustWatch next to the results

**WATCH-6: Streaming by subscription and to rent is shown together** *(slice 2)* · covers `REQ-WATCH-2`

- **Given** in the UK, "Heat" is on Netflix and can be rented on Apple TV
- **When** I look at where to watch it
- **Then** the UK shows both Netflix and Apple TV under streaming, and no options to buy

**WATCH-7: Refresh covers every country shown** *(slice 2)* · covers `REQ-WATCH-4`

- **Given** “Heat” shows where to watch in the United Kingdom, Spain, Bulgaria, and France, which I asked about on demand
- **And** all four were last checked a week ago
- **When** I click refresh
- **Then** all four countries are looked up again, and each date shows today

**WATCH-8: TMDB details older than 6 months are looked up again** *(slice 2)* · covers `REQ-WATCH-4`, `REQ-WATCH-6`

- **Given** “Heat” was matched in TMDB, and its where to watch was last checked 7 months ago
- **When** I open the app
- **Then** the app looks “Heat” up in TMDB again by itself, and where to watch shows today’s date

**WATCH-9: TMDB is credited** *(slice 2)* · covers `REQ-WATCH-6`

- **When** I open the About section
- **Then** it shows the TMDB logo and the line “This product uses the TMDB API but is not endorsed or certified by TMDB.”

**WATCH-10: Old details when TMDB can't be reached** *(slice 2)* · covers `REQ-WATCH-6`

- **Given** "Heat" was matched in TMDB, its details were last checked 7 months ago, and TMDB can't be reached
- **When** I open the app
- **Then** the old details stay, with their old date, and the app says "These details are more than 6 months old. TMDB couldn't be reached to update them."
- **And** when TMDB can be reached and I use my list again, the details are updated, the date shows today, and the message is gone

### EDIT: edit and delete (3.7)

**EDIT-1: Edit a field** *(slice 1a)* · covers `REQ-EDIT-1`, `REQ-EDIT-3`

- **Given** "Past Lives" has no notes
- **When** I add the note "Anna says watch it in a cinema"
- **Then** the note is saved

**EDIT-2: Delete, then undo** *(slice 1b)* · covers `REQ-EDIT-2`, `REQ-EDIT-5`

- **Given** To watch / read is A, B, C
- **When** I delete B, then click Undo (or press Cmd+Z)
- **Then** the list is A, B, C again

**EDIT-3: Delete happens at once** *(slice 1b)* · covers `REQ-EDIT-2`

- **Given** C is on my list
- **When** I delete C
- **Then** C is gone at once, with no confirmation, and the app shows "Deleted C · Undo"

**EDIT-4: Undo ends when the tab closes** *(slice 1b)* · covers `REQ-EDIT-5`

- **Given** I deleted C
- **When** I close the tab and open the app again
- **Then** C is still gone, and Undo is not offered

**EDIT-5: Undo a reorder** *(slice 1b)* · covers `REQ-EDIT-5`

- **Given** To watch / read is A, B, C
- **When** I move C to the top, then click Undo (or press Cmd+Z)
- **Then** the list is A, B, C again

**EDIT-6: Undo an add** *(slice 1b)* · covers `REQ-EDIT-5`

- **Given** To watch / read is A, B
- **When** I add C, then click Undo (or press Cmd+Z)
- **Then** the list is A, B again

**EDIT-7: Undo a text edit** *(slice 1b)* · covers `REQ-EDIT-5`

- **Given** "Past Lives" has the note "watch it in a cinema"
- **When** I change the note to "skip it", leave the field, then click Undo
- **Then** the note is "watch it in a cinema" again

**EDIT-8: Redo** *(slice 1b)* · covers `REQ-EDIT-5`

- **Given** To watch / read is A, B, C
- **When** I delete B, click Undo, then click Redo (or press Cmd+Shift+Z)
- **Then** the list is A, C

**EDIT-9: A new change clears redo** *(slice 1b)* · covers `REQ-EDIT-5`

- **Given** I deleted B and then undid it
- **When** I move C to the top
- **Then** Redo is not offered, and B stays on the list

**EDIT-10: Undo in the browser after a change through Claude** *(slice 3)* · covers `REQ-EDIT-5`

- **Given** To watch / read was A, B, C, and I told Claude "move C to the top"
- **When** I click Undo in the browser
- **Then** nothing changes: C stays at the top, because browser undo only covers browser changes

**EDIT-11: Another tab updates on its own** *(slice 1b)* · covers `REQ-EDIT-6`

- **Given** the app is open in two tabs, and To watch / read is A, B, C
- **When** I delete B in tab 1
- **Then** within 5 seconds tab 2 shows A, C, without me reloading

**EDIT-12** *(removed: its case is now covered by EDIT-22)*

**EDIT-13: Editing an item deleted in another tab** *(slice 1b)* · covers `REQ-EDIT-6`

- **Given** the app is open in two tabs, and To watch / read is A, B, C
- **When** I delete B in tab 1, and before tab 2 updates, I change B's note in tab 2
- **Then** while I'm typing, tab 2 says "This item was deleted elsewhere. The text you're typing won't be saved. Copy it now if you want to keep it."
- **And** when I leave the field, B disappears from tab 2, and my note text is shown in a grey box with a Copy button

**EDIT-14: Clearing an item's title** *(slice 1a)* · covers `REQ-EDIT-4`

- **Given** "Heat" is on my list
- **When** I delete all the text in its title and leave the field
- **Then** the title is "Heat" again, and the app says a title is needed

**EDIT-15: Undo two edits in a row** *(slice 1b)* · covers `REQ-EDIT-5`

- **Given** Heat's note was "Old", and in the browser I changed it to "Ben" and then to "Anna"
- **When** I press Cmd+Z
- **Then** Heat's note is "Ben"
- **And** when I press Cmd+Z again, it is "Old"

**EDIT-16: Undo after Claude changed a different item** *(slice 3)* · covers `REQ-EDIT-5`, `REQ-EDIT-7`

- **Given** in the browser I changed Heat's note from "Old" to "Ben", and then Claude changed Dune's note
- **When** I press Cmd+Z in the browser
- **Then** Heat's note is "Old", and Dune keeps Claude's note

**EDIT-17: Undo after Claude changed the same item** *(slice 3)* · covers `REQ-EDIT-7`

- **Given** in the browser I changed Dune's note from "Short" to "Long", then Heat's note from "Old" to "Ben", and then Claude changed Heat's note to "Anna"
- **When** I press Cmd+Z in the browser
- **Then** Heat's note is still "Anna", and the app says "Can't undo your edit to Heat: Claude changed it since", with a button "Undo my earlier edit to Dune instead"
- **And** when I press Cmd+Z again, nothing changes and the same message shows
- **And** when I click the button, Dune's note is "Short", and Heat's note is still "Anna"

**EDIT-18: Undo before the browser shows Claude's change** *(slice 3)* · covers `REQ-EDIT-7`

- **Given** in the browser I changed Heat's note from "Old" to "Ben", then Claude changed it to "Anna", and the browser still shows "Ben"
- **When** I press Cmd+Z in the browser
- **Then** the browser shows "Anna", and the app says "Can't undo your edit to Heat: Claude changed it since"

**EDIT-19: Changes to different fields are both saved** *(slice 3)* · covers `REQ-EDIT-6`

- **Given** I'm typing "Anna loved it" in Heat's note in the browser
- **When** Claude changes Heat's genre to "Thriller", and then I leave the field
- **Then** Heat's note is "Anna loved it" and its genre is "Thriller", with no message

**EDIT-20: Another tab changes the field I'm typing in** *(slice 1b)* · covers `REQ-EDIT-6`

- **Given** the app is open in two tabs, Heat's note is "Old", and I'm typing "Anna loved it" in Heat's note in tab 2
- **When** I change Heat's note to "Ben's pick" in tab 1, and then leave the field in tab 2
- **Then** while I was typing in tab 2, the app said "This note was just changed in another tab. The text you're typing here won't be saved. Copy it now if you want to keep it."
- **And** after I leave the field, tab 2 shows the note "Ben's pick", and "Anna loved it" is shown in a grey box with a Copy button

**EDIT-21: Undo works when Claude changed a different field** *(slice 3)* · covers `REQ-EDIT-7`

- **Given** in the browser I changed Heat's note from "Old" to "Ben", and then Claude changed Heat's genre to "Thriller"
- **When** I press Cmd+Z in the browser
- **Then** Heat's note is "Old", and its genre stays "Thriller"

**EDIT-22: Claude changes the field I'm typing in** *(slice 3)* · covers `REQ-EDIT-6`

- **Given** Heat's note is "Old", and I'm typing "Anna loved it" in Heat's note in the browser
- **When** Claude changes Heat's note to "Ben's pick", and then I leave the field
- **Then** while I was typing, the app said "Claude just changed this note. The text you're typing here won't be saved. Copy it now if you want to keep it."
- **And** after I leave the field, the note is "Ben's pick", and "Anna loved it" is shown in a grey box with a Copy button

**EDIT-23: Moving an item that changed elsewhere** *(slice 3)* · covers `REQ-EDIT-6`

- **Given** the browser shows Heat on To watch / read, and Claude has just marked Heat done, but the browser hasn't updated yet
- **When** I move Heat up in the browser
- **Then** nothing moves, the browser shows Heat on Done, and the app says "Heat was changed elsewhere. Here's the latest."

**EDIT-24: Undo an add after Claude changed the item** *(slice 3)* · covers `REQ-EDIT-7`

- **Given** in the browser I added Heat, and then Claude changed Heat's note to "Anna's pick"
- **When** I press Cmd+Z in the browser
- **Then** Heat stays on my list with Claude's note, and the app says "Can't undo adding Heat: Claude changed it since."

**EDIT-25: Undo remembers the last 100 changes** *(slice 1b)* · covers `REQ-EDIT-5`

- **Given** in this tab I changed Heat's note 101 times: from "0" to "1", then to "2", and so on up to "101"
- **When** I press Cmd+Z 100 times
- **Then** Heat's note is "1"
- **And** when I press Cmd+Z again, nothing changes, and the app says "Nothing more to undo: only your last 100 changes are kept."

**EDIT-26: Each tab undoes only its own changes** *(slice 1b)* · covers `REQ-EDIT-5`

- **Given** the app is open in two tabs. In tab 1 I changed Heat's note from "Old" to "Ben", then in tab 2 I changed Dune's note from "Short" to "Long"
- **When** I press Cmd+Z in tab 1
- **Then** Heat's note is "Old", and Dune's note is still "Long"
- **And** when I press Cmd+Z in tab 2, Dune's note is "Short"

**EDIT-27: Undoing a move after other items moved** *(slice 1b)* · covers `REQ-EDIT-5`

- **Given** the app is open in two tabs, and To watch / read is A, B, C, D
- **When** I move D to the top in tab 1 (D, A, B, C), then move A to the bottom in tab 2 (D, B, C, A), then press Cmd+Z in tab 1
- **Then** the list is B, C, D, A: D goes back just below C, the item that was above it before

**EDIT-28: Undo says what it undid** *(slice 1b)* · covers `REQ-EDIT-5`

- **Given** I deleted "Heat"
- **When** I press Cmd+Z
- **Then** Heat is back, and the app names the change it undid, e.g. "Undid: deleted Heat"

**EDIT-29: A too-long title edit is cut** *(slice 1a)* · covers `CON-10`

- **Given** "Heat" is on my list
- **When** I paste a title longer than 300 characters into its title and leave the field
- **Then** the title is the first 300 characters I pasted, and the app warns that titles can be up to 300 characters

**EDIT-30: A year in the future** *(slice 1a)* · covers `CON-10`

- **Given** "Dune: Part Three" is on my list as a movie not matched in TMDB, with no year, and it's 2026
- **When** I type the year 2028 and leave the field
- **Then** the app asks "This year is in the future. Are you sure?"
- **And** when I answer Yes, the year is 2028, shown "added by me"

**EDIT-31: A year that isn't a number** *(slice 1a)* · covers `CON-10`

- **Given** "Piranesi" is on my list with no year
- **When** I type "abc" as its year and leave the field
- **Then** the year is saved as “abc”, and the app warns that the year isn’t a whole number

**EDIT-32: Undo brings back a duplicate without asking** *(slice 1b)* · covers `REQ-EDIT-5`

- **Given** in tab 1 I deleted “Heat”
- **And** then in tab 2 I added “Heat” again
- **When** in tab 1 I click Undo
- **Then** “Heat” is on To watch / read twice, and the app doesn’t ask anything

**EDIT-33: Undo when the item above is gone** *(slice 1b)* · covers `REQ-EDIT-5`

- **Given** To watch / read is A, B, C, and in tab 1 I move C to the top: C, A, B
- **And** in tab 2 I delete B
- **When** in tab 1 I click Undo
- **Then** To watch / read is A, C

**EDIT-34: Cmd+Z in a field I haven't typed in** *(slice 1b)* · covers `REQ-EDIT-5`

- **Given** I changed Heat's genre from "Crime" to "Drama" and pressed Tab, so the cursor is in the next field
- **When** I press Cmd+Z without typing anything
- **Then** Heat's genre is "Crime" again

**EDIT-35: The Edit form closes when I'm finished** *(slice 2)* · covers `REQ-EDIT-8`

- **Given** I clicked Edit on "RoboCop"
- **When** I change the title to "Helsig" and press Enter
- **Then** the title is saved, and the card is back to its normal size, without the form

### DATA: saving and backup (section 6)

**DATA-1: Survives a restart** *(slice 1a)* · covers `CON-3`

- **Given** I added A, B, C
- **When** I stop the app and start it again
- **Then** A, B, C are there, in the same order

**DATA-2: One backup a day** *(slice 1b)* · covers `CON-6`

- **Given** the Google Drive backup folder exists
- **When** I use my list for the first time today, in the browser or through Claude
- **Then** a new backup copy appears in that folder
- **And** using my list again later today makes no new copy

**DATA-3: Only the last 10 backups are kept** *(slice 1b)* · covers `CON-6`

- **Given** the backup folder has 10 copies
- **When** a new backup is made
- **Then** the oldest copy is removed, leaving 10

**DATA-4: My list never goes to GitHub** *(slice 1a)* · covers `CON-4`

- **Given** I've added items
- **When** I look in the project folder
- **Then** there is no list data in it

**DATA-5: Missing backup folder is created** *(slice 1b)* · covers `CON-7`

- **Given** Google Drive is available, but the backup folder in it doesn't exist
- **When** the daily backup runs
- **Then** the app creates the folder and saves the copy in it
- **And** no warning appears

**DATA-6: Google Drive unavailable** *(slice 1b)* · covers `CON-7`

- **Given** Google Drive can't be reached (e.g. the Drive app isn't running, so its folder is missing)
- **When** the daily backup runs
- **Then** the app works as usual
- **And** the backup is saved in a folder on my laptop, and the app warns "Backed up on this laptop only" and says why

**DATA-7: Disk full** *(slice 1a)* · covers `CON-10`

- **Given** the laptop's disk is full
- **When** I add or change an item
- **Then** the app says it couldn't save because the disk is full
- **And** everything saved before is still there

**DATA-8: Google Drive comes back** *(slice 1b)* · covers `CON-7`

- **Given** today's backup was saved on my laptop only, because Google Drive wasn't available
- **And** Google Drive is available now
- **When** I use my list again today
- **Then** a backup copy appears in the Google Drive backup folder, and no warning appears

**DATA-9: Restore a backup** *(slice 1b)* · covers `CON-8`

- **Given** the list is A, B, C, and yesterday's backup has A, B
- **When** I stop the app, run the restore command and pick yesterday's backup
- **Then** after I start the app, the list is A, B
- **And** the replaced database file is kept, renamed

**DATA-10: Only this laptop can reach the app** *(slice 1b)* · covers `CON-5`

- **Given** the app is running on my laptop
- **When** another device on the same Wi-Fi tries to open it
- **Then** it can't connect

**DATA-11: Other websites can't change my list** *(slice 1b)* · covers `CON-5`

- **Given** the app is running, and another website is open in my browser
- **When** that website tries to send a change to the app
- **Then** the app refuses it, and my list doesn't change

**DATA-12: The TMDB key never goes to GitHub** *(slice 2)* · covers `CON-5`

- **Given** I've set up my TMDB key
- **When** I look at what is in the GitHub repository
- **Then** the key is not there

**DATA-13: The app starts on its own** *(slice 1b)* · covers `CON-1`

- **Given** my list has A, B, C
- **When** I restart the laptop, log in and open the app from my bookmark
- **Then** the app opens and shows A, B, C, without me starting anything

**DATA-14: No backup possible** *(slice 1b)* · covers `CON-7`

- **Given** the backup can't be saved in Google Drive or on my laptop
- **When** the daily backup runs
- **Then** the app works as usual, warns "Couldn't back up today" and says why
- **And** it tries again the next time I use my list

### CHAT: through Claude (3.8)

**CHAT-1: Add with an ambiguous title** *(slice 3)* · covers `REQ-CHAT-1`, `REQ-TITLE-17`

- **Given** I'm chatting with Claude
- **When** I say "add Little Women, Anna recommended it"
- **Then** Claude shows the matches with their years and asks which one I mean
- **And** when I answer "the 1994 one", it is added at the bottom, recommended by Anna

**CHAT-2: What's next** *(slice 3)* · covers `REQ-CHAT-2`, `REQ-ORDER-1`

- **Given** To watch / read is A, B, C
- **When** I ask Claude "what's next on my list?"
- **Then** Claude says A

**CHAT-3: Mark done** *(slice 3)* · covers `REQ-CHAT-3`

- **Given** A is on To watch / read
- **When** I tell Claude "I watched A, 4 stars"
- **Then** A moves to Done with rating 4

**CHAT-4: Reorder** *(slice 3)* · covers `REQ-CHAT-5`

- **Given** To watch / read is A, B, C
- **When** I tell Claude "move C to the top"
- **Then** the list is C, A, B

**CHAT-5: Delete through Claude happens at once** *(slice 3)* · covers `REQ-CHAT-9`, `REQ-CHAT-12`

- **Given** C is on my list
- **When** I tell Claude "delete C"
- **Then** C is deleted at once, with no confirmation question and no reminder about undo

**CHAT-6: Undo a reorder through Claude** *(slice 3)* · covers `REQ-CHAT-10`

- **Given** To watch / read was A, B, C, and I told Claude "move C to the top"
- **When** I tell Claude "oh no, undo that"
- **Then** the list is A, B, C again

**CHAT-7: Undelete through Claude** *(slice 3)* · covers `REQ-CHAT-10`

- **Given** To watch / read was A, B, C, and I told Claude "delete B"
- **When** I tell Claude "no, don't delete it" (or "undelete B")
- **Then** the list is A, B, C again

**CHAT-8** *(removed: REQ-CHAT-11 was removed)*

**CHAT-9: Browser shows Claude's changes** *(slice 3)* · covers `REQ-EDIT-6`

- **Given** the app is open in a browser tab, showing To watch / read as A, B
- **When** I tell Claude "add Past Lives"
- **Then** within 5 seconds the browser shows A, B, Past Lives, without me reloading

**CHAT-10: Works with no tab open** *(slice 3)* · covers `REQ-CHAT-12`

- **Given** no browser tab with the app is open
- **When** I tell Claude "add Past Lives"
- **Then** it is added, and it's there when I next open the app in the browser

**CHAT-11: Claude's undo ends with the conversation** *(slice 3)* · covers `REQ-CHAT-12`

- **Given** I told Claude "delete B", then started a new chat
- **When** I tell Claude "undo that"
- **Then** Claude says it can't undo changes from an earlier conversation, and B stays deleted

**CHAT-12: Redo through Claude** *(slice 3)* · covers `REQ-CHAT-10`

- **Given** To watch / read was A, B, C, I told Claude "delete B", then "oh no, undo that"
- **When** I tell Claude "redo that"
- **Then** B is deleted again, and the list is A, C

**CHAT-13: Claude sees browser changes** *(slice 3)* · covers `REQ-CHAT-12`

- **Given** Claude showed me To watch / read as A, B, C, and then I deleted B in the browser
- **When** I ask Claude "what's on my list?"
- **Then** Claude says A, C

**CHAT-14: Claude won't undo over a browser change** *(slice 3)* · covers `REQ-CHAT-12`

- **Given** I told Claude "move C to the top", then deleted C in the browser
- **When** I tell Claude "undo that"
- **Then** Claude says C has changed since, and does nothing: C stays deleted

**CHAT-15: Duplicate check uses the latest list** *(slice 3)* · covers `REQ-CHAT-12`, `REQ-ADD-2`

- **Given** Claude told me "Past Lives" isn't on my list, and then I added it in the browser
- **When** I tell Claude "add Past Lives"
- **Then** Claude says it's already on To watch / read and asks if I still want to add it

**CHAT-16** *(removed: Claude doesn't ask who recommended an item)*

**CHAT-17: Check a title again through Claude** *(slice 3)* · covers `REQ-CHAT-8`

- **Given** "Hete" is on my list, marked "can't find in TMDB"
- **When** I ask Claude to check it again
- **Then** the check runs, as when I change the title (TITLE-6)

**CHAT-18: Move back through Claude** *(slice 3)* · covers `REQ-CHAT-4`

- **Given** To watch / read is A, C, and B is on Done
- **When** I tell Claude "I didn't actually finish B"
- **Then** To watch / read is A, C, B

**CHAT-19: Where to watch through Claude** *(slice 3)* · covers `REQ-CHAT-6`

- **Given** where to watch "Heat" was last checked on 1 December
- **When** I ask Claude "where can I watch Heat?"
- **Then** Claude looks them up again and gives the latest results, dated today, and the browser shows the same results
- **And** when I ask "what about France?", and France hasn't been looked up before, Claude looks it up and gives today's date

**CHAT-20: Edit through Claude** *(slice 3)* · covers `REQ-CHAT-7`

- **Given** "Heat" has no note
- **When** I tell Claude "add a note to Heat: Anna's favourite"
- **Then** Heat's note is "Anna's favourite"

**CHAT-21: Not answering Claude's questions** *(slice 3)* · covers `REQ-ADD-2`

- **Given** I told Claude "add Little Women", and Claude asked which match I mean
- **When** I don't answer, and start a new chat
- **Then** "Little Women" is on my list, marked “pick a match”

**CHAT-22: Claude won't undo a move after I changed the item** *(slice 3)* · covers `REQ-CHAT-12`

- **Given** I told Claude "move Heat to the top", then changed Heat's note in the browser
- **When** I tell Claude "undo that"
- **Then** Claude says Heat has changed since, and does nothing: Heat stays at the top, with my note

**CHAT-23: Checking a matched movie again, without picking** *(slice 3)* · covers `REQ-CHAT-8`

- **Given** "Heat (1995)" is matched in TMDB
- **When** I ask Claude to check it again, and I don't pick a match, or TMDB finds nothing
- **Then** Heat keeps its match and its details, with no label

**CHAT-24: Not answering about a future year** *(slice 3)* · covers `REQ-ADD-2`

- **Given** I told Claude to add a book with a year in the future, and Claude asked if I'm sure
- **When** I don't answer
- **Then** the book is on my list, without a year

**CHAT-25: The TMDB key doesn't work** *(slice 3)* · covers `REQ-CHAT-13`

- **Given** the TMDB key is missing or doesn't work
- **When** I ask Claude where to watch Heat
- **Then** Claude says it couldn't look it up, and how to save the key again
- **And** when I ask what's on my list, Claude doesn't mention the key

**CHAT-26: Claude suggests the year** *(slice 3)* · covers `REQ-TITLE-3`, `REQ-TITLE-14`

- **Given** TMDB has several matches for "Oppenheimer", and only one with that title is from 2023
- **When** I ask Claude to add "Oppenheimer" without giving a year, and Claude suggests 2023
- **Then** that match is picked, and the year shows "suggested by Claude"
- **And** when I answer "Right year?" with Yes, the year shows "from TMDB"
- **And** when I answer No, I can pick another match

**CHAT-27: Claude adds movies from a file** *(slice 3)* · covers `REQ-CHAT-1`, `REQ-TITLE-14`

- **Given** my file says "Oppenheimer (2023)", and TMDB has that movie with the same year
- **When** I ask Claude to add the movies from my file
- **Then** "Oppenheimer" is matched, and its year shows "from TMDB"

## 5. Not in v1 (later)

- **Phone access.** Needs the app hosted online plus sign-in, a real step up in security work. (Chatting with Claude from the phone depends on this too.)
- **Version history.** No Google Docs-style history of past versions; undo only works until the tab closes (3.7). Probably overkill, maybe never.
- **Lookups for books, videos and podcasts.** In v1 only movies are checked against TMDB (3.2); everything else is saved as typed. Later, for example: check book titles against a book database, and show where to buy or borrow a book. In v1, where to watch is for movies only.
- **Separate book list.** Planned as slice 4, the first slice of v2. Books get their own list, so books and movies aren't mixed. The app checks book titles and shows covers from a book database, e.g. Open Library. The details aren't decided yet: slice 4 gets its own requirements and examples before it's built.
- **Original title.** For movies not in English, also show the original title in its original language (TMDB already has it). Maybe a later slice, or v2.
- **Search and filters**, in the browser or through Claude, e.g. "everything Anna recommended". Not in v1.
- **Remembering the position of done items.** Undo right after marking done puts an item back exactly where it was, but moving it back from Done puts it at the bottom (3.3). Fine for now; revisit if it gets annoying.
- **Restore button in the app.** In v1, restoring a backup uses a command (section 6).
- **Length.** How long an item is, to help me pick something that fits the time I have: running time for a movie; seasons, episodes per season and episode length for a TV show. Movies and TV shows could get it from TMDB; I could type it for anything, and change it any time.
- **Main actors and director.** Show a movie’s main actors and its director on its card (TMDB already has them). Some future version.
- **Help picking what to watch or read.** The app doesn’t pick or suggest for me, and doesn’t show a description of what an item is about. I look at my list and decide myself.
- **Claude’s undo across chats.** In v1, a chat can undo only its own changes (3.8). Fine for now; revisit if it gets annoying.
- **Posters in the chat.** Claude shows a movie's details as text. Posters show only in the browser. Maybe later.
- **Refreshing where to watch for every movie at once.** In v1, it’s looked up again one movie at a time, when I click refresh or ask Claude (3.6).
- **Better guessing of movie titles.** In v1, the app finds a misspelled title only by leaving out a word or searching for the beginning of its longest word (3.2), so it misses some, e.g. “Wiplash” for “Whiplash”. Later: whenever a person could guess which movie I mean, despite wrong letters or missing small words, the app finds it too, as Google does.
- **Hiding some items.** Keep certain items on my list, e.g. adult titles, but hide them when I share the list with someone. Maybe later.

## 6. Constraints

Each constraint has an ID, e.g. `CON-3`, like the requirements in section 3.

- `CON-1` **Runs on my laptop**, opened in a web browser. A background program holds my list and is the only thing that reads or changes it; the browser and Claude both go through it. It starts by itself when I log in to the laptop, and I open the app from a browser bookmark. I only stop it to restore a backup or update the app.
- `CON-2` **Written in TypeScript.**

  One language for both the browser screens and the logic behind them. Types catch many mistakes before the code runs, which matters when AI writes most of it. The TMDB, Claude and testing tools all support it well.
- `CON-3` **Data lives in a small database: SQLite.** A real database that is a single file on the laptop. No separate database server to install or run.
- `CON-4` **My list stays private.** The database file is **not** in the project folder and **never** goes to GitHub. Only the code and this spec do. Two outside services see parts of my list: Claude sees the items it reads or changes when I chat, and TMDB sees the titles I look up.
- `CON-5` **Locked to my laptop.** The background program accepts connections only from this laptop, never from other devices on the network. It refuses requests from other websites open in my browser, so websites can't read or change my list. Other programs on my laptop could still reach it, as with most local apps; for a personal app, that's an accepted risk. The TMDB key is kept out of the code and never goes to GitHub. The TMDB key is kept in the macOS Keychain. I save it with `npm run save-tmdb-key`. If it's missing or TMDB refuses it, the app says “The TMDB key is missing or doesn't work. Save it again with: npm run save-tmdb-key”.
- `CON-6` **Automatic backup, nothing to remember.** The app copies the database to a backup folder in my Google Drive, once a day (the first time I use my list that day, in the browser or through Claude), keeping the last 10 copies. Older copies are deleted automatically. Each backup is made safely while the app runs, never a half-written copy. The live database itself is **not** kept in Google Drive.
- `CON-7` **If Google Drive isn't available** or the backup to it fails, the app saves the backup in a folder on my laptop instead (outside the project folder, like the database), also keeping the last 10 copies, and warns me, saying why: "Backed up on this laptop only: Google Drive isn't available." Once Drive is available again, the app backs up there the next time I use my list, even if it already made a laptop backup that day. If only the app's backup folder inside Drive is missing, the app creates it; it never creates the Google Drive folder itself. The app can only check that the copy reached the Google Drive folder on my laptop; uploading it to the cloud is Google Drive's job.
- `CON-8` **Restoring a backup** uses a restore command, so I never copy database files by hand:
  1. Stop the app.
  2. Run the restore command (e.g. `npm run restore`). It lists the backups with their dates, from Google Drive and from the laptop.
  3. Pick one. The command renames the current database file to keep it, then puts the backup in its place. It replaces the whole database, including any working files SQLite keeps next to it.
  4. Start the app and check the list.

  Anything changed after that backup is lost, but the replaced file is kept in case I need something from it. A restore also clears all undo history, in every tab and for Claude, and open tabs reload with the restored list.
- `CON-9` **Every change is checked automatically:** type checker, linter and tests run on every push via GitHub Actions, and GitHub blocks merging a change into `main` unless they pass.
- `CON-10` **Limits**, to catch mistakes such as pasting a whole web page into a note: title 300 characters, recommender 100, genre 100, link 2,000, notes 10,000 (about 1,500 words). Text that is too long is cut to the limit, the rest of the change is saved, and the app warns me about the limit. A rating outside 1 to 5 is refused: the rest of the change is saved, and the app says the rating must be 1 to 5. If the item already had a rating, that rating stays. A title over 300 characters is cut like any other field; only a blank title stops Add. The year is saved as I type it, with no earliest year, because books can be very old; if it isn’t a whole number, the app warns me but keeps it. If I type a year after the current year, the app asks when I leave the field: "This year is in the future. Are you sure?" Yes → the year is saved (e.g. a movie that's still being made). No → it isn't saved, and I can correct it. Years filled in from TMDB aren't asked about. No limit on the number of items. If the disk fills up, the app says it couldn't save and keeps everything already saved.

## 7. Build plan

| Slice | What | Done when |
| --- | --- | --- |
| 0 | Project setup: TypeScript, linter, test runner, GitHub Actions | `npm test` runs in CI and passes |
| 1a | Core list in the browser: add, edit, delete, priority order, mark done and move back, SQLite | All *(slice 1a)* examples pass |
| 1b | Undo and redo, live updates across tabs and clashing changes, backup and restore, security, starting at login | All *(slice 1b)* examples pass |
| 2 | TMDB: title check, year, genre, where to watch in 3 countries + on demand | All *(slice 2)* examples pass |
| 3 | Chatting with Claude: everything in 3.8 | All *(slice 3)* examples pass |

**Status.** Slices 0 to 3 are done, so v1 is finished (27 December 2026).

**Testing the chat examples.** The actions Claude uses are tested automatically, like the rest of the app. What Claude says and asks in a chat depends on Claude itself, so I check the slice 3 examples by hand before slice 3 counts as done.

**Real data waits for slice 1b.** In 1a, a delete can't be undone and there are no backups yet, so I use only test items until 1b is done.

## 8. Open questions

The text marks each one where it applies, e.g. **[OPEN Q4]**. Until a question is answered, that part isn't built: whoever builds it asks instead of guessing. Each question says which slice it blocks. Suggested answers are ***(proposed)*** until Daniela approves them.

**To decide**

Nothing left to decide.

**To find out** (before slice 2, unless it says otherwise)

Nothing left to find out.

**Decided** (kept for the record):

1. **App display name.** Decided: the app is called “Movies and Books Ideas”.

2) **Where to watch for non-movies.** Decided: not in v1. Where to watch is for movies only; books, videos, podcasts and other items are saved as typed (section 5).

3. **Cinema listings.** Decided: TMDB has no cinema listings, so the app shows no cinema (`REQ-WATCH-2`). For cinema, I ask Claude in a chat, and it searches the web itself. Nothing to build.

4. **Bulgaria coverage.** Decided: good enough. Checked on 19 December 2026: TMDB had the right service for 47 of 48 titles known to be on Netflix or HBO Max in Bulgaria.

5) **TMDB terms of use.** Decided: read. They allow this app, free, for personal non-commercial use, if the app credits TMDB and keeps no TMDB data longer than 6 months. Both are in `REQ-WATCH-6`. They don't allow using TMDB with AI apps, which chatting with Claude (slice 3) does. Daniela accepted this risk on 25 December 2026.

6. **Blocking failing merges.** Decided: yes. The repository is public since 26 December 2026, so GitHub can do it for free. A change can't be merged until its checks pass (`CON-9`).

7) **Editing done details.** Decided: yes. The date I watched it, the rating and "would recommend" are in the 3.1 field table, and I can change them later like any field I fill in; the rating stays 1 to 5.
8) **Duplicates other than adding.** Decided: the app asks, as when adding; No cancels the change (`REQ-ADD-3`).
9) **Matched and unmatched movies.** Is a matched "Heat (1995)" a duplicate of an unmatched "Heat" I typed, which has no TMDB year? Decided: yes. When either one has no TMDB year, only titles are compared, and I decide (`REQ-ADD-2`).
10) **"Pick a match".** Is a movie with this label checked again automatically when I use my list, like "TMDB unreachable" (`REQ-TITLE-7`)? Decided: no. When I click the label, the app searches TMDB again, so the matches are up to date (`REQ-TITLE-7`).
11) **Nudge and undo.** If I answer or skip the nudge while adding an item or marking it done, and then undo, what comes back? Decided: answering or skipping is part of the same change, so undo takes it back too, and the app asks again the next time. *(No longer applies: the nudge was removed.)*
12) **Limits for year and genre.** Decided: genre 100 characters; the year is saved as I type it, with a warning if it isn’t a whole number, and a future year I type is saved only after I confirm it (`CON-10`).

- **Duplicates.** Resolved: the app says where it already is and asks; I decide (3.1, ADD-6, ADD-7). If I add a movie that's already on To watch / read (or on Done), should the app warn me, refuse, or just add it?
- **Undo position.** Resolved: Undo restores the exact position (DONE-5); moving back later goes to the bottom (DONE-3). When an item moves back from Done (DONE-3), does it go to the bottom of To watch / read, or back to where it was?
- **Editing a title.** Resolved: yes, the check runs again whenever the title changes (3.2).
- **Title check for other types.** Resolved: only movies are checked; other types are saved as typed, with no label (3.2).
