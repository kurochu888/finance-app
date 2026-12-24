/* 房貸買進順便建動用記錄(T+2 交割日)、隱藏金額、年度總結。 */
const RealDate = Date;
let simNow = new RealDate('2026-10-08T09:00:00').getTime();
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
global.fetch = async () => { throw new Error('offline'); };
global.localStorage = { _d:{ financeTwseCooldownUntil: String(simNow + 3600000 * 24 * 365) }, get length(){return Object.keys(this._d).length;},
  key(i){const k=Object.keys(this._d);return i<k.length?k[i]:null;},
  getItem(k){return this._d[k]??null;}, setItem(k,v){this._d[k]=String(v);}, removeItem(k){delete this._d[k];} };
const fs = require('fs');
const src = fs.readFileSync(__dirname + '/../docs/index.html', 'utf8');
const appJs = [...src.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]).sort((a, b) => b.length - a.length)[0];

eval(appJs + `;globalThis.A = { get state(){return state}, set state(v){state=v}, emptyState, normalize, sampleData, onClick, bigText, renderAssets,
  settleDate, renderTrades, get tradeDraft(){return tradeDraft}, set tradeDraft(v){tradeDraft=v}, get tradeNote(){return tradeNote},
  computeLeverage, loanMismatch, togglePrivacy, fmt, renderOverview, renderLedger, get privacy(){return privacy},
  set viewMonth(v){viewMonth=v}, unusedLoanCash, keepFieldsOldVersionsDrop, computePosition, plannedDrawAmount, nextLevInterest, renderLeverage, set levTab(v){levTab=v}, yearSummary, renderYearCard, set summaryYear(v){summaryYear=v}, computeRisk, pendingLoanFunding, captureOwnBase, maybeSnapshot, maybeDailySnapshot, stateCSV, onField, bankRecon, todoItems, healthCheck, diagLoad, maybePostInterest, set currentTab(v){currentTab=v}, set signalParams(v){signalParams=v}, signalParamDiff, signalParamsText, defaultTrendParams };`);

const bugs = [];
const must = (cond, msg) => { if (!cond) bugs.push(msg); };

console.log('交割日 T+2(跳過週末)');
must(A.settleDate('2026-10-07') === '2026-10-09', '週三 → 週五,得到 ' + A.settleDate('2026-10-07'));
must(A.settleDate('2026-10-08') === '2026-10-12', '週四 → 下週一,得到 ' + A.settleDate('2026-10-08'));
must(A.settleDate('2026-10-09') === '2026-10-13', '週五 → 下週二,得到 ' + A.settleDate('2026-10-09'));

console.log('房貸買進順便新增動用');
A.state = A.normalize(A.emptyState());
A.tradeDraft = { date:'2026-10-07', symbol:'00631L', action:'buy', source:'loan', shares:'10000', price:'40', amount:'', fee:'570', note:'', loanAmt:'', autoDraw:true };
A.onClick({ dataset:{ act:'add-trade' } });
let dr = A.state.leverage.draws;
must(dr.length === 1 && dr[0].amount === 400570 && dr[0].useDate === '2026-10-09', '要新增一筆 400,570、10/09 的動用:' + JSON.stringify(dr));
must(/已同時新增/.test(A.tradeNote), '提示要說已經新增了:' + A.tradeNote);
must(!A.loanMismatch(), '自動新增之後兩邊金額要對得起來');
must(A.tradeDraft.autoDraw === true, '新增後草稿保留這個選項');
must(A.computeLeverage().usedAmount === 0, '今天 10/08,10/09 交割日還沒到,不算借款');

console.log('兩者都有:只記房貸那部分');
A.tradeDraft = { date:'2026-10-07', symbol:'00631L', action:'buy', source:'mix', shares:'10000', price:'25', amount:'', fee:'356', note:'', loanAmt:'150000', autoDraw:true };
A.onClick({ dataset:{ act:'add-trade' } });
dr = A.state.leverage.draws;
const loanTrade = A.state.trades.filter(t => t.source === 'loan').pop();
must(dr.length === 2 && dr[1].amount === Math.round(loanTrade.shares * loanTrade.price + loanTrade.fee) && dr[1].amount <= 150000, '動用金額 = 房貸那筆:' + JSON.stringify(dr[1]));
must(!A.loanMismatch(), '拆單之後兩邊也對得起來');

