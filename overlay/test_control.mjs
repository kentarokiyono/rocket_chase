// 時刻の計算と、file:// で開いた操作画面から配信画面への反映の確認: node overlay/test_control.mjs
import assert from 'node:assert/strict'; import path from 'node:path'; import { createRequire } from 'node:module';
import { blank, formatTime, freshLive, liftoffAt, missionTime, parseTime, resolve, toReference } from './src/mission.js'; import { EVENTS } from './src/flight.js';
assert.deepEqual(['2:20', '２：２０', '1:02:03', '140', '2:60', 'あ', '1:2:3:4'].map(parseTime), [140, 140, 3723, 140, null, null, null]); assert.equal(formatTime(3233), '53:53'); assert.equal(formatTime(3723), '1:02:03');
const c = blank(), d = resolve(c); assert.deepEqual(d.errors, {}); assert.equal(new Date(d.launch).toISOString(), '2027-01-22T06:00:00.000Z'); for (const t of [-5, 0, 77, 140, 200, 3233, 4000]) assert(Math.abs(toReference(d.events, t) - t) < 1e-9);
c.events[0].time = '2:30'; c.events[4].time = '1:00:00'; const r = resolve(c); assert.deepEqual(r.errors, {}); assert.equal(toReference(r.events, 150), 140); assert.equal(toReference(r.events, 3600), 3233); assert.equal(toReference(r.events, 3610), 3243);
c.events[0].time = '2:50'; assert('event1' in resolve(c).errors); assert('launch' in resolve({ ...blank(), launch: '' }).errors);
const p0 = resolve({ ...blank(), mode: 'live' }), L = p0.launch, f = freshLive(0); assert.equal(missionTime(p0, f, L - 5000).t, -5); assert(missionTime(p0, f, L + 90000).waiting, '確認するまで進まない'); assert.equal(liftoffAt(p0, L + 1500), L); assert.equal(liftoffAt(p0, L + 60000), L + 60000); assert.equal(missionTime(p0, { ...f, liftoff: L }, L + 9000).t, 9);

