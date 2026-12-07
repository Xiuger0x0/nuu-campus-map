# 開發入口

先閱讀 `AGENT.md`、`docs/目前狀態與開發入口.md`、`docs/ADR-決策日誌.md`；`docs/Phase1-交付與驗收.md`是歷史階段驗收，不能替代現況文件。

- 公開git repo；`main`通過檢查後自動發布GitHub Pages預覽（ADR-046），尚未正式上線，不上傳公開OSM。
- 最新ADR優先。ADR-045起專案為純2D：網站主程式是2D插畫與熱區，3D原型、GIS證據與場景文件已封存於repo外，不依舊文件自動恢復。
- React＋框架中立store、Data-as-Code、v1八甲。搜尋／樓層／服務透過dataProvider；不可用名稱推算幾何ref或虛構位置。
- 原始OSM（`data/bootstrap/`）保留凍結快照；正式網站打包不依賴OSM。
- 執行 `pnpm run check`；release目前仍應BLOCK。不能只靠網站build判定資料已核實。
- `app/public/data/`、`dist/`不手改。資料正本、工作副本、快取與衍生物的區分見 `docs/文件索引與資料生命週期.md`。
- 不使用啟動包的其他工具署名範本冒充作者；只有實際提交時才按實際貢獻署名。
