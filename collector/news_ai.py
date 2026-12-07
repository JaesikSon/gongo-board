"""AI 뉴스 검색: 기관 게시판·온비드·LH 수집에서 빠지는 공공 부지 매각·개발 공모를 뉴스로 찾아 보충한다.

- 하루 1회(그날 첫 수집)만 Claude 웹 검색을 돌린다. 나머지 수집에서는 직전 결과를 그대로 쓴다.
- 검색 결과에 실제로 나온 URL만 인정한다(지어낸 링크 차단).
- 이미 다른 경로로 수집된 공고와 겹치면 넣지 않는다.
- GitHub Secrets 의 ANTHROPIC_API_KEY 가 있어야 동작한다.
"""
from __future__ import annotations

import hashlib
import json
import re
from datetime import datetime, timedelta
from pathlib import Path

from common import SMALL_USE_RX, dev_category, env, org_type, sido_of

NAME = "AI 뉴스 검색"
API_URL = "https://api.anthropic.com/v1/messages"
STATE = Path(__file__).resolve().parent.parent / "site" / "data" / "news_ai_state.json"
KEEP_DAYS = 45   # 마감일 없는 뉴스 공고는 게시 후 45일까지 표시

PROMPT = """오늘은 {today}이다. 한국 웹 뉴스와 기관 홈페이지를 검색해서, 최근 {days}일 안에 공고·발표된
'공공이 파는 개발용 부지' 공고를 찾아라.

대상:
- 지자체·공공기관·공기업이 내놓은 부지 매각 공고, 민간사업자(민관합동) 개발 공모, 공공택지 용지 공급 공고
- 예: 시청사·공공청사 이전 부지 개발 공모, 역세권·철도부지 개발 공모, 국공유지 매각, 공동주택·주상복합·상업·업무 용지 공급
- 전국 대상이지만 수도권(서울·경기·인천)을 우선해서 빠짐없이 찾는다.

제외:
- 아파트·오피스텔 분양(청약), 임대주택 입주자 모집, 단순 계획 발표·검토 단계(공고나 공모가 아직 안 난 것)
- 소규모(대지 1,000㎡ 미만) 자투리 땅, 농지·임야 매각, 단독주택·근린생활시설·주차장·주유소·종교용지만 있는 공고
- 사업자 선정 결과 발표만 있는 기사

검색어 예: 부지 매각 공고, 민간사업자 공모, 개발사업 공모 공고, 용지 공급 공고, 시청사 부지 공모, 역세권 개발 공모

출력: 설명 없이 JSON 배열만. 찾지 못하면 [].
각 항목 형식:
{{"title": "공고명(기관 공식 명칭에 가깝게)", "org": "공고 기관", "sido": "서울/경기/인천/부산 등 광역 지역",
 "addr": "대상지 주소(알면)", "area_m2": 대지면적 숫자(㎡, 모르면 null), "posted": "공고일 YYYY-MM-DD(모르면 기사일)",
 "end": "신청 마감일 YYYY-MM-DD(모르면 \\"\\")", "url": "공고 원문 또는 기사 URL(검색 결과에 실제로 나온 주소만)",
 "memo": "핵심 조건 한 줄(평가방식·일정 등)"}}
"""


def _norm_tokens(t: str) -> set[str]:
    stop = {"공고", "공모", "사업", "사업자", "민간", "모집", "부지", "개발", "조성", "조성사업", "개발사업", "용지", "공급", "매각", "안내"}
    return {w for w in re.findall(r"[가-힣A-Za-z0-9]{2,}", t or "") if w not in stop}


def _dup(rec: dict, existing: list[dict]) -> bool:
    a = _norm_tokens(rec["title"])
    if not a:
        return False
    for r in existing:
        if r.get("src") == NAME:
            continue
        b = _norm_tokens(r.get("title", ""))
        hit = sum(1 for x in a if any(x in y or y in x for y in b))   # '검단' ↔ '인천검단' 도 같은 말로 봄
        if b and hit / min(len(a), len(b)) >= 0.6:
            return True
    return False


def call(key: str, model: str, prompt: str) -> tuple[str, set[str]]:
    """웹 검색 도구로 Claude 호출. (최종 텍스트, 검색 결과에 나온 URL 집합)"""
    import requests
    tools = [{"type": "web_search_20250305", "name": "web_search", "max_uses": int(env("NEWS_AI_SEARCHES", "12")),
              "user_location": {"type": "approximate", "country": "KR", "timezone": "Asia/Seoul"}}]
    messages = [{"role": "user", "content": prompt}]
    blocks: list[dict] = []
    for _ in range(5):   # 검색이 길면 pause_turn 으로 끊겨 오므로 이어서 요청
        r = requests.post(API_URL, timeout=300, headers={
            "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json"},
            json={"model": model, "max_tokens": 8000, "tools": tools, "messages": messages})
        if r.status_code != 200:
            raise RuntimeError(f"API {r.status_code}: {r.text[:200]}")
        d = r.json()
        blocks.extend(d.get("content") or [])
        if d.get("stop_reason") != "pause_turn":
            break
        messages = [{"role": "user", "content": prompt}, {"role": "assistant", "content": d.get("content")}]
    urls: set[str] = set()
    last = -1
    for i, b in enumerate(blocks):
        if b.get("type") == "web_search_tool_result":
            last = i
            for c in (b.get("content") or []) if isinstance(b.get("content"), list) else []:
                if c.get("url"):
                    urls.add(c["url"])
        for c in b.get("citations") or []:
            if c.get("url"):
                urls.add(c["url"])
    if last < 0:
        raise RuntimeError("웹 검색이 실행되지 않음")
    text = "".join(b.get("text", "") for b in blocks[last + 1:] if b.get("type") == "text")
    return text, urls


