/* 收盤價漏抓(2026-12-28 查邏輯時找到的):
   1. 更新報價只抓這個月,上個月最後幾天沒打開就永遠漏掉;已經漏掉的、抓失敗的下次要補回來,颱風假只問一次
   2. 收盤後證交所還沒公布時抓過一次,一直開在前景的分頁要再問
   3. 接刀只用自有資金時,🔔 不能叫人連另一檔一起賣 */
const RealDate = Date;
let simNow = new RealDate('2026-12-29T13:40:00').getTime();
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
global.localStorage = { _d:{ financeQuoteFetchedAt: '9e15' }, get length(){return Object.keys(this._d).length;},
  key(i){const k=Object.keys(this._d);return i<k.length?k[i]:null;},
  getItem(k){return this._d[k]??null;}, setItem(k,v){this._d[k]=String(v);}, removeItem(k){delete this._d[k];} };
const fs = require('fs');
const src = fs.readFileSync(__dirname + '/../docs/index.html', 'utf8');
const appJs = [...src.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]).sort((a, b) => b.length - a.length)[0];
eval(appJs + `;globalThis.A = { get state(){return state}, set state(v){state=v}, normalize, sampleData, fetchQuotes, maybeAutoQuote, computeTrend, trendAlertText,
  missingTradingDays, computeExposurePlan, get busy(){return quoteBusy || backfillBusy}, setHol(h){holidayCache=h} };`);

const bugs = [];
const must = (cond, msg) => { if (!cond) bugs.push(msg); };
const at = s => { simNow = new RealDate(s).getTime(); };
// 不真的等 2 秒間隔;逾時用的計時器(20 秒)不能提早響
const realTimeout = global.setTimeout;
global.setTimeout = (f, ms, ...a) => ms >= 20000 ? { unref(){} } : realTimeout(f, 0, ...a);
const iso = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const TYPHOON = '2026-09-23', HOL = ['2026-01-01', '2027-01-01'];
const all = [];
{ let p = 30; for (let d = new RealDate('2025-09-01T00:00:00'); iso(d) <= '2027-01-29'; d.setDate(d.getDate() + 1)){
  if (d.getDay() % 6 === 0 || HOL.includes(iso(d)) || iso(d) === TYPHOON) continue;
  p *= 1.001; all.push({ d: iso(d), c: Math.round(p * 100) / 100 }); } }
let published = '', calls = [], failMonth = '';
global.fetch = async u => {
  u = String(u); calls.push(u);
  const m = (u.match(/date=(\d{6})/) || [])[1];
  if (!/STOCK_DAY/.test(u)) return { ok: true, json: async () => ({ stat: 'no' }) };
  if (m === failMonth) throw new Error('offline');
  const rows = all.filter(x => x.d.replace(/-/g, '').startsWith(m) && x.d <= published)
    .map(x => [(Number(x.d.slice(0, 4)) - 1911) + '/' + x.d.slice(5, 7) + '/' + x.d.slice(8), '', '', '', '', '', String(x.c), '', '']);
  return { ok: true, json: async () => rows.length ? { stat: 'OK', data: rows } : { stat: 'no data' } };
};
const idle = async () => { do await new Promise(r => realTimeout(r, 5)); while (A.busy); await new Promise(r => realTimeout(r, 20)); };
const setup = (last, drop = []) => {
  A.state = A.normalize(A.sampleData());
  A.state.instruments.forEach(i => { i.priceHistory = all.filter(x => x.d <= last && !drop.includes(x.d)).map(x => ({ ...x })); i.splits = []; });
  localStorage._d = {}; failMonth = ''; calls = [];
  const y = c => ({ closed: c, settleOnly: [], at: 9e15 });
  A.setHol({ 2025: y(['2025-01-01']), 2026: y(['2026-01-01']), 2027: y(['2027-01-01']) });
};
const lost = pub => A.state.instruments.flatMap(i => all.filter(x => x.d <= pub && !i.priceHistory.some(h => h.d === x.d)).map(x => i.id + ' ' + x.d));
const stockCalls = () => calls.filter(u => /STOCK_DAY/.test(u)).length;

