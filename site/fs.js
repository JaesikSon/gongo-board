// 택지 투자검토(F/S) — data/fs/index.json 의 입력값으로 엑셀(수식 연동 월별 현금흐름)을 만든다. 단위: 천원, ㎡, 평=㎡×0.3025
(function (root) {
const PY = 0.3025, NM = 96; // 현금흐름 월 수(0~95개월)
const EXCELJS = 'https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js';

// ── 입력값 정의: [키, 항목, 단위, 비고] — 순서대로 '가정' 시트에 놓인다 ─────────────
// ── 신규 입력값 기본값 (기존 spec 호환) ─────────────────────────────────────
const DEF = { 잔금기간: 2, 공사비확보율: 0.5, 준공전상환비율: 0.7, 준공후상환비율: 1, 중도금회차: 6,
  근생계약금비율: 0.1, 근생중도금비율: 0.4, 근생중도금회차: 4,
  BL중순위비중: 0, BL중순위금리: 0.07, BL중순위취급: 0.015,
  PF선순위비중: 1, PF중순위비중: 0, PF중순위금리: 0.06, PF중순위취급: 0.015, PF후순위금리: 0.08, PF후순위취급: 0.03, PF자문: 0.005,
  택지구분: '공공택지', 주거용도: '아파트', MH임차_월: 30000, 철거비: 0,
  신탁유형: '자금관리대리사무', 개발형신탁률: 0.03, 관리형신탁률: 0.005,
  중도금이자방식: '무이자', 근생중도금이자방식: '후불제',
  표준개발비: 1600, 광역부과율: 0.04, 학교용지율: 0.008, 상하수도_세대: 2000 };
function withDef(a) {
  const o = Object.assign({}, DEF, a);
  if (a.PF선순위금리 == null) o.PF선순위금리 = a.PF금리 != null ? a.PF금리 : 0.046;
  if (a.PF선순위취급 == null) o.PF선순위취급 = a.PF수수료 != null ? a.PF수수료 : 0.009;
  if (a.근생분양기간 == null) o.근생분양기간 = o.분양기간;
  if (a.취득부대율 == null) o.취득부대율 = o.택지구분 === '민간택지' ? 0.01 : 0;
  if (a.선납할인율 == null) o.선납할인율 = 0;
  if (a.주거분양평 == null) o.주거분양평 = '';
  // 토지대금 납부일정 [[개월차, 비율], …] — 없으면 계약률·할부간격·할부회차로 균등 분할
  if (!Array.isArray(a.토지일정) || !a.토지일정.length) {
    o.토지일정 = [[0, o.계약률]]; for (let k = 1; k <= o.할부회차; k++) o.토지일정.push([k * o.할부간격, (1 - o.계약률) / o.할부회차]);
  } else o.토지일정 = a.토지일정.map(([m, r]) => [+m, +r]);
  return o;
}
// ── 계산 엔진 (엑셀 수식과 동일한 로직, 민감도·BEP 산출용) ─────────────────────────
function derive(a) {
  a = withDef(a); const d = {};
  d.공기자동 = a.층수 < 30 ? 34 : 34 + a.층수 - 29;
  d.공기 = a.공사기간입력 ? a.공사기간입력 : d.공기자동;
  d.PFm = a.인허가기간;
  d.준공 = d.PFm + d.공기;
  d.용적면적 = a.대지 * a.용적률;
  d.주거평 = +a.주거분양평 > 0 ? +a.주거분양평 : d.용적면적 * (1 - a.근생비율) * PY;   // 설계 공급면적 합계 우선
  d.상가평 = d.용적면적 * a.근생비율 * PY;
  d.연면적 = a.설계연면적 ? a.설계연면적 : d.용적면적 * a.연면적배수;   // 설계개요 산출값 우선
  d.연면적평 = d.연면적 * PY;
  d.지하면적 = Math.max(0, d.연면적 - d.용적면적);
  d.공사비 = d.연면적평 * a.공사비평당;
  const firstInst = a.토지일정.filter(([m, r]) => m > 0 && r > 0).map(([m]) => m);
  d.BLm = firstInst.length ? Math.min(...firstInst) : d.PFm;   // 첫 중도금 납부월에 BL 실행 (PF 이후면 BL 없음)
  d.BL필요 = d.PFm > d.BLm ? 1 : 0;
  d.선납누계율 = a.토지일정.filter(([m]) => m < d.PFm).reduce((x, [, r]) => x + r, 0);
  d.선납할인율계 = a.토지일정.filter(([m]) => m > d.PFm).reduce((x, [m, r]) => x + r * (m - d.PFm), 0) * a.선납할인율 / 12;   // × 공급가격 = 선납할인액
  d.BL후비중 = 1 - a.BL선순위비중 - a.BL중순위비중;
  d.BL금리 = a.BL선순위금리 * a.BL선순위비중 + a.BL중순위금리 * a.BL중순위비중 + a.BL후순위금리 * d.BL후비중;
  d.BL취급 = a.BL선순위취급 * a.BL선순위비중 + a.BL중순위취급 * a.BL중순위비중 + a.BL후순위취급 * d.BL후비중;
  d.BL수수료율 = d.BL취급 + a.BL자문;
  d.PF후비중 = 1 - a.PF선순위비중 - a.PF중순위비중;
  d.PF금리 = a.PF선순위금리 * a.PF선순위비중 + a.PF중순위금리 * a.PF중순위비중 + a.PF후순위금리 * d.PF후비중;
  d.PF취급 = a.PF선순위취급 * a.PF선순위비중 + a.PF중순위취급 * a.PF중순위비중 + a.PF후순위취급 * d.PF후비중;
  d.청산 = d.준공 + a.잔금기간 + 1;
  const n1 = Math.max(0, Math.round(a.중도금회차)), n2 = Math.max(0, Math.round(a.근생중도금회차));
  d.중도금월 = Array.from({ length: n1 }, (_, i) => d.PFm + Math.round((i + 1) * d.공기 / (n1 + 1)));
  d.근생중도금월 = Array.from({ length: n2 }, (_, i) => d.PFm + Math.round((i + 1) * d.공기 / (n2 + 1)));
  return d;
}
function capPrice(a, d, L) {
  const tj = L * (1 - a.근생비율) * (1 + a.법정이자율 * a.인허가기간 / 12 + a.상한_취득세 + a.재산세율 + a.택지가산률)
    + d.공사비 * (a.말뚝률 + a.흙막이률) + a.지역난방_m2 * d.용적면적;
  const bh = (d.용적면적 * (1 - a.근생비율) + d.지하면적 * a.기본형_지하비) * a.기본형_지상;
  return (tj + bh * (1 + a.건축가산률)) / d.주거평;
}
function run(a, Lover) {
  a = withDef(a);
  const L = Lover == null ? a.공급가격 : Lover, d = derive(a);
  const cap = capPrice(a, d, L), mkt = a.시세 * a.시세반영률;
  const price = a.분양가입력 ? a.분양가입력 : Math.min(cap, mkt);
  const 주거매출 = d.주거평 * price + a.세대수 * a.발코니, 상가매출 = d.상가평 * a.상가시세, 총매출 = 주거매출 + 상가매출;
  const 설계 = d.연면적평 * a.설계_평당, 감리 = d.연면적평 * a.감리_평당, 인입 = d.연면적평 * a.인입_평당;
  const 미술 = d.용적면적 * a.표준건축비 * a.미술률, 난방 = a.지역난방_m2 * d.용적면적;
  const 광고 = 총매출 * a.광고률, 보증 = 총매출 * a.분양보증률, 예비 = 총매출 * a.예비비률;
  const 보존 = (d.공사비 + 설계 + 감리 + 인입) * a.보존등기률;
  const 선납 = L * d.선납누계율, 선납할인 = L * d.선납할인율계, 토지대 = L - 선납할인;
  const landAt = m => a.토지일정.reduce((x, [t, r]) => x + (t === m ? r : 0), 0) * L;
  const out = [], rows = {};
  const R = k => rows[k] || (rows[k] = new Array(NM).fill(0));
  // 분양수입 일정(금융과 무관) — 매출 연동 신탁보수 배분에 사용
  const 잔금율 = 1 - a.계약금비율 - a.중도금비율, 근생잔금율 = 1 - a.근생계약금비율 - a.근생중도금비율;
  const INF = {};
  { let S0 = 0, S20 = 0, cJ = 0, pJ = 0, pJ2 = 0;
    for (let m = 0; m < NM; m++) {
      const s = (m >= d.PFm && m < d.PFm + a.분양기간) ? a.분양률 / a.분양기간 : 0, s2 = (상가매출 > 0 && m >= d.PFm && m < d.PFm + a.근생분양기간) ? 1 / a.근생분양기간 : 0;
      S0 += s; S20 += s2;
      const n1 = d.중도금월.length, n2 = d.근생중도금월.length;
      const due = d.중도금월.filter(t => t === m).length, past = d.중도금월.filter(t => t < m).length;
      const due2 = d.근생중도금월.filter(t => t === m).length, past2 = d.근생중도금월.filter(t => t < m).length;
      const 계약금 = 주거매출 * a.계약금비율 * s, 중도금 = n1 ? 주거매출 * (a.중도금비율 / n1) * (due * S0 + s * past) : 0;
      cJ += (m > d.준공 && m <= d.준공 + a.잔금기간) ? 1 / a.잔금기간 : 0;
      const 잔금 = 주거매출 * 잔금율 * S0 * cJ - pJ; pJ += 잔금;
      const 상가중도 = n2 ? 상가매출 * (a.근생중도금비율 / n2) * (due2 * S20 + s2 * past2) : 0;
      const 상가잔금 = (m >= d.준공 + 1 ? 상가매출 * 근생잔금율 * S20 : 0) - pJ2; pJ2 += 상가잔금;
      const 상가 = 상가매출 * a.근생계약금비율 * s2 + 상가중도 + 상가잔금;
      Object.entries({ 계약금, 중도금, 잔금, 상가, 상가중도, inflow: 계약금 + 중도금 + 잔금 + 상가 }).forEach(([k, v]) => { (INF[k] = INF[k] || new Array(NM).fill(0))[m] = v; });
    } }
  const 수입총 = 주거매출 * a.분양률 + 상가매출;
  const 신탁총 = a.신탁유형 === '개발형토지신탁' ? 총매출 * a.개발형신탁률 : a.신탁유형 === '관리형토지신탁' ? 총매출 * a.관리형신탁률 : a.신탁유형 === '자금관리대리사무' ? a.신탁 : 0;
  const 민간 = a.택지구분 === '민간택지', 아파트 = a.주거용도 !== '오피스텔', 연면적m2 = d.연면적평 / PY;
  const 광역 = 민간 && 아파트 && a.세대수 >= 20 ? 연면적m2 * (1 - a.근생비율) * a.표준개발비 * a.광역부과율 : 0;
  const 학교 = 민간 && 아파트 && a.세대수 >= 100 ? 주거매출 * a.학교용지율 : 0;
  const 상하수도 = 민간 ? a.세대수 * a.상하수도_세대 : 0;
  let S = 0, unpaid = 0, mid = 0, blBal = 0, pfBal = 0, pf1 = 0, pf2 = 0, pf3 = 0, cash = 0, accr = 0;   // pf1·2·3: PF 선·중·후순위 잔액
  // 1차: 비금융 유출(BL 규모 산정용)
  const nonfin = new Array(NM).fill(0);
  for (let m = 0; m < NM; m++) {
    const s = (m >= d.PFm && m < d.PFm + a.분양기간) ? a.분양률 / a.분양기간 : 0;
    const k = m - d.PFm, w = (k >= 0 && k < d.공기) ? (Math.cos(Math.PI * k / d.공기) - Math.cos(Math.PI * (k + 1) / d.공기)) / 2 : 0;
    let land = 0;
    if (m < d.PFm) land = landAt(m);
    else if (m === d.PFm) land = 토지대 - 선납;   // 착공 전 완납 (잔여 할부금 선납 — 선납할인 차감)
    const prevUnpaid = unpaid; unpaid = m >= d.PFm ? 0 : (m === 0 ? L : unpaid) - land;
    const 할부이자 = (m >= 1 && m <= d.PFm) ? prevUnpaid * a.할부이자율 / 12 : 0;
    const v = {
      토지비: land, 토지할부이자: 할부이자,
      취득세등기: m === d.PFm ? 토지대 * (a.취득세등기 + a.취득부대율) : 0,
      철거비: m === Math.max(1, d.PFm - 1) ? a.철거비 : 0,
      부담금민간: m === d.준공 ? 광역 + 학교 + 상하수도 : 0,
      재산세: (m >= 6 && (m - 6) % 12 === 0 && m <= d.준공) ? L * a.재산세율 : 0,
      공사비: d.공사비 * w,
      설계비: 설계 * ((m === 1 ? 0.5 : 0) + (m === d.PFm ? 0.5 : 0)),
      감리비: w > 0 ? 감리 / d.공기 : 0,
      인입미술부담: (m === d.준공 - 1 ? 인입 : 0) + (m === d.준공 ? 미술 + a.기타부담금 : 0),
      용역비: a.용역비 * ((m === 1 ? 0.5 : 0) + (m === d.PFm ? 0.5 : 0)),
      지역난방: m === d.PFm ? 난방 : 0,
      분양관련: (s > 0 ? 광고 / a.분양기간 + a.세대수 * a.분양수수료 * s : 0) + (m === Math.max(d.PFm - 2, 1) ? a.MH : 0)
        + ((m >= d.PFm - 2 && m < d.PFm + a.분양기간) ? a.MH운영 + a.MH임차_월 : 0) + (m === d.PFm ? 보증 : 0),
      보존등기신탁: (m === d.준공 ? 보존 : 0) + (a.신탁유형 === '자금관리대리사무' ? 신탁총 * ((m === d.PFm ? 0.5 : 0) + (m === d.준공 ? 0.5 : 0)) : (수입총 > 0 ? 신탁총 * INF.inflow[m] / 수입총 : 0)),
      입주관리예비비: (m === d.준공 + 1 ? a.세대수 * a.입주관리 : 0) + 예비 * w,
      관리비: m <= d.준공 + a.잔금기간 ? a.관리비_월 : 0,
    };
    let t = 0; for (const key in v) { R(key)[m] = v[key]; t += v[key]; }
    const s2 = (상가매출 > 0 && m >= d.PFm && m < d.PFm + a.근생분양기간) ? 1 / a.근생분양기간 : 0;
    nonfin[m] = t; R('s')[m] = s; R('w')[m] = w; R('s2')[m] = s2;
  }
  const BLend = d.BL필요 ? d.BLm : d.PFm;
  let need = 0; for (let m = 0; m < BLend; m++) need += nonfin[m];
  const EqDefault = L * 0.1 * 1.2, EqIn = a.Equity입력 ? a.Equity입력 : EqDefault, Eq = Math.max(EqIn, need);
  let blBase = 0; for (let m = d.BLm; m < d.PFm; m++) blBase += nonfin[m];
  const BL = d.BL필요 ? Math.ceil(blBase / (1 - d.BL금리 * (d.PFm - d.BLm) / 12 - d.BL수수료율) / 1e5 - 1e-9) * 1e5 : 0;
  const future = new Array(NM + 1).fill(0); for (let m = NM - 1; m >= 0; m--) future[m] = future[m + 1] + nonfin[m];
  // PF 약정금 = (BL 상환 + PF 실행월 사업비 + 공사비×공사비확보율) ÷ (1 − 취급·자문·보증 수수료율)
  const pfFeeRate = d.PF취급 + a.PF자문 + a.PF보증률 * (d.공기 + 3) / 12;
  const PF = Math.ceil(((d.BL필요 ? BL : 0) + nonfin[d.PFm] + d.공사비 * a.공사비확보율) / (1 - pfFeeRate) / 1e5 - 1e-9) * 1e5;
  let S2 = 0, cumJ = 0, paidJ = 0, paidJ2 = 0, mid2 = 0, accr2 = 0;
  let minCash = Infinity, 자금부족 = 0;
  for (let m = 0; m < NM; m++) {
    const s = R('s')[m]; S += s; const s2 = R('s2')[m]; S2 += s2;
    const n1 = d.중도금월.length, n2 = d.근생중도금월.length;
    const due = d.중도금월.filter(t => t === m).length, past = d.중도금월.filter(t => t < m).length;
    const due2 = d.근생중도금월.filter(t => t === m).length, past2 = d.근생중도금월.filter(t => t < m).length;
    const 계약금 = 주거매출 * a.계약금비율 * s;
    const 중도금 = n1 ? 주거매출 * (a.중도금비율 / n1) * (due * S + s * past) : 0;
    cumJ += (m > d.준공 && m <= d.준공 + a.잔금기간) ? 1 / a.잔금기간 : 0;
    const 잔금 = 주거매출 * 잔금율 * S * cumJ - paidJ; paidJ += 잔금;
    const 상가계약 = 상가매출 * a.근생계약금비율 * s2;
    const 상가중도 = INF.상가중도[m];
    const 상가잔금 = (m >= d.준공 + 1 ? 상가매출 * 근생잔금율 * S2 : 0) - paidJ2; paidJ2 += 상가잔금;
    const 상가 = 상가계약 + 상가중도 + 상가잔금;
    const inflow = 계약금 + 중도금 + 잔금 + 상가;
    const eq = m === 0 ? Eq : 0, blIn = (d.BL필요 && m === d.BLm) ? BL : 0, pfIn = m === d.PFm ? PF : 0;
    const blRepay = m === d.PFm ? blBal + blIn : 0;
    const blInt = blBal * d.BL금리 / 12, blFee = (d.BL필요 && m === d.BLm) ? BL * d.BL수수료율 : 0;
    const pfInt = (pf1 * a.PF선순위금리 + pf2 * a.PF중순위금리 + pf3 * a.PF후순위금리) / 12, pfFee = m === d.PFm ? PF * (d.PF취급 + a.PF자문) + PF * a.PF보증률 * (d.공기 + 3) / 12 : 0;
    accr += m <= d.준공 + 1 ? mid * a.후불금리 / 12 : 0; R('후불이자발생')[m] = m <= d.준공 + 1 ? mid * a.후불금리 / 12 : 0;
    accr2 += m <= d.준공 + 1 ? mid2 * a.후불금리 / 12 : 0;
    const 후불 = (m === d.준공 + 1 && a.중도금이자방식 === '무이자' ? accr : 0) + (m === d.준공 + 1 && a.근생중도금이자방식 === '무이자' ? accr2 : 0);
    mid = m > d.준공 + 1 ? 0 : mid + 중도금;
    mid2 = m > d.준공 + 1 ? 0 : mid2 + 상가중도;
    const pre = cash + inflow + eq + blIn + pfIn - nonfin[m] - blRepay - blInt - blFee - pfInt - pfFee - 후불;
    const ratio = m <= d.준공 ? a.준공전상환비율 : a.준공후상환비율;
    // PF 상환: 같은 상환재원 안에서 선순위 → 중순위 → 후순위 순차, 만기(준공+잔금기간)에 잔액 일시상환
    const pfCap = Math.min(ratio * inflow, Math.max(0, pre - a.최소현금)), mat = m >= d.준공 + a.잔금기간;
    const r1 = m > d.PFm ? (mat ? pf1 : Math.min(pf1, pfCap)) : 0;
    const r2 = m > d.PFm ? (mat ? pf2 : Math.min(pf2, Math.max(0, pfCap - r1))) : 0;
    const r3 = m > d.PFm ? (mat ? pf3 : Math.min(pf3, Math.max(0, pfCap - r1 - r2))) : 0;
    const pfRepay = r1 + r2 + r3;
    pf1 += pfIn * a.PF선순위비중 - r1; pf2 += pfIn * a.PF중순위비중 - r2; pf3 += pfIn * d.PF후비중 - r3;
    blBal = blBal + blIn - blRepay; pfBal = pf1 + pf2 + pf3; cash = pre - pfRepay;
    Object.entries({계약금, 중도금, 잔금, 상가, BL이자: blInt, BL수수료: blFee, PF이자: pfInt, PF수수료보증: pfFee, 후불이자: 후불, 기말현금: cash})
      .forEach(([k, v]) => R(k)[m] = v);
    minCash = Math.min(minCash, cash); if (cash < -1) 자금부족 = 1;
  }
  const sum = k => R(k).reduce((x, y) => x + y, 0);
  const 금융비 = sum('BL이자') + sum('BL수수료') + sum('PF이자') + sum('PF수수료보증') + sum('후불이자');
  const 토지비 = sum('토지비') + sum('토지할부이자') + sum('취득세등기'), 공사비 = sum('공사비');   // 토지비 = 토지대 + 할부이자 + 취득세·등기·취득부대
  const 기타비 = nonfin.reduce((x, y) => x + y, 0) - 토지비 - 공사비 + 금융비;
  const 매출 = sum('계약금') + sum('중도금') + sum('잔금') + sum('상가');
  const 이익 = 매출 - 토지비 - 공사비 - 기타비;
  return { cap, mkt, price, 선납할인, 주거매출, 상가매출, 매출, 토지비, 공사비, 기타비, 기타비율: 기타비 / (토지비 + 공사비),
    rows, 이익, 이익률: 이익 / 매출, 상가제외이익: 이익 - sum('상가'), EqDefault, EqNeed: need, Eq, ROE: 이익 / Eq, BL, PF, minCash, 자금부족, d };
}
function solveL(a, target) { // 이익률 target 을 만족하는 최대 토지가 (없으면 null)
  let lo = 0, hi = Math.max(a.공급가격 * 5, run(a, 0).매출);
  if (run(a, lo).이익률 < target) return null;
  if (run(a, hi).이익률 >= target) return hi;
  for (let i = 0; i < 80; i++) { const m = (lo + hi) / 2; if (run(a, m).이익률 >= target) lo = m; else hi = m; }
  return lo;
}

// ── 엑셀 작성 ─────────────────────────────────────────────────────────────
const F = '맑은 고딕', NAVY = 'FF1F3864', LB = 'FFDAE3F3', GR = 'FFF2F2F2', OR = 'FFC55A11', YEL = 'FFFFF2CC', KEY = 'FFFCE4D6', GO = 'FFE2EFDA';
const thin = { style: 'thin', color: { argb: 'FF8C8C8C' } }, BOX = { top: thin, left: thin, bottom: thin, right: thin };
function st(c, o = {}) {
  c.font = { name: F, bold: !!o.b, size: o.sz || 10, color: { argb: o.color || 'FF262626' } };
  c.border = BOX; c.alignment = { horizontal: o.al || 'left', vertical: 'middle', wrapText: o.wrap !== false };
  if (o.fill) c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: o.fill } };
  if (o.fmt) c.numFmt = o.fmt;
}
const colL = n => { let s = ''; n++; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; };
const fmtOf = u => u === '%' ? '0.00%' : u === '날짜' ? 'yyyy.mm' : '#,##0.####';

