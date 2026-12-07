-- ============================================================================
-- CosmoFishing — Complete Supabase Schema, RLS Policies & RPC Functions
-- Paste and run this entire script once in the Supabase SQL Editor.
-- Safe to re-run (idempotent).
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Helper: generate 6-char player code [2-9A-HJ-NP-Z]{6}
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.gen_player_code()
RETURNS text
LANGUAGE plpgsql
AS $$
DECLARE
  chars CONSTANT text := '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  out_code text := '';
  i int;
BEGIN
  FOR i IN 1..6 LOOP
    out_code := out_code || substr(chars, floor(random() * length(chars))::int + 1, 1);
  END LOOP;
  RETURN out_code;
END;
$$;

-- ----------------------------------------------------------------------------
-- 2. Tables
-- ----------------------------------------------------------------------------

-- Player profiles, cloud save, online status, bans & admin flag
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  ma text UNIQUE NOT NULL,
  ten text,
  ten_lower text UNIQUE,
  ten_doi_count int NOT NULL DEFAULT 0,
  ten_doi_luc timestamptz,
  shared jsonb,
  shared_rev int NOT NULL DEFAULT 1,
  rest jsonb,
  rest_at bigint NOT NULL DEFAULT 0,
  rest_by text,
  is_admin boolean NOT NULL DEFAULT false,
  ban_until timestamptz,
  ban_reason text,
  online_room text,
  online_pond text,
  online_seat int,
  online_seen timestamptz,
  hide_location boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_profiles_ma ON public.profiles(ma);
CREATE INDEX IF NOT EXISTS idx_profiles_online ON public.profiles(online_room, online_seen);

-- All-time biggest fish records per (player, pond, species)
CREATE TABLE IF NOT EXISTS public.fish_records (
  id bigserial PRIMARY KEY,
  ma text NOT NULL,
  pond_id text NOT NULL,
  species_id text NOT NULL,
  weight double precision NOT NULL,
  caught_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (ma, pond_id, species_id)
);

CREATE INDEX IF NOT EXISTS idx_fish_records_pond_sp ON public.fish_records(pond_id, species_id, weight DESC);
CREATE INDEX IF NOT EXISTS idx_fish_records_ma ON public.fish_records(ma);

-- Weekly catches per (week_key UTC+7, pond, player)
CREATE TABLE IF NOT EXISTS public.weekly_catches (
  week_key text NOT NULL,
  pond_id text NOT NULL,
  ma text NOT NULL,
  total_kg double precision NOT NULL DEFAULT 0,
  catch_count int NOT NULL DEFAULT 0,
  biggest_sp text,
  biggest_w double precision NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (week_key, pond_id, ma)
);

CREATE INDEX IF NOT EXISTS idx_weekly_catches_week_pond ON public.weekly_catches(week_key, pond_id, total_kg DESC);

-- Hourly tournament catches
CREATE TABLE IF NOT EXISTS public.tournament_catches (
  tournament_id text NOT NULL,
  pond_id text NOT NULL,
  kieu text NOT NULL DEFAULT 'kg',
  ma text NOT NULL,
  total_kg double precision NOT NULL DEFAULT 0,
  catch_count int NOT NULL DEFAULT 0,
  biggest_w double precision NOT NULL DEFAULT 0,
  last_catch_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tournament_id, ma)
);

CREATE INDEX IF NOT EXISTS idx_tournament_catches_tid ON public.tournament_catches(tournament_id);

-- Claimed hourly tournament prizes
CREATE TABLE IF NOT EXISTS public.tournament_claims (
  tournament_id text NOT NULL,
  ma text NOT NULL,
  rank int NOT NULL,
  reward int NOT NULL,
  claimed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tournament_id, ma)
);

-- Clubs (Hoi cau)
CREATE TABLE IF NOT EXISTS public.clubs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ten text NOT NULL,
  ten_lower text UNIQUE NOT NULL,
  the text UNIQUE NOT NULL,
  gt text NOT NULL DEFAULT '',
  mo boolean NOT NULL DEFAULT true,
  truong_ma text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_clubs_the ON public.clubs(the);

-- Club members
CREATE TABLE IF NOT EXISTS public.club_members (
  club_id uuid NOT NULL REFERENCES public.clubs(id) ON DELETE CASCADE,
  ma text UNIQUE NOT NULL,
  vai text NOT NULL CHECK (vai IN ('truong', 'pho', 'tv')),
  joined_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (club_id, ma)
);

CREATE INDEX IF NOT EXISTS idx_club_members_club ON public.club_members(club_id);

-- Club join requests
CREATE TABLE IF NOT EXISTS public.club_requests (
  club_id uuid NOT NULL REFERENCES public.clubs(id) ON DELETE CASCADE,
  ma text NOT NULL,
  requested_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (club_id, ma)
);

-- Club weekly scores
CREATE TABLE IF NOT EXISTS public.club_weekly_scores (
  week_key text NOT NULL,
  club_id uuid NOT NULL REFERENCES public.clubs(id) ON DELETE CASCADE,
  ma text NOT NULL,
  total_kg double precision NOT NULL DEFAULT 0,
  catch_count int NOT NULL DEFAULT 0,
  PRIMARY KEY (week_key, club_id, ma)
);

CREATE INDEX IF NOT EXISTS idx_club_weekly_week ON public.club_weekly_scores(week_key, club_id);

-- Player reports
CREATE TABLE IF NOT EXISTS public.reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  target_ma text NOT NULL,
  reporter_ma text NOT NULL,
  ly text NOT NULL,
  ghi text NOT NULL DEFAULT '',
  day_key text NOT NULL,
  resolved boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (reporter_ma, target_ma, day_key)
);

CREATE INDEX IF NOT EXISTS idx_reports_unresolved ON public.reports(resolved, created_at DESC);

