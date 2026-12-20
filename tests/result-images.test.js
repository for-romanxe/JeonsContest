import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { validateResultImages, aggregateResultImages } from '../lib/result-images.js';
import { createCodexResultReader } from '../lib/codex-result-reader.js';
import { createApp } from '../server.js';
import { createState } from '../lib/tournament.js';

const image = 'data:image/png;base64,' + Buffer.from([137,80,78,71,13,10,26,10]).toString('base64');
const players = [{id:'a',nickname:'Alpha#KR1'}];
const game = {durationSeconds:1470,players:[{playerId:'a',damage:25000,gold:15000,kills:8,deaths:2,assists:10,cs:210}]};

test('이미지 형식·개수를 검사하고 누락값을 0으로 채우지 않는다', () => {
  validateResultImages([image]);
  assert.throws(()=>validateResultImages([]));
  assert.throws(()=>validateResultImages(Array(6).fill(image)));
  assert.throws(()=>validateResultImages(['data:image/png;base64,aGVsbG8=']));
  const result=aggregateResultImages([game,game],players,2);
  assert.deepEqual([result.durationSeconds,result.stats[0].damage,result.stats[0].kills],[2940,50000,16]);
  const missing=aggregateResultImages([{durationSeconds:null,players:[]}],players,1);
  assert.equal(missing.stats[0].damage,null);
  assert.equal(missing.durationSeconds,null);
  assert(missing.warnings.length>0);
  assert.throws(()=>aggregateResultImages([{...game,players:[game.players[0],game.players[0]]}],players,1));
});

test('여러 세트의 챔피언을 중복 없이 보존하고 잘못된 챔피언은 거부한다', () => {
  const first={...game,players:[{...game.players[0],championId:'MasterYi'}]};
  const second={...game,players:[{...game.players[0],championId:'Sylas'}]};
  assert.deepEqual(aggregateResultImages([first,second,first],players,3).stats[0].championIds,['MasterYi','Sylas']);
  assert.throws(()=>aggregateResultImages([{...game,players:[{...game.players[0],championId:'not-a-champion'}]}],players,1),{status:502});
});

test('Codex는 도구 없이 임시 이미지·출력 스키마를 사용하고 끝나면 파일을 제거한다', async () => {
  let directory;
  const reader=createCodexResultReader(true,async (binary,args,options)=>{
    assert.equal(binary,'codex');
    assert(args.includes('--ignore-user-config')&&args.includes('--ephemeral'));
    assert(args.includes('shell_tool')&&args.includes('apps'));
    assert.equal(options.env.OPENAI_API_KEY,undefined);
    directory=args[args.indexOf('--cd')+1];
    writeFileSync(args[args.indexOf('--output-last-message')+1],JSON.stringify({games:[game]}));
  });
  assert.deepEqual(await reader([image],players),[game]);
  assert.equal(existsSync(directory),false);
});

test('이미지 분석은 운영자만 가능하며 결과를 자동 저장하지 않는다', async () => {
  const dir=mkdtempSync(path.join(tmpdir(),'jeons-image-api-'));
  const initial=createState({demo:true});
  const event={id:'image-event',title:'스크림',kind:'스크림',teamA:'team-0',teamB:'team-1',bestOf:3,start:'2027-01-02T17:50:00+09:00'};
  initial.events.push(event);
  const server=createApp({dataDir:dir,initialState:initial,adminPin:'123456',resultImageReader:async()=>[{durationSeconds:1470,players:initial.players.filter(p=>['team-0','team-1'].includes(p.teamId)).map(p=>({...game.players[0],playerId:p.id}))}]});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const base='http://127.0.0.1:'+server.address().port;
  const post=(url,body,cookie='')=>fetch(base+url,{method:'POST',headers:{'Content-Type':'application/json',cookie},body:JSON.stringify(body)});
  try {
    const payload={eventId:event.id,images:[image]};
    assert.equal((await post('/api/analyze-result-images',payload)).status,403);
    const login=await post('/api/login',{role:'admin',pin:'123456'});
    const cookie=login.headers.get('set-cookie').split(';')[0];
    const response=await post('/api/analyze-result-images',payload,cookie);
    assert.equal(response.status,200);
    assert.equal((await response.json()).durationSeconds,1470);
    const state=await(await fetch(base+'/api/state',{headers:{cookie}})).json();
    assert.equal(state.results.some(result=>result.eventId===event.id),false);
  } finally {await new Promise(resolve=>server.close(resolve));rmSync(dir,{recursive:true});}
});

test('Codex 실제 하위 프로세스에 입력을 종료하고 이미지 인수와 프롬프트를 분리한다', async () => {
  const directory=mkdtempSync(path.join(tmpdir(),'jeons-cli-test-'));
  const binary=path.join(directory,'codex');
  const previous=process.env.CODEX_BINARY;
  writeFileSync(binary,`#!${process.execPath}
const fs=require('node:fs');
const args=process.argv.slice(2);
if (!args.includes('--') || !args.at(-1).startsWith('Extract League')) process.exit(2);
process.stdin.resume();
process.stdin.on('end',()=>fs.writeFileSync(args[args.indexOf('--output-last-message')+1],JSON.stringify({games:[]})));
`,{mode:0o700});
  process.env.CODEX_BINARY=binary;
  try {assert.deepEqual(await createCodexResultReader(true)([image],players),[]);}
  finally {
    if (previous===undefined) delete process.env.CODEX_BINARY;else process.env.CODEX_BINARY=previous;
    rmSync(directory,{recursive:true,force:true});
  }
});

test('같은 경기의 여러 화면은 한 경기로 묶고 그래프 길이로 수치를 추정하지 않도록 요청한다', async () => {
  const reader=createCodexResultReader(true,async (_binary,args)=>{
    const prompt=args.at(-1);
    assert(prompt.includes('SAME SINGLE GAME'));
    assert(prompt.includes('never add or duplicate'));
    assert(prompt.includes('Never estimate numbers from bar lengths'));
    writeFileSync(args[args.indexOf('--output-last-message')+1],JSON.stringify({games:[game]}));
  });
  assert.deepEqual(await reader([image,image],players,{sameGame:true}),[game]);
});
