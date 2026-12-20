import test from 'node:test';
import assert from 'node:assert/strict';
import { upcomingEvent } from '../assets/upcoming-event.js';

const events = [
  { id: 'season1-registration-open', start: '2026-12-21T00:00:00+09:00' },
  { id: 'season1-registration-close', start: '2026-12-31T23:59:00+09:00' },
  { id: 'scrim', start: '2027-01-02T17:50:00+09:00', end: '2027-01-02T18:50:00+09:00' }
];
test('한국 시간 접수 시작 전에는 다음 일정, 시작 시각부터 마감 전까지는 접수 중을 표시한다', () => {
  assert.equal(upcomingEvent(events, Date.parse('2026-12-20T14:59:59Z')).event.id, 'season1-registration-open');
  assert.equal(upcomingEvent(events, Date.parse('2026-12-20T15:00:00Z')).status, 'registration');
  assert.equal(upcomingEvent(events, Date.parse('2026-12-31T23:58:59+09:00')).status, 'registration');
  assert.equal(upcomingEvent(events, Date.parse('2026-12-31T23:59:00+09:00')).event.id, 'scrim');
});
test('진행 중인 경기와 종료 후 상태를 구분하고 일정 배열을 바꾸지 않는다', () => {
  const input = [events[2], events[0], events[1]];
  const before = structuredClone(input);
  assert.equal(upcomingEvent(input, Date.parse('2027-01-02T18:00:00+09:00')).status, 'current');
  assert.equal(upcomingEvent(input, Date.parse('2027-01-02T18:50:00+09:00')).status, 'complete');
  assert.equal(upcomingEvent([], Date.now()).status, 'complete');
  assert.deepEqual(input, before);
});
