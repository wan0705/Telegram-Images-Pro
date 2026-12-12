<p align="center">
  <img src="docs/logo.svg" width="104" height="104" alt="Telegram Images Pro" />
</p>

<h1 align="center">Telegram Images Pro</h1>

<p align="center">
  跑在 Cloudflare Pages 上的开源图床：Telegram 频道或 R2 存储，边缘鉴权，ReUI 界面。
</p>

<p align="center">
  <img src="https://img.shields.io/badge/license-MIT-18181b?style=flat" alt="license" />
  <img src="https://img.shields.io/badge/Cloudflare-Pages-F38020?style=flat&logo=cloudflare&logoColor=white" alt="cloudflare pages" />
  <img src="https://img.shields.io/badge/React-19-18181b?style=flat&logo=react&logoColor=61DAFB" alt="react" />
  <img src="https://img.shields.io/badge/Vite-7-646CFF?style=flat&logo=vite&logoColor=white" alt="vite" />
  <img src="https://img.shields.io/badge/Tailwind_CSS-4-06B6D4?style=flat&logo=tailwindcss&logoColor=white" alt="tailwind" />
  <img src="https://img.shields.io/badge/UI-ReUI-18181b?style=flat" alt="reui" />
</p>

<p align="center">
  <a href="#快速开始">快速开始</a> ·
  <a href="#架构">架构</a> ·
  <a href="#配置项">配置项</a> ·
  <a href="#api">API</a> ·
  <a href="#本地开发">本地开发</a> ·
  <a href="#常见问题">常见问题</a>
</p>

---

## 特性

- **不花钱也能跑**：全部依赖 Cloudflare 免费额度，不需要服务器、不需要域名，`*.pages.dev` 直接可用。
- **两种存储后端**：默认写 Telegram 频道，也可用环境变量切到 R2。每个文件记住自己存在哪，切换后旧链接照样能打开。
- **边缘鉴权**：登录态由 Pages Middleware 在边缘校验，未登录时 HTML 根本不下发，直接 302 到登录页，不会先闪一下受保护内容。
- **持久化会话**：登录 Cookie 默认 30 天有效，关闭浏览器后仍在；可用 `SESSION_MAX_AGE` 调整。
- **完整管理台**：列表 / 卡片 / 瀑布流三种视图，黑白名单、批量复制与下载、拖拽上传、移动端底部导航。
- **上传体验**：拖拽、粘贴、远程 URL 三种入口，并发 3 个，逐文件进度，失败可重试或取消，输出 URL / Markdown / BBCode / HTML 四种格式。
- **可选能力**：图片审查（Workers AI）、短链接、防盗链、白名单模式、上传接口 Basic Auth。
- **部署自检**：缺哪个环境变量或绑定，首页直接指出来，而不是等第一次上传才报错。

## 架构

```mermaid
flowchart LR
  subgraph Client["浏览器"]
    UI["React 19 + ReUI<br/>登录 · 上传 · 管理台"]
  end

  subgraph Edge["Cloudflare Pages"]
    MW["Middleware<br/>会话门禁 / 302"]
    FN["Functions<br/>/upload · /file/:id · /api/*"]
    KV[("KV: img_url<br/>元数据 · 短链 · 黑白名单")]
  end

  subgraph Storage["存储后端"]
    TG["Telegram Bot API<br/>频道消息"]
    R2["Cloudflare R2<br/>对象存储"]
  end

  UI -->|"GET /"| MW
  MW -->|"已登录"| UI
  MW -->|"未登录"| LOGIN["/login"]
  UI -->|"POST /upload"| FN
  UI -->|"GET /file/:id"| FN
  FN <--> KV
  FN -->|"STORAGE_PROVIDER=telegram"| TG
  FN -->|"STORAGE_PROVIDER=r2"| R2
```

一次上传的路径：

