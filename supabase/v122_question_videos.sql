-- v122: Har bir savolning video tahlili (katta YouTube videoning bir bo'lagi).
-- Video YouTube'da bitta bo'lib turadi; bazada faqat savol -> (video, boshi, oxiri) saqlanadi.
-- Bir savolning tahlili uning egizaklariga ham ko'rsatiladi:
--   1) oila orqali (questions.family_id — takrorlash mocklari va twinlar);
--   2) «shakl» orqali: sonlarini # bilan almashtirgandagi matni bir xil savollar (boshqa mockdagi
--      aynan o'sha savol yoki sonlari o'zgargan varianti).

-- Savol «shakli»: bo'sh joylarsiz, kichik harfli, har bir son # bilan almashtirilgan matnning md5 i.
alter table questions add column if not exists shape_hash text generated always as (
  md5(
    regexp_replace(
      regexp_replace(
        lower(coalesce(passage, '') || '|' || prompt || '|' || coalesce(equations::text, '') || '|' || coalesce(choices::text, '')),
        '\s+', '', 'g'
      ),
      '[0-9]+(\.[0-9]+)?', '#', 'g'
    )
  )
) stored;
create index if not exists questions_shape_hash_idx on questions (shape_hash);

create table if not exists question_videos (
  id uuid primary key default gen_random_uuid(),
  question_id uuid not null unique,      -- videoda aynan tahlil qilingan savol (questions.id)
  test_label text not null,              -- o'sha savolning mocki
  q_label text,                          -- videoda qanday atalgani: «Math M1 · 5-savol»
  video_id text not null,                -- 11 belgili YouTube id
  start_sec integer not null check (start_sec >= 0),
  end_sec integer not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (end_sec > start_sec)
);
create index if not exists question_videos_test_idx on question_videos (test_label);
alter table question_videos enable row level security;

-- Kim qaysi bo'lakni qachon ochdi — bepul tarif kunlik limiti uchun (bir kunda bir bo'lak bir marta sanaladi).
create table if not exists question_video_views (
  user_id uuid not null,
  segment_id uuid not null,
  question_id uuid,                      -- o'quvchining o'z savoli (egizak bo'lishi mumkin)
  viewed_on date not null default ((now() at time zone 'Asia/Tashkent')::date),
  created_at timestamptz not null default now(),
  primary key (user_id, segment_id, viewed_on)
);
create index if not exists question_video_views_day_idx on question_video_views (user_id, viewed_on);
alter table question_video_views enable row level security;
