/* 收盤後自動檢查(scripts/signal-check.js)的判斷,不連網:餵一段假的價格歷史,一天一天往後推,
   看通知發的時機——快到出場線先預警一次、跌破出場線發 🔔、同一段不重複預警。 */
const { evaluate, evaluateFollow, instrumentList, leadInstrument, readParams, notify, A, WARN_PCT } = require('../scripts/signal-check.js');

const bugs = [];
const must = (cond, msg) => { if (!cond) bugs.push(msg); };

// 平日的日期
const days = [];
for (const d = new Date('2025-01-02T00:00:00'); days.length < 420; d.setDate(d.getDate() + 1)){
  if (d.getDay() !== 0 && d.getDay() !== 6) days.push(d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'));
}
// 300 天緩漲,之後每天跌 0.6%,中間反彈一段(離開預警範圍再回來,要再發一次)
const closes = [];
let px = 10;
for (let i = 0; i < 420; i++){
  if (i < 300) px *= 1.004;
  else if (i >= 318 && i < 326) px *= 1.012;
  else px *= 0.994;
  closes.push(Math.round(px * 100) / 100);
}
const it = A.emptyState().instruments.find(x => x.id === '00631L');
const sent = [];
const log = console.log; console.log = () => {};   // evaluate 每天會印一行狀態,這裡不需要
for (let n = 250; n <= 420; n++){
  it.priceHistory = days.slice(0, n).map((d, i) => ({ d, c: closes[i] }));
  it.trend.lastSeenStatus = ''; it.trend.lastSeenLayers = -1;
  const r = evaluate(it);
  if (r.problem) bugs.push('不該有問題:' + r.problem);
  r.alerts.forEach(a => sent.push({ n, title: a.title }));
}
console.log = log;
sent.forEach(x => console.log('  ' + x.title));
const warns = sent.filter(x => x.title.startsWith('⚠️') && /就出場/.test(x.title)), exits = sent.filter(x => /跌破出場線/.test(x.title));
must(exits.length >= 1, '要發跌破出場線的 🔔');
must(warns.length >= 1 && warns[0].n < exits[0].n, '預警要在跌破之前');
must(warns.every(w => { const m = w.title.match(/再跌 ([\d.]+)%/); return m && Number(m[1]) < WARN_PCT; }), `預警時要在 ${WARN_PCT}% 以內`);
// 每一次預警的前一天都不在範圍內(同一段不天天發)
const warnDays = new Set(warns.map(w => w.n));
must(![...warnDays].some(n => warnDays.has(n - 1)), '連續兩天都預警了');
// 接刀中快到下一層加碼線:預警在加碼 🔔 之前、在範圍內、同一段不連兩天
const addWarns = sent.filter(x => x.title.startsWith('⚠️') && /就加碼/.test(x.title)), adds = sent.filter(x => /加碼第/.test(x.title) && x.title.startsWith('🔔'));
must(adds.length >= 1, '這段假歷史出場後一路跌,要發加碼的 🔔');
must(addWarns.length >= 1 && addWarns[0].n < adds[0].n, '加碼預警要在加碼之前:' + JSON.stringify(addWarns.concat(adds)));
must(addWarns.every(w => { const m = w.title.match(/再跌 ([\d.]+)%/); return m && Number(m[1]) < WARN_PCT; }), `加碼預警時要在 ${WARN_PCT}% 以內`);
const addWarnDays = new Set(addWarns.map(w => w.n));
must(![...addWarnDays].some(n => addWarnDays.has(n - 1)), '加碼預警連續兩天都發了');
// 卡片顯示的加碼線/強反彈線(用今天的均線估明天)要對得上隔天真的發生的事:跌破加碼線那天加碼、沒跌破的不加碼
{
  let miss = [];
  for (let n = 300; n < 420; n++){
    const t0 = A.computeTrend({ ...it, priceHistory: days.slice(0, n).map((d, i) => ({ d, c: closes[i] })) });
    const t1 = A.computeTrend({ ...it, priceHistory: days.slice(0, n + 1).map((d, i) => ({ d, c: closes[i] })) });
    if (t0.status !== 'WAIT_RECOVER' || t1.status !== 'WAIT_RECOVER' || t0.addLine == null) continue;
    const c = closes[n], added = t1.pyramidCount > t0.pyramidCount;
    // 慢線一天會動一點,離線 0.5% 以內的不算
    if (Math.abs(c / t0.addLine - 1) > 0.005 && added !== (c < t0.addLine)) miss.push(days[n] + ' 收 ' + c + ' 線 ' + t0.addLine.toFixed(2) + (added ? ' 加碼了' : ' 沒加碼'));
  }
  must(!miss.length, '加碼線跟隔天的結果對不上:' + miss.slice(0, 3).join('、'));
  const t = A.computeTrend({ ...it, priceHistory: days.slice(0, 360).map((d, i) => ({ d, c: closes[i] })) });
  must(t.status === 'HOLD' || (t.reboundLine > 0 && t.reboundPct != null && typeof t.aboveFast === 'boolean' && typeof t.slopeOk === 'boolean'), '接刀中要有強反彈線跟站穩條件');
}
must(new Set(sent.map(x => x.title)).size === sent.length, '標題重複(同一天同一件事只能一個標題)');

// 開 issue(假的 GitHub API):同標題開過就不開;查已開的 issue 失敗時要報錯、不能當成沒開過而重複開。
// 以前用 creator=app/github-actions 篩選,參數格式沒驗證過,查到空清單的話 15:30、19:30 兩次排程會各開一個
async function testNotify(){
  process.env.GITHUB_REPOSITORY = 'owner/repo'; process.env.GITHUB_TOKEN = 'x';
  const realFetch = global.fetch, realLog = console.log;
  let issues = [], posted = [], listOk = true, listUrl = '';
  global.fetch = async (url, opt = {}) => {
    if ((opt.method || 'GET') === 'GET'){
      listUrl = url;
      return listOk ? { ok: true, json: async () => issues.map(t => ({ title: t })) } : { ok: false, status: 502, text: async () => 'bad gateway' };
    }
    const body = JSON.parse(opt.body); posted.push(body.title); issues.unshift(body.title);
    return { ok: true, json: async () => ({ html_url: 'https://github.com/owner/repo/issues/' + posted.length }) };
  };
  console.log = () => {};
  try{
    const a = { title: '🔔 2026-10-09 00631L 跌破出場線', body: 'x' };
    await notify(a);
    await notify(a);                                   // 同一天第二次排程
    must(posted.length === 1, `同標題第二次不能再開,開了 ${posted.length} 個`);
    must(!/creator=/.test(listUrl), '查已開的 issue 不能靠 creator 篩選(格式沒驗證過,查空就會重開):' + listUrl);
    listOk = false;
    let threw = false;
    try{ await notify({ title: '🔔 2026-10-10 00631L 轉回續抱', body: 'x' }); }catch(e){ threw = true; }
    must(threw && posted.length === 1, '查已開的 issue 失敗時要報錯、不能開(不然可能重複開)');
  }finally{ global.fetch = realFetch; console.log = realLog; }
}

// 檢查的標的:00631L、00685L,不檢查使用者不用的 00675L(通知會跟另外兩檔重複)
{
  const ids = instrumentList().map(x => x.id).sort().join(',');
  must(ids === '00631L,00685L', '要檢查 00631L、00685L,不檢查 00675L:' + ids);
  must(instrumentList(null).map(x => x.id).sort().join() === '00631L,00685L', '沒有參數檔時也是這兩檔');
}

// 參數檔(docs/signal-params.json):照檔案的標的跟參數,沒寫的用預設、亂寫的被 normalize 換成預設
{
  const p = { check: [{ id: '00631L', trend: { maFast: 150, exitBuffer: -1 } }, { id: '' }, { id: '00675L' }], lead: { id: '0050', trend: { maFast: 90 } } };
  const list = instrumentList(p);
  must(list.map(x => x.id).join() === '00631L,00675L', '照檔案的標的(沒代號的跳過):' + list.map(x => x.id).join());
  must(list[0].trend.maFast === 150 && list[0].trend.exitBuffer === 0.9 && list[0].trend.maSlow === 240 && list[0].leverage === 2, '照檔案的參數、沒寫的用預設、亂寫的換預設:' + JSON.stringify(list[0].trend));
  must(list[1].name === '富邦臺灣加權正2' && list[1].leverage === 2, '認得的代號帶名稱、倍數');
  const lead = leadInstrument(p);
  must(lead.id === '0050' && lead.leverage === 1 && lead.trend.maFast === 90 && lead.trend.exitBuffer === 0.925, '領先指標照檔案、1 倍預設:' + JSON.stringify(lead.trend));
  must(leadInstrument(null).id === '0050', '沒有參數檔時領先指標是 0050');
  const real = readParams();
  must(real && real.check.length === 2, 'repo 裡的參數檔讀得到');
  const quiet = console.log; console.log = () => {};
  must(readParams(__dirname + '/no-such-file.json') === null, '讀不到參數檔回 null(退回預設)');
  console.log = quiet;
}

// 先到先轉回:正2 接刀中、0050 後段強反彈先轉回續抱 → 那天通知一次「可以全進」,之後不重複
{
  const it2 = A.emptyState().instruments.find(x => x.id === '00631L');
  const lead = { key: 'l', id: '0050', name: '元大台灣50', leverage: 1, price: 0, shares: 0, auto: true,
    trend: A.defaultTrendParams(1), priceHistory: [], splits: [], splitsAcked: [] };
  const lc = closes.map((c, i) => i < 380 ? c : Math.round(closes[379] * Math.pow(1.08, Math.min(i - 379, 6)) * 100) / 100);
  const got = [];
  const log2 = console.log; console.log = () => {};
  for (let n = 250; n <= 420; n++){
    it2.priceHistory = days.slice(0, n).map((d, i) => ({ d, c: closes[i] }));
    lead.priceHistory = days.slice(0, n).map((d, i) => ({ d, c: lc[i] }));
    const r = evaluateFollow([it2], lead);
    if (r.problem) bugs.push('先到先轉回不該有問題:' + r.problem);
    r.alerts.forEach(a => got.push({ n, title: a.title }));
  }
  console.log = log2;
  got.forEach(x => console.log('  ' + x.title));
  const lt = A.computeTrend({ ...lead, priceHistory: days.map((d, i) => ({ d, c: lc[i] })) });
  const t2 = A.computeTrend({ ...it2, priceHistory: days.map((d, i) => ({ d, c: closes[i] })) });
  must(lt.status === 'HOLD' && t2.status === 'WAIT_RECOVER' && lt.recoverDate > t2.exitDate, '測試前提:0050 在正2 出場後轉回、正2 還在接刀');
  must(got.length === 1 && /0050 先轉回續抱:00631L 可以全進/.test(got[0].title) && got[0].title.includes(lt.recoverDate),
    '0050 轉回那天要通知一次:' + JSON.stringify(got));
  // 0050 跟正2 一起跌、沒轉回:不通知
  const quiet = [];
  console.log = () => {};
  for (let n = 330; n <= 420; n += 5){
    it2.priceHistory = days.slice(0, n).map((d, i) => ({ d, c: closes[i] }));
    lead.priceHistory = days.slice(0, n).map((d, i) => ({ d, c: closes[i] }));
    quiet.push(...evaluateFollow([it2], lead).alerts);
  }
  console.log = log2;
  must(!quiet.length, '0050 沒轉回不能通知:' + JSON.stringify(quiet.map(a => a.title)));
}

testNotify().catch(e => bugs.push('notify 測試丟例外:' + e.message)).then(() => {
  if (bugs.length){
    console.log('\n發現 ' + bugs.length + ' 個問題:');
    bugs.forEach(b => console.log('  ✗ ' + b));
    process.exitCode = 1;
  }else console.log('\n沒有發現問題');
});
