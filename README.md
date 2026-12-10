# Poe Toolkit · 流放之路工具箱

Path of Exile 攻略站 / 资料站汉化扩展，基于 Chrome / Edge Manifest V3，本地词表结合在线翻译，首次安装默认**繁體中文**。

- **中文名**：流放之路工具箱
- **英文名**：Path of Exile Toolkit
- **当前版本**：0.1.0（BUILD `2026-12-10l`）
- **适用浏览器**：Chrome / Edge（Chromium 110+，推荐最新版）

---

## 功能

### 攻略 / 资料站汉化

支持站点（设置页可逐个开关，首次安装全部开启）：

| 站点 | PoE1 | PoE2 |
|---|---|---|
| poe.ninja | `poe.ninja/poe1` | `poe.ninja/poe2` |
| Mobalytics | `mobalytics.gg/poe` | `mobalytics.gg/poe-2` |
| Maxroll | `maxroll.gg/poe` | `maxroll.gg/poe2` |
| pobb.in | `pobb.in` | `pobb.in` |
| FilterBlade | `filterblade.xyz` | `filterblade.xyz` |
| Craft of Exile | `beta.craftofexile.com` | `beta.craftofexile.com` |
| PoE Wiki | `poewiki.net` | — |
| PoE2 Wiki | — | `poe2wiki.net` |

- **术语优先**：物品、技能、词缀等短词优先命中本地词表，长句才交给在线翻译。
- **三语切换**：页面右上角悬浮球「简 / 繁 / EN」即时切换，默认繁體；选 EN 显示原版网页。
- **术语保护**：机翻前对专有名词、数字和占位符做保护，减少误译。
- **跟随站点语言**：Craft of Exile 自动读取站点 `?language=cn|tw|us`，不显示悬浮球。
- **站点开关**：关闭某站后，该站不做任何文本改写。

### 市集增强（官方交易页）

- 国际服 / 台服 / 国服交易页界面汉化。
- 简转繁输入（台服）。
- **词缀分档数值高亮**：绿色 = 接近顶档，黄色 = 达标，默认开启，可在设置中关闭。

### 翻译服务

在设置页「翻译服务」选择，默认 **Microsoft**：

| 服务 | 使用条件 |
|---|---|
| Microsoft | 免密钥，默认服务，支持简体 / 繁體 |
| Google | 免密钥 |
| 腾讯翻译君 | 免密钥 |
| Yandex | 免密钥，仅简体输出 |
| 火山翻译 | 免密钥，支持简体 / 繁體 |
| MyMemory | 免密钥，单次有字数限制 |
| DeepL | 需要 API Key，自动区分 Free / Pro 地址 |
| OpenAI 兼容 AI | 可填任意兼容地址，预置 DeepSeek、智谱 GLM、豆包 / 火山、Gemini、Index / 本地服务 |
| Anthropic 兼容 | Claude API Key + 模型 |
| 自定义 HTTP 请求 | 任意翻译接口，自定义地址、方法、请求头、请求体与响应路径 |

- 选中的服务失败时自动回退 Microsoft。
- 自定义请求占位符：`{{text}}`（原文）、`{{textJson}}`（JSON 转义原文）、`{{target}}`（`zh-Hans` / `zh-Hant`）、`{{targetCode}}`（`zh-CN` / `zh-TW`）。
- AI 服务会按当前语言档生成简体或繁體译文。

### 翻译优先级

**物品链接直查 → 本地词表整句 → `{0}` 模板匹配 → 在线翻译（术语保护）→ 保留原文**

≥ 8 词的长句只走在线翻译，避免碎片化半翻译。

### 弹窗导航

- PoE1 / PoE2 双列对照，同类站点同行。
- 简体 / 繁體 / English 切换会同步站点自带语言版本（如编年史 `cn/tw/us`、Craft of Exile `language=cn/tw/us`）。
- 右下角「设置」按钮直达设置页。

---

## 安装

本扩展未上架应用商店，使用「加载已解压的扩展程序」安装。

### 1. 获取文件

下载本仓库 ZIP 并解压，或直接克隆仓库。确保解压后的目录根部能看到 `manifest.json`。

### 2. Chrome

1. 地址栏打开 `chrome://extensions`。
2. 打开右上角「开发者模式」。
3. 点击「加载已解压的扩展程序」，选择包含 `manifest.json` 的目录。
4. 建议点击工具栏拼图图标，将 **Poe Toolkit** 固定到工具栏。

### 3. Edge

