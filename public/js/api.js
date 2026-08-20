/**
 * api.js — Fetch wrapper for KON-BOLA? backend API.
 * Automatically attaches the auth token from session storage.
 */

async function api(method, path, body = null) {
  const token = await getAccessToken();

  const headers = { 'Content-Type': 'application/json' };
  if (token) headers['Authorization'] = `Bearer ${token}`;

  const opts = { method, headers };
  if (body) opts.body = JSON.stringify(body);

  const res = await fetch(path, opts);
  const data = await res.json().catch(() => ({}));

  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    throw err;
  }

  return data;
}

window.api = api;
