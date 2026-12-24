/* 均線趨勢訊號(computeTrend)的迴歸測試。
   重點測 pyramidCount 有沒有真的遞增/歸零 —— 這正是原本參考實作那個 bug 的位置
   (只在訊息字串裡 +1,實際回傳值從沒更新或在 RECOVER/EXIT 時歸零)。
   純函式測試,不用連網、不用真的跑 app,直接餵手刻的 priceHistory 陣列。 */
const el = (id) => ({ id, innerHTML:'', textContent:'', value:'', style:{}, dataset:{}, scrollTop:0,
  classList:{toggle(){},add(){},remove(){},contains(){return false;}}, addEventListener(){}, closest(){return null;} });
const store = {};
global.document = { activeElement:null, getElementById:id=>store[id]||(store[id]=el(id)),
  querySelectorAll:()=>[], querySelector:()=>null, addEventListener(){} };
global.window = { claude: undefined };
global.fetch = async () => { throw new Error('offline'); };
global.localStorage = { _d:{}, get length(){return Object.keys(this._d).length;},
  key(i){const k=Object.keys(this._d);return i<k.length?k[i]:null;},
  getItem(k){return this._d[k]??null;}, setItem(k,v){this._d[k]=String(v);}, removeItem(k){delete this._d[k];} };