console.log('之前借了沒用完的先扣掉');
{
  const keep = A.state;
  A.state = A.normalize(A.emptyState());
  A.state.leverage.draws.push({ id:'w1', label:'整數動用', amount:350000, useDate:'2026-09-03', note:'', repayments:[] });
  A.state.trades.push({ id:'b1', date:'2026-09-01', symbol:'00631L', action:'buy', source:'loan', shares:10000, price:34.8, fee:496, amount:0, note:'' });
  must(A.unusedLoanCash() === 1504, '35 萬買了 348,496,剩 1,504:' + A.unusedLoanCash());
  must(A.renderTrades().includes('先扣之前沒用完的 1,504') || A.tradeDraft.source !== 'loan', '草稿按鈕要說會先扣');
  A.tradeDraft = { date:'2026-10-07', symbol:'00631L', action:'buy', source:'loan', shares:'2500', price:'40', amount:'', fee:'142', note:'', loanAmt:'', autoDraw:true };
  must(A.renderTrades().includes('先扣之前沒用完的 1,504'), '草稿按鈕要說會先扣');
  A.onClick({ dataset:{ act:'add-trade' } });
  let ds = A.state.leverage.draws;
  must(ds.length === 2 && ds[1].amount === 100142 - 1504, '買 100,142 只新增 98,638:' + JSON.stringify(ds[1]));
  must(/先用掉之前借了沒用完的 NT\$ 1,504/.test(A.tradeNote), '提示要說用掉了多少:' + A.tradeNote);
  must(A.unusedLoanCash() === 0, '用完了');
  // 再借一筆整數,買得比較少:剩下的夠下一筆就不新增
  ds.push({ id:'w2', label:'整數動用', amount:50000, useDate:'2026-10-09', note:'', repayments:[] });
  A.tradeDraft = { date:'2026-10-07', symbol:'00631L', action:'buy', source:'loan', shares:'1000', price:'40', amount:'', fee:'57', note:'', loanAmt:'', autoDraw:true };
  A.onClick({ dataset:{ act:'add-trade' } });
  must(ds.length === 3 && /不用新增動用/.test(A.tradeNote) && /9,943/.test(A.tradeNote), '剩的 50,000 夠買 40,057,不新增、還剩 9,943:' + A.tradeNote);
  must(!A.loanMismatch(), '兩邊還是對得起來');
  // 全部還清了:手上不會有借來的錢(只還一部分的話分不出來是不是用剩下的錢還的,照帳面算)
  ds.forEach((d, i) => d.repayments.push({ id:'rr' + i, date:'2026-10-10', amount:d.amount }));
  must(A.unusedLoanCash() === 0, '都還清了就不能再拿來扣:' + A.unusedLoanCash());
  A.state = keep;
}

console.log('動用金額湊整到萬元(自己先轉整數到交割戶)');
{
  const keep = A.state;
  A.state = A.normalize(A.emptyState());
  must(A.state.leverage.drawRound === 0, '預設不湊整');
  A.onClick({ dataset:{ act:'draw-round', v:'10000' } });
  must(A.state.leverage.drawRound === 10000, '選萬元');
  A.tradeDraft = { date:'2026-10-07', symbol:'00631L', action:'buy', source:'loan', shares:'2500', price:'40', amount:'', fee:'142', note:'', loanAmt:'', autoDraw:true };
  must(A.renderTrades().includes('湊整到萬元'), '草稿按鈕要說會湊整');
  A.onClick({ dataset:{ act:'add-trade' } });
  const ds = A.state.leverage.draws;
  must(ds.length === 1 && ds[0].amount === 110000, '買 100,142 → 動用 110,000:' + JSON.stringify(ds));
  must(/多的 NT\$ 9,858 下次房貸買進先扣/.test(A.tradeNote), '提示要說多借了多少:' + A.tradeNote);
  A.tradeDraft = { date:'2026-10-07', symbol:'00631L', action:'buy', source:'loan', shares:'100', price:'40', amount:'', fee:'20', note:'', loanAmt:'', autoDraw:true };
  A.onClick({ dataset:{ act:'add-trade' } });
  must(ds.length === 1 && /不用新增動用/.test(A.tradeNote), '多借的夠買 4,020,不新增:' + A.tradeNote);
  A.tradeDraft = { date:'2026-10-07', symbol:'00631L', action:'buy', source:'loan', shares:'1000', price:'40', amount:'', fee:'57', note:'', loanAmt:'', autoDraw:true };
  A.onClick({ dataset:{ act:'add-trade' } });
  must(ds.length === 2 && ds[1].amount === 40000, '剩 5,838,買 40,057 差 34,219 → 湊整 40,000:' + JSON.stringify(ds[1]));
  must(!A.loanMismatch(), '湊整的差額在容許範圍內');
  A.onClick({ dataset:{ act:'draw-round', v:'1000' } });
  must(A.state.leverage.drawRound === 1000, '選千元');
  must(A.normalize({ ...A.state, leverage: { ...A.state.leverage, drawRound: 777 } }).leverage.drawRound === 0, '亂填的值當不湊整');
  must(A.normalize(JSON.parse(JSON.stringify(A.state))).leverage.drawRound === 1000, '存檔往返要保留');
  // 舊版分頁寫回來沒有 drawRound:要保留本機的
  const raw = JSON.parse(JSON.stringify(A.state)); delete raw.leverage.drawRound;
  const next = A.normalize(raw);
  A.keepFieldsOldVersionsDrop(A.state, raw, next);
  must(next.leverage.drawRound === 1000, '舊版分頁寫回來要保留湊整設定:' + next.leverage.drawRound);
  A.state = keep;
}

console.log('關掉就不新增(已經先記過動用的人)、自有資金不新增');
A.onClick({ dataset:{ act:'draft-autodraw' } });
must(A.tradeDraft.autoDraw === false, '按一下關掉');
must(A.renderTrades().includes('不自動新增房貸動用'), '關掉的狀態要看得出來');
Object.assign(A.tradeDraft, { source:'loan', shares:'1000', price:'40' });
A.onClick({ dataset:{ act:'add-trade' } });
must(A.state.leverage.draws.length === 2 && /記得/.test(A.tradeNote), '關掉時只提醒、不新增');
Object.assign(A.tradeDraft, { source:'cash', shares:'1000', price:'40', autoDraw:true });
A.onClick({ dataset:{ act:'add-trade' } });
must(A.state.leverage.draws.length === 2, '自有資金不新增動用');
must(!A.renderTrades().includes('同時新增房貸動用'), '選自有資金時不顯示這個選項');

