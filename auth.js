// Shared sign-in and database access for index.html and recruitment-ats.html.
// Roles live in app_metadata, which only an admin can change. The database rules in
// schema.sql enforce them; the checks in the pages only decide what to show.
window.AMSAuth = (() => {
  'use strict';

  const URL_ = 'https://vufwhzisiuutlwzwpqat.supabase.co';
  const PUBLISHABLE_KEY = 'sb_publishable_Db0fZMWESi_Sq6urE3V-DA_SFhZIdRi';
  const LIBRARY = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.121.0/dist/umd/supabase.js';
  const LIBRARY_HASH = 'sha384-8iyj9fdzaHyaEbnrpV+/XO7DfQDpyCLUCXjvf8ZUSCdo2V6Tl2aFEkgp+PKsaN+p';
  const PAGE_SIZE = 1000;
  // Copies of shared data kept in this browser, removed on sign-out
  const CACHE_PREFIXES = ['ams_employees_', 'ams_attendance_', 'ams_leaves_', 'ams_shifts_', 'ams_stations_', 'ams_session_', 'ams_auth_', 'recruitment_ats_'];

  // Operators sign in with a username. Supabase accounts need an email-shaped ID, so the
  // username gets this ending. No mail is ever sent to it.
  const USERNAME_DOMAIN = '@operator.local';

  let clientPromise = null;

  function toEmail(login) {
    const value = login.trim().toLowerCase();
    return value.includes('@') ? value : value + USERNAME_DOMAIN;
  }

  function toName(email = '') {
    return email.endsWith(USERNAME_DOMAIN) ? email.slice(0, -USERNAME_DOMAIN.length) : email;
  }

  function loadLibrary() {
    if (window.supabase?.createClient) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const script = document.createElement('script');
      const timeout = setTimeout(() => reject(new Error('Supabase took too long to load. Check the internet and retry.')), 12000);
      script.src = LIBRARY;
      script.integrity = LIBRARY_HASH;
      script.crossOrigin = 'anonymous';
      script.onload = () => {
        clearTimeout(timeout);
        if (window.supabase?.createClient) resolve();
        else reject(new Error('Supabase loaded without its client.'));
      };
      script.onerror = () => {
        clearTimeout(timeout);
        reject(new Error('Could not load Supabase. Check access to cdn.jsdelivr.net and retry.'));
      };
      document.head.appendChild(script);
    });
  }

  function fetchWithTimeout(input, options = {}) {
    const url = typeof input === 'string' ? input : input.url;
    const controller = new AbortController();
    // CV files need longer than ordinary requests on slow connections
    const timeout = setTimeout(() => controller.abort(), url.includes('/storage/') ? 120000 : 15000);
    return window.fetch(input, { ...options, signal: controller.signal }).finally(() => clearTimeout(timeout));
  }

  function client() {
    if (!clientPromise) {
      clientPromise = loadLibrary()
        .then(() => window.supabase.createClient(URL_, PUBLISHABLE_KEY, { global: { fetch: fetchWithTimeout } }))
        .catch((error) => { clientPromise = null; throw error; });
    }
    return clientPromise;
  }

  // { role, name, fullName, department, stationId } for a signed-in user, or null. name is what they sign in
  // with; role is null if none was assigned.
  function describe(session) {
    if (!session?.user) return null;
    const role = session.user.app_metadata?.role;
    return {
      role: ['admin', 'hr', 'operator'].includes(role) ? role : null,
      name: toName(session.user.email),
      fullName: String(session.user.user_metadata?.full_name || ''),
      department: String(session.user.app_metadata?.department || ''),
      stationId: String(session.user.app_metadata?.station_id || '')
    };
  }

  async function currentUser() {
    const { auth } = await client();
    const { data, error } = await auth.getSession();
    if (error) throw error;
    if (!data.session) return null;
    // Ask the server, so role changes and removed accounts show up without a new sign-in
    const { data: fresh, error: freshError } = await auth.getUser();
    if (!freshError) return describe({ user: fresh.user });
    if (freshError.status >= 400 && freshError.status < 500 && ![408, 429].includes(freshError.status)) {
      await signOut();
      return null;
    }
    // Offline: use what was known at sign-in. The database still enforces the role.
    return { ...describe(data.session), isStale: true };
  }

  // Admin only; the server function checks the caller
  async function manageUsers(action, details = {}) {
    const { data, error } = await (await client()).functions.invoke('manage-users', { body: { action, ...details } });
    if (!error) return data.users ? { users: data.users.map((u) => ({ ...u, name: toName(u.email) })) } : data;
    const reply = await error.context?.json?.().catch(() => null);
    if (/already been registered/.test(reply?.error)) throw new Error('That username or email is already in use.');
    throw new Error(reply?.error || reply?.message || error.message);
  }

  async function signIn(login, password) {
    const { data, error } = await (await client()).auth.signInWithPassword({ email: toEmail(login), password });
    if (error) throw error;
    const user = describe(data.session);
    if (!user.role) {
      await signOut();
      throw new Error('This account has no role yet. Ask your admin for access.');
    }
    return user;
  }

  // Changes the signed-in user's own name and/or password
  async function updateSelf({ fullName, password }) {
    const changes = {};
    if (fullName !== undefined) changes.data = { full_name: fullName };
    if (password !== undefined) changes.password = password;
    const { data, error } = await (await client()).auth.updateUser(changes);
    if (error) throw error;
    return describe(data);
  }

  function clearCaches() {
    Object.keys(localStorage)
      .filter((key) => CACHE_PREFIXES.some((prefix) => key.startsWith(prefix)))
      .forEach((key) => localStorage.removeItem(key));
  }

  async function signOut() {
    clearCaches();
    await (await client()).auth.signOut({ scope: 'local' });
  }

  async function onSignedOut(callback) {
    (await client()).auth.onAuthStateChange((event) => {
      if (event !== 'SIGNED_OUT') return;
      clearCaches();
      callback();
    });
  }

  // The API returns at most 1000 rows per request, so read every page
  async function fetchRecords(kinds) {
    const db = await client();
    const rows = [];
    for (;;) {
      const { data, error } = await db.from('ams_records').select('kind,id,record')
        .in('kind', kinds).order('kind').order('id').range(rows.length, rows.length + PAGE_SIZE - 1);
      if (error) throw error;
      rows.push(...data);
      if (data.length < PAGE_SIZE) return rows;
    }
  }

  return { client, currentUser, signIn, signOut, manageUsers, updateSelf, toEmail, onSignedOut, fetchRecords };
})();