-- Referral invites (Moi ban)
CREATE TABLE IF NOT EXISTS public.invites (
  code text PRIMARY KEY,
  owner_device text UNIQUE NOT NULL,
  owner_ma text,
  owner_ten text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.invite_redemptions (
  id bigserial PRIMARY KEY,
  code text NOT NULL REFERENCES public.invites(code) ON DELETE CASCADE,
  invitee_device text UNIQUE NOT NULL,
  invitee_ten text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_invite_redemptions_code ON public.invite_redemptions(code);

-- Player feedback (Gopy)
CREATE TABLE IF NOT EXISTS public.feedback (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL DEFAULT 'y',
  star int NOT NULL DEFAULT 0,
  text text NOT NULL,
  name text NOT NULL DEFAULT '',
  info text NOT NULL DEFAULT '',
  ma text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Daily activity stats (opens & check-ins)
CREATE TABLE IF NOT EXISTS public.daily_activity (
  day_key text NOT NULL,
  actor_key text NOT NULL,
  logged_in boolean NOT NULL DEFAULT false,
  checked_in boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (day_key, actor_key)
);

CREATE INDEX IF NOT EXISTS idx_daily_activity_day ON public.daily_activity(day_key);

-- Daily online stats
CREATE TABLE IF NOT EXISTS public.daily_online_stats (
  day_key text PRIMARY KEY,
  peak_online int NOT NULL DEFAULT 0,
  unique_players text[] NOT NULL DEFAULT '{}',
  catch_count int NOT NULL DEFAULT 0,
  catch_kg double precision NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------------------
-- 3. Public-safe profile view (never exposes cloud save JSON or private fields)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE VIEW public.public_profiles AS
SELECT
  ma,
  ten,
  ban_until,
  ban_reason,
  CASE
    WHEN hide_location THEN NULL
    WHEN online_seen IS NOT NULL AND online_seen > now() - interval '2 minutes' THEN online_room
    ELSE NULL
  END AS online_room,
  CASE
    WHEN hide_location THEN NULL
    WHEN online_seen IS NOT NULL AND online_seen > now() - interval '2 minutes' THEN online_pond
    ELSE NULL
  END AS online_pond,
  online_seen,
  hide_location
FROM public.profiles;

GRANT SELECT ON public.public_profiles TO anon, authenticated;

-- ----------------------------------------------------------------------------
-- 4. Enable Row Level Security (RLS)
-- ----------------------------------------------------------------------------
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fish_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.weekly_catches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tournament_catches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tournament_claims ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clubs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.club_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.club_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.club_weekly_scores ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invites ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invite_redemptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.feedback ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.daily_activity ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.daily_online_stats ENABLE ROW LEVEL SECURITY;

-- Profiles: own row read/update only (public fields read via public_profiles view)
DROP POLICY IF EXISTS "profiles_select_own" ON public.profiles;
CREATE POLICY "profiles_select_own" ON public.profiles
  FOR SELECT TO authenticated
  USING (auth.uid() = id);

DROP POLICY IF EXISTS "profiles_update_own_presence" ON public.profiles;
CREATE POLICY "profiles_update_own_presence" ON public.profiles
  FOR UPDATE TO authenticated
  USING (auth.uid() = id)
  WITH CHECK (auth.uid() = id);

-- Public read tables (leaderboards, tournaments, clubs)
DROP POLICY IF EXISTS "fish_records_read_all" ON public.fish_records;
CREATE POLICY "fish_records_read_all" ON public.fish_records
  FOR SELECT TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "weekly_catches_read_all" ON public.weekly_catches;
CREATE POLICY "weekly_catches_read_all" ON public.weekly_catches
  FOR SELECT TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "tournament_catches_read_all" ON public.tournament_catches;
CREATE POLICY "tournament_catches_read_all" ON public.tournament_catches
  FOR SELECT TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "tournament_claims_read_own" ON public.tournament_claims;
CREATE POLICY "tournament_claims_read_own" ON public.tournament_claims
  FOR SELECT TO authenticated
  USING (ma = (SELECT ma FROM public.profiles WHERE id = auth.uid()));

DROP POLICY IF EXISTS "clubs_read_all" ON public.clubs;
CREATE POLICY "clubs_read_all" ON public.clubs
  FOR SELECT TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "club_members_read_all" ON public.club_members;
CREATE POLICY "club_members_read_all" ON public.club_members
  FOR SELECT TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "club_requests_read_auth" ON public.club_requests;
CREATE POLICY "club_requests_read_auth" ON public.club_requests
  FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "club_weekly_scores_read_all" ON public.club_weekly_scores;
CREATE POLICY "club_weekly_scores_read_all" ON public.club_weekly_scores
  FOR SELECT TO anon, authenticated USING (true);

-- Feedback: anyone can insert
DROP POLICY IF EXISTS "feedback_insert_all" ON public.feedback;
CREATE POLICY "feedback_insert_all" ON public.feedback
  FOR INSERT TO anon, authenticated
  WITH CHECK (char_length(text) >= 3 AND char_length(text) <= 2000);

-- ----------------------------------------------------------------------------
-- 5. RPC Functions (SECURITY DEFINER)
-- ----------------------------------------------------------------------------

-- 5.1 Ensure profile exists for current auth user
CREATE OR REPLACE FUNCTION public.ensure_profile()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_row public.profiles%ROWTYPE;
  v_code text;
  v_is_new boolean := false;
  v_tries int := 0;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'why', 'het');
  END IF;

  SELECT * INTO v_row FROM public.profiles WHERE id = v_uid;
  IF NOT FOUND THEN
    v_is_new := true;
    LOOP
      v_tries := v_tries + 1;
      v_code := public.gen_player_code();
      BEGIN
        INSERT INTO public.profiles (id, ma) VALUES (v_uid, v_code)
        RETURNING * INTO v_row;
        EXIT;
      EXCEPTION WHEN unique_violation THEN
        IF v_tries > 20 THEN
          RAISE EXCEPTION 'Could not generate unique player code';
        END IF;
      END;
    END LOOP;
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'moi', v_is_new,
    'ma', v_row.ma,
    'ten', COALESCE(v_row.ten, ''),
    'doiLuc', COALESCE((extract(epoch FROM v_row.ten_doi_luc) * 1000)::bigint, 0),
    'doiNgay', 30,
    'shared', v_row.shared,
    'sharedRev', v_row.shared_rev,
    'rest', v_row.rest,
    'restAt', v_row.rest_at,
    'restBy', COALESCE(v_row.rest_by, ''),
    'chu', v_row.is_admin,
    'cam', CASE
      WHEN v_row.ban_until IS NOT NULL AND v_row.ban_until > now() THEN
        jsonb_build_object('den', (extract(epoch FROM v_row.ban_until) * 1000)::bigint, 'lyDo', COALESCE(v_row.ban_reason, ''))
      ELSE NULL
    END
  );
END;
$$;

-- 5.2 Save cloud progress
CREATE OR REPLACE FUNCTION public.save_profile_data(
  p_shared jsonb,
  p_rest jsonb DEFAULT NULL,
  p_rest_at bigint DEFAULT 0,
  p_rest_by text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_row public.profiles%ROWTYPE;
  v_now_ms bigint := (extract(epoch FROM now()) * 1000)::bigint;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'why', 'het');
  END IF;

  SELECT * INTO v_row FROM public.profiles WHERE id = v_uid FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'why', 'het');
  END IF;

  IF p_rest IS NOT NULL AND v_row.rest IS NOT NULL AND v_row.rest_at > p_rest_at AND COALESCE(v_row.rest_by, '') <> COALESCE(p_rest_by, '') THEN
    -- Conflict from another device: still update shared, return latest rest
    UPDATE public.profiles
    SET shared = COALESCE(p_shared, shared),
        shared_rev = shared_rev + 1,
        updated_at = now()
    WHERE id = v_uid
    RETURNING * INTO v_row;

    RETURN jsonb_build_object(
      'ok', true,
      'conflict', true,
      'shared', v_row.shared,
      'sharedRev', v_row.shared_rev,
      'rest', v_row.rest,
      'restAt', v_row.rest_at
    );
  END IF;

  UPDATE public.profiles
  SET shared = COALESCE(p_shared, shared),
      shared_rev = shared_rev + 1,
      rest = COALESCE(p_rest, rest),
      rest_at = CASE WHEN p_rest IS NOT NULL THEN v_now_ms ELSE rest_at END,
      rest_by = CASE WHEN p_rest IS NOT NULL THEN p_rest_by ELSE rest_by END,
      updated_at = now()
  WHERE id = v_uid
  RETURNING * INTO v_row;

  RETURN jsonb_build_object(
    'ok', true,
    'conflict', false,
    'shared', v_row.shared,
    'sharedRev', v_row.shared_rev,
    'restAt', v_row.rest_at
  );
END;
$$;

-- 5.3 Set or change unique player display name
CREATE OR REPLACE FUNCTION public.set_player_name(p_ten text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_row public.profiles%ROWTYPE;
  v_clean text;
  v_lower text;
  v_next_allowed timestamptz;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'why', 'het');
  END IF;

  v_clean := btrim(regexp_replace(COALESCE(p_ten, ''), '\s+', ' ', 'g'));
  IF v_clean = '' THEN
    RETURN jsonb_build_object('ok', false, 'why', 'trong');
  END IF;
  IF char_length(v_clean) < 3 OR char_length(v_clean) > 20 THEN
    RETURN jsonb_build_object('ok', false, 'why', 'dodai');
  END IF;
  IF v_clean ~ '[<>"''&\\`]' THEN
    RETURN jsonb_build_object('ok', false, 'why', 'kytu');
  END IF;

  v_lower := lower(v_clean);
  IF v_lower IN ('admin', 'administrator', 'moderator', 'gm', 'system', 'support', 'ผู้ดูแล', 'แอดมิน') THEN
    RETURN jsonb_build_object('ok', false, 'why', 'giurieng');
  END IF;

  SELECT * INTO v_row FROM public.profiles WHERE id = v_uid FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'why', 'het');
  END IF;

  IF v_row.ten_doi_luc IS NOT NULL AND v_row.ten_doi_luc > now() THEN
    RETURN jsonb_build_object('ok', false, 'why', 'chuadoi', 'doiLuc', (extract(epoch FROM v_row.ten_doi_luc) * 1000)::bigint);
  END IF;

  IF EXISTS (SELECT 1 FROM public.profiles WHERE ten_lower = v_lower AND id <> v_uid) THEN
    RETURN jsonb_build_object('ok', false, 'why', 'trung');
  END IF;

  -- First name set = count 1 (free immediate edit allowed once), second+ = 30 day cooldown
  IF v_row.ten_doi_count >= 1 THEN
    v_next_allowed := now() + interval '30 days';
  ELSE
    v_next_allowed := NULL;
  END IF;

  UPDATE public.profiles
  SET ten = v_clean,
      ten_lower = v_lower,
      ten_doi_count = ten_doi_count + 1,
      ten_doi_luc = v_next_allowed,
      updated_at = now()
  WHERE id = v_uid
  RETURNING * INTO v_row;

  RETURN jsonb_build_object(
    'ok', true,
    'ten', v_row.ten,
    'doiLuc', COALESCE((extract(epoch FROM v_row.ten_doi_luc) * 1000)::bigint, 0),
    'doiNgay', 30
  );