const fs = require('fs');
const src = fs.readFileSync(__dirname + '/../docs/index.html', 'utf8');
const blocks = [...src.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
const appJs = blocks.sort((a, b) => b.length - a.length)[0];
eval(appJs + `globalThis.A = { computeTrend, defaultTrendParams, mergeHistory, normalize, PRICE_HIST_KEEP,
  computeExposurePlan, renderExposurePlanCard, onClick, renderAll, trendChanges, renderTrendTab, sampleData, adjustForSplits, applyKnownSplitRatios, get state(){return state}, set state(v){state=v}, emptyState, onField, renderLeverage, exitScenario, computePosition, trendHistoryGap, defaultFee, renderOverview, set levTab(v){ levTab = v; },
  exposureTodo, captureOwnBase, keepFieldsOldVersionsDrop, ownGroupStart, trendDrawdown, followSignal, set backtestFullHistory(v){ backtestFullHistory = v; } };`);

const bugs = [];
const must = (cond, msg) => { if (!cond) bugs.push(msg); };

function mkHist(prices){
  const d0 = new Date('2020-01-01');
  return prices.map((c, i) => {
    const d = new Date(d0); d.setDate(d0.getDate() + i);
    return { d: d.toISOString().slice(0, 10), c };
  });
}

// 一段刻意設計過的價格路徑(用 maFast:5/maSlow:10 這種短週期,方便少量資料就能跑完整個循環):
// 先漲(進 HOLD)→ 急跌(EXIT)→ 緩跌兩段(各觸發一次 ADD,共兩層,達 pyramidLevels 上限後不再加碼)
// → 強力反彈(RECOVER,應該歸零)→ 再急跌(第二次 EXIT,應該再歸零)→ 緩跌(第二輪 ADD,應該從 1 開始不是接著 2)
const prices = [];
for (let i = 0; i < 40; i++) prices.push(80 + i * 1.25);        // 上漲進場
for (let i = 0; i < 5; i++) prices.push(130 - i * 8);           // 急跌 → EXIT
for (let i = 0; i < 10; i++) prices.push(98 - i * 1.2);         // 緩跌 → ADD #1
for (let i = 0; i < 5; i++) prices.push(86 - i * 3);
for (let i = 0; i < 10; i++) prices.push(74 - i * 0.5);         // 緩跌 → ADD #2(觸頂 pyramidLevels）
for (let i = 0; i < 5; i++) prices.push(69 - i * 3);
for (let i = 0; i < 15; i++) prices.push(57 + i * 3.5);         // 強力反彈 → RECOVER
for (let i = 0; i < 6; i++) prices.push(109 - i * 8);           // 再急跌 → 第二次 EXIT
for (let i = 0; i < 3; i++) prices.push(69 - i * 3);            // 再緩跌一步 → 第二輪 ADD #1

const trend = { maFast:5, maSlow:10, exitBuffer:0.9, recoverSlopeThreshold:1.0,
                recoverStrongRebound:1.05, pyramidGap:0.10, pyramidLevels:2 };
function trendAt(n){
  return A.computeTrend({ key:'t', id:'TEST', leverage:2, trend, priceHistory: mkHist(prices.slice(0, n)) });
}

console.log('資料不足時的形狀');
const insufficient = trendAt(10);   // barsNeeded = maSlow+1 = 11,只給 10 筆
must(insufficient.status === 'WATCH', '資料不足時 status 應該是 WATCH,實際是 ' + insufficient.status);
must(insufficient.maFast === null && insufficient.maSlow === null, '資料不足時均線應該是 null,不能讓 NaN 流出去');
must(insufficient.barsAvailable === 10 && insufficient.barsNeeded === 11, 'barsAvailable/barsNeeded 沒算對');
console.log('  ok');

console.log('狀態機與 pyramidCount 全流程(迴歸測試:原本那個 bug 的位置)');
const checkpoints = [
  [11, 'HOLD', 0],   // 一開始就處在上漲段,足夠資料後直接判定 HOLD
  [44, 'WAIT_RECOVER', 0],   // 急跌跌破出場線 → 第一次 EXIT,pyramidCount 歸零
  [49, 'WAIT_RECOVER', 1],   // 緩跌觸發第一層加碼
  [59, 'WAIT_RECOVER', 2],   // 緩跌觸發第二層加碼(達 pyramidLevels 上限)
  [78, 'HOLD', 0],           // 強力反彈 → RECOVER,狀態轉 HOLD 且 pyramidCount 真的歸零(不是還停在 2)
  [94, 'WAIT_RECOVER', 0],   // 再次急跌 → 第二次 EXIT,pyramidCount 再次歸零
  [99, 'WAIT_RECOVER', 1],   // 第二輪加碼從 1 開始,不是接著上一輪的 2
];
for (const [n, expStatus, expPyr] of checkpoints){
  const t = trendAt(n);
  console.log(`  n=${n} price=${prices[n-1].toFixed(1)} → status=${t.status} pyramidCount=${t.pyramidCount}`);
  must(t.status === expStatus, `n=${n} 狀態應為 ${expStatus},實際是 ${t.status}`);
  must(t.pyramidCount === expPyr, `n=${n} pyramidCount 應為 ${expPyr},實際是 ${t.pyramidCount}(這正是原本那個 bug 會出現的位置)`);
}

console.log('第二層之後不會再繼續加碼(即使繼續下跌)');
const capA = trendAt(59), capB = trendAt(70);   // 59 之後到 78(RECOVER)之前都應該卡在 pyramidLevels
must(capA.pyramidCount === 2 && capB.pyramidCount === 2 && capB.status === 'WAIT_RECOVER',
     '超過 pyramidLevels 之後 pyramidCount 不該再增加(得到 n=70 → ' + capB.pyramidCount + ')');
console.log('  ok');

console.log('cushionPct:只有 HOLD 時才有意義');
const holdPoint = trendAt(20);
must(holdPoint.status === 'HOLD' && typeof holdPoint.cushionPct === 'number' && holdPoint.cushionPct > 0,
     'HOLD 時 cushionPct 應該是正數,實際是 ' + holdPoint.cushionPct);
const exitLineAt20 = holdPoint.maFast * holdPoint.params.exitBuffer;
must(Math.abs(holdPoint.cushionPct - (1 - exitLineAt20 / holdPoint.lastClose) * 100) < 1e-9,
     'cushionPct 應該是「再跌幾 % 就出場」= (1 − 出場線 ÷ 收盤) × 100,實際是 ' + holdPoint.cushionPct);
must(holdPoint.cushionPct < 100, 'cushionPct 是往下跌的百分比,不可能超過 100%');
const waitPoint = trendAt(50);
must(waitPoint.status === 'WAIT_RECOVER' && waitPoint.cushionPct === null,
     'WAIT_RECOVER 時 cushionPct 應該是 null,實際是 ' + waitPoint.cushionPct);
console.log('  ok');

console.log('defaultTrendParams:槓桿 >=2 用較慢的組合,1x 用較快的組合');
const p2 = A.defaultTrendParams(2), p1 = A.defaultTrendParams(1);
must(p2.maSlow > p1.maSlow, '正2 的慢線應該比 1x 慢(較不容易被洗出場)');
must(p2.pyramidLevels >= p1.pyramidLevels, '正2 的加碼層數不該比 1x 少');
console.log('  ok');

console.log('mergeHistory:分割造成的假斷崖要被還原成連續序列(迴歸測試:00631L 2026-03 真實發生過)');
(function testSplitAdjust(){
  // 模擬 TWSE STOCK_DAY 的原始列格式:[ROC日期,量,額,開,高,低,收,漲跌,筆數]
  const rocRow = (rocDate, close) => [rocDate, '0', '0', '0', '0', '0', String(close), '0', '0'];
  // 分割前:緩緩上漲到 443 附近;分割後(比例 0.0435,近似 00631L 實際發生的那次):接著從 19 附近開始
  const before = [];
  for (let i = 0; i < 10; i++) before.push(rocRow(`115/03/${String(10+i).padStart(2,'0')}`, 420 + i * 2.5));
  const after = [];
  for (let i = 0; i < 5; i++) after.push(rocRow(`115/04/${String(1+i).padStart(2,'0')}`, 19 + i * 0.3));

  let hist = A.mergeHistory([], before);
  must(hist.length === 10, '分割前的資料筆數不對(得到 ' + hist.length + ')');
  hist = A.mergeHistory(hist, after);   // 模擬回補時逐月合併,分割後的資料在下一次合併才進來
  must(hist.length === 15, '合併後總筆數不對(得到 ' + hist.length + ')');

  let maxJump = 0;
  for (let i = 1; i < hist.length; i++){
    const ratio = hist[i].c / hist[i - 1].c;
    maxJump = Math.max(maxJump, Math.abs(ratio - 1));
  }
  console.log('  還原後最大單日變動幅度:', (maxJump * 100).toFixed(1) + '%');
  must(maxJump < 0.4, '分割斷崖沒有被還原,均線會被這個假訊號帶歪(最大單日變動 ' + (maxJump*100).toFixed(1) + '%)');

  const oldPrice = hist[0].c;
  console.log('  分割前第一筆原始收盤 420,還原後變成', oldPrice.toFixed(2), '(應該跟分割後的價格尺度接近,不是 420)');
  must(oldPrice < 30, '分割前的價格沒有被換算到跟分割後同一個尺度(得到 ' + oldPrice.toFixed(2) + ')');
})();
console.log('  ok');

console.log('mergeHistory:從最新月份往回逐月合併時,分割前每個月的交界不能被誤判成分割(迴歸測試:抹掉 130 幾天漲跌、回測數字失真)');
(function testBackwardMergeKeepsReturns(){
  // 每天漲 1%,分割(1 拆 20)發生在 4 月第一個交易日。照回補的順序從新到舊逐月合併:
  // 4 月 → 3 月 → 2 月 → 1 月。正確的還原結果,每一天對前一天都應該是 +1%——
  // 只有分割當天會被偵測時的比例吃掉(那天漲跌變 0),其他月份交界不能再被抹掉。
  const rocRow = (iso, close) => [(Number(iso.slice(0,4)) - 1911) + '/' + iso.slice(5,7) + '/' + iso.slice(8), '0','0','0','0','0', close.toFixed(4), '0','0'];
  const days = [];
  for (let d = new Date('2026-01-05'); d <= new Date('2026-04-30'); d.setDate(d.getDate() + 1)){
    if (d.getDay() === 0 || d.getDay() === 6) continue;
    days.push(d.toISOString().slice(0, 10));
  }
  let p = 100;
  const raw = days.map(d => { p *= 1.01; return { d, c: d >= '2026-04-01' ? p / 20 : p }; });
  const splits = [];
  let hist = [];
  for (const m of ['2026-04', '2026-03', '2026-02', '2026-01']){
    hist = A.mergeHistory(hist, raw.filter(r => r.d.startsWith(m)).map(r => rocRow(r.d, r.c)), Infinity, splits);
  }
  must(hist.length === days.length, `合併後筆數不對:${hist.length} vs ${days.length}`);
  must(splits.length === 1 && splits[0].d === days.find(d => d >= '2026-04-01'),
       `應該只記到一次分割(在 4 月第一個交易日),得到 ${JSON.stringify(splits)}`);
  const flat = [];
  for (let i = 1; i < hist.length; i++){
    if (Math.abs(hist[i].c / hist[i - 1].c - 1.01) > 0.001) flat.push(hist[i].d);
  }
  must(flat.length <= 1, `除了分割當天,每天都應該是 +1%,但這些天的漲跌被改掉了:${flat.join(', ')}`);
  // 之後再重抓一次 2 月(模擬補缺口/重按回補),已記錄的分割要直接套用,不能再動到其他天
  hist = A.mergeHistory(hist, raw.filter(r => r.d.startsWith('2026-02')).map(r => rocRow(r.d, r.c)), Infinity, splits);
  const flat2 = [];
  for (let i = 1; i < hist.length; i++){
    if (Math.abs(hist[i].c / hist[i - 1].c - 1.01) > 0.001) flat2.push(hist[i].d);
  }
  must(splits.length === 1 && flat2.length <= 1, `重抓已有的月份後資料被改掉了:${flat2.join(', ')} / ${JSON.stringify(splits)}`);
})();
console.log('  ok');

console.log('normalize():舊版存下來、沒有 splits 欄位的自動報價歷史要清掉重抓(已經被假分割抹過,無從還原)');
(function testSplitMigration(){
  const ph = [{ d:'2026-01-02', c:10 }, { d:'2026-01-05', c:11 }];
  const s = A.normalize({ instruments: [
    { key:'a', id:'00631L', leverage:2, auto:true, priceHistory: ph },
    { key:'b', id:'00685L', leverage:2, auto:true, priceHistory: ph, splits: [] },
    { key:'c', id:'MYFUND', leverage:1, auto:false, priceHistory: ph }
  ]});
  must(s.instruments[0].priceHistory.length === 0, '舊版(沒有 splits)的自動報價歷史應該被清掉');
  must(s.instruments[1].priceHistory.length === 2, '新版(有 splits)的歷史不該被清掉');
  must(s.instruments[2].priceHistory.length === 2, '手動(不自動抓報價)標的的歷史不是從證交所回補的,不該被清掉');
  must(s.instruments.every(it => Array.isArray(it.splits)), 'normalize 之後每個標的都要有 splits 陣列');
})();
console.log('  ok');

console.log('00631L 分割用公告比例 1 拆 22,分割當天的真實漲跌要保留(反推比例會把那天吃掉)');
(function testKnownSplitRatio(){
  const rocRow = (iso, close) => [(Number(iso.slice(0,4)) - 1911) + '/' + iso.slice(5,7) + '/' + iso.slice(8), '0','0','0','0','0', close.toFixed(4), '0','0'];
  // 分割前 440 → 分割當天大盤跌,淨值跌 5%:440/22*0.95 = 19
  const pre  = [['2026-03-12', 430], ['2026-03-13', 440]];
  const post = [['2026-03-16', 19], ['2026-03-17', 19.19]];
  for (const [id, expectRatio] of [['00631L', 1 / 22], ['XXXX', 19 / 440]]){
    const splits = [];
    let hist = A.mergeHistory([], post.map(r => rocRow(...r)), Infinity, splits, id);
    hist = A.mergeHistory(hist, pre.map(r => rocRow(...r)), Infinity, splits, id);   // 跟回補一樣從新到舊
    must(splits.length === 1 && Math.abs(splits[0].ratio - expectRatio) < 1e-12,
         `${id} 記錄的分割比例應該是 ${expectRatio},得到 ${JSON.stringify(splits)}`);
    if (id === '00631L'){
      const day = hist[2].c / hist[1].c - 1;
      must(Math.abs(day - (-0.05)) < 0.001, `00631L 分割當天應該保留 -5% 的真實漲跌,得到 ${(day * 100).toFixed(2)}%`);
    }
  }
  // 已經用反推比例存下來的歷史:換成公告比例,分割前的價格整段跟著校正,再跑一次不會再動
  const obs = 19 / 440;
  const old = [{ d:'2026-03-13', c: 440 * obs }, { d:'2026-03-16', c: 19 }];
  const sp = [{ d:'2026-03-16', ratio: obs }];
  must(A.applyKnownSplitRatios('00631L', old, sp) === true, '反推比例應該被校正');
  must(Math.abs(old[0].c - 20) < 1e-3 && sp[0].ratio === 1 / 22, `校正後分割前一天應該是 440/22=20,得到 ${old[0].c} / ${sp[0].ratio}`);
  must(A.applyKnownSplitRatios('00631L', old, sp) === false && Math.abs(old[0].c - 20) < 1e-3, '已經是公告比例時再呼叫不該再改');
  // normalize 載入時就會校正(使用者已經抓好的資料不用重抓)
  const s = A.normalize({ instruments: [{ key:'k', id:'00631L', leverage:2, auto:true,
    priceHistory: [{ d:'2026-03-13', c: 440 * obs }, { d:'2026-03-16', c: 19 }], splits: [{ d:'2026-03-16', ratio: obs }] }] });
  must(Math.abs(s.instruments[0].priceHistory[0].c - 20) < 1e-3, `normalize 應該把舊的反推比例校正成 1/22,得到 ${s.instruments[0].priceHistory[0].c}`);
})();
console.log('  ok');

console.log('mergeHistory:證交所回「--」或欄位不齊的列要略過,不能蓋掉已經存好的收盤價(迴歸測試:壓測看到歷史被刪)');
(function testBadRowsDontOverwrite(){
  // 價格放在同一個價位(1,2xx),才不會被分割偵測當成一天漲 12 倍的反向分割
  const good = [['115/09/01','0','0','0','0','0','1,200.50','0','0'], ['115/09/02','0','0','0','0','0','1,201.00','0','0']];
  let hist = A.mergeHistory([], good, Infinity, []);
  hist = A.mergeHistory(hist, [['115/09/01','','','','','','--','',''], ['115/09/02','0','0','0','0'], null, 'oops', ['115/9/3','0','0','0','0','0','1,234.00','0','0']], Infinity, []);
  must(hist.length === 3 && hist[0].c === 1200.5 && hist[1].c === 1201, `壞列不該蓋掉好資料:${JSON.stringify(hist)}`);
  must(hist[2].d === '2026-09-03' && hist[2].c === 1234, `沒補零的日期、千分位逗號應該照樣解析:${JSON.stringify(hist[2])}`);
})();
console.log('  ok');

console.log('adjustForSplits:資料缺口造成的真實累積漲跌,不該被誤判成分割(迴歸測試:實際發生過,把 2015 年的資料錯誤打折)');
(function testGapNotSplit(){
  // 模擬回補時中間漏了好幾個月:前段資料在 2015-06 附近,下一筆卻直接跳到 2016-01——
  // 兩倍槓桿股價半年內腰斬超過一半很正常(尤其一路下跌的行情),換算成單日比例
  // (10/22.95≈0.436)會落在舊版「< 0.6 就當分割」的誤判區間,不該被打折更早的資料。
  const before = [{ d:'2015-06-01', c:23.07 }, { d:'2015-06-02', c:22.95 }];
  const afterGap = [{ d:'2016-01-04', c:10.00 }, { d:'2016-01-05', c:10.30 }];
  const hist = A.adjustForSplits([...before, ...afterGap]);
  must(hist[0].c === 23.07 && hist[1].c === 22.95,
       `資料缺口(隔了超過 16 天)不該被當成分割,更早的資料不該被打折,得到 ${JSON.stringify(hist.slice(0,2))}`);
})();
console.log('  ok');

console.log('快線設得比慢線長:需要的天數要看比較長的那條,不能算出 null 讓訊號分頁壞掉(迴歸測試:隨機壓測抓到)');
(function testFastLongerThanSlow(){
  const p = Object.assign({}, trend, { maFast: 20, maSlow: 10 });
  const short = A.computeTrend({ key:'t', id:'T', leverage:2, trend: p, priceHistory: mkHist(prices.slice(0, 15)) });
  must(short.barsNeeded === 21 && short.status === 'WATCH', `快線 20、慢線 10 時至少要 21 天,15 天應該是 WATCH,得到 need=${short.barsNeeded} ${short.status}`);
  const full = A.computeTrend({ key:'t', id:'T', leverage:2, trend: p, priceHistory: mkHist(prices) });
  must(full.maFast != null && full.maSlow != null, '資料夠長時快慢線都要算得出來');
})();
console.log('  ok');

console.log('狀態改變提醒:第一次算得出訊號時要安靜記下基準,之後狀態改變才提醒(迴歸測試:以前基準永遠是空的,提醒從沒出現過)');
(function(){
  A.state = A.sampleData();
  A.state.instruments.forEach(it => { it.trend.lastSeenStatus = ''; });
  A.renderAll();
  must(A.state.instruments.every(it => it.trend.lastSeenStatus), '重畫之後每檔都應該記下基準狀態');
  must(A.trendChanges().length === 0, '剛記下基準時不該跳提醒');
  const it = A.state.instruments[0];
  const was = it.trend.lastSeenStatus;
  it.trend.lastSeenStatus = was === 'HOLD' ? 'WAIT_RECOVER' : 'HOLD';   // 模擬:上次看到的是別的狀態,現在變了
  A.renderAll();
  must(A.trendChanges().length === 1, `狀態跟上次看到的不一樣時應該提醒,得到 ${A.trendChanges().length} 則`);
  must(it.trend.lastSeenStatus !== was, '已經有基準的不該被自動覆蓋(要等使用者按知道了)');
})();
console.log('  ok');

console.log('接刀加碼(狀態還是 WAIT_RECOVER、只有層數變)也要跳提醒(迴歸測試:以前只比狀態,兩次加碼都不會提醒)');
(function(){
  // 找一段隨機路徑:某天剛出場(接刀 0 層),之後某天加碼到第 1 層
  let seed = 3; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  let found = null;
  for (let k = 0; k < 200 && !found; k++){
    const hist = []; let p = 50; const d = new Date(2016, 0, 4);
    while (hist.length < 900){ d.setDate(d.getDate() + 1); if (d.getDay() % 6 === 0) continue;
      p *= 1 + (rnd() - 0.5) * 0.05 + (hist.length > 500 ? -0.004 : 0.002);
      hist.push({ d: d.toISOString().slice(0, 10), c: Math.round(p * 100) / 100 }); }
    const it = { key:'k', id:'00631L', leverage:2, trend: A.defaultTrendParams(2), priceHistory: [] };
    let exitAt = -1;
    for (let n = 260; n <= hist.length; n++){
      it.priceHistory = hist.slice(0, n);
      const t = A.computeTrend(it);
      if (exitAt < 0 && t.status === 'WAIT_RECOVER' && t.pyramidCount === 0) exitAt = n;
      if (exitAt > 0 && t.status === 'WAIT_RECOVER' && t.pyramidCount === 1){ found = { hist, exitAt, addAt: n }; break; }
      if (exitAt > 0 && t.status === 'HOLD') exitAt = -1;
    }
  }
  must(found, '找不到「出場後接刀第 1 層」的路徑,這個測試沒測到東西');
  if (!found) return;
  A.state = A.emptyState();
  A.state.instruments = A.state.instruments.filter(x => x.id === '00631L');
  const it = A.state.instruments[0];
  it.priceHistory = found.hist.slice(0, found.exitAt); it.splits = [];
  it.trend.lastSeenStatus = 'HOLD'; it.trend.lastSeenLayers = 0;
  must(A.trendChanges().length === 1, '剛跌破出場線應該提醒');
  A.onClick({ dataset:{ act:'ack-trend', id: it.key } });        // 看過了:WAIT_RECOVER、0 層
  must(A.trendChanges().length === 0, '按了知道了之後不該再提醒');
  it.priceHistory = found.hist.slice(0, found.addAt);           // 過了幾天,加碼到第 1 層
  const ch = A.trendChanges();
  must(ch.length === 1, `接刀加碼第 1 層沒有提醒(狀態還是 WAIT_RECOVER,只有層數變了)`);
  const html = A.renderTrendTab();
  must(/接刀加碼第 1 層/.test(html), '提醒文字沒寫出接刀加碼第幾層');
  A.onClick({ dataset:{ act:'ack-trend', id: it.key } });
  must(A.trendChanges().length === 0, '加碼後按知道了還在提醒');
  // 舊資料只記了狀態、沒記層數:不能因此跳假提醒,要安靜補上
  it.trend.lastSeenLayers = -1;
  A.renderAll();
  must(it.trend.lastSeenLayers === 1 && A.trendChanges().length === 0, `舊資料沒有層數時要安靜補上現在的層數(得到 ${it.trend.lastSeenLayers})`);
})();
console.log('  ok');

console.log('一檔出場、兩檔市值不一樣:減碼金額照市值比例分,不能叫小的那檔賣超過自己的市值(迴歸測試:以前寫各半)');
(function(){
  const mk = (fallDays) => { const h = []; let c = 20; const d = new Date(2023, 0, 2);
    for (let i = 0; h.length < 320 + fallDays; i++){ d.setDate(d.getDate() + 1); if (d.getDay() % 6 === 0) continue;
      c *= h.length < 320 ? 1.002 : 0.985; h.push({ d: d.toISOString().slice(0, 10), c: Math.round(c * 1000) / 1000 }); }
    return h; };
  A.state = A.emptyState();
  const [a, b] = A.state.instruments;   // 00631L 出場、00685L 續抱
  b.priceHistory = mk(0); b.splits = [];
  let fall = 0;
  for (let f = 5; f < 60; f++){ a.priceHistory = mk(f); const t = A.computeTrend(a); if (t.status === 'WAIT_RECOVER' && t.pyramidCount === 0){ fall = f; break; } }
  must(fall > 0, '造不出「剛出場還沒接刀」的路徑');
  a.priceHistory = mk(fall); a.splits = [];
  a.price = 10; a.shares = 70000;   // 市值 70 萬
  b.price = 10; b.shares = 30000;   // 市值 30 萬
  A.state.trades = [];
  const plan = A.computeExposurePlan();
  must(plan && plan.progress === 0 && plan.deltaLoan < 0, `應該是目標 0%、要減碼:${JSON.stringify(plan && { progress: plan.progress, deltaLoan: plan.deltaLoan })}`);
  const txt = A.renderExposurePlanCard().replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  const m675 = /00685L 約 NT\$ ([\d,]+)/.exec(txt), m631 = /00631L 約 NT\$ ([\d,]+)/.exec(txt);
  must(m675 && m631, '減碼沒有逐檔寫金額:' + txt.slice(0, 200));
  if (m675) must(Number(m675[1].replace(/,/g, '')) <= 300000, `叫 00685L 賣 ${m675[1]},超過它的市值 30 萬`);
  must(!/各半/.test(txt.split('可考慮減碼')[1] || ''), '減碼還寫各半');
})();
console.log('  ok');

console.log('另外抱著 0050 時正2 出場:卡片要給「正2 全部賣掉」的金額,不能只寫降不到目標');
(function(){
  const mk = (fall) => { const h = []; let c = 20; const d = new Date(2023, 0, 2); while (h.length < 320 + fall){ d.setDate(d.getDate() + 1); if (d.getDay() % 6 === 0) continue; c *= h.length < 320 ? 1.002 : 0.985; h.push({ d: d.toISOString().slice(0, 10), c: Math.round(c * 1000) / 1000 }); } return h; };
  A.state = A.emptyState();
  const [a, b] = A.state.instruments;
  let f = 5; for (; f < 60; f++){ a.priceHistory = mk(f); const t = A.computeTrend(a); if (t.status === 'WAIT_RECOVER' && t.pyramidCount === 0) break; }
  b.priceHistory = mk(0); a.splits = []; b.splits = [];
  a.price = 10; a.shares = 50000; b.price = 10; b.shares = 50000;
  A.state.instruments.push({ key:'k50', id:'0050', name:'', leverage:1, price:100, shares:10000, auto:false, trend: A.defaultTrendParams(1), priceHistory:[], splits:[], splitsAcked:[] });
  const txt = A.renderExposurePlanCard().replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  must(/正2 全部賣掉 約 NT\$ 1,000,000/.test(txt), '0050 也算在曝險裡、正2 賣光到不了 0%,卡片要寫「正2 全部賣掉 約 NT$ 1,000,000」:' + txt.slice(0, 220));
})();
console.log('  ok');

console.log('normalize():Infinity 混進趨勢參數/歷史收盤價不能悄悄溜過去(迴歸測試:壓測抓到的 bug)');
(function testInfinityGuard(){
  // num() 只擋 NaN,擋不住 Infinity(parseFloat('Infinity') 是合法的);
  // 這些欄位後面會拿去做除法、比大小,混進 Infinity 會讓 computeTrend 整個壞掉。
  const s = A.normalize({ instruments: [{
    key:'k1', id:'00631L', name:'測試', leverage:2, price:10, shares:0, auto:true,
    trend: { maFast:Infinity, maSlow:-Infinity, exitBuffer:Infinity, recoverSlopeThreshold:Infinity,
             recoverStrongRebound:Infinity, pyramidGap:Infinity, pyramidLevels:Infinity },
    priceHistory: [{ d:'2026-01-01', c:Infinity }, { d:'2026-01-02', c:50 }], splits: []
  }]});
  const t = s.instruments[0].trend;
  ['maFast','maSlow','exitBuffer','recoverSlopeThreshold','recoverStrongRebound','pyramidGap','pyramidLevels']
    .forEach(k => must(Number.isFinite(t[k]), 'trend.' + k + ' 沒有擋掉 Infinity,得到 ' + t[k]));
  must(s.instruments[0].priceHistory.every(h => Number.isFinite(h.c)),
       'priceHistory 裡的 Infinity 收盤價沒有被濾掉');
  must(s.instruments[0].priceHistory.length === 1, 'Infinity 那筆應該被濾掉,只剩合法的那一筆(得到 ' + s.instruments[0].priceHistory.length + ' 筆)');
})();
console.log('  ok');

console.log('normalize():舊資料沒有 exposureTargets 欄位時,要救回預設值 130,不能救成 0(迴歸測試)');
(function testExposureTargetsMissingField(){
  // num() 把缺值收斂成 0,如果防呆邏輯沒有先判斷「欄位根本不存在」,
  // 會把「沒填」誤判成「填了 0」,導致 HOLD 目標曝險變成 0%(這正是使用者回報的 bug)。
  const s1 = A.normalize({ leverage: { creditLimit: 8000000 } });   // 完全沒有 exposureTargets
  must(s1.leverage.exposureTargets.hold === 130, 'hold 沒填時應該救回預設 130,得到 ' + s1.leverage.exposureTargets.hold);
  must(JSON.stringify(s1.leverage.exposureTargets.byLayer) === '[65,130]',
       'byLayer 沒填時應該救回預設 [65,130],得到 ' + JSON.stringify(s1.leverage.exposureTargets.byLayer));

  const s2 = A.normalize({ leverage: { exposureTargets: { byLayer: [50], hold: 200 } } });   // 使用者真的自己改過
  must(s2.leverage.exposureTargets.hold === 200, '使用者自己設的 200 不該被蓋掉,得到 ' + s2.leverage.exposureTargets.hold);
  must(s2.leverage.exposureTargets.byLayer[0] === 50, '使用者自己設的 byLayer[0]=50 不該被蓋掉,得到 ' + s2.leverage.exposureTargets.byLayer[0]);
})();
console.log('  ok');

console.log('computeExposurePlan():正2 曝險目標的代數解');
(function testExposurePlan(){
  function setupState(n631, n675, equityValue){
    const s = A.emptyState();
    s.leverage.creditLimit = 8000000;
    s.leverage.exposureTargets = { byLayer:[65, 130], hold:130 };
    const i631 = s.instruments.find(x => x.id === '00631L');
    const i675 = s.instruments.find(x => x.id === '00685L');
    [ [i631, n631], [i675, n675] ].forEach(([it, n]) => {
      it.trend = Object.assign({}, trend, { lastSeenStatus:'', lastSeenDate:'' });
      it.priceHistory = mkHist(prices.slice(0, n));
    });
    // 用股數*股價模擬目前市值(部位淨值),不透過 priceHistory(那個只管均線)
    if (equityValue > 0){
      i631.price = 1; i631.shares = equityValue / 2;
      i675.price = 1; i675.shares = equityValue / 2;
    }
    return s;
  }

  // 全部用自己的錢買(沒有借款)、曝險超過第 1 層目標 65%:卡片不能給「賣掉還房貸」(沒有房貸可還),
  // 照卡片寫的金額賣掉留現金,曝險要剛好回到 65%(整合模擬抓到:以前照「還房貸」的金額賣,降不到目標)
  {
    A.state = setupState(49, 49, 6000000);   // 市值 600 萬、額度 800 萬、沒有借款 → 曝險 85.7%
    const p0 = A.computeExposurePlan();
    must(p0.progress === 1 && p0.currentRatio > 65, `設定應該是第 1 層、曝險超過 65%:${p0.progress} ${p0.currentRatio}`);
    const txt = A.renderExposurePlanCard().replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
    must(!/錢拿去還房貸/.test(txt), '沒有借款還叫你「賣掉、錢拿去還房貸」');
    const m = /沒有房貸,賣掉的錢留著\) 約 NT\$ ([\d,]+)/.exec(txt);
    must(m, '沒有借款時要給「賣掉留現金」的金額:' + txt.slice(0, 200));
    if (m){
      const x = Number(m[1].replace(/,/g, ''));
      A.state.instruments.forEach(it => { it.shares -= x / 2; });   // 照卡片賣掉,錢留著
      const after = A.computeExposurePlan().currentRatio;
      must(Math.abs(after - 65) < 0.5, `照卡片賣完曝險應該回到 65%,得到 ${after.toFixed(2)}%`);
    }
    // 借款比要還的少:方案B 是「先還清、剩下留現金」,照它賣完還清也要回到目標
    A.state = setupState(49, 49, 6000000);
    A.state.leverage.draws = [{ id:'d', label:'x', amount:100000, useDate:'2025-01-01', note:'', repayments:[] }];
    A.state.instruments.forEach(it => { it.shares += 50000; });   // 多買的 10 萬是借的
    const txt2 = A.renderExposurePlanCard().replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
    const m2 = /先還清房貸 NT\$ 100,000、剩下留現金 約 NT\$ ([\d,]+)/.exec(txt2);
    must(m2, '借款只有 10 萬、要減的比這多時,方案B 要寫「先還清、剩下留現金」:' + txt2.slice(0, 260));
    if (m2){
      const x = Number(m2[1].replace(/,/g, ''));
      A.state.instruments.forEach(it => { it.shares -= x / 2; });
      A.state.leverage.draws[0].repayments.push({ id:'r', date: new Date().toISOString().slice(0, 10), amount: 100000 });
      const after = A.computeExposurePlan().currentRatio;
      must(Math.abs(after - 65) < 0.5, `照方案B 賣完、還清 10 萬後曝險應該回到 65%,得到 ${after.toFixed(2)}%`);
    }
  }

  // 兩檔都在 n=49(WAIT_RECOVER, pyramidCount=1)→ progress=1 → 目標 65%,equity=0(剛開始)
  A.state = setupState(49, 49, 0);
  let p = A.computeExposurePlan();
  console.log(`  兩檔都加碼第1層,equity=0: progress=${p.progress} target=${p.targetRatio}% deltaCash=${Math.round(p.deltaCash)}`);
  must(p.progress === 1, '兩檔都在第1層,progress 應該是 1,得到 ' + p.progress);
  must(p.targetRatio === 65, 'target 應該是 byLayer[0]=65,得到 ' + p.targetRatio);
  must(Math.abs(p.deltaCash - 3851852) < 5000, 'equity=0、目標65%、槓桿2倍時 deltaCash 應該 ≈385萬,得到 ' + Math.round(p.deltaCash));

  // 兩檔都到 n=78(HOLD)→ progress = N+1 = 3 → 目標 130%,equity 承接上一階算出的 385萬(全現金投入後)
  A.state = setupState(78, 78, 3851852);
  p = A.computeExposurePlan();
  console.log(`  兩檔都 HOLD,equity≈385萬: progress=${p.progress} target=${p.targetRatio}% deltaCash=${p.deltaCash} deltaLoan=${Math.round(p.deltaLoan)}`);
  must(p.progress === 3, '兩檔都 HOLD,progress 應該是 layerCount+1=3,得到 ' + p.progress);
  must(p.targetRatio === 130, 'target 應該是 hold=130,得到 ' + p.targetRatio);
  must(p.deltaCash === null || p.deltaCash > 10000000, '這個目標純現金到不了(需要的現金遠超過已有的385萬),deltaCash 應該是 null 或很大的數字,得到 ' + p.deltaCash);
  must(Math.abs(p.deltaLoan - 3851852) < 5000, '全部用房貸的邊界值應該 ≈385萬(跟 deltaCash 那組不同,是另一個邊界),得到 ' + Math.round(p.deltaLoan));

  // HOLD 的 130% 只在剛轉成 HOLD 時調整一次:還沒確認時給調整建議,確認之後續抱期間不再平衡——
  // 就算漲上去曝險超過 130%,也不能出現「可考慮減碼」(使用者的策略設計,不是漏算)
  A.state = setupState(78, 78, 20000000);   // equity 2000 萬、額度 800 萬 → 曝險 ≈143%,超過 130%
  p = A.computeExposurePlan();
  must(p.currentRatio > 130, `這組設定曝險應該超過 130%,得到 ${p.currentRatio}`);
  must(p.holdAdjustPending === true, '剛轉成 HOLD、還沒確認過,應該要提示調整');
  let card = A.renderExposurePlanCard();
  must(card.includes('已調整完成') && card.includes('已超過目標'), '剛轉成 HOLD 時卡片要給調整建議跟「已調整完成」按鈕');
  A.onClick({ dataset: { act: 'ack-hold' } });
  p = A.computeExposurePlan();
  must(p.holdAdjustPending === false, '按了「已調整完成」之後就不該再提示');
  card = A.renderExposurePlanCard();
  must(!card.includes('已超過目標') && !card.includes('方案A') && card.includes('續抱期間不做再平衡'),
       '續抱期間曝險超過 130% 也不該提示減碼,只顯示目前曝險:' + card.replace(/\s+/g, ' ').slice(0, 200));
  A.state.instruments.find(x => x.id === '00685L').trend.lastSeenStatus = 'WAIT_RECOVER';   // 只有一檔確認過也還算「剛轉成」
  must(A.computeExposurePlan().holdAdjustPending === true, '兩檔要都確認過 HOLD 才算調整完');

  // 接刀的每一層也只調整一次(2026-09-30):剛接到給金額,確認後這一層漲跌都不再叫你加碼/減碼
  A.state = setupState(49, 49, 0);   // 兩檔都在第 1 層、還沒確認 → 目標 65%,要加碼
  p = A.computeExposurePlan();
  must(p.layerAdjustPending === true, '剛接到第 1 層、還沒確認過,應該要提示調整');
  card = A.renderExposurePlanCard();
  must(card.includes('方案A') && card.includes('已調整完成') && card.includes('剛接到第 1 / 2 層'), '剛接到這一層時卡片要給金額跟「已調整完成」按鈕');
  A.onClick({ dataset: { act: 'ack-hold' } });
  p = A.computeExposurePlan();
  must(p.layerAdjustPending === false, '按了「已調整完成」之後這一層就不該再提示');
  card = A.renderExposurePlanCard();
  must(!card.includes('方案A') && !card.includes('已超過目標') && card.includes('這一層已經調整過'),
       '確認過的這一層,曝險低於目標也不該再叫你加碼:' + card.replace(/\s+/g, ' ').slice(0, 200));
  A.state.instruments.find(x => x.id === '00685L').trend.lastSeenLayers = 0;   // 其中一檔的層數跟看過的不一樣(剛接到新的一層)
  must(A.computeExposurePlan().layerAdjustPending === true, '有一檔接到新的一層還沒確認,應該再給一次金額');

  // 兩檔進度不同:00631L 在 n=78(HOLD),00685L 在 n=49(第1層)→ 取較小的 progress=1
  A.state = setupState(78, 49, 0);
  p = A.computeExposurePlan();
  console.log(`  兩檔進度不同(HOLD vs 第1層): progress=${p.progress}(應為1,不是HOLD那檔的3)`);
  must(p.progress === 1, '兩檔進度不同時應該取較保守(較小)的那個,得到 ' + p.progress);

  // 目前曝險已經超過目標:equity 給很大,目標卻只要 65%
  A.state = setupState(49, 49, 20000000);   // equity 2000萬,遠超過目標需要的量
  p = A.computeExposurePlan();
  console.log(`  已超過目標: deltaLoan=${Math.round(p.deltaLoan)}(應為負值,代表該減碼)`);
  must(p.deltaLoan < 0, '曝險已經超過目標時 deltaLoan 應該是負值(代表該減碼),得到 ' + p.deltaLoan);
})();
console.log('  ok');

