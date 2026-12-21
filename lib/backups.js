import { mkdirSync, readdirSync, unlinkSync } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

export function createBackup(store, dataDir, demo) {
  const directory = path.join(dataDir, 'backups');
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const prefix = demo ? 'demo-' : 'live-';
  const filename = prefix + new Date().toISOString().replace(/[:.]/g, '-') + '-' + randomUUID() + '.sqlite';
  const destination = path.join(directory, filename);
  store.backup(destination);
  const backups = readdirSync(directory).filter(name => name.startsWith(prefix) && name.endsWith('.sqlite')).sort().reverse();
  for (const name of backups.slice(28)) unlinkSync(path.join(directory, name));
  return destination;
}
