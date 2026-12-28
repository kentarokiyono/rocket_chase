// 仕組みの動画の音。学校での聞こえ方を、動画の早送りに合わせて合成する: node demo/sound.mjs out/howto.wav
import fs from 'node:fs'; import path from 'node:path'; import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright'), root = path.resolve(import.meta.dirname, '..'), src = path.join(root, 'overlay/src'), INTRO = 13, OUTRO = 10, RATE = 48000;
const edit = JSON.parse(fs.readFileSync(path.join(root, 'demo/edit.json'), 'utf8')), js = createRequire(path.join(root, 'overlay/package.json'))('esbuild').buildSync({ stdin: { contents: "export * from './acoustics.js'; export * from './sound.js'; export * from './mission.js'", resolveDir: src }, bundle: true, write: false, format: 'iife', globalName: 'K' }).outputFiles[0].text;
const b = await chromium.launch(), p = await b.newPage(); await p.addScriptTag({ content: js });
const s = await p.evaluate(async ({ edit, INTRO, OUTRO, RATE }) => {
  const PLAY = edit.at(-1)[0], N = INTRO + PLAY + OUTRO, c = new OfflineAudioContext(2, N * RATE, RATE), snd = new K.RocketSound(c), h = K.hearing(K.resolve(K.blank()).events);
  const at = (v) => { let i = 0; while (i < edit.length - 2 && v > edit[i + 1][0]) i++; const [a, z] = [edit[i], edit[i + 1]]; return a[1] + ((v - a[0]) * (z[1] - a[1])) / (z[0] - a[0]); };
  for (let V = 0; V < N; V += 0.05) { const v = V - INTRO, t = at(Math.min(Math.max(v, 0), PLAY)); snd.update(v > 0 ? h(t) : null, 0.8 * Math.min(Math.max((PLAY + 3 - v) / 3, 0), 1), V, V); }
  const r = await c.startRendering(), d = [0, 1].map((k) => r.getChannelData(k)), o = new Int16Array(d[0].length * 2); for (let i = 0; i < d[0].length; i++) for (const k of [0, 1]) o[2 * i + k] = Math.max(-1, Math.min(1, d[k][i])) * 32767;
  const u = new Uint8Array(o.buffer); let t = ''; for (let i = 0; i < u.length; i += 32768) t += String.fromCharCode(...u.subarray(i, i + 32768)); return btoa(t);
}, { edit, INTRO, OUTRO, RATE });
await b.close(); const data = Buffer.from(s, 'base64'), hd = Buffer.alloc(44); hd.write('RIFF', 0); hd.writeUInt32LE(36 + data.length, 4); hd.write('WAVEfmt ', 8); hd.writeUInt32LE(16, 16); hd.writeUInt16LE(1, 20); hd.writeUInt16LE(2, 22); hd.writeUInt32LE(RATE, 24); hd.writeUInt32LE(RATE * 4, 28); hd.writeUInt16LE(4, 32); hd.writeUInt16LE(16, 34); hd.write('data', 36); hd.writeUInt32LE(data.length, 40); fs.writeFileSync(process.argv[2], Buffer.concat([hd, data]));
