# Final UI conversion: agent-kill-switch-LAB

Date: 2026-12-03

Standard: `docs/specs/2026-11-29-final-ui-standard.md` in AI-DEMO-Standalone; canonical source `main` `da1b968c1eb3b4824cc2a685fb261a6a5669a052`. Shared #865/#868/#874 are deliberately excluded.

Classification: agent run **none** · business story **yes** · Story mode **no** · take **no**.

State at the end: **IN PROGRESS — local verification complete; independent exact-head review, draft publication, fresh CI and owner visual acceptance pending.** This file is not merge authorization.

- [x] **2 — Palette and shared packages.** The canonical run-observability and top-menu sources were vendored without local edits. The refreshed run-observability pin and canonical standalone stylesheet pin pass. Direct comparison of the eight shared production files present in this lab against `da1b968c` is byte-equal; no canonical shared file was edited or created locally. The server reader listed in the shared pin metadata is optional and is not carried by this lab.
- [x] **3 — Header.** The pinned TopMenu supplies Mock/Real, Present, Talk track, Reset, Shelf, View/theme/text-size and version information. App-owned `CompactTopMenu` adds only responsive/navigation integration around it. Run, Diagram and Talk track remain reachable above and below the 900px compact boundary; there are no duplicate IDs. Compact destination selection commits before bubble-phase dismissal; Escape and outside dismissal restore menu-button focus. The full operator and agent control set is retained. VerifyMark and return navigation remain in the header extras, with the compact return route retained separately.
- [x] **4 — Honest mode modal.** The existing first-use ModeModal is preserved. Mock is visible as `DEMO`, hosted Mock has its own disclosure, and Real honestly reports that it is unavailable. No Real, tenant, credential or outbound path was added or used.
- [x] **5 — Teaching workflow and evidence.** The Run destination preserves scenario selection, Run/Step/Simulate/pause, speed, caps, operator name/reason/in-flight handling, individual/global kill, confirmed unrevoke, feed, revocation gap, tokens, blast radius and audit verification. The Diagram destination preserves run controls, the continuously mounted React Flow lifecycle graph, gateway order, selected-node evidence, legend, visual/text inspection and zoom controls. Talk track preserves the complete script. Floating Help uses the pinned non-modal FloatingDialog and restores trigger focus. No new Agent-run or Story mode was added.
- [x] **6, 7 and 8 — Story, product names and airline defaults.** N/A: no Story overlay, take or vertical/airline pack. Existing product names, inert refusal/evidence wording, `DEMO` and `UNVERIFIED` claims are retained. No scenario, product claim, source/evidence contract, price, cap, revocation or audit behavior was changed.
- [x] **9 — Production e2e.** The built-UI browser suite retains the safety scenarios and adds real destination, compact dismissal/focus, diagram selection, public-position drag/Reset, persistence, graph-fit, header-bound, long-operator and zero-outbound checks. All 29 refreshed screenshots under `/private/var/folders/mr/z8wwjmr13c30csw2p9btb1q00000gp/T/opencode/agent-kill-switch-e2e-review6` were inspected across desktop, compact and phone layouts, both themes, dialogs, workflows and long text. Owner visual acceptance remains separate and pending. No recording or take was made.
- [x] **10 — Documentation and generated content.** Scope and acceptance criteria are in `docs/specs/2026-12-03-final-ui-conversion.md`; this is the conversion record. `npm run content-pack` regenerates and validates without tracked drift. README, safety documentation, talk track and shelf metadata retain their existing accurate behavior and need no semantic edits.
- [x] **11 — Automated gates.** Local fallback uses Node `v26.8.2`, after `air-test` exited 3 because the Air hostname could not be resolved.
  - Complete suite: **343 tests passed** (153 server, 144 web, 46 script/content), with one intentional optional schema-copy skip among the 47 script/content cases. Production build: **228 modules**. Doctor: **7/7**. `git diff --check`, no-AI-attribution, standalone-ui canonical/hash, package pins and `run-observability pin ok` pass.
  - `npm run red-checks-web` copies the web suite together with its existing talk-track, server-scenario and package-manifest dependencies. Its unmutated baseline passes; the Reset mutation removes `setMoved(START)`, rather than dropping coverage when the obsolete remount key was removed. The final-tree suite passes its baseline and catches **23/23 mutations**.
  - `npm run red-checks`: the final-tree full isolated run passes its green baseline and catches all **63/63 server mutations**. The Host-guard mutation targets the entire existing proxy/loopback allow condition and its corrected mutation fails 7 distinct tests. Mutation suites must not run concurrently: doing so previously caused misleading baseline exits.
  - Scoped `check-ui-patterns`: **3 pages clean, 0 enforced, 0 drift**; the stale pre-existing `agent-kill-switch-LAB/index` allowlist line reports that no such page exists. It was not edited in this app-only conversion.
  - `check-drift` is not applicable to this standalone checkout. Generic `check-css.sh` reports canonical shared `run-observability.css:86` (`font-style: italic`); canonical byte equality and the pin are authoritative, and that file was not hand-edited. Its other results are notes on canonical files and token definitions. The Impeccable detector reports four app-CSS warnings: hazard/error side accents, the selected diagram tab's bottom border and the budget meter's width transition. These are retained as safety/selection/depletion cues for owner visual review, not silently redesigned.
