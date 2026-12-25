# 夜市甩尾 Night Market Drift

台灣夜市主題的卡丁車甩尾賽，用 three.js 和 Blender 做的網頁遊戲。

**直接玩：https://cormort.github.io/night-market-drift/**

- 四條賽道：燈籠海島、茶山雲海、鹽田鏡湖、颱風夜港，加上四關連賽的夜市盃，還有一步步教操作的海邊練習場
- 電腦用方向鍵或 WASD 駕駛、空白鍵甩尾、E 用道具；手機有觸控按鍵，也可以改成傾斜手機轉向
- 可以安裝成 App，裝好後離線也能玩；有新版時選單會跳出提醒

## 開發

```bash
python3 -m http.server 8831   # 開 http://localhost:8831/
npm test                      # 檢查賽道與規則
npm run assets                # 用 Blender 重建 assets/models.glb
```

推上 `main` 就會自動測試並發布。`localhost` 不啟用離線快取，改檔後重新整理就看得到。

three.js 採 MIT 授權，見 `vendor/three/LICENSE`。配樂由 Gemini 生成。