def parse(text: str, urls: set[str], today: str, days: int) -> list[dict]:
    m = re.search(r"\[[\s\S]*\]", text or "")
    if not m:
        return []
    try:
        arr = json.loads(m.group(0))
    except Exception:  # noqa: BLE001
        return []
    since = (datetime.strptime(today, "%Y-%m-%d") - timedelta(days=days + 7)).strftime("%Y-%m-%d")
    out = []
    norm = lambda u: (u or "").split("#")[0].rstrip("/")  # noqa: E731
    known = {norm(u) for u in urls}
    for x in arr if isinstance(arr, list) else []:
        if not isinstance(x, dict):
            continue
        title, url = str(x.get("title") or "").strip(), str(x.get("url") or "").strip()
        if len(title) < 6 or not url.startswith("http") or norm(url) not in known:
            continue   # 검색 결과에 없던 링크는 버림
        posted = str(x.get("posted") or "")[:10]
        if not re.match(r"\d{4}-\d{2}-\d{2}$", posted) or posted < since or posted > today:
            continue
        end = str(x.get("end") or "")[:16]
        if end and (not re.match(r"\d{4}-\d{2}-\d{2}", end) or end[:10] < today):
            continue   # 이미 마감
        org = str(x.get("org") or "").strip()[:60]
        try:
            area = float(x.get("area_m2")) if x.get("area_m2") not in (None, "") else None
        except (TypeError, ValueError):
            area = None
        if area is not None and area < 1000:
            continue
        if SMALL_USE_RX.search(title) and not dev_category(title):
            continue   # 단독주택·근린생활시설 용지 등 소규모 용도만 있는 공고
        sido = str(x.get("sido") or "").strip()[:10] or sido_of(org, title)
        nid = hashlib.md5(f"{org}|{title}".encode()).hexdigest()[:12]
        out.append({
            "id": f"news:{nid}", "src": NAME, "kind": "공고", "title": title[:200], "org": org or NAME,
            "ot": org_type(org) or "기타공공", "sido": sido, "addr": str(x.get("addr") or "")[:120], "prpt": "", "usage": "",
            "status": "뉴스 확인", "posted": posted, "end": end, "url": url,
            "area": area, "cat": dev_category(title) or "", "zone": "", "memo": str(x.get("memo") or "")[:200],
        })
    return out


def _state() -> dict:
    try:
        return json.loads(STATE.read_text(encoding="utf-8"))
    except Exception:  # noqa: BLE001
        return {}


def collect(existing: list[dict], prev_items: dict, now: datetime, log=print, caller=call) -> dict:
    today = now.strftime("%Y-%m-%d")
    cutoff = (now - timedelta(days=KEEP_DAYS)).strftime("%Y-%m-%d")
    kept = [r for r in prev_items.values() if r.get("src") == NAME
            and ((r.get("end") or "")[:10] >= today if r.get("end") else (r.get("posted") or "") >= cutoff)]
    st = _state()
    key = env("ANTHROPIC_API_KEY")
    if not key:
        return {"records": kept, "status": {"name": NAME, "ok": True, "count": len(kept), "message": "ANTHROPIC_API_KEY 미설정 — 건너뜀"}}
    if st.get("last") == today and env("NEWS_AI_FORCE", "") == "":
        return {"records": kept, "status": {"name": NAME, "ok": True, "count": len(kept),
                                            "message": f"오늘 검색 완료({st.get('at', '')}) · {len(kept)}건 유지 · 다음 검색은 내일 첫 수집"}}
    days = int(env("NEWS_AI_DAYS", "14"))
    model = env("NEWS_AI_MODEL", env("AI_MODEL", "claude-sonnet-5-5"))
    try:
        text, urls = caller(key, model, PROMPT.format(today=today, days=days))
        found = parse(text, urls, today, days)
    except Exception as e:  # noqa: BLE001
        log(f"  {NAME} 실패: {e}")
        return {"records": kept, "status": {"name": NAME, "ok": False, "count": len(kept),
                                            "message": f"검색 실패: {str(e)[:150]} · 이전 {len(kept)}건 유지"}}
    new = [r for r in found if not _dup(r, existing)]
    by_id = {r["id"]: r for r in kept}
    by_id.update({r["id"]: r for r in new})
    STATE.parent.mkdir(parents=True, exist_ok=True)
    STATE.write_text(json.dumps({"last": today, "at": now.strftime("%H:%M"), "found": len(found), "added": len(new)}, ensure_ascii=False), encoding="utf-8")
    recs = list(by_id.values())
    return {"records": recs, "status": {"name": NAME, "ok": True, "count": len(recs),
                                        "message": f"뉴스 검색 {len(found)}건 중 기존 수집과 겹치지 않는 {len(new)}건 추가 · 표시 {len(recs)}건"}}
