#!/bin/sh
# 画面で使う文字だけの日本語フォントを作り直す（文言を変えたときに実行）。
# 必要: pip install fonttools brotli、Noto Sans CJK（Debian系: fonts-noto-cjk-extra）
cd "$(dirname "$0")"
cat src/*.js ../demo/index.html > /tmp/kairos_chars.txt
D=${NOTO_DIR:-/usr/share/fonts/opentype/noto}
for w in Light Regular; do
  python3 -m fontTools.subset "$D/NotoSansCJK-$w.ttc" --font-number=0 --text-file=/tmp/kairos_chars.txt \
    --flavor=woff2 --layout-features='*' --output-file="src/jp-$(echo $w | tr A-Z a-z).woff2"
done
