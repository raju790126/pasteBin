const fs = require('fs');
const path = require('path');
const Redis = require('ioredis');

const DATA_DIR = path.join(__dirname, '..', 'data');
const FILE_DB = path.join(DATA_DIR, 'pastes.json');

class RedisStorage {
  constructor(url) {
    this.client = new Redis(url);
    this.fetchScript = `
local key = KEYS[1]
local now = tonumber(ARGV[1])
local row = redis.call('HMGET', key, 'content','expires_at','remaining_views')
if not row[1] or row[1] == false or row[1] == '' then
  return {'NOT_FOUND'}
end
local content = row[1]
local expires_at = row[2]
local remaining_views = row[3]
if expires_at and expires_at ~= '' then
  local exp = tonumber(expires_at)
  if now >= exp then
    redis.call('DEL', key)
    return {'EXPIRED'}
  end
end
if remaining_views and remaining_views ~= '' then
  local rv = tonumber(remaining_views)
  if rv <= 0 then
    redis.call('DEL', key)
    return {'NO_VIEWS'}
  end
  if rv == 1 then
    redis.call('DEL', key)
    return {'OK', content, expires_at or '', '0'}
  else
    local newv = rv - 1
    redis.call('HSET', key, 'remaining_views', tostring(newv))
    return {'OK', content, expires_at or '', tostring(newv)}
  end
else
  return {'OK', content, expires_at or '', ''}
end
`;
  }

  async ping() {
    try {
      await this.client.ping();
      return true;
    } catch (err) {
      return false;
    }
  }

  async createPaste(id, { content, expires_at, remaining_views }) {
    const key = `paste:${id}`;
    const fields = ['content', content, 'expires_at', expires_at ? String(expires_at) : '', 'remaining_views', remaining_views ? String(remaining_views) : ''];
    await this.client.hmset(key, ...fields);
    return true;
  }

  async fetchPaste(id, nowMs) {
    const key = `paste:${id}`;
    try {
      const res = await this.client.eval(this.fetchScript, 1, key, nowMs || Date.now());
      if (!res || res.length === 0) return { status: 'NOT_FOUND' };
      const status = res[0];
      if (status === 'OK') {
        const content = res[1] || '';
        const expires_at = res[2] || '';
        const remaining_views_raw = res[3];
        const remaining_views = (remaining_views_raw === '' || remaining_views_raw === null || remaining_views_raw === undefined) ? '' : remaining_views_raw;
        return { status: 'OK', content, expires_at, remaining_views };
      }
      return { status };
    } catch (err) {
      return { status: 'NOT_FOUND' };
    }
  }
}

class FileStorage {
  constructor() {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    if (!fs.existsSync(FILE_DB)) fs.writeFileSync(FILE_DB, JSON.stringify({}), 'utf8');
    this._load();
  }

  _load() {
    const raw = fs.readFileSync(FILE_DB, 'utf8');
    try {
      this.db = JSON.parse(raw || '{}');
    } catch (err) {
      this.db = {};
    }
  }

  _save() {
    fs.writeFileSync(FILE_DB, JSON.stringify(this.db, null, 2), 'utf8');
  }

  async ping() {
    return true;
  }

  async createPaste(id, { content, expires_at, remaining_views }) {
    this.db[id] = { content, expires_at: expires_at || null, remaining_views: remaining_views || null };
    this._save();
    return true;
  }

  async fetchPaste(id, nowMs) {
    const row = this.db[id];
    if (!row) return { status: 'NOT_FOUND' };
    const now = nowMs || Date.now();
    if (row.expires_at && now >= row.expires_at) {
      delete this.db[id];
      this._save();
      return { status: 'EXPIRED' };
    }
    if (row.remaining_views !== null && row.remaining_views !== undefined) {
      const rv = Number(row.remaining_views);
      if (rv <= 0) {
        delete this.db[id];
        this._save();
        return { status: 'NO_VIEWS' };
      }
      if (rv === 1) {
        // return content then delete
        const content = row.content;
        const expires_at = row.expires_at || '';
        delete this.db[id];
        this._save();
        return { status: 'OK', content, expires_at, remaining_views: '0' };
      }
      // decrement
      row.remaining_views = rv - 1;
      this._save();
      return { status: 'OK', content: row.content, expires_at: row.expires_at || '', remaining_views: String(row.remaining_views) };
    }
    return { status: 'OK', content: row.content, expires_at: row.expires_at || '', remaining_views: '' };
  }
}

module.exports = function createStorage() {
  const url = process.env.REDIS_URL;
  if (url) {
    try {
      return new RedisStorage(url);
    } catch (err) {
      return new FileStorage();
    }
  }
  return new FileStorage();
};
