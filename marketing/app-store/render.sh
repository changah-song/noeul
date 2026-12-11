#!/bin/sh
# Renders each slide-*.html here to PNG at App Store sizes (6.9" 1320x2868 and 6.3" 1206x2622).
# Usage: sh render.sh   (needs Google Chrome)
cd "$(dirname "$0")"
CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
mkdir -p out
for f in slide-*.html; do
  n="${f%.html}"
  "$CHROME" --headless=new --disable-gpu --hide-scrollbars --force-device-scale-factor=1 \
    --allow-file-access-from-files --virtual-time-budget=3000 \
    --window-size=1320,2868 --screenshot="out/${n}-1320x2868.png" "file://$PWD/$f" >/dev/null 2>&1
  sips -z 2622 1206 "out/${n}-1320x2868.png" --out "out/${n}-1206x2622.png" >/dev/null
done
ls out
