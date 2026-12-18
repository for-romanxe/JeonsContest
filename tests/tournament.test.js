import test from 'node:test';
import assert from 'node:assert/strict';
import { createState, applyAction, tick, publicState, tierPoints, champions, currentGame, currentStep, forbidden, priority } from '../lib/tournament.js';

const admin = { role: 'admin' };
const captain = teamId => ({ role: 'captain', teamId });
const at = 1800000000000;
const action = (s, type, p = {}, actor = admin, time = at) => applyAction(s, type, {
  ...(type === 'bid' ? { playerId: s.auction.order[s.auction.index] } : {}),
  ...(['private-bans', 'draft-choice'].includes(type) ? { gameId: currentGame(s)?.id, step: currentGame(s)?.actions.length } : {}),
  ...p
}, actor, time);
function running() {
  const s = createState({ demo: true }); action(s, 'publish-order'); action(s, 'start-auction'); return s;
}
function buyer(s) {
  const position = s.players.find(p => p.id === s.auction.order[s.auction.index]).position;
  return s.teams.find(t => !s.players.some(p => p.teamId === t.id && p.position === position));
}
function series(mode = 'private') {
  const s = createState({ demo: true });
  action(s, 'create-series', { BLUE: s.teams[0].id, RED: s.teams[1].id, mode, bestOf: 3 }); return s;
}
function finishDraft(s) {
  while (currentStep(s)) {
    const g = currentGame(s), step = currentStep(s);
    const used = [...g.bans.BLUE, ...g.bans.RED, ...g.actions.map(a => a.championId), ...forbidden(s, step.side)];
    const championId = champions.find(c => !used.includes(c.id)).id;
    action(s, 'draft-choice', { championId });
  }
}

