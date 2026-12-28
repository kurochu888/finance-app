#!/usr/bin/env bash
# 跑完整測試。改完 app.template.html 之後先 python3 build.py 再跑這個。
set -u
set -o pipefail   # 下面有些測試接 | tail 截短輸出,不加這個的話測試失敗的結束碼會被 tail 吃掉
cd "$(dirname "$0")"
fail=0

# longrun.js 一個就要約 8 分鐘,一開始就在背景跑,最後再收結果;其他測試同時跑,整個 run.sh 從約 12 分鐘縮成約 longrun 那麼久
longrun_out=$(mktemp)
( node longrun.js > "$longrun_out" 2>&1; echo "LONGRUN_EXIT=$?" >> "$longrun_out" ) &
longrun_pid=$!
trap 'kill $longrun_pid 2>/dev/null; rm -f "$longrun_out"' EXIT

echo "=== 功能測試(三個版本) ==="
for f in ../finance_app.html ../finance_app_artifact.html ../docs/index.html; do
  printf '%-28s ' "${f#../}"
  if SMOKE_FILE="$f" node smoke.js >/dev/null 2>&1; then echo OK; else echo FAIL; fail=1; SMOKE_FILE="$f" node smoke.js 2>&1 | grep -E '^Error' | head -1; fi
done

echo
echo "=== 均線趨勢訊號(computeTrend) ==="
node trend.js || fail=1
echo
echo "=== 均線策略回測(runBacktest) ==="
node backtest.js || fail=1
echo
echo "=== 加權指數模擬正2(可拆) ==="
node indexsim.js | tail -1 || fail=1
echo
echo "=== 證交所網址不回應時逾時、不卡住後面的請求 ==="
node twsehang.js || fail=1
echo
echo "=== 漏抓的收盤價(跨月、還沒公布)、🔔 說明 ==="
node missingdays.js || fail=1
echo
echo "=== 新版提示(checkForUpdate) ==="
node update.js || fail=1
echo
echo "=== 資產/負債細項每月留存 ==="
node items.js || fail=1
echo
echo "=== 房貸還款(理財型每月還本、一般型本利攤還) ==="
node loans.js || fail=1
echo
echo "=== 跨年(年度總結、快照、1 月扣款) ==="
node newyear.js || fail=1
node repayrule.js || fail=1
node repayrule.js stuck || fail=1
node legacyinterest.js || fail=1
node legacyinterest.js boot || fail=1
echo
echo "=== 計算正確性(隨機 400 組:會計恆等式、XIRR 是真的解、同日買賣順序) ==="
node semantic.js || fail=1
echo
echo "=== 整張卡片收合 ==="
node cardfold.js || fail=1
echo
echo "=== 固定收支範本 ==="
node templates.js || fail=1
echo
echo "=== 股票分頁(台股 + 美股、匯率、報價) ==="
node stocks.js || fail=1
node stockday.js || fail=1
echo
echo "=== 槓桿頁「今天要做什麼」 ==="
node todo.js || fail=1
echo
echo "=== 房貸買進自動記動用、隱藏金額、年度總結 ==="
node extras.js || fail=1
echo
echo "=== 停用標的(不抓報價、不看訊號,紀錄留著) ==="
node instoff.js || fail=1
echo
echo "=== 診斷報告(紀錄、金額遮罩、健康檢查) ==="
node diag.js || fail=1
echo
echo "=== 證交所休市日(交割日、收盤價是不是舊的) ==="
node holidays.js || fail=1
echo
echo "=== 收盤後自動檢查訊號(不連網) ==="
node signalcheck.js || fail=1
echo
echo "=== 照建議實際操作再重算(曝險目標) ==="
node oracle.js || fail=1
echo
echo "=== 照策略嚴格執行 1000 天(提醒不漏、照卡片做完回到目標) ==="
node execution.js || fail=1
echo
echo "=== 手機放在背景,隔天切回來 ==="
node foreground.js || fail=1
echo
echo "=== 瀏覽器空間快滿 ==="
node storage.js || fail=1
echo
echo "=== 隨機操作壓力測試(4 組 × 800 步,第 4 組從接刀中 + 自有資金模式開始) ==="
node fuzz.js 800 || fail=1
echo
echo "=== 邊界情況 ==="
node hunt.js || fail=1
echo
echo "=== 壞掉的匯入資料(型別錯亂隨機 2 組 × 150) ==="
node malformed.js || fail=1
echo
echo "=== 圖表(各種資料形狀與點擊) ==="
node charts.js | tail -3 || fail=1
echo
echo "=== 雲端同步(假後端) ==="
node cloud.js | tail -3 || fail=1
echo
echo "=== 刪除紀錄(兩台裝置固定情境) ==="
node tombs.js || fail=1
echo
echo "=== 兩台裝置隨機同步(6 組) ==="
node twodevice.js 6 | tail -1 || fail=1
echo
echo "=== 離線時記的帳,關掉再打開 ==="
node offline.js | tail -1 || fail=1
echo
echo "=== 說明頁與程式是否一致 ==="
node help.js | tail -2 || fail=1
echo
echo "=== id 與樣板完整性 ==="
node ids.js | tail -2 || fail=1
echo
echo "=== 15 年長期使用(一開始就在背景跑) ==="
wait $longrun_pid
grep -v '^LONGRUN_EXIT=' "$longrun_out" | tail -10
grep -q '^LONGRUN_EXIT=0$' "$longrun_out" || fail=1

exit $fail
