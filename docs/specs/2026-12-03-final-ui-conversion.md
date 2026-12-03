# Agent Kill Switch final-UI conversion

**Status:** verification closeout **Owner:** curtismu7 **Tier:** 2

## Goal

Bring Agent Kill Switch's existing local control-room teaching app to the approved final UI without changing any kill, cap, operator revocation, in-flight, audit or mock-gateway behaviour. The refusal must remain immediate and every safety explanation must remain visible.

## Acceptance criteria

1. Vendor only canonical AI-DEMO-Standalone `main` `da1b968c1eb3b4824cc2a685fb261a6a5669a052`; exclude #865/#868/#874. Retained vendored files must be byte-equal with refreshed pins. Do not edit shared TopMenu, VerifyMark, shared CSS, dialog sources, run observability or the Mock modal.
2. Preserve Run / Diagram / Talk track destinations, floating Help, Present, operator and agent controls, run/step/simulate/speed, speed-dependent pause, Reset, Shelf, return navigation, version information and first-use disclosure. All destinations and the complete control set remain reachable at 1440px, compact 900px and phone layouts in light/dark via a keyboard-accessible hamburger drawer.
3. Preserve the interactive lifecycle diagram, inspector, selected-node and zoom/view controls, reset-view, control-room story and legend, gateway-check ordering, event feed, gauges, token evidence, kill switches, audit verification and run observability. Selected nodes must retain the explicit real/colour-coded treatment. Refusal wording and evidence labels must remain inert text.
4. Keep the source selector and visible Mock state. Real remains honestly unavailable. No fetch, token, event, gateway, kill, cap, revocation or audit contract changes.
5. Preserve theme choice, keyboard-close focus restoration, screen-reader results, existing e2e safety assertions and all safety-bearing behaviour. Production browser verification must exercise baseline and unsafe paths, all destinations, dialogs, compact drawer and phone overflow on the built UI.
6. Static guards, complete tests/build, content-pack, red checks, production e2e, exact-head independent review and fresh public CI must pass. Publication stays a draft, unmerged PR.

## Unhappy paths

- Compact/phone layout without a drawer could hide run controls; exercise every destination, close with Escape, resize/reopen and check focus.
- Kill/unrevoke, cap trip, pause, Reset, node selection and diagram evidence must not be lost in the shell conversion.
- Present must not hide orphan content; Help/Mock dialogs must remain usable and non-modal content restoration intact.
- Static or automated success must not be advertised without screenshot inspection and independent review. Air is unavailable; document Node 26 local fallback.

## Out of scope

Product defaults or claims, new scenarios, Real or tenant access, network calls, recordings, Docker/submodule or topology changes, merging/deployment, canonical shared-source repair or redesigning run observability. Do not change `server/src`, gateway semantics, audit chains or product history.
