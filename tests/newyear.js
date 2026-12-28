/* 跨年(2026-12-31 → 2027-01-01):app 一直開著跨過午夜、隔天才打開、1 月繳款日(1/17 週日 → 1/18 扣),
   年度總結、每月快照、每日紀錄、自動還本/利息、記帳月份、股票「今天」都要接得上。2026-12-24 使用者要的跨年檢查。 */
const RealDate = Date;
let simNow = new RealDate('2026-12-31T21:00:00').getTime();
class FakeDate extends RealDate {
  constructor(...a){ super(...(a.length ? a : [simNow])); }
  static now(){ return simNow; }
}
global.Date = FakeDate;
const el = (id) => ({ id, innerHTML:'', textContent:'', value:'', style:{}, dataset:{}, scrollTop:0, className:'',
  classList:{toggle(){},add(){},remove(){},contains(){return false;}}, addEventListener(){}, closest(){return null;},
  setAttribute(){}, getAttribute(){} });
const store = {};
global.document = { activeElement:null, getElementById:id=>store[id]||(store[id]=el(id)),
  querySelectorAll:()=>[], querySelector:()=>null, addEventListener(){}, visibilityState:'visible' };
global.window = { claude: undefined };
global.fetch = async () => { throw new Error('offline'); };
global.localStorage = { _d:{}, get length(){return Object.keys(this._d).length;},
  key(i){const k=Object.keys(this._d);return i<k.length?k[i]:null;},
  getItem(k){return this._d[k]??null;}, setItem(k,v){this._d[k]=String(v);}, removeItem(k){delete this._d[k];} };
const fs = require('fs');
const src = fs.readFileSync(__dirname + '/../docs/index.html', 'utf8');
const appJs = [...src.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]).sort((a, b) => b.length - a.length)[0];
eval(appJs + `;globalThis.A = { get state(){return state}, set state(v){state=v}, emptyState, normalize, sampleData, renderAll, switchTab,
  maybePostInterest, maybeSnapshot, maybeDailySnapshot, onForeground, yearSummary, renderYearCard, todayISO, thisMonth, stockSessionDay,
  levPayDate, levDueDate, tplMonthCount, todoItems, netWorth,
  get viewMonth(){return viewMonth}, get summaryYear(){return summaryYear}, set summaryYear(v){summaryYear=v},
  set foregroundDay(v){foregroundDay=v} };`);

const bugs = [];
const must = (cond, msg) => { if (!cond) bugs.push(msg); };
const at = s => { simNow = new RealDate(s).getTime(); };
const tabs = ['overview', 'ledger', 'assets', 'stocks', 'leverage', 'help'];
const renderEvery = when => tabs.forEach(t => { try{ A.switchTab(t); A.renderAll(); }catch(e){ bugs.push(when + ' 畫 ' + t + ' 出錯:' + (e && e.message)); } });
const lev = () => A.state.leverage;
const autoRepays = m => lev().draws.flatMap(d => d.repayments).filter(r => r.id === 'autorepay' + m.replace('-', ''));

