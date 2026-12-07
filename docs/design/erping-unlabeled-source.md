# 二坪山無字插畫來源（暫用草稿）

- 網站目前暫用 `app/public/assets/erping-unlabeled-draft.webp`（1369 × 1149，約 282 KB），2026-12-07 由母檔 `docs/design/erping-unlabeled-draft.png`（約 2.7 MB，與本機 `.local/erping-unlabeled-draft.png` 位元相同）以 sharp 轉出（WebP quality 88、effort 6，同尺寸）。母檔不放進 `app/public`，本機原檔保留不刪。
- 這張草稿的產生方式與來源沒有留下紀錄。2026-11-12 使用者判定此圖有問題，須重製或重新去字；在新底圖到位前依使用者決定先暫用，以便放置熱區與驗證二坪山功能（ADR-043）。
- 構圖與使用者提供的二坪山標註參考圖（含館名、棟別代碼與圖例的校園插畫）一致；熱區依參考圖目視對照放在本草稿上，全部為插畫草稿位置，不供導航。
- 換成新底圖時：若構圖不變只需更新 `data/illustration-erping.json` 的 `image`、`width`、`height`；構圖改變則須依新圖重新放置所有熱區。
- 新底圖到位時同樣轉成 WebP 再放進 `app/public/assets/`。
