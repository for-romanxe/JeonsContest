import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openStore, separateLiveState } from '../lib/storage.js';
import { createState } from '../lib/tournament.js';
import { createApp } from '../server.js';

test('새 운영 명단은 비어 있고 데모와 별도의 DB를 사용한다', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'jeons-db-'));
  const live = openStore(dir, false), demo = openStore(dir, true);
  try {
    assert.equal(live.load('tournament'), null);
    assert.equal(demo.load('tournament'), null);
    live.save('tournament', createState());
    demo.save('tournament', createState({ demo: true }));
    assert.equal(live.load('tournament').players.length, 0);
    assert.equal(demo.load('tournament').players.length, 20);
  } finally { live.close(); demo.close(); rmSync(dir, { recursive: true }); }
});

test('DB 재연결 후 상태가 유지되며 오래된 서버의 덮어쓰기를 거부한다', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'jeons-db-'));
  const first = openStore(dir, false), second = openStore(dir, false);
  try {
    first.load('tournament');
    first.save('tournament', { amount: 50 });
    second.load('tournament');
    first.save('tournament', { amount: 100 });
    assert.throws(() => second.save('tournament', { amount: 0 }), /다른 서버/);
  } finally { first.close(); second.close(); }
  const reopened = openStore(dir, false);
  try { assert.equal(reopened.load('tournament').amount, 100); }
  finally { reopened.close(); rmSync(dir, { recursive: true }); }
});

test('기존 혼합 데이터에서 실제 참가자와 승인 연결을 보존하고 재시작 시 재이전하지 않는다', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'jeons-migration-'));
  const legacy = createState({ demo: true });
  legacy.players.push({ id: 'real', nickname: 'Real#KR1', approved: true, teamId: 'team-0', price: 50 });
  legacy.applications = [{ id: 'form-1', playerId: 'real' }, { id: 'form-2' }];
  const live = separateLiveState(structuredClone(legacy));
  assert.equal(live.demo, false);
  assert.deepEqual(live.players.map(p => p.id), ['real']);
  assert.equal(live.players[0].teamId, null);
  assert.equal(live.teams.length, 0);
  assert.deepEqual(live.applications, legacy.applications);
  assert.equal(live.auction.status, 'setup');
  writeFileSync(path.join(dir, 'tournament.json'), JSON.stringify(legacy));
  for (let attempt = 0; attempt < 2; attempt++) {
    const server = createApp({ dataDir: dir, adminPin: '123456' });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    try {
      const state = await (await fetch('http://127.0.0.1:' + server.address().port + '/api/state')).json();
      assert.deepEqual(state.players.map(p => p.id), ['real']);
    } finally { await new Promise(resolve => server.close(resolve)); }
  }
  rmSync(dir, { recursive: true });
});
