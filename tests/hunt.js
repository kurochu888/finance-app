const el = (id) => ({ id, innerHTML:'', textContent:'', value:'', scrollTop:0, style:{}, dataset:{},
  classList:{toggle(){},add(){},remove(){},contains(){return false;}}, addEventListener(){}, closest(){return null;},
  setAttribute(){}, getAttribute(){} });
const store = {};
global.document = { activeElement:null, getElementById:id=>store[id]||(store[id]=el(id)),
  querySelectorAll:()=>[], querySelector:()=>null, addEventListener(){} };
global.window = { claude: undefined };
global.fetch = async () => { throw new Error('offline'); };
global.localStorage = { _d:{}, get length(){return Object.keys(this._d).length;},
  key(i){const k=Object.keys(this._d);return i<k.length?k[i]:null;},
  getItem(k){return this._d[k]??null;}, setItem(k,v){this._d[k]=String(v);}, removeItem(k){delete this._d[k];} };
const fs = require('fs');
const src = fs.readFileSync(__dirname + '/../docs/index.html','utf8');
const blocks = [...src.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m=>m[1]);
eval(blocks.sort((a,b)=>b.length-a.length)[0] + `
globalThis.A = {
  get state(){return state}, set state(v){state=v}, set currentTab(v){currentTab=v}, set levTab(v){levTab=v}, set chartRange(v){chartRange=v},
  renderAll, sampleData, emptyState, normalize, onClick, onField, computeLeverage, defaultTrendParams,
  computePosition, computeRisk, heldShares, findInstrument, accrue, outstanding, netWorth,
  cashFlows, accruedInterest, stateCSV, renderTrades, fetchQuotes, trendChanges, renderTrendTab, closedRows, renderExposurePlanCard, maybePostInterest, todayISO, renderExposurePlanCard, maybeSnapshot, maybeDailySnapshot, rateAt: (typeof rateAt === "function" ? rateAt : () => NaN),
  get tradeDraft(){return tradeDraft}, get tradeError(){return tradeError}, get quoteBusy(){return quoteBusy||backfillBusy}
};`);

const draw = i => {
  while (A.state.leverage.draws.length <= i)
    A.state.leverage.draws.push({ id:'d'+A.state.leverage.draws.length, label:'動用記錄', amount:0, useDate:'', note:'', repayments:[] });
  return A.state.leverage.draws[i];
};
const bugs = [];
const check = (name, fn) => {
  try { const msg = fn(); if (msg) bugs.push(name + ' → ' + msg); }
  catch(e){ bugs.push(name + ' → 例外:' + e.message); }
};

check('新增兩個空白標的', () => {
  A.state = A.emptyState();
  A.onClick({ dataset:{ act:'add-instrument' } });
  A.onClick({ dataset:{ act:'add-instrument' } });
  const blanks = A.state.instruments.filter(x => x.id === '');
  if (blanks.length !== 2) return '沒有建立兩列(' + blanks.length + ')';
  // 兩列的 data-k 都是 in-id-,改一列會改到另一列
  A.onField('in-name-', { value:'測試A' });
  if (blanks[0].name === blanks[1].name && blanks[1].name !== '') return '兩列共用同一個 key,編輯會互相影響';
  return '';
});

check('空白標的存檔後 id 被亂數化', () => {
  A.state = A.emptyState();
  A.state.instruments.push({ id:'', name:'待填', leverage:1, price:0, shares:0, auto:true });
  const round = A.normalize(JSON.parse(JSON.stringify(A.state)));
  const it = round.instruments.find(x => x.name === '待填');
  if (it && it.id && it.id.length > 0) return 'id 從空白變成亂數 "' + it.id + '"';
  return '';
});

check('重複代號重複計算市值', () => {
  A.state = A.emptyState();
  A.state.instruments = [
    { id:'0050', name:'A', leverage:1, price:100, shares:0, auto:true },
    { id:'0050', name:'B(重複)', leverage:1, price:100, shares:0, auto:true }
  ];
  A.state.trades = [{ id:'t', date:'2026-01-01', symbol:'0050', action:'buy', shares:1000, price:100, fee:0, amount:0, source:'cash', note:'' }];
  const tv = A.computeLeverage().totalValue;
  if (tv !== 100000) return '市值 ' + tv + ',應為 100,000(被重複計算)';
  return '';
});

check('刪掉還有買賣紀錄的標的', () => {
  A.state = A.emptyState();
  A.state.instruments = [{ id:'0050', name:'A', leverage:1, price:100, shares:0, auto:true }];
  A.state.trades = [{ id:'t', date:'2026-01-01', symbol:'0050', action:'buy', shares:1000, price:100, fee:0, amount:0, source:'cash', note:'' }];
  A.onClick({ dataset:{ act:'del-instrument', id:'0050' } });
  const p = A.computePosition();
  if (A.state.trades.length && p.marketValue === 0 && p.remainCost > 0)
    return '標的被刪掉但買賣紀錄還在,市值歸零、成本還在 → 帳面憑空虧損 ' + Math.round(p.unrealized);
  return '';
});

check('賣超過持股', () => {
  A.state = A.emptyState();
  A.state.instruments = [{ id:'0050', name:'A', leverage:1, price:100, shares:0, auto:true }];
  A.state.trades = [
    { id:'b', date:'2026-01-01', symbol:'0050', action:'buy',  shares:1000, price:100, fee:0, amount:0, source:'cash', note:'' },
    { id:'s', date:'2026-02-01', symbol:'0050', action:'sell', shares:5000, price:100, fee:0, amount:0, source:'cash', note:'' }
  ];
  const p = A.computePosition();
  if (Math.abs(p.realized) > 1) return '賣超過持股,已實現損益變成 ' + Math.round(p.realized) + '(多賣的部分被當成獲利)';
  return '';
});

check('還款日期填在未來', () => {
  A.state = A.emptyState();
  const T = draw(0);
  T.amount = 1000000; T.useDate = '2026-01-01';
  T.repayments = [{ id:'r', date:'2099-01-01', amount:1000000 }];
  const bal = A.outstanding(T);
  const int = A.accrue(T, 2.4);
  if (bal === 0 && int > 0) return '餘額立刻歸零(' + bal + ')但利息還在累積(' + Math.round(int) + '),兩邊不一致';
  return '';
});

check('還款超過動用金額', () => {
  A.state = A.emptyState();
  const T = draw(0);
  T.amount = 1000000; T.useDate = '2026-01-01';
  T.repayments = [{ id:'r', date:'2026-02-01', amount:3000000 }];
  const bal = A.outstanding(T);
  if (bal !== 0) return '餘額 ' + bal;
  return '';
});

check('XIRR 現金流裡的利息加總要等於「借款利息」(月中動用、當月未過完都不能算成整個月)', () => {
  A.state = A.sampleData();
  // 範例資料「今天結清的價值」(市值 − 借款)是正的,所以負的現金流只有買進跟利息;扣掉買進那幾天就是利息
  const tradeDates = new Set(A.state.trades.map(t => t.date));
  const paid = -A.cashFlows(false).filter(f => f.amount < 0 && !tradeDates.has(f.date)).reduce((a, f) => a + f.amount, 0);
  const accrued = A.accruedInterest();
  if (!(accrued > 0)) return '範例資料應該有借款利息';
  if (Math.abs(paid - accrued) > 0.01) return `XIRR 利息 ${paid.toFixed(2)} ≠ 借款利息 ${accrued.toFixed(2)}`;
  return '';
});

