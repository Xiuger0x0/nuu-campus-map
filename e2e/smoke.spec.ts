import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

// button：校區按鈕的無障礙名稱（可見「八甲」＋螢幕閱讀器補「校區」）
const campuses = [
  { id: 'bajia', label: '八甲校區', button: /^八甲\s*校區$/ },
  { id: 'erping', label: '二坪山校區', button: /^二坪\s*山校區$/ },
] as const;

/** 收集頁面錯誤與 console error；即時公車在 preview 沒有本機轉送，/api/ 的失敗不算。 */
function collectErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => {
    if (message.type() === 'error' && !/api\/bus-live|Failed to load resource/.test(message.text()))
      errors.push(message.text());
  });
  page.on('response', response => {
    const url = response.url();
    if (response.status() >= 400 && !url.includes('/api/')) errors.push(`${response.status()} ${url}`);
  });
  return errors;
}

for (const campus of campuses) {
  for (const view of ['map', 'list'] as const) {
    test(`${campus.label}・${view === 'map' ? '地圖' : '清單'}：載入無錯誤、不橫向溢出、無嚴重無障礙問題`, async ({
      page,
    }) => {
      const errors = collectErrors(page);
      await page.goto(`/?campus=${campus.id}&view=${view}`);
      await expect(page).toHaveTitle(new RegExp(campus.label));
      await expect(page.getByRole('radio', { name: campus.button })).toBeChecked();
      await page.waitForLoadState('networkidle');

      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow, '頁面不可橫向捲動').toBeLessThanOrEqual(1);

      const { violations } = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .analyze();
      const serious = violations
        .filter(v => v.impact === 'serious' || v.impact === 'critical')
        .map(v => `${v.id}（${v.nodes.length}）：${v.help}`);
      expect(serious, '嚴重／重大無障礙問題').toEqual([]);
      expect(errors).toEqual([]);
    });
  }
}

test('搜尋圖書館：清單出現圖書館並可開啟詳情', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/?campus=bajia&view=list');
  // 手機的搜尋欄平常收起，要先點頂部列的放大鏡
  const trigger = page.locator('.search-trigger');
  if (await trigger.isVisible()) await trigger.click();
  const search = page.getByRole('combobox', { name: /搜尋/ });
  await search.fill('圖書館');
  await search.press('Enter');
  const result = page.getByRole('button', { name: /圖書館/ }).first();
  await expect(result).toBeVisible();
  await result.click();
  await expect(page.getByRole('heading', { name: /圖書館/ }).first()).toBeVisible();
  expect(errors).toEqual([]);
});

// UI 瑕疵盤點 U1–U3 的回歸測試（docs/UI瑕疵盤點-20261207.md）
test.describe('詳情與搜尋的互動', () => {
  test('U2 返回鍵只關詳情，留在原本的清單', async ({ page }) => {
    await page.goto('/?campus=bajia&view=list');
    await page.locator('.result-card').first().click();
    await expect(page).toHaveURL(/poi=/);
    await page.goBack();
    await expect(page).not.toHaveURL(/poi=/);
    await expect(page).toHaveURL(/view=list/);
    await expect(page.locator('.result-card').first()).toBeVisible();
    // 用關閉鈕關詳情後，返回鍵不該又打開它
    await page.locator('.result-card').first().click();
    await page.getByRole('button', { name: '關閉地點詳情' }).click();
    await expect(page).not.toHaveURL(/poi=/);
  });

  test('U1 手機清單的全屏詳情：關閉鈕與拉把點得到', async ({ page }, info) => {
    test.skip(info.project.name !== 'mobile', '只有手機有抽屜');
    await page.goto('/?campus=bajia&view=list&poi=BJ-A1');
    const handle = page.locator('.sheet-handle');
    await handle.click();
    await handle.click();
    await expect(page.locator('.detail-panel.sheet-2')).toBeVisible();
    await page.waitForTimeout(400); // 等抽屜高度動畫結束
    const hits = await page.evaluate(() =>
      ['.place-close', '.sheet-handle'].map(sel => {
        const r = document.querySelector(sel)!.getBoundingClientRect();
        return !!document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.closest(sel);
      }),
    );
    expect(hits).toEqual([true, true]);
    await page.getByRole('button', { name: '關閉地點詳情' }).click();
    await expect(page).not.toHaveURL(/poi=/);
  });

  test('U3 手機收起的搜尋欄不能被聚焦；點放大鏡才展開並聚焦', async ({ page }, info) => {
    test.skip(info.project.name !== 'mobile', '桌面搜尋欄一直展開');
    await page.goto('/?campus=bajia&view=map');
    await expect(page.locator('form.search-form')).toHaveAttribute('inert', '');
    for (let i = 0; i < 12; i++) {
      await page.keyboard.press('Tab');
      expect(await page.evaluate(() => document.activeElement?.id)).not.toBe('campus-search');
    }
    await page.getByRole('button', { name: '搜尋', exact: true }).first().click();
    await expect(page.locator('#campus-search')).toBeFocused();
    await expect(page.locator('form.search-form')).not.toHaveAttribute('inert');
    await page.getByRole('button', { name: '收起搜尋' }).click();
    await expect(page.locator('form.search-form')).toHaveAttribute('inert', '');
  });
});