const { chromium } = createRequire(import.meta.url)('playwright'), dir = import.meta.dirname, out = path.join(dir, '../out'), err = [];
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] }), ctx = await b.newContext({ viewport: { width: 1280, height: 720 } });
const open = async (f) => { const p = await ctx.newPage(); p.setDefaultTimeout(15000); p.on('pageerror', (e) => err.push(String(e))); p.on('console', (m) => m.type() === 'error' && err.push(m.text())); await p.goto('file://' + path.join(dir, f)); return p; };
const k = await open('control.html'); await k.waitForTimeout(500); assert.equal(await k.textContent('#conn'), '配信画面が見つからない');
const o = await open('broadcast.html?res=180'), text = (s) => o.textContent(s), wait = (p, fn, a) => p.waitForFunction(fn, a);
await wait(k, () => document.querySelector('#conn').textContent.startsWith('配信中')); assert.equal(await text('.mission'), 'カイロス4号機');
// 入力しただけでは配信に出ず、反映すると出る
await k.fill('[name=name]', '試験号機<b>'); await k.fill('[name=notice]', '強風のため延期'); await k.fill('[name="e0.time"]', '2:30'); await k.fill('[name="e0.name"]', '一段目の分離'); await k.uncheck('[name="e1.on"]');
await k.fill('[name="i1.value"]', '衛星5機'); await k.check('[name="i1.on"]'); await k.uncheck('[name="s.globe"]');
assert(await k.evaluate(() => { const s = document.querySelector('.stage').getBoundingClientRect(), r = document.querySelector('#preview').getBoundingClientRect(); return Math.abs(s.width - r.width) < 2 && Math.abs(s.height - r.height) < 2; }), '確認用の画面が枠に収まる');
assert.equal(await k.textContent('#preview .mission'), '試験号機<b>', '確認用の画面には出る'); assert.equal(await text('.mission'), 'カイロス4号機'); assert.equal(await k.textContent('#dirty'), '未反映の変更がある');
await k.click('#apply'); await wait(o, () => document.querySelector('.mission').textContent === '試験号機<b>'); assert.equal(await text('.notice'), '強風のため延期'); assert.equal(await text('.info'), '搭載衛星衛星5機');
assert.equal(await o.locator('.line>div').count(), 5); assert.equal(await o.locator('.line>div').nth(1).textContent(), '一段目の分離'); assert(await o.locator('.globe').isHidden()); assert.equal(await k.textContent('#dirty'), '反映済み');
// 校章: 画像を選んで反映すると出る。壊れた画像は受け付けない
const svg = (s) => ({ name: 'a.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(s) }); assert(await o.locator('.logo').isHidden());
await k.setInputFiles('#logo', svg('<svg')); await wait(k, () => document.querySelector('#logoerr').textContent !== ''); assert.equal(await k.textContent('#dirty'), '反映済み');
await k.setInputFiles('#logo', svg('<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"><rect width="200" height="100" fill="#fff"/></svg>')); await wait(k, () => !document.querySelector('#apply').disabled); await k.click('#apply');
await o.locator('.logo').waitFor({ state: 'visible' }); assert.deepEqual(await o.evaluate(async () => { const i = document.querySelector('.logo'); await i.decode(); return [i.naturalWidth, i.naturalHeight]; }), [224, 112]);
// 誤った時刻は反映できない
await k.fill('[name="e2.time"]', '1:00'); assert(await k.isDisabled('#apply')); assert.match(await k.textContent('[data-err=event2]'), /より後/); await k.click('#revert'); assert.equal(await k.inputValue('[name="e2.time"]'), '');
// 本番: 実写の表示が出る。予定時刻で止まり、確認すると進む
const iso = (ms) => new Date(ms + 9 * 3600e3).toISOString().slice(0, 19); await k.check('[value=live]'); await k.fill('[name=launch]', iso(Date.now() + 5000)); await k.click('#apply');
await wait(o, () => document.querySelector('.next span').textContent === '打ち上げ予定'); assert.equal(await text('.tag'), '串本町から中継'); assert(await o.locator('.hud.on-air').count()); assert(await k.isDisabled('[data-view=cg]')); await o.keyboard.press('c'); await o.waitForTimeout(500); assert.equal(await o.getAttribute('.hud', 'data-view'), 'camera', '打ち上げ前はCGを出さない'); await o.keyboard.press('v');
await wait(o, () => document.querySelector('.next b').textContent === '打ち上げ確認中'); await o.waitForTimeout(1500); assert.equal(await text('.clock time'), 'T−00:00');
await k.click('#liftoff'); await wait(o, () => document.querySelector('.clock time').textContent.startsWith('T+')); const sec = async () => Number((await text('.clock time')).slice(-2)); const s0 = await sec(); await k.click('#plus'); await k.click('#plus'); await k.click('#plus'); await o.waitForTimeout(300); assert(await sec() >= s0 + 3);
await o.waitForTimeout(9000); assert.equal(await o.getAttribute('.hud', 'data-view'), 'camera', '本番は自動でCGにならない');
await k.click('[data-view=cg]'); await wait(o, () => document.querySelector('.hud').dataset.view === 'cg'); await wait(k, () => document.querySelector('#conn').textContent.endsWith('CG'));
await k.click('#abort'); await wait(o, () => document.querySelector('.next b').textContent === '飛行中断' && document.querySelector('.hud').dataset.view === 'camera');
await k.click('#abort'); await o.waitForTimeout(500); assert.equal(await text('.next b'), '飛行中断', '解除は2回押す');
// 開き直しても続きから
await o.reload(); await o.locator('.logo').waitFor({ state: 'visible' }); await wait(o, () => document.querySelector('.next b')?.textContent === '飛行中断'); assert.equal(await text('.mission'), '試験号機<b>'); await k.reload(); assert.equal(await k.inputValue('[name=notice]'), '強風のため延期');
await k.selectOption('#when', 'e3'); await k.waitForTimeout(500); await k.screenshot({ path: `${out}/control.png`, fullPage: true }); await k.setViewportSize({ width: 400, height: 900 }); await k.waitForTimeout(400); assert(await k.evaluate(() => document.documentElement.scrollWidth <= 400), '細いドックでも横にはみ出さない'); await k.screenshot({ path: `${out}/control_dock.png`, fullPage: true });
await o.setViewportSize({ width: 1280, height: 720 }); await k.waitForTimeout(3200); await k.click('#abort'); await k.click('#abort'); await wait(o, () => document.querySelector('.next b').textContent !== '飛行中断'); await o.waitForTimeout(2500); await o.screenshot({ path: `${out}/control_air.png` });
await b.close(); assert.deepEqual(err, []); console.log('OK');
