import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { parseFormResponses } from '../lib/form-responses.js';
import { createApp } from '../server.js';
import { champions } from '../lib/tournament.js';

const pin = '836291';
test('정상 로그인은 같은 접속 주소·계정에서도 횟수 제한에 포함하지 않는다', async t => {
  const {call}=await fixture(t);
  for(let i=0;i<25;i++) assert.equal((await call('/api/login',{role:'admin',pin})).status,200);
});

test('Fly 방문자 IP와 계정별로 실패만 제한하고 1분 뒤 해제한다', async t => {
  let now=Date.now();
  const {call,adminCookie}=await fixture(t,()=>now,undefined,{trustFlyProxy:true});
  await call('/api/captain-pin',{teamId:'team-0',pin:'123456'},adminCookie);
  const person=(await call('/api/state',undefined,adminCookie)).value.players.find(p=>p.kind==='player');
  await call('/api/player-pin',{playerId:person.id,pin:'123456'},adminCookie);
  const first={'Fly-Client-IP':'192.0.2.1'},second={'Fly-Client-IP':'2001:db8::2'};
  const captain={role:'captain',teamId:'team-0',pin:'123456'};
  for(let i=0;i<10;i++) assert.equal((await call('/api/login',{...captain,pin:'999999'},'',first)).status,401);
  assert.equal((await call('/api/login',captain,'',first)).status,429);
  assert.equal((await call('/api/login',{role:'admin',pin},'',first)).status,200);
  assert.equal((await call('/api/login',{role:'player',playerId:person.id,pin:'123456'},'',first)).status,200);
  assert.equal((await call('/api/login',captain,'',second)).status,200);
  now+=60000;
  assert.equal((await call('/api/login',captain,'',first)).status,200);
});

test('성공한 로그인은 해당 계정·주소의 누적 실패를 초기화한다', async t => {
  const {call}=await fixture(t);
  const fail=()=>call('/api/login',{role:'admin',pin:'999999'});
  for(let i=0;i<9;i++) assert.equal((await fail()).status,401);
  assert.equal((await call('/api/login',{role:'admin',pin})).status,200);
  for(let i=0;i<10;i++) assert.equal((await fail()).status,401);
  assert.equal((await call('/api/login',{role:'admin',pin})).status,429);
});

