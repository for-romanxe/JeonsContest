import { upcomingEvent } from './upcoming-event.js';
import { initHeroChat } from './hero-chat.js';
import { buildScrimStats, sortScrimRows } from './scrim-stats.js';

const $ = selector => document.querySelector(selector);
const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
const pos = { TOP: '탑', JGL: '정글', MID: '미드', ADC: '원딜', SUP: '서포터' };
const preferences = { ...pos, ANY: '상관없음' };
const routes = [['home', 'Home', '대회 홈'], ['participants', 'Participants', '참가자'], ['teams', 'Teams', '팀 정보'], ['draft', 'Draft', '모의 밴픽'], ['schedule', 'Schedule', '일정 달력'], ['results', 'Results', '경기 결과'], ['scrim', 'Scrim', '스크림 지표']];
const page = document.body.dataset.page;
const ui = { search: '', position: '', championSearch: '', championPosition: 'all', selected: null, privateBans: { BLUE: [], RED: [] }, adminSide: 'BLUE', month: new Date().getMonth(), year: new Date().getFullYear(), bid: null, openEvents: new Set() };
ui.scrim = { tab: 'players', period: 'all', from: '', to: '', position: '', team: '', search: '', minimum: 1, sort: 'games', direction: 'desc', heat: true };
let state, champions = [], offset = 0, refreshing = false;
const team = id => state.teams.find(t => t.id === id);
const player = id => state.players.find(p => p.id === id);
const members = id => state.players.filter(p => p.teamId === id);
const champ = id => champions.find(c => c.id === id);
const teamName = id => team(id)?.name || '미배정';
const currentAuctionOrder = () => state.auction.roundOrder || state.auction.order || [];
const isAdmin = () => state.viewer.role === 'admin';
const canTeam = id => isAdmin() || (state.viewer.role === 'captain' && state.viewer.teamId === id);
const now = () => Date.now() + offset;
const game = () => state.series?.games.at(-1);
const labelMode = mode => ({ hard: '하드 피어리스', soft: '소프트 피어리스', private: '비공개 동시 밴' })[mode];
const options = (items, value) => items.map(([id, name]) => `<option value="${esc(id)}" ${id === value ? 'selected' : ''}>${esc(name)}</option>`).join('');
const teamOptions = value => options(state.teams.map(t => [t.id, t.name]), value);
const positionOptions = value => options(Object.entries(pos), value);
const preferenceOptions = value => options(Object.entries(preferences), value);
const tierText = person => (person?.tier || '') + (person?.tier === '마스터' && Number.isInteger(person.lp) ? ` ${person.lp}LP` : '');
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
  if (!response.ok || value.error) throw new Error(value.error || '요청에 실패했습니다.');
  return value;
}
async function act(type, payload = {}) {
  const next = await request('/api/action', { type, payload });
  state = { ...next, tierPoints: state.tierPoints, formSyncReady: state.formSyncReady, resultImageReady: state.resultImageReady, resultImageStatus: state.resultImageStatus, organizer: state.organizer }; offset = next.serverNow - Date.now(); render();
}
function identity() {
  if (state.viewer.role === 'player') return player(state.viewer.playerId)?.nickname || '선수';
  return isAdmin() ? '운영자' : state.viewer.role === 'captain' ? teamName(state.viewer.teamId) + ' 팀장' : '관전자';
}
function header() {
  const visibleRoutes = state.viewer.role === 'viewer' ? routes : [...routes.slice(0, 2), ['auction', 'Auction', '선수 경매'], ...routes.slice(2)];
  const menuOpen = document.querySelector('.mobile-menu')?.open;
  const pinMenu = isAdmin() ? '<button type="button" class="nav-action" data-action="open-pins">팀장 PIN 관리</button>' : '';
  const mobileLinks = visibleRoutes.map(([dir, file, label]) => `<a href="/${dir}/${file}.html" ${dir === page ? 'aria-current="page"' : ''}>${label}</a>${dir === 'results' ? pinMenu : ''}`).join('');
  const instagram = state.organizer?.instagram;
  const handle = instagram?.match(/^https:\/\/(?:www\.)?instagram\.com\/([A-Za-z0-9._]+)\/?$/)?.[1];
  const phone = state.organizer?.phone;
  const contact = `<span class="header-contact">대회 관련 문의: ${handle ? `<a href="https://ig.me/m/${esc(handle)}" target="_blank" rel="noopener">인스타그램 DM 바로가기</a>` : '인스타 미등록'}${phone ? `, ${esc(phone)}` : ''}</span>`;
  const markup = `<div class="topbar"><a class="wordmark" href="/home/Home.html"><img src="/public/images/jeonnatdae-season1.png" alt="전낳대 시즌 1 로고"><span>전낳대 <small>SEASON 1</small></span></a><nav class="nav-links" aria-label="주요 메뉴">${mobileLinks}</nav>${contact}<div class="session"><span>${esc(identity())}</span>${btn(state.viewer.role === 'viewer' ? '대회 로그인' : '로그아웃', state.viewer.role === 'viewer' ? 'open-login' : 'logout')}</div></div>`;
  document.querySelectorAll('[data-auction-link]').forEach(link => { link.hidden = state.viewer.role === 'viewer'; });
  $('header').className = 'site-header'; $('header').innerHTML = markup;
  $('.topbar').insertAdjacentHTML('beforeend', `<details class="mobile-menu" ${menuOpen ? 'open' : ''}><summary>메뉴 <span aria-hidden="true">▾</span></summary><nav aria-label="모바일 주요 메뉴">${mobileLinks}</nav></details>`);
}
function tierEmblem(tier) {
  const tierName = Object.entries({'마스터':'master','다이아몬드':'diamond','에메랄드':'emerald','플래티넘':'platinum','골드':'gold','실버':'silver'}).find(([name]) => tier?.startsWith(name))?.[1];
  return tierName ? `<img class="tier-emblem" src="/public/images/tiers/${tierName}.png" alt="${esc(tier)}" title="${esc(tier)}">` : '';
}
function seasonRecord(person) {
  return Number.isInteger(person.wins) && Number.isInteger(person.losses) ? `${person.wins}승 ${person.losses}패` : '전적 기록 없음';
}
function durationText(seconds) {
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
}
function resultImageUpload() {
  return `<section class="stack notice"><h3>경기 스크린샷으로 자동 입력</h3>
    <p class="muted">같은 경기의 점수판과 숫자가 보이는 딜량 화면을 함께 올릴 수 있습니다. 여러 세트를 합산할 때는 세트별 기록이 모두 보이는 이미지 한 장씩 선택하세요. 분석 후 확인하고 저장하세요.</p>
    ${field('이미지 구성', 'result-image-grouping', select('result-image-grouping', options([['same','같은 경기의 여러 화면'],['separate','서로 다른 세트 · 한 장씩']], 'same')))}
    ${field('경기 결과 이미지 (최대 5장)', 'result-images', input('result-images', 'file', 'accept="image/png,image/jpeg,image/webp" multiple'))}
    ${btn(ui.analyzingResult ? '분석 중…' : '스크린샷 읽어오기', 'analyze-result-images', !state.resultImageReady || ui.analyzingResult)}
    <p id="result-image-status" class="muted" role="status">${state.resultImageReady ? 'PNG·JPEG·WebP · 장당 4MB, 전체 10MB 이내' : esc(state.resultImageStatus || '이미지 분석 기능 연결 대기 중입니다.')}</p>
  </section>`;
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
  return `<div class="team-grid">${state.teams.map(t => panel(esc(t.name), `${showPoints ? `<div class="row between"><span class="muted">초기 ${t.initialPoints.toLocaleString()}P</span><strong class="gold number">잔여 ${t.points.toLocaleString()}P</strong></div>` : ''}${showPoints && page === 'auction' ? `<p class="muted">입찰 중 ${t.reservedPoints.toLocaleString()}P · 사용 가능 ${t.availablePoints.toLocaleString()}P</p>` : ''}<p class="muted">${members(t.id).length}/5명 · 팀장 ${esc(tierText(player(t.captainId)))}</p><ul class="roster">${Object.keys(pos).map(position => {
    const p = members(t.id).find(m => m.position === position);
    return `<li><span class="pos">${position}</span><span>${playerLabel(p)}</span><span class="muted">${p ? p.kind === 'captain' ? '팀장' : showPoints ? state.auction.pair?.includes(p.id) ? (p.price ? '묶음 ' + p.price + 'P' : '묶음') : p.price + 'P' : '선수' : '—'}</span></li>`;
  }).join('')}${members(t.id).filter(p => p.position === 'ANY').map(p => `<li><span class="pos">ANY</span><span>${playerLabel(p)}</span><span class="muted">${p.kind === 'captain' ? '팀장' : showPoints ? state.auction.pair?.includes(p.id) ? (p.price ? '묶음 ' + p.price + 'P' : '묶음') : p.price + 'P' : '선수'} · 상관없음</span></li>`).join('')}</ul>`)).join('')}</div>`;
}
function priorityText() {
  const p = state.priority;
  if (state.viewer.role === 'viewer') return '진영 선택 우선권은 경매 종료 후 확인할 수 있습니다.';
  if (p.status === 'pending') return '';
  if (p.status === 'tie') return p.teamIds.map(teamName).join(', ') + (p.reason === 'unknown-captain-tier' ? ' — 팀장 티어 확인이 필요합니다.' : ' — 잔여 포인트와 팀장 티어가 모두 같아 운영진 확인이 필요합니다.');
  return teamName(p.teamIds[0]) + (p.reason === 'captain-tier' ? ' — 잔여 포인트 동률 중 팀장 티어가 더 낮아 진영 선택 우선권' : ' — 잔여 포인트 1위 · 예선·본선 진영 선택 우선권');
}
function priorityInfo() {
  const text = priorityText(), open = ui.openEvents.has('priority-info');
  return `<div class="priority-info ${open ? 'open' : ''}">${text ? `<p class="gold">${esc(text)}</p>` : ''}<button type="button" id="toggle-priority-info" data-action="toggle-event" data-id="priority-info" aria-expanded="${open}" aria-controls="priority-info">진영 선택 우선권이란? <span class="schedule-more"><span aria-hidden="true">⌄</span></span></button><div class="schedule-details" id="priority-info"><div><p>경매 종료 후 잔여 포인트 1위 팀에 진영 선택 우선권이 부여됩니다. 포인트가 같으면 팀장 티어가 더 낮은 팀이 우선합니다.</p></div></div></div>`;
}
function renderHome() {
  renderUpcomingNotice();
  $('#home-status').innerHTML = teamCards();
  $('#home-status').hidden = state.teams.length === 0;
}
function renderUpcomingNotice() {
  const container = $('#upcoming-schedule');
  if (!container) return;
  const notice = upcomingEvent(state.events, now());
  document.querySelectorAll('[data-apply-link]').forEach(link => { link.hidden = notice.status !== 'registration'; });
  const key = JSON.stringify(notice);
  if (container.dataset.noticeKey === key) return;
  container.dataset.noticeKey = key;
  const dateLabel = value => new Intl.DateTimeFormat('ko-KR', {
    timeZone: 'Asia/Seoul', month: 'long', day: 'numeric', weekday: 'short'
  }).format(new Date(value.slice(0, 10) + 'T00:00:00+09:00')) + ' ' + value.slice(11, 16);
  const event = notice.event;
  const label = { registration: '접수 중', current: '진행 중인 일정', upcoming: '다가오는 일정', complete: '대회 일정' }[notice.status];
  const title = notice.status === 'registration' ? '현재 참가 신청 접수 중입니다'
    : event?.id === 'season1-registration-open' ? '참가 신청이 곧 시작됩니다'
    : event?.title || '예정된 일정을 모두 마쳤습니다';
  const description = notice.status === 'registration'
    ? '구글폼으로 참가 신청을 받고 있습니다. 운영진이 신청 내역을 확인하고 수락하면 참가가 확정됩니다.'
    : event?.details || '추가 일정은 일정 달력에서 확인해 주세요.';
  const timing = notice.status === 'registration'
    ? `<span class="upcoming-time-label">참가 신청 마감 · 한국 시간</span><strong>${esc(dateLabel(notice.closing.start))}</strong>`
    : event ? `<span class="upcoming-time-label">${notice.status === 'current' ? '진행 시간' : '시작 시간'} · 한국 시간</span><strong>${esc(dateLabel(event.start))}</strong>${event.end ? `<span>${esc(dateLabel(event.end))} 종료</span>` : ''}` : '';
  container.innerHTML = `<div class="upcoming-notice"><div class="upcoming-copy"><p class="upcoming-label">${label}</p><h2>${esc(title)}</h2><p class="upcoming-description">${esc(description)}</p><a class="upcoming-calendar" href="/schedule/Schedule.html">전체 일정 보기 <span aria-hidden="true">→</span></a></div>${timing ? `<div class="upcoming-time">${timing}</div>` : ''}</div>`;
}
function formApplications() {
  const pending = (state.applications || []).filter(application => !application.playerId && !application.removedAt);
  const items = pending.map(application => `<div class="application row between">
    <div><strong>${esc(application.name)}</strong> / ${esc(application.nickname)}
      <p class="muted">${esc(application.timestamp)} · ${esc(application.position)} · 팀장 지원 ${esc(application.captain || '미기재')}</p>
      <p class="muted">본인 명의 계정 티어: ${esc(application.rank || '미기재')} · 실제 플레이 계정 티어: ${esc(application.playingRank || '미기재')}</p>
    </div>${btn('검토 후 수락', 'review-application', state.auction.status !== 'setup', false, `data-id="${application.id}"`)}
  </div>`).join('');
  return panel('구글폼 신청자 · 승인 대기', `
    <div class="actions">${btn('응답 새로 가져오기', 'sync-applications', !state.formSyncReady)}</div>
    ${state.formSyncReady ? '' : '<p class="muted">구글폼 응답 시트 연결 대기 중</p>'}
    ${items || '<p class="muted">승인 대기 중인 신청이 없습니다.</p>'}`);
}

