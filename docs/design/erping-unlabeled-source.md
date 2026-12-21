# 二坪山無字插畫來源（暫用草稿）

- 網站目前暫用 `app/public/assets/erping-unlabeled-draft.png`（1369 × 1149，約 2.7 MB），複製自本機 `.local/erping-unlabeled-draft.png`；本機原檔保留不刪。
- 這張草稿的產生方式與來源沒有留下紀錄。2026-11-12 使用者判定此圖有問題，須重製或重新去字；在新底圖到位前依使用者決定先暫用，以便放置熱區與驗證二坪山功能（ADR-043）。
- 構圖與使用者提供的二坪山標註參考圖（含館名、棟別代碼與圖例的校園插畫）一致；熱區依參考圖目視對照放在本草稿上，全部為插畫草稿位置，不供導航。
- 換成新底圖時：若構圖不變只需更新 `data/illustration-erping.json` 的 `image`、`width`、`height`；構圖改變則須依新圖重新放置所有熱區。
- 原暫用母檔 `app/public/assets/erping-unlabeled-draft.png` 與舊版 `erping-unlabeled-draft.webp` 保留於同目錄，不可刪。

## 擴邊出血改善版（2026-12-13）

- 改善原草稿左下純白切角、硬邊裁切、無 `bounds` 取景範圍與高飽和深綠林木色調偏重等問題，比照八甲 `bajia-bleed.webp` 規格製作：將原圖 `1369×1149` 置中於 `2600×2600` 畫布（偏移 `+520, +726`），以 AI 外繪四周苗栗山林梯田與延伸西北幹線／東南山路，並填補左下白邊。
- 將原始無損 `erping-unlabeled-draft.png` 柔和調色至與八甲一致的水彩鼠尾草綠調性，再透過有機羽化遮罩原尺寸合成回中心，確保所有既有建物、跑道、球場與內部道路像素零變形、零位移。
- 產出 `app/public/assets/erping-bleed.webp`（2600×2600，WebP quality 86 / method 6，約 424 KB）；最外 56px 柔和過渡至 `#e6ede0`，與 `.illustration-stage` 背景無縫銜接，寬屏桌機與直屏手機皆不露硬邊。
- `data/illustration-erping.json` 以 `bounds: [720, 726, 1860, 1875]` 標出核心校區取景範圍，28 個熱區座標以線性公式 `(x * 1369 + 520) / 2600`、`(y * 1149 + 726) / 2600` 精確換算。

