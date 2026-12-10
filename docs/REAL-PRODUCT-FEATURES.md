# Which Ping feature stops what

This lab distinguishes the **product, exact feature, position in the call, scope and evidence**. The diagram's original synthetic scenarios remain independent of these product examples.

| Intended stop | Ping product and console feature | Operation | Blast radius / process position | Honesty |
|---|---|---|---|---|
| One request | **PingOne Authorize → Decision Endpoint policy evaluation** | Evaluate the bounded request; require `decision: PERMIT`. | Before MCP execution. DENY or an unreadable decision stops that request, not all future calls. | Real decision is read from the reply; never inferred from HTTP 200. No log correlation claim from an id alone. |
| One user's agent | **PingOne Privilege → access-control policy (PAC policy) → person-agent grant** | DELETE the explicitly configured user-specific grant; read back 404. | Gateway access-to-door check, before MCP. Other users, grants and the Agent Access Key remain. | Requires a grant that really isolates that person-agent relationship. Never uses a shared grant. Actual deletion in the tenant is owner-run. Tested with stubs. |
| All runs/users using one agent credential | **PingOne Privilege → Agent Registry → Agent Access Keys → Revoked** | Read the existing object; PUT all its fields with only `Spec.Revoked:true`; read back; attempt another MCP `tools/list`. | The shared Agent Access Key and all who use it, not only this browser or run. | The real next MCP response is shown. Refusal is not a promise about cancellation of previously admitted work or immediate behavior on every gateway node. |
| Every user of a configured client | **PingFederate → OAuth/OIDC Clients → Enabled** | Read existing client; PUT `enabled:false`; read back. | New authorization/token flow for all users of that client. | Does not prove already-issued access tokens disappear. Needs separate admin credentials; never the agent client itself. Tested with stubs. |
| Hostile content | **PingOne Privilege → AI Guard (per-key guardrail)** | Explicit inspection configuration determines block/alert behavior. | Content screened by that Agent Access Key; not automatically a durable key stop. | Feature reference only: this lab does not edit AI Guard or label an unmeasured content inspect as enforced. |
| Model consumption exceeds allowance | **PingOne Privilege → Agent Access Keys → LLM Rules** | Configured RPM, TPM and budget controls on an LLM-scoped key. | Requests above the configured limits, typically a 429. | Separate from AI Guard content decisions and from a manual MCP key revocation. No measurement is claimed here. |

## The current Real compatibility lane

`POST /api/product-chain/run` performs three explicitly different measurements:
1. **PingFederate:** client-credentials token probe (the token itself is withheld; client metadata should carry the optional intended gateway audience/ref claim).
2. **PingOne Authorize:** a decision-endpoint call using its worker token. Anything other than `PERMIT` fails closed.
3. **PingOne Privilege:** an MCP `tools/list` using the configured Agent Access Key.

The PF token probe is **not falsely presented as an already-proven PF federated-token → MCP identity chain**. The current gateway identity is the separately configured Agent Access Key. See the spec for that separation.

## Live operations are deliberately constrained

All Real operations require exact settings in the lab-local `.env`, never supplied by the browser. The browser may only choose a configured scope and type the scope-specific confirmation. Timeouts and disconnects mean an unknown upstream outcome. Reset clears local records, never tenant state.

There is no automated Unrevoke. A real revoked key/deleted grant/disabled client requires a separately approved, measured restoration process. No real credentials, tenant actions, policy edits, deployments or live-product verification took place during development.
