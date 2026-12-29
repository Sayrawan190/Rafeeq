create table if not exists users (
  id uuid primary key default gen_random_uuid(),
  google_sub text not null unique,
  email text not null,
  name text not null,
  phone text not null default '',
  theme text not null default 'light' check (theme in ('light', 'dark')),
  weekly_goal numeric(4,1) not null default 5 check (weekly_goal between 0.5 and 200),
  last_page int check (last_page between 1 and 604),
  created_at timestamptz not null default now()
);
-- Chosen after the first sign-in, always lowercase. Null until then.
alter table users add column if not exists username text;
-- False until the user has told us what they memorized before, or skipped it.
alter table users add column if not exists onboarded boolean not null default false;
create unique index if not exists users_username on users (username);
-- One row is one person's consent. Alone it is a request; two people compete once each has a row for the other.
create table if not exists rivals (
  user_id uuid not null references users on delete cascade,
  rival_id uuid not null references users on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, rival_id),
  check (user_id <> rival_id)
);
create index if not exists rivals_rival on rivals (rival_id);
-- Invite links. Whoever opens one competes with its owner at once, so it is secret and expires.
create table if not exists invites (
  token_hash text primary key,
  user_id uuid not null references users on delete cascade,
  expires_at timestamptz not null
);
create index if not exists invites_user on invites (user_id);
create table if not exists sessions (
  token_hash text primary key,
  user_id uuid not null references users on delete cascade,
  expires_at timestamptz not null
);
create index if not exists sessions_user on sessions (user_id);
create table if not exists progress (
  user_id uuid not null references users on delete cascade,
  surah int not null check (surah between 1 and 114),
  status text not null default 'none' check (status in ('none', 'learning', 'memorized', 'mastered')),
  held_at date,
  mastered_at date,
  note text not null default '',
  primary key (user_id, surah)
);
-- Memorized before using the app: held_at is then only the day it was added, not an achievement.
alter table progress add column if not exists held_before boolean not null default false;
-- The part of a surah already memorized. Only set while its status is 'learning'.
alter table progress add column if not exists from_ayah int;
alter table progress add column if not exists to_ayah int;
-- The dates of a surah that is no longer marked as held or mastered, and since when. Marking it again soon brings them back.
alter table progress add column if not exists kept_held date;
alter table progress add column if not exists kept_before boolean;
alter table progress add column if not exists kept_mastered date;
alter table progress add column if not exists left_on date;
create table if not exists tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users on delete cascade,
  kind text not null check (kind in ('hifz', 'tathbit', 'review')),
  surah int not null check (surah between 1 and 114),
  from_page int not null check (from_page between 1 and 604),
  to_page int not null check (to_page between from_page and 604),
  day int not null check (day between 0 and 6),
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index if not exists tasks_user on tasks (user_id);
-- A task repeats every week, or has one day only. starts is that one day, or for a weekly task its first day when that is later than the week it was added in.
alter table tasks add column if not exists repeats boolean not null default true;
alter table tasks add column if not exists starts date;
-- The user's own day when it was added and deleted. The server's clock may still be on the day before.
alter table tasks add column if not exists created_day date;
alter table tasks add column if not exists deleted_day date;
-- One row per task per finished week (weeks start on Saturday).
create table if not exists task_done (
  task_id uuid not null references tasks on delete cascade,
  week date not null,
  day date not null,
  primary key (task_id, week)
);
-- This tick is what moved its surah from none to learning, so undoing it moves the surah back.
alter table task_done add column if not exists began boolean not null default false;
create table if not exists reviews (
  id bigint generated always as identity primary key,
  user_id uuid not null references users on delete cascade,
  surah int not null check (surah between 1 and 114),
  day date not null,
  task_id uuid references tasks on delete cascade,
  week date,
  unique (task_id, week)
);
create index if not exists reviews_user on reviews (user_id, surah);
create table if not exists bookmarks (
  user_id uuid not null references users on delete cascade,
  page int not null check (page between 1 and 604),
  created_at timestamptz not null default now(),
  primary key (user_id, page)
);
-- Notifications. notify_off lists the kinds switched off; remind_hour is in the user's own time zone.
alter table users add column if not exists notify_off text[] not null default '{}';
alter table users add column if not exists remind_hour int not null default 20;
alter table users add column if not exists tz text not null default 'Asia/Riyadh';
-- One row per browser that agreed to receive them.
create table if not exists push_subs (
  endpoint text primary key,
  user_id uuid not null references users on delete cascade,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);
create index if not exists push_subs_user on push_subs (user_id);
-- What was already sent, so nothing is sent twice.
create table if not exists notices (
  user_id uuid not null references users on delete cascade,
  key text not null,
  created_at timestamptz not null default now(),
  primary key (user_id, key)
);
create table if not exists settings (
  key text primary key,
  value jsonb not null
);
-- For the dashboard. The days each person opened the app, kept as days only.
create table if not exists visits (
  user_id uuid not null references users on delete cascade,
  day date not null,
  primary key (user_id, day)
);
create index if not exists visits_day on visits (day);
create table if not exists feedback (
  id bigint generated always as identity primary key,
  user_id uuid not null references users on delete cascade,
  kind text not null check (kind in ('complaint', 'idea')),
  body text not null,
  device text not null default '',
  created_at timestamptz not null default now(),
  done_at timestamptz
);
-- What went wrong, on the server or in someone's browser. key is the same for the same error in the same place.
create table if not exists errors (
  id bigint generated always as identity primary key,
  key text not null,
  source text not null check (source in ('app', 'server')),
  message text not null,
  detail text not null default '',
  place text not null default '',
  status int,
  user_id uuid references users on delete set null,
  device text not null default '',
  times int not null default 1,
  created_at timestamptz not null default now(),
  last_at timestamptz not null default now(),
  fixed_at timestamptz
);
create index if not exists errors_key on errors (key);
create table if not exists admin_sessions (
  token_hash text primary key,
  expires_at timestamptz not null
);
