# 공개 서버 실행

## 맥북에서 실행

현재 맥북에는 `cloudflared`가 설치되어 있다. 별도 호스팅 서버 없이 터널을 통해 로컬 웹사이트를 외부 HTTPS 주소로 연결할 수 있다. 맥북의 전원과 인터넷 연결을 유지한다.

터미널 하나에서 서버를 실행한다.

```sh
PORT=3100 COOKIE_SECURE=1 caffeinate -i npm start
```

같은 포트의 서버가 이미 실행 중이라면 종료한 후 위 명령으로 다시 실행한다. 다른 터미널에서 터널을 실행한다.

```sh
cloudflared tunnel --url http://127.0.0.1:3100
```

출력되는 HTTPS `trycloudflare.com` 주소로 접속한다. HTTPS 주소에서 운영자 로그인을 확인하고 참가자에게 공유한다. 서버와 터널 중 하나가 종료되면 외부 접속도 종료된다. `caffeinate -i`는 유휴 잠자기를 막으며 덮개를 닫거나 맥북을 종료하는 경우에는 접속이 끊길 수 있다. DB와 백업은 맥북의 `.data` 폴더에 보관한다.

Quick Tunnel은 테스트용 임시 주소이며 재실행할 때 주소가 바뀐다. 고정 주소로 운영하려면 Cloudflare 계정과 관리 가능한 도메인을 사용하는 고정 Tunnel을 설정한다. [Cloudflare 안내](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/)

## Render 가입과 배포

추후 상시 호스팅이 필요하면 Render에서 GitHub 계정으로 가입하고 New → Web Service에서 JeonsContest 저장소와 `codex/tournament-rules-and-features` 브랜치를 선택한다. Build Command는 `npm test`, Start Command는 `npm start`로 설정한다. 서버 1대와 `/var/data`에 연결되는 영구 디스크 1GB를 사용한다. 유료 리소스이므로 Render에 표시되는 요금을 확인한 뒤 생성한다.

- 서버는 Node.js 22.16.0, 시작 명령은 `npm start`, 상태 확인 경로는 `/healthz`이다.
- 생성할 때 `ADMIN_PIN`에 숫자 6~12자리 PIN을 설정한다.
- `HOST=0.0.0.0`, `DATA_DIR=/var/data`, `COOKIE_SECURE=1`, `DEMO_MODE=0`이 설정된다.
- 배포 완료 후 Render의 HTTPS 주소로 접속한다. 운영자 로그인, 참가자 명단, 경매 시작 전 상태를 확인한다.
- 서버는 한 대로 실행한다. 디스크를 사용하는 서버는 재배포 중 잠깐 연결이 끊길 수 있다.

참고 자료는 [Render Node 배포 안내](https://render.com/docs/deploy-node-express-app), [영구 디스크](https://render.com/docs/disks), [요금표](https://render.com/pricing)다.

## 실제 데이터 이전

로컬 데이터는 Git에 포함되지 않는다. 첫 공개 실행 전에 로컬 DB를 백업한 뒤 Render의 비공개 SSH/SCP 경로를 사용해 `/var/data/live.sqlite`로 전송한다. 서버가 종료된 상태에서 빈 대상 경로로 전송한다. 기존 대상 DB가 있다면 먼저 서버를 정지하고 그 DB도 백업한다. 덮어쓸 대상을 확인한다.

```sh
node scripts/database.js backup .data/live.sqlite .data/live-transfer.sqlite
```

세션과 인증 정보도 백업에 포함된다. Render에서 설정한 `ADMIN_PIN`은 가져온 DB의 운영자 PIN을 갱신할 수 있다. SQLite WAL 파일을 직접 복사하지 말고 백업 명령으로 생성한 단일 파일을 전송한다. 전송 후 참가자·신청·경매 상태를 운영자 화면에서 확인한다.

## 구글폼과 Riot 설정

Render 서비스의 Secret Files에 Google 서비스 계정 JSON을 `google-credentials.json` 이름으로 등록한다. 환경변수를 설정한다.

```text
FORM_RESPONSE_SHEET_ID=응답_시트_ID
FORM_RESPONSE_RANGE='설문지 응답 시트1'!A:Z
FORM_GOOGLE_CREDENTIALS_FILE=/etc/secrets/google-credentials.json
RIOT_API_KEY=발급받은_Riot_API_키
```

Google 서비스 계정은 해당 시트의 뷰어여야 한다. 로컬 계정 키와 Riot 키는 비공개 환경 설정으로 전달한다.

Riot 개발자 포털에서 API 키를 발급받아 `RIOT_API_KEY`로 설정한다. 운영자가 참가자 행의 **전적 갱신**을 누르면 한국 서버 솔로 랭크 티어·승패를 조회한다. 동일 Riot ID 조회 결과는 5분간 재사용한다. 만료된 키나 조회 제한이면 오류를 표시하며 기존 전적을 유지한다. 실제 공개 운영에 필요한 API 키 유형과 승인 요건은 [Riot 개발자 문서](https://developer.riotgames.com/docs/lol)를 확인한다.

화면에는 Riot에서 확인한 현재 티어가 표시된다. 경매 기준 티어와 이미 지급된 포인트는 전적 조회로 바뀌지 않는다. 포인트 기준을 수정하려면 명단 준비 단계에서 운영자가 **수정 → 경매 기준 티어**를 변경한다.

## 백업과 복구

서버 시작 시와 이후 6시간마다 `DATA_DIR/backups`에 일관된 SQLite 백업을 만든다. 모드별 최신 28개를 보관한다. 같은 디스크의 백업이므로 디스크 손실에 대비하려면 주기적으로 별도 저장소에 내려받는다.

```sh
node scripts/database.js backup .data/live.sqlite .data/manual-backup.sqlite
node scripts/database.js restore .data/manual-backup.sqlite .data/recovered/live.sqlite
```

대상 파일은 새 경로여야 한다. 복구 명령은 DB 무결성을 검사하고 로그인 세션을 비운다. 서버를 종료한 다음 `DATA_DIR=.data/recovered npm start`로 복구된 DB를 실행한다. Google·Riot 환경 설정과 서비스 계정 키는 DB 백업에 포함되지 않으므로 별도로 보관한다.
