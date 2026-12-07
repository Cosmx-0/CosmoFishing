(function () {
  const UI = CC.UI, SM = CC.SyncModel;
  const U$ = k => (CC.U && CC.U.fmtMoney ? CC.U.fmtMoney(k) : String(Math.round(k)));
  const $ = id => document.getElementById(id);
  const KEY = 'cauca_tk_v1', MSG = 'cauca_tk_msg', HOI_TEN = 'cauca_tk_hoiten';
  const SHARED = ['money', 'leaders', 'rods', 'rod', 'lines', 'line', 'hooks', 'hook', 'floats', 'float'];
  const LOCAL = ['view3d', 'fightCtl', 'haptic'];
  const PUSH_MS = 60e3, PULL_MS = 20e3;
  const T = (CC.TaiKhoan = { on: false, busy: false, cfg: null, mode: 'login', emailNhap: '', passNhap: '' });

  let st = {};
  let lastRest = null, pushedAt = 0, pulledAt = 0, frozen = false, bad = false, delArm = 0, outArm = 0;

  const SB = () => CC.SB;
  const sbReady = () => !!(SB() && SB().ready());
  const rid = n => { const a = new Uint8Array(n); crypto.getRandomValues(a); return Array.from(a, x => 'abcdefghijklmnopqrstuvwxyz0123456789'[x % 36]).join(''); };
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const fmtDate = t => { const d = new Date(t); return `${d.getDate()}/${d.getMonth() + 1}/${d.getFullYear()}`; };

  async function idle() {
    for (let i = 0; i < 80 && T.busy; i++) await new Promise(r => setTimeout(r, 100));
    return !T.busy;
  }

  function loadSt() {
    try { st = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch (e) { st = {}; }
    if (!st.may) { st.may = rid(16); saveSt(); }
  }
  function saveSt() { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch (e) {} }

  const signed = () => !!(st.uid && st.ma && st.base);
  const ready = () => T.on && signed() && !frozen && !bad && CC.P;

  T.ten = () => (T.on && signed() && st.ten) || '';
  T.ma = () => (T.on && signed() && st.ma) || '';
  T.token = () => (T.on && signed() && (st.token || st.uid)) || '';
  T.ve = () => {
    if (!T.on || !signed()) return '';
    try {
      const payload = btoa(unescape(encodeURIComponent(JSON.stringify({ m: st.ma, n: st.ten || '' }))));
      return 'sb.' + payload + '.ok';
    } catch (e) { return ''; }
  };
  T.xinVe = async () => T.ve();

  T.thuong = o => {
    if (!o || typeof o.g !== 'string' || !T.on || !signed() || !sbReady()) return false;
    let parsed = null;
    try { parsed = JSON.parse(o.g); } catch (e) { parsed = null; }
    const tid = (parsed && parsed.id) || o.i || '';
    const hang = (parsed && +parsed.hang) || 1;
    const reward = (parsed && +parsed.k) || (+o.k || 0);
    if (!tid || !(reward > 0)) return false;
    SB().client.rpc('claim_tournament_prize', { p_tourn_id: tid, p_rank: hang, p_reward: reward }).then(({ data }) => {
      if (data && data.ok && CC.P) {
        CC.P.money += reward;
        if (CC.Audio && CC.Audio.coin) CC.Audio.coin();
        UI.refresh();
        if (CC.save) CC.save();
        setTimeout(() => UI.toast(`🏆 ได้รับรางวัลการแข่งขันออนไลน์: +${U$(reward)} ฿ เข้าบัญชีแล้ว`, 'good', 6000), 300);
        setTimeout(() => push({ force: true }), 500);
      }
    }).catch(() => {});
    return true;
  };

  function setTenSt(r) {
    if (!r || typeof r.ten !== 'string') return;
    const changed = (st.ten || '') !== r.ten;
    st.ten = r.ten;
    st.doiLuc = +r.doiLuc || 0;
    if (r.doiNgay != null) st.doiNgay = +r.doiNgay || 0;
    if (changed && CC.Moi && CC.Moi.syncName) setTimeout(() => CC.Moi.syncName(), 0);
  }

  function restOf(P) {
    const r = {};
    for (const k in P) if (!SHARED.includes(k) && !LOCAL.includes(k)) r[k] = P[k];
    return JSON.parse(JSON.stringify(r));
  }
  const restKey = r => {
    if (!r) return '';
    const c = Object.assign({}, r);
    delete c.world; delete c.stats; delete c.journal;
    return JSON.stringify(c);
  };
  function buildP(shared, rest) {
    const P = rest ? JSON.parse(JSON.stringify(rest)) : restOf(CC.newProfile());
    for (const k of LOCAL) if (CC.P && CC.P[k] !== undefined) P[k] = CC.P[k];
    return SM.store(P, shared);
  }
  function pristine(P) {
    const d = SM.diff(SM.pick(P), SM.pick(CC.newProfile()));
    return d.empty && !(P.stats && P.stats.cas) && !(P.ca && P.ca.active) && !(P.keep && P.keep.length) && !(P.skins && P.skins.owned && P.skins.owned.length);
  }
  function mergeRest(srv, loc) {
    const r = JSON.parse(JSON.stringify(srv));
    r.skins = Object.assign({ owned: [], eq: {} }, r.skins || {});
    for (const id of (loc.skins && loc.skins.owned) || []) if (!r.skins.owned.includes(id)) r.skins.owned.push(id);
    return r;
  }
  function reloadWith(P, msg) {
    frozen = true;
    CC.save = () => {};
    try { localStorage.setItem(UI.SAVE_KEY, JSON.stringify(P)); } catch (e) {}
    try { if (msg) sessionStorage.setItem(MSG, msg); } catch (e) {}
    location.reload();
  }

  const outText = () => (UI.touch ? '📱 บันทึกบนเครื่อง · เข้าสู่ระบบ' : '📱 บันทึกบนเครื่อง · เข้าสู่ระบบคลาวด์');
  function badge(txt, cls) {
    const el = $('h-sync');
    if (!el || !T.on) return;
    el.textContent = txt;
    el.className = (cls || 'dim') + ' tk-link';
  }
  const okBadge = () => badge(st.ten ? `☁ ${st.ten} · บันทึกแล้ว` : '☁ บันทึกบนคลาวด์แล้ว', 'good-txt');

  function lost() {
    st = { may: st.may };
    saveSt();
    lastRest = null;
    badge(outText(), 'dim');
    if (CC.Moi && CC.Moi.syncName) CC.Moi.syncName();
    UI.toast('เซสชันบัญชีหมดอายุ — กด "เข้าสู่ระบบ" ที่มุมซ้ายบนเพื่อบันทึกต่อ', 'info', 6000);
    if (UI.current === 'tk') UI.rerender();
  }

  async function push(opt = {}) {
    if (!ready() || T.busy || !sbReady()) return false;
    const local = SM.pick(CC.P), delta = SM.diff(local, st.base);
    const rest = restOf(CC.P), rk = restKey(rest), sendRest = opt.force || rk !== lastRest;
    if (delta.empty && !sendRest) return true;

    T.busy = true;
    if (!opt.keepalive) badge('☁ กำลังบันทึก…', 'dim');
    try {
      const nextShared = Object.assign({}, local, { rev: (st.base.rev || 1) + 1 });
      const { data: r, error } = await SB().client.rpc('save_profile_data', {
        p_shared: nextShared,
        p_rest: sendRest ? rest : null,
        p_rest_at: st.restAt || 0,
        p_rest_by: st.may
      });
      if (error || !r) throw error || new Error('rpc');
      if (!r.ok) {
        if (r.why === 'het') { lost(); return false; }
        badge('⚠ ยังบันทึกไม่ได้ — จะลองใหม่อีกครั้ง', 'dim');
        return false;
      }
      st.base = Object.assign({}, r.shared || nextShared, { rev: r.sharedRev || nextShared.rev });
      pushedAt = Date.now();
      if (r.conflict && r.rest) {
        st.restAt = r.restAt;
        saveSt();
        reloadWith(buildP(SM.pick(CC.P), r.rest), '☁ คุณเพิ่งเล่นจากเครื่องอื่น — โหลดความคืบหน้าล่าสุดแล้ว');
        return true;
      }
      if (sendRest) lastRest = rk;
      st.restAt = r.restAt || st.restAt;
      st.at = pushedAt;
      saveSt();
      UI.refresh();
      okBadge();
      return true;
    } catch (e) {
      badge('⚠ ยังบันทึกขึ้นคลาวด์ไม่ได้ — จะลองใหม่อีกครั้ง', 'dim');
      return false;
    } finally {
      T.busy = false;
    }
  }

  async function pull() {
    if (!ready() || T.busy || !sbReady()) return;
    T.busy = true;
    try {
      const r = await SB().ensureProfile();
      pulledAt = Date.now();
      if (!r || !r.ok) { if (r && r.why === 'het') lost(); return; }
      st.ma = r.ma || st.ma;
      setTenSt(r);
      const srvShared = r.shared ? Object.assign({}, r.shared, { rev: r.sharedRev || 1 }) : null;
      if (srvShared) {
        const mine = SM.diff(SM.pick(CC.P), st.base);
        const shared = SM.apply(srvShared, mine);
        if (r.rest && (r.restAt || 0) > (st.restAt || 0) && r.restBy !== st.may) {
          st.base = srvShared;
          st.restAt = r.restAt;
          saveSt();
          reloadWith(buildP(shared, r.rest), '☁ โหลดความคืบหน้าล่าสุดจากเครื่องอื่นแล้ว');
          return;
        }
        if (srvShared.rev !== st.base.rev) {
          SM.store(CC.P, shared);
          st.base = srvShared;
          saveSt();
          baseSave();
          UI.refresh();
          if (UI.isOpen() && UI.current && UI.current !== 'setup' && UI.current !== 'mix') UI.rerender();
        }
      }
      if (lastRest === null) lastRest = r.rest ? restKey(r.rest) : '';
      okBadge();
    } catch (e) {
      badge('⚠ ยังเชื่อมบัญชีไม่ได้ — เล่นชั่วคราวบนเครื่องนี้', 'dim');
    } finally {
      T.busy = false;
    }
  }
  T.push = push; T.pull = pull;

  function note(html, cls) {
    const el = $('tk-note');
    if (el) { el.innerHTML = html || ''; el.className = 'tk-note' + (cls ? ' ' + cls : ''); }
  }

  async function hydrateSession(session, isInteractive) {
    if (!session || !session.user || frozen) return;
    const prof = await SB().ensureProfile();
    if (!prof || !prof.ok) {
      if (isInteractive) note('ไม่สามารถโหลดโปรไฟล์จาก Supabase ได้ — กรุณาตรวจสอบว่าได้รันไฟล์ supabase/schema.sql ใน SQL Editor แล้ว', 'bad');
      return;
    }
    const P = CC.P;
    const wasOut = !!st.prev;
    const sameAccount = st.uid === session.user.id && st.ma === prof.ma && !!st.base;

    if (sameAccount && !isInteractive) {
      st.token = session.access_token || session.user.id;
      st.email = session.user.email || st.email || '';
      setTenSt(prof);
      saveSt();
      okBadge();
      pull().then(() => push()).then(hoiTen);
      return;
    }

    const srvShared = prof.shared ? Object.assign({}, prof.shared, { rev: prof.sharedRev || 1 }) : null;
    st = {
      may: st.may,
      uid: session.user.id,
      email: session.user.email || '',
      token: session.access_token || session.user.id,
      ma: prof.ma,
      base: srvShared || Object.assign(SM.pick(P), { rev: 1 }),
      restAt: prof.restAt || 0,
      at: Date.now()
    };
    setTenSt(prof);
    T.nhacTen = !prof.ten;
    bad = false;

    if (prof.moi || !srvShared) {
      saveSt();
      lastRest = null;
      const ok = await push({ force: true });
      UI.toast(ok ? `☁ สร้างบัญชี ${prof.ma} และบันทึกความคืบหน้าขึ้น Supabase แล้ว — ตั้งชื่อผู้เล่นได้เลย!` : '☁ เข้าสู่ระบบแล้ว — กำลังบันทึกความคืบหน้าขึ้นคลาวด์', 'good', 6000);
      if (UI.current === 'tk') UI.rerender();
      else if (!UI.locked) UI.open('tk');
      return;
    }

    saveSt();
    try { if (!prof.ten) sessionStorage.setItem(HOI_TEN, '1'); } catch (e) {}
    if (!wasOut && !pristine(P)) {
      reloadWith(
        buildP(SM.mergeFirst(SM.pick(P), srvShared), prof.rest ? mergeRest(prof.rest, restOf(P)) : restOf(P)),
        `☁ เข้าสู่ระบบบัญชี ${prof.ma} แล้ว — รวมความคืบหน้าบนเครื่องนี้เข้ากับบัญชีเรียบร้อย`
      );
    } else {
      reloadWith(buildP(srvShared, prof.rest || restOf(P)), `☁ เข้าสู่ระบบบัญชี ${prof.ma} แล้ว — โหลดความคืบหน้าเรียบร้อย`);
    }
  }

  async function authEmail(isSignup) {
    if (!sbReady() || frozen) return;
    T.lastErr = '';
    const emEl = $('tk-email'), pwEl = $('tk-pass');
    const email = (emEl ? emEl.value : T.emailNhap || '').trim();
    const password = (pwEl ? pwEl.value : T.passNhap || '');
    T.emailNhap = email; T.passNhap = password;

    if (!email || !email.includes('@')) { note('กรุณากรอกอีเมลให้ถูกต้อง', 'bad'); return; }
    if (password.length < 6) { note('รหัสผ่านต้องมีอย่างน้อย 6 ตัวอักษร', 'bad'); return; }
    if (!(await idle())) { note('กำลังบันทึกข้อมูลอยู่ — ลองใหม่อีกสักครู่', 'warn'); return; }

    T.busy = true;
    note(isSignup ? 'กำลังสมัครสมาชิก…' : 'กำลังเข้าสู่ระบบ…', 'dim');
    try {
      const res = isSignup
        ? await SB().client.auth.signUp({ email, password })
        : await SB().client.auth.signInWithPassword({ email, password });
      T.busy = false;

      if (res.error) {
        const msg = res.error.message || '';
        if (/invalid login/i.test(msg)) note('อีเมลหรือรหัสผ่านไม่ถูกต้อง', 'bad');
        else if (/email not confirmed/i.test(msg)) note('ยังไม่ได้ยืนยันอีเมล — กรุณาเปิดลิงก์ยืนยันในอีเมลของคุณ (หรือปิด Confirm email ใน Supabase Auth Settings)', 'warn');
        else if (/already registered/i.test(msg)) note('อีเมลนี้ถูกสมัครไว้แล้ว — กดสลับไปแท็บ "เข้าสู่ระบบ"', 'warn');
        else note('เข้าสู่ระบบไม่สำเร็จ: ' + esc(msg), 'bad');
        return;
      }

      if (res.data && res.data.session) {
        T.passNhap = '';
        await hydrateSession(res.data.session, true);
      } else if (isSignup) {
        note('✅ สมัครสมาชิกแล้ว! กรุณาเช็คกล่องจดหมายอีเมลของคุณเพื่อกดยืนยัน จากนั้นกลับมาเข้าสู่ระบบ', 'good');
      }
    } catch (e) {
      T.busy = false;
      note('ไม่สามารถเชื่อมต่อ Supabase ได้ — ตรวจสอบอินเทอร์เน็ตแล้วลองใหม่', 'bad');
    }
  }

  async function authGoogle() {
    if (!sbReady() || frozen) return;
    T.lastErr = '';
    note('กำลังเปิดหน้าต่างเข้าสู่ระบบ Google…', 'dim');
    const { error } = await SB().client.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: location.origin + location.pathname }
    });
    if (error) note('Google OAuth ยังไม่ได้เปิดใน Supabase: ' + esc(error.message), 'warn');
  }

  async function signOut() {
    if (frozen || !(await idle())) return;
    const ok = await push({ force: true });
    if (!ok) {
      UI.toast('ยังบันทึกขึ้นคลาวด์ไม่สำเร็จ — ตรวจสอบอินเทอร์เน็ตแล้วลองใหม่ เพื่อไม่ให้ความคืบหน้าล่าสุดหาย', 'bad', 6000);
      return;
    }
    try { if (sbReady()) await SB().client.auth.signOut(); } catch (e) {}
    st = { may: st.may, prev: 1 };
    saveSt();
    const P = CC.newProfile();
    for (const k of LOCAL) if (CC.P && CC.P[k] !== undefined) P[k] = CC.P[k];
    reloadWith(P, '🚪 ออกจากระบบแล้ว เครื่องนี้จะรีเซ็ตเหมือนเริ่มใหม่ — ข้อมูลยังอยู่ในบัญชี เข้าสู่ระบบใหม่ได้ทุกเมื่อ');
  }

  async function delAcc() {
    if (frozen || !signed() || !(await idle()) || !sbReady()) return;
    const { data: r, error } = await SB().client.rpc('delete_my_account');
    if (error || !r || !r.ok) {
      UI.toast('ยังลบไม่ได้ — ตรวจสอบอินเทอร์เน็ตแล้วลองใหม่', 'bad');
      return;
    }
    try { await SB().client.auth.signOut(); } catch (e) {}
    st = { may: st.may };
    saveSt();
    lastRest = null;
    badge(outText(), 'dim');
    if (CC.Moi && CC.Moi.syncName) CC.Moi.syncName();
    UI.toast('🗑 ลบข้อมูลบัญชีบนคลาวด์แล้ว ความคืบหน้ายังคงอยู่บนเครื่องนี้ (โหมดผู้เยี่ยมชม)', 'info', 6000);
    if (UI.current === 'tk') UI.rerender();
  }

  function ago(t) {
    if (!t) return 'ยังไม่มี';
    const s = Math.max(0, (Date.now() - t) / 1000);
    return s < 50 ? 'เมื่อสักครู่' : s < 3600 ? `${Math.round(s / 60)} นาทีที่แล้ว` : s < 86400 ? `${Math.round(s / 3600)} ชั่วโมงที่แล้ว` : `${Math.round(s / 86400)} วันที่แล้ว`;
  }

  const WHY_TEN = {
    trong: 'กรุณากรอกชื่อก่อน',
    dodai: 'ชื่อต้องมีความยาว 3 ถึง 20 ตัวอักษร',
    kytu: 'ชื่อต้องไม่มีอักขระพิเศษ < > " \' & \\ `',
    trung: 'ชื่อนี้มีผู้เล่นอื่นใช้แล้ว — ลองชื่ออื่น (หรือเติมตัวอักษร/ตัวเลขเพิ่ม)',
    giurieng: 'ชื่อนี้สงวนไว้สำหรับผู้ดูแลเกม — กรุณาเลือกชื่ออื่น',
    cam: 'ชื่อมีคำไม่เหมาะสม — กรุณาเลือกชื่ออื่น'
  };

  function tenHtml() {
    const ngay = st.doiNgay || 30;
    if (!st.ten || T.doiTen) {
      return `<div class="tk-ten">
        <label for="tk-ten-in"><b>${st.ten ? '✏️ เปลี่ยนชื่อผู้เล่น' : '✏️ ตั้งชื่อผู้เล่น'}</b> — เพื่อนจะเห็นชื่อนี้ในบ่อออนไลน์และตารางอันดับ</label>
        <div class="tk-ten-row"><input id="tk-ten-in" type="text" maxlength="20" autocomplete="off" spellcheck="false" placeholder="เช่น เซียนชิงหลิว" value="${esc(T.tenNhap != null ? T.tenNhap : st.ten || '')}">
          <button class="good" data-act="tk-ten">${st.ten ? 'เปลี่ยนชื่อ' : 'ตั้งชื่อ'}</button>${st.ten ? '<button data-act="tk-tenhuy">ยกเลิก</button>' : ''}</div>
        <p class="tk-note${T.tenLoi ? ' bad' : ''}" id="tk-ten-note">${esc(T.tenLoi || '')}</p>
        <p class="dim tk-small">3–20 ตัวอักษร หนึ่งบัญชีมีหนึ่งชื่อไม่ซ้ำใคร หลังตั้งชื่อแล้วแก้ได้ทันที 1 ครั้ง จากนั้นต้องรอ ${ngay} วันจึงจะเปลี่ยนได้อีก</p></div>`;
    }
    const can = !st.doiLuc || st.doiLuc <= Date.now();
    return `<div class="tk-ten">👤 ชื่อผู้เล่น: <b class="tk-ten-b">${esc(st.ten)}</b>
      ${can ? '<button class="tk-doi" data-act="tk-doiten">เปลี่ยนชื่อ</button>' : `<span class="dim tk-small">· เปลี่ยนชื่อได้อีกครั้งวันที่ ${fmtDate(st.doiLuc)}</span>`}</div>`;
  }

  async function datTen() {
    const inp = $('tk-ten-in');
    const v = inp ? inp.value : '';
    T.tenNhap = v;
    if (frozen || !signed() || !(await idle()) || !sbReady()) return;
    T.busy = true;
    const nt = $('tk-ten-note');
    if (nt) { nt.textContent = 'กำลังตรวจสอบชื่อ…'; nt.className = 'tk-note dim'; }
    let r = null;
    try {
      const res = await SB().client.rpc('set_player_name', { p_ten: v });
      r = res.data || null;
    } catch (e) { r = null; }
    T.busy = false;
    if (!r) { T.tenLoi = 'ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้ — ตรวจสอบอินเทอร์เน็ตแล้วลองใหม่'; if (UI.current === 'tk') UI.rerender(); return; }
    if (!r.ok) {
      if (r.why === 'het') { lost(); return; }
      T.tenLoi = r.why === 'chuadoi' ? `ยังไม่สามารถเปลี่ยนชื่อได้ — เปลี่ยนได้อีกครั้งตั้งแต่วันที่ ${fmtDate(r.doiLuc)}` : (WHY_TEN[r.why] || 'ไม่สามารถตั้งชื่อนี้ได้');
      if (UI.current === 'tk') UI.rerender();
      return;
    }
    setTenSt(r);
    saveSt();
    T.tenLoi = ''; T.tenNhap = null; T.doiTen = false; T.nhacTen = false;
    okBadge();
    UI.toast(`👤 ชื่อผู้เล่นของคุณคือ: ${r.ten}`, 'good', 5000);
    if (UI.current === 'tk') UI.rerender();
  }

  document.addEventListener('keydown', e => {
    if (e.target && e.target.id === 'tk-ten-in' && e.key === 'Enter') { e.preventDefault(); datTen(); }
    if (e.target && (e.target.id === 'tk-email' || e.target.id === 'tk-pass') && e.key === 'Enter') {
      e.preventDefault();
      authEmail(T.mode === 'signup');
    }
  });
  document.addEventListener('input', e => {
    if (!e.target) return;
    if (e.target.id === 'tk-ten-in') T.tenNhap = e.target.value;
    if (e.target.id === 'tk-email') T.emailNhap = e.target.value;
    if (e.target.id === 'tk-pass') T.passNhap = e.target.value;
  });

  UI.PANELS.tk = () => {
    if (!T.on) {
      if (CC.Sync && CC.Sync.enabled) {
        return `<h2>👤 บัญชี</h2><p>คุณกำลังเล่นผ่านเซิร์ฟเวอร์ส่วนตัว: ความคืบหน้าจะซิงค์อัตโนมัติตามโปรไฟล์ <b>${esc((CC.Sync && CC.Sync.player && CC.Sync.player()) || 'minh')}</b></p>`;
      }
      return `<h2>👤 บัญชี</h2><p>📱 <b>บันทึกบนเครื่องนี้</b> — ความคืบหน้าทั้งหมดถูกบันทึกไว้ในเบราว์เซอร์ของเครื่องนี้โดยอัตโนมัติ</p>`;
    }
    if (signed()) {
      return `<h2>👤 บัญชีคลาวด์ (Supabase)</h2>
        <div class="sub">เข้าสู่ระบบแล้ว${st.email ? ` (${esc(st.email)})` : ''} · รหัสผู้เล่น <b class="tk-ma">${esc(st.ma || '')}</b></div>
        ${tenHtml()}
        <p>☁ ความคืบหน้าจะบันทึกลงคลาวด์อัตโนมัติทุก 1 นาที และทุกครั้งที่ออกจากเกม บันทึกล่าสุด: <b>${ago(st.at)}</b></p>
        <p class="dim">เล่นบนเครื่องอื่น: เข้าสู่ระบบด้วยบัญชีเดิมเพื่อโหลดเงิน อุปกรณ์ สมุดบันทึกปลา และภารกิจได้ทันที</p>
        <div class="btnrow"><button class="good" data-act="tk-luu">☁ บันทึกตอนนี้</button><button data-act="tk-ra">${outArm > Date.now() ? 'กดอีกครั้งเพื่อออกจากระบบ' : '🚪 ออกจากระบบ'}</button></div>
        <p class="dim tk-small">ออกจากระบบ: เครื่องนี้จะรีเซ็ตเหมือนเริ่มใหม่ แต่ข้อมูลยังอยู่บนคลาวด์ ·
          <button class="tk-del" data-act="tk-xoa">${delArm > Date.now() ? 'กดอีกครั้งเพื่อลบถาวร' : 'ลบข้อมูลบัญชีบนคลาวด์'}</button></p>`;
    }
    const isUp = T.mode === 'signup';
    const hasGoogle = !!(SB() && SB().providers && SB().providers.google);
    return `<h2>👤 บัญชีคลาวด์ (Supabase)</h2>
      <div class="sub">เข้าสู่ระบบเพื่อเซฟเกมขึ้นคลาวด์ เล่นข้ามเครื่อง เล่นออนไลน์กับเพื่อน ลงสถิติ แข่งชิงรางวัล และเข้าชมรม</div>
      <div class="btnrow tk-tabs">
        <button data-act="tk-mode" data-m="login" class="${!isUp ? 'good' : ''}">🔑 เข้าสู่ระบบ</button>
        <button data-act="tk-mode" data-m="signup" class="${isUp ? 'good' : ''}">✨ สมัครสมาชิกใหม่</button>
      </div>
      <div class="tk-form">
        <label for="tk-email">อีเมล</label>
        <input id="tk-email" type="email" autocomplete="email" placeholder="you@example.com" value="${esc(T.emailNhap || '')}">
        <label for="tk-pass">รหัสผ่าน <span class="dim">(อย่างน้อย 6 ตัวอักษร)</span></label>
        <input id="tk-pass" type="password" autocomplete="${isUp ? 'new-password' : 'current-password'}" placeholder="••••••••" value="${esc(T.passNhap || '')}">
        <div class="btnrow" style="margin-top:10px">
          <button class="good" data-act="${isUp ? 'tk-signup' : 'tk-login'}">${isUp ? '✨ สมัครสมาชิก' : '🔑 เข้าสู่ระบบ'}</button>
          ${hasGoogle ? '<button data-act="tk-google">🌐 เข้าสู่ระบบด้วย Google</button>' : ''}
        </div>
      </div>
      <p class="tk-note${T.lastErr ? ' bad' : ''}" id="tk-note">${esc(T.lastErr || '')}</p>
      <p class="dim tk-small">ไม่บังคับ: หากไม่เข้าสู่ระบบก็ยังเล่นคนเดียวได้ตามปกติ โดยบันทึกไว้บนเครื่องนี้</p>`;
  };

  UI.afterOpen.tk = () => {};

  const baseAct = UI.onAction;
  UI.onAction = function (act, btn) {
    if (act === 'tk-mode') { T.mode = btn && btn.dataset && btn.dataset.m === 'signup' ? 'signup' : 'login'; UI.rerender(); return; }
    if (act === 'tk-login') { authEmail(false); return; }
    if (act === 'tk-signup') { authEmail(true); return; }
    if (act === 'tk-google') { authGoogle(); return; }
    if (act === 'tk-ten') { datTen(); return; }
    if (act === 'tk-doiten') { T.doiTen = true; T.tenNhap = null; T.tenLoi = ''; UI.rerender(); setTimeout(() => { const i = $('tk-ten-in'); if (i) i.focus(); }, 30); return; }
    if (act === 'tk-tenhuy') { T.doiTen = false; T.tenNhap = null; T.tenLoi = ''; UI.rerender(); return; }
    if (act === 'tk-mo') { if (!UI.locked) UI.open('tk'); return; }
    if (act === 'tk-luu') {
      idle().then(() => push({ force: true })).then(ok => {
        UI.toast(ok ? '☁ บันทึกลงคลาวด์เรียบร้อยแล้ว' : 'ยังบันทึกไม่ได้ — ตรวจสอบอินเทอร์เน็ตแล้วลองใหม่', ok ? 'good' : 'bad');
        if (UI.current === 'tk') UI.rerender();
      });
      return;
    }
    if (act === 'tk-ra') {
      if (outArm > Date.now()) { outArm = 0; signOut(); } else { outArm = Date.now() + 6000; UI.rerender(); }
      return;
    }
    if (act === 'tk-xoa') {
      if (delArm > Date.now()) { delArm = 0; delAcc(); } else { delArm = Date.now() + 6000; UI.rerender(); }
      return;
    }
    if (act === 'reset' && T.on && signed()) {
      if (confirm('คุณกำลังเข้าสู่ระบบอยู่ การเริ่มเล่นใหม่จะเป็นการออกจากระบบบนเครื่องนี้และรีเซ็ตเครื่องนี้ใหม่ทั้งหมด แต่ข้อมูลในคลาวด์ยังอยู่ครบ ต้องการดำเนินการต่อหรือไม่?')) signOut();
      return;
    }
    return baseAct.apply(this, arguments);
  };

  const PN = UI.PANELS, baseHelp = PN.help;
  if (baseHelp) PN.help = function () {
    const html = baseHelp.apply(this, arguments);
    if (!T.on) return html;
    const sec = `<h3>บัญชีคลาวด์ (Supabase)</h3>
      <p>• ไม่เข้าสู่ระบบก็เล่นคนเดียวได้ตามปกติ ความคืบหน้าจะบันทึกไว้บนเครื่องนี้</p>
      <p>• กดแถบ <b>📱 บันทึกบนเครื่อง · เข้าสู่ระบบคลาวด์</b> ที่มุมซ้ายบน เพื่อสมัครหรือเข้าสู่ระบบ จากนั้นข้อมูลเกมจะซิงค์ขึ้น Supabase อัตโนมัติทุกนาที และใช้เล่นออนไลน์/สถิติ/ชมรมได้ทันที</p>`;
    const at = html.indexOf('<h3>การหาเงิน</h3>');
    return at >= 0 ? html.slice(0, at) + sec + html.slice(at) : html + sec;
  };

  function hoiTen() {
    let f = null;
    try { f = sessionStorage.getItem(HOI_TEN); if (f) sessionStorage.removeItem(HOI_TEN); } catch (e) { f = null; }
    if (f && signed() && !st.ten) setTimeout(() => { if (!UI.locked && !frozen) UI.open('tk'); }, 1500);
  }

  const baseSave = CC.save;
  function tick() {
    if (!ready() || T.busy || document.hidden) return;
    if (Date.now() - pushedAt >= PUSH_MS) push();
  }

  function checkOAuthError() {
    const readParams = str => new URLSearchParams(String(str || '').replace(/^[?#]/, ''));
    const q = readParams(location.search), h = readParams(location.hash);
    const err = h.get('error_description') || q.get('error_description') || h.get('error') || q.get('error');
    if (!err) return '';
    try {
      q.delete('error'); q.delete('error_code'); q.delete('error_description');
      const qs = q.toString();
      history.replaceState(history.state, '', location.pathname + (qs ? '?' + qs : ''));
    } catch (e) {}
    const txt = decodeURIComponent(String(err).replace(/\+/g, ' '));
    if (/Unable to exchange external code/i.test(txt)) {
      return 'เข้าสู่ระบบ Google ไม่สำเร็จ: Client ID หรือ Client Secret ในหน้า Supabase → Authentication → Providers → Google ไม่ตรงกับ Google Cloud (กรุณาลบแล้ววาง Client Secret ใหม่ให้ถูกต้อง)';
    }
    return 'เข้าสู่ระบบไม่สำเร็จ: ' + txt;
  }

  async function boot() {
    T.on = !(CC.Sync && CC.Sync.enabled) && sbReady();
    if (!T.on) {
      const el = $('h-sync');
      if (el && !(CC.Sync && CC.Sync.enabled)) { el.textContent = '📱 บันทึกบนเครื่องนี้'; el.className = 'dim'; }
      return;
    }
    loadSt();
    const oauthErr = checkOAuthError();
    if (oauthErr) {
      T.lastErr = oauthErr;
      setTimeout(() => UI.toast('⚠ ' + oauthErr, 'bad', 10000), 600);
    }
    const el = $('h-sync');
    if (el) {
      el.title = 'บัญชีคลาวด์ Supabase: เก็บความคืบหน้าไว้เล่นข้ามเครื่องและเล่นออนไลน์';
      el.setAttribute('role', 'button');
      el.addEventListener('click', () => { if (!UI.locked && !frozen) UI.open('tk'); });
    }
    try {
      const m = sessionStorage.getItem(MSG);
      if (m) { sessionStorage.removeItem(MSG); setTimeout(() => UI.toast(m, 'good', 7000), 700); }
    } catch (e) {}

    badge('☁ กำลังเชื่อมต่อบัญชี…', 'dim');
    const ses = await SB().getSession();
    if (ses) {
      pushedAt = Date.now();
      await hydrateSession(ses, false);
    } else {
      if (signed()) { st = { may: st.may }; saveSt(); }
      badge(outText(), 'dim');
    }

    // Listen for OAuth redirects or token refreshes
    SB().client.auth.onAuthStateChange((event, session) => {
      SB().session = session || null;
      if (event === 'SIGNED_IN' && session && !signed()) {
        hydrateSession(session, false);
      } else if (event === 'TOKEN_REFRESHED' && session && signed()) {
        st.token = session.access_token || st.token;
        saveSt();
      } else if (event === 'SIGNED_OUT' && signed() && !frozen) {
        lost();
      }
    });

    setInterval(tick, 15e3);
    document.addEventListener('visibilitychange', () => {
      if (!ready()) return;
      if (document.hidden) push({ keepalive: true });
      else if (Date.now() - pulledAt > PULL_MS) pull();
    });
    window.addEventListener('pagehide', () => { if (ready()) push({ keepalive: true }); });
  }

  if (document.readyState === 'loading') window.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
