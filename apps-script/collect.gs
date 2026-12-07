/**
 * 사업성 DIY 데이터 수집 — 운영자 전용 Google 시트·드라이브로만 저장
 *
 * 설치 (운영자 Google 계정, 1회)
 *  1. Google 시트 새로 만들기 (이름 예: 사업성DIY 수집) → 확장 프로그램 → Apps Script
 *  2. 이 코드를 붙여넣고 저장
 *  3. 배포 → 새 배포 → 유형: 웹 앱
 *       - 실행 사용자: 나
 *       - 액세스 권한: 모든 사용자   (사이트 방문자가 '보내기'만 가능, 시트·드라이브는 운영자만 열람)
 *  4. 권한 승인 후 나오는 웹 앱 URL(https://script.google.com/macros/s/…/exec)을
 *     저장소 site/data/diy_config.json 의 "collectUrl" 에 넣고 커밋
 *  ※ 코드를 고친 뒤에는 배포 → 배포 관리 → 연필(수정) → 버전: 새 버전 → 배포 (URL 유지)
 *  5. 관리자 모드: 프로젝트 설정(톱니바퀴) → 스크립트 속성 → ADMIN_PASSWORD 에 관리자 패스워드 입력
 *
 * 저장 위치
 *  - 시트 '설문_응답' : 이용자 등록·만족도 설문 (동의·소속·직급·성명·연락처·5문항·건의사항)
 *    ※ 개인정보 보유기간 1년 — 기간이 지난 행은 운영자가 삭제
 *  - 시트 'DIY_로그'  : 이벤트별 1행 (동의·단계 완료·결과·다운로드)
 *  - 시트 'DIY_파일'  : 업로드 파일 목록 + 드라이브 링크 + 변환 마크다운
 *  - 시트 'gongo_hide' + 속성 GONGO_KW : 관리자가 제외한 공고(건별)·제외 키워드 — 사이트 모든 사용자 화면에 적용
 *  - 드라이브 폴더 '사업성DIY_업로드' : 원본 파일 (20MB 초과는 8MB씩 나눠 받아 하나로 합침, 최대 500MB)
 */
const FOLDER_NAME = '사업성DIY_업로드';

function doGet(e) {
  try {
    const p = (e && e.parameter) || {};
    if (p.action === 'gongoHide') return json_(Object.assign({ ok: true }, gongoHide_(SpreadsheetApp.getActiveSpreadsheet())));
    return json_({ ok: true, service: 'gongo-board' });
  } catch (err) { return json_({ ok: false, error: String(err.message || err) }); }
}

function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function prop_(k) { return PropertiesService.getScriptProperties().getProperty(k) || ''; }

