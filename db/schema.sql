-- Music Track: Songs, Spieler, Bestzeiten.
-- Die Tabellen sind von außen gesperrt. Das Spiel kommt nur über die Funktionen unten hinein.

create table public.players (
  id uuid primary key default gen_random_uuid(),
  secret_hash text not null unique,
  name text not null check (char_length(name) between 1 and 20),
  created_at timestamptz not null default now()
);

create table public.songs (
  id text primary key check (id ~ '^[0-9a-f]{16}$'),
  title text not null check (char_length(title) between 1 and 120),
  artist text not null default '' check (char_length(artist) <= 120),
  dur_ms integer not null check (dur_ms between 10000 and 1500000),
  par_ms integer not null check (par_ms between 5000 and 1500000),
  bp jsonb not null check (pg_column_size(bp) < 120000),
  fp text not null check (char_length(fp) between 40 and 40000),
  created_by uuid references public.players (id) on delete set null,
  created_at timestamptz not null default now()
);
create index songs_dur_idx on public.songs (dur_ms);
create index songs_created_by_idx on public.songs (created_by);

create table public.scores (
  song_id text not null references public.songs (id) on delete cascade,
  player_id uuid not null references public.players (id) on delete cascade,
  time_ms integer not null check (time_ms between 5000 and 3600000),
  splits integer[] not null default '{}' check (cardinality(splits) <= 200),
  hits integer not null default 0 check (hits between 0 and 20000),
  falls integer not null default 0 check (falls between 0 and 20000),
  ghost text not null default '' check (char_length(ghost) <= 120000),
  updated_at timestamptz not null default now(),
  primary key (song_id, player_id)
);
create index scores_rank_idx on public.scores (song_id, time_ms);
create index scores_player_idx on public.scores (player_id);

alter table public.players enable row level security;
alter table public.songs enable row level security;
alter table public.scores enable row level security;
revoke all on public.players, public.songs, public.scores from anon, authenticated;

create schema if not exists private;
revoke all on schema private from anon, authenticated;

create function private.player_of(p_secret text) returns uuid
language sql stable security definer set search_path = '' as $$
  select id from public.players
  where char_length(p_secret) between 24 and 200
    and secret_hash = encode(sha256(convert_to(p_secret, 'utf8')), 'hex')
$$;