const lanePaths = {
  TOP: 'M2 2h20l-5 5H7v10l-5 5z M10 10h5v5h-5z',
  JGL: 'M3 2l8 9L8 1l8 11-4 10-3-7-7-5 5 1z M22 4l-6 17 1-9z',
  MID: 'M2 2h10L8 6H6v2l-4 4z M22 22H12l4-4h2v-2l4-4z M2 17L17 2h5v5L7 22H2z',
  ADC: 'M22 22H2l5-5h10V7l5-5z M9 9h5v5H9z',
  SUP: 'M12 2l4 4-4 4-4-4z M1 6l7 2 3 4-4 6v-6H4z M23 6l-7 2-3 4 4 6v-6h3z M12 14l3 6-3 2-3-2z',
  ANY: 'M12 1l5 6H7z M12 23l-5-6h10z M1 12l6-5v10z M23 12l-6 5V7z M10 10h4v4h-4z'
};
function renderParticipants() {
  const participants = state.players;
  const list = participants.filter(p => p.approved && ((p.name || '').toLowerCase().includes(ui.search.toLowerCase()) || p.nickname.toLowerCase().includes(ui.search.toLowerCase()) ) && (!ui.position || p.position === ui.position));
  const tiers = Object.keys(state.tierPoints);
  list.sort((a, b) => tiers.indexOf(a.tier) - tiers.indexOf(b.tier)
    || (a.tier === '마스터' ? (b.lp ?? -1) - (a.lp ?? -1) : 0));
  $('#app').innerHTML = heading('참가자 정보', '운영진이 참가를 확정한 명단입니다.',
    isAdmin() ? btn('참가자 직접 추가', 'add-participant', state.auction.status !== 'setup', true) : '') +
    (isAdmin() ? formApplications() : '') +
    `<section class="panel stack"><div class="row">${field('닉네임 검색', 'player-search', input('player-search', 'search', `value="${esc(ui.search)}" placeholder="닉네임#태그"`))}${field('포지션', 'position-filter', select('position-filter', '<option value="">전체</option>' + preferenceOptions(ui.position)))}<span class="muted">표시 ${list.length}명</span></div><div class="table-wrap"><table><thead><tr><th>닉네임</th><th>티어</th><th>시즌 전적 (접수 마감일 기준)</th><th>주 / 부 포지션</th><th>지원 구분</th><th>팀 / 승인 상태</th>${isAdmin() ? '<th>관리</th>' : ''}</tr></thead><tbody>${list.map(p => `<tr><td>${playerLabel(p)}</td><td><div class="participant-rank">${tierEmblem(p.tier)}<span class="participant-tier">${esc(tierText(p))}</span></div></td><td>${seasonRecord(p)}</td>
      <td><span><svg class="lane-icon" aria-hidden="true" viewBox="0 0 24 24" fill="currentColor"><path d="${lanePaths[p.position]}"/></svg>${preferences[p.position]} / ${preferences[p.secondary]}</span></td>
      <td>${p.kind === 'captain' ? '<span class="captain-title"><svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor"><path d="M2 6l6 5 4-8 4 8 6-5-3 11H5zM5 19h14v2H5z"/></svg>팀장</span>' : '선수'}</td>
      <td>${!p.approved ? '<span class="gold">승인 대기</span>' : esc(teamName(p.teamId))}</td>${isAdmin() ? `<td><div class="participant-actions">${btn('수정', 'edit-participant', false, false, `data-id="${esc(p.id)}"`)}${state.auction.status === 'setup' && p.kind === 'player' && !p.teamId ? btn('팀장 지정', 'promote-captain', false, false, `data-id="${esc(p.id)}"`) : ''}${team(p.teamId)?.captainId === p.id ? btn('팀 이름 수정', 'rename-team', false, false, `data-id="${esc(p.teamId)}"`) : ''}
        ${state.auction.status === 'setup' ? btn('삭제', 'delete-participant', false, false, `data-id="${esc(p.id)}"`) : ''}
      </div></td>` : ''}</tr>`).join('')}</tbody></table></div></section>` +
    (isAdmin() ? panel('참가 승인', participants.filter(p => !p.approved).map(p => `<div class="application row between"><span>${esc(p.nickname)} · ${p.kind === 'captain' ? '팀장 지원 · ' + state.tierPoints[p.tier] + 'P' : '선수 지원'}</span>${btn('승인', 'approve', false, false, `data-id="${p.id}"`)}</div>`).join('') || '<p class="muted">승인 대기 중인 참가자가 없습니다.</p>') : '') +
    `<section class="panel points-panel ${ui.openEvents.has('tier-points') ? 'open' : ''}"><h2><button type="button" id="toggle-tier-points" data-action="toggle-event" data-id="tier-points" aria-expanded="${ui.openEvents.has('tier-points')}" aria-controls="tier-points">팀장 티어별 지급 포인트<span class="schedule-more"><span aria-hidden="true">⌄</span></span></button></h2><div class="schedule-details" id="tier-points"><div><div class="table-wrap"><table><thead><tr><th>티어</th><th>초기 포인트</th></tr></thead><tbody>${[['마스터',2000],['다이아 I~II',2100],['다이아 III~에메랄드 I',2200],['에메랄드 II~III',2250],['에메랄드 IV~플래티넘 II',2300],['플래티넘 III~골드 I',2400],['골드 II~실버 IV',2500]].map(([tier, points]) => `<tr><td>${esc(tier)}</td><td class="number gold">${points.toLocaleString()}P</td></tr>`).join('')}</tbody></table></div></div></div></section>`;
}
function auctionStatus() { return ({ setup: '명단 준비', published: '호명 순서 공개', running: '경매 진행 중', choosing: '선수의 팀 선택 대기', finished: '경매 종료' })[state.auction.status]; }
function lotMembers(id) {
  const pair = state.auction.pair;
  return (pair?.[0] === id ? pair : [id]).map(player).filter(Boolean);
}
function lotLabel(id, positions = false) {
  const lot = lotMembers(id);
  return lot.map(p => playerLabel(p) + (positions ? ' · ' + preferences[p.position] : '')).join(' + ')
    + (lot.length > 1 ? ' <strong class="gold">묶음</strong>' : '');
}
function renderAuction() {
  if (state.viewer.role === 'viewer') { $('#app').innerHTML = heading('선수 경매', '경매를 보려면 대회 계정으로 로그인하세요.', btn('대회 로그인', 'open-login')); return; }
  const a = state.auction, order = currentAuctionOrder(), nominee = player(order[a.index]), mine = team(state.viewer.teamId);
  const choosing = a.status === 'choosing';
  const nomineeVisible = a.status === 'running' || choosing;
  const lot = nominee ? lotMembers(nominee.id) : [];
  const paired = lot.length === 2;
  const canChoose = state.viewer.role === 'player' && lot.some(p => p.id === state.viewer.playerId);
  const rosterNow = mine ? members(mine.id) : [];
  const positionTaken = lot.some(p => p.position !== 'ANY' && rosterNow.some(m => m.position === p.position));
  const minimumBid = Math.max(50, a.amount + (a.leaders.includes(mine?.id) ? 50 : 0));
  const choicePanel = choosing ? panel('최고가 동률 · 선수의 팀 선택', `
    <p>${lotLabel(nominee.id)} · 최고가 ${a.amount.toLocaleString()}P</p>
    ${paired ? `<p>두 선수가 각자 로그인해 같은 팀을 선택하면 낙찰됩니다. 선택이 다르면 다시 선택할 수 있습니다.</p>
    <p class="muted">${lot.map(p => esc(p.nickname) + ' · ' + (a.choices?.[p.id] ? esc(teamName(a.choices[p.id])) : '선택 대기')).join(' / ')}</p>` : ''}
    <div class="actions">${a.leaders.map(id => btn(esc(teamName(id)) + (canChoose ? ' 선택' : ''), 'choose-auction-team', !canChoose, true,
      `data-team="${esc(id)}" data-player="${esc(nominee.id)}"`)).join('')}</div>
    <p class="muted">${paired ? '' : canChoose ? '팀을 선택하면 낙찰이 확정됩니다.' : '호명된 선수가 본인 PIN으로 로그인해 선택하면 경매가 이어집니다.'}</p>`) : '';
  const reason = a.status !== 'running' ? '경매가 시작되면 입찰할 수 있습니다.' : !mine ? '팀장으로 로그인하면 입찰할 수 있습니다.' : mine.points < minimumBid ? '사용 가능한 포인트가 부족합니다.' : positionTaken ? '이미 확보한 포지션이 있습니다.' : rosterNow.length + lot.length > 5 ? '팀 정원이 부족합니다.' : '';
  $('#app').innerHTML = heading('선수 경매', '사전 공지된 순서대로 진행합니다. 입찰 금액과 낙찰은 번복할 수 없습니다.', `<span class="badge">${auctionStatus()}${a.round ? ' · ' + a.round + '회차' : ''}</span>`) +
    `<div class="notice">팀장 티어별 포인트 · 50P 단위 · 최초 20초 / 입찰마다 10초 재설정 · 같은 포지션 영입 금지 · 낙찰 취소 불가</div>` + choicePanel +
    `<section class="desk">${panel('현재 호명 선수', `${nomineeVisible ? lot.map(p => `<div class="row">${tierEmblem(p.tier)}<div class="player-name">${playerLabel(p)}</div></div>
      <p class="gold">${esc(tierText(p))} · ${preferences[p.position]}</p>
      <p class="muted">이번 시즌 전적 <strong class="gold">${seasonRecord(p)}</strong></p>`).join('') : a.status === 'finished' ? '모든 선수 호명 완료' : '경매 시작 대기'}
      ${paired && nomineeVisible ? '<p class="gold">묶음 경매 · 두 선수 합산 금액으로 입찰</p>' : ''}<div class="row between"><span class="muted">남은 시간</span><strong class="timer" data-countdown="${a.deadline || ''}">—</strong></div><div class="progress"><span id="auction-progress"></span></div><p class="muted">최고가가 한 팀이면 자동 낙찰, 동률이면 ${paired ? '두 선수가 같은 팀을 선택해야 합니다.' : '선수가 팀을 선택합니다.'}</p>`)}
    ${panel('입찰 데스크', `<div class="row between"><span class="muted">최고 입찰</span><span class="gold">${a.leaders.length ? a.leaders.map(id => esc(teamName(id))).join(' / ') : '입찰 없음'}</span></div><div class="big-number number">${a.amount.toLocaleString()}P</div><p class="muted">${mine ? esc(mine.name) + ' · 잔여 ' + mine.points + 'P' : '입찰 권한: 해당 팀장'}</p><form id="bid-form" class="stack" data-player="${esc(nominee?.id || '')}" data-round="${a.round || 1}">${field('입찰 금액 (50P 단위)', 'bid-amount', input('bid-amount', 'number', `min="${minimumBid}" max="${mine?.points ?? 0}" step="50" value="${ui.bid ?? a.amount + 50}" required ${reason ? 'disabled' : ''}`))}<div class="actions">${a.amount && !a.leaders.includes(mine?.id) ? btn('최고가와 같은 금액', 'bid-increment', !!reason, false, 'data-value="0"') : ''}${[50, 100, 200].map(n => btn('+' + n + 'P', 'bid-increment', !!reason, false, `data-value="${n}"`)).join('')}</div><button class="btn primary" ${reason ? 'disabled' : ''}>입찰하기</button><p class="muted">${esc(reason || '입력 실수도 번복할 수 없습니다. 금액을 확인한 뒤 제출하세요.')}</p></form>`)}
    ${panel('진행 안내', `<p class="muted">${a.status !== 'setup' ? '공개한 순서대로 경매를 진행합니다.' : a.preview ? '미리 추첨한 순서를 공개하고 경매를 시작합니다.' : '운영자가 명단을 승인한 뒤 무작위 호명 순서를 공개하고 경매를 시작합니다.'}</p><div class="stack">${btn(a.status !== 'setup' ? '순서 공개 완료' : a.preview ? '추첨 순서 공개' : '랜덤 순서 추첨·공개', 'publish-order', !isAdmin() || a.status !== 'setup')}${btn('경매 시작', 'start-auction', !isAdmin() || a.status !== 'published', true)}${isAdmin() ? btn('선수 PIN 관리', 'open-player-pin') : ''}<a href="/teams/Teams.html" class="btn">팀 명단·라인 스왑</a></div><p class="muted">한 바퀴가 끝나면 유찰 선수만 최초 공개 순서대로 다시 경매합니다. 포인트는 남은 금액을 그대로 사용합니다.</p>`)}</section>` +
    panel((a.round || 1) > 1 ? a.round + '회차 재경매 순서' : a.preview ? '호명 순서 미리보기' : '사전 공개 호명 순서', (order.length || a.preview?.length) ? `<ol class="order-list">${(order.length ? order : a.preview).map((id, i) => `<li class="${i === a.index && nomineeVisible ? 'current' : i < a.index ? 'past' : ''}">${lotLabel(id, true)}</li>`).join('')}</ol>` : '<p class="muted">운영자가 순서를 공개하면 모든 참가자가 여기서 확인할 수 있습니다.</p>') +
    `<section><h2 style="margin-bottom:16px">팀별 예산과 명단</h2>${teamCards()}</section>` +
    panel('진영 선택 우선권', priorityInfo()) +
    (a.passed.length ? panel('유찰 선수', `<p class="muted">${a.passed.map(id => lotLabel(id)).join(' / ')}</p><p class="muted">미낙찰 선수는 다음 회차에도 재경매합니다. 낙찰된 선수는 재경매 명단에서 제외합니다.</p>`) : '') +
    panel('입찰·낙찰 기록', a.history.length ? `<div class="table-wrap"><table><thead><tr><th>구분</th><th>선수</th><th>팀</th><th>금액</th><th>접수 시각</th></tr></thead><tbody>${a.history.slice(0, 40).map(h => `<tr><td class="gold">${esc(h.type)}${h.round ? ' · ' + h.round + '회차' : ''}</td><td>${h.playerId ? lotLabel(h.playerId) : esc(h.description || '—')}</td><td>${h.teamId ? esc(teamName(h.teamId)) : '—'}</td><td>${h.amount || 0}P</td><td>${new Date(h.at).toLocaleTimeString('ko-KR', { timeZone: 'Asia/Seoul' })}</td></tr>`).join('')}</tbody></table></div>` : '<p class="muted">아직 입찰 기록이 없습니다.</p>');
}
function renderTeams() {
  const a = state.auction;
  const swappable = a.status === 'finished' && !state.swapLocked && !state.tournamentStarted;
  $('#app').innerHTML = heading('팀 정보', state.tournamentStarted ? '대회 진행 중 · 포지션 최종 확정' : a.status === 'finished' ? state.swapLocked ? '포지션 최종 확정 · 대회 종료까지 변경 불가' : '경매 종료 · 20분 동안 팀 내 포지션 교환 가능' : '경매에서 영입한 선수들이 팀 명단에 반영됩니다.', `<span class="badge">${state.tournamentStarted ? '대회 진행 중' : '팀 구성 단계'}</span>`) +
    `<div class="notice">${a.status === 'finished' ? `라인 스왑 ${state.swapLocked ? '종료' : '남은 시간 <strong data-countdown="' + a.swapDeadline + '"></strong>'}` : '라인 스왑은 전체 경매 종료 직후부터 20분간 열립니다.'}${priorityInfo()}</div>` + teamCards() +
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
  const lot = nominee ? lotMembers(nominee.id) : [];
  const paired = lot.length === 2;
  const canChoose = state.viewer.role === 'player' && lot.some(p => p.id === state.viewer.playerId);
  const rosterNow = mine ? members(mine.id) : [];
  const positionTaken = lot.some(p => p.position !== 'ANY' && rosterNow.some(m => m.position === p.position));
  const used = privateStage ? (side ? g.bans[side] : []) : [...g.bans.BLUE, ...g.bans.RED, ...g.actions.map(a => a.championId)];
  const restricted = s.forbidden[side] || [];
  const candidates = champions.filter(c => (ui.championPosition === 'all' || c.positions.includes(ui.championPosition)) && (c.name.toLowerCase().includes(ui.championSearch.toLowerCase()) || c.id.toLowerCase().includes(ui.championSearch.toLowerCase())));
  const chosen = side ? ui.privateBans[side] : [];
  const status = privateStage ? '양 팀 밴 5개 비공개 선택 · 양 팀 확정 후 동시 공개' : g.phase === 'complete' ? '밴픽 완료 · 운영자 경기 결과 입력 대기' : (side === 'BLUE' ? '블루' : '레드') + ' 팀 차례 · ' + (s.step?.label || '');
  html += `<div class="row between"><div class="row"><span class="badge">${labelMode(s.mode)}</span><span class="muted">${s.bestOf}판 ${Math.ceil(s.bestOf / 2)}선승제 · ${s.games.length}세트</span></div></div>${priorityInfo()}<div class="draft-status">${status}</div>`;
  html += `<section class="draft-desk">${sideBoard('BLUE')}<section class="panel draft-center stack">${privateStage && isAdmin() ? field('조작할 진영 (운영자)', 'admin-side', select('admin-side', options([['BLUE', '블루 진영'], ['RED', '레드 진영']], ui.adminSide))) : ''}${field('챔피언 검색', 'champion-search', input('champion-search', 'search', `value="${esc(ui.championSearch)}" placeholder="챔피언 이름 검색"`))}<div class="actions" role="group" aria-label="챔피언 라인 필터">${[['all','전체'],['top','탑'],['jungle','정글'],['mid','미드'],['adc','원딜'],['support','서포터']].map(([id, label]) => `<button type="button" class="btn small ${ui.championPosition === id ? 'primary' : ''}" data-action="champion-position" data-position="${id}" aria-pressed="${ui.championPosition === id}">${label}</button>`).join('')}</div><div class="champion-grid">${candidates.map(c => {
    const selected = privateStage ? chosen.includes(c.id) : ui.selected === c.id;
    const disabled = !canChoose || used.includes(c.id) || restricted.includes(c.id);
    return `<button class="champion ${selected ? 'selected' : ''}" type="button" data-action="choose-champion" data-id="${c.id}" ${disabled ? 'disabled' : ''} title="${esc(c.name)}${restricted.includes(c.id) ? ' · 피어리스 사용 제한' : used.includes(c.id) ? ' · 이미 사용됨' : ''}" aria-label="${esc(c.name)}${restricted.includes(c.id) ? ' · 피어리스 제한' : ''}" aria-pressed="${selected}"><img src="${esc(c.image)}" alt="" loading="lazy"><span>${esc(c.name)}</span></button>`;
  }).join('')}</div>${privateStage ? `<p class="muted">${side ? (side === 'BLUE' ? '블루' : '레드') + ' 선택: ' + chosen.map(id => esc(champ(id)?.name)).join(', ') + ' (' + chosen.length + '/5)' : '관전 중 · 밴 목록은 양 팀 확정 전까지 공개되지 않습니다.'}</p>${btn('선택한 5개 밴 확정', 'confirm-private', !canChoose || chosen.length !== 5, true)}` : `<p class="muted">선택: ${esc(champ(ui.selected)?.name || '없음')} · 피어리스 제한 ${restricted.length}명</p>${btn(s.step?.type === 'BAN' ? '밴 확정' : '픽 확정', 'confirm-choice', !canChoose || !ui.selected, true)}`}<p class="muted">${state.viewer.role === 'viewer' ? '관전자에게는 밴픽 조작 권한이 없습니다.' : !canChoose ? '상대 팀의 차례이거나 선택을 확정한 상태입니다.' : '확정 후 실수 처리는 운영자에게 요청하세요.'}</p></section>${sideBoard('RED')}</section>`;
  if (g.phase === 'complete' && isAdmin()) html += panel('세트 결과 입력', `<p class="muted">승리 팀을 확정하면 다음 세트로 진행하며, 선승 수에 도달하면 시리즈가 종료됩니다.</p><div class="actions">${btn(esc(teamName(s.BLUE)) + ' 승리', 'set-winner', false, true, 'data-side="BLUE"')}${btn(esc(teamName(s.RED)) + ' 승리', 'set-winner', false, false, 'data-side="RED"')}</div>`);
  if (s.games.length > 1) html += panel('이전 세트 픽 기록', s.games.slice(0, -1).map((previous, i) => `<p class="muted">${i + 1}세트 · ${['BLUE', 'RED'].map(v => esc(teamName(s[v])) + ': ' + previous.actions.filter(a => a.type === 'PICK' && a.side === v).map(a => esc(champ(a.championId)?.name)).join(', ')).join(' / ')}</p>`).join(''));
  $('#app').innerHTML = html;
}
function eventDetails(event) {
  return `<p>${esc(event.start.slice(0, 16).replace('T', ' '))}${event.end ? ' ~ ' + esc(event.end.slice(0, 16).replace('T', ' ')) : ' 시작'} KST</p>
        ${event.bestOf ? `<p class="gold">${event.bestOf}판 ${Math.ceil(event.bestOf / 2)}선승제</p>` : ''}
        ${event.details ? `<p>${esc(event.details)}</p>` : ''}
        ${event.teamA && event.teamB ? `<p>${esc(teamName(event.teamA))} vs ${esc(teamName(event.teamB))}</p><a class="btn" href="/results/Results.html#${esc(event.id)}">경기 결과 보기</a>` : event.kind === '대회' || event.kind === '스크림' ? '<p class="muted">대진은 팀 확정 후 안내합니다.</p>' : ''}`;
}
function scheduleItem(event) {
  const open = ui.openEvents.has(event.id);
  const date = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', weekday: 'short' }).format(new Date(event.start.slice(0, 10) + 'T00:00:00+09:00'));
  return `<article class="schedule-item ${open ? 'open' : ''}" data-event="${esc(event.id)}"><h3><button type="button" id="toggle-${esc(event.id)}" data-action="toggle-event" data-id="${esc(event.id)}" aria-expanded="${open}" aria-controls="details-${esc(event.id)}"><time datetime="${esc(event.start)}">${esc(date)}</time><span>${esc(event.title)}</span><span class="schedule-more">세부사항 <span aria-hidden="true">⌄</span></span></button></h3><div class="schedule-details" id="details-${esc(event.id)}"><div>${eventDetails(event)}</div></div></article>`;
}
function openScheduleStage() {
  const stage = { '#qualifier': ['season1-qualifier'], '#finals': ['season1-quarterfinal', 'season1-semifinal', 'season1-final'] }[location.hash];
  const events = stage ? state.events.filter(event => stage.includes(event.id)) : [];
  if (!events.length) return;
  events.forEach(event => ui.openEvents.add(event.id));
  [ui.year, ui.month] = [Number(events[0].start.slice(0, 4)), Number(events[0].start.slice(5, 7)) - 1];
  render();
  const target = document.getElementById('toggle-' + events[0].id);
  target.focus({ preventScroll: true });
  target.scrollIntoView({ block: 'start' });
}
function renderSchedule() {
  const y = ui.year, m = ui.month, today = new Date(now() + 9 * 3600000).toISOString().slice(0, 10), first = new Date(y, m, 1).getDay(), days = new Date(y, m + 1, 0).getDate();
  const eventDate = e => e.start.slice(0, 10);
  const monthEvents = [...state.events].filter(e => e.start.startsWith(`${y}-${String(m + 1).padStart(2, '0')}`)).sort((a, b) => a.start.localeCompare(b.start));
  const mobileAgenda = `<div class="mobile-agenda">${monthEvents.length ? monthEvents.map(e => `<button type="button" class="agenda-event" data-action="schedule-details" data-id="${esc(e.id)}"><time datetime="${esc(e.start)}">${Number(e.start.slice(8, 10))}일 <span>${e.start.slice(11, 16)}</span></time><span>${esc(e.title)}</span></button>`).join('') : '<p class="muted">이번 달에는 등록된 일정이 없습니다.</p>'}</div>`;
  const cells = Array.from({ length: Math.ceil((first + days) / 7) * 7 }, (_, i) => {
    const day = i - first + 1;
    if (day < 1 || day > days) return '<div class="day empty"></div>';
    const date = y + '-' + String(m + 1).padStart(2, '0') + '-' + String(day).padStart(2, '0');
    return `<div class="day ${date === today ? 'today' : ''}"><time datetime="${date}">${day}</time>${state.events.filter(e => eventDate(e) === date).map(e => {
      const label = e.kind === '접수' || (e.kind === '스크림' && e.title.endsWith('스크림')) || ['season1-contact-open', 'season1-contact-close'].includes(e.id) ? `${e.start.slice(11, 16)} ${esc(e.title)}`
        : `${e.start.slice(11, 16)} ${esc(e.kind)}<br>${esc(e.title)}`;
      return `<button type="button" class="calendar-event" data-action="schedule-details" data-id="${esc(e.id)}">${label}</button>`;
    }).join('')}</div>`;
  }).join('');
  $('#app').innerHTML = heading('일정 달력', '2026년 12월~2027년 1월 · 한국 시간 기준 · 일정을 누르면 세부사항을 확인할 수 있습니다.') + panel(`${y}년 ${m + 1}월`, `<div class="actions" style="margin-bottom:18px">${btn('이전 달', 'prev-month')}${btn('오늘', 'today-month')}${btn('다음 달', 'next-month')}</div><div class="calendar">${['일', '월', '화', '수', '목', '금', '토'].map(x => '<div class="weekday">' + x + '</div>').join('')}${cells}</div>${mobileAgenda}`) +
    (state.scheduleNotes?.length ? panel('참가 및 일정 안내', `<ul class="rules-list">${state.scheduleNotes.map(note => `<li>${esc(note)}</li>`).join('')}</ul>`) : '') +
    panel('등록된 일정', state.events.length ? `<div class="schedule-list">${[...state.events].sort((a, b) => a.start.localeCompare(b.start)).map(scheduleItem).join('')}</div>` : '<p class="muted">등록된 일정이 없습니다.</p>') +
    (isAdmin() ? panel('일정 등록', `<form id="event-form" class="form-grid">${field('일정 제목', 'event-title', input('event-title', 'text', 'required maxlength="80"'))}${field('구분', 'event-kind', select('event-kind', '<option>대회</option><option>스크림</option>'))}${field('시작 일시 (한국 시간)', 'event-start', input('event-start', 'datetime-local', 'required'))}${field('시리즈 방식', 'event-bestof', select('event-bestof', '<option value="3">3판 2선승제</option><option value="5">5판 3선승제</option>'))}${field('팀 A', 'event-team-a', select('event-team-a', teamOptions(state.teams[0]?.id)))}${field('팀 B', 'event-team-b', select('event-team-b', teamOptions(state.teams[1]?.id)))}<button class="btn primary full">일정 등록</button></form>`) : '');
}
function resultStatInputs(person) {
  return ['kills', 'deaths', 'assists', 'cs'].map((field, index) => `<td><input class="input" data-stat="${field}" type="number" min="0" max="1000000" aria-label="${esc(person.nickname)} ${['킬', '데스', '어시스트', 'CS'][index]}" placeholder="미등록"></td>`).join('');
}
function resultChampionInput(ids = []) {
  return `<input class="input" data-result-champions list="result-champion-list" maxlength="200" aria-label="사용 챔피언" placeholder="예: 마스터 이, 사일러스" value="${esc(ids.map(id => champ(id)?.name || id).join(', '))}">`;
}
function readResultChampions(input) {
  if (!input.value.trim()) return [];
  return input.value.split(/[,，]/).map(value => {
    const name=value.trim(), champion=champions.find(c=>c.name===name || c.id.toLowerCase()===name.toLowerCase());
    if (!champion) throw new Error('챔피언 이름을 확인하세요: ' + name);
    return champion.id;
  });
}
function resultPlayerLabel(person, ids = []) {
  const portraits=ids.map(id=>champ(id)).filter(Boolean);
  return `<span class="result-player">${portraits.length ? `<span class="result-champions ${portraits.length > 1 ? 'multiple' : ''}">${portraits.map(c=>`<img src="${esc(c.image)}" alt="${esc(c.name)}" title="${esc(c.name)}" loading="lazy">`).join('')}</span>` : ''}${playerLabel(person)}</span>`;
}
function resultPosition(row) {
  const person=row?.snapshot || player(row?.playerId);
  return row?.position === undefined ? person?.position : row.position;
}
function resultNumber(value) {
  return value == null ? '—' : `<span data-result-number="${value}">${value.toLocaleString()}</span>`;
}
function resultComparePlayer(row, side, maxDamage) {
  if (!row) return `<div class="result-side result-side-${side} result-side-empty"><span class="muted">선수 정보 없음</span></div>`;
  const person=row.snapshot || player(row.playerId);
  return `<article class="result-side result-side-${side}" data-result-player-id="${esc(row.playerId)}">
    <div class="result-identity">${resultPlayerLabel(person, row.championIds)}</div>
    <div class="result-kda number"><span class="result-mobile-label">K / D / A</span><span>${['kills','deaths','assists'].map(field=>resultNumber(row[field])).join(' / ')}</span></div>
    <div class="result-farm number"><span><small>골드</small> ${resultNumber(row.gold)}</span><span><small>CS</small> ${resultNumber(row.cs)}</span></div>
    <div class="result-damage number"><span class="result-mobile-label">딜량</span>${resultNumber(row.damage)}<div class="metric-bar"><span data-result-bar="${100 * (row.damage || 0) / maxDamage}" style="width:${100 * (row.damage || 0) / maxDamage}%"></span></div></div>
  </article>`;
}
function resultStatsTable(result) {
  const event=state.events.find(event=>event.id===result.eventId);
  const teamOf=row=>(row.snapshot || player(row.playerId))?.teamId;
  const positionRank=row=>Object.keys(pos).indexOf(resultPosition(row));
  const left=result.stats.filter(row=>teamOf(row)===event.teamA).sort((a,b)=>(positionRank(a)<0 ? 5 : positionRank(a))-(positionRank(b)<0 ? 5 : positionRank(b)));
  const remaining=result.stats.filter(row=>teamOf(row)===event.teamB);
  const pairs=left.map(row=>{
    const position=resultPosition(row);
    const index=position ? remaining.findIndex(other=>resultPosition(other)===position) : -1;
    return { left:row, right:index<0 ? null : remaining.splice(index,1)[0] };
  });
  for (const pair of pairs) if (!pair.right) pair.right=remaining.shift() || null;
  for (const row of remaining) pairs.push({left:null,right:row});
  const maxDamage=Math.max(1,...result.stats.map(row=>row.damage || 0));
  const teamHeading=(teamId,score,won,side)=>`<div class="result-team-heading result-team-${side}"><div><strong>${esc(teamName(teamId))}</strong><span>${won ? '승리' : '패배'}</span></div><b class="number">${score}</b></div>`;
  return `<p class="muted">시리즈 누적 통계 · 포지션별 비교</p><div class="result-comparison">
    <div class="result-matchup">${teamHeading(event.teamA,result.scoreA,result.scoreA>result.scoreB,'left')}<span class="result-versus">VS</span>${teamHeading(event.teamB,result.scoreB,result.scoreB>result.scoreA,'right')}</div>
    <div class="result-column-headings"><div><span>선수</span><span>K / D / A</span><span>골드 · CS</span><span>딜량</span></div><span>포지션</span><div><span>딜량</span><span>골드 · CS</span><span>K / D / A</span><span>선수</span></div></div>
    ${pairs.map(pair=>{
      const l=resultPosition(pair.left),r=resultPosition(pair.right);
      const label=l===r ? pos[l] || '—' : (pos[l] || '—') + ' / ' + (pos[r] || '—');
      return `<div class="result-duel-row">${resultComparePlayer(pair.left,'left',maxDamage)}<span class="result-position">${esc(label)}</span>${resultComparePlayer(pair.right,'right',maxDamage)}</div>`;
    }).join('')}
  </div>`;
}
function renderResults() {
  const openResults=new Set([...document.querySelectorAll('.result-card')].filter(card=>card.querySelector('details')?.open).map(card=>card.id));
  const pending = state.events.filter(e => e.teamA && e.teamB && !state.results.some(r => r.eventId === e.id));
  const selectedEvent = pending.find(e => e.id === ui.resultEvent) || pending[0];
  const statsPlayers = selectedEvent ? state.players.filter(p => [selectedEvent.teamA, selectedEvent.teamB].includes(p.teamId)) : [];
  $('#app').innerHTML = heading('대회·스크림 결과', '경기 스코어와 선수별 딜량·골드를 확인하세요.') + `<datalist id="result-champion-list">${champions.map(c=>`<option value="${esc(c.name)}"></option>`).join('')}</datalist>` +
    (state.results.length ? state.results.map(r => {
      const e = state.events.find(e => e.id === r.eventId);
      const winner = r.scoreA > r.scoreB ? e.teamA : e.teamB, loser = r.scoreA > r.scoreB ? e.teamB : e.teamA;
      return `<section class="panel result-card" id="${esc(e.id)}"><div class="result-summary"><p class="muted">${esc(e.start.slice(0,16).replace('T',' '))} KST</p><h2>${esc(e.title)}</h2><p class="player-name"><span class="blue">승</span> ${esc(teamName(winner))} <span class="muted">VS</span> ${esc(teamName(loser))} <span class="red">패</span></p><p>경기 시간 ${r.durationSeconds ? durationText(r.durationSeconds) : '미등록'}</p></div><details class="result-details"><summary class="btn small">세부내용 <span aria-hidden="true">▾</span></summary><div class="result-detail-content">${resultStatsTable(r)}${isAdmin() ? `<div class="actions">${btn('챔피언·포지션 수정', 'edit-result-roster', false, false, `data-id="${esc(r.id)}"`)}</div>` : ''}</div></details></section>`;
    }).join('') : '<div class="panel empty-state">등록된 경기 결과가 없습니다. 일정 등록 후 운영자가 결과를 입력할 수 있습니다.</div>') +
    (isAdmin() && selectedEvent ? panel('결과 입력', `<form id="result-form" class="stack">${resultImageUpload()}${field('등록된 경기', 'result-event', select('result-event', options(pending.map(e => [e.id, e.title + ' / ' + e.kind]), selectedEvent.id)))}<div class="two-col">${field(esc(teamName(selectedEvent.teamA)) + ' 승리 세트 수', 'score-a', input('score-a', 'number', `required min="0" max="${Math.ceil(selectedEvent.bestOf / 2)}" value="0"`))}${field(esc(teamName(selectedEvent.teamB)) + ' 승리 세트 수', 'score-b', input('score-b', 'number', `required min="0" max="${Math.ceil(selectedEvent.bestOf / 2)}" value="0"`))}</div>${field('시리즈 총 경기 시간 (분:초)', 'result-duration', input('result-duration', 'text', 'placeholder="예: 95:30" inputmode="numeric"'))}<p class="muted">선수별 시리즈 누적 딜량과 골드를 입력하세요.</p><div class="table-wrap"><table><thead><tr><th>팀 / 선수 · 사용 챔피언</th><th>포지션</th><th>딜량</th><th>골드</th><th>킬</th><th>데스</th><th>어시스트</th><th>CS</th></tr></thead><tbody>${statsPlayers.map(p => `<tr data-player="${p.id}"><td>${esc(teamName(p.teamId))}<br>${playerLabel(p)}${resultChampionInput()}</td><td><select class="input" data-result-position aria-label="${esc(p.nickname)} 경기 포지션"><option value="">미등록</option>${positionOptions(p.position)}</select></td><td><input class="input" id="damage-${p.id}" data-stat="damage" type="number" min="0" max="100000000" required aria-label="${esc(p.nickname)} 딜량"></td><td><input class="input" id="gold-${p.id}" data-stat="gold" type="number" min="0" max="100000000" required aria-label="${esc(p.nickname)} 골드"></td>${resultStatInputs(p)}</tr>`).join('')}</tbody></table></div><button class="btn primary">경기 결과 저장</button></form>`) : isAdmin() ? '<p class="muted">결과를 입력할 일정이 없습니다. 일정 달력에서 먼저 등록하세요.</p>' : '');
  document.querySelectorAll('.result-card').forEach(card=>{if(openResults.has(card.id)) card.querySelector('details').open=true;});
}
function animateResultStats(details) {
  cancelAnimationFrame(details.countupFrame);
  const numbers = [...details.querySelectorAll('[data-result-number]')];
  const bars = [...details.querySelectorAll('[data-result-bar]')];
  const paint = progress => {
    numbers.forEach(element => {
      element.textContent = Math.round(Number(element.dataset.resultNumber) * progress).toLocaleString();
    });
    bars.forEach(element => { element.style.width = Number(element.dataset.resultBar) * progress + '%'; });
  };
  if (!details.open || matchMedia('(prefers-reduced-motion: reduce)').matches) { paint(1); return; }
  paint(0);
  const started = performance.now();
  const frame = time => {
    if (!details.isConnected || !details.open) return;
    const progress = Math.min(1, (time - started) / 800);
    paint(1 - (1 - progress) ** 3);
    if (progress < 1) details.countupFrame = requestAnimationFrame(frame);
  };
  details.countupFrame = requestAnimationFrame(frame);
}
document.addEventListener('toggle', event => {
  if (event.target.matches('.result-details')) animateResultStats(event.target);
}, true);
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

