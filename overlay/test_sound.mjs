// 学校での聞こえ方の計算と、配信画面から実際に音が出るかの確認: node overlay/test_sound.mjs
import assert from 'node:assert/strict'; import fs from 'node:fs'; import path from 'node:path'; import { createRequire } from 'node:module';
import { FIRST_DELAY, hearing } from './src/acoustics.js'; import { blank, resolve, soundAllowed } from './src/mission.js';
const dir = import.meta.dirname, py = fs.readFileSync(path.join(dir, '../kairos_tracker/config.py'), 'utf8'), js = fs.readFileSync(path.join(dir, 'src/acoustics.js'), 'utf8');
assert.equal(Number(js.match(/DIST = ([\d.]+)/)[1]) * 1000, Number(py.match(/pad_range: float = ([\d_.]+)/)[1].replace('_', ''))); assert.equal(js.match(/BEARING = ([\d.]+)/)[1], py.match(/pad_az: float = ([\d.]+)/)[1]);
assert(Math.abs(FIRST_DELAY - 13.69 / 0.3403) < 0.1); const h = hearing(resolve(blank()).events); assert.equal(h(FIRST_DELAY - 0.1), null, '届く前は無音'); assert(h(FIRST_DELAY + 1).gain > 0.95);
for (let t = 45; t < 400; t += 5) { const a = h(t), b = h(t + 5); assert(b.gain < a.gain && b.te > a.te && b.D >= a.D, `t=${t} 遠ざかるほど小さい`); } assert.equal(h(3000), null, '燃え終わったあとは無音');
const c = blank(); c.sound = true; assert(soundAllowed(resolve(c), 'camera')); c.mode = 'live'; assert(!soundAllowed(resolve(c), 'camera'), '本番のカメラ映像では流さない'); assert(soundAllowed(resolve(c), 'cg')); assert(!soundAllowed(resolve({ ...c, sound: false }), 'cg'));

const { chromium } = createRequire(import.meta.url)('playwright'), err = [], b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] }), ctx = await b.newContext({ viewport: { width: 1280, height: 720 } });
// 出力の手前に測定器を挟む
await ctx.addInitScript(() => { const A = window.AudioContext; window.AudioContext = class extends A { get destination() { if (!this.m) { this.m = this.createAnalyser(); this.m.fftSize = 32768; this.m.connect(super.destination); window.level = () => { const d = new Float32Array(32768); this.m.getFloatTimeDomainData(d); return Math.sqrt(d.reduce((a, v) => a + v * v, 0) / d.length); }; } return this.m; } }; });
const open = async (f) => { const p = await ctx.newPage(); p.setDefaultTimeout(20000); p.on('pageerror', (e) => err.push(String(e))); await p.goto('file://' + path.join(dir, f)); return p; };
const k = await open('control.html'), o = await open('broadcast.html?res=180'), text = (s) => o.textContent(s), level = () => o.evaluate(() => window.level?.() ?? 0); await o.waitForSelector('.clock time');
assert.equal(await o.evaluate(() => typeof window.level), 'undefined', 'オフなら音の処理を始めない'); assert.equal(await text('.tag'), 'リハーサル'); assert(await k.isHidden('#listen'));
await k.check('[name=sound]'); await k.click('#apply'); await o.waitForFunction(() => document.querySelector('.tag').textContent === 'リハーサル　音は合成'); await o.click('body');
await o.waitForFunction(() => /^打ち上げの音が届くまで 約\d+秒$/.test(document.querySelector('.delay').textContent)); assert(await level() < 1e-4, '届くまでは無音'); await o.screenshot({ path: path.join(dir, '../out/sound_wait.png') });
await k.click('#listen'); await o.waitForFunction(() => window.level() > 0.02); assert.equal(await text('.delay'), '');
await k.click('#abort'); await o.waitForFunction(() => window.level() < 1e-3); await k.click('#abort'); await k.click('#abort'); await o.waitForFunction(() => window.level() > 0.02);
await k.fill('[name=volume]', '0'); await k.click('#apply'); await o.waitForFunction(() => window.level() < 1e-3); await k.fill('[name=volume]', '70');
// 本番: 確認から時計を進め、カメラでは無音、CGでは鳴る
const iso = (ms) => new Date(ms + 9 * 3600e3).toISOString().slice(0, 19); await k.check('[value=live]'); await k.fill('[name=launch]', iso(Date.now() - 60000)); await k.click('#apply'); await k.click('#liftoff'); await o.waitForFunction(() => document.querySelector('.clock time').textContent.startsWith('T+'));
for (let i = 0; i < 45; i++) await k.evaluate(() => document.querySelector('#plus').click()); await o.waitForTimeout(2500); assert(await level() < 1e-3, '本番のカメラは無音'); assert.equal(await text('.tag'), '串本町から中継');
await k.click('[data-view=cg]'); await o.waitForFunction(() => window.level() > 0.02); assert.match(await text('.tag'), /実際の飛行データではありません　音は合成$/); await o.screenshot({ path: path.join(dir, '../out/sound_cg.png') });
await k.setViewportSize({ width: 400, height: 900 }); assert(await k.evaluate(() => document.documentElement.scrollWidth <= 400)); await k.screenshot({ path: path.join(dir, '../out/sound_ctl.png'), fullPage: true });
await b.close(); assert.deepEqual(err, []); console.log('OK');
