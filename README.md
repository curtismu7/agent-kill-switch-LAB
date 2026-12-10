# Agent Kill Switch LAB

A demo of how an organization stops a runaway AI agent: per-agent **rate caps** and **cost caps** that trip automatically, an operator **kill switch** that revokes the agent's access, and the very next call failing. It shows the access token being revoked, the token service refusing to issue a new one, what happens to a call that was already in flight, and how little the other agent notices.

Tier: Demo
Repo: https://github.com/curtismu7/agent-kill-switch-LAB

The original scenarios are fully mocked and deterministic. The separate product-feature section supports owner-configured Real calls to PingFederate, PingOne Authorize and PingOne Privilege. Mock makes no outbound connections. Real requires this lab's `.env`, is guarded to configured hosts and is never exercised by ordinary tests.

**Which Ping feature does the stop?** [docs/REAL-PRODUCT-FEATURES.md](docs/REAL-PRODUCT-FEATURES.md) distinguishes an Authorize policy DENY, a scoped Privilege person-agent grant removal, an Agent Access Key revocation and a PingFederate OAuth/OIDC client disable, and separately references AI Guard content inspection and Agent Access Key LLM Rules. It clearly states each blast radius and what is still simulated/unverified.

## Status

Built and tested: KS0 (server core), KS1 (web UI, served by the server itself), KS2 (fix pass) and KS3 (packaging: Docker image, Learning Hub content pack, demo-shelf entry). Not built: CI and a runner.

## Provenance, in one paragraph

The kill-switch behaviour (revoke blocks the next call, in-flight calls finish, the kill is checked on every call, kill and gate use the same agent key, unrevoke, auto-reset, live steps) is reproduced from the AI-DEMO2 demo environment. **How real PingOne products implement revoke and caps is as modelled in the demo environment, UNVERIFIED against product documentation. This app makes no claim about real product defaults, limits or latency.** All numbers (windows, budgets, prices, TTLs, cooldowns) are invented. See [docs/safety.md](docs/safety.md) for the sourced-versus-invented table and the exact in-flight semantics.

## Run from a clone

Prerequisites: Node 26 or newer. Docker only if you use the Docker form. Everything is a mock: no tenant, no credentials, no settings file.

```bash
git clone https://github.com/curtismu7/agent-kill-switch-LAB.git
cd agent-kill-switch-LAB
npm install
npm run build
npm run doctor
npm start
```

Open http://127.0.0.1:6550/ (the server serves the built UI itself). `GET http://127.0.0.1:6550/api/health` reports `state: ready`.

## Run it

```bash
npm install
npm run doctor      # node, bind, port range, scenario tables, and whether port 6550 is free (a busy port is a warning, not a failure)
npm test            # server suite (node:test, fake clock) + web suite (vitest) + compose/hook/docs checks
npm run build       # build the web UI into web/dist; the server serves it
npm start           # http://127.0.0.1:6550/  (KILL_SWITCH_PORT to change; ports 6550-6599 only)
npm run dev         # Vite on http://127.0.0.1:6560/, proxying /api to the server on 6550
npm run content-pack  # regenerate and validate content-pack.json from content/*.json
npm run e2e         # headless Chromium drives the real server on 6570 (needs npm run build first)
npm run red-checks  # slow: mutate each server safety check in a copy and require the suite to fail
npm run red-checks-web  # the same for the UI behaviours
```

```bash
curl -s http://127.0.0.1:6550/api/health
curl -s http://127.0.0.1:6550/api/scenarios
curl -s -X POST http://127.0.0.1:6550/api/scenarios/manual-kill/run -H 'content-type: application/json' -d '{}'
curl -s http://127.0.0.1:6550/api/state
curl -s -X POST http://127.0.0.1:6550/api/unrevoke -H 'content-type: application/json' \
  -d '{"scope":"agent","agentId":"agent-alpha","operator":"you","reason":"checked the logs"}'
curl -s http://127.0.0.1:6550/api/audit/verify
```

