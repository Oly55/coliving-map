/**
 * 코리빙 지도 API — '코리빙 자산 DB' 구글 시트를 읽어 지도 페이지(github.com/Oly55/coliving-map)에 JSON으로 전달
 *
 * 스크립트 속성(프로젝트 설정 > 스크립트 속성)
 *   map_passcode   지도 비밀번호
 *   KAKAO_REST_KEY 카카오 REST API 키(주소 → 좌표 변환용, 물류 지도 API와 같은 키 사용 가능)
 *   KAKAO_JS_KEY   카카오 JavaScript 키(지도 표시용, 비밀번호가 맞을 때만 전달)
 *
 * 배포: 배포 > 새 배포 > 유형 '웹 앱' > 실행 사용자 '나' · 액세스 권한 '모든 사용자'
 * 좌표: 접속할 때마다 새 주소 15건씩 변환, 나머지는 setupTrigger()로 만든 매시간 트리거가 변환
 * 틀린 좌표: 시트의 숨김 탭 '_좌표캐시'에서 위도·경도를 고치고 출처를 manual로 적으면 고정
 */

var SHEET_ID = '1WmyAQwhPLp5BJN3AMGSSZslrMrlyrySMvFzmncvE3kU';
var CACHE_TAB = '_좌표캐시';
var CACHE_HEAD = ['주소키', '위도', '경도', '출처', '정확도', '갱신일', '원주소'];
var TABS = [
  { key: 'db', name: '코리빙 DB', addr: ['Address'], prefix: '' },
  { key: 'cand', name: '신규 후보', addr: ['주소(보도 기준)', '주소'], prefix: '' },
  { key: 'ysh', name: '청년안심주택 현황', addr: ['위치'], prefix: '서울 ' }
];
var PER_REQUEST = 15;     // 접속 한 번에 새로 변환할 주소 수
var PER_TRIGGER = 250;    // 매시간 트리거 한 번에 변환할 주소 수
var RETRY_DAYS = 7;       // 변환 실패 주소를 다시 시도하기까지 기다리는 날

function doGet(e) {
  var p = (e && e.parameter) || {};
  var props = PropertiesService.getScriptProperties();
  var pass = props.getProperty('map_passcode');
  if (!pass) return json_({ ok: false, message: '스크립트 속성 map_passcode가 비어 있습니다.' });
  if (String(p.k || '') !== pass) return json_({ ok: false, message: '비밀번호가 맞지 않습니다.' });

  var ss = SpreadsheetApp.openById(SHEET_ID);
  var cache = loadCache_(ss);
  var budget = { n: PER_REQUEST };
  var out = {
    ok: true,
    generatedAt: Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyy.MM.dd HH:mm'),
    kakaoJsKey: props.getProperty('KAKAO_JS_KEY') || ''
  };
  TABS.forEach(function (t) { out[t.key] = readTab_(ss, t, cache, budget); });
  saveCache_(ss, cache);
  out.pendingGeo = TABS.reduce(function (a, t) { return a + (out[t.key] ? out[t.key].pending : 0); }, 0);
  try { out.news = news_(); } catch (err) { out.news = []; }
  return json_(out);
}

function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

/* ---------- 시트 읽기 ---------- */
function readTab_(ss, t, cache, budget) {
  var sh = ss.getSheetByName(t.name);
  if (!sh) return { headers: [], rows: [], pending: 0, missing: true };
  var vals = sh.getDataRange().getDisplayValues();
  if (!vals.length) return { headers: [], rows: [], pending: 0 };
  var headers = vals[0].map(function (h) { return String(h).trim(); });
  // 시트 맨 오른쪽의 빈 머리글 열은 잘라 냄
  var last = headers.length;
  while (last > 0 && !headers[last - 1]) last--;
  headers = headers.slice(0, last);
  var ai = -1;
  t.addr.forEach(function (n) { if (ai < 0) ai = headers.indexOf(n); });
  var rows = [], pending = 0;
  for (var i = 1; i < vals.length; i++) {
    var v = vals[i].slice(0, last);
    if (!String(v[0] || '').trim()) continue;
    var row = { r: i + 1, v: v };
    var raw = ai >= 0 ? String(v[ai] || '').trim() : '';
    if (raw) {
      var c = geo_(t.prefix + raw, cache, budget);
      if (c && c.lat) { row.lat = c.lat; row.lng = c.lng; row.geo = c.src; row.prec = c.prec; }
      else if (!c) pending++;
    }
    rows.push(row);
  }
  return { headers: headers, rows: rows, pending: pending, sheet: t.name };
}