console.log('層數上限比曝險目標設定的層數多:多出來的層沿用最後一層的目標,不能退回續抱目標(第二層 150%、續抱 130% 時會變成叫你賣)');
(function testExtraLayer(){
  A.state = A.emptyState();
  A.state.leverage.exposureTargets = { byLayer:[75, 150], hold:130 };
  const p = { maFast:5, maSlow:10, exitBuffer:0.95, recoverSlopeThreshold:1.002, recoverStrongRebound:1.5, pyramidGap:0.15, pyramidLevels:3 };
  // 先漲一段進 HOLD,再每天跌 4%,一路接到第三層
  const hist = []; let px = 100; const d0 = new Date(2024, 0, 1);
  const push = () => { const d = new Date(d0); d.setDate(d0.getDate() + hist.length); hist.push({ d: d.toISOString().slice(0, 10), c: Math.round(px * 100) / 100 }); };
  for (let i = 0; i < 30; i++){ px *= 1.01; push(); }
  A.state.instruments.forEach(it => { it.trend = Object.assign({}, it.trend, p); it.priceHistory = hist; it.auto = false; });
  let t = A.computeTrend(A.state.instruments[0]);
  for (let i = 0; i < 80 && !(t.status === 'WAIT_RECOVER' && t.pyramidCount === 3); i++){
    px *= 0.96; push();
    A.state.instruments.forEach(it => { it.priceHistory = hist.slice(); });
    t = A.computeTrend(A.state.instruments[0]);
  }
  must(t.status === 'WAIT_RECOVER' && t.pyramidCount === 3, `價格路徑沒有接到第三層(${t.status}/${t.pyramidCount}),測試本身要調`);
  const plan = A.computeExposurePlan();
  must(plan && plan.progress === 3 && plan.targetRatio === 150, `接刀第三層(設定只有兩層)的目標應該沿用第二層 150%,得到 ${plan && plan.targetRatio}%`);
  // 設定頁要列出第三層可以填,填了要生效
  A.levTab = 'settings';
  const html = A.renderLeverage();
  must(/加碼第 3 層的目標曝險/.test(html), '層數上限改成 3,設定頁沒有第 3 層可以填');
  A.onField('expo-layer-2', { value: '170' });
  must(JSON.stringify(A.state.leverage.exposureTargets.byLayer) === '[75,150,170]', `填第 3 層之後 byLayer 應該是 [75,150,170],得到 ${JSON.stringify(A.state.leverage.exposureTargets.byLayer)}`);
  must(A.computeExposurePlan().targetRatio === 170, '第 3 層填了 170% 卡片要照 170% 算');
})();
console.log('  ok');

