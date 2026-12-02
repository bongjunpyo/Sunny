# backend — 서버 API · CMS · 데이터 · 배포

담당: **이재원**

규칙은 [`AGENTS.md`](AGENTS.md). API 규격은 [`../docs/CONTRACT_API.md`](../docs/CONTRACT_API.md).

## 폴더

```
backend/
├── sanity/       Sanity Studio · 스키마          (첫 이슈에서 생성)
└── postgres/     역할 초기화 · migration 도구/SQL · 검증 · 업무 schema 검토안

frontend/
├── app/api/      Next.js 서버 API                 ← 이재원
└── lib/server/   서버 전용 클라이언트              ← 이재원
```

## 외부 서비스 — 단일 진실 원천

| 서비스 | 용도 | 프로젝트 이름 | 소유 계정 | 팀장 접근 |
|---|---|---|---|---|
| Sanity | 컬렉션 · 제품 · 제작 기록 · 이미지 | 만든 뒤 기록 | 만든 뒤 기록 | 초대 |
| PostgreSQL | 주문 요청 · 인증 세션 | 개발: Docker 로컬 DB · 운영: 미정 | 운영 호스팅 정한 뒤 기록 | — |
| Cloudflare R2 | 고객 사진(비공개) | 만든 뒤 기록 | 만든 뒤 기록 | 초대 |
| 메일 발송 | 가입 인증 · 비밀번호 재설정 메일 | 이재원이 선택(#71) | 만든 뒤 기록 | — |
| jun + Cloudflare 터널 | main 자동 배포 | deploy/jun/README.md | 팀장 관리 | 서버 접근 권한 |
| 공공데이터포털 | 기상청 생활기상지수 인증키 | — | 만든 뒤 기록 (인코딩/디코딩 중 사용한 키 표기) | — |

**비밀값(키 · 토큰 · 비밀번호)은 여기에 적지 않는다.**

## 환경변수 이름 — 단일 진실 원천 (초안, 이재원 확정)

| 이름 | 공개 | 읽는 곳 | 용도 |
|---|:---:|---|---|
| `NEXT_PUBLIC_API_MODE` | O | `lib/api.ts` | 화면 데이터 모드 `mock` \| `api` (없으면 mock) |
| `SANITY_PROJECT_ID` | X | `lib/server/` | Sanity 프로젝트 |
| `SANITY_DATASET` | X | `lib/server/` | Sanity 데이터셋 |
| `SANITY_API_READ_TOKEN` | X | `lib/server/` | 비공개·초안 콘텐츠 읽기 |
| `KMA_SERVICE_KEY` | X | `lib/server/` | 기상청 API 키. 하늘상태는 단기예보 조회서비스 활용신청 필요 |
| `SUNNY_PG_PORT` | X | 개발 DB 도구 / Compose | 로컬 DB 포트, 기본 5434 |
| `SUNNY_PG_ADMIN_PASSWORD` | X | 개발 DB 도구 / Compose | 로컬 관리 역할 초기화·인증 |
| `SUNNY_PG_APP_PASSWORD` | X | 개발 DB 도구 / Compose | 로컬 업무 역할 초기화·인증 |
| `SUNNY_PG_AUTH_PASSWORD` | X | 개발 DB 도구 / Compose | 로컬 인증 역할 초기화·인증 |
| `AUTH_ENABLED` | X | 서버 인증 handler | 명시적으로 true일 때 활성화. 기본 비활성 |
| `AUTH_DATABASE_URL` | X | 서버 인증 pool | sunny_auth 전용 PostgreSQL 연결 |
| `DATABASE_URL` | X | 서버 업무 pool | sunny_app 전용 PostgreSQL 연결 |
| `BETTER_AUTH_SECRET` | X | Better Auth | 32자 이상 고엔트로피 세션 서명 비밀값 |
| `BETTER_AUTH_URL` | X | Better Auth / Origin 검사 | 앱의 고정 origin. 로컬 기본 http://localhost:3000 |
| `RESEND_API_KEY` | X | 인증 메일 발송 | Resend 서버 API 키 |
| `AUTH_EMAIL_FROM` | X | 인증 메일 발송 | 검증된 팀 도메인의 인증 발신자 |
| `KAKAO_ENABLED` | X | 카카오 로그인 | true + 두 키가 있을 때만 활성화 |
| `KAKAO_CLIENT_ID` | X | 카카오 로그인 | 카카오 앱 REST API 키, 서버 전용 |
| `KAKAO_CLIENT_SECRET` | X | 카카오 로그인 | 카카오 앱 Client Secret, 서버 전용 |
| `AUTH_DEV_LOCAL_MAIL` | X | 개발 인증 메일 | development + loopback에서만 true 허용. 비공개 로컬 파일 저장 |
| `PHOTO_UPLOAD_ENABLED` | X | 사진 API | true + development + loopback + AUTH_ENABLED일 때만 활성화. production 강제 차단 |
| `R2_ACCOUNT_ID` | X | R2 adapter | Cloudflare 계정 ID (32자리 hex), 서버 endpoint 구성 |
| `R2_BUCKET_NAME` | X | R2 adapter | 고객 사진 전용 private 개발 버킷 이름 |
| `R2_ACCESS_KEY_ID` | X | R2 adapter | 해당 개발 버킷만 허용한 R2 Object Read & Write 키 ID |
| `R2_SECRET_ACCESS_KEY` | X | R2 adapter | R2 S3 비밀 키 |

브라우저는 Sanity·DB·기상청 서버 키를 받지 않는다. R2에는 서버가 발급한 특정 객체의 PUT/GET 서명 URL로만
직접 접근하며 자격증명은 서버에 둔다. 서버 키에 `NEXT_PUBLIC_`을 붙이지 않는다.
바뀌면 [`../frontend/.env.example`](../frontend/.env.example)도 같은 PR에서 고친다.

`SUNNY_PG_*` 값은 ignored `backend/.env.local`에만 둔다. `prepare`는 누락된 개발 DB 값만 생성하고 기존 설정·비밀번호를 보존한다. Python 도구는 이 파일의 값을 사용해 같은 이름의 셸 환경변수와 `COMPOSE_*`가 다른 DB/설정으로 덮어쓰지 못하게 한다. 전체 `docker compose config` 출력에는 비밀번호가 펼쳐질 수 있으므로 `config -q`만 사용한다.

Next.js 인증·DB 연결·메일·R2 이름은 위 표를 따른다. 앱 런타임에 관리 연결 문자열을 사용하지 않는다.
실제 앱 값은 `frontend/.env.local`과 승인된 배포 환경에만 둔다.

## 하늘상태 API — #80

공공데이터포털의 [기상청 단기예보 조회서비스](https://www.data.go.kr/data/15084084/openapi.do)에 별도로 활용신청한다. 승인 뒤 일반 인증키 **Decoding** 값을 개발용 `frontend/.env.local`의 `KMA_SERVICE_KEY`에 등록한다. 서버가 요청 파라미터를 만들 때 한 번 인코딩한다. jun에서 사용하려면 서버의 `web.env`에 같은 이름으로 설정하고 배포 절차에 따라 웹에 반영한다.

서버는 `getUltraSrtFcst`에서 같은 예보 시각의 `SKY`와 `PTY`를 읽는다. 한국 시각 기준 최신 `:30` 발표분에 아직 자료가 없으면 한 시간 전 발표분으로 한 번 더 조회한다. 마지막 정상 응답은 프로세스에서 30분간 재사용한다. 조회 실패 시에는 마지막 정상값과 수신 시각을 돌려주고, 서버가 재시작돼 정상값이 없으면 `unknown`으로 응답한다. 실패 뒤에는 1분 후 재확인한다.

로컬 Next.js 실행 후 `curl -s http://localhost:3000/api/sky`로 응답을 확인한다. 키를 빈 값으로 둔 별도 서버 프로세스에서 시작하면 `unknown`과 `stale: true`를 확인할 수 있다. 응답의 정본은 [하늘상태 계약](../docs/CONTRACT_API.md#하늘상태-계약--80)이다.

## 개발 PostgreSQL — #79

설계는 [`postgres-design.md`](postgres-design.md), 미확정 업무 table/column 제안은
[`postgres/schema-proposal.md`](postgres/schema-proposal.md)에 있다. 기반 구현은 업무/API 계약을 대체하지 않는다.

필요한 도구: Docker Desktop/Compose, Python 3.10 이상. 호스트 TCP 검증에는 `psql`도 필요하다.
Python은 로컬 개발 도구에만 사용하며 Python 서버/추가 라이브러리를 설치하지 않는다.
Next.js는 기존 Node 24/npm 방식으로 실행한다.

저장소 루트에서:

```sh
python3 backend/postgres/manage.py prepare
python3 backend/postgres/manage.py up
python3 backend/postgres/manage.py migrate
python3 backend/postgres/manage.py check
python3 backend/postgres/manage.py status
```

Windows에서 Python 실행 이름이 `python`이면 `python3` 대신 `python`을 쓴다.

DB는 `postgres:17-bookworm`, `sunny`, `127.0.0.1:5434`이며 컨테이너 내부 포트는 5432다.
프로젝트는 `sunny-dev`, 볼륨은 `sunny-dev_pgdata`. 기존 DB·Supabase 서비스·볼륨과 분리한다.
포트가 이미 사용 중이면 도구가 실패하고 기존 프로세스를 종료하지 않는다.
초기화 스크립트는 컨테이너 내부에 복사해 읽기 권한을 고정한 뒤 공식 entrypoint가 최초 1회 읽도록 한다.
최초 이미지 다운로드가 느리면 `docker compose --env-file backend/.env.local -f backend/docker-compose.yml pull db`를 먼저 실행한다.
`restart: unless-stopped`이므로 실행 중이던 DB는 Docker 재시작 시 다시 시작하며, 명시적으로 중지한 DB는 자동 시작하지 않는다.

역할은 다음과 같다.

| 역할 | 사용 |
|---|---|
| `sunny_admin` | 로컬 관리·migration·DBeaver 관리 연결. 앱에서 사용 금지 |
| `sunny_owner` | NOLOGIN schema/table 소유 역할. runtime에 멤버십 없음 |
| `sunny_app` | 업무 schema USAGE, CONNECT. 계약 확정 migration에서 필요한 DML/RLS 추가 |
| `sunny_auth` | 인증 schema USAGE, CONNECT. 인증 구현에서 adapter에 필요한 DML 추가 |

runtime은 NOSUPERUSER/NOCREATEDB/NOCREATEROLE/NOINHERIT/NOBYPASSRLS이고 DB CREATE/TEMP 권한이 없다.
`postgres`·`template1`의 PUBLIC CONNECT/TEMP도 회수하며 runtime의 접속은 거부된다.
runtime 검색 경로는 `pg_catalog, app` / `pg_catalog, auth`로 시스템 함수를 먼저 찾는다.
`0001`은 `sunny_meta.schema_migrations`만 만든다. #90의 `0002_authentication.sql`은
`auth.user/session/account/verification` 4개를 추가한다. #93의 `0003_photo_uploads.sql`은
사진 메타데이터·검사 시도 업무 테이블을 추가한다. #100의 미적용 주문 SQL은 팀장 리뷰에 따라
`0004_order_requests.sql` 하나로 통합해 처음부터 여러 품목·수량·팔찌 7칸/목걸이 3개·동의를 만든다.
기존 sunny 인증 DB는 보존하며 새 주문 구조는 별도 임시 DB에서 검증한다. 리뷰·결제·설문 테이블은 만들지 않는다.

### DBeaver

New Database Connection → PostgreSQL을 선택하고 다음 두 연결을 만든다.
비밀번호는 `backend/.env.local`의 해당 값으로 로컬에서 입력하고 **Save password는 해제**한다.

| 연결 이름 | Host | Port | Database | User | 비밀번호 항목 |
|---|---|---|---|---|---|
| `sunny-dev-admin` | 127.0.0.1 | 5434 | sunny | sunny_admin | SUNNY_PG_ADMIN_PASSWORD |
| `sunny-dev-app` | 127.0.0.1 | 5434 | sunny | sunny_app | SUNNY_PG_APP_PASSWORD |

포트를 바꿨다면 실제 `SUNNY_PG_PORT`를 쓴다. 각각 Test Connection → Finish 후 SQL Editor에서 확인한다.

```sql
SELECT current_database(), current_user;
SELECT 1;
```

관리 연결에서만 [`postgres/verify.sql`](postgres/verify.sql)을 조회한다.
앱 연결에서 관리 table 조회·CREATE TABLE·SET ROLE sunny_owner는 거부돼야 한다.
DBeaver Create Table/컬럼 편집으로 schema를 변경하지 않는다.

### Migration과 검증

`postgres/migrations/0001_database_foundation.sql`은 schema·이력 table·권한을 만든다.
새 SQL 파일은 마지막 파일 다음 연속 순번을 쓰며, 적용한 파일을 고치거나 이름을 바꾸지 않는다.
SQL 파일의 psql 메타 명령과 트랜잭션 종료/시작은 거부한다. PostgreSQL과 같은 비ASCII 식별자·달러 태그 경계로 검사하며, SQL 함수의 `BEGIN ATOMIC … END`와 `ROLLBACK [WORK|TRANSACTION] TO [SAVEPOINT]`는 허용한다. runner가 파일별 트랜잭션을 소유한다.
같은 psql 세션의 advisory lock 안에서 이력/checksum을 확인하고 DDL과 이력을 함께 commit한다.
동일 파일의 재실행은 skip이며 이력 변조·누락·순번 불일치는 실패한다.
0001은 schema를 만드는 관리자 기반 migration이다. 0002 이후에는 runner가 `SET LOCAL ROLE sunny_owner`를 적용해
table·sequence·function을 소유 역할로 생성한다. 파일마다 역할·검색 경로를 초기화한다.
함수의 PUBLIC EXECUTE 기본 권한은 schema별이 아닌 전역에서 회수한다. runtime 함수 실행은 후속 migration이 명시적으로 부여한다.
`check`는 domain·enum 등 독립 타입을 포함한 객체 소유자·전역 함수 기본 권한·비밀번호 인증·타 DB 접속 거부까지 검증한다. 직접 역할 전환은 별도 정적 차단하지 않으며, 이로 인한 잘못된 소유자는 적용 후 `check`에서 탐지한다.

```sh
PYTHONDONTWRITEBYTECODE=1 python3 -Werror -m unittest discover -s backend/postgres/tests -v
PYTHONDONTWRITEBYTECODE=1 SUNNY_DB_TESTS=1 python3 -Werror -m unittest discover -s backend/postgres/tests -v
```

두 번째 명령은 **이 프로젝트의 로컬 sunny DB만** 사용한다. 실패 migration의 테스트 DDL은
트랜잭션 rollback되고 이력에 남지 않는다. 비밀값/실고객 데이터는 테스트에 넣지 않는다.
미적용 migration이 있으면 통합 테스트가 즉시 중단되므로 먼저 `migrate`를 완료한다.
함수·identity sequence 소유자와 PUBLIC EXECUTE 테스트도 rollback되는 probe만 사용한다.

### 종료와 복구

```sh
python3 backend/postgres/manage.py down
python3 backend/postgres/manage.py up
```

`down`은 볼륨을 보존한다. `down -v`, DB/volume 삭제로 인증 오류를 해결하지 않는다.
비밀번호 파일 변경은 기존 DB 비밀번호를 자동 변경하지 않는다. 포트/DB/역할/현재 유효 자격증명을 먼저 확인한다.
기존 Sunny 볼륨이 있고 비밀번호가 누락됐으면 `prepare`는 새 비밀번호를 생성하지 않는다.
최초 초기화가 실패한 볼륨도 자동 재초기화하지 않는다. 로그와 실제 역할 존재를 확인하고
검토한 복구 절차를 사용한다. 운영 DB·프로덕션 환경변수·기존 Supabase 폐기는 별도 작업이다.

PR #81의 병합 전 0001·초기화 보완은 새 빈 DB에서 검증한다. 예전 0001을 이미 적용한 DB는 checksum이 달라
자동 재적용되지 않으며 init 스크립트도 다시 실행되지 않는다. 이력을 직접 고치거나 기존 볼륨을 삭제하지 않는다.
데이터가 있으면 보존·백업을 우선하고, 팀장과 별도의 이관 절차를 정한 뒤 적용한다.

## 인증 DB·서버 — #90

Better Auth **1.7.10**, pg **8.23.1**, @types/pg **8.23.1**, server-only **0.0.1**을 고정했다.
사용자·세션·계정·인증정보 PK와 user FK는 PostgreSQL **uuid**다. 설치 버전의
`better-auth/db/migration` 생성 SQL을 바탕으로 migration을 작성했고 schema introspection으로 대조한다.
추가한 제약은 account의 providerId/accountId 복합 UNIQUE와 인증 전용 역할 RLS·최소 DML 권한이다.
런타임에서 CLI migrate나 자동 schema 생성은 실행하지 않는다.

```sh
# 저장소 루트, 기존 개발 DB를 보존한다
python3 backend/postgres/manage.py up
python3 backend/postgres/manage.py migrate
node backend/auth/prepare-local.mjs
cd frontend
npm run dev
```

Node 24를 사용한다. 로컬 준비 도구는 기존 frontend/.env.local 값을 덮어쓰지 않고 누락된 이름만
추가하고 빈 placeholder만 채우며 값은 출력하지 않는다. 기존 AUTH_ENABLED=false가 있으면 담당자가 로컬에서 true로 변경해야 한다.
AUTH_DATABASE_URL은 sunny_auth, DATABASE_URL은 sunny_app만 사용한다. 관리자 연결은 앱에 넣지 않는다.
두 앱 pool도 `pg_catalog`를 먼저 검색하도록 지정해 #81의 DB 역할 설정을 덮어쓰지 않는다.
`localhost`와 `127.0.0.1`은 다른 Origin이므로 브라우저 주소와 BETTER_AUTH_URL을 맞춘다.

인증 API·DTO·오류·개발 정책의 정본은 [CONTRACT_API.md 인증 절](../docs/CONTRACT_API.md#인증-계약--pr-92)이다.
구현 근거와 검증 범위는 [auth-contract.md](auth-contract.md)를 본다.
로그인/가입 화면과 lib/auth.ts는 인증 API에 연결한다. 상품/CMS의 NEXT_PUBLIC_API_MODE와 무관하며
브라우저 localStorage의 기존 mock 회원 값은 읽거나 자동 이관하지 않는다. 이전에 화면 시안에서 가입했다면 다시 가입한다.

```sh
cd frontend
npm run test:auth
npm run typecheck
npm test
npm run build
```

인증 통합 테스트는 **로컬 127.0.0.1의 sunny DB만** 사용한다. test mailer가 인증 링크를 메모리에만
보관하고 가짜 .invalid 회원·게스트를 만들었다가 자신이 만든 ID만 정리한다. 토큰/쿠키/비밀번호를 출력하지 않는다.
실제 Resend 메일을 보내지 않는다. 운영 DB/실제 고객 데이터에 실행하지 않는다.
Better Auth의 읽기 전용 migration 대조는 `schemaName=auth`를 명시한다. 검색 경로의 첫 schema를
목표로 추정하는 CLI 기본값은 `pg_catalog` 우선인 런타임 연결에 사용하지 않으며, 반환된 DDL을 실행하지 않는다.
게스트 재사용 시 갱신 쿠키, 실제 native 429의 Retry-After, 메일 장애 503과 동시 요청 격리도 검증한다.

실제 발송에는 RESEND_API_KEY와 검증된 AUTH_EMAIL_FROM이 필요하다. 둘 다 없고 로컬 개발 메일도
켜지지 않았다면 가입/재발송은 DB 변경 전 503이다. 로컬 개발은 frontend/.env.local에 아래를 명시한 후
개발 서버를 재시작한다. prepare-local은 메일 방식을 임의로 선택하지 않는다.
발송 도중 실패해도 가입 완료로 응답하지 않는다. 계정이 인증 대기로 남았다면 발송 복구 후 재발송한다.

```dotenv
AUTH_DEV_LOCAL_MAIL=true
```

NODE_ENV=development이고 BETTER_AUTH_URL이 localhost/127.0.0.1/[::1]인 경우만 적용된다. 운영에서는
이 옵션이 true여도 로컬 저장을 허용하지 않는다. 실제 발송 설정이 없으면 운영 가입은 계속 차단된다.
`frontend/.sunny-auth-mail/`에 가입/재발송마다 HTML/txt 메일이 생성된다(디렉터리 700·파일 600, Git 제외).
Finder에서 해당 폴더의 최신 HTML을 열고 **이메일 인증 완료하기**를 누르거나 txt의 원문 URL 한 줄을
주소창에 붙여넣으면 된다. HTML 소스의 &amp; 문구를 주소창에 복사하지 않는다.
잘못 인코딩된 token=... 쿼리는 정해진 형태만 한 번 복원하며 서명/만료는 그대로 검사한다.
인증 후에는 토큰 없는 /login?auth=email-verified로 이동하며, 실패하면 재발송 안내를 표시한다.
인증 링크 자체는 API JSON/터미널에 출력하지 않고 HTTP 메일함도 만들지 않는다. 파일을 공유하지 않는다.
가입 직후 auth.user/emailVerified=false와 auth.account(비밀번호 해시)가 저장되며, 인증 후 별도 로그인해야
auth.session이 생긴다. 약관은 현재 UI 확인만 하고 이력을 저장하지 않으며 선택 마케팅 동의는 비활성화했다.
동의 버전·증빙 DB 수집은 별도 계약/migration이 필요하다.

Next 개발 요청 로그는 /api/auth/를 제외한다. 운영 접근 로그도 인증 query를 마스킹해야 한다.
DBeaver에서는 `sunny-dev-admin` 관리 연결의 `auth` schema를 새로고침하면 4개 테이블을 볼 수 있다.
`sunny_app` 연결에서 인증 테이블이 안 보이는 것은 의도한 권한 분리다. 새 SQL 탭/자동 커밋 조회를 사용한다.

```sql
SELECT id, name, email, "emailVerified", "isAnonymous", "createdAt"
FROM auth."user" ORDER BY "createdAt" DESC;

-- 비밀번호 원문/해시·세션 토큰은 조회 결과에 출력하지 않는다.
SELECT "userId", "providerId", password IS NOT NULL AS has_password
FROM auth.account;
```

#81 기반과 #65 사진 계약은 main에 머지되어 이 브랜치에도 반영했다. 인증 정본의 공동 리뷰 후
팀장이 #92 머지를 판단한다. 여기서 사진/주문 데이터를 생성하지 않는다.
세션 수명·비밀번호·요청 제한 수치는 정본 인증 절의 개발 검토값이다. 메모리 요청 제한은 단일 개발
프로세스용이며 **jun 다중 프로세스 운영 전에 공유 제한 저장소/정책을 확정**해야 한다.
운영 인증은 기본 비활성이며, 활성화 전에 공동 계약·실제 메일·HTTPS·검증된 DB TLS·공유 제한을 확인한다.
2026-10-16 `npm audit --omit=dev`에서 기존 main의 Next 16.3.5(critical), sharp 0.35.4(high),
source-map-js 1.2.1(high) 권고가 확인됐다. Better Auth/pg 신규 직접 의존성의 권고는 없었다.
공통 의존성 수정은 팀장 후속 요청이며 보안 업데이트와 회귀 검증 전 운영 활성화하지 않는다.

## 배포

main 머지 → jun 자동 빌드·검증·배포는 [jun 배포 절차](../deploy/jun/README.md)를 따른다.
운영 인증 DB·TLS·Resend·환경변수와 공개 활성화 조건은 [운영 인증 준비](deploy/README.md)를 따른다.

## 카카오 로그인 — 같은 #90 / PR #92 추가 구현

기존 Better Auth 1.7.10과 auth 테이블을 사용한다. 별도 SDK/라이브러리/테이블을 추가하지 않는다.
`frontend/.env.local`에서 위 서버 전용 KAKAO_* 세 이름을 준비하고 개발 서버를 재시작한다.
키 미설정/플래그 false이면 카카오 버튼만 준비 중으로 표시하고 이메일 인증은 유지한다.

개발자 콘솔에서 담당자가 직접 준비할 항목:
1. 팀 카카오 앱의 카카오 로그인 활성화, REST API 키와 Client Secret 확인.
2. Redirect URI `http://localhost:3000/api/auth/callback/kakao` 등록. localhost/127.0.0.1 혼용 금지.
   운영은 고정 HTTPS 도메인 + 동일 경로를 별도로 등록하며 임의 미리보기 주소를 신뢰하지 않는다.
3. account_email/profile_nickname 동의항목과 이메일 제공 권한 확인. profile_image/전화번호/생일은 요청하지 않는다.
   이메일 제공 조건은 [카카오 설정 안내](https://developers.kakao.com/docs/ko/kakaologin/prerequisite)와
   [Better Auth 카카오](https://better-auth.com/docs/authentication/kakao)를 확인한다.
4. 앱의 테스트 허용 계정/공개 상태 및 개인정보 처리방침·서비스 자체 동의 절차를 확인한다.

키는 채팅/PR/스크린샷에 붙이지 않는다. 코드 검증은 모의 카카오 응답 + 실제 로컬 PG이며
실제 카카오 계정 연동/실제 Resend 전달/운영 활성화 완료를 뜻하지 않는다.
동일 이메일 기존 회원 자동 연결 OFF, 게스트 보존, 카카오 이메일 미제공 거부·미인증 메일 인증을 유지한다.
카카오 제공자가 유효하고 인증된 이메일을 반환한 경우 별도 서비스 메일을 중복 발송하지 않는다.
동의 증빙 DB·추가 이메일 수집/명시적 계정 연결은 후속 공동 계약이며 현재 범위에서 우회 구현하지 않는다.

실제 Next 개발 서버가 실행 중일 때 저장소 루트에서 `node backend/auth/tests/http-flow.mjs`로
새 합성 .invalid 회원의 가입/DB 저장 → 정상·잘못 인코딩된 메일 인증 → 로그인/DB 세션 → 로그아웃을 확인한다.
기존 메일/실 사용자 링크를 대신 사용하지 않는다. 테스트는 로컬 origin·개발 파일 메일 설정만 허용한다.
검증용 EmailProof 회원과 비공개 OS 임시 fixture를 남겨 브라우저 확인에 사용할 수 있다.
테스트 도중 실패하면 생성된 합성 회원/메일이 남을 수 있다. 실제 고객 데이터/기존 볼륨은 삭제하지 않는다.

## 주문 요청 시연 — #100 / 계약 #101

| 변수 | 위치 | 설명 |
|---|---|---|
| `ORDER_DEMO_ENABLED` | frontend/.env.local · 서버 전용 | 기본 false. AUTH_ENABLED=true·NODE_ENV=development·BETTER_AUTH_URL의 http loopback Origin일 때만 주문 시연 허용 |

기존 `DATABASE_URL`의 sunny_app과 `AUTH_DATABASE_URL`의 sunny_auth를 재사용한다. 새 결제 키/SDK/외부 서비스는 없다.
production·원격 주소는 flag와 무관하게 차단한다. 정본/시연 정책은 [주문 계약안](../docs/CONTRACT_API.md#주문-요청-저장본인-조회--시연-계약안),
독립 DB 검증/화면 연결·남은 리뷰는 [orders/README.md](orders/README.md)를 본다. 기존 DB에 새 주문 migration을 적용하거나 운영을 활성화하지 않았다.
