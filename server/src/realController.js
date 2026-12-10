// One mode and one mutation queue govern every product-feature action. Nothing uses a tenant in Mock.
import { realConfig, realReason } from './realConfig.js';
import { createMockChain } from './mockChain.js';
import { createRealChain } from './realChain.js';
import { installNetguard, permit } from './netguard.js';
import { createScopeKills } from './scopes.js';

const NO_REAL = 'Real is not configured. Add this lab\'s PingFederate, PingOne Authorize, Privilege console, key and MCP settings to this lab\'s .env.';

export function createProductController({ env = process.env, fetchImpl = fetch, now, initialSource = null } = {}) {
  const config = realConfig(env);
  if (config.configured) installNetguard();
  const mock = createMockChain();
  const real = config.configured ? createRealChain({ values: config.values, fetchImpl, guard: permit, now }) : null;
  const scopes = config.configured ? createScopeKills({ values: config.values, fetchImpl, guard: permit }) : null;
  let state = (initialSource || (config.configured ? 'real' : 'mock')) === 'real' && config.configured ? 'real' : 'mock';
  const sourceState = { get source() { return state; }, set source(next) { state = next; } };
  const mockScopeRecords = [];
  let tail = Promise.resolve();
  const serialize = (fn) => { const next = tail.then(fn, fn); tail = next.catch(() => {}); return next; };
  function safeError(error) {
    let message = String(error.message || 'The upstream outcome is unknown.');
    for (const secret of config.secrets) if (secret) message = message.replaceAll(secret, '[redacted]');
    return { ok: false, status: Number(error.statusCode || error.status) || 502, error: error.code || 'upstream_error', message: message.slice(0, 250) };
  }
  function select(source) {
    if (source === 'real' && !config.configured) return { ok: false, status: 409, error: 'not_configured', message: realReason(config) };
    state = source;
    return { ok: true };
  }
  return {
    available: () => config.configured,
    reason: () => config.configured ? null : realReason(config),
    select,
    sourceState: () => sourceState,
    scopes: () => state === 'real' ? scopes?.state() || {} : Object.fromEntries(['client', 'delegation', 'agent'].map((id) => [id, { configured: true, mode: 'mock', records: mockScopeRecords.filter((r) => r.scope === id) }])),
    killScope: (id, confirmation, operator) => serialize(() => {
      if (state !== 'real') {
        const phrases = { client: 'DISABLE ALL USERS', delegation: 'REVOKE THIS USER', agent: 'REVOKE AGENT KEY' };
        if (confirmation !== phrases[id]) return { ok: false, status: 400, error: 'confirmation_required', message: `Type ${phrases[id] || 'the selected scope phrase'} exactly.` };
        mockScopeRecords.push({ scope: id, feature: id === 'client' ? 'PingFederate OAuth/OIDC Clients Enabled=false' : id === 'delegation' ? 'PingOne Privilege scoped grant DELETE + 404' : 'PingOne Privilege Agent Access Key Revoked=true', status: id === 'delegation' ? 404 : 200, simulated: true });
        return { ok: true, source: 'mock', scope: id, mock: true, summary: `SIMULATED ${id} stop: ${mockScopeRecords.at(-1).feature}. No Ping product, client, user or shared key was contacted.` };
      }
      if (id === 'agent') {
        if (confirmation !== 'REVOKE AGENT KEY') return { ok: false, status: 400, error: 'confirmation_required', message: 'Type REVOKE AGENT KEY exactly.' };
        return real.kill({ operator });
      }
      return scopes.kill(id, confirmation, operator).catch(safeError);
    }),
    run: async () => state === 'real' ? serialize(() => real.run()) : mock.run(),
    kill: async (body) => {
      if (state !== 'real') return mock.kill(body);
      if (body.confirmation !== 'REVOKE AGENT KEY') return { ok: false, status: 400, error: 'confirmation_required', message: 'Type REVOKE AGENT KEY exactly. Every Real key-revocation entry point requires it.' };
      return serialize(() => real.kill(body));
    },
    reset: async () => { mockScopeRecords.length = 0; return state === 'real' ? real.reset() : mock.reset(); },
    state: () => ({ source: state, ...(state === 'real' ? real.evidence() : mock.state()) }),
  };
}