| 步骤 | 位置 | 做什么 |
| --- | --- | --- |
| 1 | `functions/_middleware.js` | 校验 `admin_token` Cookie 或 Basic Auth，未通过则 302 到 `/login` |
| 2 | `src/pages/Home.tsx` | 前端先校验类型与体积，再 `POST /upload`（multipart 或 JSON 远程抓取） |
| 3 | `functions/upload.js` | 解析表单、分配短链 ID、按 `STORAGE_PROVIDER` 选择后端 |
| 4 | `functions/storage/*` | 写入 Telegram 频道或 R2，返回文件 ID |
| 5 | `functions/utils/metadata.js` | 把文件名、体积、后端、短链写进 KV（绑定了 `img_url` 才启用） |
| 6 | `functions/file/[id].js` | 读取时按元数据回源，带 ETag 与一年 `immutable` 边缘缓存 |

## 技术栈

| 层 | 选型 |
| --- | --- |
| 前端 | React 19、Vite 7、TypeScript 5、Tailwind CSS 4 |
| 组件 | [ReUI](https://github.com/keenthemes/reui) base 版（copy-and-own，源码在 `src/components/ui`） |
| 后端 | Cloudflare Pages Functions（文件路由）+ KV + R2 |
| 存储 | Telegram Bot API / Cloudflare R2 |
| 测试 | Mocha（单元）、Playwright（端到端，可选） |

## 快速开始

准备一个 Cloudflare 账户即可。

1. **Fork 仓库**，然后在 `Workers 和 Pages` → `创建` → **`Pages`** → `连接到 Git` 里选中它。
2. **填写构建配置**（这一步不能留空）：

   | 字段 | 值 |
   | --- | --- |
   | Framework preset | `None` |
   | Build command | `npm run build` |
   | Build output directory | `dist` |
   | Root directory | 留空 |

3. **添加环境变量** `TG_Bot_Token` 与 `TG_Chat_ID`（见下一节），保存后**重新部署一次**。
4. 打开 `https://<项目名>.pages.dev`，上传第一张图。

> `functions/` 目录必须留在仓库根目录，Pages 会自动加载；它和 `dist` 是两回事，不要把它挪进去。
>
> 想用命令行部署：`npm run deploy`（= `vite build` + 产物校验 + `wrangler pages deploy dist`）。不要用 `wrangler pages deploy .`，那会把源码当静态资源发布，页面必然白屏。

## 获取 Telegram Bot Token 与 Chat ID

1. 在 Telegram 里找 [@BotFather](https://t.me/BotFather)，发送 `/newbot`，按提示取名，拿到形如 `123468:AAxxxGKrn5` 的 **Bot Token**。
2. 新建一个频道（或群组），把刚创建的 Bot 拉进去，设为**管理员**。
3. 频道 ID 一般是 `-100` 开头的数字。把 Bot 拉进频道后，访问 `https://api.telegram.org/bot<Token>/getUpdates`，或转发一条频道消息给 [@userinfobot](https://t.me/userinfobot)，即可拿到 **Chat ID**。
4. 把这两个值填进 Pages 的环境变量，重新部署。

## 配置项

所有配置都在 Pages 项目的 `设置` 里完成。**修改环境变量或绑定后，需要重新部署才生效。**

### 必填

| 变量 | 示例 | 说明 |
| --- | --- | --- |
| `TG_Bot_Token` | `123468:AAxxxGKrn5` | BotFather 签发的 Token |
| `TG_Chat_ID` | `-1001234567890` | 目标频道 ID，Bot 必须是管理员 |

### 鉴权

| 变量 | 示例 | 说明 |
| --- | --- | --- |
| `BASIC_USER` | `admin` | 管理台用户名；不设置则后台无需登录 |
| `BASIC_PASS` | `admin-password` | 管理台密码，需与 `BASIC_USER` 同时设置 |
| `SESSION_MAX_AGE` | `2592000` | 登录 Cookie 有效期（秒），默认 30 天，允许 1 小时 ~ 1 年 |
| `UPLOAD_BASIC_USER` | `uploader` | 上传接口 Basic Auth 用户名，不设置则公开上传 |
| `UPLOAD_BASIC_PASS` | `strong-password` | 上传接口密码，需成对设置 |

### 存储

| 变量 | 示例 | 说明 |
| --- | --- | --- |
| `STORAGE_PROVIDER` | `telegram` | 新文件写入哪个后端：`telegram`（默认）或 `r2` |
| `MAX_UPLOAD_MB` | `50` | 单文件上限（MB），默认 50，最大 200 |

### 展示

| 变量 | 示例 | 说明 |
| --- | --- | --- |
| `SITE_NAME` | `My Images` | 站点名，用于页头品牌与页脚版权行，通过 `GET /api/config` 下发 |
| `SITE_TITLE` | `My Images \| Home` | 浏览器标签页标题 |
| `SITE_BACKGROUND` | `https://.../bg.jpg` | 首页背景图 |
| `HIDE_ADMIN_ENTRY` | `true` | 隐藏首页的后台入口（`/admin` 本身仍可访问） |

### 功能开关

| 变量 | 示例 | 说明 |
| --- | --- | --- |
| `ENABLE_SHORT_URLS` | `true` | 返回 `/file/AbC123` 形式的短链，需绑定 KV |
| `SHORT_URL_LENGTH` | `6` | 短链长度，4–16，默认 6 |
| `ALLOWED_REFERERS` | `myblog.com,*.example.com` | 防盗链白名单，逗号分隔；空 Referer 与本站始终放行 |
| `WhiteList_Mode` | `true` | 白名单模式：只有加入白名单的文件才能加载 |
| `MODERATION_PROVIDER` | `cloudflare-ai` | 图片审查：`cloudflare-ai` / `moderatecontent` / `none` |
| `MODERATION_AI_MODEL` | `@cf/meta/llama-3.2-11b-vision-instruct` | 指定 Workers AI 视觉模型；不填则按内置降级链尝试 |
| `CF_ACCOUNT_ID` / `CF_API_TOKEN` | `abc123` / `token` | 同时设置可实时发现现役模型，Token 只需 `Workers AI: Read` |
| `ModerateContentApiKey` | `abc123` | 旧版审查服务，已停止新用户注册 |
| `disable_telemetry` | `true` | 关闭远端遥测（Sentry）。**建议开启**，否则部分运行时下上传会报 `ReadableStream locked` |

### 绑定

在 `设置` → `函数` 里添加：

| 类型 | 变量名 | 作用 |
| --- | --- | --- |
| KV 命名空间 | `img_url` | 后台图片管理、短链、黑白名单 |
| R2 存储桶 | `img_r2` | 配合 `STORAGE_PROVIDER=r2` |
| Workers AI | `AI` | 启用内置图片审查 |

## API

### 上传

```bash
curl -F "file=@/path/to/image.png" https://your.domain/upload
```

返回：

```json
[{ "src": "/file/abc123def456.png" }]
```

设置了上传保护时带 Basic Auth：

```bash
curl -u uploader:strong-password -F "file=@image.png" https://your.domain/upload
```

也支持 JSON 远程抓取（由服务端下载后转存）：

```bash
curl -X POST https://your.domain/upload \
  -H "Content-Type: application/json" \
  -d '{"url":"https://example.com/a.jpg"}'
```

### 会话

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `POST` | `/api/login` | `{"username","password"}`，成功下发 `admin_token`（HttpOnly、SameSite=Lax、默认 30 天） |
| `POST` | `/api/logout` | 清除会话 Cookie |
| `GET` | `/api/check` | 返回 `true` / `false`，供前端判断登录态 |
| `GET` | `/api/config` | 站点名、标题、背景、上传限制、部署自检结果 |

### 文件与管理

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/file/:id` | 读取文件，带 ETag 与边缘缓存 |
| `GET` | `/api/manage/list` | 分页列出文件（需登录） |
| `POST` | `/api/manage/delete/:id` | 删除记录 |
| `POST` | `/api/manage/block/:id` | 拉黑 / 取消拉黑 |
| `POST` | `/api/manage/white/:id` | 加入 / 移出白名单 |

> 使用 Telegram 存储时，上传受 Bot API 速率限制（每频道约 20 条消息/分钟），批量上传请控制节奏，或改用 R2。

## 本地开发

```bash
npm install
npm run dev        # 仅前端 :5173，/api /upload /file 代理到 :8080
npm run build      # 产出 dist/
npm run start:r2   # 构建并启动完整站点 :8080，本地模拟 R2，无需 Telegram 凭据
npm start          # 构建并启动，使用 Telegram 后端（需要 TG_Bot_Token / TG_Chat_ID）
npm test           # 单元测试（Mocha）
```

打开 <http://localhost:8080> 会跳到登录页，用启动命令里的 `admin` / `123` 登录。数据写在 `./data`，删掉即重置。

端到端测试用 Playwright，未列入依赖，首次需自行安装：

```bash
npm install --no-save playwright && npx playwright install chromium
npm run start:r2   # 终端 1
npm run test:e2e   # 终端 2
```

可用环境变量：`E2E_BASE_URL`（默认 `http://localhost:8080`）、`E2E_CHROMIUM`（指定 Chromium 路径）。

## 目录结构

```
index.html / login.html / admin.html   三个 Vite 入口
src/entries/                           各入口的挂载点
src/pages/                             Home / Login / Admin
src/components/ui/                     ReUI base 组件（button、card、dialog、tabs…）
src/components/reui/                   ReUI 扩展组件（badge、alert、file-type…）
src/styles/globals.css                 主题令牌 + Tailwind 入口
src/styles/style-nova.css              ReUI nova 设计系统（cn-* 语义类）
functions/
  _middleware.js                       页面级会话门禁
  upload.js                            上传入口
  file/[id].js                         文件读取与缓存
  api/                                 登录、配置、自检、管理接口
  storage/                             telegram.js / r2.js
  utils/session.js                     会话 Cookie 的签发与校验
  utils/metadata.js                    KV 元数据
docs/logo.svg                          仓库图标
scripts/verify-dist.mjs                部署前产物校验
```

## 常见问题

**打开页面一片空白**

部署到 Pages 的是源码目录，不是构建产物。检查 Build command 是否为 `npm run build`、输出目录是否为 `dist`。自检：

```bash
curl -s https://your.domain/login | grep -o 'src="[^"]*"'
```

出现 `/assets/login-xxxx.js` 才对，出现 `/src/entries/login.tsx` 就是没构建。

**`npm ci` 报 lock 文件不同步**

`package-lock.json` 过期。用 npm 10 重建后提交：

```bash
rm -f package-lock.json
npx npm@10.9.9 install --no-audit --no-fund
npx npm@10.9.9 ci --dry-run
```

**上传返回 `This ReadableStream is currently locked to a reader`**

旧版 `functions/upload.js` 在读取表单后又调用了 Sentry 包装，导致请求体被二次访问。本版已修复；如果用的是旧代码，先加环境变量 `disable_telemetry=true` 并重新部署。

**图片超过 20MB 打不开**

Telegram Bot API 的 `getFile` 上限是 20MB，超过会传上去但取不回来。改用 R2 存储可解除该限制。

**改了环境变量没反应**

Pages 的环境变量在下次部署时生效，改完记得重新部署。

## 使用限制

- Telegram 存储：单文件实际上限约 20MB，每频道约 20 条消息/分钟。
- Cloudflare Functions 免费版：每天 100,000 请求。
- KV 免费版：每天 1,000 次写入、100,000 次读取、1,000 次删除与列出。
- R2 免费版：每月 10GB 存储、100 万次 A 类操作。

超出后只会停用对应能力，不会让整站挂掉；需要更高额度可在 Cloudflare 购买 Workers 付费版。

## 许可

[MIT](LICENSE)

界面基于 [ReUI](https://github.com/keenthemes/reui) 构建，组件源码随仓库提供，不依赖外部 CDN。
