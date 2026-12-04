# 資料與相依套件來源

- 原始圖資：啟動包 `data/bootstrap/map.osm`。衍生輪廓預覽顯示 **© OpenStreetMap contributors**，連至 [OpenStreetMap copyright](https://www.openstreetmap.org/copyright)。選用路線見 ADR-022；本機快照不自動連線更新 OSM。
- 名錄及樓層：使用者提供的 `data/floors.json`。保持來源內容，不將名錄最高樓層當成總樓層。
- 程式依賴：React／React DOM、Vite、TypeScript、proj4js、fast-xml-parser、tsx；精確版本與完整依賴由 `package.json`、`pnpm-lock.yaml` 記錄，各套件附帶其原有授權。
- 實作參考：[Vite 官方入門](https://vite.dev/guide/)、[React useSyncExternalStore](https://react.dev/reference/react/useSyncExternalStore)、[Proj4js 官方文件](https://proj4js.org/)。

本檔為來源盤點，未授權將校內自有資料上傳公開 OSM；正式公開交付仍須依選定資料來源檢查適用義務。
