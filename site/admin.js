/* 관리자 모드 (시너지협의체 보드와 같은 방식)
 * - 오른쪽 위 '관리자' 버튼 → 패스워드(Apps Script 스크립트 속성 ADMIN_PASSWORD) 확인 → 2시간 유효 토큰(이 탭에서만)
 * - 관리자 기능: 관심 없는 공고 '제외'(건별) · 제외 키워드 · 제외 목록 되돌리기
 * - 제외는 Apps Script(시트 gongo_hide, 속성 GONGO_KW)에 저장되어 모든 사용자 화면에 적용
 */
(function () {
  const KEY = 'gb_admin';
  let API = '', HIDE = { items: [], kw: [] };
  const $ = s => document.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const token = () => { try { return sessionStorage.getItem(KEY); } catch (e) { return null; } };
  const isAdmin = () => document.body.classList.contains('admin');
  const rerender = () => { if (typeof render === 'function') render(); };

  async function apiGet(params) {
    const r = await fetch(API + '?' + new URLSearchParams(params), { redirect: 'follow' });
    const j = await r.json(); if (!j.ok) throw new Error(j.error || '요청 실패'); return j;
  }
  async function apiPost(body) {
    const r = await fetch(API, { method: 'POST', body: JSON.stringify(body), redirect: 'follow' });
    const j = await r.json(); if (!j.ok) throw new Error(j.error || '요청 실패'); return j;
  }
  async function adminCall(body) {
    try { return await apiPost(Object.assign({ token: token() }, body)); }
    catch (e) {
      if (/만료|로그인/.test(e.message)) { try { sessionStorage.removeItem(KEY); } catch (x) { } setAdmin(false); toast('관리자 확인이 만료되었습니다. 다시 켜 주세요.'); }
      throw e;
    }
  }

  // ── 공용: 목록 필터·카드 버튼 (index.html 에서 호출) ──
  const hay = r => [r.title, r.org, r.ot, r.src, r.sido, r.sgg, r.addr, r.cat, r.usage].join(' ');
  window.ADM = {
    hidden: r => HIDE.items.some(h => h.id === String(r.id)) || HIDE.kw.some(k => hay(r).includes(k)),
    btn: r => `<button type="button" class="adm-hide admin-only" data-hide="${esc(r.id)}" data-title="${esc(r.title)}">제외</button>`,
  };

  // ── 화면 요소 ──
  function mount() {
    const css = document.createElement('style');
    css.textContent = `
header{position:relative}
.adm-btn{position:absolute;right:20px;top:28px;background:var(--chip,#efeee9);border:1px solid var(--line,#e4e2dc);color:var(--ink,#1d1f22);border-radius:14px;padding:4px 12px;font:inherit;font-size:12px;cursor:pointer}
body.admin .adm-btn{background:#ffd166;color:#4a3500;border-color:#ffd166;font-weight:700}
.admin-only{display:none!important}
body.admin .admin-only{display:block!important}
body.admin button.admin-only{display:inline-block!important}
.adm-hide{margin-top:6px;font:inherit;font-size:12px;padding:3px 10px;border-radius:7px;border:1px solid var(--warn,#b3452b);color:var(--warn,#b3452b);background:transparent;cursor:pointer}
.adm-hide.arm{background:var(--warn,#b3452b);color:#fff}
.adm-panel{border:1px dashed #c9a227;background:#fffdf5;color:#1d1f22;border-radius:10px;padding:10px 14px;margin:0 0 12px}
.adm-panel h3{font-size:14px;margin:0 0 6px}.adm-panel textarea{width:100%;box-sizing:border-box;font:inherit;border:1px solid #e4e2dc;border-radius:6px;padding:6px 8px}
.adm-panel .row{display:flex;gap:8px;align-items:center;margin:6px 0}.adm-panel button{font:inherit;font-size:12px;padding:4px 10px;border-radius:6px;border:1px solid #c9a227;background:#fff;cursor:pointer}
.adm-panel .it{display:flex;justify-content:space-between;gap:8px;padding:4px 0;border-top:1px solid #f0e6c8;font-size:13px}
.adm-panel .muted{color:#6b6f76;font-size:12px}
.adm-modal{position:fixed;inset:0;background:rgba(20,30,50,.45);display:flex;align-items:center;justify-content:center;z-index:99990}
.adm-modal[hidden]{display:none}
.adm-box{background:var(--panel,#fff);color:var(--ink,#1d1f22);border-radius:12px;padding:20px;width:min(360px,90vw);box-shadow:0 10px 30px rgba(0,0,0,.2)}
.adm-box h3{margin:0 0 6px}.adm-box input{width:100%;box-sizing:border-box;padding:10px;border:1px solid var(--line,#e4e2dc);border-radius:6px;font:inherit;margin-top:6px;background:var(--bg,#fff);color:inherit}
.adm-box .err{color:var(--warn,#b3452b);font-size:13px;min-height:18px;margin:6px 0 0}
.adm-box .btns{display:flex;justify-content:flex-end;gap:8px;margin-top:10px}.adm-box button{font:inherit;padding:6px 14px;border-radius:6px;border:1px solid var(--line,#e4e2dc);background:transparent;color:inherit;cursor:pointer}
.adm-box button.ok{background:var(--accent,#1f5f4a);color:#fff;border-color:var(--accent,#1f5f4a)}
.adm-toast{position:fixed;left:50%;bottom:24px;transform:translateX(-50%);background:#1d1f22;color:#fff;padding:8px 16px;border-radius:8px;font-size:13px;z-index:99995}
`;
    document.head.appendChild(css);
    const btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'adm-btn'; btn.id = 'adm-btn'; btn.textContent = '관리자';
    $('header').appendChild(btn);
    const panel = document.createElement('div');
    panel.className = 'adm-panel admin-only'; panel.id = 'adm-panel';
    panel.innerHTML = `<h3>관심 없는 공고 제외 <span class="muted">(관리자 · 모든 사용자 화면에 적용)</span></h3>
<div class="muted">제외 키워드: 공고명·기관·지역·주소·용지유형에 포함되면 숨깁니다. 쉼표로 구분.</div>
<textarea id="adm-kw" rows="2" placeholder="예: 주차장, 종교용지, 주유소"></textarea>
<div class="row"><button type="button" id="adm-kw-save">키워드 저장</button><span class="muted" id="adm-kw-msg"></span></div>
<details><summary>건별 제외 목록 (<span id="adm-n">0</span>건)</summary><div id="adm-list"></div></details>`;
    const count = $('.count'); count.parentNode.insertBefore(panel, count);
    const modal = document.createElement('div');
    modal.className = 'adm-modal'; modal.id = 'adm-modal'; modal.hidden = true;
    modal.innerHTML = `<div class="adm-box"><h3>관리자 패스워드</h3><div class="muted" style="font-size:12px;color:var(--muted,#6b6f76)">공고 제외·제외 키워드 편집</div>
<input type="password" id="adm-pw" placeholder="패스워드 입력" autocomplete="off"><p class="err" id="adm-err"></p>
<div class="btns"><button type="button" id="adm-cancel">취소</button><button type="button" class="ok" id="adm-ok">확인</button></div></div>`;
    document.body.appendChild(modal);

    btn.onclick = () => {
      if (isAdmin()) { try { sessionStorage.removeItem(KEY); } catch (e) { } setAdmin(false); toast('관리자 모드를 껐습니다.'); return; }
      if (!API) return toast('관리자 기능 서버(Apps Script)가 연결되지 않았습니다.');
      $('#adm-pw').value = ''; $('#adm-err').textContent = ''; modal.hidden = false; setTimeout(() => $('#adm-pw').focus(), 50);
    };
    const close = () => { modal.hidden = true; };
    $('#adm-cancel').onclick = close;
    const submit = async () => {
      const pw = $('#adm-pw').value; if (!pw) return;
      $('#adm-ok').disabled = true;
      try { const r = await apiPost({ action: 'adminAuth', password: pw }); try { sessionStorage.setItem(KEY, r.token); } catch (e) { } close(); setAdmin(true); toast('관리자 모드를 켰습니다.'); }
      catch (e) { $('#adm-err').textContent = e.message === 'Failed to fetch' ? '서버에 연결하지 못했습니다. Apps Script 배포를 확인하세요.' : e.message; }
      finally { $('#adm-ok').disabled = false; }
    };
    $('#adm-ok').onclick = submit;
    $('#adm-pw').onkeydown = e => { if (e.key === 'Enter') submit(); if (e.key === 'Escape') close(); };
    $('#adm-kw-save').onclick = async () => {
      const msg = $('#adm-kw-msg'); msg.textContent = '저장 중…';
      try { const r = await adminCall({ action: 'gongoKw', kw: $('#adm-kw').value }); setHide(r); msg.textContent = `저장했습니다 (키워드 ${HIDE.kw.length}개).`; }
      catch (e) { msg.textContent = '저장 실패: ' + e.message; }
    };
    // 카드의 '제외' 버튼 (두 번 눌러 확정)
    $('#list').addEventListener('click', async ev => {
      const b = ev.target.closest('.adm-hide'); if (!b) return;
      ev.preventDefault();
      if (!b.classList.contains('arm')) { b.classList.add('arm'); b.textContent = '정말 제외?'; setTimeout(() => { b.classList.remove('arm'); b.textContent = '제외'; }, 4000); return; }
      b.disabled = true;
      try { setHide(await adminCall({ action: 'gongoHide', id: b.dataset.hide, title: b.dataset.title, hide: true })); toast('제외했습니다. 모든 사용자 화면에서 빠집니다.'); }
      catch (e) { toast('제외 실패: ' + e.message); b.disabled = false; }
    });
    $('#adm-list').addEventListener('click', async ev => {
      const b = ev.target.closest('button[data-undo]'); if (!b) return;
      b.disabled = true;
      try { setHide(await adminCall({ action: 'gongoHide', id: b.dataset.undo, hide: false })); toast('되돌렸습니다.'); }
      catch (e) { toast('실패: ' + e.message); b.disabled = false; }
    });
  }

  function setHide(r) {
    HIDE = { items: (r && r.items) || [], kw: (r && r.kw) || [] };
    const kw = $('#adm-kw'); if (kw && document.activeElement !== kw) kw.value = HIDE.kw.join(', ');
    const n = $('#adm-n'); if (n) n.textContent = HIDE.items.length;
    const box = $('#adm-list');
    if (box) box.innerHTML = HIDE.items.slice().reverse().map(h =>
      `<div class="it"><span>${esc(h.title || h.id)} <span class="muted">${esc((h.ts || '').slice(0, 10))}</span></span><button type="button" data-undo="${esc(h.id)}">되돌리기</button></div>`).join('') || '<div class="muted">없음</div>';
    rerender();
  }
  function setAdmin(on) {
    document.body.classList.toggle('admin', !!on);
    const b = $('#adm-btn'); if (b) b.textContent = on ? '관리자 모드 ON' : '관리자';
  }
  let tmr = null;
  function toast(msg) {
    let t = $('.adm-toast'); if (!t) { t = document.createElement('div'); t.className = 'adm-toast'; document.body.appendChild(t); }
    t.textContent = msg; t.hidden = false; clearTimeout(tmr); tmr = setTimeout(() => { t.hidden = true; }, 3000);
  }

  mount();
  if (token()) setAdmin(true);
  fetch('data/diy_config.json?v=' + Date.now()).then(r => r.ok ? r.json() : {}).catch(() => ({})).then(cfg => {
    API = (cfg && cfg.collectUrl) || '';
    if (!API) return;
    apiGet({ action: 'gongoHide' }).then(setHide).catch(() => { /* 서버 미갱신 시 제외 없이 표시 */ });
  });
})();
