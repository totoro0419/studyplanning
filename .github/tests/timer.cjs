// Serve Study Ledger locally, then run with Node and Playwright.
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  try {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 }, hasTouch: true,
      locale: 'ja-JP', timezoneId: 'Asia/Tokyo', reducedMotion: 'reduce'
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.setDefaultTimeout(5000);
    await page.clock.install({ time: new Date('2026-12-20T10:59:00+09:00') });
    await page.clock.pauseAt(new Date('2026-12-20T11:00:00+09:00'));
    await page.goto(process.env.STUDY_URL || 'http://127.0.0.1:8651/');
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    await context.setOffline(true);

    const dial = page.locator('.dial');
    const toggle = page.locator('#timerToggle');
    const add = page.locator('#timerAdd');
    const remaining = page.locator('#countdown');
    const ledger = async seconds => {
      const minutes = await page.evaluate(() =>
        JSON.parse(localStorage.getItem('study-ledger-v1')).days['2026-12-20'] || 0);
      assert.equal(Math.round(minutes * 60), seconds);
    };
    const recorded = async (text, seconds) => {
      await page.locator('#time').filter({ hasText: text }).waitFor();
      assert.equal(await page.locator('#time').textContent(), text);
      await ledger(seconds);
    };
    async function start(hours, minutes, seconds) {
      await dial.tap();
      await page.fill('#timerHours', String(hours));
      await page.fill('#timerMinutes', String(minutes));
      await page.fill('#timerSeconds', String(seconds));
      await toggle.filter({ hasText: 'スタート' }).tap();
      await toggle.filter({ hasText: 'ストップ' }).waitFor();
    }

    // A running timer continues on the chart. Rapid duplicate submission credits once.
    await start(1, 2, 5);
    await page.clock.runFor(5000);
    await dial.tap();
    await page.clock.fastForward(60000);
    await dial.tap();
    assert.equal((await remaining.textContent()).trim(), '1:01:00');
    await ledger(0);
    await add.evaluate(button => { button.click(); button.click(); });
    await recorded('0h01m05s', 65);

    // Pausing alone never writes study time, and the stopped interval is excluded.
    await start(0, 1, 10);
    await page.clock.runFor(7000);
    await toggle.tap();
    await toggle.filter({ hasText: '再開' }).waitFor();
    await page.clock.fastForward(90000);
    assert.equal((await remaining.textContent()).trim(), '01:03');
    await ledger(65);
    await add.tap();
    await recorded('0h01m12s', 72);

    // Resume, reload offline while running, overshoot the deadline, then credit manually.
    await start(0, 25, 0);
    await page.clock.runFor(3000);
    await toggle.tap();
    await toggle.filter({ hasText: '再開' }).waitFor();
    await page.clock.fastForward(120000);
    await toggle.tap();
    await toggle.filter({ hasText: 'ストップ' }).waitFor();
    await page.clock.runFor(2000);
    await page.reload();
    if (!(await add.isVisible())) await dial.tap();
    assert.equal((await remaining.textContent()).trim(), '24:55');
    await page.clock.fastForward(26 * 60000);
    assert.equal((await remaining.textContent()).trim(), '00:00');
    await ledger(72);
    await add.tap();
    await recorded('0h26m12s', 1572);
    await page.reload();
    await recorded('0h26m12s', 1572);
    await dial.tap();
    await toggle.filter({ hasText: 'スタート' }).waitFor();
    assert.ok(await add.isDisabled());
    assert.deepEqual(errors, []);
    console.log('PASS: manual timer credits, pause/resume, duplicate prevention, offline recovery');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
