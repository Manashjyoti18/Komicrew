import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const SECRET = process.env.AUTH_SECRET || 'komicrew_hmac_key_2026_v1';

function verifyToken(token) {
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

function getAuthUser(req) {
  const header = req.headers?.cookie || '';
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0 && part.slice(0, idx).trim() === 'komicrew_auth') {
      return verifyToken(decodeURIComponent(part.slice(idx + 1).trim()));
    }
  }
  return null;
}

export default async function handler(req, res) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  const user = getAuthUser(req);
  if (!user || user.role !== 'admin') {
    res.statusCode = 403;
    return res.end(JSON.stringify({ success: false, error: 'Unauthorized: Administrator authentication required.', code: 403 }));
  }

  const url = new URL(req.url || '/', `http://${req.headers?.host || 'localhost'}`);
  const action = url.searchParams.get('action') || 'stats';

  let users = [];
  try {
    const uPath = path.join('/tmp', 'komicrew_users.json');
    if (fs.existsSync(uPath)) users = JSON.parse(fs.readFileSync(uPath, 'utf8')) || [];
  } catch {}

  if (action === 'stats') {
    res.statusCode = 200;
    return res.end(
      JSON.stringify({
        success: true,
        stats: {
          total_comics: 3,
          total_users: Math.max(1, users.length),
          total_panels: 175,
          pro_users: 1,
          trending_count: 3,
          trending_hero: 'amazing-fantasy-15',
          system_status: 'online',
        },
      })
    );
  }

  if (action === 'users') {
    res.statusCode = 200;
    return res.end(
      JSON.stringify({
        success: true,
        users: users.map(({ password_hash, ...rest }) => rest),
      })
    );
  }

  if (action === 'taxonomies') {
    res.statusCode = 200;
    return res.end(
      JSON.stringify({
        success: true,
        taxonomies: [
          { id: 1, type: 'category', name: 'Superheroes' },
          { id: 2, type: 'category', name: 'Classic' },
          { id: 3, type: 'genre', name: 'Action' },
          { id: 4, type: 'genre', name: 'Sci-Fi' },
          { id: 5, type: 'style', name: 'Vintage 60s Marvel' },
        ],
      })
    );
  }

  res.statusCode = 200;
  return res.end(JSON.stringify({ success: true, comics: [], panels: [] }));
}
