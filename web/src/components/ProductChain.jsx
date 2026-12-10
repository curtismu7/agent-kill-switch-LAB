import React, { useEffect, useState } from "react";
import JsonPane from "./JsonPane.jsx";
async function api(path, method = "GET", body) {
  const response = await fetch(path, { method, headers: { Accept: "application/json", ...(body === undefined ? {} : { "Content-Type": "application/json" }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  let data = null; try { data = await response.json(); } catch { /* structured fallback below */ }
  if (!response.ok) { const e = new Error(data?.message || `HTTP ${response.status}`); e.data = data; throw e; }
  return data;
}
export default function ProductChain({ source, operator, busy: outerBusy, onKill }) {
  const [run, setRun] = useState(null); const [error, setError] = useState(null); const [busy, setBusy] = useState(false);
  useEffect(() => { let live = true; api("/api/product-chain").then((x) => { if (live) { setRun(x); setError(null); } }).catch((e) => { if (live) setError(e.message); }); return () => { live = false; }; }, [source]);
  async function action(path, body) {
    setBusy(true); setError(null);
    try { const r = await api(path, "POST", body); setRun(r); return r; }
    catch (e) { setError(e.message); if (e.data) setRun(e.data); return null; }
    finally { setBusy(false); }
  }
  const records = run?.records || [];
  return <section className="panel" aria-labelledby="product-chain-h" data-testid="product-chain">
    <h2 id="product-chain-h">Product integration · Mock → Real</h2>
    <p><strong>{source === "real" ? "REAL" : "MOCK"}</strong> · PingFederate → PingOne Authorize → Privilege MCP. Authorize decides whether to call the tool; key revocation cuts off the agent&apos;s gateway credential.</p>
    <p className="hint">{source === "real" ? "Only actual upstream responses are evidence. Reset clears local records, never tenant access. Unrevoke is not offered." : "Deterministic simulated responses. Nothing leaves this machine; no product behavior is inferred from these Mock records."}</p>
    <p><strong>Scope of the kill below:</strong> {source === "real" ? "PingOne Privilege → Agent Registry → the configured shared Agent Access Key. Every run and user that reuses this key is affected—not just this browser." : "This browser’s simulated shared agent key. No Ping product is contacted."}</p>
    <button type="button" className="btn primary" disabled={busy || outerBusy} onClick={() => action("/api/product-chain/run", {})}>Run product chain</button>{" "}
    <button type="button" className="btn danger" disabled={source === "real" || busy || outerBusy || run?.revoked} onClick={async () => { const r = await action("/api/product-chain/kill", { agentId: "agent-alpha", operator: operator || "operator" }); if (r?.ok) onKill?.(); }}>Mock shared-key revoke · this browser only</button>{" "}
    <button type="button" className="btn" disabled={busy || outerBusy} onClick={() => action("/api/product-chain/reset", {})}>Clear local run</button>
    {run?.summary && <p role="status">{run.summary}</p>}
    {error && <p role="alert" className="banner">{error}</p>}
    <ol>{records.map((record, i) => <li key={`${record.kind}-${i}`}><strong>{record.kind}</strong> {record.decision && <span>· {record.decision}</span>} {record.status && <span>· HTTP {record.status}</span>}<p>{record.evidence || record.error || "Observed upstream HTTP status; response body not exposed."}</p><details><summary>Request / response evidence</summary><JsonPane data={record} hot={["decision", "status", "error"]} /></details></li>)}</ol>
  </section>;
}
