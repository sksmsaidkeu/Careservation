# PRD: Careservation (회의실 예약 시스템)

## 0. 문서 정보

| 항목 | 내용 |
|---|---|
| 제품명 | Careservation |
| 문서 버전 | v1.0 |
| 작성일 | 2026-07-14 |
| 데이터베이스 | Supabase (PostgreSQL) |
| 참고 자료 | `meetingroom_reservations.xlsx` (회의실목록, 예약현황 시트) |

---

## 1. 제품 개요

**Careservation**은 사내 회의실(1~6번, 총 6개)의 예약 현황을 한눈에 확인하고, 원하는 회의실의 빈 시간대를 클릭해 즉시 예약할 수 있는 회의실 예약 웹 서비스다.

기존에는 엑셀 파일(`meetingroom_reservations.xlsx`)로 회의실 목록과 예약 현황을 수기 관리했으며, 이 방식은 실시간 동기화가 안 되고 중복 예약(더블부킹)을 걸러낼 수 없다는 문제가 있었다. Careservation은 이 엑셀 시트 구조(회의실목록, 예약현황)를 Supabase 데이터베이스로 이전하고, 웹 UI에서 실시간으로 예약 상태를 확인·관리할 수 있도록 한다.

## 2. 목표

- 회의실 예약 현황을 실시간으로 조회할 수 있게 한다.
- 시간대를 클릭하는 것만으로 예약이 가능한, 마찰 없는 예약 플로우를 제공한다.
- 같은 회의실·같은 시간대의 중복 예약(더블부킹)을 시스템 차원에서 방지한다.
- 엑셀 수기 관리를 대체해 데이터 신뢰성과 접근성을 높인다.

### 비목표 (Out of Scope, v1)

- 사내 SSO/사번 연동, 이메일 인증(계정 활성화 메일 발송·확인) — 회원가입 시 이메일/비밀번호만으로 즉시 가입·로그인 처리 (7절 참고)
- 반복 예약(매주 회의 등), 예약 알림(이메일/슬랙), 회의실 장비 별도 예약
- 모바일 네이티브 앱 (반응형 웹으로 커버)

## 3. 대상 사용자

- **일반 임직원**: 회의실 현황을 조회하고 빈 시간에 예약하는 주 사용자
- **총무/관리자**: 회의실 목록(장비, 수용인원, 비고) 관리, 전체 예약 현황 관리·취소 권한

## 4. 참고 데이터 구조 (기존 엑셀 기준)

### 4.1 회의실목록 시트

| 컬럼 | 예시 |
|---|---|
| 회의실번호 | 1 |
| 회의실명 | 1번 회의실 (소회의실 A) |
| 수용인원 | 4 |
| 층 | 3층 |
| 보유장비 | TV, 화이트보드 |
| 비고 | 임원 보고용 우선 배정 (5번 회의실 예시) |

실제 6개 회의실:

| 번호 | 이름 | 수용인원 | 층 | 보유장비 | 비고 |
|---|---|---|---|---|---|
| 1 | 소회의실 A | 4 | 3층 | TV, 화이트보드 | - |
| 2 | 소회의실 B | 4 | 3층 | TV, 화이트보드 | - |
| 3 | 중회의실 A | 8 | 3층 | 빔프로젝터, 화상회의 카메라 | - |
| 4 | 중회의실 B | 8 | 4층 | 빔프로젝터, 화이트보드 | - |
| 5 | 대회의실 | 16 | 4층 | 빔프로젝터, 화상회의 카메라, 음향장비 | 임원 보고용 우선 배정 |
| 6 | 스튜디오 | 6 | 4층 | 방음시설, 녹화장비 | 면접/촬영 겸용 |

### 4.2 예약현황 시트

| 컬럼 | 설명 |
|---|---|
| 예약번호 | `B2026071` 형태의 고유 예약 코드 |
| 회의실번호 | 회의실목록.회의실번호 참조 |
| 예약자 | 예약한 사람 이름 |
| 부서 | 예약자 소속 부서 |
| 회의제목 | 회의 제목 |
| 예약일자 | YYYY-MM-DD |
| 시작시간 / 종료시간 | HH:MM |
| 상태 | 확정 / 취소 |

이 두 시트 구조가 Careservation의 `rooms`, `reservations` 테이블 설계의 기반이 된다 (5절 참고).

