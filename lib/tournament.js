import { addDemoRecords } from './demo.js';
import { readFileSync } from 'node:fs';
import { randomInt, randomUUID } from 'node:crypto';

export const positions = ['TOP', 'JGL', 'MID', 'ADC', 'SUP'];
const anyPosition = 'ANY';
const validPreference = (main, sub) => [main, sub].every(value => value === anyPosition || positions.includes(value))
  && (main !== sub || main === anyPosition);
export const champions = JSON.parse(readFileSync(new URL('../assets/champions.json', import.meta.url)));
export const draftOrder = JSON.parse(readFileSync(new URL('./draft-order.json', import.meta.url)));
const championIds = new Set(champions.map(c => c.id));
export const tierPoints = {
  '마스터': 2000, '다이아몬드 I': 2100, '다이아몬드 II': 2100,
  '다이아몬드 III': 2200, '다이아몬드 IV': 2200, '에메랄드 I': 2200,
  '에메랄드 II': 2250, '에메랄드 III': 2250, '에메랄드 IV': 2300,
  '플래티넘 I': 2300, '플래티넘 II': 2300, '플래티넘 III': 2400,
  '플래티넘 IV': 2400, '골드 I': 2400, '골드 II': 2500,
  '골드 III': 2500, '골드 IV': 2500, '실버 I': 2500,
  '실버 II': 2500, '실버 III': 2500, '실버 IV': 2500
};
export function ensure(condition, message, status = 400) {
  if (!condition) throw Object.assign(new Error(message), { status });
}
// LP is only meaningful for Master in the supported tier list.
function masterLp(tier, lp) {
  if (tier !== '마스터' || lp == null) return null;
  ensure(Number.isInteger(lp) && lp >= 0 && lp <= 9999, '마스터 점수는 0~9999 사이의 정수로 입력하세요.');
  return lp;
}
const text = (value, max = 100) => typeof value === 'string' && value.trim().length > 0 && value.trim().length <= max;
const requireAdmin = actor => ensure(actor?.role === 'admin', '운영자 권한이 필요합니다.', 403);
const requireTeam = (actor, teamId) => ensure(actor?.role === 'admin' || (actor?.role === 'captain' && actor.teamId === teamId), '해당 팀장 또는 운영자만 조작할 수 있습니다.', 403);
const getTeam = (s, id) => s.teams.find(t => t.id === id);
const getPlayer = (s, id) => s.players.find(p => p.id === id);
const roster = (s, id) => s.players.filter(p => p.teamId === id);
function resultRosterInfo(row, fallbackPosition = null) {
  const position = row.position === undefined ? fallbackPosition : row.position;
  ensure(position == null || positions.includes(position), '올바른 경기 포지션을 선택하세요.');
  const ids = row.championIds ?? [];
  ensure(Array.isArray(ids) && ids.length <= 5 && new Set(ids).size === ids.length && ids.every(id => championIds.has(id)), '올바른 챔피언을 중복 없이 최대 5명 선택하세요.');
  return { position: position ?? null, championIds: [...ids] };
}

export function createState({ demo = false } = {}) {
  if (!demo) return {
    version: 0, season: 1, demo: false, players: [], teams: [], applications: [],
    auction: { status: 'setup', order: [], index: 0, amount: 0, leaders: [], deadline: null, history: [], passed: [], swapDeadline: null },
    series: null, events: [], results: [], tournamentStarted: false,
    rules: { startingBid: 50, firstSeconds: 20, bidSeconds: 10, swapMinutes: 20 }
  };
  const captains = [
    ['협곡대장#DEMO', '마스터', 'JGL', '블루 나이츠'],
    ['미드의계란#DEMO', '다이아몬드 II', 'MID', '골든 에그'],
    ['대포수호자#DEMO', '에메랄드 II', 'ADC', '레드 가디언즈'],
    ['와드의기사#DEMO', '골드 II', 'SUP', '넥서스 수호대']
  ];
  const players = captains.map((c, i) => ({
    id: 'captain-' + i, nickname: c[0], tier: c[1], position: c[2],
    secondary: 'TOP', availability: '일정 협의', kind: 'captain',
    approved: true, teamId: 'team-' + i, price: 0
  }));
  for (const position of positions) {
    const count = 4 - players.filter(p => p.position === position).length;
    for (let i = 0; i < count; i++) players.push({
      id: position + '-' + i, nickname: ({ TOP: '탑의기사', JGL: '정글탐험가', MID: '미드장인', ADC: '대포미니언', SUP: '와드요정' })[position] + (i + 1) + '#DEMO',
      tier: ['다이아몬드 IV', '에메랄드 II', '플래티넘 I', '골드 II'][i % 4],
      position, secondary: positions[(positions.indexOf(position) + 1) % 5],
      availability: '주말 저녁', kind: 'player', approved: true, teamId: null, price: 0
    });
  }
  const state = {
    version: 0, demo: true, players,
    teams: captains.map((c, i) => ({ id: 'team-' + i, name: c[3], captainId: 'captain-' + i, initialPoints: tierPoints[c[1]], points: tierPoints[c[1]] })),
    auction: { status: 'setup', order: [], index: 0, amount: 0, leaders: [], deadline: null, history: [], passed: [], swapDeadline: null },
    series: null, events: [], results: [], tournamentStarted: false,
    rules: { startingBid: 50, firstSeconds: 20, bidSeconds: 10, swapMinutes: 20 }
  };
  addDemoRecords(state);
  return state;
}

