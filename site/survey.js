/* 이용자 설문 팝업 — 개인정보 수집·이용 동의 + 소속·직급·성명·연락처 + 만족도 5문항 + 건의사항
 * - 닫기/건너뛰기 없음. 동의하고 필수 항목을 채워 제출해야 사이트 이용 가능
 * - 제출 완료는 이 브라우저에 기록되어 다시 뜨지 않음
 * - 응답은 data/diy_config.json 의 collectUrl(운영자 Google Apps Script 웹앱)로 전송
 * - surveyOn 이 false 이거나 collectUrl 이 비어 있으면 팝업을 띄우지 않음(응답 유실 방지)
 */
(function () {
  const VER = 'survey_2026_12b';
  const DONE_KEY = 'gongo_' + VER + '_done';
  const ITEMS = [
    '공고 수집 범위(기관·지역)',
    '공고 정보의 정확성·최신성',
    '사업성 분석(DIY) 기능의 유용성',
    '화면 구성 및 사용 편의성',
    '업무 효율 향상에 대한 기여도',
  ];
  // 제출 기록: 브라우저 저장소 + 쿠키(1년) 두 군데에 남김 — 회사 PC 보안정책·인앱 브라우저 등으로 한쪽이 지워져도 다시 뜨지 않게
  const done = () => { try { if (localStorage.getItem(DONE_KEY)) return true; } catch (e) { /* 차단 */ }
    return document.cookie.split('; ').some(c => c.startsWith(DONE_KEY + '=')); };
  const markDone = () => { try { localStorage.setItem(DONE_KEY, new Date().toISOString()); } catch (e) { /* 차단 */ }
    document.cookie = `${DONE_KEY}=1; max-age=${60 * 60 * 24 * 365}; path=/; SameSite=Lax; Secure`; };
  if (done()) { markDone(); return; }

  fetch('data/diy_config.json?v=' + Date.now()).then(r => r.ok ? r.json() : {}).catch(() => ({})).then(cfg => {
    if (!cfg || cfg.surveyOn === false || !cfg.collectUrl) return;
    open(cfg.collectUrl);
  });

  function esc(s) { return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

  function open(url) {
    const css = document.createElement('style');
    css.textContent = `
#sv-ov{position:fixed;inset:0;z-index:99999;background:rgba(10,12,14,.62);display:flex;align-items:center;justify-content:center;padding:16px}
#sv-box{background:var(--panel,#fff);color:var(--ink,#1d1f22);border-radius:14px;max-width:560px;width:100%;max-height:92vh;overflow:auto;
  padding:24px 24px 20px;box-shadow:0 20px 60px rgba(0,0,0,.35);font-size:14px;line-height:1.55}
#sv-box h2{margin:0 0 10px;font-size:19px}
#sv-box .sv-intro{color:var(--muted,#6b6f76);margin:0 0 14px}
#sv-box fieldset{border:1px solid var(--line,#e4e2dc);border-radius:10px;padding:12px 14px;margin:0 0 14px}
#sv-box legend{font-weight:700;padding:0 6px}
#sv-box .sv-terms{font-size:12.5px;background:var(--chip,#efeee9);border-radius:8px;padding:10px 12px;margin:0 0 8px}
#sv-box .sv-terms table{border-collapse:collapse;width:100%}
#sv-box .sv-terms th{text-align:left;white-space:nowrap;padding:2px 10px 2px 0;vertical-align:top}
#sv-box label.sv-chk{display:flex;gap:8px;align-items:flex-start;font-weight:600;cursor:pointer}
#sv-box .sv-row{display:grid;grid-template-columns:70px 1fr;gap:8px;align-items:center;margin:6px 0}
#sv-box input[type=text],#sv-box textarea{width:100%;box-sizing:border-box;border:1px solid var(--line,#e4e2dc);border-radius:7px;padding:8px 10px;
  font:inherit;background:var(--bg,#f6f5f1);color:inherit}
#sv-box .sv-q{margin:8px 0 12px}
#sv-box .sv-q div:first-child{font-weight:600;margin-bottom:4px}
#sv-box .sv-scale{display:flex;gap:4px;flex-wrap:wrap}
#sv-box .sv-scale label{flex:1;min-width:64px;text-align:center;border:1px solid var(--line,#e4e2dc);border-radius:7px;padding:5px 2px;cursor:pointer;font-size:12.5px}
#sv-box .sv-scale input{display:none}
#sv-box .sv-scale label:has(input:checked){background:var(--accent,#1f5f4a);color:#fff;border-color:var(--accent,#1f5f4a)}
#sv-box .sv-err{color:var(--warn,#b3452b);min-height:20px;margin:4px 0 8px;font-weight:600}
#sv-box button{width:100%;padding:12px;border:0;border-radius:9px;background:var(--accent,#1f5f4a);color:#fff;font:inherit;font-weight:700;font-size:15px;cursor:pointer}
#sv-box button:disabled{opacity:.6;cursor:default}
#sv-box .sv-req{color:var(--warn,#b3452b)}
`;
    document.head.appendChild(css);
    const scale = ['매우 불만족', '불만족', '보통', '만족', '매우 만족'];
    const qs = ITEMS.map((t, i) => `<div class="sv-q"><div>${i + 1}. ${esc(t)} <span class="sv-req">*</span></div><div class="sv-scale">` +
      scale.map((s, k) => `<label><input type="radio" name="q${i}" value="${k + 1}">${k + 1}<br>${s}</label>`).join('') + '</div></div>').join('');
    const ov = document.createElement('div');
    ov.id = 'sv-ov';
    ov.setAttribute('role', 'dialog');
    ov.setAttribute('aria-modal', 'true');
    ov.innerHTML = `<form id="sv-box" novalidate>
<h2>[공지] 이용자 등록 및 만족도 설문</h2>
<p class="sv-intro">안녕하세요. 이 사이트 제작자인 코리아디앤아이 손재식 과장입니다.<br>
사이트를 이용하시는 분들의 현황을 파악하고 서비스를 개선하기 위해 이용자 등록과 간단한 만족도 설문을 진행합니다.
아래 개인정보 수집·이용에 동의하고 설문을 제출하시면 사이트를 이용하실 수 있습니다. (1분 내외)</p>

<fieldset><legend>개인정보 수집·이용 동의 <span class="sv-req">*</span></legend>
<div class="sv-terms"><table>
<tr><th>수집 항목</th><td>소속 회사명, 직급, 성명, 연락처(휴대폰 또는 이메일), 설문 응답</td></tr>
<tr><th>이용 목적</th><td>사이트 이용자 현황 파악, 서비스 개선</td></tr>
<tr><th>보유 기간</th><td>수집일로부터 1년 (기간 경과 후 지체 없이 파기)</td></tr>
<tr><th>거부 권리</th><td>동의를 거부하실 수 있으며, 거부 시 본 사이트 이용이 제한됩니다.</td></tr>
<tr><th>문의</th><td>코리아디앤아이 손재식 과장(010-5026-8086)</td></tr>
</table></div>
<label class="sv-chk"><input type="checkbox" name="agree"> 위 내용을 확인하였으며 개인정보 수집·이용에 동의합니다.</label>
</fieldset>

<fieldset><legend>이용자 정보 <span class="sv-req">*</span></legend>
<div class="sv-row"><span>소속 회사</span><input type="text" name="company" maxlength="60" autocomplete="organization"></div>
<div class="sv-row"><span>직급</span><input type="text" name="position" maxlength="30" autocomplete="organization-title"></div>
<div class="sv-row"><span>성명</span><input type="text" name="name" maxlength="30" autocomplete="name"></div>
<div class="sv-row"><span>연락처</span><input type="text" name="contact" maxlength="60" autocomplete="tel" placeholder="휴대폰 번호 또는 이메일"></div>
</fieldset>

<fieldset><legend>만족도</legend>${qs}</fieldset>

<fieldset><legend>건의사항 (선택)</legend>
<textarea name="suggest" rows="3" maxlength="2000" placeholder="개선이 필요한 점이나 추가되었으면 하는 기능을 자유롭게 적어 주세요."></textarea>
</fieldset>
<div class="sv-err" aria-live="polite"></div>
<button type="submit">제출하고 사이트 이용하기</button>
</form>`;
    document.body.appendChild(ov);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    // ESC 등으로 닫히지 않도록
    document.addEventListener('keydown', e => { if (document.getElementById('sv-ov') && e.key === 'Escape') e.preventDefault(); }, true);

    const f = ov.querySelector('form');
    const err = ov.querySelector('.sv-err');
    f.addEventListener('submit', e => {
      e.preventDefault();
      const v = n => (f.elements[n].value || '').trim();
      if (!f.elements.agree.checked) return (err.textContent = '개인정보 수집·이용에 동의해 주세요.');
      if (!v('company') || !v('position') || !v('name') || !v('contact')) return (err.textContent = '소속 회사, 직급, 성명, 연락처를 모두 입력해 주세요.');
      const ct = v('contact');
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(ct) && !/^0\d{1,2}[-\s.]?\d{3,4}[-\s.]?\d{4}$/.test(ct)) return (err.textContent = '연락처는 휴대폰 번호(예: 010-1234-5678) 또는 이메일로 입력해 주세요.');
      const scores = ITEMS.map((_, i) => { const c = f.querySelector(`input[name=q${i}]:checked`); return c ? +c.value : 0; });
      const miss = scores.findIndex(x => !x);
      if (miss >= 0) return (err.textContent = `만족도 ${miss + 1}번 문항을 선택해 주세요.`);
      err.textContent = '';
      const btn = f.querySelector('button');
      btn.disabled = true; btn.textContent = '제출 중…';
      const body = JSON.stringify({
        event: 'survey', ver: VER, agree: true,
        company: v('company'), position: v('position'), name: v('name'), contact: v('contact'),
        items: ITEMS, scores, suggest: v('suggest'), page: location.pathname, ua: navigator.userAgent.slice(0, 200),
      });
      fetch(url, { method: 'POST', mode: 'no-cors', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body })
        .then(() => {
          markDone();
          ov.remove(); css.remove();
          document.body.style.overflow = prevOverflow;
        })
        .catch(() => {
          btn.disabled = false; btn.textContent = '제출하고 사이트 이용하기';
          err.textContent = '전송에 실패했습니다. 네트워크를 확인한 뒤 다시 제출해 주세요.';
        });
    });
  }
})();
