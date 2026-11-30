/* 코리빙 지도 — 코리빙 DB / 신규 후보 / 청년안심주택 현황 (카카오맵). 물류센터 지도(oly55.github.io/logistics-map)와 같은 구조 */
(function () {
  'use strict';

  var CFG = window.MAP_CONFIG || {};
  var PW_KEY = 'cmap_pw_v1';
  var PAGE = 200;

  // 공급 구분(시트 값 그대로) → 원 색
  var STATUS = [
    { k: '운영', c: '#3354c4' },
    { k: '신규 준공', c: '#1f7a4d' },
    { k: '파이프라인(공사중)', c: '#d4682a' },
    { k: '파이프라인(계획)', c: '#a26a00' },
    { k: '상태 미기재', c: '#9aa3b2' }
  ];
  var STATUS_C = {}; STATUS.forEach(function (s) { STATUS_C[s.k] = s.c; });
  var TYPE_C = { '임대주택': '#2747a8', '숙박시설': '#c8302f', '미분류': '#9aa3b2' };
  var REC = ['편입 권고', '확인 필요', '편입 완료', '제외'];
  var REC_ON = { '편입 권고': true, '확인 필요': true, '편입 완료': false, '제외': false };
  var UNIT_CHIPS = [0, 100, 300, 500, 1000];
  var GHOST_OF = { db: 'cand', cand: 'db', ysh: 'db' };
  var GHOST_ON = { db: false, cand: true, ysh: true };
  var TAB_NAME = { db: '코리빙 DB', cand: '신규 후보', ysh: '청년안심주택' };
  // 운영사 표기를 브랜드·그룹 단위로 묶는 규칙(위에서부터 먼저 맞는 것 적용). 새 운영사가 생기면 여기에 한 줄 추가
  var OP_GROUPS = [
    [/MGRV|맹그로브/i, 'MGRV(맹그로브)'],
    [/홈즈/, '홈즈컴퍼니'],
    [/위브리빙|weave/i, '위브리빙'],
    [/로컬스티치/, '로컬스티치'],
    [/트러스테이/, '트러스테이'],
    [/SK\s*디앤디|DDPS|디앤디프라퍼티|에피소드|EPISODE/i, 'SK디앤디·DDPS(에피소드)'],
    [/KT/, 'KT에스테이트·KT리빙(리마크빌)'],
    [/아일라|ayla/i, '아일라애니웨어(아일라)'],
    [/우주프로퍼티|셀립/, '우주프로퍼티매니지먼트(셀립)'],
    [/코오롱|커먼타운|리베토/, '코오롱하우스비전(커먼타운)'],
    [/롯데|어바니엘|urbaniel/i, '롯데(어바니엘)'],
    [/신영|지웰홈스/, '신영에셋(지웰홈스)'],
    [/cove|코브/i, '코브(Cove)'],
    [/세이지움/, '세이지움'],
    [/에드가/, '에드가']
  ];
  function opGroup(raw) {
    var s = String(raw || '').trim();
    if (!s || s === '미확인' || s === '-') return '운영사 미기재';
    for (var i = 0; i < OP_GROUPS.length; i++) if (OP_GROUPS[i][0].test(s)) return OP_GROUPS[i][1];
    return s.replace(/\s*\(.*$/, '').trim() || s;
  }

  var S = {
    data: null, tab: 'db', map: null, dots: [], ghosts: [], info: null, limit: PAGE,
    sel: { db: null, cand: null, ysh: null },
    f: {
      db: { min: null, op: '', q: '', statuses: {}, types: {}, regions: {}, allRows: false, color: 'status', sort: 'units', dir: -1 },
      cand: { min: null, op: '', q: '', statuses: {}, types: {}, regions: {}, recs: {}, color: 'status', sort: 'units', dir: -1 },
      ysh: { min: null, op: '', q: '', statuses: {}, regions: {}, color: 'status', sort: 'units', dir: -1 }
    }
  };

  /* ---------------- 유틸 ---------------- */
  function $(id) { return document.getElementById(id); }
  function store(k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { /* 저장 불가 환경 */ } }
  function loadStore(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function num(v) { var n = parseFloat(String(v == null ? '' : v).replace(/[^0-9.\-]/g, '')); return isNaN(n) ? null : n; }
  function fmt(n) { return n == null ? '-' : Math.round(n).toLocaleString('ko-KR'); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function has(s) { s = String(s == null ? '' : s).trim(); return s !== '' && s !== '-' && s !== '미확인' && s !== '??'; }
  function clean(s) { return has(s) ? String(s).trim() : ''; }
  function index(headers) { var m = {}; headers.forEach(function (h, i) { h = String(h).trim(); if (m[h] === undefined) m[h] = i; }); return m; }
  function col(set, prefix) { for (var i = 0; i < set.headers.length; i++) if (set.headers[i].indexOf(prefix) === 0) return set.headers[i]; return prefix; }
  function g(set, row, name) { var i = set.ix[name]; return i === undefined ? '' : (row.v[i] == null ? '' : String(row.v[i])); }
  function hasXY(r) { return typeof r.lat === 'number' && typeof r.lng === 'number' && r.lat && r.lng; }
  function isUrl(s) { return /^https?:\/\/\S+$/.test(String(s || '').trim()); }
  function guOf(addr) {
    var a = String(addr || '');
    var m = /(?:서울|서울특별시)\s+([가-힣]+구)/.exec(a);
    if (m) return m[1];
    m = /^([가-힣]+?)(특별자치도|특별자치시|광역시|특별시|도)?\s/.exec(a);
    return m ? m[1].replace(/^(경기|인천|부산|제주|강원).*/, '$1') : '';
  }

  /* ---------------- 시작 ---------------- */
  function boot() {
    bindStatic();
    if (!CFG.apiUrl) { showGate('config.js에 apiUrl(Apps Script 웹 앱 주소)이 비어 있습니다.'); return; }
    var saved = loadStore(PW_KEY);
    if (saved) unlock(saved, true); else showGate('');
  }
  function bindStatic() {
    $('gateForm').addEventListener('submit', function (e) { e.preventDefault(); unlock($('pw').value, false); });
    $('logout').addEventListener('click', function () { store(PW_KEY, null); location.reload(); });
    Array.prototype.forEach.call(document.querySelectorAll('.tab'), function (b) {
      b.addEventListener('click', function () { switchTab(b.getAttribute('data-tab')); });
    });
    $('more').addEventListener('click', function () { S.limit += PAGE; renderList(filtered()); });
  }
  function showGate(msg) {
    $('gate').hidden = false;
    $('gateErr').textContent = msg || '';
    setTimeout(function () { try { $('pw').focus(); } catch (e) { /* noop */ } }, 50);
  }
  function unlock(pw, silent) {
    if (!pw) return;
    $('go').disabled = true;
    $('gateErr').textContent = silent ? '' : '불러오는 중…';
    var url = CFG.apiUrl + (CFG.apiUrl.indexOf('?') >= 0 ? '&' : '?') + 'k=' + encodeURIComponent(pw) + '&t=' + Date.now();
    fetch(url, { redirect: 'follow' }).then(function (r) { return r.json(); }).then(function (d) {
      $('go').disabled = false;
      if (!d || !d.ok) {
        if (silent) store(PW_KEY, null);
        showGate((d && d.message) || '데이터를 불러오지 못했습니다.');
        return;
      }
      if (!silent && $('remember').checked) store(PW_KEY, pw);
      $('gate').hidden = true;
      start(d);
    }).catch(function (err) {
      $('go').disabled = false;
      showGate('서버에 연결하지 못했습니다. (' + (err && err.message ? err.message : err) + ')');
    });
  }
  function start(d) {
    prep(d);
    renderNews(d.news || []);
    S.kakaoKey = CFG.kakaoKey || d.kakaoJsKey || '';
    loadKakao(function () { initMap(); switchTab(S.tab); });
  }
  window.__colivingStart = start;   // 로컬 점검용

  function loadKakao(cb) {
    if (window.kakao && window.kakao.maps && window.kakao.maps.Map) { cb(); return; }
    if (!S.kakaoKey) { fatal('카카오 JavaScript 키가 없습니다. Apps Script 스크립트 속성 KAKAO_JS_KEY를 확인하세요.'); return; }
    var s = document.createElement('script');
    s.src = 'https://dapi.kakao.com/v2/maps/sdk.js?autoload=false&libraries=services&appkey=' + encodeURIComponent(S.kakaoKey);
    s.onload = function () { try { window.kakao.maps.load(cb); } catch (e) { fatal('카카오 지도를 불러오지 못했습니다. JavaScript 키와 사이트 도메인 등록을 확인하세요.'); } };
    s.onerror = function () { fatal('카카오 지도 스크립트를 불러오지 못했습니다.'); };
    document.head.appendChild(s);
  }
  function fatal(msg) { $('map').innerHTML = '<p class="empty" style="padding:24px">' + esc(msg) + '</p>'; }

  /* ---------------- 데이터 정리 ---------------- */
  function prep(d) {
    var D = d.db, C = d.cand, Y = d.ysh;
    [D, C, Y].forEach(function (set) { set.ix = index(set.headers || []); set.rows = set.rows || []; });
    var dbById = {}, candById = {};

    D.rows.forEach(function (r) {
      r.kind = 'db'; r.id = 'd' + r.r;
      r.key = clean(g(D, r, 'ID'));
      r.name = g(D, r, 'Name') || '(이름 없음)';
      r.units = num(g(D, r, 'Units')) || 0;
      r.status = clean(g(D, r, '공급 구분')) || '상태 미기재';
      r.type = clean(g(D, r, '자산 대분류')) || '미분류';
      r.sub = clean(g(D, r, '자산 세분류'));
      r.region = clean(g(D, r, '권역별 구분')) || '미기재';
      r.op = clean(g(D, r, '운영사'));
      r.opG = opGroup(r.op);
      r.addr = clean(g(D, r, 'Address'));
      r.incl = String(g(D, r, '집계 포함')).trim().toUpperCase() !== 'N';
      r.text = [r.key, r.name, r.op, g(D, r, 'Investors'), g(D, r, '매수자'), r.addr, g(D, r, 'Remarks'), r.region, r.sub, g(D, r, '시행사')].join(' ').toLowerCase();
      if (r.key) dbById[r.key] = r;
    });
    C.rows.forEach(function (r) {
      r.kind = 'cand'; r.id = 'c' + r.r;
      r.key = clean(g(C, r, '후보 ID'));
      r.name = g(C, r, '자산명') || '(이름 없음)';
      r.units = num(g(C, r, 'Units')) || 0;
      r.status = clean(g(C, r, '공급 구분')) || '상태 미기재';
      r.type = clean(g(C, r, '대분류')) || '미분류';
      r.sub = clean(g(C, r, '세분류'));
      r.addr = clean(g(C, r, col(C, '주소')));
      r.region = guOf(r.addr) || '미기재';
      r.op = clean(g(C, r, '운영사/브랜드'));
      r.opG = opGroup(r.op || (/(세이지움|에드가)/.exec(r.name) || [''])[0]);
      r.rec = clean(g(C, r, '편입 권고')) || '확인 필요';
      r.text = [r.key, r.name, r.op, g(C, r, '투자자/소유자'), r.addr, g(C, r, '비고'), g(C, r, '기존 DB와 관계'), r.region].join(' ').toLowerCase();
      if (r.key) candById[r.key] = r;
    });
    Y.rows.forEach(function (r) {
      r.kind = 'ysh'; r.id = 'y' + r.r;
      r.key = clean(g(Y, r, '연번'));
      r.units = num(g(Y, r, col(Y, '세대'))) || 0;
      r.status = clean(g(Y, r, '공급 구분')) || '상태 미기재';
      r.type = '임대주택';
      r.region = clean(g(Y, r, '자치구')) || '미기재';
      r.addr = '서울 ' + clean(g(Y, r, '위치'));
      r.linkTxt = clean(g(Y, r, 'DB/후보 연결'));
      var m = /DB ID\s*(\d+)/.exec(r.linkTxt), n = /후보\s*(N\d+)/.exec(r.linkTxt);
      r.link = m ? dbById[m[1]] : n ? candById[n[1]] : null;
      r.name = r.link ? r.link.name : '청년안심주택 ' + clean(g(Y, r, '위치')).replace(/\s*(외|일원).*$/, '');
      r.op = r.link ? r.link.op : '';
      r.opG = r.link ? r.link.opG : '운영사 미기재';
      if (r.link) { r.link.ysh = r; }
      r.text = [r.key, r.name, r.addr, g(Y, r, '지하철역'), r.region, r.linkTxt, g(Y, r, '추진단계')].join(' ').toLowerCase();
    });

    ['db', 'cand', 'ysh'].forEach(function (k) {
      var set = d[k], f = S.f[k], regs = {}, types = {};
      set.rows.forEach(function (r) { regs[r.region] = (regs[r.region] || 0) + 1; types[r.type] = 1; });
      set.regionList = Object.keys(regs).sort(function (a, b) { return a === '미기재' ? 1 : b === '미기재' ? -1 : regs[b] - regs[a] || a.localeCompare(b, 'ko'); });
      set.typeList = Object.keys(types).sort(function (a, b) { return a === '미분류' ? 1 : b === '미분류' ? -1 : a.localeCompare(b, 'ko'); });
      set.regionList.forEach(function (x) { f.regions[x] = true; });
      STATUS.forEach(function (s) { f.statuses[s.k] = true; });
      if (f.types) set.typeList.forEach(function (x) { f.types[x] = true; });
      if (f.recs) REC.forEach(function (x) { f.recs[x] = REC_ON[x]; });
    });
    S.data = d;
    $('stamp').textContent = '불러온 시각 ' + (d.generatedAt || '');
    S.pendingGeo = d.pendingGeo || 0;
  }

  /* ---------------- 지도 ---------------- */
  function initMap() {
    if (S.map) return;
    var k = window.kakao.maps;
    S.map = new k.Map($('map'), { center: new k.LatLng(37.545, 126.99), level: 8 });
    S.map.addControl(new k.ZoomControl(), k.ControlPosition.BOTTOMRIGHT);
    function setMapType(t) {
      S.map.setMapTypeId(t === 'sky' ? k.MapTypeId.HYBRID : k.MapTypeId.ROADMAP);
      [].forEach.call($('maptype').querySelectorAll('button'), function (b) { b.classList.toggle('on', b.getAttribute('data-t') === t); });
      store('cmap_type', t === 'sky' ? 'sky' : null);
    }
    [].forEach.call($('maptype').querySelectorAll('button'), function (b) { b.addEventListener('click', function () { setMapType(b.getAttribute('data-t')); }); });
    if (loadStore('cmap_type') === 'sky') setMapType('sky');
    var mapCard = document.querySelector('.map-card'), fsb = $('fsbtn');
    function fsOn() { return mapCard.classList.contains('fs'); }
    function setFs(on) {
      var c = S.map.getCenter();
      mapCard.classList.toggle('fs', on);
      document.body.classList.toggle('fs-lock', on);
      fsb.textContent = on ? '✕' : '⛶';
      fsb.title = on ? '전체화면 닫기 (Esc)' : '전체화면';
      setTimeout(function () { S.map.relayout(); S.map.setCenter(c); }, 80);
    }
    fsb.addEventListener('click', function () {
      var on = !fsOn();
      try {
        if (on && mapCard.requestFullscreen) mapCard.requestFullscreen().catch(function () { });
        if (!on && document.fullscreenElement) document.exitFullscreen().catch(function () { });
      } catch (e) { }
      setFs(on);
    });
    document.addEventListener('fullscreenchange', function () { if (!document.fullscreenElement && fsOn()) setFs(false); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && fsOn() && !document.fullscreenElement) setFs(false); });
    // 지도 칸 크기가 바뀌어도(스크롤바·패널 높이 변화 등) 중심을 그대로 유지
    if (window.ResizeObserver) {
      var mapEl = $('map'), lastW = mapEl.clientWidth, lastH = mapEl.clientHeight;
      S.mapRO = new ResizeObserver(function () {
        if (mapEl.clientWidth === lastW && mapEl.clientHeight === lastH) return;
        lastW = mapEl.clientWidth; lastH = mapEl.clientHeight;
        var c = S.map.getCenter(); S.map.relayout(); S.map.setCenter(c);
      });
      S.mapRO.observe(mapEl);
    }
    k.event.addListener(S.map, 'zoom_changed', function () { hideHover(); resizeDots(); });
    k.event.addListener(S.map, 'click', function () { closeInfo(); });
  }

  function zoomFactor() { var lv = S.map ? S.map.getLevel() : 8; return lv >= 10 ? 0.85 : lv <= 5 ? 1.2 : 1; }
  // 원 크기: 실(세대) 수에 따라 약 9~17px
  function baseSize(u) { var t = (Math.sqrt(u || 0) - 5) / 27; return 9 + 8 * Math.max(0, Math.min(1, t)); }
  function dotSize(u) { return baseSize(u) * zoomFactor(); }
  function colorOf(r) {
    var by = S.f[S.tab] ? S.f[S.tab].color : 'status';
    if (by === 'type') return TYPE_C[r.type] || '#7b8494';
    return STATUS_C[r.status] || '#7b8494';
  }

  function draw() {
    var k = window.kakao.maps;
    S.dots.forEach(function (d) { d.ov.setMap(null); });
    S.dots = [];
    closeInfo();
    var list = filtered();
    var onMap = list.filter(hasXY).sort(function (a, b) { return b.units - a.units; });
    var byKey = {}, clusters = [];
    S.clusterOf = {};
    onMap.forEach(function (r) {
      var key = Math.round(r.lat * 3000) + '_' + Math.round(r.lng * 2500);
      if (!byKey[key]) { byKey[key] = { rs: [] }; clusters.push(byKey[key]); }
      byKey[key].rs.push(r);
      S.clusterOf[r.id] = byKey[key];
    });
    clusters.forEach(function (cl, i) {
      var r = cl.rs[0];
      cl.rep = r;
      var el = document.createElement('div');
      el.className = 'dot' + (cl.rs.length > 1 ? ' multi' : '') + (cl.rs.indexOf(S.sel[S.tab]) >= 0 ? ' sel' : '') + (r.prec && /근사/.test(r.prec) ? ' rough' : '');
      if (cl.rs.length > 1) el.setAttribute('data-n', cl.rs.length);
      var sz = dotSize(r.units);
      el.style.width = el.style.height = sz + 'px';
      el.style.background = colorOf(r);
      el.addEventListener('mouseenter', function () { showHover(cl.rs); });
      el.addEventListener('mouseleave', hideHover);
      el.addEventListener('click', function (e) { e.stopPropagation(); if (cl.rs.length > 1) openCluster(cl); else select(r, false); });
      var ov = new k.CustomOverlay({ position: new k.LatLng(r.lat, r.lng), content: el, xAnchor: 0.5, yAnchor: 0.5, zIndex: 10 + i, clickable: true });
      ov.setMap(S.map);
      S.dots.push({ ov: ov, el: el, r: r, rs: cl.rs });
    });
    var noXY = list.length - onMap.length, tip = $('maptip'), msgs = [];
    if (noXY) msgs.push('좌표가 없는 ' + noXY + '곳은 아래 목록에만 표시됩니다');
    if (S.pendingGeo) msgs.push('새 주소 ' + S.pendingGeo + '곳 좌표 변환 대기 중(매시간·접속 시 15곳씩)');
    tip.style.display = msgs.length ? 'block' : 'none';
    tip.textContent = msgs.join(' · ');
    renderCount(list, onMap.length);
    renderKpis(list);
    renderPanel();
    S.limit = PAGE;
    renderList(list);
    // 필터·버튼으로 다시 그릴 때는 박스만 다시 열고 지도는 움직이지 않음
    if (S.sel[S.tab] && hasXY(S.sel[S.tab]) && list.indexOf(S.sel[S.tab]) >= 0) openInfo(S.sel[S.tab], true);
    drawGhosts();
  }

  function ghostRows(ignoreOn) {
    var src = GHOST_OF[S.tab];
    if (!S.data || !src || !(ignoreOn || GHOST_ON[S.tab])) return [];
    return S.data[src].rows.filter(function (r) {
      if (!hasXY(r)) return false;
      if (r.kind === 'db') return r.incl;
      if (r.kind === 'cand') return r.rec === '편입 권고' || r.rec === '확인 필요';
      return true;
    });
  }
  function drawGhosts() {
    var k = window.kakao && window.kakao.maps;
    (S.ghosts || []).forEach(function (o) { o.setMap(null); });
    S.ghosts = [];
    if (!k || !S.map) return;
    ghostRows().forEach(function (r) {
      var el = document.createElement('div');
      el.className = 'ghost ' + (r.kind === 'cand' ? 'g-pipe' : 'g-center');
      var ov = new k.CustomOverlay({ position: new k.LatLng(r.lat, r.lng), content: el, xAnchor: 0.5, yAnchor: 0.5, zIndex: 1, clickable: false });
      ov.setMap(S.map);
      S.ghosts.push(ov);
    });
  }
  function resizeDots() {
    S.dots.forEach(function (d) { var s = dotSize(d.r.units); d.el.style.width = d.el.style.height = s + 'px'; });
  }

  function hoverText(r) {
    var parts = [r.name, r.units ? fmt(r.units) + '실' : '', r.status, r.op || '', r.kind === 'cand' ? r.rec : '', r.kind === 'ysh' && r.link ? 'DB·후보 연결' : ''];
    var t = parts.filter(Boolean).join(', ');
    return t.length > 90 ? t.slice(0, 89) + '…' : t;
  }
  function showHover(rs) {
    hideHover();
    var r = rs[0], cl0 = S.clusterOf[r.id];
    if (S.info && ((S.info.cl && S.info.cl === cl0) || (S.info.r && S.clusterOf[S.info.r.id] === cl0))) return;
    var k = window.kakao.maps;
    var wrap = document.createElement('div');
    wrap.className = 'hover-wrap';
    wrap.style.paddingBottom = (dotSize(r.units) / 2 + 6) + 'px';
    var box = document.createElement('div');
    box.className = 'hover' + (rs.length > 1 ? ' many' : '');
    if (rs.length > 1) {
      var head = document.createElement('div');
      head.className = 'hv-head';
      head.textContent = '같은 위치 ' + rs.length + '곳 · 클릭하면 골라 볼 수 있습니다';
      box.appendChild(head);
    }
    rs.forEach(function (x) { var line = document.createElement('div'); line.className = 'hv-line'; line.textContent = hoverText(x); box.appendChild(line); });
    wrap.appendChild(box);
    S.hover = new k.CustomOverlay({ position: new k.LatLng(r.lat, r.lng), content: wrap, xAnchor: 0.5, yAnchor: 1, zIndex: 99999 });
    S.hover.setMap(S.map);
    if (wrap.parentElement) wrap.parentElement.style.pointerEvents = 'none';
  }
  function hideHover() { if (S.hover) { S.hover.setMap(null); S.hover = null; } }

  function select(r, pan) {
    hideHover();
    S.sel[S.tab] = r;
    S.dots.forEach(function (d) { d.el.classList.toggle('sel', (d.rs || [d.r]).indexOf(r) >= 0); });
    if (hasXY(r)) { if (pan) S.map.panTo(new window.kakao.maps.LatLng(r.lat, r.lng)); openInfo(r); } else closeInfo();
    renderDetail(r);
    markListRow(r);
  }
  function closeInfo() { if (S.info) { S.info.ov.setMap(null); S.info = null; } }
  function boxEvents(wrap) {
    ['wheel', 'mousewheel', 'DOMMouseScroll', 'touchstart', 'touchmove', 'touchend', 'dblclick'].forEach(function (t) {
      wrap.addEventListener(t, function (e) { e.stopPropagation(); }, { passive: true });
    });
    wrap.addEventListener('mousedown', function (e) { e.stopPropagation(); });
  }
  function fitBox(wrap) {
    setTimeout(function () {
      var box = wrap.querySelector('.ibox'), mapEl = $('map');
      if (!box || !mapEl || !S.map) return;
      var b = box.getBoundingClientRect(), m = mapEl.getBoundingClientRect(), dy = 0, dx = 0;
      if (b.top < m.top + 8) dy = b.top - (m.top + 8);
      if (b.left < m.left + 8) dx = b.left - (m.left + 8); else if (b.right > m.right - 8) dx = b.right - (m.right - 8);
      if (dx || dy) S.map.panBy(dx, dy);
    }, 0);
  }
  function openCluster(cl) {
    hideHover(); closeInfo();
    var k = window.kakao.maps, rep0 = cl.rep;
    var wrap = document.createElement('div');
    wrap.style.paddingBottom = (dotSize(rep0.units) / 2 + 10) + 'px';
    var h = '<div class="ibox"><button class="x" title="닫기">×</button><h3>같은 위치 ' + cl.rs.length + '곳</h3><div class="cl-list">';
    cl.rs.forEach(function (r, i) { h += '<button class="cl-item" data-i="' + i + '"><span class="sw" style="background:' + colorOf(r) + '"></span><span>' + esc(hoverText(r)) + '</span></button>'; });
    wrap.innerHTML = h + '</div></div>';
    wrap.querySelector('.x').addEventListener('click', function (e) { e.stopPropagation(); closeInfo(); });
    wrap.querySelectorAll('.cl-item').forEach(function (b) { b.addEventListener('click', function (e) { e.stopPropagation(); select(cl.rs[Number(b.getAttribute('data-i'))], false); }); });
    boxEvents(wrap);
    var ov = new k.CustomOverlay({ position: new k.LatLng(rep0.lat, rep0.lng), content: wrap, xAnchor: 0.5, yAnchor: 1, zIndex: 100000, clickable: true });
    ov.setMap(S.map);
    S.info = { ov: ov, r: null, cl: cl };
    fitBox(wrap);
  }
  function openInfo(r, keepView) {
    closeInfo();
    var k = window.kakao.maps;
    var cl = (S.clusterOf || {})[r.id], anchor = cl ? cl.rep : r;
    var wrap = document.createElement('div');
    wrap.style.paddingBottom = (dotSize(anchor.units) / 2 + 10) + 'px';
    wrap.innerHTML = '<div class="ibox">' + infoHtml(r) + '</div>';
    wrap.querySelector('.x').addEventListener('click', function (e) { e.stopPropagation(); closeInfo(); });
    wrap.querySelector('.go').addEventListener('click', function (e) { e.stopPropagation(); $('detail').scrollIntoView({ behavior: 'smooth', block: 'start' }); });
    if (cl && cl.rs.length > 1) {
      var back = document.createElement('button');
      back.className = 'go back';
      back.textContent = '← 같은 위치 ' + cl.rs.length + '곳 목록';
      back.addEventListener('click', function (e) { e.stopPropagation(); openCluster(cl); });
      wrap.querySelector('.ibox').appendChild(back);
    }
    boxEvents(wrap);
    var ov = new k.CustomOverlay({ position: new k.LatLng(anchor.lat, anchor.lng), content: wrap, xAnchor: 0.5, yAnchor: 1, zIndex: 100000, clickable: true });
    ov.setMap(S.map);
    S.info = { ov: ov, r: r };
    if (!keepView) fitBox(wrap);
  }
  function row(label, val) { return has(val) ? '<tr><td>' + esc(label) + '</td><td>' + esc(val) + '</td></tr>' : ''; }
  function tags(r) {
    return '<span class="pill" style="color:' + (STATUS_C[r.status] || '#7b8494') + '">' + esc(r.status) + '</span>' +
      (r.type ? '<span class="tag">' + esc(r.type + (r.sub ? ' · ' + r.sub : '')) + '</span>' : '') +
      (r.kind === 'cand' ? '<span class="tag">' + esc(r.rec) + '</span>' : '') +
      (r.kind === 'db' && !r.incl ? '<span class="tag">집계 제외</span>' : '');
  }
  function infoHtml(r) {
    var set = S.data[r.kind], h = '<button class="x" title="닫기">×</button><h3>' + esc(r.name) + '</h3><div class="tags">' + tags(r) + '</div><table>';
    h += row(r.kind === 'ysh' ? '세대' : 'Units', r.units ? fmt(r.units) + (r.kind === 'ysh' ? '세대' : '실') : '');
    if (r.kind === 'db') {
      h += row('운영사', r.op); h += row('사업 상태', clean(g(set, r, '사업 상태'))); h += row('준공', clean(g(set, r, '준공연도')));
      h += row('거래가', has(g(set, r, '거래가(억원)')) ? g(set, r, '거래가(억원)') + '억' + (has(g(set, r, '거래일')) ? ' (' + g(set, r, '거래일') + ')' : '') : '');
    } else if (r.kind === 'cand') {
      h += row('운영사', r.op); h += row('준공·개관', clean(g(set, r, '준공·개관(예정)'))); h += row('신뢰등급', clean(g(set, r, '신뢰등급')));
    } else {
      h += row('공공·민간', [has(g(set, r, '공공')) ? '공공 ' + g(set, r, '공공') : '', has(g(set, r, '민간')) ? '민간 ' + g(set, r, '민간') : '', has(g(set, r, '분양')) ? '분양 ' + g(set, r, '분양') : ''].filter(Boolean).join(' · '));
      h += row('추진단계', clean(g(set, r, '추진단계'))); h += row('사용승인', clean(g(set, r, '사용승인일'))); h += row('입주', clean(g(set, r, '입주일')));
    }
    h += row('주소', r.addr);
    return h + '</table><button class="go">세부 내용 보기 ↓</button>';
  }

  /* ---------------- 필터 ---------------- */
  function passes(r, f, q, skip) {
    if (f.min && r.units < f.min) return false;
    if (q && !qMatch(r.text, q)) return false;
    if (skip !== 'statuses' && !f.statuses[r.status]) return false;
    if (skip !== 'regions' && !f.regions[r.region]) return false;
    if (f.types && skip !== 'types' && !f.types[r.type]) return false;
    if (f.recs && skip !== 'recs' && !f.recs[r.rec]) return false;
    if (f.op && skip !== 'op' && r.opG !== f.op) return false;
    if (r.kind === 'db' && !f.allRows && !r.incl) return false;
    return true;
  }
  function qTokens(q) { return String(q || '').toLowerCase().replace(/번지/g, ' ').split(/\s+/).filter(Boolean); }
  function qMatch(text, q) { var ts = qTokens(q); for (var i = 0; i < ts.length; i++) if (text.indexOf(ts[i]) < 0) return false; return true; }
  function filtered(skip) {
    if (!S.data) return [];
    var f = S.f[S.tab], q = (f.q || '').trim().toLowerCase();
    return S.data[S.tab].rows.filter(function (r) { return passes(r, f, q, skip); });
  }
  function unitLabel(v) { return !v ? '전체' : fmt(v) + (S.tab === 'ysh' ? '세대↑' : '실↑'); }

  function renderFilters() {
    var f = S.f[S.tab], h = '';
    h += '<div class="fgroup"><span class="flabel">' + (S.tab === 'ysh' ? '세대수' : '실 수') + '</span><div class="seg" id="unitSeg">';
    UNIT_CHIPS.forEach(function (v) { h += '<button class="' + ((f.min || 0) === v ? 'on' : '') + '" data-min="' + v + '">' + unitLabel(v) + '</button>'; });
    h += '</div></div>';
    h += '<div class="fgroup"><input class="search" id="fq" placeholder="' + (S.tab === 'ysh' ? '단지명 · 주소 · 역 · 자치구 검색' : '자산명 · 운영사 · 투자자 · 주소 검색') + '" value="' + esc(f.q) + '"><button class="sgo" id="fgo" type="button" title="검색 결과 위치로 지도 이동 (Enter)">이동</button></div>';
    var ops = opStats(filtered('op'));
    h += '<div class="fgroup"><span class="flabel">운영사</span><select class="search opsel" id="fop" aria-label="운영사 선택"><option value="">전체 운영사 (' + ops.length + ')</option>';
    ops.forEach(function (o) { h += '<option value="' + esc(o.name) + '"' + (f.op === o.name ? ' selected' : '') + '>' + esc(o.name) + ' · ' + o.n + '곳 · ' + fmt(o.u) + (S.tab === 'ysh' ? '세대' : '실') + '</option>'; });
    if (f.op && !ops.some(function (o) { return o.name === f.op; })) h += '<option value="' + esc(f.op) + '" selected>' + esc(f.op) + ' · 0곳</option>';
    h += '</select></div>';
    h += '<div class="count" id="count"></div>';
    var el = $('filters');
    el.innerHTML = h;
    el.querySelectorAll('[data-min]').forEach(function (b) { b.addEventListener('click', function () { f.min = Number(b.getAttribute('data-min')) || null; renderFilters(); draw(); }); });
    var timer = null;
    $('fq').addEventListener('input', function () { clearTimeout(timer); timer = setTimeout(function () { f.q = $('fq').value; draw(); }, 250); });
    $('fq').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); clearTimeout(timer); searchGo(); } });
    $('fgo').addEventListener('click', function () { clearTimeout(timer); searchGo(); });
    $('fop').addEventListener('change', function () { setOp($('fop').value); });
  }
  // 검색 결과 원들로 지도 이동, 맞는 원이 없으면 카카오 장소·주소 검색으로 이동
  function searchGo() {
    var f = S.f[S.tab], q = $('fq').value.trim();
    f.q = q; draw();
    if (!q) return;
    var k = window.kakao.maps, hits = filtered().filter(hasXY);
    if (hits.length) {
      if (hits.length === 1) { S.map.setLevel(4); select(hits[0], true); return; }
      var b = new k.LatLngBounds();
      hits.forEach(function (r) { b.extend(new k.LatLng(r.lat, r.lng)); });
      S.map.setBounds(b, 40, 40, 40, 40);
      return;
    }
    if (!k.services) return;
    new k.services.Places().keywordSearch(q, function (res, st) {
      if (st !== k.services.Status.OK || !res.length) { $('maptip').style.display = 'block'; $('maptip').textContent = "'" + q + "' 위치를 찾지 못했습니다"; return; }
      f.q = ''; $('fq').value = q; draw();
      S.map.setLevel(5);
      S.map.panTo(new k.LatLng(Number(res[0].y), Number(res[0].x)));
      $('maptip').style.display = 'block'; $('maptip').textContent = "'" + res[0].place_name + "' 위치로 이동 · 목록 필터는 풀었습니다";
    });
  }

  function renderPanel() {
    var f = S.f[S.tab], set = S.data[S.tab], h = '';
    var countBy = function (skip, key) { var m = {}; filtered(skip).forEach(function (r) { m[r[key]] = (m[r[key]] || 0) + 1; }); return m; };
    var unitsBy = function (skip, key) { var m = {}; filtered(skip).forEach(function (r) { m[r[key]] = (m[r[key]] || 0) + r.units; }); return m; };
    var opts = function (group, keys, colors, counts, extra) {
      var s = '';
      keys.forEach(function (k) {
        s += '<button class="opt' + (f[group][k] ? ' on' : '') + '" data-group="' + group + '" data-key="' + esc(k) + '"><span class="ck"></span>' +
          (colors ? '<span class="sw" style="background:' + (colors[k] || '#7b8494') + '"></span>' : '') +
          '<span class="lbl">' + esc(k) + (extra && extra[k] ? ' <small class="muted">' + fmt(extra[k]) + (S.tab === 'ysh' ? '세대' : '실') + '</small>' : '') + '</span><span class="n">' + fmt(counts[k] || 0) + '</span></button>';
      });
      return s;
    };
    var chips = function (group, keys, counts) {
      var s = '<div class="chips">';
      keys.forEach(function (k) { s += '<button class="chip' + (f[group][k] ? ' on' : '') + '" data-group="' + group + '" data-key="' + esc(k) + '">' + esc(k) + (counts[k] ? ' <span class="mono">' + counts[k] + '</span>' : '') + '</button>'; });
      return s + '</div>';
    };
    h += '<div class="p-sec"><p class="p-title">원 색</p><div class="seg period" role="group" aria-label="원 색 기준">' +
      '<button type="button" data-color="status" class="' + (f.color === 'status' ? 'on' : '') + '">공급 구분</button>' +
      (set.typeList.length > 1 ? '<button type="button" data-color="type" class="' + (f.color === 'type' ? 'on' : '') + '">자산 분류</button>' : '') + '</div></div>';
    h += '<div class="p-sec"><p class="p-title">공급 구분</p><p class="p-hint">눌러서 켜고 끄기 · Shift+클릭은 그것만</p>' +
      opts('statuses', STATUS.map(function (s) { return s.k; }).filter(function (k) { return set.rows.some(function (r) { return r.status === k; }); }), f.color === 'status' ? STATUS_C : null, countBy('statuses', 'status'), unitsBy('statuses', 'status')) + '</div>';
    if (f.types && set.typeList.length > 1) h += '<div class="p-sec"><p class="p-title">자산 분류</p>' + opts('types', set.typeList, f.color === 'type' ? TYPE_C : null, countBy('types', 'type')) + '</div>';
    if (f.recs) h += '<div class="p-sec"><p class="p-title">편입 권고</p><p class="p-hint">기본: 편입 권고·확인 필요만</p>' + chips('recs', REC, countBy('recs', 'rec')) + '</div>';
    h += '<div class="p-sec"><p class="p-title">' + (S.tab === 'db' ? '권역' : '자치구·지역') + '</p>' + chips('regions', set.regionList, countBy('regions', 'region')) +
      '<div class="chips" style="margin-top:6px"><button class="chip" data-rall="1">전체 선택</button></div></div>';
    if (S.tab === 'db') {
      var nEx = set.rows.filter(function (r) { return !r.incl; }).length;
      h += '<div class="p-sec"><p class="p-title">집계 제외 행</p><div class="seg period" role="group">' +
        '<button type="button" data-all="0" class="' + (f.allRows ? '' : 'on') + '">숨김</button><button type="button" data-all="1" class="' + (f.allRows ? 'on' : '') + '">함께 표시 (' + nEx + ')</button></div>' +
        '<p class="p-hint">집계 포함 = N(운영사 지분투자 기록 등)</p></div>';
    }
    var opl = opStats(filtered('op')), opShow = S.opOpen ? opl : opl.slice(0, 8), U1 = S.tab === 'ysh' ? '세대' : '실';
    h += '<div class="p-sec"><p class="p-title">운영사별</p><p class="p-hint">' + (S.tab === 'ysh' ? 'DB·후보와 연결된 단지만 운영사가 있습니다 · ' : '') + '누르면 그 운영사만 · 다시 누르면 해제</p>';
    opShow.forEach(function (o) {
      h += '<button class="opt oprow' + (f.op === o.name ? ' on' : '') + '" data-op="' + esc(o.name) + '"><span class="ck"></span><span class="lbl">' + esc(o.name) +
        ' <small class="muted">' + fmt(o.u) + U1 + '</small></span><span class="n">' + fmt(o.n) + '</span></button>';
    });
    if (opl.length > 8) h += '<div class="chips" style="margin-top:6px"><button class="chip" data-opmore="1">' + (S.opOpen ? '상위 8개만 보기' : '운영사 ' + opl.length + '개 모두 보기') + '</button></div>';
    h += '</div>';
    var gsrc = GHOST_OF[S.tab];
    if (gsrc) {
      var n = ghostRows(true).length;
      h += '<div class="p-sec"><p class="p-title">' + TAB_NAME[gsrc] + ' 함께 보기</p>' +
        '<button class="opt' + (GHOST_ON[S.tab] ? ' on' : '') + '" data-ghost="1"><span class="ck"></span><span class="sw gsw ' + (gsrc === 'cand' ? 'g-pipe' : 'g-center') + '"></span>' +
        '<span class="lbl">' + (gsrc === 'cand' ? '편입 권고·확인 필요 후보' : '코리빙 DB 자산') + '</span><span class="n">' + fmt(n) + '</span></button>' +
        '<p class="p-hint">위치만 작은 ' + (gsrc === 'cand' ? '◆' : '점') + '으로 표시합니다 (클릭 안 됨)</p>' +
        '<button class="chip golink" data-goto="' + gsrc + '">' + TAB_NAME[gsrc] + ' 지도로 →</button></div>';
    }
    h += '<div class="p-sec"><p class="p-title">원 크기</p><p class="p-hint">' + (S.tab === 'ysh' ? '세대' : '실') + ' 수가 많을수록 약간 커집니다</p><div class="sizes">';
    [100, 300, 1000].forEach(function (a) { var s = baseSize(a); h += '<div><i style="width:' + s + 'px;height:' + s + 'px"></i>' + fmt(a) + (S.tab === 'ysh' ? '세대' : '실') + '</div>'; });
    h += '</div><p class="p-note">테두리가 점선인 원은 주소가 동 단위나 장소 이름으로만 확인돼 위치가 근사치입니다. 같은 위치의 여러 곳은 원 하나로 묶습니다.</p></div>';
    var el = $('panel');
    el.innerHTML = h;
    el.querySelectorAll('[data-color]').forEach(function (b) { b.addEventListener('click', function () { f.color = b.getAttribute('data-color'); draw(); }); });
    el.querySelectorAll('[data-all]').forEach(function (b) { b.addEventListener('click', function () { f.allRows = b.getAttribute('data-all') === '1'; draw(); }); });
    el.querySelectorAll('[data-ghost]').forEach(function (b) { b.addEventListener('click', function () { GHOST_ON[S.tab] = !GHOST_ON[S.tab]; drawGhosts(); renderPanel(); }); });
    el.querySelectorAll('[data-goto]').forEach(function (b) { b.addEventListener('click', function () { switchTab(b.getAttribute('data-goto')); }); });
    el.querySelectorAll('[data-op]').forEach(function (b) { b.addEventListener('click', function () { setOp(b.getAttribute('data-op')); }); });
    el.querySelectorAll('[data-opmore]').forEach(function (b) { b.addEventListener('click', function () { S.opOpen = !S.opOpen; renderPanel(); }); });
    el.querySelectorAll('[data-rall]').forEach(function (b) { b.addEventListener('click', function () { Object.keys(f.regions).forEach(function (x) { f.regions[x] = true; }); draw(); }); });
    el.querySelectorAll('[data-group]').forEach(function (b) {
      b.addEventListener('click', function (e) {
        var m = f[b.getAttribute('data-group')], key = b.getAttribute('data-key');
        if (e.shiftKey || e.altKey) {
          var only = Object.keys(m).every(function (x) { return m[x] === (x === key); });
          Object.keys(m).forEach(function (x) { m[x] = only ? true : x === key; });
        } else m[key] = !m[key];
        draw();
      });
    });
  }
  function renderCount(list, onMap) {
    var total = S.data[S.tab].rows.length, c = $('count');
    if (c) c.innerHTML = '<b>' + fmt(list.length) + '</b>곳 / 전체 ' + fmt(total) + (list.length !== onMap ? ' · 지도 표시 ' + fmt(onMap) : '');
  }

  // 운영사별 곳 수·실 수(운영사 미기재는 맨 뒤)
  function opStats(list) {
    var m = {};
    list.forEach(function (r) { var k = r.opG || '운영사 미기재'; if (!m[k]) m[k] = { name: k, n: 0, u: 0 }; m[k].n++; m[k].u += r.units || 0; });
    return Object.keys(m).map(function (k) { return m[k]; }).sort(function (a, b) {
      if (a.name === '운영사 미기재') return 1; if (b.name === '운영사 미기재') return -1;
      return b.u - a.u || b.n - a.n || a.name.localeCompare(b.name, 'ko');
    });
  }
  // 운영사 하나만 보기(같은 운영사를 다시 고르면 해제). 고르면 그 운영사 자산이 다 보이게 지도 범위를 맞춤
  function setOp(name) {
    var f = S.f[S.tab];
    f.op = f.op === name ? '' : name;
    S.opOpen = false;
    renderFilters();
    draw();
    if (!f.op || !S.map) return;
    var k = window.kakao.maps, hits = filtered().filter(hasXY);
    if (!hits.length) return;
    if (hits.length === 1) { S.map.setLevel(5); S.map.setCenter(new k.LatLng(hits[0].lat, hits[0].lng)); return; }
    var b = new k.LatLngBounds();
    hits.forEach(function (r) { b.extend(new k.LatLng(r.lat, r.lng)); });
    S.map.setBounds(b, 60, 60, 60, 60);
  }

  /* ---------------- 요약 ---------------- */
  function tile(label, val, unit, sub, cls) {
    return '<div class="kpi"><span class="kpi-label">' + label + '</span><span class="kpi-val' + (cls ? ' ' + cls : '') + '">' + val + (unit ? '<small>' + unit + '</small>' : '') + '</span>' + (sub ? '<span class="kpi-sub">' + sub + '</span>' : '') + '</div>';
  }
  function sumU(arr) { return arr.reduce(function (a, r) { return a + (r.units || 0); }, 0); }
  function byStatus(list, k) { return list.filter(function (r) { return r.status === k; }); }
  function pipeOf(list) { return list.filter(function (r) { return /^파이프라인/.test(r.status); }); }
  function condText() {
    var f = S.f[S.tab], parts = [];
    if (f.min) parts.push(unitLabel(f.min).replace('↑', ' 이상'));
    ['statuses', 'types', 'regions', 'recs'].forEach(function (k) {
      if (!f[k]) return;
      if (k === 'recs') { if (REC.some(function (x) { return !!f.recs[x] !== REC_ON[x]; })) parts.push('일부 편입 권고'); return; }
      if (Object.keys(f[k]).some(function (x) { return !f[k][x]; })) parts.push('일부 ' + { statuses: '공급 구분', types: '자산 분류', regions: S.tab === 'db' ? '권역' : '지역' }[k]);
    });
    if (f.op) parts.push("운영사 '" + esc(f.op) + "'");
    if (f.q) parts.push("검색어 '" + esc(f.q) + "'");
    return parts.length ? parts.join(' · ') + ' 조건에서' : '전체 기준으로';
  }
  function renderKpis(list) {
    var h = '', take = '', U = S.tab === 'ysh' ? '세대' : '실';
    var run = byStatus(list, '운영'), nw = byStatus(list, '신규 준공'), pp = pipeOf(list);
    var tot = sumU(list);
    if (S.tab === 'db' || S.tab === 'cand') {
      var ops = {};
      list.forEach(function (r) { if (r.opG && r.opG !== '운영사 미기재') ops[r.opG] = (ops[r.opG] || 0) + r.units; });
      var topOp = Object.keys(ops).sort(function (a, b) { return ops[b] - ops[a]; })[0];
      h += tile(S.tab === 'db' ? '표시 자산' : '표시 후보', fmt(list.length), '곳', '전체 ' + fmt(S.data[S.tab].rows.length) + '곳 중');
      h += tile('Units 합계', fmt(tot), U, '값이 있는 ' + list.filter(function (r) { return r.units; }).length + '곳 기준');
      h += tile('운영', fmt(sumU(run)), U, fmt(run.length) + '곳');
      h += tile('신규 준공', fmt(sumU(nw)), U, fmt(nw.length) + '곳 · 2025년 이후');
      h += tile('공급 파이프라인', fmt(sumU(pp)), U, '공사중 ' + fmt(byStatus(list, '파이프라인(공사중)').length) + ' · 계획 ' + fmt(byStatus(list, '파이프라인(계획)').length) + '곳');
      if (S.tab === 'db') h += tile('최대 운영사', topOp ? esc(topOp) : '-', '', topOp ? fmt(ops[topOp]) + '실' : '', 'txt');
      else h += tile('편입 권고', fmt(list.filter(function (r) { return r.rec === '편입 권고'; }).length), '곳', '확인 필요 ' + fmt(list.filter(function (r) { return r.rec === '확인 필요'; }).length) + '곳');
      take = condText() + ' ' + (S.tab === 'db' ? '자산은' : '후보는') + ' <b>' + fmt(list.length) + '곳 · ' + fmt(tot) + '실</b>입니다. 운영 ' + fmt(sumU(run)) + '실, 신규 준공 ' + fmt(sumU(nw)) + '실이고, 공사중·계획 중인 파이프라인이 <b>' + fmt(sumU(pp)) + '실</b> 더 있습니다.' +
        (S.tab === 'db' && topOp && !S.f.db.op ? ' 실 수 기준 최대 운영사는 ' + esc(topOp) + '입니다.' : '');
      $('sumNote').textContent = S.tab === 'db' ? '코리빙 DB 탭 · 집계 포함 Y 기준' : '신규 후보 탭 · 코리빙 DB 편입 전 검토 목록';
    } else {
      var Y = S.data.ysh, pub = 0, pri = 0;
      list.forEach(function (r) { pub += num(g(Y, r, '공공')) || 0; pri += num(g(Y, r, '민간')) || 0; });
      var linked = list.filter(function (r) { return r.link; });
      h += tile('표시 사업장', fmt(list.length), '곳', '전체 ' + fmt(Y.rows.length) + '곳 중');
      h += tile('세대 합계', fmt(tot), '세대', '공공 ' + (tot ? Math.round(pub / tot * 100) : 0) + '% · 민간 ' + (tot ? Math.round(pri / tot * 100) : 0) + '%');
      h += tile('운영(2024년 이전 준공)', fmt(sumU(run)), '세대', fmt(run.length) + '곳');
      h += tile('신규 준공', fmt(sumU(nw)), '세대', fmt(nw.length) + '곳 · 사용승인 2025년 이후');
      h += tile('공사중·계획', fmt(sumU(pp)), '세대', '공사중 ' + fmt(byStatus(list, '파이프라인(공사중)').length) + ' · 인가완료 ' + fmt(byStatus(list, '파이프라인(계획)').length) + '곳');
      h += tile('DB·후보 연결', fmt(linked.length), '곳', '나머지 ' + fmt(list.length - linked.length) + '곳은 미연결');
      take = condText() + ' 서울 청년안심주택 사업장은 <b>' + fmt(list.length) + '곳 · ' + fmt(tot) + '세대</b>입니다. 2025년 이후 준공분이 ' + fmt(sumU(nw)) + '세대, 공사중·인가완료 물량이 <b>' + fmt(sumU(pp)) + '세대</b>입니다.';
      $('sumNote').textContent = '서울시 청년안심주택 사업추진현황 PDF 기준';
    }
    $('kpis').innerHTML = h;
    $('take').innerHTML = take;
  }

  /* ---------------- 탭 ---------------- */
  var MAPNOTE = {
    db: '원 색 = 공급 구분(패널에서 자산 분류로 전환) · 크기 = 실 수',
    cand: '원 색 = 공급 구분 · 기본은 편입 권고·확인 필요만 · 작은 점 = 코리빙 DB 자산',
    ysh: '원 색 = 공급 구분 · 크기 = 세대수 · 작은 점 = 코리빙 DB 자산'
  };
  function switchTab(tab) {
    S.tab = tab;
    $('mapLabel').textContent = TAB_NAME[tab] + ' 위치';
    $('mapNote').textContent = MAPNOTE[tab];
    Array.prototype.forEach.call(document.querySelectorAll('.tab'), function (b) { b.classList.toggle('on', b.getAttribute('data-tab') === tab); });
    if (!S.data) return;
    renderFilters();
    draw();
    if (S.sel[tab]) renderDetail(S.sel[tab]);
    else $('detail').innerHTML = '<p class="empty">지도에서 원을 클릭하면 세부 내용이 여기에 표시됩니다.</p>';
  }

  /* ---------------- 상세 ---------------- */
  function val(v) { return isUrl(v) ? '<a href="' + esc(v) + '" target="_blank" rel="noopener noreferrer">' + esc(String(v).replace(/^https?:\/\/(www\.)?/, '').slice(0, 48)) + '…</a>' : esc(v); }
  function kv(pairs) {
    var h = '';
    pairs.forEach(function (p) { if (has(p[1])) h += '<div class="k">' + esc(p[0]) + '</div><div class="v">' + val(p[1]) + '</div>'; });
    return h ? '<div class="kv">' + h + '</div>' : '';
  }
  function dkpis(pairs) {
    var h = '';
    pairs.forEach(function (p) { if (has(p[1])) h += '<div><span>' + esc(p[0]) + '</span><b>' + esc(p[1]) + '</b></div>'; });
    return h ? '<div class="dkpis">' + h + '</div>' : '';
  }
  function card(title, body) { return body ? '<div class="box"><h4>' + esc(title) + '</h4>' + body + '</div>' : ''; }
  var GROUPS = {
    db: [
      ['기본 정보', ['운영사', 'Investors', '매수자', 'Address', '사업 유형', '권역별 구분', '운영 방식', '사업 방식', '임대 제도', '사업 상태']],
      ['규모·건축', ['Units', '대지면적(평)', '연면적(평)', '층수', '건축 용도', '용도', '주차대수', '준공연도', '시행사', '시공사', '현재 입주율']],
      ['거래', ['거래가(억원)', '거래일', '평당 단가(만원)']],
      ['분류·신뢰도', ['자산 대분류', '자산 세분류', '공급 구분', '신뢰등급', '데이터 출처', '집계 포함', '제외 사유', '내용 업데이트', '업데이트 일자']],
      ['상태 점검', ['상태 점검', '점검 등급', '점검 출처']]
    ],
    cand: [
      ['기본 정보', ['후보 ID', '운영사/브랜드', '투자자/소유자', '주소', '대분류', '세분류', '공급 구분', 'Units', '준공·개관(예정)', '사업 상태']],
      ['출처·판단', ['신뢰등급', '출처', '출처 URL', '출처일', '기존 DB와 관계', '편입 권고']]
    ],
    ysh: [
      ['사업 개요', ['연번', '자치구', '위치', '지하철역', '대지면적(㎡)', '층수(지하/지상)', '주차대수']],
      ['세대 구성', ['세대(호) 합계', '공공', '민간', '분양']],
      ['추진 일정', ['추진단계', '인허가일', '착공신고일', '사용승인일', '입주일', '공급 구분', 'DB/후보 연결']]
    ]
  };
  function renderDetail(r) {
    var set = S.data[r.kind], usedCol = {}, h = '';
    var pick = function (names) {
      var pairs = [];
      names.forEach(function (n) { var c = col(set, n); usedCol[c] = 1; pairs.push([c, g(set, r, c)]); });
      return kv(pairs);
    };
    h += '<div class="dhead"><h2>' + esc(r.name) + '</h2>' + tags(r) + '<span class="muted">' + esc(set.sheet || TAB_NAME[r.kind]) + ' 탭 ' + r.r + '행</span></div>';
    var U = r.kind === 'ysh' ? '세대' : '실';
    h += dkpis([[r.kind === 'ysh' ? '세대' : 'Units', r.units ? fmt(r.units) + U : ''], ['공급 구분', r.status], ['운영사', r.op || ''],
      ['준공', r.kind === 'db' ? clean(g(set, r, '준공연도')) : r.kind === 'cand' ? clean(g(set, r, '준공·개관(예정)')) : clean(g(set, r, '사용승인일'))],
      ['신뢰등급', clean(g(set, r, '신뢰등급'))], ['지역', r.region]]);
    var remarks = r.kind === 'db' ? clean(g(set, r, 'Remarks')) : r.kind === 'cand' ? clean(g(set, r, '비고')) : '';
    usedCol.Remarks = 1; usedCol['비고'] = 1; usedCol.Name = 1; usedCol['자산명'] = 1; usedCol.ID = 1;
    h += '<div class="dgrid">';
    GROUPS[r.kind].forEach(function (gp) { h += card(gp[0], pick(gp[1])); });
    var rest = [];
    set.headers.forEach(function (hn, i) { if (!usedCol[hn] && has(r.v[i])) rest.push([hn, r.v[i]]); });
    if (rest.length) h += card('기타 항목', kv(rest));
    h += '</div>';
    if (remarks) h += '<div class="box mt"><h4>' + (r.kind === 'db' ? 'Remarks' : '비고') + '</h4><p class="remarks">' + esc(remarks) + '</p></div>';
    h += links(r);
    h += '<p class="geonote">' + (hasXY(r) ? '좌표: ' + esc(r.prec || '카카오 주소검색') + ' · ' + r.lat.toFixed(5) + ', ' + r.lng.toFixed(5) : '좌표 없음 — 주소가 비었거나 변환 대기·실패') + ' · 틀린 위치는 시트의 숨김 탭 \'_좌표캐시\'에서 고칠 수 있습니다.</p>';
    var el = $('detail');
    el.innerHTML = h;
    el.querySelectorAll('[data-jump]').forEach(function (b) {
      b.addEventListener('click', function () {
        var p = b.getAttribute('data-jump').split(':');
        var target = S.data[p[0]].rows.filter(function (x) { return x.id === p[1]; })[0];
        if (!target) return;
        if (S.tab !== p[0]) switchTab(p[0]);
        if (filtered().indexOf(target) < 0) { resetFilters(p[0]); renderFilters(); draw(); }
        select(target, true);
        $('map').scrollIntoView({ behavior: 'smooth', block: 'center' });
      });
    });
  }
  function links(r) {
    var items = [];
    if (r.kind === 'ysh' && r.link) items.push([r.link, (r.link.kind === 'db' ? '코리빙 DB · ID ' : '신규 후보 · ') + r.link.key + ' ' + r.link.name]);
    if (r.kind !== 'ysh' && r.ysh) items.push([r.ysh, '청년안심주택 현황 · 연번 ' + r.ysh.key + ' (' + clean(g(S.data.ysh, r.ysh, '추진단계')) + ')']);
    if (r.kind !== 'ysh' && hasXY(r)) {   // 반경 300m 안의 다른 탭 자산
      var other = r.kind === 'db' ? 'cand' : 'db';
      S.data[other].rows.forEach(function (x) { if (hasXY(x) && near(r, x) < 300 && x !== r.link) items.push([x, TAB_NAME[other] + ' · ' + (x.key ? x.key + ' ' : '') + x.name + ' (약 ' + Math.round(near(r, x)) + 'm)']); });
    }
    if (!items.length) return '';
    return '<div class="box mt"><h4>연결된 자료</h4><div class="chips">' + items.slice(0, 8).map(function (it) {
      return '<button class="chip golink" data-jump="' + it[0].kind + ':' + it[0].id + '">' + esc(it[1]) + ' →</button>';
    }).join('') + '</div></div>';
  }
  function near(a, b) {
    var R = 6371000, t = Math.PI / 180, dLat = (b.lat - a.lat) * t, dLng = (b.lng - a.lng) * t;
    var x = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(a.lat * t) * Math.cos(b.lat * t) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return 2 * R * Math.asin(Math.sqrt(x));
  }
  function resetFilters(tab) {
    var f = S.f[tab];
    f.min = null; f.q = ''; f.op = '';
    ['statuses', 'types', 'regions'].forEach(function (k) { if (f[k]) Object.keys(f[k]).forEach(function (x) { f[k][x] = true; }); });
    if (f.recs) REC.forEach(function (x) { f.recs[x] = true; });
    if (tab === 'db') f.allRows = true;
  }

  /* ---------------- 목록 ---------------- */
  function sw(r) { return '<span class="sw" style="background:' + colorOf(r) + '"></span>'; }
  var COLS = {
    db: [
      ['ID', function (r) { return r.key; }, 'key', 'dim'],
      ['자산명', function (r) { return r.name; }, 'name', '', true],
      ['운영사', function (r) { return r.opG === '운영사 미기재' ? '' : r.opG; }, 'opG'],
      ['권역', function (r) { return r.region; }, 'region'],
      ['공급 구분', function (r) { return r.status; }, 'status'],
      ['자산 분류', function (r) { return r.type + (r.sub ? ' · ' + r.sub : ''); }, 'type'],
      ['Units', function (r) { return r.units ? fmt(r.units) : ''; }, 'units', 'r'],
      ['신뢰', function (r) { return clean(g(S.data.db, r, '신뢰등급')); }, null],
      ['지도', function (r) { return hasXY(r) ? (/근사/.test(r.prec || '') ? '근사' : '') : '좌표없음'; }, null, 'dim']
    ],
    cand: [
      ['후보', function (r) { return r.key; }, 'key', 'dim'],
      ['자산명', function (r) { return r.name; }, 'name', '', true],
      ['운영사', function (r) { return r.opG === '운영사 미기재' ? '' : r.opG; }, 'opG'],
      ['지역', function (r) { return r.region; }, 'region'],
      ['공급 구분', function (r) { return r.status; }, 'status'],
      ['Units', function (r) { return r.units ? fmt(r.units) : ''; }, 'units', 'r'],
      ['준공·개관', function (r) { return clean(g(S.data.cand, r, '준공·개관(예정)')); }, null],
      ['편입 권고', function (r) { return r.rec; }, 'rec'],
      ['지도', function (r) { return hasXY(r) ? (/근사/.test(r.prec || '') ? '근사' : '') : '좌표없음'; }, null, 'dim']
    ],
    ysh: [
      ['연번', function (r) { return r.key; }, 'keyN', 'dim'],
      ['단지', function (r) { return r.name; }, 'name', '', true],
      ['자치구', function (r) { return r.region; }, 'region'],
      ['운영사', function (r) { return r.opG === '운영사 미기재' ? '' : r.opG; }, 'opG'],
      ['역', function (r) { return clean(g(S.data.ysh, r, '지하철역')); }, null],
      ['세대', function (r) { return r.units ? fmt(r.units) : ''; }, 'units', 'r'],
      ['추진단계', function (r) { return clean(g(S.data.ysh, r, '추진단계')); }, null],
      ['사용승인', function (r) { return clean(g(S.data.ysh, r, '사용승인일')); }, null],
      ['공급 구분', function (r) { return r.status; }, 'status'],
      ['연결', function (r) { return r.link ? (r.link.kind === 'db' ? 'DB ' : '후보 ') + r.link.key : ''; }, null],
      ['지도', function (r) { return hasXY(r) ? '' : '좌표없음'; }, null, 'dim']
    ]
  };
  function sortKey(r, key) { if (key === 'keyN') return num(r.key) || 0; if (key === 'key') return num(String(r.key).replace(/^N/, '')) || 0; var v = r[key]; return v == null ? '' : v; }
  function renderList(list) {
    var f = S.f[S.tab], cols = COLS[S.tab];
    var arr = list.slice().sort(function (a, b) {
      var x = sortKey(a, f.sort), y = sortKey(b, f.sort);
      if (typeof x === 'number' && typeof y === 'number') return (x - y) * f.dir;
      return String(x).localeCompare(String(y), 'ko') * f.dir;
    });
    $('listTitle').textContent = TAB_NAME[S.tab] + ' 목록';
    $('listInfo').textContent = '필터 결과 ' + fmt(arr.length) + '곳 · 제목을 누르면 정렬, 행을 누르면 지도에서 위치를 보여줍니다';
    var h = '<thead><tr>';
    cols.forEach(function (c) { h += '<th class="' + (c[3] || '') + '"' + (c[2] ? ' data-sort="' + c[2] + '"' : '') + '>' + esc(c[0]) + (f.sort === c[2] ? (f.dir < 0 ? ' ▼' : ' ▲') : '') + '</th>'; });
    h += '</tr></thead><tbody>';
    arr.slice(0, S.limit).forEach(function (r) {
      h += '<tr data-id="' + r.id + '"' + (S.sel[S.tab] === r ? ' class="sel"' : '') + '>';
      cols.forEach(function (c) { h += '<td class="' + (c[3] || '') + '">' + (c[4] ? sw(r) : '') + esc(c[1](r)) + '</td>'; });
      h += '</tr>';
    });
    var t = $('table');
    t.innerHTML = h + '</tbody>';
    $('more').hidden = arr.length <= S.limit;
    var byId = {};
    arr.forEach(function (r) { byId[r.id] = r; });
    t.querySelectorAll('tbody tr').forEach(function (tr) {
      tr.addEventListener('click', function () { select(byId[tr.getAttribute('data-id')], true); $('map').scrollIntoView({ behavior: 'smooth', block: 'center' }); });
    });
    t.querySelectorAll('th[data-sort]').forEach(function (th) {
      th.addEventListener('click', function () {
        var k = th.getAttribute('data-sort');
        if (f.sort === k) f.dir = -f.dir; else { f.sort = k; f.dir = k === 'units' ? -1 : 1; }
        renderList(list);
      });
    });
  }
  function markListRow(r) { document.querySelectorAll('#table tbody tr').forEach(function (tr) { tr.classList.toggle('sel', tr.getAttribute('data-id') === r.id); }); }

  /* ---------------- 기사 ---------------- */
  var NEWS_CATS = ['전체', '거래·투자', '개발·공급', '운영·시장'];
  function renderNews(items, cat) {
    cat = cat || '전체';
    var el = $('news');
    if (!items.length) { el.innerHTML = '<p class="empty">표시할 기사가 없습니다. (구글 뉴스 응답 없음 — 잠시 후 다시 확인)</p>'; return; }
    var list = items.filter(function (n) { return cat === '전체' || n.cat === cat; }), cnt = {};
    items.forEach(function (n) { cnt[n.cat] = (cnt[n.cat] || 0) + 1; });
    var h = '<div class="card-head"><div class="seg">';
    NEWS_CATS.forEach(function (c) { h += '<button class="' + (c === cat ? 'on' : '') + '" data-ncat="' + esc(c) + '">' + esc(c) + ' <span class="mono">' + (c === '전체' ? items.length : (cnt[c] || 0)) + '</span></button>'; });
    h += '</div><span class="count">코리빙 · 임대형기숙사 · 청년안심주택 · 기업형임대 키워드</span></div><div class="news-list">';
    list.forEach(function (n) {
      var safe = /^https?:\/\//.test(n.link || '') ? n.link : '#';
      h += '<a class="nitem" href="' + esc(safe) + '" target="_blank" rel="noopener noreferrer"><span class="nd">\'' + esc(n.date) + '</span><span class="nt"><b>' + esc(n.title) + '</b><small>' + esc(n.src) + (cat === '전체' ? '<span class="tag">' + esc(n.cat) + '</span>' : '') + '</small></span></a>';
    });
    el.innerHTML = h + '</div>';
    el.querySelectorAll('[data-ncat]').forEach(function (b) { b.addEventListener('click', function () { renderNews(items, b.getAttribute('data-ncat')); }); });
  }

  document.addEventListener('DOMContentLoaded', boot);
})();