Step through a run one action at a time (`POST /api/scenarios/:id/step`), and pull the kill yourself part-way:

```bash
curl -s -X POST http://127.0.0.1:6550/api/scenarios/rate-loop/step -H 'content-type: application/json' -d '{}'
curl -s -X POST http://127.0.0.1:6550/api/kill -H 'content-type: application/json' -d '{"scope":"agent","agentId":"agent-alpha","operator":"you"}'
curl -s -X POST http://127.0.0.1:6550/api/scenarios/rate-loop/step -H 'content-type: application/json' -d '{}'   # entry.reason is agent_killed
curl -s 'http://127.0.0.1:6550/api/events?since=0'
```

Docker (OrbStack, never Docker Desktop): `docker compose up --build -d` (the host port is fixed at 6550, with no override variable, so it cannot be pointed outside 6550-6599). The port is published on `127.0.0.1` only, which `scripts/compose.test.mjs` pins.

## Packaging

* **Docker:** multi-stage `Dockerfile` (builds `web/dist`, ships the server and the built UI only, runs as the non-root `node` user, `HEALTHCHECK` on `/api/health`). `docker-compose.yml` publishes `127.0.0.1:6550:6550` only, with no volumes, no docker socket, no host network, a read-only root filesystem and no capabilities; `scripts/compose.test.mjs` pins all of that.
* **Learning Hub content pack:** `content-pack.json` (format `demo-content-pack/1`) is generated by `npm run content-pack` from `content/terms.json` and `content/stories.json` and validated with ajv against `docs/content-pack.schema.json`. That schema is a copy of the Learning Hub's `server/schema/content-pack.schema.json`; a test compares the two byte for byte when the hub repo sits beside this one. The pack lists no sources (no public documentation URL is cited here as verified) and repeats the MODEL, UNVERIFIED statement. `scripts/content-pack.test.mjs` pins freshness, the schema, scenario coverage, the provenance wording and that each story matches the UI story strip.
* **Hosted mock build (SE k8s):** the same image with `MODE=se-mock`: mock only, per-visitor workspaces, a hosted-simulation line in the opening MOCK modal, manifests in `k8s/` and an owner-gated `k8s/deploy.sh`. See [docs/k8s.md](docs/k8s.md).
* **Demo shelf entry:** `docs/shelf-entry.json` (catalog id D14, port 6550). The rules the shelf applies to an entry are copied into `scripts/lib/shelf-registry-rules.mjs` and tested by `scripts/shelf-entry.test.mjs`. Edit `composeFile` to your checkout's absolute path.

## The web UI

Open `http://127.0.0.1:6550/` after `npm run build && npm start`. Story first: a four-step strip (the agent works, a cap or an operator steps in, access is revoked, the next call fails) that follows the real state, then:

* **Run it**: scenario picker, **Run** (whole script), **Step** (one action), **Simulate** (real steps at 0.5x to 4x, with Pause) and **Reset**. You can pull the kill switch part-way through a Simulate; the end-state check then says you intervened.
* **Where each call goes**: React Flow diagram (agent, revocation check, rate cap, cost cap, tools, with the token service, the kill switch and the audit trail). Boxes are movable with the mouse (they are not tab stops; a second skip link goes straight to the kill switch). The highlight is the last real step, and a refused call shows the box it stopped at.
* **Caps**: the rate window as cells up to the cap, and the money and token budgets burning down with the cap line at the empty end.
* **Kill switch**: armed / tripped (auto) / killed (manual) / reset per agent, a big **Kill** button, **Unrevoke** behind a confirm step that needs an operator name, a global switch, and the choice of what happens to work already in flight.
* **Live activity**, **Access tokens** (TTL countdown, revoked marks), **The gap** (a timeline from the revoke to the first refused call, with the short-lifetime lesson), **Blast radius** (two agents, one killed) and the **Audit trail** with a Verify button.
* DEMO badge on every page, `MODEL, UNVERIFIED` badges wherever product behaviour is described, dark and light themes (no purple), `aria-live` announcements of trips and kills, keyboard-only reach of Run and Kill.