-- Spieler anlegen oder umbenennen
create function public.save_player(p_secret text, p_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_name text := left(btrim(regexp_replace(p_name, '[[:cntrl:]]', '', 'g')), 20);
begin
  if char_length(p_secret) not between 24 and 200 then raise exception 'secret'; end if;
  if v_name = '' then raise exception 'name'; end if;
  insert into public.players (secret_hash, name)
  values (encode(sha256(convert_to(p_secret, 'utf8')), 'hex'), v_name)
  on conflict (secret_hash) do update set name = excluded.name
  returning id into v_id;
  return v_id;
end $$;

create function public.whoami(p_secret text) returns table (id uuid, name text)
language sql stable security definer set search_path = '' as $$
  select p.id, p.name from public.players p where p.id = private.player_of(p_secret)
$$;

-- Songs mit ähnlicher Länge, die ältesten zuerst; der Fingerabdruck wird im Browser verglichen
create function public.find_songs(p_id text, p_dur integer) returns table (id text, title text, artist text, dur_ms integer, par_ms integer, fp text)
language sql stable security definer set search_path = '' as $$
  select q.id, q.title, q.artist, q.dur_ms, q.par_ms, q.fp from (
    select s.* from public.songs s
    where s.id = p_id or s.dur_ms between p_dur - 9000 and p_dur + 9000
    order by (s.id = p_id) desc, abs(s.dur_ms - p_dur), s.created_at limit 80
  ) q order by q.created_at, q.id
$$;

create function public.get_song(p_id text) returns table (id text, title text, artist text, dur_ms integer, par_ms integer, fp text, bp jsonb)
language sql stable security definer set search_path = '' as $$
  select s.id, s.title, s.artist, s.dur_ms, s.par_ms, s.fp, s.bp from public.songs s where s.id = p_id
$$;

create function public.add_song(p_secret text, p_id text, p_title text, p_artist text, p_dur integer, p_par integer, p_bp jsonb, p_fp text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_player uuid := private.player_of(p_secret);
begin
  if v_player is null then raise exception 'player'; end if;
  if (select count(*) from public.songs s where s.created_by = v_player and s.created_at > now() - interval '1 day') >= 150 then raise exception 'limit'; end if;
  insert into public.songs (id, title, artist, dur_ms, par_ms, bp, fp, created_by)
  values (p_id, left(btrim(p_title), 120), left(btrim(coalesce(p_artist, '')), 120), p_dur, p_par, p_bp, p_fp, v_player)
  on conflict (id) do nothing;
  return true;
end $$;

create function public.leaderboard(p_song text) returns table (rank bigint, player_id uuid, name text, time_ms integer, hits integer, falls integer, updated_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select rank() over (order by c.time_ms), c.player_id, p.name, c.time_ms, c.hits, c.falls, c.updated_at
  from public.scores c join public.players p on p.id = c.player_id
  where c.song_id = p_song order by c.time_ms, c.updated_at limit 100
$$;

create function public.get_ghost(p_song text, p_player uuid) returns table (name text, time_ms integer, splits integer[], ghost text)
language sql stable security definer set search_path = '' as $$
  select p.name, c.time_ms, c.splits, c.ghost from public.scores c join public.players p on p.id = c.player_id
  where c.song_id = p_song and c.player_id = p_player
$$;

-- Zeit eintragen: zählt nur, wenn sie schneller ist als die bisherige
create function public.submit_score(p_secret text, p_song text, p_time integer, p_splits integer[], p_hits integer, p_falls integer, p_ghost text) returns table (rank bigint, total bigint, improved boolean)
language plpgsql security definer set search_path = '' as $$
declare v_player uuid := private.player_of(p_secret); v_par integer; v_old integer; v_better boolean;
begin
  if v_player is null then raise exception 'player'; end if;
  select s.par_ms into v_par from public.songs s where s.id = p_song;
  if v_par is null then raise exception 'song'; end if;
  if p_time < v_par * 0.5 then raise exception 'time'; end if;          -- halb so lang wie der Computerfahrer schafft niemand
  if coalesce(p_ghost, '') <> '' and char_length(p_ghost) < 24 then raise exception 'ghost'; end if;
  select c.time_ms into v_old from public.scores c where c.song_id = p_song and c.player_id = v_player;
  v_better := v_old is null or p_time < v_old;
  if v_better then
    insert into public.scores (song_id, player_id, time_ms, splits, hits, falls, ghost)
    values (p_song, v_player, p_time, coalesce(p_splits, '{}'), p_hits, p_falls, coalesce(p_ghost, ''))
    on conflict (song_id, player_id) do update
      set time_ms = excluded.time_ms, splits = excluded.splits, hits = excluded.hits, falls = excluded.falls, ghost = excluded.ghost, updated_at = now()
      where public.scores.time_ms > excluded.time_ms;
  end if;
  return query
    select (select count(*) + 1 from public.scores c where c.song_id = p_song and c.time_ms < least(p_time, coalesce(v_old, p_time))),
           (select count(*) from public.scores c where c.song_id = p_song), v_better;
end $$;

-- Songliste fürs Menü: eigene Zeit, beste Zeit, Zahl der Fahrer
create function public.song_list(p_secret text) returns table (id text, title text, artist text, dur_ms integer, par_ms integer, players bigint, best_ms integer, best_name text, my_ms integer, my_rank bigint, last_at timestamptz)
language sql stable security definer set search_path = '' as $$
  with me as (select private.player_of(p_secret) as pid),
  r as (select c.song_id, c.player_id, c.time_ms, c.updated_at, rank() over (partition by c.song_id order by c.time_ms) as rk, row_number() over (partition by c.song_id order by c.time_ms, c.updated_at) as rn from public.scores c)
  select s.id, s.title, s.artist, s.dur_ms, s.par_ms, count(r.player_id), min(r.time_ms),
    max(p.name) filter (where r.rn = 1), max(r.time_ms) filter (where r.player_id = (select pid from me)), max(r.rk) filter (where r.player_id = (select pid from me)), max(r.updated_at)
  from public.songs s join r on r.song_id = s.id join public.players p on p.id = r.player_id
  group by s.id order by max(r.updated_at) desc limit 200
$$;

revoke all on function private.player_of(text) from public, anon, authenticated;
do $$ declare f text; begin
  foreach f in array array['save_player(text,text)','whoami(text)','find_songs(text,integer)','get_song(text)','add_song(text,text,text,text,integer,integer,jsonb,text)','leaderboard(text)','get_ghost(text,uuid)','submit_score(text,text,integer,integer[],integer,integer,text)','song_list(text)'] loop
    execute format('revoke all on function public.%s from public', f);
    execute format('grant execute on function public.%s to anon, authenticated', f);
  end loop;
end $$;
