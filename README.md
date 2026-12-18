# 鏡頭開戰

用 iPhone 後鏡頭當第一人稱視角的射擊遊戲，在 Safari 開啟，不用安裝 App。

## 上架到 GitHub Pages

iPhone 只允許 `https` 網址使用鏡頭，所以直接點開 `index.html` 不能玩。

1. 在 GitHub 建一個公開的 repository。
2. 按 **Add file → Upload files**，把這個資料夾**裡面**的所有檔案和資料夾拖進去，按 **Commit changes**。`index.html` 要在最外層。
3. 到 **Settings → Pages**，Branch 選 `main` 和 `/ (root)`，按 **Save**。
4. 等一兩分鐘，網址會出現在同一頁，用 iPhone 的 Safari 開啟。

在 Safari 按「分享 → 加入主畫面」，就能像 App 一樣全螢幕玩。

## 雙人對戰

1. 兩支手機都開同一個網址，選「雙人」。
2. 一人開房，把 5 位數房號或邀請連結給對方。
3. 兩人站在同一個空間，拉開約 2 到 6 公尺。

連不上時，多半是學校或公共 Wi-Fi 擋住手機互連，改用其中一支的個人熱點。

## 已知限制

- 只有兩人對戰。命中判定是「準心上有沒有人」，不會分辨是誰，所以旁人入鏡也會被算成對手。
- 太暗、逆光、距離太遠或只露出一小部分身體時，可能判定不到。
- 單人模式只偵測轉向。走動時，無人機會跟著你移動。
- 命中由雙方手機互相回報，沒有防作弊。
- 配對使用 PeerJS 的免費公用伺服器，偶爾可能忙碌。配對完成後，遊戲資料在兩支手機之間傳送。

## 檔案

| 檔案 | 內容 |
|---|---|
| `js/main.js` | 遊戲流程。武器傷害、彈匣、護盾、勝利回合數在最上面，可直接改 |
| `js/world.js` | 3D 槍枝、無人機、光彈。敵人的血量、速度、傷害在 `KINDS` |
| `js/sense.js` | 鏡頭和動作感測器 |
| `js/detect.js` | 人體辨識和命中部位判定 |
| `js/net.js` | 兩支手機連線 |
| `js/sound.js` | 音效 |

在電腦上測試：在這個資料夾執行 `python3 -m http.server`，開 `http://localhost:8000`，用滑鼠拖曳轉向。

## 使用的套件

three.js（MIT）、TensorFlow.js（Apache 2.0）、PeerJS（MIT）、MoveNet 模型（Apache 2.0，檔案取自 @vladmandic/human-models，MIT）。
