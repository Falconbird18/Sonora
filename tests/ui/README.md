# Visual review harness

Start Vite on an isolated origin (`npm run dev -- --port 5175`) and open `/tests/ui/`. The harness refuses to seed an existing score database. Use a fresh origin or a fresh browser profile for each run.

Fixtures exercise work grouping, edition comparison, metadata editing, settings, light/dark themes, curated accents, density, composer-name formats, and keyboard focus. Native IPC is mocked. Actual IMSLP networking, parsing, and filesystem operations have separate Rust tests.

`score-preview.png` is the public-domain IMSLP first-page preview for `PMLP1471-420.pdf`, retrieved October 20, 2026 from https://cdn.imslp.org/images/thumb/pdfs/72/097e974a8ae09ff66b2f11e5cef07d41aef02a56.png.

## Live native thumbnail decoding

Run the ignored `live_diverse_works_and_decoded_images` Rust test with `SONORA_IMSLP_REVIEW_OUTPUT` set to an output JSON path. Copy that output to `tests/ui/live-imslp.local.json`, then visit `/tests/ui/live-thumbnails.html` on the review server. The page feeds the actual captured native data URLs through `ImslpThumbnail` and the persistent cache. Verify that each image's `naturalWidth` and `naturalHeight` are nonzero. The generated `.local.json` file is temporary and excluded from Git.

## Folder migration checks

Open `/tests/ui/folders-regression.html` on the review server. It uses a unique temporary database and checks the real v10-to-v12 upgrade, replacement of virtual groups with filesystem paths, preservation of PDF blobs, nested folders, score serialization, archive hierarchy remapping, and rejection of cyclic archive folders. It deletes only its own temporary database on completion.

The library now displays explicit folders and scores. Existing work metadata remains compatible with imports, but no longer determines folder membership after migration. Folders and scores share the 60-item library pagination budget.

Open `/tests/ui/folder-interactions.html` for automated browser UI checks. The fixture mocks native disk commands and verifies All Scores/Folders navigation, grid and list folders, selection without layout shifts, creating an empty folder without selection, dragging folders into folders, dragging rows onto the home breadcrumb to move them back to the root, and preserving score membership. Native filesystem operations (including sidecar preservation, cycles and collision handling) are covered by `cargo test --lib score_folders --offline`.

## Fauré Requiem rendering

The Requiem fixture is supplied locally and should stay out of Git. Open
`/tests/ui/requiem-performance.html?pdf=/benchmarks/<encoded-local-filename>.pdf`
on the review server to time the PDFium path. The fixture expects the 121-page
Requiem scan. The optional `nativeBridge` parameter accepts a loopback test
endpoint for the native renderer and verifies the timings against the viewer
targets. Run `node scripts/bench-requiem-bridge.mjs /path/to/local.pdf 5173 5186`
and append `&nativeBridge=http%3A%2F%2F127.0.0.1%3A5186&runs=30` to the fixture
URL to exercise that path with 30 warm runs and a separate cold open. Results and measurement details are in [the Requiem benchmark](../../benchmarks/requiem-rendering.json).

For the native raster timings, install Ghostscript and run the ignored
`scan_raster::tests::local_scan_benchmark` Rust test with
`SONORA_SCAN_BENCHMARK` pointing to the local PDF.
