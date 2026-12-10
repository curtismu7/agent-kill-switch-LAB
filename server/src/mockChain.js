// Deterministic companion to realChain.js. Never calls a product or imports its configuration.
const at = (n) => new Date(Date.UTC(2026, 0, 1, 0, 0, n)).toISOString();
export function createMockChain() {
  let revoked = false;
  const records = (revoked = false) => [
    { kind: 'pingfederate.token', status: 200, at: at(0), request: { method: 'POST', url: 'mock://pingfederate/token' }, evidence: 'mock token issued; labelled, opaque and short-lived' },
    { kind: 'authorize.decision', status: 200, at: at(1), request: { method: 'POST', url: 'mock://pingone-authorize/decision' }, decisionId: 'mock-decision-1', decision: 'PERMIT', evidence: 'computed by the lab Mock' },
    { kind: 'privilege.mcp', status: 200, at: at(2), request: { method: 'POST', url: 'mock://privilege/tools-list' }, toolCount: 2, evidence: 'Mock MCP tools/list result' },
    ...(revoked ? [{ kind: 'privilege.key-revoked', status: 200, at: at(3), request: { method: 'PUT', url: 'mock://privilege/agent-key' }, evidence: 'Mock key Revoked:true read back' }, { kind: 'privilege.next-call', status: 401, at: at(4), request: { method: 'POST', url: 'mock://privilege/tools-list' }, evidence: 'the next attempted Mock MCP call was refused' }] : []),
  ];
  return {
    run: async () => { return { ok: true, source: 'mock', summary: 'Mock: PingFederate issues, Authorize permits, Privilege serves tools/list. These are simulated responses, not product observations.', records: records() }; },
    kill: async ({ operator }) => { if (revoked) return { ok: false, status: 409, error: 'already_revoked', message: 'The Mock key is already revoked; Reset clears this local state only.' }; revoked = true; return { ok: true, source: 'mock', operator, revoked, nextCallRefused: true, nextCallStatus: 401, summary: 'Mock: the key is marked revoked and the next attempted call is refused.', records: records(true) }; },
    state: () => ({ revoked, records: records(revoked) }),
    reset: () => { revoked = false; return { ok: true, source: 'mock', revoked, tenantChanged: false, message: 'Reset the Mock product chain; no product was contacted.' }; },
  };
}