END;
$$;

-- 5.4 Delete own account data (releases name, leaves club, wipes cloud save)
CREATE OR REPLACE FUNCTION public.delete_my_account()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_ma text;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'why', 'het');
  END IF;

  SELECT ma INTO v_ma FROM public.profiles WHERE id = v_uid;
  IF v_ma IS NOT NULL THEN
    PERFORM public.club_leave();
    DELETE FROM public.club_requests WHERE ma = v_ma;
    DELETE FROM public.fish_records WHERE ma = v_ma;
    DELETE FROM public.weekly_catches WHERE ma = v_ma;
    DELETE FROM public.profiles WHERE id = v_uid;
  END IF;

  RETURN jsonb_build_object('ok', true);
END;
$$;

-- 5.5 Update online presence heartbeat
CREATE OR REPLACE FUNCTION public.heartbeat_online(
  p_room text,
  p_pond text,
  p_seat int,
  p_hide boolean,
  p_day_key text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_ma text;
  v_cnt int;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'why', 've');
  END IF;

  UPDATE public.profiles
  SET online_room = p_room,
      online_pond = p_pond,
      online_seat = p_seat,
      online_seen = CASE WHEN p_room IS NULL THEN online_seen ELSE now() END,
      hide_location = COALESCE(p_hide, hide_location)
  WHERE id = v_uid
  RETURNING ma INTO v_ma;

  IF p_room IS NOT NULL AND p_day_key IS NOT NULL AND v_ma IS NOT NULL THEN
    SELECT count(*) INTO v_cnt
    FROM public.profiles
    WHERE online_room IS NOT NULL AND online_seen > now() - interval '2 minutes';

    INSERT INTO public.daily_online_stats (day_key, peak_online, unique_players)
    VALUES (p_day_key, GREATEST(1, v_cnt), ARRAY[v_ma])
    ON CONFLICT (day_key) DO UPDATE SET
      peak_online = GREATEST(public.daily_online_stats.peak_online, GREATEST(1, v_cnt)),
      unique_players = CASE
        WHEN v_ma = ANY(public.daily_online_stats.unique_players) THEN public.daily_online_stats.unique_players
        ELSE array_append(public.daily_online_stats.unique_players, v_ma)
      END,
      updated_at = now();
  END IF;

  RETURN jsonb_build_object('ok', true);
END;
$$;

