const balancedDetails = '1경기 17:50~18:50, 2경기 19:00~20:00, 3경기 20:10~21:10에 진행합니다. 티어를 기준으로 균형을 맞춰 진행합니다. 1월 2~3일 모의 스크림은 최소 1회 참여 필수입니다. 추가 경기는 희망자만 진행합니다. 불참 경기는 한국 서버 탑레이팅 ±300LP 이내의 대타를 구해야 하며, 구인이 불가능하면 운영진에게 문의하세요.';
const teamScrimDetails = '1차 17:50~20:20, 2차 20:30~23:00에 진행합니다. 3판 2선승제 하드 피어리스로 진행할 가능성이 높습니다. 팀 수에 따라 변경될 수 있으며 경기 방식은 잠정안입니다.';
const dailyScrims = [
  { id: 'balanced-02', title: '티어 맞밸 모의 스크림', start: '2027-01-02T17:50', end: '2027-01-02T21:10', details: balancedDetails, parts: 3 },
  { id: 'balanced-03', title: '티어 맞밸 모의 스크림', start: '2027-01-03T17:50', end: '2027-01-03T21:10', details: balancedDetails, parts: 3 },
  { id: 'auction-scrim', title: '경매 팀 모의 스크림', start: '2027-01-09T21:10', end: '2027-01-09T23:00', details: '1차 21:10~22:00, 2차 22:00~23:00에 진행합니다. 경매로 구성된 팀으로 모의 스크림을 진행합니다.', parts: 2 },
  { id: 'team-scrim-10', title: '모의 스크림', start: '2027-01-10T17:50', end: '2027-01-10T23:00', details: teamScrimDetails, bestOf: 3, parts: 2 },
  { id: 'team-scrim-16', title: '모의 스크림', start: '2027-01-16T17:50', end: '2027-01-16T23:00', details: teamScrimDetails, bestOf: 3, parts: 2 }
];

export function mergeDailyScrims(state) {
  let merged = false;
  for (const scrim of dailyScrims) {
    const id = 'season1-' + scrim.id;
    const parts = Array.from({ length: scrim.parts }, (_, index) => state.events.find(event => event.id === id + '-' + (index + 1)));
    if (parts.some(event => !event || state.results.some(result => result.eventId === event.id))) continue;
    state.events.splice(state.events.indexOf(parts[0]), 1, { ...parts[0], id, title: scrim.title, end: parts.at(-1).end, details: scrim.details });
    state.events = state.events.filter(event => !parts.includes(event));
    merged = true;
  }
  if (merged) state.version++;
  return merged;
}

export function addSeasonSchedule(state) {
  if (state.demo || state.scheduleEdition === 'season1-2027') return false;
  const events = [];
  const add = (id, title, kind, start, end, details, bestOf = null) => events.push({
    id: 'season1-' + id, title, kind, start: start + ':00+09:00',
    end: end ? end + ':00+09:00' : null, details, bestOf, planned: true, teamA: null, teamB: null
  });
  add('registration-open', '참가 신청 시작', '접수', '2026-12-21T00:00', null, '구글폼 참가 신청을 시작합니다. 운영진 수락 후 참가가 확정됩니다.');
  add('registration-close', '참가 신청 마감', '접수', '2026-12-31T23:59', null, '12월 31일 23:59에 참가 신청을 마감합니다. 마감 후 카카오톡방과 디스코드방을 개설합니다.');
  add('contact-open', '탬퍼링 허용 시작', '안내', '2027-01-01T00:00', null, '1월 1일 00:00부터 1월 8일 23:59까지 사전 연락을 허용합니다. 추가 가능 포지션 확인, 포인트를 제시한 팀 구성 제안, 동일 입찰가일 때 선호 팀 선택 요청이 가능합니다.');
  add('contact-close', '탬퍼링 허용 종료', '안내', '2027-01-08T23:59', null, '1월 8일 23:59에 탬퍼링 허용 기간이 종료됩니다. 이후 팀장의 탬퍼링 적발 시 제재가 적용됩니다. 제재 세부 기준은 운영진 안내를 따릅니다.');
  const addScrims = prefix => dailyScrims.filter(scrim => scrim.id.startsWith(prefix))
    .forEach(scrim => add(scrim.id, scrim.title, '스크림', scrim.start, scrim.end, scrim.details, scrim.bestOf));
  addScrims('balanced');
  add('auction', '모의 경매', '경매', '2027-01-09T20:10', '2027-01-09T21:00', '팀원 경매를 진행합니다. 경매 종료 후 소속 팀 로그인을 시작하고 팀 이름을 정할 예정입니다. 팀명 접수는 당일 자정까지로 안내됐습니다.');
  addScrims('auction-scrim');
  add('team-name-close', '팀명 접수 마감 · 24:00', '안내', '2027-01-09T23:59', '2027-01-10T00:00', '경매 종료 후 팀 이름을 정하고 1월 9일이 끝나는 자정까지 제출합니다. 소속 팀 로그인과 팀명 제출 기능은 별도 운영 절차로 확정할 예정입니다.');
  addScrims('team-scrim');
  for (const [index, start, end] of [[1, '17:50', '20:20'], [2, '20:30', '23:00']]) {
    add('qualifier-' + index, '예선 ' + index + '차', '대회', '2027-01-17T' + start, '2027-01-17T' + end, '3판 2선승제 · 하드 피어리스로 진행합니다.', 3);
  }
  add('quarterfinal', '8강 · 팀 수에 따라 4강', '대회', '2027-01-23T18:00', '2027-01-23T20:30', '3판 2선승제 · 하드 피어리스. 참가 팀이 적으면 4강으로 진행할 수 있습니다.', 3);
  add('semifinal', '4강 · 팀 수에 따라 결승', '대회', '2027-01-24T18:00', '2027-01-24T20:30', '5판 3선승제 · 하드 피어리스. 참가 팀이 적으면 결승으로 진행할 수 있습니다.', 5);
  add('final', '결승', '대회', '2027-01-30T19:00', null, '19:00 시작, 종료 시간 미정. 5판 3선승제 · 하드 피어리스. 참가 팀이 적어 앞선 일정에 결승을 진행하면 이날 경기는 생략할 수 있습니다.', 5);
  state.events.push(...events.filter(event => !state.events.some(existing => existing.id === event.id)));
  state.scheduleNotes = [
    '모든 일정은 팀장들이 팀원들의 편의를 최대한 고려해 함께 조율합니다.',
    '1월 2~3일 모의 스크림은 최소 1회 참여해야 합니다. 불참 경기에는 비슷한 티어의 대타를 구해 참여해야 합니다.',
    '대타 기준은 한국 서버 탑레이팅 ±300LP 이내입니다. 구인이 불가능하면 운영진에게 문의하세요.',
    '탬퍼링 허용 기간은 1월 1일 00:00~1월 8일 23:59입니다. 이후 팀장 탬퍼링 적발 시 제재합니다.'
  ];
  state.scheduleEdition = 'season1-2027';
  state.version++;
  return true;
}