console.log('訊號只留最近 PRICE_HIST_KEEP 筆歷史,算出來的狀態要跟從頭(回測那種完整歷史)算的一樣');
(function testTrimmedHistory(){
  // 訊號分頁的 priceHistory 只留約 4 年,回測用 2016 起的完整歷史;狀態機從留下來那段的開頭(WATCH)重放,
  // 要在這段裡收斂到跟完整歷史一樣的狀態、層數、接刀基準價,不然 🔔 會跟「照策略」的狀態不同(續抱時的基準價不會被用到,不比)
  let seed = 7, checks = 0; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const g = () => Math.sqrt(-2 * Math.log(rnd())) * Math.cos(2 * Math.PI * rnd());
  for (const lev of [2, 1]){
    const p = A.defaultTrendParams(lev);
    for (let k = 0; k < 10; k++){
      const hist = []; let c = 20; const d = new Date(2005, 0, 3);
      for (let i = 0; i < 4000; i++){ d.setDate(d.getDate() + 1); if (d.getDay() % 6 === 0){ i--; continue; }
        c *= Math.exp((Math.floor(i / 400) % 3 === 2 ? -0.0015 : 0.0006) + (lev === 2 ? 0.024 : 0.012) * g());
        hist.push({ d: d.toISOString().slice(0, 10), c: Math.round(c * 100) / 100 }); }
      for (let end = 2500; end <= hist.length; end += 53){
        const full = hist.slice(0, end), cut = full.slice(-A.PRICE_HIST_KEEP);
        const a = A.computeTrend({ key: 'k', id: 'X', leverage: lev, trend: p, priceHistory: full });
        const b = A.computeTrend({ key: 'k', id: 'X', leverage: lev, trend: p, priceHistory: cut });
        checks++;
        must(a.status === b.status && a.pyramidCount === b.pyramidCount && (a.status === 'HOLD' || Math.abs(a.basePrice - b.basePrice) < 1e-9),
          `${lev} 倍 ${full[full.length - 1].d}:完整歷史 ${a.status}/${a.pyramidCount}/${a.basePrice},只留近 ${cut.length} 筆 ${b.status}/${b.pyramidCount}/${b.basePrice}`);
      }
    }
  }
  console.log('  比對 ' + checks + ' 次');
})();
console.log('  ok');

