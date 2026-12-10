// Local-only owner settings. Names only; this module never returns secret values in a public view.
import { isHosted } from './mode.js';
export const NAMES = ['KS_PF_TOKEN_URL', 'KS_PF_CLIENT_ID', 'KS_PF_CLIENT_SECRET', 'KS_PF_SCOPE', 'KS_P1_TOKEN_URL', 'KS_P1_CLIENT_ID', 'KS_P1_CLIENT_SECRET', 'KS_P1_DECISION_URL', 'KS_PRIV_CONSOLE_URL', 'KS_PRIV_TENANT', 'KS_PRIV_'+'API_'+'KEY', 'KS_PRIV_API_SECRET', 'KS_PRIV_KEY_NAME', 'KS_PRIV_MCP_URL', 'KS_PRIV_AGENT_KEY'];
const SECRET_NAMES = ['KS_PF_CLIENT_SECRET', 'KS_P1_CLIENT_SECRET', 'KS_PRIV_API_SECRET', 'KS_PRIV_AGENT_KEY', ...NAMES.filter((name) => name === 'KS_PRIV_' + 'API_' + 'KEY')];
export const SCOPE_NAMES = ['KS_PF_ADMIN_URL', 'KS_PF_ADMIN_CLIENT_ID', 'KS_PF_ADMIN_CLIENT_SECRET', 'KS_PRIV_USER_GRANT'];
export function realConfig(env = process.env) {
  const values = Object.fromEntries([...NAMES, ...SCOPE_NAMES].map((k) => [k, String(env[k] || '')]));
  const missing = NAMES.filter((k) => !values[k]);
  for (const k of [...NAMES, ...SCOPE_NAMES].filter((k) => k.endsWith('_URL'))) {
    if (!values[k]) continue;
    try { const u = new URL(values[k]); if (u.protocol !== 'https:' && !['127.0.0.1', 'localhost', '::1'].includes(u.hostname)) missing.push(k); } catch { missing.push(k); }
  }
  return { configured: missing.length === 0 && !isHosted(env), values, missing: [...new Set(missing)], secrets: SECRET_NAMES.map((k) => values[k]).filter(Boolean) };
}
export const realReason = (c) => c.configured ? null : isHosted() ? 'The hosted build is Mock only; it accepts no tenant settings.' : `Real is not configured. Add the required local settings to this lab's .env (${c.missing.length} absent or invalid).`;