// ── 당사 F/S 양식(’26.11.09) '사업수지'·'CF(VAT분리)' 시트 — 행 번호·항목·서식을 양식 그대로 따른다 ─────────────
// LAYOUT: data/fs/layout.json (양식에서 뽑은 서식·열너비·행높이·병합). 지침 모델에 없는 항목은 0으로 두고 행은 유지.
const CFN = "'CF(VAT분리)'", PLN = "'사업수지'";
function applyLayout(ws, L, styles, extraCols) {
  const idx = {}; L.cols.forEach((c, i) => idx[c] = i);
  for (const r in L.cells) {
    const row = L.cells[r];
    L.cols.forEach((c, i) => { ws.getCell(`${c}${r}`).style = JSON.parse(JSON.stringify(styles[row[i]])); });
    if (extraCols) extraCols.forEach(([col, from]) => { ws.getCell(`${col}${r}`).style = JSON.parse(JSON.stringify(styles[row[idx[from]]])); });
  }
  L.widths.forEach(([a, b, w]) => { for (let k = a; k <= b; k++) ws.getColumn(k).width = w; });
  if (L.defaultRowHeight) ws.properties.defaultRowHeight = L.defaultRowHeight;
  Object.entries(L.heights).forEach(([r, h]) => { ws.getRow(+r).height = h; });
  L.merges.forEach(m => { try { ws.mergeCells(m); } catch (e) { /* 중복 병합 무시 */ } });
}
function buildPLCF(wb, S, A, LAYOUT) {
  const pl = wb.getWorksheet('사업수지'), cf = wb.getWorksheet('CF(VAT분리)');
  const ST = LAYOUT.styles, MC = j => colL(7 + j), LAST = MC(NM - 1);   // 월 j(0~95) → H~
  const MR = `${CFN}!$H$7:$${LAST}$7`, ROW = r => `${CFN}!$H$${r}:$${LAST}$${r}`;
  // CF 서식: A~I 는 양식 그대로, 월 열 J~ 는 양식 I 열 서식 반복
  const extra = []; for (let j = 2; j < NM; j++) extra.push([MC(j), 'I']);
  applyLayout(cf, LAYOUT.CF, ST, extra);
  const wH = (LAYOUT.CF.widths.find(([a, b]) => a <= 8 && 8 <= b) || [0, 0, 11.625])[2];
  for (let j = 0; j < NM; j++) cf.getColumn(MC(j)).width = wH;   // 월 열 너비 통일
  cf.views = [{ state: 'frozen', xSplit: 7, ySplit: 7, zoomScale: LAYOUT.CF.zoom || 85, showGridLines: LAYOUT.CF.grid !== false }];
  applyLayout(pl, LAYOUT['사업수지'], ST);
  pl.views = [{ zoomScale: LAYOUT['사업수지'].zoom || 85, showGridLines: LAYOUT['사업수지'].grid !== false }];

  const setv = (ws, a, v) => { const c = ws.getCell(a); c.value = (typeof v === 'string' && v.startsWith('=')) ? { formula: v.slice(1) } : v; };
  // ── CF(VAT분리) ──
  const C = (a, v) => setv(cf, a, v);
  C('A1', 'CASH-FLOW (VAT분리)'); C('A2', '(단위: 천원)');
  C('D3', '부가세율'); C('E3', 0); C('F3', '수입 검산'); C('G3', `=IF(ABS(F38-${PLN}!E27)<1,"OK",F38-${PLN}!E27)`);
  C('D4', '근생 건물분 비율'); C('E4', 0); C('F4', '지출 검산'); C('G4', `=IF(ABS(F96-${PLN}!E81)<1,"OK",F96-${PLN}!E81)`);
  C('D5', '공사기간(개월)'); C('E5', '=공기'); C('F5', '사업이익 검산'); C('G5', `=IF(ABS(F100-${PLN}!E82)<1,"OK",F100-${PLN}!E82)`);
  ['VAT', '구분', '대분류', '항목', '사업수지 금액', 'CF 합계', '검산'].forEach((t, i) => C(`${colL(i)}6`, t));
  C('D7', '월차');
  // 행 정의: [행, A, B, C, D, E(사업수지 금액), 월 수식 fn(c, p, j) | 0, opt]
  const rows = [];
  const R = (r, a, b, c, d, e, f, o = {}) => rows.push({ r, a, b, c, d, e, f, o });
  const sumOf = (r1, r2) => (c) => `SUM(${c}${r1}:${c}${r2})`;
  const prev = (c, p, r, j, first) => j === 0 ? first : `${p}${r}`;
  R(8, '', '공정', '', '공정률(월)', null, (c) => `IF(AND(${c}$7-PFm>=0,${c}$7-PFm<공기),(COS(PI()*(${c}$7-PFm)/공기)-COS(PI()*(${c}$7-PFm+1)/공기))/2,0)`, { sum: true });
  R(9, '', '', '', '공정률(누계)', null, (c) => `SUM($H$8:${c}8)`);
  R(10, '', '분양률', '', '공동주택(분양) 월', null, (c) => `IF(AND(${c}$7>=PFm,${c}$7<PFm+분양기간),분양률/분양기간,0)`, { sum: true, g: '="분양기간 "&분양기간&"개월"' });
  R(11, '', '', '', '공동주택(임대·매각) 월', null, () => '0', { sum: true });
  R(12, '', '', '', '근린생활시설 월', null, (c) => `IF(AND(${c}$7>=PFm,${c}$7<PFm+근생분양기간,상가매출>0),1/근생분양기간,0)`, { sum: true, g: '="근생 분양기간 "&근생분양기간&"개월"' });
  R(13, '', '', '', 'APT 잔금 수납률(월)', null, (c) => `IF(AND(${c}$7>준공m,${c}$7<=준공m+잔금기간),1/잔금기간,0)`, { sum: true, g: '="입주(잔금) "&잔금기간&"개월"' });
  C('A14', '수입');
  // 공동주택(분양)
  const aptLab = ['계약금', '1차 중도금', '2차 중도금', '3차 중도금', '4차 중도금', '5차 중도금', '6차 중도금', '잔금'];
  aptLab.forEach((d, i) => {
    const r = 15 + i, e = `=${PLN}!U${127 + i}`;
    let f;
    if (i === 0) f = (c) => `$E15*${c}$10`;
    else if (i <= 6) f = (c) => `$E${r}*IF(${c}$7=INDEX(중도금월,${i}),SUM($H$10:${c}$10),IF(${c}$7>INDEX(중도금월,${i}),${c}$10,0))`;
    else f = (c, p, j) => `$E22*SUM($H$10:${c}$10)*SUM($H$13:${c}$13)` + (j ? `-SUM($H22:${p}22)` : '');
    R(r, '', '', i === 0 ? '공동주택(분양)' : '', d, e, f, { sum: true, chk: true });
  });
  R(23, '', '', '', '소계', '=SUM(E15:E22)', sumOf(15, 22), { sum: true, chk: true });
  ['계약금', '1차 중도금', '2차 중도금', '3차 중도금', '4차 중도금', '잔금'].forEach((d, i) =>
    R(24 + i, '', '', i === 0 ? '공동주택(임대·매각)' : '', d, `=${PLN}!U${138 + i}`, (c) => `$E${24 + i}*${c}$11`, { sum: true, chk: true }));
  R(30, '', '', '', '소계', '=SUM(E24:E29)', sumOf(24, 29), { sum: true, chk: true });
  ['계약금', '1차 중도금', '2차 중도금', '3차 중도금', '4차 중도금', '잔금'].forEach((d, i) => {
    const r = 31 + i; let f;
    if (i === 0) f = (c) => `$E31*${c}$12`;
    else if (i <= 4) f = (c) => `$E${r}*IF(${c}$7=INDEX(근생중도금월,${i}),SUM($H$12:${c}$12),IF(${c}$7>INDEX(근생중도금월,${i}),${c}$12,0))`;
    else f = (c, p, j) => `$E36*SUM($H$12:${c}$12)*(${c}$7>=준공m+1)` + (j ? `-SUM($H36:${p}36)` : '');
    R(r, '', '', i === 0 ? '근린생활시설' : '', d, `=${PLN}!U${147 + i}`, f, { sum: true, chk: true });
  });
  R(37, '', '', '', '소계', '=SUM(E31:E36)', sumOf(31, 36), { sum: true, chk: true });
  R(38, '', '수입 합계(VAT별도)', '', '', '=E23+E30+E37', (c) => `${c}23+${c}30+${c}37`, { sum: true, chk: true });
  R(39, '', '', '', '매출부가세(근생 건물분)', null, (c) => `${c}37*$E$4*$E$3`, { sum: true });
  R(40, '', '수입 합계(VAT포함)', '', '', null, (c) => `${c}38+${c}39`, { sum: true });
  C('B42', '지출');
  // 지출: [CF행, VAT, 대분류, 항목, 사업수지행, 월수식]
  const X = [
    // [CF행, VAT, 대분류, 항목, 사업수지행, 월 배분식(사업수지 금액 $E × 시점 비중), 사업수지 금액식(가정값 기준) — null이면 CF 이자 합계]
    [43, 'N', '토지비', '토지매입비', 28, (c) => `$E43*IF(${c}$7<PFm,SUMIF(토지월,${c}$7,토지율)*공급가격/$E43,IF(${c}$7=PFm,1-선납누계/$E43,0))`, '=공급가격-선납할인액'],
    [44, 'N', '', '취득세·등기', 29, (c) => `$E44*(${c}$7=PFm)`, '=G29*I29'],
    [45, 'Y', '', '취득 부대비용(중개수수료 등)', 30, (c) => `$E45*(${c}$7=PFm)`, '=G30*I30'],
    [46, 'N', '', '토지 할부이자', 31, (c, p, j) => j === 0 ? '0' : `IF(${c}$7<=PFm,${p}158*할부이자율/12,0)`, null],
    [48, 'N', '직접공사비', '건축공사비', 33, (c) => `$E48*${c}$8`, '=G33*I33'],
    [50, 'Y', '간접공사비', '기존건축물철거비', 35, (c) => `$E50*(${c}$7=MAX(1,PFm-1))`, '=철거비'],
    [51, 'Y', '', '설계비', 36, (c) => `$E51*((${c}$7=1)*0.5+(${c}$7=PFm)*0.5)`, '=G36*I36'],
    [52, 'Y', '', '감리비', 37, (c) => `$E52*IF(${c}$8>0,1/공기,0)`, '=G37*I37'],
    [53, 'Y', '', '미술장식품설치비', 38, (c) => `$E53*(${c}$7=준공m)`, '=G38*I38'],
    [54, 'Y', '', '인입공사비', 39, (c) => `$E54*(${c}$7=준공m-1)`, '=G39*I39'],
    [55, 'N', '', '인허가예비비', 40, () => '0', 0],
    [57, 'Y', '판매비', '홍보관 공사비', 42, (c) => `$E57*(${c}$7=MAX(PFm-2,1))`, '=I42'],
    [58, 'Y', '', '홍보관 임차료', 43, (c) => `$E58*IF(AND(${c}$7>=PFm-2,${c}$7<PFm+분양기간),1/(분양기간+2),0)`, '=G43*I43'],
    [59, 'Y', '', '홍보관 운영비', 44, (c) => `$E59*IF(AND(${c}$7>=PFm-2,${c}$7<PFm+분양기간),1/(분양기간+2),0)`, '=G44*I44'],
    [60, 'Y', '', '광고홍보비', 45, (c) => `$E60*IF(${c}$10>0,1/분양기간,0)`, '=G45*I45'],
    [61, 'N', '', '분양보증수수료', 46, (c) => `$E61*(${c}$7=PFm)`, '=G46*I46'],
    [62, 'Y', '', '분양대행수수료(공동주택)', 47, (c) => `IF(분양률>0,$E62*${c}$10/분양률,0)`, '=G47*I47*J47'],
    [63, 'Y', '', '분양대행수수료(근생)', 48, () => '0', 0],
    [64, 'Y', '', '입주관리비', 49, (c) => `$E64*(${c}$7=준공m+1)`, '=G49*I49'],
    [66, 'N', '제세공과금', '보존등기비', 51, (c) => `$E66*(${c}$7=준공m)`, '=G51*I51'],
    [67, 'N', '', '재산세', 52, (c) => `$E67*IF(AND(${c}$7>=6,MOD(${c}$7-6,12)=0,${c}$7<=준공m),1/MAX(1,${PLN}!$J$52),0)`, '=G52*I52*J52'],
    [69, 'N', '부담금', '광역교통시설부담금', 54, (c) => `$E69*(${c}$7=준공m)`, '=IF(AND(택지구분="민간택지",주거용도<>"오피스텔",세대수>=20),G54*I54*J54,0)'],
    [70, 'N', '', '상·하수도 원인자부담금', 55, (c) => `$E70*(${c}$7=준공m)`, '=IF(택지구분="민간택지",G55*I55,0)'],
    [71, 'N', '', '학교용지부담금', 56, (c) => `$E71*(${c}$7=준공m)`, '=IF(AND(택지구분="민간택지",주거용도<>"오피스텔",세대수>=100),G56*I56,0)'],
    [72, 'N', '', '지역난방부담금', 57, (c) => `$E72*(${c}$7=PFm)`, '=G57*I57'],
    [73, 'N', '', '기타부담금(한전·가스 등)', 58, (c) => `$E73*(${c}$7=준공m)`, '=G58'],
    [75, 'Y', '부대비', '펀드 매입보수', 60, () => '0', 0],
    [76, 'N', '', '펀드 운용보수', 61, () => '0', 0],
    [77, 'N', '', '펀드 신탁/판매보수', 62, () => '0', 0],
    [78, 'Y', '', '신탁수수료', 63, (c) => `IF(신탁유형="자금관리대리사무",$E78*((${c}$7=PFm)*0.5+(${c}$7=준공m)*0.5),IF((주거매출*분양률+상가매출)>0,$E78*${c}38/(주거매출*분양률+상가매출),0))`,
      '=IF(신탁유형="개발형토지신탁",총매출*개발형신탁률,IF(신탁유형="관리형토지신탁",총매출*관리형신탁률,IF(신탁유형="자금관리대리사무",신탁,0)))'],
    [79, 'N', '', '민원처리비', 64, () => '0', 0],
    [80, 'Y', '', '각종 용역비', 65, (c) => `$E80*((${c}$7=1)*0.5+(${c}$7=PFm)*0.5)`, '=용역비'],
    [81, 'Y', '', '법률자문수수료', 66, () => '0', 0],
    [82, 'Y', '', 'PM용역비(시행사 관리비)', 67, (c) => `$E82*IF(${c}$7<=준공m+잔금기간,1/(준공m+잔금기간+1),0)`, '=G67*I67'],
    [83, 'N', '', '예비비', 68, (c) => `$E83*${c}$8`, '=G68*I68'],
    [85, 'N', '금융비', 'BL 대출이자', 70, (c) => `${c}111`, null],
    [86, 'N', '', 'BL 취급수수료', 71, (c) => `$E86*(${c}$7=BLm)`, '=G71*I71'],
    [87, 'N', '', 'BL 금융자문수수료', 72, (c) => `$E87*(${c}$7=BLm)`, '=G72*I72'],
    [88, 'N', '', 'PF 대출이자', 73, (c) => `SUM(${c}115,${c}119,${c}121,${c}125,${c}129)`, null],
    [89, 'N', '', 'PF 취급수수료', 74, (c) => `$E89*(${c}$7=PFm)`, '=G74*I74'],
    [90, 'N', '', 'PF 금융자문수수료', 75, (c) => `$E90*(${c}$7=PFm)`, '=G75*I75'],
    [91, 'N', '', 'PF보증수수료', 76, (c) => `$E91*(${c}$7=PFm)`, '=G76*I76*J76'],
    [92, 'N', '', '(토지 할부이자 → 토지비)', 77, () => '0', 0],
    [93, '', '', '중도금 이자(APT, 무이자 시 시행사 부담)', 78, (c) => `IF(AND(중도금이자방식="무이자",${c}$7=준공m+1),SUM($H$164:${c}164),0)`, null],
    [94, 'N', '', '중도금 이자(근생, 무이자 시 시행사 부담)', 79, (c) => `IF(AND(근생중도금이자방식="무이자",${c}$7=준공m+1),SUM($H$166:${c}166),0)`, null],
  ];
  X.forEach(([r, v, b, d, pr, f]) => R(r, v, '', b, d, `=${PLN}!E${pr}`, f, { sum: true, chk: true }));
  [[47, 43, 46, 32], [49, 48, 48, 34], [56, 50, 55, 41], [65, 57, 64, 50], [68, 66, 67, 53], [74, 69, 73, 59], [84, 75, 83, 69], [95, 85, 94, 80]]
    .forEach(([r, a, b, pr]) => R(r, '', '', '', '소계', `=SUM(E${a}:E${b})`, sumOf(a, b), { sum: true, chk: true }));
  const subs = [47, 49, 56, 65, 68, 74, 84, 95];
  R(96, '지출 합계(VAT별도)', '', '', '', '=' + subs.map(x => 'E' + x).join('+'), (c) => subs.map(x => c + x).join('+'), { sum: true, chk: true });
  R(97, '', '', '', '매입부가세(과세 항목)', null, (c) => `SUMIF($A$43:$A$95,"Y",${c}43:${c}95)*$E$3`, { sum: true });
  R(98, '지출 합계(VAT포함)', '', '', '', null, (c) => `${c}96+${c}97`, { sum: true });
  R(100, '사업이익(VAT별도)', '', '', '', '=E38-E96', (c) => `${c}38-${c}96`, { sum: true, chk: true });
  R(101, '', '', '', '부가세 순액(매출-매입)', null, (c) => `${c}39-${c}97`, { sum: true });
  R(102, '', '', '', '부가세 신고·납부월', null, (c) => `EOMONTH(${c}$6,MOD(3-MONTH(${c}$6),3)+1)`, { date: true });
  R(103, '', '', '', '부가세 납부(환급)', null, (c) => `SUMIFS($H$101:$${LAST}$101,$H$102:$${LAST}$102,${c}$6)`, { sum: true });
  C('B104', '자금조달');
  R(105, '', '', 'Equity', '투입', `=${PLN}!U87`, (c) => `IF(${c}$7=0,적용Equity,0)`, { sum: true, chk: true });
  R(106, '', '', '', '회수', `=${PLN}!U88`, (c) => `IF(${c}$7=청산m,적용Equity,0)`, { sum: true, chk: true });
  R(107, '', '', '', '잔액', null, (c, p, j) => `${prev(c, p, 107, j, '0')}+${c}105-${c}106`);
  R(108, '', '', '브릿지론(BL)', '인출', `=${PLN}!U90`, (c) => `IF(AND(BL필요=1,${c}$7=BLm),BL금액,0)`, { sum: true, chk: true });
  R(109, '', '', '', '상환', `=${PLN}!U91`, (c, p, j) => j === 0 ? '0' : `IF(${c}$7=PFm,${p}110+${c}108,0)`, { sum: true, chk: true });
  R(110, '', '', '', '대출잔액', null, (c, p, j) => `${prev(c, p, 110, j, '0')}+${c}108-${c}109`);
  R(111, '', '', '', '대출이자', `=${PLN}!U93`, (c, p, j) => j === 0 ? '0' : `${p}110*BL금리/12`, { sum: true, chk: true });
  R(112, '', '', 'PF 선순위', '인출', `=${PLN}!U94`, (c) => `IF(${c}$7=PFm,PF금액*PF선순위비중,0)`, { sum: true, chk: true });
  R(113, '', '', '', '상환 (중도상환 가능 시, 1순위)', `=${PLN}!U95`, (c, p, j) => j === 0 ? '0'
    : `IF(${c}$7>PFm,IF(${c}$7>=준공m+잔금기간,${p}114,MIN(${p}114,IF(${c}$7<=준공m,준공전상환비율,준공후상환비율)*${c}38,MAX(0,${c}159-최소현금))),0)`, { sum: true, chk: true });
  R(114, '', '', '', '대출잔액', null, (c, p, j) => `${prev(c, p, 114, j, '0')}+${c}112-${c}113`);
  R(115, '', '', '', '대출이자', `=${PLN}!U97`, (c, p, j) => j === 0 ? '0' : `${p}114*PF선순위금리/12`, { sum: true, chk: true });
  R(116, '', '', 'PF 선순위 한도차감', '한도 인출 (3개월 주기)', `=${PLN}!U98`, () => '0', { sum: true, chk: true });
  R(117, '', '', '최소유지현금', '상환 (중도상환 가능 시)', `=${PLN}!U99`, () => '0', { sum: true, chk: true });
  R(118, '', '', null, '대출잔액', null, () => '0'); C('C118', '=최소현금');
  R(119, '', '', '인출·상환 단위', '대출이자', null, () => '0', { sum: true });
  R(120, '', '', null, '한도', null, () => '0'); C('C120', 100000);
  R(121, '', '', '', '미인출수수료', `=${PLN}!U101`, () => '0', { sum: true, chk: true });
  // PF 중·후순위: 약정금 = PF금액 × 비중, 트랜치별 금리, 선순위(113행) 상환 후 남는 상환재원으로 순차 상환
  const pfCap = (c) => `MIN(IF(${c}$7<=준공m,준공전상환비율,준공후상환비율)*${c}38,MAX(0,${c}159-최소현금))`;
  [[122, 'PF 중순위', 103, 'PF중순위', '상환 (선순위 상환 후, 2순위)', (c) => `${c}113`],
   [126, 'PF 후순위', 107, 'PF후순위', '상환 (중순위 상환 후, 3순위)', (c) => `${c}113-${c}123`]].forEach(([r, n, u, k, lab, paid]) => {
    R(r, '', '', n, '인출', `=${PLN}!U${u}`, (c) => `IF(${c}$7=PFm,PF금액*${k}비중,0)`, { sum: true, chk: true });
    R(r + 1, '', '', '', lab, `=${PLN}!U${u + 1}`, (c, p, j) => j === 0 ? '0'
      : `IF(${c}$7>PFm,IF(${c}$7>=준공m+잔금기간,${p}${r + 2},MIN(${p}${r + 2},MAX(0,${pfCap(c)}-${paid(c)}))),0)`, { sum: true, chk: true });
    R(r + 2, '', '', '', '대출잔액', null, (c, p, j) => `${prev(c, p, r + 2, j, '0')}+${c}${r}-${c}${r + 1}`);
    R(r + 3, '', '', '', '대출이자', `=${PLN}!U${u + 3}`, (c, p, j) => j === 0 ? '0' : `${p}${r + 2}*${k}금리/12`, { sum: true, chk: true });
  });
  R(130, '', '조달 합계', '', '', null, (c) => `${c}105+${c}108+${c}112+${c}116+${c}122+${c}126`, { sum: true });
  R(131, '', '상환 합계', '', '', null, (c) => `${c}106+${c}109+${c}113+${c}117+${c}123+${c}127`, { sum: true });
  R(133, '수지차(VAT포함)', '', '', '', null, (c) => `SUM(${c}40,${c}130)-SUM(${c}131,${c}98,${c}103)`, { sum: true });
  R(134, '수지차 누계', '', '', '', null, (c, p, j) => j === 0 ? `${c}133` : `${p}134+${c}133`);
  C('F134', `=${LAST}134`);
  C('D135', '한도대 인출 개시 월차 (3개월 주기)'); C('E135', '-'); C('F135', '한도대 인출 주기(개월)'); C('G135', '-');
  R(136, '', '', '', '대출상환 배분비율 (계좌운영: 준공전/준공후)', null, (c) => `IF(${c}$7>PFm,IF(${c}$7<=준공m,준공전상환비율,준공후상환비율),0)`);
  C('B137', '계좌 운영');
  R(138, '', '', '상환계좌', '기초현금', null, (c, p, j) => j === 0 ? '0' : `${p}145`);
  R(139, '', '', '', '(+) 분양수입금 배분 (수입 × 대출상환 배분비율)', null, (c) => `${c}38*${c}136`, { sum: true });
  R(140, '', '', '', '(+) 운영계좌→상환계좌 이체 (BL 상환재원: PF 인출금)', null, (c) => `${c}109`, { sum: true });
  R(141, '', '', '', '(+) 운영계좌 잉여현금 이체 (중도상환 가능 시)', null, () => '0', { sum: true });
  R(142, '', '', '', '(−) 대출상환·한도차감 (BL·PF)', null, (c) => `SUM(${c}109,${c}113,${c}117,${c}123,${c}127)`, { sum: true });
  R(143, '', '', '', '(−) 상환계좌→운영계좌 이체 (미상환 배분액 = 배분액 − 선·중·후순위 상환, 음수=만기상환 보전)', null, (c) => `${c}139-${c}113-${c}123-${c}127`, { sum: true });
  R(144, '', '', '', '(−) 잔여금 운영계좌 이체 (대출 전액상환 후)', null, () => '0', { sum: true });
  R(145, '', '', '', '기말현금', null, (c) => `${c}138+${c}139+${c}140+${c}141-${c}142-${c}143-${c}144`);
  R(146, '', '', '운영계좌', '기초현금', null, (c, p, j) => j === 0 ? '0' : `${p}155`);
  R(147, '', '', '', '(+) 분양수입금 배분 (VAT포함, 운영계좌 몫)', null, (c) => `${c}38-${c}139+${c}39`, { sum: true });
  R(148, '', '', '', '(+) 자금조달 (Equity·대출 인출)', null, (c) => `${c}130`, { sum: true });
  R(149, '', '', '', '(+) 상환계좌로부터 이체', null, (c) => `${c}143+${c}144`, { sum: true });
  R(150, '', '', '', '(−) 사업비·부가세 납부', null, (c) => `${c}98+${c}103`, { sum: true });
  R(151, '', '', '', '(−) 상환계좌로 이체', null, (c) => `${c}140`, { sum: true });
  R(152, '', '', '', '(−) 상환계좌로 잉여현금 이체 (중도상환 가능 시)', null, (c) => `${c}141`, { sum: true });
  R(153, '', '', '', '(−) Equity 원금 회수', null, (c) => `${c}106`, { sum: true });
  R(154, '', '', '', '(−) Equity 배당 (사업이익)', null, (c) => `${c}170`, { sum: true });
  R(155, '', '', '', '기말현금', null, (c) => `${c}146+${c}147+${c}148+${c}149-${c}150-${c}151-${c}152-${c}153-${c}154`,
    { g: `=IF(MIN(H155:${LAST}155)<-0.5,"부족 "&TEXT(-MIN(H155:${LAST}155),"#,##0"),"부족 없음")` });
  R(156, '', '기말현금 합계', '', '', null, (c) => `${c}145+${c}155`);
  R(158, '', '잉여현금 상환 검토', '', '토지 미납잔액(당월 납부 후)', null, (c, p, j) => j === 0 ? `공급가격-${c}43` : `IF(${c}$7>=PFm,0,${p}158-${c}43)`);
  R(159, '', '', '', '상환 전 현금(PF 상환 판단)', null, (c, p, j) => `${j === 0 ? '0' : p + '155'}+${c}40+${c}130-${c}98-${c}103-${c}109`);
  R(160, '', '', '', '(참고) 향후 필요자금(다음 달 이후 사업비, 금융비 제외)', null,
    (c) => `SUMPRODUCT(($H$7:$${LAST}$7>${c}$7)*(` + [47, 49, 56, 65, 68, 74, 84, 92].map(k => `$H$${k}:$${LAST}$${k}`).join('+') + '))');
  C('B162', '중도금 대출');
  R(163, '', '', '공동주택(분양)', '중도금 대출금액(누계)', null, (c, p, j) => j === 0 ? `SUM(${c}16:${c}21)` : `IF(${c}$7>준공m+1,0,${p}163+SUM(${c}16:${c}21))`);
  R(164, '', '', '', '중도금 대출이자(후불, 발생)', null, (c, p, j) => j === 0 ? '0' : `IF(${c}$7<=준공m+1,${p}163*후불금리/12,0)`, { sum: true });
  R(165, '', '', '근린생활시설', '중도금 대출금액(누계)', null, (c, p, j) => j === 0 ? `SUM(${c}32:${c}35)` : `IF(${c}$7>준공m+1,0,${p}165+SUM(${c}32:${c}35))`);
  R(166, '', '', '', '중도금 대출이자(발생)', null, (c, p, j) => j === 0 ? '0' : `IF(${c}$7<=준공m+1,${p}165*후불금리/12,0)`, { sum: true });
  C('A168', 'Equity 수익률 (단독참여)');
  R(169, '', '', '', '출자 / 원금회수', null, (c) => `-${c}105+${c}106`);
  R(170, '', '', '', '사업이익 배당', null, (c) => `IF(${c}$7=청산m,${PLN}!$E$82,0)`,
    { sum: true, g: `=IF(ABS(F170-${PLN}!$E$82)<1,"OK",F170-${PLN}!$E$82)` });
  R(171, '', '', '', 'PM용역비 수취', null, () => '0', { sum: true });
  R(172, '', '', '', '순현금흐름 (원금+배당)', null, (c) => `${c}169+${c}170+${c}171`, { sum: true, g: '← Equity IRR' });
  C('E172', `=IFERROR(XIRR(H172:${LAST}172,H6:${LAST}6),0)`);
  // 월 머리글
  for (let j = 0; j < NM; j++) {
    const c = MC(j); cf.getCell(`${c}7`).value = j;
    cf.getCell(`${c}6`).value = { formula: `EOMONTH(계약일,${c}$7)` };
    cf.getCell(`${c}5`).value = { formula: `IF(${c}$7=0,"토지계약",IF(AND(BL필요=1,${c}$7=BLm),"BL",IF(${c}$7=PFm,"착공·분양·PF",IF(${c}$7=준공m,"준공",IF(${c}$7=청산m,"청산","")))))` };
  }
  rows.forEach(({ r, a, b, c, d, e, f, o }) => {
    if (a) C(`A${r}`, a); if (b) C(`B${r}`, b); if (c) C(`C${r}`, c); if (d) C(`D${r}`, d);
    if (e) C(`E${r}`, e);
    if (o.sum) C(`F${r}`, `=SUM(H${r}:${LAST}${r})`);
    if (o.chk) C(`G${r}`, `=IF(ABS(E${r}-F${r})<1,"OK",E${r}-F${r})`);
    if (o.g) C(`G${r}`, o.g);
    if (f) for (let j = 0; j < NM; j++) {
      const cc = MC(j), pp = j ? MC(j - 1) : null;
      cf.getCell(`${cc}${r}`).value = { formula: f(cc, pp, j) };
      if (o.date) cf.getCell(`${cc}${r}`).numFmt = 'yyyy.mm';
    }
  });

  // ── 사업수지 ──
  const P = (a, v) => setv(pl, a, v);
  const Dg = S.design || null, PYc = 0.3025;
  P('A2', S.title); P('A3', '1. 사업개요'); P('K3', '작성일자'); P('L3', new Date((S.dateISO || new Date().toISOString().slice(0, 10)) + 'T00:00:00Z'));
  pl.getCell('L3').numFmt = 'yyyy-mm-dd';
  P('A4', '사업명'); P('B4', S.title); P('H4', '건축규모');
  P('I4', Dg ? `지하${Dg.지하층}층` : '-'); P('J4', Dg ? `지상${Dg.최고층}층` : '=\"지상\"&층수&\"층\"');
  P('K4', '토지잔금기한'); P('L4', '=PFm');
  P('A5', '대지위치'); P('B5', (S.site && S.site.addr) || '-'); P('H5', '건축면적'); P('I5', Dg ? Math.round(Dg.건축면적) : '-'); P('J5', Dg ? '=I5*0.3025' : '-');
  P('K5', '철거기간'); P('L5', 0);
  P('A6', '지역지구'); P('B6', (S.site && S.site.zone) || '-'); P('H6', '전체 연면적'); P('I6', '=연면적평/0.3025'); P('J6', '=I6*0.3025');
  P('K6', '공사기간'); P('L6', '=공기');
  P('A7', '토지면적'); P('B7', '구역면적'); P('C7', '=대지'); P('D7', '=C7*0.3025'); P('E7', '무상귀속국공유지'); P('F7', 0); P('G7', '=F7*0.3025');
  P('H7', '지상연면적'); P('I7', Dg ? Math.round(Dg.지상) : '=용적면적'); P('J7', '=I7*0.3025'); P('K7', '입주기간'); P('L7', '=잔금기간');
  P('B8', '기부채납(도로)'); P('C8', 0); P('D8', '=C8*0.3025'); P('E8', '대지면적'); P('F8', '=C7-C8-F7'); P('G8', '=F8*0.3025');
  P('H8', '지하연면적'); P('I8', '=I6-I7'); P('J8', '=I8*0.3025'); P('K8', '브릿지론기간'); P('L8', '=IF(BL필요=1,PFm-BLm,0)');
  P('A9', '용도/규모'); P('B9', '공동주택(분양)'); P('C9', '=세대수&"세대"'); P('D9', '=주거평/0.3025'); P('E9', '=D9*0.3025'); P('F9', '=E9/$E$13');
  P('B10', '공동주택(임대·매각)'); P('C10', '-'); P('D10', 0); P('E10', '=D10*0.3025'); P('F10', '=E10/$E$13');
  P('B11', '근린생활시설'); P('C11', '-'); P('D11', '=상가평/0.3025'); P('E11', '=D11*0.3025'); P('F11', '=E11/$E$13');
  P('B12', '부대복리시설 등'); P('C12', '-'); P('D12', 0); P('E12', '=D12*0.3025'); P('F12', '=E12/$E$13');
  P('B13', '합계'); P('D13', '=SUM(D9:D12)'); P('E13', '=D13*0.3025'); P('F13', '=E13/$E$13');
  P('H9', '건폐율'); P('I9', Dg && Dg.건폐율 != null ? Dg.건폐율 / 100 : '-'); P('H10', '용적률'); P('I10', '=용적률');
  P('H11', '건축물높이'); P('I11', Dg ? `${Math.round(Dg.최고층 * 2.9)}m 내외` : '-'); P('H12', '세대수'); P('I12', '=세대수&"세대"');
  P('H13', '주차대수'); P('I13', Dg ? `${Dg.주차}대` : '-');
  P('K9', 'PF기간'); P('L9', '=O15'); P('K10', '총사업비'); P('L10', '=E81'); P('K11', 'Equity'); P('L11', '=적용Equity'); P('K12', 'Equity 비율'); P('L12', '=L11/L10');
  P('K13', '비고'); P('L13', Dg ? '설계개요 검토기 산출' : '지침(연면적 150%)');
  P('A14', '2. 사업수지'); P('L14', '(단위: 천원, VAT별도)');
  P('A15', '구분'); P('E15', '금액'); P('F15', '비율'); P('G15', '산출내역'); P('K15', '비고');
  // 수입 — 공동주택(분양): 설계개요 세대 타입(최대 3) + 발코니 확장
  P('A16', '수입'); P('B16', '공동주택\n(분양)');
  const types = (Dg && Dg.타입 && Dg.타입.length) ? Dg.타입.slice(0, 3) : [{ name: '전체', count: null, w: 1 }];
  let wsum = 0;
  const aOf = t => (t.sup || t.ex || 1) * (t.count || 0), aTot = types.reduce((x, t) => x + aOf(t), 0) || 1;
  const W = types.map((t, i) => { const tw = t.w != null ? t.w : Math.round(aOf(t) / aTot * 1e6) / 1e6; const w = i === types.length - 1 ? 1 - wsum : tw; wsum += w; return w; });   // 타입 면적 비중 (공급면적 우선)
  const avgP = types.some(t => t.price) ? types.reduce((x, t, i) => x + W[i] * (t.price || 0), 0) : 0;   // 타입별 평당가 → 평균 대비 배수
  const PF = types.map(t => avgP && t.price ? Math.round(t.price / avgP * 1e6) / 1e6 : 1);
  if (avgP && types.length > 1 && W[types.length - 1] > 0) PF[types.length - 1] = (1 - PF.slice(0, -1).reduce((x, f, i) => x + W[i] * f, 0)) / W[types.length - 1];   // Σ 비중×배수 = 1 (매출 합계 보존)
  types.forEach((t, i) => {
    const r = 16 + i, w = W[i], pf = PF[i];
    P(`C${r}`, t.ex ? `${t.name}(${t.ex}㎡)` : t.name); P(`D${r}`, t.count != null ? t.count : '=세대수');
    P(`G${r}`, `=주거평*${w}/D${r}`); P(`I${r}`, pf === 1 ? '=적용분양가/10' : `=적용분양가/10*${pf}`); P(`E${r}`, `=G${r}*I${r}*D${r}*10`); P(`J${r}`, `=G${r}*I${r}*10`); P(`F${r}`, `=E${r}/$E$27`);
    P(`K${r}`, '발코니 확장비 별도');
    pl.getCell(`G${r}`).numFmt = '"공급"\\ #,##0.0"평"';
  });
  for (let r = 16 + types.length; r <= 18; r++) { P(`C${r}`, '-'); P(`E${r}`, 0); P(`F${r}`, `=E${r}/$E$27`); }
  P('C19', '발코니 확장'); P('D19', '=세대수'); P('G19', '=D19'); P('I19', '=발코니'); P('E19', '=D19*I19'); P('F19', '=E19/$E$27'); P('K19', '세대당 확장비(천원)');
  pl.getCell('G19').numFmt = '#,##0"세대"'; pl.getCell('I19').numFmt = '#,##0"천원"';
  P('C20', '-'); P('E20', 0); P('F20', '=E20/$E$27');
  P('C21', '소계'); P('D21', '=SUM(D16:D18)'); P('E21', '=SUM(E16:E20)'); P('F21', '=E21/$E$27'); P('G21', '=SUMPRODUCT(G16:G18,D16:D18)');
  P('B22', '공동주택\n(임대·매각)'); P('C22', '-'); P('E22', 0); P('F22', '=E22/$E$27'); P('C23', '-'); P('E23', 0); P('F23', '=E23/$E$27');
  P('C24', '소계'); P('E24', '=SUM(E22:E23)'); P('F24', '=E24/$E$27');
  P('B25', '근린생활시설'); P('C25', '근생'); P('G25', '=상가평'); P('I25', '=상가시세/10'); P('E25', '=G25*I25*10'); P('F25', '=E25/$E$27');
  pl.getCell('G25').numFmt = '#,##0.0"평"';
  P('C26', '소계'); P('E26', '=E25'); P('F26', '=E26/$E$27');
  P('B27', '수입 합계'); P('E27', '=SUM(E21,E24,E26)'); P('F27', '=E27/$E$27');
  // 지출 — 금액은 가정값으로 산출(G×I×J), CF는 이 금액을 월별 배분. 대출이자·할부이자·후불이자만 CF 합계
  P('A28', '지출');
  const cfOf = {}; X.forEach(([r, v, b, d, pr]) => { cfOf[pr] = r; });
  const grp = { 28: '토지비', 33: '직접공사비', 35: '간접공사비', 42: '판매비', 51: '제세공과금', 54: '부담금', 60: '부대비', 70: '금융비' };
  X.forEach(([r, v, b, d, pr, f, plE]) => {   // 금액 = 가정값 기준 산출(G×I×J), 이자성 항목만 CF 합계
    P(`C${pr}`, d); P(`E${pr}`, plE === null ? `=${CFN}!F${r}` : plE); P(`F${pr}`, `=E${pr}/$E$81`);
  });
  Object.entries(grp).forEach(([r, n]) => P(`B${r}`, n));
  [[32, 28, 31], [34, 33, 33], [41, 35, 40], [50, 42, 49], [53, 51, 52], [59, 54, 58], [69, 60, 68], [80, 70, 79]].forEach(([r, a, b]) => {
    P(`C${r}`, '소계'); P(`E${r}`, `=SUM(E${a}:E${b})`); P(`F${r}`, `=E${r}/$E$81`);
  });
  const G = (r, g, i, k, j) => { if (g != null) P(`G${r}`, g); if (i != null) P(`I${r}`, i); if (j != null) P(`J${r}`, j); if (k) P(`K${r}`, k); };
  G(28, '=G8', '=E28/G28', '공급가격 − 선납할인 (착공 전 완납)');
  G(29, '=E28', '=취득세등기', '취득세·농특세·교육세·등기'); G(30, '=E28', '=취득부대율', '중개수수료 등 (토지비의 1%, 민간택지)'); G(31, '=공급가격', '=할부이자율', '토지 할부이자 (계약 조건)');
  G(33, '=연면적평', '=공사비평당', Dg ? '연면적 = 설계개요 산출(지상+지하)' : '연면적 = 대지×상한용적률×150%');
  G(36, '=연면적평', '=설계_평당'); G(37, '=연면적평', '=감리_평당'); G(38, '=용적면적', '=표준건축비*미술률', '용적면적×표준건축비×0.1%'); G(39, '=연면적평', '=인입_평당');
  G(42, null, '=MH', '모델하우스'); G(44, '=분양기간+2', '=MH운영', '분양 2개월 전 ~ 분양 종료');
  G(45, '=E27', '=광고률'); G(46, '=E27', '=분양보증률'); G(47, '=세대수', '=분양수수료', '세대당(천원) × 분양률', '=분양률'); G(49, '=세대수', '=입주관리', '세대당(천원)');
  G(51, '=공사비총액+연면적평*(설계_평당+감리_평당+인입_평당)', '=보존등기률'); G(52, '=공급가격', '=재산세율', '연 1회 × 납부 횟수(계약 6개월차~준공)', '=INT((준공m-6)/12)+1');
  G(54, '=연면적평/0.3025*(1-근생비율)', '=표준개발비', '=IF(택지구분="민간택지","주택 연면적×표준개발비×부과율","공공택지: 조성원가 포함 — 0")', '=광역부과율');
  G(55, '=세대수', '=상하수도_세대', '=IF(택지구분="민간택지","세대당 원인자부담금(조례 확인)","공공택지: 조성원가 포함 — 0")');
  G(56, '=주거매출', '=학교용지율', '=IF(택지구분="민간택지","공동주택 분양가×0.8% (100세대 이상)","공공택지: 조성원가 포함 — 0")');
  G(35, '=철거비', null, '토지 컨디션별 별도 산정 (기본 0)'); G(43, '=분양기간+2', '=MH임차_월', '월 임차료 × (분양 2개월 전 ~ 분양 종료)');
  G(57, '=용적면적', '=지역난방_m2', '㎡당'); G(58, '=기타부담금', null, '당사 표준 단가');
  G(60, null, null, '해당 시 입력'); G(61, null, null, '해당 시 입력'); G(62, null, null, '해당 시 입력');
  G(63, '=신탁유형', '=IF(신탁유형="개발형토지신탁",개발형신탁률,IF(신탁유형="관리형토지신탁",관리형신탁률,0))', '=IF(신탁유형="자금관리대리사무","정액","총매출 × 보수율")'); G(65, '일식', null, '각종 용역(감정평가 등 포함)'); G(67, '=관리비_월', '=준공m+잔금기간+1', '월 관리비 × 개월');
  G(68, '=E27', '=예비비률', '매출 대비');
  G(70, '=BL금액', '=BL금리', 'BL All-in :'); P('L70', '=BL금리+BL수수료율/MAX(1,(PFm-BLm))*12');
  G(71, '=BL금액', '=BL취급율'); G(72, '=BL금액', '=BL자문');
  G(73, '=PF금액', '=PF금리', 'PF All-in :'); P('L73', '=T22'); G(74, '=PF금액', '=PF수수료'); G(75, '=PF금액', '=PF자문'); G(76, '=PF금액', '=PF보증률', null, '=(공기+3)/12');
  G(77, null, null, '토지비(할부이자)로 이동'); G(78, `=MAX(${CFN}!H163:${LAST}163)`, '=후불금리', '=IF(중도금이자방식="무이자","무이자: 시행사 부담","후불제: 수분양자 부담 — 0")');
  G(79, `=MAX(${CFN}!H165:${LAST}165)`, '=후불금리', '=IF(근생중도금이자방식="무이자","무이자: 시행사 부담","후불제: 수분양자 부담 — 0")');
  P('B81', '지출 합계'); P('E81', '=SUM(E32,E34,E41,E50,E53,E59,E69,E80)'); P('F81', '=E81/$E$81');
  P('A82', '사업이익'); P('E82', '=E27-E81'); P('F82', '=E82/E27');
  P('A85', '<Equity>'); P('E85', '=적용Equity'); P('F85', '=E85/E27');
  // 우측 — 시세 비교
  P('N2', '□ 인근 신축 시세 비교 (참고)'); P('V2', '(평당가: 만원/평, 공급면적 기준)');
  ['단지명', '구분', '시점', '전용(㎡)', '공급(㎡)', '공급(평)', '가격(만원)', '평당가', '본 사업 대비'].forEach((t, i) => P(`${colL(13 + i)}3`, t));
  const mk = (S.market && S.market.length) ? S.market.slice(0, 4) : (A.시세 ? [{ name: '인근 신축 시세(가정)', kind: '공급평당', when: '-', price: null, ppy: A.시세 / 10 }] : []);
  mk.forEach((m, i) => {
    const r = 4 + i; P(`N${r}`, m.name); P(`O${r}`, m.kind || ''); P(`P${r}`, m.when || '');
    if (m.ex) P(`Q${r}`, m.ex); if (m.sup) { P(`R${r}`, m.sup); P(`S${r}`, `=R${r}*0.3025`); }
    if (m.price) { P(`T${r}`, m.price); P(`U${r}`, `=T${r}/S${r}`); } else P(`U${r}`, m.ppy);
    P(`V${r}`, `=U${r}/$U$8-1`);
  });
  P('N8', '본 사업 (평균)'); P('O8', '사업수지 가정'); P('P8', '-'); P('U8', '=적용분양가/10'); P('V8', '=U8/$U$8-1');
  P('N9', `주) ${(S.notes && S.notes.시세) || '시세는 공고·언론 등 참고 자료 기준(검증 필요)'}`);
  // PF 전제·금융조건
  P('N12', '□ PF 주요 전제사항');
  P('N13', '실제 공사기간'); P('O13', '=공기'); P('P13', '착공일로부터'); P('Q13', '준공전상환비율'); P('R13', '=준공전상환비율');
  P('N14', '책임준공기간'); P('O14', '=공기+3'); P('P14', '착공일로부터'); P('Q14', '공사후 3개월');
  P('N15', '대출기간'); P('O15', '=준공m+잔금기간-PFm'); P('P15', '인출일로부터'); P('Q15', '="준공후 "&잔금기간&"개월"');
  P('Q14', '공사비 확보율'); P('R14', '=공사비확보율');
  P('N17', '□ PF 주요 금융조건'); P('U17', '(단위: 천원)');
  ['구분', '대출금액', 'LTV', 'Exit 분양률', '금리', '취급수수료', 'All-in', 'LTC'].forEach((t, i) => P(`${colL(13 + i)}18`, t));
  [['선순위', 'PF선순위'], ['중순위', 'PF중순위'], ['후순위', 'PF후순위']].forEach(([t, k], i) => {
    const r = 19 + i; P(`N${r}`, t); P(`O${r}`, `=PF금액*${k}비중`); P(`P${r}`, `=O${r}/$E$27`); P(`Q${r}`, `=O${r}/$E$21`);
    P(`R${r}`, `=${k}금리`); P(`S${r}`, `=${k}취급`); P(`T${r}`, `=IF(O${r}=0,0,R${r}+S${r}/$O$15*12)`); P(`U${r}`, `=O${r}/$E$81`);
  });
  P('N22', '합계'); P('O22', '=SUM(O19:O21)'); P('P22', '=O22/$E$27'); P('R22', '=PF금리'); P('S22', '=PF수수료'); P('T22', '=R22+S22/$O$15*12'); P('U22', '=O22/$E$81');
  P('N23', '금융자문'); P('O23', '=O22'); P('S23', '=PF자문'); P('T23', '=S23/$O$15*12'); P('N24', '총계'); P('T24', '=T22+T23');
  // 자금조달(시점 기준 배분)
  P('N26', '□ 자금조달 (지출 시점 기준 배분)'); P('U26', '(단위: 천원)');
  ['구분', 'Equity', 'BL', 'PF', '유보/분양불', '합계', '확보율', '확보율(key)'].forEach((t, i) => P(`${colL(13 + i)}27`, t));
  const postAll = `SUMPRODUCT((${MR}>=PFm)*${ROW(96)})`;
  P('S84', 'PF 충당비율'); P('T84', `=IF(${postAll}=0,0,MAX(0,MIN(1,(PF금액-BL금액*BL필요)/${postAll})))`); pl.getCell('T84').numFmt = '0.0%';
  X.forEach(([r, v, b, d, pr]) => {
    const row = ROW(r);
    P(`N${pr}`, `=C${pr}`);
    P(`O${pr}`, `=SUMPRODUCT((${MR}<IF(BL필요=1,BLm,PFm))*${row})`);
    P(`P${pr}`, `=IF(BL필요=1,SUMPRODUCT((${MR}>=BLm)*(${MR}<PFm)*${row}),0)`);
    P(`Q${pr}`, `=SUMPRODUCT((${MR}>=PFm)*${row})*$T$84`);
    P(`R${pr}`, `=E${pr}-SUM(O${pr}:Q${pr})`);
    P(`S${pr}`, `=SUM(O${pr}:R${pr})`); P(`T${pr}`, `=IF(S${pr}=0,0,SUM(O${pr}:Q${pr})/S${pr})`); P(`V${pr}`, `=E${pr}=S${pr}`);
  });
  [[32, 28, 31], [34, 33, 33], [41, 35, 40], [50, 42, 49], [53, 51, 52], [59, 54, 58], [69, 60, 68], [80, 70, 79]].forEach(([r, a, b]) => {
    P(`N${r}`, `=C${r}`); ['O', 'P', 'Q', 'R', 'S'].forEach(c => P(`${c}${r}`, `=SUM(${c}${a}:${c}${b})`));
    P(`T${r}`, `=IF(S${r}=0,0,SUM(O${r}:Q${r})/S${r})`); P(`V${r}`, `=E${r}=S${r}`);
  });
  P('N81', '합계'); ['O', 'P', 'Q', 'R', 'S'].forEach(c => P(`${c}81`, `=SUM(${c}32,${c}34,${c}41,${c}50,${c}53,${c}59,${c}69,${c}80)`));
  P('T81', '=SUM(O81:Q81)/S81'); P('V81', '=E81=S81');
  P('P82', 'PF필요금액:'); P('Q82', '=ROUNDUP(Q81+P81,-6)'); P('Q83', '=Q82/E27');
  // Financing
  P('N86', '<Financing>'); P('U86', '(단위: 천원)');
  P('N87', 'Equity'); P('T87', '투입'); P('U87', `=${CFN}!F105`); P('T88', '회수'); P('U88', `=${CFN}!F106`); P('T89', '잔액'); P('U89', '=U87-U88');
  P('N90', 'BL'); P('O90', '대출약정금'); P('P90', '=BL금액'); P('T90', '인출'); P('U90', `=${CFN}!F108`);
  P('O91', '금리'); P('P91', '=BL금리'); P('T91', '상환'); P('U91', `=${CFN}!F109`);
  P('O92', '취급수수료'); P('P92', '=BL수수료율'); P('T92', '대출잔액'); P('U92', '=U90-U91'); P('T93', '대출이자'); P('U93', `=${CFN}!F111`);
  P('N94', 'PF(선순위)'); P('O94', '대출약정금'); P('P94', '=PF금액*PF선순위비중'); P('R94', '실행 PF'); P('S94', '=U94+U98+U103+U107'); P('T94', '인출'); P('U94', `=${CFN}!F112`);
  P('N95', '일시'); P('O95', '금리'); P('P95', '=PF선순위금리'); P('T95', '상환'); P('U95', `=${CFN}!F113`);
  P('O96', '취급수수료'); P('P96', '=PF선순위취급'); P('T96', '대출잔액'); P('U96', '=U94-U95'); P('T97', '대출이자'); P('U97', `=${CFN}!F115`);
  P('N98', 'PF(선순위)'); P('N99', '한도차감'); P('O98', '대출약정금'); P('P98', 0); P('T98', '한도차감'); P('U98', `=${CFN}!F116`);
  P('O99', '금리'); P('T99', '상환'); P('U99', `=${CFN}!F117`); P('O100', '취급수수료'); P('T100', '한도'); P('O101', '미인출수수료'); P('T101', '미인출수수료'); P('U101', `=${CFN}!F121`);
  [[103, 'PF(중순위)', 122, 'PF중순위'], [107, 'PF(후순위)', 126, 'PF후순위']].forEach(([r, n, c, k]) => {
    P(`N${r}`, n); P(`O${r}`, '대출약정금'); P(`P${r}`, `=PF금액*${k}비중`); P(`T${r}`, '인출'); P(`U${r}`, `=${CFN}!F${c}`);
    P(`N${r + 1}`, '일시'); P(`O${r + 1}`, '금리'); P(`P${r + 1}`, `=${k}금리`); P(`T${r + 1}`, '상환'); P(`U${r + 1}`, `=${CFN}!F${c + 1}`);
    P(`O${r + 2}`, '취급수수료'); P(`P${r + 2}`, `=${k}취급`); P(`T${r + 2}`, '대출잔액'); P(`U${r + 2}`, `=U${r}-U${r + 1}`);
    P(`T${r + 3}`, '대출이자'); P(`U${r + 3}`, `=${CFN}!F${c + 3}`);
  });
  P('N113', '<계좌운영>'); P('U113', '(단위: 천원)');
  P('N114', '대출상환적립계좌'); P('O114', '준공전 대출상환'); P('P114', '준공전 운영계좌'); P('O115', '=준공전상환비율'); P('P115', '=1-준공전상환비율');
  P('O116', '준공후 대출상환'); P('P116', '준공후 운영계좌'); P('O117', '=준공후상환비율'); P('P117', '=1-준공후상환비율');
  ['기초현금', '증가(분양수입금배분)', '감소(대출상환,한도차감)', '기말현금'].forEach((t, i) => P(`T${114 + i}`, t));
  P('N118', '운영계좌'); ['기초현금', '증가(분양수입금배분,자금input)', '감소(사업비out,Equity회수)', '기말현금'].forEach((t, i) => P(`T${118 + i}`, t));
  // 분양수입 납부 비율
  P('N125', '<분양수입>'); P('U125', '(단위: 천원)');
  const sched = (r0, name, total, labs, ratios) => {
    P(`N${r0}`, name); P(`O${r0}`, '구분'); P(`P${r0}`, '비율'); P(`T${r0}`, '분양총액'); P(`U${r0}`, total);
    labs.forEach((l, i) => { const r = r0 + 1 + i; P(`O${r}`, l); P(`T${r}`, l); P(`P${r}`, ratios[i]); P(`U${r}`, `=$U$${r0}*P${r}`); });
    const rs = r0 + 1 + labs.length; P(`O${rs}`, '소계'); P(`P${rs}`, `=SUM(P${r0 + 1}:P${rs - 1})`); P(`T${rs}`, '소계'); P(`U${rs}`, `=SUM(U${r0 + 1}:U${rs - 1})`);
  };
  sched(126, '공동주택(분양)', '=$E$21', aptLab, ['=계약금비율', ...[1, 2, 3, 4, 5, 6].map(i => `=IF(${i}<=중도금회차,중도금비율/중도금회차,0)`), '=1-SUM(P127:P133)']);
  sched(137, '공동주택(임대·매각)', '=$E$24', ['계약금', '1차 중도금', '2차 중도금', '3차 중도금', '4차 중도금', '잔금'], [0, 0, 0, 0, 0, '=1-SUM(P138:P142)']);
  sched(146, '근린생활시설', '=$E$26', ['계약금', '1차 중도금', '2차 중도금', '3차 중도금', '4차 중도금', '잔금'], ['=근생계약금비율', ...[1, 2, 3, 4].map(i => `=IF(${i}<=근생중도금회차,근생중도금비율/근생중도금회차,0)`), '=1-SUM(P147:P151)']);
  P('N156', '<중도금이자>'); P('U156', '(단위: 천원)');
  P('N157', '공동주택(분양)'); P('O157', '중도금 대출 금리'); P('P157', '=후불금리'); P('T157', '중도금 대출금액'); P('U157', `=MAX(${CFN}!H163:${LAST}163)`);
  P('O158', '중도금 후불제'); P('T158', '중도금 대출이자'); P('U158', `=${CFN}!F164`);
  P('N159', '근린생활시설'); P('O159', '중도금 대출 금리'); P('P159', 0); P('T159', '중도금 대출금액'); P('U159', 0);
  P('O160', '중도금 무이자'); P('T160', '중도금 대출이자'); P('U160', `=${CFN}!F166`);
  P('N162', '<Exit>'); P('N163', 'PF Exit'); P('O163', '=IF(E21=0,0,(PF금액)/E21)'); P('U163', 'Equity IRR');
  P('N164', '공사비 Exit'); P('O164', '=IF(E21=0,0,(PF금액+E34)/E27)'); P('U164', `=${CFN}!E172`);
  // 좌측 하단 — Equity
  P('A86', '□ Equity 가정'); P('B86', '(단위: 천원)'); P('A87', '구분'); P('B87', '내용');
  P('A88', '투입일'); P('B88', `=${CFN}!H6`); P('A89', '청산일'); P('B89', `=INDEX(${CFN}!H6:${LAST}6,청산m+1)`); P('A90', 'Equity 총계'); P('B90', '=적용Equity');
  P('A92', '□ Equity 조건'); P('C92', '(단위: 천원)'); P('A93', '구분'); P('B93', '출자금액'); P('C93', '출자비율');
  P('A94', '단독참여'); P('B94', '=적용Equity'); P('C94', '=B94/$B$96'); P('A96', '합계'); P('B96', '=SUM(B94:B95)');
  P('A98', '□ Equity 투자지표'); P('E98', '(단위: 천원)'); P('A99', '구분'); P('B99', '값'); P('C99', '비고');
  [['Equity 투자금액', '=B96', '단독참여 출자 (토지 계약 시)'], ['사업이익 (Equity 배당)', `=${CFN}!F170`, '청산 시 사업이익 전액 배당'],
   ['PM용역비 수취', `=${CFN}!F171`, '해당 시'], ['Equity 총 회수액', '=B100+B101+B102', '원금 + 배당'],
   ['투자기간 (개월)', '=(YEAR(B89)-YEAR(B88))*12+MONTH(B89)-MONTH(B88)', '투입일 ~ 청산일'], ['투자배수 (MOIC)', '=IF(B100=0,0,B103/B100)', '총 회수액 ÷ 투자금액'],
   ['ROE (단순)', '=IF(B100=0,0,(B101+B102)/B100)', '사업이익 ÷ 투자금액'], ['연환산 ROE', '=IF(B104=0,0,B106/(B104/12))', '단순 ROE ÷ 투자연수'],
   ['Equity IRR', `=${CFN}!E172`, '월별 CF 기준 XIRR (CF 172행)']].forEach(([a, b, c], i) => { P(`A${100 + i}`, a); P(`B${100 + i}`, b); P(`C${100 + i}`, c); });
  P('A110', '□ Equity Exit 분양률'); P('G110', '(단위: 천원)');
  ['구분', '차감액', '잔액', 'Exit 분양률', '구간 증감', '비고'].forEach((t, i) => P(`${colL(i)}111`, t));
  P('A112', '총분양수입'); P('C112', '=E27');
  P('A113', '사업비 필요금액'); P('B113', '=E81-B96'); P('C113', '=C112-B113'); P('D113', '=1-C113/$E$27'); P('E113', '=D113'); P('F113', '총사업비−Equity (PF 상환 등)');
  P('A114', '① Equity 원금'); P('B114', '=B96'); P('C114', '=C113-B114'); P('D114', '=1-C114/$E$27'); P('E114', '=D114-D113'); P('F114', 'Equity 원금 회수 시점');
  P('A115', '② 사업이익'); P('B115', '=B101'); P('C115', '=C114-B115'); P('D115', '=1-C115/$E$27'); P('E115', '=D115-D114'); P('F115', '사업이익 전액 회수 시점');
  P('A116', '검증'); P('B116', '=SUM(B113:B115)'); P('C116', '=C112'); P('F116', '=IF(ABS(B116-C116)<1,"OK (차감합계=총분양수입)","확인 필요")');
  // 민감도 (작성 시점 엔진 계산값)
  const base = run(A), pBase = base.price / 10, cBase = A.공사비평당;
  const pStep = 50, cStep = 250;
  P('A134', '■ 분양가 민감도 검토 — 사업이익(천원): 공급평당 분양가(만원) × 평당 공사비(천원)');
  P('A136', '=E82');
  const pc = k => pBase + (k - 4) * pStep;        // B~J: -4..+4
  for (let k = 0; k < 9; k++) { P(`${colL(1 + k)}136`, pc(k)); pl.getCell(`${colL(1 + k)}136`).numFmt = '#,##0'; }
  const cr = i => cBase + (i - 3) * cStep;         // 137~151: 기준은 140행
  for (let i = 0; i < 15; i++) {
    const r = 137 + i; P(`A${r}`, cr(i));
    for (let k = 0; k < 9; k++) { const b = Object.assign({}, A, { 분양가입력: pc(k) * 10, 공사비평당: cr(i) }); P(`${colL(1 + k)}${r}`, Math.round(run(b).이익)); }
  }
  P('A154', '■ 분양가 민감도 검토 (2) : 토지가(공급가 대비) × 공동주택 공급평당(만원)');
  const lands = [0.8, 0.9, 1.0, 1.1, 1.2], pc2 = k => pBase + (k - 4) * pStep;   // B~H, 기준 F
  const irrOf = (b, L) => { const x = run(b, L); const T = x.d.청산, m = (x.Eq + x.이익) / x.Eq; return m > 0 ? Math.pow(m, 12 / T) - 1 : -1; };
  [[156, '① 사업이익 (단위: 천원)', (b, L) => Math.round(run(b, L).이익), '#,##0'], [164, '② 사업이익률 (사업이익 / 수입합계)', (b, L) => run(b, L).이익률, '0.0%'],
   [172, '③ Equity IRR (단독참여, 원금+배당 기준 연환산)', irrOf, '0.0%']].forEach(([r0, t, fn, fmt]) => {
    P(`A${r0}`, t); P(`A${r0 + 1}`, '토지가＼공동주택');
    for (let k = 0; k < 7; k++) { P(`${colL(1 + k)}${r0 + 1}`, pc2(k)); pl.getCell(`${colL(1 + k)}${r0 + 1}`).numFmt = '#,##0'; }
    lands.forEach((y, i) => {
      const r = r0 + 2 + i; P(`A${r}`, y); pl.getCell(`A${r}`).numFmt = '0%';
      for (let k = 0; k < 7; k++) { const b = Object.assign({}, A, { 분양가입력: pc2(k) * 10 }); const c = pl.getCell(`${colL(1 + k)}${r}`); const v = fn(b, A.공급가격 * y); c.value = Number.isFinite(v) ? v : null; c.numFmt = fmt; }
    });
  });
  P('A180', '검증 (기준케이스 − 현재 모델)'); P('C180', '=ROUND(F140-E82,0)'); P('D180', '=ROUND(F168-F82,6)');
  P('A181', '주) 민감도 표는 작성 시점 엔진 계산값입니다(가정 시트를 고쳐도 바뀌지 않음). 검증 행이 0이면 엔진과 엑셀 수식이 일치합니다.');
}


