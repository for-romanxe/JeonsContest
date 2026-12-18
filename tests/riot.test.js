import test from 'node:test';
import assert from 'node:assert/strict';
import { createRankedReader } from '../lib/riot.js';

test('Riot ID를 인코딩하고 솔로 랭크만 읽으며 캐시를 재사용한다', async () => {
  const requests = [];
  const read = createRankedReader('test-key', async (url, options) => {
    requests.push(url);
    assert.equal(options.headers['X-Riot-Token'], 'test-key');
    return Response.json(requests.length === 1 ? { puuid: 'test-puuid' } : [
      { queueType: 'RANKED_FLEX_SR', tier: 'GOLD', rank: 'I', wins: 99, losses: 1 },
      { queueType: 'RANKED_SOLO_5x5', tier: 'SILVER', rank: 'IV', wins: 12, losses: 8 }
    ]);
  });
  const record = await read('테스트 이름#KR1');
  assert.equal(record.tier, '실버 IV');
  assert.equal(record.wins, 12);
  assert.equal(record.losses, 8);
  assert(requests[0].includes(encodeURIComponent('테스트 이름')));
  assert(requests[1].endsWith('/entries/by-puuid/test-puuid'));
  assert.deepEqual(await read('테스트 이름#KR1'), record);
  assert.equal(requests.length, 2);
});

test('API 키 오류, 미배치와 조회 제한을 처리한다', async () => {
  assert.equal(createRankedReader(''), null);
  await assert.rejects(createRankedReader('key', async () => new Response('', {status:403}))('Name#KR1'), /API 키/);
  let calls = 0;
  const read = createRankedReader('key', async () => {
    calls++;
    return new Response('', {status:429, headers:{'retry-after':'60'}});
  });
  await assert.rejects(read('Name#KR1'), /조회 제한/);
  await assert.rejects(read('Name#KR1'), /조회 제한/);
  assert.equal(calls,1);
  const unranked = createRankedReader('key', async url => Response.json(url.includes('by-riot-id') ? {puuid:'id'} : []));
  await assert.rejects(unranked('Name#KR1'), /솔로 랭크 전적이 없습니다/);
});