## 5. 데이터 모델 (Supabase / PostgreSQL)

```sql
-- 사용자 프로필 (Supabase Auth의 auth.users를 확장)
create table profiles (
  id          uuid primary key references auth.users(id) on delete cascade,
  name        text not null,
  department  text not null,
  created_at  timestamptz not null default now()
);

-- 회원가입 시 auth.users에 생성된 사용자를 profiles에도 자동 반영
create function public.handle_new_user()
returns trigger as $$
begin
  insert into public.profiles (id, name, department)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'name', ''),
    coalesce(new.raw_user_meta_data ->> 'department', '')
  );
  return new;
end;
$$ language plpgsql security definer;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- 회의실
create table rooms (
  id            smallint primary key,        -- 1~6, 엑셀의 회의실번호와 동일
  name          text not null,               -- '소회의실 A'
  capacity      smallint not null,
  floor         text not null,               -- '3층'
  equipment     text[] not null default '{}',-- ['TV', '화이트보드']
  note          text,
  created_at    timestamptz not null default now()
);

-- 예약
create table reservations (
  id              uuid primary key default gen_random_uuid(),
  reservation_code text not null unique,     -- 'B2026071' (자동 생성)
  room_id         smallint not null references rooms(id),
  reserver_id     uuid not null references profiles(id),
  title           text not null,
  reservation_date date not null,
  start_time      time not null,
  end_time        time not null,
  status          text not null default 'confirmed'
                    check (status in ('confirmed', 'cancelled')),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),

  check (end_time > start_time)
);

-- 같은 회의실·같은 날짜에 confirmed 상태인 예약끼리는 시간이 겹칠 수 없음
create extension if not exists btree_gist;

alter table reservations
  add constraint no_overlap_when_confirmed
  exclude using gist (
    room_id with =,
    reservation_date with =,
    tsrange(
      (reservation_date + start_time)::timestamp,
      (reservation_date + end_time)::timestamp
    ) with &&
  ) where (status = 'confirmed');
```

- **더블부킹 방지**는 애플리케이션 레벨 검증뿐 아니라 위 `exclude` 제약으로 DB 레벨에서도 강제한다. (동시에 두 사용자가 같은 시간대를 예약 시도해도 하나만 성공)
- `reservation_code`는 `B` + 연도 + 순번 형태로 애플리케이션 또는 DB 트리거에서 생성.
- **RLS(Row Level Security)**:
  - `profiles`: 로그인한 사용자는 자신의 프로필만 `select`/`update` 가능 (`id = auth.uid()`)
  - `reservations`: 로그인한 사용자(`authenticated` 역할)는 전체 예약을 `select` 가능(현황 조회는 모두에게 필요), `insert`는 `reserver_id = auth.uid()`인 경우만 허용, `update`(취소)는 본인 예약(`reserver_id = auth.uid()`) 또는 관리자 역할만 허용
  - `rooms`: 모든 로그인 사용자가 `select` 가능, 수정은 관리자 역할만 허용

## 6. 핵심 기능

### 6.1 회원가입 / 로그인 (Supabase Auth)

- 이메일 + 비밀번호로 회원가입하며, 가입 시 이름/부서를 함께 입력받아 `profiles`에 저장한다.
- **이메일 인증 절차 없이** 가입 즉시 로그인 상태가 된다. Supabase 프로젝트의 Auth 설정에서 `Confirm email`(이메일 확인) 옵션을 비활성화하여, `signUp()` 호출 시점에 바로 세션이 발급되도록 구성한다.
- 로그인 후에는 세션이 유지되며, 예약 생성 시 예약자 정보(이름/부서)는 로그인한 사용자의 프로필에서 자동으로 채워진다(직접 입력 불필요).
- 비밀번호 찾기/재설정 등 부가 인증 플로우는 v1 범위 밖으로 두고 향후 확장한다 (11절 참고).

### 6.2 회의실 목록/대시보드

- 로그인 후 홈 화면에서 1~6번 회의실을 카드 형태로 표시 (이름, 층, 수용인원, 보유장비, 오늘 예약 건수/현재 사용 중 여부)
- 카드 클릭 시 해당 회의실의 예약 현황 화면으로 이동

### 6.3 회의실별 예약 현황 조회 (핵심 기능)

