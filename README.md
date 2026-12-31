# 微光氣象

<img src="public/images/logo.svg" width="96" alt="微光氣象 logo">

台灣氣象資訊網站：在一個畫面看完天氣、雨量、潮汐、特報與地震，並以 2D 與 3D 地圖查看各地觀測。
資料來自中央氣象署開放資料，以 Node.js 內建功能與瀏覽器原生語法撰寫，沒有套件需要安裝，也不需要編譯。

**線上展示**：<https://claude-0025-aether.onrender.com/map>

## 開始使用

需要 Node.js 20.12 以上，以及[氣象資料開放平臺](https://opendata.cwa.gov.tw/)的授權碼（免費註冊會員後取得）。

1. 在專案資料夾建立 `.env`，填入授權碼：

   ```
   CWA_API_KEY=你的授權碼
   ```

2. 啟動：

   ```
   node server.mjs
   ```

3. 用瀏覽器開啟 <http://localhost:3000>。按 `Ctrl+C` 停止。

要換連接埠時，用 `PORT=8080 node server.mjs`。

> `.env` 裡是個人授權碼，不要上傳或分享。

## 頁面

| 網址 | 內容 |
|---|---|
| `/` | 總覽：所選縣市的天氣、特報、潮汐、雷達、雨量、紫外線、地震 |
| `/forecast` | 鄉鎮預報：未來 3 天與 1 週 |
| `/outlook` | 全台一週預報地圖 |
| `/map` | 即時觀測：氣溫、風速、濕度、氣壓 |
| `/rain` | 雨量 |
| `/radar` | 雷達回波（可播放）與衛星雲圖 |
| `/uv` | 紫外線指數 |
| `/warning` | 天氣特報 |
| `/typhoon` | 颱風路徑 |
| `/quake` | 地震報告 |
| `/tsunami` | 海嘯資訊 |
| `/tide` | 潮汐預報 |
| `/sea` | 海況：浪高、海溫、風速、潮位 |
| `/health` | 健康氣象 |
| `/history` | 歷史觀測 |

另外還有 10 個佈景主題、警報通知，以及跟著滑鼠的氣象小精靈（可在「主題」選單關閉）。

## 資料夾

```
├── server.mjs          伺服器：提供網頁，並代為向氣象署取得資料
├── .env                授權碼
├── visits.txt          累計訪客數（自動產生）
└── public/             網站檔案
    ├── pages/          各頁面
    ├── css/            themes.css 主題顏色、style.css 共用、map.css 地圖頁、page.css 無側欄的頁面
    ├── js/
    │   ├── common.js   共用工具：取得資料、時間格式
    │   ├── sources/    取得並整理各類氣象資料
    │   ├── map/        2D 地圖（Leaflet）與 3D 地圖（Three.js）
    │   └── ui/         主題、圖表、動畫、小精靈、通知、關於
    ├── data/           縣市與鄉鎮界線、海岸線
    └── images/         logo
```

## 修改

- **修改網頁檔案**：`public/` 裡的檔案改完後，重新整理頁面就會生效。
- **修改 `server.mjs`**：要重新啟動才會生效。
- **新增頁面**：把 `.html` 放進 `public/pages/`，在 `server.mjs` 的 `PAGES` 加上網址，再重新啟動。
- **新增主題**：在 `public/css/themes.css` 加一組顏色，再把名稱加進 `public/js/ui/theme.js` 的 `THEMES`。預設主題由 `DEFAULT` 與 `themes.css` 的 `:root` 決定，兩處要一致。

## 注意事項

- 氣象資料每次都重新取得，伺服器不保留快取。
- 伺服器只接受本機連線。若要公開上線，需要另外處理連線設定、流量限制與 HTTPS；所有訪客會共用同一組授權碼。
- 「關於」裡的累計訪客，同一個瀏覽器一天只算一次，存在 `visits.txt`。部署平台若不保留檔案，重新部署後會歸零；要保留時，掛上永久磁碟，並用環境變數 `VISITS_FILE` 指定磁碟上的檔案路徑。
- 地圖套件由 unpkg.com 載入，地圖底圖由國土測繪中心提供，因此需要網路連線。
- 警報通知只在網站開著時檢查，不能代替手機的災防告警。
- 目前只在 Chrome 測試過。

## 資料來源

- [中央氣象署氣象資料開放平臺](https://opendata.cwa.gov.tw/)：所有氣象資料
- [內政部國土測繪中心](https://maps.nlsc.gov.tw/)：地圖底圖、縣市與鄉鎮界線
- [Natural Earth](https://www.naturalearthdata.com/)：海岸線

本站不是中央氣象署的官方網站。防災與航行請以氣象署發布的最新資訊為準。

## 開發者

Claude x William77

## 授權

程式碼以 [MIT 授權](LICENSE)釋出。氣象資料、地圖底圖與界線資料不在此範圍內，請依各資料來源的使用規定。
