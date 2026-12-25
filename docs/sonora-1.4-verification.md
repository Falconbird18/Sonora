# Sonora 1.4 verification

The 1.4.0 candidate adds drag-to-seek, first and last page controls, named rehearsal marks, return after a jump, and next and previous in-score text matches. The metronome has a rotary tempo dial, beat accents, subdivisions, a count-in, a timer, tempo ramps and saved presets. The library includes the full composer list with an Unknown entry, local import suggestions followed by optional IMSLP enrichment, and accent-insensitive matching.

## Local measurements

The viewer fixture ran in headless Chrome with a 1280 × 900 requested viewport on Linux. Its scanned PDF contains 25 pages. The dense annotation check draws over 500 existing strokes of 100 points each and verifies the saved samples. Frame measurements use synthetic input and animation callbacks.

| Check | Candidate result |
| --- | --- |
| First readable page with a warm worker | 134.4 ms |
| Cached next and previous page | 12.0 ms and 11.0 ms |
| Wheel pan from input to next frame, p95 | 16.8 ms |
| Dense pen input to next frame, p95 | 18.0 ms |
| Dense stroke persistence | All 42 samples saved on the destination page |

These are results from one fixture run. The measurements do not establish physical input-to-display latency or desktop webview performance. The viewer check also verified ordered spreads, correct seek landing pixels, stable raster size while panning, pinch sharpening, keyboard handling and no duplicate touch page turn.

The seven-sample Node benchmark on the same machine measured a 10,000-score warm-query p95 of 2.73 ms on 1.4.0 and 4.44 ms on 1.3.4. Cold-query p95 was 15.42 ms on 1.4.0 and 3.36 ms on 1.3.4. The new cold pass builds normalized text and alias data for subsequent queries. These measurements exclude DOM updates.

## Release checks

The browser PDF regression, handwriting workflow and handwriting model fixtures passed. The frontend type check, deterministic JavaScript suites, production web build and 19 native Rust tests passed during development. Six live or optional native tests were ignored by the default test command. The Linux debug application linked successfully using the existing ONNX Runtime archive. The Tauri JavaScript API and Rust crate now use the same 2.12 minor version.

Packaged Windows and Hyprland device testing, click-onset loopback, live IMSLP retrieval, and the full upgrade and benchmark matrix remain open. Larger renderer and annotation changes from the plan, including viewport staging, incremental ink compositing, and compact undo history, remain open. The metronome uses the existing synthesized click approach with updated envelopes and accents. Bundled click choices and the composer bulk-review approval flow remain open.
