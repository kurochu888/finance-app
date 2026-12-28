/* 每天收盤後檢查均線訊號,狀態改變就開一個 GitHub issue 通知(GitHub Actions 排程跑,見 .github/workflows/signal-check.yml)。
   app 的提醒只在打開 app 時才算,V 型急跌晚幾天看到差很多,所以在雲端每天自己算一次。

   - 規則不另外寫一份:直接載入 docs/index.html 裡的 app 程式,用同一個 computeTrend、mergeHistory(分割還原)、
     twseJson(證交所節流);跟測試同一套手法(eval 最長的 <script>)。
   - 先到先轉回:另外抓 0050(只當領先指標),正2 接刀中、0050 今天轉回續抱就通知可以全進(evaluateFollow)。
   - 標的跟訊號參數讀 docs/signal-params.json(2026-12-24):使用者的資料在 Firebase/手機裡,這裡拿不到,金額也不該放進 public repo,
     但參數不是秘密。app 設定頁會拿自己的參數跟這份比,不一樣時提示、可以複製新的內容(改這份再 commit)。
     檔案不見或壞掉時退回舊做法:預設標的(00675L 不檢查)+ 預設參數。
   - 不存狀態:拿「到最後一個交易日」跟「到前一個交易日」各算一次,不一樣就是那天改變了。
     issue 標題帶那天的日期,同一個標題開過就不再開(連假、一天跑兩次都不會重複通知)。
   - 抓不到資料、歷史有缺口:結束碼非 0,GitHub 會寄排程失敗的通知,不會默默沒動靜。

   本機試跑(不開 issue,只印出來):node scripts/signal-check.js --dry
   假裝今天狀態變了(測通知用):node scripts/signal-check.js --dry --fake */
const fs = require('fs');
const path = require('path');

const DRY = process.argv.includes('--dry');
const FAKE = process.argv.includes('--fake');
const APP_URL = 'https://kurochu888.github.io/finance-app/';
// 續抱中「再跌幾 % 就出場」、接刀中「再跌幾 % 就加碼」掉進這個範圍的那天先預警一次(前一天還在範圍外才發,同一段不會天天發)
const WARN_PCT = 5;

// ---- 載入 app(DOM 用假的,localStorage 記成「剛抓過報價」,啟動時才不會自己去抓) ----
const el = (id) => ({ id, innerHTML:'', textContent:'', value:'', style:{}, dataset:{}, scrollTop:0, className:'', hidden:true,
  classList:{toggle(){},add(){},remove(){},contains(){return false;}}, addEventListener(){}, closest(){return null;},
  setAttribute(){}, getAttribute(){ return null; } });
const store = {};
global.document = { activeElement:null, getElementById:id=>store[id]||(store[id]=el(id)),
  querySelectorAll:()=>[], querySelector:()=>null, addEventListener(){}, visibilityState:'hidden' };
global.window = { claude: undefined, addEventListener(){} };
global.localStorage = { _d:{ financeQuoteFetchedAt: String(Date.now()) }, get length(){return Object.keys(this._d).length;},
  key(i){const k=Object.keys(this._d);return i<k.length?k[i]:null;},
  getItem(k){return this._d[k]??null;}, setItem(k,v){this._d[k]=String(v);}, removeItem(k){delete this._d[k];} };
const src = fs.readFileSync(path.join(__dirname, '..', 'docs', 'index.html'), 'utf8');
const appJs = [...src.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]).sort((a, b) => b.length - a.length)[0];
eval(appJs + `;globalThis.A = { emptyState, KNOWN_INSTRUMENTS, defaultTrendParams, uid, computeTrend, trendHistoryGap, mergeHistory, closedRows, twseJson, monthParam,
  trendAlertText, normalize, TwseBlocked, TWSE_STOCK, BACKFILL_MONTHS, PRICE_HIST_KEEP, followSignal, FOLLOW_LEAD_ID };`);

const plain = t => String(t).replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
const STATUS = { HOLD: '續抱(HOLD)', WAIT_RECOVER: '接刀中(WAIT_RECOVER)', WATCH: '觀望(WATCH)' };
const describe = t => t.status === 'WAIT_RECOVER' ? `${STATUS[t.status]},已加碼 ${t.pyramidCount} 層` : STATUS[t.status] || t.status;