check('匯入/雲端資料的 id 帶 HTML 不能原樣進 state(會被塞進 data-id 屬性執行程式)', () => {
  const evil = 'x"><img src=x onerror=alert(1)>';
  const s = A.normalize({ assets:[{ id:evil, name:'a', amount:1 }], liabilities:[{ id:evil, name:'l', amount:1 }],
    trades:[{ id:evil, date:'2026-01-01', symbol:'00631L', shares:1, price:1 }], transactions:[{ id:evil, date:'2026-01-01', amount:-1 }],
    netWorthHistory:[{ id:evil, m:'2026-01', v:1, items:[{ id:evil, name:'x', amount:1 }] }],
    instruments:[{ key:evil, id:'00631L', leverage:2 }],
    leverage:{ draws:[{ id:evil, amount:1, useDate:'2026-01-01', repayments:[{ id:evil, date:'2026-01-02', amount:1 }] }] } });
  const ids = [...s.assets, ...s.liabilities, ...s.trades, ...s.transactions, ...s.netWorthHistory, ...s.netWorthHistory[0].items,
    ...s.leverage.draws, ...s.leverage.draws[0].repayments].map(x => x.id).concat(s.instruments.map(x => x.key));
  const bad = ids.filter(id => !/^[A-Za-z0-9_-]+$/.test(id));
  if (bad.length) return '還有不安全的 id:' + bad.join(', ');
  const ok = A.normalize({ assets:[{ id:'abc123', name:'a', amount:1 }], leverage:{ draws:[{ id:'core', amount:1 }] } });
  if (ok.assets[0].id !== 'abc123' || ok.leverage.draws[0].id !== 'core') return '正常的 id 不能被改掉';
  return '';
});

check('壞掉的日期(匯入/同步來的)要換成合法日期,不能讓月份算出 NaN', () => {
  const s = A.normalize({ transactions:[{ id:'t1', date:'<b>x</b>', amount:-1 }, { id:'t2', date:'2026-02-30', amount:-1 }, { id:'t3', date:'2024-02-29', amount:-1 }],
    trades:[{ id:'p1', date:'garbage', symbol:'00631L', shares:1, price:1 }],
    leverage:{ draws:[{ id:'d1', amount:1, useDate:'2026-13-01', repayments:[{ id:'r1', date:'nope', amount:1 }] }] } });
  const re = /^\d{4}-\d{2}-\d{2}$/;
  if (!re.test(s.transactions[0].date) || !re.test(s.transactions[1].date)) return '壞日期沒有被換掉:' + s.transactions.map(t => t.date).join(',');
  if (s.transactions[1].date === '2026-02-30') return '2 月 30 日不該被接受';
  if (s.transactions[2].date !== '2024-02-29') return '閏年 2/29 是合法日期,不該被換掉';
  if (!re.test(s.trades[0].date)) return '買賣紀錄的壞日期沒被換掉';
  if (s.leverage.draws[0].useDate !== '' || s.leverage.draws[0].repayments[0].date !== '') return '動用/還款的壞日期應該清成空白';
  return '';
});

check('損益快取不能用到過期結果(改買賣日期的月份、改股價、改利率都要重算)', () => {
  A.state = A.sampleData();
  const before = A.computePosition();
  const t = A.state.trades.find(x => x.source !== 'loan');   // 自有資金買的才算自己的現金流,日期才會影響 XIRR
  t.date = t.date.slice(0, 5) + String(Math.max(1, Number(t.date.slice(5, 7)) - 1)).padStart(2, '0') + t.date.slice(7);   // 只改月份
  const afterDate = A.computePosition();
  if (afterDate === before || afterDate.xirr === before.xirr) return '改了買賣日期的月份,損益/XIRR 卻沒有重算';
  A.state.instruments[0].price *= 1.1;
  if (A.computePosition() === afterDate) return '改了股價,損益卻沒有重算';
  const p1 = A.computePosition();
  A.state.leverage.annualRate += 1;
  if (A.computePosition() === p1) return '改了利率,損益卻沒有重算';
  return '';
});

