rm -rf ../out/K; mkdir -p ../out/K/project; cp ../out/D/project/Covers.dc.html ../out/K/project/; echo '{"order":["Covers.dc.html"]}' > ../out/K/project/canvas.json
sed -e 's/--window-size=2460,3640/--window-size=1936,1026/' shot.js > shotk.js; node shotk.js K; rm -rf ../out/K