-- 5.6 Record online fish catch (records + weekly + club + tournament + daily stats)
CREATE OR REPLACE FUNCTION public.record_online_catch(
  p_pond text,
  p_sp text,
  p_w double precision,
  p_week_key text,
  p_tourn_id text DEFAULT NULL,
  p_tourn_kieu text DEFAULT NULL,
  p_day_key text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_prof public.profiles%ROWTYPE;
  v_club_id uuid;
  v_w double precision := round(GREATEST(0, COALESCE(p_w, 0))::numeric, 3)::double precision;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'why', 've');
  END IF;

  SELECT * INTO v_prof FROM public.profiles WHERE id = v_uid;
  IF NOT FOUND OR v_prof.ten IS NULL OR v_prof.ten = '' THEN
    RETURN jsonb_build_object('ok', false, 'why', 've');
  END IF;

  IF v_prof.ban_until IS NOT NULL AND v_prof.ban_until > now() THEN
    RETURN jsonb_build_object('ok', false, 'why', 'cam', 'den', (extract(epoch FROM v_prof.ban_until) * 1000)::bigint, 'lyDo', COALESCE(v_prof.ban_reason, ''));
  END IF;

  IF p_pond NOT IN ('rophi', 'diec', 'tram') OR v_w <= 0 OR v_w > 100 THEN
    RETURN jsonb_build_object('ok', false, 'why', 'sai');
  END IF;

  -- All-time fish record
  INSERT INTO public.fish_records (ma, pond_id, species_id, weight, caught_at)
  VALUES (v_prof.ma, p_pond, p_sp, v_w, now())
  ON CONFLICT (ma, pond_id, species_id) DO UPDATE SET
    weight = GREATEST(public.fish_records.weight, EXCLUDED.weight),
    caught_at = CASE WHEN EXCLUDED.weight > public.fish_records.weight THEN now() ELSE public.fish_records.caught_at END;

  -- Weekly catch totals
  IF p_week_key IS NOT NULL AND p_week_key <> '' THEN
    INSERT INTO public.weekly_catches (week_key, pond_id, ma, total_kg, catch_count, biggest_sp, biggest_w, updated_at)
    VALUES (p_week_key, p_pond, v_prof.ma, v_w, 1, p_sp, v_w, now())
    ON CONFLICT (week_key, pond_id, ma) DO UPDATE SET
      total_kg = round((public.weekly_catches.total_kg + v_w)::numeric, 3)::double precision,
      catch_count = public.weekly_catches.catch_count + 1,
      biggest_sp = CASE WHEN v_w > public.weekly_catches.biggest_w THEN p_sp ELSE public.weekly_catches.biggest_sp END,
      biggest_w = GREATEST(public.weekly_catches.biggest_w, v_w),
      updated_at = now();

    -- Club weekly score
    SELECT club_id INTO v_club_id FROM public.club_members WHERE ma = v_prof.ma;
    IF v_club_id IS NOT NULL THEN
      INSERT INTO public.club_weekly_scores (week_key, club_id, ma, total_kg, catch_count)
      VALUES (p_week_key, v_club_id, v_prof.ma, v_w, 1)
      ON CONFLICT (week_key, club_id, ma) DO UPDATE SET
        total_kg = round((public.club_weekly_scores.total_kg + v_w)::numeric, 3)::double precision,
        catch_count = public.club_weekly_scores.catch_count + 1;
    END IF;
  END IF;

  -- Hourly tournament catch
  IF p_tourn_id IS NOT NULL AND p_tourn_id <> '' THEN
    INSERT INTO public.tournament_catches (tournament_id, pond_id, kieu, ma, total_kg, catch_count, biggest_w, last_catch_at)
    VALUES (p_tourn_id, p_pond, COALESCE(p_tourn_kieu, 'kg'), v_prof.ma, v_w, 1, v_w, now())
    ON CONFLICT (tournament_id, ma) DO UPDATE SET
      total_kg = round((public.tournament_catches.total_kg + v_w)::numeric, 3)::double precision,
      catch_count = public.tournament_catches.catch_count + 1,
      biggest_w = GREATEST(public.tournament_catches.biggest_w, v_w),
      last_catch_at = now();
  END IF;

  -- Daily online stats
  IF p_day_key IS NOT NULL AND p_day_key <> '' THEN
    INSERT INTO public.daily_online_stats (day_key, peak_online, unique_players, catch_count, catch_kg)
    VALUES (p_day_key, 1, ARRAY[v_prof.ma], 1, v_w)
    ON CONFLICT (day_key) DO UPDATE SET
      unique_players = CASE
        WHEN v_prof.ma = ANY(public.daily_online_stats.unique_players) THEN public.daily_online_stats.unique_players
        ELSE array_append(public.daily_online_stats.unique_players, v_prof.ma)
      END,
      catch_count = public.daily_online_stats.catch_count + 1,
      catch_kg = round((public.daily_online_stats.catch_kg + v_w)::numeric, 3)::double precision,
      updated_at = now();
  END IF;

  RETURN jsonb_build_object('ok', true, 'tinh', true);
END;
$$;

-- 5.7 Claim hourly tournament prize
CREATE OR REPLACE FUNCTION public.claim_tournament_prize(
  p_tourn_id text,
  p_rank int,
  p_reward int
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_ma text;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'why', 've');
  END IF;

  SELECT ma INTO v_ma FROM public.profiles WHERE id = v_uid;
  IF v_ma IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'why', 've');
  END IF;

  INSERT INTO public.tournament_claims (tournament_id, ma, rank, reward)
  VALUES (p_tourn_id, v_ma, p_rank, p_reward)
  ON CONFLICT (tournament_id, ma) DO NOTHING;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'why', 'da-linh');
  END IF;

  RETURN jsonb_build_object('ok', true, 'reward', p_reward);
END;
$$;

-- 5.8 Clubs RPCs
CREATE OR REPLACE FUNCTION public.club_create(p_ten text, p_the text, p_mo boolean, p_gt text DEFAULT '')
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_prof public.profiles%ROWTYPE;
  v_ten text := btrim(regexp_replace(COALESCE(p_ten, ''), '\s+', ' ', 'g'));
  v_the text := upper(regexp_replace(COALESCE(p_the, ''), '[^A-Za-z0-9]', '', 'g'));
  v_gt text := left(btrim(COALESCE(p_gt, '')), 120);
  v_club_id uuid;