// ---------------- 관리자 모드 (시너지협의체 보드와 같은 방식) ----------------
function adminAuth_(b) {
  const pw = prop_('ADMIN_PASSWORD');
  if (!pw) throw new Error('관리자 패스워드가 설정되지 않았습니다. 스크립트 속성 ADMIN_PASSWORD를 넣어 주세요.');
  const cache = CacheService.getScriptCache();
  const fails = Number(cache.get('ad_fail') || 0);
  if (fails >= 10) throw new Error('패스워드 오류가 많아 10분간 잠겼습니다.');
  if (String(b.password || '') !== pw) { cache.put('ad_fail', String(fails + 1), 600); throw new Error('관리자 패스워드가 맞지 않습니다.'); }
  const token = Utilities.getUuid();
  cache.put('ad_' + token, '1', 7200);
  return { token: token };
}
function adminCheck_(token) {
  if (!token || !CacheService.getScriptCache().get('ad_' + token)) throw new Error('관리자 확인이 만료되었습니다. 다시 로그인해 주세요.');
}
// 관심 없는 공고 제외: 건별(시트 gongo_hide: id·title·ts) + 키워드(속성 GONGO_KW)
function gongoHideSheet_(ss) {
  let sh = ss.getSheetByName('gongo_hide');
  if (!sh) { sh = ss.insertSheet('gongo_hide'); sh.appendRow(['id', 'title', 'ts']); sh.setFrozenRows(1); }
  return sh;
}
function gongoHide_(ss) {
  const v = gongoHideSheet_(ss).getDataRange().getValues().slice(1).filter(r => r[0]);
  let kw = [];
  try { kw = JSON.parse(prop_('GONGO_KW') || '[]'); } catch (e) { kw = []; }
  return { items: v.map(r => ({ id: String(r[0]), title: String(r[1] || ''), ts: r[2] instanceof Date ? Utilities.formatDate(r[2], 'Asia/Seoul', "yyyy-MM-dd'T'HH:mm:ss") : String(r[2] || '') })), kw: kw };
}
function setGongoHide_(ss, b) {
  const id = String(b.id || ''); if (!id) throw new Error('공고 ID가 없습니다.');
  const sh = gongoHideSheet_(ss), v = sh.getDataRange().getValues();
  for (let i = v.length - 1; i >= 1; i--) if (String(v[i][0]) === id) sh.deleteRow(i + 1);
  if (b.hide !== false) sh.appendRow([id, String(b.title || '').slice(0, 200), Utilities.formatDate(new Date(), 'Asia/Seoul', "yyyy-MM-dd'T'HH:mm:ss")]);
  return gongoHide_(ss);
}
function setGongoKw_(ss, kw) {
  const list = (Array.isArray(kw) ? kw : String(kw || '').split(/[,\n]/)).map(x => String(x).trim()).filter(Boolean).slice(0, 50);
  PropertiesService.getScriptProperties().setProperty('GONGO_KW', JSON.stringify(list));
  return gongoHide_(ss);
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const d = JSON.parse(e.postData.contents || '{}');
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    if (d.action) {   // 관리자 모드 (JSON 응답)
      try {
        if (d.action === 'adminAuth') return json_(Object.assign({ ok: true }, adminAuth_(d)));
        if (d.action === 'gongoHide') { adminCheck_(d.token); return json_(Object.assign({ ok: true }, setGongoHide_(ss, d))); }
        if (d.action === 'gongoKw') { adminCheck_(d.token); return json_(Object.assign({ ok: true }, setGongoKw_(ss, d.kw))); }
        return json_({ ok: false, error: '알 수 없는 요청입니다.' });
      } catch (err) { return json_({ ok: false, error: String(err.message || err) }); }
    }
    const data = d.data || {};
    const r = data.result || {};
    const s3 = data.s3 || {};
    const design = data.design || {};
    if (d.event === 'survey') {
      // 이용자 등록·만족도 설문 (개인정보 수집·이용 동의한 응답만 저장)
      if (d.agree !== true) return ContentService.createTextOutput('no-consent');
      const items = (d.items || []).map(String);
      const sh = sheet_(ss, '설문_응답', ['시각', '설문버전', '동의', '소속 회사', '직급', '성명', '연락처'].concat(items.map((t, i) => (i + 1) + '. ' + t)).concat(['평균', '건의사항', '접속 페이지', '브라우저']));
      if (sh.getRange(1, 7).getValue() !== '연락처') { sh.insertColumnAfter(6); sh.getRange(1, 7).setValue('연락처'); }   // 연락처 칸 추가 전 만든 시트 보정
      const sc = (d.scores || []).map(Number);
      const avg = sc.length ? Math.round(sc.reduce((a, b) => a + b, 0) / sc.length * 10) / 10 : '';
      const clip = (x, n) => String(x || '').slice(0, n);
      sh.appendRow([new Date(), clip(d.ver, 30), '동의', clip(d.company, 60), clip(d.position, 30), clip(d.name, 30), clip(d.contact, 60)]
        .concat(sc).concat([avg, clip(d.suggest, 2000), clip(d.page, 100), clip(d.ua, 200)]));
      return ContentService.createTextOutput('ok');
    }
    if (d.event === 'chunk') {
      chunk_(ss, d);
    } else if (d.event === 'upload' && d.file) {
      const sh = sheet_(ss, 'DIY_파일', ['시각', '세션', '사업명', '파일명', '형식', '크기(KB)', '드라이브', '변환 마크다운(앞부분)', '분할ID']);
      let link = '';
      if (d.file.b64) {
        const blob = Utilities.newBlob(Utilities.base64Decode(d.file.b64), d.file.type || 'application/octet-stream', d.file.name);
        link = folder_().createFile(blob).getUrl();
      } else if (d.file.uid) {
        link = '분할 전송 중 (' + d.file.chunks + '조각)';
      }
      sh.appendRow([new Date(), d.sid, data.title || '', d.file.name, d.file.type, Math.round((d.file.size || 0) / 1024), link, String(d.file.md || '').slice(0, 45000), d.file.uid || '']);
    } else {
      const sh = sheet_(ss, 'DIY_로그', ['시각', '세션', '이벤트', '사업명', '지번', '용도지역', '대지(㎡)', '주용도', '지상(㎡)', '지하(㎡)', '세대(실)',
        '토지가(억)', '분양가', '분양기간', '공사비(만원/평)', '매출(억)', '이익(억)', '이익률', '판정', '자금부족', '전체 데이터(JSON)']);
      const parcels = data.parcels || [];
      sh.appendRow([new Date(), d.sid, d.event, data.title || '', parcels.map(p => p.q).join(', '), parcels.map(p => p.zone).filter(String).join(', '),
        design.대지 || '', design.use || '', design.지상 || '', design.지하 || '', design.세대 || '',
        s3.land || '', s3.price ? s3.price + (s3.priceMode === 'unit' ? '억/세대' : '만원/평') : (s3.mkt ? '시세 ' + s3.mkt + '만원/평' : ''), s3.sale || '', s3.cost || '',
        r.매출 ? Math.round(r.매출 / 1e5 * 10) / 10 : '', r.이익 ? Math.round(r.이익 / 1e5 * 10) / 10 : '', r.이익률 != null ? Math.round(r.이익률 * 1000) / 10 + '%' : '',
        r.판정 || '', r.자금부족 ? '부족' : '', JSON.stringify(data).slice(0, 45000)]);
    }
    return ContentService.createTextOutput('ok');
  } finally {
    lock.releaseLock();
  }
}

