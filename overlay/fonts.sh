#!/bin/sh
# 日本語フォントを作り直す。操作画面で自由に入力できるよう JIS X 0208 の全文字を入れる。
# 必要: pip install fonttools brotli、Noto Sans CJK（Debian系: fonts-noto-cjk-extra）
cd "$(dirname "$0")"
{ cat src/*.js control.html ../demo/index.html; python3 -c "import itertools;print(''.join(bytes(p).decode('euc_jp','ignore') for p in itertools.product(range(0xa1,0xff),repeat=2)))"; } > /tmp/kairos_chars.txt
D=${NOTO_DIR:-/usr/share/fonts/opentype/noto}
for w in Light Regular; do
  python3 -m fontTools.subset "$D/NotoSansCJK-$w.ttc" --font-number=0 --text-file=/tmp/kairos_chars.txt \
    --flavor=woff2 --layout-features='*' --output-file="src/jp-$(echo $w | tr A-Z a-z).woff2"
done