function logAuction(s, type, now, extra = {}) {
  s.auction.history.unshift({ id: randomUUID(), type, at: now, round: s.auction.round || 1, ...extra });
}
export function auctionOrder(s) { return s.auction.roundOrder || s.auction.order; }
function lotPlayers(s, id) {
  const ids = s.auction.pair?.[0] === id ? s.auction.pair : [id];
  return ids.map(playerId => getPlayer(s, playerId));
}
function eligibleLots(s) {
  return s.players.filter(p => p.approved && !p.teamId && p.kind === 'player' && p.id !== s.auction.pair?.[1])
    .map(p => p.id);
}
function validPreview(s, order) {
  const preview = s.auction.preview;
  return preview?.length === order.length && new Set(preview).size === order.length &&
    preview.every(id => order.includes(id));
}
// Keep one team able to take both players, including after a pass.
function canFitPair(s, team, pendingBid) {
  const members = roster(s, team.id);
  if (pendingBid?.teamId === team.id) members.push(pendingBid.player);
  const pair = lotPlayers(s, s.auction.pair[0]);
  return members.length + pair.length <= 5 && team.points - (pendingBid?.teamId === team.id ? pendingBid.amount : 0) >= s.rules.startingBid &&
    pair.every(p => p.position === anyPosition || !members.some(m => m.position === p.position));
}
// Flexible players take their team's open positions before the lane-swap window.
function assignOpenPositions(s) {
  for (const team of s.teams) {
    const members = roster(s, team.id);
    const open = positions.filter(position => !members.some(member => member.position === position));
    for (const member of members) if (member.position === anyPosition && open.length) member.position = open.shift();
  }
}
function nextPlayer(s, now) {
  const a = s.auction;
  delete a.choices;
  a.index += 1; a.amount = 0; a.leaders = [];
  if (a.index >= auctionOrder(s).length) {
    const remaining = a.order.filter(id => !getPlayer(s, id).teamId);
    if (remaining.length) {
      a.round = (a.round || 1) + 1;
      a.roundOrder = remaining;
      a.passed = [...remaining];
      a.index = 0;
      a.deadline = now + s.rules.firstSeconds * 1000;
    } else {
      assignOpenPositions(s);
      a.status = 'finished'; a.deadline = null; a.swapDeadline = now + s.rules.swapMinutes * 60000;
    }
  } else a.deadline = now + s.rules.firstSeconds * 1000;
}
// Older saves tracked one leading team.
function auctionLeaders(auction) {
  return auction.leaders ?? (auction.leader ? [auction.leader] : []);
}
function awardPlayer(s, player, teamId, now) {
  const team = getTeam(s, teamId);
  const amount = s.auction.amount;
  team.points -= amount;
  const lot = lotPlayers(s, player.id);
  for (const member of lot) {
    member.teamId = teamId;
    member.price = member === player ? amount : 0;
  }
  s.auction.passed = s.auction.passed.filter(id => id !== player.id);
  logAuction(s, '낙찰', now, { playerId: player.id, teamId, amount });
  s.auction.status = 'running';
  nextPlayer(s, now);
}
export function tick(s, now = Date.now()) {
  let changed = false;
  // Advance from the actual deadline, so restarting cannot extend an expired auction.
  while (s.auction.status === 'running' && now >= s.auction.deadline) {
    const a = s.auction;
    const order = auctionOrder(s), firstMs = s.rules.firstSeconds * 1000;
    // No bids can arrive while the server is offline. Compact full empty cycles.
    if ((a.round || 1) > 1 && !auctionLeaders(a).length && order.every(id => !getPlayer(s, id).teamId)) {
      const skipped = Math.floor((now - a.deadline + firstMs) / (order.length * firstMs));
      if (skipped > 0) {
        a.round += skipped;
        a.deadline += skipped * order.length * firstMs;
        a.passed = [...order];
        logAuction(s, '재경매 반복', a.deadline - firstMs, { description: `입찰 없는 ${skipped}회차 반복` });
        changed = true;
        if (now < a.deadline) break;
      }
    }
    const ended = a.deadline, player = getPlayer(s, order[a.index]);
    const leaders = auctionLeaders(a);
    if (leaders.length > 1) {
      a.status = 'choosing';
      a.deadline = null;
      changed = true;
      break;
    }
    if (leaders.length === 1) {
      awardPlayer(s, player, leaders[0], ended);
      changed = true;
      continue;
    }
    if (!a.passed.includes(player.id)) a.passed.push(player.id);
    logAuction(s, '유찰', ended, { playerId: player.id });
    nextPlayer(s, ended); changed = true;
  }
  if (changed) s.version++;
  return changed;
}
export function priority(s) {
  if (s.auction.status !== 'finished' || !s.teams.length) return { status: 'pending', teamIds: [] };
  const most = Math.max(...s.teams.map(t => t.points));
  const ids = s.teams.filter(t => t.points === most).map(t => t.id);
  if (ids.length === 1) return { status: 'decided', teamIds: ids };
  const tiers = Object.keys(tierPoints);
  const candidates = ids.map(id => ({ id, rank: tiers.indexOf(getPlayer(s, getTeam(s, id).captainId)?.tier) }));
  if (candidates.some(team => team.rank < 0)) return { status: 'tie', teamIds: ids, reason: 'unknown-captain-tier' };
  const lowest = Math.max(...candidates.map(team => team.rank));
  const winners = candidates.filter(team => team.rank === lowest).map(team => team.id);
  return { status: winners.length === 1 ? 'decided' : 'tie', teamIds: winners, reason: winners.length === 1 ? 'captain-tier' : 'same-captain-tier' };
}
function newGame() {
  return { id: randomUUID(), phase: 'ban', bans: { BLUE: [], RED: [] }, confirmed: { BLUE: false, RED: false }, revealed: false, actions: [], winner: null };
}
export function currentGame(s) { return s.series?.games.at(-1); }
export function currentStep(s) {
  const series = s.series, game = currentGame(s);
  if (!series || !game || game.winner) return null;
  if (series.mode === 'private') {
    if (!game.revealed) return null;
    const picks = draftOrder.filter(x => x.type === 'PICK');
    return picks[game.actions.length] || null;
  }
  return draftOrder[game.actions.length] || null;
}
function usedPicks(series, game, teamId) {
  return game.actions.filter(a => a.type === 'PICK' && series[a.side] === teamId).map(a => a.championId);
}
export function forbidden(s, side) {
  const series = s.series;
  if (!series || series.mode === 'private') return [];
  const ids = series.games.slice(0, -1).flatMap(game => series.mode === 'hard'
    ? game.actions.filter(a => a.type === 'PICK').map(a => a.championId)
    : usedPicks(series, game, series[side]));
  return [...new Set(ids)];
}
export function publicState(s, actor = { role: 'viewer' }, now = Date.now()) {
  const out = structuredClone(s);
  if (s.auction.preview && !validPreview(s, eligibleLots(s))) delete out.auction.preview;
  if (actor.role !== 'admin') {
    delete out.applications;
    out.players = out.players.filter(player => player.approved);
  }
  out.auction.leaders = auctionLeaders(s.auction);
  for (const team of out.teams) {
    team.reservedPoints = out.auction.leaders.includes(team.id) ? out.auction.amount : 0;
    team.availablePoints = team.points - team.reservedPoints;
  }
  const game = out.series?.games.at(-1);
  if (game && out.series.mode === 'private' && !game.revealed) {
    // No unrevealed selection crosses the API boundary, including for the operator.
    for (const side of ['BLUE', 'RED']) {
      if (!(actor.role === 'captain' && actor.teamId === out.series[side])) game.bans[side] = [];
    }
  }
  if (out.series) {
    out.series.forbidden = { BLUE: forbidden(s, 'BLUE'), RED: forbidden(s, 'RED') };
    out.series.step = currentStep(s);
  }
  return { ...out, tierPoints, viewer: actor, serverNow: now, priority: priority(s), swapLocked: s.auction.status === 'finished' && now >= s.auction.swapDeadline };
}