// ── 건축개요 시트 (당사 양식 '건축개요' 서식 그대로, 타입 수에 맞춰 행 구성) ──
function buildDesign(ws, S, A, LAYOUT) {
  const L = LAYOUT && LAYOUT['건축개요']; if (!L) return;
  const ST = LAYOUT.styles, Dg = S.design || {}, cols = L.cols;
  const sty = (dst, src) => { const row = L.cells[src]; if (!row) return; cols.forEach((c, i) => { ws.getCell(`${c}${dst}`).style = JSON.parse(JSON.stringify(ST[row[i]])); }); if (L.heights[src]) ws.getRow(dst).height = L.heights[src]; };
  L.widths.forEach(([a, b, w]) => { for (let k = a; k <= b; k++) ws.getColumn(k).width = w; });
  if (L.defaultRowHeight) ws.properties.defaultRowHeight = L.defaultRowHeight;
  ws.views = [{ zoomScale: L.zoom || 85, showGridLines: L.grid !== false }];
  const V = (a, v) => { const c = ws.getCell(a); c.value = (typeof v === 'string' && v.startsWith('=')) ? { formula: v.slice(1) } : v; };
  const M = m => { try { ws.mergeCells(m); } catch (e) { } };
  // 면적: 설계 값(공급·계약)이 있으면 사용, 없으면 지상 주거면적·지하면적을 전용 비례로 배분
  const 용적 = A.대지 * A.용적률, 주거지상 = 용적 * (1 - A.근생비율), 상가지상 = 용적 * A.근생비율;
  const 연 = A.설계연면적 || 용적 * A.연면적배수, 지하 = Math.max(0, 연 - 용적);
  const types = (Dg.타입 && Dg.타입.length ? Dg.타입 : [{ name: '-', ex: 84.9, count: A.세대수 }]).filter(t => t.count > 0);
  const exSum = types.reduce((x, t) => x + t.ex * t.count, 0) || 1;
  const T = types.map(t => {
    const sup = t.sup || t.ex * 주거지상 / exSum;
    const con = t.con || sup * (주거지상 + 지하 * (1 - A.근생비율)) / 주거지상;
    return { name: t.name, n: t.count, ex: t.ex, sup, con, price: t.price };
  });
  const tAvg = T.some(t => t.price) ? T.reduce((x, t) => x + t.n * t.sup * (t.price || 0), 0) / (T.reduce((x, t) => x + t.n * t.sup, 0) || 1) : 0;
  T.forEach(t => { t.pf = tAvg && t.price ? Math.round(t.price / tAvg * 1e6) / 1e6 : 1; });
  const cm = Dg.근생 || {}, cSup = cm.sup || 상가지상, cEx = cm.ex || cSup * 0.85, cCon = cm.con || cSup + 지하 * A.근생비율;
  const 주거용도 = Dg.주거용도 || '아파트', 공급기준 = 주거용도 === '아파트';
  // 머리글 (양식 2~5행)
  for (let r = 2; r <= 5; r++) sty(r, r);
  V('B2', '■ 건축개요'); V('P2', '(기준: VAT별도)');
  V('B3', '구분'); V('D3', '타입'); V('E3', 공급기준 ? '세대' : '세대(실)'); V('F3', '면적'); V('L3', '세대당\n분양가(만원)'); V('M3', '평당가(만원)'); V('O3', '매출액\n(백만원)'); V('P3', '매출\n비율');
  V('F4', '전용'); V('H4', '공급'); V('J4', '계약'); ['F5', 'H5', 'J5'].forEach(a => V(a, '㎡')); ['G5', 'I5', 'K5'].forEach(a => V(a, '평'));
  V('M5', '전용'); V('N5', 공급기준 ? '공급' : '계약');
  ['B3:C5', 'D3:D5', 'E3:E5', 'F3:K3', 'F4:G4', 'H4:I4', 'J4:K4', 'L3:L5', 'M3:N4', 'O3:O5', 'P3:P5'].forEach(M);
  const r0 = 6, rN = r0 + T.length - 1, rSub = rN + 1, rC = rSub + 1, rTot = rC + 1, rNote = rTot + 1;
  T.forEach((t, i) => {
    const r = r0 + i; sty(r, i === 0 ? 6 : (i === T.length - 1 ? 10 : 7));
    V(`D${r}`, t.name); V(`E${r}`, t.n); V(`F${r}`, Math.round(t.ex * 1000) / 1000); V(`G${r}`, `=F${r}*0.3025`);
    V(`H${r}`, Math.round(t.sup * 10000) / 10000); V(`I${r}`, `=H${r}*0.3025`); V(`J${r}`, Math.round(t.con * 10000) / 10000); V(`K${r}`, `=J${r}*0.3025`);
    V(`L${r}`, tAvg ? `=주거매출/10*H${r}*${t.pf}/(${T.map((x, j) => `E${r0 + j}*H${r0 + j}*${x.pf}`).join('+')})` : `=주거매출/10*H${r}/SUMPRODUCT($E$${r0}:$E$${rN},$H$${r0}:$H$${rN})`);
    V(`M${r}`, `=L${r}/G${r}`); V(`N${r}`, `=L${r}/${공급기준 ? 'I' : 'K'}${r}`); V(`O${r}`, `=E${r}*L${r}/100`); V(`P${r}`, `=O${r}/$O$${rTot}`);
  });
  sty(rSub, 11); V(`D${rSub}`, '소계'); V(`E${rSub}`, `=SUM(E${r0}:E${rN})`);
  ['F', 'G', 'H', 'I', 'J', 'K'].forEach(c => V(`${c}${rSub}`, `=SUMPRODUCT($E$${r0}:$E$${rN},${c}${r0}:${c}${rN})`));
  V(`M${rSub}`, `=O${rSub}/G${rSub}*100`); V(`N${rSub}`, `=O${rSub}*100/${공급기준 ? 'I' : 'K'}${rSub}`); V(`O${rSub}`, `=SUM(O${r0}:O${rN})`); V(`P${rSub}`, `=O${rSub}/$O$${rTot}`);
  V(`B${r0}`, 주거용도); V(`C${r0}`, '분양'); M(`B${r0}:B${rSub}`); M(`C${r0}:C${rSub}`);
  sty(rC, 16); V(`B${rC}`, '근린생활시설'); V(`C${rC}`, Dg.근생층 || '저층부'); M(`C${rC}:E${rC}`);
  V(`F${rC}`, Math.round(cEx * 1000) / 1000); V(`G${rC}`, `=F${rC}*0.3025`); V(`H${rC}`, Math.round(cSup * 1000) / 1000); V(`I${rC}`, `=H${rC}*0.3025`);
  V(`J${rC}`, Math.round(cCon * 1000) / 1000); V(`K${rC}`, `=J${rC}*0.3025`); V(`L${rC}`, '=상가매출/10'); V(`M${rC}`, `=IF(G${rC}>0,L${rC}/G${rC},0)`); V(`N${rC}`, `=IF(K${rC}>0,L${rC}/K${rC},0)`);
  V(`O${rC}`, `=L${rC}/100`); V(`P${rC}`, `=O${rC}/$O$${rTot}`);
  sty(rTot, 18); V(`B${rTot}`, '합계'); M(`B${rTot}:E${rTot}`);
  ['F', 'G', 'H', 'I', 'J', 'K'].forEach(c => V(`${c}${rTot}`, `=${c}${rSub}+${c}${rC}`)); V(`O${rTot}`, `=O${rSub}+O${rC}`); V(`P${rTot}`, `=O${rTot}/$O$${rTot}`);
  sty(rNote, 19); V(`B${rNote}`, `* 평당가: ${공급기준 ? '공동주택은 공급면적 기준' : '오피스텔은 계약면적 기준'}, 근린생활시설은 계약면적 기준 / 세대당 분양가는 사업수지 주거매출을 공급면적 비례로 배분`);
  const rChk = rNote + 1; V(`B${rChk}`, '검산(합계 매출 − 사업수지 총매출, 백만원)'); V(`O${rChk}`, `=ROUND(O${rTot}-총매출/1000,3)`);
  ws.getCell(`O${rChk}`).numFmt = '#,##0.000'; ws.getCell(`B${rChk}`).font = { name: F, size: 9, color: { argb: 'FF7F7F7F' } };
  const sched = [['기존 건축물 철거', Dg.철거 || '-'], ['BL대출기간', '=TEXT(PFm-BLm,"0")&"개월"'], ['공사기간(~착공)', '=TEXT(공기,"0")&"개월"'], ['입주기간', '2개월'], ['PF대출기간', '=TEXT(공기+2,"0")&"개월"']];
  sched.forEach(([k, v], i) => { const r = rChk + 2 + i; sty(r, 21 + i); V(`B${r}`, k); V(`C${r}`, v); });
  // 설계 개요(면적 요약)
  const rD = rChk + 8; const dl = [['대지면적', A.대지, '㎡'], ['지상 연면적', 용적, '㎡'], ['지하 연면적', 지하, '㎡'], ['전체 연면적', 연, '㎡'],
    ['용적률', A.용적률, '%'], ['건폐율', (Dg.건폐율 || 0) / 100, '%'], ['규모', `지하 ${Dg.지하층 || '-'}층 / 지상 ${Dg.최고층 || A.층수}층, ${Dg.동수 || '-'}개동`, ''], ['주차', Dg.주차 ? `${Dg.주차}대 (${Dg.주차근거 || ''})` : '-', '']];
  const bd = { top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' } };
  const box = (a, o = {}) => { const c = ws.getCell(a); c.border = bd; c.font = { name: F, size: 10, bold: !!o.b, color: { argb: 'FF000000' } };
    if (o.fill) c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: o.fill } }; c.alignment = { horizontal: o.al || 'center', vertical: 'middle' }; if (o.fmt) c.numFmt = o.fmt; };
  V(`B${rD}`, '■ 설계 개요'); ws.getCell(`B${rD}`).font = { name: F, size: 11, bold: true };
  const rH = rD + 1; [['B', 'E', '구분'], ['F', 'I', '내용'], ['J', 'K', '평']].forEach(([a, b, t]) => { V(`${a}${rH}`, t); M(`${a}${rH}:${b}${rH}`); for (let k = a.charCodeAt(0); k <= b.charCodeAt(0); k++) box(`${String.fromCharCode(k)}${rH}`, { b: true, fill: 'FFD9D9D9' }); });
  dl.forEach(([k, v, u], i) => {
    const r = rH + 1 + i; V(`B${r}`, k); M(`B${r}:E${r}`); V(`F${r}`, v); M(`F${r}:I${r}`);
    if (u === '㎡') V(`J${r}`, `=F${r}*0.3025`); M(`J${r}:K${r}`);
    'BCDE'.split('').forEach(c => box(`${c}${r}`, { fill: 'FFF2F2F2' }));
    'FGHI'.split('').forEach(c => box(`${c}${r}`, { al: typeof v === 'string' ? 'left' : 'right', fmt: u === '%' ? '0.00%' : '#,##0.00' }));
    'JK'.split('').forEach(c => box(`${c}${r}`, { al: 'right', fmt: '#,##0.00' }));
  });
}