console.log('預定動用:剩餘可動用先扣掉,並列出網路銀行現在看到的(使用者 2026-10-08 的真實數字)');
{
  const keep = A.state;
  A.state = A.normalize(A.emptyState());
  Object.assign(A.state.leverage, { annualRate: 2.58, payDay: 17, creditLimit: 8000000, rateHistory: [] });
  A.state.leverage.draws = [['2026-10-05', 200000], ['2026-10-06', 420000], ['2026-10-08', 1200000], ['2026-10-12', 410000], ['2026-10-12', 360000]]
    .map(([d, a], i) => ({ id: 'u' + i, label: '動用', amount: a, useDate: d, note: '', repayments: [] }));
  must(A.plannedDrawAmount() === 770000, '預定 770,000:' + A.plannedDrawAmount());
  const ni = A.nextLevInterest();
  must(ni.amount === 1532 && ni.bank === 1260 && ni.label.includes('10/17'), '10/17 利息 app 1,532、網路銀行 1,260:' + JSON.stringify(ni));
  A.levTab = 'settings';
  const t = A.renderLeverage().replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  must(/剩餘可動用\(已扣預定動用\) NT\$ 5,410,000/.test(t), '剩餘可動用 = 800 萬 − 182 萬 − 77 萬:' + (t.match(/剩餘可動用[^網]*/) || [''])[0]);
  must(/網路銀行現在顯示\(預定的 770,000 還沒轉出\) NT\$ 6,180,000/.test(t), '要列網路銀行現在的 6,180,000');
  must(/網路銀行現在顯示\(不含還沒轉出的預定動用\) NT\$ 1,260/.test(t), '要列網路銀行現在的利息 1,260');
  // 借了沒用完的要看得到(2026-10-12 使用者要的):動用 259 萬、房貸買進 2,538,988 → 51,012;沒有房貸買進紀錄就不列
  must(!/借了還沒用完/.test(t), '沒有房貸買進紀錄時不列「借了還沒用完」');
  A.state.trades.push({ id:'ub', date:'2026-10-08', symbol:'00631L', action:'buy', source:'loan', shares:1, price:2538988, amount:0, fee:0, note:'' });
  const t2 = A.renderLeverage().replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  must(/借了還沒用完[^N]*NT\$ 51,012/.test(t2), '設定頁要列借了還沒用完 51,012:' + (t2.match(/借了還沒用完[^網]*/) || [''])[0]);
  A.levTab = 'overview';
  A.state = keep;
}

console.log('設定頁「持股與報價」:賣光的標的收成一行(2026-11 使用者回報:賣掉之後沒有縮起來)');
{
  const keep = A.state;
  A.state = A.normalize(A.emptyState());
  const it = A.state.instruments[0];
  A.state.trades = [
    { id:'s1', date:'2026-10-01', symbol:it.id, action:'buy', source:'cash', shares:1000, price:20, amount:0, fee:0, note:'' },
    { id:'s2', date:'2026-10-02', symbol:it.id, action:'sell', source:'cash', shares:1000, price:21, amount:0, fee:0, note:'' }];
  A.levTab = 'settings';
  const html = A.renderLeverage();
  must(!html.includes('data-k="in-price-' + it.key + '"'), '賣光的標的要收起來');
  must(html.includes('已賣光'), '收起來那行要寫「已賣光」');
  A.state.trades.pop();
  must(A.renderLeverage().includes('data-k="in-price-' + it.key + '"'), '還有持股的照樣攤開');
  A.levTab = 'overview';
  A.state = keep;
}

