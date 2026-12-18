import { createHash, sign } from 'node:crypto';
import { readFile } from 'node:fs/promises';

const tokenUrl = 'https://oauth2.googleapis.com/token';
const scope = 'https://www.googleapis.com/auth/spreadsheets.readonly';

export function createResponseReader({ sheetId, range, credentialsFile }) {
  if (!sheetId || !range || !credentialsFile) return null;
  let token;
  let expiresAt = 0;
  return async () => {
    if (Date.now() >= expiresAt) {
      const credentials = JSON.parse(await readFile(credentialsFile, 'utf8'));
      const now = Math.floor(Date.now() / 1000);
      const encode = object => Buffer.from(JSON.stringify(object)).toString('base64url');
      const assertion = encode({ alg: 'RS256', typ: 'JWT' }) + '.' + encode({
        iss: credentials.client_email, scope, aud: tokenUrl, iat: now, exp: now + 3600
      });
      const response = await fetch(tokenUrl, {
        method: 'POST',
        body: new URLSearchParams({
          grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
          assertion: assertion + '.' + sign('RSA-SHA256', Buffer.from(assertion), credentials.private_key).toString('base64url')
        }),
        signal: AbortSignal.timeout(10000)
      });
      if (!response.ok) throw new Error('Google 서비스 계정 인증에 실패했습니다.');
      const data = await response.json();
      token = data.access_token;
      expiresAt = Date.now() + (data.expires_in - 60) * 1000;
    }
    const endpoint = 'https://sheets.googleapis.com/v4/spreadsheets/' + encodeURIComponent(sheetId) + '/values/' + encodeURIComponent(range);
    const response = await fetch(endpoint, { headers: { Authorization: 'Bearer ' + token }, signal: AbortSignal.timeout(10000) });
    if (!response.ok) {
      if (response.status === 401) expiresAt = 0;
      throw new Error('응답 시트 주소, 탭 이름과 읽기 권한을 확인하세요.');
    }
    return parseFormResponses((await response.json()).values || []);
  };
}

export function parseFormResponses([headers, ...rows]) {
  if (!headers) return [];
  const find = pattern => headers.findIndex(header => pattern.test(header));
  const columns = {
    timestamp: find(/타임스탬프|timestamp/i),
    name: find(/이름|성함/),
    nickname: find(/본캐\s*닉네임/),
    rank: find(/현\s*티어.*본인\s*명의/s),
    playingRank: find(/현\s*티어.*실제\s*자신/s),
    position: find(/본\s*포지션/),
    captain: find(/팀장\s*지원/),
    availability: find(/참가\s*의사/)
  };
  if (Object.values(columns).some(index => index < 0)) throw new Error('구글폼 응답 시트의 열 제목을 확인하세요.');
  return rows.flatMap(row => {
    const record = Object.fromEntries(Object.entries(columns).map(([key, index]) => [key, String(row[index] ?? '').trim()]));
    if (!record.timestamp || !record.name || !record.nickname) return [];
    const id = createHash('sha256').update(JSON.stringify([record.timestamp, record.name, record.nickname])).digest('hex');
    return [{ id, ...record }];
  });
}