BEGIN
  IF v_uid IS NULL THEN RETURN jsonb_build_object('ok', false, 'why', 've'); END IF;
  SELECT * INTO v_prof FROM public.profiles WHERE id = v_uid;
  IF NOT FOUND OR COALESCE(v_prof.ten, '') = '' THEN RETURN jsonb_build_object('ok', false, 'why', 've'); END IF;
  IF v_prof.ban_until IS NOT NULL AND v_prof.ban_until > now() THEN
    RETURN jsonb_build_object('ok', false, 'why', 'cam', 'den', (extract(epoch FROM v_prof.ban_until) * 1000)::bigint, 'lyDo', COALESCE(v_prof.ban_reason, ''));
  END IF;
  IF EXISTS (SELECT 1 FROM public.club_members WHERE ma = v_prof.ma) THEN
    RETURN jsonb_build_object('ok', false, 'why', 'co-hoi');
  END IF;
  IF char_length(v_ten) < 3 OR char_length(v_ten) > 24 THEN RETURN jsonb_build_object('ok', false, 'why', 'ten'); END IF;
  IF v_the !~ '^[A-Z0-9]{2,4}$' THEN RETURN jsonb_build_object('ok', false, 'why', 'the'); END IF;
  IF EXISTS (SELECT 1 FROM public.clubs WHERE ten_lower = lower(v_ten)) THEN RETURN jsonb_build_object('ok', false, 'why', 'trung-ten'); END IF;
  IF EXISTS (SELECT 1 FROM public.clubs WHERE the = v_the) THEN RETURN jsonb_build_object('ok', false, 'why', 'trung-the'); END IF;

  INSERT INTO public.clubs (ten, ten_lower, the, gt, mo, truong_ma)
  VALUES (v_ten, lower(v_ten), v_the, v_gt, COALESCE(p_mo, true), v_prof.ma)
  RETURNING id INTO v_club_id;

  INSERT INTO public.club_members (club_id, ma, vai) VALUES (v_club_id, v_prof.ma, 'truong');
  DELETE FROM public.club_requests WHERE ma = v_prof.ma;

  RETURN jsonb_build_object('ok', true, 'id', v_club_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.club_join_or_request(p_club_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_prof public.profiles%ROWTYPE;
  v_club public.clubs%ROWTYPE;
  v_cnt int;
BEGIN
  IF v_uid IS NULL THEN RETURN jsonb_build_object('ok', false, 'why', 've'); END IF;
  SELECT * INTO v_prof FROM public.profiles WHERE id = v_uid;
  IF NOT FOUND OR COALESCE(v_prof.ten, '') = '' THEN RETURN jsonb_build_object('ok', false, 'why', 've'); END IF;
  IF v_prof.ban_until IS NOT NULL AND v_prof.ban_until > now() THEN
    RETURN jsonb_build_object('ok', false, 'why', 'cam', 'den', (extract(epoch FROM v_prof.ban_until) * 1000)::bigint, 'lyDo', COALESCE(v_prof.ban_reason, ''));
  END IF;
  IF EXISTS (SELECT 1 FROM public.club_members WHERE ma = v_prof.ma) THEN
    RETURN jsonb_build_object('ok', false, 'why', 'co-hoi');
  END IF;

  SELECT * INTO v_club FROM public.clubs WHERE id = p_club_id;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'why', 'khong-co'); END IF;

  SELECT count(*) INTO v_cnt FROM public.club_members WHERE club_id = p_club_id;
  IF v_cnt >= 30 THEN RETURN jsonb_build_object('ok', false, 'why', 'day'); END IF;

  IF v_club.mo THEN
    INSERT INTO public.club_members (club_id, ma, vai) VALUES (p_club_id, v_prof.ma, 'tv');
    DELETE FROM public.club_requests WHERE ma = v_prof.ma;
    RETURN jsonb_build_object('ok', true, 'vao', true);
  ELSE
    INSERT INTO public.club_requests (club_id, ma) VALUES (p_club_id, v_prof.ma)
    ON CONFLICT (club_id, ma) DO UPDATE SET requested_at = now();
    RETURN jsonb_build_object('ok', true, 'vao', false);
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.club_review_request(p_target_ma text, p_accept boolean)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_ma text;
  v_mem public.club_members%ROWTYPE;
  v_cnt int;
BEGIN
  IF v_uid IS NULL THEN RETURN jsonb_build_object('ok', false, 'why', 've'); END IF;
  SELECT ma INTO v_ma FROM public.profiles WHERE id = v_uid;
  SELECT * INTO v_mem FROM public.club_members WHERE ma = v_ma;
  IF NOT FOUND OR v_mem.vai NOT IN ('truong', 'pho') THEN RETURN jsonb_build_object('ok', false, 'why', 'quyen'); END IF;

  IF NOT EXISTS (SELECT 1 FROM public.club_requests WHERE club_id = v_mem.club_id AND ma = p_target_ma) THEN
    RETURN jsonb_build_object('ok', false, 'why', 'khong-co');
  END IF;

  DELETE FROM public.club_requests WHERE club_id = v_mem.club_id AND ma = p_target_ma;

  IF p_accept THEN
    IF EXISTS (SELECT 1 FROM public.club_members WHERE ma = p_target_ma) THEN
      RETURN jsonb_build_object('ok', false, 'why', 'co-hoi');
    END IF;
    SELECT count(*) INTO v_cnt FROM public.club_members WHERE club_id = v_mem.club_id;
    IF v_cnt >= 30 THEN RETURN jsonb_build_object('ok', false, 'why', 'day'); END IF;
    INSERT INTO public.club_members (club_id, ma, vai) VALUES (v_mem.club_id, p_target_ma, 'tv');
    DELETE FROM public.club_requests WHERE ma = p_target_ma;
  END IF;

  RETURN jsonb_build_object('ok', true);
END;
$$;

CREATE OR REPLACE FUNCTION public.club_set_role(p_target_ma text, p_vai text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_ma text;
  v_me public.club_members%ROWTYPE;
  v_target public.club_members%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN RETURN jsonb_build_object('ok', false, 'why', 've'); END IF;
  IF p_vai NOT IN ('truong', 'pho', 'tv') THEN RETURN jsonb_build_object('ok', false, 'why', 'sai'); END IF;
  SELECT ma INTO v_ma FROM public.profiles WHERE id = v_uid;
  SELECT * INTO v_me FROM public.club_members WHERE ma = v_ma;
  IF NOT FOUND OR v_me.vai <> 'truong' THEN RETURN jsonb_build_object('ok', false, 'why', 'vai'); END IF;

  SELECT * INTO v_target FROM public.club_members WHERE club_id = v_me.club_id AND ma = p_target_ma;
  IF NOT FOUND OR p_target_ma = v_ma THEN RETURN jsonb_build_object('ok', false, 'why', 'khong-co'); END IF;

  IF p_vai = 'truong' THEN
    UPDATE public.club_members SET vai = 'pho' WHERE club_id = v_me.club_id AND ma = v_ma;
    UPDATE public.club_members SET vai = 'truong' WHERE club_id = v_me.club_id AND ma = p_target_ma;
    UPDATE public.clubs SET truong_ma = p_target_ma WHERE id = v_me.club_id;
  ELSE
    UPDATE public.club_members SET vai = p_vai WHERE club_id = v_me.club_id AND ma = p_target_ma;
  END IF;

  RETURN jsonb_build_object('ok', true);
END;
$$;

CREATE OR REPLACE FUNCTION public.club_kick(p_target_ma text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_ma text;
  v_me public.club_members%ROWTYPE;
  v_target public.club_members%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN RETURN jsonb_build_object('ok', false, 'why', 've'); END IF;
  SELECT ma INTO v_ma FROM public.profiles WHERE id = v_uid;
  SELECT * INTO v_me FROM public.club_members WHERE ma = v_ma;
  IF NOT FOUND OR v_me.vai NOT IN ('truong', 'pho') THEN RETURN jsonb_build_object('ok', false, 'why', 'quyen'); END IF;

  SELECT * INTO v_target FROM public.club_members WHERE club_id = v_me.club_id AND ma = p_target_ma;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'why', 'khong-co'); END IF;
  IF v_target.vai = 'truong' OR (v_me.vai = 'pho' AND v_target.vai <> 'tv') THEN
    RETURN jsonb_build_object('ok', false, 'why', 'vai');
  END IF;

  DELETE FROM public.club_members WHERE club_id = v_me.club_id AND ma = p_target_ma;
  RETURN jsonb_build_object('ok', true);
END;
$$;

CREATE OR REPLACE FUNCTION public.club_leave()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_ma text;
  v_me public.club_members%ROWTYPE;
  v_next_ma text;
BEGIN
  IF v_uid IS NULL THEN RETURN jsonb_build_object('ok', false, 'why', 've'); END IF;
  SELECT ma INTO v_ma FROM public.profiles WHERE id = v_uid;
  SELECT * INTO v_me FROM public.club_members WHERE ma = v_ma;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'why', 'khong-co'); END IF;

  DELETE FROM public.club_members WHERE club_id = v_me.club_id AND ma = v_ma;

  SELECT ma INTO v_next_ma
  FROM public.club_members
  WHERE club_id = v_me.club_id
  ORDER BY (CASE WHEN vai = 'pho' THEN 0 ELSE 1 END), joined_at ASC
  LIMIT 1;

  IF v_next_ma IS NULL THEN
    DELETE FROM public.clubs WHERE id = v_me.club_id;
  ELSIF v_me.vai = 'truong' THEN
    UPDATE public.club_members SET vai = 'truong' WHERE club_id = v_me.club_id AND ma = v_next_ma;
    UPDATE public.clubs SET truong_ma = v_next_ma WHERE id = v_me.club_id;
  END IF;

  RETURN jsonb_build_object('ok', true);
END;
$$;

CREATE OR REPLACE FUNCTION public.club_update(p_gt text DEFAULT NULL, p_mo boolean DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_ma text;
  v_me public.club_members%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN RETURN jsonb_build_object('ok', false, 'why', 've'); END IF;
  SELECT ma INTO v_ma FROM public.profiles WHERE id = v_uid;
  SELECT * INTO v_me FROM public.club_members WHERE ma = v_ma;
  IF NOT FOUND OR v_me.vai <> 'truong' THEN RETURN jsonb_build_object('ok', false, 'why', 'quyen'); END IF;

  UPDATE public.clubs
  SET gt = CASE WHEN p_gt IS NOT NULL THEN left(btrim(p_gt), 120) ELSE gt END,
      mo = COALESCE(p_mo, mo)
  WHERE id = v_me.club_id;

  RETURN jsonb_build_object('ok', true);
END;
$$;

-- 5.9 Player Report RPC
CREATE OR REPLACE FUNCTION public.submit_report(p_target_ma text, p_ly text, p_ghi text, p_day_key text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_prof public.profiles%ROWTYPE;
  v_cnt int;
BEGIN
  IF v_uid IS NULL THEN RETURN jsonb_build_object('ok', false, 'why', 've'); END IF;
  SELECT * INTO v_prof FROM public.profiles WHERE id = v_uid;
  IF NOT FOUND OR COALESCE(v_prof.ten, '') = '' THEN RETURN jsonb_build_object('ok', false, 'why', 've'); END IF;
  IF v_prof.ban_until IS NOT NULL AND v_prof.ban_until > now() THEN
    RETURN jsonb_build_object('ok', false, 'why', 'cam', 'den', (extract(epoch FROM v_prof.ban_until) * 1000)::bigint, 'lyDo', COALESCE(v_prof.ban_reason, ''));
  END IF;
  IF p_target_ma = v_prof.ma OR p_ly NOT IN ('gian', 'ten', 'chat', 'khac') THEN
    RETURN jsonb_build_object('ok', false, 'why', 'sai');
  END IF;

  SELECT count(*) INTO v_cnt FROM public.reports WHERE reporter_ma = v_prof.ma AND day_key = p_day_key;
  IF v_cnt >= 5 THEN RETURN jsonb_build_object('ok', false, 'why', 'nhieu'); END IF;

  BEGIN
    INSERT INTO public.reports (target_ma, reporter_ma, ly, ghi, day_key)
    VALUES (p_target_ma, v_prof.ma, p_ly, left(btrim(COALESCE(p_ghi, '')), 200), p_day_key);
  EXCEPTION WHEN unique_violation THEN
    RETURN jsonb_build_object('ok', false, 'why', 'nhieu');
  END;

  RETURN jsonb_build_object('ok', true);
END;
$$;

-- 5.10 Admin RPCs
CREATE OR REPLACE FUNCTION public.admin_dashboard(p_day_key text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_is_admin boolean;
  v_online_now int;
  v_rooms_now int;
  v_by_pond jsonb;
  v_today_online public.daily_online_stats%ROWTYPE;
  v_clubs_cnt int;
  v_records_cnt int;
  v_reports jsonb;
  v_bans jsonb;
  v_days_online jsonb;
  v_days_mo jsonb;
  v_mo_today int;
  v_dd_today int;
  v_tk_today int;
  v_mo_7d int;
  v_mo_30d int;
BEGIN
  IF v_uid IS NULL THEN RETURN jsonb_build_object('ok', false, 'why', 've'); END IF;
  SELECT is_admin INTO v_is_admin FROM public.profiles WHERE id = v_uid;
  IF NOT COALESCE(v_is_admin, false) THEN RETURN jsonb_build_object('ok', false, 'why', 'quyen'); END IF;

  SELECT count(*), count(DISTINCT online_room)
  INTO v_online_now, v_rooms_now
  FROM public.profiles
  WHERE online_room IS NOT NULL AND online_seen > now() - interval '2 minutes';

  SELECT COALESCE(jsonb_object_agg(online_pond, c), '{}'::jsonb) INTO v_by_pond
  FROM (
    SELECT online_pond, count(*) AS c
    FROM public.profiles
    WHERE online_room IS NOT NULL AND online_pond IS NOT NULL AND online_seen > now() - interval '2 minutes'
    GROUP BY online_pond
  ) t;

  SELECT * INTO v_today_online FROM public.daily_online_stats WHERE day_key = p_day_key;
  SELECT count(*) INTO v_clubs_cnt FROM public.clubs;
  SELECT count(*) INTO v_records_cnt FROM public.fish_records;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', r.id,
    'ma', r.target_ma,
    'ten', COALESCE(pt.ten, ''),
    'ly', r.ly,
    'ghi', r.ghi,
    'luc', (extract(epoch FROM r.created_at) * 1000)::bigint,
    'tu', jsonb_build_object('ma', r.reporter_ma, 'ten', COALESCE(pr.ten, ''))
  ) ORDER BY r.created_at DESC), '[]'::jsonb)
  INTO v_reports
  FROM public.reports r
  LEFT JOIN public.profiles pt ON pt.ma = r.target_ma
  LEFT JOIN public.profiles pr ON pr.ma = r.reporter_ma
  WHERE r.resolved = false;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'ma', ma,
    'ten', COALESCE(ten, ''),
    'den', (extract(epoch FROM ban_until) * 1000)::bigint,
    'ly', COALESCE(ban_reason, ''),
    'luc', (extract(epoch FROM updated_at) * 1000)::bigint
  ) ORDER BY ban_until ASC), '[]'::jsonb)
  INTO v_bans
  FROM public.profiles
  WHERE ban_until IS NOT NULL AND ban_until > now();

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'ngay', day_key,
    'dinh', peak_online,
    'nguoiKhac', COALESCE(array_length(unique_players, 1), 0),
    'ca', catch_count,
    'kg', catch_kg
  ) ORDER BY day_key ASC), '[]'::jsonb)
  INTO v_days_online
  FROM (SELECT * FROM public.daily_online_stats ORDER BY day_key DESC LIMIT 14) sub;

  SELECT count(*), count(*) FILTER (WHERE checked_in), count(*) FILTER (WHERE logged_in)
  INTO v_mo_today, v_dd_today, v_tk_today
  FROM public.daily_activity WHERE day_key = p_day_key;

  SELECT count(DISTINCT actor_key) INTO v_mo_7d
  FROM public.daily_activity WHERE updated_at >= now() - interval '7 days';

  SELECT count(DISTINCT actor_key) INTO v_mo_30d
  FROM public.daily_activity WHERE updated_at >= now() - interval '30 days';

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'ngay', day_key,
    'mo', mo,
    'dd', dd,
    'tk', tk
  ) ORDER BY day_key ASC), '[]'::jsonb)
  INTO v_days_mo
  FROM (
    SELECT day_key, count(*) AS mo, count(*) FILTER (WHERE checked_in) AS dd, count(*) FILTER (WHERE logged_in) AS tk
    FROM public.daily_activity
    GROUP BY day_key
    ORDER BY day_key DESC
    LIMIT 90
  ) sub;

  RETURN jsonb_build_object(
    'ok', true,
    'mo', jsonb_build_object('mo', v_mo_today, 'dd', v_dd_today, 'tk', v_tk_today, 'tuan', v_mo_7d, 'thang', v_mo_30d, 'ngay', v_days_mo),
    'nay', jsonb_build_object('nguoi', v_online_now, 'phong', v_rooms_now, 'theoHo', v_by_pond),
    'homNay', jsonb_build_object(
      'dinh', COALESCE(v_today_online.peak_online, v_online_now),
      'nguoiKhac', COALESCE(array_length(v_today_online.unique_players, 1), 0),
      'ca', COALESCE(v_today_online.catch_count, 0),
      'kg', COALESCE(v_today_online.catch_kg, 0)
    ),
    'ngay', v_days_online,
    'hoi', jsonb_build_object('so', v_clubs_cnt),
    'kyLuc', jsonb_build_object('so', v_records_cnt),
    'nghi', '[]'::jsonb,
    'baoCao', v_reports,
    'cam', v_bans
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_ban(p_target_ma text, p_hours int, p_reason text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_me public.profiles%ROWTYPE;
  v_until timestamptz;
BEGIN
  IF v_uid IS NULL THEN RETURN jsonb_build_object('ok', false, 'why', 've'); END IF;
  SELECT * INTO v_me FROM public.profiles WHERE id = v_uid;
  IF NOT COALESCE(v_me.is_admin, false) THEN RETURN jsonb_build_object('ok', false, 'why', 'quyen'); END IF;
  IF v_me.ma = p_target_ma THEN RETURN jsonb_build_object('ok', false, 'why', 'sai'); END IF;

  IF p_hours <= 0 THEN
    UPDATE public.profiles SET ban_until = NULL, ban_reason = NULL, updated_at = now() WHERE ma = p_target_ma;
    IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'why', 'khong-co'); END IF;
    RETURN jsonb_build_object('ok', true);
  END IF;

  IF p_hours > 8760 THEN RETURN jsonb_build_object('ok', false, 'why', 'sai'); END IF;
  v_until := now() + make_interval(hours => p_hours);

  UPDATE public.profiles
  SET ban_until = v_until,
      ban_reason = left(btrim(COALESCE(p_reason, '')), 80),
      online_room = NULL,
      updated_at = now()
  WHERE ma = p_target_ma;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'why', 'sai'); END IF;

  RETURN jsonb_build_object('ok', true, 'cam', jsonb_build_object('den', (extract(epoch FROM v_until) * 1000)::bigint));
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_delete_records(p_target_ma text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_is_admin boolean;
BEGIN
  IF v_uid IS NULL THEN RETURN jsonb_build_object('ok', false, 'why', 've'); END IF;
  SELECT is_admin INTO v_is_admin FROM public.profiles WHERE id = v_uid;
  IF NOT COALESCE(v_is_admin, false) THEN RETURN jsonb_build_object('ok', false, 'why', 'quyen'); END IF;

  DELETE FROM public.fish_records WHERE ma = p_target_ma;
  DELETE FROM public.weekly_catches WHERE ma = p_target_ma;
  DELETE FROM public.tournament_catches WHERE ma = p_target_ma;
  DELETE FROM public.club_weekly_scores WHERE ma = p_target_ma;

  RETURN jsonb_build_object('ok', true);
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_delete_club(p_club_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_is_admin boolean;
BEGIN
  IF v_uid IS NULL THEN RETURN jsonb_build_object('ok', false, 'why', 've'); END IF;
  SELECT is_admin INTO v_is_admin FROM public.profiles WHERE id = v_uid;
  IF NOT COALESCE(v_is_admin, false) THEN RETURN jsonb_build_object('ok', false, 'why', 'quyen'); END IF;

  DELETE FROM public.clubs WHERE id = p_club_id;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'why', 'khong-co'); END IF;
  RETURN jsonb_build_object('ok', true);
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_resolve_reports(p_target_ma text DEFAULT NULL, p_report_id uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_is_admin boolean;
  v_cnt int := 0;
BEGIN
  IF v_uid IS NULL THEN RETURN jsonb_build_object('ok', false, 'why', 've'); END IF;
  SELECT is_admin INTO v_is_admin FROM public.profiles WHERE id = v_uid;
  IF NOT COALESCE(v_is_admin, false) THEN RETURN jsonb_build_object('ok', false, 'why', 'quyen'); END IF;

  IF p_report_id IS NOT NULL THEN
    UPDATE public.reports SET resolved = true WHERE id = p_report_id AND resolved = false;
    GET DIAGNOSTICS v_cnt = ROW_COUNT;
  ELSIF p_target_ma IS NOT NULL THEN
    UPDATE public.reports SET resolved = true WHERE target_ma = p_target_ma AND resolved = false;
    GET DIAGNOSTICS v_cnt = ROW_COUNT;
  END IF;

  RETURN jsonb_build_object('ok', true, 'so', v_cnt);
END;
$$;

-- 5.11 Daily Activity Ping (works for both anon guests & signed-in users)
CREATE OR REPLACE FUNCTION public.log_daily_activity(
  p_day_key text,
  p_actor_key text,
  p_logged_in boolean DEFAULT false,
  p_checked_in boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF COALESCE(p_day_key, '') = '' OR COALESCE(p_actor_key, '') = '' THEN
    RETURN jsonb_build_object('ok', false, 'why', 'sai');
  END IF;

  INSERT INTO public.daily_activity (day_key, actor_key, logged_in, checked_in, updated_at)
  VALUES (p_day_key, left(p_actor_key, 40), COALESCE(p_logged_in, false), COALESCE(p_checked_in, false), now())
  ON CONFLICT (day_key, actor_key) DO UPDATE SET
    logged_in = public.daily_activity.logged_in OR EXCLUDED.logged_in,
    checked_in = public.daily_activity.checked_in OR EXCLUDED.checked_in,
    updated_at = now();

  RETURN jsonb_build_object('ok', true);
END;
$$;

-- 5.12 Invites / Referrals RPCs (works for both anon guests & signed-in users)
CREATE OR REPLACE FUNCTION public.invite_create(p_device_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_ma text;
  v_ten text := '';
  v_code text;
  v_tries int := 0;
BEGIN
  IF COALESCE(p_device_id, '') = '' THEN RETURN jsonb_build_object('ok', false, 'why', 'sai'); END IF;

  IF v_uid IS NOT NULL THEN
    SELECT ma, COALESCE(ten, '') INTO v_ma, v_ten FROM public.profiles WHERE id = v_uid;
  END IF;

  SELECT code INTO v_code FROM public.invites WHERE owner_device = p_device_id;
  IF FOUND THEN
    UPDATE public.invites SET owner_ma = COALESCE(v_ma, owner_ma), owner_ten = CASE WHEN v_ten <> '' THEN v_ten ELSE owner_ten END
    WHERE code = v_code;
    RETURN jsonb_build_object('ok', true, 'code', v_code);
  END IF;

  LOOP
    v_tries := v_tries + 1;
    v_code := public.gen_player_code();
    BEGIN
      INSERT INTO public.invites (code, owner_device, owner_ma, owner_ten)
      VALUES (v_code, p_device_id, v_ma, v_ten);
      EXIT;
    EXCEPTION WHEN unique_violation THEN
      IF v_tries > 20 THEN RETURN jsonb_build_object('ok', false, 'why', 'loi'); END IF;
    END;
  END LOOP;

  RETURN jsonb_build_object('ok', true, 'code', v_code);
END;
$$;

CREATE OR REPLACE FUNCTION public.invite_lookup(p_code text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row public.invites%ROWTYPE;
BEGIN
  SELECT * INTO v_row FROM public.invites WHERE code = upper(COALESCE(p_code, ''));
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'why', 'khongco'); END IF;
  RETURN jsonb_build_object('ok', true, 'ten', v_row.owner_ten);
END;
$$;

CREATE OR REPLACE FUNCTION public.invite_check(p_code text, p_device_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row public.invites%ROWTYPE;
  v_cnt int;
  v_ban jsonb;
BEGIN
  SELECT * INTO v_row FROM public.invites WHERE code = upper(COALESCE(p_code, ''));
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'why', 'khongco'); END IF;
  IF v_row.owner_device <> p_device_id THEN RETURN jsonb_build_object('ok', false, 'why', 'khongphai'); END IF;

  SELECT count(*), COALESCE(jsonb_agg(jsonb_build_object(
    't', invitee_ten,
    'at', (extract(epoch FROM created_at) * 1000)::bigint
  ) ORDER BY created_at ASC), '[]'::jsonb)
  INTO v_cnt, v_ban
  FROM public.invite_redemptions
  WHERE code = v_row.code;

  RETURN jsonb_build_object('ok', true, 'n', v_cnt, 'ban', v_ban);
END;
$$;

CREATE OR REPLACE FUNCTION public.invite_redeem(p_code text, p_device_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_row public.invites%ROWTYPE;
  v_ten text := '';
  v_existing text;
BEGIN
  SELECT * INTO v_row FROM public.invites WHERE code = upper(COALESCE(p_code, ''));
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'why', 'khongco'); END IF;
  IF v_row.owner_device = p_device_id THEN RETURN jsonb_build_object('ok', false, 'why', 'tuminh'); END IF;

  SELECT code INTO v_existing FROM public.invite_redemptions WHERE invitee_device = p_device_id;
  IF FOUND THEN
    IF v_existing = v_row.code THEN
      RETURN jsonb_build_object('ok', true, 'again', true, 'ten', v_row.owner_ten);
    ELSE
      RETURN jsonb_build_object('ok', false, 'why', 'daco');
    END IF;
  END IF;

  IF v_uid IS NOT NULL THEN
    SELECT COALESCE(ten, '') INTO v_ten FROM public.profiles WHERE id = v_uid;
  END IF;

  INSERT INTO public.invite_redemptions (code, invitee_device, invitee_ten)
  VALUES (v_row.code, p_device_id, v_ten);

  RETURN jsonb_build_object('ok', true, 'again', false, 'ten', v_row.owner_ten);
END;
$$;

-- Grant execute permissions
GRANT EXECUTE ON FUNCTION public.ensure_profile() TO authenticated;
GRANT EXECUTE ON FUNCTION public.save_profile_data(jsonb, jsonb, bigint, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_player_name(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.delete_my_account() TO authenticated;
GRANT EXECUTE ON FUNCTION public.heartbeat_online(text, text, int, boolean, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_online_catch(text, text, double precision, text, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.claim_tournament_prize(text, int, int) TO authenticated;
GRANT EXECUTE ON FUNCTION public.club_create(text, text, boolean, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.club_join_or_request(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.club_review_request(text, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.club_set_role(text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.club_kick(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.club_leave() TO authenticated;
GRANT EXECUTE ON FUNCTION public.club_update(text, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.submit_report(text, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_dashboard(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_ban(text, int, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_delete_records(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_delete_club(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_resolve_reports(text, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.log_daily_activity(text, text, boolean, boolean) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.invite_create(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.invite_lookup(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.invite_check(text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.invite_redeem(text, text) TO anon, authenticated;

-- Tip: To make yourself an admin after signing up in the game, run:
-- UPDATE public.profiles SET is_admin = true WHERE ma = 'YOUR_6_CHAR_CODE';
