# 评论风向仪 · B 站评论区分析

输入一个 B 站视频链接、BV 号、av 号或 b23.tv 短链，抓取视频信息与评论区样本，输出情绪分布、争议指数、讨论焦点、表达类型、时间趋势，并给出一段可读的风向总结。

React 19 + TypeScript + Vite 构建，本地运行，不依赖任何后端账号。

## 功能

- **视频信息**：封面、标题、UP 主、简介、分区、标签、播放/弹幕/点赞/投币/收藏/转发数
- **评论区抓取**：按「热门」排序翻页，可选 4 / 8 / 12 / 16 / 20 页（每页 20 条主楼评论）
- **风向分析**
  - 情绪分布：好评 / 中立 / 差评，附平均情绪分
  - 争议指数：0–100，衡量「正负意见是否势均力敌」以及「有多少人真的站了队」
  - 讨论焦点：按 n-gram 抽取高频词，做停用词、片段和重叠过滤，按出现次数与情绪着色
  - 表达类型：观点、玩梗、情绪、提问、短评、其他
  - 时间趋势：按小时 / 天 / 月自动聚合，柱子高度是评论量，颜色是情绪
  - 风向总结：模板化长文，含最高赞评论、讨论高峰、样本覆盖率
- **评论列表**：按情绪筛选、按热门/最新排序、关键词搜索、加载更多、楼中楼预览、CSV 导出
- **分享链接**：分析后地址栏自动写入 `?v=BV号`，刷新或转发可复现同一结果
- **回到首页**：查询结果页可点左上角品牌或「首页」按钮清空当前分析，回到起始页
- **AI 深度解读（可选）**：可配置任意数量的 OpenAI 兼容接口（DeepSeek、通义、Moonshot、本地 Ollama、One API 等），生成时选用其中一个

## 快速开始

```bash
cd C:\Users\xu192\Documents\bili-comment-insight
npm install
npm run dev
```

打开 http://localhost:5173 。

生产模式（构建后用 Node 静态服务 + 代理，端口 4173）：

```bash
npm start
# 或者分两步
npm run build
npm run serve
```

其他脚本：

```bash
npm run lint     # oxlint
npm run preview  # 预览 dist（仅静态，不带 /bili 代理时会失败）
```

> `npm run preview` 只做静态预览，`/bili` 与 `/api/*` 代理只在 `npm run dev` 和 `npm run serve` 下可用。

## 为什么需要本地代理

B 站接口有两个限制：

1. 浏览器直连 `api.bilibili.com` 会被 CORS 拦截；
2. 评论接口 `/x/v2/reply/wbi/main` 需要 WBI 签名，且对 Referer 敏感。

所以项目里有一层同源代理：

- 开发环境：`vite.config.ts` 的 `server.proxy` 把 `/bili/*` 转发到 `https://api.bilibili.com`，并补上 `Referer` / `Origin` / `User-Agent`
- 生产环境：`server/index.mjs` 用 Node 原生 http 做同样的事，另外提供 `/api/resolve`（b23.tv 短链解析）、`/api/llm`（AI 接口转发）和 `/api/health`

签名逻辑在 `src/lib/wbi.ts`：从 `nav` 接口取 `wbi_img.img_url` / `sub_url`，按 mixinKey 表重排取前 32 位，参数排序、过滤 `!'()*`、URL 编码后拼 `wts`，最后 MD5 得到 `w_rid`。密钥缓存 10 分钟。

## 分析口径（重要）

- **样本不是全量**。默认取「热门」排序的前 N 页主楼评论，楼中楼不计入统计。页面上的「样本覆盖」= 抓取条数 ÷ 视频总评论数，通常只有 0.1%–1%，属于热门评论区的风向，不代表全部评论。
- **情绪判定是规则式的**，不是大模型：词典命中 + 否定词 + 程度副词 + B 站表情 + 标点/笑声，归一化后以 ±0.18 为阈值分好评/差评，其余为中立。反讽、方言、长段论证容易判不准。
- **争议指数** = 正负平衡度 × 参与度 × 100。平衡度 = 1 − |好评−差评| /（好评+差评），参与度 =（好评+差评）/ 总数。所以「大多数人中立、少数人吵得势均力敌」不会拿到高分。
- **关键词**用 2–4 字 n-gram 统计，做了停用词、首尾虚词、邻字固定（片段）和最长重叠过滤；中文没有分词，仍可能出现「看着像词但没意义」的碎片，点词条可以自己去评论区核对。
- **时间趋势**按评论发布时间聚合：跨度 ≤ 2 天按小时，> 90 天按月，其余按天。

## AI 解读

点齿轮或「配置并生成」，可以添加任意数量的接口：

| 字段 | 示例 |
| --- | --- |
| 显示名称 | `DeepSeek` |
| 接口地址 | `https://api.deepseek.com/v1` |
| 模型名 | `deepseek-chat` |
| API Key | `sk-...`（本地 Ollama 可留空） |
| 额外请求头 | 可选，每行一条 `Header: Value` |

