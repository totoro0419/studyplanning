// Serve Study Ledger locally, then run with Node and Playwright.
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  try {
    for (const mode of ['timer', 'record', 'stats', 'reduced']) {
      const reduced = mode === 'reduced';
      const page = await browser.newPage({
        viewport: { width: 390, height: 844 }, hasTouch: true, timezoneId: 'Asia/Tokyo',
        reducedMotion: reduced ? 'reduce' : 'no-preference'
      });
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      page.setDefaultTimeout(5000);
      await page.addInitScript(noHardware => {
        window.pulses = [];
        Object.defineProperty(navigator, 'vibrate', {
          value: noHardware ? undefined : pattern => { window.pulses.push(pattern); return true; }
        });
      }, reduced);
      const calls = () => page.evaluate(() => window.pulses);
      const status = page.locator('#timerAlert');
      const ring = page.locator('.dial .alarmRing');
      const blinking = () => page.evaluate(() =>
        !!document.querySelector('.dial .alarmRing')?.getAnimations({ subtree: true })
          .some(a => a.effect.getTiming().iterations === Infinity && a.playState === 'running'));

      await page.clock.install({ time: new Date('2026-12-20T10:59:00+09:00') });
      await page.clock.pauseAt(new Date('2026-12-20T11:00:00+09:00'));
      await page.goto(process.env.STUDY_URL || 'http://127.0.0.1:8651/');
      await page.tap('.dial');
      await page.fill('#timerMinutes', '15');
      await page.tap('#timerToggle');
      await page.locator('#timerState').filter({ hasText: '計測中' }).waitFor();
      const timerColors = await page.locator('#arc').evaluate(canvas => {
        const ctx = canvas.getContext('2d');
        return [39, 861].map(y => [...ctx.getImageData(450, y, 1, 1).data].slice(0, 3));
      });
      if (mode === 'record') await page.tap('.dial');
      if (mode === 'stats') await page.tap('[data-page=stats]');
      await page.clock.fastForward(15 * 60000 - 1000);
      assert.ok(await status.isHidden());
      assert.equal(await blinking(), false);
      assert.deepEqual(await calls(), []);

      await page.clock.runFor(1000);
      await status.waitFor();
      assert.equal(await status.textContent(), 'タイマー終了');
      assert.equal(await page.locator('#stopAlert, #timerAlert button').count(), 0);
      if (mode === 'stats') {
        assert.ok(await page.isVisible('.stats'));
        await page.tap('[data-page=home]');
      }
      assert.ok(await ring.isVisible());
      assert.equal(await blinking(), !reduced);
      const colors = await ring.locator('stop').evaluateAll(stops =>
        stops.map(stop => getComputedStyle(stop).stopColor.match(/\d+/g).map(Number)));
      assert.deepEqual(colors, timerColors);
      if (mode === 'record') {
        await page.evaluate(() => window.dispatchEvent(new Event('focus')));
        await page.clock.fastForward(5000);
        assert.ok(await page.isVisible('#manualControls'));
        assert.ok(await blinking(), 'The ring continues after the vibration ends');
      }
      const pulses = await calls();
      if (!reduced) {
        assert.equal(pulses.length, 1);
        const ms = [pulses[0]].flat().reduce((total, n) => total + n, 0);
        assert.ok(ms >= 2700 && ms <= 3300, 'Expected a three-second pattern');
      }
      if (mode === 'stats') {
        await page.reload();
        await status.waitFor();
        assert.deepEqual(await calls(), []);
      }
      if (mode === 'record') await page.tap('.dial');
      if (mode === 'reduced') {
        await page.keyboard.press('Escape');
        await page.reload();
        assert.ok(await status.isHidden());
        assert.ok(await page.isVisible('#timerAdd'));
      }
      if (mode === 'timer') {
        await page.tap('#timerReset');
        await page.tap('#confirmReset');
      } else {
        await page.tap('#timerAdd');
        // Escape can hide the alert before the ledger lock has been acquired.
        await page.locator('#manualControls').waitFor();
        assert.equal(await page.textContent('#time'), '0h15m');
      }
      await status.waitFor({ state: 'hidden' });
      assert.ok(await ring.isHidden());
      if (mode === 'timer') assert.deepEqual(await calls(), [pulses[0], 0]);
      assert.equal(await blinking(), false);
      await page.reload();
      await page.clock.runFor(1000);
      assert.ok(await status.isHidden());
      assert.equal(await blinking(), false);
      assert.deepEqual(await calls(), []);
      assert.equal(await page.textContent('#time'), mode === 'timer' ? '0h00m' : '0h15m');
      assert.deepEqual(errors, []);
      await page.close();
    }
    console.log('PASS: one vibration pattern, matching gradient, no stop button, reset, reduced motion and manual credit');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
