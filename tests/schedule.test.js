import test from 'node:test';
import assert from 'node:assert/strict';
import { createState } from '../lib/tournament.js';
import { addSeasonSchedule, mergeDailyScrims } from '../lib/season-schedule.js';

test('운영 일정은 한 번만 추가하고 데모에는 넣지 않는다', () => {
  const live = createState();
  assert.equal(addSeasonSchedule(live), true);
  assert.equal(live.events.length, 16);
  assert.equal(addSeasonSchedule(live), false);
  assert.equal(live.events.length, 16);
  const demo = createState({ demo: true });
  assert.equal(addSeasonSchedule(demo), false);
});

test('자정 마감과 경기별 시작·종료·선승제를 보존한다', () => {
  const state = createState();
  addSeasonSchedule(state);
  const find = id => state.events.find(event => event.id === 'season1-' + id);
  assert.equal(find('registration-close').start, '2026-12-31T23:59:00+09:00');
  assert.equal(find('registration-close').end, null);
  assert.equal(find('contact-close').start, '2027-01-08T23:59:00+09:00');
  assert.equal(find('auction').start, '2027-01-09T20:10:00+09:00');
  assert.equal(find('final').bestOf, 5);
  assert.equal(find('final').end, null);
  assert.equal(state.events.filter(e => e.id.startsWith('season1-balanced-')).length, 2);
  for (const event of state.events) {
    assert(Number.isFinite(Date.parse(event.start)));
    if (event.end) assert(Date.parse(event.end) > Date.parse(event.start));
  }
});

test('저장된 차수별 모의 스크림을 날짜별 하나로 묶는다', () => {
  const parts = { 'season1-balanced-02': 3, 'season1-balanced-03': 3, 'season1-auction-scrim': 2, 'season1-team-scrim-10': 2, 'season1-team-scrim-16': 2 };
  const split = () => {
    const state = createState();
    addSeasonSchedule(state);
    state.events = state.events.flatMap(event => parts[event.id]
      ? Array.from({ length: parts[event.id] }, (_, index) => ({ ...event, id: event.id + '-' + (index + 1), title: event.title + ' ' + (index + 1) + '차', details: '이전 안내' })) : [event]);
    return state;
  };
  const fresh = createState();
  addSeasonSchedule(fresh);
  const state = split();
  assert.equal(state.events.length, 23);
  assert.equal(mergeDailyScrims(state), true);
  assert.deepEqual(state.events, fresh.events);
  assert.equal(mergeDailyScrims(state), false);
  const played = split();
  played.results.push({ eventId: 'season1-team-scrim-10-1' });
  mergeDailyScrims(played);
  assert.equal(played.events.filter(event => event.id.startsWith('season1-team-scrim-10')).length, 2);
});
