import { test, expect, openGame, press } from './helpers.js';

test('plays Cascade from the CHAOS card, earns Charge and opens its shop @phone', async ({ page, errors }) => {
  await openGame(page, { unlock: true });
  await press(page, /^\s*play\b/i);
  await page.getByRole('button', { name: 'Show CHAOS mode' }).click();
  await page.getByRole('button', { name: 'Play CHAOS', exact: true }).click();
  const wizard = page.getByRole('dialog', { name: /chaos setup/i });
  await wizard.getByRole('button', { name: /Forecast.*Predict/ }).click();
  await expect(wizard.getByRole('button', { name: /Make your prediction/ })).toBeVisible();
  await wizard.getByRole('button', { name: /Cascade.*Heal/ }).click();
  await wizard.getByRole('button', { name: 'Gameplay', exact: false }).last().click();
  await wizard.getByRole('button', { name: /Short.*10 shuffles/ }).click();
  await wizard.getByRole('button', { name: /20 flips/ }).click();
  await wizard.getByRole('button', { name: /Play Cascade/ }).click();
  await page.getByRole('button', { name: 'Skip', exact: true }).click();
  await page.getByRole('button', { name: 'Surprise me' }).click({ timeout: 180000 });
  const tools = page.getByRole('button', { name: /Tools [▴▾]/ });
  await expect(tools).toBeVisible();
  await expect(async () => {
    await page.keyboard.press('j'); await page.keyboard.press('Enter');
    await expect(page.locator('.cascade-strip b').first()).not.toHaveText('0', { timeout: 600 });
  }).toPass({timeout:30000});
  await tools.click();
  await expect(page.getByRole('group', { name: 'Cascade tools' })).toBeVisible();
  for (const viewport of [{ width: 360, height: 740 }, { width: 740, height: 360 }]) {
    await page.setViewportSize(viewport);
    const fits = await page.locator('.cascade-strip').evaluate(el => {
      const r = el.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight;
    });
    expect(fits).toBe(true);
  }
  const worm = page.getByRole('button', { name: 'Pulse Worm · 12', exact: true });
  await expect(async () => {
    await page.keyboard.press('j'); await page.keyboard.press('Enter');
    await expect(worm).toBeEnabled({timeout:400});
  }).toPass({timeout:45000});
  await worm.click();
  await expect(page.getByRole('button', { name:'Pulse Worm · Active', exact:true })).toBeDisabled();
  await expect(page.locator('.cascade-status')).toContainText('pulse');
  expect(errors).toEqual([]);
});

test('a desktop Cascade finishes with a score and replays the same setup', async ({ page, errors }) => {
  await openGame(page, { unlock: true });
  await press(page, /^\s*play\b/i);
  await page.getByRole('button', { name: 'Show CHAOS mode' }).click();
  await page.getByRole('button', { name: 'Play CHAOS', exact: true }).click();
  const wizard = page.getByRole('dialog', { name: /chaos setup/i });
  await wizard.getByRole('button', { name: 'Gameplay', exact: false }).last().click();
  await wizard.getByRole('button', { name: /Short.*10 shuffles/ }).click();
  await wizard.getByRole('button', { name: /^3 flips/ }).click();
  await wizard.getByRole('button', { name: /Play Cascade/ }).click();
  await page.getByRole('button', { name:'Skip', exact:true }).click();
  await page.getByRole('button', { name:'Surprise me' }).click({timeout:150000});
  await expect(page.getByRole('region', { name:'Cascade results' })).toBeVisible({timeout:120000});
  await page.getByRole('button', { name:/Next round.*same setup/ }).click();
  await expect(page.getByRole('button', { name:'Surprise me' })).toBeVisible({timeout:120000});
  expect(errors).toEqual([]);
});