How it is built: the UI reads only the API above. The token list and the gap timeline are derived in the browser from the event stream (the server sends token ids, never token values). Every string from the server is rendered as text. The server serves `web/dist` itself with a same-origin CSP (`script-src 'self'`, `connect-src 'self'`, no framing), so there is no CORS and no off-origin request.

**Time is scenario time.** The running server's clock starts at the wall-clock time and then moves only when a scenario moves it, so a slow human cannot expire a rate window or a token by stepping slowly, and every scripted run gives the same numbers. The token countdown therefore counts down as the script advances, not with your wall clock. The **audit trail is the exception**: each entry has `at` (real wall-clock time, when it was written) and `scenarioAt` (the demo clock at that moment), so a kill and a later unrevoke are really apart in `at`. The audit cap (2000) can still evict old entries under a flood of scenario runs; `GET /api/audit/verify` reports `evicted`, and `ok: true` means the entries that remain are intact, not that nothing was dropped.

**An operator kill is not cleared by starting a scenario.** Run and Step answer `409 kill_in_force` while a kill made through `POST /api/kill` (or the Kill buttons) is in force, because a scenario builds a fresh world and would otherwise clear the kill with no audit entry. Unrevoke it (audited) or Reset. A kill that a scenario script performs itself does not block the next scenario.

## The scenarios

| id | what happens | ends in |
| --- | --- | --- |
| `normal` | six calls well under every cap | alpha armed |
| `rate-loop` | a loop blows the rate cap (6th call in 10 s); the runaway keeps calling | alpha tripped (rate_cap), 5 allowed, 5 refused |
| `cost-expensive` | a huge large-model prompt takes the money budget over its limit | alpha tripped (cost_cap) |
| `manual-kill` | an operator kills alpha after three calls | alpha killed; gap 500 ms (to its next call) |
| `kill-unrevoke` | kill, two refused calls, operator unrevokes, fresh token, carries on | alpha armed |
| `in-flight` | the kill lands on a running 3 s export: it completes, the next call is refused | alpha killed, 1 completed after the stop |
| `blast-radius` | two agents; alpha killed, beta unaffected | alpha killed, beta armed with 6 of 6 allowed |
| `stale-token-gap` | kill revokes the token, but the gateway validates locally with a stale revocation list | 3 calls leak, first refusal 20 s after the kill |
| `auto-reset` | rate trip, 30 s cooldown, audited auto-reset | alpha armed again |

Each scenario declares its expected end state; the run response carries `run.expectation` with every check, and the tests assert them.

## API

`GET /api/health` (`demo-health/1`), `/api/scenarios`, `/api/agents`, `/api/state`, `/api/events?since=&limit=`, `/api/audit?after=&limit=`, `/api/audit/verify`, `/api/run-observability`;
`POST /api/scenarios/:id/run`, `/api/scenarios/:id/step`, `/api/kill`, `/api/unrevoke`, `/api/reset`; `GET /api/info` and `POST /api/mode` (see Mock and Real below).

* `POST /api/kill` `{scope: "agent"|"global", agentId?, operator?, reason?, inFlight?: "finish"|"cancel"}`
* `POST /api/unrevoke` `{scope, agentId?, operator (required), reason?, resetBudget?}`

## What each layer logged for this run (rule 27)

