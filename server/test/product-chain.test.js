import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRealChain } from '../src/realChain.js';
import { realConfig } from '../src/realConfig.js';
import { createMockChain } from '../src/mockChain.js';
import { createApp } from '../src/app.js';
import { createRuntime } from '../src/runtime.js';
import { createScopeKills } from '../src/scopes.js';
import { createProductController } from '../src/realController.js';


const URLS = { KS_PF_TOKEN_URL: 'https://pf.example/token', KS_P1_TOKEN_URL: 'https://p1.example/token', KS_P1_DECISION_URL: 'https://api.example/decision', KS_PRIV_CONSOLE_URL: 'https://priv.example', KS_PRIV_MCP_URL: 'https://gateway.example/lab-banking-full/mcp' };
const ENV = { ...URLS, KS_PF_CLIENT_ID: 'pf-id', KS_PF_CLIENT_SECRET: 'pf-secret', KS_P1_CLIENT_ID: 'p1-id', KS_P1_CLIENT_SECRET: 'p1-secret', KS_PRIV_TENANT: 'example-tenant', KS_PRIV_API_KEY: 'api-key', KS_PRIV_API_SECRET: 'api-secret', KS_PRIV_KEY_NAME: 'lab-banking-full-key', KS_PRIV_AGENT_KEY: 'agent-key', KS_PF_SCOPE: 'mcp' };
const res = (status, data) => new Response(data === undefined ? '' : JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
function fake({ decision = 'PERMIT', revoked = false, nextStatus = 401, preserve = true, adminUrl = 'https://pf.example' } = {}) {
  const requests = [];

  const fetch = async (url, init) => {
    requests.push({ url, init });
    if (String(url).includes('/token')) return res(200, { access_token: `secret-token-${requests.length}` });
    if (String(url).includes('/decision')) return res(200, { decision, correlationId: 'd1' });
    if (String(url).includes('/agentaccesskeys/')) {
      if (init.method === 'PUT') { assert.equal(preserve, true); assert.equal(JSON.parse(init.body).Spec.CustomSetting, 'preserved'); revoked = true; }
      return res(200, { ObjectMeta: { Name: 'lab-banking-full-key' }, Spec: { Scopes: { Elems: ['mcp'] }, CustomSetting: 'preserved', Revoked: revoked } });
    }
    if (String(url).includes('/mcp')) { const status = revoked ? nextStatus : 200; return res(status, status === 200 ? { jsonrpc: '2.0', id: 1, result: { tools: [{ name: 'lookup' }] } } : { error: 'invalid key' }); }
    return res(404, {});
  };
  return { fetch, requests };
}

test('Mock shows the four product stages without a product or configuration', async () => {
  const c = createMockChain(); const r = await c.run();
  assert.equal(r.ok, true); assert.equal(r.source, 'mock');
  assert.deepEqual(r.records.map((x) => x.kind), ['pingfederate.token', 'authorize.decision', 'privilege.mcp']);
  const kill = await c.kill({ operator: 'test' }); assert.equal(kill.nextCallRefused, true); assert.equal(kill.nextCallStatus, 401);
  assert.equal((await c.kill({})).status, 409);
  assert.equal(c.reset().revoked, false);
});

test('Real configuration never enables with missing settings or public http', () => {
  assert.equal(realConfig({}).configured, false);
  assert.equal(realConfig({ ...ENV, KS_PF_TOKEN_URL: 'http://pf.example/token' }).configured, false);
  assert.equal(realConfig(ENV).configured, true);
});

test('Real observes the product chain and never exposes issued tokens or credentials', async () => {
  const f = fake(); const c = createRealChain({ values: ENV, fetchImpl: f.fetch });
  const r = await c.run(); assert.equal(r.ok, true, r.message);
  const shown = JSON.stringify(r);
  for (const secret of ['secret-token', 'pf-secret', 'p1-secret', 'api-secret', 'agent-key']) assert.equal(shown.includes(secret), false);
  assert.equal(f.requests.length, 4); assert.match(f.requests[3].url, /lab-banking-full/);
});

test('Authorize statement payload can never echo the issued opaque token', async () => {
  const opaque = 'opaque-issued-token-ddd6d3a3489b4a0f';
  const fetchImpl = async (url) => String(url).includes('/token') ? res(200, { access_token: opaque }) : String(url).includes('/decision') ? res(200, { decision: 'PERMIT', statements: [{ code: 'statement', payload: opaque }] }) : res(200, { jsonrpc: '2.0', id: 1, result: { tools: [] } });
  const out = await createRealChain({ values: ENV, fetchImpl }).run();
  assert.equal(out.ok, true);
  assert.equal(JSON.stringify(out).includes(opaque), false);
  assert.equal(out.records.find((record) => record.kind === 'authorize.evidence').statements[0].payload, '[redacted]');
});

test('Authorize DENY fails closed with no Privilege call', async () => {
  const f = fake({ decision: 'DENY' }); const c = createRealChain({ values: ENV, fetchImpl: f.fetch });
  const r = await c.run(); assert.equal(r.ok, false); assert.equal(r.error, 'authorize_denied');
  assert.equal(f.requests.some((x) => String(x.url).includes('/mcp')), false);
  assert.equal(f.requests.some((x) => String(x.url).includes('agentaccesskeys')), false);
});

test('Kill preserves the key read-back, revokes and actually attempts the next call', async () => {
  const f = fake(); const c = createRealChain({ values: ENV, fetchImpl: f.fetch });
  const r = await c.kill({ operator: 'test' });
  assert.equal(r.ok, true, r.message); assert.equal(r.revoked, true); assert.equal(r.nextCallRefused, true);
  const put = f.requests.find((x) => x.init.method === 'PUT' && String(x.url).includes('agentaccesskeys'));
  assert.equal(put.init.method, 'PUT');
  assert.deepEqual(f.requests.find((x) => x.url === put.url && x !== put).body, undefined);
  const saved = f.requests.find((x) => String(x.url).includes('agentaccesskeys') && x.init.method === 'PUT');
  assert.deepEqual(JSON.parse(saved.init.body).Spec, { Scopes: { Elems: ['mcp'] }, CustomSetting: 'preserved', Revoked: true });
  assert.equal(f.requests.at(-1).url, ENV.KS_PRIV_MCP_URL);
  assert.equal(JSON.stringify(r).includes('agent-key'), false);
});

test('An accepted call after revocation is not reported as stopped', async () => {
  const f = fake({ nextStatus: 200 }); const c = createRealChain({ values: ENV, fetchImpl: f.fetch });
  const r = await c.kill({ operator: 'test' });
  assert.equal(r.nextCallRefused, false); assert.match(r.summary, /NOT shown as stopped/);
  assert.equal(c.reset().revoked, true);
});

test('Per-user grant revocation never touches the shared client or Agent Access Key', async () => {
  const seen = [];
  const fetchImpl = async (url, init = {}) => {
    seen.push({ url: String(url), init });
    if (init.method === 'DELETE') return res(200, {});
    return res(404, { error: 'not_found' });
  };
  const scopes = createScopeKills({ values: { ...ENV, KS_PRIV_USER_GRANT: 'specific-user-agent-grant' }, fetchImpl });
  const r = await scopes.kill('delegation', 'REVOKE THIS USER', 'operator');
  assert.equal(r.ok, true, r.message);
  assert.equal(seen[0].url.includes('/pacpolicys/default/specific-user-agent-grant'), true);
  assert.equal(seen.some((x) => x.url.includes('/agentaccesskeys') || x.url.includes('/oauth/clients')), false);
  assert.equal(await scopes.kill('delegation', 'wrong', 'operator').catch((e) => e.code), 'confirmation_required');
});

test('All-users client disable is read-back and cannot hide behind a per-user action', async () => {
  const seen = [];
  const fetchImpl = async (url, init = {}) => { seen.push({ url: String(url), init }); return res(200, { clientId: 'agent-client', enabled: init.method === 'PUT' ? JSON.parse(init.body).enabled : false }); };
  const scopes = createScopeKills({ values: { ...ENV, KS_PF_ADMIN_CLIENT_ID: 'admin', KS_PF_ADMIN_CLIENT_SECRET: 'admin-secret', KS_PF_ADMIN_URL: 'https://pf.example' }, fetchImpl });
  const r = await scopes.kill('client', 'DISABLE ALL USERS', 'operator');
  assert.equal(r.ok, true);
  assert.equal(seen.some((x) => x.url.includes('/agentaccesskeys')), false);
  const update = seen.find((x) => x.init.method === 'PUT'); assert.equal(JSON.parse(update.init.body).enabled, false);
});

test('Mode switch drives both the public mode and product adapter', async () => {
  const controller = createProductController({ env: ENV, fetchImpl: fake().fetch });
  const srv = createApp({ runtime: createRuntime(), realController: controller, env: {} }).listen(0, '127.0.0.1');
  await new Promise((r) => srv.once('listening', r));
  const port = srv.address().port;
  const call = (p, body) => fetch(`http://127.0.0.1:${port}${p}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(async (r) => ({ status: r.status, json: await r.json() }));
  try {
    assert.equal((await call('/api/mode', { source: 'mock' })).json.source, 'mock');
    assert.equal((await call('/api/product-chain/run', {})).json.source, 'mock');
    assert.equal((await call('/api/mode', { source: 'real' })).json.source, 'real');
    assert.equal((await call('/api/product-chain/run', {})).json.source, 'real');
  } finally { srv.closeAllConnections(); await new Promise((r) => srv.close(r)); }
});

test('Every Real key revoke entry point requires the exact confirmation', async () => {
  const c = createProductController({ env: ENV, fetchImpl: fake().fetch });
  const srv = createApp({ runtime: createRuntime(), realController: c, env: {} }).listen(0, '127.0.0.1'); await new Promise(r => srv.once('listening', r));
  try {
    await fetch(`http://127.0.0.1:${srv.address().port}/api/mode`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ source: 'real' }) });
    const r = await fetch(`http://127.0.0.1:${srv.address().port}/api/product-chain/kill`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ agentId: 'agent-alpha' }) });
    assert.equal(r.status, 400); assert.equal((await r.json()).error, 'confirmation_required');
  } finally { srv.closeAllConnections(); await new Promise(r => srv.close(r)); }
});

