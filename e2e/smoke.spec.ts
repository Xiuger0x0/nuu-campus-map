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
      await expect(page.getByRole('button', { name: campus.button })).toHaveAttribute('aria-pressed', 'true');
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
  const search = page.getByRole('combobox', { name: /搜尋/ });
  await search.fill('圖書館');
  await search.press('Enter');
  const result = page.getByRole('button', { name: /圖書館/ }).first();
  await expect(result).toBeVisible();
  await result.click();
  await expect(page.getByRole('heading', { name: /圖書館/ }).first()).toBeVisible();
  expect(errors).toEqual([]);
});
