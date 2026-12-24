/* 股票分頁(台股 + 美股):總值與匯率換算、從鉅亨網抓報價(假的 fetch)、查不到的代號、抓不到時不動、
   跟著總值的資產細項、每天的紀錄與今天盤中的點、存檔往返、舊版分頁丟掉 stocks 欄位時補回、刪除要確認、刪除紀錄。 */
process.env.TZ = 'Asia/Taipei';
const RealDate = Date;
let simNow = new RealDate('2026-10-28T10:15:00').getTime();
class FakeDate extends RealDate {
  constructor(...a){ super(...(a.length ? a : [simNow])); }
  static now(){ return simNow; }
}
global.Date = FakeDate;

const el = (id) => ({ id, innerHTML:'', textContent:'', value:'', style:{}, dataset:{}, scrollTop:0, className:'',
  classList:{toggle(){},add(){},remove(){},contains(){return false;}}, addEventListener(){}, closest(){return null;} });
const store = {};
global.document = { activeElement:null, getElementById:id=>store[id]||(store[id]=el(id)),
  querySelectorAll:()=>[], querySelector:()=>null, addEventListener(){} };
global.window = { claude: undefined };
let fetchImpl = async () => { throw new Error('offline'); };
const fetched = [];
global.fetch = async (url, opt) => { fetched.push(String(url)); return fetchImpl(url, opt); };
global.localStorage = { _d:{}, get length(){return Object.keys(this._d).length;},
  key(i){const k=Object.keys(this._d);return i<k.length?k[i]:null;},
  getItem(k){return this._d[k]??null;}, setItem(k,v){this._d[k]=String(v);}, removeItem(k){delete this._d[k];} };

const fs = require('fs');
const src = fs.readFileSync(__dirname + '/../docs/index.html', 'utf8');
const appJs = [...src.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]).sort((a, b) => b.length - a.length)[0];
eval(appJs + `;globalThis.A = { get state(){return state}, set state(v){state=v}, emptyState, normalize, onField, onClick,
  renderAll, renderStocks, renderAssets, stockTotals, fetchStockQuotes, keepFieldsOldVersionsDrop, keySets, netWorth, sampleData,
  stockIntraday, chartData, maybeAutoStockQuotes, stockSessionDay, switchTab, get stockBusy(){return stockBusy}, stockDaysToFinalize, finalizeStockHistory, reorderList, renderLeverage, parseEtfNav, fetchEtfNav, etfNavText, get etfNavMsg(){return etfNavMsg}, get etfNav(){return etfNav}, get navUrlBad(){return navUrlBad}, set levTab(v){levTab=v}, set currentTab(v){currentTab=v}, get stockMsg(){return stockMsg}, get pendingConfirm(){return pendingConfirm} };`);

const bugs = [];
const must = (cond, msg) => { if (!cond) bugs.push(msg); };
const near = (a, b) => Math.abs(a - b) < 0.01;
const S = () => A.state.stocks;
const field = (k, v) => A.onField(k, { value: String(v) });
const quote = (sym, price, chg, name, t = 1793079000) => ({ '0': sym, '6': price, '11': chg, '200009': name, '200007': t });
const reply = data => async () => ({ ok: true, status: 200, json: async () => ({ statusCode: 200, data }) });

console.log('新增、填股數成本,美股照匯率換算');
A.state = A.normalize(A.emptyState());
A.onClick({ dataset:{ act:'add-stock' } });
A.onClick({ dataset:{ act:'add-stock' } });
const [tw, us] = S().holdings;
field('sk-code-' + tw.id, ' 2330 ');
field('sk-shares-' + tw.id, '1000');
field('sk-cost-' + tw.id, '1000');
field('sk-code-' + us.id, 'aapl');
field('sk-shares-' + us.id, '10');
field('sk-cost-' + us.id, '200');
must(tw.code === '2330' && us.code === 'AAPL', '代號去空白、轉大寫:' + tw.code + ' / ' + us.code);
let t = A.stockTotals();
must(t.twd === 0 && t.noFx === 1, '還沒有現價跟匯率:總值 0、1 檔美股缺匯率');

