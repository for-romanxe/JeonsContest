import test from 'node:test';
import assert from 'node:assert/strict';
import { createState } from '../lib/tournament.js';
import { addSeasonSchedule } from '../lib/season-schedule.js';

test('운영 일정은 한 번만 추가하고 데모에는 넣지 않는다', () => {
  const live = createState();
  assert.equal(addSeasonSchedule(live), true);
  assert.equal(live.events.length, 23);
  assert.equal(addSeasonSchedule(live), false);
  assert.equal(live.events.length, 23);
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
  assert.equal(state.events.filter(e => e.id.startsWith('season1-balanced-')).length, 6);
  for (const event of state.events) {
    assert(Number.isFinite(Date.parse(event.start)));
    if (event.end) assert(Date.parse(event.end) > Date.parse(event.start));
  }
});