1. 地址栏打开 `edge://extensions`。
2. 打开左侧「开发人员模式」。
3. 点击「加载解压缩的扩展」，选择同一目录。

### 4. 首次使用

1. 打开上表中的任一支持站点。
2. 页面右上角出现「Poe Toolkit」悬浮球，默认显示繁體中文。
3. 点击悬浮球「简 / 繁 / EN」切换语言；点击工具栏图标打开导航弹窗。
4. 进入扩展设置页可调整站点开关、默认语言、翻译服务与词缀高亮。

> 首次翻译长句需要联网调用所选翻译服务；本地词表命中项不联网。

---

## 使用说明

### 设置页

- **网站汉化**：8 个支持站点的独立开关。
- **显示与语言**：简体 / 繁體 / English；可单独开关 poe.ninja Builds、Economy 页翻译。
- **翻译服务**：选择服务并填写对应密钥 / 地址 / 模型；AI 服务提供常用平台快速填入。
- **市集工具**：词缀分档数值高亮（默认开启）。
- **广告屏蔽**：不内置，提供可选扩展推荐。
- **关于与更新**：版本、词表版本、站点数量与安装说明。

### 市集页

- 打开官方交易页后，市集工具自动生效。
- 词缀分档高亮可在设置页关闭。
- 市集页的完整设置面板可在页面内点击插件悬浮球打开。

### 权限说明

- `storage` / `unlimitedStorage`：保存设置与翻译缓存。
- `scripting`：按需为 pobb.in 注册翻译脚本。
- 站点权限：覆盖支持的攻略站与市集站；`https://*/*` 与本地地址用于连接用户自行配置的翻译接口（自定义 / AI / DeepL 等）。

### 隐私

- 术语与词表命中内容全部在本地处理。
- 只有未命中的长句会发送到所选翻译服务。
- 自定义请求的目标地址由用户填写，文本会发送到该地址。
- 不包含统计、埋点或远程配置。

---

## 项目结构

```
poewa/
├── manifest.json                 # MV3 清单
├── background.js                 # 翻译服务代理、pobb.in 脚本注册
├── popup.html / popup-nav.js     # 双列导航弹窗
├── options.html / options.js     # 设置页
├── sites-data.js                 # 站点清单（弹窗与设置共用）
├── content-scripts/              # 市集汉化、词缀高亮、pobb 页面翻译
├── content/                      # 市集筛选匹配（MAIN world）
├── data/                         # 词缀分档规则
├── lib/                          # 高亮渲染工具
├── guide-translate/              # 攻略站翻译层
│   ├── core.js                   # {0} 模板匹配引擎（MIT，保留版权头）
│   ├── content.js                # 词典 → 模板 → 在线翻译 → 原文
│   ├── dict/                     # 简 / 繁词表（构建产物）
│   └── dict-src/                 # 术语源
├── json/                         # 市集本地化数据与词缀分档
├── icon/                         # 16–128 图标
└── _locales/                     # 扩展名称与描述
```

---

## 更新

本扩展为本地加载安装，**不会自动更新**：

1. 用新文件覆盖原目录。
2. 打开 `chrome://extensions`，点击扩展卡片上的刷新图标。
3. 刷新已打开的网页。

词表版本变化时，扩展会自动清理旧译文缓存。

---

## 已知限制

- 未上架应用商店，需要手动加载与更新。
- 市集交易页由市集模块独立控制，不在「网站汉化」的 8 个站点开关内。
- 在线翻译受网络、地区与限流影响；失败时回退 Microsoft。
- AI / DeepL / Anthropic 服务需要自备密钥与额度。
- 未内置本地离线翻译模型，可通过「自定义 HTTP 请求」接入本地服务。
- 首次在 pobb.in 使用翻译时，浏览器会请求该站点的访问权限。

---

## 来源与致谢

- **PoeXD 1.11.0**：市集汉化 / 翻译框架（MIT / 开源）
- **涂涂游戏·流放集市助手**：词缀分档高亮四件套移植
- **OpenCC**（opencc-data 1.4.2）：简繁字表
- **易翻 easy-trans 0.4.12**：模板匹配引擎 translation-core.js（MIT）；其词典仅作离线核对参考，未随包分发

词表数据抓取自 poedb.tw / 流放之路编年史，**仅供学习研究，版权归原站点所有**。

---

## 许可证

本项目采用 [MIT License](LICENSE) 开源。第三方组件（如 `guide-translate/core.js`）保留其原始版权与许可声明。
