<div align="center">

<img src="assets/banner.png" alt="抖音私信图文下载器 Douyin DM Image Downloader" width="100%">

# 抖音私信图文下载器

### Douyin DM Image Downloader

**原图 · 无水印 · 批量提取** —— 书签提取 + 图形界面，单条链接也能下

**Original resolution · No watermark · Batch extraction** — bookmarklet + GUI, single-link supported

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![Python 3.8+](https://img.shields.io/badge/Python-3.8%2B-blue.svg)](https://www.python.org/downloads/)
[![Platform: Windows](https://img.shields.io/badge/Platform-Windows-0078D6.svg)](#快速开始单条下载)
[![No watermark](https://img.shields.io/badge/Watermark-free-green.svg)](#常见问题)

[中文](#中文) · [English](#english)

</div>

---

## ✨ 功能 / Features

| 功能 | 说明 |
| --- | --- |
| 🎬 单条链接下载 | 粘贴分享链接或整段分享文案，整组图片一次下好 |
| 📩 私信批量提取 | 书签/油猴面板按日期范围慢滑提取，防漏收、确认制停止 |
| 🖼️ 原图无水印 | 原图尺寸逐张校验，逐张落盘不打包，按作者_作品ID 分文件夹 |
| 🔁 增量去重 | 重新提取再跑，只补新增，已下过的自动跳过 |
| 🖥️ 图形界面 + 命令行 | 小白双击界面，极客用命令行 |

| Feature | Description |
| --- | --- |
| 🎬 Single-link download | Paste a share link or full share text; whole image set in one click |
| 📩 DM batch extraction | Bookmarklet/userscript panel, date-range slow-scroll extraction, no missed cards |
| 🖼️ Original, no watermark | Per-image size checks, individual files, per-post folders |
| 🔁 Incremental | Re-run anytime; only new posts are downloaded |
| 🖥️ GUI + CLI | Friendly GUI for everyone, CLI for power users |

---

## 中文

抖音图文原图下载工具：**无水印、原图尺寸**。两种用法：

1. **单条下载**：刷到好看的图文，复制分享链接，粘贴进来点一下，整组图片下好。
2. **私信批量下载**：把你转发到私信里的图文作品批量提取、一次下完；以后有新的再跑一遍，只补新增，不重复下。

> 界面里显示「视频无法查看」的图文卡片也能下——提取的是卡片数据里的作品 ID，不依赖界面预览。

---

## 快速开始（单条下载）

需要 Python 3.8+（[python.org](https://www.python.org/downloads/) 下载，Windows 安装时勾选 *Add Python to PATH*；自带图形界面组件，无需额外安装）。

```bash
python app.py
```

打开后把抖音分享链接（或整段分享文案）粘贴到最上面的输入框，点「下载这一条」。图片保存在你选的文件夹里，按 `作者_作品ID` 分文件夹，逐张图片文件，不打包。

不想开界面也可以用命令行：

```bash
python downloader/download.py --url "粘贴分享链接" --out ./downloads
```

---

## 私信批量下载（三步）

### 第 1 步：装提取书签（二选一）

**书签版（推荐，不用装插件）**

1. 打开 [`extract/bookmarklet.txt`](extract/bookmarklet.txt)，复制里面整行内容（以 `javascript:` 开头）。
2. 在浏览器收藏夹里新建一个书签，名称随便（如「抖音图文提取」），网址粘贴刚才复制的内容。

**油猴版**：装了 Tampermonkey 的话，把 [`extract/userscript.user.js`](extract/userscript.user.js) 导入即可，之后抖音页面右下角会出现「图文提取」按钮。

### 第 2 步：提取清单

1. 电脑浏览器打开抖音网页版，登录后打开目标私信对话，**滑到最底部**（最新消息）。
2. 点书签（或油猴按钮），弹出提取面板。面板**可以拖动**：按住标题栏拖到顺手的位置（鼠标、触摸都行），不会超出屏幕，下次打开还记在上次的位置，不挡私信内容。
3. 选开始日期和截止日期：面板上两个并排日期卡，左边**开始是最新一天（默认今天），右边截止是往前收到哪天为止（含当天）**。比如开始选 12 月 26 日、截止选 12 月 24 日，就收 24、25、26 三天，两端当天的全部都会收，不会漏掉上半天。两个日期填反了也没关系，程序会自动认。也可以点快捷按钮一键选：**今天 / 昨天 / 近3天 / 近7天 / 不限日期**（不限 = 收集到最顶，再点一次取消）。

   日期按日历日算：凌晨的消息算当天。比如开始选 12 月 26 日、截止选 12 月 25 日，收 25、26 两天，含 26 日凌晨。清单里每条带 `date`、`rawDate` 和 `time`。
4. 点「开始提取」，它会**慢滑**往上收集（每轮 0.4 屏、间隔 800ms，先收集再滑动，列表加载新内容时还会原地等一轮）——滑太快虚拟列表中间的卡片还没加载就会被跳过漏掉。面板状态区大数字实时显示已收集条数，旁边是当前滑到的日期和目标日期。期间**不要切换对话、不要手动滑动**，也不要切到别的标签页太久（面板本身可以拖动挪位置，不影响提取）。
5. 滑过截止日期（出现更早的日期标签）后不会立刻停，而是进入**确认**：面板显示「已到截止日之前，确认中 x/3」并有进度条，继续慢滑，连续 3 轮区间内没有新增才停止导出，只保留区间内的记录，下载清单文件 `douyin_ids.json`。这样截止日当天不会因为卡片没加载完而漏收。中途想停点「停止并保存」，已收集的不丢。面板底部小字会显示识别到的标签原文和换算结果；如果一直显示「日期识别中」，把小字内容截图反馈即可定位。

   私信日期标签按远近分三档，面板都解析：

   - **最近档**：「25号/二十五号」、今天/昨天/前天、「22分钟前」「3小时前」、「凌晨一点」「昨天23点」「昨天晚上八点」「昨天下午五点」「昨天上午十一点」「昨天凌晨三点」「昨天凌晨十二点零一分」；
   - **中期档**：「星期五」「周二」，可带时间，如「星期五晚上八点」「周五 20:54」；
   - **远期档**：「12月20日/号」「12/25」「12-25」「2026年12月25日」，可带时间。

   星期超过一周会重名、月/日跨年会重名、「X号」跨月会重名，面板按滑动顺序消歧：从最新往旧走日期必须单调不增，换算结果晚于下一张标签时，星期档减 7 天、月/日档减一年、X号档减一个月。所以请从最底部开始提取，锚点才准。例如开始选 26 日、截止选 25 日：26 日凌晨一点归 26 日、昨天（25 日）凌晨三点归 25 日，都会收；滑到 24 日的标签才自动停。

### 第 3 步：批量下载

```bash
python app.py
```

在「批量下载」区选择刚下载的 `douyin_ids.json`（装了可选组件 `tkinterdnd2` 时也可以直接把文件拖进窗口），选好保存文件夹，点「开始批量下载」。进度条和日志实时显示。

命令行版：

```bash
python downloader/download.py douyin_ids.json --out ./downloads
```

**增量**：下载状态记在保存目录的 `.download_state.json` 里。以后私信里有新图文，重新提取一份清单再跑一次，已下载过的自动跳过，只下新增。

---

## 常见问题

**图片是原图吗？有水印吗？**
是原图尺寸、无水印。下载的是服务器上与原图同尺寸的无水印图片档，逐张校验尺寸；极少数图片服务器只给较小尺寸，会在日志和 `not_original.json` 里标注。作者自己把水印/文字做进画面里的，属于图片内容本身，下载后仍会有。

**私信里「视频无法查看」的卡片能下吗？**
能。网页版私信不支持预览图文卡片，所以显示「无法查看」，但卡片数据里有作品 ID，提取面板照样收集，下载不受影响。

**为什么有几条下不了？**
两种情况：① 那条是**视频**，本工具只下图文，会自动跳过并提示；② 作品已被作者**删除或设为私密**，服务器上查不到，客观下不了。这两类都会列在保存目录的 `no_images.json` 里并附原因。

**下载失败了怎么办？**
工具会自动换链接、间隔重试；整批里失败的条目下次运行会自动再试，不用从头来。

**需要登录账号吗？会不会封号？**
下载环节免登录。提取环节只是在你自己已登录的浏览器页面里读取私信卡片数据，不发送消息、不点赞关注。滑动速度已放慢，但仍建议不要短时间反复全量提取。

**跨年收集（如 12 月到次年 1 月）？**
可以一次收：面板内部日期带年份，1 月往上滑到 12 月的标签自动归上一年，开始/截止日期按真实年月日选即可。

---

## 项目结构

```
app.py                    图形界面（单条 + 批量）
downloader/core.py        核心逻辑：链接解析、下载、增量去重
downloader/download.py    命令行版
extract/panel.js          提取面板源码（书签/油猴共用）
extract/bookmarklet.txt   书签版（复制整行建书签）
extract/userscript.user.js 油猴版
extract/collect.js        控制台版提取脚本（极客备用）
```

## 免责声明

本工具仅供个人备份自己有权保存的内容使用。请勿用于侵犯他人版权、批量抓取商用等用途；使用本工具产生的后果由使用者自行承担。抖音接口随时可能变化，工具可能失效。

## License

[MIT](LICENSE)

---

## English

A Douyin (Chinese TikTok) image-post downloader: **watermark-free, original resolution**. Two modes:

1. **Single-link download**: copy a share link, paste it in, one click downloads the whole image set.
2. **DM batch download**: extract image posts forwarded into a private-message thread and download them all at once; re-run later to fetch only new ones (incremental, no duplicates).

> Image cards that show "video unavailable" in the web DM view still download — extraction reads the post ID from card data, not the preview.

### Quick start (single link)

Requires Python 3.8+ ([python.org](https://www.python.org/downloads/); on Windows tick *Add Python to PATH*; GUI included, no extra installs).

```bash
python app.py
```

Paste a Douyin share link (or the full share text) into the top input and click the download button. Images are saved per post in `author_postID` folders as individual files, no archives.

CLI alternative:

```bash
python downloader/download.py --url "paste share link" --out ./downloads
```

### DM batch download (3 steps)

**Step 1 — install the extraction bookmarklet (either option)**

- *Bookmarklet (recommended, no extension)*: open [`extract/bookmarklet.txt`](extract/bookmarklet.txt), copy the whole line (starts with `javascript:`), create a browser bookmark with any name and paste it as the URL.
- *Userscript*: import [`extract/userscript.user.js`](extract/userscript.user.js) into Tampermonkey; an extraction button appears at the bottom-right of Douyin pages.

**Step 2 — extract the list**

1. Open Douyin web, log in, open the target DM thread and scroll to the very bottom (newest messages).
2. Click the bookmarklet. The panel is **draggable** by its title bar (mouse/touch), stays on screen, and remembers its position.
3. Pick start and end dates: left card is the **start (newest day, default today)**, right card is the **end (collect back to this day, inclusive)**. E.g. start Dec 26, end Dec 24 collects 24–26 in full. Reversed input is auto-corrected. Quick buttons: Today / Yesterday / Last 3 days / Last 7 days / No limit. Dates use calendar days (after-midnight messages count as that day).
4. Click start. It **slow-scrolls** upward (0.4 viewport per 800 ms, collecting before each scroll, pausing when new content loads) so virtualized cards are not skipped. The panel shows a live count, current date reached, and target date. Do not switch threads or scroll manually meanwhile.
5. Past the end date it enters a **confirmation** phase (progress x/3): it keeps slow-scrolling and only exports after 3 consecutive rounds with no new in-range items, then downloads `douyin_ids.json`. Stop anytime with "stop and save" — collected items are kept.

Date labels are parsed at all ranges: recent ("25th", today/yesterday, "22 minutes ago", "1 AM", "yesterday 11 PM" in Chinese), mid-range (weekday names, optionally with time), and old ("Dec 20", "12/25", full dates). Weekday/month-day repeats across weeks, months and years are disambiguated by scroll order (dates must be monotonic), so always start from the bottom.

**Step 3 — batch download**

```bash
python app.py
```

Pick the downloaded `douyin_ids.json` in the batch section (drag-and-drop works if optional `tkinterdnd2` is installed), choose a save folder, start. Progress bar and log update live.

CLI:

```bash
python downloader/download.py douyin_ids.json --out ./downloads
```

**Incremental**: state lives in `.download_state.json` in the save folder. Re-extract and re-run anytime; already-downloaded posts are skipped.

### FAQ

**Original quality? Watermark?**
Original dimensions, no watermark. Each image is size-checked; the rare image the server only serves smaller is logged in `not_original.json`. Watermarks baked into the artwork by the author remain, as they are part of the image.

**Cards showing "video unavailable"?**
They work. The web DM view cannot preview image posts, but the card data carries the post ID.

**Why do a few items fail?**
Either the post is a **video** (skipped; this tool is images-only) or it was **deleted/made private** (gone from the server). Both are listed with reasons in `no_images.json`.

**Download failures?**
Automatic link-switching and spaced retries; failed items retry on the next run.

**Login / account risk?**
Downloading needs no login. Extraction only reads card data in your own logged-in browser page — no messages sent, no likes/follows. Scrolling is deliberately slow; still, avoid repeated full extractions in a short time.

**Cross-year ranges (Dec → Jan)?**
Supported in one run: internal dates carry the year, December labels reached from January resolve to the previous year.

### Project layout

```
app.py                    GUI (single + batch)
downloader/core.py        Core logic: link parsing, download, incremental dedupe
downloader/download.py    CLI
extract/panel.js          Extraction panel source (shared by bookmarklet/userscript)
extract/bookmarklet.txt   Bookmarklet (copy whole line into a bookmark)
extract/userscript.user.js Userscript
extract/collect.js        Console extraction script (power-user fallback)
```

### Disclaimer

For personal backup of content you have the right to save only. Do not use for copyright infringement or commercial scraping; you bear the consequences of use. Douyin APIs may change and break this tool at any time.

### License

[MIT](LICENSE)
