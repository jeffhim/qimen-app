/*
 * 奇門遁甲排盤核心（時家奇門・轉盤・拆補取局）v0.31
 *
 * 設定跟 Papa 現有 app「奇門」實用廣告版 v7.88 截圖：
 *   時家奇門、轉盤、拆補、神煞系統確定、暗干取八門對應地盤、繁體中文。
 * 驗證基準：SPEC.md golden test #1（2026-12-25 14:12，陽遁七局［拆補］），
 *   由 test.mjs 逐宮斷言。
 *
 * 節氣時刻：以 VSOP87 地球日心黃經截斷級數（Meeus《Astronomical Algorithms》
 *   附錄 III，只保留 L0 振幅 >= 100 及 L1/L2 主要項）計太陽視黃經，
 *   加章動主項與光行差修正，二分法求黃經到達節氣角度的時刻。
 *   ΔT（TT-UTC）以錨點線性插值近似（誤差數秒）。實測對 golden：
 *   大雪 2026-12-07 10:52:20 HKT（app 顯示 10:52），
 *   冬至 2026-12-22 04:49:56 HKT（app 顯示 04:49），
 *   即誤差在一分鐘內；一般節氣預期誤差約一分鐘級別。
 *   顯示時刻時截去秒數（floor 至分鐘），與現有 app 顯示方式一致。
 *
 * 所有輸入時間一律當香港牆鐘時間（UTC+8），不做時區轉換。
 *
 * 待 Papa 同現有 app 核對的慣例（原型先行採用，UI 有註明）：
 *   1. 晚子時換日：23:00 起用翌日日柱。
 *   2. 值符星／值使門落中五宮時寄坤二宮；旬首遁儀在中五宮時，
 *      值符星／值使門取坤二宮原星（天芮）／原門（死門）。
 * v0.3 標記（由 golden #1–#4 截圖歸納，逐宮斷言核對）：
 *   左下角單字＝地盤八神（暗神），中五宮「常」；天盤干入墓標「墓」；
 *   中宮干隨天禽寄天芮宮（jiGan）；時干（甲用遁儀）紅框；
 *   值符星／值使門下劃線。
 *   刑標記標天盤干（連寄干）擊刑，擊刑宮由抽樣 E2（2026-01-01 13:30）修正：
 *   戊震三、己坤二、庚艮八、辛離九、壬巽四、癸巽四（旬首支相刑之宮，
 *   非坊間常見表之庚巽/癸艮）；地盤干不標（同時標記天地盤：關）。
 */
