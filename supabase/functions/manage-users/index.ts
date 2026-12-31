// Account management for admins. The secret key stays here and never reaches the browser.
import { createClient } from 'npm:@supabase/supabase-js@2.121.0';

const ROLES = ['admin', 'hr', 'operator'];
const MIN_PASSWORD = 8;
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const secretKeys = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}');
const db = createClient(
  Deno.env.get('SUPABASE_URL')!,
  secretKeys.default || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  { auth: { persistSession: false, autoRefreshToken: false } },
);

class RequestError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function reply(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
}

function isDisabled(user: any) {
  return Boolean(user.banned_until && new Date(user.banned_until) > new Date());
}

// Reads the caller from the Auth server, so a removed or demoted admin is refused at once
async function requireAdmin(req: Request) {
  const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  if (!token) throw new RequestError(401, 'Sign in first.');
  const { data, error } = await db.auth.getUser(token);
  if (error || !data.user) throw new RequestError(401, 'Your session has ended. Sign in again.');
  if (data.user.app_metadata?.role !== 'admin' || isDisabled(data.user)) {
    throw new RequestError(403, 'Only admins can manage users.');
  }
  return data.user;
}

function checkRole(role: unknown) {
  if (role !== null && !ROLES.includes(role as string)) throw new RequestError(400, 'Unknown role.');
  return role as string | null;
}

function checkPassword(password: unknown) {
  if (typeof password !== 'string' || password.length < MIN_PASSWORD) {
    throw new RequestError(400, `Password must be at least ${MIN_PASSWORD} characters.`);
  }
  return password;
}

function cleanText(value: unknown, label: string) {
  const text = String(value ?? '').trim();
  if (text.length > 100) throw new RequestError(400, `${label} must be 100 characters or fewer.`);
  return text;
}

// The name is the user's own to edit. Department and station sit in app_metadata, which only this function can change.
function readDetails(body: any) {
  const fullName = cleanText(body.fullName, 'Name');
  if (!fullName) throw new RequestError(400, 'Enter a name.');
  return {
    fullName,
    department: cleanText(body.department, 'Department'),
    // Locks an operator's kiosk to one station; empty means any station
    station_id: cleanText(body.stationId, 'Station'),
  };
}

async function listUsers() {
  const users = [];
  for (let page = 1; ; page++) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw error;
    users.push(...data.users);
    if (data.users.length < 200) break;
  }
  return users.map((u: any) => ({
    id: u.id,
    email: u.email,
    fullName: String(u.user_metadata?.full_name || ''),
    department: String(u.app_metadata?.department || ''),
    stationId: String(u.app_metadata?.station_id || ''),
    role: ROLES.includes(u.app_metadata?.role) ? u.app_metadata.role : null,
    disabled: isDisabled(u),
    createdAt: u.created_at,
    lastSignInAt: u.last_sign_in_at || null,
  }));
}

async function handle(req: Request) {
  const caller = await requireAdmin(req);
  const body = await req.json().catch(() => ({}));

  if (body.action === 'list') return { users: await listUsers() };

  if (body.action === 'create') {
    const email = String(body.email || '').trim().toLowerCase();
    if (!/^\S+@\S+\.\S+$/.test(email)) throw new RequestError(400, 'Enter a valid email address.');
    const { fullName, department, station_id } = readDetails(body);
    const { error } = await db.auth.admin.createUser({
      email,
      password: checkPassword(body.password),
      email_confirm: true,
      user_metadata: { full_name: fullName },
      app_metadata: { role: checkRole(body.role ?? null), department, station_id },
    });
    if (error) throw error;
    return { ok: true };
  }

  const id = String(body.id || '');
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new RequestError(400, 'Choose a user first.');

  if (body.action === 'set_details') {
    const { fullName, department, station_id } = readDetails(body);
    const { error } = await db.auth.admin.updateUserById(id, {
      user_metadata: { full_name: fullName },
      app_metadata: { department, station_id },
    });
    if (error) throw error;
    return { ok: true };
  }

  // Also guarantees that at least one working admin always remains
  if (id === caller.id) throw new RequestError(400, 'You cannot change your own access. Ask another admin.');

  let error;
  if (body.action === 'set_role') {
    const role = checkRole(body.role ?? null);
    // Giving a role is the approval step, so it also confirms the address
    ({ error } = await db.auth.admin.updateUserById(id, { app_metadata: { role }, ...(role ? { email_confirm: true } : {}) }));
  } else if (body.action === 'set_disabled') {
    ({ error } = await db.auth.admin.updateUserById(id, { ban_duration: body.disabled ? '876000h' : 'none' }));
  } else if (body.action === 'set_password') {
    ({ error } = await db.auth.admin.updateUserById(id, { password: checkPassword(body.password) }));
  } else if (body.action === 'delete') {
    ({ error } = await db.auth.admin.deleteUser(id));
  } else {
    throw new RequestError(400, 'Unknown action.');
  }
  if (error) throw error;
  return { ok: true };
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  try {
    return reply(200, await handle(req));
  } catch (err: any) {
    const status = err.status >= 400 && err.status < 500 ? err.status : 500;
    if (status === 500) console.error('manage-users failed:', err);
    return reply(status, { error: status === 500 ? 'Something went wrong. Try again.' : err.message });
  }
});
