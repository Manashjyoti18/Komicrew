import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const SECRET = process.env.AUTH_SECRET || 'komicrew_hmac_key_2026_v1';
const STORE_PATH = path.join('/tmp', 'komicrew_users.json');

function signData(obj) {
  const payload = Buffer.from(JSON.stringify(obj)).toString('base64url');
  const sig = crypto.createHmac('sha256', SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifyData(token) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const [payload, sig] = token.split('.', 2);
  const expected = crypto.createHmac('sha256', SECRET).update(payload).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    return JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
}

function parseCookies(req) {
  const header = req.headers?.cookie || '';
  const cookies = {};
  header.split(';').forEach((part) => {
    const idx = part.indexOf('=');
    if (idx > 0) {
      const k = part.slice(0, idx).trim();
      const v = decodeURIComponent(part.slice(idx + 1).trim());
      cookies[k] = v;
    }
  });
  return cookies;
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password, stored) {
  if (!stored || !stored.includes(':')) return false;
  const [salt, key] = stored.split(':', 2);
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(key, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

const DEFAULT_ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'AdminPassword2026!';
let cachedAdminRecord = null;
function getDefaultAdmin() {
  if (!cachedAdminRecord) {
    cachedAdminRecord = {
      id: 1,
      username: 'admin',
      email: 'admin@komicrew.app',
      password_hash: hashPassword(DEFAULT_ADMIN_PASSWORD),
      role: 'admin',
      tier: 'Superadmin',
      avatar_url: 'assets/img/avatar-user.jpg',
      bio: 'Komicrew Lead Operations Administrator',
    };
  }
  return cachedAdminRecord;
}

function loadUsers(req) {
  let fileUsers = [];
  try {
    if (fs.existsSync(STORE_PATH)) {
      fileUsers = JSON.parse(fs.readFileSync(STORE_PATH, 'utf8'));
      if (!Array.isArray(fileUsers)) fileUsers = [];
    }
  } catch {
    fileUsers = [];
  }

  const byEmail = new Map();
  const admin = getDefaultAdmin();
  byEmail.set(admin.email.toLowerCase(), admin);
  for (const u of fileUsers) byEmail.set(String(u.email).toLowerCase(), u);

  const cookies = parseCookies(req);
  const vaultUsers = verifyData(cookies.komicrew_vault);
  if (Array.isArray(vaultUsers)) {
    for (const u of vaultUsers) byEmail.set(String(u.email).toLowerCase(), u);
  }
  return Array.from(byEmail.values());
}

function saveUsers(users, resCookies) {
  try {
    fs.writeFileSync(STORE_PATH, JSON.stringify(users), 'utf8');
  } catch {
    // /tmp write best-effort
  }
  const recent = users.slice(-10);
  resCookies.push(
    `komicrew_vault=${encodeURIComponent(signData(recent))}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${86400 * 30}; Secure`
  );
}

function publicProfile(u) {
  return {
    id: u.id,
    username: u.username,
    email: u.email,
    role: u.role || 'reader',
    tier: u.tier || 'Free',
    avatar_url: u.avatar_url || 'assets/img/avatar-user.jpg',
    bio: u.bio || 'Komicrew creator & reader',
  };
}

function sendJson(res, status, data, cookies = []) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  if (cookies.length > 0) {
    res.setHeader('Set-Cookie', cookies);
  }
  res.end(JSON.stringify(data));
}

async function readBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') {
    try { return JSON.parse(req.body); } catch { return {}; }
  }
  return new Promise((resolve) => {
    let raw = '';
    req.on('data', (chunk) => { raw += chunk; });
    req.on('end', () => {
      try { resolve(raw ? JSON.parse(raw) : {}); } catch { resolve({}); }
    });
  });
}

