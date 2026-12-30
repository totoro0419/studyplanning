// Serve Study Ledger locally, then run with Node and Playwright.
const assert = require('node:assert/strict');
const { mkdtemp, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { chromium } = require('playwright');

(async () => {
  const profile = await mkdtemp(join(tmpdir(), 'study-ledger-'));
  const url = process.env.STUDY_URL || 'http://127.0.0.1:8651/';
  let context, page;
  async function launch(time, offline = true) {
    await context?.close();
    context = await chromium.launchPersistentContext(profile, {
      executablePath: process.env.CHROMIUM_PATH, offline, hasTouch: true,
      timezoneId: 'Asia/Tokyo', locale: 'ja-JP', reducedMotion: 'reduce'
    });
    page = context.pages()[0] || await context.newPage();
    page.setDefaultTimeout(10000);
    await page.addInitScript(() => {
      Object.defineProperty(window, 'launchQueue', {value:{setConsumer(fn){ window.relaunch = fn; }}});
    });
    await page.clock.setFixedTime(new Date('2026-12-21T' + time + '+09:00'));
    const response = await page.goto(url);
    if (offline) assert.ok(response.fromServiceWorker());
    else await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  }
  async function checkRecordFace() {
    assert.ok(await page.isVisible('#manualControls'));
    assert.ok(await page.isHidden('#timerControls'));
    await page.evaluate(() => window.relaunch());
    assert.ok(await page.isVisible('#manualControls'));
    assert.ok(await page.isHidden('#timerControls'));
  }
  async function restored(state, time) {
    assert.ok(await page.isVisible('#timerControls'));
    assert.equal(await page.textContent('#timerState'), state);
    assert.equal(await page.textContent('#countdown'), time);
    assert.match(await page.textContent('.dates strong'), /12月20日/);
    const timer = await page.evaluate(() => JSON.parse(localStorage.getItem('study-ledger-v1')).timer);
    assert.equal(timer.firstStartedAt, Date.parse('2026-12-21T03:59:40+09:00'));
    await checkMinutes(0);
  }
  async function checkMinutes(minutes) {
    const days = await page.evaluate(() => JSON.parse(localStorage.getItem('study-ledger-v1')).days);
    assert.equal(days['2026-12-20'] || 0, minutes);
    assert.equal(days['2026-12-21'] || 0, 0);
  }
  async function toggle(expected) {
    await page.tap('#timerToggle');
    await page.locator('#timerState').filter({ hasText: expected }).waitFor();
  }
  try {
    await launch('03:59:40', false);
    await page.tap('.dial');
    await page.fill('#timerMinutes', '15');
    await toggle('計測中');

    // Returning to the record face before closing must not stop or reopen the timer.
    await page.tap('.dial');
    await checkRecordFace();
    // The 04:00 boundary passes while Chromium is fully closed.
    await launch('04:00:15');
    await checkRecordFace();
    assert.equal(await page.textContent('#timerHint'), '残り 14:25');
    await page.tap('.dial');
    await restored('計測中', '14:25');
    await toggle('一時停止');
    await launch('04:10:00');
    await restored('一時停止', '14:25');
    await toggle('計測中');

    // Only the 15 timed minutes are credited, once, to the original day.
    await page.tap('.dial');
    await launch('04:25:00');
    await checkRecordFace();
    assert.equal(await page.textContent('#timerHint'), '超過 00:35');
    assert.ok(await page.isVisible('.alarmRing'));
    await launch('04:25:15');
    await checkRecordFace();
    assert.ok(await page.isVisible('.alarmRing'));
    assert.equal(await page.textContent('#timerHint'), '超過 00:50');
    await page.tap('.dial');
    await restored('超過', '00:50');
    assert.ok(await page.isVisible('.alarmRing'));
    assert.equal(await page.textContent('#timerAdd'), '15分加算');
    await page.tap('#timerAdd');
    await page.locator('#manualControls').waitFor();
    assert.ok(await page.isHidden('.alarmRing'));
    await checkMinutes(15);
    await launch('04:25:20');
    await checkRecordFace();
    await checkMinutes(15);
    await page.tap('.dial');
    assert.equal(await page.textContent('#countdown'), '15:00');
    assert.ok(await page.isHidden('#timerAdd'));
    console.log('PASS: dial selection, installed window reuse, offline browser relaunch, study-day rollover, pause, overtime and manual credit');
  } finally {
    await context?.close();
    await rm(profile, { recursive: true, force: true });
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
