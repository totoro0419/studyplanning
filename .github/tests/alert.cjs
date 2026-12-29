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
      const stop = page.locator('#stopAlert');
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
      if (mode === 'record') await page.tap('.dial');
      if (mode === 'stats') await page.tap('[data-page=stats]');
      await page.clock.fastForward(15 * 60000 - 1000);
      assert.ok(await stop.isHidden());
      assert.equal(await blinking(), false);
      assert.deepEqual(await calls(), []);

      await page.clock.runFor(1000);
      await stop.waitFor();
      if (mode === 'stats') {
        assert.ok(await page.isVisible('.stats'));
        await page.tap('[data-page=home]');
      }
      assert.ok(await ring.isVisible());
      assert.equal(await blinking(), !reduced);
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
        await stop.waitFor();
        assert.deepEqual(await calls(), []);
        await page.tap('#timerAdd');
        await stop.waitFor({state:'hidden'});
        assert.equal(await page.textContent('#time'), '0h15m');
        assert.deepEqual(errors, []);
        await page.close();
        continue;
      }
      await stop.tap();
      await stop.waitFor({ state: 'hidden' });
      if (mode === 'timer') assert.deepEqual(await calls(), [pulses[0], 0]);
      assert.equal(await blinking(), false);
      await page.reload();
      await page.clock.runFor(1000);
      assert.ok(await stop.isHidden());
      assert.equal(await blinking(), false);
      assert.deepEqual(await calls(), []);
      assert.equal(await page.textContent('#time'), '0h00m');
      if (mode === 'record') await page.tap('.dial');
      await page.tap('#timerAdd');
      await page.locator('#manualControls').waitFor();
      assert.equal(await page.textContent('#time'), '0h15m');
      assert.deepEqual(errors, []);
      await page.close();
    }
    console.log('PASS: one vibration pattern, persistent ring, dismissal, reduced motion and manual credit');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
