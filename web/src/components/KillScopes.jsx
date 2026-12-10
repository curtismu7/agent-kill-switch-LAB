import React, { useEffect, useState } from "react";

const scopeOrder = ["client", "delegation", "agent"];
const scopes = [
  { id: "client", name: "All users of this agent client", product: "PingFederate", feature: "OAuth/OIDC Clients → Enabled", confirm: "DISABLE ALL USERS", setting: "KS_PF_ADMIN_CLIENT_ID / KS_PF_ADMIN_CLIENT_SECRET", position: "Before new authorization / token issuance", impact: "Every user and run of this client; not only this browser or person.", evidence: "Set enabled:false, then verify with a complete client read-back. Existing tokens are not claimed erased." },
  { id: "delegation", name: "This user’s agent only", product: "PingOne Privilege", feature: "Access-control policy (PAC policy) → person-agent grant", confirm: "REVOKE THIS USER", setting: "KS_PRIV_USER_GRANT", position: "Person/agent-to-door access lookup before MCP", impact: "Only the specifically configured user-agent grant. Shared keys and other users keep working.", evidence: "DELETE only that grant, then require a 404 read-back. Never substitutes a whole-user or shared-key shutdown." },
  { id: "agent", name: "Every run using this agent key", product: "PingOne Privilege", feature: "Agent Registry → Agent Access Keys → Revoked", confirm: "REVOKE AGENT KEY", setting: "KS_PRIV_KEY_NAME", position: "Privilege key enforcement before MCP", impact: "All callers, users, sessions and runs that reuse this shared key—not only this browser or run.", evidence: "PUT Spec.Revoked:true after preserving the whole object; read back, then attempt MCP. 401/403 is a refusal; 429/5xx is inconclusive." },
];
const references = [
  { name: "One call, not a durable kill", product: "PingOne Authorize", feature: "Decision Endpoint → policy evaluation → PERMIT / DENY", text: "Per-action decision before MCP. A DENY does not revoke a key." },
  { name: "Prompt content blocked", product: "PingOne Privilege → AI Guard", feature: "Per-key content inspection / blocking guardrail", text: "An optional separate feature for inspected prompts/responses; not a cost cap or key revocation. No AI Guard changes here." },
  { name: "Model use exceeds a limit", product: "PingOne Privilege → Agent Access Keys → LLM Rules", feature: "RPM / TPM / model budgets", text: "Model consumption control, not AI Guard content screening; commonly 429 above configured limits. Both remain separate from a manual revocation." },
];

export default function KillScopes({ real = false }) {
  const [chosen, setChosen] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [available, setAvailable] = useState({});
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [learnMore, setLearnMore] = useState(false);
  useEffect(() => { fetch("/api/kill-scopes").then((r) => r.json()).then((x) => setAvailable(x.scopes || {})).catch(() => {}); }, [real]);
  const selected = scopes.find((s) => s.id === chosen);

  async function execute() {
    setBusy(true); setResult(null);
    try {
      const response = await fetch(`/api/kill-scopes/${chosen}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ confirmation, operator: "local-operator" }) });
      const body = await response.json();
      if (!response.ok) throw new Error(body.message);
      setResult(body.summary);
    } catch (error) { setResult(error.message); } finally { setBusy(false); }
  }

  return <section className="panel kill-scopes" data-testid="kill-scopes">
    <h2>Kill scope → exact Ping feature</h2>
    <p>Pick a scope to see which product feature performs the stop and everyone it affects. Nothing executes just by opening details.</p>
    <label className="scope-control">{real ? "Scope to execute" : "Scope to simulate"}
      <select aria-label="Scope to execute" value={chosen} onChange={(event) => { setChosen(event.target.value); setConfirmation(""); setResult(null); }}>
        <option value="">Choose a scope</option>
        {scopes.map((scope) => <option value={scope.id} key={scope.id} disabled={real && !available[scope.id]?.configured}>{scope.product} · {scope.name}{real && !available[scope.id]?.configured ? " · not configured" : ""}</option>)}
      </select>
    </label>
    {selected && <article className="feature-details">
      <h3>{selected.name}</h3>
      <p><strong>{selected.product} → {selected.feature}</strong></p>
      <dl><dt>Where</dt><dd>{selected.position}</dd><dt>Blast radius</dt><dd>{selected.impact}</dd><dt>Actual operation / evidence</dt><dd>{selected.evidence}</dd><dt>Status</dt><dd>{real ? "Configured scope. An observation is reported only after an actual product call." : "SIMULATED: no product, shared key, client or user is contacted."}</dd></dl>
      <label>Type <code>{selected.confirm}</code> to confirm this {real ? "live" : "simulated"} scope<input aria-label="Typed blast-radius confirmation" value={confirmation} onChange={(event) => setConfirmation(event.target.value)} /></label>
      <button type="button" className="btn danger" disabled={busy || confirmation !== selected.confirm} onClick={execute}>{real ? `Execute ${selected.name}` : `Simulate ${selected.name} · no product writes`}</button>
      {result && <p role="status">{result}</p>}
    </article>}
    <button type="button" className="btn small" onClick={() => setLearnMore((v) => !v)}>{learnMore ? "Hide feature comparisons" : "Compare AI Guard, LLM Rules and Authorize"}</button>
    {learnMore && <div data-testid="feature-comparisons">{references.map((ref) => <details key={ref.name}><summary>{ref.name} · <strong>{ref.product}</strong></summary><p><strong>{ref.feature}</strong></p><p>{ref.text}</p></details>)}</div>}
    <details><summary>Process and credential detail</summary><p>PingFederate provides a separate token probe; PingOne Authorize answers the policy decision; PingOne Privilege authenticates MCP with the configured Agent Access Key. No yet-unproven PF-to-MCP federation is claimed. Test verification uses loopback fakes only.</p><p>Reset clears local records only. Real revoked keys, removed grants or disabled clients are never silently restored.</p></details>
  </section>;
}
