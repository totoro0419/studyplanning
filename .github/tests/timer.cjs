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
    const input = page.locator('#timerMinutes');
    const slider = page.locator('#timeSlider');
    assert.equal(await slider.getAttribute('step'), '15');
    await slider.press('ArrowRight');
    await recorded('0h15m', 900);
    await page.tap('[data-add="30"]');
    await recorded('0h45m', 2700);
    await slider.press('ArrowLeft');
    await recorded('0h30m', 1800);

    await dial.tap();
    assert.ok(await add.isHidden());
    assert.equal(await input.inputValue(), '30');
    await page.tap('[data-adjust="-15"]');
    assert.equal(await input.inputValue(), '15');
    await page.tap('[data-adjust="-15"]');
    assert.equal(await input.inputValue(), '0');
    assert.ok(await page.isDisabled('[data-adjust="-15"]'));
    assert.ok(await toggle.isEnabled());
    await page.tap('[data-adjust="15"]');
    assert.equal(await remaining.textContent(), '15:00');
    for (const [typed, minutes] of [['1','15'],['22','15'],['22.5','30'],['23','30'],['62','60'],['960','960']]) {
      await input.fill(typed);
      await input.blur();
      assert.equal(await input.inputValue(), minutes);
    }
    assert.ok(await page.isDisabled('[data-adjust="15"]'));
    for (const invalid of ['', '-15']) {
      await input.fill(invalid);
      assert.ok(await toggle.isDisabled());
    }

    // Zero counts upward without a deadline or a way to credit the session.
    const checkStopwatch = async time => {
      assert.equal(await remaining.textContent(), time);
      assert.doesNotMatch(await page.textContent('#timerState'), /残り|超過/);
      assert.doesNotMatch(await remaining.getAttribute('aria-label'), /残り|超過/);
      assert.ok(await add.isHidden());
      assert.ok(await page.isHidden('#timerAlert'));
      assert.ok(await page.isHidden('.alarmRing'));
      await ledger(1800);
    };
    await input.fill('0');
    await toggle.tap();
    await toggle.filter({hasText:'ストップ'}).waitFor();
    await checkStopwatch('00:00');
    await page.clock.runFor(1000);
    await checkStopwatch('00:01');
    await toggle.tap();
    await toggle.filter({hasText:'再開'}).waitFor();
    await page.clock.fastForward(60000);
    await page.reload();
    await checkStopwatch('00:01');
    await toggle.tap();
    await toggle.filter({hasText:'ストップ'}).waitFor();
    await page.clock.fastForward(15*60000);
    await page.reload();
    await checkStopwatch('15:01');
    await page.evaluate(() => timerAction('add'));
    await page.clock.runFor(1000);
    await checkStopwatch('15:02');
    await page.tap('#timerReset');
    await page.tap('#confirmReset');
    await input.waitFor();
    assert.equal(await input.inputValue(), '0');
    await checkStopwatch('00:00');
    await page.tap('[data-adjust="15"]');
    assert.equal(await remaining.textContent(), '15:00');

    await input.fill('25');
    await toggle.tap();
    await toggle.filter({hasText:'ストップ'}).waitFor();
    assert.equal(await remaining.textContent(), '30:00');
    await page.clock.fastForward(10*60000);
    assert.ok(await add.isHidden());
    await dial.tap();
    await page.reload();
    assert.ok(await slider.isVisible());
    await page.clock.fastForward(2*60000);
    await dial.tap();
    assert.equal(await remaining.textContent(), '18:00');
    await toggle.tap();
    await toggle.filter({hasText:'再開'}).waitFor();
    await dial.tap();
    await page.reload();
    assert.ok(await slider.isVisible());
    await page.clock.fastForward(40*60000);
    await dial.tap();
    assert.equal(await remaining.textContent(), '18:00');
    assert.ok(await add.isHidden());
    await page.evaluate(() => timerAction('add'));
    await ledger(1800);
    await toggle.tap();
    await toggle.filter({hasText:'ストップ'}).waitFor();
    await page.reload();
    await page.clock.fastForward(18*60000 - 1000);
    assert.ok(await add.isHidden());
    assert.equal(await remaining.textContent(), '00:01');
    await page.clock.runFor(1000);
    await ledger(1800);
    assert.equal(await page.textContent('#timerState'), '超過');
    assert.equal(await remaining.textContent(), '00:00');
    assert.ok(await toggle.isHidden());
    assert.ok(await add.isVisible());
    assert.equal(await add.textContent(), '30分加算');

    // No acknowledgement is needed. Overtime never increases the credit.
    await page.clock.runFor(1000);
    assert.equal(await remaining.textContent(), '00:01');
    await page.clock.fastForward(10*60000 - 1000);
    assert.equal(await remaining.textContent(), '10:00');
    assert.ok(await page.isVisible('.alarmRing'));
    assert.equal(await add.textContent(), '30分加算');
    await ledger(1800);
    await add.evaluate(button => { button.click(); button.click(); });
    await recorded('1h00m', 3600);
    assert.ok(await page.isHidden('.alarmRing'));
    await page.reload();
    await recorded('1h00m', 3600);
    await dial.tap();
    assert.equal(await remaining.textContent(), '30:00');
    assert.ok(await add.isHidden());

    // A legacy session retains its deadline and rounds only the new credit.
    await page.evaluate(() => {
      const key = 'study-ledger-v1', v = JSON.parse(localStorage.getItem(key));
      v.days['2026-12-20'] = 25.5;
      v.timer = {day:'2026-12-20',duration:1500,elapsed:0,startedAt:Date.now()-1499000};
      localStorage.removeItem(key+'-face');
      localStorage.setItem(key,JSON.stringify(v));
    });
    await page.reload();
    await ledger(1530);
    assert.ok(await slider.isVisible());
    await dial.tap();
    assert.ok(await add.isHidden());
    await page.clock.runFor(1000);
    assert.equal(await add.textContent(), '30分加算');
    await add.tap();
    await recorded('0h55m30s', 3330);
    assert.deepEqual(errors, []);
    console.log('PASS: zero-minute stopwatch, 15-minute controls, fixed credit after overtime, pause/resume, duplicate prevention, offline recovery');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