test('An upstream 500 after a revoked read-back is inconclusive, not an auth refusal', async () => {
  const f=fake({nextStatus:500}); const c=createRealChain({ values: ENV,fetchImpl:f.fetch}); const r=await c.kill({operator:'o'});
  assert.equal(r.revocationReadBack,true); assert.equal(r.nextCallAttempted,true); assert.equal(r.nextCallRefused,null); assert.match(r.summary,/inconclusive/);
});

test('An invalid PF admin response never becomes a PUT', async () => {
  const seen=[]; const fetchImpl=async(url,init={})=>{seen.push({url,init});return res(200,null);};
  const c=createScopeKills({values:{...ENV,KS_PF_ADMIN_URL:'https://pf.example',KS_PF_ADMIN_CLIENT_ID:'admin',KS_PF_ADMIN_CLIENT_SECRET:'admin-secret'},fetchImpl});
  await assert.rejects(c.kill('client','DISABLE ALL USERS'),/incomplete/);assert.equal(seen.some(x=>x.init.method==='PUT'),false);
});

test('Real Run is serialized against both independently scoped mutations', async () => {
  let firstResolve; const gate=new Promise(r=>{firstResolve=r}); const seen=[]; let first=true;
  let core = fake();
  const transport = async (url, init={}) => {
    seen.push(String(url));
    if (first) { first = false; await gate; }
    if (String(url).includes('/oauth/clients')) return res(200,{clientId:'agent-client',enabled:init.method==='PUT'?false:true});
    if (String(url).includes('/pacpolicys')) return init.method === 'DELETE' ? res(200,{}) : res(404,{error:'not_found'});
    return core.fetch(url, init);
  };
  const c=createProductController({env:{...ENV,KS_PF_ADMIN_CLIENT_ID:'admin',KS_PF_ADMIN_CLIENT_SECRET:'admin-secret',KS_PRIV_USER_GRANT:'specific-user-agent-grant',KS_PF_ADMIN_URL:'https://pf.example'},fetchImpl:transport});
  const running = c.run(); const client = c.killScope('client','DISABLE ALL USERS'); firstResolve(); await running; await client;
  assert.ok(seen.indexOf(ENV.KS_PRIV_MCP_URL) < seen.findIndex((u)=>u.includes('/oauth/clients')), 'client admin read comes after real run');
  const run2 = c.run(); const user = c.killScope('delegation','REVOKE THIS USER'); await run2; await user;
  assert.ok(seen.lastIndexOf(ENV.KS_PRIV_MCP_URL) < seen.findIndex((u)=>u.includes('/pacpolicys')), 'grant delete follows the serialized run');
});