check('CSV:公式注入要擋、逗號/引號/換行(含 \\r)要正確加引號、負數金額照常、每月細項有匯出', () => {
  A.state = A.sampleData();
  A.state.transactions = [
    { id:'c1', date:'2026-09-01', cat:'=HYPERLINK("http://x","點我")', desc:'+1+1', amount:-100 },
    { id:'c2', date:'2026-09-02', cat:'餐飲', desc:'a,b "c"\r\nd', amount:-200 },
    { id:'c3', date:'2026-09-03', cat:'@SUM(A1)', desc:'-5% 折扣', amount:300 },
  ];
  A.state.netWorthHistory[A.state.netWorthHistory.length - 1].items = [{ id:'a1', name:'活存', amount:1234, t:'a' }];
  const csv = A.stateCSV();
  if (/(^|,)[=+@]/m.test(csv.replace(/"[^"]*"/g, '""'))) return 'CSV 裡還有以 = + @ 開頭的儲存格(Excel 會當公式)';
  if (!csv.includes(`"'=HYPERLINK(""http://x"",""點我"")"`)) return '公式開頭的類別沒有被加上 \' 跟正確跳脫';
  if (!csv.includes(`"a,b ""c""\r\nd"`)) return '含逗號/引號/\\r\\n 的說明沒有正確加引號';
  if (!csv.includes(",-200")) return '負數金額不該被加上 \'';
  if (!csv.includes('# 每月資產負債細項') || !csv.includes(',資產,活存,1234')) return '每月細項沒有匯出';
  return '';
});

check('舊格式備份(tranches + core)要正確轉成動用清單,id 也要檢查', () => {
  const legacy = { assets:[], leverage:{ creditLimit: 5000000, annualRate: 2.5,
    tranches:[
      { useDate:'2022-03-01', amount:1000000, repayments:[{ id:'r1', date:'2023-01-01', amount:200000 }] },
      { useDate:'', amount:0 },                                       // 沒動用過的空桶,轉換時捨棄
      { id:'x"><img src=x onerror=alert(1)>', useDate:'2022-06-01', amount:500000 }
    ],
    core:{ useDate:'2021-01-15', amount:3000000, repayments:[] } } };
  const s = A.normalize(legacy);
  const d = s.leverage.draws;
  if (d.length !== 3) return `應該轉出 3 筆動用(空桶捨棄),得到 ${d.length}`;
  if (d[0].id !== 't1' || d[0].amount !== 1000000 || d[0].repayments.length !== 1) return '第一桶沒有正確轉換:' + JSON.stringify(d[0]);
  if (!d.some(x => x.id === 'core' && x.amount === 3000000)) return 'core 沒有轉成 id=core 的動用記錄';
  if (d.some(x => !/^[A-Za-z0-9_-]+$/.test(x.id))) return '舊格式的 id 沒有經過安全檢查:' + d.map(x => x.id).join(',');
  const again = A.normalize(JSON.parse(JSON.stringify(legacy)));
  if (again.leverage.draws.filter(x => x.id === 't1' || x.id === 'core').length !== 2) return '同一份舊資料重複轉換,正常的 id 應該固定不變';
  const n2 = A.normalize(JSON.parse(JSON.stringify(s)));
  if (JSON.stringify(n2.leverage.draws) !== JSON.stringify(s.leverage.draws)) return '轉換後再 normalize 一次,動用記錄不該再變';
  return '';
});

check('還款驗證:早於動用日、超過尚欠要擋下;成交價空白用目前股價', () => {
  A.state = A.sampleData();
  const d = A.state.leverage.draws[0];
  const before = (d.repayments || []).length;
  const tryRepay = (date, amount) => { A.onField('rd-target', { value: d.id }); A.onField('rd-date', { value: date }); A.onField('rd-amount', { value: String(amount) }); A.onClick({ dataset: { act: 'add-repay2' } }); };
  const early = new Date(d.useDate + 'T00:00:00'); early.setDate(early.getDate() - 3);
  const iso = x => x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0');
  tryRepay(iso(early), 1000);
  if ((d.repayments || []).length !== before) return '早於動用日的還款應該被擋下(不然會被默默忽略)';
  tryRepay(d.useDate, d.amount * 10);
  if ((d.repayments || []).length !== before) return '超過尚欠的還款應該被擋下';
  tryRepay(d.useDate, 1000);
  if ((d.repayments || []).length !== before + 1) return '正常的還款應該記得進去';
  // 成交價空白 → 用目前股價
  const n = A.state.trades.length;
  A.onField('pd-action', { value: 'buy' }); A.onField('pd-shares', { value: '1000' }); A.onField('pd-price', { value: '' });
  A.onClick({ dataset: { act: 'add-trade' } });
  if (A.state.trades.length !== n + 1) return '成交價空白時應該用目前股價記進去';
  const t = A.state.trades[A.state.trades.length - 1];
  if (t.price !== A.findInstrument(t.symbol).price) return `成交價應該等於目前股價,得到 ${t.price}`;
  return '';
});

check('設定欄位填 0/空白:當下跟重新整理後要一致(不能當下照 0 算、重整又變回預設)', () => {
  A.state = A.sampleData();
  const before = A.state.leverage.exposureTargets.hold;
  A.onField('expo-hold', { value: '0' });
  const now = A.state.leverage.exposureTargets.hold;
  const reloaded = A.normalize(JSON.parse(JSON.stringify(A.state))).leverage.exposureTargets.hold;
  if (now !== reloaded) return `曝險目標填 0:當下是 ${now}、重新整理後是 ${reloaded}`;
  if (now !== before) return '曝險目標填 0 應該保留原值';
  A.onField('expo-hold', { value: '110' });
  if (A.state.leverage.exposureTargets.hold !== 110) return '正常的數字要收';
  const it = A.state.instruments[0];
  A.onField('sig-exitBuffer-' + it.key, { value: '0' });
  const eb = it.trend.exitBuffer;
  if (A.normalize(JSON.parse(JSON.stringify(A.state))).instruments[0].trend.exitBuffer !== eb) return '出場緩衝填 0:當下跟重新整理後不一致';
  return '';
});

check('資料完整往返(normalize 不掉東西)', () => {
  A.state = A.sampleData();
  A.state.leverage.draws[0].repayments = [{ id:'r1', date:'2026-08-20', amount:200000 }];
  A.state.trades.push({ id:'dv', date:'2026-08-25', symbol:'00631L', action:'dividend', shares:0, price:0, amount:5000, fee:0, source:'cash', note:'配息' });
  const before = JSON.stringify(A.state);
  const after = JSON.stringify(A.normalize(JSON.parse(before)));
  if (before !== after){
    const b = JSON.parse(before), a = JSON.parse(after);
    const diff = Object.keys(b).filter(k => JSON.stringify(b[k]) !== JSON.stringify(a[k]));
    return '往返後不同的欄位:' + diff.join(', ');
  }
  return '';
});

check('負數股價 / 負數股數(走實際輸入路徑)', () => {
  A.state = A.emptyState();
  const it = A.state.instruments[0];
  A.onField('in-price-' + it.key, { value:'-50' });
  A.onField('in-shares-' + it.key, { value:'-100' });
  if (it.price < 0 || it.shares < 0) return '輸入負數沒有被擋(price=' + it.price + ', shares=' + it.shares + ')';
  const loaded = A.normalize({ instruments:[{ key:'k', id:'X', leverage:1, price:-50, shares:-100 }] });
  if (loaded.instruments[0].price < 0) return '載入負數資料沒有被夾成 0';
  return '';
});

check('編輯既有買賣紀錄填負數', () => {
  A.state = A.emptyState();
  A.state.trades = [{ id:'t1', date:'2026-01-01', symbol:'00631L', action:'buy', shares:100, price:30, fee:20, amount:0, source:'cash', note:'' }];
  A.onField('pt-shares-t1', { value:'-500' });
  if (A.state.trades[0].shares < 0) return '股數被改成負數 ' + A.state.trades[0].shares;
  return '';
});

check('標的重新命名成已存在的代號', () => {
  A.state = A.emptyState();
  const a = A.state.instruments[0], b = A.state.instruments[1];
  A.onField('in-id-' + b.key, { value: a.id });
  if (b.id === a.id) return '兩列代號變成一樣(' + a.id + ')';
  return '';
});

check('刪掉沒有紀錄的標的', () => {
  A.state = A.emptyState();
  const before = A.state.instruments.length;
  A.onClick({ dataset:{ act:'del-instrument', id: A.state.instruments[0].key } });   // 刪除要按兩次確認
  A.onClick({ dataset:{ act:'del-instrument', id: A.state.instruments[0].key } });
  if (A.state.instruments.length !== before - 1) return '刪不掉(還有 ' + A.state.instruments.length + ' 列)';
  return '';
});

check('配息紀錄要能改金額(以前編輯只給股數/成交價,改了也不影響配息)', () => {
  A.state = A.emptyState();
  A.state.trades = [{ id:'t1', date:'2026-01-01', symbol:'00631L', action:'dividend', shares:0, price:0, fee:0, amount:1000, source:'cash', note:'' }];
  A.onClick({ dataset:{ act:'edit-trade', id:'t1' } });
  const html = A.renderTrades();
  if (!html.includes('data-k="pt-amount-t1"')) return '編輯畫面沒有配息金額欄位';
  if (html.includes('data-k="pt-shares-t1"')) return '配息的編輯畫面還在顯示股數';
  A.onField('pt-amount-t1', { value:'1200' });
  if (A.state.trades[0].amount !== 1200) return '改了配息金額沒存進去(' + A.state.trades[0].amount + ')';
  A.onClick({ dataset:{ act:'close-trade' } });
  return '';
});

check('預設標的刪掉後記一筆買賣:選單畫面上是第一檔,要記得進去', () => {
  A.state = A.emptyState();
  A.onClick({ dataset:{ act:'del-instrument', id: A.state.instruments[0].key } });   // 刪除要按兩次確認
  A.onClick({ dataset:{ act:'del-instrument', id: A.state.instruments[0].key } });
  const shown = A.state.instruments[0].id;
  A.renderTrades();
  A.tradeDraft.action = 'buy'; A.tradeDraft.shares = '100'; A.tradeDraft.price = '20';
  A.onClick({ dataset:{ act:'add-trade' } });
  if (A.tradeError) return '被擋下來:' + A.tradeError;
  if (!A.state.trades.length || A.state.trades[0].symbol !== shown) return '記到的標的不對:' + JSON.stringify(A.state.trades.map(t => t.symbol));
  return '';
});

check('兩列同代號:市值、CSV 持股不能把同一批持股算兩次,重複列要刪得掉', () => {
  A.state = A.normalize({ instruments:[{ key:'a', id:'00631L', leverage:2, price:100 }, { key:'b', id:'00631L', leverage:2, price:100 }],
    trades:[{ id:'t', date:'2026-01-01', symbol:'00631L', action:'buy', shares:1000, price:90, fee:0, source:'cash' }] });
  if (Math.round(A.computeRisk().pv) !== 100000) return '部位市值應該是 100000,實際 ' + A.computeRisk().pv;
  const csv = A.stateCSV();
  const rows = csv.split('# 持股')[1].split('\n\n')[0].split('\n').filter(l => l.startsWith('00631L'));
  const total = rows.reduce((s, l) => s + Number(l.split(',')[5]), 0);
  if (total !== 100000) return 'CSV 持股市值加總 ' + total + ',應該是 100000';
  A.onClick({ dataset:{ act:'del-instrument', id:'b' } });   // 刪除要按兩次確認
  A.onClick({ dataset:{ act:'del-instrument', id:'b' } });
  if (A.state.instruments.length !== 1) return '重複的那列刪不掉';
  A.onClick({ dataset:{ act:'del-instrument', id:'a' } });
  if (A.state.instruments.length !== 1) return '最後一列還有買賣紀錄,不該被刪掉';
  return '';
});

check('動用日期填未來:到那天才算借款,當月不能先記一筆利息', () => {
  A.state = A.emptyState();
  const future = String(Number(A.todayISO().slice(0, 4)) + 1) + '-01-15';
  A.state.leverage.draws = [{ id:'d1', label:'預定', amount:1000000, useDate: future, note:'', repayments:[] }];
  A.state.leverage.interestPosted = [];
  const r = A.computeLeverage();
  if (r.usedAmount !== 0) return '還沒到動用日,借款餘額就是 ' + r.usedAmount;
  A.maybePostInterest();
  const posted = A.state.transactions.filter(t => t.cat === '房貸利息');
  if (posted.length) return '錢還沒借就記了利息 ' + posted.map(t => t.date + ' ' + t.amount).join('、');
  return '';
});

check('先記了一筆超賣、之後才買:持股、市值、報酬率要跟損益一致', () => {
  A.state = A.normalize({ instruments:[{ key:'a', id:'00631L', leverage:2, price:25 }], trades:[
    { id:'s', date:'2025-01-05', symbol:'00631L', action:'sell', shares:100, price:20, fee:0, source:'cash' },
    { id:'b', date:'2025-06-05', symbol:'00631L', action:'buy', shares:100, price:20, fee:0, source:'cash' }] });
  const p = A.computePosition(), r = A.computeLeverage();
  if (A.heldShares('00631L') !== 100) return '持股應該是 100(超賣那筆不算),實際 ' + A.heldShares('00631L');
  if (Math.abs(r.totalValue - p.marketValue) > 1e-6) return '市值兩邊不一致:' + r.totalValue + ' vs ' + p.marketValue;
  if (p.xirr === null || !(p.xirr > 0)) return '報酬率應該是正的(買 2000 現值 2500),實際 ' + p.xirr;
  return '';
});

check('匯入的快照帶極端數字(1e308):走勢圖座標不能變 NaN', () => {
  A.state = A.normalize({ assets:[{ id:'a', name:'x', amount:5 }],
    netWorthHistory:[{ id:'h1', m:'2026-07', v:1e308, pv:1e308, pnl:-1e308, loan:1e308 }, { id:'h2', m:'2026-08', v:-1e308, pv:0, pnl:1e308, loan:0 }],
    dailyHistory:[{ d:'2026-09-01', pv:1e308, loan:0, eq:-1e308, pnl:1e308 }, { d:'2026-09-02', pv:-1e308, loan:1e308, eq:1e308, pnl:-1e308 }] });
  let html = '';
  for (const [t, l] of [['overview'], ['leverage', 'overview']]){ A.currentTab = t; if (l) A.levTab = l; A.renderAll(); html += document.getElementById('content').innerHTML; }
  const bad = html.match(/.{0,30}(NaN|Infinity).{0,10}/);
  return bad ? bad[0] : '';
});

check('歷史不夠時按「知道了」/「已調整完成」:不能把算不出來的 WATCH 記成看過的狀態', () => {
  A.state = A.emptyState();
  A.state.instruments.forEach(it => { it.priceHistory = []; it.trend.lastSeenStatus = ''; });
  const it = A.state.instruments[0];
  A.onClick({ dataset:{ act:'ack-trend', id: it.key } });
  A.onClick({ dataset:{ act:'ack-hold' } });
  const seen = A.state.instruments.map(x => x.trend.lastSeenStatus).filter(Boolean);
  return seen.length ? '記下了 ' + seen.join(',') : '';
});

check('走勢圖範圍照日期算:一個月內只有一筆時,範圍按鈕要留著、不能畫出兩個月前的點', () => {
  A.state = A.emptyState();
  A.state.instruments[0].price = 50;
  A.state.trades = [{ id:'t', date:'2025-01-01', symbol:'00631L', action:'buy', shares:100, price:40, fee:0, amount:0, source:'cash', note:'' }];
  const back = n => { const d = new Date(); d.setDate(d.getDate() - n); return d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0'); };
  A.state.dailyHistory = [{ d: back(60), pv: 4000, loan: 0, eq: 4000, pnl: 0 }, { d: back(1), pv: 5000, loan: 0, eq: 5000, pnl: 1000 }];
  A.currentTab = 'leverage'; A.levTab = 'overview'; A.chartRange = 30; A.renderAll();
  const h1 = document.getElementById('content').innerHTML;
  if (!h1.includes('data-act="range"')) return '範圍按鈕不見了(切不回「全部」)';
  if (!h1.includes('這段期間只有 1 筆')) return '1 個月內只有一筆,應該說明而不是畫出兩個月前的點';
  A.chartRange = 0; A.renderAll();
  const h2 = document.getElementById('content').innerHTML;
  if (h2.includes('這段期間只有')) return '選「全部」還說只有一筆';
  A.chartRange = 90;
  return '';
});

check('曝險目標卡:歷史不夠時不能叫你把整個部位賣掉;只有一檔正2 時不能寫「各半」', () => {
  A.state = A.emptyState();
  A.state.instruments.forEach(it => { it.price = 50; it.priceHistory = []; });
  A.state.trades = [{ id:'t', date:'2025-01-01', symbol:'00631L', action:'buy', shares:1000, price:40, fee:0, amount:0, source:'cash', note:'' }];
  const h1 = A.renderExposurePlanCard();
  if (/減碼/.test(h1) && !/不給加碼\/減碼金額/.test(h1)) return '歷史不夠(算出來是 WATCH)卻建議減碼:' + h1.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').slice(0, 120);
  if (!h1.includes('歷史價格還不夠')) return '沒有說明在等歷史資料';
  // 只留一檔正2、歷史夠長
  A.state.instruments = A.state.instruments.filter(it => it.id === '00631L');
  const it = A.state.instruments[0], hist = [];
  const d = new Date(2024, 0, 1);
  for (let i = 0; hist.length < 400; i++){ d.setDate(d.getDate() + 1); if (d.getDay() % 6 === 0) continue;
    hist.push({ d: d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0'), c: 30 + i * 0.05 }); }
  it.priceHistory = hist; it.splits = [];
  const h2 = A.renderExposurePlanCard();
  if (h2.includes('各半') || h2.includes('00675L')) return '只有一檔正2 還寫「各半」或 00675L:' + h2.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').slice(0, 160);
  return '';
});

check('標的改代號:舊代號「看過的狀態」要清掉;代號格式不對時說明要講代號,不是叫你去按更新', () => {
  A.state = A.emptyState();
  const it = A.state.instruments[0];
  it.trend.lastSeenStatus = 'HOLD'; it.trend.lastSeenDate = '2026-01-01';
  A.onField('in-id-' + it.key, { value: '0050' });
  if (it.trend.lastSeenStatus) return '改代號後還留著舊代號的狀態 ' + it.trend.lastSeenStatus;
  A.onField('in-id-' + it.key, { value: '台灣50' });
  A.currentTab = 'leverage'; A.levTab = 'signal'; A.renderAll();
  const h = document.getElementById('content').innerHTML;
  if (!h.includes('3~8 碼英數字')) return '代號不是證交所格式時沒有說明';
  return '';
});

check('新增標的打認得的代號(00675L,預設清單沒有的):自動帶入名稱、2 倍、正2 參數;填過的列不動', () => {
  A.state = A.emptyState();
  A.onClick({ dataset:{ act:'add-instrument' } });
  const it = A.state.instruments[A.state.instruments.length - 1];
  for (const v of ['0', '006', '00675', '00675L']) A.onField('in-id-' + it.key, { value: v });
  const d2 = A.defaultTrendParams(2);
  if (it.name !== '富邦臺灣加權正2' || it.leverage !== 2) return '沒帶入名稱/倍數:' + it.name + ' ' + it.leverage;
  if (it.trend.maFast !== d2.maFast || it.trend.exitBuffer !== d2.exitBuffer || it.trend.pyramidLevels !== d2.pyramidLevels) return '參數不是正2 預設:' + JSON.stringify(it.trend);
  A.onClick({ dataset:{ act:'add-instrument' } });
  const b = A.state.instruments[A.state.instruments.length - 1];
  A.onField('in-name-' + b.key, { value: '我自己的' });
  A.onField('in-id-' + b.key, { value: '0050' });
  if (b.name !== '我自己的') return '已經填了名稱還被蓋掉';
  return '';
});

check('匯入的資料 id 重複:刪一筆不能兩筆一起刪、資產跟負債 id 不能撞', () => {
  A.state = A.normalize({ transactions:[{ id:'dup', date:'2026-09-01', cat:'餐飲', desc:'午餐', amount:-100 }, { id:'dup', date:'2026-09-02', cat:'交通', desc:'捷運', amount:-30 }],
    assets:[{ id:'a', name:'現金', amount:1 }], liabilities:[{ id:'a', name:'房貸', amount:2 }] });
  if (A.state.assets[0].id === A.state.liabilities[0].id) return '資產跟負債還是同一個 id';
  A.onClick({ dataset:{ act:'del-tx', id: A.state.transactions[0].id } }); A.onClick({ dataset:{ act:'del-tx', id: A.state.transactions[0].id } });
  if (A.state.transactions.length !== 1) return '刪一筆後剩 ' + A.state.transactions.length + ' 筆(應該是 1)';
  return '';
});

check('買賣日期在未來要提示;第一筆投入未滿一年不年化(以前兩週漲 10% 那行直接消失)', () => {
  A.state = A.emptyState();
  A.state.instruments[0].price = 22;
  const back = n => { const d = new Date(); d.setDate(d.getDate() - n); return d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0'); };
  A.state.trades = [{ id:'t', date: back(14), symbol:'00631L', action:'buy', shares:1000, price:20, fee:0, amount:0, source:'cash', note:'' }];
  A.currentTab = 'leverage'; A.levTab = 'overview'; A.renderAll();
  const h1 = document.getElementById('content').innerHTML;
  if (!h1.includes('未滿一年,不年化')) return '兩週前才買,年化報酬那行沒有說明不年化';
  A.state.trades.push({ id:'f', date:'2062-01-01', symbol:'00631L', action:'buy', shares:10, price:20, fee:0, amount:0, source:'cash', note:'' });
  A.levTab = 'log'; A.renderAll();
  if (!document.getElementById('content').innerHTML.includes('日期在未來')) return '2062 年的買賣沒有提示';
  return '';
});

check('事後在清單上把還款改成超過尚欠、或把日期清空:要標出來「不會計入」', () => {
  A.state = A.emptyState();
  A.state.leverage.draws = [{ id:'d1', label:'第一筆', amount:100000, useDate:'2025-01-01', note:'', repayments:[
    { id:'r1', date:'2025-06-01', amount:30000 }, { id:'r2', date:'2025-07-01', amount:30000 }, { id:'r3', date:'2025-08-01', amount:30000 }] }];
  A.onField('rp-amt-d1-r2', { value:'300000' });   // 手滑多打一個 0
  A.onField('rp-date-d1-r3', { value:'' });
  A.currentTab = 'leverage'; A.levTab = 'log'; A.renderAll();
  const h = document.getElementById('content').innerHTML;
  if (!h.includes('超過當時尚欠 NT$ 230,000')) return '還款改成超過尚欠,清單上沒有標出多的 230,000';
  if (!h.includes('沒有日期,這筆不會計入')) return '日期清空的還款沒有標示';
  return '';
});

check('借款超過「市值 + 額度」:曝險比例顯示 —、負的金額寫 −NT$', () => {
  A.state = A.emptyState();
  A.state.instruments[0].price = 10; A.state.instruments[0].shares = 10000;
  A.state.leverage.creditLimit = 0;
  A.state.leverage.draws = [{ id:'d', label:'x', amount:500000, useDate:'2025-01-01', note:'', repayments:[] }];
  A.currentTab = 'leverage'; A.levTab = 'signal'; A.renderAll();
  const h = document.getElementById('content').innerHTML.replace(/<[^>]+>/g, ' ');
  if (/NT\$ -\d/.test(h)) return '負的金額寫成「NT$ -…」';
  // 曝險目標設定(2026-12-24 搬到訊號分頁)本來就列「加碼第 N 層」,只看它前面的曝險卡
  const card = document.getElementById('content').innerHTML.split('data-cf="st-exptarget"')[0].replace(/<[^>]+>/g, ' ');
  if (/加碼第|方案B/.test(card)) return '分母是負的還給加碼/減碼金額';
  A.levTab = 'overview'; A.renderAll();
  const h2 = document.getElementById('content').innerHTML.replace(/<[^>]+>/g, ' ');
  if (!/−NT\$ 400,000/.test(h2)) return '自己的錢沒有寫成 −NT$ 400,000';
  return '';
});

check('台灣時間 13:35 以前不把今天(還沒收盤)的價格併進均線用的歷史;手機在國外也照台灣時間', () => {
  const rows = [['115/09/24', '1', '1', '1', '1', '1', '10', '', ''], ['115/09/25', '1', '1', '1', '1', '1', '11', '', '']];
  const at = iso => Date.parse(iso);
  if (A.closedRows(rows, at('2026-09-25T02:00:00Z')).length !== 1) return '台灣 10:00 盤中還收了今天那一筆';
  if (A.closedRows(rows, at('2026-09-25T06:00:00Z')).length !== 2) return '台灣 14:00 收盤後把今天那一筆丟掉了';
  // 美國東岸 9/25 早上 9 點 = 台灣 9/25 晚上 9 點,已經收盤:不能擋
  if (A.closedRows(rows, at('2026-09-25T13:00:00Z')).length !== 2) return '人在國外(當地早上)時,把台灣已經收盤的價格擋掉了';
  return '';
});

check('訊號用的收盤價太舊時,總覽跟訊號分頁要警告「沒有 🔔 不代表沒有訊號」', () => {
  const back = n => { const d = new Date(); d.setDate(d.getDate() - n); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  const mk = last => { const h = []; for (let i = 400; i >= last; i--) h.push({ d: back(i), c: 50 }); return h; };
  A.state = A.emptyState();
  A.state.instruments.forEach(it => { it.priceHistory = mk(10); it.splits = []; it.shares = 1000; it.price = 50; });
  A.currentTab = 'overview'; A.renderAll();
  if (!/收盤價停在/.test(document.getElementById('content').innerHTML)) return '收盤價停在 10 天前,總覽頁沒有警告';
  A.currentTab = 'leverage'; A.levTab = 'signal'; A.renderAll();
  if (!/收盤價停在/.test(document.getElementById('content').innerHTML)) return '收盤價停在 10 天前,訊號分頁沒有警告';
  A.state.instruments.forEach(it => { it.priceHistory = mk(1); });
  A.renderAll();
  if (/收盤價停在/.test(document.getElementById('content').innerHTML)) return '收盤價是昨天的還在警告';
  return '';
});

check('分割前記的買賣紀錄:要提醒,「幫我換算」後持股正確,重按也不會再乘一次;選不用換算就不動', () => {
  const mk = () => {
    A.state = A.emptyState();
    const it = A.state.instruments[0];
    it.price = 20; it.splits = [{ d:'2026-03-10', ratio: 1 / 22 }];
    A.state.trades = [{ id:'t1', date:'2025-06-01', symbol:'00631L', action:'buy', shares:1000, price:440, fee:0, amount:0, source:'cash', note:'' },
                      { id:'t2', date:'2026-04-01', symbol:'00631L', action:'buy', shares:2000, price:18, fee:0, amount:0, source:'cash', note:'' }];
    return it;
  };
  let it = mk();
  A.currentTab = 'overview'; A.renderAll();
  if (!/分割過/.test(document.getElementById('content').innerHTML)) return '分割前有買賣紀錄,總覽頁沒有提醒';
  if (!/分割過/.test(A.renderExposurePlanCard()) && !/分割/.test(A.renderExposurePlanCard())) return '分割還沒處理,曝險目標卡照樣給金額';
  A.onClick({ dataset:{ act:'split-convert', id: it.key + '|2026-03-10' } });
  if (A.heldShares('00631L') !== 24000) return '換算後持股應該是 22000 + 2000 = 24000,得到 ' + A.heldShares('00631L');
  const cost = A.state.trades[0].shares * A.state.trades[0].price;
  if (Math.abs(cost - 440000) > 1) return '換算後成本金額變了:' + cost;
  it.splitsAcked = [];   // 模擬舊版分頁把「處理過」丟掉寫回來,提醒又跳
  A.onClick({ dataset:{ act:'split-convert', id: it.key + '|2026-03-10' } });
  if (A.heldShares('00631L') !== 24000) return '重按「幫我換算」把同一批紀錄又乘了一次:' + A.heldShares('00631L');
  it = mk();
  A.onClick({ dataset:{ act:'split-keep', id: it.key + '|2026-03-10' } });
  if (A.state.trades[0].shares !== 1000) return '選「不用換算」卻動了資料';
  A.renderAll();
  if (/分割過/.test(document.getElementById('content').innerHTML)) return '選了不用換算,提醒還在';
  // 從價格反推的比例有誤差(0.04348 → 1/22.999):提醒寫 ×23,換算也要剛好 ×23(以前乘 22.999,1000 股變 22999 股)
  it = mk(); it.splits = [{ d:'2026-03-10', ratio: 0.04348 }];
  A.renderAll();
  if (!/1 拆 23/.test(document.getElementById('content').innerHTML)) return '比例 0.04348 的提醒應該寫「1 拆 23」';
  A.onClick({ dataset:{ act:'split-convert', id: it.key + '|2026-03-10' } });
  if (A.state.trades[0].shares !== 23000) return '比例 0.04348 換算後應該剛好 23000 股(提醒寫 ×23),得到 ' + A.state.trades[0].shares;
  // 反分割(2 合 1):提醒要寫「2 合 1」、股數減半
  it = mk(); it.splits = [{ d:'2026-03-10', ratio: 2 }];
  A.renderAll();
  const html = document.getElementById('content').innerHTML;
  if (!/2 合 1/.test(html) || /1 拆 0/.test(html)) return '反分割的提醒應該寫「2 合 1」';
  A.onClick({ dataset:{ act:'split-convert', id: it.key + '|2026-03-10' } });
  if (A.state.trades[0].shares !== 500 || Math.abs(A.state.trades[0].price - 880) > 0.01) return `反分割換算後應該 500 股 @ 880,得到 ${A.state.trades[0].shares} @ ${A.state.trades[0].price}`;
  return '';
});

(async () => {
  // 證交所回應:最後一列(今天)收盤價是「--」;途中雲端同步把 state 換掉
  const realST = global.setTimeout;
  global.setTimeout = (f) => realST(f, 0);
  const waitIdle = async () => { for (let i = 0; i < 2000 && A.quoteBusy; i++) await new Promise(r => realST(r, 1)); };
  const roc = (d) => '115/09/' + String(d).padStart(2, '0');
  let lastDash = false, swap = false;
  global.fetch = async () => {
    const rows = [1, 2, 3].map(d => [roc(d), '1', '1', '1', '1', '1', (100 + d).toFixed(2), '+1', '1']);
    if (lastDash) rows[2][6] = '--';
    if (swap) A.state = A.normalize(JSON.parse(JSON.stringify(A.state)));
    return { ok: true, json: async () => ({ stat: 'OK', data: rows }) };
  };
  await waitIdle();
  const run = async (dash, sw) => {
    localStorage.removeItem('financeTwseCooldownUntil');
    lastDash = dash; swap = sw;
    A.state = A.emptyState();
    A.state.instruments.forEach(it => { it.auto = true; it.price = 50; });
    await A.fetchQuotes(false); await waitIdle();
    lastDash = swap = false;
    return A.state.instruments.filter(it => it.auto).map(it => it.price);
  };
  try{
    const p1 = await run(true, false);
    if (p1.some(p => p !== 102)) bugs.push('證交所最後一列收盤價是「--」 → 股價變成 ' + p1 + '(應該用前一天的 102)');
    const p2 = await run(false, true);
    if (p2.some(p => p !== 103)) bugs.push('抓報價途中 state 被雲端同步換掉 → 新的 state 股價是 ' + p2 + '(應該是 103)');
    // 歷史永遠不夠(剛上市)時,自動更新報價一天只順便回補一次,不能每次都再補 14 個月
    let reqs = 0;
    global.fetch = async () => { reqs++; return { ok: true, json: async () => ({ stat: 'OK', data: [[roc(1), '1', '1', '1', '1', '1', '100.00', '+1', '1']] }) }; };
    A.state = A.emptyState();
    A.state.instruments.forEach(it => { it.auto = true; });
    localStorage.removeItem('financeAutoBackfillDay');
    await A.fetchQuotes(false); await waitIdle();
    const first = reqs; reqs = 0;
    await A.fetchQuotes(false); await waitIdle();
    if (!(first > 10)) bugs.push('歷史不夠時第一次更新報價應該順便回補(只發了 ' + first + ' 個請求)');
    if (reqs > 6) bugs.push('同一天第二次自動更新報價又回補了一次(' + reqs + ' 個請求)');
    reqs = 0;
    await A.fetchQuotes(true); await waitIdle();
    if (!(reqs > 10)) bugs.push('手動按更新報價應該照樣回補(只發了 ' + reqs + ' 個請求)');
    // 一個多月沒開 app:更新報價只抓這個月,中間那個月缺掉 → 均線會錯。要自動補齊;補齊前不能給訊號/提醒
    global.fetch = async (url) => {
      const m = /date=(\d{4})(\d{2})/.exec(url); const y = +m[1], mo = +m[2];
      const rows = [];
      for (let d = 1; d <= 28; d++){ const dow = new Date(y, mo - 1, d).getDay(); if (dow === 0 || dow === 6) continue;
        rows.push([`${y - 1911}/${String(mo).padStart(2, '0')}/${String(d).padStart(2, '0')}`, '1', '1', '1', '1', '1', '50.00', '+1', '1']); }
      return { ok: true, json: async () => ({ stat: 'OK', data: rows }) };
    };
    A.state = A.emptyState();
    const now = new Date(), cut = new Date(now.getFullYear(), now.getMonth() - 1, 0);   // 兩個月前的月底
    const h = []; for (let d = new Date(cut.getFullYear() - 2, 0, 2); d <= cut; d.setDate(d.getDate() + 1)){ if (d.getDay() % 6 === 0) continue;
      h.push({ d: d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'), c: 50 }); }
    A.state.instruments.forEach(it => { it.priceHistory = h.slice(); it.splits = []; it.auto = true; it.trend.lastSeenStatus = 'WAIT_RECOVER'; });
    // 先手動接上這個月(模擬舊版只抓這個月的結果),確認缺口期間不給訊號也不提醒
    const cur = await (await global.fetch('x&date=' + now.getFullYear() + String(now.getMonth() + 1).padStart(2, '0') + '01')).json();
    A.state.instruments.forEach(it => { cur.data.forEach(r => { const [yy, mm, dd] = r[0].split('/'); it.priceHistory.push({ d: `${+yy + 1911}-${mm}-${dd}`, c: 50 }); }); });
    if (!/資料缺一段/.test(A.renderTrendTab())) bugs.push('價格歷史缺了一個月,訊號分頁沒有警告');
    if (A.trendChanges().length) bugs.push('價格歷史有缺口時還在跳訊號提醒');
    localStorage.removeItem('financeTwseCooldownUntil'); localStorage.setItem('financeAutoBackfillDay', A.todayISO());   // 今天已經自動回補過一次
    await A.fetchQuotes(false); await waitIdle();
    const gapLeft = A.state.instruments.filter(it => { for (let i = 1; i < it.priceHistory.length; i++) if ((new Date(it.priceHistory[i].d) - new Date(it.priceHistory[i - 1].d)) / 864e5 > 16) return true; return false; });
    if (gapLeft.length) bugs.push('一個多月沒開 app 後更新報價,中間那個月沒有補回來(' + gapLeft.map(it => it.id).join('、') + ')');
  }catch(e){ bugs.push('抓報價測試例外:' + e.message); }
  global.setTimeout = realST;

  // 改標的代號:多打空白、刪一個字再打回去,代號最後沒變,價格歷史跟「上次看過的狀態」不能被清掉;真的改成別的代號才清
  {
    A.state = A.sampleData();
    const it = A.state.instruments[0], key = it.key, id0 = it.id, n0 = it.priceHistory.length;
    it.trend.lastSeenStatus = 'HOLD'; it.trend.lastSeenLayers = 0;
    const nTrades = A.state.trades.filter(t => t.symbol === id0).length;
    A.onField('in-id-' + key, { value: id0 + ' ' });
    if (it.priceHistory.length !== n0 || it.trend.lastSeenStatus !== 'HOLD') bugs.push('代號後面多打一個空白(代號沒變),價格歷史/提醒基準被清掉了');
    A.onField('in-id-' + key, { value: id0.slice(0, -1) });
    A.onField('in-id-' + key, { value: id0 });
    const cur = A.state.instruments.find(x => x.key === key);
    if (cur.id !== id0 || cur.priceHistory.length !== n0 || cur.trend.lastSeenStatus !== 'HOLD' || cur.trend.lastSeenLayers !== 0)
      bugs.push(`代號刪一個字再打回去,價格歷史/提醒基準沒有還原(歷史 ${cur.priceHistory.length}/${n0}、基準 ${cur.trend.lastSeenStatus})`);
    if (A.state.trades.filter(t => t.symbol === id0).length !== nTrades) bugs.push('代號改來改去之後,買賣紀錄的代號沒有跟回來');
    A.onField('in-id-' + key, { value: 'ZZ99' });
    if (cur.priceHistory.length !== 0 || cur.trend.lastSeenStatus !== '') bugs.push('真的改成別的代號,舊代號的歷史應該清掉');
  }

  // 設定欄位清空的那一下(準備打新數字):訊號參數跟槓桿倍數要保留原值,不能變成 1 日均線/0 倍
  {
    A.state = A.sampleData();
    const it = A.state.instruments[0], key = it.key, before = JSON.stringify(it.trend), lev = it.leverage;
    ['maFast', 'maSlow', 'pyramidLevels'].forEach(w => A.onField('sig-' + w + '-' + key, { value: '' }));
    A.onField('in-lev-' + key, { value: '' });
    if (JSON.stringify(it.trend) !== before) bugs.push('訊號參數欄位清空時被存成 1:' + JSON.stringify(it.trend));
    if (it.leverage !== lev) bugs.push(`槓桿倍數欄位清空時被存成 ${it.leverage}`);
    A.onField('sig-maFast-' + key, { value: '100' });
    if (it.trend.maFast !== 100) bugs.push('清空之後打新數字沒有生效');
  }

  // 日期選擇器按「清除」(送空字串):買賣紀錄、記帳的日期要保留原本的,不能變成今天
  {
    A.state = A.sampleData();
    const tr = A.state.trades.find(t => t.date !== A.todayISO()), tx = A.state.transactions.find(t => t.date !== A.todayISO());
    const d1 = tr.date, d2 = tx.date;
    A.onField('pt-date-' + tr.id, { value: '' });
    A.onField('tdate-' + tx.id, { value: '' });
    if (tr.date !== d1) bugs.push(`買賣紀錄的日期清除後變成 ${tr.date}(原本 ${d1})`);
    if (tx.date !== d2) bugs.push(`記帳的日期清除後變成 ${tx.date}(原本 ${d2})`);
  }

  // 要確認的刪除:按一次不刪、連按兩次要刪掉(以前 del-draw 清掉自己的待確認,有還款的動用紀錄永遠刪不掉);
  // 資產/負債/每月紀錄/標的也要確認(以前按一下 ✕ 就刪)
  {
    A.state = A.sampleData();
    const click = (act, id) => A.onClick({ dataset: { act, id } });
    const draw = A.state.leverage.draws.find(d => (d.repayments || []).length) || (() => { const d = A.state.leverage.draws[0]; d.repayments = [{ id:'r1', date: d.useDate, amount: 1 }]; return d; })();
    const cases = [
      ['del-draw', draw.id, () => A.state.leverage.draws.some(d => d.id === draw.id)],
      ['del-asset', A.state.assets[0].id, id => A.state.assets.some(a => a.id === id)],
      ['del-liab', A.state.liabilities[0].id, id => A.state.liabilities.some(l => l.id === id)],
      ['del-hist', A.state.netWorthHistory[0].id, id => A.state.netWorthHistory.some(h => h.id === id)],
    ];
    const noTrades = A.state.instruments.find(it => !A.state.trades.some(t => t.symbol === it.id));
    if (noTrades) cases.push(['del-instrument', noTrades.key, k => A.state.instruments.some(it => it.key === k)]);
    for (const [act, id, exists] of cases){
      click(act, id);
      if (!exists(id)) { bugs.push(`${act} 按一下就刪掉了,沒有再確認`); continue; }
      click('month', '');          // 中間按了別的:要重新確認
      click(act, id);
      if (!exists(id)) { bugs.push(`${act} 中間按了別的,回來按一下就刪了`); continue; }
      click(act, id);
      if (exists(id)) bugs.push(`${act} 連按兩次還是刪不掉`);
    }
    // 剛新增、還沒填的空白資產列:按一下直接刪
    click('add-asset'); const blank = A.state.assets[A.state.assets.length - 1].id;
    click('del-asset', blank);
    if (A.state.assets.some(a => a.id === blank)) bugs.push('空白的資產列按一下應該就刪掉');
  }

  // 用「房貸借款」買進但沒有房貸動用紀錄:曝險卡片不能照「借款 0」給加碼金額,要提醒去記動用;記完一筆要提示
  {
    A.state = A.sampleData();
    A.state.trades.forEach(t => { if (t.action === 'buy') t.source = 'loan'; });
    A.state.leverage.draws = [];
    const card = A.renderExposurePlanCard().replace(/<[^>]+>/g, ' ');
    if (!/還沒有任何房貸動用/.test(card) || /方案A|方案B/.test(card)) bugs.push('有房貸買進但沒有動用紀錄,曝險卡片還照借款 0 給金額');
    A.state = A.sampleData();
    const sym = A.state.instruments[0].id;
    A.onClick({ dataset: { act: 'draft-action', v: 'buy' } });
    Object.assign(A.tradeDraft, { symbol: sym, action: 'buy', source: 'loan', shares: '1000', price: '20', fee: '' });
    A.onClick({ dataset: { act: 'add-trade' } });
    if (!/新增一筆房貸動用/.test(A.renderTrades())) bugs.push('記了一筆房貸買進,沒有提醒要去記動用');
  }

  // 加碼層數打錯成超大數字:設定頁不能當掉,層數夾在上限內
  {
    A.state = A.sampleData();
    const it = A.state.instruments[0];
    A.onField('sig-pyramidLevels-' + it.key, { value: '99999999999999' });
    try{ A.currentTab = 'leverage'; ['setup', 'signal', 'overview'].forEach(t => { A.levTab = t; A.renderAll(); }); }catch(e){ bugs.push('加碼層數填超大數字,設定頁當掉:' + e.message); }
    if (!(it.trend.pyramidLevels <= 10)) bugs.push('加碼層數沒有夾在上限內:' + it.trend.pyramidLevels);
    const n = A.normalize({ leverage: { exposureTargets: { byLayer: new Array(5000).fill(100), hold: 130 } } });
    if (n.leverage.exposureTargets.byLayer.length > 10) bugs.push('匯入的曝險目標層數沒有夾在上限內');
  }

  // 房貸利率會跟升降息變:改「目前年利率」不能讓過去已經發生的利息跟著重算(使用者回報)
  {
    A.state = A.emptyState();
    const L = A.state.leverage, today = A.todayISO();
    L.annualRate = 2.4;
    L.draws = [{ id:'d1', label:'x', amount: 1000000, useDate:'2026-01-01', note:'', repayments:[] }];
    const before = A.accruedInterest();
    A.onField('lev-annualRate', { value: '3' });
    A.onField('lev-annualRate', { value: '3.0' });
    A.onField('lev-annualRate', { value: '3.05' });      // 一個字一個字打
    if (Math.abs(A.accruedInterest() - before) > 0.01) bugs.push(`改利率之後今天以前的利息變了:${before.toFixed(0)} → ${A.accruedInterest().toFixed(0)}`);
    if ((L.rateHistory || []).length !== 1 || L.rateHistory[0].until !== today || L.rateHistory[0].rate !== 2.4 || L.annualRate !== 3.05)
      bugs.push('改利率應該記一段「到今天為止 2.4%」、目前 3.05%:' + JSON.stringify(L.rateHistory) + ' / ' + L.annualRate);
    // 今天以後照新利率
    const fut = '2027-01-01', days = (new Date(fut) - new Date(today)) / 864e5;
    const later = A.accrue(L.draws[0], L, fut);
    const expect = before + 1000000 * 0.0305 * days / 365;
    if (Math.abs(later - expect) > 1) bugs.push(`今天以後應該照新利率算:${later.toFixed(0)} vs ${expect.toFixed(0)}`);
    // 生效日往前改到 2026-06-01:1/1~6/1 照 2.4%,6/1 起照 3.05%
    if ((L.rateHistory || []).length) A.onField('rate-until-' + L.rateHistory[0].id, { value: '2026-06-01' });
    const d1 = (new Date('2026-06-01') - new Date('2026-01-01')) / 864e5, d2 = (new Date(today) - new Date('2026-06-01')) / 864e5;
    const manual = 1000000 * (0.024 * d1 + 0.0305 * d2) / 365;
    if (Math.abs(A.accruedInterest() - manual) > 1) bugs.push(`生效日改成 6/1 之後分段利息不對:${A.accruedInterest().toFixed(0)} vs 手算 ${manual.toFixed(0)}`);
    if (A.rateAt(L, '2026-05-31') !== 2.4 || A.rateAt(L, '2026-06-01') !== 3.05) bugs.push('rateAt 分段不對');
    // XIRR 用的利息現金流要跟帳上的利息一樣
    // 沒有持股,負的現金流 = 每月利息 + 最後「今天結清」還掉的借款餘額
    const interestFlows = A.cashFlows(false).filter(f => f.amount < 0).reduce((x, f) => x - f.amount, 0) - A.outstanding(L.draws[0]);
    if (Math.abs(interestFlows - A.accruedInterest()) > 0.5) bugs.push(`XIRR 的利息 ${interestFlows.toFixed(0)} 跟帳上 ${A.accruedInterest().toFixed(0)} 對不起來`);
    // 讀進來再讀一次不變
    const n1 = A.normalize(JSON.parse(JSON.stringify(A.state))), n2 = A.normalize(JSON.parse(JSON.stringify(n1)));
    if (JSON.stringify(n1.leverage.rateHistory) !== JSON.stringify(n2.leverage.rateHistory) || (n1.leverage.rateHistory || []).length !== 1) bugs.push('過去利率讀進來不穩定');
    // 還沒有借款在跑(剛設定):直接改,不記過去
    A.state = A.emptyState();
    A.onField('lev-annualRate', { value: '2.1' });
    if ((A.state.leverage.rateHistory || []).length || A.state.leverage.annualRate !== 2.1) bugs.push('還沒借款時改利率不該記過去的一段');
  }

  // 股數、股價各自都在上限內,乘起來的市值超過快照欄位的上限:快照當下寫的值要跟重新打開(normalize)後一樣
  {
    A.state = A.emptyState();
    A.state.assets = [{ id:'a1', name:'x', amount: 1 }];
    A.state.instruments[0].shares = 1e12; A.state.instruments[0].price = 1e6; A.state.instruments[0].auto = false;
    A.maybeSnapshot(); A.maybeDailySnapshot();
    const h = A.state.netWorthHistory[A.state.netWorthHistory.length - 1], dd = A.state.dailyHistory[A.state.dailyHistory.length - 1];
    const back = A.normalize(JSON.parse(JSON.stringify(A.state)));
    const h2 = back.netWorthHistory[back.netWorthHistory.length - 1], d2 = back.dailyHistory[back.dailyHistory.length - 1];
    if (!h || h.pv !== h2.pv) bugs.push(`每月快照的市值超過上限:當下 ${h && h.pv},重新打開變 ${h2 && h2.pv}`);
    if (!dd || dd.pv !== d2.pv) bugs.push(`每日快照的市值超過上限:當下 ${dd && dd.pv},重新打開變 ${d2 && d2.pv}`);
  }

console.log(bugs.length ? '發現 ' + bugs.length + ' 個問題:\n' + bugs.map((b,i) => '  ' + (i+1) + '. ' + b).join('\n') : '沒有發現問題');
if (bugs.length) process.exitCode = 1;
})();
