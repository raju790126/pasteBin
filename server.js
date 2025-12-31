const express = require('express');
const bodyParser = require('body-parser');
const { randomBytes } = require('crypto');
const Storage = require('./lib/storage');

const app = express();

// 1. Better nanoid: uses a truly URL-safe alphabet (removes / and +)
function nanoid(size = 10) {
  const alphabet = 'use_any_alphabet_67890afghjklmnpqrtvwxyz';
  let id = '';
  const bytes = randomBytes(size);
  for (let i = 0; i < size; i++) {
    id += alphabet[bytes[i] % alphabet.length];
  }
  return id;
}

const storage = new Storage();

app.use(bodyParser.json({ limit: '1mb' }));

// Middleware to get current time (useful for testing expiration)
function getNowMsFromReq(req) {
  if (process.env.TEST_MODE === '1') {
    const header = req.get('x-test-now-ms');
    if (header) {
      const n = Number(header);
      if (!Number.isNaN(n)) return n;
    }
  }
  return Date.now();
}

/** * HEALTH CHECK
 */
app.get('/api/healthz', async (req, res) => {
  try {
    const ok = await storage.ping();
    return res.json({ ok: !!ok });
  } catch (err) {
    return res.status(500).json({ ok: false });
  }
});

/** * CREATE A PASTE
 */
app.post('/api/pastes', async (req, res) => {
  const { content, ttl_seconds, max_views } = req.body || {};

  // Validation
  if (typeof content !== 'string' || content.trim().length === 0) {
    return res.status(400).json({ error: 'content is required and must be a non-empty string' });
  }

  if (ttl_seconds !== undefined && (!Number.isInteger(ttl_seconds) || ttl_seconds < 1)) {
    return res.status(400).json({ error: 'ttl_seconds must be an integer >= 1' });
  }

  if (max_views !== undefined && (!Number.isInteger(max_views) || max_views < 1)) {
    return res.status(400).json({ error: 'max_views must be an integer >= 1' });
  }

  const id = nanoid(10);
  const now = Date.now();
  const expires_at = ttl_seconds ? now + ttl_seconds * 1000 : null;
  const remaining_views = (typeof max_views === 'number') ? max_views : null;

  try {
    await storage.createPaste(id, {
      content,
      expires_at,
      remaining_views,
    });

    const proto = req.get('x-forwarded-proto') || req.protocol;
    const host = req.get('host');
    const url = `${proto}://${host}/p/${id}`;

    return res.status(201).json({ id, url });
  } catch (err) {
    console.error('Storage Error:', err);
    return res.status(500).json({ error: 'Could not save paste' });
  }
});

/** * GET PASTE (JSON)
 */
app.get('/api/pastes/:id', async (req, res) => {
  const { id } = req.params;
  const now = getNowMsFromReq(req);

  try {
    const row = await storage.fetchPaste(id, now);
    
    // Note: storage.fetchPaste should handle decrementing remaining_views atomically!
    if (!row || row.status !== 'OK') {
      return res.status(404).json({ error: 'paste not found or expired' });
    }

    return res.json({
      content: row.content,
      remaining_views: row.remaining_views === null ? null : Number(row.remaining_views),
      expires_at: row.expires_at ? new Date(Number(row.expires_at)).toISOString() : null
    });
  } catch (err) {
    return res.status(500).json({ error: 'internal error' });
  }
});

/** * VIEW PASTE (HTML)
 */
function escapeHtml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

app.get('/p/:id', async (req, res) => {
  const { id } = req.params;
  const now = getNowMsFromReq(req);

  try {
    const row = await storage.fetchPaste(id, now);
    if (!row || row.status !== 'OK') {
      return res.status(404).send('<h1>404 - Paste not found or expired</h1>');
    }

    const html = `
<!doctype html>
<html lang="en">
<head>
    <meta charset="utf-8">
    <title>Paste ${escapeHtml(id)}</title>
    <style>body{font-family:sans-serif; padding:2rem;} pre{background:#f4f4f4; padding:1rem; border-radius:5px;}</style>
</head>
<body>
    <h1>Paste ${escapeHtml(id)}</h1>
    <pre>${escapeHtml(row.content)}</pre>
</body>
</html>`;
    
    res.set('Content-Type', 'text/html; charset=utf-8');
    return res.send(html);
  } catch (err) {
    return res.status(500).send('<h1>500 - Internal Server Error</h1>');
  }
});

// Start Server
const port = process.env.PORT || 3000;
app.listen(port, () => {
  console.log(`Server listening on port ${port}`);
});

module.exports = app;