(async () => {
  await idle();
  console.log('12/30 看過、1/4 收盤後才打開');
  setup('2026-12-30'); at('2027-01-04T15:00:00'); published = '2027-01-04';
  await A.fetchQuotes(false); await idle();
  must(!lost(published).length, '12/31 要補回來:' + lost(published));

  console.log('隔一週多、更早漏掉的、颱風假');
  setup('2026-12-24', ['2026-11-30', '2026-10-30']); at('2027-01-05T20:00:00'); published = '2027-01-05';
  await A.fetchQuotes(false); await idle();
  must(!lost(published).length, '12/25~12/31、10/30、11/30 都要補回來:' + lost(published));
  must(A.state.instruments.every(i => !A.missingTradingDays(i).length), '颱風假問過就不算漏');
  calls = []; await A.fetchQuotes(false); await idle();
  must(stockCalls() === A.state.instruments.length, '都補齊之後只抓這個月,颱風假不能每次重問:' + stockCalls());

  console.log('補的那次剛好抓失敗');
  setup('2026-12-30'); at('2027-01-04T15:00:00'); published = '2027-01-04'; failMonth = '202612';
  await A.fetchQuotes(false); await idle();
  must(lost(published).length === A.state.instruments.length, '抓失敗先留著');
  failMonth = ''; localStorage._d = {};
  await A.fetchQuotes(false); await idle();
  must(!lost(published).length, '下次更新報價要補回來:' + lost(published));

  console.log('收盤後證交所還沒公布,分頁一直開著');
  setup('2026-12-28', [TYPHOON]); at('2026-12-29T13:40:00'); published = '2026-12-28';
  await A.fetchQuotes(false); await idle();
  calls = []; at('2026-12-29T13:50:00'); A.maybeAutoQuote(true); await idle();
  must(!calls.length, '10 分鐘就再問太密');
  published = '2026-12-29'; at('2026-12-29T14:10:00'); A.maybeAutoQuote(true); await idle();
  must(!lost(published).length, '14:10 要拿到今天的收盤:' + lost(published));
  calls = []; at('2026-12-29T15:30:00'); A.maybeAutoQuote(true); await idle();
  must(!calls.length, '拿到之後計時器不再抓');
  setup('2026-12-28'); published = '2026-12-28'; at('2026-12-29T17:50:00'); await A.fetchQuotes(false); await idle();
  calls = []; at('2026-12-29T22:00:00'); A.maybeAutoQuote(true); await idle();
  must(!calls.length, '颱風假:18:00 以後不再問');

  console.log('🔔 說明照曝險模式');
  const it = A.state.instruments.find(i => i.leverage === 2);
  const text = (was, status, layers, mode) => { it.trend.lastSeenStatus = was; it.trend.lastSeenLayers = 0; return A.trendAlertText({ status, pyramidCount: layers }, it, mode).body; };
  A.state.leverage.exposureTargets.mode = 'own';
  must(/另一檔還在續抱就不用動/.test(text('HOLD', 'WAIT_RECOVER', 0)) && !/一起賣/.test(text('HOLD', 'WAIT_RECOVER', 0)), '自有資金模式出場:另一檔不用動');
  must(!/比較保守/.test(text('WAIT_RECOVER', 'WAIT_RECOVER', 1)), '自有資金模式加碼:兩檔分開');
  must(!/一起賣/.test(text('HOLD', 'WAIT_RECOVER', 0, 'any')), 'GitHub 通知不知道模式,不能叫人兩檔一起賣');
  A.state.leverage.exposureTargets.mode = 'exposure';
  must(/一起賣/.test(text('HOLD', 'WAIT_RECOVER', 0)), '曝險比例模式照舊');
})().catch(e => bugs.push('例外:' + (e && e.stack || e))).then(() => {
  if (bugs.length){ console.log('發現 ' + bugs.length + ' 個問題:'); bugs.forEach(b => console.log('  ✗ ' + b)); process.exitCode = 1; }
  else console.log('收盤價漏抓:沒有發現問題');
});
