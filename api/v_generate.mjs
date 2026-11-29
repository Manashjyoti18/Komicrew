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
  if (req.method !== 'POST') {
    res.statusCode = 405;
    return res.end(JSON.stringify({ success: false, error: 'Only POST requests are supported.', code: 405 }));
  }

  const input = await readBody(req);
  const title = String(input.title || 'Untitled Comic').trim();
  const genre = String(input.genre || 'cyberpunk').trim();
  const scriptText = String(input.script || input.prompt || input.remix_script || '').trim();
  const artStyle = String(input.art_style || 'tactile-neo-comic').trim();
  const panelCount = Math.max(1, Math.min(6, parseInt(input.panel_count || '4', 10)));

  if (!scriptText) {
    res.statusCode = 400;
    return res.end(JSON.stringify({ success: false, error: 'Please provide a valid comic script or prompt.', code: 400 }));
  }

  const lines = scriptText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const panels = Array.from({ length: panelCount }, (_, i) => {
    const line = lines[i % lines.length] || scriptText;
    const prompt = encodeURIComponent(`${artStyle} comic book panel, ${genre}, ${line}, dramatic ink lines, vibrant colors`);
    return {
      panel_number: i + 1,
      scene_description: line,
      dialogue: '',
      sfx: i === 0 ? 'WHOOSH!' : '',
      image_url: `https://image.pollinations.ai/prompt/${prompt}?width=768&height=1024&nologo=true&seed=${Date.now() + i}`,
    };
  });

  res.statusCode = 200;
  return res.end(
    JSON.stringify({
      success: true,
      comic: {
        title,
        genre,
        art_style: artStyle,
        panels,
      },
    })
  );
}
