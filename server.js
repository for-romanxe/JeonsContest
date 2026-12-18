import { createResponseReader } from './lib/form-responses.js';
import { addDemoRecords } from './lib/demo.js';
import http from 'node:http';
import { readFileSync, writeFileSync, mkdirSync, existsSync, renameSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { createState, applyAction, publicState, tick, ensure } from './lib/tournament.js';

const root = path.resolve(fileURLToPath(new URL('.', import.meta.url)));
const hashPin = pin => {
  const salt = randomBytes(16).toString('hex');
  return { salt, hash: scryptSync(pin, salt, 32).toString('hex') };
};
const validPin = (pin, record) => typeof pin === 'string' && pin.length <= 100 && !!record && timingSafeEqual(scryptSync(pin, record.salt, 32), Buffer.from(record.hash, 'hex'));
const readJson = file => existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
function atomicJson(file, value) {
  writeFileSync(file + '.tmp', JSON.stringify(value, null, 2), { mode: 0o600 });
  renameSync(file + '.tmp', file);
}

export function createApp({ dataDir = path.join(root, '.data'), adminPin, initialState, responseReader, clock = Date.now } = {}) {
  mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  const stateFile = path.join(dataDir, 'tournament.json'), authFile = path.join(dataDir, 'auth.json');
  let state = initialState || readJson(stateFile) || createState();
  if (addDemoRecords(state)) { state.version++; atomicJson(stateFile, state); }
  let auth = readJson(authFile) || { admin: null, captains: {} };
  auth.players ??= {};
  if (adminPin) {
    ensure(/^\d{6,12}$/.test(adminPin), '운영자 PIN은 숫자 6~12자리여야 합니다.');
    auth.admin = hashPin(adminPin);
  }
  if (!auth.admin) {
    const generated = String(100000 + Number.parseInt(randomBytes(4).toString('hex'), 16) % 900000);
    auth.admin = hashPin(generated);
    writeFileSync(path.join(dataDir, 'operator-pin.txt'), generated + '\n', { mode: 0o600 });
    console.log('운영자 PIN이 .data/operator-pin.txt에 생성되었습니다.');
  }
  atomicJson(authFile, auth);
  const sessions = new Map(), attempts = new Map();
  const save = () => atomicJson(stateFile, state);
  let activeSync;
  function syncResponses() {
    activeSync ??= responseReader().then(records => {
      const seen = new Set((state.applications || []).map(record => record.id));
      const added = records.filter(record => {
        if (seen.has(record.id)) return false;
        seen.add(record.id);
        return true;
      });
      if (added.length) {
        state.applications = [...(state.applications || []), ...added];
        state.version++;
        save();
      }
      return added.length;
    }).finally(() => { activeSync = undefined; });
    return activeSync;
  }
  const session = req => {
    const token = (req.headers.cookie || '').split(';').map(x => x.trim()).find(x => x.startsWith('jeons_session='))?.slice(14);
    const entry = sessions.get(token);
    if (!entry || entry.expires < clock()) { if (token) sessions.delete(token); return { role: 'viewer' }; }
    return entry.actor;
  };
  const json = (res, code, body, headers = {}) => {
    res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers });
    res.end(JSON.stringify(body));
  };
  const body = async req => {
    ensure((req.headers['content-type'] || '').startsWith('application/json'), 'JSON 요청만 허용합니다.', 415);
    const chunks = []; let bytes = 0;
    for await (const chunk of req) { bytes += chunk.length; ensure(bytes <= 65536, '요청 내용이 너무 큽니다.', 413); chunks.push(chunk); }
    try { return JSON.parse(Buffer.concat(chunks).toString()); } catch { throw Object.assign(new Error('JSON 형식을 확인하세요.'), { status: 400 }); }
  };
  const handler = async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      if (tick(state, clock())) save();
      const actor = session(req);
      if (url.pathname.startsWith('/api/')) {
        if (req.method === 'GET' && url.pathname === '/api/state') {
          const view = publicState(state, actor, clock());
          view.organizer = { instagram: process.env.ORGANIZER_INSTAGRAM || 'https://www.instagram.com/im_jjun_0/', phone: process.env.ORGANIZER_PHONE || '010-2293-7022' };
          if (actor.role === 'viewer') {
            view.auction = { status: view.auction.status, swapDeadline: view.auction.swapDeadline };
            view.teams.forEach(team => { delete team.points; delete team.initialPoints; delete team.reservedPoints; delete team.availablePoints; });
            view.players.forEach(player => { delete player.price; });
          }
          if (actor.role === 'admin') view.formSyncReady = Boolean(responseReader);
          return json(res, 200, view);
        }
        ensure(req.method === 'POST', '지원하지 않는 요청입니다.', 405);
        if (req.headers.origin) {
          const origin = new URL(req.headers.origin);
          ensure(origin.host === req.headers.host && ['http:', 'https:'].includes(origin.protocol), '다른 사이트에서 보낸 요청입니다.', 403);
        }
        const p = await body(req);
        if (url.pathname === '/api/login') {
          const key = req.socket.remoteAddress, now = clock();
          const bucket = attempts.get(key) || { count: 0, start: now };
          if (now - bucket.start > 60000) { bucket.count = 0; bucket.start = now; }
          bucket.count++; attempts.set(key, bucket);
          ensure(bucket.count <= 10, '로그인 시도가 많습니다. 1분 뒤 다시 시도하세요.', 429);
          ensure(['admin', 'captain', 'player'].includes(p.role), '로그인 구분을 선택하세요.');
          const record = p.role === 'admin' ? auth.admin : p.role === 'captain' ? auth.captains[p.teamId] : auth.players[p.playerId];
          ensure(validPin(p.pin, record), 'PIN이 올바르지 않거나 PIN이 아직 설정되지 않았습니다.', 401);
          const viewer = p.role === 'admin' ? { role: 'admin' } : p.role === 'captain'
            ? { role: 'captain', teamId: p.teamId } : { role: 'player', playerId: p.playerId };
          const token = randomBytes(32).toString('hex');
          sessions.set(token, { actor: viewer, expires: now + 12 * 60 * 60 * 1000 });
          return json(res, 200, { ok: true }, { 'Set-Cookie': 'jeons_session=' + token + '; HttpOnly; SameSite=Strict; Path=/; Max-Age=43200' });
        }
        if (url.pathname === '/api/logout') {
          const token = (req.headers.cookie || '').split(';').map(x => x.trim()).find(x => x.startsWith('jeons_session='))?.slice(14);
          sessions.delete(token);
          return json(res, 200, { ok: true }, { 'Set-Cookie': 'jeons_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0' });
        }
        if (url.pathname === '/api/captain-pin') {
          ensure(actor.role === 'admin', '운영자만 팀장 PIN을 설정할 수 있습니다.', 403);
          ensure(state.teams.some(t => t.id === p.teamId) && typeof p.pin === 'string' && /^\d{6,12}$/.test(p.pin), '팀과 숫자 6~12자리 PIN을 입력하세요.');
          auth.captains[p.teamId] = hashPin(p.pin);
          for (const [token, entry] of sessions) if (entry.actor.teamId === p.teamId) sessions.delete(token);
          atomicJson(authFile, auth); return json(res, 200, { ok: true });
        }
        if (url.pathname === '/api/player-pin') {
          ensure(actor.role === 'admin', '운영자만 선수 PIN을 설정할 수 있습니다.', 403);
          ensure(state.players.some(player => player.id === p.playerId && player.kind === 'player' && player.approved)
            && typeof p.pin === 'string' && /^[0-9]{6,12}$/.test(p.pin), '승인된 선수와 숫자 6~12자리 PIN을 입력하세요.');
          auth.players[p.playerId] = hashPin(p.pin);
          for (const [token, entry] of sessions) if (entry.actor.playerId === p.playerId) sessions.delete(token);
          atomicJson(authFile, auth);
          return json(res, 200, { ok: true });
        }
        if (url.pathname === '/api/sync-applications') {
          ensure(actor.role === 'admin', '운영자만 신청을 가져올 수 있습니다.', 403);
          ensure(responseReader, '구글폼 응답 시트를 먼저 연결하세요.', 503);
          try { return json(res, 200, { added: await syncResponses() }); }
          catch { return json(res, 502, { error: '응답 시트 연결에 실패했습니다. 서버의 시트 설정과 읽기 권한을 확인하세요.' }); }
        }
        if (url.pathname === '/api/action') {
          ensure(p.type !== 'register', '참가 신청은 구글폼에서 접수합니다.', 403);
          if (p.type === 'redraft') {
            ensure(actor.role === 'admin', '운영자만 리밴픽할 수 있습니다.', 403);
            ensure(validPin(p.payload?.pin, auth.admin), '운영자 PIN을 다시 확인하세요.', 403);
          }
          const next = structuredClone(state);
          applyAction(next, p.type, p.payload, actor, clock());
          state = next; save(); return json(res, 200, publicState(state, actor, clock()));
        }
        return json(res, 404, { error: 'API를 찾을 수 없습니다.' });
      }
      ensure(req.method === 'GET' || req.method === 'HEAD', '지원하지 않는 요청입니다.', 405);
      if (url.pathname === '/auction/Auction.html' && actor.role === 'viewer') {
        res.writeHead(302, { Location: '/home/Home.html' });
        return res.end();
      }
      const pathname = url.pathname === '/' ? '/home/Home.html' : decodeURIComponent(url.pathname);
      ensure(!pathname.split('/').some(segment => segment.startsWith('.')), '페이지를 찾을 수 없습니다.', 404);
      const allowed = /^\/(home|participants|auction|draft|teams|schedule|results|assets|public\/images)\/[a-zA-Z0-9_.\/-]+$/.test(pathname) || pathname === '/docs/SPEC.md';
      ensure(allowed, '페이지를 찾을 수 없습니다.', 404);
      const file = path.resolve(root, '.' + pathname);
      ensure(file.startsWith(root + path.sep) && existsSync(file), '파일을 찾을 수 없습니다.', 404);
      const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.md': 'text/plain; charset=utf-8' };
      ensure(types[path.extname(file)], '지원하지 않는 파일입니다.', 404);
      res.writeHead(200, { 'Content-Type': types[path.extname(file)], 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', 'Cache-Control': 'no-cache' });
      res.end(req.method === 'HEAD' ? undefined : readFileSync(file));
    } catch (error) {
      const status = error.status || 500;
      if (status === 500) console.error(error);
      json(res, status, { error: status === 500 ? '서버 처리에 실패했습니다.' : error.message });
    }
  };
  const timer = setInterval(() => { if (tick(state, clock())) save(); }, 250);
  timer.unref();
  const server = http.createServer(handler);
  const runSync = () => syncResponses().catch(() => console.warn('구글폼 응답 시트 동기화 실패'));
  const syncTimer = responseReader ? setInterval(runSync, 30000) : undefined;
  if (responseReader) server.once('listening', runSync);
  server.on('close', () => { clearInterval(timer); clearInterval(syncTimer); });
  return server;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 3000), host = process.env.HOST || '127.0.0.1';
  const responseReader = createResponseReader({
    sheetId: process.env.FORM_RESPONSE_SHEET_ID,
    range: process.env.FORM_RESPONSE_RANGE,
    credentialsFile: process.env.FORM_GOOGLE_CREDENTIALS_FILE
  });
  const server = createApp({ dataDir: process.env.DATA_DIR || undefined, adminPin: process.env.ADMIN_PIN, responseReader });
  server.listen(port, host, () => console.log('전낳대: http://' + host + ':' + port));
}
