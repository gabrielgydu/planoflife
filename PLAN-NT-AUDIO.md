# Plan: listen to the New Testament inside the reader

Written 2026-12-25.

**Status:** built, reviewed and shipped on 26 December 2026.

What is left is Gabriel's own check on the iPhone: the three points under "What cannot be checked without the iPhone".

## State

1. The audio is exported, verified and live: 538 files, 422.8 MB, 19.56 hours, 7,953 verses, at `https://gabrielschutz.de/planoflife-nt-audio/v1/` (repository `gabrielgydu/planoflife-nt-audio`, commit `5d431e3`).
2. The export script is committed in `~/development/audiobook-tts` (`b0e994a`: `nt_export.py`, `tests/test_nt_export.py`).
3. The app side is on `master`: the lists, the session planner, the cache, the player, the hook, the button, the timer credit and the warm-up.
4. Checks on 26 December: `tsc -b` clean; plan tests 15 of 15 on the real lists; player tests 37 of 37; `scripts/nt/e2e-audio.mjs` "all passed" in Chromium on the built app with the live audio, two whole sessions in real time included; the same flows in WebKit in a Playwright container.
5. A reviewer that did not write the code found no blocker; its findings 1, 2 and 4 are fixed (the bookmark is saved about every 30 s during playback; late audio no longer pulls the page back; "previous" during a book's title repeats it).

**Known and left:**

- A day view left open overnight still counts as yesterday, so listening the next morning credits yesterday's timer. This is older than the audio and also affects the countdown and the checkmark.
- A very small scroll back during playback may not count as scrolling away.
- `index.html` links an `apple-touch-icon.png` that is not in `public/`.
- Merging `spend/pol-nt-20261208` will conflict in `NovoTestamentoView.tsx` at the bottom-left container, which now holds the audio button and the timer.

## Goal

In "Leitura do Novo Testamento" a button plays the reading aloud from the verse at the top of the screen, for about five minutes, in the voice of the recorded library (`~/development/audiobook-tts`, 18.9 hours, finished 25 December).

The app plays the recorded files one after the other, as a playlist.

Nothing is joined on a server and nothing is generated on demand: the files are static, and the app only needs a list of where each verse starts.

The next five to seven minutes of audio are fetched ahead and kept on the device, so that the button answers at once and the app never downloads the whole recording.

## Decisions taken while Gabriel was away

Each one has a default that he can overturn; the last column says what that would cost.

| # | Question | Taken | To change it |
|---|---|---|---|
| 1 | One file per verse, or the recorded chunks? | **The recorded chunks**: 511 files of about two minutes, each inside one chapter, plus the second at which every verse starts. <br> A session is still a playlist of whole files, 0.8 s apart. <br> One file per verse would mean 7,953 files, 40 to 60 requests for five minutes, a stall between every two verses on the iPhone, and 51 verses that have no clean pause to cut at. | A new export and a new player. |
| 2 | Where do the files live? | **Their own public repository, `gabrielgydu/planoflife-nt-audio`, on GitHub Pages**: `https://gabrielschutz.de/planoflife-nt-audio/v1/`. <br> In the app's repository, 425 MB would ride in every clone and every deploy. <br> The text of the same translation is already public in the app's repository. | Move the folder and change `NT_AUDIO_BASE`; deleting the repository removes the audio from the web. |
| 3 | Format? | **MP3, 48 kbit/s, mono, 24 kHz, constant bitrate.** <br> Every browser plays it, and a constant bitrate makes a jump to a verse exact. <br> The whole New Testament is about 425 MB; five minutes are about 1.8 MB. | Run the export again with another `--bitrate`. |
| 4 | How long is a session? | **Never under 5:00.** <br> It ends after the first verse that ends a sentence at or after 5:00; when the chapter ends before 7:00, it ends with the chapter. | Two numbers in `plan.ts`. |
| 5 | Does listening count as the day's reading? | **Yes.** <br> Time listened is added to the day's five-minute timer, also with the screen locked, so five minutes of audio check the practice off as five minutes of reading do. | One call in `useNtAudio.ts`. |
| 6 | Does the bookmark move? | **Yes, it follows the audio**, and when a session ends it stands on the first verse not yet heard, so the next session continues there. | The same hook. |
| 7 | A spoken opening, as in the emailed audio? | **No.** <br> The reader shows where he is. <br> The book's title is spoken only when a session starts or crosses into a book at its first verse; "Capítulo N." is part of each chapter's recording. | A few lines in `plan.ts`. |
| 8 | What stops the audio? | Its own end, the pause button, closing the reader, or going to another book. <br> Scrolling does not stop it. | The hook. |
| 9 | How much is kept on the device? | The files of the next session from the bookmark: fetched when the app opens, when the reader has rested on a verse for 2.5 s, and right after a session ends. <br> At most 30 files (about 25 MB); the least recently used go first. | One constant in `cache.ts`. |

The emailed audiobook does not change: the `audiobook` skill still cuts its readings from the library as before.

## 1. The audio files

`nt_export.py`, new in `~/development/audiobook-tts`, turns the library into the files the app plays.

It only reads the library (`~/.local/share/audiobook-tts/nt`); it sends no request to anyone.

For every chapter chunk of the manifest that has a checked take in `index.json`:

1. The whole take is rendered exactly as `nt_cut.piece()` renders a range: the pause after a verse that ends a sentence is made at least 1.15 s long (0.85 s after ";" or ":"), never more than 0.6 s added to one pause, the chunk brought to −18.2 dBFS, 5 ms fades at each cut.

   A test compares the export's samples with `nt_cut.piece()` for the same chunk, so the two cannot drift apart.
2. 0.4 s of silence is put before it and 0.4 s after it.

   Together they are the 0.8 s gap between two recordings, baked into the files, so the player needs no timer between files: a timer does not fire reliably on a locked iPhone.

   The silence at the head is there because most takes begin speaking at 0.00 s: a phone over car Bluetooth swallows the first fraction of a second, and Safari may play a moment from second 0 before a jump to a verse lands.
3. The result is encoded with `ffmpeg -codec:a libmp3lame -b:a 48k` and bit-exact flags, so the same input always gives the same bytes.
4. The file is named `<Book>/<Book>_<CC>_<k>of<n>.<hash>.mp3`, where `<hash>` is the first 8 hex digits of the file's SHA-256.

   A chunk recorded again later gets a new name, so no device ever plays a stale copy from its cache.

The 27 spoken book titles are cut from the `clips_titles` take the same way, into `titles/<Book>.<hash>.mp3`, each with the same 0.4 s of silence at both ends.

The phrases "A partir do versículo N." are not exported.

### The list of verses, one file per book

The export also writes `src/data/nt/audio/books/<Book>.json` in the app:

```json
{
  "key": "John",
  "title": { "f": "titles/John.1a2b3c4d.mp3", "d": 2.96 },
  "chunks": [
    { "f": "John/John_18_1of2.3fa9c2d1.mp3", "c": 18, "d": 165.12,
      "u": [[0, 0, 0], [1, 2.31, 1], [2, 14.02, 1], [3, 22.7, 2]] }
  ]
}
```

- `f`: the path under `NT_AUDIO_BASE`.
- `c`: the chapter. A chunk never crosses a chapter, and the chunks are in reading order.
- `d`: the length of the file in seconds, the silence at both ends included.
- `u`: one entry per unit, `[verse, start, flags]`.

  Verse 0 is the spoken "Capítulo N." before the chapter's first verse.

  `start` is the second in the file at which the unit starts, to two decimals; it lies inside the pause before the voice, about 0.12 s ahead of it.

  The first unit of a file starts at 0, so it includes the silence at the head.

  A unit ends where the next one starts; the last one ends with the file.
- Flag 1, **stop**: a session may end after this unit.

  The unit is a verse that ends a sentence, and what follows it is either the end of the file or a unit with a clean pause before it.

  The last verse of every chapter has it.
- Flag 2, **no cut**: there is no clean pause before this unit, so a session cannot start on it.

  It is one of the 51 verses the checker listed as `uncut`.

  Six of them (Rm 9,19; Hb 6,3; Lc 1,27 and the verse before each) have no start time in the index at all; the export estimates it from the lengths of the neighbouring verses, which is good enough to highlight the verse.

The export stops with an error if a chunk has a known problem, if a chapter's verse numbers differ from the app's text, or if a chunk is missing.

It reports, without stopping, the verses whose text in the app has changed since they were recorded.

### Checking the export

`nt_export.py verify` decodes every exported MP3 and checks, with no outside service:

1. The decoded length matches `d` within 0.06 s.
2. At every unit start that is not flagged "no cut", the audio is silent from 0.05 s before to 0.05 s after.

   This proves the start times survived the added pauses, for all 8,000 of them.
3. For three random units per book, the second of audio after the start matches the original take at the place the index names (cross-correlation, lag under 30 ms).

   This proves that a jump to a verse lands on that verse.
4. All 7,953 verses are present once each and in the order of the app's text.

## 2. Hosting

The files go to `~/development/planoflife-nt-audio/v1/`, a repository of its own, pushed to `gabrielgydu/planoflife-nt-audio` and published with GitHub Pages from the `main` branch (`.nojekyll`, no build).

Because the user site has the custom domain, the files answer at `https://gabrielschutz.de/planoflife-nt-audio/v1/…`, the same origin as the app.

GitHub Pages sends `Access-Control-Allow-Origin: *`, so `vite dev` on localhost can fetch them too.

The app's service worker does not precache them and has no route for them; the app keeps them in a cache of its own (below).

## 3. The app

Dexie and the sync schema do not change: the feature uses the bookmark rows that exist and, like the timer, keeps the rest on the device.

### New files

| File | Job |
|---|---|
| `src/data/nt/audio/index.ts` | The types of the list above, `NT_AUDIO_BASE` (default `https://gabrielschutz.de/planoflife-nt-audio/v1/`, overridden by `VITE_NT_AUDIO_BASE`), `ntAudioUrl(f)`, and `loadNtAudioBook(key)`, which loads one book's list lazily, like `loadNtBook`. |
| `src/data/nt/audio/chunks.ts` | The 27 lazy imports, in the pattern of `src/data/nt/chunks.ts` (plain `import()`, no import attribute). |
| `src/data/nt/audio/plan.ts` | `planSession`: the session for a starting verse. <br> Pure, with no browser API, and loadable by plain Node, so a script tests it against the real lists. |
| `src/utils/ntAudio/cache.ts` | The files on the device: Cache Storage `nt-audio-v1`, fetch and keep, least recently used out. |
| `src/utils/ntAudio/player.ts` | The player: one audio element, the playlist, the state the button shows. |
| `src/utils/ntAudio/warmup.ts` | Fetch ahead from a verse, and from the bookmark when the app opens. |
| `src/hooks/useNtAudio.ts` | What ties the player to the reader: start, follow, highlight, bookmark, timer, stop. |
| `src/components/daily/NtAudioButton.tsx` | The button. |
| `scripts/nt/test-audio-plan.mjs` | Tests of `planSession` on the real lists (`node scripts/nt/test-audio-plan.mjs`). |

### The session (`plan.ts`)

`planSession(loadBook, start, options)` returns the files to play and the units in them:

```ts
interface PlanSegment { f: string; from: number; to: number | null; seconds: number; book: string }
interface PlanUnit { book: string; chapter: number; verse: number; seg: number; at: number; offset: number }
interface SessionPlan {
  segments: PlanSegment[]   // to: null = play the file to its end
  units: PlanUnit[]         // verse 0 = "Capítulo N."; at = second in the file; offset = second in the session
  seconds: number
  start: NtRef              // the unit it really starts on
  last: NtRef               // the last verse read
  next: NtRef | null        // the first verse not read; null at the end of the New Testament
}
```

The rules:

1. It starts on the asked verse.

   On a chapter's first verse it starts on the chapter's "Capítulo N." instead.

   On a unit flagged "no cut" it starts on the nearest earlier unit of the same file that has a clean pause.

   In the middle of a file, when the unit before ended a sentence, it starts 0.5 s ahead of the unit's start, inside the pause, so that Bluetooth in a car does not swallow the first word.
2. When it starts on, or crosses into, a book's first chapter heading, the book's title file comes first, as a segment with no units.
3. It walks on through files, chapters and books, adding up the seconds.
4. The candidates for the end are the units flagged "stop" whose end lies at or after 300 s.

   It ends at the end of the chapter that holds the first candidate when that chapter ends at or before 420 s; otherwise at the first candidate.
5. It ends with the last verse of the Apocalypse when it gets there first.
6. When the last unit is the last of its file, the segment plays to the end (`to: null`).

   Otherwise `to` is 0.4 s before the next unit's start, which lies inside the silence after the verse.

### The files on the device (`cache.ts`, `warmup.ts`)

- `getAudioBlob(f)` returns the file from Cache Storage, or fetches it, stores it, and returns it.

  Two calls for the same file share one request.
- `prefetchAudio(files)` fetches what is missing, one file at a time, and never throws.

  It does nothing when the browser is offline or asks to save data (`navigator.connection.saveData`).
- A small map in localStorage (`ntAudioCache`) holds when each file was last used.

  Over 30 files, the least recently used are deleted, never one of the files just asked for.
- Without Cache Storage (an insecure origin), blobs are kept in memory for the session and nothing breaks.
- `warmUpFrom(ref)` plans the session from a verse and prefetches its files.
- `warmUpFromBookmark()` reads the `'nt'` row of `db.readingPositions` and does the same.

  `App` calls it about 4 s after the app has loaded and whenever the app comes back to the foreground, at most once in 5 minutes.

### The player (`player.ts`)

One module-level player, an external store that React reads with `useSyncExternalStore`.

Its state: `status` (`idle`, `loading`, `playing`, `paused`, `error`), the seconds left in the session, the current unit.

It tells its listeners when the unit changes, how many seconds were really played since the last report, and when the session ends by itself (with `next`).

What the iPhone demands, and the player must therefore do:

1. **One audio element for everything**, created once and reused; it sits hidden in the document (`data-nt-audio`) so that a test can reach it.
2. **Playback starts inside the tap.**

   `start()` runs synchronously in the click handler.

   When the first file is already in memory as an object URL (the hook keeps it ready, see below), it sets `src` and calls `play()` right there.

   When it is not, it first unlocks the element in the same tap (a short silent data-URI source, `load()`, `play()`), then fetches, then sets the real source and plays: an element unlocked by a tap may be started by script afterwards.
3. **The start position is set after `loadedmetadata`**, and set again if the element did not take it.
4. **The next file is ready before the current one ends**: its object URL is created while the current file plays.

   On `ended` the handler sets `src` and calls `play()` in the same turn, with no await and no timer, so the playlist goes on with the screen locked.
5. **The session's end inside a file** is reached by pausing when `currentTime` passes `to`, checked on `timeupdate` and by a timer set for the exact moment once it is under a second away.
6. **The element is the truth.**

   `play`, `pause`, `waiting`, `ended` and `error` events set the state, so a phone call or a pause from the lock screen shows in the button.
7. **Media Session**: title ("São João 18"), artist ("Novo Testamento"), a PNG of the app icon (`public/nt-audio-cover.png`; iOS shows no SVG), the session's progress; play and pause; previous and next track go one verse back and forward.
8. Object URLs are revoked when their file is done, and all of them on `stop()`.

A file that cannot be fetched puts the player in `error`, which the button shows for a few seconds before it returns to `idle`.

### In the reader (`useNtAudio.ts`, `NovoTestamentoView.tsx`)

The unmerged branch `spend/pol-nt-20261208` (highlights and notes) rewrites much of `NovoTestamentoView.tsx`, so the changes to that file stay as small as they can: an import, one `followAudio` callback, the hook call, one line in the bookmark's save delay, and the button beside the timer.

Everything else lives in the hook, which reaches verses through the attributes both versions keep (`data-c`, `data-v`, `data-chapter-head`).

**Start.** A tap on the button starts a session on the reader's current verse (`current`, the verse at the top of the screen).

**Ready before the tap.** When the reader has rested on a verse for 2.5 s, the hook plans the session from it, prefetches its files and keeps the first file's object URL in memory, so the tap can start it at once.

**Follow.** When the audio moves to a new unit, the hook asks: is the reader still where the audio last put it (same book, and `current` is the previous unit's verse)?

- Yes: it calls `followAudio(chapter, verse)`, which moves the reader to the verse through the reader's own same-book jump (`restoreRef`, `setCurrent`, scroll to the anchor), smoothly when the page is visible and motion is allowed.

  So the header, the bookmark and the per-book mark move exactly as if he had scrolled there.
- No (he scrolled away): the audio goes on and the page stays where he put it.

  Following resumes at a later unit, once the verse being read is back at the top.

"Capítulo N." counts as the chapter's first verse, which the reader shows with its heading.

When the audio crosses into the next book and the reader was following, the hook opens that book through `goToBook`.

When the page becomes visible again during a session, the reader jumps to the verse being read.

**Highlight.** The verse being read carries `data-audio-now` on its element, set and removed by the hook directly on the DOM (and set again after a book or language change remounts the text).

The style is a soft tint that changes no layout: the scroll anchors depend on verse heights.

**Bookmark.** While audio plays, the debounced save of the anchor waits 15 s instead of 0.8 s, so a session does not push the sync state once per verse.

The hook flushes the bookmark when the audio pauses, when the page is hidden, and when the session ends.

At the session's own end, and only if the reader was following, it first moves the reader to `next`, so the bookmark stands on the first verse not heard.

**Pause and resume.** A tap while playing pauses.

A tap while paused resumes at the same second if the reader is still on the paused verse; otherwise it starts a new session from where the reader is now.

A small "×" beside the paused button ends the session.

**Stop.** Leaving the reader, or changing book by the arrows, the keys or the picker, stops the audio.

**Timer.** `useReadingTimer.ts` gains `creditReadingTime(storageKey, dateStr, ms)`.

A mounted timer for that key and date adds the time to what was read, saves it once a second, and calls `onFinish` when the five minutes are reached, which checks the practice off as today.

It ignores the credit while its own countdown is running, so reading along with the countdown on does not count twice.

The hook credits the seconds the player reports as played.

### The button (`NtAudioButton.tsx`)

It sits at the bottom left, above the timer, in the same pill style.

| State | It shows |
|---|---|
| idle | headphones, "Ouvir" |
| loading | a spinner |
| playing | pause, and the time left in the session (`4:37`), in the primary colour like the running timer |
| paused | play, the time left, and a small "×" |
| error | "Sem áudio" for four seconds, then idle |

Every state has an `aria-label` in Portuguese.

## Phases

| Phase | Who | Done when |
|---|---|---|
| 1. Export | Opus agent A | `nt_export.py` and its test exist; the full export is on disk; `verify` passes; the 27 lists are in the app. |
| 2. Publish the audio | the lead session | The repository is pushed, Pages is on, and a file and its `Access-Control-Allow-Origin` header answer from `gabrielschutz.de`. |
| 3. Data, session, cache, player | Opus agent B, beside phase 1 | The files of the table up to `warmup.ts` exist; `tsc -b` is clean; the plan tests pass on the real lists. |
| 4. Reader | Opus agent C | Hook, button, the small changes in the view, the timer credit, the warm-up in `App`; `npm run build` is clean; a browser run on the built app shows the audio playing, the verse highlighted and followed, pause and resume, the session's end, and the bookmark on the next verse. |
| 5. Review | Opus agent D, then the lead | A reader that did not write the code finds no bug that survives a check; the lead reads the diff. |
| 6. Ship | the lead session | Build, commit on `master`, push, the deploy watched to its end, the live site checked. |

## What cannot be checked without the iPhone

The browser run happens in Chromium on the laptop.

Three things only his iPhone can show, and they are what he should try first:

1. The audio starts on the first tap.
2. It goes on to the next file with the screen locked.
3. The lock screen shows the title and its pause button works.

## Not in this plan

- Latin audio.
- A speed control, a sleep timer, or a choice of length in the app.
- Downloading a whole book for a flight.
- Audio for the Liturgia do Dia readings.

## Run

Limits read at 09:30: weekly 56%, Fable 16% (the week resets on Sunday 27 December at 14:00).

Case: protect; he named no limit.

Estimate: four Opus agents (two builders at high effort, one builder with a browser at high, one reviewer at medium), 20 to 30 dollars, one to three points of the weekly limit, plus this Fable session.

Everything stops if the weekly figure reaches 62%.

The line was 60% at the start. At 10:02 the weekly figure read 58% with agents A and B done for 4.92 dollars together (`cost.py`), under their estimate; the lead session had cost 10.74 dollars, which the first line had not counted, and another Opus session was working at the same time. The line moved to 62% to cover the lead.

No deadline.

The laptop slept from 25 December 10:28 to 26 December 07:06 with agent C in the middle of its browser run.

At 07:07 on 26 December the weekly figure read 93% (94% on the account's endpoint) and Fable 50%: other sessions had used the limit overnight. That was past the 62% line, so agent C was stopped and the run paused.

Gabriel then said to finish. Agent C was resumed for the browser run and the fixes, and agent D reviewed beside it.
