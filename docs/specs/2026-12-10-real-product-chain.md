# Real product chain spec

**Status:** agreed; implementation in progress **Owner:** curtismu7

## Goal
A presenter can identify the exact Ping product feature performing each stop, first in deterministic Mock and then against owner-configured Real settings. Show console feature, process position, blast radius, actual operation and whether evidence is simulated or observed. Distinguish a PingOne Authorize per-call DENY, a person-agent Privilege grant removal, a shared Privilege Agent Access Key revocation, and a PingFederate OAuth/OIDC client disable. Existing Mock remains deterministic and offline.

## Acceptance criteria
1. Existing Mock scenarios still run without new settings or outbound calls; the explicit product-chain scenario shows token issue, PERMIT/DENY, gateway response and Privilege key revocation.
2. With no `.env`, Real is 409/not configured. A complete local configuration enables Mock/Real switching with the existing exact `{source}` API; mode switches do not replay runs or clear a real key state.
3. A Real compatibility run records bounded request metadata and selected response evidence for a PingFederate token probe, a PingOne Authorize decision and then Privilege MCP `tools/list`. The token probe is a separate agent-credential example; MCP authenticates with the configured Privilege Agent Access Key, which is revocable. A single federated-token-to-MCP chain is not claimed until separately implemented and measured. Authorize anything except PERMIT fails closed and does not call MCP.
4. Real Kill performs `PUT /v1/agentaccesskeys/default/<configured-key>` using the key returned by a fresh read-back, replacing only `Spec.Revoked` with `true`. It never logs or displays key values or client secrets. The next MCP request is actually attempted; only its actual response establishes whether access stopped.
5. Real Run and Kill are serialized. Reset clears local run evidence only and explicitly says it does not restore tenant access. Real Unrevoke is 409 unsupported. Real cap, token-revocation, recovery and in-flight simulations remain visible only as labelled Mock. The UI names the exact Ping product and process location of each control: PingFederate OAuth/OIDC client = all users of that client (does not prove existing-token erasure); PingOne Privilege agent access key = shared agent credential, every run/user using that key; per-user delegation/grant = that person-agent relationship only. PingOne Authorize PERMIT/DENY is a per-call decision, not credential revocation.
6. Errors, timeouts, invalid responses and retained real key state are structured JSON, not HTML/empty success. Evidence records are bounded. Normal Mock netguard attempts stay zero; Real reaches only the exact configured HTTPS hosts, apart from loopback test fakes.

## Unhappy paths
- A missing setting, invalid/upstream response, revoked or expired token, Authorize DENY or indeterminate result is not a permit.
- Every outbound call has a deadline. Timeouts or disconnects are reported as unknown upstream outcome, never as successful revocation.
- Key read-back and revocation preserve all non-secret fields. No key is created, deleted, rotated or renamed; no door/grant/policy is created or edited.
- A run cannot overlap a Kill. A failed outbound call never emits a fabricated success row.
- No inbound credential is accepted. Local Secret configuration never appears in API responses, errors, traces, run storage or screenshots.

## Out of scope
- Creating tenant objects or policies, proving automatic un-revocation, claiming immediate client-side PingFederate token revocation, turning off policy evaluation, and measuring production limits/default latency.
- New ports or dependencies, fleet UI redesign, shared component edits, hosted Real mode, deployment, GitHub publication or live owner-run operations.

## Protected / must not break
- Existing deterministic scenarios, audit chain, workspaces, same-origin/Host guards, loopback-only publishing, Mock/offline netguard, CSP and component pins.
- Hosted `se-mock` refuses Real settings. Secrets are never written by the UI. The existing running container is unchanged.

## Verification plan
- Failing-first tests for the mode gate, mock chain, fail-closed policy decision, key revocation, next attempted request, serialized actions, unsupported recovery and response redaction/caps.
- Run the full server/web/script suites, build and doctor. Browser-check Mock product-chain at desktop and phone widths; check Real using exclusively in-process loopback fakes, including permit, Authorize deny and next-call refusal.
- An independent reviewer receives the exact worktree diff, not this summary. CI must run against the exact proposed head.
- Owner alone supplies credentials, maps the existing Privilege naming convention objects, performs live checks and approves deployment. No live verification is implied by fake-server tests.
