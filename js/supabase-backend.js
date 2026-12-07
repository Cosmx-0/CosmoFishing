(function () {
  const root = (window.CC = window.CC || {});
  const cfg = root.SUPABASE || {};
  const PHUT = 60e3, GIO = 3600e3, NGAY = 864e5;
  const THUONG_GIAI = [2000, 1000, 500, 200, 200, 200, 200, 200, 200, 200];
  const CAN_NGUOI = 2;
  const HO_ON = ['rophi', 'diec', 'tram'];

  const SB = (root.SB = {
    url: String(cfg.url || '').trim().replace(/\/+$/, ''),
    key: String(cfg.key || '').trim(),
    client: null,
    session: null,
    profile: null,
    providers: { email: true, google: false },
    ready: () => !!(SB.client && SB.url && SB.key)
  });

  if (SB.url && SB.key && window.supabase && typeof window.supabase.createClient === 'function') {
    SB.client = window.supabase.createClient(SB.url, SB.key, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
    });
    // Check which auth providers are enabled on this Supabase project
    fetch(SB.url + '/auth/v1/settings', { headers: { apikey: SB.key } })
      .then(r => (r.ok ? r.json() : null))
      .then(j => {
        if (j && j.external) {
          SB.providers.email = j.external.email !== false;
          SB.providers.google = !!j.external.google;
          if (root.UI && root.UI.current === 'tk' && root.UI.rerender) root.UI.rerender();
        }
      })
      .catch(() => {});
  }

  // ---- Time helpers (Thailand UTC+7) ----
  function dayKey(ms) {
    const d = new Date((ms || Date.now()) + 7 * GIO);
    return d.toISOString().slice(0, 10);
  }

  function weekInfo(ms) {
    const now = ms || Date.now();
    const th = new Date(now + 7 * GIO);
    const dow = (th.getUTCDay() + 6) % 7; // Mon=0 .. Sun=6
    const monMs = Date.UTC(th.getUTCFullYear(), th.getUTCMonth(), th.getUTCDate() - dow) - 7 * GIO;
    return {
      key: dayKey(monMs),
      prevKey: dayKey(monMs - 7 * NGAY),
      start: monMs,
      end: monMs + 7 * NGAY
    };
  }

  // ---- Hourly tournament schedule (UTC+7) ----
  function buildTournaments(nowMs) {
    const now = nowMs || Date.now();
    const out = [];
    const baseTh = new Date(now + 7 * GIO);
    for (let off = -7; off <= 3; off++) {
      const d = new Date(Date.UTC(baseTh.getUTCFullYear(), baseTh.getUTCMonth(), baseTh.getUTCDate() + off));
      const y = d.getUTCFullYear(), m = d.getUTCMonth(), dd = d.getUTCDate(), dow = d.getUTCDay();
      const ymd = `${y}${String(m + 1).padStart(2, '0')}${String(dd).padStart(2, '0')}`;
      const mk = (code, ten, ho, kieu, h, min) => {
        const bd = Date.UTC(y, m, dd, h, min) - 7 * GIO;
        out.push({ id: `${code}-${ymd}`, ten, ho, kieu, batDau: bd, ketThuc: bd + 30 * PHUT });
      };
      mk('trua', 'ศึกเที่ยงวัน', 'rophi', 'kg', 12, 30);
      mk('toi', 'ศึกค่ำคืน', 'rophi', 'kg', 20, 30);
      if (dow === 2 || dow === 4) mk('diec', 'ศึกตะเพียนจีน', 'diec', 'kg', 21, 15);
      if (dow === 6) mk('khung', 'ศึกปลาไซส์ยักษ์', 'tram', 'to', 20, 30);
    }
    out.sort((a, b) => a.batDau - b.batDau);
    return out;
  }

  function activeTournamentForPond(pondId, nowMs) {
    const now = nowMs || Date.now();
    return buildTournaments(now).find(g => g.ho === pondId && g.batDau <= now && now < g.ketThuc) || null;
  }

  // ---- Auth & Profile helpers ----
  SB.getSession = async () => {
    if (!SB.client) return null;
    const { data } = await SB.client.auth.getSession();
    SB.session = (data && data.session) || null;
    return SB.session;
  };

  SB.ensureProfile = async () => {
    if (!SB.client) return { ok: false, why: 'tat' };
    const ses = await SB.getSession();
    if (!ses) return { ok: false, why: 'het' };
    const { data, error } = await SB.client.rpc('ensure_profile');
    if (error || !data) return { ok: false, why: 'loi', error };
    if (data.ok) SB.profile = data;
    return data;
  };

  SB.me = () => {
    const T = root.TaiKhoan;
    if (T && T.ma && T.ma()) return { ma: T.ma(), ten: (T.ten && T.ten()) || '' };
    if (SB.profile && SB.profile.ma) return { ma: SB.profile.ma, ten: SB.profile.ten || '' };
    return null;
  };

  // Batch-resolve player names, club tags & online rooms
  async function enrichMa(maList) {
    const uniq = [...new Set((maList || []).filter(Boolean))];
    const map = {};
    if (!uniq.length || !SB.client) return map;
    const [pRes, mRes] = await Promise.all([
      SB.client.from('public_profiles').select('ma,ten,online_room,online_pond,online_seen,hide_location').in('ma', uniq),
      SB.client.from('club_members').select('ma,club_id,clubs(the)').in('ma', uniq)
    ]);
    for (const r of (pRes && pRes.data) || []) {
      map[r.ma] = {
        ten: r.ten || '',
        the: '',
        huy: [],
        phong: r.online_room || null,
        ho: r.online_pond || '',
        thay: r.online_seen ? new Date(r.online_seen).getTime() : 0
      };
    }
    for (const r of (mRes && mRes.data) || []) {
      const m = map[r.ma] || (map[r.ma] = { ten: '', the: '', huy: [], phong: null, ho: '', thay: 0 });
      if (r.clubs && r.clubs.the) m.the = r.clubs.the;
    }
    return map;
  }

  // ---- Invites (js/moi.js) ----
  SB.moiCall = async body => {
    if (!SB.client) return { ok: false, why: 'chuabat' };
    const a = body && body.a;
    let res;
    if (a === 'tao') res = await SB.client.rpc('invite_create', { p_device_id: body.id || '' });
    else if (a === 'ai') res = await SB.client.rpc('invite_lookup', { p_code: body.code || '' });
    else if (a === 'xem') res = await SB.client.rpc('invite_check', { p_code: body.code || '', p_device_id: body.id || '' });
    else if (a === 'xong') res = await SB.client.rpc('invite_redeem', { p_code: body.code || '', p_device_id: body.id || '' });
    else return { ok: false, why: 'sai' };
    if (res.error) return { ok: false, why: 'mang' };
    return res.data || { ok: false, why: 'loi' };
  };

  // ---- Feedback (js/gopy.js) ----
  SB.sendFeedback = async it => {
    if (!SB.client) throw new Error('supabase-disabled');
    const me = SB.me();
    const { error } = await SB.client.from('feedback').insert({
      kind: String(it.kind || 'y').slice(0, 16),
      star: Math.max(0, Math.min(5, it.star | 0)),
      text: String(it.text || '').slice(0, 2000),
      name: String(it.name || '').slice(0, 60),
      info: String(it.info || '').slice(0, 500),
      ma: me ? me.ma : null
    });
    if (error) throw new Error(error.message || 'supabase-feedback-error');
    return 'Supabase';
  };

  // ---- Social / Leaderboard / Clubs / Admin Router (js/xahoi.js) ----
  SB.xaHoiGoi = async (path, opt) => {
    if (!SB.client) return { ok: false, why: 'tat' };
    opt = opt || {};
    const qIdx = path.indexOf('?');
    const route = qIdx >= 0 ? path.slice(0, qIdx) : path;
    const qs = new URLSearchParams(qIdx >= 0 ? path.slice(qIdx + 1) : '');
    const gui = opt.gui || null;

    if (opt.ve) {
      const ses = await SB.getSession();
      if (!ses) return { ok: false, why: 've' };
      const me = SB.me();
      if (!me || !me.ten) return { ok: false, why: 've' };
    }

    try {
      // 1. Daily open / check-in ping
      if (route === '/mo') {
        const me = SB.me();
        const actor = (me && me.ma) || (gui && gui.may) || 'anon';
        const { data, error } = await SB.client.rpc('log_daily_activity', {
          p_day_key: dayKey(),
          p_actor_key: actor,
          p_logged_in: !!(me && me.ma),
          p_checked_in: !!(gui && gui.dd)
        });
        return error ? { ok: false, why: 'loi' } : (data || { ok: true });
      }

      // 2. Self info (admin flag & ban status)
      if (route === '/toi') {
        const p = await SB.ensureProfile();
        if (!p.ok) return { ok: false, why: 've' };
        return { ok: true, chu: !!p.chu, cam: p.cam || null };
      }

      // 3. All-time & Weekly Fish Records
      if (route === '/kyluc') {
        return await handleKyLuc(qs.get('ho') || 'rophi');
      }

      // 4. Hourly Tournaments
      if (route === '/giaigio') {
        return await handleGiaiGio(qs.get('ho') || '');
      }
      if (route === '/giaigio/phieu') {
        return await handleGiaiPhieu();
      }

      // 5. Friends online status
      if (route === '/ban') {
        return await handleBan(qs.get('ma') || '');
      }

      // 6. Clubs
      if (route === '/hoi/toi') return await handleHoiToi();
      if (route === '/hoi/top') return await handleHoiTop();
      if (route === '/hoi') return await handleHoiXem(qs.get('id'), qs.get('the'));
      if (route === '/hoi/lap') {
        const { data, error } = await SB.client.rpc('club_create', {
          p_ten: gui.ten, p_the: gui.the, p_mo: !!gui.mo, p_gt: gui.gt || ''
        });
        return error ? { ok: false, why: 'loi' } : data;
      }
      if (route === '/hoi/xin') {
        const { data, error } = await SB.client.rpc('club_join_or_request', { p_club_id: gui.id });
        return error ? { ok: false, why: 'loi' } : data;
      }
      if (route === '/hoi/duyet') {
        const { data, error } = await SB.client.rpc('club_review_request', { p_target_ma: gui.ma, p_accept: !!gui.nhan });
        return error ? { ok: false, why: 'loi' } : data;
      }
      if (route === '/hoi/vai') {
        const { data, error } = await SB.client.rpc('club_set_role', { p_target_ma: gui.ma, p_vai: gui.vai });
        return error ? { ok: false, why: 'loi' } : data;
      }
      if (route === '/hoi/duoi') {
        const { data, error } = await SB.client.rpc('club_kick', { p_target_ma: gui.ma });
        return error ? { ok: false, why: 'loi' } : data;
      }
      if (route === '/hoi/roi') {
        const { data, error } = await SB.client.rpc('club_leave');
        return error ? { ok: false, why: 'loi' } : data;
      }
      if (route === '/hoi/doi') {
        const { data, error } = await SB.client.rpc('club_update', {
          p_gt: gui.gt !== undefined ? gui.gt : null,
          p_mo: gui.mo !== undefined ? !!gui.mo : null
        });
        return error ? { ok: false, why: 'loi' } : data;
      }

      // 7. Player Reports
      if (route === '/baocao') {
        const { data, error } = await SB.client.rpc('submit_report', {
          p_target_ma: gui.ma, p_ly: gui.ly, p_ghi: gui.ghi || '', p_day_key: dayKey()
        });
        return error ? { ok: false, why: 'loi' } : data;
      }

      // 8. Admin
      if (route === '/quantri') {
        const { data, error } = await SB.client.rpc('admin_dashboard', { p_day_key: dayKey() });
        return error ? { ok: false, why: 'loi' } : data;
      }
      if (route === '/quantri/cam') {
        const { data, error } = await SB.client.rpc('admin_ban', {
          p_target_ma: gui.ma, p_hours: +gui.gio || 0, p_reason: gui.ly || ''
        });
        return error ? { ok: false, why: 'loi' } : data;
      }
      if (route === '/quantri/xoa-kyluc') {
        const { data, error } = await SB.client.rpc('admin_delete_records', { p_target_ma: gui.ma });
        return error ? { ok: false, why: 'loi' } : data;
      }
      if (route === '/quantri/xoa-hoi') {
        const { data, error } = await SB.client.rpc('admin_delete_club', { p_club_id: gui.id });
        return error ? { ok: false, why: 'loi' } : data;
      }
      if (route === '/quantri/xong') {
        const { data, error } = await SB.client.rpc('admin_resolve_reports', {
          p_target_ma: gui.ma || null, p_report_id: gui.id || null
        });
        return error ? { ok: false, why: 'loi' } : data;
      }

      return { ok: false, why: 'cu' };
    } catch (e) {
      console.error('[SB.xaHoiGoi]', path, e);
      return { ok: false, why: 'mang' };
    }
  };

  async function handleKyLuc(ho) {
    const wk = weekInfo();
    const me = SB.me();
    let recQ = SB.client.from('fish_records').select('ma,pond_id,species_id,weight,caught_at').order('weight', { ascending: false }).limit(500);
    let wkQ = SB.client.from('weekly_catches').select('week_key,pond_id,ma,total_kg,catch_count,biggest_sp,biggest_w').in('week_key', [wk.key, wk.prevKey]);
    if (ho !== 'tatca') {
      recQ = recQ.eq('pond_id', ho);
      wkQ = wkQ.eq('pond_id', ho);
    }
    const [rRes, wRes] = await Promise.all([recQ, wkQ]);
    if (rRes.error || wRes.error) return { ok: false, why: 'loi' };

    const recs = rRes.data || [], wks = wRes.data || [];
    const mas = [];
    recs.forEach(r => mas.push(r.ma));
    wks.forEach(r => mas.push(r.ma));
    const info = await enrichMa(mas);

    // Group all-time records by species (best per player across ponds if tatca)
    const bySp = {};
    for (const r of recs) {
      const spMap = bySp[r.species_id] || (bySp[r.species_id] = {});
      if (!spMap[r.ma] || r.weight > spMap[r.ma].w) {
        const p = info[r.ma] || {};
        spMap[r.ma] = { ma: r.ma, ten: p.ten || r.ma, the: p.the || '', w: +r.weight, ho: r.pond_id, luc: new Date(r.caught_at).getTime() };
      }
    }
    const loai = Object.keys(bySp).map(sp => ({
      sp,
      top: Object.values(bySp[sp]).sort((a, b) => b.w - a.w).slice(0, 5)
    }));

    // Aggregate weekly (current & previous)
    const aggWeek = key => {
      const byMa = {};
      for (const r of wks) {
        if (r.week_key !== key) continue;
        let x = byMa[r.ma];
        if (!x) {
          const p = info[r.ma] || {};
          x = byMa[r.ma] = { ma: r.ma, ten: p.ten || r.ma, the: p.the || '', kg: 0, n: 0, sp: '', w: 0 };
        }
        x.kg = Math.round((x.kg + (+r.total_kg || 0)) * 1000) / 1000;
        x.n += (+r.catch_count || 0);
        if ((+r.biggest_w || 0) > x.w) { x.w = +r.biggest_w; x.sp = r.biggest_sp || ''; }
      }
      const vals = Object.values(byMa);
      const kg = vals.slice().sort((a, b) => b.kg - a.kg);
      const to = vals.filter(x => x.w > 0).sort((a, b) => b.w - a.w);
      return { kg, to };
    };

    const cur = aggWeek(wk.key), prev = aggWeek(wk.prevKey);
    let toi = null;
    if (me && me.ma) {
      const idx = cur.kg.findIndex(x => x.ma === me.ma);
      if (idx >= 0) {
        const x = cur.kg[idx];
        toi = { hangKg: idx + 1, kg: x.kg, n: x.n, toNhat: x.w > 0 ? { sp: x.sp, w: x.w } : null };
      }
    }

    return {
      ok: true,
      loai,
      tuanNay: { kg: cur.kg.slice(0, 20), to: cur.to.slice(0, 10) },
      tuanTruoc: { kg: prev.kg.slice(0, 3), to: prev.to.slice(0, 3) },
      tuanHet: wk.end,
      toi
    };
  }

  async function handleGiaiGio(hoPref) {
    const now = Date.now();
    const all = buildTournaments(now);
    const active = all.filter(g => g.batDau <= now && now < g.ketThuc);
    const upcoming = all.filter(g => g.batDau > now).slice(0, 5);
    const past = all.filter(g => g.ketThuc <= now);
    const prev = past.length ? past[past.length - 1] : null;

    const needIds = active.map(g => g.id);
    if (prev) needIds.push(prev.id);

    let rows = [];
    if (needIds.length) {
      const { data } = await SB.client.from('tournament_catches')
        .select('tournament_id,ma,total_kg,catch_count,biggest_w,last_catch_at')
        .in('tournament_id', needIds);
      rows = data || [];
    }
    const info = await enrichMa(rows.map(r => r.ma));
    const me = SB.me();

    const fill = g => {
      if (!g) return null;
      const list = rows.filter(r => r.tournament_id === g.id).map(r => {
        const p = info[r.ma] || {};
        return {
          ma: r.ma, ten: p.ten || r.ma, the: p.the || '',
          kg: +r.total_kg || 0, n: +r.catch_count || 0, to: +r.biggest_w || 0,
          luc: new Date(r.last_catch_at).getTime()
        };
      });
      list.sort((a, b) => (g.kieu === 'to' ? b.to - a.to : b.kg - a.kg) || a.luc - b.luc);
      list.forEach((r, i) => { r.hang = i + 1; });
      const toiRow = me ? list.find(r => r.ma === me.ma) : null;
      return Object.assign({}, g, {
        soNguoi: list.length,
        coThuong: list.length >= CAN_NGUOI,
        top: list.slice(0, 20),
        toi: toiRow ? { hang: toiRow.hang, kg: toiRow.kg, n: toiRow.n, to: toiRow.to } : null
      });
    };

    const filledActive = active.map(fill);
    let dang = null, dangThem = [];
    if (filledActive.length) {
      const idx = hoPref ? filledActive.findIndex(g => g.ho === hoPref) : 0;
      dang = filledActive[idx >= 0 ? idx : 0];
      dangThem = filledActive.filter(g => g !== dang);
    }

    return {
      ok: true,
      luc: now,
      dang,
      dangThem,
      sap: upcoming,
      truoc: fill(prev),
      thuong: THUONG_GIAI,
      canNguoi: CAN_NGUOI
    };
  }

  async function handleGiaiPhieu() {
    const me = SB.me();
    if (!me || !me.ma) return { ok: false, why: 've' };
    const now = Date.now();
    const recent = buildTournaments(now).filter(g => g.ketThuc <= now && now - g.ketThuc < 7 * NGAY);
    const ids = recent.map(g => g.id);
    if (!ids.length) return { ok: true, phieu: [] };

    const [cRes, clRes] = await Promise.all([
      SB.client.from('tournament_catches').select('tournament_id,ma,total_kg,biggest_w,last_catch_at').in('tournament_id', ids),
      SB.client.from('tournament_claims').select('tournament_id').eq('ma', me.ma).in('tournament_id', ids)
    ]);
    const claimed = new Set(((clRes && clRes.data) || []).map(x => x.tournament_id));
    const rows = (cRes && cRes.data) || [];
    const phieu = [];

    for (const g of recent) {
      if (claimed.has(g.id)) continue;
      const list = rows.filter(r => r.tournament_id === g.id);
      if (list.length < CAN_NGUOI) continue;
      list.sort((a, b) => (g.kieu === 'to' ? (+b.biggest_w) - (+a.biggest_w) : (+b.total_kg) - (+a.total_kg)) || (new Date(a.last_catch_at) - new Date(b.last_catch_at)));
      const idx = list.findIndex(r => r.ma === me.ma);
      if (idx >= 0 && idx < THUONG_GIAI.length && THUONG_GIAI[idx] > 0) {
        const k = THUONG_GIAI[idx];
        phieu.push({ i: g.id, g: JSON.stringify({ id: g.id, hang: idx + 1, k }), giai: g.id, hang: idx + 1, k });
      }
    }
    return { ok: true, phieu };
  }

  async function handleBan(maStr) {
    const mas = String(maStr || '').split(',').map(s => s.trim()).filter(Boolean).slice(0, 50);
    if (!mas.length) return { ok: true, ban: [] };
    const info = await enrichMa(mas);
    // Count players per active room so friends see room occupancy
    const rooms = [...new Set(Object.values(info).map(x => x.phong).filter(Boolean))];
    const roomCount = {};
    if (rooms.length) {
      const { data } = await SB.client.from('public_profiles').select('online_room').in('online_room', rooms);
      for (const r of data || []) if (r.online_room) roomCount[r.online_room] = (roomCount[r.online_room] || 0) + 1;
    }
    const ban = mas.map(ma => {
      const p = info[ma];
      if (!p) return null;
      return {
        ma, ten: p.ten, the: p.the, huy: p.huy,
        phong: p.phong, ho: p.ho, so: p.phong ? (roomCount[p.phong] || 1) : 0, thay: p.thay
      };
    }).filter(Boolean);
    return { ok: true, ban };
  }

  // ---- Club Helpers ----
  async function loadClubFull(clubRow) {
    if (!clubRow) return null;
    const wk = weekInfo().key;
    const [mRes, wRes, allWkRes] = await Promise.all([
      SB.client.from('club_members').select('ma,vai,joined_at').eq('club_id', clubRow.id),
      SB.client.from('club_weekly_scores').select('ma,total_kg,catch_count').eq('club_id', clubRow.id).eq('week_key', wk),
      SB.client.from('club_weekly_scores').select('club_id,total_kg').eq('week_key', wk)
    ]);
    const mems = (mRes && mRes.data) || [];
    const wks = (wRes && wRes.data) || [];
    const info = await enrichMa(mems.map(m => m.ma));
    const wkMap = {};
    let kgTuan = 0, nTuan = 0;
    for (const w of wks) {
      wkMap[w.ma] = +w.total_kg || 0;
      kgTuan += +w.total_kg || 0;
      nTuan += +w.catch_count || 0;
    }
    // Compute club weekly rank
    const totals = {};
    for (const w of (allWkRes && allWkRes.data) || []) {
      totals[w.club_id] = (totals[w.club_id] || 0) + (+w.total_kg || 0);
    }
    const sortedClubs = Object.entries(totals).sort((a, b) => b[1] - a[1]);
    const rankIdx = sortedClubs.findIndex(([id]) => id === clubRow.id);

    return {
      id: clubRow.id,
      ten: clubRow.ten,
      the: clubRow.the,
      gt: clubRow.gt || '',
      mo: clubRow.mo ? 1 : 0,
      lap: new Date(clubRow.created_at).getTime(),
      truong: clubRow.truong_ma,
      so: mems.length,
      kgTuan: Math.round(kgTuan * 1000) / 1000,
      nTuan,
      hangTuan: rankIdx >= 0 ? rankIdx + 1 : 0,
      tv: mems.map(m => {
        const p = info[m.ma] || {};
        return {
          ma: m.ma,
          ten: p.ten || m.ma,
          vai: m.vai,
          vao: new Date(m.joined_at).getTime(),
          kgTuan: wkMap[m.ma] || 0,
          phong: p.phong || null
        };
      })
    };
  }

  async function handleHoiToi() {
    const me = SB.me();
    if (!me || !me.ma) return { ok: false, why: 've' };
    const { data: mem } = await SB.client.from('club_members').select('club_id,vai').eq('ma', me.ma).maybeSingle();
    if (mem && mem.club_id) {
      const [{ data: club }, { data: reqs }] = await Promise.all([
        SB.client.from('clubs').select('*').eq('id', mem.club_id).maybeSingle(),
        SB.client.from('club_requests').select('ma,requested_at').eq('club_id', mem.club_id).order('requested_at', { ascending: true })
      ]);
      const hh = await loadClubFull(club);
      const reqInfo = await enrichMa((reqs || []).map(r => r.ma));
      const xin = (reqs || []).map(r => ({
        ma: r.ma, ten: (reqInfo[r.ma] && reqInfo[r.ma].ten) || r.ma, luc: new Date(r.requested_at).getTime()
      }));
      return { ok: true, hoi: hh, xin, vai: mem.vai, dangXin: [] };
    }
    const { data: myReqs } = await SB.client.from('club_requests').select('club_id,clubs(id,ten,the)').eq('ma', me.ma);
    const dangXin = (myReqs || []).filter(r => r.clubs).map(r => ({ id: r.clubs.id, ten: r.clubs.ten, the: r.clubs.the }));
    return { ok: true, hoi: null, xin: [], vai: '', dangXin };
  }

  async function handleHoiTop() {
    const wk = weekInfo().key;
    const [cRes, mRes, wRes] = await Promise.all([
      SB.client.from('clubs').select('id,ten,the,mo'),
      SB.client.from('club_members').select('club_id'),
      SB.client.from('club_weekly_scores').select('club_id,total_kg,catch_count').eq('week_key', wk)
    ]);
    const clubs = (cRes && cRes.data) || [];
    const cnt = {}, kg = {}, n = {};
    for (const m of (mRes && mRes.data) || []) cnt[m.club_id] = (cnt[m.club_id] || 0) + 1;
    for (const w of (wRes && wRes.data) || []) {
      kg[w.club_id] = Math.round(((kg[w.club_id] || 0) + (+w.total_kg || 0)) * 1000) / 1000;
      n[w.club_id] = (n[w.club_id] || 0) + (+w.catch_count || 0);
    }
    const top = clubs.map(c => ({
      id: c.id, ten: c.ten, the: c.the, so: cnt[c.id] || 0, kg: kg[c.id] || 0, n: n[c.id] || 0, mo: c.mo ? 1 : 0
    })).sort((a, b) => b.kg - a.kg || b.so - a.so).slice(0, 20);
    return { ok: true, top };
  }

  async function handleHoiXem(id, the) {
    let q = SB.client.from('clubs').select('*');
    if (the) q = q.eq('the', String(the).toUpperCase());
    else if (id) q = q.eq('id', id);
    else return { ok: false, why: 'sai' };
    const { data, error } = await q.maybeSingle();
    if (error || !data) return { ok: false, why: 'khong-co' };
    const hh = await loadClubFull(data);
    return { ok: true, hoi: hh };
  }

  // ---- Online Realtime Multiplayer (js/online.js Virtual WebSocket) ----
  SB.findRoom = async (ho, canh, excludeList) => {
    if (!SB.client || HO_ON.indexOf(ho) < 0) return null;
    const excl = new Set(excludeList || []);
    // If sitting next to a friend, check if friend is currently online in this pond
    if (canh) {
      const { data } = await SB.client.from('public_profiles')
        .select('online_room,online_pond').eq('ma', canh).maybeSingle();
      if (data && data.online_room && data.online_pond === ho && !excl.has(data.online_room)) {
        return data.online_room;
      }
    }
    // Otherwise pick the first room in this pond with < 35 active players
    const { data: active } = await SB.client.from('public_profiles')
      .select('online_room').eq('online_pond', ho).not('online_room', 'is', null);
    const counts = {};
    for (const r of active || []) {
      if (r.online_room) counts[r.online_room] = (counts[r.online_room] || 0) + 1;
    }
    for (let i = 1; i <= 20; i++) {
      const rid = `${ho}~${i}`;
      if (!excl.has(rid) && (counts[rid] || 0) < 35) return rid;
    }
    return `${ho}~1`;
  };

  function calcRacePhase(now, playerCount, scores) {
    if (playerCount < 2) return { pha: 'nghi', bd: 0, kt: 0, bang: [], thuong: [300, 150, 80] };
    const cycle = 10 * PHUT;
    const base = Math.floor(now / cycle) * cycle;
    const off = now - base;
    let pha, bd = base + PHUT, kt = base + 9 * PHUT;
    if (off < PHUT) pha = 'cho';
    else if (off < 9 * PHUT) pha = 'dang';
    else { pha = 'xong'; kt = base + cycle; }
    const bang = Object.values(scores || {});
    return { pha, bd, kt, bang, thuong: [300, 150, 80] };
  }

  SB.openRoomSocket = roomId => {
    const ho = String(roomId).split('~')[0];
    const ws = { readyState: 0, onopen: null, onmessage: null, onclose: null, onerror: null };
    let channel = null, closed = false, hbTimer = 0, raceTimer = 0;
    let myState = null, myGiu = null, raceCycle = -1, raceScores = {}, lastPha = '';
    const peers = new Map(); // ma -> player obj
    const peerGiu = new Map(); // ma -> { ds, het }
    let watchersCount = 0;

    const emit = obj => {
      if (closed || !ws.onmessage) return;
      try { ws.onmessage({ data: JSON.stringify(obj) }); } catch (e) { console.error('[SB.room emit]', e); }
    };

    const occupiedSet = excludeMa => {
      const s = new Set();
      for (const [m, p] of peers) if (m !== excludeMa && p.so) s.add(p.so);
      if (myState && myState.ma !== excludeMa && myState.so) s.add(myState.so);
      return s;
    };

    const pickFreeSeat = (preferred, canhMa) => {
      const occ = occupiedSet(myState ? myState.ma : '');
      if (canhMa && peers.has(canhMa)) {
        const fp = peers.get(canhMa);
        const fg = peerGiu.get(canhMa);
        if (fg && fg.ds.length) {
          for (const g of fg.ds) if (!occ.has(g)) return g;
        }
        for (const k of [1, 2, 3, 4]) {
          for (const s of [fp.so + k, fp.so - k]) {
            const g = ((s - 1 + 40) % 40) + 1;
            if (!occ.has(g)) return g;
          }
        }
      }
      if (preferred >= 1 && preferred <= 40 && !occ.has(preferred)) return preferred;
      for (let i = 1; i <= 40; i++) if (!occ.has(i)) return i;
      return 1;
    };

    const syncPresenceState = isInitial => {
      if (!channel || !myState) return;
      const st = channel.presenceState() || {};
      const nextMap = new Map();
      const nextGiu = new Map();
      let newWatchers = 0;

      for (const key of Object.keys(st)) {
        const arr = st[key];
        if (!Array.isArray(arr) || !arr.length) continue;
        const p = arr[arr.length - 1];
        if (!p || !p.ma) continue;
        if (p.watching === myState.ma && p.ma !== myState.ma) newWatchers++;
        if (p.giu && Array.isArray(p.giu.ds) && p.giu.ds.length && (+p.giu.het || 0) > Date.now()) {
          nextGiu.set(p.ma, { ma: p.ma, ds: p.giu.ds, het: +p.giu.het });
        }
        if (p.ma === myState.ma) continue;
        nextMap.set(p.ma, p);
      }

      if (isInitial) {
        peers.clear();
        peerGiu.clear();
        for (const [m, p] of nextMap) peers.set(m, p);
        for (const [m, g] of nextGiu) peerGiu.set(m, g);
        watchersCount = newWatchers;
        return;
      }

      // Diff joined / updated
      for (const [m, p] of nextMap) {
        const prev = peers.get(m);
        if (!prev) {
          peers.set(m, p);
          emit({ t: 'vao', p });
        } else {
          peers.set(m, p);
          if (prev.so !== p.so) emit({ t: 'ghe', ma: m, so: p.so });
          if (prev.s !== p.s) emit({ t: 'tt', ma: m, s: p.s });
          if (prev.dh !== p.dh || prev.the !== p.the) emit({ t: 'the', ds: [{ ma: m, the: p.the || '', huy: p.huy || [], dh: p.dh || '' }] });
        }
      }
      // Diff left
      for (const m of [...peers.keys()]) {
        if (!nextMap.has(m)) {
          peers.delete(m);
          emit({ t: 'ra', ma: m });
        }
      }
      // Diff holds
      for (const [m, g] of nextGiu) {
        const prev = peerGiu.get(m);
        if (!prev || JSON.stringify(prev.ds) !== JSON.stringify(g.ds)) {
          peerGiu.set(m, g);
          emit({ t: 'giu', ma: m, ds: g.ds, het: g.het });
        }
      }
      for (const m of [...peerGiu.keys()]) {
        if (!nextGiu.has(m)) {
          peerGiu.delete(m);
          emit({ t: 'giu', ma: m, ds: [], het: 0 });
        }
      }
      if (newWatchers !== watchersCount) {
        watchersCount = newWatchers;
        emit({ t: 'nguoixem', n: watchersCount });
      }
    };

    const tickRace = () => {
      if (closed || !myState) return;
      const now = Date.now();
      const cyc = Math.floor(now / (10 * PHUT));
      if (cyc !== raceCycle) { raceCycle = cyc; raceScores = {}; }
      const d = calcRacePhase(now, peers.size + 1, raceScores);
      if (d.pha !== lastPha) {
        lastPha = d.pha;
        const lv = ho === 'tram';
        d.bang.sort((a, b) => (lv ? b.big - a.big : b.kg - a.kg) || a.luc - b.luc);
        emit(Object.assign({ t: 'dua' }, d));
      }
    };

    const trackNow = async () => {
      if (!channel || !myState || closed) return;
      try { await channel.track(Object.assign({}, myState, { giu: myGiu })); } catch (e) {}
    };

    const hb = () => {
      if (closed || !myState || !SB.client) return;
      SB.client.rpc('heartbeat_online', {
        p_room: roomId, p_pond: ho, p_seat: myState.so, p_hide: !!myState.an, p_day_key: dayKey()
      }).then(() => {}, () => {});
    };

    setTimeout(() => {
      if (closed) return;
      ws.readyState = 1;
      if (ws.onopen) ws.onopen({});
    }, 20);

    ws.send = raw => {
      if (closed) return;
      let m = null;
      try { m = JSON.parse(raw); } catch (e) { return; }
      if (!m || !m.t) return;

      if (m.t === 'chao') {
        (async () => {
          const prof = await SB.ensureProfile();
          if (closed) return;
          if (!prof || !prof.ok) { emit({ t: 'loi', ly: 'tk' }); ws.close(4000, 'tk'); return; }
          if (!prof.ten) { emit({ t: 'loi', ly: 'chuaten' }); ws.close(4000, 'chuaten'); return; }
          if (prof.cam && prof.cam.den > Date.now()) {
            emit({ t: 'loi', ly: 'cam', den: prof.cam.den, lyDo: prof.cam.lyDo });
            ws.close(4000, 'cam'); return;
          }
          // Get club tag if any
          let the = '';
          const { data: cm } = await SB.client.from('club_members').select('clubs(the)').eq('ma', prof.ma).maybeSingle();
          if (cm && cm.clubs && cm.clubs.the) the = cm.clubs.the;

          myState = {
            ma: prof.ma, ten: prof.ten, so: +m.ghe || 1, s: 'tay',
            the, huy: [], dh: m.dh || '', an: !!m.an,
            n: 0, kg: 0, big: 0, watching: null, joinedAt: Date.now()
          };

          channel = SB.client.channel('cosmo-room:' + roomId, {
            config: { presence: { key: prof.ma }, broadcast: { self: false } }
          });

          channel
            .on('presence', { event: 'sync' }, () => { if (myState._joined) syncPresenceState(false); })
            .on('broadcast', { event: 'ev' }, ({ payload }) => {
              if (!payload || closed) return;
              if (payload.t === 'ca' && payload.dua) {
                raceScores[payload.ma] = Object.assign({ ma: payload.ma, ten: payload.ten || '' }, payload.dua);
              }
              emit(payload);
            })
            .subscribe(async status => {
              if (closed) return;
              if (status === 'SUBSCRIBED') {
                // Wait briefly for initial presence sync
                await new Promise(r => setTimeout(r, 250));
                if (closed) return;
                syncPresenceState(true);
                myState.so = pickFreeSeat(+m.ghe || 0, m.canh || '');
                myState._joined = true;
                await trackNow();
                hb();
                hbTimer = setInterval(hb, 30e3);
                raceCycle = Math.floor(Date.now() / (10 * PHUT));
                const dua = calcRacePhase(Date.now(), peers.size + 1, raceScores);
                lastPha = dua.pha;
                raceTimer = setInterval(tickRace, 3000);
                const activeGiai = activeTournamentForPond(ho);
                emit({
                  t: 'phong',
                  id: roomId,
                  ho,
                  toi: Object.assign({}, myState),
                  ds: [...peers.values(), Object.assign({}, myState)],
                  giu: [...peerGiu.values()],
                  luc: Date.now(),
                  xh: 1,
                  dua,
                  giaigio: activeGiai ? Object.assign({ pha: 'dang' }, activeGiai) : null
                });
              } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
                ws.close(1006, 'channel-error');
              }
            });
        })();
        return;
      }

      if (!myState || !channel) return;

      if (m.t === 'ping') { emit({ t: 'pong', luc: Date.now() }); return; }

      if (m.t === 'ghe') {
        const so = +m.so;
        if (so >= 1 && so <= 40 && !occupiedSet(myState.ma).has(so)) {
          myState.so = so;
          myGiu = null;
          trackNow();
          hb();
          emit({ t: 'ghe', ma: myState.ma, so });
        } else {
          emit({ t: 'loi', ly: 'ghe' });
        }
        return;
      }

      if (m.t === 'tt') {
        myState.s = m.s || 'tay';
        trackNow();
        return;
      }

      if (m.t === 'cd') {
        if ('dh' in m) myState.dh = m.dh || '';
        if ('an' in m) { myState.an = !!m.an; hb(); }
        trackNow();
        return;
      }

      if (m.t === 'giu') {
        const k = Math.max(0, Math.min(3, m.k | 0));
        if (!k) {
          myGiu = null;
          trackNow();
          emit({ t: 'giu', ma: myState.ma, ds: [], het: 0 });
          return;
        }
        const occ = occupiedSet('');
        const ds = [];
        for (const d of [1, -1, 2, -2, 3, -3]) {
          if (ds.length >= k) break;
          const g = ((myState.so - 1 + d + 40) % 40) + 1;
          if (!occ.has(g)) ds.push(g);
        }
        const het = Date.now() + 5 * PHUT;
        myGiu = ds.length ? { ds, het } : null;
        trackNow();
        emit({ t: 'giu', ma: myState.ma, ds, het });
        return;
      }

      if (m.t === 'chat') {
        const ev = { t: 'chat', ma: myState.ma, ten: myState.ten, m: String(m.m || '').slice(0, 80) };
        channel.send({ type: 'broadcast', event: 'ev', payload: ev });
        emit(ev);
        return;
      }

      if (m.t === 'ca') {
        const w = Math.round((+m.w || 0) * 1000) / 1000;
        const sp = String(m.sp || '');
        if (!sp || !(w > 0)) return;
        myState.n += 1;
        myState.kg = Math.round((myState.kg + w) * 1000) / 1000;
        myState.big = Math.max(myState.big, w);
        myState.s = 'tay';
        trackNow();

        const now = Date.now();
        const cyc = Math.floor(now / (10 * PHUT));
        if (cyc !== raceCycle) { raceCycle = cyc; raceScores = {}; }
        let duaScore = null;
        const dNow = calcRacePhase(now, peers.size + 1, raceScores);
        if (dNow.pha === 'dang') {
          const cur = raceScores[myState.ma] || { ma: myState.ma, ten: myState.ten, kg: 0, n: 0, big: 0, luc: now };
          cur.kg = Math.round((cur.kg + w) * 1000) / 1000;
          cur.n += 1;
          cur.big = Math.max(cur.big, w);
          cur.luc = now;
          raceScores[myState.ma] = cur;
          duaScore = { kg: cur.kg, n: cur.n, big: cur.big, luc: cur.luc };
        }

        const ev = { t: 'ca', ma: myState.ma, ten: myState.ten, sp, w, len: m.len, tinh: true, dua: duaScore };
        channel.send({ type: 'broadcast', event: 'ev', payload: ev });
        emit(ev);

        // Persist to Supabase Postgres (records + weekly + club + tournament + daily stats)
        const ag = activeTournamentForPond(ho, now);
        SB.client.rpc('record_online_catch', {
          p_pond: ho,
          p_sp: sp,
          p_w: w,
          p_week_key: weekInfo(now).key,
          p_tourn_id: ag ? ag.id : null,
          p_tourn_kieu: ag ? ag.kieu : null,
          p_day_key: dayKey(now)
        }).then(() => {}, () => {});
        return;
      }

      if (m.t === 'mat') {
        myState.s = 'tay';
        trackNow();
        channel.send({ type: 'broadcast', event: 'ev', payload: { t: 'mat', ma: myState.ma, ly: m.ly || 'khac' } });
        return;
      }

      if (m.t === 'xem') {
        myState.watching = m.ma || null;
        trackNow();
        return;
      }

      if (m.t === 'thoixem') {
        myState.watching = null;
        trackNow();
        return;
      }

      if (m.t === 'bo' && m.d) {
        channel.send({ type: 'broadcast', event: 'ev', payload: { t: 'bo', ma: myState.ma, d: m.d } });
        return;
      }

      if (m.t === 'ra') {
        ws.close(1000, 'ra');
      }
    };

    ws.close = (code, reason) => {
      if (closed) return;
      closed = true;
      ws.readyState = 3;
      clearInterval(hbTimer);
      clearInterval(raceTimer);
      if (channel && SB.client) {
        try { channel.untrack(); } catch (e) {}
        try { SB.client.removeChannel(channel); } catch (e) {}
        channel = null;
      }
      if (myState && SB.client) {
        SB.client.rpc('heartbeat_online', { p_room: null, p_pond: null, p_seat: null, p_hide: null, p_day_key: null }).then(() => {}, () => {});
      }
      if (ws.onclose) {
        try { ws.onclose({ code: code || 1000, reason: reason || '' }); } catch (e) {}
      }
    };

    return ws;
  };
})();
