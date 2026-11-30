/* 證交所某個網址連線掛著不回應(2026-11:舊的 indicesReport/MI_5MINS_HIST 從 10/30 起這樣):
   以前 twseJson() 沒有逾時,所有證交所請求排同一條隊伍,後面的股價、回補、休市日全部跟著卡住,報價停了一個月。
   fetch 用假的:掛著的網址只在被 abort 時才結束。 */
const el = (id) => ({ id, innerHTML:'', textContent:'', value:'', style:{}, dataset:{}, scrollTop:0, className:'',
  classList:{toggle(){},add(){},remove(){},contains(){return false;}}, addEventListener(){}, closest(){return null;} });
const store = {};
global.document = { activeElement:null, getElementById:id=>store[id]||(store[id]=el(id)),
  querySelectorAll:()=>[], querySelector:()=>null, addEventListener(){} };
global.window = { claude: undefined };
global.localStorage = { _d:{ financeQuoteFetchedAt: String(Date.now()) }, get length(){return Object.keys(this._d).length;},
  key(i){const k=Object.keys(this._d);return i<k.length?k[i]:null;},
  getItem(k){return this._d[k]??null;}, setItem(k,v){this._d[k]=String(v);}, removeItem(k){delete this._d[k];} };
global.fetch = (url, opt) => new Promise((resolve, reject) => {
  if (/HANG/.test(url)){
    const sig = opt && opt.signal;
    if (sig) sig.addEventListener('abort', () => { const e = new Error('aborted'); e.name = 'AbortError'; reject(e); });
    return;   // 永遠不回應
  }
  resolve({ ok: true, json: async () => ({ stat: 'OK', data: [['115/11/30', '1', '1', '1', '1', '1', '27.73']] }) });
});
const fs = require('fs');
const src = fs.readFileSync(__dirname + '/../docs/index.html', 'utf8');
const appJs = [...src.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]).sort((a, b) => b.length - a.length)[0];
eval(appJs + `;globalThis.A = { twseJson, TWSE_STOCK, TWSE_INDEX, set timeout(v){ TWSE_TIMEOUT_MS = v; } };`);

let problems = 0;
const fail = (m) => { problems++; console.log('✗ ' + m); };
(async () => {
  A.timeout = 300;
  const t0 = Date.now();
  const hung = A.twseJson('https://example.test/HANG').then(() => 'resolved', e => 'rejected:' + e.message);
  const next = A.twseJson(A.TWSE_STOCK + '00631L&date=20261101').then(j => j.stat, e => 'rejected:' + e.message);
  let guardT;   // 不能 unref:掛著的 fetch 沒有計時器,unref 的話 node 直接結束、測試什麼都沒印就回傳 0
  const guard = new Promise(r => { guardT = setTimeout(() => r('卡住'), 8000); });
  const [h, n] = await Promise.all([Promise.race([hung, guard]), Promise.race([next, guard])]);
  clearTimeout(guardT);
  if (!/^rejected:逾時/.test(h)) fail('不回應的請求應該逾時失敗,實際:' + h);
  if (n !== 'OK') fail('排在後面的請求應該照常拿到資料,實際:' + n);
  if (Date.now() - t0 > 6000) fail('花太久:' + (Date.now() - t0) + 'ms');
  // 舊路徑已經不回應,不要再用
  for (const u of [A.TWSE_STOCK, A.TWSE_INDEX]) if (/indicesReport|exchangeReport/.test(u)) fail('還在用舊路徑:' + u);
  console.log(problems ? `發現 ${problems} 個問題` : '沒有發現問題(不回應的網址會逾時,不卡住後面的請求)');
  if (problems) process.exitCode = 1;
})();
