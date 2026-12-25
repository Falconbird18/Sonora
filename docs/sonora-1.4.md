# Sonora 1.4 implementation plan

**Target 1.4.0 · Base [main, 1.3.4](../package.json) at `18389d3` · Proposed work**

A musician should be able to jump to the last page of a long scan, zoom into a difficult passage, mark it with a pen and change tempo without losing the beat or waiting for the interface. Use that sequence as the release demo and the combined stress test.

Keep the Svelte 5 viewer, PDFium workers, Dexie library and existing Tauri host. The desktop bridge in `src-tauri` still uses Rust. Keep the separate `codex/rust-rewrite` host out of this release. Paths below are relative to the repository root. New modules and test cases are suggestions for the implementation.

## Delivery order

| Step | Deliverable | Ready to merge when |
| --- | --- | --- |
| 1 | [Performance baseline](#1-measure-the-whole-interaction) | The same fixtures run before and after changes |
| 2 | [Seeking and page jumps](#2-seek-through-a-score) | Dragging is responsive and both layouts land on the correct pixels |
| 3 | [Rendering and panning](#3-keep-the-score-moving) | Cached turns and gestures meet budget without degrading sharpness |
| 4 | [Annotation latency](#4-make-ink-follow-the-pen) | Dense pages stay responsive and edits survive interruption |
| 5 | [Touch and focus](#5-stop-tooltips-after-touch) | Touch never leaves a tooltip behind and keyboard controls still work |
| 6 | [Metronome](#6-redesign-the-metronome) | Dial, accents and practice controls work during heavy rendering |
| 7 | [Composer detection](#7-recognize-and-show-composers) | All unambiguous bundled full names resolve and all library composers are reachable |
| 8 | [Local and IMSLP search](#8-make-search-forgiving) | Accent variants work from query through retrieval and ranking |
| 9 | [Quality of life](#9-add-practice-and-library-shortcuts) | The extra workflows pass their individual checks |
| 10 | [Release](#10-verify-and-release-140) | Upgrade, performance, data integrity and packaging checks pass |

Land instrumentation first. Steps 2–4 share viewer state, so review them in order. Establish the touch rules before finishing the dial. Steps 7–8 can proceed independently of the viewer. Keep behavior changes separate from mechanical component extractions.

## 1. Measure the whole interaction

[The existing viewer report](../benchmarks/viewer-rendering.json) recorded 169.6 ms first paint, 14.9 ms next and 23.1 ms previous in one warm Chromium run. It excluded a 600 ms wait for prefetch. The [current harness](../tests/ui/viewerPerformance.ts) warms the worker and uses 25 pages, while the report describes 24. Rebaseline both versions with identical fixtures. These numbers do not establish cold-start, native or pen latency.

1. Use a clean profile and an isolated library. Record commit, build mode, device, OS, display refresh, scale, webview version, viewport, power mode and fixture. Run Chromium, packaged Linux WebKitGTK on Hyprland and Windows WebView2. Include a lower-powered touch device. Keep each environment's results separate.
2. Extend `tests/ui/viewerPerformance.ts` and `pdfFixture.ts` with 1, 2, 25 and 200 pages, scanned and vector, single and dual, odd and even endings, mixed sizes and high DPI. Keep fixture page IDs within the current 8-bit marker range. Add a dense case with 500 strokes of 100 points, text, stamps and three layers. Check the actual marker with `readPdfFixturePage` outside timed sections.
3. Mark input, queue entry, worker start/end, transfer, canvas copy, ink redraw, commit and the next presented frame. Use elapsed times within each clock domain. Use frame callbacks as a paint proxy and validate against a browser trace or high-speed capture. Separate cold engine, warm document, cache hits and misses. Count dropped frames, stalls over 50 ms, cancelled work, peak raster bytes and save latency.
4. Run at least 30 opens per case and 100 interactions per gesture or navigation case. Collect median, p95, worst case and sample count. Save comparable JSON and a short trace summary under `benchmarks/1.4/`. The existing UI fixtures require development mode. Run a separate instrumented release build for desktop results and exclude the fixture entry points from shipping builds.

**Proposed targets** for the reference machine at 60 Hz, 1280 × 820, DPR 1, local 25-page fixture. Agree on the reference device before tuning. Repeat stress cases at native resolution and record any exceptions. These are goals, not measurements.

| Interaction | Target |
| --- | --- |
| Pan, pinch, scrub and dial | p95 frame interval ≤ 18 ms, fewer than 1% over 33 ms, no interaction stall over 50 ms |
| Pen sample to visible ink | p95 ≤ 25 ms on dense pages, no missing final points |
| Cached turn to correct pixels | p95 ≤ 33 ms single, ≤ 50 ms dual |
| Uncached jump within an open score | p95 ≤ 150 ms to readable destination, ≤ 350 ms to sharp destination |
| Open to first readable page | p95 ≤ 250 ms warm, ≤ 750 ms cold |
| Local search across 10,000 scores | p95 ≤ 16 ms warm query and ≤ 50 ms from keypress to updated visible rows |
| Memory after 20 open, seek, zoom and close cycles | No accumulating documents, canvases, workers or listeners. Compare retained bytes after equivalent idle periods |

At 120 Hz, target one update per 8.3 ms refresh and report missed refreshes separately. For each optimization, attach the baseline, the dominant measured cost and the new trace. Investigate repeatable p95 regressions above 10% even when the target passes. Block release on missing ink, wrong pages, stale search results or skipped beats regardless of timing.

## 2. Seek through a score

Start in [ScoreViewer.svelte](../src/lib/ScoreViewer.svelte) at `.page-controls`, `navigateToPage`, `turnPage` and the window key handler. Inspect the existing experiment with `git diff 18389d3 7ec4e58 -- src/lib/ScoreViewer.svelte scripts/test-viewer.mjs`. Reuse the useful preview and focus ideas without cherry-picking the host replacement.

```text
  |‹    ‹    [ 42 ]  / 200  ▾    ›    ›|
             ┌───────────────────────────────┐
             │ Page 152 of 200               │
             │ ─────────────────────●─────── │
             │ First page          Last page │
             └───────────────────────────────┘
```

1. Put explicit First and Last buttons outside Previous and Next. Keep the editable page number. Turn the total and chevron into a button labelled “Seek through score” with `aria-expanded` and `aria-controls`. On narrow screens move First and Last into the dropdown. Keep the popup inside the viewport, including the two-row toolbar below 900 px. Scope existing `.page-controls input` styles to the number input.
2. Use a native range from 1 to `pdf.numPages`, step 1, with visible page count and `aria-valuetext`. Disable before load and for single-page files. Focus the range on open. Show the target page and, in dual mode, the containing spread. While dragging, update only draft state, at most once per frame. A cached thumbnail is optional. Never request a full raster, save a preference or mutate history per tick.
3. Commit once on release or keyboard change. Deduplicate `change` and pointer events. Cancel a draft on Escape, pointer cancellation, outside press, score switch or hiding controls. Keep the dropdown open for keyboard adjustments until Enter or dismissal. Restore trigger focus on keyboard dismissal and respect an outside click's focus. Consume panel gestures so they cannot turn a page.
4. Route direct actions, typed input, Home and End through `navigateToPage`. Reject empty or fractional input by restoring the current value, clamp integers, and clear queued turns **before** the same-page return. Supersede pending renders, cancel obsolete recognition and pan momentum, preserve zoom and fit, and center once. Keep ordinary dual turns ordered through `finishPageTurn`. Ignore global shortcuts in editors, sliders, dialogs and already-handled events.
5. Preserve the selected physical page even when it is the right leaf. End on 200 displays 199–200 with input 200. End on 25 shows only 25. Returning to single mode shows the selected leaf. Disable endpoint buttons when that destination is already selected.

**Verify** with `scripts/test-viewer.mjs` and the browser harness. Drag across 200 pages, reverse, cancel, release, then seek during queued turns. Assert zero full renders during drag, one navigation on commit, correct pixels after late worker replies, no extra turn from a synthetic click and correct resume after reopening. Test focus mode, keyboard-only use and a 360 px viewport.

## 3. Keep the score moving

Follow `ScoreViewer.load → render → renderPage → paintPage → commitPageBitmaps`. The [worker client](../src/lib/pdfWorkerClient.ts) already prioritizes interactive calls, and [pdfiumRenderer.ts](../src/lib/pdfiumRenderer.ts) separates thumbnail and viewer workers. The viewer already batches drag deltas and transforms the PDF and ink together. Profile these paths before adding threads or caches.

1. **First page.** Trace native binary read, PDFium open, score lookup, `loadAnnotations` and first paint separately. Keep the existing idle warm-up in `App.svelte`. If annotations dominate, load the visible records by `scoreId:pageNum` first, then adjacent pages on demand. Retain a fallback for legacy keys and recover orphaned layers as records arrive. Never save an unloaded page as empty. Show the page as soon as possible and enable editing only after its ink is ready.
2. **Pan and zoom.** Feed wheel pan into the same animation-frame accumulator as pointer pan. Cache workspace bounds through a gesture, invalidate on resize and avoid layout reads after style writes. Apply one parent transform per frame. Keep the pinch or wheel anchor fixed and make momentum elapsed-time based across refresh rates. During pure pan, require zero raster requests, ink rebuilds or synchronous preference writes. End on release, blur, lost capture or cancellation without leaving momentum running.
3. **Sharpness.** Keep fit dimensions separate from raster resolution in [scoreRaster.ts](../src/lib/scoreRaster.ts). Reuse the current pixels throughout zoom. Replace the fixed 240 ms wait with a measured settle policy, starting with immediate refinement at pinch end and a short idle delay after wheel input. Skip work when the raster key is unchanged. On a cold jump try a cached lower-resolution destination first. Only add a preview render if timings show it helps, since the same worker serializes both passes.
4. **Scheduling.** Prioritize visible pages, then the next spread in the direction of travel, then the previous one. Promote a queued prefetch when the same key becomes visible. Cancel obsolete queued requests and limit speculative work to one outstanding raster during idle time. An aborted promise cannot interrupt an active PDFium call. Drop late results using document identity, generation and raster key before committing. Pause speculation during gestures, ink and rapid seeks. Resume on idle.
5. **Presentation.** Profile `putImageData` and full ink redraw independently. Skip unchanged canvas copies using page, resolution and document identity, updating layout separately. If copies dominate, benchmark staging an owned canvas for the next spread and swapping both pages together. Keep the page-owned pixel fallback. The WebKit warning in `paintPage` documents wrong-page pixels with transferred bitmaps. Keep the last complete spread visible until the next one is ready and bind editing to displayed page IDs.
6. **Memory.** Preserve the existing ceilings of 20 cached entries, 48 million cached pixels and 12 million pixels per raster. The cache alone can occupy about 183 MiB of RGBA data. Track display, temporary staging, ink, worker and in-flight allocations separately. Evict distant resolutions first, protect pending display surfaces, release resources on close and reduce prefetch on memory pressure. Check rounded dimensions after the scale cap, including unusually large pages. Retry once at a lower safe scale on allocation failure and expose a recoverable error.

**Verify** rapid alternating turns, zoom while prefetch is active, 200-page jumps, resize across the 720 px dual threshold, cancelled document opens and worker failure. Compare staff lines at settled zoom against the baseline. Fail on blank frames, repeated leaves, mismatched ink, jumps in alignment or unbounded retention. Extend `scripts/test-pdf-scheduler.mjs` for promotion, cancellation and late replies.

## 4. Make ink follow the pen

In `ScoreViewer.move` each coalesced sample finds its stroke and copies its point array. `redraw` walks the visible layers, `erase` can redraw inside the sample loop and `checkpoint` snapshots the whole page. Fix these in small measurable steps.

1. In `begin` capture the pointer, page, layer, canvas transform and initial pressure. Keep a plain mutable in-progress stroke outside deep Svelte state. Append coalesced samples in order with a single-event fallback. Preserve normalized coordinates and pressure. Flush the final point on pointer-up, including a visible dot for a tap.
2. Separate settled marks from the active stroke or object. Draw newly added segments once per frame on a temporary transparent surface aligned to the page. Clear only dirty bounds for line, arrow, move and resize previews. Composite a highlighter mask once at its intended opacity to prevent darker joins. Honor layer order even when editing beneath another visible layer. Rebuild settled ink on commit, layer changes, undo or resolution changes. Keep PDF pixels untouched.
3. Cache bounds per page and layer for eraser and selection. Test nearby candidates with the existing precise hit logic, including the swept path between samples. Batch removals, draw once and create one undo entry per changed gesture. Roll back a cancelled move, erase or pinch takeover. Do not allow palm touches to end a captured pen stroke.
4. Replace full history copies with reversible edits or immutable shared mark lists. Keep the existing 80-entry cap per page and layer. One undo after handwriting conversion restores original ink. The next removes the last stroke. Keep recognition off the input path and discard stale results after page, layer, edit or score changes.
5. Track dirty page revisions. Pass one owned plain snapshot to [annotationStore.ts](../src/lib/annotationStore.ts), preserving its serialized writes. Coalesce the 150 ms saves and replace `flushPendingAnnotations`'s rewrite of all populated pages with a drain of dirty and in-flight pages, including a page whose last mark was erased. Clear dirty state only after the matching revision succeeds. On failure keep edits in memory, show Retry and prevent a silent discard on exit or list navigation.

**Verify** with `tests/ui/handwriting.html`, `handwriting-fast.html` and a dense pen fixture. Replay coalesced and ordinary input, a long stroke, erasing, resize, hidden layers and both leaves at 3× zoom. Close immediately after drawing, undoing and erasing the final mark. Reopen and compare stored points, layers and visible results. Inject delayed saves, failed writes and delayed recognition. Measure pen latency independently of recognition delay.

## 5. Stop tooltips after touch

[IconButton.svelte](../src/lib/ui/IconButton.svelte), the viewer and practice panels emit native `title` attributes. CSS hover rules alone cannot reliably suppress browser tooltips. Treat Hyprland as a reproduction environment until a platform-specific cause is demonstrated.

- Provide a shared hint component or action. Move tooltip text out of native HTML `title` on interactive controls, including ancestor titles that can be inherited. Keep component heading props, visible text, accessible names, shortcut hints and focus rings. Cover raw buttons, library cards, symbol swatches, panels and truncated labels.
- Track the last real input in `App.svelte` using capture-phase pointer and keyboard events. Dismiss on touch or pen contact, scroll, blur, Escape and unmount. Only schedule hover hints after actual mouse pointer movement. Ignore synthesized mouse clicks following touch. Keep keyboard focus help available. Use hover media queries as a hint on startup, since hybrid devices switch inputs.
- Offer **Hover hints → Automatic / Off** in `settingsStore.ts` and `SettingsPanel.svelte` for devices that report touch as mouse. Default existing profiles to Automatic. Keep help accessible with hints off. Use 44 px touch hit areas on the new controls.

**Verify** tap, long press, drag and lift on Hyprland with WebKitGTK, then compare another desktop session and a browser. Record pointer type, hover capability and event order if the issue persists. Test mouse → touch → mouse and keyboard on the same device. Assert no stuck hint, duplicate click, lost focus or missing button name.

## 6. Redesign the metronome

Use [Tack's phone and tablet features](https://github.com/patzly/tack-android/blob/main/README.md) and [the developer's screenshots](https://patrickzedler.com/tack/) as interaction references for a prominent tempo control, readable beat emphasis and expandable practice options. Keep Sonora's colors, typography and compact [ViewerPanel](../src/lib/ui/ViewerPanel.svelte). The rotary behavior below is the proposed Sonora design.

```text
  Metronome                         ×
  [1 strong] [2] [3] [4]       Meter
            ╭─ tick ring ─╮
        −   │     96      │   +
            │ BPM Andante │
            ╰─────────────╯
  Tap tempo       Play        Volume
  Practice options                  ▾
```

**Controls**

1. Extract `ui/TempoDial.svelte` from [PracticeTools.svelte](../src/lib/ui/PracticeTools.svelte). Replace `.tempo-slider` with an interactive annulus around the numeric field. Keep the volume slider. Show tick marks, a clear indicator, tempo word, editable BPM, ±1 buttons, tap tempo and a prominent start/stop. Keep the transport reachable on small screens with options expanded.
2. Start only on the ring. Capture one pointer, cache the center and use `atan2(y − cy, x − cx)`. Normalize successive angular differences to ±π, accumulate fractional changes and start with 120 BPM per revolution clockwise. Clamp to 30–240 and discard excess at the limits so reversing responds immediately. Ignore motion near the center and rebase on re-entry. Release on up, cancellation or lost capture. Limit `touch-action: none` to the ring. Never move the score underneath.
3. Use one tempo setter for dial, text, buttons, tapping and shortcuts. Keep the numeric input a sibling of the focusable slider. Supply accessible min, max, current value and BPM text. Arrows step by 1, Page Up/Down by 10, Home/End reach bounds. Keep these keys local. Reject invalid edits, reset stale taps and suppress isolated outliers.
4. Let users choose 1–12 beats, cycle each beat through strong, normal and silent, and select 1–4 subdivisions per beat including triplets. Distinguish accents with shape as well as color. Keep the default 80 BPM, four beats, first beat accented. Put count-in, gradual tempo increase by a chosen BPM every N bars up to a target, practice timer and named presets under Practice options. Keep these off by default. Remember settings and the last nonzero volume, never auto-start audio.

**Timing and sound**

- Extract a testable transport from the panel, keeping its lifetime with the viewer. The existing timer wakes every 25 ms, schedules 80 ms ahead and lights dots while scheduling. Use the audio clock for deadlines and a small timestamp queue for visuals. Schedule the first beat as soon as the context resumes. Draw the active beat when due, account for reported output latency where available and respect reduced motion.
- Track scheduled sources and a run ID. Stop, restart and score exit must invalidate old callbacks and silence pending clicks. Preserve phase when changing BPM, apply meter changes at a bar boundary and skip overdue events after suspension without a burst. Keep mute truly silent and restore the previous volume. Preserve tuner access to the shared context. Closing the panel or hiding controls keeps the metronome running.
- Offer distinct, level-matched click choices using cleared, bundled one-shot samples. Decode once, avoid clipping, and keep a working fallback if a sample fails. Verify by listening on headphones and speakers. If measured UI stalls starve lookahead, evaluate an AudioWorklet with a tested fallback on the supported webviews.

**Verify** with a fake audio clock in `scripts/test-practice.mjs` and a real-device run. Check ring wraparound, reversal at limits, tap reset, accents, subdivision counts, count-in, ramp boundaries, timer and stop during permission or audio resume. Run ten minutes at 30, 120 and 240 BPM while seeking, drawing and zooming. Target zero missing or doubled events, p95 onset error ≤ 5 ms after subtracting fixed output latency, and visual alignment within one refresh on wired output. Measure actual onsets with loopback separately from scheduled timestamps.

## 7. Recognize and show composers

Two independent failures affect discoverability. [LibraryView.svelte](../src/lib/LibraryView.svelte) limits the alphabetized sidebar to 16 entries. In a synthetic filename check on `18389d3`, [suggestFilename](../src/lib/scoreImport.ts) missed **17 of 111** bundled full names. For example, “Franz Schubert” also matches the alias “Franz” for Liszt. Any second candidate currently disqualifies the first. Separately, `findComposer` keeps the first owner of a colliding alias.

Run this read-only diagnostic from the repo root after installing dependencies. Add the same cases as assertions to `scripts/test-practice.mjs` and `scripts/test-library.mjs`.

```bash
node --input-type=module <<'NODE'
import { createServer } from 'vite'
const server = await createServer({
  server: { middlewareMode: true, hmr: false, ws: false },
  appType: 'custom'
})
try {
  const load = name => server.ssrLoadModule('/src/lib/' + name + '.ts')
  const { COMPOSERS } = await load('composerDatabase')
  const { suggestFilename } = await load('scoreImport')
  const { createLibraryQuery } = await load('libraryQuery')
  const missed = COMPOSERS.filter(c =>
    suggestFilename(c.name + '_Sonata.pdf').composerId !== c.id)
  console.log('Missed', missed.length, 'of', COMPOSERS.length, missed.map(c => c.name))
  const query = createLibraryQuery([
    { id: 'p', title: 'Pavane', composer: 'Gabriel Fauré', totalPages: 1, addedAt: 1 }
  ])
  for (const search of ['Faure', 'Fauré', 'faure pavane']) {
    console.log(search, query({ search, composer: null, filter: 'all', sort: 'title' }).length)
  }
} finally {
  await server.close()
}
NODE
```

Expected on 1.3.4 are 17 misses and result counts `0, 1, 0`. Target zero misses and `1, 1, 1` for these fixtures. This checks the bundled catalogue and one library row. It does not estimate accuracy on real scans.

1. **Share comparison rules.** Create `src/lib/searchText.ts`. Keep original strings for display, filenames and IDs. Build lowercased Unicode comparison keys, canonically decompose accents, strip combining accents on Latin text and preserve non-Latin letters and numbers. Normalize punctuation and spaces. Add tested equivalents for characters such as ł, ø, æ, œ and ß. Keep token boundaries for names, plus compact keys for initials and catalogue aliases. Reject empty normalized matches.
2. **Index evidence.** In [composerDatabase.ts](../src/lib/composerDatabase.ts) map each normalized term to a set of IDs and its origin. Look up stored IDs directly with `getComposer` in `scoreMeta.ts` and `MetadataDialog.svelte`. Distinguish exact full names, surname-first forms, initials plus surname, curated aliases and unique surnames. Exclude given names alone from automatic attribution. Allow short verified surnames such as Cui at word boundaries. Keep ambiguous aliases available for suggestions.
3. **Resolve consistently.** Prefer a full name over overlapping weaker terms. For two independent full names, conflicting sources or shared surnames, present candidates with the matching evidence. Keep “Unknown Composer” when evidence is insufficient. Handle particles, hyphens and different spellings. Strip only the confidently matched span from the original title, preserving unrelated accents. Never remove a name based solely on a fuzzy hit.
4. **Cover every entry path.** Use the same resolver for filename, embedded text, opt-in local OCR, IMSLP parsing, manual metadata and both paths in `folderSync.ts`. The latter currently falls back to the first folder segment. Check recognized path segments and filename before accepting a folder such as “Practice” as a person. Preserve explicit sidecar values, custom names and `metadataEdited`. Update composer ID, display name, portrait and biographical fields together.
5. **Refresh safely.** Audit `src/data/composers.json` for missing names, duplicate IDs, weak aliases and transliterations. Validate every remote record, preserve bundled coverage offline, merge by stable ID and keep the last valid cache on malformed responses. Compare content even when the count and first ID match. Rebuild import, picker and library indexes on the same catalogue revision. Test a same-length alias update and a failed fetch.
6. **Make results reachable.** Show all library composers in the sidebar by default. Use the global search field for text queries. Compute counts and apply filters using the same resolved ID, with a safe fallback for custom names. Test a composer beyond position 16. Group scores without an identified composer under “Unknown”. Preview old and proposed values, evidence, affected files and any organization changes. Apply only approved rows. Keep the review itself read-only and avoid unintended file moves via `scoreMeta.ts`.

**Verify** every bundled name in both name orders, decomposed accents, `J. S. Bach`, `Cui`, shared given names, ambiguous surnames, a composer plus arranger, unrelated words, non-Latin names and an unknown custom entry. Include a real-world set of anonymized failing filenames when available. Report incorrect assignments separately from missed ones.

## 8. Make search forgiving

### Local library

[createLibraryQuery](../src/lib/libraryQuery.ts) currently lowercases fields and looks for the entire query in one field. Keep its cached sort orders. Precompute or lazily cache folded fields and resolved composer aliases per score. Split the query once and require every token to match somewhere across title, work, composer, edition, tags, catalogue, key, instruments, publisher, editor and arranger. Match numeric catalogue components exactly. Treat `Op. 48` and `Op48` alike. Keep musical sharps and flats distinct.

Preserve favorites, recent, selected composer, explicit sorting and the 60-item page limit. Reset to page one when the search changes. Invalidate cached fields after metadata edits, sync or catalogue refresh. Update `scripts/test-performance.mjs`'s old single-field reference expectations with independent expected IDs. Include 10,000-row warm and cold queries in `scripts/bench-library.mjs`. If fuzzy spelling help is added, offer suggestions after zero results and keep it out of automatic attribution.

### IMSLP desktop search

Follow [ImslpSearchPanel.svelte](../src/lib/ui/ImslpSearchPanel.svelte) → [searchImslp](../src/lib/imslp.ts) → [imslp_search and search_rank](../src-tauri/src/lib.rs). Folding returned titles alone cannot retrieve a work the remote query missed.

1. Build a bounded query plan in TypeScript. Preserve the original and substitute a uniquely recognized composer span with the canonical accented form, keeping work and catalogue terms. For `Faure requiem` send both the original and `Fauré requiem`. Include a folded fallback for accented input. Deduplicate variants and pass them through one Tauri invocation.
2. Share a total budget across variants and the existing title, plain and quoted strategies. Start with at most three searches, prioritizing original and canonical forms, with bounded timeouts and no retry loop. Skip redundant variants. Preserve partial successes, distinguish network failures from no results and keep local search completely offline.
3. In Rust use a Unicode normalization library and the same cross-language fixture cases. Rank exact work and composer matches, then token coverage and catalogue matches. Preserve existing numeric and arrangement handling. Merge by page ID with canonical title fallback, keep distinct works, use a stable tie-break and truncate after ranking. Preserve the original page title for details and downloads.
4. Cache by equivalent query plan, limit and composer revision using the existing bounded cache. Prevent failed or stale requests from poisoning new ones. Retain the panel's request counter and invalidate it on clear, edits, close and selection changes. Return text hits before slow thumbnail enrichment, patch thumbnails by page ID and ignore late replies. Apply the same folding to edition filtering and import match comparisons.

**Verify** with local rows and mocked MediaWiki replies where only the accented request returns the work. Test `Faure`, `FAURÉ`, decomposed `Fauré`, `Dvorak`, `Saint Saens`, composer plus title in either order, `Op. 9` versus `Op. 90`, duplicate hits, partial failure and a stale response arriving last. Run an optional desktop smoke search for `Faure requiem`. Keep live result counts out of CI.

## 9. Add practice and library shortcuts

These are proposed additions. Land each separately after the core path it depends on is stable.

| Improvement | Implementation and acceptance check |
| --- | --- |
| Return after a jump | Store the previous committed location per open score. Offer “Back to page 42” after a seek or search jump. Ordinary turns and slider ticks must not flood history. Restore the same leaf, fit and zoom. |
| Named rehearsal marks | Extend the seek dropdown with named page destinations. Keep the existing score bookmark separate. Persist by score ID, remap on archive import and test duplicate names, deleted pages and old archives. |
| Find next and previous | Replace `ScoreViewer.searchPdf`'s repeated scan from page one with a cancellable, incremental text index. Yield to visible renders, reuse folded page text, show progress and wrap results. Explain when a scan has no searchable text. |
| Faster bulk import | In `ScoreImportDialog.svelte` publish local suggestions before optional network enrichment. Bound parallel work, keep file order and duplicate checks, never overwrite edits with late results and make Stop cancel pending jobs. Test slow IMSLP, offline import and cancellation mid-batch. |
| Restore library context | Preserve search, filters, grid/list, page and scroll anchor when returning from a score. Restore focus to the originating row or the closest remaining row after a move. Test with thumbnail backfill running. |

## 10. Verify and release 1.4.0

- [ ] On clean checkouts of the baseline and candidate, use the same Node version and install with `npm ci`. Run the commands below from the repo root. Save a real before file on 1.3.4 and an after file on the candidate. The benchmark's `--ref` option loads only selected modules and cannot compare the whole viewer.
- [ ] Run the [isolated UI harness](../tests/ui/README.md) plus `viewer-performance.html`, `pdf-performance.html`, `pdf-regression.html`, `thumbnail-performance.html`, `performance.html`, both handwriting pages and folder regressions under `/tests/ui/`. Repeat the opening demo on packaged Linux and Windows with keyboard, mouse, touchscreen and stylus. Record any unavailable device coverage.
- [ ] Upgrade a copy of a populated 1.3.4 library. Verify file paths, lists, custom names, edits, legacy ink, layer visibility, settings and archive round-trip. Keep new preferences optional. If adding stored fields, cover `types.ts`, `db.ts`, `plainScore`, `libraryArchive.ts` and native sidecars as applicable. Test failed writes and recovery before release.
- [ ] Update README shortcuts, practice settings, offline limits and release notes. Include the measured before/after table, environment, known issues and any missed targets. Add deterministic regression checks to CI. Keep machine-dependent timing comparisons on consistent hardware.
- [ ] When the release is ready, bump `package.json`, both root version entries in `package-lock.json`, `src-tauri/Cargo.toml` and `src-tauri/tauri.conf.json` together to `1.4.0`. Rebuild with `npm run tauri:build`. Verify the displayed version, update detection and installers on both platforms before tagging.

```bash
npm run check
npm run test:library
npm run test:practice
npm run test:viewer
npm run test:pdf
npm run test:performance
npm run test:handwriting
npm run test:dev-css
npm run build
cargo test --manifest-path src-tauri/Cargo.toml --lib
```

```bash
# On the baseline, then on the candidate, using the same output directory
npm run bench:library -- /tmp/sonora-1.3.4.json
# Switch to the candidate and install its dependencies before the next command
npm run bench:library -- /tmp/sonora-1.4.0.json
npm run bench:compare -- /tmp/sonora-1.3.4.json /tmp/sonora-1.4.0.json
```