try{
  console.log('12/31 晚上打開(有房貸動用、一般型房貸、固定收支)');
  A.state = A.normalize(A.sampleData());
  const L = lev();
  L.payDay = 17; L.autoRepay = true; L.repayPermille = 5; L.autoInterest = true;
  L.draws = [{ id:'d1', label:'動用 1', amount:1000000, useDate:'2026-11-03', note:'', repayments:[] }];
  L.repayPosted = '2026-12'; L.interestPosted = '2026-12';
  const mort = A.state.liabilities.find(l => l.name === '房貸');
  mort.loan = { principal:3000000, start:'2026-09-17', years:30, annualRate:2.3, autoInterest:true, interestPosted:'2026-12' };
  A.state.templates = [{ id:'t1', cat:'飲食', desc:'午餐', amount:-120 }];
  A.state = A.normalize(JSON.parse(JSON.stringify(A.state)));
  A.foregroundDay = A.todayISO();
  A.maybePostInterest(); A.maybeSnapshot(); A.maybeDailySnapshot();
  renderEvery('12/31');
  const dec = A.state.netWorthHistory.find(h => h.m === '2026-12');
  must(dec && dec.auto, '12 月要有自動快照');
  const decV = dec && dec.v;
  must(A.summaryYear === 2026 && A.viewMonth === '2026-12', '12/31 看的是 2026 年、12 月');

  console.log('一直開著跨過午夜(00:05 回到前景)');
  at('2027-01-01T00:05:00');
  A.onForeground();
  must(A.viewMonth === '2027-01', '記帳頁月份要換到 1 月:' + A.viewMonth);
  must(A.summaryYear === 2027, '年度總結要換到 2027(開著跨年以前停在 2026):' + A.summaryYear);
  const jan = A.state.netWorthHistory.find(h => h.m === '2027-01');
  must(jan && jan.auto, '1 月快照要建立');
  const dec2 = A.state.netWorthHistory.find(h => h.m === '2026-12');
  must(dec2 && dec2.v === decV, '12 月快照不能被 1 月的數字蓋掉');
  must(A.state.dailyHistory.some(d => d.d === '2026-12-31') && A.state.dailyHistory.some(d => d.d === '2027-01-01'), '每日紀錄 12/31、1/1 都要有');
  must(A.stockSessionDay() === '2026-12-31', '凌晨 0:05 股票的「今天」還是 12/31(6 點才換):' + A.stockSessionDay());
  must(A.tplMonthCount && A.tplMonthCount(A.state.templates[0], '2027-01') === 0, '固定收支 1 月還沒記');
  renderEvery('1/1');

  console.log('年度總結');
  const y27 = A.yearSummary(2027), y26 = A.yearSummary(2026);
  must(y27.isNow && y27.nwStartLabel === '年初' && y27.nwStart === decV, '2027 年初 = 12 月快照:' + JSON.stringify([y27.nwStart, y27.nwStartLabel, decV]));
  must(y27.income === 0 && y27.expense === 0 && y27.principal === 0, '2027 還沒有收支、還本:' + JSON.stringify([y27.income, y27.expense, y27.principal]));
  must(y27.interest >= 0 && y27.interest < 200, '2027 利息只算 1/1 這一天(100 萬 × 年利率 ÷ 365):' + y27.interest);
  must(y27.pnlChange != null && Math.abs(y27.pnlChange) < 500, '2027 整體損益變化從 12 月快照起算,一天只差利息:' + y27.pnlChange);
  must(!y26.isNow && y26.nwEnd === decV, '2026 年底 = 12 月快照:' + y26.nwEnd);
  must(y26.interest > 0, '2026 利息有算');
  const card = A.renderYearCard();
  must(/2027 年總結/.test(card) && /data-act="sum-year" data-v="-1"(?![^>]*disabled)/.test(card), '年度總結卡顯示 2027、可以往前看 2026');

  console.log('1/17 週日(繳款日)還沒扣、1/18 週一扣');
  at('2027-01-17T09:00:00');
  A.onForeground();
  must(A.levDueDate('2027-01') === '2027-01-17' && A.levPayDate('2027-01') === '2027-01-18', '1 月繳款日 1/17、實際扣款 1/18:' + A.levPayDate('2027-01'));
  must(autoRepays('2027-01').length === 0, '1/17 週日還不記自動還本');
  must(!A.state.transactions.some(t => t.id === 'levi-20270117'), '1/17 還不記理財型利息');
  const bal = 1000000 - autoRepays('2026-12').reduce((a, r) => a + r.amount, 0);   // 12 月那期已經還過的話照還之後的餘額
  at('2027-01-18T09:00:00');
  A.onForeground();
  const rp = autoRepays('2027-01');
  const want = Math.round(bal * 5 / 1000);
  must(rp.length === 1 && rp[0].date === '2027-01-18' && rp[0].amount === want, '1/18 記 1 月最低還本 ' + bal + ' × 5‰ = ' + want + ':' + JSON.stringify(rp));
  const li = A.state.transactions.find(t => t.id === 'levi-20270117');
  must(li && li.date === '2027-01-18', '理財型利息 id 照繳款日、日期記扣款日:' + JSON.stringify(li));
  // 12/17~1/17 跨年的這期 31 天,不能因為年份換了被切成兩段或少算
  if (li) must(Math.abs(-li.amount - Math.round(1000000 * 2.3 / 100 / 365 * 31)) <= 2 || lev().annualRate !== 2.3, '1 月那期利息 = 12/17~1/17 共 31 天:' + li.amount + '(年利率 ' + lev().annualRate + ')');
  must(A.state.transactions.some(t => /^li-/.test(t.id) && t.date.slice(0, 7) === '2027-01'), '一般型房貸 1 月利息有記');
  must(A.yearSummary(2027).principal > want, '2027 年度總結的還本含 1/18 理財型那筆(加上一般型的本金):' + A.yearSummary(2027).principal + ' vs ' + want);
  must(!A.state.transactions.some(t => t.id === 'levi-20261217' && t.date > '2026-12-31'), '12 月那期利息不能跑到 2027');
  renderEvery('1/18');

  console.log('隔年才第一次打開(12/30 關掉、1/20 才開)');
  A.state = A.normalize(A.sampleData());
  at('2027-01-20T08:00:00');
  A.foregroundDay = '2026-12-30';
  A.summaryYear = 2026;
  A.onForeground();
  must(A.summaryYear === 2027, '隔年才打開年度總結也是今年:' + A.summaryYear);
  must(A.state.netWorthHistory.some(h => h.m === '2027-01'), '1 月快照');
  renderEvery('1/20');
}catch(e){
  bugs.push('例外:' + (e && e.stack || e));
}

if (bugs.length){ console.log('發現 ' + bugs.length + ' 個問題:'); bugs.forEach(b => console.log('  ✗ ' + b)); process.exitCode = 1; }
else console.log('跨年:沒有發現問題');