console.log();
console.log('跌到出場線才賣的未實現');
{
  const st = A.emptyState();
  const it = st.instruments[0];
  const sym = it.id;
  const setHist = n => { it.priceHistory = mkHist(prices.slice(0, n)); it.splits = []; it.trend = Object.assign({}, it.trend, trend); it.price = prices[n - 1]; };
  setHist(20);
  st.trades = [{ id: 'b1', date: '2020-01-05', symbol: sym, action: 'buy', shares: 1000, price: 90, fee: 0, amount: 0, source: 'cash', note: '' }];
  A.state = st;
  const t = A.computeTrend(it);
  must(t.status === 'HOLD' && Math.abs(t.exitLine - t.maFast * trend.exitBuffer) < 1e-9, '續抱時要回傳出場線:' + t.status + ' ' + t.exitLine);
  const x = A.exitScenario();
  const g = 1000 * t.exitLine, exp = g - A.defaultFee('sell', g) - 90000;
  must(Math.abs(x.unrealized - exp) < 1e-6 && x.anyLine, `出場線賣出的未實現應該是 ${exp.toFixed(0)},得到 ${x.unrealized.toFixed(0)}`);
  must(x.unrealized < A.computePosition().unrealized, '跌到出場線的未實現應該比現在少');
  must(x.rows.length === 1 && Math.abs(x.rows[0].unrealized - exp) < 1e-6, '每檔各自的未實現要對:' + JSON.stringify(x.rows));
  must(A.renderTrendTab().includes(`${t.exitLine.toFixed(2)}(再跌 ${t.cushionPct.toFixed(1)}% 就出場)`), '訊號卡的距出場線要同時列價位跟 %');
  A.levTab = 'overview';
  { const h = A.renderLeverage(), at = h.indexOf(sym + ' 出場線'), seg = h.slice(at, h.indexOf('</div>', at));
    must(at >= 0 && /class="val (pos|neg)">[+−]NT\$ [\d,]+/.test(seg), '每檔那一行要列金額:' + seg.replace(/<[^>]*>/g, ' ')); }
  must(Math.abs(x.drop - (1 - t.exitLine / it.price)) < 1e-9, '市值少幾 % 要對');
  A.levTab = 'overview';
  must(A.renderLeverage().includes('跌到出場線才賣的未實現') && A.renderOverview().includes('跌到出場線才賣的未實現'), '損益卡跟總覽都要顯示');
  // 股價已經在出場線下面:用目前股價,不能比現在還高
  it.price = t.exitLine * 0.95;
  must(A.exitScenario().rows[0].px === it.price, '股價低於出場線時用目前股價');
  // 還沒有目前股價:不能說「已經在出場線下面」
  { const keep = it.price; it.price = 0; A.levTab = 'overview'; const h = A.renderLeverage();
    must(!h.includes('已經在出場線下面') && h.includes('還沒有目前股價'), '沒有股價時的說明不對');
    it.price = keep; }
  // 歷史中間缺一段:出場線不算數
  { const keep = it.priceHistory, price0 = it.price; it.price = prices[19];
    it.priceHistory = keep.filter((r, i) => i < 8 || i > 14).map((r, i) => i >= 8 ? { d: (() => { const d = new Date(r.d); d.setDate(d.getDate() + 40); return d.toISOString().slice(0, 10); })(), c: r.c } : r);
    // 中間塞 40 天空白,要被 trendHistoryGap 抓到
    must(!!A.trendHistoryGap(it) && A.computeTrend(it).status === 'HOLD', '測試前提:要有缺口、狀態還是續抱');
    must(!A.exitScenario().anyLine, '歷史缺一段時不能用出場線');
    it.priceHistory = keep; it.price = price0; }
  // 接刀中:沒有出場線,不顯示這一行
  setHist(50);
  must(A.computeTrend(it).status === 'WAIT_RECOVER' && !A.exitScenario().anyLine && !A.renderLeverage().includes('跌到出場線才賣的未實現'), '接刀中沒有出場線,不顯示');
}
console.log('  ok');