/* ---------- 주소 → 좌표 ---------- */
// 시트 주소를 카카오 검색용 후보로 정리: 괄호 안 내용은 두 번째 후보로, '일대·일원·외 N필지' 등은 제거
function candidates_(raw) {
  var s = String(raw || '').replace(/\s+/g, ' ').trim();
  var inParen = [];
  s = s.replace(/\(([^)]*)\)/g, function (m, x) { inParen.push(x); return ' '; });
  var tidy = function (x) {
    return String(x || '')
      .replace(/(일대|일원|인근|부근)(?=\s|$)/g, ' ')
      .replace(/(\d)\s*외\s*\d*\s*(개\s*)?(필지)?/g, '$1 ')
      .replace(/번지/g, ' ')
      .replace(/[·,]/g, ' ')
      .replace(/\s+/g, ' ').trim();
  };
  var main = tidy(s);
  var head = (main.match(/^(서울|서울특별시|부산|인천|경기|제주|강원|[가-힣]+(특별시|광역시|특별자치시|특별자치도|도))\s+[가-힣]+(구|시|군)/) || [''])[0];
  var list = [{ q: main, kind: 'address' }];
  inParen.forEach(function (x) {
    x = tidy(x);
    if (!x) return;
    var road = /(로|길)\s*\d/.test(x), lot = /(동|가|리)\s*\d/.test(x);
    if (road || lot) list.push({ q: (head && x.indexOf(head) < 0 ? head + ' ' : '') + x, kind: 'address' });
    else list.push({ q: (head ? head + ' ' : '') + x.replace(/역$/, '역'), kind: 'keyword' });
  });
  list.push({ q: main, kind: 'keyword' });
  return list.filter(function (c) { return c.q && c.q.length > 3; });
}

function keyOf_(raw) { return String(raw || '').replace(/\s+/g, ' ').trim(); }

function geo_(raw, cache, budget) {
  var key = keyOf_(raw);
  var hit = cache.map[key];
  if (hit) {
    if (hit.src === 'fail') {
      var age = (Date.now() - new Date(hit.date).getTime()) / 86400000;
      if (!(age > RETRY_DAYS) || budget.n <= 0) return { lat: null };
    } else return hit;
  }
  if (budget.n <= 0) return null;
  budget.n--;
  var res = lookup_(key);
  var rec = res ? { key: key, lat: res.lat, lng: res.lng, src: res.src, prec: res.prec, date: today_(), raw: raw }
                : { key: key, lat: null, lng: null, src: 'fail', prec: '', date: today_(), raw: raw };
  cache.map[key] = rec;
  cache.dirty = true;
  return rec.lat ? rec : { lat: null };
}

// 지번·도로명으로 정확히 찾은 결과를 우선하고, 동 단위·장소 검색 결과는 다른 후보가 모두 안 될 때만 씀
function lookup_(q) {
  var cands = candidates_(q), rough = null;
  for (var i = 0; i < cands.length; i++) {
    var c = cands[i];
    var doc = kakao_(c.kind === 'address' ? 'address' : 'keyword', c.q);
    if (!doc) continue;
    var hit = { lat: Number(doc.y), lng: Number(doc.x), src: 'kakao-' + c.kind };
    if (c.kind === 'address' && doc.address_type !== 'REGION') { hit.prec = '지번·도로명'; return hit; }
    hit.prec = c.kind === 'keyword' ? '장소 검색(근사)' : '동 단위(근사)';
    if (!rough || (rough.src === 'kakao-keyword' && c.kind === 'address')) rough = hit;
  }
  return rough;
}

function kakao_(path, q) {
  var key = PropertiesService.getScriptProperties().getProperty('KAKAO_REST_KEY');
  if (!key) throw new Error('스크립트 속성 KAKAO_REST_KEY가 비어 있습니다.');
  var url = 'https://dapi.kakao.com/v2/local/search/' + path + '.json?size=1&query=' + encodeURIComponent(q);
  var r = UrlFetchApp.fetch(url, { headers: { Authorization: 'KakaoAK ' + key }, muteHttpExceptions: true });
  if (r.getResponseCode() !== 200) return null;
  var d = JSON.parse(r.getContentText());
  return d && d.documents && d.documents.length ? d.documents[0] : null;
}

