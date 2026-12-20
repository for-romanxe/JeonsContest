import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createResultWorker } from '../lib/result-worker.js';
import { createApp } from '../server.js';
import { createState } from '../lib/tournament.js';
import { runWorkerJob } from '../scripts/result-worker.js';

const token = 'test-worker-secret';
const image = 'data:image/png;base64,' + Buffer.from([137,80,78,71,13,10,26,10]).toString('base64');
const secondImage = 'data:image/png;base64,' + Buffer.from([137,80,78,71,13,10,26,10,1]).toString('base64');

test('분석기는 인증·오프라인·중복 수령·시간 초과와 만료된 결과를 처리한다', async () => {
  let now = 100;
  const worker = createResultWorker(token, { clock: () => now, timeout: 20 });
  assert.throws(() => worker.authorize('Bearer incorrect'), {status:403});
  worker.authorize('Bearer ' + token);
  assert.throws(() => worker.reader([image], []), {status:503});
  worker.claim();
  const result = worker.reader([image], []);
  const rejected = assert.rejects(result, {status:502});
  const { job } = worker.claim();
  assert.equal(worker.claim().job, null);
  assert.throws(() => worker.reader([image], []), {status:429});
  await rejected;
  assert.throws(() => worker.complete({id:job.id,games:[]}), {status:409});
  now += 20001;
  assert.equal(worker.reader.ready(), false);
  worker.close();
});

test('공개 서버→맥북 작업자→결과 응답을 HTTP로 연결하고 경기 결과는 저장하지 않는다', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'jeons-worker-test-'));
  const initial = createState({demo:true});
  initial.events.push({id:'worker-event',title:'분석 테스트',teamA:'team-0',teamB:'team-1',bestOf:3,start:'2027-01-02T17:50:00+09:00'});
  const server = createApp({dataDir:dir,initialState:initial,adminPin:'123456',resultWorkerToken:token});
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  const post = (route, payload, headers = {}) => fetch(base + route, {method:'POST',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(payload)});
  try {
    assert.equal((await post('/api/result-worker/claim', {})).status,403);
    const login = await post('/api/login', {role:'admin',pin:'123456'});
    const headers = {Cookie:login.headers.get('set-cookie').split(';')[0]};
    const state = () => fetch(base + '/api/state',{headers}).then(r=>r.json());
    assert.equal((await state()).resultImageReady,false);
    assert.equal((await runWorkerJob(base, token, async()=>[])),false);
    assert.equal((await state()).resultImageReady,true);
    const analysis = post('/api/analyze-result-images', {eventId:'worker-event',images:[image,secondImage],sameGame:true},headers);
    const reader = async (images, players, options) => {
      assert.deepEqual(images,[image,secondImage]);
      assert.equal(options.sameGame,true);
      return [{durationSeconds:1200,players:players.map(p=>({playerId:p.id,damage:10000,gold:9000,kills:3,deaths:2,assists:5,cs:120}))}];
    };
    for (let tries=0; tries<20; tries++) {
      if (await runWorkerJob(base,token,reader)) break;
      await new Promise(resolve=>setTimeout(resolve,5));
    }
    const response = await analysis;
    assert.equal(response.status,200);
    const result = await response.json();
    assert.equal(result.durationSeconds,1200);
    assert.equal(result.gameCount,1);
    assert.equal(result.imageCount,2);
    assert.equal(result.stats[0].damage,10000);
    assert.equal((await state()).results.some(r=>r.eventId==='worker-event'),false);
    assert.equal((await fetch(base+'/api/state').then(r=>r.json())).resultImageReady,undefined);
  } finally {await new Promise(resolve=>server.close(resolve));rmSync(dir,{recursive:true,force:true});}
});
