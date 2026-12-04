import { test, expect, openGame, press } from './helpers.js';

test('CHAOS supports pinch and wheel zoom without spending the first strike @phone', async ({ page, errors }) => {
  await page.addInitScript(() => {
    localStorage.setItem('worm3_settings', JSON.stringify({
      backgroundTheme: 'desert',
      lastChaosSetup: { cubeSize: 3, disparityLevel: 1, gameLength: 'short', flipCap: 20 },
    }));
    // Observe the camera used by the visible game canvas without changing its pose.
    const scenes = [];
    window.__THREE_DEVTOOLS__ = new EventTarget();
    window.__THREE_DEVTOOLS__.addEventListener('observe', ({ detail }) => {
      if (detail.isScene) scenes.push(new WeakRef(detail));
    });
    window.chaosCameraDistance = () => {
      const canvas = document.elementFromPoint(innerWidth / 2, innerHeight / 2);
      for (const ref of scenes) {
        const state = ref.deref()?.__r3f?.root?.getState();
        if (state?.gl.domElement === canvas) return state.camera.position.length();
      }
      throw new Error('The board camera is not under the gesture');
    };
  });
  await openGame(page, { unlock: true });
  await press(page, /^\s*play\b/i);
  await page.getByRole('button', { name: 'Show CHAOS mode' }).click();
  await page.getByRole('button', { name: 'Play CHAOS', exact: true }).click();
  await page.getByRole('button', { name: /Play Cascade/ }).click();
  await page.getByRole('button', { name: 'Skip', exact: true }).click();
  const strike = page.getByRole('button', { name: /Strike here/ });
  await expect(strike).toBeVisible({ timeout: 120_000 });

  const distance = () => page.evaluate(() => window.chaosCameraDistance());
  const before = await distance();
  const { x, y } = await page.evaluate(() => ({ x: innerWidth / 2, y: innerHeight / 2 }));
  const touch = await page.context().newCDPSession(page);
  const pair = span => [{ x: x - span, y, id: 1 }, { x: x + span, y, id: 2 }];
  await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pair(15) });
  await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pair(30) });
  await expect.poll(distance).toBeLessThan(before * 0.8);
  await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pair(15) });
  await expect.poll(distance).toBeGreaterThan(before * 0.9);
  await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect(strike).toBeDisabled();
  await page.touchscreen.tap(x, y);
  await expect(strike).toBeEnabled();
  await strike.click();
  await expect(page.getByRole('button', { name: /Tools [▴▾]/ })).toBeVisible();

  const live = await distance();
  await page.mouse.move(x, y);
  await page.mouse.wheel(0, -220);
  await expect.poll(distance).toBeLessThan(live * 0.9);
  await page.mouse.wheel(0, 460);
  await expect.poll(distance).toBeGreaterThan(live * 1.05);
  expect(errors).toEqual([]);
});
