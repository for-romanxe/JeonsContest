const $ = selector => document.querySelector(selector);
const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
const pos = { TOP: '탑', JGL: '정글', MID: '미드', ADC: '원딜', SUP: '서포터' };
const routes = [['home', 'Home', '대회 홈'], ['participants', 'Participants', '참가자'], ['teams', 'Teams', '팀 정보'], ['draft', 'Draft', '모의 밴픽'], ['schedule', 'Schedule', '일정 달력'], ['results', 'Results', '경기 결과']];
const page = document.body.dataset.page;
const ui = { search: '', position: '', championSearch: '', championPosition: 'all', selected: null, privateBans: { BLUE: [], RED: [] }, adminSide: 'BLUE', month: new Date().getMonth(), year: new Date().getFullYear(), bid: null };
let state, champions = [], offset = 0, refreshing = false;
const team = id => state.teams.find(t => t.id === id);
const player = id => state.players.find(p => p.id === id);
const members = id => state.players.filter(p => p.teamId === id);
const champ = id => champions.find(c => c.id === id);
const teamName = id => team(id)?.name || '미배정';
const isAdmin = () => state.viewer.role === 'admin';
const canTeam = id => isAdmin() || (state.viewer.role === 'captain' && state.viewer.teamId === id);
const now = () => Date.now() + offset;
const game = () => state.series?.games.at(-1);
const labelMode = mode => ({ hard: '하드 피어리스', soft: '소프트 피어리스', private: '비공개 동시 밴' })[mode];
const options = (items, value) => items.map(([id, name]) => `<option value="${esc(id)}" ${id === value ? 'selected' : ''}>${esc(name)}</option>`).join('');
const teamOptions = value => options(state.teams.map(t => [t.id, t.name]), value);
const positionOptions = value => options(Object.entries(pos), value);
const tierOptions = value => options(Object.keys(state.tierPoints).map(t => [t, t]), value);
const btn = (text, action, disabled = false, primary = false, extra = '') => `<button type="button" class="btn ${primary ? 'primary' : ''}" data-action="${action}" ${disabled ? 'disabled' : ''} ${extra}>${text}</button>`;
const field = (label, id, control) => `<label class="field" for="${id}"><span>${label}</span>${control}</label>`;
const select = (id, values, attrs = '') => `<select id="${id}" name="${id}" ${attrs}>${values}</select>`;
const input = (id, type = 'text', attrs = '') => `<input id="${id}" name="${id}" type="${type}" ${attrs}>`;
const heading = (title, subtitle, actions = '') => `<section class="page-top"><div><h1>${title}</h1><p class="muted">${subtitle}</p></div><div class="actions">${actions}</div></section>`;
const panel = (title, content, cls = '') => `<section class="panel ${cls}"><h2>${title}</h2>${content}</section>`;
function toast(message) {
  $('#toast').textContent = message; $('#toast').hidden = false;
  clearTimeout(toast.timer); toast.timer = setTimeout(() => { $('#toast').hidden = true; }, 5000);
}
async function request(url, data) {
  const response = await fetch(url, data === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
  const value = await response.json();
  if (!response.ok) throw new Error(value.error || '요청에 실패했습니다.');
  return value;
}
async function act(type, payload = {}) {
  const next = await request('/api/action', { type, payload });
  state = { ...next, tierPoints: state.tierPoints, formSyncReady: state.formSyncReady, rankedSyncReady: state.rankedSyncReady, organizer: state.organizer }; offset = next.serverNow - Date.now(); render();
}
function identity() {
  if (state.viewer.role === 'player') return player(state.viewer.playerId)?.nickname || '선수';
  return isAdmin() ? '운영자' : state.viewer.role === 'captain' ? teamName(state.viewer.teamId) + ' 팀장' : '관전자';
}
function header() {
  const visibleRoutes = state.viewer.role === 'viewer' ? routes : [...routes.slice(0, 2), ['auction', 'Auction', '선수 경매'], ...routes.slice(2)];
  const instagram = state.organizer?.instagram;
  const handle = instagram?.match(/^https:\/\/(?:www\.)?instagram\.com\/([A-Za-z0-9._]+)\/?$/)?.[1];
  const phone = state.organizer?.phone;
  const contact = `<span class="header-contact">대회 관련 문의: ${handle ? `<a href="${esc(instagram)}" target="_blank" rel="noopener">${esc(handle)}</a>` : '인스타 미등록'}${phone ? `, ${esc(phone)}` : ''}</span>`;
  const markup = `<div class="topbar"><a class="wordmark" href="/home/Home.html"><img src="/public/images/jeonnatdae-season1.png" alt="전낳대 시즌 1 로고"><span>전낳대 <small>SEASON 1</small></span></a><nav class="nav-links" aria-label="주요 메뉴">${visibleRoutes.map(([dir, file, label]) => `<a href="/${dir}/${file}.html" ${dir === page ? 'aria-current="page"' : ''}>${label}</a>`).join('')}</nav>${contact}<div class="session"><span>${esc(identity())}</span>${btn(state.viewer.role === 'viewer' ? '대회 로그인' : '로그아웃', state.viewer.role === 'viewer' ? 'open-login' : 'logout')}</div></div>`;
  document.querySelectorAll('[data-auction-link]').forEach(link => { link.hidden = state.viewer.role === 'viewer'; });
  $('header').className = 'site-header'; $('header').innerHTML = markup;
}
function tierEmblem(tier) {
  const tierName = Object.entries({'마스터':'master','다이아몬드':'diamond','에메랄드':'emerald','플래티넘':'platinum','골드':'gold','실버':'silver'}).find(([name]) => tier?.startsWith(name))?.[1];
  return tierName ? `<img class="tier-emblem" src="/public/images/tiers/${tierName}.png" alt="${esc(tier)}" title="${esc(tier)}">` : '';
}
function seasonRecord(person) {
  return Number.isInteger(person.wins) && Number.isInteger(person.losses) ? `${person.wins}승 ${person.losses}패` : '미등록';
}
function playerLabel(person) {
  if (!person) return '빈 슬롯';
  const honors = (person.honors || []).filter(honor =>
    Number.isInteger(honor.season) && honor.season >= 0
    && ['winner', 'runner-up'].includes(honor.placement));
  const previousWinner = honors.some(honor => honor.season === (state.season ?? 1) - 1 && honor.placement === 'winner');
  return `<span class="player-label"><span>${esc((person.name ? person.name + '/' : '') + person.nickname)}${previousWinner ? ' <span class="champion-star" aria-label="전 시즌 우승자">★</span>' : ''}</span>
    ${honors.map(honor => `<small class="season-honor">${honor.season}시즌 ${honor.placement === 'winner' ? '우승' : '준우승'}</small>`).join('')}</span>`;
}
function teamCards() {
  const showPoints = state.viewer.role !== 'viewer';
  return `<div class="team-grid">${state.teams.map(t => panel(esc(t.name), `${showPoints ? `<div class="row between"><span class="muted">초기 ${t.initialPoints.toLocaleString()}P</span><strong class="gold number">잔여 ${t.points.toLocaleString()}P</strong></div>` : ''}${showPoints && page === 'auction' ? `<p class="muted">입찰 중 ${t.reservedPoints.toLocaleString()}P · 사용 가능 ${t.availablePoints.toLocaleString()}P</p>` : ''}<p class="muted">${members(t.id).length}/5명 · 팀장 ${esc(player(t.captainId)?.tier)}</p><ul class="roster">${Object.keys(pos).map(position => {
    const p = members(t.id).find(m => m.position === position);
    return `<li><span class="pos">${position}</span><span>${playerLabel(p)}</span><span class="muted">${p ? p.kind === 'captain' ? '팀장' : showPoints ? p.price + 'P' : '선수' : '—'}</span></li>`;
  }).join('')}</ul>`)).join('')}</div>`;
}
function priorityText() {
  const p = state.priority;
  if (state.viewer.role === 'viewer') return '진영 선택 우선권은 경매 종료 후 확인할 수 있습니다.';
  if (p.status === 'pending') return '경매 종료 후 잔여 포인트가 가장 많은 팀에 예선·본선 진영 선택 우선권이 부여됩니다.';
  if (p.status === 'tie') return '잔여 포인트 공동 1위: ' + p.teamIds.map(teamName).join(', ') + ' — 동률 규칙이 미정이므로 우선권을 자동 배정하지 않습니다.';
  return teamName(p.teamIds[0]) + ' — 잔여 포인트 1위 · 예선·본선 진영 선택 우선권';
}
function renderHome() {
  $('#home-status').innerHTML = `<div class="notice"><strong>${state.demo ? "체험용 예시 · " : ""}일정 미정 · 모집 인원 미정</strong><br>팀장 티어에 따라 2,000~2,500P 지급 · 50P 단위 입찰 · 20초 최초 대기 / 추가 입찰 10초 · 경매 종료 후 20분 라인 스왑</div><div class="actions" style="margin:18px 0">${btn('운영 규칙 보기', 'open-rules')}${isAdmin() ? btn('팀장 PIN 관리', 'open-pins') : ''}<a class="btn" href="/teams/Teams.html">팀 명단 확인</a><a class="btn" href="/schedule/Schedule.html">일정 달력</a><a class="btn" href="/results/Results.html">경기 결과</a></div>${teamCards()}`;
}
function formApplications() {
  const pending = (state.applications || []).filter(application => !application.playerId && !application.removedAt);
  const items = pending.map(application => `<div class="application row between">
    <div><strong>${esc(application.name)}</strong> / ${esc(application.nickname)}
      <p class="muted">${esc(application.timestamp)} · ${esc(application.position)} · 팀장 지원 ${esc(application.captain || '미기재')}</p>
    </div>${btn('검토 후 수락', 'review-application', state.auction.status !== 'setup', false, `data-id="${application.id}"`)}
  </div>`).join('');
  return panel('구글폼 신청자 · 승인 대기', `
    <div class="actions">${btn('응답 새로 가져오기', 'sync-applications', !state.formSyncReady)}</div>
    ${state.formSyncReady ? '' : '<p class="muted">구글폼 응답 시트 연결 대기 중</p>'}
    ${items || '<p class="muted">승인 대기 중인 신청이 없습니다.</p>'}`);
}

function renderParticipants() {
  const participants = state.players;
  const list = participants.filter(p => p.approved && ((p.name || '').toLowerCase().includes(ui.search.toLowerCase()) || p.nickname.toLowerCase().includes(ui.search.toLowerCase()) ) && (!ui.position || p.position === ui.position));
  $('#app').innerHTML = heading('참가자 정보', '운영진이 참가를 확정한 명단입니다.') +
    (isAdmin() ? formApplications() : '') +
    `<section class="panel stack"><div class="row">${field('닉네임 검색', 'player-search', input('player-search', 'search', `value="${esc(ui.search)}" placeholder="닉네임#태그"`))}${field('포지션', 'position-filter', select('position-filter', '<option value="">전체</option>' + positionOptions(ui.position)))}<span class="muted">표시 ${list.length}명</span></div><div class="table-wrap"><table><thead><tr><th>닉네임 · 티어 · 시즌 전적</th><th>주 / 부 포지션</th><th>지원 구분</th><th>팀 / 승인 상태</th><th>참가 가능 시간</th>${isAdmin() ? '<th>관리</th>' : ''}</tr></thead><tbody>${list.map(p => `<tr><td><div class="participant-rank">${playerLabel(p)}${tierEmblem(p.rankedTier || p.tier)}<span class="participant-tier">${esc(p.rankedTier || p.tier)}</span><span class="muted" title="이번 시즌 전적">${seasonRecord(p)}</span></div></td><td>${pos[p.position]} / ${pos[p.secondary]}</td><td>${p.kind === 'captain' ? '팀장' : '선수'}</td><td>${!p.approved ? '<span class="gold">승인 대기</span>' : esc(teamName(p.teamId))}</td><td>${esc(p.availability)}</td>${isAdmin() ? `<td>${btn('수정', 'edit-participant', false, false, `data-id="${esc(p.id)}"`)}${btn('전적 갱신', 'sync-ranked', !state.rankedSyncReady, false, `data-id="${esc(p.id)}"`)}</td>` : ''}</tr>`).join('')}</tbody></table></div></section>` +
    (isAdmin() ? panel('참가 승인', participants.filter(p => !p.approved).map(p => `<div class="application row between"><span>${esc(p.nickname)} · ${p.kind === 'captain' ? '팀장 지원 · ' + state.tierPoints[p.tier] + 'P' : '선수 지원'}</span>${btn('승인', 'approve', false, false, `data-id="${p.id}"`)}</div>`).join('') || '<p class="muted">승인 대기 중인 참가자가 없습니다.</p>') : '') +
    panel('팀장 티어별 지급 포인트', `<div class="table-wrap"><table><thead><tr><th>티어</th><th>초기 포인트</th></tr></thead><tbody>${[['마스터',2000],['다이아 I~II',2100],['다이아 III~에메랄드 I',2200],['에메랄드 II~III',2250],['에메랄드 IV~플래티넘 II',2300],['플래티넘 III~골드 I',2400],['골드 II~실버 IV',2500]].map(([tier, points]) => `<tr><td>${esc(tier)}</td><td class="number gold">${points.toLocaleString()}P</td></tr>`).join('')}</tbody></table></div>`);
}
function auctionStatus() { return ({ setup: '명단 준비', published: '호명 순서 공개', running: '경매 진행 중', choosing: '선수의 팀 선택 대기', finished: '경매 종료' })[state.auction.status]; }
function renderAuction() {
  if (state.viewer.role === 'viewer') { $('#app').innerHTML = heading('선수 경매', '경매를 보려면 대회 계정으로 로그인하세요.', btn('대회 로그인', 'open-login')); return; }
  const a = state.auction, nominee = player(a.order[a.index]), mine = team(state.viewer.teamId);
  const choosing = a.status === 'choosing';
  const nomineeVisible = a.status === 'running' || choosing;
  const canChoose = state.viewer.role === 'player' && state.viewer.playerId === nominee?.id;
  const minimumBid = Math.max(50, a.amount + (a.leaders.includes(mine?.id) ? 50 : 0));
  const choicePanel = choosing ? panel('최고가 동률 · 선수의 팀 선택', `
    <p>${esc(nominee.nickname)} 선수가 ${a.amount.toLocaleString()}P를 제시한 팀 중 한 곳을 선택합니다.</p>
    <div class="actions">${a.leaders.map(id => btn(esc(teamName(id)) + (canChoose ? ' 선택' : ''), 'choose-auction-team', !canChoose, true,
      `data-team="${esc(id)}" data-player="${esc(nominee.id)}"`)).join('')}</div>
    <p class="muted">${canChoose ? '팀을 선택하면 낙찰이 확정됩니다.' : '호명된 선수가 본인 PIN으로 로그인해 선택하면 경매가 이어집니다.'}</p>`) : '';
  const reason = a.status !== 'running' ? '경매가 시작되면 입찰할 수 있습니다.' : !mine ? '팀장으로 로그인하면 입찰할 수 있습니다.' : mine.points < minimumBid ? '사용 가능한 포인트가 부족합니다.' : members(mine.id).some(p => p.position === nominee?.position) ? '이미 확보한 포지션입니다. 이 선수에게 입찰할 수 없습니다.' : members(mine.id).length >= 5 ? '5인 팀 구성이 완료되었습니다.' : '';
  $('#app').innerHTML = heading('선수 경매', '사전 공지된 순서대로 진행합니다. 입찰 금액과 낙찰은 번복할 수 없습니다.', `<span class="badge">${auctionStatus()}</span>`) +
    `<div class="notice">팀장 티어별 포인트 · 50P 단위 · 최초 20초 / 입찰마다 10초 재설정 · 같은 포지션 영입 금지 · 낙찰 취소 불가</div>` + choicePanel +
    `<section class="desk">${panel('현재 호명 선수', `<div class="row">${nomineeVisible ? tierEmblem(nominee.tier) : ''}<div class="player-name">${nomineeVisible ? playerLabel(nominee) : a.status === 'finished' ? '모든 선수 호명 완료' : '경매 시작 대기'}</div></div><p class="gold">${nomineeVisible ? esc(nominee?.tier) + ' · ' + pos[nominee?.position] : '호명 순서는 공개 후 변경할 수 없습니다.'}</p>${nomineeVisible ? `<p class="muted">이번 시즌 전적 <strong class="gold">${seasonRecord(nominee)}</strong></p>` : ''}<div class="row between"><span class="muted">남은 시간</span><strong class="timer" data-countdown="${a.deadline || ''}">—</strong></div><div class="progress"><span id="auction-progress"></span></div><p class="muted">최고가가 한 팀이면 자동 낙찰, 동률이면 선수가 팀을 선택합니다.</p>`)}
    ${panel('입찰 데스크', `<div class="row between"><span class="muted">최고 입찰</span><span class="gold">${a.leaders.length ? a.leaders.map(id => esc(teamName(id))).join(' / ') : '입찰 없음'}</span></div><div class="big-number number">${a.amount.toLocaleString()}P</div><p class="muted">${mine ? esc(mine.name) + ' · 잔여 ' + mine.points + 'P' : '입찰 권한: 해당 팀장'}</p><form id="bid-form" class="stack">${field('입찰 금액 (50P 단위)', 'bid-amount', input('bid-amount', 'number', `min="${minimumBid}" max="${mine?.points ?? 0}" step="50" value="${ui.bid ?? a.amount + 50}" required ${reason ? 'disabled' : ''}`))}<div class="actions">${a.amount && !a.leaders.includes(mine?.id) ? btn('최고가와 같은 금액', 'bid-increment', !!reason, false, 'data-value="0"') : ''}${[50, 100, 200].map(n => btn('+' + n + 'P', 'bid-increment', !!reason, false, `data-value="${n}"`)).join('')}</div><button class="btn primary" ${reason ? 'disabled' : ''}>입찰하기</button><p class="muted">${esc(reason || '입력 실수도 번복할 수 없습니다. 금액을 확인한 뒤 제출하세요.')}</p></form>`)}
    ${panel('진행 안내', `<p class="muted">운영자가 명단을 승인한 뒤 무작위 호명 순서를 공개하고 경매를 시작합니다.</p><div class="stack">${btn('랜덤 순서 추첨·공개', 'publish-order', !isAdmin() || a.status !== 'setup')}${btn('경매 시작', 'start-auction', !isAdmin() || a.status !== 'published', true)}${isAdmin() ? btn('선수 PIN 관리', 'open-player-pin') : ''}<a href="/teams/Teams.html" class="btn">팀 명단·라인 스왑</a></div><p class="muted">유찰 선수는 아래에 남습니다. 재경매 규칙은 미정입니다.</p>`)}</section>` +
    panel('사전 공개 호명 순서', a.order.length ? `<ol class="order-list">${a.order.map((id, i) => `<li class="${i === a.index && nomineeVisible ? 'current' : i < a.index ? 'past' : ''}">${playerLabel(player(id))} · ${pos[player(id)?.position]}</li>`).join('')}</ol>` : '<p class="muted">운영자가 순서를 공개하면 모든 참가자가 여기서 확인할 수 있습니다.</p>') +
    `<section><h2 style="margin-bottom:16px">팀별 예산과 명단</h2>${teamCards()}</section>` +
    panel('진영 선택 우선권', `<p class="gold">${esc(priorityText())}</p>`) +
    (a.passed.length ? panel('유찰 선수', `<p class="muted">${a.passed.map(id => playerLabel(player(id))).join(' / ')}</p><p class="muted">재경매 방식이 확정되기 전에는 임의로 팀에 배정하지 않습니다.</p>`) : '') +
    panel('입찰·낙찰 기록', a.history.length ? `<div class="table-wrap"><table><thead><tr><th>구분</th><th>선수</th><th>팀</th><th>금액</th><th>접수 시각</th></tr></thead><tbody>${a.history.slice(0, 40).map(h => `<tr><td class="gold">${h.type}</td><td>${playerLabel(player(h.playerId))}</td><td>${h.teamId ? esc(teamName(h.teamId)) : '—'}</td><td>${h.amount || 0}P</td><td>${new Date(h.at).toLocaleTimeString('ko-KR', { timeZone: 'Asia/Seoul' })}</td></tr>`).join('')}</tbody></table></div>` : '<p class="muted">아직 입찰 기록이 없습니다.</p>');
}
function renderTeams() {
  const a = state.auction;
  const swappable = a.status === 'finished' && !state.swapLocked && !state.tournamentStarted;
  $('#app').innerHTML = heading('팀 정보', state.tournamentStarted ? '대회 진행 중 · 포지션 최종 확정' : a.status === 'finished' ? state.swapLocked ? '포지션 최종 확정 · 대회 종료까지 변경 불가' : '경매 종료 · 20분 동안 팀 내 포지션 교환 가능' : '경매에서 영입한 선수들이 팀 명단에 반영됩니다.', `<span class="badge">${state.tournamentStarted ? '대회 진행 중' : '팀 구성 단계'}</span>`) +
    `<div class="notice">${a.status === 'finished' ? `라인 스왑 ${state.swapLocked ? '종료' : '남은 시간 <strong data-countdown="' + a.swapDeadline + '"></strong>'}` : '라인 스왑은 전체 경매 종료 직후부터 20분간 열립니다.'}<br>${esc(priorityText())}</div>` + teamCards() +
    (swappable ? `<section class="two-col">${state.teams.filter(t => canTeam(t.id)).map(t => panel(esc(t.name) + ' 라인 스왑', `<form class="swap-form stack" data-team="${t.id}">${field('선수 1', 'first-' + t.id, select('first-' + t.id, options(members(t.id).map(p => [p.id, p.nickname + ' / ' + pos[p.position]]))))}${field('선수 2', 'second-' + t.id, select('second-' + t.id, options(members(t.id).map(p => [p.id, p.nickname + ' / ' + pos[p.position]]), members(t.id)[1]?.id)))}<button class="btn primary">두 선수 포지션 교환</button></form>`)).join('')}</section>` : '') +
    (isAdmin() ? panel('대회 진행', `<p class="muted">모든 팀이 5명을 확보하고 20분 스왑 시간이 끝나면 대회를 시작할 수 있습니다.</p>${btn('대회 시작 · 라인 고정', 'start-tournament', state.tournamentStarted || !state.swapLocked || state.teams.some(t => members(t.id).length !== 5), true)}`) : '');
}
function sideBoard(side) {
  const s = state.series, g = game(), mine = state.viewer.role === 'captain' && state.viewer.teamId === s[side];
  const bans = s.mode === 'private' ? g.bans[side] : g.actions.filter(a => a.type === 'BAN' && a.side === side).map(a => a.championId);
  const picks = g.actions.filter(a => a.type === 'PICK' && a.side === side).map(a => a.championId);
  const hidden = s.mode === 'private' && !g.revealed && !mine;
  return panel(esc(teamName(s[side])), `<p class="${side === 'BLUE' ? 'blue' : 'red'}">${side === 'BLUE' ? '블루' : '레드'} 진영 · ${s.wins[side]}승</p><p class="muted">밴 ${g.confirmed[side] ? '확정' : s.mode === 'private' ? '선택 중' : ''}</p><div class="bans">${Array.from({ length: 5 }, (_, i) => `<div class="ban" title="${hidden ? '양 팀 확정 전 비공개' : esc(champ(bans[i])?.name || '빈 슬롯')}">${hidden ? '비공개' : bans[i] ? `<img src="${esc(champ(bans[i])?.image)}" alt="${esc(champ(bans[i])?.name)}">` : i + 1}</div>`).join('')}</div><p class="muted">픽</p>${Array.from({ length: 5 }, (_, i) => `<div class="pick-slot">${picks[i] ? `<img src="${esc(champ(picks[i])?.image)}" alt=""><span>${esc(champ(picks[i])?.name)}</span>` : '<span class="muted">' + (i + 1) + '픽 대기</span>'}</div>`).join('')}`, side === 'BLUE' ? 'side-blue' : 'side-red');
}
function renderDraft() {
  const s = state.series, g = game();
  let html = heading('모의 밴픽', '팀장과 운영자만 조작할 수 있습니다. 게임 클라이언트와 연결되지 않는 대회 연습 화면입니다.', isAdmin() ? btn('리밴픽 · 운영자 PIN 확인', 'open-redraft', !g || !!g.winner) : '');
  if (!s || s.completed) {
    if (s?.completed) html += panel('시리즈 종료', `<p class="gold">${esc(teamName(s.BLUE))} ${s.wins.BLUE} : ${s.wins.RED} ${esc(teamName(s.RED))}</p>`);
    html += isAdmin() ? panel('시리즈 만들기', `<form id="series-form" class="form-grid">${field('블루 팀', 'series-blue', select('series-blue', teamOptions(state.teams[0]?.id)))}${field('레드 팀', 'series-red', select('series-red', teamOptions(state.teams[1]?.id)))}${field('밴픽 규칙', 'series-mode', select('series-mode', options([['private', '비공개 동시 밴'], ['hard', '하드 피어리스'], ['soft', '소프트 피어리스']])))}${field('시리즈 방식', 'series-bestof', select('series-bestof', '<option value="3">3판 2선승제</option><option value="5">5판 3선승제</option>'))}<p class="muted full">하드: 양 팀 이전 픽 금지 / 소프트: 자기 팀 이전 픽 금지<br>비공개 밴: 양 팀 5개 확정 후 동시 공개. 중복 밴을 허용하며 공개 후 토너먼트 픽 순서로 진행하는 체험 기준입니다.</p><button class="btn primary full">시리즈 시작</button></form>`) : '<div class="empty-state">운영자가 시리즈를 만들면 밴픽을 시작할 수 있습니다.</div>';
    $('#app').innerHTML = html; return;
  }
  const privateStage = s.mode === 'private' && !g.revealed;
  const side = privateStage ? state.viewer.role === 'captain' ? (state.viewer.teamId === s.BLUE ? 'BLUE' : state.viewer.teamId === s.RED ? 'RED' : null) : isAdmin() ? ui.adminSide : null : s.step?.side;
  const canChoose = side && canTeam(s[side]) && !g.winner && (privateStage ? !g.confirmed[side] : !!s.step);
  const used = privateStage ? (side ? g.bans[side] : []) : [...g.bans.BLUE, ...g.bans.RED, ...g.actions.map(a => a.championId)];
  const restricted = s.forbidden[side] || [];
  const candidates = champions.filter(c => (ui.championPosition === 'all' || c.positions.includes(ui.championPosition)) && (c.name.toLowerCase().includes(ui.championSearch.toLowerCase()) || c.id.toLowerCase().includes(ui.championSearch.toLowerCase())));
  const chosen = side ? ui.privateBans[side] : [];
  const status = privateStage ? '양 팀 밴 5개 비공개 선택 · 양 팀 확정 후 동시 공개' : g.phase === 'complete' ? '밴픽 완료 · 운영자 경기 결과 입력 대기' : (side === 'BLUE' ? '블루' : '레드') + ' 팀 차례 · ' + (s.step?.label || '');
  html += `<div class="row between"><div class="row"><span class="badge">${labelMode(s.mode)}</span><span class="muted">${s.bestOf}판 ${Math.ceil(s.bestOf / 2)}선승제 · ${s.games.length}세트</span></div><span class="muted">${esc(priorityText())}</span></div><div class="draft-status">${status}</div>`;
  html += `<section class="draft-desk">${sideBoard('BLUE')}<section class="panel draft-center stack">${privateStage && isAdmin() ? field('조작할 진영 (운영자)', 'admin-side', select('admin-side', options([['BLUE', '블루 진영'], ['RED', '레드 진영']], ui.adminSide))) : ''}${field('챔피언 검색', 'champion-search', input('champion-search', 'search', `value="${esc(ui.championSearch)}" placeholder="챔피언 이름 검색"`))}<div class="actions" role="group" aria-label="챔피언 라인 필터">${[['all','전체'],['top','탑'],['jungle','정글'],['mid','미드'],['adc','원딜'],['support','서포터']].map(([id, label]) => `<button type="button" class="btn small ${ui.championPosition === id ? 'primary' : ''}" data-action="champion-position" data-position="${id}" aria-pressed="${ui.championPosition === id}">${label}</button>`).join('')}</div><div class="champion-grid">${candidates.map(c => {
    const selected = privateStage ? chosen.includes(c.id) : ui.selected === c.id;
    const disabled = !canChoose || used.includes(c.id) || restricted.includes(c.id);
    return `<button class="champion ${selected ? 'selected' : ''}" type="button" data-action="choose-champion" data-id="${c.id}" ${disabled ? 'disabled' : ''} title="${esc(c.name)}${restricted.includes(c.id) ? ' · 피어리스 사용 제한' : used.includes(c.id) ? ' · 이미 사용됨' : ''}" aria-label="${esc(c.name)}${restricted.includes(c.id) ? ' · 피어리스 제한' : ''}" aria-pressed="${selected}"><img src="${esc(c.image)}" alt="" loading="lazy"><span>${esc(c.name)}</span></button>`;
  }).join('')}</div>${privateStage ? `<p class="muted">${side ? (side === 'BLUE' ? '블루' : '레드') + ' 선택: ' + chosen.map(id => esc(champ(id)?.name)).join(', ') + ' (' + chosen.length + '/5)' : '관전 중 · 밴 목록은 양 팀 확정 전까지 공개되지 않습니다.'}</p>${btn('선택한 5개 밴 확정', 'confirm-private', !canChoose || chosen.length !== 5, true)}` : `<p class="muted">선택: ${esc(champ(ui.selected)?.name || '없음')} · 피어리스 제한 ${restricted.length}명</p>${btn(s.step?.type === 'BAN' ? '밴 확정' : '픽 확정', 'confirm-choice', !canChoose || !ui.selected, true)}`}<p class="muted">${state.viewer.role === 'viewer' ? '관전자에게는 밴픽 조작 권한이 없습니다.' : !canChoose ? '상대 팀의 차례이거나 선택을 확정한 상태입니다.' : '확정 후 실수 처리는 운영자에게 요청하세요.'}</p></section>${sideBoard('RED')}</section>`;
  if (g.phase === 'complete' && isAdmin()) html += panel('세트 결과 입력', `<p class="muted">승리 팀을 확정하면 다음 세트로 진행하며, 선승 수에 도달하면 시리즈가 종료됩니다.</p><div class="actions">${btn(esc(teamName(s.BLUE)) + ' 승리', 'set-winner', false, true, 'data-side="BLUE"')}${btn(esc(teamName(s.RED)) + ' 승리', 'set-winner', false, false, 'data-side="RED"')}</div>`);
  if (s.games.length > 1) html += panel('이전 세트 픽 기록', s.games.slice(0, -1).map((previous, i) => `<p class="muted">${i + 1}세트 · ${['BLUE', 'RED'].map(v => esc(teamName(s[v])) + ': ' + previous.actions.filter(a => a.type === 'PICK' && a.side === v).map(a => esc(champ(a.championId)?.name)).join(', ')).join(' / ')}</p>`).join(''));
  $('#app').innerHTML = html;
}
function renderSchedule() {
  const y = ui.year, m = ui.month, today = new Date(now() + 9 * 3600000).toISOString().slice(0, 10), first = new Date(y, m, 1).getDay(), days = new Date(y, m + 1, 0).getDate();
  const eventDate = e => e.start.slice(0, 10);
  const cells = Array.from({ length: Math.ceil((first + days) / 7) * 7 }, (_, i) => {
    const day = i - first + 1;
    if (day < 1 || day > days) return '<div class="day empty"></div>';
    const date = y + '-' + String(m + 1).padStart(2, '0') + '-' + String(day).padStart(2, '0');
    return `<div class="day ${date === today ? 'today' : ''}"><time datetime="${date}">${day}</time>${state.events.filter(e => eventDate(e) === date).map(e => {
      const scrimTitle = e.title.match(/모의 스크림 \d+차$/)?.[0];
      const label = e.kind === '스크림' && scrimTitle ? `${e.start.slice(11, 16)} ${esc(scrimTitle)}`
        : e.kind === '접수' || ['season1-contact-open', 'season1-contact-close'].includes(e.id) ? `${e.start.slice(11, 16)} ${esc(e.title)}`
        : `${e.start.slice(11, 16)} ${esc(e.kind)}<br>${esc(e.title)}`;
      return `<button type="button" class="calendar-event" data-action="schedule-details" data-id="${esc(e.id)}">${label}</button>`;
    }).join('')}</div>`;
  }).join('');
  $('#app').innerHTML = heading('일정 달력', '2026년 12월~2027년 1월 · 한국 시간 기준 · 일정을 누르면 세부사항을 확인할 수 있습니다.') + panel(`${y}년 ${m + 1}월`, `<div class="actions" style="margin-bottom:18px">${btn('이전 달', 'prev-month')}${btn('오늘', 'today-month')}${btn('다음 달', 'next-month')}</div><div class="calendar">${['일', '월', '화', '수', '목', '금', '토'].map(x => '<div class="weekday">' + x + '</div>').join('')}${cells}</div>`) +
    (state.scheduleNotes?.length ? panel('참가 및 일정 안내', `<ul class="rules-list">${state.scheduleNotes.map(note => `<li>${esc(note)}</li>`).join('')}</ul>`) : '') +
    panel('등록된 일정', state.events.length ? `<div class="stack">${[...state.events].sort((a, b) => a.start.localeCompare(b.start)).map(e => `<article class="application"><div class="row between"><strong>${esc(e.title)}</strong>${btn('세부사항', 'schedule-details', false, false, `data-id="${esc(e.id)}"`)}</div><p class="muted">${esc(e.start.slice(0, 16).replace('T', ' '))}${e.end ? ' ~ ' + esc(e.end.slice(11, 16)) : ' 시작'} KST · ${esc(e.kind)}${e.bestOf ? ' · ' + e.bestOf + '판 ' + Math.ceil(e.bestOf / 2) + '선승' : ''}</p>${e.details ? `<p>${esc(e.details)}</p>` : ''}${e.teamA && e.teamB ? `<p>${esc(teamName(e.teamA))} vs ${esc(teamName(e.teamB))}</p>` : ''}</article>`).join('')}</div>` : '<p class="muted">등록된 일정이 없습니다.</p>') +
    (isAdmin() ? panel('일정 등록', `<form id="event-form" class="form-grid">${field('일정 제목', 'event-title', input('event-title', 'text', 'required maxlength="80"'))}${field('구분', 'event-kind', select('event-kind', '<option>대회</option><option>스크림</option>'))}${field('시작 일시 (한국 시간)', 'event-start', input('event-start', 'datetime-local', 'required'))}${field('시리즈 방식', 'event-bestof', select('event-bestof', '<option value="3">3판 2선승제</option><option value="5">5판 3선승제</option>'))}${field('팀 A', 'event-team-a', select('event-team-a', teamOptions(state.teams[0]?.id)))}${field('팀 B', 'event-team-b', select('event-team-b', teamOptions(state.teams[1]?.id)))}<button class="btn primary full">일정 등록</button></form>`) : '');
}
function renderResults() {
  const pending = state.events.filter(e => e.teamA && e.teamB && !state.results.some(r => r.eventId === e.id));
  const selectedEvent = pending.find(e => e.id === ui.resultEvent) || pending[0];
  const statsPlayers = selectedEvent ? state.players.filter(p => [selectedEvent.teamA, selectedEvent.teamB].includes(p.teamId)) : [];
  $('#app').innerHTML = heading('대회·스크림 결과', '경기 스코어와 선수별 딜량·골드를 확인하세요. 현재 통계는 운영자가 직접 입력합니다.') +
    (state.results.length ? state.results.map(r => {
      const e = state.events.find(e => e.id === r.eventId), maxDamage = Math.max(1, ...r.stats.map(x => x.damage));
      return `<section class="panel" id="${e.id}"><div class="row between"><h2>${esc(e.title)}</h2>${r.demo ? '<span class="badge">모의 경기 결과</span>' : ''}<span class="badge">${e.kind} · ${e.bestOf}판 ${Math.ceil(e.bestOf / 2)}선승제</span></div><p class="player-name">${esc(teamName(e.teamA))} <span class="gold number">${r.scoreA} : ${r.scoreB}</span> ${esc(teamName(e.teamB))}</p><p class="muted">시리즈 누적 통계 · ${esc(e.start.slice(0,16).replace('T',' '))} KST</p><div class="table-wrap"><table><thead><tr><th>팀</th><th>선수</th><th>포지션</th><th>딜량</th><th>골드</th></tr></thead><tbody>${r.stats.map(x => `<tr><td>${esc(teamName((x.snapshot || player(x.playerId))?.teamId))}</td><td>${playerLabel(x.snapshot || player(x.playerId))}</td><td>${pos[(x.snapshot || player(x.playerId))?.position]}</td><td class="number">${x.damage.toLocaleString()}<div class="metric-bar"><span style="width:${100 * x.damage / maxDamage}%"></span></div></td><td class="number">${x.gold.toLocaleString()}</td></tr>`).join('')}</tbody></table></div></section>`;
    }).join('') : '<div class="panel empty-state">등록된 경기 결과가 없습니다. 일정 등록 후 운영자가 결과를 입력할 수 있습니다.</div>') +
    (isAdmin() && selectedEvent ? panel('결과 입력', `<form id="result-form" class="stack">${field('등록된 경기', 'result-event', select('result-event', options(pending.map(e => [e.id, e.title + ' / ' + e.kind]), selectedEvent.id)))}<div class="two-col">${field(esc(teamName(selectedEvent.teamA)) + ' 승리 세트 수', 'score-a', input('score-a', 'number', `required min="0" max="${Math.ceil(selectedEvent.bestOf / 2)}" value="0"`))}${field(esc(teamName(selectedEvent.teamB)) + ' 승리 세트 수', 'score-b', input('score-b', 'number', `required min="0" max="${Math.ceil(selectedEvent.bestOf / 2)}" value="0"`))}</div><p class="muted">선수별 시리즈 누적 딜량과 골드를 입력하세요.</p><div class="table-wrap"><table><thead><tr><th>팀 / 선수</th><th>딜량</th><th>골드</th></tr></thead><tbody>${statsPlayers.map(p => `<tr data-player="${p.id}"><td>${esc(teamName(p.teamId))}<br>${playerLabel(p)}</td><td><input class="input" id="damage-${p.id}" data-stat="damage" type="number" min="0" max="100000000" required aria-label="${esc(p.nickname)} 딜량"></td><td><input class="input" id="gold-${p.id}" data-stat="gold" type="number" min="0" max="100000000" required aria-label="${esc(p.nickname)} 골드"></td></tr>`).join('')}</tbody></table></div><button class="btn primary">경기 결과 저장</button></form>`) : isAdmin() ? '<p class="muted">결과를 입력할 일정이 없습니다. 일정 달력에서 먼저 등록하세요.</p>' : '');
}
function updateClocks() {
  document.querySelectorAll('[data-countdown]').forEach(el => {
    const deadline = Number(el.dataset.countdown);
    if (!deadline) { el.textContent = '—'; return; }
    const seconds = Math.max(0, Math.ceil((deadline - now()) / 1000));
    el.textContent = seconds >= 60 ? Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0') : seconds + '초';
  });
  if ($('#auction-progress') && state.auction.deadline) $('#auction-progress').style.width = Math.max(0, Math.min(100, (state.auction.deadline - now()) / ((state.auction.amount ? 10 : 20) * 1000) * 100)) + '%';
}
const scrollReveal = 'IntersectionObserver' in window ? new IntersectionObserver(entries => {
  for (const entry of entries) {
    if (!entry.isIntersecting) continue;
    entry.target.classList.remove('reveal-pending');
    scrollReveal.unobserve(entry.target);
  }
}, { rootMargin: '0px 0px -24px 0px' }) : null;

function prepareScrollReveal() {
  if (!scrollReveal) return;
  scrollReveal.disconnect();
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  document.querySelectorAll('main > section, #app > section').forEach(section => {
    if (reducedMotion || section.getBoundingClientRect().top < window.innerHeight) {
      section.classList.remove('reveal-pending');
      return;
    }
    section.classList.add('scroll-reveal', 'reveal-pending');
    scrollReveal.observe(section);
  });
}
document.addEventListener('focusin', event => {
  const section = event.target.closest('.reveal-pending');
  if (section) {
    section.classList.remove('reveal-pending');
    scrollReveal?.unobserve(section);
  }
});

function render() {
  const active = document.activeElement, activeId = active?.id, selection = active?.selectionStart;
  const values = new Map([...document.querySelectorAll('#app input[id],#app select[id],#app textarea[id]')].map(el => [el.id, el.value]));
  header();
  ({ home: renderHome, participants: renderParticipants, auction: renderAuction, teams: renderTeams, draft: renderDraft, schedule: renderSchedule, results: renderResults })[page]?.();
  for (const [id, value] of values) {
    const el = document.getElementById(id);
    if (el && id !== 'bid-amount' && (el.tagName !== 'SELECT' || [...el.options].some(option => option.value === value))) el.value = value;
  }
  if (activeId && document.getElementById(activeId)) {
    const el = document.getElementById(activeId); el.focus({ preventScroll: true });
    if (typeof selection === 'number' && ['text','search'].includes(el.type)) el.setSelectionRange(selection, selection);
  }
  updateClocks();
  prepareScrollReveal();
}
function openDialog(title, content) {
  const dialog = $('#dialog');
  dialog.innerHTML = `<button class="btn small dialog-close" type="button" data-action="close-dialog" aria-label="닫기">닫기</button><h2>${title}</h2>${content}<p class="error" id="dialog-error" role="alert"></p>`;
  dialog.showModal();
}
document.addEventListener('click', async event => {
  const button = event.target.closest('[data-action]');
  if (!button || button.disabled) return;
  const action = button.dataset.action;
  try {
    if (action === 'organizer-contact') {
      const instagram = state.organizer?.instagram;
      const phone = state.organizer?.phone;
      const handle = instagram?.match(/^https:\/\/(?:www\.)?instagram\.com\/([A-Za-z0-9._]+)\/?$/)?.[1];
      const profile = handle
        ? `<p>인스타그램 <a href="${esc(instagram)}" target="_blank" rel="noopener">@${esc(handle)}</a></p>`
        : '<p class="muted">인스타그램 미등록</p>';
      const contact = phone && /^[0-9+ ()-]{7,25}$/.test(phone) ? `<p><a href="tel:${esc(phone)}">${esc(phone)}</a></p>` : '<p class="muted">전화번호 미등록</p>';
      openDialog('전준영', profile + contact);
    }
    else if (action === 'open-login') openDialog('대회 로그인', `<form id="login-form" class="stack">${field('로그인 구분', 'login-role', select('login-role','<option value="captain">팀장</option><option value="player">선수</option><option value="admin">운영자</option>'))}${field('팀장 소속 팀', 'login-team', select('login-team', teamOptions()))}<div id="login-player-field" hidden>${field('선수 닉네임', 'login-player', select('login-player', options(state.players.filter(p => p.approved && p.kind === 'player').map(p => [p.id, p.nickname]))))}</div>${field('PIN', 'login-pin', input('login-pin','password','required inputmode="numeric" autocomplete="current-password" minlength="6" maxlength="12"'))}<p class="muted">팀장과 선수는 운영자에게 PIN을 전달받으세요. 관전에는 로그인이 필요하지 않습니다.</p><button class="btn primary">로그인</button></form>`);
    else if (action === 'close-dialog') $('#dialog').close();
    else if (action === 'logout') { await request('/api/logout',{}); ui.privateBans = { BLUE: [], RED: [] }; ui.selected = null; await refresh(true); }
    else if (action === 'sync-applications') {
      const result = await request('/api/sync-applications', {});
      await refresh(true);
      toast('새 신청 ' + result.added + '건을 가져왔습니다.');
    } else if (action === 'schedule-details') {
      const event = state.events.find(item => item.id === button.dataset.id);
      if (!event) return;
      openDialog(esc(event.title), `<p>${esc(event.start.slice(0, 16).replace('T', ' '))}${event.end ? ' ~ ' + esc(event.end.slice(0, 16).replace('T', ' ')) : ' 시작'} KST</p>
        ${event.bestOf ? `<p class="gold">${event.bestOf}판 ${Math.ceil(event.bestOf / 2)}선승제</p>` : ''}
        ${event.details ? `<p>${esc(event.details)}</p>` : ''}
        ${event.teamA && event.teamB ? `<p>${esc(teamName(event.teamA))} vs ${esc(teamName(event.teamB))}</p><a class="btn" href="/results/Results.html#${esc(event.id)}">경기 결과 보기</a>` : '<p class="muted">대진은 팀 확정 후 안내합니다.</p>'}`);
    } else if (action === 'edit-participant' && isAdmin()) {
      const person = player(button.dataset.id);
      if (!person?.approved) return;
      const orderPublished = state.auction.status !== 'setup';
      const tierLocked = orderPublished && person.kind === 'captain';
      openDialog('참가자 정보 수정', `<form id="player-info-form" data-id="${esc(person.id)}" class="form-grid">
        ${field('이름', 'info-name', input('info-name', 'text', `required maxlength="50" value="${esc(person.name || '')}"`))}
        ${field('롤 닉네임#태그', 'info-nickname', input('info-nickname', 'text', `required maxlength="50" value="${esc(person.nickname)}"`))}
        ${field('경매 기준 티어', 'info-tier', select('info-tier', tierOptions(person.tier), tierLocked ? 'disabled' : ''))}
        ${field('참가 가능 시간', 'info-availability', input('info-availability', 'text', `required maxlength="120" value="${esc(person.availability)}"`))}
        ${field('주 포지션', 'info-position', select('info-position', positionOptions(person.position), orderPublished ? 'disabled' : ''))}
        ${field('부 포지션', 'info-secondary', select('info-secondary', positionOptions(person.secondary)))}
        ${field('이번 시즌 승리', 'info-wins', input('info-wins', 'number', `min="0" max="9999" placeholder="미등록" value="${person.wins ?? ''}"`))}
        ${field('이번 시즌 패배', 'info-losses', input('info-losses', 'number', `min="0" max="9999" placeholder="미등록" value="${person.losses ?? ''}"`))}
        ${orderPublished ? '<p class="muted full">호명 순서 공개 후에는 주 포지션과 팀장 티어가 고정됩니다.</p>' : ''}
        <button class="btn primary full">참가자 정보 저장</button>
      </form>`);
    } else if (action === 'sync-ranked' && isAdmin()) {
      button.disabled = true;
      try {
        await request('/api/sync-ranked', { playerId: button.dataset.id });
        await refresh(true);
        toast('솔로 랭크 티어와 승패를 갱신했습니다.');
      } finally { if (button.isConnected) button.disabled = false; }
    } else if (action === 'review-application') {
      const application = state.applications.find(item => item.id === button.dataset.id);
      const nickname = application.nickname.match(/[^#\n/;,]+#[A-Za-z0-9가-힣]+/)?.[0].trim() || application.nickname;
      const ranked = application.playingRank || application.rank;
      const positionIds = application.position.split(/[/,\n]/).map(part =>
        Object.entries(pos).find(([, label]) => part.trim().startsWith(label))?.[0]);
      const captain = /^(예|네|지원합니다|지원함)(?:\s|$|[.!])/.test(application.captain);
      const placeholder = '<option value="">선택</option>';
      openDialog('참가 신청 검토', `<form id="application-form" data-id="${application.id}" class="form-grid">
        <p class="muted full">${esc(application.name)} · 신청 티어 ${esc(ranked)}<br>
        희망 포지션 ${esc(application.position)} · 팀장 지원 ${esc(application.captain || '미기재')}<br>
        참가 의사 ${esc(application.availability || '미기재')}</p>
        ${field('롤 닉네임#태그', 'application-nickname', input('application-nickname', 'text', `required maxlength="50" value="${esc(nickname)}"`))}
        ${field('티어', 'application-tier', select('application-tier', placeholder + tierOptions(Object.keys(state.tierPoints).find(tier => ranked.startsWith(tier)))))}
        ${field('주 포지션', 'application-position', select('application-position', placeholder + positionOptions(positionIds[0])))}
        ${field('부 포지션', 'application-secondary', select('application-secondary', placeholder + positionOptions(positionIds[1])))}
        ${field('참가 구분', 'application-kind', select('application-kind', options([['player', '선수'], ['captain', '팀장']], captain ? 'captain' : 'player')))}
        ${field('팀 이름 (팀장 확정 시)', 'application-team', input('application-team', 'text', 'maxlength="30"'))}
        <button class="btn primary full">수락하고 참가 확정</button></form>`);
    }
    else if (action === 'approve') {
      const p = player(button.dataset.id);
      if (p.kind === 'captain') openDialog('팀장 승인', `<form id="approve-form" data-player="${p.id}" class="stack"><p>${esc(p.nickname)} · 초기 ${state.tierPoints[p.tier]}P</p>${field('팀 이름', 'approve-team', input('approve-team','text','required maxlength="30"'))}<button class="btn primary">팀장 승인 및 팀 생성</button></form>`);
      else { await act('approve',{playerId:p.id}); toast('참가자를 승인했습니다.'); }
    } else if (action === 'open-pins') openDialog('팀장 PIN 관리', `<form id="pin-form" class="stack">${field('팀', 'pin-team', select('pin-team',teamOptions()))}${field('새 팀장 PIN (숫자 6~12자리)', 'captain-pin', input('captain-pin','password','required inputmode="numeric" pattern="[0-9]{6,12}" minlength="6" maxlength="12" autocomplete="new-password"'))}<p class="muted">설정한 PIN을 해당 팀장에게 전달하세요. PIN 변경 시 해당 팀의 기존 로그인은 해제됩니다.</p><button class="btn primary">팀장 PIN 설정</button></form>`);
    else if (action === 'open-player-pin') {
      const players = state.players.filter(p => p.approved && p.kind === 'player');
      const nominee = state.auction.order[state.auction.index];
      openDialog('선수 PIN 관리', `<form id="player-pin-form" class="stack">
        ${field('선수', 'pin-player', select('pin-player', options(players.map(p => [p.id, p.nickname]), nominee)))}
        ${field('새 선수 PIN (숫자 6~12자리)', 'player-pin', input('player-pin', 'password', 'required inputmode="numeric" pattern="[0-9]{6,12}" autocomplete="new-password"'))}
        <button class="btn primary">선수 PIN 설정</button></form>`);
    } else if (action === 'choose-auction-team') {
      if (!window.confirm('선택한 팀을 확정할까요?\n' + teamName(button.dataset.team))) return;
      await act(action, { teamId: button.dataset.team, playerId: button.dataset.player });
      toast('팀 선택이 확정되었습니다.');
    }
    else if (action === 'publish-order' || action === 'start-auction' || action === 'start-tournament') { await act(action); toast('진행 상태를 변경했습니다.'); }
    else if (action === 'bid-increment') { ui.bid = state.auction.amount + Number(button.dataset.value); $('#bid-amount').value = ui.bid; }
    else if (action === 'champion-position') { ui.championPosition = button.dataset.position; render(); }
    else if (action === 'choose-champion') {
      const privateStage = state.series.mode === 'private' && !game().revealed;
      if (privateStage) {
        const side = isAdmin() ? ui.adminSide : state.viewer.teamId === state.series.BLUE ? 'BLUE' : 'RED';
        const list = ui.privateBans[side], i = list.indexOf(button.dataset.id);
        if (i >= 0) list.splice(i,1); else if (list.length < 5) list.push(button.dataset.id); else toast('밴은 5개까지 선택할 수 있습니다. 선택한 챔피언을 다시 누르면 해제됩니다.');
      } else ui.selected = button.dataset.id;
      render();
    } else if (action === 'confirm-private') {
      const side = isAdmin() ? ui.adminSide : state.viewer.teamId === state.series.BLUE ? 'BLUE' : 'RED';
      await act('private-bans',{side,champions:ui.privateBans[side],gameId:game().id}); ui.privateBans[side] = []; render(); toast('밴 5개를 확정했습니다. 양 팀 확정 후 동시에 공개됩니다.');
    } else if (action === 'confirm-choice') { await act('draft-choice',{championId:ui.selected,gameId:game().id,step:game().actions.length}); ui.selected = null; render(); }
    else if (action === 'open-redraft') openDialog('현재 세트 리밴픽', `<form id="redraft-form" class="stack"><p class="muted">현재 세트의 밴과 픽 전체를 초기화합니다. 이전 세트 결과와 피어리스 기록은 유지됩니다.</p>${field('운영자 PIN 재입력', 'redraft-pin', input('redraft-pin','password','required inputmode="numeric" autocomplete="current-password"'))}<button class="btn danger">PIN 확인 후 현재 세트 리밴픽</button></form>`);
    else if (action === 'set-winner') { await act('series-winner',{side:button.dataset.side}); ui.selected = null; ui.privateBans = { BLUE: [], RED: [] }; render(); }
    else if (['prev-month','next-month','today-month'].includes(action)) {
      const date = action === 'today-month' ? new Date() : new Date(ui.year,ui.month + (action === 'prev-month' ? -1 : 1),1); ui.year=date.getFullYear();ui.month=date.getMonth();render();
    } else if (action === 'open-rules') openDialog('운영 규칙', '<p class="muted">팀장 티어별 포인트, 비공개 밴, 경매, 라인 스왑 규칙과 미정 사항을 명세에서 확인할 수 있습니다.</p><a class="btn primary" href="/docs/SPEC.md" target="_blank" rel="noopener">전체 명세 열기</a>');
  } catch (error) { if ($('#dialog').open) $('#dialog-error').textContent = error.message; else toast(error.message); }
});
document.addEventListener('input', e => {
  if (e.target.id === 'player-search') {ui.search=e.target.value; render();}
  if (e.target.id === 'champion-search') {ui.championSearch=e.target.value; render();}
  if (e.target.id === 'bid-amount') ui.bid=Number(e.target.value);
});
document.addEventListener('change', e => {
  if (e.target.id === 'login-role') {
    $('#login-team').closest('label').hidden = e.target.value !== 'captain';
    $('#login-player-field').hidden = e.target.value !== 'player';
  }
  if (e.target.id === 'position-filter') {ui.position=e.target.value;render();}
  if (e.target.id === 'admin-side') {ui.adminSide=e.target.value;render();}
  if (e.target.id === 'result-event') {ui.resultEvent=e.target.value;render();}
});
document.addEventListener('submit', async e => {
  e.preventDefault();
  const form = e.target, value = id => document.getElementById(id).value;
  const submitter = e.submitter;
  if (submitter) submitter.disabled = true;
  try {
    if (form.id === 'login-form') {
      await request('/api/login',{role:value('login-role'),teamId:value('login-team'),playerId:value('login-player'),pin:value('login-pin')});
      $('#dialog').close(); ui.privateBans={BLUE:[],RED:[]}; await refresh(true); toast('로그인했습니다.');
    } else if (form.id === 'pin-form') { await request('/api/captain-pin',{teamId:value('pin-team'),pin:value('captain-pin')}); $('#dialog').close(); toast('팀장 PIN을 설정했습니다.'); }
    else if (form.id === 'player-pin-form') {
      await request('/api/player-pin', { playerId: value('pin-player'), pin: value('player-pin') });
      $('#dialog').close();
      toast('선수 PIN을 설정했습니다.');
    }
    else if (form.id === 'player-info-form') {
      const wins = value('info-wins'), losses = value('info-losses');
      if ((wins === '') !== (losses === '')) throw new Error('승리와 패배를 모두 입력하거나 모두 비워주세요.');
      await act('update-player-info', {
        playerId: form.dataset.id, name: value('info-name'), nickname: value('info-nickname'),
        tier: $('#info-tier').disabled ? undefined : value('info-tier'),
        position: $('#info-position').disabled ? undefined : value('info-position'),
        secondary: value('info-secondary'), availability: value('info-availability'),
        wins: wins === '' ? null : Number(wins), losses: losses === '' ? null : Number(losses)
      });
      $('#dialog').close();
      toast('참가자 정보를 저장했습니다.');
    }
    else if (form.id === 'application-form') {
      await act('approve-application', {
        applicationId: form.dataset.id, nickname: value('application-nickname'), tier: value('application-tier'),
        position: value('application-position'), secondary: value('application-secondary'),
        kind: value('application-kind'), teamName: value('application-team')
      });
      $('#dialog').close();
      toast('대회 참가가 확정되었습니다.');
    } else if (form.id === 'approve-form') {await act('approve',{playerId:form.dataset.player,teamName:value('approve-team')});$('#dialog').close();toast('팀장과 팀을 등록했습니다.');}
    else if (form.id === 'bid-form') {await act('bid',{amount:Number(value('bid-amount')),playerId:state.auction.order[state.auction.index]});ui.bid=null;render();toast('입찰이 접수되었습니다.');}
    else if (form.classList.contains('swap-form')) {await act('swap',{teamId:form.dataset.team,firstId:value('first-'+form.dataset.team),secondId:value('second-'+form.dataset.team)});toast('두 선수의 포지션을 교환했습니다.');}
    else if (form.id === 'series-form') {await act('create-series',{BLUE:value('series-blue'),RED:value('series-red'),mode:value('series-mode'),bestOf:Number(value('series-bestof'))});ui.selected=null;ui.privateBans={BLUE:[],RED:[]};render();}
    else if (form.id === 'redraft-form') {await act('redraft',{pin:value('redraft-pin')});$('#dialog').close();ui.selected=null;ui.privateBans={BLUE:[],RED:[]};render();toast('현재 세트를 리밴픽합니다.');}
    else if (form.id === 'event-form') {
      await act('save-event',{title:value('event-title'),kind:value('event-kind'),start:value('event-start')+':00+09:00',teamA:value('event-team-a'),teamB:value('event-team-b'),bestOf:Number(value('event-bestof'))});
      $('#event-form').reset();toast('일정을 등록했습니다.');
    } else if (form.id === 'result-form') {
      await act('save-result',{eventId:value('result-event'),scoreA:Number(value('score-a')),scoreB:Number(value('score-b')),stats:[...form.querySelectorAll('[data-player]')].map(row=>({playerId:row.dataset.player,damage:Number(row.querySelector('[data-stat="damage"]').value),gold:Number(row.querySelector('[data-stat="gold"]').value)}))});toast('경기 결과를 저장했습니다.');
    }
  } catch (error) {if ($('#dialog').open) $('#dialog-error').textContent=error.message;else toast(error.message);}
  finally {if (submitter?.isConnected) submitter.disabled=false;}
});
async function refresh(force = false) {
  if (refreshing) return;
  refreshing=true;
  try {
    const next=await request('/api/state');
    offset=next.serverNow-Date.now();
    if (state?.auction.index !== next.auction.index) ui.bid = null;
    if (state?.series?.games.at(-1)?.id !== next.series?.games.at(-1)?.id) {
      ui.privateBans={BLUE:[],RED:[]};ui.selected=null;
    }
    const changed=force||!state||state.version!==next.version||JSON.stringify(state.viewer)!==JSON.stringify(next.viewer)||state.swapLocked!==next.swapLocked;
    state=next;
    $('#connection').hidden=true;
    if(changed)render(); else updateClocks();
  } catch(error) {$('#connection').hidden=false;$('#connection').textContent='서버 연결이 끊겼습니다. 진행 상태를 다시 확인하고 있습니다.';}
  finally{refreshing=false;}
}
document.body.insertAdjacentHTML('beforeend','<dialog id="dialog"></dialog><div id="toast" class="toast" role="status" hidden></div><div id="connection" class="connection" role="alert" hidden></div>');
try {
  champions=await request('/assets/champions.json');
  await refresh(true);

  setInterval(()=>refresh(),1000);setInterval(updateClocks,250);
} catch(error) {$('#connection').hidden=false;$('#connection').textContent='Node 서버를 실행한 뒤 접속하세요. npm start';}