test('Old synthetic controls are refused when the Real product mode is selected', async () => {
  const f=fake();const controller=createProductController({env:ENV,fetchImpl:f.fetch});controller.select('real');
  const srv=createApp({runtime:createRuntime(),realController:controller,env:{}}).listen(0,'127.0.0.1');await new Promise(r=>srv.once('listening',r));
  for(const p of ['/api/scenarios/normal/run','/api/kill']){const r=await fetch(`http://127.0.0.1:${srv.address().port}${p}`,{method:'POST',headers:{'content-type':'application/json'},body:'{}'});assert.equal(r.status,409);}
  srv.closeAllConnections();await new Promise(r=>srv.close(r));
});

test('Run and Kill cannot overlap', async () => {
  let release; const gate = new Promise((r) => { release = r; });
  let first = true; const f = fake(); const original = f.fetch;
  f.fetch = async (...args) => { if (first) { first = false; await gate; } return original(...args); };
  const c = createRealChain({ values: ENV, fetchImpl: f.fetch });
  const both = [c.run(), c.kill({})]; release(); const out = await Promise.all(both);
  assert.equal(out.every((r) => r.ok), true);
  assert.equal(f.requests.findIndex((x) => x.init.method === 'PUT') > f.requests.findIndex((x) => String(x.url).includes('/mcp')), true);
});
