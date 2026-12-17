import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createApp } from '../server.js';
import { champions } from '../lib/tournament.js';

const pin = '836291';
async function fixture(t) {
  const dir = mkdtempSync(path.join(tmpdir(),'jeonscontest-test-'));
  const server = createApp({ dataDir:dir,adminPin:pin });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(async()=>{await new Promise(resolve=>server.close(resolve));rmSync(dir,{recursive:true,force:true});});
  const base='http://127.0.0.1:'+server.address().port;
  const call=async(route,data,cookie='',headers={})=>{
    const r=await fetch(base+route,{method:data===undefined?'GET':'POST',headers:{...(data===undefined?{}:{'Content-Type':'application/json'}),...(cookie?{Cookie:cookie}:{}),...headers},body:data===undefined?undefined:JSON.stringify(data)});
    const content=await r.text();let value;try{value=JSON.parse(content);}catch{value=content;}
    return {status:r.status,value,cookie:r.headers.get('set-cookie')?.split(';')[0]};
  };
  const login=await call('/api/login',{role:'admin',pin});
  assert.equal(login.status,200);
  return {call,adminCookie:login.cookie,dir};
}
test('실제 HTTP에서 세션·팀별 권한·비공개 밴·PIN 재확인을 강제한다',async t=>{
  const {call,adminCookie}=await fixture(t);
  assert.equal((await call('/api/state')).value.viewer.role,'viewer');
  assert.equal((await call('/api/action',{type:'publish-order'})).status,403);
  assert.equal((await call('/api/captain-pin',{teamId:'team-0',pin:'123456'})).status,403);
  const cookies=[];
  for(let i=0;i<2;i++){
    assert.equal((await call('/api/captain-pin',{teamId:'team-'+i,pin:'123456'},adminCookie)).status,200);
    const login=await call('/api/login',{role:'captain',teamId:'team-'+i,pin:'123456'});
    assert.equal(login.status,200);cookies.push(login.cookie);
  }
  assert.equal((await call('/api/action',{type:'create-series',payload:{BLUE:'team-0',RED:'team-1',mode:'private',bestOf:5}},adminCookie)).status,200);
  const gameId=(await call('/api/state')).value.series.games[0].id;
  const blue=champions.slice(0,5).map(c=>c.id),red=champions.slice(5,10).map(c=>c.id);
  assert.equal((await call('/api/action',{type:'private-bans',payload:{side:'BLUE',champions:blue,gameId}},cookies[1])).status,403);
  assert.equal((await call('/api/action',{type:'private-bans',payload:{side:'BLUE',champions:blue,gameId}},cookies[0])).status,200);
  assert.deepEqual((await call('/api/state',undefined,cookies[0])).value.series.games[0].bans.BLUE,blue);
  for(const cookie of ['',cookies[1],adminCookie]){
    const visible=await call('/api/state',undefined,cookie);
    assert.deepEqual(visible.value.series.games[0].bans.BLUE,[]);
  }
  assert.equal((await call('/api/action',{type:'private-bans',payload:{side:'RED',champions:red,gameId}},cookies[1])).status,200);
  assert.deepEqual((await call('/api/state')).value.series.games[0].bans.BLUE,blue);
  assert.equal((await call('/api/action',{type:'redraft',payload:{pin}},cookies[0])).status,403);
  assert.equal((await call('/api/action',{type:'redraft',payload:{pin:'111111'}},adminCookie)).status,403);
  assert.equal((await call('/api/action',{type:'redraft',payload:{pin}},adminCookie)).status,200);
  assert.equal((await call('/api/state')).value.series.games[0].revealed,false);
  await call('/api/logout',{},cookies[0]);
  assert.equal((await call('/api/state',undefined,cookies[0])).value.viewer.role,'viewer');
});
test('정적 페이지 7개를 제공하고 운영 데이터·소스 노출을 차단한다',async t=>{
  const {call}=await fixture(t);
  for(const url of ['/','/home/Home.html','/participants/Participants.html','/auction/Auction.html','/draft/Draft.html','/teams/Teams.html','/schedule/Schedule.html','/results/Results.html','/assets/app.js','/assets/champions.json','/docs/SPEC.md']){
    const response=await call(url);assert.equal(response.status,200,url);
  }
  for(const url of ['/.data/auth.json','/server.js','/lib/tournament.js','/assets/../.data/auth.json','/assets/%2e%2e%2f.data/auth.json']){
    assert.equal((await call(url)).status,404,url);
  }
});
test('교차 출처 요청을 거부하고 PIN 변경 시 기존 팀장 세션을 해제한다',async t=>{
  const {call,adminCookie}=await fixture(t);
  assert.equal((await call('/api/action',{type:'publish-order'},adminCookie,{Origin:'https://example.com'})).status,403);
  await call('/api/captain-pin',{teamId:'team-0',pin:'123456'},adminCookie);
  const login=await call('/api/login',{role:'captain',teamId:'team-0',pin:'123456'});
  await call('/api/captain-pin',{teamId:'team-0',pin:'654321'},adminCookie);
  assert.equal((await call('/api/state',undefined,login.cookie)).value.viewer.role,'viewer');
  assert.equal((await call('/api/login',{role:'captain',teamId:'team-0',pin:'123456'})).status,401);
});

test('동일 금액 동시 입찰은 하나만 접수하고 대회 데이터를 디스크에 저장한다', async t=>{
  const {call,adminCookie,dir}=await fixture(t);
  await call('/api/action',{type:'publish-order'},adminCookie);
  const published=(await call('/api/state')).value;
  const playerId=published.auction.order[0],position=published.players.find(p=>p.id===playerId).position;
  const teams=published.teams.filter(team=>!published.players.some(p=>p.teamId===team.id&&p.position===position)).slice(0,2);
  const cookies=[];
  for(const team of teams){
    await call('/api/captain-pin',{teamId:team.id,pin:'123456'},adminCookie);
    cookies.push((await call('/api/login',{role:'captain',teamId:team.id,pin:'123456'})).cookie);
  }
  await call('/api/action',{type:'start-auction'},adminCookie);
  const responses=await Promise.all(cookies.map(cookie=>call('/api/action',{type:'bid',payload:{playerId,amount:50}},cookie)));
  assert.deepEqual(responses.map(r=>r.status).sort(),[200,409]);
  const s=(await call('/api/state')).value;
  assert.equal(s.auction.amount,50);
  assert.equal(s.auction.history.length,1);
  assert.equal((await call('/api/action',{type:'bid',payload:{playerId:'stale-player',amount:100}},cookies[0])).status,409);
  const { readFileSync }=await import('node:fs');
  const stored=JSON.parse(readFileSync(path.join(dir,'tournament.json'),'utf8'));
  assert.equal(stored.auction.leader,s.auction.leader);
  assert.equal(stored.auction.deadline,s.auction.deadline);
  assert.equal(stored.viewer,undefined);
});
