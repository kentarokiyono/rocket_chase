// 公開ページの映像を書き出す: node site/render.mjs [並列数]   静止画だけ: node site/render.mjs --still 5,12
import fs from 'node:fs'; import path from 'node:path'; import { spawn, execFileSync } from 'node:child_process'; import { createRequire } from 'node:module'; import { CLIPS } from './clips.js';
const { chromium } = createRequire(import.meta.url)('playwright'), root = path.resolve(import.meta.dirname, '..'), out = path.join(root, 'out/site'), FPS = 24; fs.mkdirSync(out, { recursive: true });
execFileSync(path.join(root, 'overlay/node_modules/.bin/esbuild'), [path.join(root, 'site/clip.js'), '--bundle', '--minify', '--loader:.jpg=dataurl', `--outfile=${out}/clip.js`], { stdio: 'pipe' });
fs.writeFileSync(`${out}/clip.html`, '<!doctype html><meta charset="utf-8"><style>body{margin:0}canvas{display:block}</style><canvas></canvas><script src="clip.js"></script>');
const open = async () => { const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }), p = await b.newPage({ viewport: { width: 1280, height: 720 } }); p.on('pageerror', (e) => { console.error(e); process.exitCode = 1; }); await p.goto(`file://${out}/clip.html`); await p.evaluate(() => window.ready); return [b, p]; };
const shot = async (p, v, o) => { await p.evaluate((x) => window.renderAt(x), v); return p.screenshot(o); }, a = process.argv.slice(2);
if (a[0] === '--still') { const [b, p] = await open(); for (const v of a[1].split(',')) await shot(p, Number(v), { path: `${out}/still_${v}.png` }); await b.close(); }
else {
  const n = CLIPS.reduce((s, c) => s + c.sec, 0) * FPS, N = Number(a[0] ?? 4), parts = [];
  await Promise.all(Array.from({ length: N }, async (_, k) => {
    const [b, p] = await open(), f = parts[k] = `${out}/part${k}.mkv`, ff = spawn('ffmpeg', ['-y', '-v', 'error', '-f', 'image2pipe', '-c:v', 'mjpeg', '-r', FPS, '-i', '-', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '14', '-threads', '1', f], { stdio: ['pipe', 'inherit', 'inherit'] }), end = new Promise((ok) => ff.on('close', ok));
    for (let i = Math.floor((n * k) / N); i < Math.floor((n * (k + 1)) / N); i++) if (!ff.stdin.write(await shot(p, i / FPS, { type: 'jpeg', quality: 95 }))) await new Promise((ok) => ff.stdin.once('drain', ok));
    ff.stdin.end(); if (await end) throw new Error('ffmpeg'); await b.close();
  }));
  fs.writeFileSync(`${out}/list.txt`, parts.map((f) => `file '${f}'`).join('\n'));
  // 場面の頭に飛べるよう、1秒ごとにキーフレームを入れる
  execFileSync('ffmpeg', ['-y', '-v', 'error', '-f', 'concat', '-safe', '0', '-i', `${out}/list.txt`, '-c:v', 'libx264', '-preset', 'slow', '-crf', '24', '-g', FPS, '-pix_fmt', 'yuv420p', '-movflags', '+faststart', path.join(root, 'site/flight.mp4')], { stdio: 'inherit' });
}