const PARAMS_FILE = path.join(__dirname, '..', 'docs', 'signal-params.json');
function readParams(file = PARAMS_FILE){
  try{ return JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch(e){ console.log(`  讀不到 ${path.basename(file)}(${e.message}),用預設的標的跟參數`); return null; }
}
/* 參數檔的一筆 → 標的。沒寫的參數用 app 的預設值(照倍數),再過 app 的 normalize() 防呆(打錯的值換成預設) */
function fromParams(x){
  if (!x || typeof x.id !== 'string' || !x.id) return null;
  const known = A.KNOWN_INSTRUMENTS.find(k => k.id === x.id);
  const leverage = Number(x.leverage) > 0 ? Number(x.leverage) : known ? known.leverage : 2;
  const s = A.emptyState();
  s.instruments = [{ key: A.uid(), id: x.id, name: x.name || (known && known.name) || x.id, leverage, price: 0, shares: 0, auto: true,
    trend: Object.assign(A.defaultTrendParams(leverage), x.trend || {}), priceHistory: [], splits: [], splitsAcked: [] }];
  return A.normalize(s).instruments[0];
}
/* 要檢查的標的。沒有參數檔時:使用者 2026-11 改用 00631L/00685L、停用 00675L,00675L 不檢查(2026-12-23) */
const SKIP = ['00675L'];
function instrumentList(params = readParams()){
  if (params && Array.isArray(params.check)) return params.check.map(fromParams).filter(Boolean);
  const instruments = A.emptyState().instruments.filter(it => it.auto && it.id && !SKIP.includes(it.id));
  // 預設的以外,認得的 2 倍標的(00685L)也檢查,用正2 預設參數
  A.KNOWN_INSTRUMENTS.filter(k => k.leverage === 2 && !SKIP.includes(k.id) && !instruments.some(it => it.id === k.id)).forEach(k => instruments.push({
    key: A.uid(), id: k.id, name: k.name, leverage: 2, price: 0, shares: 0, auto: true,
    trend: A.defaultTrendParams(2), priceHistory: [], splits: [], splitsAcked: [] }));
  return instruments;
}

async function main(){
  const params = readParams();
  const instruments = instrumentList(params);
  const alerts = [], problems = [];
  for (const it of instruments){
    await fetchHistory(it);
    const r = evaluate(it, FAKE);
    if (r.problem) problems.push(r.problem);
    alerts.push(...r.alerts);
  }
  // 先到先轉回(2026-12-23):0050 只拿來當領先指標,不發它自己的訊號
  const lead = leadInstrument(params);
  if (lead){
    await fetchHistory(lead);
    const r = evaluateFollow(instruments, lead);
    if (r.problem) problems.push(r.problem);
    alerts.push(...r.alerts);
  }
  if (FAKE) alerts.forEach(a => { a.title = '[測試] ' + a.title; });
  for (const a of alerts) await notify(a);
  if (!alerts.length) console.log('沒有狀態改變。');
  if (problems.length){
    problems.forEach(p => console.error('✗ ' + p));
    process.exitCode = 1;
  }
}

/* 先到先轉回的領先指標(0050):參數檔的 lead,沒有就用預設 */
function leadInstrument(params){
  if (params && params.lead) return fromParams(params.lead);
  const known = A.KNOWN_INSTRUMENTS.find(k => k.id === A.FOLLOW_LEAD_ID);
  return known ? fromParams({ id: known.id }) : null;
}
/* 跟 app 的 backfillHistory 一樣:逐月往回抓,依序排隊、每次隔 2 秒(twseJson 管) */
async function fetchHistory(it){
  let hist = [], splits = [];
  for (let offset = 0; offset > -A.BACKFILL_MONTHS; offset--){
    try{
      const j = await A.twseJson(A.TWSE_STOCK + encodeURIComponent(it.id) + '&date=' + A.monthParam(offset));
      if (j.stat === 'OK' && Array.isArray(j.data) && j.data.length) hist = A.mergeHistory(hist, A.closedRows(j.data), A.PRICE_HIST_KEEP, splits, it.id);
    }catch(e){
      if (e instanceof A.TwseBlocked) throw e;
      console.log(`  ${it.id} ${A.monthParam(offset)} 抓不到:${e.message}`);
    }
  }
  it.priceHistory = hist; it.splits = splits;
}

/* 先到先轉回:正2 接刀中、0050 今天轉回續抱(昨天算還沒有)→ 通知「可以全進」。規則就是 app 訊號卡那列的 followSignal(),
   只是 app 要打開才看得到。0050 用預設參數;使用者在 app 改過 0050 參數的話以 app 為準 */
function evaluateFollow(list, lead){
  const alerts = [];
  const lt = A.computeTrend(lead);
  if (lt.barsAvailable < lt.barsNeeded || A.trendHistoryGap(lead))
    return { alerts, problem: `${lead.id}:歷史不夠或中間缺一段(${lt.barsAvailable}/${lt.barsNeeded} 天),先到先轉回沒辦法判斷` };
  const lp = A.computeTrend({ ...lead, priceHistory: lead.priceHistory.slice(0, -1) });
  for (const it of list){
    if ((Number(it.leverage) || 1) < 2 || A.trendHistoryGap(it)) continue;
    const t = A.computeTrend(it);
    if (t.lastDate !== lt.lastDate) continue;   // 兩檔最後一天不一樣(有一檔還沒更新),不比
    const p = A.computeTrend({ ...it, priceHistory: it.priceHistory.slice(0, -1) });
    const f = A.followSignal(it, t, lt), fp = A.followSignal(it, p, lp);
    if (!f || f.state !== 'fired' || (fp && fp.state === 'fired')) continue;
    alerts.push({
      title: `🔔 ${lt.lastDate} ${lead.id} 先轉回續抱:${it.id} 可以全進`,
      body: [
        `**${lead.id} ${lt.lastDate}** 轉回續抱(收盤 ${lt.lastClose}),**${it.id}** 還在接刀中(已加碼 ${t.pyramidCount} 層,${t.exitDate} 出場)。`,
        '',
        `照「先到先轉回」:${lead.id} 或 ${it.id} 誰先轉回續抱,就把留著的錢全部進場,不用等 ${it.id} 自己轉回。`
          + `這只是參考,${it.id} 自己的訊號跟曝險卡的金額不變。`,
        '',
        `app:${APP_URL}`,
        '',
        '<sub>GitHub Actions 每天收盤後用預設參數自動算的(scripts/signal-check.js);在 app 裡改過訊號參數的話以 app 為準。</sub>',
      ].join('\n'),
    });
  }
  return { alerts };
}

/* 一檔標的(priceHistory 已經填好)今天要發哪些通知。拆出來是為了測試能直接餵價格歷史(tests/signalcheck.js) */
function evaluate(it, fake = false){
  const alerts = [], hist = it.priceHistory;
  const t = A.computeTrend(it);
  if (t.barsAvailable < t.barsNeeded || A.trendHistoryGap(it))
    return { alerts, problem: `${it.id}:歷史不夠或中間缺一段(${t.barsAvailable}/${t.barsNeeded} 天),訊號不可信` };
  {
    const prev = A.computeTrend({ ...it, priceHistory: hist.slice(0, -1) });
    console.log(`${it.id} ${t.lastDate} 收盤 ${t.lastClose}:${describe(t)}(前一天 ${describe(prev)})`
      + (t.exitLine ? `,出場線 ${t.exitLine.toFixed(2)}、再跌 ${t.cushionPct.toFixed(1)}% 出場` : '')
      + (t.addLine ? `,加碼線 ${t.addLine.toFixed(2)}、再跌 ${t.addPct.toFixed(1)}% 加碼` : '')
      + (t.reboundLine ? `,強反彈線 ${t.reboundLine.toFixed(2)}` : ''));
    const changed = prev.status !== t.status || (t.status === 'WAIT_RECOVER' && prev.pyramidCount !== t.pyramidCount);
    const nearExit = t.status === 'HOLD' && prev.status === 'HOLD' && t.cushionPct != null && t.cushionPct < WARN_PCT
      && !(prev.cushionPct != null && prev.cushionPct < WARN_PCT);
    if (nearExit){
      alerts.push({
        title: `⚠️ ${t.lastDate} ${it.id} 再跌 ${t.cushionPct.toFixed(1)}% 就出場`,
        body: [
          `**${it.id} ${t.lastDate}** 收盤 ${t.lastClose},出場線 ${t.exitLine.toFixed(2)}(快線 ${t.maFast.toFixed(2)} × ${it.trend.exitBuffer}),`
            + `再跌 ${t.cushionPct.toFixed(1)}% 收盤跌破就是出場訊號。`,
          '',
          '還不用動,只是先準備:出場的話正2 要賣多少、賣得的錢要不要還房貸,先在 app 的「正2 曝險目標」卡想好。'
            + '出場線會跟著快線移動,之後真的跌破會再發一次 🔔。',
          '',
          `app:${APP_URL}`,
          '',
          `<sub>續抱中距離出場線掉進 ${WARN_PCT}% 以內的那天發一次;GitHub Actions 用預設參數自動算的(scripts/signal-check.js)。</sub>`,
        ].join('\n'),
      });
    }
    // 接刀中離下一層加碼線掉進 WARN_PCT 以內的那天也預警一次(2026-11-04 使用者要的)。
    // 同一層才比:剛加碼完基準換成新的收盤,加碼線跳回 15% 外,換層那天由 🔔 通知,不另外預警
    const nearAdd = t.status === 'WAIT_RECOVER' && prev.status === 'WAIT_RECOVER' && prev.pyramidCount === t.pyramidCount
      && t.addPct != null && t.addPct < WARN_PCT && !(prev.addPct != null && prev.addPct < WARN_PCT);
    if (nearAdd){
      alerts.push({
        title: `⚠️ ${t.lastDate} ${it.id} 再跌 ${t.addPct.toFixed(1)}% 就加碼第 ${t.pyramidCount + 1} 層`,
        body: [
          `**${it.id} ${t.lastDate}** 收盤 ${t.lastClose},加碼線 ${t.addLine.toFixed(2)}`
            + `(上次出場/加碼收盤 ${t.basePrice} 跟慢線 ${t.maSlow.toFixed(2)} 取低 × ${(1 - it.trend.pyramidGap).toFixed(2)}),`
            + `再跌 ${t.addPct.toFixed(1)}% 收盤跌破就是加碼訊號。`,
          '',
          '還不用動,只是先準備:加碼要買多少、用哪筆錢,先在 app 的「正2 曝險目標」卡看好。真的跌破會再發一次 🔔。',
          '',
          `app:${APP_URL}`,
          '',
          `<sub>接刀中距離下一層加碼線掉進 ${WARN_PCT}% 以內的那天發一次;GitHub Actions 用預設參數自動算的(scripts/signal-check.js)。</sub>`,
        ].join('\n'),
      });
    }
    if (!changed && !fake) return { alerts };
    // 提醒文字用 app 的同一份(trendAlertText),「上次看過的」當成前一天的狀態
    it.trend.lastSeenStatus = fake && !changed ? (t.status === 'HOLD' ? 'WAIT_RECOVER' : 'HOLD') : prev.status;
    it.trend.lastSeenLayers = prev.pyramidCount;
    const a = A.trendAlertText(t, it, 'any');   // 這裡不知道使用者的曝險模式,只叫人看卡片
    alerts.push({
      title: `🔔 ${t.lastDate} ${plain(a.title)}`,
      body: [
        `**${it.id} ${t.lastDate}**:${describe(prev)} → **${describe(t)}**`,
        '',
        `收盤 ${t.lastClose}、快線 ${t.maFast.toFixed(2)}、慢線 ${t.maSlow.toFixed(2)}` + (t.exitLine ? `、出場線 ${t.exitLine.toFixed(2)}` : ''),
        '',
        plain(a.body),
        '',
        `打開 app 看金額、按「知道了」:${APP_URL}`,
        '',
        '<sub>GitHub Actions 每天收盤後用預設參數自動算的(scripts/signal-check.js);在 app 裡改過訊號參數的話以 app 為準。</sub>',
      ].join('\n'),
    });
  }
  return { alerts };
}

async function notify(a){
  console.log('\n' + a.title + '\n' + a.body);
  if (DRY) return;
  const repo = process.env.GITHUB_REPOSITORY, token = process.env.GITHUB_TOKEN;
  if (!repo || !token) throw new Error('沒有 GITHUB_REPOSITORY / GITHUB_TOKEN(本機試跑請加 --dry)');
  const api = (p, opt = {}) => fetch('https://api.github.com/repos/' + repo + p, { ...opt, headers: {
    Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json' } });
  // 同一個標題(含日期)開過就不再開:連假期間每天跑、一天跑兩次都不會重複通知。
  // 不用 creator 篩選:機器人帳號在 REST 參數裡怎麼寫沒驗證過,寫錯會查到空清單、每次都重開;標題帶日期跟 emoji,不會撞到自己開的。
  // 查不到就報錯不開(排程失敗 GitHub 會寄通知),不能當成「沒開過」
  const res = await api('/issues?state=all&per_page=100&sort=created&direction=desc');
  if (!res.ok) throw new Error('查詢已開的 issue 失敗:HTTP ' + res.status + ' ' + await res.text());
  const seen = (await res.json()).map(x => x.title);
  if (seen.includes(a.title)){ console.log('(已經通知過,略過)'); return; }
  const owner = repo.split('/')[0];
  const r = await api('/issues', { method: 'POST', body: JSON.stringify({ title: a.title, body: a.body + `\n\n@${owner}` }) });
  if (!r.ok) throw new Error('開 issue 失敗:HTTP ' + r.status + ' ' + await r.text());
  console.log('已開 issue:' + (await r.json()).html_url);
}

if (require.main === module) main().catch(e => { console.error('✗ ' + (e && e.message || e)); process.exitCode = 1; });
else module.exports = { evaluate, evaluateFollow, instrumentList, leadInstrument, readParams, notify, A, WARN_PCT };