// 搜尋改用 React Aria ComboBox（U9 與鍵盤操作）
test.describe('搜尋建議', () => {
  async function openSearchBox(page: Page) {
    const trigger = page.locator('.search-trigger');
    if (await trigger.isVisible()) await trigger.click();
    else await page.locator('#campus-search').click();
    return page.getByRole('combobox', { name: /搜尋/ });
  }

  test('方向鍵移到第二筆、Enter 開啟那一筆；Escape 只關清單不清字', async ({ page }) => {
    await page.goto('/?campus=bajia&view=map');
    const box = await openSearchBox(page);
    await box.fill('圖');
    await expect(page.getByRole('listbox')).toBeVisible();
    await box.press('ArrowDown');
    await box.press('Escape');
    await expect(page.getByRole('listbox')).toBeHidden();
    await expect(box).toHaveValue('圖');
    await box.press('ArrowDown');
    await box.press('ArrowDown');
    const option = page.locator(`#${await box.getAttribute('aria-activedescendant')}`);
    // 選項 id 形如 s-1-result-BJ-BUS-2，最後是地點代碼
    const ref = (await option.getAttribute('data-key'))!.split('-').slice(3).join('-');
    await box.press('Enter');
    await expect(page).toHaveURL(new RegExp(`poi=${ref}`));
  });

  test('空白時列出常用地點，可用方向鍵選', async ({ page }) => {
    await page.goto('/?campus=bajia&view=map');
    await openSearchBox(page);
    await expect(page.getByRole('option').first()).toBeVisible();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/poi=/);
  });

  test('U9 點地圖空白處，建議清單收起', async ({ page }, info) => {
    test.skip(info.project.name === 'mobile', '手機展開搜尋時地圖被遮罩蓋住，點遮罩即收起');
    await page.goto('/?campus=bajia&view=map');
    const box = await openSearchBox(page);
    await box.fill('圖');
    await expect(page.getByRole('listbox')).toBeVisible();
    await page.locator('.illustration-stage').click({ position: { x: 8, y: 300 } });
    await expect(page.getByRole('listbox')).toBeHidden();
  });
});

// 改用 HeroUI 的元件
test.describe('HeroUI 元件', () => {
  test('U7 來源聲明：Escape 與點外面都能關，關閉後焦點回到按鈕', async ({ page }) => {
    await page.goto('/?campus=bajia&view=map');
    const trigger = page.locator('.credits-trigger');
    await trigger.click();
    const dialog = page.getByRole('dialog', { name: '圖像與資料聲明' });
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(trigger).toBeFocused();
    await trigger.click();
    await expect(dialog).toBeVisible();
    await page.mouse.click(640, 120);
    await expect(dialog).toBeHidden();
  });

  test('詳情的「其他資訊」與完整時刻表：按標題展開、狀態有標示、展開後無嚴重無障礙問題', async ({ page }) => {
    await page.goto('/?campus=bajia&view=list&poi=BJ-BUS-1');
    const more = page.getByRole('button', { name: '其他資訊' });
    await expect(more).toHaveAttribute('aria-expanded', 'false');
    await more.click();
    await expect(more).toHaveAttribute('aria-expanded', 'true');
    const full = page.getByRole('button', { name: /完整時刻表/ });
    await full.click();
    await expect(full).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('.bus-full table')).toBeVisible();
    const { violations } = await new AxeBuilder({ page })
      .include('.detail-panel')
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze();
    expect(violations.filter(v => v.impact === 'serious' || v.impact === 'critical').map(v => v.id)).toEqual([]);
  });

  test('清單／地圖切換是單選群組，選中的那一個有標示', async ({ page }) => {
    await page.goto('/?campus=bajia&view=map');
    const group = page.getByRole('radiogroup', { name: '檢視方式' });
    await expect(group.getByRole('radio', { name: '地圖' })).toBeChecked();
    await group.getByRole('radio', { name: '清單' }).click();
    await expect(page).toHaveURL(/view=list/);
    await expect(group.getByRole('radio', { name: '清單' })).toBeChecked();
  });
});

test('分類篩選：選一類只留該類，再按一次回到全部', async ({ page }) => {
  await page.goto('/?campus=bajia&view=list');
  const toolbar = page.getByRole('toolbar', { name: '地點分類' });
  // 名錄載入完才數，否則可能數到 0
  await expect(page.locator('.result-card').first()).toBeVisible();
  const all = await page.locator('.result-card').count();
  const admin = toolbar.getByRole('button', { name: '行政單位' });
  await admin.click();
  await expect(admin).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => page.locator('.result-card').count()).toBeLessThan(all);
  await toolbar.getByRole('button', { name: '其他' }).click();
  await expect(admin).toHaveAttribute('aria-pressed', 'false');
  await toolbar.getByRole('button', { name: '其他' }).click();
  await expect.poll(() => page.locator('.result-card').count()).toBe(all);
});

// UI 瑕疵盤點 CSS 組的回歸測試
test.describe('版面', () => {
  test('U20 桌面清單的詳情：內容再長，動作列也在畫面內', async ({ page }, info) => {
    test.skip(info.project.name === 'mobile', '手機的詳情是抽屜');
    await page.goto('/?campus=bajia&view=list&poi=BJ-A1');
    await expect(page.getByRole('button', { name: /複製.*連結/ })).toBeInViewport();
  });

  test('英文介面的分類鈕：字不超出按鈕、不互相蓋住', async ({ page }) => {
    await page.goto('/?campus=bajia&view=list');
    await page.locator('.language-toggle').click();
    await expect(page.locator('html')).toHaveAttribute('lang', /^en/);
    const overflow = await page
      .locator('.category-button')
      .evaluateAll(buttons => buttons.filter(b => b.scrollWidth > b.clientWidth + 1).length);
    expect(overflow).toBe(0);
  });

  test('U10 英文介面的 Logo 不換行', async ({ page }) => {
    await page.goto('/?campus=bajia&view=map');
    await page.locator('.language-toggle').click();
    await expect(page.locator('html')).toHaveAttribute('lang', /^en/);
    const height = await page.locator('.wordmark').evaluate(el => el.getBoundingClientRect().height);
    expect(height).toBeLessThan(48);
  });
});