function today_() { return Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyy-MM-dd'); }

/* ---------- 좌표 캐시(숨김 탭) ---------- */
function loadCache_(ss) {
  var sh = ss.getSheetByName(CACHE_TAB);
  if (!sh) {
    sh = ss.insertSheet(CACHE_TAB);
    sh.getRange(1, 1, 1, CACHE_HEAD.length).setValues([CACHE_HEAD]).setFontWeight('bold');
    sh.setFrozenRows(1);
    sh.hideSheet();
  }
  var vals = sh.getDataRange().getValues(), map = {};
  for (var i = 1; i < vals.length; i++) {
    var v = vals[i];
    if (!v[0]) continue;
    map[String(v[0])] = { key: String(v[0]), lat: v[1] === '' ? null : Number(v[1]), lng: v[2] === '' ? null : Number(v[2]),
      src: String(v[3] || ''), prec: String(v[4] || (String(v[3]) === 'manual' ? '수동 입력' : '')), date: v[5] instanceof Date ? Utilities.formatDate(v[5], 'Asia/Seoul', 'yyyy-MM-dd') : String(v[5] || ''), raw: String(v[6] || '') };
  }
  return { sheet: sh, map: map, dirty: false };
}

function saveCache_(ss, cache) {
  if (!cache.dirty) return;
  var keys = Object.keys(cache.map);
  var rows = keys.map(function (k) { var c = cache.map[k]; return [c.key, c.lat == null ? '' : c.lat, c.lng == null ? '' : c.lng, c.src, c.prec || '', c.date, c.raw || '']; });
  var sh = cache.sheet;
  sh.getRange(2, 1, Math.max(sh.getLastRow() - 1, 1), CACHE_HEAD.length).clearContent();
  if (rows.length) sh.getRange(2, 1, rows.length, CACHE_HEAD.length).setValues(rows);
  cache.dirty = false;
}

/* ---------- 매시간 좌표 변환 ---------- */
function geocodeAll() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return;
  try {
    var ss = SpreadsheetApp.openById(SHEET_ID);
    var cache = loadCache_(ss);
    var budget = { n: PER_TRIGGER };
    TABS.forEach(function (t) { readTab_(ss, t, cache, budget); });
    saveCache_(ss, cache);
  } finally { lock.releaseLock(); }
}

// 한 번만 실행: 매시간 geocodeAll 트리거 설치(이미 있으면 다시 만들지 않음)
function setupTrigger() {
  var has = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'geocodeAll'; });
  if (!has) ScriptApp.newTrigger('geocodeAll').timeBased().everyHours(1).create();
  geocodeAll();
}

/* ---------- 기사(구글 뉴스, 최근 30일, 3시간 캐시) ---------- */
function news_() {
  var c = CacheService.getScriptCache();
  var hit = c.get('news_v1');
  if (hit) return JSON.parse(hit);
  var q = '(코리빙 OR 임대형기숙사 OR 청년안심주택 OR 기업형임대주택 OR 맹그로브 OR 셰어하우스) when:30d';
  var url = 'https://news.google.com/rss/search?q=' + encodeURIComponent(q) + '&hl=ko&gl=KR&ceid=KR:ko';
  var r = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
  if (r.getResponseCode() !== 200) return [];
  var items = XmlService.parse(r.getContentText()).getRootElement().getChild('channel').getChildren('item');
  var seen = {}, out = [];
  items.forEach(function (it) {
    var title = it.getChildText('title') || '', link = it.getChildText('link') || '';
    var srcEl = it.getChild('source'), src = srcEl ? srcEl.getText() : '';
    if (src && title.slice(-(src.length + 3)) === ' - ' + src) title = title.slice(0, -(src.length + 3));
    var norm = title.replace(/\s+/g, '');
    if (seen[norm]) return;
    seen[norm] = 1;
    var d = new Date(it.getChildText('pubDate'));
    var cat = /매각|매입|인수|투자|펀드|리츠|JV|조성|출자|지분/.test(title) ? '거래·투자'
      : /착공|준공|인허가|개발|공급|건축|분양|사업|부지/.test(title) ? '개발·공급' : '운영·시장';
    out.push({ title: title, link: link, src: src, date: Utilities.formatDate(d, 'Asia/Seoul', 'yy.MM.dd'), ts: d.getTime(), cat: cat });
  });
  out.sort(function (a, b) { return b.ts - a.ts; });
  out = out.slice(0, 60);
  try { c.put('news_v1', JSON.stringify(out), 3 * 3600); } catch (e) { /* 캐시 크기 초과 무시 */ }
  return out;
}

/* ---------- 점검용: 편집기에서 실행해 주소 변환 결과 확인 ---------- */
function testGeocode() {
  ['서울 성동구 도선동 39-2 일대 (왕십리로 314)', '서울 중구 황학동 (신당역 인근)', '서울 용산구 한강로2가 2-350 외66', '서울특별시 서대문구 신촌로 35 (창천동 502-11 일원)']
    .forEach(function (a) { Logger.log(a + ' → ' + JSON.stringify(candidates_(a)) + ' → ' + JSON.stringify(lookup_(a))); });
}