console.log('接刀只用自有資金(2026-10,10-12 改成兩檔分開):每檔出場時記自己的、房貸按出場時市值比例分、各層照這檔的 % 買');
(function testOwnMode(){
  const findN = (status, pc) => { for (let n = 30; n <= prices.length; n++){ const t = A.computeTrend({ key:'k', id:'X', leverage:2, trend, priceHistory: mkHist(prices.slice(0, n)) });
    if (t.barsAvailable >= t.barsNeeded && t.status === status && t.pyramidCount === pc) return { n, t }; } return null; };
  const ex = findN('WAIT_RECOVER', 0), l1 = findN('WAIT_RECOVER', 1), l2 = findN('WAIT_RECOVER', 2);
  must(ex && l1 && l2 && ex.t.exitDate && ex.t.exitDate === l1.t.exitDate && l1.t.exitDate === l2.t.exitDate, '測試路徑要有出場、第 1 層、第 2 層,而且是同一次出場');
  if (!(ex && l1 && l2)) return;
  const exitDate = ex.t.exitDate;
  // sh = [00631L 股數, 00685L 股數],股價都是 1
  const setup = (n, sh = [3000000, 3000000]) => {
    const s = A.emptyState();
    s.leverage.creditLimit = 8000000;
    s.leverage.exposureTargets = { byLayer:[75, 150], hold:140, mode:'own', ownByLayer:[50, 100] };
    s.instruments.filter(it => it.leverage === 2).forEach((it, i) => {
      it.trend = Object.assign({}, trend, { lastSeenStatus:'', lastSeenDate:'' });
      it.priceHistory = mkHist(prices.slice(0, n));
      it.price = 1; it.shares = sh[i];
    });
    return s;
  };
  const K = () => { const [a, b] = A.state.instruments.filter(it => it.leverage === 2); return { a: a.key, b: b.key }; };
  const OB = () => { const k = K(); return [A.state.leverage.ownBases[k.a], A.state.leverage.ownBases[k.b]]; };
  const item = (p, i) => p.own.items[i];
  const amounts = () => OB().map(x => x && x.amount).join(' / ');
  // 1) 出場那天還沒賣:每檔記自己的市值(沒有房貸)
  A.state = setup(ex.n);
  A.renderAll();
  let [oa, obb] = OB();
  must(oa && obb && oa.exit === exitDate && oa.amount === 3000000 && oa.auto === true && obb.amount === 3000000, `出場時兩檔各記 300 萬,得到 ${amounts()}`);
  let p = A.computeExposurePlan();
  must(p.own && p.own.items.length === 2 && item(p, 0).layer === 0 && item(p, 0).base === 3000000, 'own 要列兩檔、帶各自的金額');
  let card = A.renderExposurePlanCard();
  must(card.includes(`data-k="ownbase-${K().a}"`) && card.includes(`data-k="ownbase-${K().b}"`) && card.includes('賣光'), '出場卡片每檔一個可以改的欄位、叫你賣光');
  let todo = A.exposureTodo();
  must(todo && todo.text.includes('出場:賣出') && todo.text.includes('00631L') && todo.text.includes('00685L'), '今天要做什麼要列兩檔出場:' + JSON.stringify(todo));
  // 1b) 市值不一樣、有房貸:房貸按市值比例分。400 萬 / 200 萬、借 120 萬 → 400 − 80 = 320 萬、200 − 40 = 160 萬
  A.state = setup(ex.n, [4000000, 2000000]);
  A.state.leverage.draws = [{ id:'d1', label:'', amount:1200000, useDate:'2000-01-03', note:'', repayments:[] }];
  A.renderAll();
  must(amounts() === '3200000 / 1600000', `房貸按市值比例分:要 320 萬 / 160 萬,得到 ${amounts()}`);
  card = A.renderExposurePlanCard().replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  must(card.includes('按出場時市值比例還房貸') && card.includes('800,000') && card.includes('400,000'), '出場卡片要列每檔要還的房貸:' + card.slice(0, 400));
  // 1c) 另外持有 0050 200 萬:不算進來(0050 照自己的訊號),房貸 100 萬全部由兩檔正2 按市值分 → 各 250 萬
  {
    const s = setup(ex.n);
    const one = JSON.parse(JSON.stringify(s.instruments.find(it => it.leverage === 2)));
    Object.assign(one, { key:'k0050', id:'0050', name:'元大台灣50', leverage:1, price:1, shares:2000000, priceHistory:[], splits:[] });
    one.trend = Object.assign({}, trend, { lastSeenStatus:'', lastSeenDate:'' });
    s.instruments.push(one);
    s.leverage.draws = [{ id:'d1', label:'', amount:1000000, useDate:'2000-01-03', note:'', repayments:[] }];
    A.state = s;
    A.renderAll();
    must(amounts() === '2500000 / 2500000', `有 0050 時只算正2:各 250 萬,得到 ${amounts()}`);
  }
  // 1d) 打開 app 之前 00631L 已經賣光、拿 100 萬還房貸:還原成出場那一刻(兩檔各 300 萬、借 100 萬)→ 各 250 萬
  {
    const s = setup(ex.n, [0, 0]);
    s.trades = [
      { id:'b1', date:'2000-01-01', symbol:'00631L', action:'buy', source:'cash', shares:3000000, price:1, amount:0, fee:0, note:'' },
      { id:'b2', date:'2000-01-01', symbol:'00685L', action:'buy', source:'cash', shares:3000000, price:1, amount:0, fee:0, note:'' },
      { id:'s1', date: exitDate, symbol:'00631L', action:'sell', source:'cash', shares:3000000, price:1, amount:0, fee:0, note:'' },
    ];
    s.leverage.draws = [{ id:'d1', label:'', amount:1000000, useDate:'2000-01-03', note:'', repayments:[{ id:'r1', date: exitDate, amount:1000000 }] }];
    A.state = s;
    A.renderAll();
    must(amounts() === '2500000 / 2500000', `打開前已經賣掉、還了房貸:要還原成出場那一刻,各 250 萬,得到 ${amounts()}`);
  }
  // 1e) 出場前用房貸買進 00685L 100 萬、出場那天才撥款:那筆借款也要分(300 萬 / 100 萬,借 100 萬 → 225 萬 / 75 萬)
  {
    const s = setup(ex.n, [0, 0]);
    s.trades = [
      { id:'b1', date:'2000-01-01', symbol:'00631L', action:'buy', source:'cash', shares:3000000, price:1, amount:0, fee:0, note:'' },
      { id:'b2', date:'2000-01-01', symbol:'00685L', action:'buy', source:'loan', shares:1000000, price:1, amount:0, fee:0, note:'' },
    ];
    s.leverage.draws = [{ id:'d1', label:'', amount:1000000, useDate: exitDate, note:'', repayments:[] }];
    A.state = s;
    A.renderAll();
    must(amounts() === '2250000 / 750000', `出場後才撥款的房貸買進也要分:225 萬 / 75 萬,得到 ${amounts()}`);
  }
  // 2) 賣光之後接到第 1 層:每檔用自己那份的 50% = 150 萬
  A.state = setup(ex.n);
  A.renderAll();
  A.state.instruments.forEach(it => { it.shares = 0; it.priceHistory = mkHist(prices.slice(0, l1.n)); });
  A.renderAll();
  must(amounts() === '3000000 / 3000000', '同一輪出場不能重記(賣光之後市值是 0)');
  p = A.computeExposurePlan();
  must(item(p, 0).layer === 1 && item(p, 0).pending && Math.abs(item(p, 0).need - 1500000) < 1 && Math.abs(item(p, 1).need - 1500000) < 1,
    `第 1 層每檔要買 150 萬,得到 ${JSON.stringify(p.own.items.map(x => x.need))}`);
  card = A.renderExposurePlanCard().replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  must(card.includes('只用自己的錢,不動用房貸') && card.includes('1,500,000') && !card.includes('方案B') && !card.includes('房貸額度'), '第 1 層卡片只給自有資金的金額:' + card.slice(0, 300));
  todo = A.exposureTodo();
  must(todo && todo.text.includes('用自有資金買') && todo.text.includes('00631L(第 1 層)'), '今天要做什麼要列「用自有資金買」:' + JSON.stringify(todo));
  // 3) 00631L 出場後買了 100 萬:00631L 剩 50 萬、00685L 不受影響;出場前的買進不算
  const last = l1.t.lastDate;
  A.state.trades = [
    { id:'t0', date: '2000-01-01', symbol:'00631L', action:'buy', source:'cash', shares:1000, price:500, amount:0, fee:0, note:'' },
    { id:'t1', date: last, symbol:'00631L', action:'buy', source:'cash', shares:100000, price:9.99, amount:0, fee:1000, note:'' },
  ];
  p = A.computeExposurePlan();
  must(Math.abs(item(p, 0).bought - 1000000) < 1 && Math.abs(item(p, 0).need - 500000) < 1 && Math.abs(item(p, 1).need - 1500000) < 1,
    `00631L 買了 100 萬後剩 50 萬、00685L 還是 150 萬,得到 ${JSON.stringify(p.own.items.map(x => [x.bought, x.need]))}`);
  // 4) 已調整完成:按鈕帶著要確認的那幾檔,這一層漲跌都不再給金額
  card = A.renderExposurePlanCard();
  const v = (card.match(/data-act="ack-hold" data-v="([^"]*)"/) || [])[1];
  must(v === `${K().a},${K().b}`, '已調整完成的按鈕要帶兩檔的 key:' + v);
  A.onClick({ dataset: { act: 'ack-hold', v } });
  p = A.computeExposurePlan();
  card = A.renderExposurePlanCard();
  must(!p.own.items.some(x => x.pending) && card.includes('這一層已經調整過') && !card.includes('這一層要買'), '確認過的這一層不再給金額');
  must(A.exposureTodo() === null, '確認過的這一層不該出現在今天要做什麼');
  // 5) 第 2 層:累計 100%,00631L 300 − 100 = 200 萬、00685L 300 萬
  A.state.instruments.forEach(it => { it.priceHistory = mkHist(prices.slice(0, l2.n)); });
  p = A.computeExposurePlan();
  must(item(p, 0).layer === 2 && item(p, 0).pending && Math.abs(item(p, 0).need - 2000000) < 1 && Math.abs(item(p, 1).need - 3000000) < 1,
    `第 2 層要買 200 萬 / 300 萬,得到 ${JSON.stringify(p.own.items.map(x => x.need))}`);
  // 6) 自己改金額(加上存款),只改那一檔
  A.onField('ownbase-' + K().a, { value: '8000000' });
  [oa, obb] = OB();
  must(oa.amount === 8000000 && oa.auto === false && oa.exit === exitDate && obb.amount === 3000000 && obb.auto === true, `00631L 改成 800 萬、標成自己改的,00685L 不動:${amounts()}`);
  must(Math.abs(item(A.computeExposurePlan(), 0).need - 7000000) < 1, '改成 800 萬後第 2 層要買 700 萬');
  A.onField('ownbase-' + K().a, { value: '' });
  must(OB()[0].amount === 8000000, '清空欄位那一下不算');
  A.onField('ownbase-amt', { value: '1' });
  must(OB()[0].amount === 8000000 && OB()[1].amount === 3000000, '舊版的欄位名稱(ownbase-amt)不能改到任何一檔');
  // 7) 00631L 換了一輪出場(記的是上一輪的),而且出場後已經買過:記 0,卡片請使用者自己填;00685L 照舊
  A.state.leverage.ownBases[K().a] = { exit: '1999-01-01', amount: 5000000, auto: true };
  A.renderAll();
  [oa, obb] = OB();
  must(oa.exit === exitDate && oa.amount === 0 && obb.amount === 3000000, `新的一輪、出場後已經買過時不能拿現在的市值當自有資金:${amounts()}`);
  card = A.renderExposurePlanCard();
  must(card.includes('app 不知道你帳戶裡的現金'), '沒有自有資金金額時卡片要請使用者填');
  todo = A.exposureTodo();
  must(todo && todo.text.includes('先填 00631L 的自有資金'), '今天要做什麼要提醒先填 00631L 的自有資金:' + JSON.stringify(todo));
  // 8) 存檔往返、舊資料預設、舊版分頁寫回來不丟
  A.onField('ownbase-' + K().a, { value: '6000000' });
  const back = A.normalize(JSON.parse(JSON.stringify(A.state)));
  must(back.leverage.exposureTargets.mode === 'own' && back.leverage.exposureTargets.ownByLayer.join(',') === '50,100'
    && back.leverage.ownBases[K().a].amount === 6000000 && back.leverage.ownBases[K().b].amount === 3000000,
    '存檔再讀回來要保留模式、各層 %、每檔的自有資金');
  const old = A.normalize({ leverage: { exposureTargets: { byLayer:[65, 130], hold:130 } } });
  must(old.leverage.exposureTargets.mode === 'exposure' && Object.keys(old.leverage.ownBases).length === 0, '舊資料預設是原本的曝險比例模式');
  must(Object.keys(A.normalize({ leverage: { ownBases: { 'a"b': { amount: 1 }, ok: { amount: 'x', exit: 'bad' } } } }).leverage.ownBases).join() === 'ok', '壞掉的 key 要擋掉');
  const prev = A.normalize(JSON.parse(JSON.stringify(A.state)));
  const raw = JSON.parse(JSON.stringify(A.state));
  raw.leverage.exposureTargets = { byLayer: raw.leverage.exposureTargets.byLayer, hold: raw.leverage.exposureTargets.hold };   // 舊版分頁只認得這兩個
  delete raw.leverage.ownBase; delete raw.leverage.ownBases;
  const next = A.normalize(raw);
  must(A.keepFieldsOldVersionsDrop(prev, raw, next) && next.leverage.exposureTargets.mode === 'own' && next.leverage.ownBases[K().a].amount === 6000000,
    '舊版分頁寫回來把模式跟自有資金丟掉時要補回來');
  // 8b) 舊版整組一份的 ownBase(上一版記的):照市值比例拆給各檔、保留「自己改的」,拆完清掉
  A.state = setup(ex.n, [4000000, 2000000]);
  A.state.leverage.ownBase = { exit: exitDate, amount: 9000000, auto: false };
  A.renderAll();
  [oa, obb] = OB();
  must(amounts() === '6000000 / 3000000' && oa.auto === false && obb.auto === false && !A.state.leverage.ownBase.amount, `舊的 900 萬要照 2:1 拆成 600 / 300 萬,得到 ${amounts()}`);
  // 9) 設定頁:切換模式、改各層 %
  A.onClick({ dataset: { act: 'expo-mode', v: 'exposure' } });
  must(A.state.leverage.exposureTargets.mode === 'exposure' && A.computeExposurePlan().own === null, '切回曝險比例模式後不用自有資金算');
  A.onClick({ dataset: { act: 'expo-mode', v: 'own' } });
  A.onField('expo-own-0', { value: '40' });
  must(A.state.leverage.exposureTargets.ownByLayer[0] === 40, '第 1 層的 % 要改得到');
  A.onField('expo-own-0', { value: '0' });
  must(A.state.leverage.exposureTargets.ownByLayer[0] === 40, '填 0 不算(跟曝險比例一樣)');
})();
console.log('  ok');