const scrimMetrics = [
  ['games','Games','경기 수',0],['winRate','Win%','경기 승률',1,'%'],['kda','KDA','누적 KDA',2],
  ['avgKills','Avg. Kills','평균 킬',1],['avgDeaths','Avg. Deaths','평균 데스',1],['avgAssists','Avg. Assists','평균 어시스트',1],
  ['kp','KP%','킬 관여율',1,'%'],['gpm','GPM','분당 골드',0],['dpm','DPM','분당 딜량',0],['dpg','DPG','골드당 딜량',2],
  ['damageShare','DMG%','팀 내 딜 비중',1,'%'],['avgCs','Avg. CS','평균 CS',1],['csm','CSM','분당 CS',1]
];
function renderScrim() {
  const f=ui.scrim;
  const today=new Date(now()+9*3600000).toISOString().slice(0,10);
  const from=f.period==='custom' ? f.from : f.period==='3days' ? new Date(now()+9*3600000-2*86400000).toISOString().slice(0,10) : '';
  const to=f.period==='custom' ? f.to : f.period==='3days' ? today : '';
  const data=buildScrimStats(state,{from,to,limit:f.period==='last5'?5:f.period==='last10'?10:0,position:f.tab==='players'?f.position:'',teamId:f.team});
  const teamTab=f.tab==='teams';
  const columns=teamTab ? scrimMetrics.filter(([id])=>!['kp','damageShare'].includes(id)) : scrimMetrics;
  const source=teamTab ? data.teams : data.players;
  const query=f.search.trim().toLowerCase();
  const rows=sortScrimRows(source.filter(row=>row.games >= (Number(f.minimum)||1) && [row.name,row.team].some(value=>value?.toLowerCase().includes(query))),f.sort,f.direction);
  const values=new Map(columns.map(([id])=>[id,rows.map(row=>row[id]).filter(value=>value!=null)]));
  const format=(value,decimals=1,suffix='')=>value==null?'—':value===Infinity?'Perfect':value.toLocaleString('ko-KR',{minimumFractionDigits:decimals,maximumFractionDigits:decimals})+suffix;
  const cell=(row,[id,,label,decimals,suffix])=>{
    const value=row[id],pool=values.get(id);
    let style='';
    if(f.heat && value!=null && pool.length>1){
      const lower=pool.filter(other=>other<value).length,equal=pool.filter(other=>other===value).length;
      let rank=(lower+(equal-1)/2)/(pool.length-1);
      if(id==='avgDeaths')rank=1-rank;
      style=`background-color:${rank>=.5 ? `rgba(244,197,66,${(rank-.5)*.34})` : `rgba(105,166,255,${(.5-rank)*.34})`}`;
    }
    return `<td class="number" style="${style}" title="${esc(label)}">${format(value,decimals,suffix)}</td>`;
  };
  const tabs=[['players','선수 지표'],['teams','팀 지표']].map(([id,label])=>`<button type="button" data-action="scrim-tab" data-value="${id}" role="tab" aria-selected="${f.tab===id}">${label}</button>`).join('');
  const periods=[['all','전체 기간'],['3days','최근 3일'],['last5','최근 5기록'],['last10','최근 10기록'],['custom','직접 설정']].map(([id,label])=>`<button type="button" class="btn small ${f.period===id?'primary':''}" data-action="scrim-period" data-value="${id}" aria-pressed="${f.period===id}">${label}</button>`).join('');
  const positions=[['','전체'],...Object.entries(pos)].map(([id,label])=>`<button type="button" class="btn small ${f.position===id?'primary':''}" data-action="scrim-position" data-value="${id}" aria-pressed="${f.position===id}">${label}</button>`).join('');
  $('#app').innerHTML=`<section class="scrim-summary"><div><span class="gold">전낳대 SEASON ${state.season || 1}</span><h1>스크림 지표</h1><p class="muted">${data.to ? data.to+' 기록까지' : '스크림 결과 등록 후 자동 집계됩니다.'}</p></div><dl><div><dt>집계 경기</dt><dd>${data.sets}<small>경기</small></dd></div><div><dt>등록 결과</dt><dd>${data.records}<small>건</small></dd></div><div><dt>출전 선수</dt><dd>${data.players.length}<small>명</small></dd></div></dl></section>
    <div class="scrim-tabs" role="tablist" aria-label="지표 구분">${tabs}</div>
    <section class="panel scrim-filters" aria-label="집계 조건"><div class="actions">${periods}</div>
      ${f.period==='custom'?`<div class="two-col">${field('시작 날짜','scrim-from',input('scrim-from','date',`value="${esc(f.from)}"`))}${field('종료 날짜','scrim-to',input('scrim-to','date',`value="${esc(f.to)}"`))}</div>`:''}
      <p class="muted">${data.from ? data.from+' ~ '+data.to+' · 한국 시간 기준' : '선택한 기간에 등록된 스크림 기록이 없습니다.'}</p>
      ${from && to && from>to?'<p class="error">시작 날짜를 종료 날짜보다 앞서 선택하세요.</p>':''}
    </section>
    <section class="panel scrim-data"><div class="scrim-data-top">${!teamTab?`<div class="actions" aria-label="포지션 필터">${positions}</div>`:'<h2>팀별 스크림 지표</h2>'}
      <div class="scrim-search">${field('팀','scrim-team',select('scrim-team','<option value="">전체 팀</option>'+teamOptions(f.team)))}${field(teamTab?'팀 검색':'선수·팀 검색','scrim-search',input('scrim-search','search',`value="${esc(f.search)}" placeholder="${teamTab?'팀 이름':'이름 또는 닉네임'}"`))}</div></div>
      <div class="scrim-table-tools"><span class="muted">표시 ${rows.length}${teamTab?'팀':'명'}</span><label class="scrim-heat"><input id="scrim-heat" type="checkbox" ${f.heat?'checked':''}> 상대 색상</label><span class="scrim-legend">낮음 <i></i> 높음 · 데스는 낮을수록 상위</span>
        ${field('최소 경기','scrim-minimum',input('scrim-minimum','number',`min="1" max="9999" value="${esc(f.minimum)}"`))}
        ${field('정렬 지표','scrim-sort',select('scrim-sort',options([['name',teamTab?'팀 이름':'선수 이름'],...(!teamTab?[['team','팀'],['position','포지션']]:[]),...columns.map(([id,title,label])=>[id,title+' · '+label])],f.sort)))}
        ${field('정렬 방향','scrim-direction',select('scrim-direction',options([['desc','내림차순'],['asc','오름차순']],f.direction)))}
      </div>
      ${!rows.length?`<p class="scrim-empty muted" role="status">${data.records?'필터 조건에 맞는 기록이 없습니다.':'아직 집계할 스크림 결과가 없습니다. 경기 결과가 등록되면 여기에 자동으로 표시됩니다.'}</p>`:''}
      <div class="table-wrap scrim-table-wrap" ${rows.length?'':'hidden'} tabindex="0" role="region" aria-label="${teamTab?'팀별':'선수별'} 스크림 지표"><table class="scrim-table"><thead><tr><th class="scrim-name"><button type="button" data-action="scrim-sort" data-value="name">${teamTab?'팀':'선수'}</button></th>${!teamTab?'<th>팀</th><th>포지션</th>':''}${columns.map(([id,title,label])=>`<th aria-sort="${f.sort===id?(f.direction==='asc'?'ascending':'descending'):'none'}"><button type="button" data-action="scrim-sort" data-value="${id}">${title}${f.sort===id?(f.direction==='asc'?' ↑':' ↓'):''}<small>${label}</small></button></th>`).join('')}</tr></thead><tbody>
        ${rows.length?rows.map(row=>`<tr><th scope="row" class="scrim-name">${teamTab?esc(row.name):playerLabel(row.person)}</th>${!teamTab?`<td>${esc(row.team)}</td><td>${esc(row.position.split(' / ').map(id=>pos[id] || '—').join(' / ') || '—')}</td>`:''}${columns.map(column=>cell(row,column)).join('')}</tr>`).join(''):`<tr><td colspan="${columns.length+(teamTab?1:3)}" class="empty-state">${data.records?'필터 조건에 맞는 기록이 없습니다.':'아직 집계할 스크림 결과가 없습니다. 경기 결과가 등록되면 여기에 자동으로 표시됩니다.'}</td></tr>`}
      </tbody></table></div>
      <p class="muted scrim-footnote">한 판을 1경기로 집계하며 경기 승률과 평균은 경기 기준입니다. 최근 N기록은 결과 등록 건수 기준입니다. DPM·GPM·CSM은 경기 시간을 반영합니다. 미등록 수치는 —로 표시하며, KP·팀 내 딜 비중은 팀원 5명의 기록이 확인된 경우만 계산합니다.</p>
    </section>`;
}