console.log('抓報價(假的鉅亨網回應)');
fetchImpl = reply([
  quote('FX:USDTWD:FOREX', 32, -0.05, '美元/台幣'),
  quote('TWS:2330:STOCK', 2400, 15, '台積電'),
  quote('USS:AAPL:STOCK', 350, 3.5, '蘋果'),
  'USS:NOPE:STOCK'                                   // 回應裡偶爾夾字串,不能讓整批讀不進來
]);
A.onClick({ dataset:{ act:'add-stock' } });
const bad = S().holdings[2];
field('sk-code-' + bad.id, 'ZZZZQ');
field('sk-shares-' + bad.id, '5');
await_(async () => {
  fetched.length = 0;
  await A.fetchStockQuotes();
  const url = decodeURIComponent(fetched[0] || '');
  must(/FX:USDTWD:FOREX/.test(url) && /TWS:2330:STOCK/.test(url) && /USS:AAPL:STOCK/.test(url) && /USS:ZZZZQ:STOCK/.test(url), '查詢網址要帶匯率跟每一檔:' + url);
  must(fetched.filter(u => u.includes('cnyes')).length === 1, '一次查完,得到 ' + fetched.join(' '));
  must(tw.price === 2400 && tw.chg === 15 && tw.name === '台積電', '台股現價/漲跌/名稱');
  must(us.price === 350 && us.name === '蘋果' && S().usd === 32, '美股現價、匯率');
  must(/ZZZZQ/.test(A.stockMsg), '查不到的代號要說:' + A.stockMsg);
  t = A.stockTotals();
  // 台股 1000 × 2400 = 2,400,000;美股 10 × 350 × 32 = 112,000
  must(near(t.twd, 2512000) && near(t.tw, 2400000) && near(t.us, 3500) && near(t.usTwd, 112000), '總值 ' + t.twd);
  // 成本 1000 × 1000 + 10 × 200 × 32 = 1,064,000
  must(near(t.cost, 1064000) && near(t.pnl, 1448000), '成本 ' + t.cost + ' 損益 ' + t.pnl);
  // 今天漲跌 1000 × 15 + 10 × 3.5 × 32 = 16,120
  must(near(t.day, 16120), '今天漲跌 ' + t.day);
  must(near(t.dayPct, 16120 / (2512000 - 16120) * 100), '今天漲跌 % ' + t.dayPct);
  must(S().history.length === 1 && S().history[0].d === '2026-10-28' && S().history[0].v === 2512000 && S().history[0].c === 1064000,
    '今天記一筆:' + JSON.stringify(S().history));
  must(A.stockIntraday().length === 1 && A.stockIntraday()[0][0] === '10:15', '今天盤中記一個點');

  console.log('同一天再抓:每天一筆,盤中多一個點');
  simNow += 30 * 60000;
  fetchImpl = reply([quote('FX:USDTWD:FOREX', 32, 0, ''), quote('TWS:2330:STOCK', 2410, 25, '台積電'), quote('USS:AAPL:STOCK', 350, 3.5, '蘋果')]);
  await A.fetchStockQuotes();
  must(S().history.length === 1 && S().history[0].v === 2522000, '同一天更新成最後一次:' + JSON.stringify(S().history));
  must(A.stockIntraday().length === 2 && A.stockIntraday()[1][1] === 2522000, '盤中兩個點');

  console.log('游標在欄位上時抓報價不整頁重畫');
  // 改完代號點下一格(股數)就會抓報價:以前一開始就整頁重畫,剛點進去的股數欄位失焦,打的字全部不見(2026-10-28 使用者手機上)
  A.currentTab = 'stocks';
  document.activeElement = { tagName: 'INPUT', dataset: { k: 'sk-shares-' + tw.id } };
  store.content = el('content'); store.content.innerHTML = 'KEEP';
  await A.fetchStockQuotes();
  must(store.content.innerHTML === 'KEEP', '打字中抓報價不能整頁重畫');
  document.activeElement = null;

  console.log('抓不到時維持原本的數字');
  fetchImpl = async () => { throw new Error('offline'); };
  await A.fetchStockQuotes();
  must(tw.price === 2410 && S().usd === 32 && /抓不到/.test(A.stockMsg), '沒網路不動價格:' + A.stockMsg);
  fetchImpl = async () => ({ ok: false, status: 500, json: async () => ({}) });
  await A.fetchStockQuotes();
  must(tw.price === 2410 && /抓不到/.test(A.stockMsg), 'HTTP 錯誤不動價格');

  console.log('跟著總值的資產細項');
  A.state.assets.push({ id: 'cash1', name: '現金', amount: 500000 });
  field('sk-asset', 'new');
  const linked = A.state.assets.find(a => a.id === S().assetId);
  must(linked && linked.name === '股票(台股+美股)' && linked.amount === 2522000, '新增一項、金額 = 總值:' + JSON.stringify(linked));
  must(A.netWorth() === 500000 + 2522000, '淨資產算進去:' + A.netWorth());
  field('aa-' + linked.id, '1');
  must(linked.amount === 2522000, '跟著總值的那項不能手動改');
  must(A.renderAssets().includes('跟著股票分頁的總值'), '資產頁要說這項跟著股票分頁');
  field('sk-shares-' + tw.id, '2000');
  must(linked.amount === 2000 * 2410 + 112000, '改股數馬上跟著更新:' + linked.amount);
  must(S().history[S().history.length - 1].v === linked.amount, '今天的紀錄也跟著更新');
  const before = linked.amount;
  field('sk-code-' + tw.id, '2317');
  must(tw.price === 0 && tw.name === '' && linked.amount === before, '換代號:現價清掉,但資產跟紀錄等抓到新報價才動');
  field('sk-code-' + tw.id, '2330');
  field('sk-price-' + tw.id, '2410');   // PWA 版畫面上沒有這欄,但 onField 照收(Artifact 版用)
  must(tw.chg === 0, '手動填現價沒有「比昨天」');
  field('sk-asset', 'cash1');
  must(S().assetId === 'cash1' && A.state.assets.find(a => a.id === 'cash1').amount === Math.round(A.stockTotals().twd), '改選既有的一項:那項變成總值');
  field('sk-asset', '');
  must(S().assetId === '', '選「不算進資產頁」');
  field('sk-asset', 'cash1');
  A.state.stocks.usd = 0;
  const keep = A.state.assets.find(a => a.id === 'cash1').amount;
  field('sk-shares-' + us.id, '20');
  must(A.state.assets.find(a => a.id === 'cash1').amount === keep, '美股沒有匯率時不更新資產(不然淨資產掉一截)');
  field('sk-usd', '32');
  must(S().usd === 32, '手動填匯率');
  A.onClick({ dataset:{ act:'del-asset', id:'cash1' } });
  A.onClick({ dataset:{ act:'del-asset', id:'cash1' } });
  must(!A.state.assets.some(a => a.id === 'cash1') && S().assetId === '', '刪掉那項資產就不再連結');

  console.log('畫面');
  A.currentTab = 'stocks';
  A.renderAll();
  const html = store.content.innerHTML;
  must(html.includes('股票總值') && html.includes('2330') && html.includes('蘋果') && html.includes('更新報價') && html.includes('走勢'), '股票分頁畫得出來');
  must(!html.includes('NaN') && !html.includes('undefined'), '畫面不能有 NaN/undefined');
  A.state = A.normalize(A.emptyState());
  A.renderAll();
  must(store.content.innerHTML.includes('還沒有股票'), '空的時候');

  console.log('刪除要按兩次');
  A.state = A.normalize(A.sampleData());
  const id0 = S().holdings[0].id;
  A.onClick({ dataset:{ act:'del-stock', id: id0 } });
  must(S().holdings.length === 2, '第一次只是確認');
  A.onClick({ dataset:{ act:'del-stock', id: id0 } });
  must(S().holdings.length === 1, '第二次才刪');
  A.onClick({ dataset:{ act:'add-stock' } });
  const blank = S().holdings[1].id;
  A.onClick({ dataset:{ act:'del-stock', id: blank } });
  must(S().holdings.length === 1, '空白列直接刪');

  console.log('存檔往返、壞資料');
  const sd = A.normalize(A.sampleData());
  sd.stocks.history = [{ d:'2026-10-27', v:1, c:1 }, { d:'2026-10-27', v:2, c:2 }, { d:'2026-13-01', v:3, c:3 }];
  const once = A.normalize(JSON.parse(JSON.stringify(sd)));
  const twice = A.normalize(JSON.parse(JSON.stringify(once)));
  must(JSON.stringify(once.stocks) === JSON.stringify(twice.stocks), 'normalize 兩次要一樣');
  must(once.stocks.history.length === 1 && once.stocks.history[0].v === 2, '同一天只留最後一筆、壞日期不收');
  const junk = A.normalize({ stocks: { holdings: [null, 'x', { id: '"><img>', code: 2330, shares: 1e309, cost: -5, price: 'abc' }, { id: 'a', code: 'X' }, { id: 'a', code: 'Y' }],
    usd: Infinity, assetId: '"><b>', history: 'nope' } });
  const jh = junk.stocks.holdings;
  must(jh.length === 3 && /^[A-Za-z0-9_-]+$/.test(jh[0].id) && jh[0].id !== '"><img>' && jh[0].code === '2330', '壞 id 換掉、數字代號收成字串');
  must(jh[0].shares === 0 && jh[0].cost === 0 && jh[0].price === 0 && junk.stocks.usd === 0 && junk.stocks.assetId === '', '非有限值/負數歸 0、壞 assetId 不收');
  must(jh[1].id !== jh[2].id, 'id 重複的換新');
  must(JSON.stringify(A.normalize({}).stocks) === JSON.stringify(A.emptyState().stocks), '舊資料沒有 stocks 欄位');

  console.log('舊版分頁寫回來沒有 stocks');
  const prev = A.normalize(A.sampleData());
  const raw = JSON.parse(JSON.stringify(prev)); delete raw.stocks;
  const next = A.normalize(raw);
  must(A.keepFieldsOldVersionsDrop(prev, raw, next) && next.stocks.holdings.length === 2, '補回本機的股票');
  const raw2 = JSON.parse(JSON.stringify(prev)); raw2.stocks.holdings = [];
  const next2 = A.normalize(raw2);
  A.keepFieldsOldVersionsDrop(prev, raw2, next2);
  must(next2.stocks.holdings.length === 0, '新版刪光的不能被補回');

  console.log('刪除紀錄');
  must(A.keySets(prev).get('stocks') && A.keySets(prev).get('stocks').size === 2, '股票清單要記刪除');

  console.log('前一天的總值用收盤價定案(早上 6 點以後)');
  const utc = d => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) / 1000;
  const hist = rows => ({ ok: true, status: 200, json: async () => ({ statusCode: 200, data: { s: 'ok', t: rows.map(r => utc(r[0])).reverse(), c: rows.map(r => r[1]).reverse() } }) });
  // 台股 10/23、10/26 沒開盤;美股每天;匯率跟台股同一天休
  const SERIES = {
    'TWS:2330:STOCK': [['2026-10-22', 2300], ['2026-10-27', 2400]],
    'USS:AAPL:STOCK': [['2026-10-22', 340], ['2026-10-23', 344], ['2026-10-26', 345], ['2026-10-27', 347]],
    'FX:USDTWD:FOREX': [['2026-10-22', 32.5], ['2026-10-27', 32.4]]
  };
  let histCalls = [];
  fetchImpl = async url => {
    const m = /symbol=([^&]+)/.exec(String(url));
    if (!m || !String(url).includes('charting/history')) throw new Error('不該抓別的:' + url);
    const sym = decodeURIComponent(m[1]); histCalls.push(sym);
    return hist(SERIES[sym] || []);
  };
  const fresh = () => {
    localStorage.removeItem('financeStockFinalTry');
    A.state = A.normalize({ stocks: { holdings: [{ id:'a', code:'2330', shares:1000, cost:1000, price:2410 }, { id:'b', code:'AAPL', shares:10, cost:200, price:350 }],
      usd: 32, history: [{ d:'2026-10-26', v:111, c:1 }, { d:'2026-10-27', v:222, c:1 }, { d:'2026-10-28', v:333, c:1 }] } });
  };
  fresh();
  simNow = new RealDate('2026-10-28T05:00:00').getTime();
  must(JSON.stringify(A.stockDaysToFinalize()) === '["2026-10-26"]', '6 點以前只定案到前天:' + JSON.stringify(A.stockDaysToFinalize()));
  await A.finalizeStockHistory();
  const h26 = S().history.find(h => h.d === '2026-10-26');
  // 10/26 台股沒開 → 用 10/22 的 2300;美股 10/26 收 345;匯率用 10/22 的 32.5
  must(h26.f === true && h26.v === 1000 * 2300 + 10 * 345 * 32.5 && h26.c === 1000 * 1000 + 10 * 200 * 32.5, '10/26 用收盤價:' + JSON.stringify(h26));
  must(!S().history.find(h => h.d === '2026-10-27').f, '10/27 6 點以前還不能定案');
  simNow = new RealDate('2026-10-28T10:30:00').getTime();   // 10 點半才打開,台股已經開盤
  histCalls = [];
  await A.finalizeStockHistory();
  const h27 = S().history.find(h => h.d === '2026-10-27');
  must(h27.f === true && h27.v === 1000 * 2400 + 10 * 347 * 32.4, '10/27 用收盤價(不是盤中):' + JSON.stringify(h27));
  must(histCalls.length === 3, '每檔一個請求 + 匯率:' + histCalls.join(' '));
  must(S().history.find(h => h.d === '2026-10-28').v === 333 && !S().history.find(h => h.d === '2026-10-28').f, '今天的不動');
  histCalls = [];
  await A.finalizeStockHistory();
  must(histCalls.length === 0, '都定案了就不再抓');
  {
    // 今天(10/28)盤中加買、下午才補 10/27 的定案:10/27 要用加買前的股數跟成本(h.base)
    const keep = JSON.parse(JSON.stringify(A.state));
    fresh();
    simNow = new RealDate('2026-10-28T10:30:00').getTime();
    const a = S().holdings[0], b = S().holdings[1];
    a.qt = '2026-10-28 10:30'; a.base = { q:'2026-10-28', shares:500, cost:900 };     // 今天從 500 股加到 1000 股
    b.qt = '2026-10-28 05:00'; b.base = { q:'2026-10-27', shares:20, cost:200 };      // AAPL 的時段是 10/27,10/27 那天就是改過之後的
    S().history.find(h => h.d === '2026-10-26').f = true;
    await A.finalizeStockHistory();
    const x27 = S().history.find(h => h.d === '2026-10-27');
    must(x27.f && x27.v === 500 * 2400 + 10 * 347 * 32.4 && x27.c === 500 * 900 + 10 * 200 * 32.4, '10/27 用加買前的 500 股、AAPL 用現在的 10 股:' + JSON.stringify(x27));
    // 今天賣光(現在 0 股)的,前一天還要算
    fresh();
    S().holdings[0].shares = 0; S().holdings[0].qt = '2026-10-28 10:30'; S().holdings[0].base = { q:'2026-10-28', shares:1000, cost:1000 };
    S().history.find(h => h.d === '2026-10-26').f = true;
    await A.finalizeStockHistory();
    must(S().history.find(h => h.d === '2026-10-27').v === 1000 * 2400 + 10 * 347 * 32.4, '今天賣光的,10/27 還有 1000 股:' + JSON.stringify(S().history.find(h => h.d === '2026-10-27')));
    A.state = A.normalize(keep);
  }
  // 每天那條線只畫定案的:10/26、10/27 兩天(今天 10/28 還沒定案的 333 不畫)
  A.currentTab = 'stocks'; A.renderAll();
  must(/每天\(最近 2 天/.test(store.content.innerHTML), '每天那條線只畫定案的 2 天:' + (store.content.innerHTML.match(/每天\([^)]*\)/) || [''])[0]);
  const cd = A.chartData['stk-days'];
  must(cd && cd.series[0].values.join(',') === [h26.v, h27.v].join(','), '線上的值是定案的那兩天:' + (cd && cd.series[0].values));
  // 定案過的不能被當天的更新蓋掉(手機時間被往回調的情況)
  simNow = new RealDate('2026-10-27T20:00:00').getTime();
  A.onField('sk-shares-a', { value: '5' });
  must(S().history.find(h => h.d === '2026-10-27').v === h27.v, '定案的那天不被蓋');
  simNow = new RealDate('2026-10-28T10:30:00').getTime();
  must(A.normalize(JSON.parse(JSON.stringify(A.state))).stocks.history.find(h => h.d === '2026-10-27').f === true, 'f 存檔讀回來還在');

  console.log('幾天沒開:補回來,週末不畫點,不早於第一筆');
  fresh();
  A.state.stocks.history = [{ d:'2026-10-21', v:1, c:1, f:false }];
  simNow = new RealDate('2026-10-28T07:00:00').getTime();
  await A.finalizeStockHistory();
  const ds = S().history.map(h => h.d).join(',');
  // 10/24、10/25 週末兩邊都沒開盤 → 不寫;10/23 台股休但美股有開 → 寫
  must(ds === '2026-10-21,2026-10-22,2026-10-23,2026-10-26,2026-10-27', '補的日期:' + ds);
  // 10/21 那天以前沒有收盤資料(假資料從 10/22 開始):不能定案,保留原本的
  must(!S().history[0].f && S().history[0].v === 1, '10/21 沒有收盤資料,保留原本的:' + JSON.stringify(S().history[0]));
  must(S().history.slice(1).every(h => h.f), '補的都是定案的');

  console.log('抓不到時不寫、30 分鐘內不重試');
  fresh();
  fetchImpl = async () => { throw new Error('offline'); };
  histCalls = [];
  await A.finalizeStockHistory();
  must(S().history.every(h => !h.f), '抓不到不寫');
  let tried = 0; fetchImpl = async () => { tried++; throw new Error('offline'); };
  await A.finalizeStockHistory();
  must(tried === 0, '30 分鐘內不重試');
  simNow += 31 * 60000;
  await A.finalizeStockHistory();
  must(tried > 0, '過 30 分鐘再試');
  console.log('某一檔查不到收盤:那天不定案');
  fresh();
  fetchImpl = async url => /AAPL/.test(decodeURIComponent(String(url))) ? hist([]) : hist(SERIES[decodeURIComponent(/symbol=([^&]+)/.exec(String(url))[1])] || []);
  await A.finalizeStockHistory();
  must(S().history.every(h => !h.f), '缺一檔就不定案(不然總值少一截)');
  fresh();
  A.state.stocks.holdings.push({ id:'z', code:'NOPEX', name:'', shares:5, cost:1, price:0, chg:0, qt:'' });
  fetchImpl = async url => hist(SERIES[decodeURIComponent(/symbol=([^&]+)/.exec(String(url))[1])] || []);
  await A.finalizeStockHistory();
  must(S().history.find(h => h.d === '2026-10-27').f, '打錯、從來沒抓到報價的代號不能卡住定案');

  console.log('開盤中每分鐘自動抓一次');
  const at = iso => { simNow = new RealDate(iso).getTime(); };
  const settle = async () => { for (let i = 0; i < 50 && A.stockBusy; i++) await new Promise(r => setImmediate(r)); };
  let quoteCalls = 0;
  fetchImpl = async url => { if (!String(url).includes('cnyes')) throw new Error('offline'); quoteCalls++; return reply([quote('FX:USDTWD:FOREX', 32, 0, ''), quote('TWS:2330:STOCK', 2400 + quoteCalls, 1, '台積電'), quote('USS:AAPL:STOCK', 350, 1, '蘋果')])(); };
  localStorage.removeItem('financeStockIntraday_v1');
  A.state = A.normalize({ stocks: { holdings: [{ id:'a', code:'2330', shares:1000, cost:1000 }, { id:'b', code:'AAPL', shares:10, cost:200 }], usd: 32 } });
  const tryAuto = async (iso, force) => { at(iso); const r = A.maybeAutoStockQuotes(force); await settle(); return r; };
  must(await tryAuto('2026-10-29T10:00:00') === true, '週四 10:00 台股開盤中要抓');
  must(await tryAuto('2026-10-29T10:00:30') === false, '不到 1 分鐘不再抓');
  must(await tryAuto('2026-10-29T10:01:05') === true, '過 1 分鐘再抓');
  must(A.stockIntraday().length === 2, '每分鐘一個點:' + JSON.stringify(A.stockIntraday()));
  must(await tryAuto('2026-10-29T15:00:00') === false, '15:00 台股收盤、美股(紐約 03:00)還沒開:不抓');
  must(await tryAuto('2026-10-29T15:00:00', true) === true, '切到股票分頁(force)沒開盤也抓一次');
  must(await tryAuto('2026-10-29T22:00:00') === true, '22:00 = 紐約 10:00(夏令),美股開盤中要抓');
  at('2026-10-29T22:00:00');
  must(A.stockIntraday().slice(-1)[0][0] === '22:00', '晚上的點記在同一天');
  must(await tryAuto('2026-10-30T02:30:00') === true, '凌晨 2:30 = 紐約 14:30,還在開盤');
  must(A.stockSessionDay() === '2026-10-29' && A.stockIntraday().some(p => p[0] === '22:00'), '凌晨還算前一天(6 點才換日)');
  at('2026-10-30T06:30:00');
  must(A.stockSessionDay() === '2026-10-30' && A.stockIntraday().length === 0, '6 點以後是新的一天,前一天的點不畫');
  must(await tryAuto('2026-10-31T10:00:00') === false, '週六不抓');
  must(await tryAuto('2026-11-02T22:00:00') === false, '冬令:22:00 = 紐約 09:00,美股還沒開');
  must(await tryAuto('2026-11-02T22:31:00') === true, '冬令:22:31 = 紐約 09:31,開盤');
  A.state.stocks.holdings = A.state.stocks.holdings.filter(h => h.code === '2330');
  must(await tryAuto('2026-11-02T22:40:00') === false, '只有台股時晚上不抓');
  A.state.stocks.holdings = [];
  must(await tryAuto('2026-11-03T10:30:00', true) === false, '沒有股票不抓');
  console.log('同一分鐘兩次只留一點');
  A.state = A.normalize({ stocks: { holdings: [{ id:'a', code:'2330', shares:1000, cost:1000 }], usd: 32 } });
  localStorage.removeItem('financeStockIntraday_v1');
  at('2026-11-03T11:00:05'); A.onClick({ dataset:{ act:'stock-quotes' } }); await settle();
  at('2026-11-03T11:00:40'); A.onClick({ dataset:{ act:'stock-quotes' } }); await settle();
  must(A.stockIntraday().length === 1 && A.stockIntraday()[0][1] === 1000 * (2400 + quoteCalls), '同一分鐘留後面那次:' + JSON.stringify(A.stockIntraday()));
  at('2026-11-03T11:05:00'); quoteCalls = 0;
  A.switchTab('stocks'); await settle();
  must(quoteCalls === 1, '切到股票分頁自動抓一次');

  console.log('定位值:現價比它高低多少');
  A.state = A.normalize({ stocks: { holdings: [{ id:'a', code:'2330', shares:1000, cost:1000, price:1100 }, { id:'b', code:'AAPL', shares:10, cost:200, price:180 }], usd: 32 } });
  const twdBefore = A.stockTotals().twd;
  must(!A.renderStocks().includes('現價比定位值'), '沒填定位值不顯示比較');
  field('sk-ref-a', '1000');
  field('sk-ref-b', '200');
  must(S().holdings[0].ref === 1000 && S().holdings[1].ref === 200, '定位值存起來');
  must(A.stockTotals().twd === twdBefore, '定位值不影響總值');
  let sh = A.renderStocks();
  must(sh.includes('現價比定位值 1,000 高 100(+10.0%)') || sh.includes('現價比定位值 1000 高 100(+10.0%)'), '高於定位值:差額跟 %:' + (sh.match(/現價比定位值[^<]*/) || [''])[0]);
  must(sh.includes('現價比定位值 200 低 20(-10.0%)'), '低於定位值:差額跟 %:' + (sh.match(/現價比定位值 200[^<]*/) || [''])[0]);
  field('sk-ref-a', '-5');
  must(S().holdings[0].ref === 0, '負數當成沒填');
  field('sk-ref-a', '1000');
  must(A.normalize(JSON.parse(JSON.stringify(A.state))).stocks.holdings[0].ref === 1000, '存檔再讀回來定位值還在');
  const oldRaw = JSON.parse(JSON.stringify(A.state)); oldRaw.stocks.holdings.forEach(h => delete h.ref);
  const nx = A.normalize(oldRaw);
  must(A.keepFieldsOldVersionsDrop(A.state, oldRaw, nx) === true && nx.stocks.holdings[0].ref === 1000 && nx.stocks.holdings[1].ref === 200, '舊版分頁寫回來把定位值丟掉要補回');
  const clearedRaw = JSON.parse(JSON.stringify(A.state)); clearedRaw.stocks.holdings[0].ref = 0;
  const nx2 = A.normalize(clearedRaw); A.keepFieldsOldVersionsDrop(A.state, clearedRaw, nx2);
  must(nx2.stocks.holdings[0].ref === 0, '別台清掉定位值(有 key、值是 0)不能補回來');

  console.log('ETF 即時折溢價(經過使用者的 Worker 轉送證交所 all_etf.txt)');
  // 證交所真實回應的樣子(2026-11-09 抓的):數字有時是字串、有千分位
  const etfBody = { a1: [
    { msgArray: [{ a:'00675L', b:'富邦臺灣加權正2', c:'119,786,000', d:'2,000,000', e:'238.30', f:'237.84', g:'0.19', h:'225.86', i:'20261109', j:'09:02:59', k:'1' }], refURL:'x' },
    { msgArray: [{ a:'0050', b:'元大台灣50', c:24797000000, d:523500000, e:95.0, f:94.97, g:0.03, h:'92.3000', i:'20261109', j:'09:03:00', k:'1' },
                 { a:'00631L', b:'元大台灣50正2', e:27.5, f:27.9, g:-1.43, h:'26.28', i:'20261106', j:'13:30:00' },
                 { a:'BAD', f:'-', g:'-' }, null, 'x'] },
    null ] };
  const m = A.parseEtfNav(etfBody);
  must(m.size === 3 && m.get('00675L').nav === 237.84 && m.get('00675L').pct === 0.19 && m.get('00675L').d === '2026-11-09' && m.get('00675L').t === '09:02', '解析證交所格式(字串、千分位、壞資料跳過):' + JSON.stringify([...m]));
  must(A.parseEtfNav(null).size === 0 && A.parseEtfNav({ a1: 'x' }).size === 0, '壞回應不出錯');
  at('2026-11-09T09:05:00');
  A.state = A.normalize({ stocks: { holdings: [{ id:'a', code:'00675L', shares:1000, cost:200 }, { id:'b', code:'00631L', shares:1000, cost:20 }, { id:'c', code:'AAPL', shares:1, cost:1 }], usd: 32 } });
  const workerUrl = 'https://etf-nav.someone.workers.dev';
  let workerHits = 0;
  fetchImpl = async url => {
    if (String(url).startsWith(workerUrl)){ workerHits++; return { ok: true, status: 200, json: async () => etfBody }; }
    return { ok: true, status: 200, json: async () => ({ statusCode: 200, data: [quote('FX:USDTWD:FOREX', 32, 0, 'x'), quote('TWS:00675L:STOCK', 238.3, 1, '富邦臺灣加權正2'), quote('TWS:00631L:STOCK', 27.5, 1, '元大台灣50正2'), quote('USS:AAPL:STOCK', 300, 1, '蘋果')] }) };
  };
  await A.fetchStockQuotes();
  must(workerHits === 0, '沒設網址不抓');
  field('sk-navurl', 'http://evil.example/x');
  must(S().navUrl === '' && A.navUrlBad, '不是 https 的不存');
  field('sk-navurl', 'https://x.dev/"><img src=x onerror=alert(1)>');
  must(S().navUrl === '', '有引號角括號的不存');
  field('sk-navurl', '  ' + workerUrl + '  ');
  must(S().navUrl === workerUrl && !A.navUrlBad, '合格的網址去空白存起來');
  await A.fetchStockQuotes();
  must(workerHits === 1, '設了網址,抓報價時一起抓折溢價');
  let sh2 = A.renderStocks();
  must(sh2.includes('預估淨值 237.84 · 溢價 +0.19%(09:02)'), '今天的顯示時間:' + (sh2.match(/預估淨值 237[^<]*/) || [''])[0]);
  must(sh2.includes('預估淨值 27.9 · <b class="neg">折價 -1.43%</b>(11/6 13:30) <span class="badge red">⚠ 偏離較大</span>'), '不是今天的標日期、偏離 1% 以上標 ⚠:' + (sh2.match(/預估淨值 27[^<]*/) || [''])[0]);
  must(!/AAPL[\s\S]*預估淨值/.test(sh2.slice(sh2.indexOf('sk-code-c'))), '美股不顯示折溢價');
  must(sh2.includes('ETF 即時折溢價') && sh2.includes('已設定') && !sh2.includes('data-k="sk-navurl"'), '設好了平常收著,標題寫已設定');
  A.onClick({ dataset:{ act:'fold', v:'etf-nav' } });
  must(A.renderStocks().includes('有抓到,共 3 檔'), '展開後顯示抓到幾檔');
  fetchImpl = async url => { if (String(url).startsWith(workerUrl)) return { ok: false, status: 500, json: async () => ({}) }; throw new Error('offline'); };
  await A.fetchStockQuotes();
  must(/折溢價抓不到/.test(A.etfNavMsg) && A.renderStocks().includes('折溢價抓不到'), 'Worker 出錯要說:' + A.etfNavMsg);
  must(A.renderStocks().includes('預估淨值 237.84'), '抓不到時留著上次的數字');
  must(A.normalize(JSON.parse(JSON.stringify(A.state))).stocks.navUrl === workerUrl, '存檔再讀回來網址還在');
  const oldRaw2 = JSON.parse(JSON.stringify(A.state)); delete oldRaw2.stocks.navUrl;
  const nx3 = A.normalize(oldRaw2);
  must(A.keepFieldsOldVersionsDrop(A.state, oldRaw2, nx3) === true && nx3.stocks.navUrl === workerUrl, '舊版分頁寫回來把網址丟掉要補回');
  must(A.normalize({ stocks: { navUrl: 'javascript:alert(1)' } }).stocks.navUrl === '', '匯入的壞網址清掉');
  field('sk-navurl', '');
  must(S().navUrl === '' && A.etfNav === null && !A.renderStocks().includes('預估淨值 2'), '清掉網址就不顯示');

  console.log('拖拉排序:股票持股、持股與報價');
  A.state = A.normalize({ stocks: { holdings: [{ id:'a', code:'2330', shares:1 }, { id:'b', code:'AAPL', shares:1 }, { id:'c', code:'0050', shares:1 }], usd: 32 } });
  const order = () => S().holdings.map(h => h.id).join();
  must(A.renderStocks().split('data-drag="stocks"').length - 1 === 3, '每一檔股票都有拖拉把手');
  must(A.reorderList('stocks', ['c', 'a', 'b']) === true && order() === 'c,a,b', '照拖完的順序排:' + order());
  must(A.reorderList('stocks', ['c', 'a', 'b']) === false, '順序沒變回傳 false(不存檔)');
  must(A.reorderList('stocks', ['b', 'zz']) === true && order() === 'b,c,a', '沒列到的照原本順序接在後面、不認得的 id 不管:' + order());
  must(S().holdings.find(h => h.id === 'a').code === '2330', '排序不動內容');
  must(A.normalize(JSON.parse(JSON.stringify(A.state))).stocks.holdings.map(h => h.id).join() === 'b,c,a', '存檔再讀回來順序不變');
  A.state.stocks.holdings = A.state.stocks.holdings.slice(0, 1);
  must(!A.renderStocks().includes('data-drag='), '只有一檔不用把手');
  A.state = A.normalize(A.emptyState());
  const keys = A.state.instruments.map(it => it.key);
  A.levTab = 'settings';
  must(A.renderLeverage().split('data-drag="inst"').length - 1 === keys.length, '持股與報價每一檔都有拖拉把手');
  must(A.reorderList('inst', keys.slice().reverse()) === true && A.state.instruments.map(it => it.key).join() === keys.slice().reverse().join(), '標的照 key 重排');
  const levHtml = A.renderLeverage();
  must(levHtml.indexOf('data-drag-row="' + keys[keys.length - 1] + '"') < levHtml.indexOf('data-drag-row="' + keys[0] + '"'), '畫面照新順序');

  console.log('剛開盤還沒成交價:不說代號錯、留著上次的價格');
  // 2026-12 診斷報告:每天 9:00~9:04 都「查不到 00685L、00631L(代號是否正確?)」,其實是鉅亨網還沒有成交價
  A.state = A.normalize({ stocks: { holdings: [{ id:'a', code:'00685L', shares:1000, cost:7, price:7.5 }, { id:'b', code:'2330', shares:1, cost:1000, price:2000 }], usd: 32 } });
  const hA = () => S().holdings.find(h => h.id === 'a');
  fetchImpl = reply([quote('FX:USDTWD:FOREX', 32, 0, ''), { '0': 'TWS:00685L:STOCK', '6': null, '11': null }, quote('TWS:2330:STOCK', 2100, 5, '台積電')]);
  await A.fetchStockQuotes();
  must(hA().price === 7.5 && /00685L 還沒有今天的成交價/.test(A.stockMsg) && !/代號/.test(A.stockMsg), '回應裡有那一筆但沒價格:' + A.stockMsg + ' / ' + hA().price);
  const simKeep = simNow;
  simNow = new RealDate('2026-10-29T09:02:00').getTime();
  fetchImpl = reply([quote('FX:USDTWD:FOREX', 32, 0, ''), quote('TWS:2330:STOCK', 2100, 5, '台積電')]);
  await A.fetchStockQuotes();
  must(hA().price === 7.5 && /還沒有今天的成交價/.test(A.stockMsg) && !/代號/.test(A.stockMsg), '9:02 回應裡沒有那一筆、以前抓到過:' + A.stockMsg);
  fetchImpl = reply([]);
  await A.fetchStockQuotes();
  must(/抓不到報價/.test(A.stockMsg), '9:02 整個回應是空的照樣說抓不到:' + A.stockMsg);
  simNow = new RealDate('2026-10-29T10:30:00').getTime();
  fetchImpl = reply([quote('FX:USDTWD:FOREX', 32, 0, ''), quote('TWS:2330:STOCK', 2100, 5, '台積電')]);
  await A.fetchStockQuotes();
  must(/查不到:00685L/.test(A.stockMsg), '10:30 還查不到才說代號:' + A.stockMsg);
  simNow = simKeep;

  if (bugs.length){ console.log('發現 ' + bugs.length + ' 個問題:'); bugs.forEach(b => console.log('  ✗ ' + b)); process.exitCode = 1; }
  else console.log('股票分頁:沒有發現問題');
});
function await_(f){ f().catch(e => { console.log('✗ 例外:', e && e.stack || e); process.exitCode = 1; }); }