console.log('接刀只用自有資金:歷史從空頭開始、沒經過出場就從觀望直接加碼,已買的也要扣掉');
(function testOwnFromWatch(){
  const ps = Array(16).fill(10).concat([8.8]);      // 平盤(不會轉續抱)後單日跌 12%(> 間距 10%)→ 觀望直接加碼第 1 層
  const t = A.computeTrend({ key:'t', id:'T', leverage:2, trend, priceHistory: mkHist(ps) });
  must(t.status === 'WAIT_RECOVER' && t.pyramidCount === 1, `測試路徑要從觀望直接加碼,得到 ${t.status}/${t.pyramidCount}`);
  must(t.exitDate === t.lastDate, `這一輪的起點要是第一次加碼那天(${t.lastDate}),得到 '${t.exitDate}'`);
  const s = A.emptyState();
  s.leverage.exposureTargets = { byLayer:[75, 150], hold:140, mode:'own', ownByLayer:[50, 100] };
  s.instruments.filter(it => it.leverage === 2).forEach(it => {
    it.trend = Object.assign({}, trend, { lastSeenStatus:'', lastSeenDate:'' });
    it.priceHistory = mkHist(ps); it.price = 8.8;
  });
  s.trades = [{ id:'w1', date: t.lastDate, symbol:'00631L', action:'buy', source:'cash', shares:100000, price:8.8, amount:0, fee:0, note:'' }];
  A.state = s;
  A.renderAll();
  const k = s.instruments.find(it => it.id === '00631L').key;
  A.onField('ownbase-' + k, { value: '3000000' });
  const x = A.computeExposurePlan().own.items.find(i => i.key === k);
  must(x && x.exitDate === t.lastDate && Math.abs(x.bought - 880000) < 1 && Math.abs(x.need - 620000) < 1,
    `第 1 層 150 萬扣掉已買 88 萬要剩 62 萬,得到 ${JSON.stringify(x)}`);
})();
console.log('  ok');

console.log('接刀只用自有資金:兩檔出場差一天(先出場的先轉回續抱、房貸照第一次出場那一刻分)');
(function testOwnStaggered(){
  // B 的價格晚 A 一天:A 先出場、先轉回續抱
  const lag = [prices[0]].concat(prices.slice(0, -1));
  const D = mkHist(prices).map(r => r.d);
  const build = (n, extra = []) => {
    const s = A.emptyState();
    s.leverage.creditLimit = 8000000;
    s.leverage.exposureTargets = { byLayer:[75, 150], hold:140, mode:'own', ownByLayer:[50, 100] };
    const [a, b] = s.instruments.filter(it => it.leverage === 2);
    [[a, prices], [b, lag]].forEach(([it, arr]) => {
      it.trend = Object.assign({}, trend, { lastSeenStatus:'', lastSeenDate:'' });
      it.priceHistory = mkHist(arr.slice(0, n)); it.price = 1;
    });
    s.trades = [
      { id:'b1', date:'2000-01-01', symbol:'00631L', action:'buy', source:'cash', shares:3000000, price:1, amount:0, fee:0, note:'' },
      { id:'b2', date:'2000-01-01', symbol:'00685L', action:'buy', source:'cash', shares:3000000, price:1, amount:0, fee:0, note:'' },
    ].concat(extra);
    s.leverage.draws = [{ id:'d1', label:'', amount:1000000, useDate:'2000-01-03', note:'', repayments:[] }];
    return { s, a, b };
  };
  let nA = 0;
  for (let n = 30; n <= prices.length && !nA; n++){ const { a, b } = build(n); if (A.computeTrend(a).status === 'WAIT_RECOVER' && A.computeTrend(b).status === 'HOLD') nA = n; }
  must(nA, '測試路徑要有「A 出場、B 還在續抱」那天');
  if (!nA) return;
  const exitA = D[nA - 1], exitB = D[nA];
  // A 出場那天:B 還在續抱,房貸 100 萬按市值 1:1 分 → A 250 萬,B 還沒記
  let { s, a, b } = build(nA); A.state = s; A.renderAll();
  must(s.leverage.ownBases[a.key] && s.leverage.ownBases[a.key].amount === 2500000 && !s.leverage.ownBases[b.key], `A 出場記 250 萬、B 還沒記:${JSON.stringify(s.leverage.ownBases)}`);
  let card = A.renderExposurePlanCard().replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  must(card.includes('續抱中') && card.includes('不用動'), 'B 還在續抱:卡片說不用動');
  // 隔天 B 出場:A 已經賣光、還了 50 萬。房貸照第一次出場那一刻(100 萬、兩檔各 300 萬)分 → B 也是 250 萬(不是 300 − 剩下的 50 萬 = 250 萬的巧合:
  // A 賣了沒還的話,剩下的借款還是 100 萬,也要 250 萬)
  const sellA = { id:'s1', date: exitA, symbol:'00631L', action:'sell', source:'cash', shares:3000000, price:1, amount:0, fee:0, note:'' };
  for (const repaid of [true, false]){
    ({ s, a, b } = build(nA + 1, [sellA]));
    if (repaid) s.leverage.draws[0].repayments = [{ id:'r1', date: exitA, amount: 500000 }];
    s.leverage.ownBases[a.key] = { exit: exitA, amount: 2500000, auto: true };
    A.state = s; A.renderAll();
    must(A.computeTrend(b).exitDate === exitB, '測試前提:B 晚一天出場');
    must(s.leverage.ownBases[b.key] && s.leverage.ownBases[b.key].amount === 2500000,
      `B 出場${repaid ? '(A 還了 50 萬)' : '(A 沒還房貸)'}要記 250 萬,得到 ${JSON.stringify(s.leverage.ownBases[b.key])}`);
  }
  // A 先轉回續抱、B 還在接刀:B 自己的金額(使用者改過的 400 萬)不能被清掉,只扣 B 自己出場後買的
  let n0 = 0;
  for (let n = nA; n <= prices.length && !n0; n++){ const r = build(n); if (A.computeTrend(r.a).status === 'HOLD' && A.computeTrend(r.b).status === 'WAIT_RECOVER' && A.computeTrend(r.b).pyramidCount >= 1) n0 = n; }
  must(n0, '測試路徑要有「A 已轉回續抱、B 還在接刀」的那天');
  if (!n0) return;
  const buys = [sellA, { id:'s2', date: exitB, symbol:'00685L', action:'sell', source:'cash', shares:3000000, price:1, amount:0, fee:0, note:'' },
    { id:'b3', date: D[52], symbol:'00631L', action:'buy', source:'cash', shares:1000000, price:1, amount:0, fee:0, note:'' },
    { id:'b4', date: D[52], symbol:'00685L', action:'buy', source:'cash', shares:500000, price:1, amount:0, fee:0, note:'' }];
  ({ s, a, b } = build(n0, buys));
  s.leverage.ownBases[a.key] = { exit: exitA, amount: 2500000, auto: true };
  s.leverage.ownBases[b.key] = { exit: exitB, amount: 4000000, auto: false };
  A.state = s; A.renderAll();
  const p = A.computeExposurePlan(), xb = p.own.items.find(x => x.key === b.key), xa = p.own.items.find(x => x.key === a.key);
  must(JSON.stringify(s.leverage.ownBases[b.key]) === JSON.stringify({ exit: exitB, amount: 4000000, auto: false }), `A 轉回續抱後 B 的 400 萬要留著:${JSON.stringify(s.leverage.ownBases[b.key])}`);
  must(xa.status === 'HOLD' && xb.base === 4000000 && Math.abs(xb.bought - 500000) < 1, `B 只扣自己買的 50 萬,得到 ${JSON.stringify(xb)}`);
  // 下一輪 A 又出場:A 重記
  let n2 = 0;
  for (let n = n0; n <= prices.length && !n2; n++){ const t = A.computeTrend(build(n).a); if (t.status === 'WAIT_RECOVER' && t.exitDate > exitB) n2 = n; }
  if (n2){
    ({ s, a, b } = build(n2));
    s.leverage.ownBases[a.key] = { exit: exitA, amount: 2500000, auto: false };
    A.state = s; A.renderAll();
    must(s.leverage.ownBases[a.key].exit === A.computeTrend(a).exitDate && s.leverage.ownBases[a.key].auto === true, `A 下一輪出場要重記,得到 ${JSON.stringify(s.leverage.ownBases[a.key])}`);
  } else must(false, '測試路徑要有第二次出場');
  // ownGroupStart:不重疊的舊一輪不算進來、重疊可以接力
  must(A.ownGroupStart([{ status:'WAIT_RECOVER', exitDate:'2020-05-01' }, { status:'HOLD', exitDate:'2020-01-01', recoverDate:'2020-03-01' }]) === '2020-05-01',
    '早就結束的舊一輪不能把起點拉回去');
  must(A.ownGroupStart([{ status:'WAIT_RECOVER', exitDate:'2020-05-03' }, { status:'HOLD', exitDate:'2020-05-02', recoverDate:'2020-06-01' },
    { status:'HOLD', exitDate:'2020-05-01', recoverDate:'2020-05-02' }]) === '2020-05-01', '重疊可以接力');
  // 已調整完成只確認卡片上列的那幾檔:A 接到第 1 層、B 還在第 0 層(剛出場)那天
  let nk = 0;
  for (let n = nA; n <= prices.length && !nk; n++){ const r = build(n); if (A.computeTrend(r.a).pyramidCount === 1 && A.computeTrend(r.b).status === 'WAIT_RECOVER' && A.computeTrend(r.b).pyramidCount === 0) nk = n; }
  must(nk, '測試路徑要有「A 第 1 層、B 剛出場」那天');
  if (nk){
    ({ s, a, b } = build(nk)); A.state = s; A.renderAll();
    a.trend.lastSeenLayers = 0;                 // A 剛接到第 1 層、還沒確認
    b.trend.lastSeenStatus = 'HOLD'; b.trend.lastSeenLayers = 0;   // B 剛出場、🔔 還沒按知道了
    const v = (A.renderExposurePlanCard().match(/data-act="ack-hold" data-v="([^"]*)"/) || [])[1];
    must(v === a.key, '按鈕只帶 A:' + v);
    A.onClick({ dataset: { act: 'ack-hold', v } });
    must(a.trend.lastSeenLayers === 1 && b.trend.lastSeenStatus !== 'WAIT_RECOVER', '剛出場那檔的提醒不能被另一檔的「已調整完成」按掉');
  }
})();
console.log('  ok');