- [x] **Browser evidence.** Production Chromium coverage includes the nine scenarios, operator safety, Verify, keyboard navigation, drag/Reset/persistence, compact dismissal/focus, phone Diagram selection, headers at most 64px, phone graph fit, long-operator handling, unique IDs, zero outbound requests and zero console errors/warnings. Desktop, compact, phone, empty/long state, light/dark, Help, graph and destination screenshots were read. Real tenants, a real screen reader, additional browser engines and hosted presentation were not exercised.

## Regression evidence

The Reset regression uses React Flow's public DOM drag path, not a state mock: the threshold-starting move is followed by a position-changing move, and Reset must restore `translate(500px,0px)` on the same mounted canvas. A zero-sized jsdom drag container caused automatic edge-panning after mouseup; finite bounds on the actual `.react-flow` wrapper eliminated that test-only behavior without changing production auto-pan. Removing `setMoved(START)` is the explicit mutation that must make this test fail.

Independent review found that removing the remount also removed header Reset's zoom/pan restoration. Production e2e restores a visible desktop Diagram, zooms its real controls, drags a box, invokes the actual header Reset and requires the original viewport and public node position without remounting. Against a detached build of reviewed `b2c3b98` with the same current e2e script, the viewport assertion fails while position restoration still passes; against the fixed build, the entire production suite passes. Both Reset paths share the fit helper. This requires real canvas geometry and is deliberately browser-only; no jsdom viewport assertion is substituted for it.

The compact-menu regression verifies that destination selection is committed and the Diagram panel is visible after dismissal. An earlier capture-phase copy unmounted the destination before its click handler committed; bubble-phase dismissal fixes that behavior.

The obsolete red-check mutation removed the React Flow remount key. It was replaced with the public-position invariant, not dropped. The red-check copy also originally omitted existing imports outside `web/`; its baseline failed before reaching any assertion. The copy now includes those dependencies, and its independent baseline is green before mutations are applied.

## Parked / pending

- Independent exact-head review: **pending**.
- Draft PR and fresh CI: **pending**; no merge, deployment, tenant/Real operation, container/submodule change or recording is authorized or performed.
- Owner visual acceptance: **pending**. It is not merge authorization.
- Stale shared UI-pattern `index` allowlist entry: remains outside this app-only conversion; its three discovered pages are clean and none is enforced.
- Canonical shared run-observability italic CSS finding: retained byte-for-byte; not locally patched.

## Blocked

No new lab-owned semantic blocker. Air execution was unavailable; local Node 26 fallback is documented above. Existing unchanged dependency advisories were disclosed during `npm ci`; no unrelated dependency repair was attempted.