export default async function handler(req, res) {
  try {
    const url = new URL(req.url || '/', `http://${req.headers?.host || 'localhost'}`);
    const action = url.searchParams.get('action') || 'me';
    const cookies = parseCookies(req);

    // 1. Session Check
    if (action === 'me') {
      const user = verifyData(cookies.komicrew_auth);
      return sendJson(res, 200, { success: true, message: 'Success', user: user || null });
    }

    // 2. Logout
    if (action === 'logout') {
      return sendJson(
        res,
        200,
        { success: true, message: 'Signed out successfully.' },
        ['komicrew_auth=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0; Secure']
      );
    }

    // 3. Login
    if (action === 'login') {
      if (req.method !== 'POST') {
        return sendJson(res, 405, { success: false, error: 'Only POST requests allowed.', code: 405 });
      }
      const input = await readBody(req);
      const login = String(input.login || input.username || input.email || '').trim();
      const password = String(input.password || '');

      if (!login || !password) {
        return sendJson(res, 400, { success: false, error: 'Please provide your username/email and password.', code: 400 });
      }

      const cleanLogin = login.replace(/^@/, '').toLowerCase();
      const users = loadUsers(req);
      const user = users.find(
        (u) => String(u.username).toLowerCase() === cleanLogin || String(u.email).toLowerCase() === cleanLogin
      );

      if (!user || !verifyPassword(password, user.password_hash)) {
        return sendJson(res, 401, {
          success: false,
          error: 'Invalid username or password. Please check your credentials.',
          code: 401,
        });
      }

      const profile = publicProfile(user);
      const authCookie = `komicrew_auth=${encodeURIComponent(signData(profile))}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${86400 * 30}; Secure`;
      return sendJson(
        res,
        200,
        {
          success: true,
          message: `Welcome back, @${profile.username}! 👋`,
          user: profile,
          is_admin: profile.role === 'admin',
          token: 'usr_' + crypto.randomBytes(16).toString('hex'),
        },
        [authCookie]
      );
    }

    // 4. Signup
    if (action === 'signup') {
      if (req.method !== 'POST') {
        return sendJson(res, 405, { success: false, error: 'Only POST requests allowed.', code: 405 });
      }
      const input = await readBody(req);
      const username = String(input.username || '').trim();
      const email = String(input.email || '').trim();
      const password = String(input.password || '');
      const role = input.role === 'reader' ? 'reader' : 'creator';

      if (!username || !email || !password) {
        return sendJson(res, 400, { success: false, error: 'Please complete all fields (username, email, password).', code: 400 });
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return sendJson(res, 400, { success: false, error: 'Please enter a valid email address.', code: 400 });
      }
      if (password.length < 6) {
        return sendJson(res, 400, { success: false, error: 'Password must be at least 6 characters long.', code: 400 });
      }

      const cleanUsername = username.replace(/^@/, '');
      if (cleanUsername.length < 3 || cleanUsername.length > 60) {
        return sendJson(res, 400, { success: false, error: 'Username must be between 3 and 60 characters.', code: 400 });
      }
      if (!/^[a-zA-Z0-9_]+$/.test(cleanUsername)) {
        return sendJson(res, 400, { success: false, error: 'Username can only contain letters, numbers, and underscores.', code: 400 });
      }

      const users = loadUsers(req);
      const exists = users.some(
        (u) =>
          String(u.username).toLowerCase() === cleanUsername.toLowerCase() ||
          String(u.email).toLowerCase() === email.toLowerCase()
      );
      if (exists) {
        return sendJson(res, 400, { success: false, error: 'Username or email already registered. Try signing in.', code: 400 });
      }

      const newUserRecord = {
        id: users.length + 1,
        username: cleanUsername,
        email,
        password_hash: hashPassword(password),
        role,
        tier: role === 'creator' ? 'Creator' : 'Free',
        avatar_url: 'assets/img/avatar-user.jpg',
        bio: 'Komicrew creator & reader',
        created_at: new Date().toISOString(),
      };
      users.push(newUserRecord);

      const outCookies = [];
      saveUsers(users, outCookies);

      const profile = publicProfile(newUserRecord);
      outCookies.push(
        `komicrew_auth=${encodeURIComponent(signData(profile))}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${86400 * 30}; Secure`
      );

      return sendJson(
        res,
        200,
        {
          success: true,
          message: `Welcome to Komicrew, @${cleanUsername}! 🚀 Account created.`,
          user: profile,
          token: 'usr_' + crypto.randomBytes(16).toString('hex'),
        },
        outCookies
      );
    }

    return sendJson(res, 400, { success: false, error: 'Invalid auth action.', code: 400 });
  } catch (err) {
    return sendJson(res, 500, { success: false, error: err?.message || 'Internal server error', code: 500 });
  }
}
