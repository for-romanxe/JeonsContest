import test from 'node:test';
import assert from 'node:assert/strict';
import { createState } from '../lib/tournament.js';
import { addSeasonSchedule } from '../lib/season-schedule.js';

test('운영 일정은 한 번만 추가하고 데모에는 넣지 않는다', () => {
  const live = createState();
  assert.equal(addSeasonSchedule(live), true);
  assert.equal(live.events.length, 14);
  assert.equal(addSeasonSchedule(live), false);
  assert.equal(live.events.length, 14);
  const demo = createState({ demo: true });
  assert.equal(addSeasonSchedule(demo), false);
});

test('자정 마감과 경기별 시작·종료·선승제를 보존한다', () => {
  const state = createState();
  addSeasonSchedule(state);
  const find = id => state.events.find(event => event.id === 'season1-' + id);
  assert.equal(find('registration-close').start, '2026-12-31T24:00:00+09:00');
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

test('이전 일정은 새 일정으로 바꾸고 운영자가 등록한 일정은 남긴다', () => {
  const fresh = createState();
  addSeasonSchedule(fresh);
  const state = createState();
  const custom = { id: 'custom', title: '추가 경기', kind: '대회', start: '2027-01-20T19:00:00+09:00' };
  state.scheduleEdition = 'season1-2027';
  state.events = [{ id: 'season1-team-scrim-16' }, { id: 'season1-qualifier-1' }, { ...fresh.events.at(-1), start: '2027-01-30T19:00:00+09:00' }, custom];
  assert.equal(addSeasonSchedule(state), true);
  assert.deepEqual(state.events, [custom, ...fresh.events]);
});
