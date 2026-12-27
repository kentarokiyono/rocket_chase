// デモ動画を書き出す。準備: overlay で npm run build、kairos_tracker.sim.export --frames demo/edit.json
// 使い方: node demo/record.mjs out/demo.mp4 [並列数]   静止画: node demo/record.mjs --still 20,60 out/still
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import { spawn } from 'node:child_process'; import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const root = path.resolve(import.meta.dirname, '..'), FPS = 30, type = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.jpg': 'image/jpeg' };
const srv = http.createServer((q, r) => { const f = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (!f.startsWith(root) || !fs.existsSync(f)) return r.writeHead(404).end(); r.writeHead(200, { 'content-type': type[path.extname(f)] ?? 'application/octet-stream' }); fs.createReadStream(f).pipe(r); });
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
async function open() {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }), p = await b.newPage({ viewport: { width: 1920, height: 1080 } });
  p.on('pageerror', (e) => { console.error(e); process.exitCode = 1; }); p.on('console', (m) => m.type() === 'error' && console.error(m.text()));
  await p.goto(`http://127.0.0.1:${srv.address().port}/demo/index.html`); return [b, p, await p.evaluate(() => window.ready)];
}
const shot = async (p, v, o) => { await p.evaluate((x) => window.renderAt(x), v); return p.screenshot(o); };
const a = process.argv.slice(2);
if (a[0] === '--still') { const [b, p] = await open(); for (const v of a[1].split(',')) await shot(p, Number(v), { path: `${a[2]}_${v}.png` }); await b.close(); }
else {
  const out = a[0], N = Number(a[1] ?? 4), parts = [];
  const run = async (k) => {
    const [b, p, d] = await open(), n = Math.floor(d * FPS), from = Math.floor((n * k) / N), to = Math.floor((n * (k + 1)) / N), f = `${out}.${k}.mp4`; parts[k] = f;
    const ff = spawn('ffmpeg', ['-y', '-v', 'error', '-f', 'image2pipe', '-c:v', 'mjpeg', '-r', FPS, '-i', '-', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p', '-threads', '1', f], { stdio: ['pipe', 'inherit', 'inherit'] }), end = new Promise((ok) => ff.on('close', ok));
    for (let i = from; i < to; i++) { const j = await shot(p, i / FPS, { type: 'jpeg', quality: 93 }); if (!ff.stdin.write(j)) await new Promise((ok) => ff.stdin.once('drain', ok)); }
    ff.stdin.end(); if (await end) throw new Error('ffmpeg'); await b.close();
  };
  await Promise.all(Array.from({ length: N }, (_, k) => run(k)));
  const list = `${out}.txt`; fs.writeFileSync(list, parts.map((f) => `file '${path.resolve(f)}'`).join('\n'));
  await new Promise((ok, ng) => spawn('ffmpeg', ['-y', '-v', 'error', '-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', '-movflags', '+faststart', out], { stdio: 'inherit' }).on('close', (c) => (c ? ng(new Error('concat')) : ok())));
  [...parts, list].forEach((f) => fs.unlinkSync(f));
}
srv.close();
