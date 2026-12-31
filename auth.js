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
  const CACHE_PREFIXES = ['ams_employees_', 'ams_attendance_', 'ams_leaves_', 'ams_shifts_', 'ams_session_', 'ams_auth_', 'recruitment_ats_'];

  let clientPromise = null;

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

  // { role, email } for a signed-in user, or null. role is null if none was assigned.
  function describe(session) {
    if (!session?.user) return null;
    const role = session.user.app_metadata?.role;
    return { role: ['admin', 'hr', 'operator'].includes(role) ? role : null, email: session.user.email || '' };
  }

  async function currentUser() {
    const { auth } = await client();
    const { data, error } = await auth.getSession();
    if (error) throw error;
    if (!data.session) return null;
    // Ask the server, so role changes and removed accounts show up without a new sign-in
    const { data: fresh, error: freshError } = await auth.getUser();
    if (!freshError) return describe({ user: fresh.user });
    if (freshError.status >= 400 && freshError.status < 500) {
      await signOut();
      return null;
    }
    return describe(data.session); // offline: the database still enforces the role
  }

  // Accounts start without a role, so they can do nothing until an admin approves them
  async function signUp(email, password) {
    const { data, error } = await (await client()).auth.signUp({ email, password });
    if (error) throw error;
    if (data.session) await signOut();
  }

  // Admin only; the server function checks the caller
  async function manageUsers(action, details = {}) {
    const { data, error } = await (await client()).functions.invoke('manage-users', { body: { action, ...details } });
    if (!error) return data;
    const reply = await error.context?.json?.().catch(() => null);
    throw new Error(reply?.error || reply?.message || error.message);
  }

  async function signIn(email, password) {
    const { data, error } = await (await client()).auth.signInWithPassword({ email, password });
    if (error) throw error;
    const user = describe(data.session);
    if (!user.role) {
      await signOut();
      throw new Error('Your account is waiting for an admin to approve it.');
    }
    return user;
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

  return { client, currentUser, signIn, signUp, signOut, manageUsers, onSignedOut, fetchRecords };
})();
