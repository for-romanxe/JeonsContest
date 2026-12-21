import { DatabaseSync } from 'node:sqlite';
import { chmodSync, existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { createState } from './tournament.js';

export function separateLiveState(legacy) {
  if (!legacy.demo) return legacy;
  const live = createState();
  live.season = legacy.season ?? 1;
  live.rules = legacy.rules;
  const registered = new Set((legacy.applications || []).map(application => application.playerId).filter(Boolean));
  live.players = legacy.players.filter(player => registered.has(player.id) || !/#demo$/i.test(player.nickname));
  live.teams = legacy.teams.filter(team => live.players.some(player => player.id === team.captainId));
  const teamIds = new Set(live.teams.map(team => team.id));
  for (const player of live.players) {
    if (!teamIds.has(player.teamId)) { player.teamId = null; player.price = 0; }
  }
  live.applications = legacy.applications || [];
  return live;
}

export function openStore(dataDir, demo) {
  const file = path.join(dataDir, demo ? 'demo.sqlite' : 'live.sqlite');
  const db = new DatabaseSync(file);
  chmodSync(file, 0o600);
  db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000');
  db.exec('CREATE TABLE IF NOT EXISTS documents (name TEXT PRIMARY KEY, value TEXT NOT NULL CHECK(json_valid(value)), revision INTEGER NOT NULL)');
  db.exec('CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, actor TEXT NOT NULL, expires INTEGER NOT NULL)');
  const tokenHash = token => createHash('sha256').update(token).digest('hex');
  const read = name => db.prepare('SELECT value, revision FROM documents WHERE name = ?').get(name);
  const revisions = new Map();
  const load = name => {
    const row = read(name);
    revisions.set(name, row?.revision ?? 0);
    return row ? JSON.parse(row.value) : null;
  };
  const save = (name, value) => {
    const expected = revisions.get(name) ?? 0;
    const result = expected === 0
      ? db.prepare('INSERT OR IGNORE INTO documents(name, value, revision) VALUES (?, ?, 1)').run(name, JSON.stringify(value))
      : db.prepare('UPDATE documents SET value = ?, revision = revision + 1 WHERE name = ? AND revision = ?').run(JSON.stringify(value), name, expected);
    if (result.changes !== 1) throw new Error('다른 서버가 데이터를 변경했습니다. 서버를 재시작하세요.');
    revisions.set(name, expected + 1);
  };
  const legacyJson = name => {
    const legacyFile = path.join(dataDir, name + '.json');
    return existsSync(legacyFile) ? JSON.parse(readFileSync(legacyFile, 'utf8')) : null;
  };
  const sessions = {
    get(token, now) {
      const row = db.prepare('SELECT actor, expires FROM sessions WHERE token_hash = ?').get(tokenHash(token));
      if (!row || row.expires <= now) { this.delete(token); return null; }
      return JSON.parse(row.actor);
    },
    set(token, actor, expires) {
      db.prepare('DELETE FROM sessions WHERE expires <= ?').run(Date.now());
      db.prepare('INSERT INTO sessions VALUES (?, ?, ?)').run(tokenHash(token), JSON.stringify(actor), expires);
    },
    delete(token) { db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash(token)); },
    revoke(field, id) {
      db.prepare("DELETE FROM sessions WHERE json_extract(actor, ?) = ?").run('$.' + field, id);
    },
    clear() { db.exec('DELETE FROM sessions'); }
  };
  const backup = destination => {
    db.prepare('VACUUM INTO ?').run(destination);
    chmodSync(destination, 0o600);
  };
  return { load, save, sessions, backup, legacyJson, close: () => db.close() };
}