(function (global) {
  'use strict';

  var STEMS = ['甲', '乙', '丙', '丁', '戊', '己', '庚', '辛', '壬', '癸'];
  var BRANCHES = ['子', '丑', '寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥'];
  var STEM_ELEMENT = { 甲: '木', 乙: '木', 丙: '火', 丁: '火', 戊: '土', 己: '土', 庚: '金', 辛: '金', 壬: '水', 癸: '水' };
  var BRANCH_ELEMENT = { 子: '水', 丑: '土', 寅: '木', 卯: '木', 辰: '土', 巳: '火', 午: '火', 未: '土', 申: '金', 酉: '金', 戌: '土', 亥: '水' };

  // 宮位資料：原星、原門、方位、五行
  var PALACES = {
    1: { name: '坎一宮', short: '坎', num: '一', direction: '北', element: '水', star: '天蓬', gate: '休門' },
    2: { name: '坤二宮', short: '坤', num: '二', direction: '西南', element: '土', star: '天芮', gate: '死門' },
    3: { name: '震三宮', short: '震', num: '三', direction: '東', element: '木', star: '天沖', gate: '傷門' },
    4: { name: '巽四宮', short: '巽', num: '四', direction: '東南', element: '木', star: '天輔', gate: '杜門' },
    5: { name: '中五宮', short: '中', num: '五', direction: '中央', element: '土', star: '天禽', gate: null },
    6: { name: '乾六宮', short: '乾', num: '六', direction: '西北', element: '金', star: '天心', gate: '開門' },
    7: { name: '兌七宮', short: '兌', num: '七', direction: '西', element: '金', star: '天柱', gate: '驚門' },
    8: { name: '艮八宮', short: '艮', num: '八', direction: '東北', element: '土', star: '天任', gate: '生門' },
    9: { name: '離九宮', short: '離', num: '九', direction: '南', element: '火', star: '天英', gate: '景門' }
  };
  // 轉盤圓序：坎→艮→震→巽→離→坤→兌→乾
  var CIRCLE = [1, 8, 3, 4, 9, 2, 7, 6];
  var GATE_ELEMENT = { 休門: '水', 生門: '土', 傷門: '木', 杜門: '木', 景門: '火', 死門: '土', 驚門: '金', 開門: '金' };
  var STAR_ELEMENT = { 天蓬: '水', 天任: '土', 天沖: '木', 天輔: '木', 天英: '火', 天芮: '土', 天禽: '土', 天柱: '金', 天心: '金' };
  var CONTROLS = { 木: '土', 土: '水', 水: '火', 火: '金', 金: '木' }; // 五行相剋
  var GENERATES = { 木: '火', 火: '土', 土: '金', 金: '水', 水: '木' }; // 五行相生

  // 節氣：名稱、太陽黃經、陰陽遁、三元局數［上，中，下］、約略日期（求解初值）
  var TERMS = [
    { name: '冬至', lon: 270, dun: '陽', ju: [1, 7, 4], approx: [12, 22] },
    { name: '小寒', lon: 285, dun: '陽', ju: [2, 8, 5], approx: [1, 6] },
    { name: '大寒', lon: 300, dun: '陽', ju: [3, 9, 6], approx: [1, 20] },
    { name: '立春', lon: 315, dun: '陽', ju: [8, 5, 2], approx: [2, 4] },
    { name: '雨水', lon: 330, dun: '陽', ju: [9, 6, 3], approx: [2, 19] },
    { name: '驚蟄', lon: 345, dun: '陽', ju: [1, 7, 4], approx: [3, 6] },
    { name: '春分', lon: 0, dun: '陽', ju: [3, 9, 6], approx: [3, 20] },
    { name: '清明', lon: 15, dun: '陽', ju: [4, 1, 7], approx: [4, 5] },
    { name: '穀雨', lon: 30, dun: '陽', ju: [5, 2, 8], approx: [4, 20] },
    { name: '立夏', lon: 45, dun: '陽', ju: [4, 1, 7], approx: [5, 6] },
    { name: '小滿', lon: 60, dun: '陽', ju: [5, 2, 8], approx: [5, 21] },
    { name: '芒種', lon: 75, dun: '陽', ju: [6, 3, 9], approx: [6, 6] },
    { name: '夏至', lon: 90, dun: '陰', ju: [9, 3, 6], approx: [6, 21] },
    { name: '小暑', lon: 105, dun: '陰', ju: [8, 2, 5], approx: [7, 7] },
    { name: '大暑', lon: 120, dun: '陰', ju: [7, 1, 4], approx: [7, 23] },
    { name: '立秋', lon: 135, dun: '陰', ju: [2, 5, 8], approx: [8, 8] },
    { name: '處暑', lon: 150, dun: '陰', ju: [1, 4, 7], approx: [8, 23] },
    { name: '白露', lon: 165, dun: '陰', ju: [9, 3, 6], approx: [9, 8] },
    { name: '秋分', lon: 180, dun: '陰', ju: [7, 1, 4], approx: [9, 23] },
    { name: '寒露', lon: 195, dun: '陰', ju: [6, 9, 3], approx: [10, 8] },
    { name: '霜降', lon: 210, dun: '陰', ju: [5, 8, 2], approx: [10, 24] },
    { name: '立冬', lon: 225, dun: '陰', ju: [6, 9, 3], approx: [11, 8] },
    { name: '小雪', lon: 240, dun: '陰', ju: [5, 8, 2], approx: [11, 22] },
    { name: '大雪', lon: 255, dun: '陰', ju: [4, 7, 1], approx: [12, 7] }
  ];
  // 節（月柱分界）：黃經 -> 月支
  var JIE_MONTH_BRANCH = { 315: '寅', 345: '卯', 15: '辰', 45: '巳', 75: '午', 105: '未', 135: '申', 165: '酉', 195: '戌', 225: '亥', 255: '子', 285: '丑' };

  var DUN_YI = { 子: '戊', 戌: '己', 申: '庚', 午: '辛', 辰: '壬', 寅: '癸' }; // 六甲遁六儀
  var BRANCH_PALACE = { 子: 1, 丑: 8, 寅: 8, 卯: 3, 辰: 4, 巳: 4, 午: 9, 未: 2, 申: 2, 酉: 7, 戌: 6, 亥: 6 };
  var MA_PALACE = {}; // 驛馬：申子辰→寅（艮八）、寅午戌→申（坤二）、巳酉丑→亥（乾六）、亥卯未→巳（巽四）
  ['申', '子', '辰'].forEach(function (b) { MA_PALACE[b] = 8; });
  ['寅', '午', '戌'].forEach(function (b) { MA_PALACE[b] = 2; });
  ['巳', '酉', '丑'].forEach(function (b) { MA_PALACE[b] = 6; });
  ['亥', '卯', '未'].forEach(function (b) { MA_PALACE[b] = 4; });

  // 地盤八神（暗神）單字：左下角標記，中五宮固定「常」
  var GOD_ABBR = { 值符: '符', 騰蛇: '蛇', 太陰: '陰', 六合: '合', 勾陳: '陳', 朱雀: '雀', 九地: '地', 九天: '天', 白虎: '虎', 玄武: '玄' };
  // 天干墓庫（陰陽干長生墓位）：天盤干落墓庫宮標「墓」
  var MU_BRANCH = { 甲: '未', 乙: '戌', 丙: '戌', 丁: '丑', 戊: '戌', 己: '丑', 庚: '丑', 辛: '辰', 壬: '辰', 癸: '未' };
  // 六儀擊刑宮（天盤干/寄干）：戊震三、己坤二、庚艮八、辛離九、壬巽四、癸巽四
  // 原理：旬首支（子/戌/申/午/辰/寅）相刑之支（卯/未/寅/午/辰/巳）所在宮。
  var JI_XING_PALACE = { 戊: 3, 己: 2, 庚: 8, 辛: 9, 壬: 4, 癸: 4 };

  function mod(n, m) { return ((n % m) + m) % m; }
  function ganzhiName(idx) { return STEMS[mod(idx, 10)] + BRANCHES[mod(idx, 12)]; }
  function ganzhiIndex(stem, branch) {
    for (var i = 0; i < 60; i++) {
      if (STEMS[i % 10] === stem && BRANCHES[i % 12] === branch) return i;
    }
    throw new Error('干支不合：' + stem + branch);
  }

  /* ---------- 太陽視黃經（VSOP87 截斷） ---------- */
  var VSOP_L0 = [
    [175347046, 0, 0], [3341656, 4.6692568, 6283.07585], [34894, 4.6261, 12566.1517],
    [3497, 2.7441, 5753.3849], [3418, 2.8289, 3.5231], [3136, 3.6277, 77713.7715],
    [2676, 4.4181, 7860.4194], [2343, 6.1352, 3930.2097], [1324, 0.7425, 11506.7698],
    [1273, 2.0371, 529.691], [1199, 1.1096, 1577.3435], [990, 5.233, 5884.927],
    [902, 2.045, 26.298], [857, 3.508, 398.149], [780, 1.179, 5223.694],
    [753, 2.533, 5507.553], [505, 4.583, 18849.228], [492, 4.205, 775.523],
    [357, 2.92, 0.067], [317, 5.849, 11790.629], [284, 1.899, 796.298],
    [271, 0.315, 10977.079], [243, 0.345, 5486.778], [206, 4.806, 2544.314],
    [205, 1.869, 5573.143], [202, 2.458, 6069.777], [156, 0.833, 213.299],
    [132, 3.411, 2942.463], [126, 1.083, 20.775], [115, 0.645, 0.98],
    [103, 0.636, 4694.003], [102, 0.976, 15720.839], [102, 4.267, 7.114]
  ];
  var VSOP_L1 = [[628331966747, 0, 0], [206059, 2.678235, 6283.07585], [4303, 2.6351, 12566.1517]];
  var VSOP_L2 = [[52919, 0, 0], [8720, 1.0721, 6283.0758]];

  function deltaTSeconds(year) {
    var anchors = [[1950, 29.1], [1970, 40.2], [1990, 56.9], [2000, 63.8], [2010, 66.1], [2020, 69.4], [2030, 72], [2050, 80]];
    if (year <= anchors[0][0]) return anchors[0][1];
    for (var i = 1; i < anchors.length; i++) {
      if (year <= anchors[i][0]) {
        var a = anchors[i - 1], b = anchors[i];
        return a[1] + (b[1] - a[1]) * (year - a[0]) / (b[0] - a[0]);
      }
    }
    return anchors[anchors.length - 1][1];
  }

  // utcMs: UTC 毫秒。回傳太陽視黃經（度，0-360）
  function sunApparentLongitude(utcMs) {
    var year = new Date(utcMs).getUTCFullYear();
    var ttMs = utcMs + deltaTSeconds(year) * 1000;
    var jd = ttMs / 86400000 + 2440587.5;
    var tau = (jd - 2451545) / 365250; // Julian millennia
    function series(terms) {
      var s = 0;
      for (var i = 0; i < terms.length; i++) s += terms[i][0] * Math.cos(terms[i][1] + terms[i][2] * tau);
      return s;
    }
    var earthLonRad = (series(VSOP_L0) + tau * series(VSOP_L1) + tau * tau * series(VSOP_L2)) / 1e8;
    var sunLon = mod(earthLonRad * 180 / Math.PI + 180, 360);
    var T = (jd - 2451545) / 36525;
    var omega = (125.04452 - 1934.136261 * T) * Math.PI / 180;
    var meanSun = (280.4665 + 36000.7698 * T) * Math.PI / 180;
    var nutation = (-17.20 * Math.sin(omega) - 1.32 * Math.sin(2 * meanSun)
      - 0.23 * Math.sin(2 * omega) + 0.21 * Math.sin(2 * omega)) / 3600;
    return mod(sunLon + nutation - 0.00569, 360); // 章動 + 光行差
  }

  var termCache = {};
  // 某年某節氣的交節時刻（UTC 毫秒）
  function solarTermUtcMs(year, term) {
    var key = year + '-' + term.name;
    if (termCache[key] != null) return termCache[key];
    var guess = Date.UTC(year, term.approx[0] - 1, term.approx[1], 12);
    var lo = guess - 4 * 86400000, hi = guess + 4 * 86400000;
    function diff(ms) { return mod(sunApparentLongitude(ms) - term.lon + 180, 360) - 180; }
    var flo = diff(lo);
    for (var i = 0; i < 50; i++) {
      var mid = (lo + hi) / 2;
      if ((diff(mid) > 0) === (flo > 0)) lo = mid; else hi = mid;
    }
    var result = (lo + hi) / 2;
    termCache[key] = result;
    return result;
  }

  // 現有 app 以交節時刻截斷至整點（香港時間）換節氣/四柱：
  // 立春 04:01 交節，04:00 已換年柱月柱局數（E12/F1–F3）；
  // 夏至 16:24 交節，16:15 已用夏至局（E5）。顯示時刻仍為實際交節時刻。
  function termSwitchMs(utcMs) {
    return Math.floor((utcMs + 8 * 3600000) / 3600000) * 3600000 - 8 * 3600000;
  }

  // 找出 utcMs 當刻所屬節氣（最近已交節者）與下一個節氣
  function currentTerm(utcMs) {
    var year = new Date(utcMs + 8 * 3600000).getUTCFullYear(); // 以香港日期年份為準
    var candidates = [];
    [year - 1, year, year + 1].forEach(function (y) {
      TERMS.forEach(function (t) {
        candidates.push({ term: t, year: y, utcMs: solarTermUtcMs(y, t) });
      });
    });
    candidates.sort(function (a, b) { return a.utcMs - b.utcMs; });
    var current = null, next = null;
    for (var i = 0; i < candidates.length; i++) {
      if (termSwitchMs(candidates[i].utcMs) <= utcMs) current = candidates[i];
      else { next = candidates[i]; break; }
    }
    return { current: current, next: next };
  }

  /* ---------- 四柱 ---------- */
  // 日柱：以 1949-10-01 = 甲子日為錨（儒略日差等值），驗證 2026-12-25 = 癸酉日
  var DAY_ANCHOR = Date.UTC(1949, 9, 1) / 86400000;
  function dayGanzhiIndex(y, m, d) {
    return mod(Date.UTC(y, m - 1, d) / 86400000 - DAY_ANCHOR, 60);
  }
  function hourBranchIndex(hour) { return Math.floor((hour + 1) / 2) % 12; }
  var HOUR_STEM_START = { 甲: 0, 己: 0, 乙: 2, 庚: 2, 丙: 4, 辛: 4, 丁: 6, 壬: 6, 戊: 8, 癸: 8 }; // 五鼠遁
  var MONTH_STEM_START = { 甲: 2, 己: 2, 乙: 4, 庚: 4, 丙: 6, 辛: 6, 丁: 8, 壬: 8, 戊: 0, 癸: 0 }; // 五虎遁（寅月起）

  function fourPillars(input, utcMs) {
    // 年柱：立春交節換年
    var lichun = TERMS.filter(function (t) { return t.name === '立春'; })[0];
    var ganzhiYear = input.year;
    if (utcMs < termSwitchMs(solarTermUtcMs(input.year, lichun))) ganzhiYear = input.year - 1;
    var yearIdx = mod(ganzhiYear - 4, 60);

    // 月柱：最近的「節」定月支
    var year = new Date(utcMs + 8 * 3600000).getUTCFullYear();
    var jieList = [];
    [year - 1, year, year + 1].forEach(function (y) {
      TERMS.forEach(function (t) {
        if (JIE_MONTH_BRANCH[t.lon]) jieList.push({ term: t, utcMs: solarTermUtcMs(y, t) });
      });
    });
    jieList.sort(function (a, b) { return a.utcMs - b.utcMs; });
    var jie = null;
    for (var i = 0; i < jieList.length; i++) {
      if (termSwitchMs(jieList[i].utcMs) <= utcMs) jie = jieList[i]; else break;
    }
    var monthBranch = JIE_MONTH_BRANCH[jie.term.lon];
    var monthOffset = mod(BRANCHES.indexOf(monthBranch) - 2, 12); // 寅=0
    var monthStem = STEMS[mod(MONTH_STEM_START[STEMS[yearIdx % 10]] + monthOffset, 10)];

    // 日柱：晚子時（23:00 起）用翌日（待核對慣例）
    var dayDate = new Date(Date.UTC(input.year, input.month - 1, input.day));
    var lateZi = input.hour >= 23;
    if (lateZi) dayDate = new Date(dayDate.getTime() + 86400000);
    var dayIdx = dayGanzhiIndex(dayDate.getUTCFullYear(), dayDate.getUTCMonth() + 1, dayDate.getUTCDate());

    // 時柱
    var hbIdx = hourBranchIndex(input.hour);
    var hourStem = STEMS[mod(HOUR_STEM_START[STEMS[dayIdx % 10]] + hbIdx, 10)];

    return {
      year: ganzhiName(yearIdx), month: monthStem + monthBranch,
      day: ganzhiName(dayIdx), hour: hourStem + BRANCHES[hbIdx],
      yearIdx: yearIdx, dayIdx: dayIdx,
      hourStem: hourStem, hourBranch: BRANCHES[hbIdx],
      monthBranch: monthBranch, lateZi: lateZi
    };
  }

  function xunInfo(ganzhiIdx) {
    var xunStart = Math.floor(ganzhiIdx / 10) * 10;
    var xunBranch = BRANCHES[xunStart % 12];
    return {
      xunStart: xunStart,
      xunHead: ganzhiName(xunStart),
      dunYi: DUN_YI[xunBranch],
      position: ganzhiIdx - xunStart + 1, // 在旬中第幾（1-10）
      kongWang: [BRANCHES[mod(xunStart % 12 + 10, 12)], BRANCHES[mod(xunStart % 12 + 11, 12)]]
    };
  }

  function wrapPalace(n) { return mod(n - 1, 9) + 1; }

  /* ---------- 排盤 ---------- */
  function paiPan(input) {
    // input: {year, month, day, hour, minute}，香港牆鐘時間
    var utcMs = Date.UTC(input.year, input.month - 1, input.day, input.hour, input.minute || 0) - 8 * 3600000;
    var pillars = fourPillars(input, utcMs);
    var terms = currentTerm(utcMs);
    var term = terms.current.term;
    var termUtcMs = terms.current.utcMs;

    // 拆補三元：符頭定元，節氣以交節整點截斷為準（見 termSwitchMs）。
    // 超神唔提前換局：超神4日（F4 2026-08-03）仍用大暑上元陰遁七局。
    var fuTou = Math.floor(pillars.dayIdx / 5) * 5;
    var yuanDay0 = pillars.dayIdx - fuTou;
    var yuanIdx = mod(Math.floor(fuTou / 5), 3); // 0上 1中 2下
    var yuanName = ['上元', '中元', '下元'][yuanIdx];
    var ju = term.ju[yuanIdx];
    var dun = term.dun;
    var yang = dun === '陽';

    // 地盤：戊己庚辛壬癸丁丙乙，陽順陰逆
    var diPan = {}; // 宮 -> 干
    var diPanPalaceOf = {}; // 干 -> 宮
    var sequence = ['戊', '己', '庚', '辛', '壬', '癸', '丁', '丙', '乙'];
    sequence.forEach(function (stem, i) {
      var palace = wrapPalace(ju + (yang ? i : -i));
      diPan[palace] = stem;
      diPanPalaceOf[stem] = palace;
    });

    // 值符／值使
    var hourIdx = ganzhiIndex(pillars.hourStem, pillars.hourBranch);
    var xun = xunInfo(hourIdx);
    var xunPalace = diPanPalaceOf[xun.dunYi]; // 旬首遁儀地盤宮
    var origPalace = xunPalace === 5 ? 2 : xunPalace; // 中五寄坤二（待核對）
    var zhiFuStar = PALACES[origPalace].star;
    var zhiShiGate = PALACES[origPalace].gate;

    // 值符星落宮：時干地盤宮（時干甲則用遁儀宮）；中五寄坤二（待核對）
    var hourStemPalace = pillars.hourStem === '甲' ? xunPalace : diPanPalaceOf[pillars.hourStem];
    var zhiFuPalaceRaw = hourStemPalace;
    var zhiFuPalace = zhiFuPalaceRaw === 5 ? 2 : zhiFuPalaceRaw;

    // 星轉盤：保持圓序，天盤干隨星（星原宮地盤干）
    var starShift = mod(CIRCLE.indexOf(zhiFuPalace) - CIRCLE.indexOf(origPalace), 8);
    var starAt = {}, tianPanGanAt = {};
    CIRCLE.forEach(function (palace, i) {
      var target = CIRCLE[mod(i + starShift, 8)];
      starAt[target] = PALACES[palace].star;
      tianPanGanAt[target] = diPan[palace];
    });

    // 值使門落宮：由旬首宮起，數時辰在旬中位置，陽順陰逆（經中五）；落中五寄坤二（待核對）
    var zhiShiPalaceRaw = wrapPalace(xunPalace + (yang ? 1 : -1) * (xun.position - 1));
    var zhiShiPalace = zhiShiPalaceRaw === 5 ? 2 : zhiShiPalaceRaw;
    var gateShift = mod(CIRCLE.indexOf(zhiShiPalace) - CIRCLE.indexOf(origPalace), 8);
    var gateAt = {}, gateOrigPalaceAt = {};
    CIRCLE.forEach(function (palace, i) {
      var target = CIRCLE[mod(i + gateShift, 8)];
      gateAt[target] = PALACES[palace].gate;
      gateOrigPalaceAt[target] = palace;
    });

    // 八神：值符神在值符星宮，陽順陰逆沿圓序
    var gods = yang
      ? ['值符', '騰蛇', '太陰', '六合', '勾陳', '朱雀', '九地', '九天']
      : ['值符', '騰蛇', '太陰', '六合', '白虎', '玄武', '九地', '九天'];
    var godAt = {};
    var godStart = CIRCLE.indexOf(zhiFuPalace);
    gods.forEach(function (god, i) {
      godAt[CIRCLE[mod(godStart + (yang ? i : -i), 8)]] = god;
    });

    // 地盤八神（暗神）：值符起於旬首遁儀地盤宮，陽順陰逆沿圓序；
    // 遁儀在中五時起於值符星原宮（origPalace，此情況未有 golden 核對）
    var anShenAt = { 5: '常' };
    var anShenStart = CIRCLE.indexOf(xunPalace === 5 ? origPalace : xunPalace);
    gods.forEach(function (god, i) {
      anShenAt[CIRCLE[mod(anShenStart + (yang ? i : -i), 8)]] = GOD_ABBR[god];
    });

    // 中宮干寄宮：中五地盤干隨天禽寄天芮所在宮
    var jiGan = diPan[5];
    var jiGanPalace = null;
    CIRCLE.forEach(function (palace) { if (starAt[palace] === '天芮') jiGanPalace = palace; });

    // 時干紅框：時干甲用遁儀
    var hourStemMark = pillars.hourStem === '甲' ? xun.dunYi : pillars.hourStem;

    // 標記：空亡、馬星、門迫
    var dayKong = xunInfo(pillars.dayIdx).kongWang;
    var hourKong = xun.kongWang;
    var dayKongPalaces = dayKong.map(function (b) { return BRANCH_PALACE[b]; });
    var hourKongPalaces = hourKong.map(function (b) { return BRANCH_PALACE[b]; });
    var maPalace = MA_PALACE[pillars.hourBranch];

    var palaces = {};
    for (var p = 1; p <= 9; p++) {
      var gate = p === 5 ? null : gateAt[p];
      palaces[p] = {
        palace: p,
        name: PALACES[p].name, short: PALACES[p].short, num: PALACES[p].num,
        direction: PALACES[p].direction, element: PALACES[p].element,
        god: p === 5 ? null : godAt[p],
        star: p === 5 ? null : starAt[p],
        starLabel: p === 5 ? null : (starAt[p] === '天芮' ? '禽芮' : starAt[p]),
        gate: gate,
        tianPanGan: p === 5 ? null : tianPanGanAt[p],
        diPanGan: diPan[p],
        anGan: p === 5 ? diPan[5] : diPan[gateOrigPalaceAt[p]], // 暗干：八門對應地盤
        isMa: p === maPalace,
        isHourKong: hourKongPalaces.indexOf(p) !== -1,
        isDayKong: dayKongPalaces.indexOf(p) !== -1,
        isMenPo: gate ? CONTROLS[GATE_ELEMENT[gate]] === PALACES[p].element : false,
        anShen: anShenAt[p], // 地盤八神單字（中五「常」）
        jiGan: p === jiGanPalace ? jiGan : null, // 中宮干寄此宮
        isMu: p !== 5 && BRANCH_PALACE[MU_BRANCH[tianPanGanAt[p]]] === p, // 天盤干入墓
        isMuJi: p === jiGanPalace && BRANCH_PALACE[MU_BRANCH[jiGan]] === p, // 寄干入墓（抽樣 E6 寄壬巽四標墓刑）
        isXingTian: p !== 5 && JI_XING_PALACE[tianPanGanAt[p]] === p, // 天盤干擊刑
        isXingJi: p === jiGanPalace && JI_XING_PALACE[jiGan] === p, // 寄干擊刑
        isXing: (p !== 5 && JI_XING_PALACE[tianPanGanAt[p]] === p) ||
          (p === jiGanPalace && JI_XING_PALACE[jiGan] === p),
        isHourStemTian: p !== 5 && tianPanGanAt[p] === hourStemMark,
        isHourStemDi: diPan[p] === hourStemMark,
        isHourStemJi: p === jiGanPalace && jiGan === hourStemMark,
        isZhiFuStar: p === zhiFuPalace,
        isZhiShiGate: p === zhiShiPalace
      };
    }

    // 五行旺相休囚死（以月支五行論）
    var monthElement = BRANCH_ELEMENT[pillars.monthBranch];
    var wangShuai = {};
    ['木', '火', '土', '金', '水'].forEach(function (el) {
      if (el === monthElement) wangShuai[el] = '旺';
      else if (GENERATES[monthElement] === el) wangShuai[el] = '相';
      else if (GENERATES[el] === monthElement) wangShuai[el] = '休';
      else if (CONTROLS[el] === monthElement) wangShuai[el] = '囚';
      else wangShuai[el] = '死';
    });

    return {
      input: input,
      pillars: pillars,
      term: {
        name: term.name, dun: dun, utcMs: termUtcMs,
        nextName: terms.next.term.name, nextUtcMs: terms.next.utcMs
      },
      yuan: yuanName, fuTou: ganzhiName(fuTou),
      yuanDay: pillars.dayIdx - fuTou + 1,
      ju: ju, dun: dun,
      juLabel: dun + '遁' + '一二三四五六七八九'[ju - 1] + '局［拆補］',
      zhiFu: { xunHead: xun.xunHead, dunYi: xun.dunYi, star: zhiFuStar, palace: zhiFuPalace, palaceRaw: zhiFuPalaceRaw },
      zhiShi: { gate: zhiShiGate, palace: zhiShiPalace, palaceRaw: zhiShiPalaceRaw },
      tianYi: PALACES[zhiFuPalaceRaw].star, // 天乙：值符落宮原星（落中五取天禽，golden #2 核對）
      dayKong: dayKong, hourKong: hourKong,
      yingqi: (function () {
        var maBranch = { '申':'寅','子':'寅','辰':'寅','寅':'申','午':'申','戌':'申','巳':'亥','酉':'亥','丑':'亥','亥':'巳','卯':'巳','未':'巳' }[pillars.hourBranch];
        function nextDate(branch) {
          var cur = pillars.dayIdx % 12, tgt = BRANCHES.indexOf(branch);
          var off = (tgt - cur + 12) % 12; if (off === 0) off = 12;
          var d = new Date(Date.UTC(input.year, input.month - 1, input.day + off));
          return branch + '日 ' + d.getUTCFullYear() + '-' + String(d.getUTCMonth()+1).padStart(2,'0') + '-' + String(d.getUTCDate()).padStart(2,'0');
        }
        return '空亡填實：' + dayKong.map(nextDate).join('、') + '　馬星動：' + nextDate(maBranch);
      })(),
      maPalace: maPalace,
      wangShuai: wangShuai,
      season: ({ '寅':'春（木旺）','卯':'春（木旺）','巳':'夏（火旺）','午':'夏（火旺）','申':'秋（金旺）','酉':'秋（金旺）','亥':'冬（水旺）','子':'冬（水旺）','辰':'四季交接（土旺）','未':'四季交接（土旺）','戌':'四季交接（土旺）','丑':'四季交接（土旺）' })[pillars.monthBranch],
      palaces: palaces,
      conventions: {
        lateZiApplied: pillars.lateZi,
        zhiFuJiGong: zhiFuPalaceRaw === 5,
        zhiShiJiGong: zhiShiPalaceRaw === 5,
        xunPalaceIsCentre: xunPalace === 5
      }
    };
  }

  // UTC 毫秒 -> 香港時間字串（截去秒數，與現有 app 顯示一致）
  function formatHkt(utcMs) {
    var d = new Date(utcMs + 8 * 3600000);
    function pad(n) { return (n < 10 ? '0' : '') + n; }
    return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate())
      + ' ' + pad(d.getUTCHours()) + ':' + pad(d.getUTCMinutes());
  }


  /* ---------- 分析：事業工作（第一版，透明計分） ----------
     用神：開門（事業）、值符（上司/大局）、日干（求測者）、時干（事情）。
     每項檢查寫明理由同分數，權重可調，唔係黑箱結論。 */
  var GATE_LUCK = { 開門: 2, 休門: 2, 生門: 2, 景門: 1, 杜門: 0, 傷門: -1, 驚門: -1, 死門: -2 };
  var STAR_LUCK = { 天心: 2, 天任: 2, 天輔: 2, 天沖: 1, 天禽: 1, 天英: 0, 天柱: -1, 天芮: -1, 天蓬: -2 };
  var GOD_LUCK = { 值符: 2, 九天: 1, 六合: 1, 太陰: 1, 九地: 0, 騰蛇: -1, 勾陳: -1, 白虎: -1, 朱雀: -1, 玄武: -2 };
  var WANG_SCORE = { 旺: 2, 相: 1, 休: 0, 囚: -1, 死: -2 };
  var GEN = { 木: '火', 火: '土', 土: '金', 金: '水', 水: '木' };
  var CTL = { 木: '土', 土: '水', 水: '火', 火: '金', 金: '木' };


  var EXPLAIN = {
    gate: { 開門: '開門主事業、開創、公開，吉門', 休門: '休門主休養、貴人、安穩，吉門', 生門: '生門主生機、財源、進展，吉門', 景門: '景門主文書、名聲、計劃，中平偏吉', 杜門: '杜門主阻塞、隱藏、技術，中平', 傷門: '傷門主競爭、損傷、變動，凶門', 驚門: '驚門主口舌、驚恐、官非，凶門', 死門: '死門主停滯、結束、不利，凶門' },
    star: { 天心: '天心主貴人、醫療、謀略，吉星', 天任: '天任主擔當、田產、穩重，吉星', 天輔: '天輔主文化、貴人、輔助，吉星', 天沖: '天沖主行動、衝勁、變動，中平偏吉', 天禽: '天禽主中正、包容，中平偏吉', 天英: '天英主名聲、文書、火氣，中平', 天柱: '天柱主口舌、破壞、阻隔，凶星', 天芮: '天芮主疾病、問題、拖延，凶星', 天蓬: '天蓬主風險、盜賊、水險，凶星' },
    god: { 值符: '值符主貴人、上司、大局有利，吉神', 九天: '九天主高遠、進取、聲勢，吉神', 六合: '六合主合作、和合、中介，吉神', 太陰: '太陰主暗中貴人、謀劃，吉神', 九地: '九地主穩守、低調、遲緩，中平', 騰蛇: '騰蛇主虛驚、纏繞、變幻，凶神', 勾陳: '勾陳主牽連、田土、遲滯，凶神', 白虎: '白虎主威權、競爭、傷災，凶神', 朱雀: '朱雀主口舌、文書是非，凶神', 玄武: '玄武主暗昧、欺騙、失物，凶神' },
    wang: { 旺: '當令最強，力量充足', 相: '得生扶，力量次強', 休: '休養無力，中平', 囚: '受制，力量弱', 死: '失令最弱，不利' }
  };
  function palaceOfGate(r, gate) {
    return Object.values(r.palaces).filter(function (c) { return c.gate === gate; })[0];
  }
  function palaceOfStem(r, stem) {
    // 天盤干優先，其次地盤干、寄干
    var cells = Object.values(r.palaces);
    return cells.filter(function (c) { return c.tianPanGan === stem; })[0]
      || cells.filter(function (c) { return c.diPanGan === stem; })[0]
      || cells.filter(function (c) { return c.jiGan === stem; })[0];
  }
  function checkPalace(items, label, cell, r, sign) {
    sign = sign || 1;
    if (!cell) return;
    var wang = r.wangShuai[cell.element];
    items.push({ label: label + '落' + cell.name + '（' + cell.element + '）旺衰', score: sign * (WANG_SCORE[wang]), reason: cell.element + wang, explain: EXPLAIN.wang[wang] });
    if (cell.gate) items.push({ label: label + '宮門', score: sign * (GATE_LUCK[cell.gate]), reason: cell.gate, explain: EXPLAIN.gate[cell.gate] });
    if (cell.star) items.push({ label: label + '宮星', score: sign * (STAR_LUCK[cell.star]), reason: cell.star, explain: EXPLAIN.star[cell.star] });
    if (cell.god && label.indexOf(cell.god) === -1) items.push({ label: label + '宮神', score: sign * (GOD_LUCK[cell.god]), reason: cell.god, explain: EXPLAIN.god[cell.god] });
    if (cell.isMenPo) items.push({ label: label + '門迫', score: sign * (-2), reason: cell.gate + '受' + cell.name + '剋', explain: '門受宮剋，事情受環境壓制，推行困難' });
    if (cell.isMu || cell.isMuJi) items.push({ label: label + '入墓', score: sign * (-2), reason: '天盤干入墓', explain: '入墓主力量收藏、停滯，難以發揮' });
    if (cell.isXing) items.push({ label: label + '擊刑', score: sign * (-2), reason: '天盤干擊刑', explain: '擊刑主刑傷、糾紛、內耗' });
    if (cell.isHourKong || cell.isDayKong) items.push({ label: label + '空亡', score: sign * (-1), reason: (cell.isHourKong ? '時空' : '日空'), explain: '空亡主落空、力量減弱，待填實' });
    if (cell.isMa) items.push({ label: label + '馬星', score: sign * (1), reason: '驛馬主動', explain: '馬星主走動、變動、出行有利' });
  }
  function relation(a, b) {
    if (a === b) return { score: 1, text: '比和' };
    if (GEN[b] === a) return { score: 2, text: '生我' };
    if (GEN[a] === b) return { score: 0, text: '我生（洩）' };
    if (CTL[b] === a) return { score: -2, text: '剋我' };
    return { score: 1, text: '我剋（可控）' };
  }
function palaceOfGod(r, god) { return Object.values(r.palaces).filter(function (c) { return c.god === god; })[0]; }
  function palaceOfStar(r, star) { return Object.values(r.palaces).filter(function (c) { return c.star === star; })[0]; }
  function analyze(r, category) {
    var items = [];
    var dayStem = r.pillars.day[0] === '甲' ? r.zhiFu.dunYi : r.pillars.day[0];
    var dayCell = palaceOfStem(r, dayStem);
    var hourStem = r.pillars.hourStem === '甲' ? r.zhiFu.dunYi : r.pillars.hourStem;
    var hourCell = palaceOfStem(r, hourStem);
    var mainCell, mainName;
    if (category === '財運生意') {
      mainCell = palaceOfGate(r, '生門'); mainName = '生門（財源用神）';
      checkPalace(items, mainName, mainCell, r);
      checkPalace(items, '戊（資本）', palaceOfStem(r, '戊'), r);
    } else if (category === '感情婚姻') {
      mainCell = palaceOfGod(r, '六合'); mainName = '六合（感情用神）';
      checkPalace(items, mainName, mainCell, r);
      var yi = palaceOfStem(r, '乙'), geng = palaceOfStem(r, '庚');
      checkPalace(items, '乙（女方）', yi, r);
      checkPalace(items, '庚（男方）', geng, r);
      if (yi && geng) { var rl = relation(yi.element, geng.element);
        items.push({ label: '乙宮與庚宮關係', score: rl.score, reason: yi.element + '對' + geng.element + '：' + rl.text, explain: '男女雙方五行關係：生我得助力，剋我受壓，我剋可掌握，我生要付出' }); }
    } else if (category === '健康疾病') {
      mainCell = palaceOfStar(r, '天芮'); mainName = '天芮（病星）';
      checkPalace(items, mainName + '病勢', mainCell, r, -1);
      checkPalace(items, '死門病勢', palaceOfGate(r, '死門'), r, -1);
      items.push({ label: '健康計分說明', score: 0, reason: '病勢越強分越低', explain: '天芮同死門代表疾病，佢哋旺相、得吉門吉神即病勢強，所以反向計分' });
    } else {
      category = '事業工作';
      mainCell = palaceOfGate(r, '開門'); mainName = '開門（事業用神）';
      checkPalace(items, mainName, mainCell, r);
      checkPalace(items, '值符（上司大局）', r.palaces[r.zhiFu.palace], r);
    }
    checkPalace(items, '日干' + r.pillars.day[0] + '（求測者）', dayCell, r);
    if (dayCell && mainCell) { var rel = relation(dayCell.element, mainCell.element);
      items.push({ label: '日干宮與' + mainName + '宮關係', score: rel.score, reason: dayCell.element + '對' + mainCell.element + '：' + rel.text, explain: '你與事情用神嘅五行關係：生我得助力，剋我受壓，我剋可掌握，我生要付出' }); }
    if (dayCell && hourCell) { var rel2 = relation(dayCell.element, hourCell.element);
      items.push({ label: '日干宮與時干宮關係', score: rel2.score, reason: dayCell.element + '對' + hourCell.element + '：' + rel2.text, explain: '你與事情本身嘅五行關係' }); }
    var total = items.reduce(function (s, i) { return s + i.score; }, 0);
    var verdict = total >= 8 ? '偏吉：條件較好，可積極推進'
      : total >= 3 ? '中平偏吉：有機會，留意扣分項'
      : total >= -2 ? '中平：好壞參半，宜謹慎'
      : total >= -7 ? '中平偏凶：阻力較大，宜守不宜攻'
      : '偏凶：條件不利，宜暫緩';
    var positives = items.filter(function (i) { return i.score > 0; }).sort(function (a, b) { return b.score - a.score; }).slice(0, 3);
    var negatives = items.filter(function (i) { return i.score < 0; }).sort(function (a, b) { return a.score - b.score; }).slice(0, 3);
    var summary = '整體睇，' + verdict + '。'
      + (positives.length ? '有利因素主要係' + positives.map(function (i) { return i.label + '（' + i.reason + '）'; }).join('、') + '。' : '')
      + (negatives.length ? '要留意' + negatives.map(function (i) { return i.label + '（' + i.reason + '）'; }).join('、') + '。' : '冇明顯不利因素。');
    return { category: category, items: items, total: total, verdict: verdict, summary: summary };
  }
  function analyzeCareer(r) { return analyze(r, '事業工作'); }


  var GEJU = {
    '戊丙': ['青龍返首', 2, '大吉，謀事可成'], '丙戊': ['飛鳥跌穴', 2, '大吉，事半功倍'],
    '乙辛': ['青龍逃走', -2, '破財、人走'], '辛乙': ['白虎猖狂', -2, '凶，遠行多殃'],
    '庚丙': ['太白入熒', -2, '客來犯主，防外來競爭'], '丙庚': ['熒入太白', -1, '破耗，賊退'],
    '庚戊': ['天乙伏宮', -2, '大凶，百事不宜謀'], '戊庚': ['值符飛宮', -2, '吉事不吉，凶事更凶'],
    '庚癸': ['大格', -2, '凶，遠行不利'], '庚壬': ['小格', -1, '移蕩不利'],
    '庚己': ['刑格', -2, '刑傷糾紛'], '己庚': ['刑格', -2, '刑傷糾紛'],
    '丁壬': ['五神互合', 1, '貴人恩詔，測婚多合'], '壬壬': ['蛇入地羅', -1, '外人纏繞，內事索索'],
    '乙庚': ['奇儀相合', 1, '乙庚合，得吉門有合象'], '庚乙': ['奇儀相合', 1, '乙庚合，得吉門有合象'],
    '丙辛': ['奇儀相合', 1, '丙辛合，得吉門有合象'], '辛丙': ['奇儀相合', 1, '丙辛合，得吉門有合象'],
    '壬丁': ['奇儀相合', 1, '丁壬合，得吉門有合象']
  };
  function gejuOf(r) {
    var out = [];
    Object.values(r.palaces).forEach(function (c) {
      if (!c.tianPanGan || !c.diPanGan) return;
      var g = GEJU[c.tianPanGan + c.diPanGan];
      if (g) out.push({ palace: c.name, name: g[0], score: g[1], explain: g[2], combo: c.tianPanGan + '加' + c.diPanGan });
    });

    Object.values(r.palaces).forEach(function (c) {
      if (['乙','丙','丁'].indexOf(c.tianPanGan) >= 0 && c.isZhiShiGate)
        out.push({ palace: c.name, name: '三奇得使', score: 2, explain: '天盤' + c.tianPanGan + '奇臨值使門，百事皆宜', combo: c.tianPanGan + '臨值使' });
      if ((c.tianPanGan === '乙' && c.palace === 3) || (c.tianPanGan === '丙' && c.palace === 4) || (c.tianPanGan === '丁' && c.palace === 9))
        out.push({ palace: c.name, name: '奇遊祿位', score: 1, explain: c.tianPanGan + '奇到祿位，宜上官求財', combo: c.tianPanGan + '到' + c.name });
      if ((c.tianPanGan === '乙' && c.palace === 3) || (c.tianPanGan === '丙' && c.palace === 9) || (c.tianPanGan === '丁' && c.palace === 7))
        out.push({ palace: c.name, name: '三奇升殿', score: 1, explain: c.tianPanGan + '奇升殿，百事吉利', combo: c.tianPanGan + '到' + c.name });
      if (c.tianPanGan === '丙' && (c.gate === '生門' || c.gate === '開門') && c.diPanGan === '丁')
        out.push({ palace: c.name, name: '天遁', score: 2, explain: '丙奇生開門合地丁，百事皆宜', combo: '丙加丁臨' + c.gate });
      if (c.tianPanGan === '乙' && c.gate === '開門' && c.diPanGan === '己')
        out.push({ palace: c.name, name: '地遁', score: 2, explain: '乙奇開門合地己，宜守藏置業', combo: '乙加己臨開門' });
      if (c.tianPanGan === '丁' && c.gate === '休門' && c.god === '太陰')
        out.push({ palace: c.name, name: '人遁', score: 2, explain: '丁奇休門合太陰，宜求人辦事', combo: '丁臨休門太陰' });
    });
    return out;
  }
  function palaceOfPick(r, pick) {
    var kind = pick.split(':')[0], name = pick.split(':')[1];
    if (kind === '門') return palaceOfGate(r, name);
    if (kind === '星') return palaceOfStar(r, name);
    if (kind === '神') return palaceOfGod(r, name);
    return palaceOfStem(r, name);
  }
  function analyzeCustom(r, picks) {
    var items = [];
    var dayStem = r.pillars.day[0] === '甲' ? r.zhiFu.dunYi : r.pillars.day[0];
    var dayCell = palaceOfStem(r, dayStem);
    var mainCell = null, mainName = '';
    picks.forEach(function (pick, idx) {
      var cell = palaceOfPick(r, pick);
      var name = pick.split(':')[1];
      checkPalace(items, name + '（自訂用神）', cell, r);
      if (idx === 0) { mainCell = cell; mainName = name; }
    });
    checkPalace(items, '日干' + r.pillars.day[0] + '（求測者）', dayCell, r);
    if (dayCell && mainCell) { var rel = relation(dayCell.element, mainCell.element);
      items.push({ label: '日干宮與' + mainName + '宮關係', score: rel.score, reason: dayCell.element + '對' + mainCell.element + '：' + rel.text, explain: '你與自訂用神嘅五行關係：生我得助力，剋我受壓，我剋可掌握，我生要付出' }); }
    var total = items.reduce(function (s, i) { return s + i.score; }, 0);
    var verdict = total >= 8 ? '偏吉：條件較好，可積極推進' : total >= 3 ? '中平偏吉：有機會，留意扣分項' : total >= -2 ? '中平：好壞參半，宜謹慎' : total >= -7 ? '中平偏凶：阻力較大，宜守不宜攻' : '偏凶：條件不利，宜暫緩';
    var positives = items.filter(function (i) { return i.score > 0; }).sort(function (a, b) { return b.score - a.score; }).slice(0, 3);
    var negatives = items.filter(function (i) { return i.score < 0; }).sort(function (a, b) { return a.score - b.score; }).slice(0, 3);
    var summary = '整體睇，' + verdict + '。' + (positives.length ? '有利因素主要係' + positives.map(function (i) { return i.label + '（' + i.reason + '）'; }).join('、') + '。' : '') + (negatives.length ? '要留意' + negatives.map(function (i) { return i.label + '（' + i.reason + '）'; }).join('、') + '。' : '冇明顯不利因素。');
    return { category: '自訂用神', items: items, total: total, verdict: verdict, summary: summary };
  }


  var api = {
    analyzeCareer: analyzeCareer,
    analyze: analyze,
    analyzeCustom: analyzeCustom,
    gejuOf: gejuOf,
    paiPan: paiPan,
    solarTermUtcMs: function (year, termName) {
      var t = TERMS.filter(function (x) { return x.name === termName; })[0];
      if (!t) throw new Error('未知節氣：' + termName);
      return solarTermUtcMs(year, t);
    },
    sunApparentLongitude: sunApparentLongitude,
    dayGanzhiIndex: dayGanzhiIndex,
    ganzhiName: ganzhiName,
    formatHkt: formatHkt,
    PALACES: PALACES, CIRCLE: CIRCLE, TERMS: TERMS,
    STEM_ELEMENT: STEM_ELEMENT, GATE_ELEMENT: GATE_ELEMENT, STAR_ELEMENT: STAR_ELEMENT
  };

  global.Qimen = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