test('티어별 초기 예산과 20명의 예시 참가자를 생성한다', () => {
  const s = createState({ demo: true });
  assert.equal(s.players.length, 20);
  assert.deepEqual(s.teams.map(t => t.initialPoints), [2000,2100,2250,2500]);
  assert.equal(tierPoints['다이아몬드 III'],2200);
  assert.equal(tierPoints['에메랄드 IV'],2300);
  assert.equal(tierPoints['플래티넘 III'],2400);
  assert.equal(tierPoints['실버 IV'],2500);
});
test('순서는 한 번만 추첨하고 공개 후 참가 변경을 막는다', () => {
  const s = createState({ demo: true }); action(s,'publish-order');
  assert.equal(new Set(s.auction.order).size,16);
  assert.throws(()=>action(s,'publish-order'),/다시 추첨/);
  assert.throws(()=>action(s,'register',{}),/호명 순서 공개/);
  assert.throws(()=>action(createState({ demo: true }),'publish-order',{},captain('team-0')),/운영자/);
});
test('50P 단위, 같은 팀의 중복 입찰, 포지션 중복, 보유 포인트를 검증한다', () => {
  const s=running(), team=buyer(s);
  assert.throws(()=>action(s,'bid',{amount:60},captain(team.id)),/50P/);
  assert.throws(()=>action(s,'bid',{amount:team.points+50},captain(team.id)),/보유 포인트/);
  const position=s.players.find(p=>p.id===s.auction.order[0]).position;
  const duplicate=s.teams.find(t=>s.players.some(p=>p.teamId===t.id&&p.position===position));
  if(duplicate)assert.throws(()=>action(s,'bid',{amount:50},captain(duplicate.id)),/이미 확보한/);
  action(s,'bid',{amount:50},captain(team.id),at+1000);
  assert.equal(s.auction.deadline,at+11000);
  assert.throws(()=>action(s,'bid',{amount:50},captain(team.id),at+2000),/이미 이 금액/);
  assert.deepEqual(s.auction.leaders,[team.id]);
  assert.throws(()=>action(s,'bid',{amount:100},{role:'viewer'},at+3000),/팀장만/);
});
test('재입찰 시 10초를 재설정하고 자동 낙찰한다', () => {
  const s=running(), first=buyer(s), playerId=s.auction.order[0], amount=first.points;
  action(s,'bid',{amount:50},captain(first.id),at+1000);
  const position=s.players.find(p=>p.id===playerId).position;
  const second=s.teams.find(t=>t.id!==first.id&&!s.players.some(p=>p.teamId===t.id&&p.position===position));
  action(s,'bid',{amount:100},captain(second.id),at+9000);
  assert.equal(s.auction.deadline,at+19000);
  tick(s,at+19000);
  assert.equal(s.players.find(p=>p.id===playerId).teamId,second.id);
  assert.equal(second.points,second.initialPoints-100);
  assert.equal(first.points,amount);
  assert.equal(s.auction.index,1);
  assert.throws(()=>action(s,'cancel-award'),/지원하지 않는/);
});
test('최초 20초 무입찰 시 유찰하며 재시작 후에도 기한을 연장하지 않는다', () => {
  const s=running(), order=[...s.auction.order];
  tick(s,at+40000);
  assert.equal(s.auction.index,2);
  assert.deepEqual(s.auction.passed,order.slice(0,2));
  tick(s,at+16*20000);
  assert.equal(s.auction.status,'finished');
  assert.equal(s.auction.swapDeadline,at+16*20000+20*60000);
  assert.equal(s.auction.passed.length,16);
});
test('20분 스왑 마감과 팀별 권한을 검사한다', () => {
  const s=createState({ demo: true }), member=s.players.find(p=>p.kind==='player'&&p.position==='TOP');
  member.teamId='team-0';
  s.auction.status='finished';s.auction.swapDeadline=at+1200000;
  const p={teamId:'team-0',firstId:'captain-0',secondId:member.id};
  assert.throws(()=>action(s,'swap',p,captain('team-1')),/해당 팀장/);
  action(s,'swap',p,captain('team-0'));
  assert.equal(member.position,'JGL');
  assert.equal(s.players[0].position,'TOP');
  assert.throws(()=>action(s,'swap',p,captain('team-0'),at+1200000),/시간이 끝났/);
  assert.throws(()=>action(s,'start-tournament',{},admin,at+1200000),/5인 명단/);
});
test('잔여 포인트 동률을 임의로 해결하지 않는다', () => {
  const s=createState({ demo: true });s.auction.status='finished';s.teams.forEach(t=>t.points=500);
  assert.equal(priority(s).status,'tie');
  s.teams[2].points=550;
  assert.deepEqual(priority(s),{status:'decided',teamIds:['team-2']});
});
test('비공개 밴은 자기 팀에만 전달하며 두 팀 확정 후 한 번에 공개한다', () => {
  const s=series(), blue=champions.slice(0,5).map(c=>c.id), red=champions.slice(2,7).map(c=>c.id);
  action(s,'private-bans',{side:'BLUE',champions:blue},captain('team-0'));
  assert.deepEqual(publicState(s,captain('team-0')).series.games[0].bans.BLUE,blue);
  for(const actor of [admin,{role:'viewer'},captain('team-1'),captain('team-2')]) {
    assert.deepEqual(publicState(s,actor).series.games[0].bans.BLUE,[]);
    assert.equal(JSON.stringify(publicState(s,actor).series.games[0]).includes(blue[0]),false);
  }
  assert.throws(()=>action(s,'private-bans',{side:'BLUE',champions:red},captain('team-1')),/해당 팀장/);
  assert.throws(()=>action(s,'private-bans',{side:'BLUE',champions:blue},captain('team-0')),/이미 확정/);
  action(s,'private-bans',{side:'RED',champions:red},captain('team-1'));
  assert.equal(currentGame(s).revealed,true);
  assert.deepEqual(publicState(s,{role:'viewer'}).series.games[0].bans.BLUE,blue);
  assert.throws(()=>action(s,'draft-choice',{championId:blue[0]},captain('team-0')),/이미 밴/);
  finishDraft(s);assert.equal(currentGame(s).actions.length,10);
});
test('관전자 및 다른 경기 팀장은 밴픽에 개입할 수 없다', () => {
  const s=series('hard'), championId=champions[0].id;
  for(const actor of [{role:'viewer'},captain('team-2'),captain('team-1')])
    assert.throws(()=>action(s,'draft-choice',{championId},actor),/해당 팀장/);
  assert.throws(()=>action(s,'redraft',{},captain('team-0')),/운영자/);
});
test('하드 피어리스는 양 팀 이전 픽을 금지하고 BO3를 2승에서 종료한다', () => {
  const s=series('hard');finishDraft(s);
  const picks=currentGame(s).actions.filter(a=>a.type==='PICK').map(a=>a.championId);
  assert.equal(picks.length,10);
  action(s,'series-winner',{side:'BLUE'});
  assert.deepEqual(new Set(forbidden(s,'BLUE')),new Set(picks));
  assert.deepEqual(new Set(forbidden(s,'RED')),new Set(picks));
  assert.throws(()=>action(s,'draft-choice',{championId:picks[0]}),/피어리스/);
  finishDraft(s);action(s,'series-winner',{side:'BLUE'});
  assert.equal(s.series.completed,true);assert.equal(s.series.games.length,2);
});
test('소프트 피어리스는 자기 팀 이전 픽만 금지하고 리밴픽에도 유지한다', () => {
  const s=series('soft');finishDraft(s);
  const blue=currentGame(s).actions.filter(a=>a.type==='PICK'&&a.side==='BLUE').map(a=>a.championId);
  const red=currentGame(s).actions.filter(a=>a.type==='PICK'&&a.side==='RED').map(a=>a.championId);
  action(s,'series-winner',{side:'RED'});
  assert.deepEqual(forbidden(s,'BLUE'),blue);
  assert.deepEqual(forbidden(s,'RED'),red);
  action(s,'redraft');
  assert.equal(currentGame(s).actions.length,0);
  assert.deepEqual(forbidden(s,'BLUE'),blue);
  assert.equal(s.series.wins.RED,1);
});
test('일정과 결과를 검증하고 선수별 딜량·골드를 저장한다', () => {
  const s=createState({ demo: true }), event={title:'예시 스크림',kind:'스크림',start:'2026-12-20T20:00:00+09:00',teamA:'team-0',teamB:'team-1',bestOf:3};
  assert.throws(()=>action(s,'save-event',event,{role:'viewer'}),/운영자/);
  action(s,'save-event',event);
  const p={eventId:s.events.at(-1).id,scoreA:2,scoreB:1,stats:s.players.filter(x=>['team-0','team-1'].includes(x.teamId)).map(x=>({playerId:x.id,damage:25000,gold:15000}))};
  assert.throws(()=>action(s,'save-result',{...p,scoreB:2}),/스코어/);
  assert.throws(()=>action(s,'save-result',{...p,stats:[]}),/모든 선수/);
  action(s,'save-result',p);assert.equal(s.results[0].stats[0].damage,25000);
  assert.throws(()=>action(s,'save-result',p),/이미 결과/);
});