function build(ExcelJS, S, LAYOUT) {
  const A = withDef(S.A), wb = new ExcelJS.Workbook();
  wb.calcProperties = { fullCalcOnLoad: true };
  const sum = wb.addWorksheet('요약'), pl = wb.addWorksheet('사업수지'), ds = wb.addWorksheet('건축개요'), cf = wb.addWorksheet('CF(VAT분리)'),
    pr = wb.addWorksheet('분양가'), g = wb.addWorksheet('가정'), sn = wb.addWorksheet('민감도');
  [sum, pr, g, sn].forEach(w => w.pageSetup = { orientation: 'landscape', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0 });
  const name = (n, ref) => wb.definedNames.add(ref, n);
  const T = (ws, t, sz = 13) => { const c = ws.getCell('A1'); c.value = t; c.font = { name: F, bold: true, size: sz }; };

  // ── 가정 (3열 × 4단 구조 — 연계 항목끼리 가로로 배치) ──
  //   Ⅰ 사업 개요: 사업 일정 | 사업 개요·면적 | 주요 결과
  //   Ⅱ 매출·분양수입: 분양가·매출 | 분양수입(공동주택) | 분양수입(근생)
  //   Ⅲ 사업비: 토지비 | 공사비(직접·간접) | 기타비(판매비·제세공과금·부대비)
  //   Ⅳ 금융·자금: 초기 Equity·BL | PF 전제·금융조건 | 계좌운영·목표
  T(g, `가정사항 — ${S.title}`, 14);
  g.getCell('A2').value = '단위: 천원 · 주황 칸 = 핵심 입력, 노란 칸 = 입력, 회색 칸 = 자동 산정 → 가정값으로 사업수지 금액을 산출하고, CF(VAT분리)는 사업수지 금액을 월별로 배분합니다 (대출이자·후불이자만 CF에서 산출).';
  g.getCell('A2').font = { name: F, size: 9, color: { argb: 'FF595959' } };
  const KEYS = new Set(['인허가기간', '공사기간입력', '잔금기간', '분양기간', '분양률', '분양가입력', '계약금비율', '중도금비율', '중도금회차', '후불금리',
    '공사비평당', '공사비확보율', '준공전상환비율', '준공후상환비율', 'BL선순위금리', 'BL중순위금리', 'BL후순위금리', 'PF선순위금리', 'PF중순위금리', 'PF후순위금리', '공급가격', 'Equity입력']);
  const BW = 6, GAP = 1, NCOL = 3 * BW + 2 * GAP;
  const LISTS = { 택지구분: ['공공택지', '민간택지'], 주거용도: ['아파트', '오피스텔'], 신탁유형: ['개발형토지신탁', '관리형토지신탁', '자금관리대리사무', '없음'],
    중도금이자방식: ['무이자', '후불제'], 근생중도금이자방식: ['무이자', '후불제'] };
  const bd = { top: { style: 'thin', color: { argb: 'FFBFBFBF' } }, left: { style: 'thin', color: { argb: 'FFBFBFBF' } }, bottom: { style: 'thin', color: { argb: 'FFBFBFBF' } }, right: { style: 'thin', color: { argb: 'FFBFBFBF' } } };
  const cell = (rr, cc, v, o = {}) => {
    const c = g.getCell(rr, cc);
    if (v !== undefined) c.value = (typeof v === 'string' && v.startsWith('=')) ? { formula: v.slice(1) } : v;
    c.font = { name: F, size: 9.5, bold: !!o.b, color: { argb: o.color || (o.inp ? 'FF0000FF' : 'FF262626') } };
    if (o.fill) c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: o.fill } };
    c.alignment = { horizontal: o.al || 'left', vertical: 'middle', wrapText: !!o.wrap, shrinkToFit: !!o.shrink }; c.border = bd;
    if (o.fmt) c.numFmt = o.fmt; return c;
  };
  const mg = (r1, c1, c2) => { try { g.mergeCells(r1, c1, r1, c2); } catch (e) { } };
  const fmtU = u => u === '%' ? '0.00%' : u === '날짜' ? 'yyyy-mm-dd' : ['개월', '개월차', '회', '층'].includes(u) ? '0' : /천원/.test(u) ? '#,##0' : /㎡|평/.test(u) ? '#,##0.0#' : '#,##0.####';
  const inputVal = (k, unit) => { const v = A[k]; return (unit === '날짜' && v) ? new Date(v + 'T00:00:00Z') : (v === '' || v == null ? null : v); };
  const noteOf = (k, n) => (S.notes && S.notes[k]) || n || '';
  const ref = (rr, cc) => `'가정'!$${colL(cc - 1)}$${rr}`;
  // 블록
  const mk = (i, r0) => ({ c: 1 + i * (BW + GAP), r: r0 });
  const bTitle = (B, t) => { for (let j = 0; j < BW; j++) cell(B.r, B.c + j, j ? undefined : t, { b: true, fill: NAVY, color: 'FFFFFFFF', al: 'left' }); mg(B.r, B.c, B.c + BW - 1); B.r++; };
  const bSub = (B, t) => { for (let j = 0; j < BW; j++) cell(B.r, B.c + j, j ? undefined : t, { b: true, fill: LB }); mg(B.r, B.c, B.c + BW - 1); B.r++; };
  const bHead = (B, hs) => { hs.forEach((h, j) => cell(B.r, B.c + j, h, { b: true, fill: 'FFD9D9D9', al: 'center' })); B.r++; };
  const bList = B => { bHead(B, ['항목', '값', '단위', '근거·비고', '', '']); mg(B.r - 1, B.c + 3, B.c + 5); };
  const noteCells = (B, txt) => { cell(B.r, B.c + 3, txt, { color: 'FF595959', shrink: false }); cell(B.r, B.c + 4); cell(B.r, B.c + 5); mg(B.r, B.c + 3, B.c + 5); };
  const bInp = (B, k, lab, unit, note) => {
    const key = KEYS.has(k);
    cell(B.r, B.c, lab, { b: key }); cell(B.r, B.c + 1, inputVal(k, unit), { inp: true, fill: key ? KEY : YEL, al: 'right', fmt: fmtU(unit), b: key });
    cell(B.r, B.c + 2, unit, { al: 'center' }); noteCells(B, noteOf(k, note)); name(k, ref(B.r, B.c + 1));
    if (LISTS[k]) { const c = g.getCell(B.r, B.c + 1); c.dataValidation = { type: 'list', allowBlank: false, formulae: [`"${LISTS[k].join(',')}"`] }; c.alignment = { horizontal: 'center', vertical: 'middle' }; }
    B.r++;
  };
  const bCalc = (B, k, lab, f, unit, note) => {
    cell(B.r, B.c, lab); cell(B.r, B.c + 1, '=' + f, { fill: GR, al: 'right', fmt: fmtU(unit) }); cell(B.r, B.c + 2, unit, { al: 'center' });
    noteCells(B, note || ''); if (k) name(k, ref(B.r, B.c + 1)); B.r++;
  };
  let row0 = 4;
  const band = (t, builders) => {
    for (let j = 1; j <= NCOL; j++) cell(row0, j, j === 1 ? t : undefined, { b: true, fill: 'FF404040', color: 'FFFFFFFF' });
    mg(row0, 1, NCOL); g.getRow(row0).height = 20;
    const Bs = builders.map((fn, i) => { const B = mk(i, row0 + 1); fn(B); return B; });
    row0 = Math.max(...Bs.map(B => B.r)) + 2;
  };
  const CFm = `'CF(VAT분리)'!$H$7:$${colL(7 + NM - 1)}$7`, cfR = k => `'CF(VAT분리)'!$H$${k}:$${colL(7 + NM - 1)}$${k}`;
  const CFrowBiz = '(' + [47, 49, 56, 65, 68, 74, 84, 92].map(cfR).join('+') + ')';   // 금융비 제외 사업비(+토지 할부이자) — 순환참조 방지

  // Ⅰ 사업 개요
  band('Ⅰ. 사업 개요', [
    B => { bTitle(B, '1. 사업 일정 (사업기간·공사기간)'); bList(B);
      bInp(B, '계약일', '토지 매매계약일', '날짜', 'CF 0개월차');
      bInp(B, '인허가기간', '인허가 기간 (→ 착공·분양·PF)', '개월');
      bInp(B, '층수', '최고 층수', '층');
      bInp(B, '공사기간입력', '공사기간 (직접 입력)', '개월', '비우면 지침 자동');
      bCalc(B, '공기자동', '공사기간 (지침 자동)', 'IF(층수<30,34,34+층수-29)', '개월', '30층 미만 34, 이상 34+(층수−29)');
      bCalc(B, '공기', '적용 공사기간', 'IF(ISNUMBER(공사기간입력),공사기간입력,공기자동)', '개월');
      bInp(B, '잔금기간', '입주(잔금) 기간', '개월', 'PF 만기 = 준공 + 입주기간');
      bCalc(B, 'PFm', '착공·분양·PF 실행월', '인허가기간', '개월차');
      bCalc(B, '준공m', '준공월', 'PFm+공기', '개월차');
      bCalc(B, '청산m', '청산월 (Equity 회수)', '준공m+잔금기간+1', '개월차');
      bCalc(B, 'PF대출기간', 'PF 대출기간', '준공m+잔금기간-PFm', '개월'); },
    B => { bTitle(B, '2. 사업 개요·면적'); bList(B);
      bInp(B, '대지', '대지면적', '㎡'); bInp(B, '용적률', '상한 용적률', '%');
      bInp(B, '설계연면적', '설계 연면적 (지상+지하)', '㎡', '건축개요 시트');
      bInp(B, '연면적배수', '연면적 배수 (설계값 없을 때)', '배');
      bInp(B, '주거용도', '주거 용도', '', '아파트 / 오피스텔 — 부담금·분양 조건 구분');
      bInp(B, '세대수', '세대(실) 수', '세대'); bInp(B, '근생비율', '근생 비율 (용적면적 대비)', '%');
      bCalc(B, '용적면적', '용적률 산정 면적', '대지*용적률', '㎡');
      bInp(B, '주거분양평', '주거 공급면적 합계 (설계값)', '평', '비우면 용적면적 기준');
      bCalc(B, '주거평', '주거 분양면적', 'IF(ISNUMBER(주거분양평),주거분양평,용적면적*(1-근생비율)*0.3025)', '평');
      bCalc(B, '상가평', '상가 분양면적', '용적면적*근생비율*0.3025', '평');
      bCalc(B, '연면적평', '전체 연면적', 'IF(ISNUMBER(설계연면적),설계연면적,용적면적*연면적배수)*0.3025', '평');
      bCalc(B, '지하면적', '지하 연면적', 'MAX(0,IF(ISNUMBER(설계연면적),설계연면적,용적면적*연면적배수)-용적면적)', '㎡'); },
    B => { bTitle(B, '3. 주요 결과 (가정값 반영 결과 — 확인용)'); bList(B);
      bCalc(B, '', '총매출', '총매출', '천원', '사업수지');
      bCalc(B, '', '총사업비', `'사업수지'!E81`, '천원', '사업수지');
      bCalc(B, '', '사업이익', `'사업수지'!E82`, '천원', '사업수지');
      bCalc(B, '', '이익률 (매출 대비)', `'사업수지'!F82`, '%', '목표 이상이면 Go');
      bCalc(B, '', '판정', `IF('사업수지'!F82>=목표이익률,"Go","No-go")`, '', '');
      bCalc(B, '', '적용 Equity', '적용Equity', '천원', 'Ⅳ-10');
      bCalc(B, '', '브릿지론 금액', 'BL금액', '천원', 'Ⅳ-10');
      bCalc(B, '', 'PF 약정금', 'PF금액', '천원', 'Ⅳ-11');
      bCalc(B, '', '최저 기말현금 (운영계좌)', `MIN('CF(VAT분리)'!H155:${colL(7 + NM - 1)}155)`, '천원', 'CF');
      bCalc(B, '', '자금부족 여부', `'CF(VAT분리)'!G155`, '', '부족 시 공사비 확보율·Equity 조정'); },
  ]);

  // Ⅱ 매출·분양수입
  const schedTbl = (B, base, cK, mK, nK, rest, monthName, maxN) => {
    bHead(B, ['구분', '비율', '납부월(개월차)', '금액(천원)', '', '']); mg(B.r - 1, B.c + 3, B.c + 5);
    const amt = rr => { cell(rr, B.c + 3, `=${base}*${colL(B.c)}${rr}`, { fill: GR, al: 'right', fmt: '#,##0' }); cell(rr, B.c + 4); cell(rr, B.c + 5); mg(rr, B.c + 3, B.c + 5); };
    const rK = B.r; cell(B.r, B.c, '계약금'); cell(B.r, B.c + 1, inputVal(cK, '%'), { inp: true, fill: KEYS.has(cK) ? KEY : YEL, al: 'right', fmt: '0.0%', b: KEYS.has(cK) }); name(cK, ref(B.r, B.c + 1));
    cell(B.r, B.c + 2, '분양 시', { al: 'center' }); amt(B.r); B.r++;
    const rM = B.r; cell(B.r, B.c, '중도금 (합계)'); cell(B.r, B.c + 1, inputVal(mK, '%'), { inp: true, fill: KEYS.has(mK) ? KEY : YEL, al: 'right', fmt: '0.0%', b: KEYS.has(mK) }); name(mK, ref(B.r, B.c + 1));
    cell(B.r, B.c + 2, '공사기간 균등', { al: 'center' }); amt(B.r); B.r++;
    const m0 = B.r;
    for (let i = 1; i <= maxN; i++) {
      cell(B.r, B.c, `  ${i}차 중도금`); cell(B.r, B.c + 1, `=IF(${i}<=${nK},${mK}/${nK},0)`, { fill: GR, al: 'right', fmt: '0.0%' });
      cell(B.r, B.c + 2, `=IF(${i}<=${nK},PFm+ROUND(${i}*공기/(${nK}+1),0),999)`, { fill: GR, al: 'center', fmt: '[>=999]"-";0' }); amt(B.r); B.r++;
    }
    name(monthName, `'가정'!$${colL(B.c + 1)}$${m0}:$${colL(B.c + 1)}$${m0 + maxN - 1}`);
    cell(B.r, B.c, '잔금'); cell(B.r, B.c + 1, `=1-${cK}-${mK}`, { fill: GR, al: 'right', fmt: '0.0%' }); name(rest, ref(B.r, B.c + 1));
    cell(B.r, B.c + 2, rest === '잔금비율' ? '="준공+1~+"&잔금기간' : '준공+1', { fill: GR, al: 'center' }); amt(B.r); const rJ = B.r; B.r++;
    cell(B.r, B.c, '소계', { b: true }); cell(B.r, B.c + 1, `=${colL(B.c)}${rK}+${colL(B.c)}${rM}+${colL(B.c)}${rJ}`, { b: true, al: 'right', fmt: '0.0%' }); cell(B.r, B.c + 2);
    cell(B.r, B.c + 3, `=${colL(B.c + 2)}${rK}+${colL(B.c + 2)}${rM}+${colL(B.c + 2)}${rJ}`, { b: true, al: 'right', fmt: '#,##0' }); cell(B.r, B.c + 4); cell(B.r, B.c + 5); mg(B.r, B.c + 3, B.c + 5); B.r++;
  };
  band('Ⅱ. 매출·분양수입', [
    B => { bTitle(B, '4. 분양가·매출'); bList(B);
      bInp(B, '분양가입력', '분양 평당가 (직접 입력)', '천원/평', '비우면 MIN(상한, 시세×반영률)');
      bInp(B, '시세', '인근 신축 시세 (공급평당)', '천원/평'); bInp(B, '시세반영률', '시세 반영률', '%', '지침 85%');
      bInp(B, '상가시세', '상가 분양가 (분양면적 평당)', '천원/평'); bInp(B, '발코니', '발코니 확장비', '천원/세대');
      bCalc(B, '적용분양가', '적용 분양 평당가', "IF(ISNUMBER(분양가입력),분양가입력,'분양가'!B16)", '천원/평', '분양가 시트(상한제)');
      bCalc(B, '주거매출', '주거 매출', '주거평*적용분양가+세대수*발코니', '천원');
      bCalc(B, '상가매출', '상가 매출', '상가평*상가시세', '천원');
      bCalc(B, '총매출', '총 매출', '주거매출+상가매출', '천원');
      bSub(B, '분양가상한제 산정 (상한제 지역)');
      [['기본형_지상', '기본형건축비 지상 (㎡당)', '천원/㎡'], ['기본형_지하비', '기본형건축비 지하 비율', '배'], ['건축가산률', '건축비 가산비', '%'],
       ['법정이자율', '법정 택지이자율', '%'], ['상한_취득세', '인정 취등록세', '%'], ['택지가산률', '택지비 가산', '%'], ['말뚝률', '말뚝 (공사비 대비)', '%'], ['흙막이률', '흙막이 (공사비 대비)', '%']]
        .forEach(([k, l, u]) => bInp(B, k, l, u)); },
    B => { bTitle(B, '5. 분양수입 — 공동주택(분양)'); bList(B);
      bInp(B, '분양기간', '분양기간', '개월'); bInp(B, '분양률', '분양률', '%');
      bInp(B, '중도금회차', '중도금 회차 (최대 6)', '회'); bInp(B, '중도금이자방식', '중도금 이자 방식', '', '무이자 = 시행사 부담 / 후불제 = 수분양자 부담');
      bInp(B, '후불금리', '중도금 대출 이자율', '%', '무이자일 때 시행사 부담분 산정');
      schedTbl(B, '주거매출', '계약금비율', '중도금비율', '중도금회차', '잔금비율', '중도금월', 6); },
    B => { bTitle(B, '6. 분양수입 — 근린생활시설'); bList(B);
      bInp(B, '근생분양기간', '근생 분양기간', '개월', '착공(PF 실행)부터');
      bInp(B, '근생중도금회차', '근생 중도금 회차 (최대 4)', '회'); bInp(B, '근생중도금이자방식', '근생 중도금 이자 방식', '', '무이자 = 시행사 부담 / 후불제 = 수분양자 부담');
      schedTbl(B, '상가매출', '근생계약금비율', '근생중도금비율', '근생중도금회차', '근생잔금비율', '근생중도금월', 4); },
  ]);

  // Ⅲ 사업비 (사업수지 순서: 토지비 → 공사비 → 기타비)
  band('Ⅲ. 사업비 (토지비 → 공사비 → 기타비)', [
    B => { bTitle(B, '7. 토지비'); bList(B);
      bInp(B, '택지구분', '택지 구분', '', '공공택지: 광역교통·학교용지·상하수도 부담금 조성원가 포함(0)');
      bInp(B, '공급가격', '토지비 (매입가·공급가격)', '천원');
      bInp(B, '할부이자율', '토지 할부이자율', '%', '무이자 분할납부면 0');
      bInp(B, '선납할인율', '선납할인율 (연)', '%', '착공 전 완납 시 잔여 할부금 선납일수 × 할인율');
      bInp(B, '취득세등기', '취득세·등기', '%'); bInp(B, '취득부대율', '취득 부대비용 (토지비 대비)', '%', '중개수수료 등 — 민간택지 1%');
      bSub(B, '토지대금 납부일정 (공고·계약 조건 — 개월차·비율 입력)');
      bHead(B, ['구분', '비율', '납부월(개월차)', '금액(천원)', '', '']); mg(B.r - 1, B.c + 3, B.c + 5);
      { const sch = A.토지일정 || [], N = 10, r0 = B.r;
        for (let i = 0; i < N; i++) {
          const it = sch[i];
          cell(B.r, B.c, i === 0 ? '계약금' : `  ${i}차 중도금·잔금`);
          cell(B.r, B.c + 1, it ? it[1] : null, { inp: true, fill: YEL, al: 'right', fmt: '0.0%' });
          cell(B.r, B.c + 2, it ? it[0] : null, { inp: true, fill: YEL, al: 'center', fmt: '0' });
          cell(B.r, B.c + 3, `=공급가격*${colL(B.c)}${B.r}`, { fill: GR, al: 'right', fmt: '#,##0' }); cell(B.r, B.c + 4); cell(B.r, B.c + 5); mg(B.r, B.c + 3, B.c + 5); B.r++;
        }
        name('토지율', `'가정'!$${colL(B.c)}$${r0}:$${colL(B.c)}$${r0 + N - 1}`);
        name('토지월', `'가정'!$${colL(B.c + 1)}$${r0}:$${colL(B.c + 1)}$${r0 + N - 1}`);
        cell(B.r, B.c, '합계 (100% 확인)', { b: true }); cell(B.r, B.c + 1, '=SUM(토지율)', { b: true, al: 'right', fmt: '0.0%' }); cell(B.r, B.c + 2);
        cell(B.r, B.c + 3, '=SUMPRODUCT(토지율)*공급가격', { b: true, al: 'right', fmt: '#,##0' }); cell(B.r, B.c + 4); cell(B.r, B.c + 5); mg(B.r, B.c + 3, B.c + 5); B.r++; }
      bCalc(B, 'BLm', '브릿지론 실행월 (첫 중도금)', 'IF(SUMPRODUCT(SMALL(토지월*(토지월>0)*(토지율>0)+9999*(((토지월>0)*(토지율>0))=0),1))>=9999,PFm,SUMPRODUCT(SMALL(토지월*(토지월>0)*(토지율>0)+9999*(((토지월>0)*(토지율>0))=0),1)))', '개월차', 'PF 이후면 BL 없음');
      bCalc(B, '선납누계', 'PF 이전 납부 토지대금', 'SUMIF(토지월,"<"&PFm,토지율)*공급가격', '천원');
      bCalc(B, '선납할인액', '선납할인액 (착공 시 잔여분 선납)', 'SUMPRODUCT((토지월>PFm)*토지율*(토지월-PFm))*공급가격*선납할인율/12', '천원', '공급가격에서 차감');
      bCalc(B, '', '토지비 합계 (사업수지)', `'사업수지'!E32`, '천원', '토지대+취득세+등기'); },
    B => { bTitle(B, '8. 공사비'); bList(B);
      bInp(B, '공사비평당', '평당 공사비 (연면적)', '천원/평');
      bCalc(B, '공사비총액', '직접공사비 (연면적×평당)', '연면적평*공사비평당', '천원');
      bSub(B, '간접공사비');
      bInp(B, '설계_평당', '설계비 (연면적 평당)', '천원/평'); bInp(B, '감리_평당', '감리비 (연면적 평당)', '천원/평');
      bInp(B, '인입_평당', '인입비 (연면적 평당)', '천원/평'); bInp(B, '표준건축비', '표준건축비 (미술장식품)', '천원/㎡'); bInp(B, '미술률', '미술장식품 요율', '%');
      bInp(B, '철거비', '기존건축물 철거비', '천원', '토지 컨디션별 별도 산정 (기본 0)');
      bCalc(B, '', '공사비 합계 (직접+간접)', `'사업수지'!E34+'사업수지'!E41`, '천원', '사업수지'); },
    B => { bTitle(B, '9. 기타비 (판매비·제세공과금·부대비)'); bList(B);
      bSub(B, '판매비');
      bInp(B, '광고률', '광고선전비 (매출 대비)', '%'); bInp(B, 'MH', '홍보관 공사비', '천원'); bInp(B, 'MH임차_월', '홍보관 임차료 (월)', '천원/월', '분양 2개월 전 ~ 분양 종료'); bInp(B, 'MH운영', '홍보관 운영비 (월)', '천원/월');
      bInp(B, '분양수수료', '분양대행 수수료', '천원/세대'); bInp(B, '분양보증률', '분양보증 (매출 대비)', '%'); bInp(B, '입주관리', '입주관리비', '천원/세대');
      bSub(B, '제세공과금·부담금');
      bInp(B, '보존등기률', '보존등기 (공사비+간접비)', '%'); bInp(B, '재산세율', '재산세 (토지비, 연)', '%');
      bInp(B, '지역난방_m2', '지역난방부담금', '천원/㎡'); bInp(B, '기타부담금', '기타부담금 (한전·가스 등)', '천원');
      bInp(B, '표준개발비', '광역교통 표준개발비', '천원/㎡', '민간택지 공동주택 — 최신 국토부 고시 확인');
      bInp(B, '광역부과율', '광역교통 부과율', '%', '수도권 4% / 지방 대도시권 2%');
      bInp(B, '학교용지율', '학교용지부담금 (분양가 대비)', '%', '민간택지 공동주택 100세대 이상');
      bInp(B, '상하수도_세대', '상·하수도 원인자부담금', '천원/세대', '민간택지 — 지자체 조례 확인');
      bSub(B, '부대비');
      bInp(B, '신탁유형', '신탁 구분', '', '개발형·관리형 토지신탁 / 자금관리대리사무 / 없음');
      bInp(B, '개발형신탁률', '개발형토지신탁 보수 (매출 대비)', '%', '분양수입에 비례해 지급');
      bInp(B, '관리형신탁률', '관리형토지신탁 보수 (매출 대비)', '%', '분양수입에 비례해 지급');
      bInp(B, '신탁', '자금관리대리사무 보수 (정액)', '천원', 'PF 실행·준공 시 50%씩');
      bInp(B, '용역비', '각종 용역비', '천원'); bInp(B, '관리비_월', '시행사 관리비 (월)', '천원/월');
      bInp(B, '예비비률', '예비비 (매출 대비)', '%');
      bCalc(B, '', '기타비 합계 (금융비 제외)', `'사업수지'!E50+'사업수지'!E53+'사업수지'!E59+'사업수지'!E69`, '천원', '사업수지');
      bInp(B, '기타비기준', '검산 기준: (토지비+공사비) 대비', '%'); },
  ]);

  // Ⅳ 금융·자금
  const tranche = (B, P0, rows) => {
    bHead(B, ['구분', '비중', '금리 (연)', '취급수수료', 'All-in (연)', '대출금액']);
    const r0 = B.r, L = j => colL(B.c + j - 1);
    rows.forEach(([t, k], i) => {
      cell(B.r, B.c, t, { al: 'center' });
      if (i < 2) cell(B.r, B.c + 1, inputVal(`${k}비중`, '%'), { inp: true, fill: YEL, al: 'right', fmt: '0.0%' });
      else cell(B.r, B.c + 1, `=1-${L(1)}${r0}-${L(1)}${r0 + 1}`, { fill: GR, al: 'right', fmt: '0.0%' });
      name(`${k}비중`, ref(B.r, B.c + 1));
      cell(B.r, B.c + 2, inputVal(`${k}금리`, '%'), { inp: true, fill: KEY, al: 'right', fmt: '0.00%', b: true }); name(`${k}금리`, ref(B.r, B.c + 2));
      cell(B.r, B.c + 3, inputVal(`${k}취급`, '%'), { inp: true, fill: YEL, al: 'right', fmt: '0.00%' }); name(`${k}취급`, ref(B.r, B.c + 3));
      cell(B.r, B.c + 4, `=IF(${L(1)}${B.r}=0,0,${L(2)}${B.r}+${L(3)}${B.r}/MAX(1,${P0}기간)*12)`, { fill: GR, al: 'right', fmt: '0.00%' });
      cell(B.r, B.c + 5, `=${P0}금액*${L(1)}${B.r}`, { fill: GR, al: 'right', fmt: '#,##0' }); B.r++;
    });
    const r1 = B.r - 1;
    cell(B.r, B.c, '합계(가중)', { b: true, al: 'center' }); cell(B.r, B.c + 1, `=SUM(${L(1)}${r0}:${L(1)}${r1})`, { b: true, al: 'right', fmt: '0.0%' });
    cell(B.r, B.c + 2, `=SUMPRODUCT(${L(1)}${r0}:${L(1)}${r1},${L(2)}${r0}:${L(2)}${r1})`, { b: true, fill: GR, al: 'right', fmt: '0.00%' }); name(`${P0}금리`, ref(B.r, B.c + 2));
    cell(B.r, B.c + 3, `=SUMPRODUCT(${L(1)}${r0}:${L(1)}${r1},${L(3)}${r0}:${L(3)}${r1})`, { b: true, fill: GR, al: 'right', fmt: '0.00%' }); name(P0 === 'BL' ? 'BL취급율' : 'PF수수료', ref(B.r, B.c + 3));
    cell(B.r, B.c + 4, `=${L(2)}${B.r}+${L(3)}${B.r}/MAX(1,${P0}기간)*12`, { b: true, fill: GR, al: 'right', fmt: '0.00%' });
    cell(B.r, B.c + 5, `=${P0}금액`, { b: true, fill: GR, al: 'right', fmt: '#,##0' }); B.r++;
    cell(B.r, B.c, '금융자문', { al: 'center' }); cell(B.r, B.c + 1); cell(B.r, B.c + 2);
    cell(B.r, B.c + 3, inputVal(`${P0}자문`, '%'), { inp: true, fill: YEL, al: 'right', fmt: '0.00%' }); name(`${P0}자문`, ref(B.r, B.c + 3));
    cell(B.r, B.c + 4, `=${L(3)}${B.r}/MAX(1,${P0}기간)*12`, { fill: GR, al: 'right', fmt: '0.00%' }); cell(B.r, B.c + 5, `=${P0}금액`, { fill: GR, al: 'right', fmt: '#,##0' }); B.r++;
  };
  band('Ⅳ. 금융·자금 (초기 Equity · 브릿지론 · PF · 계좌운영)', [
    B => { bTitle(B, '10. 사업자 초기 Equity · 브릿지론(BL)'); bList(B);
      bInp(B, 'Equity입력', 'Equity 투입액', '천원', '비우면 토지비×10%×120%');
      bCalc(B, 'EqDefault', 'Equity 기본값', '공급가격*0.1*1.2', '천원', '토지비×10%×120%');
      bCalc(B, 'EqIn', '투입 Equity', 'IF(ISNUMBER(Equity입력),Equity입력,EqDefault)', '천원');
      bCalc(B, 'EqNeed', '필요 Equity (BL 전 사업비)', `SUMPRODUCT((${CFm}<IF(BL필요=1,BLm,PFm))*${CFrowBiz})`, '천원', '계약금·초기 비용');
      bCalc(B, '적용Equity', '적용 Equity = MAX(투입, 필요)', 'MAX(EqIn,EqNeed)', '천원');
      bCalc(B, 'BL필요', '브릿지론 필요 (1=예)', 'IF(PFm>BLm,1,0)', '');
      bCalc(B, 'BL기간', '브릿지론 기간', 'IF(BL필요=1,PFm-BLm,0)', '개월');
      bCalc(B, 'BL기준액', 'BL 대상 사업비 (BL 실행~PF 전)', `SUMPRODUCT((${CFm}>=BLm)*(${CFm}<PFm)*${CFrowBiz})`, '천원', '토지 중도금·잔금, 초기 비용');
      bCalc(B, 'BL수수료율', 'BL 수수료율 (취급+자문)', 'BL취급율+BL자문', '%');
      bCalc(B, 'BL금액', '브릿지론 금액', 'IF(BL필요=1,ROUNDUP(BL기준액/(1-BL금리*(PFm-BLm)/12-BL수수료율),-5),0)', '천원', '이자·수수료 유보 포함');
      bCalc(B, '', 'LTV (BL ÷ 토지비)', 'IF(공급가격=0,0,BL금액/공급가격)', '%');
      bSub(B, 'BL 금융조건');
      tranche(B, 'BL', [['선순위', 'BL선순위'], ['중순위', 'BL중순위'], ['후순위', 'BL후순위']]); },
    B => { bTitle(B, '11. PF 주요 전제사항 · 금융조건'); bList(B);
      bInp(B, '공사비확보율', '공사비 확보율 (PF 조달 비율)', '%', '나머지는 분양불');
      bCalc(B, 'PF확보공사비', 'PF 확보 공사비', '공사비총액*공사비확보율', '천원');
      bCalc(B, '분양불공사비', '분양불 공사비', '공사비총액-PF확보공사비', '천원');
      bCalc(B, '', '실제 공사기간 / 책임준공', 'TEXT(공기,"0")&" / "&TEXT(공기+3,"0")&"개월"', '', '착공일로부터');
      bCalc(B, 'PF기간', 'PF 대출기간', 'PF대출기간', '개월', '인출 ~ 준공+입주기간');
      bCalc(B, 'PF실행소요', 'PF 실행월 사업비', `SUMPRODUCT((${CFm}=PFm)*${CFrowBiz})`, '천원', '토지잔금·취득세 등');
      bCalc(B, 'PF수수료유보', 'PF 수수료율 (취급+자문+보증)', 'PF수수료+PF자문+PF보증률*(공기+3)/12', '%');
      bCalc(B, 'PF금액', 'PF 대출약정금', 'ROUNDUP((BL금액*BL필요+PF실행소요+PF확보공사비)/(1-PF수수료유보),-5)', '천원', '(BL상환+실행월 사업비+확보 공사비)÷(1−수수료율)');
      bCalc(B, '', 'LTV (PF ÷ 총매출) / LTC', `TEXT(IF(총매출=0,0,PF금액/총매출),"0.0%")&" / "&TEXT(PF금액/'사업수지'!E81,"0.0%")`, '');
      bInp(B, 'PF보증률', 'PF 보증료 (연, 공기+3개월)', '%');
      bSub(B, 'PF 금융조건');
      tranche(B, 'PF', [['선순위', 'PF선순위'], ['중순위', 'PF중순위'], ['후순위', 'PF후순위']]); },
    B => { bTitle(B, '12. 계좌운영 · 목표'); 
      bHead(B, ['구분', '대출상환적립', '운영계좌', '운영 방식', '', '']); mg(B.r - 1, B.c + 3, B.c + 5);
      [['준공 전', '준공전상환비율', '분양수입 중 상환계좌 몫으로 PF 중도상환'], ['준공 후', '준공후상환비율', '만기(준공+입주기간)에 잔액 일시상환']].forEach(([t, k, n]) => {
        cell(B.r, B.c, t, { al: 'center' }); cell(B.r, B.c + 1, inputVal(k, '%'), { inp: true, fill: KEY, al: 'right', fmt: '0%', b: true }); name(k, ref(B.r, B.c + 1));
        cell(B.r, B.c + 2, `=1-${colL(B.c)}${B.r}`, { fill: GR, al: 'right', fmt: '0%' }); noteCells(B, n); B.r++;
      });
      bList(B);
      bInp(B, '최소현금', '최소 유지현금 (운영계좌)', '천원', '상환은 이 금액을 남기고 실행');
      bInp(B, '목표이익률', '목표 시행이익률', '%', '미달 시 No-go'); },
  ]);
  g.columns = Array.from({ length: NCOL }, (_, i) => { const j = i % (BW + GAP); return { width: j === BW ? 2 : [30, 14, 11, 14, 11, 12][j] }; });
  g.views = [{ state: 'frozen', ySplit: 2, zoomScale: 85, showGridLines: false }];
  g.pageSetup = { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9 };

  // 분양가 (상한제)
  T(pr, `분양가 산정 — 분양가상한제 (최신 고시 기본형건축비)`);
  const P = [
    ['택지비(주거분)', '공급가격*(1-근생비율)'],
    ['법정택지이자', 'B3*법정이자율*인허가기간/12'],
    ['취등록세', 'B3*상한_취득세'],
    ['재산세', 'B3*재산세율'],
    ['택지비 가산', 'B3*택지가산률'],
    ['말뚝·흙막이', '공사비총액*(말뚝률+흙막이률)'],
    ['지역난방부담금', '지역난방_m2*용적면적'],
    ['택지비 계', 'SUM(B3:B9)'],
    ['기본형건축비(지상)', '용적면적*(1-근생비율)*기본형_지상'],
    ['기본형건축비(지하)', '지하면적*기본형_지상*기본형_지하비'],
    ['건축비 가산비', '(B11+B12)*건축가산률'],
    ['상한금액', 'B10+B11+B12+B13'],
    ['상한 분양가(천원/평)', 'B14/주거평'],
    ['시장 수용가 = 시세×반영률', 'MIN(B15,시세*시세반영률)'],
    ['참고: 시세×반영률', '시세*시세반영률'],
    ['분양가 제약요인', 'IF(ISNUMBER(분양가입력),"직접 입력",IF(B15<=B17,"상한제","시세"))'],
  ];
  P.forEach(([lab, f], i) => {
    const rr = 3 + i; pr.getCell(rr, 1).value = lab; st(pr.getCell(rr, 1), { b: [10, 14, 15, 16].includes(rr), fill: rr === 16 ? LB : null });
    pr.getCell(rr, 2).value = { formula: f }; st(pr.getCell(rr, 2), { al: 'right', fmt: '#,##0', b: rr === 16, color: rr === 16 ? OR : 'FF262626' });
  });
  pr.getCell('A16').value = '자동 분양가 = MIN(상한, 시세×85%)';
  pr.columns = [{ width: 32 }, { width: 18 }];

  buildPLCF(wb, S, A, LAYOUT);
  buildDesign(ds, S, A, LAYOUT);

  // 민감도 (엔진 계산값)
  const base = run(A);
  T(sn, '민감도 — 이익률 (엔진 계산값: 가정 시트를 고치면 이 표는 바뀌지 않습니다)');
  const grid = (r0, head, xs, ys, setx, sety, fx, fy, Lf) => {
    sn.getCell(r0, 1).value = head; st(sn.getCell(r0, 1), { b: true, fill: NAVY, color: 'FFFFFFFF', al: 'center' });
    xs.forEach((x, j) => { sn.getCell(r0, 2 + j).value = x; st(sn.getCell(r0, 2 + j), { b: true, fill: NAVY, color: 'FFFFFFFF', al: 'center', fmt: fx }); });
    ys.forEach((y, i) => {
      sn.getCell(r0 + 1 + i, 1).value = y; st(sn.getCell(r0 + 1 + i, 1), { b: true, fill: LB, al: 'center', fmt: fy });
      xs.forEach((x, j) => {
        const b = Object.assign({}, A); setx(b, x); sety(b, y);
        const v = run(b, Lf ? Lf(b, y) : null).이익률, ok = v >= A.목표이익률;
        const c = sn.getCell(r0 + 1 + i, 2 + j); c.value = v; st(c, { b: ok, fill: ok ? GO : null, al: 'center', fmt: '0.0%' });
      });
    });
  };
  const p0 = Math.round(base.price / 100) * 100, prices = [-2000, -1000, 0, 1000, 2000].map(x => p0 + x);
  grid(3, '토지가(공급가 대비) ＼ 분양 평당가(천원)', prices, [0.8, 0.9, 1.0, 1.1, 1.2, 1.3], (b, x) => b.분양가입력 = x, () => {}, '#,##0', '0%', (b, y) => A.공급가격 * y);
  grid(12, '평당 공사비(천원) ＼ 분양 평당가(천원)', prices, [4500, 5000, 5500, 6000, 6500], (b, x) => b.분양가입력 = x, (b, y) => b.공사비평당 = y, '#,##0', '#,##0');
  sn.getColumn(1).width = 36; for (let j = 2; j <= 6; j++) sn.getColumn(j).width = 12;

  // 요약
  T(sum, `${S.title} — 택지 투자검토 요약 (${S.date})`, 14);
  sum.getCell('A2').value = '수치 칸은 사업수지·가정 시트와 연동됩니다. 손익분기·목표 토지가와 민감도는 작성 시점 엔진 계산값입니다.'; sum.getCell('A2').font = { name: F, size: 9, color: { argb: 'FF595959' } };
  const be = solveL(A, 0), tg = solveL(A, A.목표이익률);
  const won = v => v == null ? '산출 불가' : Math.round(v / 1e5).toLocaleString() + '억원 (공급가 대비 ' + Math.round(v / A.공급가격 * 100) + '%)';
  const SR = [
    ['투자 판정', { formula: `IF(${PLN}!E82-${PLN}!E26<0,"투자 보류 (상가 제외 이익 음수)",IF(${PLN}!F82>=목표이익률,"Go","No-go (이익률 "&TEXT(목표이익률,"0%")&" 미달)"))` }, 'hl'],
    ['매출 / 비용 / 사업이익', { formula: `TEXT(${PLN}!E27/100000,"#,##0")&"억 / "&TEXT(${PLN}!E81/100000,"#,##0")&"억 / "&TEXT(${PLN}!E82/100000,"#,##0")&"억"` }],
    ['이익률 / ROE', { formula: `TEXT(${PLN}!F82,"0.0%")&" / "&TEXT(${PLN}!E82/적용Equity,"0.0%")&" (Equity IRR "&TEXT(${PLN}!B108,"0.0%")&")"` }, 'hl'],
    ['적용 분양 평당가', { formula: `TEXT(적용분양가/10,"#,##0")&"만원 ("&'분양가'!B18&") · 상한 "&TEXT('분양가'!B15/10,"#,##0")&"만원 / 시세×85% "&TEXT('분양가'!B17/10,"#,##0")&"만원"` }],
    ['공사비', { formula: `TEXT(공사비평당/10,"#,##0")&"만원/평 × 연면적 "&TEXT(연면적평,"#,##0")&"평 = "&TEXT(공사비총액/100000,"#,##0")&"억"` }],
    ['기타비 검산', { formula: `TEXT((${PLN}!E81-${PLN}!E32-${PLN}!E34)/(${PLN}!E32+${PLN}!E34),"0.0%")&" → "&IF((${PLN}!E81-${PLN}!E32-${PLN}!E34)/(${PLN}!E32+${PLN}!E34)>기타비기준,"28% 초과","28% 미만")` }],
    ['Equity', { formula: `TEXT(적용Equity/100000,"#,##0.0")&"억 · "&IF(EqNeed>EqIn,"기본값 대비 "&TEXT((EqNeed-EqIn)/100000,"#,##0.0")&"억 추가 필요","기본값으로 충분")` }],
    ['일정', { formula: `"인허가 "&인허가기간&"개월 → 착공·분양(분양기간 "&분양기간&"개월) → 공사 "&공기&"개월 → 준공 "&TEXT(EDATE(계약일,준공m),"yyyy.mm")` }],
    ['손익분기 토지가', won(be)],
    ['목표이익(' + Math.round(A.목표이익률 * 100) + '%) 최대 토지가', won(tg)],
  ].concat((S.summary || []).map(x => [x[0], x[1], x[2] ? 'hl' : null]));
  SR.forEach(([k, v, h], i) => {
    const rr = 4 + i; sum.getCell(rr, 1).value = k; st(sum.getCell(rr, 1), { b: true, fill: LB, al: 'center' });
    sum.getCell(rr, 2).value = v; st(sum.getCell(rr, 2), { b: !!h, color: h ? OR : 'FF262626' });
    sum.getRow(rr).height = (typeof v === 'string' && v.length > 70) ? 34 : 22;
  });
  const sr = 4 + SR.length + 1;
  sum.getCell(sr, 1).value = '출처'; sum.getCell(sr, 1).font = { name: F, bold: true, size: 9 };
  (S.sources || []).forEach((x, j) => { const c = sum.getCell(sr + 1 + j, 1); c.value = '· ' + x; c.font = { name: F, size: 9, color: { argb: 'FF595959' } }; });
  sum.columns = [{ width: 26 }, { width: 110 }];
  return wb;
}

async function exportFs(id) {
  const FS = root.FS || {}; let S = FS[id]; if (typeof S === 'string') S = FS[S]; if (!S) throw new Error('분석 자료가 없습니다');
  const ExcelJS = await root.fsLoadLib(EXCELJS, 'ExcelJS');
  if (!root.fsLayout) root.fsLayout = await fetch('data/fs/layout.json?v=20261112').then(r => { if (!r.ok) throw new Error('양식 파일을 불러오지 못했습니다'); return r.json(); });
  const buf = await build(ExcelJS, S, root.fsLayout).xlsx.writeBuffer();
  root.fsDownload(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), S.name || 'FS.xlsx');
}
const api = { derive, run, solveL, build, exportFs };
if (typeof module !== 'undefined' && module.exports) module.exports = api;
else { root.fsEngine = api; root.exportFs = exportFs; }
})(typeof window !== 'undefined' ? window : globalThis);
