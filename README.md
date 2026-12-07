# 國立聯合大學校園導覽

2D插畫導覽網站（八甲、二坪山）：插畫與互動熱區、搜尋、名錄與班車資訊。依 ADR-045、ADR-046，3D原型已移出專案；`main`通過檢查後自動發布 GitHub Pages 預覽版（資料尚未核實，不供導航）。即時公車預設停用，不回寫公開OSM。

先讀 [目前狀態與開發入口](docs/目前狀態與開發入口.md)，再看 [文件索引與資料生命週期](docs/文件索引與資料生命週期.md)。決策依 [ADR](docs/ADR-決策日誌.md)，代理工作守則見 [AGENT.md](AGENT.md)。

## 本機操作

需要 Node.js >=22.12、pnpm 11.19.0；套件版本由鎖檔固定。先執行 `pnpm install --frozen-lockfile`。

| 用途 | 指令 | 入口／結果 |
|---|---|---|
| 2D導覽主程式 | `pnpm run dev` | 依Vite終端輸出的實際網址 |
| 名錄維護工作台 | `pnpm run data:edit` | `http://127.0.0.1:5174/` |
| 專案檢查 | `pnpm run check` | 資料驗證、程式格式、單元測試、型別與網站建置 |
| 程式格式化 | `pnpm run format` | Prettier；只動 `app/src`、`tools`、`tests`、`e2e` 的程式與樣式 |
| 瀏覽器測試 | `pnpm run e2e` | 正式建置上跑手機390 px與桌面冒煙、axe無障礙檢查；用本機已安裝的Chrome |
| 正式資料閘門 | `node tools/validate-data.mjs --release` | 純2D條件（ADR-047）：定稿底圖、熱區全部人工確認、每棟建築有熱區；目前BLOCK |

## 資料原則

- 搜尋、樓層及服務使用明確資料與dataProvider，不由名稱猜測坐標或ref。
- 名錄等資料依校方來源更新 `data/*.json`，以 `pnpm run check` 把關（ADR-044）。
- `app/public/data/`、`dist/` 不手改；來源資料修改後由對應工具重建。`.local/` 不入庫，其中使用者草稿不可當垃圾刪除。

舊啟動包、舊代理守則及舊工具說明留存於 `docs/history/`，不適用於目前開發。3D原型、GIS證據與舊場景文件已封存於repo外（見ADR-045）。
