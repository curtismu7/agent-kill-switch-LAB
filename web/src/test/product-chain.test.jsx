import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { vi, afterEach } from 'vitest';
import KillScopes from '../components/KillScopes.jsx';
import ProductChain from '../components/ProductChain.jsx';

afterEach(() => vi.unstubAllGlobals());
function scopeConfig(configured = true) {
  vi.stubGlobal('fetch', vi.fn(async (url) => ({ ok: true, json: async () => (url === '/api/kill-scopes' ? { scopes: { client: { configured }, delegation: { configured: false }, agent: { configured: true } } } : { source: 'mock', records: [] }) })));
}

test('Details maps stop targets to exact Ping console features', () => {
  render(<KillScopes real={false} />);
  expect(document.body.textContent).toContain('PingFederate');
  expect(document.body.textContent).toContain('PingOne Privilege');
  expect(document.body.textContent).toContain('PingOne Authorize');
  fireEvent.change(screen.getByLabelText('Scope to execute'), { target: { value: 'agent' } });
  expect(document.body.textContent).toContain('Agent Access Keys → Revoked');
  fireEvent.change(screen.getByLabelText('Scope to execute'), { target: { value: 'delegation' } });
  expect(document.body.textContent).toContain('person-agent grant');
  fireEvent.click(screen.getByRole('button', { name: 'Compare AI Guard, LLM Rules and Authorize' }));
  expect(document.body.textContent).toContain('One call, not a durable kill');
});

test('Real confirmation submits only the selected, separately configured scope', async () => {
  scopeConfig(true); render(<KillScopes real />);
  await waitFor(() => { const option=screen.getAllByRole('option').find((o)=>o.textContent.includes('All users')); expect(option).toBeEnabled(); expect(option).not.toHaveProperty('disabled',true); });
  fireEvent.change(screen.getByLabelText('Scope to execute'), { target: { value: 'client' } });
  const before = screen.getByRole('button', { name: /Execute All users/ }); expect(before).toBeDisabled();
  fireEvent.change(screen.getByLabelText('Typed blast-radius confirmation'), { target: { value: 'DISABLE ALL USERS' } });
  expect(before).toBeEnabled();
  fireEvent.click(before);
  await waitFor(() => expect(fetch).toHaveBeenCalledWith('/api/kill-scopes/client', expect.objectContaining({ body: expect.stringContaining('DISABLE ALL USERS') })));
});

test('Real agent scope sends the exact revoke-agent-key confirmation', async () => {
  const writes=[]; vi.stubGlobal('fetch',vi.fn(async(url,init={})=>{
    if(init.method==='POST') writes.push([url,JSON.parse(init.body)]);
    return {ok:true,json:async()=>url==='/api/kill-scopes'?{scopes:{agent:{configured:true}}}:{source:'real',summary:'stub observation'}};
  }));
  render(<KillScopes real />);
  fireEvent.change(screen.getByLabelText('Scope to execute'),{target:{value:'agent'}});
  fireEvent.change(screen.getByLabelText('Typed blast-radius confirmation'),{target:{value:'REVOKE AGENT KEY'}});
  fireEvent.click(screen.getByRole('button',{name:/Execute Every run/}));
  await waitFor(()=>expect(writes).toEqual([['/api/kill-scopes/agent',{confirmation:'REVOKE AGENT KEY',operator:'local-operator'}]]));
});

test('Real product panel has no independent unchecked shared-key revoke shortcut', async () => {
  const calls=[]; vi.stubGlobal('fetch', vi.fn(async (url, init) => { calls.push([url,init]); return { ok: true, json: async()=>({ source:'real',records:[] }) }; }));
  render(<ProductChain source="real" operator="o" />);
  await waitFor(() => expect(fetch).toHaveBeenCalledWith('/api/product-chain', expect.objectContaining({ method: 'GET' })));
  expect(screen.getByRole('button', { name: /Mock shared-key revoke/ })).toBeDisabled();
  expect(document.body.textContent).toContain('Privilege');
});