Under the run controls the page shows the shared **What each layer logged for this run** panel: one run in time order across six layers, each row with its timestamp, an outcome and an origin tag. It is built from the events the lab already stored (the Live activity feed's events), never from a re-run, and `GET /api/run-observability` returns it (`{ record }`, or `{ record: null, message }` before a run). Every row is **simulated**: the lab's mock computed it, none was read from a product log, and there is no Real record (this demo has no Real mode, so the panel says so instead of offering one).

| Layer | What it holds in this lab |
|---|---|
| Person | the operator's kill or unrevoke click, with the name typed into the form (or the script's `demo-script`). The lab has no sign-in, so no one is ever logged as signed in; a run with no operator action says so |
| Agent | the stub token service issuing a token to the scripted agent, or withholding one after a trip or kill |
| Authorize | not logged: the lab does not call PingOne Authorize |
| Privilege | not logged: the lab does not call Privilege |
| Agent gateway | the mock gateway's decisions: a call let through (allowed), a call stopped by the kill switch or a cap (blocked), an ordinary check that did not pass (refused), a trip, an auto-reset or the in-flight tracker settling a call (information). In a scenario whose gateway does not check the kill flag, a call admitted after the kill stays `allowed` but its row says the agent was already killed |
| Resource server | not logged: this lab has no tool server (the mock tools return nothing and only occupy time on the scenario clock). The gateway's in-flight tracker is shown under Agent gateway: a row stamped when the tracker ran, saying when the call was due to end |

A revoke blocks the next call and in-flight calls finish, as everywhere else in this demo; a token issued, a counter ticking and the operator's click are information, never counted as a pass. A run is one scenario run: Run, Step and Simulate start a new one (a new run replaces an unfinished one), and an operator action after a run has finished is written to stdout but joins no record, and the page says how many such events there are. Reset forgets the run. Run ids are unique (the scenario's own run-N, a random part and a counter that survives Reset).

**Time** is the lab's scenario clock (see above): each event is stamped once, where it is computed, and the stdout line and the row carry that same stamp. Events of one script step share an instant and are shown in the order the lab computed them. Because the scenario clock only moves when scripts run, after many runs it can run ahead of the wall clock, so the stdout lines carry scenario time, not the time you pressed the button.

**Where the logs live and where they stream.** The server writes one line per event to its stdout (the container log), for example `2026-11-22T10:00:03.250Z agent-kill-switch decision step=call-stopped actor=agent-alpha agent=agent-alpha result=stopped cause=killed run=run-1-3fa9c2-1`: actor, agent, result and cause, never a token; an operator name typed as an email or an address is masked there as it is in the panel. Today the family log collector does not read this container: its Docker source lists named containers and this lab is not one, so a source entry would have to be added. If it were, the SIEM `@timestamp` would be Docker's wall-clock time per line; the scenario time would stay inside the line. The lab does not ship its lines itself, reads no log and has no Elasticsearch or Docker-socket setting. PingOne Authorize, Privilege and the agent gateway are not run by this lab, so there is nothing of theirs to stream. The panel files (`web/src/run-observability/`, `server/src/runObservability.js`) are vendored byte for byte from the shared canonical and pinned by `run-observability.sha256`; `scripts/run-observability.pin.test.mjs` fails on an edited or unpinned copy.

## Mock and Real

The **Mock / Real** toggle chooses the product-feature lane. Without the lab's complete `.env`, Real is disabled with 409. With it, only explicitly configured HTTPS hosts may be reached through short netguard permits. The hosted Mock build refuses live settings.

* `GET /api/info` returns `{source, realAvailable, realReason}`; `POST /api/mode` takes exactly `{source:'mock'|'real'}` and shares its selection with the product adapter.
* `POST /api/product-chain/run` and `GET /api/product-chain` support deterministic Mock evidence or bounded actual upstream observations. The [feature guide](docs/REAL-PRODUCT-FEATURES.md) says what each call measures.
* Scoped Real kills require their own settings and exact confirmation. Automatic un-revoke is unavailable; Reset clears local state only. Synthetic cap and stale-token scenarios remain explicitly Mock, never offered as real.
* One real shared Agent Access Key affects everyone using it; a person-agent Privilege grant targets only its intended relationship; a PingFederate client switch targets all its users. Show details names the exact feature for each. `POST /api/kill-scopes/client` disables the configured client after a full read-back; `/delegation` deletes only a user-scoped grant; `/agent` revokes the shared key and attempts another MCP request. `REVOKE AGENT KEY` is required on every Real key-revocation path.

