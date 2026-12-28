// 試用版（操作画面と配信画面を1ページに並べたもの）を作る: npm run build のあと node overlay/preview.mjs → out/preview/
import fs from 'node:fs'; import path from 'node:path';
const dir = import.meta.dirname, out = path.join(dir, '../out/preview'); fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(`${out}/dist`, { recursive: true });
for (const f of ['log.js', 'dist/broadcast.js', 'dist/broadcast.css', 'dist/control.js', 'dist/control.css']) fs.copyFileSync(path.join(dir, f), path.join(out, f));
fs.writeFileSync(`${out}/air.html`, fs.readFileSync(path.join(dir, 'broadcast.html'), 'utf8').replace('background:transparent', 'background:#6f9cc4').replace('</style>', '#camera{position:fixed;inset:0;width:100%;height:100%;object-fit:fill}</style>\n<video id="camera" data-start="-6" muted playsinline></video>').replace('<script src="log.js">', '<script src="camera.js"></script><script src="log.js">'));
fs.writeFileSync(`${out}/camera.js`, `window.KSLS_CAMERA='${fs.readFileSync(path.join(dir, '../out/camera.mp4')).toString('base64')}';\n`); // 先に python demo/camera.py で作る
const put = (s, a, b) => { if (s.split(a).length !== 2) throw new Error(a); return s.replace(a, b); };
let h = fs.readFileSync(path.join(dir, 'control.html'), 'utf8');
h = put(h, '<!doctype html>\n<html lang="ja"><meta charset="utf-8">', '<!DOCTYPE html>\n<html lang="ja"><head><meta charset="utf-8">');
h = put(h, '<title>KSLS 操作</title>', '<title>KSLS 操作画面の試用版</title>\n<meta name="claude:search" content="ロケット打ち上げ中継の操作画面を試すページ。上に配信画面、下に操作ボタンと入力欄があり、時刻や表示項目を変えて反映すると配信画面が変わる。カメラとCGの切り替え、飛行中断も試せる。黒い背景の管制卓のような画面。配信オーバーレイ、スイッチャー、コントロールパネル。">');
h = put(h, '<header>', `<style>.try{max-width:1240px;margin:0 auto;padding:16px 16px 0}.try p{margin:0 0 12px}.try .src{margin:8px 0 0;font-size:13px}.air{position:relative;aspect-ratio:16/9;max-height:70vh;margin:0 auto;background:#141a22;overflow:hidden;display:grid;place-items:center}.air iframe{position:absolute;inset:0;width:100%;height:100%;border:0}@media(min-width:900px){.try{padding:24px 24px 0}}</style></head><body>
<header>`);
h = put(h, '\n<main>', `\n<section class="try"><p>試用版。ここでの操作は、このページの中だけで動く。本番の配信には影響しない。カメラ映像も合成で、ロケットは打ち上げの約5秒後に山の上へ出てくる。</p><div class="air"><span>配信画面を読み込み中（約30MB）</span><iframe data-ksls title="配信画面" allow="autoplay" src="air.html?res=540"></iframe></div><p class="src">カメラ映像の山と海は、国土地理院の標高タイルと全国最新写真（シームレス）を加工して作成。建物は描いていない。</p></section>\n<main>`);
fs.writeFileSync(`${out}/index.html`, put(h, '</html>', '</body></html>'));
