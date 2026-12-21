import test from 'node:test';
import assert from 'node:assert/strict';
import { buildScrimStats, sortScrimRows } from '../assets/scrim-stats.js';

function fixture() {
  const players=Array.from({length:10},(_,i)=>({id:'p'+i,nickname:'선수'+i,teamId:i<5?'a':'b',position:['TOP','JGL','MID','ADC','SUP'][i%5]}));
  const stats=players.map(p=>({playerId:p.id,snapshot:{...p},championIds:['MasterYi'],kills:2,deaths:1,assists:3,damage:10000,gold:5000,cs:100}));
  return {players,teams:[{id:'a',name:'팀 A'},{id:'b',name:'팀 B'}],events:[{id:'e1',kind:'스크림',start:'2027-01-02T18:00:00+09:00',teamA:'a',teamB:'b'},{id:'e2',kind:'스크림',start:'2027-01-03T18:00:00+09:00',teamA:'a',teamB:'b'},{id:'final',kind:'대회',start:'2027-01-04T18:00:00+09:00',teamA:'a',teamB:'b'}],results:[{eventId:'e1',scoreA:2,scoreB:1,durationSeconds:1800,stats},{eventId:'e2',scoreA:0,scoreB:2,durationSeconds:3600,stats:structuredClone(stats)},{eventId:'final',scoreA:3,scoreB:0,durationSeconds:1800,stats:structuredClone(stats)}]};
}
test('스크림만 집계하고 경기 승률·누적 KDA·시간 가중 DPM·팀 비중을 계산한다',()=>{
  const result=buildScrimStats(fixture()),p=result.players[0];
  assert.equal(result.records,2);assert.equal(result.sets,5);assert.equal(result.players.length,10);
  assert.equal(p.records,2);assert.equal(p.games,5);assert.equal(p.wins,2);assert.equal(p.winRate,40);assert.equal(p.kda,5);
  assert.equal(p.dpm,20000/90);assert.equal(p.gpm,10000/90);assert.equal(p.dpg,2);
  assert.equal(p.kp,50);assert.equal(p.damageShare,20);assert.equal(p.avgCs,40);assert.equal(p.avgKills,4/5);
  assert.equal(result.teams[0].avgDamage,20000);assert.equal(result.teams[1].winRate,60);
  const single=buildScrimStats(fixture(),{to:'2027-01-02'}).players[0];
  assert.equal(single.games,3);assert.equal(single.wins,2);assert.equal(single.winRate,200/3);
});
test('기간·최근 기록·팀·경기별 포지션을 필터하고 원본을 바꾸지 않는다',()=>{
  const state=fixture(),before=JSON.stringify(state);
  const result=buildScrimStats(state,{from:'2027-01-03',to:'2027-01-03',teamId:'a',position:'JGL'});
  assert.equal(result.records,1);assert.equal(result.players.length,1);assert.equal(result.players[0].id,'p1');assert.equal(result.players[0].wins,0);
  assert.equal(buildScrimStats(state,{limit:1}).players[0].records,1);
  assert.equal(JSON.stringify(state),before);
});
test('누락값은 0으로 채우지 않고 완전한 팀 기록이 없으면 KP·피해 비중을 비운다',()=>{
  const state=fixture();state.results=state.results.slice(0,1);
  state.results[0].durationSeconds=null;state.results[0].stats[0].kills=null;
  state.results[0].stats[0].gold=null;state.results[0].stats[0].damage=null;
  const p=buildScrimStats(state).players[0];
  assert.equal(p.kda,null);assert.equal(p.avgGold,null);assert.equal(p.dpm,null);assert.equal(p.kp,null);assert.equal(p.damageShare,null);
  state.results[0].stats.pop();assert.equal(buildScrimStats(state).players.find(p=>p.id==='p5').damageShare,null);
});
test('데스 0인 KDA와 누락 지표 정렬을 처리한다',()=>{
  const state=fixture();state.results[0].stats[0].deaths=0;state.results=state.results.slice(0,1);
  assert.equal(buildScrimStats(state).players[0].kda,Infinity);
  const rows=[{name:'나',dpm:null},{name:'가',dpm:100},{name:'다',dpm:200}];
  assert.deepEqual(sortScrimRows(rows,'dpm','asc').map(r=>r.name),['가','다','나']);
  assert.deepEqual(sortScrimRows(rows,'dpm','desc').map(r=>r.name),['다','가','나']);
});

test('분당 지표는 수치와 시간이 동시에 있는 기록만 사용한다',()=>{
  const state=fixture();state.results=state.results.slice(0,2);
  state.results[0].durationSeconds=null;
  state.results[1].stats[0].gold=null;
  const p=buildScrimStats(state).players.find(p=>p.id==='p0');
  assert.equal(p.dpm,10000/60);assert.equal(p.gpm,null);
});

test('등록된 선수와 일정이 있어도 결과가 없으면 지표는 빈 상태로 시작한다',()=>{
  const state=fixture();state.results=[];
  const result=buildScrimStats(state);
  assert.equal(result.records,0);assert.equal(result.sets,0);
  assert.deepEqual(result.players,[]);assert.deepEqual(result.teams,[]);assert.equal(result.from,null);
});