test('낡은 밴픽 단계의 요청을 거부하고 BO5는 3승에서 종료한다', () => {
  const s=createState({ demo: true });
  action(s,'create-series',{BLUE:'team-0',RED:'team-1',mode:'hard',bestOf:5});
  const gameId=currentGame(s).id;
  action(s,'draft-choice',{championId:champions[0].id});
  assert.throws(()=>action(s,'draft-choice',{championId:champions[1].id,gameId,step:0}),/차례가 바뀌/);
  for(let i=0;i<3;i++){
    finishDraft(s);action(s,'series-winner',{side:'BLUE'});
    assert.equal(s.series.completed,i===2);
  }
  assert.equal(s.series.games.length,3);
});

test('상위 입찰이 들어오면 직전 팀의 포인트를 다시 사용할 수 있다', () => {
  const s = running(), first = buyer(s);
  const player = s.players.find(p => p.id === s.auction.order[0]);
  const second = s.teams.find(t => t.id !== first.id && !s.players.some(p => p.teamId === t.id && p.position === player.position));
  action(s, 'bid', { amount: 50 }, captain(first.id), at + 1000);
  assert.equal(publicState(s).teams.find(t => t.id === first.id).reservedPoints, 50);
  action(s, 'bid', { amount: 100 }, captain(second.id), at + 2000);
  const released = publicState(s).teams.find(t => t.id === first.id);
  assert.equal(released.reservedPoints, 0);
  assert.equal(released.availablePoints, first.initialPoints);
});

test('모의 결승은 10인 통계와 우승·준우승 예시 이력을 제공한다', () => {
  const s = createState({ demo: true }), result = s.results.find(r => r.demo);
  assert.equal(result.scoreA, 3);
  assert.equal(result.scoreB, 1);
  assert.equal(result.stats.length, 10);
  assert.equal(new Set(result.stats.map(x => x.playerId)).size, 10);
  assert.deepEqual(s.players[0].honors, [{ season: 0, placement: 'winner' }]);
  assert.deepEqual(s.players[1].honors, [{ season: 0, placement: 'runner-up' }]);
  assert.equal(s.players.filter(p => p.teamId).length, 4);
});