- 配置只存在当前浏览器的 `localStorage`，请求经本地 `/api/llm` 转发到你填的地址，不经过第三方。
- 开发环境 `npm run dev` 和生产环境 `npm start` 都提供 `/api/llm`。若只跑静态预览（`npm run preview` 且未走该中间件），AI 请求会失败。
- 接口地址会自动补 `/chat/completions`；若已写完整路径则原样使用。超时 60 秒。
- 不兼容 OpenAI Chat Completions 格式的接口无法直接接入。
- 不配置也能用，规则式的「风向总结」是完整可用的。
- 上面这套是本地自备 Key。部署到 GitHub Pages 时改走服务端口令，浏览器里不再填写模型 Key，见下一节。

## 部署到 GitHub Pages

Pages 只托管静态文件，不能跑 `server/index.mjs`。B 站代理、短链解析和模型调用放到 Cloudflare Worker 上。模型 Key 只存在 Worker 密钥里，不进仓库、不进 Pages 构建产物。

页面上要填的是另一串**访问口令**。没有口令就不能调用模型；口令只留在当前浏览器会话。同一 IP 每分钟最多 10 次生成。口令如果泄露，别人可以消耗你的额度，立刻换掉 `ACCESS_TOKEN` 即可，不用把模型 Key 暴露出来。

### 1. 部署 Worker

```bash
npx wrangler login
npx wrangler secret put ACCESS_TOKEN
npx wrangler secret put LLM_PROFILES
npm run worker:deploy
```

`LLM_PROFILES` 贴一行 JSON，可放多个模型，例如：

```json
[{"id":"glm","name":"GLM-5.3-Flash","baseUrl":"https://open.bigmodel.cn/api/paas/v4","model":"glm-5.3-flash","apiKey":"你的Key"}]
```

本地试 Worker 时，把同一内容写进 `.dev.vars`（已在 `.gitignore` 里，样例是 `.dev.vars.example`），然后 `npm run worker:dev`。

在 `wrangler.toml` 里把 `ALLOWED_ORIGINS` 设成 Pages 的源站，例如 `https://你的用户名.github.io`。不要把 Key 写进这个文件。

部署完成后记下地址，形如 `https://bili-comment-insight.<账号>.workers.dev`。

### 2. 发布 Pages

仓库需要在 `main` 或 `master`。GitHub 仓库 Settings → Secrets and variables → Actions → Variables，新建 `API_BASE`，值就是上面的 Worker 地址，不要带末尾斜杠。

Settings → Pages → Build and deployment，Source 选 **GitHub Actions**。推送到 `main` 后，`.github/workflows/pages.yml` 会构建并发布。

构建时：

- `VITE_AI_MODE=server`，页面不再接收浏览器里填写的模型 Key
- `VITE_API_BASE` 指向 Worker
- 项目站点（`用户名.github.io/仓库名/`）会自动把 Vite `base` 设成 `/仓库名/`；用户主页仓库 `用户名.github.io` 则用 `/`

模型 Key 不要放进 Actions secrets 再打进前端。Pages 构建根本不需要它。

### 自建 Node 时的同一套保护

`npm start` 只要同时设置环境变量 `ACCESS_TOKEN` 和 `LLM_PROFILES`，就会拒绝浏览器传来的 Key，规则与 Worker 相同。两个变量都空着时，仍是本地自备 Key，方便 `npm run dev`。

## 目录结构

```
bili-comment-insight/
├─ src/
│  ├─ components/        # SearchBar / VideoCard / InsightPanel / CommentList / AiDialog / Icons
│  ├─ lib/
│  │  ├─ bili.ts         # 视频、标签、评论抓取与错误映射
│  │  ├─ wbi.ts          # WBI 签名
│  │  ├─ parse.ts        # 链接 / BV / av / 短链解析
│  │  ├─ analyze.ts      # 情绪、关键词、类型、趋势、结论
│  │  ├─ lexicon.ts      # 情绪词典与停用词
│  │  ├─ ai.ts           # 多接口配置与请求
│  │  └─ format.ts       # 数字、时间、文件下载
│  ├─ App.tsx
│  └─ index.css
├─ server/
│  ├─ index.mjs          # 生产静态服务 + /bili 代理 + /api/resolve + /api/llm
│  ├─ llm.mjs            # AI 转发（开发/生产/Worker 共用）
│  └─ gate.mjs           # 访问口令、模型列表和服务端限流
├─ worker/index.js       # Cloudflare Worker，给 GitHub Pages 用
├─ wrangler.toml
├─ .github/workflows/pages.yml
├─ scripts/              # 接口与 UI 自检脚本
└─ vite.config.ts
```

## 自检脚本

```bash
node scripts/test-api.mjs BV1GJ411x7h7   # 视频 + 标签 + 首页评论
node scripts/test-pages.mjs              # 连续翻页能力
node scripts/ui-check.mjs                # 用 headless Edge 检查 AI 弹窗、关键词筛选、CSV 按钮
```

## 已知限制

- 未登录，只能拿到公开数据；频繁请求可能触发 B 站 412 风控，等几分钟或换网络再试。
- 评论区关闭、仅粉丝可见、视频已删除时，会给出对应提示而不是空页面。
- 匿名请求不要写 `buvid3` / `buvid4` cookie：实测写入后评论接口只返回 3 条并标记 `is_end`，所以代码里刻意没有做设备指纹初始化。
- 短链解析依赖 `b23.tv` 的 302 跳转，需要能访问 B 站。
- 只统计主楼评论，楼中楼只在列表里做预览，不参与情绪与关键词计算。
