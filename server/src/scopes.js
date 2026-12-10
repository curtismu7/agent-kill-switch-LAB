// Kill scopes are different operations on different Ping products, never aliases for one key shutdown.
import { randomUUID } from 'node:crypto';
const bounded = (v, n = 120) => String(v || '').replace(/[\r\n]+/g, ' ').slice(0, n);
export const scopeDetails = [
  { id: 'client', name: 'All users of this OAuth/OIDC client', product: 'PingFederate', object: 'configured OAuth/OIDC client', position: 'Client administration and future token issuance', confirmation: 'DISABLE ALL USERS', setting: 'KS_PF_ADMIN_CLIENT_ID / KS_PF_ADMIN_CLIENT_SECRET' },
  { id: 'delegation', name: 'This user’s agent delegation', product: 'PingOne Privilege', object: 'configured person-agent PAC policy/grant', position: 'Grant lookup before MCP execution', confirmation: 'REVOKE THIS USER', setting: 'KS_PRIV_USER_GRANT' },
  { id: 'agent', name: 'Every run using this agent key', product: 'PingOne Privilege', object: 'configured Agent Access Key', position: 'After Authorize PERMIT, before MCP execution', confirmation: 'REVOKE AGENT KEY', setting: 'KS_PRIV_KEY_NAME' },
  { id: 'call', name: 'This one tool request', product: 'PingOne Authorize', object: 'Decision Endpoint PERMIT / DENY', position: 'Before the Privilege MCP call', confirmation: null, setting: 'KS_P1_DECISION_URL' },
];
const record = (state, s, status, note) => { const x = { kind: `${s.product}.${s.id}`, status, note }; state.records.push(x); if (state.records.length > 100) state.records.shift(); return x; };
export function createScopeKills({ values, fetchImpl = fetch, guard = () => () => {} }) {
  const states = Object.fromEntries(scopeDetails.map((s) => [s.id, { ...s, records: [] }]));
  const configured = (s) => s.id === 'call' || s.id === 'agent' || (s.id === 'client' ? Boolean(values.KS_PF_ADMIN_CLIENT_ID && values.KS_PF_ADMIN_CLIENT_SECRET && values.KS_PF_ADMIN_URL && values.KS_PF_ADMIN_CLIENT_ID !== values.KS_PF_CLIENT_ID) : Boolean(values.KS_PRIV_USER_GRANT));
  async function call(state, url, init) {
    const release = guard(new URL(url).hostname); try {
      const r = await fetchImpl(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(15000), headers: { Accept: 'application/json', ...(init.headers || {}) } });
      record(state, state, r.status, r.ok ? 'Observed successful HTTP response; token values and secret fields are withheld.' : 'Observed upstream refusal');
      const data = await r.json().catch(() => null);
      if (r.status === 404) throw Object.assign(new Error('The configured object was not found.'), { statusCode: 404 });
      if (!r.ok) throw Object.assign(new Error(`The configured upstream returned HTTP ${r.status}; no success is assumed.`), { statusCode: 502 });
      return data;
    } finally { release(); }
  }
  return {
    state: () => Object.fromEntries(Object.entries(states).map(([id, s]) => [id, { ...s, configured: configured(s), records: s.records }])),
    kill: async (id, confirmation, operator) => {
      const s = states[id]; if (!s || id === 'call') throw Object.assign(new Error('Choose client, delegation or agent. Authorize DENY is a per-call decision, not a durable kill.'), { statusCode: 400, code: 'bad_scope' });
      if (confirmation !== s.confirmation) throw Object.assign(new Error(`Type ${s.confirmation} exactly to confirm this blast radius.`), { statusCode: 400, code: 'confirmation_required' });
      if (!configured(s)) throw Object.assign(new Error(`Configure ${s.setting} separately; no broader credential will be substituted.`), { statusCode: 409, code: 'scope_not_configured' });
      if (id === 'client') {
        const u = new URL(values.KS_PF_ADMIN_URL); if (!['https:', 'http:'].includes(u.protocol)) throw Object.assign(new Error('The PF admin URL must use HTTPS (HTTP only for a local stub).'), { statusCode: 409, code: 'invalid_admin_origin' }); u.pathname = u.pathname.replace(/\/$/, '') + '/pf-admin-api/v1/oauth/clients/' + encodeURIComponent(values.KS_PF_CLIENT_ID);
        const current = await call(s, u, { headers: { Authorization: `Basic ${Buffer.from(`${values.KS_PF_ADMIN_CLIENT_ID}:${values.KS_PF_ADMIN_CLIENT_SECRET}`).toString('base64')}` } });
        if (!current || typeof current !== 'object' || Array.isArray(current) || typeof current.clientId !== 'string') throw Object.assign(new Error('The PingFederate client read-back was incomplete; no update was written.'), { statusCode: 502, code: 'invalid_client_readback' });
        await call(s, u, { method: 'PUT', headers: { Authorization: `Basic ${Buffer.from(`${values.KS_PF_ADMIN_CLIENT_ID}:${values.KS_PF_ADMIN_CLIENT_SECRET}`).toString('base64')}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ ...current, enabled: false }) });
        const after = await call(s, u, { headers: { Authorization: `Basic ${Buffer.from(`${values.KS_PF_ADMIN_CLIENT_ID}:${values.KS_PF_ADMIN_CLIENT_SECRET}`).toString('base64')}` } });
        if (after?.enabled !== false) throw Object.assign(new Error('The disabled state was not confirmed on read-back.'), { statusCode: 502 });
        s.disabled = true; return { ok: true, scope: id, object: s.object, operator: bounded(operator, 40), summary: 'PingFederate read-back confirms the configured OAuth/OIDC client is disabled for its users. This does not erase already-issued tokens.', state: s };
      }
      if (id === 'delegation') {
        const u = `${values.KS_PRIV_CONSOLE_URL.replace(/\/$/, '')}/api/${encodeURIComponent(values.KS_PRIV_TENANT)}/v1/pacpolicys/default/${encodeURIComponent(values.KS_PRIV_USER_GRANT)}`;
        await call(s, u, { method: 'DELETE', headers: { 'x-api-key': values.KS_PRIV_API_KEY, 'x-api-secret': values.KS_PRIV_API_SECRET, 'x-procyon-session-id': randomUUID() } });
        try { await call(s, u, { headers: { 'x-api-key': values.KS_PRIV_API_KEY, 'x-api-secret': values.KS_PRIV_API_SECRET, 'x-procyon-session-id': randomUUID() } }); throw Object.assign(new Error('The person-agent grant still reads back after deletion; do not claim it stopped.'), { statusCode: 502 }); }
        catch (e) { if (e.statusCode !== 404) throw e; }
        s.revoked = true; return { ok: true, scope: id, object: s.object, operator: bounded(operator, 40), summary: 'The explicitly configured person-agent Privilege grant was deleted. The shared Agent Access Key was NOT revoked.', state: s };
      }
      throw Object.assign(new Error('Use the shared-agent action which performs a key read-back, revocation and an actual next MCP call.'), { statusCode: 409, code: 'use_agent_action' });
    },
  };
}