- 회의실을 선택하면 **일별 타임테이블**(예: 09:00~18:00, 30분 단위 그리드)로 예약 현황을 표시
- 날짜를 이동(이전/다음/날짜선택)하며 다른 날짜의 현황도 조회 가능
- 예약된 시간대는 색상 블록으로 표시하고, 블록 클릭 시 예약 상세(예약자/부서/회의제목/상태) 확인
- 상태가 `취소`인 예약은 빈 시간대로 취급(다시 예약 가능)

### 6.4 시간대 클릭 예약 (핵심 기능)

- 타임테이블에서 비어있는 시간대를 클릭(또는 드래그로 여러 슬롯 선택)하면 예약 모달이 뜬다
- 모달 입력 항목: 회의 제목, 시작/종료 시간(클릭한 슬롯 기준 자동 입력, 조정 가능). 예약자 이름/부서는 로그인 세션에서 자동으로 채워지므로 별도 입력하지 않는다.
- 저장 시 서버(Supabase)에 즉시 반영되며, 동시에 다른 사용자가 같은 시간을 선점했다면 충돌 에러를 안내하고 화면을 최신 상태로 갱신
- 예약 완료 시 `reservation_code`가 자동 발급되어 확인 화면에 노출

### 6.5 예약 관리 (수정/취소)

- 본인이 만든 예약(또는 관리자)은 상세 화면에서 취소 가능 → `status`를 `cancelled`로 변경 (물리 삭제 아님, 이력 보존)
- 시간 변경이 필요한 경우 취소 후 재예약 방식 (v1 기준, 수정 기능은 향후 확장)

### 6.6 검색/필터

- 날짜, 부서, 예약자 기준으로 전체 예약 현황을 검색할 수 있는 목록 뷰 (관리자용)

## 7. 화면 구성 (User Flow)

1. **회원가입/로그인** → 이메일/비밀번호(+이름/부서) 입력 → 이메일 인증 없이 즉시 로그인 처리
2. **홈 (회의실 대시보드)** → 회의실 카드 6개
3. **회의실 상세 (예약 현황판)** → 날짜 선택 + 시간대 그리드
4. 빈 시간대 클릭 → **예약 모달** → 회의 제목/시간 입력 후 저장 → 그리드에 즉시 반영
5. 예약된 블록 클릭 → **예약 상세/취소 모달**
6. (관리자) **전체 예약 목록** 화면 → 검색/필터, 회의실 정보 관리

## 8. 비즈니스 규칙

- 운영 시간: 09:00~18:00 (조정 가능하도록 설정값으로 관리)
- 예약 최소 단위: 30분
- 같은 회의실 내 시간 중복 예약 불가 (`confirmed` 상태 기준)
- 예약 취소된 시간대는 즉시 재예약 가능
- 5번 회의실(대회의실)은 임원 보고 우선 배정 — v1에서는 비고 텍스트로 안내만 하고, 우선순위 로직은 향후 확장 과제로 둔다

## 9. 비기능 요구사항

- **실시간성**: Supabase Realtime을 구독해 다른 사용자의 예약 생성/취소가 화면에 즉시 반영되도록 한다.
- **동시성 안전성**: DB의 exclusion constraint로 동시 예약 요청 시에도 데이터 정합성을 보장한다.
- **인증/세션**: Supabase Auth 세션(JWT)을 기준으로 로그인 여부를 판별하며, 이메일 인증 절차 없이도 비밀번호 해시 저장 등 기본적인 인증 보안은 Supabase Auth가 제공하는 수준을 그대로 따른다.
- **반응형 UI**: PC/모바일 웹 브라우저에서 모두 사용 가능해야 한다.
- **성능**: 특정 회의실·날짜의 예약 조회는 인덱스(`room_id`, `reservation_date`)로 빠르게 응답한다.

## 10. 기술 스택 (제안)

- **프론트엔드**: 웹 SPA (React 등) + Tailwind 등 UI 라이브러리
- **백엔드/DB**: Supabase (PostgreSQL, Auth, Realtime, Row Level Security)
- **배포**: Vercel 등 정적/서버리스 호스팅

## 11. 향후 로드맵 (v2+)

- 사내 SSO 연동, 이메일 인증/비밀번호 재설정 플로우 도입
- 예약 알림(이메일/슬랙 연동)
- 반복 예약, 예약 수정 기능
- 회의실 이용률 통계 대시보드
- 대회의실(5번) 임원 우선 배정 로직 자동화
