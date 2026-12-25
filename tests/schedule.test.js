import test from 'node:test';
import assert from 'node:assert/strict';
import { createState } from '../lib/tournament.js';
import { addSeasonSchedule, mergeBalancedScrims } from '../lib/season-schedule.js';

test('운영 일정은 한 번만 추가하고 데모에는 넣지 않는다', () => {
  const live = createState();
  assert.equal(addSeasonSchedule(live), true);
  assert.equal(live.events.length, 19);
  assert.equal(addSeasonSchedule(live), false);
  assert.equal(live.events.length, 19);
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

test('저장된 티어 맞밸 스크림 1~3차를 날짜별 하나로 묶는다', () => {
  const split = () => {
    const state = createState();
    addSeasonSchedule(state);
    state.events = state.events.flatMap(event => event.id.startsWith('season1-balanced-')
      ? [1, 2, 3].map(index => ({ ...event, id: event.id + '-' + index, title: event.title + ' ' + index + '차', details: '이전 안내' })) : [event]);
    return state;
  };
  const fresh = createState();
  addSeasonSchedule(fresh);
  const state = split();
  assert.equal(state.events.length, 23);
  assert.equal(mergeBalancedScrims(state), true);
  assert.deepEqual(state.events, fresh.events);
  assert.equal(mergeBalancedScrims(state), false);
  const played = split();
  played.results.push({ eventId: 'season1-balanced-02-1' });
  mergeBalancedScrims(played);
  assert.equal(played.events.filter(event => event.id.startsWith('season1-balanced-02')).length, 3);
});
