import fs from 'node:fs';
import path from 'node:path';

const STORE_PATH = path.join('/tmp', 'komicrew_reactions.json');

function loadStore() {
  try {
    if (fs.existsSync(STORE_PATH)) {
      return JSON.parse(fs.readFileSync(STORE_PATH, 'utf8')) || {};
    }
  } catch {}
  return {};
}

function saveStore(data) {
  try {
    fs.writeFileSync(STORE_PATH, JSON.stringify(data), 'utf8');
  } catch {}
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
  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');

  const url = new URL(req.url || '/', `http://${req.headers?.host || 'localhost'}`);
  const body = req.method === 'POST' ? await readBody(req) : {};
  const comicSlug = String(url.searchParams.get('comic_id') || body.comic_id || 'amazing-fantasy-15').trim();
  const chapter = Math.max(1, parseInt(url.searchParams.get('chapter') || body.chapter || '1', 10));
  const key = `${comicSlug}:${chapter}`;

  const store = loadStore();
  if (!store[key]) {
    store[key] = {
      reactions: { fire: 120, heart: 340, 'mind-blown': 85, laugh: 42, cry: 19, 'chef-kiss': 67 },
      comments: [],
    };
  }

  if (req.method === 'POST') {
    const action = body.action || 'comment';
    if (action === 'react') {
      const type = String(body.reaction_type || 'fire').trim();
      store[key].reactions[type] = (store[key].reactions[type] || 0) + 1;
      saveStore(store);
      return res.end(JSON.stringify({ success: true, reactions: store[key].reactions }));
    }
    if (action === 'comment') {
      const text = String(body.body || '').trim();
      const author = String(body.author || 'Reader').trim();
      if (!text) {
        res.statusCode = 400;
        return res.end(JSON.stringify({ success: false, error: 'Comment cannot be empty.', code: 400 }));
      }
      store[key].comments.unshift({
        id: Date.now(),
        comic_id: comicSlug,
        chapter,
        author,
        avatar: 'assets/img/avatar-user.jpg',
        body: text,
        time_ago: 'Just now',
      });
      saveStore(store);
      return res.end(JSON.stringify({ success: true, comments: store[key].comments }));
    }
  }

  return res.end(
    JSON.stringify({
      success: true,
      reactions: store[key].reactions,
      comments: store[key].comments,
    })
  );
}
