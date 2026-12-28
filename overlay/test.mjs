// 切り替え規則と、file:// で開いた配信画面の動作確認: node overlay/test.mjs
import assert from 'node:assert/strict'; import fs from 'node:fs'; import path from 'node:path'; import { createRequire } from 'node:module';
import { ViewSelector } from './src/view.js'; import { altitude, motion, clock, groundPoint } from './src/flight.js';
const run = (lost) => { const s = new ViewSelector(), out = []; for (let i = 0; i <= 1450; i++) { const t = i / 10; out.push(s.update(t, t > 4 && !lost(t))); } return out; };
assert(run((t) => t > 48 && t < 53.5).every((v) => v === 'camera'), '短い雲では切り替えない');
const v = run((t) => t > 100 && t < 115); assert.equal(v[1050], 'camera'); assert.equal(v[1070], 'cg'); assert.equal(v[1155], 'cg'); assert.equal(v[1175], 'camera');
const s = new ViewSelector(); s.key('c', 1); assert.equal(s.current, 'cg'); s.key('a', 60); assert.equal(s.current, 'camera'); assert.equal(s.abortedAt, 60); s.key('a', 61); assert.equal(s.current, 'cg'); s.key(' ', 62); assert.equal(s.current, 'camera');
assert.equal(altitude(68.8), 29); assert.equal(altitude(187), 110.7); for (let t = 0; t < 3300; t++) assert(altitude(t + 1) >= altitude(t) - 1e-9);
assert(motion(3000).speed > 7.4 && motion(3000).speed < 7.9); assert.equal(clock(-0.5), 'T−00:01'); assert.equal(clock(3233), 'T+53:53'); assert(Math.abs(groundPoint(1112)[1] - 23.545) < 0.02);
const { chromium } = createRequire(import.meta.url)('playwright'), dir = import.meta.dirname, err = [];
assert(fs.existsSync(path.join(dir, 'log.js')), 'overlay/log.js がない');
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] }), p = await b.newPage({ viewport: { width: 1280, height: 720 } });
p.on('pageerror', (e) => err.push(String(e))); p.on('console', (m) => m.type() === 'error' && err.push(m.text()));
const view = () => p.evaluate(() => { const h = document.querySelector('.hud'); return h.dataset.view + (h.querySelector('.next b').textContent === '飛行中断' ? '+中断' : ''); });
await p.goto('file://' + path.join(dir, 'broadcast.html') + '?t=60'); await p.waitForTimeout(1500); assert.equal(await view(), 'camera');
const px = () => p.evaluate(() => Number(document.querySelector('.gl').style.opacity));
assert.equal(await px(), 0, 'カメラ表示中はCGが透明'); const css = (q, k) => p.evaluate(([q, k]) => getComputedStyle(document.querySelector(q))[k], [q, k]); assert.equal(await css('.line', 'opacity'), '0'); assert.equal(await css('.clock', 'backgroundColor'), 'rgba(3, 7, 12, 0.62)', '実写の上では文字の後ろに板を敷く'); assert.equal(await p.textContent('.tag'), 'リハーサル');
await p.keyboard.press('c'); await p.waitForTimeout(3000); assert.equal(await view(), 'cg'); assert.equal(await px(), 1); assert.equal(await css('.line', 'opacity'), '1'); assert.equal(await css('.clock', 'backgroundColor'), 'rgba(3, 7, 12, 0)');
await p.keyboard.press('a'); await p.waitForTimeout(1200); assert.equal(await view(), 'camera+中断'); assert.equal(await px(), 0, '中断でCGが消える'); const c = () => p.textContent('.clock time'), c1 = await c(); await p.waitForTimeout(1500); assert.equal(await c(), c1, '時計が止まる');
await p.screenshot({ path: path.join(dir, '../out/abort.png'), omitBackground: true });
assert.equal(await p.textContent('.next b'), '飛行中断');
await p.goto('file://' + path.join(dir, 'broadcast.html') + '?t=125'); let ok = false; for (let i = 0; i < 20 && !ok; i++) { await p.waitForTimeout(1000); ok = (await view()) === 'cg'; } assert(ok, '見失うとCGになる');
// OBS と同じ 1920x1080 でも、時計などが切れずに見える
await p.setViewportSize({ width: 1920, height: 1080 }); await p.goto('file://' + path.join(dir, 'broadcast.html') + '?t=20&res=240'); await p.waitForTimeout(1500);
for (const q of ['.mission', '.tag', '.clock time', '.next b']) assert(await p.evaluate((q) => { const e = document.querySelector(q), r = e.getBoundingClientRect(), h = document.elementsFromPoint(r.left + r.width / 2, r.top + r.height / 2).find((x) => x.checkVisibility({ opacityProperty: true })); return r.bottom <= 1080 && r.right <= 1920 && h === e; }, q), `1920x1080 で ${q} が見える`);
await b.close(); assert.deepEqual(err, []); console.log('OK');