function render() {
  const active = document.activeElement, activeId = active?.id, selection = active?.selectionStart;
  const values = new Map(page==='scrim' ? [] : [...document.querySelectorAll('#app input[id],#app select[id],#app textarea[id]')].filter(el => el.type !== 'file').map(el => [el.id, el.value]));
  header();
  ({ home: renderHome, participants: renderParticipants, auction: renderAuction, teams: renderTeams, draft: renderDraft, schedule: renderSchedule, results: renderResults, scrim: renderScrim })[page]?.();
  if (page === 'participants') {
    const table = document.querySelector('#app table');
    table.classList.add('participant-table');
    const labels = [...table.querySelectorAll('th')].map(cell => cell.textContent);
    table.querySelectorAll('tbody tr').forEach(row => {
      [...row.cells].forEach((cell, index) => { cell.dataset.label = labels[index]; });
    });
  }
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
function lpField(id, tier, lp) {
  return field('마스터 점수 (LP)', id, input(id, 'number', `min="0" max="9999" step="1" placeholder="예: 320" value="${lp ?? ''}"`))
    .replace('<label', `<label ${tier === '마스터' ? '' : 'hidden'}`);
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
    if (action === 'scrim-tab') { ui.scrim.tab=button.dataset.value;ui.scrim.sort='games';render(); }
    else if (action === 'scrim-period') { ui.scrim.period=button.dataset.value;render(); }
    else if (action === 'scrim-position') { ui.scrim.position=button.dataset.value;render(); }
    else if (action === 'scrim-sort') {
      const id=button.dataset.value;
      ui.scrim.direction=ui.scrim.sort===id ? (ui.scrim.direction==='asc'?'desc':'asc') : (['name','team','position','avgDeaths'].includes(id)?'asc':'desc');
      ui.scrim.sort=id;render();
    }
    else if (action === 'organizer-contact') {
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
    } else if (action === 'analyze-result-images') {
      const form = $('#result-form'), eventId = $('#result-event').value;
      const files = [...$('#result-images').files];
      if (!files.length || files.length > 5) throw new Error('세트별 결과 이미지를 1~5장 선택하세요.');
      if (files.some(file => file.size > 4 * 1024 * 1024) || files.reduce((sum, file) => sum + file.size, 0) > 10 * 1024 * 1024) throw new Error('장당 4MB, 전체 10MB 이내로 선택하세요.');
      ui.analyzingResult = true;
      button.disabled = true;
      $('#result-image-status').textContent = '이미지를 읽고 있습니다. 최대 3분 정도 걸릴 수 있습니다.';
      try {
        const images = await Promise.all(files.map(file => new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result);
          reader.onerror = () => reject(new Error('이미지 파일을 읽지 못했습니다.'));
          reader.readAsDataURL(file);
        })));
        const result = await request('/api/analyze-result-images', { eventId, images, sameGame: $('#result-image-grouping').value === 'same' });
        if (!form.isConnected || $('#result-event').value !== eventId) throw new Error('선택한 경기가 변경되었습니다. 다시 분석하세요.');
        for (const row of result.stats) {
          const playerRow = [...form.querySelectorAll('[data-player]')].find(element => element.dataset.player === row.playerId);
          if (!playerRow) continue;
          for (const field of ['damage','gold','kills','deaths','assists','cs']) playerRow.querySelector(`[data-stat="${field}"]`).value = row[field] ?? '';
          playerRow.querySelector('[data-result-champions]').value = (row.championIds || []).map(id=>champ(id)?.name || id).join(', ');
        }
        $('#result-duration').value = result.durationSeconds ? durationText(result.durationSeconds) : '';
        ui.resultImport = { eventId, gameCount: result.gameCount ?? result.imageCount };
        $('#result-image-status').textContent = [`이미지 ${result.imageCount}장 · ${result.gameCount ?? result.imageCount}경기 분석 완료. 수치를 확인한 뒤 저장하세요.`, ...result.warnings].join(' ');
      } catch (error) {
        if ($('#result-image-status')) $('#result-image-status').textContent = error.message;
        throw error;
      } finally {
        ui.analyzingResult = false;
        if (button.isConnected) button.disabled = !state.resultImageReady;
      }
    } else if (action === 'schedule-details') {
      const event = state.events.find(item => item.id === button.dataset.id);
      if (!event) return;
      openDialog(esc(event.title), eventDetails(event));
    } else if (action === 'toggle-event') {
      const open = !ui.openEvents.has(button.dataset.id);
      ui.openEvents[open ? 'add' : 'delete'](button.dataset.id);
      button.setAttribute('aria-expanded', open);
      button.closest('.schedule-item, .points-panel, .priority-info').classList.toggle('open', open);
    } else if (action === 'edit-result-roster' && isAdmin()) {
      const result = state.results.find(result => result.id === button.dataset.id);
      if (!result) return;
      openDialog('경기 챔피언·포지션 수정', `<form id="result-roster-form" data-id="${esc(result.id)}" class="stack">
        <p class="muted">이 경기의 정보만 수정합니다. 포지션은 운영자가 지정하며 모든 계정의 결과 화면에 반영됩니다. 챔피언이 여러 명이면 쉼표로 구분하세요.</p>
        ${result.stats.map(row => {
          const person=row.snapshot || player(row.playerId);
          const position=row.position === undefined ? person?.position : row.position;
          return `<section class="result-roster-row" data-result-player="${esc(row.playerId)}"><strong>${playerLabel(person)}</strong>
            ${field('사용 챔피언', 'champions-'+row.playerId, resultChampionInput(row.championIds))}
            ${field('경기 포지션', 'position-'+row.playerId, `<select class="input" data-result-position aria-label="${esc(person?.nickname)} 경기 포지션"><option value="">미등록</option>${positionOptions(position)}</select>`)}</section>`;
        }).join('')}
        <button class="btn primary">챔피언·포지션 저장</button>
      </form>`);
    } else if (action === 'promote-captain' && isAdmin()) {
      const person = player(button.dataset.id);
      if (!person?.approved || person.kind !== 'player' || person.teamId || state.auction.status !== 'setup') return;
      openDialog('팀장으로 지정', `<form id="promote-captain-form" data-id="${esc(person.id)}" class="form-grid">
        <p class="full">${playerLabel(person)} · ${esc(tierText(person))} · 초기 ${state.tierPoints[person.tier].toLocaleString()}P</p>
        ${field('팀 이름', 'promote-team', input('promote-team', 'text', 'required maxlength="30" placeholder="임시 팀 이름"'))}
        <p class="muted full">새 팀을 만들고 이 선수를 팀장으로 지정합니다. 지정 후 상단 팀장 PIN 관리에서 로그인 PIN을 설정하세요.</p>
        <button class="btn primary full">팀장 지정</button>
      </form>`);
    } else if (action === 'rename-team' && isAdmin()) {
      const target = team(button.dataset.id);
      if (!target) return;
      openDialog('팀 이름 수정', `<form id="rename-team-form" data-id="${esc(target.id)}" class="stack">
        ${field('팀 이름', 'rename-team', input('rename-team', 'text', `required maxlength="30" value="${esc(target.name)}"`))}
        <button class="btn primary">팀 이름 저장</button>
      </form>`);
    } else if (action === 'delete-participant' && isAdmin()) {
      const person = player(button.dataset.id);
      if (!person?.approved) return;
      const captainTeam = team(person.teamId);
      openDialog('참가자 삭제', `<form id="delete-participant-form" data-id="${esc(person.id)}" data-team="${esc(person.teamId)}" class="stack">
        <p><strong>${playerLabel(person)}</strong> 님을 명단에서 삭제할까요?</p>
        ${captainTeam ? `<p class="error">팀장과 함께 ‘${esc(captainTeam.name)}’ 팀도 삭제됩니다.</p>` : ''}
        <p class="muted">로그인 PIN도 삭제되며 이 작업은 되돌릴 수 없습니다.</p>
        <div class="actions">
          ${btn('취소', 'close-dialog')}
          <button class="btn" type="submit">삭제 확인</button>
        </div>
      </form>`);
    } else if (action === 'edit-participant' && isAdmin()) {
      const person = player(button.dataset.id);
      if (!person?.approved) return;
      const orderPublished = state.auction.status !== 'setup';
      const tierLocked = orderPublished && person.kind === 'captain';
      openDialog('참가자 정보 수정', `<form id="player-info-form" data-id="${esc(person.id)}" class="form-grid">
        ${field('이름', 'info-name', input('info-name', 'text', `required maxlength="50" value="${esc(person.name || '')}"`))}
        ${field('롤 닉네임#태그', 'info-nickname', input('info-nickname', 'text', `required maxlength="50" value="${esc(person.nickname)}"`))}
        ${field('경매 기준 티어', 'info-tier', select('info-tier', tierOptions(person.tier), tierLocked ? 'disabled' : ''))}
        ${lpField('info-lp', person.tier, person.lp)}
        ${field('주 포지션', 'info-position', select('info-position', preferenceOptions(person.position), orderPublished ? 'disabled' : ''))}
        ${field('부 포지션', 'info-secondary', select('info-secondary', preferenceOptions(person.secondary)))}
        ${field('이번 시즌 승리', 'info-wins', input('info-wins', 'number', `min="0" max="9999" placeholder="미등록" value="${person.wins ?? ''}"`))}
        ${field('이번 시즌 패배', 'info-losses', input('info-losses', 'number', `min="0" max="9999" placeholder="미등록" value="${person.losses ?? ''}"`))}
        ${orderPublished ? '<p class="muted full">호명 순서 공개 후에는 주 포지션과 팀장 티어가 고정됩니다.</p>' : ''}
        <button class="btn primary full">참가자 정보 저장</button>
      </form>`);
    } else if (action === 'review-application' || action === 'add-participant') {
      if (!isAdmin() || state.auction.status !== 'setup') return;
      const manual = action === 'add-participant';
      const application = manual ? null : state.applications.find(item => item.id === button.dataset.id);
      if (!manual && !application) return;
      const nickname = manual ? '' : application.nickname.match(/[^#\n/;,]+#[A-Za-z0-9가-힣]+/)?.[0].trim() || application.nickname;
      const ranked = manual ? '' : application.playingRank || application.rank;
      const positionIds = (application?.position || '').split(/[/,\n]/).map(part =>
        Object.entries(preferences).find(([, label]) => part.replace(/\s/g, '').startsWith(label))?.[0]);
      const appliedTier = Object.keys(state.tierPoints).find(tier => ranked.startsWith(tier));
      const captain = /^(예|네|지원합니다|지원함)(?:\s|$|[.!])/.test(application?.captain || '');
      const placeholder = '<option value="">선택</option>';
      const details = manual
        ? `${field('이름', 'application-name', input('application-name', 'text', 'required maxlength="50"'))}
           ${field('참가 가능 시간 (선택)', 'application-availability', input('application-availability', 'text', 'maxlength="120" placeholder="일정 협의"'))}`
        : `<p class="muted full">${esc(application.name)} · 신청 티어 ${esc(ranked)}<br>
           희망 포지션 ${esc(application.position)} · 팀장 지원 ${esc(application.captain || '미기재')}<br>
           참가 의사 ${esc(application.availability || '미기재')}</p>`;
      openDialog(manual ? '참가자 직접 추가' : '참가 신청 검토', `<form id="application-form" data-id="${esc(application?.id || '')}" class="form-grid">
        ${details}
        ${field('롤 닉네임#태그', 'application-nickname', input('application-nickname', 'text', `required maxlength="50" value="${esc(nickname)}"`))}
        ${field('티어', 'application-tier', select('application-tier', placeholder + tierOptions(appliedTier), 'required'))}
        ${lpField('application-lp', appliedTier)}
        ${field('주 포지션', 'application-position', select('application-position', placeholder + preferenceOptions(positionIds[0]), 'required'))}
        ${field('부 포지션', 'application-secondary', select('application-secondary', placeholder + preferenceOptions(positionIds[1]), 'required'))}
        ${field('참가 구분', 'application-kind', select('application-kind', options([['player', '선수'], ['captain', '팀장']], captain ? 'captain' : 'player')))}
        ${field('팀 이름 (팀장 확정 시)', 'application-team', input('application-team', 'text', 'maxlength="30"'))}
        <button class="btn primary full">${manual ? '추가하고 참가 확정' : '수락하고 참가 확정'}</button></form>`);
      $('#application-team').required = captain;
      $('#application-team').closest('label').hidden = !captain;
    }
    else if (action === 'approve') {
      const p = player(button.dataset.id);
      if (p.kind === 'captain') openDialog('팀장 승인', `<form id="approve-form" data-player="${p.id}" class="stack"><p>${esc(p.nickname)} · 초기 ${state.tierPoints[p.tier]}P</p>${field('팀 이름', 'approve-team', input('approve-team','text','required maxlength="30"'))}<button class="btn primary">팀장 승인 및 팀 생성</button></form>`);
      else { await act('approve',{playerId:p.id}); toast('참가자를 승인했습니다.'); }
    } else if (action === 'open-pins') openDialog('팀장 PIN 관리', `<form id="pin-form" class="stack">${field('팀', 'pin-team', select('pin-team',teamOptions()))}${field('새 팀장 PIN (숫자 6~12자리)', 'captain-pin', input('captain-pin','password','required inputmode="numeric" pattern="[0-9]{6,12}" minlength="6" maxlength="12" autocomplete="new-password"'))}<p class="muted">설정한 PIN을 해당 팀장에게 전달하세요. PIN 변경 시 해당 팀의 기존 로그인은 해제됩니다.</p><button class="btn primary">팀장 PIN 설정</button></form>`);
    else if (action === 'open-player-pin') {
      const players = state.players.filter(p => p.approved && p.kind === 'player');
      const nominee = currentAuctionOrder()[state.auction.index];
      openDialog('선수 PIN 관리', `<form id="player-pin-form" class="stack">
        ${field('선수', 'pin-player', select('pin-player', options(players.map(p => [p.id, p.nickname]), nominee)))}
        ${field('새 선수 PIN (숫자 6~12자리)', 'player-pin', input('player-pin', 'password', 'required inputmode="numeric" pattern="[0-9]{6,12}" autocomplete="new-password"'))}
        <button class="btn primary">선수 PIN 설정</button></form>`);
    } else if (action === 'choose-auction-team') {
      if (!window.confirm('선택한 팀을 확정할까요?\n' + teamName(button.dataset.team))) return;
      await act(action, { teamId: button.dataset.team, playerId: button.dataset.player });
      toast(state.auction.status === 'choosing' ? '선택을 저장했습니다. 두 선수의 선택이 일치하면 확정됩니다.' : '팀 선택이 확정되었습니다.');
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
  if (e.target.id === 'scrim-search') {ui.scrim.search=e.target.value;render();}
  if (e.target.id === 'scrim-minimum') {ui.scrim.minimum=e.target.value;render();}
});
document.addEventListener('change', e => {
  const scrimFields={'scrim-from':'from','scrim-to':'to','scrim-team':'team','scrim-sort':'sort','scrim-direction':'direction'};
  if (Object.hasOwn(scrimFields,e.target.id)) {ui.scrim[scrimFields[e.target.id]]=e.target.value;render();}
  if (e.target.id==='scrim-heat') {ui.scrim.heat=e.target.checked;render();}
  if (e.target.id === 'login-role') {
    $('#login-team').closest('label').hidden = e.target.value !== 'captain';
    $('#login-player-field').hidden = e.target.value !== 'player';
  }
  if (e.target.id === 'application-kind') {
    const teamName = $('#application-team');
    teamName.required = e.target.value === 'captain';
    teamName.closest('label').hidden = !teamName.required;
  }
  if (['application-tier', 'info-tier'].includes(e.target.id)) {
    $('#' + e.target.id.replace('tier', 'lp')).closest('label').hidden = e.target.value !== '마스터';
  }
  if (e.target.id === 'position-filter') {ui.position=e.target.value;render();}
  if (e.target.id === 'admin-side') {ui.adminSide=e.target.value;render();}
  if (e.target.id === 'result-event') {
    ui.resultEvent=e.target.value; ui.resultImport = null; render();
    $('#result-form')?.reset();
    $('#result-event').value = ui.resultEvent;
  }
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
    else if (form.id === 'delete-participant-form') {
      await act('delete-participant', { playerId: form.dataset.id, teamId: form.dataset.team });
      $('#dialog').close();
      toast('참가자를 삭제했습니다.');
    }
    else if (form.id === 'promote-captain-form') {
      await act('promote-captain', { playerId: form.dataset.id, teamName: value('promote-team') });
      $('#dialog').close();
      toast('팀장으로 지정했습니다. 팀장 PIN을 설정하세요.');
    }
    else if (form.id === 'rename-team-form') {
      await act('rename-team', { teamId: form.dataset.id, teamName: value('rename-team') });
      $('#dialog').close();
      toast('팀 이름을 수정했습니다.');
    }
    else if (form.id === 'player-info-form') {
      const wins = value('info-wins'), losses = value('info-losses');
      if ((wins === '') !== (losses === '')) throw new Error('승리와 패배를 모두 입력하거나 모두 비워주세요.');
      await act('update-player-info', {
        playerId: form.dataset.id, name: value('info-name'), nickname: value('info-nickname'),
        tier: $('#info-tier').disabled ? undefined : value('info-tier'),
        lp: value('info-lp') === '' ? null : Number(value('info-lp')),
        position: $('#info-position').disabled ? undefined : value('info-position'),
        secondary: value('info-secondary'),
        wins: wins === '' ? null : Number(wins), losses: losses === '' ? null : Number(losses)
      });
      $('#dialog').close();
      toast('참가자 정보를 저장했습니다.');
    }
    else if (form.id === 'application-form') {
      const manual = !form.dataset.id;
      await act(manual ? 'add-participant' : 'approve-application', {
        ...(manual ? { name: value('application-name'), availability: value('application-availability').trim() }
          : { applicationId: form.dataset.id }),
        nickname: value('application-nickname'), tier: value('application-tier'),
        lp: value('application-lp') === '' ? null : Number(value('application-lp')),
        position: value('application-position'), secondary: value('application-secondary'),
        kind: value('application-kind'), teamName: value('application-team')
      });
      if (manual) {
        ui.search = '';
        ui.position = '';
        render();
      }
      $('#dialog').close();
      toast('대회 참가가 확정되었습니다.');
    } else if (form.id === 'approve-form') {await act('approve',{playerId:form.dataset.player,teamName:value('approve-team')});$('#dialog').close();toast('팀장과 팀을 등록했습니다.');}
    else if (form.id === 'bid-form') {await act('bid',{amount:Number(value('bid-amount')),playerId:form.dataset.player,round:Number(form.dataset.round)});ui.bid=null;render();toast('입찰이 접수되었습니다.');}
    else if (form.classList.contains('swap-form')) {await act('swap',{teamId:form.dataset.team,firstId:value('first-'+form.dataset.team),secondId:value('second-'+form.dataset.team)});toast('두 선수의 포지션을 교환했습니다.');}
    else if (form.id === 'series-form') {await act('create-series',{BLUE:value('series-blue'),RED:value('series-red'),mode:value('series-mode'),bestOf:Number(value('series-bestof'))});ui.selected=null;ui.privateBans={BLUE:[],RED:[]};render();}
    else if (form.id === 'redraft-form') {await act('redraft',{pin:value('redraft-pin')});$('#dialog').close();ui.selected=null;ui.privateBans={BLUE:[],RED:[]};render();toast('현재 세트를 리밴픽합니다.');}
    else if (form.id === 'event-form') {
      await act('save-event',{title:value('event-title'),kind:value('event-kind'),start:value('event-start')+':00+09:00',teamA:value('event-team-a'),teamB:value('event-team-b'),bestOf:Number(value('event-bestof'))});
      $('#event-form').reset();toast('일정을 등록했습니다.');
    } else if (form.id === 'result-roster-form') {
      await act('update-result-roster', { resultId: form.dataset.id, stats: [...form.querySelectorAll('[data-result-player]')].map(row => ({
        playerId: row.dataset.resultPlayer, position: row.querySelector('[data-result-position]').value || null,
        championIds: readResultChampions(row.querySelector('[data-result-champions]'))
      })) });
      $('#dialog').close();
      toast('경기 챔피언과 포지션을 저장했습니다.');
    } else if (form.id === 'result-form') {
      const duration = value('result-duration').trim();
      if (duration && !/^\d+:[0-5]\d$/.test(duration)) throw new Error('경기 시간은 분:초 형식으로 입력하세요.');
      const durationSeconds = duration ? Number(duration.split(':')[0]) * 60 + Number(duration.split(':')[1]) : null;
      await act('save-result', {
        eventId: value('result-event'), scoreA: Number(value('score-a')), scoreB: Number(value('score-b')), durationSeconds,
        gameCount: ui.resultImport?.eventId === value('result-event') ? ui.resultImport.gameCount : undefined,
        stats: [...form.querySelectorAll('[data-player]')].map(row => ({
          playerId: row.dataset.player, position: row.querySelector('[data-result-position]').value || null,
          championIds: readResultChampions(row.querySelector('[data-result-champions]')),
          ...Object.fromEntries(['damage','gold','kills','deaths','assists','cs'].map(field => {
            const input = row.querySelector(`[data-stat="${field}"]`);
            return [field, input.value === '' ? null : Number(input.value)];
          }))
        }))
      });
      ui.resultImport = null;
      toast('경기 결과를 저장했습니다.');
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
    if (state?.auction.index !== next.auction.index || state?.auction.round !== next.auction.round) ui.bid = null;
    if (state?.series?.games.at(-1)?.id !== next.series?.games.at(-1)?.id) {
      ui.privateBans={BLUE:[],RED:[]};ui.selected=null;
    }
    const changed=force||!state||state.version!==next.version||JSON.stringify(state.viewer)!==JSON.stringify(next.viewer)||state.swapLocked!==next.swapLocked;
    const readerChanged=state?.resultImageReady!==next.resultImageReady;
    state=next;
    $('#connection').hidden=true;
    if(changed)render(); else { updateClocks(); if (page === 'home') renderUpcomingNotice(); }
    if (!changed && readerChanged && !ui.analyzingResult) {
      const button=$('[data-action="analyze-result-images"]');
      if (button) button.disabled=!state.resultImageReady;
      const status=$('#result-image-status');
      if (status && !ui.resultImport) status.textContent=state.resultImageReady ? 'PNG·JPEG·WebP · 장당 4MB, 전체 10MB 이내' : (state.resultImageStatus || '이미지 분석 기능 연결 대기 중입니다.');
    }
  } catch(error) {$('#connection').hidden=false;$('#connection').textContent='서버 연결이 끊겼습니다. 진행 상태를 다시 확인하고 있습니다.';}
  finally{refreshing=false;}
}
$('main').insertAdjacentHTML('afterend', `
  <div class="rift-landscape" aria-hidden="true">
    <img src="/public/images/landscapes/${page}.webp" alt="" decoding="async" fetchpriority="low">
  </div>`);
document.body.insertAdjacentHTML('beforeend','<dialog id="dialog"></dialog><div id="toast" class="toast" role="status" hidden></div><div id="connection" class="connection" role="alert" hidden></div>');
initHeroChat();
try {
  champions=await request('/assets/champions.json');
  await refresh(true);
  if (page === 'schedule') { openScheduleStage(); window.addEventListener('hashchange', openScheduleStage); }

  setInterval(()=>refresh(),1000);setInterval(updateClocks,250);
} catch(error) {$('#connection').hidden=false;$('#connection').textContent='Node 서버를 실행한 뒤 접속하세요. npm start';}