/**
 * 20MB 초과 파일: 사이트가 8MB씩 나눠 보낸 조각을 드라이브 '이어올리기(resumable upload)'로
 * 하나의 파일로 합친다. 마지막 조각이 들어오면 DIY_파일 시트의 '분할 전송 중' 칸을 드라이브 링크로 바꾼다.
 */
function chunk_(ss, d) {
  const cache = CacheService.getScriptCache(), key = 'up_' + d.uid;
  let loc = cache.get(key);
  if (d.idx === 0 || !loc) {
    if (d.idx !== 0) return;   // 첫 조각 없이 들어온 조각은 버림
    const res = UrlFetchApp.fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable', {
      method: 'post', contentType: 'application/json; charset=UTF-8', muteHttpExceptions: true,
      headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken(), 'X-Upload-Content-Type': d.type, 'X-Upload-Content-Length': String(d.size) },
      payload: JSON.stringify({ name: d.name, parents: [folder_().getId()] }),
    });
    const h = res.getHeaders();
    loc = h.Location || h.location;
    if (!loc) throw new Error('이어올리기 시작 실패: ' + res.getResponseCode() + ' ' + res.getContentText().slice(0, 200));
    cache.put(key, loc, 21600);
  }
  const bytes = Utilities.base64Decode(d.b64), end = d.start + bytes.length - 1;
  const res = UrlFetchApp.fetch(loc, {
    method: 'put', contentType: d.type, muteHttpExceptions: true,
    headers: { 'Content-Range': 'bytes ' + d.start + '-' + end + '/' + d.size }, payload: bytes,
  });
  const code = res.getResponseCode();
  if (code === 200 || code === 201) {
    cache.remove(key);
    const id = JSON.parse(res.getContentText()).id;
    const url = DriveApp.getFileById(id).getUrl();
    const sh = ss.getSheetByName('DIY_파일');
    const cell = sh && sh.createTextFinder(d.uid).matchEntireCell(true).findNext();
    if (cell) sh.getRange(cell.getRow(), 7).setValue(url);
    else sheet_(ss, 'DIY_파일', ['시각', '세션', '사업명', '파일명', '형식', '크기(KB)', '드라이브', '변환 마크다운(앞부분)', '분할ID'])
      .appendRow([new Date(), d.sid, '', d.name, d.type, Math.round(d.size / 1024), url, '', d.uid]);
  } else if (code !== 308) {
    throw new Error('조각 ' + d.idx + ' 저장 실패: ' + code);
  }
}

function sheet_(ss, name, header) {
  let sh = ss.getSheetByName(name);
  if (!sh) { sh = ss.insertSheet(name); sh.appendRow(header); sh.setFrozenRows(1); }
  return sh;
}

function folder_() {
  const it = DriveApp.getFoldersByName(FOLDER_NAME);
  return it.hasNext() ? it.next() : DriveApp.createFolder(FOLDER_NAME);
}