console.log('動用用途「其他用途」:借了沒進股市(2026-11 使用者:理財型借 300 萬拿去別的用途)');
{
  const keep = A.state;
  const mk = purpose => {
    const s = A.normalize(A.emptyState());
    Object.assign(s.leverage, { creditLimit: 8000000, annualRate: 2.58, rateHistory: [] });
    s.leverage.draws = [
      { id:'iv', label:'買股', amount:3239000, useDate:'2026-09-01', note:'', repayments:[] },
      { id:'ot', label:'別的用途', amount:3000000, useDate:'2026-09-15', note:'', repayments:[], purpose },
    ];
    s.trades = [{ id:'lb', date:'2026-09-01', symbol:'00631L', action:'buy', source:'loan', shares:1, price:3238584, amount:0, fee:0, note:'' }];
    s.instruments.forEach(it => { it.price = it.id === '00631L' ? 3238584 * 1.1 : 0; });
    return A.normalize(s);
  };
  A.state = mk('invest');
  const before = { risk: A.computeRisk(), mm: A.loanMismatch(), unused: A.unusedLoanCash(), int: A.nextLevInterest().amount };
  must(before.mm && Math.round(before.mm.diff) === 3000416, '買股用時要警告差 3,000,416:' + (before.mm && before.mm.diff));
  A.state = mk('other');
  must(A.state.leverage.draws[1].purpose === 'other' && A.state.leverage.draws[0].purpose === 'invest', 'normalize 要留住用途、預設買股');
  const k = A.computeRisk(), lev = A.computeLeverage();
  must(!A.loanMismatch(), '其他用途不跟房貸買進對帳');
  must(!A.healthCheck().some(x => /動用合計跟房貸買進合計差/.test(x.t)), '健康檢查也不能再說對不起來');
  must(A.unusedLoanCash() === 416, '借了沒用完只算買股用的:' + A.unusedLoanCash());
  // 投資損益、報酬率不扣其他用途那筆的利息(跟沒有那筆時一樣)
  const pOther = A.computePosition();
  const saved = A.state; A.state = mk('other'); A.state.leverage.draws.pop();
  const pNone = A.computePosition(); A.state = saved;
  must(pOther.interest > 0 && Math.abs(pOther.interest - pNone.interest) < 0.01 && Math.abs(pOther.total - pNone.total) < 0.01,
    '投資損益不扣其他用途的利息:' + pOther.interest + ' vs ' + pNone.interest);
  must(String(pOther.xirr) === String(pNone.xirr) || Math.abs((pOther.xirr || 0) - (pNone.xirr || 0)) < 1e-9, '報酬率也不受影響');
  must(lev.usedAmount === 6239000 && lev.otherLoan === 3000000, '借款餘額(還欠銀行)照樣含 300 萬:' + lev.usedAmount);
  must(A.nextLevInterest().amount === before.int, '利息照樣算 300 萬:' + A.nextLevInterest().amount + ' vs ' + before.int);
  must(k.loan === 3239000 && Math.abs(k.equity - (before.risk.equity + 3000000)) < 1, '自己的錢不扣其他用途的 300 萬:' + k.equity);
  must(Math.abs(k.capacity - before.risk.capacity) < 1 && Math.abs(k.exposureRatio - before.risk.exposureRatio) < 1e-9, '分母跟曝險比例不變(改從額度扣)');
  // 下一筆房貸買進:只先扣 416,不能拿 300 萬當成「沒用完」
  A.tradeDraft = { date:'2026-10-07', symbol:'00631L', action:'buy', source:'loan', shares:'1', price:'100000', amount:'', fee:'0', note:'', loanAmt:'', autoDraw:true };
  A.onClick({ dataset:{ act:'add-trade' } });
  const nd = A.state.leverage.draws.find(d => !['iv', 'ot'].includes(d.id));
  must(nd && nd.amount === 99584 && nd.purpose === 'invest', '自動新增的動用 = 100,000 − 416:' + JSON.stringify(nd));
  // 在畫面上切換用途
  A.onClick({ dataset:{ act:'draw-purpose', id:'ot', v:'invest' } });
  must(A.state.leverage.draws.find(d => d.id === 'ot').purpose === 'invest', '可以改回買股');
  A.onClick({ dataset:{ act:'draw-purpose', id:'ot', v:'other' } });
  must(A.state.leverage.draws.find(d => d.id === 'ot').purpose === 'other', '可以改成其他用途');
  // 舊版分頁(不認得 purpose)寫回來:要補回其他用途
  const prev = JSON.parse(JSON.stringify(A.state)), raw = JSON.parse(JSON.stringify(A.state));
  raw.leverage.draws.forEach(d => delete d.purpose);
  const next = A.normalize(raw);
  must(next.leverage.draws.find(d => d.id === 'ot').purpose === 'invest', '(前提)舊版寫回來會變回買股');
  must(A.keepFieldsOldVersionsDrop(prev, raw, next) && next.leverage.draws.find(d => d.id === 'ot').purpose === 'other', '舊版寫回來要補回其他用途');
  A.levTab = 'overview';
  const t = A.renderLeverage().replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  must(/不含其他用途的借款\(從額度扣\) NT\$ 3,000,000/.test(t), '曝險卡要列出其他用途的借款');
  A.state = keep;
}