export function applyAction(s, type, p = {}, actor = { role: 'viewer' }, now = Date.now()) {
  tick(s, now);
  if (type === 'register') {
    ensure(s.auction.status === 'setup', '호명 순서 공개 후에는 참가 신청을 받지 않습니다.', 409);
    ensure(text(p.nickname, 50) && /^[^#]+#[^#]+$/.test(p.nickname), '닉네임과 태그를 이름#태그 형식으로 입력하세요.');
    ensure(!s.players.some(x => x.nickname.toLowerCase() === p.nickname.trim().toLowerCase()), '이미 등록된 닉네임입니다.', 409);
    ensure(validPreference(p.position, p.secondary), '서로 다른 주·부 포지션을 선택하세요.');
    ensure(Object.hasOwn(tierPoints, p.tier), '지급 기준이 있는 티어를 선택하세요.');
    ensure(['captain', 'player'].includes(p.kind) && text(p.availability, 120), '지원 구분과 참가 가능 시간을 입력하세요.');
    s.players.push({ id: randomUUID(), nickname: p.nickname.trim(), tier: p.tier, lp: masterLp(p.tier, p.lp), position: p.position, secondary: p.secondary, availability: p.availability.trim(), kind: p.kind, approved: false, teamId: null, price: 0 });
  } else if (type === 'approve-application' || type === 'add-participant') {
    requireAdmin(actor);
    const manual = type === 'add-participant';
    const application = manual ? null : s.applications?.find(item => item.id === p.applicationId && !item.playerId && !item.removedAt);
    if (!manual) ensure(application, '승인 대기 중인 신청을 선택하세요.', 409);
    const name = manual ? p.name : application.name;
    ensure(text(name, 50), '신청자 이름을 확인하세요.');
    if (manual && p.kind === 'captain') {
      ensure(text(p.teamName, 30), '팀 이름을 입력하세요.');
      ensure(!s.teams.some(team => team.name === p.teamName.trim()), '이미 사용 중인 팀 이름입니다.', 409);
    }
    const availability = manual ? p.availability : application.availability.slice(0, 120);
    applyAction(s, 'register', { ...p, availability: availability || '일정 협의' }, actor, now);
    const person = s.players.at(-1);
    person.name = manual ? name.trim() : name;
    applyAction(s, 'approve', { playerId: person.id, teamName: p.teamName }, actor, now);
    if (application) application.playerId = person.id;
  } else if (type === 'delete-participant') {
    requireAdmin(actor);
    ensure(s.auction.status === 'setup', '호명 순서 공개 후에는 참가자를 삭제할 수 없습니다.', 409);
    const person = getPlayer(s, p.playerId);
    ensure(person?.approved, '명단에 있는 참가자를 선택하세요.', 409);
    ensure(!s.results.some(result => result.stats.some(row => row.playerId === person.id)),
      '경기 기록이 있는 참가자는 삭제할 수 없습니다.', 409);
    if (person.teamId) {
      const team = getTeam(s, person.teamId);
      ensure(team?.captainId === person.id && team.id === p.teamId && roster(s, team.id).length === 1,
        '팀에 다른 선수가 있거나 소속이 변경되었습니다. 명단을 확인하세요.', 409);
      ensure(s.series?.BLUE !== team.id && s.series?.RED !== team.id &&
        !s.events.some(event => event.teamA === team.id || event.teamB === team.id),
        '일정이나 밴픽에 연결된 팀은 삭제할 수 없습니다.', 409);
      s.teams = s.teams.filter(t => t.id !== team.id);
    }
    s.players = s.players.filter(player => player.id !== person.id);
    for (const application of s.applications || []) {
      if (application.playerId !== person.id) continue;
      delete application.playerId;
      application.removedAt = now;
    }
  } else if (type === 'update-player-info') {
    requireAdmin(actor);
    const person = getPlayer(s, p.playerId);
    ensure(person && text(p.name, 50), '참가자와 이름을 입력하세요.');
    ensure((p.wins === null && p.losses === null) ||
      [p.wins, p.losses].every(value => Number.isInteger(value) && value >= 0 && value <= 9999), '승패는 0 이상의 정수로 입력하세요.');
    const { nickname = person.nickname, tier = person.tier, position = person.position,
      secondary = person.secondary, availability = person.availability, lp = person.lp } = p;
    ensure(text(nickname, 50) && /^[^#]+#[^#]+$/.test(nickname.trim()), '닉네임과 태그를 이름#태그 형식으로 입력하세요.');
    const nicknameKey = nickname.trim().toLowerCase();
    ensure(!s.players.some(other => other.id !== person.id && other.nickname.toLowerCase() === nicknameKey), '이미 등록된 닉네임입니다.', 409);
    ensure(Object.hasOwn(tierPoints, tier), '지급 기준이 있는 티어를 선택하세요.');
    ensure((position === person.position && secondary === person.secondary) ||
      validPreference(position, secondary), '서로 다른 주·부 포지션을 선택하세요.');
    ensure(text(availability, 120), '참가 가능 시간을 입력하세요.');
    const savedLp = masterLp(tier, lp);
    const captainTeam = s.teams.find(team => team.captainId === person.id);
    const captainTierChanged = Boolean(captainTeam && tier !== person.tier);
    ensure(s.auction.status === 'setup' || (position === person.position && !captainTierChanged),
      '호명 순서 공개 후에는 주 포지션과 팀장 티어를 수정할 수 없습니다.', 409);
    if (captainTierChanged) captainTeam.points = captainTeam.initialPoints = tierPoints[tier];
    delete person.rankedTier;
    delete person.rankedUpdatedAt;
    Object.assign(person, { name: p.name.trim(), nickname: nickname.trim(), tier, lp: savedLp, position, secondary,
      availability: availability.trim(), wins: p.wins, losses: p.losses });
  } else if (type === 'promote-captain') {
    requireAdmin(actor);
    ensure(s.auction.status === 'setup', '호명 순서 공개 후에는 팀장을 변경할 수 없습니다.', 409);
    const player = getPlayer(s, p.playerId);
    ensure(player?.approved && player.kind === 'player' && !player.teamId, '소속팀이 없는 승인된 선수를 선택하세요.', 409);
    ensure(text(p.teamName, 30), '팀 이름을 입력하세요.');
    ensure(!s.teams.some(team => team.name === p.teamName.trim()), '이미 사용 중인 팀 이름입니다.', 409);
    const id = randomUUID(), points = tierPoints[player.tier];
    ensure(points !== undefined, '선수의 경매 기준 티어를 먼저 확인하세요.');
    player.kind = 'captain'; player.teamId = id;
    s.teams.push({ id, name: p.teamName.trim(), captainId: player.id, initialPoints: points, points });
  } else if (type === 'rename-team') {
    requireAdmin(actor);
    const team = getTeam(s, p.teamId);
    ensure(team, '이름을 수정할 팀을 선택하세요.', 404);
    ensure(text(p.teamName, 30), '팀 이름을 입력하세요.');
    ensure(!s.teams.some(other => other.id !== team.id && other.name === p.teamName.trim()), '이미 사용 중인 팀 이름입니다.', 409);
    team.name = p.teamName.trim();
  } else if (type === 'approve') {
    requireAdmin(actor);
    ensure(s.auction.status === 'setup', '호명 순서 공개 후에는 명단을 바꿀 수 없습니다.', 409);
    const player = getPlayer(s, p.playerId);
    ensure(player && !player.approved, '승인 대기 중인 참가자를 선택하세요.');
    if (player.kind === 'captain') {
      ensure(text(p.teamName, 30), '팀 이름을 입력하세요.');
      const id = randomUUID(), points = tierPoints[player.tier];
      player.teamId = id;
      s.teams.push({ id, name: p.teamName.trim(), captainId: player.id, initialPoints: points, points });
    }
    player.approved = true;
  } else if (type === 'publish-order') {
    requireAdmin(actor);
    ensure(s.auction.status === 'setup', '공개된 호명 순서는 다시 추첨할 수 없습니다.', 409);
    ensure(s.teams.length >= 2, '팀장이 2명 이상 필요합니다.');
    const order = eligibleLots(s);
    ensure(order.length > 0, '승인된 경매 대상 선수가 없습니다.');
    const { pair, preview } = s.auction;
    if (pair) {
      ensure(pair.length === 2 && pair[0] !== pair[1] && lotPlayers(s, pair[0]).every(p => p?.approved && !p.teamId && p.kind === 'player'),
        '묶음 경매에 참여할 두 선수를 확인하세요.', 409);
      const [first, second] = lotPlayers(s, pair[0]);
      ensure(first.position === anyPosition || first.position !== second.position,
        '묶음 선수의 주 포지션이 겹칩니다.', 409);
      ensure(s.teams.some(team => canFitPair(s, team)), '묶음 선수를 영입할 수 있는 팀이 없습니다.', 409);
    }
    if (validPreview(s, order)) {
      s.auction.order = [...preview];
    } else {
      for (let i = order.length - 1; i > 0; i--) {
        const j = randomInt(i + 1); [order[i], order[j]] = [order[j], order[i]];
      }
      s.auction.order = order;
    }
    delete s.auction.preview;
    s.auction.round = 1; s.auction.status = 'published';
  } else if (type === 'start-auction') {
    requireAdmin(actor);
    ensure(s.auction.status === 'published', '호명 순서를 먼저 공개하세요.', 409);
    s.auction.status = 'running'; s.auction.deadline = now + s.rules.firstSeconds * 1000;
  } else if (type === 'bid') {
    ensure(actor.role === 'captain', '로그인한 팀장만 입찰할 수 있습니다.', 403);
    const team = getTeam(s, actor.teamId), a = s.auction;
    ensure(a.status === 'running', '진행 중인 경매가 없습니다.', 409);
    ensure(p.playerId === auctionOrder(s)[a.index] && (p.round == null || p.round === (a.round || 1)), '호명 선수나 경매 회차가 바뀌었습니다. 새 선수와 금액을 확인한 뒤 다시 입찰하세요.', 409);
    ensure(Number.isInteger(p.amount) && p.amount >= s.rules.startingBid && p.amount % 50 === 0, '입찰 금액은 50P 이상, 50P 단위여야 합니다.');
    const leaders = auctionLeaders(a);
    ensure(p.amount >= a.amount, '현재 최고 입찰가 이상을 입력하세요.', 409);
    ensure(p.amount > a.amount || !leaders.includes(team.id), '이미 이 금액으로 최고가에 입찰했습니다.', 409);
    ensure(p.amount <= team.points, '보유 포인트를 초과했습니다.');
    const members = roster(s, team.id), player = getPlayer(s, auctionOrder(s)[a.index]);
    const lot = lotPlayers(s, player.id);
    ensure(members.length + lot.length <= 5, '팀 정원이 부족합니다.');
    ensure(lot.every(person => person.position === anyPosition || !members.some(x => x.position === person.position)),
      '이미 확보한 포지션의 선수는 영입할 수 없습니다.');
    if (a.pair && lot.length === 1 && !getPlayer(s, a.pair[0]).teamId) {
      const pendingBid = { teamId: team.id, player, amount: p.amount };
      ensure(s.teams.some(t => canFitPair(s, t, pendingBid)), '묶음 경매에 필요한 자리와 최소 입찰 포인트를 남겨주세요.', 409);
    }
    a.leaders = p.amount === a.amount ? [...leaders, team.id] : [team.id];
    a.amount = p.amount;
    a.deadline = now + s.rules.bidSeconds * 1000;
    logAuction(s, '입찰', now, { playerId: player.id, teamId: team.id, amount: p.amount });
  } else if (type === 'choose-auction-team') {
    const a = s.auction;
    const playerId = auctionOrder(s)[a.index];
    ensure(a.status === 'choosing' && p.playerId === playerId, '현재 팀 선택을 기다리는 선수가 아닙니다.', 409);
    const lot = lotPlayers(s, playerId);
    ensure(actor.role === 'player' && lot.some(person => person.id === actor.playerId), '호명된 선수만 팀을 선택할 수 있습니다.', 403);
    ensure(auctionLeaders(a).includes(p.teamId), '최고가로 입찰한 팀 중에서 선택하세요.');
    if (lot.length > 1) {
      a.choices ??= {};
      a.choices[actor.playerId] = p.teamId;
      if (!lot.every(person => a.choices[person.id] === p.teamId)) {
        s.version++;
        return;
      }
    }
    awardPlayer(s, getPlayer(s, playerId), p.teamId, now);
  } else if (type === 'swap') {
    requireTeam(actor, p.teamId);
    ensure(s.auction.status === 'finished' && now < s.auction.swapDeadline && !s.tournamentStarted, '라인 스왑 가능 시간이 끝났습니다.', 409);
    const a = getPlayer(s, p.firstId), b = getPlayer(s, p.secondId);
    ensure(a && b && a.id !== b.id && a.teamId === p.teamId && b.teamId === p.teamId, '같은 팀의 서로 다른 선수 2명을 선택하세요.');
    [a.position, b.position] = [b.position, a.position];
  } else if (type === 'start-tournament') {
    requireAdmin(actor);
    ensure(s.auction.status === 'finished' && now >= s.auction.swapDeadline, '경매와 20분 라인 스왑 시간이 모두 끝나야 합니다.', 409);
    ensure(s.teams.every(t => roster(s, t.id).length === 5), '모든 팀의 5인 명단이 완성되어야 합니다.');
    s.tournamentStarted = true;
  } else if (type === 'create-series') {
    requireAdmin(actor);
    ensure(!s.series || s.series.completed, '진행 중인 시리즈를 먼저 끝내세요.', 409);
    ensure(getTeam(s, p.BLUE) && getTeam(s, p.RED) && p.BLUE !== p.RED, '서로 다른 두 팀을 선택하세요.');
    ensure(['hard', 'soft', 'private'].includes(p.mode) && [3, 5].includes(Number(p.bestOf)), '밴픽 규칙과 시리즈 방식을 선택하세요.');
    s.series = { id: randomUUID(), mode: p.mode, bestOf: Number(p.bestOf), BLUE: p.BLUE, RED: p.RED, wins: { BLUE: 0, RED: 0 }, games: [newGame()], completed: false };
  } else if (type === 'private-bans') {
    const series = s.series, game = currentGame(s);
    ensure(series?.mode === 'private' && game && !game.revealed, '비공개 밴 단계가 아닙니다.', 409);
    ensure(p.gameId === game.id, '세트가 변경되거나 리밴픽되었습니다. 다시 선택하세요.', 409);
    ensure(['BLUE', 'RED'].includes(p.side), '진영을 선택하세요.');
    requireTeam(actor, series[p.side]);
    ensure(!game.confirmed[p.side], '이미 확정한 밴은 운영자 리밴픽 없이 수정할 수 없습니다.', 409);
    ensure(Array.isArray(p.champions) && p.champions.length === 5 && new Set(p.champions).size === 5 && p.champions.every(id => championIds.has(id)), '서로 다른 챔피언 5개를 선택하세요.');
    game.bans[p.side] = [...p.champions]; game.confirmed[p.side] = true;
    if (game.confirmed.BLUE && game.confirmed.RED) { game.revealed = true; game.phase = 'pick'; }
  } else if (type === 'draft-choice') {
    const series = s.series, game = currentGame(s), step = currentStep(s);
    ensure(step && !series.completed, '진행 가능한 밴픽 단계가 없습니다.', 409);
    ensure(p.gameId === game.id && p.step === game.actions.length, '밴픽 차례가 바뀌었습니다. 현재 단계를 확인하세요.', 409);
    requireTeam(actor, series[step.side]);
    ensure(championIds.has(p.championId), '챔피언을 선택하세요.');
    const used = [...game.bans.BLUE, ...game.bans.RED, ...game.actions.map(a => a.championId)];
    ensure(!used.includes(p.championId), '이미 밴 또는 픽한 챔피언입니다.', 409);
    ensure(!forbidden(s, step.side).includes(p.championId), '이전 세트 픽으로 피어리스 제한을 받는 챔피언입니다.', 409);
    game.actions.push({ ...step, championId: p.championId });
    if (!currentStep(s)) game.phase = 'complete';
  } else if (type === 'redraft') {
    requireAdmin(actor); // The HTTP route additionally re-verifies the operator PIN per action.
    const game = currentGame(s);
    ensure(game && !game.winner, '결과가 확정되지 않은 현재 세트만 리밴픽할 수 있습니다.', 409);
    s.series.games[s.series.games.length - 1] = newGame();
  } else if (type === 'series-winner') {
    requireAdmin(actor);
    const series = s.series, game = currentGame(s);
    ensure(game?.phase === 'complete' && !game.winner && ['BLUE', 'RED'].includes(p.side), '밴픽을 완료한 세트의 승리 팀을 선택하세요.', 409);
    game.winner = p.side; series.wins[p.side]++;
    series.completed = series.wins[p.side] >= Math.ceil(series.bestOf / 2);
    if (!series.completed) series.games.push(newGame());
  } else if (type === 'save-event') {
    requireAdmin(actor);
    ensure(text(p.title, 80) && ['대회', '스크림'].includes(p.kind), '일정 제목과 종류를 입력하세요.');
    ensure(typeof p.start === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?\+09:00$/.test(p.start) && Number.isFinite(Date.parse(p.start)), '한국 시간의 올바른 일정을 입력하세요.');
    ensure(getTeam(s, p.teamA) && getTeam(s, p.teamB) && p.teamA !== p.teamB, '서로 다른 두 팀을 선택하세요.');
    ensure([3, 5].includes(Number(p.bestOf)), '시리즈 방식을 선택하세요.');
    s.events.push({ id: randomUUID(), title: p.title.trim(), kind: p.kind, start: p.start, teamA: p.teamA, teamB: p.teamB, bestOf: Number(p.bestOf) });
  } else if (type === 'save-result') {
    requireAdmin(actor);
    const event = s.events.find(x => x.id === p.eventId);
    ensure(event, '등록된 일정을 선택하세요.');
    ensure(!s.results.some(x => x.eventId === event.id), '이미 결과가 등록된 경기입니다.', 409);
    const target = Math.ceil(event.bestOf / 2), scores = [p.scoreA, p.scoreB];
    ensure(scores.every(n => Number.isInteger(n) && n >= 0 && n <= target) && scores.filter(n => n === target).length === 1, '선승제에 맞는 최종 스코어를 입력하세요.');
    const members = s.players.filter(x => [event.teamA, event.teamB].includes(x.teamId));
    ensure(Array.isArray(p.stats) && p.stats.length === members.length && new Set(p.stats.map(x => x.playerId)).size === members.length, '경기 팀의 모든 선수 기록을 한 번씩 입력하세요.');
    ensure(p.stats.every(x => members.some(m => m.id === x.playerId) && ['damage', 'gold'].every(k => Number.isSafeInteger(x[k]) && x[k] >= 0 && x[k] <= 100000000)), '딜량과 골드는 0 이상의 정수로 입력하세요.');
    ensure(p.durationSeconds == null || (Number.isSafeInteger(p.durationSeconds) && p.durationSeconds > 0 && p.durationSeconds <= 86400), '경기 시간은 24시간 이내의 분:초 형식으로 입력하세요.');
    const extraFields = ['kills', 'deaths', 'assists', 'cs'];
    ensure(p.stats.every(row => extraFields.every(field => row[field] == null || (Number.isSafeInteger(row[field]) && row[field] >= 0 && row[field] <= 1000000))), '킬·데스·어시스트·CS는 0 이상의 정수로 입력하세요.');
    const analyzedGames = p.gameCount ?? p.imageCount;
    ensure(analyzedGames == null || analyzedGames === p.scoreA + p.scoreB, '시리즈의 모든 세트 이미지를 올리거나 최종 스코어를 확인하세요.');
    s.results.unshift({ id: randomUUID(), eventId: event.id, scoreA: p.scoreA, scoreB: p.scoreB, durationSeconds: p.durationSeconds ?? null, stats: p.stats.map(x => ({ playerId: x.playerId, damage: x.damage, gold: x.gold,
      ...resultRosterInfo(x, positions.find(position => position === getPlayer(s, x.playerId).position)),
      ...Object.fromEntries(extraFields.map(field => [field, x[field] ?? null])), snapshot: structuredClone(getPlayer(s, x.playerId)) })), at: now });
  } else if (type === 'update-result-roster') {
    requireAdmin(actor);
    const result = s.results.find(result => result.id === p.resultId);
    ensure(result, '수정할 경기 결과를 선택하세요.', 404);
    ensure(Array.isArray(p.stats) && p.stats.length === result.stats.length && new Set(p.stats.map(row => row.playerId)).size === result.stats.length
      && p.stats.every(row => result.stats.some(saved => saved.playerId === row.playerId)), '경기 선수의 챔피언과 포지션을 한 번씩 입력하세요.');
    const updates = p.stats.map(row => ({ playerId: row.playerId, ...resultRosterInfo(row) }));
    for (const update of updates) Object.assign(result.stats.find(row => row.playerId === update.playerId), update);
  } else throw Object.assign(new Error('지원하지 않는 동작입니다.'), { status: 404 });
  s.version++;
  return s;
}
