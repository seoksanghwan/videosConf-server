# VideosConf · API 및 실시간 통신 서버

[서비스 열기](https://videosconf-client.vercel.app) · [웹 클라이언트](https://github.com/seoksanghwan/videosConf-client/tree/restore/videosconf-2026) · [로컬 통화 테스트](https://github.com/seoksanghwan/videosConf-client/blob/restore/videosconf-2026/LOCAL.md)

2018년 화상 통화 포트폴리오를 2026년에 복구한 Node.js 서버입니다. Express 5와 Socket.IO 4로 로그인, 채널 관리, WebRTC 시그널링을 처리합니다. 운영 서버는 Railway에서 실행하며 채널 정보는 Supabase 서울 리전의 PostgreSQL에 저장합니다. 로컬 개발에서는 MongoDB도 지원합니다.

## 운영 환경

- Supabase Table Editor에서 스키마를 `videosconf`로 선택하고 `rooms` 테이블을 열면 채널을 확인할 수 있습니다. 기존 Atlas 채널은 이전하지 않았습니다.
- Cloudflare Realtime TURN이 직접 연결이 어려운 기기 사이의 통신을 중계합니다. Railway에서 임시 인증 정보 발급, 중계 연결 두 개 할당, 양방향 테스트 메시지 전송을 확인했습니다.

## 요청 흐름

| 경로 또는 이벤트 | 역할 |
| --- | --- |
| `POST /api/auth/login` | Firebase ID 토큰의 서명, 프로젝트와 Google 로그인 정보를 검증하고 1시간 유효한 세션 발급 |
| `initialList`, `addItem`, `removeItem` | 인증된 사용자에게 채널 목록 전달, 새 채널 생성, 소유자 삭제 처리 |
| `POST /passcheck` | 비밀번호 검증 후 사용자와 채널에 연결된 입장권 및 ICE 서버 정보 반환 |
| `joinCall`, `signal` | 입장권 확인 후 같은 채널 참여자 간 WebRTC 연결 정보 전달 |
| `GET /healthz` | 현재 DB의 채널 읽기 권한 확인 |

새 채널 비밀번호는 개별 salt와 scrypt로 해시합니다. 기존 PBKDF2 채널도 검증할 수 있습니다.

## 로컬 실행

Node.js 24, npm과 로컬 MongoDB가 필요합니다. MongoDB가 없다면 Docker로 실행합니다.

```bash
docker run -d --name videos-mongo -p 127.0.0.1:27017:27017 mongo:7.0
npm ci
npm test
LOCAL_GUEST=true npm start
```

테스트는 임시 로컬 DB를 만들어 사용한 후 삭제합니다. 게스트 모드는 개발 환경에서만 허용하며 서버는 루프백 주소에 바인딩됩니다. 기본 포트는 3100입니다. 로컬 TURN까지 실행하려면 마지막 명령 대신 `LOCAL_GUEST=true bash local-call.sh`를 사용합니다.

## Railway 배포

[환경 변수 예시](./.env.example)를 참고해 Railway 서비스의 Variables에 설정합니다. 로컬에서 환경 파일을 사용하려면 `node --env-file=.env app.js`로 실행합니다.

| 변수 | 설정 |
| --- | --- |
| `NODE_ENV` | 운영에서는 `production` |
| `CLIENT_ORIGIN` | 끝 슬래시가 없는 Vercel HTTPS 출처 |
| `FIREBASE_PROJECT_ID` | 클라이언트와 동일한 Firebase 프로젝트 ID |
| `SUPABASE_DB_URL` | 운영 DB의 Session pooler 연결 URI. Docker 빌드에서 Supabase 공개 CA 인증서를 받아 TLS 연결을 검증합니다. |
| `CF_TURN_KEY_ID`, `CF_TURN_API_TOKEN` | Cloudflare Realtime → TURN Server에서 함께 발급한 키 ID와 토큰을 사용합니다. Serverless SFU 키는 호환되지 않습니다. |
| `MONGODB_URI` | MongoDB를 사용할 때만 필요한 Atlas 연결 문자열. DB 이름 `videosconf`와 사용자 역할 `readWrite@videosconf`의 대소문자를 일치시킵니다. |
| `JWT_SECRET` | 무작위 32바이트 이상으로 생성한 서버 전용 비밀 값 |
| `TURN_URL`, `TURN_SECRET` | 자체 coturn 사용 시에만 지정합니다. 두 값을 지정하면 Cloudflare보다 우선합니다. |

- Dockerfile과 railway.json을 사용합니다. 참여자 상태와 입장권 서명 키가 메모리에 있어 한 인스턴스로 실행합니다.
- Atlas를 사용하는 경우에만 Atlas IP Access List에 서버 송신 IP를 허용합니다. 고정 IP가 없으면 재배포 후 주소가 바뀔 수 있습니다. 임시 허용 기간도 확인하세요.
- 배포 후 상태 확인, 채널 생성과 조회, 두 기기 통화를 검증합니다. 읽기 권한 검사만으로 쓰기 권한까지 확인할 수는 없습니다.
- 저장소 과거 기록에 포함된 인증 정보와 TLS 개인 키는 재사용하지 마세요.

## Supabase PostgreSQL 전환

Railway 서버에서만 `SUPABASE_DB_URL`을 설정합니다. 이 값이 있으면 PostgreSQL을 사용하고, 없으면 기존 MongoDB를 사용합니다. PostgreSQL 접속 실패 시 다른 DB로 자동 전환하지 않습니다. Firebase, Socket.IO, WebRTC와 클라이언트의 채널 ID 형식은 유지합니다.

1. Supabase에서 전용 프로젝트를 만들고 **Connect → Session pooler**의 5432 포트 URI를 준비합니다. 비밀번호 부분만 URL 인코딩하고 쿼리 문자열은 제외합니다. 외부 연결은 인증서를 검증하는 TLS를 사용합니다.
2. 서버가 처음 접속할 때 전용 스키마 `videosconf`와 `rooms` 테이블을 만들고 RLS를 켭니다. 테이블 소유자로 연결하며 Data API는 필요 없습니다. DB 주소를 클라이언트에 넣지 마세요.
3. 기존 채널을 유지하려면 쓰기를 멈추고 두 DB에 접속할 수 있는 환경에서 `MONGODB_URI`와 `SUPABASE_DB_URL`을 지정한 뒤 `npm run migrate`를 실행합니다. 로컬 환경 파일을 사용한다면 `node --env-file=.env model/migrate.js`를 실행합니다. 원본은 읽기만 하고 ID, 비밀번호 해시, salt, 소유자를 유지합니다. 동일한 행은 건너뛰고 제목이나 ID가 충돌하면 이번 복사 전체를 취소합니다.
4. 검증된 채널 수를 확인한 뒤 Railway에 새 버전과 변수를 함께 적용하고 상태 확인, 채널 생성, 통화, 삭제를 테스트합니다. 기존 Atlas는 보존합니다. 전환 이후의 새 쓰기는 Atlas로 동기화되지 않으므로 되돌리기 전 변경분을 확인합니다.

로컬 전용 PostgreSQL 주소를 `TEST_POSTGRES_URL`에 설정하고 `npm test`를 실행하면 이관 및 접근 권한 테스트가 추가됩니다. 호스트는 127.0.0.1이어야 합니다.

## 선택 설정

- Cloudflare Realtime TURN을 사용하려면 서버에 `CF_TURN_KEY_ID`와 `CF_TURN_API_TOKEN`을 설정합니다. 기존 coturn 설정이 우선합니다. 채널 비밀번호 검증 후에만 임시 자격 증명을 발급하며 발급이 실패하면 STUN을 이용한 직접 연결만 시도합니다.
- Atlas를 사용할 때만 Railway의 송신 IPv4를 두 곳에서 대조해 로그에 기록합니다. 기본값은 수동 등록입니다. 자동 등록은 `ATLAS_AUTO_ALLOW=true`와 프로젝트의 `ATLAS_PROJECT_ID`, `ATLAS_CLIENT_ID`, `ATLAS_CLIENT_SECRET`을 모두 지정하고 Atlas API에 해당 프로젝트의 IP 목록 관리 권한을 부여한 경우에만 사용합니다. 추가한 주소는 자동 삭제되지 않으므로 이전 주소와 임시 항목의 만료일을 직접 확인하세요.
