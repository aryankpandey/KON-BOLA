/**
 * auth.js — Supabase Auth client helpers
 *
 * Uses the Supabase JS CDN via ESM.
 * This file is loaded as a regular script and exposes globals.
 *
 * IMPORTANT: Only uses the ANON key here — never the service role key.
 */

// ── Supabase config (injected from server) ────────────────────
// The server writes these into a <script> tag on each page load via
// a lightweight config endpoint. We read them from window.__KB_CONFIG__.
// Fallback: placeholders (app won't work without real keys).

let _supabase = null;

function getConfig() {
  return window.__KB_CONFIG__ || {};
}

async function getSupabase() {
  if (_supabase) return _supabase;
  const { createClient } = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm');
  const cfg = getConfig();
  if (!cfg.url || !cfg.anonKey) {
    throw new Error('Supabase config not loaded. Make sure the server is running.');
  }
  _supabase = createClient(cfg.url, cfg.anonKey, {
    auth: {
      persistSession: true,
      storageKey: 'konbola-session'
    }
  });
  return _supabase;
}

// ── Session storage ───────────────────────────────────────────
function getStoredSession() {
  try {
    const raw = localStorage.getItem('konbola-session');
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed?.access_token) return null;
    // Check expiry
    if (parsed.expires_at && Date.now() / 1000 > parsed.expires_at) {
      localStorage.removeItem('konbola-session');
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function clearStoredSession() {
  localStorage.removeItem('konbola-session');
}

// ── Auth functions ────────────────────────────────────────────

async function signUp(email, password) {
  try {
    const sb = await getSupabase();
    const { data, error } = await sb.auth.signUp({ email, password });
    if (error) return { error: error.message };
    if (data.session) {
      localStorage.setItem('konbola-session', JSON.stringify(data.session));
    }
    return { data };
  } catch (err) {
    return { error: err.message };
  }
}

async function signIn(email, password) {
  try {
    const sb = await getSupabase();
    const { data, error } = await sb.auth.signInWithPassword({ email, password });
    if (error) return { error: error.message };
    if (data.session) {
      localStorage.setItem('konbola-session', JSON.stringify(data.session));
    }
    return { data };
  } catch (err) {
    return { error: err.message };
  }
}

async function signOut() {
  try {
    const sb = await getSupabase();
    await sb.auth.signOut();
  } catch {}
  clearStoredSession();
  window.location.href = '/login';
}

async function refreshSession() {
  try {
    const sb = await getSupabase();
    const { data, error } = await sb.auth.refreshSession();
    if (error || !data.session) {
      clearStoredSession();
      return null;
    }
    localStorage.setItem('konbola-session', JSON.stringify(data.session));
    return data.session;
  } catch {
    return null;
  }
}

/** Returns a valid access token, refreshing if needed. Returns null if unauthenticated. */
async function getAccessToken() {
  let session = getStoredSession();
  if (!session) return null;

  // If expiring in <60s, refresh
  if (session.expires_at && Date.now() / 1000 > session.expires_at - 60) {
    session = await refreshSession();
  }

  return session?.access_token || null;
}

/** Guard: redirect to login if not authenticated. */
async function requireLogin() {
  const token = await getAccessToken();
  if (!token) {
    window.location.href = `/login?next=${encodeURIComponent(window.location.pathname)}`;
    return null;
  }
  return token;
}

// ── Toast notifications ───────────────────────────────────────
function showToast(message, type = 'info', duration = 3000) {
  const container = document.getElementById('toast-container');
  if (!container) return;

  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  toast.textContent = message;
  container.appendChild(toast);

  setTimeout(() => {
    toast.classList.add('fade-out');
    toast.addEventListener('animationend', () => toast.remove(), { once: true });
  }, duration);
}

// ── Expose globally ───────────────────────────────────────────
window.getSupabase = getSupabase;
window.getStoredSession = getStoredSession;
window.clearStoredSession = clearStoredSession;
window.signUp = signUp;
window.signIn = signIn;
window.signOut = signOut;
window.getAccessToken = getAccessToken;
window.requireLogin = requireLogin;
window.showToast = showToast;