Settings are in `.env.example`; no Ping object is provisioned. The test-only `createApp({realAvailable:true})` seam uses `.invalid` synthetic defaults only. Production uses the lab's validated settings.

JSON bodies only (2 KB), same-origin only (cross-origin `Origin` / `Sec-Fetch-Site: cross-site` get 403, and a cross-site or same-site browser read of any `/api` route except `/api/health` is refused too, because a read can apply a due auto-reset; a browser that sends no `Sec-Fetch-Site` is not covered), loopback `Host` only (421), no credential headers (400). Architecture: [docs/architecture.md](docs/architecture.md). Safety rules and the test behind each: [docs/safety.md](docs/safety.md).

## Verification

Last run (KS2, a clean clone of the commit that carries this text): `npm test` exits 0 with 125 server tests, 38 web (vitest) tests and 43 script tests (42 run, 1 skipped); `npm run doctor` exits 0; `npm run e2e` reports 59 PASS and 0 FAIL; `npm run red-checks` reports all 63 mutations caught and `npm run red-checks-web` all 23 UI mutations caught. `scripts/docs.test.mjs` pins these two mutation counts to the scripts, so they cannot drift silently (the test counts are not pinned; re-run to see them). Each mutation removes or inverts one check in a copy of the code and requires the suite to fail: cap comparisons and window boundaries, budget accounting (money and token +1 boundaries), per-call kill check, revoked-token acceptance, revocation-list refresh, token expiry, audit entries for kill/unrevoke, eviction and sequence checks, auto-reset scope and the global-kill case, blast radius, key derivation (NFKC fold, 64-char bound), model/tool lookups, operator name on unrevoke, Origin, Sec-Fetch-Site, JSON-only and chunked-body checks, Host guard (loopback octets), credential guard, read/write method split, redaction patterns (JWT, AWS key, PEM, URL query and userinfo, `sk-`/`ghp_`/`xox`), event inertness and bounds, wall-time audit stamps, the operator-kill block on scenario start, and in the UI the confirm step, the always-available Kill, the kill skip link, non-tab-stop diagram boxes, the diagram remount on Reset, and reduced motion.

The `engines` floor is Node 26, the family standard (the code itself needs 20.12+ for `process.loadEnvFile`); Node 22 and 26 were run. Mobile (390 px) shows the whole diagram scaled down and small; zooming is the way to read it. Equivalent mutants that no test can kill by behaviour (for example removing the audit `prevHash` link check, which the HMAC over `prevHash` makes redundant, or the audit key-sort in the canonical form) are not pinned.

Docker (OrbStack): `docker compose up` built the image, the container answered `GET /api/health` with `state: ready` on `127.0.0.1:6550`, and `docker ps` showed the port published as `127.0.0.1:6550->6550/tcp`; the loopback publish is also pinned by `scripts/compose.test.mjs`. 

## Ports, and what to do if the port is taken

```
Ports: agent-kill-switch-LAB listens on 6550 (set with KILL_SWITCH_PORT, default 6550).
Port range for this app: 6550-6599.

If the port is taken:
1. Find what is using it:
   lsof -iTCP:6550 -sTCP:LISTEN -n -P
2. If it is an old copy of this app, stop that process: kill <PID>.
3. If it is something else, stop it, or start this app on another free port in 6550-6599
   (not one listed below):
   KILL_SWITCH_PORT=<other port> npm start
   The Docker form has no override: its host port is fixed at 6550.
```

`npm run doctor` warns when port 6550 is busy.

Server 6550. 6551-6559 are reserved for stub listeners (none are opened, the tools are in-process). Vite dev uses 6560, the e2e run 6570, tests 6580-6599.

## License

MIT