console.log('訊號卡的回撤(目前、最大):');
(() => {
  const h = (arr, y = '2024') => arr.map((c, i) => ({ d: `${y}-01-${String(i + 1).padStart(2, '0')}`, c }));
  A.backtestFullHistory = {};
  const it = { id: 'DD', priceHistory: h([10, 12, 9, 11, 6, 8]) };
  const dd = A.trendDrawdown(it);
  must(Math.abs(dd.cur - (8 / 12 - 1) * 100) < 1e-9 && dd.peak.c === 12, '目前回撤 = 最後收盤 ÷ 最高 − 1:' + JSON.stringify(dd));
  must(Math.abs(dd.mdd - (6 / 12 - 1) * 100) < 1e-9 && dd.mddPeak.d === '2024-01-02' && dd.mddLow.d === '2024-01-05', '最大回撤是 12 → 6');
  // 完整歷史接得上:往前接,更早的高點算進來
  A.backtestFullHistory = { DD: h([20, 15], '2023').concat([{ d: '2024-01-01', c: 10 }]) };
  const d2 = A.trendDrawdown(it);
  must(d2.from === '2023-01-01' && d2.peak.c === 20 && Math.abs(d2.mdd - (6 / 20 - 1) * 100) < 1e-9, '接得上就從完整歷史起算:' + JSON.stringify(d2));
  // 接不上(之後又分割、完整歷史沒重抓):只用 priceHistory
  A.backtestFullHistory = { DD: h([200, 150], '2023').concat([{ d: '2024-01-01', c: 100 }]) };
  must(A.trendDrawdown(it).from === '2024-01-01', '重疊那天收盤對不上就不接');
  must(A.trendDrawdown({ id: 'X', priceHistory: [] }) === null, '沒資料回 null');
  A.backtestFullHistory = {};
  const s = A.sampleData(); A.state = s;
  must(/目前回撤/.test(A.renderTrendTab()) && /年起最大回撤/.test(A.renderTrendTab()), '訊號卡有回撤兩列');
})();
console.log('  ok');

console.log('先到先轉回(0050 先轉回就全進,只顯示):');
(() => {
  const f = trendAt(prices.length);                  // 正2:第二次出場後接刀第 1 層
  must(f.status === 'WAIT_RECOVER' && f.exitDate, '測試前提:正2 接刀中、有出場日');
  const it2 = { id: '00631L', leverage: 2 }, it1 = { id: '0050', leverage: 1 };
  const lead = (arr) => A.computeTrend({ key: 'l', id: '0050', leverage: 1, trend, priceHistory: mkHist(arr) });
  // 0050 跟正2 同一條路:一樣接刀中 → 列 0050 的轉回價位
  const same = A.followSignal(it2, f, lead(prices));
  must(same && same.state === 'wait' && Math.abs(same.line - lead(prices).reboundLine) < 1e-9, '0050 也在接刀中要給 0050 的轉回價位:' + JSON.stringify(same));
  // 0050 最後兩天強反彈 → 0050 在正2 出場之後轉回 → 已觸發
  const up = prices.slice(0, -2).concat([150, 155]);
  const lu = lead(up);
  must(lu.status === 'HOLD' && lu.recoverDate > f.exitDate, '測試前提:0050 在正2 出場後轉回');
  const fired = A.followSignal(it2, f, lu);
  must(fired && fired.state === 'fired' && fired.date === lu.recoverDate, '0050 先轉回要顯示已觸發:' + JSON.stringify(fired));
  // 0050 一路續抱(這一輪沒出場、上次轉回在正2 出場之前)→ 沒有轉回可以等
  const flat = prices.slice(0, 40);
  const lh = lead(flat.concat(Array(prices.length - 40).fill(130)));
  must(lh.status === 'HOLD' && lh.recoverDate < f.exitDate, '測試前提:0050 這一輪沒出場');
  must(A.followSignal(it2, f, lh).state === 'leadHold', '0050 沒出場要說等正2 自己轉回');
  // 不適用:1 倍標的、正2 續抱中、沒有 0050
  must(A.followSignal(it1, f, lu) === null, '1 倍標的不顯示');
  let hn = 15; while (hn < prices.length && trendAt(hn).status !== 'HOLD') hn++;
  must(hn < prices.length && A.followSignal(it2, trendAt(hn), lu) === null, '正2 續抱中不顯示');
  must(A.followSignal(it2, f, undefined) === null, '沒有 0050 不顯示');
  // 正2 觀望(沒有出場日):不能拿 0050 幾年前的轉回日期當成這一輪已觸發
  const watch = { ...f, status: 'WATCH', exitDate: '' };
  const lw = lead(up.concat([100, 90]));   // 0050 轉回過,之後又跌破出場線
  must(lw.status !== 'HOLD' && lw.recoverDate, '測試前提:0050 轉回過、現在不是續抱');
  must(A.followSignal(it2, watch, lw).state === 'wait', '觀望時 0050 不在續抱要等它轉回,不能說已觸發:' + JSON.stringify(A.followSignal(it2, watch, lw)));
  must(A.followSignal(it2, watch, lu).state === 'leadNow', '觀望時 0050 續抱中要說可以進');
  // 畫面:兩檔都在清單裡時訊號卡多一列;沒有 0050 時沒有
  const s0 = A.sampleData();
  const mk = (key, id, lev, arr) => ({ ...s0.instruments[0], key, id, name: id, leverage: lev, trend, priceHistory: mkHist(arr), splits: [], splitsAcked: [] });
  A.backtestFullHistory = {};
  A.state = { ...s0, instruments: [mk('f1', '00631L', 2, prices), mk('l1', '0050', 1, up)] };
  const html = A.renderTrendTab();
  must(html.includes('先到先轉回') && html.includes('已轉回 ✓ 可以全進'), '訊號卡要列先到先轉回');
  A.state = { ...s0, instruments: [mk('f1', '00631L', 2, prices)] };
  must(!A.renderTrendTab().includes('先到先轉回(看'), '沒有 0050 不列');
})();
console.log('  ok');

console.log(bugs.length ? '發現 ' + bugs.length + ' 個問題:\n' + bugs.map((b,i)=>'  '+(i+1)+'. '+b).join('\n') : '沒有發現問題');
process.exit(bugs.length ? 1 : 0);