test('직접 실행 서버는 임의의 Fly 헤더를 신뢰하지 않고 잘못된 주소도 거부한다', async t => {
  const {call}=await fixture(t);
  for(let i=0;i<10;i++) assert.equal((await call('/api/login',{role:'admin',pin:'999999'},'',{'Fly-Client-IP':'192.0.2.'+(i+1)})).status,401);
  assert.equal((await call('/api/login',{role:'admin',pin},'',{'Fly-Client-IP':'192.0.2.99'})).status,429);
  const trusted=await fixture(t,undefined,undefined,{trustFlyProxy:true});
  for(let i=0;i<10;i++) assert.equal((await trusted.call('/api/login',{role:'admin',pin:'999999'},'',{'Fly-Client-IP':'invalid-'+i})).status,401);
  assert.equal((await trusted.call('/api/login',{role:'admin',pin},'',{'Fly-Client-IP':'invalid-new'})).status,429);
  assert.equal((await trusted.call('/api/login',{role:'captain',teamId:{},pin:'123456'})).status,400);
  assert.equal((await trusted.call('/api/login',{role:'captain',teamId:'constructor',pin:'123456'})).status,401);
});
test('운영자만 경기 챔피언·포지션을 저장·수정하고 선수·팀장에게 갱신한다', async t => {
  const {call,adminCookie}=await fixture(t);
  await call('/api/action',{type:'save-event',payload:{title:'기록 검증',kind:'스크림',start:'2027-01-02T18:00:00+09:00',teamA:'team-0',teamB:'team-1',bestOf:3}},adminCookie);
  const state=(await call('/api/state',undefined,adminCookie)).value;
  const event=state.events.find(e=>e.title==='기록 검증');
  const members=state.players.filter(p=>['team-0','team-1'].includes(p.teamId));
  const stats=members.map((p,i)=>({playerId:p.id,damage:10000+i,gold:9000,kills:3,deaths:2,assists:5,cs:120,position:p.position,championIds:['MasterYi']}));
  assert.equal((await call('/api/action',{type:'save-result',payload:{eventId:event.id,scoreA:2,scoreB:0,gameCount:2,stats}},adminCookie)).status,200);
  await call('/api/captain-pin',{teamId:'team-0',pin:'123456'},adminCookie);
  const captain=await call('/api/login',{role:'captain',teamId:'team-0',pin:'123456'});
  const ordinary=state.players.find(p=>p.kind==='player');
  await call('/api/player-pin',{playerId:ordinary.id,pin:'123456'},adminCookie);
  const player=await call('/api/login',{role:'player',playerId:ordinary.id,pin:'123456'});
  const result=(await call('/api/state')).value.results.find(r=>r.eventId===event.id);
  const payload={type:'update-result-roster',payload:{resultId:result.id,stats:stats.map(row=>({playerId:row.playerId,position:'TOP',championIds:['MasterYi','Sylas']}))}};
  for(const cookie of ['',captain.cookie,player.cookie]) assert.equal((await call('/api/action',payload,cookie)).status,403);
  const invalid=structuredClone(payload);invalid.payload.stats[0].position='invalid';
  assert.equal((await call('/api/action',invalid,adminCookie)).status,400);
  invalid.payload.stats[0].position='TOP';invalid.payload.stats[0].championIds=['invalid'];
  assert.equal((await call('/api/action',invalid,adminCookie)).status,400);
  assert.equal((await call('/api/action',payload,adminCookie)).status,200);
  for(const cookie of ['',captain.cookie,player.cookie]) {
    const next=(await call('/api/state',undefined,cookie)).value;
    const row=next.results.find(r=>r.id===result.id).stats[0];
    assert.equal(row.position,'TOP');assert.deepEqual(row.championIds,['MasterYi','Sylas']);
    assert.equal(row.damage,stats[0].damage);assert.equal(row.kills,3);
    assert.equal(next.players.find(p=>p.id===members[0].id).position,members[0].position);
  }
});
test('운영자만 승인된 선수를 팀장으로 지정하고 기존 선수 PIN과 세션을 폐기한다', async t => {
  const {call,adminCookie} = await fixture(t);
  const before = (await call('/api/state',undefined,adminCookie)).value;
  const player = before.players.find(p=>p.approved && p.kind==='player' && !p.teamId);
  await call('/api/player-pin',{playerId:player.id,pin:'123456'},adminCookie);
  const login = await call('/api/login',{role:'player',playerId:player.id,pin:'123456'});
  const payload = {type:'promote-captain',payload:{playerId:player.id,teamName:'새 팀'}};
  assert.equal((await call('/api/action',payload)).status,403);
  assert.equal((await call('/api/action',payload,login.cookie)).status,403);
  const promoted = await call('/api/action',payload,adminCookie);
  assert.equal(promoted.status,200);
  const person = promoted.value.players.find(p=>p.id===player.id);
  const team = promoted.value.teams.find(t=>t.id===person.teamId);
  assert.equal(person.kind,'captain');
  assert.equal(team.captainId,player.id);
  assert.equal(team.points,before.tierPoints[player.tier]);
  assert.equal((await call('/api/state',undefined,login.cookie)).value.viewer.role,'viewer');
  assert.equal((await call('/api/login',{role:'player',playerId:player.id,pin:'123456'})).status,401);
  assert.equal((await call('/api/action',payload,adminCookie)).status,409);
  await call('/api/action',{type:'publish-order'},adminCookie);
  const nextPlayer=before.players.find(p=>p.kind==='player'&&p.id!==player.id);
  assert.equal((await call('/api/action',{...payload,payload:{playerId:nextPlayer.id,teamName:'다른 팀'}},adminCookie)).status,409);
});
async function fixture(t, clock, responseReader, options = {}) {
  const dir = mkdtempSync(path.join(tmpdir(),'jeonscontest-test-'));
  const server = createApp({ dataDir:dir,demo:true,adminPin:pin, clock, responseReader, ...options });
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
test('정적 페이지와 스크림 지표 모듈을 제공하고 운영 데이터·소스 노출을 차단한다',async t=>{
  const {call}=await fixture(t);
  for(const url of ['/','/home/Home.html','/participants/Participants.html','/auction/Auction.html','/draft/Draft.html','/teams/Teams.html','/schedule/Schedule.html','/results/Results.html','/scrim/Scrim.html','/assets/scrim-stats.js','/assets/app.js','/assets/champions.json','/docs/SPEC.md']){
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

test('동률이면 호명된 선수만 선택하고 낙찰 팀만 차감한다', async t=>{
  let now = Date.now();
  const {call,adminCookie,dir}=await fixture(t, () => now);
  await call('/api/action',{type:'publish-order'},adminCookie);
  const published=(await call('/api/state',undefined,adminCookie)).value;
  const playerId=published.auction.order[0],position=published.players.find(p=>p.id===playerId).position;
  const teams=published.teams.filter(team=>!published.players.some(p=>p.teamId===team.id&&p.position===position)).slice(0,2);
  const cookies=[];
  for(const team of teams){
    await call('/api/captain-pin',{teamId:team.id,pin:'123456'},adminCookie);
    cookies.push((await call('/api/login',{role:'captain',teamId:team.id,pin:'123456'})).cookie);
  }
  await call('/api/action',{type:'start-auction'},adminCookie);
  const responses=await Promise.all(cookies.map(cookie=>call('/api/action',{type:'bid',payload:{playerId,amount:50}},cookie)));
  assert.deepEqual(responses.map(r=>r.status).sort(),[200,200]);
  const s=(await call('/api/state',undefined,adminCookie)).value;
  assert.equal(s.auction.amount,50);
  assert.equal(s.auction.history.length,2);
  assert.equal((await call('/api/action',{type:'bid',payload:{playerId:'stale-player',amount:100}},cookies[0])).status,409);
  const { DatabaseSync }=await import('node:sqlite');
  const db = new DatabaseSync(path.join(dir, 'demo.sqlite'), { readOnly: true });
  const stored=JSON.parse(db.prepare("SELECT value FROM documents WHERE name = 'tournament'").get().value);
  db.close();
  assert.deepEqual(stored.auction.leaders,s.auction.leaders);
  assert.equal(stored.auction.deadline,s.auction.deadline);
  assert.equal(stored.viewer,undefined);
  assert.equal(s.teams.find(t => t.id === teams[0].id).reservedPoints, 50);
  assert.equal(s.teams.find(t => t.id === teams[1].id).reservedPoints, 50);

  const otherPlayerId = published.auction.order[1];
  for (const id of [playerId, otherPlayerId]) {
    assert.equal((await call('/api/player-pin', { playerId: id, pin: '654321' }, adminCookie)).status, 200);
  }
  const playerCookie = (await call('/api/login', { role: 'player', playerId, pin: '654321' })).cookie;
  const otherCookie = (await call('/api/login', { role: 'player', playerId: otherPlayerId, pin: '654321' })).cookie;
  now = s.auction.deadline + 30000;
  const waiting = (await call('/api/state',undefined,adminCookie)).value;
  assert.equal(waiting.auction.status, 'choosing');
  assert.equal(waiting.auction.index, 0);
  const choose = teamId => ({ type: 'choose-auction-team', payload: { playerId, teamId } });
  for (const cookie of ['', adminCookie, cookies[0], otherCookie]) {
    assert.equal((await call('/api/action', choose(teams[1].id), cookie)).status, 403);
  }
  const outsideTeam = published.teams.find(t => !teams.some(candidate => candidate.id === t.id));
  assert.equal((await call('/api/action', choose(outsideTeam.id), playerCookie)).status, 400);
  const award = await call('/api/action', choose(teams[1].id), playerCookie);
  assert.equal(award.status, 200);
  assert.equal(award.value.players.find(p => p.id === playerId).teamId, teams[1].id);
  assert.equal(award.value.auction.index, 1);
  const loser = award.value.teams.find(t => t.id === teams[0].id);
  const winner = award.value.teams.find(t => t.id === teams[1].id);
  assert.equal(loser.availablePoints, loser.initialPoints);
  assert.equal(winner.availablePoints, winner.initialPoints - 50);
  assert.equal((await call('/api/action', choose(teams[0].id), playerCookie)).status, 409);
});

test('관전자에게 경매 데이터가 노출되지 않고 운영자만 참가자 정보를 수정한다', async t => {
  const { call, adminCookie } = await fixture(t);
  const spectator = (await call('/api/state')).value;
  assert.equal(spectator.auction.order, undefined);
  assert.equal(spectator.teams[0].points, undefined);
  const update = { type: 'update-player-info', payload: { playerId: 'captain-0', name: '정연성', wins: 42, losses: 31 } };
  assert.equal((await call('/api/action', update)).status, 403);
  const saved = await call('/api/action', update, adminCookie);
  assert.equal(saved.status, 200);
  assert.equal(saved.value.players[0].name, '정연성');
  assert.equal(saved.value.players[0].wins, 42);
  assert.equal((await call('/api/action', { ...update, payload: { ...update.payload, losses: -1 } }, adminCookie)).status, 400);
  const details = { ...update, payload: { ...update.payload, nickname: 'Edited#KR1', tier: '골드 II', position: 'MID', secondary: 'TOP', availability: '주말' } };
  const edited = await call('/api/action', details, adminCookie);
  assert.equal(edited.status, 200);
  const { nickname, tier, position, availability } = edited.value.players[0];
  assert.deepEqual({ nickname, tier, position, availability }, { nickname: 'Edited#KR1', tier: '골드 II', position: 'MID', availability: '주말' });
  assert.equal(edited.value.teams[0].initialPoints, 2500);
  assert.equal(edited.value.teams[0].points, 2500);
  assert.equal((await call('/api/action', { type: 'publish-order' }, adminCookie)).status, 200);
  assert.equal((await call('/api/action', { ...details, payload: { ...details.payload, position: 'ADC' } }, adminCookie)).status, 409);
});

test('운영자만 호명 순서 공개 전에 참가자와 팀장을 직접 등록할 수 있다', async t => {
  const { call, adminCookie } = await fixture(t);
  const payload = { name: '테스트', nickname: 'Manual#KR1', tier: '마스터', lp: 320, position: 'TOP', secondary: 'MID', kind: 'player' };
  const add = (fields = {}, cookie = adminCookie) => call('/api/action', { type: 'add-participant', payload: { ...payload, ...fields } }, cookie);
  assert.equal((await add({}, '')).status, 403);
  assert.equal((await add({ name: ' ' })).status, 400);
  assert.equal((await add({ secondary: 'TOP' })).status, 400);
  assert.equal((await add({ kind: 'captain' })).status, 400);
  assert.equal((await add()).status, 200);
  assert.equal((await add({ nickname: 'manual#kr1' })).status, 409);
  const person = (await call('/api/state')).value.players.find(player => player.nickname === payload.nickname);
  assert.deepEqual([person.name, person.approved, person.lp, person.availability], ['테스트', true, 320, '일정 협의']);
  const captain = { nickname: 'Captain#KR1', kind: 'captain', teamName: '직접 등록 팀' };
  const result = await add(captain);
  assert.equal(result.status, 200);
  const team = result.value.teams.find(team => team.name === captain.teamName);
  assert.equal(team.points, result.value.tierPoints[payload.tier]);
  assert.equal(result.value.players.find(player => player.id === team.captainId).nickname, captain.nickname);
  assert.equal((await add({ ...captain, nickname: 'Other#KR1' })).status, 409);
  assert.equal((await call('/api/action', { type: 'publish-order' }, adminCookie)).status, 200);
  assert.equal((await add({ nickname: 'Late#KR1' })).status, 409);
});

test('폼 응답 중복을 제거하고 운영자가 수락한 뒤에만 공개한다', async t => {
  const records = parseFormResponses([
    ['타임스탬프', '이름(성함)', '전화번호', '현 티어/최고 티어 (본인 명의 기준)', '현 티어 (실제 자신이 이용하는 아이디)', '본캐 닉네임(태그)', '희망 본 포지션 / 부 포지션', '팀장 지원', '참가 의사'],
    ['2026-12-18', '모의신청자', '010-0000-0000', '골드 II', '', 'NewPlayer#KR1', '탑 / 미드', '아니오', '참가 동의']
  ]);
  assert.equal(records.length, 1);
  assert.ok(!JSON.stringify(records).includes('010-0000-0000'));
  const { call, adminCookie } = await fixture(t, undefined, async () => records);
  assert.equal((await call('/api/sync-applications', {}, adminCookie)).value.added, 0);
  assert.equal((await call('/api/state', undefined, adminCookie)).value.applications.length, 1);
  assert.equal((await call('/api/state')).value.applications, undefined);
  const approval = {
    type: 'approve-application',
    payload: { applicationId: records[0].id, nickname: 'NewPlayer#KR1', tier: '골드 II', position: 'TOP', secondary: 'MID', kind: 'player' }
  };
  assert.equal((await call('/api/action', approval)).status, 403);
  assert.equal((await call('/api/action', approval, adminCookie)).status, 200);
  assert.equal((await call('/api/action', approval, adminCookie)).status, 409);
  const registered = (await call('/api/state')).value.players.find(player => player.nickname === 'NewPlayer#KR1');
  assert.deepEqual([registered.name, registered.approved], ['모의신청자', true]);
  const playerId = registered.id;
  const removal = { type: 'delete-participant', payload: { playerId } };
  await call('/api/player-pin', { playerId, pin: '654321' }, adminCookie);
  const login = { role: 'player', playerId, pin: '654321' };
  const playerCookie = (await call('/api/login', login)).cookie;
  assert.equal((await call('/api/action', removal, playerCookie)).status, 403);
  const deleted = await call('/api/action', removal, adminCookie);
  assert.equal(deleted.status, 200);
  assert.ok(!deleted.value.players.some(p => p.id === playerId));
  assert.ok(deleted.value.applications[0].removedAt);
  assert.equal((await call('/api/state', undefined, playerCookie)).value.viewer.role, 'viewer');
  assert.equal((await call('/api/login', login)).status, 401);
  assert.equal((await call('/api/sync-applications', {}, adminCookie)).value.added, 0);
  assert.equal((await call('/api/action', approval, adminCookie)).status, 409);
});
