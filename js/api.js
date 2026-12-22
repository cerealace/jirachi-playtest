// Online runs: talks to the Bakumon backend when CONFIG.api.base is set (see KYO-INTEGRATION.md).
// With no base the game stays fully offline and these calls do nothing.
import { CONFIG } from './config.js';

const base = () => (CONFIG.api.base || '').replace(/\/$/, '');
export const apiOn = () => !!base();

async function call(path, body) {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), CONFIG.api.timeoutMs);
  try {
    const r = await fetch(base() + path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: ctl.signal, credentials: 'include' } : { signal: ctl.signal, credentials: 'include' });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || 'HTTP ' + r.status);
    return j;
  } finally { clearTimeout(t); }
}

// POST /start  { ign, mode, seed, version }  ->  { runId }
export const startRun = d => apiOn() ? call('/start', d) : Promise.resolve(null);
// POST /split  { runId, wish, cs }  ->  {}          (optional: one call per wish)
export const sendSplit = d => apiOn() ? call('/split', d).catch(() => null) : Promise.resolve(null);
// POST /finish { runId, ign, mode, seed, cs, splits[12], rider, code, version }  ->  { ok, rank, best, flagged }
export const finishRun = d => apiOn() ? call('/finish', d) : Promise.resolve(null);
// GET  /leaderboard?mode=hunt|impossible&limit=20  ->  { mode, rows: [{ rank, ign, cs, rider, at }] }
export const leaderboard = (mode, limit = 20) => apiOn() ? call(`/leaderboard?mode=${encodeURIComponent(mode)}&limit=${limit}`) : Promise.resolve(null);
