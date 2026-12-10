// The Real adapter: tiny, explicit product calls. Its transports are injected in tests.
// Untrusted response bodies are not echoed; selected scalar fields below are all the browser needs.
import { createHash, randomUUID } from 'node:crypto';
import { redactText } from './redaction.js';

const MAX_RECORDS = 100;
const clean = (v, len = 250) => redactText(String(v ?? '')).slice(0, len);
async function responseOf(res) {
  const text = await res.text();
  let data = null; try { data = JSON.parse(text); } catch { /* opaque upstream response */ }
  return { status: res.status, ok: res.ok, data };
}
export function createRealChain({ values, fetchImpl = fetch, guard = () => () => {}, now = () => new Date().toISOString() }) {
  const records = [];
  let tail = Promise.resolve();
  let revoked = false;

  const tokenSecrets = new Set([values.KS_PF_CLIENT_SECRET, values.KS_P1_CLIENT_SECRET, values.KS_PRIV_API_KEY, values.KS_PRIV_API_SECRET, values.KS_PRIV_AGENT_KEY].filter(Boolean));
  const scrubSecrets = () => [...tokenSecrets, values.KS_PRIV_ADMIN_CLIENT_SECRET].filter(Boolean);
  const scrub = (v) => scrubSecrets().reduce((s, secret) => s.replaceAll(secret, '[redacted]'), String(v ?? ''));
  const cleanScalar = (v, len = 250) => ['string', 'number', 'boolean'].includes(typeof v) || v === null ? (typeof v === 'string' ? clean(scrub(v), len) : v) : undefined;
  async function call(kind, url, init = {}) {
    const release = guard(new URL(url).hostname);
    try {
      const result = await responseOf(await fetchImpl(url, { ...init, signal: AbortSignal.timeout(15000), redirect: 'error', headers: { Accept: 'application/json', traceparent: `00-${randomUUID().replaceAll('-', '')}-${randomUUID().replaceAll('-', '').slice(0, 16)}-01`, ...(init.headers || {}) } }));
      const record = { kind, request: { method: init.method || 'GET', url: clean(scrub(new URL(url).origin + new URL(url).pathname)) }, status: result.status };
      records.push(record); if (records.length > MAX_RECORDS) records.shift();
      return result;
    } catch (error) {
      records.push({ kind, request: { method: init.method || 'GET', url: clean(new URL(url).origin + new URL(url).pathname) }, error: /^Timeout|abort/i.test(error?.name || '') ? 'upstream_timeout' : 'upstream_unreachable' });
      if (records.length > MAX_RECORDS) records.shift();
      throw Object.assign(new Error(`${kind} was unreachable or timed out; its upstream outcome is unknown.`), { code: 'upstream_error' });
    } finally { release(); }
  }
  const basic = (id, secret) => `Basic ${Buffer.from(`${id}:${secret}`).toString('base64')}`;
  async function token(prefix) {
    const res = await call(`${prefix}.token`, values[`KS_${prefix}_TOKEN_URL`], { method: 'POST', headers: { Authorization: basic(values[`KS_${prefix}_CLIENT_ID`], values[`KS_${prefix}_CLIENT_SECRET`]), 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'client_credentials', scope: values.KS_PF_SCOPE || 'mcp' }) });
    if (!res.ok || typeof res.data?.access_token !== 'string') throw Object.assign(new Error(`${prefix} token issuance failed (${res.status}).`), { code: 'token_failed' });
    tokenSecrets.add(res.data.access_token);
    return res.data.access_token;
  }
  async function authorize(accessToken) {
    const res = await call('authorize.decision', values.KS_P1_DECISION_URL, { method: 'POST', headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ parameters: { DecisionContext: 'McpToolCall', AgentId: 'agent-alpha', Operation: 'tools/list' } }) });
    const effect = String(res.data?.decision || res.data?.result?.decision || '').toUpperCase();
    records.push({ kind: 'authorize.evidence', decisionId: cleanScalar(res.data?.correlationId || res.data?.id), decision: String(effect), statements: Array.isArray(res.data?.statements) ? res.data.statements.slice(0, 10).map((s) => ({ code: cleanScalar(s?.code), payload: cleanScalar(s?.payload, 1000) })) : [] });
    if (!res.ok || effect !== 'PERMIT') throw Object.assign(new Error(`PingOne Authorize returned ${effect || `HTTP ${res.status}`}; the Privilege tool call was not made.`), { code: 'authorize_denied', decision: effect || 'UNREADABLE' });
  }
  async function mcp(key, kind = 'privilege.mcp') {
    return call(kind, values.KS_PRIV_MCP_URL, { method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }) });
  }
  async function privCall(method, body) {
    return call('privilege.console', `${values.KS_PRIV_CONSOLE_URL.replace(/\/$/, '')}/api/${encodeURIComponent(values.KS_PRIV_TENANT)}/v1/agentaccesskeys/default/${encodeURIComponent(values.KS_PRIV_KEY_NAME)}`, { method, headers: { 'x-api-key': values.KS_PRIV_API_KEY, 'x-api-secret': values.KS_PRIV_API_SECRET, 'x-procyon-session-id': randomUUID(), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  }
  function serialize(operation) {
    const next = tail.then(operation, operation); tail = next.catch(() => {}); return next;
  }
  function failure(error, extra = {}) { return { ok: false, status: error.status || (error.code === 'authorize_denied' ? 403 : error.code === 'token_failed' || error.code === 'upstream_error' ? 502 : 400), error: error.code || 'real_operation_failed', message: clean(scrub(error.message)), ...extra }; }
  return {
    info: () => ({ revoked, records: structuredClone(records) }),
    redact: (text) => scrubSecrets().reduce((s, secret) => s.replaceAll(secret, '[redacted]'), clean(text)),
    run: () => serialize(async () => {
      try {
        await token('PF'); await authorize(await token('P1'));
        const r = await mcp(values.KS_PRIV_AGENT_KEY);
        const valid = r.ok && r.data?.jsonrpc === '2.0' && r.data.id === 1 && Array.isArray(r.data?.result?.tools);
        if (!valid) return failure(Object.assign(new Error(`Privilege MCP tools/list was not a successful JSON-RPC result (${r.status}).`), { code: 'mcp_failed', status: 502 }));
        return { ok: true, source: 'real', summary: 'Observed separate responses: PingFederate issued a token; Authorize returned PERMIT; Privilege accepted the configured Agent Access Key for MCP tools/list. This does not prove PF-token federation to the MCP door.', records: structuredClone(records) };
      } catch (e) { return failure(e, { records: structuredClone(records) }); }
    }),
    kill: ({ operator }) => serialize(async () => {
      try {
        const before = await privCall('GET');
        if (!before.ok || !before.data || typeof before.data !== 'object' || Array.isArray(before.data)) return failure(Object.assign(new Error('The Privilege key could not be read back; no revocation was sent.'), { code: 'key_read_failed', status: 502 }));
        if (before.data.Spec?.Revoked === true) { revoked = true; return failure(Object.assign(new Error('This Privilege agent key is already revoked.'), { code: 'already_revoked' }), { revoked }); }
        const updated = await privCall('PUT', { ...before.data, Spec: { ...before.data.Spec, Revoked: true } });
        if (!updated.ok) return failure(Object.assign(new Error(`Privilege key revocation returned HTTP ${updated.status}; read the key again before assuming its state.`), { code: 'revoke_failed', status: 502 }));
        const confirmed = await privCall('GET');
        if (confirmed.data?.Spec?.Revoked !== true) return failure(Object.assign(new Error('Revocation was not confirmed by a read-back; the key state is unknown.'), { code: 'revoke_unconfirmed', status: 502 }));
        revoked = true;
        const next = await mcp(values.KS_PRIV_AGENT_KEY, 'privilege.next-call');
        return { ok: true, source: 'real', operator: clean(scrub(operator), 40), revoked: true, revocationReadBack: true, nextCallAttempted: true, nextCallRefused: next.ok ? false : [401, 403].includes(next.status) ? true : null, nextCallStatus: next.status, summary: next.ok ? 'The key read-back is revoked, but the next MCP request was accepted. Access is NOT shown as stopped.' : [401, 403].includes(next.status) ? `The key read-back is revoked; the next attempted MCP request returned authentication/authorization refusal ${next.status}.` : `The key read-back is revoked; the next request returned ${next.status}, which is inconclusive—not proof of a credential refusal.`, records: structuredClone(records) };
      } catch (e) { return failure(e, { revoked, records: structuredClone(records) }); }
    }),
    evidence: () => ({ source: 'real', revoked, records: structuredClone(records), digest: createHash('sha256').update(JSON.stringify(records)).digest('hex').slice(0, 16) }),
    reset: () => { const count = records.length; records.length = 0; return { ok: true, cleared: count, revoked, tenantChanged: false, message: 'Cleared local evidence only. No tenant key, grant, token or policy was restored.' }; },
  };
}
