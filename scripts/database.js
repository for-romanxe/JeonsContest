import { DatabaseSync } from 'node:sqlite';
import { chmodSync, existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';

const [operation, input, output] = process.argv.slice(2);
if (!['backup', 'restore'].includes(operation) || !input || !output) throw new Error('사용법: node scripts/database.js backup|restore 원본.sqlite 새파일.sqlite');
const source = path.resolve(input), target = path.resolve(output);
if (!existsSync(source) || existsSync(target)) throw new Error('원본 DB가 존재하고 대상 경로는 새 파일이어야 합니다.');
const db = new DatabaseSync(source, { readOnly: true });
try {
  if (db.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok') throw new Error('DB 무결성 검사 실패');
  const state = db.prepare("SELECT value FROM documents WHERE name = 'tournament'").get();
  if (!state || !Array.isArray(JSON.parse(state.value).players)) throw new Error('전낳대 DB 파일을 선택하세요.');
  mkdirSync(path.dirname(target), { recursive: true, mode: 0o700 });
  db.prepare('VACUUM INTO ?').run(target);
  chmodSync(target, 0o600);
} finally { db.close(); }
if (operation === 'restore') {
  const restored = new DatabaseSync(target);
  try { restored.exec('DELETE FROM sessions'); } finally { restored.close(); }
}
console.log('DB ' + (operation === 'backup' ? '백업' : '복구') + ' 완료: ' + target);