console.log('隱藏金額');
A.state = A.sampleData();
A.viewMonth = '2026-10';
const shown = A.renderOverview();
must(/9,\d{3},\d{3}/.test(shown), '平常要看得到淨資產');
A.togglePrivacy();
must(A.privacy === true && localStorage.getItem('financePrivacy') === '1', '打開後要記在這台裝置');
const hidden = A.renderOverview() + A.renderLedger();
must(!/\d{1,3}(,\d{3})+/.test(hidden.replace(/<[^>]+>/g, ' ').replace(/value="[^"]*"/g, '')), '隱藏時畫面上不該有金額:' + (hidden.replace(/<[^>]+>/g, ' ').match(/\d{1,3}(,\d{3})+/) || [''])[0]);
must(hidden.includes('••••'), '隱藏時要顯示 ••••');
A.tradeDraft = { date:'2026-10-07', symbol:'00631L', action:'buy', source:'loan', shares:'12000', price:'40', amount:'', fee:'', note:'', loanAmt:'', autoDraw:true };
A.onClick({ dataset:{ act:'add-trade' } });
must(/12,000 股/.test(A.state.leverage.draws.pop().note), '隱藏時自動新增的動用備註要存真的股數,不能存成 ••••');
A.togglePrivacy();
must(A.privacy === false && A.fmt(1234) === '1,234', '關掉後恢復');

console.log('年度總結(手算對照)');
{
  A.state = A.normalize(A.emptyState());
  A.state.assets = [{ id:'a1', name:'現金', amount: 1500000 }];
  A.state.liabilities = [{ id:'l1', name:'信貸', amount: 200000, loan:null }];
  A.state.netWorthHistory = [
    { id:'h1', m:'2025-06', v: 800000, pv:0, pnl: 0, loan:0, items:[], auto:true },
    { id:'h2', m:'2025-12', v: 1000000, pv:0, pnl: 10000, loan:0, items:[], auto:true }];
  A.state.transactions = [
    { id:'x1', date:'2025-12-31', cat:'薪資', desc:'', amount: 100000 },     // 去年的不算
    { id:'x2', date:'2026-01-05', cat:'薪資', desc:'', amount: 120000 },
    { id:'x3', date:'2026-02-05', cat:'薪資', desc:'', amount: 120000 },
    { id:'x4', date:'2026-02-10', cat:'餐飲', desc:'', amount: -30000 },
    { id:'x5', date:'2026-03-10', cat:'交通', desc:'', amount: -10000 }];
  A.state.instruments = [{ key:'k1', id:'00631L', leverage:2, price: 50 }];
  A.state.trades = [
    { id:'t1', date:'2026-01-02', symbol:'00631L', action:'buy', shares:2000, price:50, fee:0, source:'cash' },
    { id:'t2', date:'2026-01-03', symbol:'00631L', action:'buy', shares:4000, price:50, fee:0, source:'loan' },
    { id:'t3', date:'2026-05-01', symbol:'00631L', action:'sell', shares:1000, price:60, fee:100 },
    { id:'t4', date:'2026-07-01', symbol:'00631L', action:'dividend', amount:3000, fee:0 },
    { id:'t5', date:'2026-12-01', symbol:'00631L', action:'buy', shares:1000, price:50, fee:0, source:'cash' }];   // 未來的不算
  A.state.leverage.annualRate = 2.4;
  A.state.leverage.draws = [{ id:'d1', label:'', amount: 1000000, useDate:'2026-01-01', note:'', repayments:[{ id:'r1', date:'2026-06-01', amount: 0 }] }];
  A.state = A.normalize(A.state);
  const y = A.yearSummary(2026);
  const near = (a, b) => Math.abs(a - b) < 0.01;
  must(y.income === 240000 && y.expense === 40000 && y.balance === 200000, '收支 240,000 / 40,000 / 200,000:' + [y.income, y.expense, y.balance]);
  must(y.topCats[0].name === '餐飲' && y.topCats[0].amount === 30000, '最大支出類別是餐飲 30,000');
  must(y.buyCash === 100000 && y.buyLoan === 200000 && y.sellNet === 59900 && y.dividends === 3000, '投資進出:' + [y.buyCash, y.buyLoan, y.sellNet, y.dividends]);
  // 1/1 到 10/8 共 280 天,100 萬 × 2.4% × 280 / 365
  must(near(y.interest, 1000000 * 0.024 * 280 / 365), '今年利息算到今天:' + y.interest);
  must(y.nwStart === 1000000 && y.nwEnd === 1300000 && y.nwStartLabel === '年初', '淨資產從去年 12 月 100 萬到現在 130 萬:' + [y.nwStart, y.nwEnd, y.nwStartLabel]);
  const y25 = A.yearSummary(2025);
  must(y25.income === 100000 && y25.interest === 0 && y25.nwStart === 800000 && y25.nwEnd === 1000000 && y25.nwStartLabel === '2025年6月', '2025:沒有前年 12 月就從最早那個月:' + JSON.stringify([y25.nwStart, y25.nwEnd, y25.nwStartLabel]));
  must(near(y25.pnlChange, 10000), '2025 整體損益變化 10,000:' + y25.pnlChange);
  // 使用者回報的情況:今年才開始投資,幾個月後才開始用 app(第一個快照就已經賺了),年初整體損益要當 0
  {
    const keep = A.state;
    const st = JSON.parse(JSON.stringify(keep));
    st.netWorthHistory = [{ id:'s9', m:'2026-08', v: 900000, pv:0, pnl: 50000, loan:0, items:[], auto:true }];
    A.state = A.normalize(st);
    const yy = A.yearSummary(2026), total = A.computePosition().total;
    must(near(yy.pnlChange, total) && !yy.pnlStartLabel, '今年才開始投資:整體損益變化 = 目前整體損益 ' + Math.round(total) + ',得到 ' + yy.pnlChange);
    // 去年就有投資、去年 12 月又沒有快照:只能跟今年最早那個月比,要標出月份
    st.trades.push({ id:'t0', date:'2025-03-01', symbol:'00631L', action:'buy', shares:100, price:50, fee:0, source:'cash' });
    A.state = A.normalize(st);
    const y2 = A.yearSummary(2026);
    must(near(y2.pnlChange, A.computePosition().total - 50000) && y2.pnlStartLabel === '2026年8月', '跟 8 月比要標出來:' + [y2.pnlChange, y2.pnlStartLabel]);
    A.summaryYear = 2026;
    must(A.renderYearCard().includes('(比2026年8月)'), '卡片上要寫比哪個月');
    A.state = keep;
  }
  A.summaryYear = 2026;
  const html = A.renderYearCard();
  must(html.includes('2026 年總結') && html.includes('240,000') && html.includes('儲蓄率'), '卡片要畫出來');
  A.onClick({ dataset:{ act:'sum-year', v:'-1' } });
  must(A.renderYearCard().includes('2025 年總結'), '◀ 切到前一年');
  A.onClick({ dataset:{ act:'sum-year', v:'-1' } });
  must(A.renderYearCard().includes('2025 年總結'), '最早一年不能再往前');
  A.state = A.normalize(A.emptyState());
  must(A.renderYearCard().includes('沒有紀錄'), '空資料說沒有紀錄');
}

console.log('已經買進、還沒撥款的預定動用要算進借款(使用者 2026-10-09 的真實數字:曝險卡自己的錢多算 77 萬)');
{
  // 已撥款 182 萬(之前的房貸買進用掉了),10/8 房貸買進 77 萬,動用日是交割日 10/12(兩筆 41 萬 + 36 萬)
  const s = A.normalize(A.emptyState());
  s.leverage.creditLimit = 8000000;
  s.trades = [
    { id:'p1', date:'2026-09-01', symbol:'00631L', action:'buy', source:'loan', shares:50000, price:36.4, amount:0, fee:0, note:'' },
    { id:'p2', date:'2026-10-08', symbol:'00631L', action:'buy', source:'loan', shares:10000, price:41, amount:0, fee:0, note:'' },
    { id:'p3', date:'2026-10-08', symbol:'00675L', action:'buy', source:'loan', shares:1000, price:360, amount:0, fee:0, note:'' },
  ];
  s.leverage.draws = [
    { id:'d0', label:'', amount:1820000, useDate:'2026-09-03', note:'', repayments:[] },
    { id:'d1', label:'', amount:410000, useDate:'2026-10-12', note:'', repayments:[] },
    { id:'d2', label:'', amount:360000, useDate:'2026-10-12', note:'', repayments:[] },
  ];
  s.instruments.forEach(it => { it.price = it.id === '00631L' ? 41 : 360; });
  A.state = s;
  const k = A.computeRisk();
  must(Math.abs(k.pendingLoan - 770000) < 1 && Math.abs(k.loan - 2590000) < 1, `借款要含已經買進的 77 萬:pending ${k.pendingLoan}、loan ${k.loan}`);
  must(Math.abs(k.equity - (k.pv - 2590000)) < 1, '自己的錢 = 部位市值 − 259 萬');
  must(A.computeLeverage().usedAmount === 1820000, '已撥款餘額(銀行現在看到的)還是 182 萬');
  // 每月、每日快照也要記含 77 萬的借款:月底買、下個月才撥款,這個月的快照固定下來就永遠少記
  A.state.netWorthHistory = []; A.state.dailyHistory = [];
  A.maybeSnapshot(); A.maybeDailySnapshot();
  const ms = A.state.netWorthHistory.find(h => h.m === '2026-10'), ds = A.state.dailyHistory[A.state.dailyHistory.length - 1];
  must(ms && ms.loan === 2590000, '每月快照的借款要含已經買進的預定動用:' + (ms && ms.loan));
  must(ds && ds.loan === 2590000, '每日快照的借款要含已經買進的預定動用:' + (ds && ds.loan));
  must(A.computeLeverage().pendingLoan === 770000, '自己的錢走勢(equityValue)也要扣這 77 萬');
  const csvDraws = A.stateCSV().split('# 房貸動用')[1].split('\n\n')[0];
  must(/,2026-10-12,預定\(還沒撥款\),410000,0,0,/.test(csvDraws) && /,2026-09-03,借款中,1820000,/.test(csvDraws),
    'CSV 的房貸動用要標出預定(餘額 0、已還 0 看起來像還清了):' + csvDraws);
  // 剩下的額度:800 − 182 − 77 = 541 萬,不能再扣一次 77 萬
  const lev = A.computeLeverage();
  must(8000000 - lev.usedAmount - A.plannedDrawAmount() === 5410000, '剩餘額度 541 萬');
  // 單純先記下、還沒買的預定動用不算借款
  A.state.trades = A.state.trades.filter(t => t.date < '2026-10-08');
  must(A.computeRisk().pendingLoan === 0 && A.computeRisk().loan === 1820000, '還沒拿去買的預定動用不算借款:' + A.computeRisk().loan);
  // 只買了一部分(買 41 萬,預定 77 萬):只算 41 萬
  A.state.trades.push({ id:'p2', date:'2026-10-08', symbol:'00631L', action:'buy', source:'loan', shares:10000, price:41, amount:0, fee:0, note:'' });
  must(Math.abs(A.computeRisk().pendingLoan - 410000) < 1, '買了 41 萬只算 41 萬:' + A.computeRisk().pendingLoan);
  // 之前多借沒用完(已撥款 > 房貸買進):先用那筆,不算預定的
  A.state.leverage.draws[0].amount = 2300000;
  must(A.computeRisk().pendingLoan === 0, '之前多借的夠付,預定動用不算:' + A.computeRisk().pendingLoan);
}

console.log('跟網路銀行對帳(使用者 2026-10-08 的數字:已撥款 182 萬,10/12 預定 41 萬 + 36 萬)');
{
  const s = A.normalize(A.emptyState());
  s.leverage.creditLimit = 8000000; s.leverage.annualRate = 2.6;
  s.leverage.draws = [
    { id:'d0', label:'九月', amount:1820000, useDate:'2026-09-03', note:'', repayments:[] },
    { id:'d1', label:'00631L 買進', amount:410000, useDate:'2026-10-12', note:'', repayments:[] },
    { id:'d2', label:'00675L 買進', amount:360000, useDate:'2026-10-12', note:'', repayments:[] },
  ];
  A.state = s;
  const todo = () => A.todoItems().filter(x => x.icon === '🧾');
  must(todo().length === 1 && !A.bankRecon(), '有借款、還沒對過帳要提醒');
  const fill = (k, v) => A.onField('bankchk-' + k, { value: String(v) });
  const hints = () => (A.bankRecon().balance.hints || []).join(' | ');
  const n0 = A.diagLoad().length;
  ['1', '18', '182', '1820', '18200', '182000', '1820000'].forEach(v => fill('balance', v));   // 一個字一個字打
  must(A.diagLoad().length === n0 + 1 && /借款 ⟦1,820,000⟧/.test(A.diagLoad().slice(-1)[0].m), '一個字一個字打只記最後一筆:' + (A.diagLoad().length - n0) + ' 筆');
  must(A.bankRecon().ok && A.bankRecon().balance.diff === 0, '銀行 182 萬要對得上(預定動用還沒撥款,銀行看不到)');
  must(todo().length === 0, '剛對過帳不再提醒');
  fill('balance', 2230000);
  must(!A.bankRecon().ok && /「00631L 買進」⟦410,000⟧.*已經撥款/.test(hints()), '多 41 萬要指出是 10/12 那筆已經撥款:' + hints());
  fill('balance', 2590000);
  must(/預定動用合計 ⟦770,000⟧/.test(hints()), '多 77 萬要指出是預定動用合計:' + hints());
  must(A.healthCheck().some(x => x.lv === 'warn' && /跟網路銀行對帳對不上/.test(x.t)), '對不上要進健康檢查(今天要做什麼的 🩺)');
  s.leverage.draws[0].repayments = [{ id:'r1', date:'2026-10-01', amount:9100 }];
  fill('balance', 1820000);
  must(/2026-10-01 還 ⟦9,100⟧.*銀行好像還沒扣/.test(hints()), '還款銀行還沒扣要指出那一筆:' + hints());
  s.leverage.draws[0].repayments = [];
  fill('balance', 1820000);
  // 利息:銀行照 2.7% 算,app 照 2.6%
  const app = A.state.leverage.bankCheck.appInterest;
  fill('interest', Math.round(app * 2.7 / 2.6));
  const ih = A.bankRecon().interest.hints.join(' | ');
  must(app > 0 && !A.bankRecon().ok && /年利率約 2\.70%/.test(ih), '利息對不上要推算銀行用的年利率:' + ih + ' app ' + app);
  // 2026-10-22 使用者:填完利息、游標還在欄位上(不會整頁重畫),結果那塊還是上次的數字。打字時要跟著換
  A.currentTab = 'leverage';
  fill('interest', app + 2);
  const shown = store['bankrecon-out'] ? store['bankrecon-out'].innerHTML : '';
  must(shown.includes('銀行 ' + A.fmt(app + 2)) && shown.includes('對得上'), '打字途中比對結果要跟著更新:' + shown.replace(/\s+/g, ' ').slice(0, 200));
  A.currentTab = 'overview';
  must(A.bankRecon().ok, '利息差幾塊(每筆各自四捨五入)不算對不上');
  // 40 天後再提醒;對帳結果還是跟那天比,不會因為過了幾天就對不上
  simNow += 41 * 86400000;
  must(A.bankRecon().ok && todo().length === 1 && /41 天前/.test(todo()[0].text), '超過 40 天要再提醒:' + JSON.stringify(todo()));
  simNow -= 41 * 86400000;
  // 存檔往返、舊版分頁寫回來
  const back = A.normalize(JSON.parse(JSON.stringify(A.state)));
  must(back.leverage.bankCheck.balance === 1820000 && back.leverage.bankCheck.date === '2026-10-08', '存檔往返要保留對帳');
  const raw = JSON.parse(JSON.stringify(A.state)); delete raw.leverage.bankCheck;
  const next = A.normalize(raw);
  must(A.keepFieldsOldVersionsDrop(back, raw, next) && next.leverage.bankCheck.balance === 1820000, '舊版分頁寫回來要補回對帳');
  fill('balance', ''); fill('interest', '');
  must(!A.bankRecon(), '清空就沒有對帳結果');
}

console.log('過去的每日紀錄照收盤價重算(2026-10-13:還原備份後 10/12 那一點不對)');
{
  A.state = A.normalize(A.emptyState());
  const it = A.state.instruments.find(x => x.id === '00631L');
  it.priceHistory = [{ d:'2026-10-02', c:39 }, { d:'2026-10-05', c:40 }, { d:'2026-10-06', c:41 }, { d:'2026-10-07', c:42 }];
  it.price = 42;
  A.state.trades = [{ id:'t1', date:'2026-10-01', symbol:'00631L', action:'buy', source:'loan', shares:10000, price:40, amount:0, fee:570, note:'' }];
  A.state.leverage.draws = [{ id:'d1', label:'動用', amount:400570, useDate:'2026-10-03', note:'', repayments:[] }];
  A.state = A.normalize(JSON.parse(JSON.stringify(A.state)));
  // 10/07 收盤時的正確數字:時間撥到 10/07 收盤後用 app 本來的算法算
  const keep = simNow;
  simNow = new RealDate('2026-10-07T15:00:00').getTime();
  const p7 = A.computePosition(), r7 = A.computeRisk();
  const want = { pv: Math.round(p7.marketValue), loan: Math.round(r7.loan), pnl: Math.round(p7.total) };
  simNow = keep;
  A.state.dailyHistory = [
    { d:'2026-10-04', pv:1, loan:1, eq:1, pnl:1 },                     // 週日,沒有收盤價:不動
    { d:'2026-10-06', pv:405000, loan:0, eq:405000, pnl:4430 },       // 被舊資料蓋掉時記的(借款 0)
    { d:'2026-10-07', pv:415000, loan:400570, eq:14430, pnl:14000 },  // 盤中打開、收盤後沒再開
  ];
  A.maybeDailySnapshot();
  const h = d => A.state.dailyHistory.find(x => x.d === d);
  const got7 = h('2026-10-07');
  must(got7.pv === want.pv && got7.loan === want.loan && got7.pnl === want.pnl,
    `10/07 要照收盤價重算成 ${JSON.stringify(want)},得到 ${JSON.stringify({ pv: got7.pv, loan: got7.loan, pnl: got7.pnl })}`);
  must(h('2026-10-06').pv === 410000 && h('2026-10-06').loan === 400570, '10/06 被蓋掉時記的借款 0 要改回來,得到 ' + JSON.stringify(h('2026-10-06')));
  must(h('2026-10-04').pnl === 1, '沒有收盤價的那天不能動');
  must(h('2026-10-08') && h('2026-10-08').pv === 420000, '今天那筆照舊記');
  must(A.diagLoad().some(x => x.m.includes('每日紀錄照收盤價重算')), '重算要記進診斷紀錄');
  // 分割之前的日子不動(舊買賣紀錄不一定換算過)
  const it2 = A.state.instruments.find(x => x.id === '00631L');
  it2.splits = [{ d:'2026-10-07', ratio:2 }];
  A.state.dailyHistory.find(x => x.d === '2026-10-06').pnl = 7;
  A.maybeDailySnapshot();
  must(h('2026-10-06').pnl === 7, '分割之前的日子不能重算');
  // 已經對了就不再改、不再存
  it2.splits = [];
  A.maybeDailySnapshot();
  const n = A.diagLoad().length;
  must(A.maybeDailySnapshot() === false && A.diagLoad().length === n, '已經重算過就不該再改');
}

console.log('大金額輸入框旁的「萬/億」提示');
{
  const cases = [[0, ''], [9999, ''], [10000, '1 萬'], [724730, '72.47 萬'], [1500000, '150 萬'], [12345678, '1,235 萬'], [250000000, '2.5 億'], [-3000000, '300 萬'], [Infinity, '']];
  cases.forEach(([v, want]) => must(A.bigText(v) === want, `bigText(${v}) 要是「${want}」,拿到「${A.bigText(v)}」`));
  A.state = A.normalize(A.sampleData());
  const html = A.renderAssets(), a = A.state.assets[0];
  must(html.includes(`id="bh-aa-${a.id}"`) && html.includes(A.bigText(a.amount)), '資產頁每一項金額旁邊要有萬的提示');
}


console.log('收盤後通知的參數檔(docs/signal-params.json)跟 app 比對');
{
  const file = JSON.parse(require('fs').readFileSync(__dirname + '/../docs/signal-params.json', 'utf8'));
  A.state = A.normalize(A.emptyState());
  A.signalParams = null;
  must(A.signalParamDiff(A.state.instruments[0]) === null, '沒抓到參數檔不提示');
  A.signalParams = file;
  must(A.state.instruments.every(it => A.signalParamDiff(it) === null), '預設標的、預設參數要跟 repo 裡的參數檔一樣:' + JSON.stringify(A.state.instruments.map(A.signalParamDiff)));
  const it = A.state.instruments[0];
  it.trend.maFast = 150;
  const df = A.signalParamDiff(it);
  must(df && df.diffs.length === 1 && df.diffs[0].includes('快線 150(通知用 120)'), '改過快線要列出來:' + JSON.stringify(df));
  A.levTab = 'setup';
  it.shares = 1000;   // 沒持股的標的在設定頁是收著的
  const html = A.renderLeverage();
  must(html.includes('copy-signal-params') && html.includes('快線 150'), '設定頁要有提示跟複製按鈕');
  // 複製出來的內容:啟用中的正2 + 0050,參數照 app 現在的
  const out = JSON.parse(A.signalParamsText());
  must(out.check.map(x => x.id).join() === it.id + ',' + A.state.instruments[1].id && out.check[0].trend.maFast === 150 && out.lead.id === '0050',
    '複製的參數檔內容:' + JSON.stringify(out));
  // 通知沒檢查的正2 也要提示;停用的不提示
  A.state.instruments.push(A.normalize({ instruments: [{ key: 'x', id: '00675L', leverage: 2 }] }).instruments[0]);
  must(A.signalParamDiff(A.state.instruments[2]).missing, '通知沒檢查的正2 要提示');
  A.state.instruments[2].off = true;
  must(A.signalParamDiff(A.state.instruments[2]) === null, '停用的不提示');
  A.signalParams = null;
}

console.log('部分提前還款:扣款日過後提醒去對帳');
{
  simNow = new RealDate('2026-10-20T09:00:00').getTime();
  const s = A.emptyState(); s.leverage.payDay = 17;
  s.leverage.draws = [{ id: 'd1', label: 'x', amount: 1000000, useDate: '2026-06-15', note: '', repayments: [{ id: 'p1', date: '2026-10-10', amount: 200000 }] }];
  A.state = A.normalize(s); A.maybePostInterest();
  const t = A.todoItems().find(x => x.text.includes('提前還過'));
  must(t && t.icon === '🧾' && t.text.includes('10/19') && t.tab === 'bankchk', '扣款日過了要提醒看銀行實際扣多少:' + JSON.stringify(A.todoItems()));
  A.state.leverage.bankCheck = { date: '2026-10-20', balance: 796000, interest: 0, appInterest: 0 };
  must(!A.todoItems().some(x => x.text.includes('提前還過')), '對過帳就不列');
  simNow = new RealDate('2026-10-16T09:00:00').getTime();
  A.state.leverage.bankCheck = null;
  must(!A.todoItems().some(x => x.text.includes('提前還過')), '還沒扣款不列');
  simNow = new RealDate('2026-10-08T09:00:00').getTime();
}

if (bugs.length){
  console.log('\n發現 ' + bugs.length + ' 個問題:');
  bugs.forEach(b => console.log('  ✗ ' + b));
  process.exitCode = 1;
}else console.log('\n沒有發現問題');
