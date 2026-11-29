import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const SECRET = process.env.AUTH_SECRET || 'komicrew_hmac_key_2026_v1';
const COMICS_PATH = path.join('/tmp', 'komicrew_comics.json');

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

async function readBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') {
    try { return JSON.parse(req.body); } catch { return {}; }
  }
  return new Promise((resolve) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      try { resolve(raw ? JSON.parse(raw) : {}); } catch { resolve({}); }
    });
  });
}

export default async function handler(req, res) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  const user = getAuthUser(req);

  let comics = [];
  try {
    if (fs.existsSync(COMICS_PATH)) {
      comics = JSON.parse(fs.readFileSync(COMICS_PATH, 'utf8'));
      if (!Array.isArray(comics)) comics = [];
    }
  } catch {
    comics = [];
  }

  if (req.method === 'GET') {
    res.statusCode = 200;
    return res.end(JSON.stringify({ success: true, comics }));
  }

  if (req.method === 'POST') {
    const body = await readBody(req);
    const title = String(body.title || 'Untitled Comic').trim();
    const slug =
      String(body.slug || '')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9-]+/g, '-') || `comic-${Date.now()}`;

    const newComic = {
      id: 100 + comics.length + 1,
      slug,
      title,
      creator: user ? `@${user.username}` : String(body.creator || '@creator'),
      creator_id: user ? user.id : null,
      category: body.category || 'Indie',
      genre: body.genre || 'Action',
      art_style: body.art_style || 'Tactile Neo-Comic',
      synopsis: body.synopsis || 'Created in Komicrew Studio.',
      cover_url: body.cover_url || (body.panels?.[0]?.image_url || 'assets/img/cover-placeholder.png'),
      backdrop_url: body.cover_url || 'assets/img/cover-placeholder.png',
      status: body.status === 'draft' ? 'draft' : 'published',
      is_ai: 1,
      is_trending: 0,
      views_count: 1,
      likes_count: 0,
      rating_avg: 5.0,
      pages: Array.isArray(body.panels) ? body.panels : [],
    };
    comics.unshift(newComic);
    try {
      fs.writeFileSync(COMICS_PATH, JSON.stringify(comics), 'utf8');
    } catch {}

    res.statusCode = 200;
    return res.end(JSON.stringify({ success: true, comic: newComic, message: 'Comic published!' }));
  }

  res.statusCode = 405;
  return res.end(JSON.stringify({ success: false, error: 'Method not allowed.', code: 405 }));
}
