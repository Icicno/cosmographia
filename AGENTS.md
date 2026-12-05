# AGENTS.md — Cosmographia（宇宙纪实录）项目开发指南

本文件为 **Cosmographia · 宇宙纪实录**（工程代号 `cosmographia`）的项目级 Agent 规范，适用于单 Agent 及 `/swarm` 多 Worker 并发开发模式。开始任何任务前，请优先对照本文件及以下事实来源文档：

* 产品与架构设计：`docs/cosmic_website_design_spec.md`
* 分阶段与 Swarm 计划：`docs/development_plan.md`
* 专项技能规范：`.agents/skills/r3f-cosmic-engine/SKILL.md`、`.agents/skills/cosmographia-ui-system/SKILL.md`、`.agents/skills/swarm-wave-gate/SKILL.md`

---

## 1. 项目概览与品牌常量

**Cosmographia** 是实时 3D 宇宙星空探索型个人网站，桌面端支持**太阳系 3D / 银河系 3D / 深空天球**三尺度切换与免构建在线后台；移动端由 `src/proxy.ts` 服务端分流、桌面端无 WebGL2 环境由挂载前预检平滑降级至零 3D 依赖的纯 SSR 归档页（`/archive` 与 `/archive/[slug]`）。

所有界面与配置必须严格统一以下常量：

* **开屏主标题**：`C O S M O G R A P H I A`（全大写、宽字距、等宽字体）
* **中文副标**：`宇 宙 纪 实 录`（极细字重）
* **站点 Metadata Title**：`Cosmographia · 宇宙纪实录`
* **升空引导文案**：`PRESS ENTER TO ASCEND`
* **管理员呼出暗号**：任意非输入态下 $600\text{ ms}$ 内连按 `c c`（严禁使用与浏览器冲突的 `Ctrl+Shift+A`；星图右下角保留极简备用微标）
* **管理员工作台标题**：`COSMOGRAPHIA // COMMANDER CONSOLE`
* **鉴权输入提示**：`ENTER COMMANDER KEY`
* **基础设施命名**：`package.json` 名称 `cosmographia`；数据库 `cosmographia_db`；R2 存储桶 `cosmographia-assets`；Docker 容器前缀 `cosmographia-*`。

---

## 2. 技术栈与关键版本红线

* **框架与前端**：Next.js 16 (App Router，服务端分流遵循 `src/proxy.ts`) + React 19 + TypeScript 5 + Tailwind CSS，开启 `output: 'standalone'`。
* **3D 渲染**：Three.js + `@react-three/fiber` v9 + `@react-three/drei` v10 + `@react-three/postprocessing`（Phase 0 锁定兼容次版本，使用 `<EffectComposer>` + `<Bloom>`，**严禁误用 `UnrealBloomPass`**）+ 自定义 GLSL。
* **数据库与校验**：Prisma 7（使用 `prisma.config.ts`、`@prisma/adapter-pg`、`pg`，客户端生成至 `src/generated/prisma`）+ PostgreSQL 16（兼容本地 PG 与 Supabase **美西区**）+ `zod`。
* **编辑器与 Markdown**：`react-markdown` + `remark-gfm`（**严禁启用 `rehype-raw`**）；后台采用自研 React 19 兼容双模式编辑器（纯中文左编右预览 + 英文外链左右同步滚动对照）。
* **测试与质检**：`Vitest`（单测）+ `ESLint` + `curl`（接口/安全/移动 UA 冒烟）+ 外部挂载的 **Playwright MCP**（浏览器交互与零报错巡检；**项目仓库不安装 `@playwright/test`**）。

---

## 3. `/swarm` 并发开发铁律

1. **严格文件所有权**：Worker 仅可编辑指令明确分配的专属文件；跨波次接线（修改 `src/app/page.tsx` 与 `src/components/canvas/SceneRouter.tsx`）统一由每轮结束后的 **Gate Agent** 负责。
2. **Phase 0 契约只读**：以下文件锁定后，`/swarm` Worker 严禁修改其导出签名或核心结构：
   * `package.json` / lockfile、`prisma/schema.prisma`、`prisma.config.ts`
   * `src/types/cosmic.ts`、`src/data/celestialCatalog.ts`、`src/store/useCosmicStore.ts`
   * `src/lib/scale.ts`、`src/lib/orbits.ts`、`src/lib/astro.ts`、`src/lib/deviceDetect.ts`
3. **贴图与降级铁律**：桌面端统一 **2K WebP**（仅地球特写 **4K WebP**，禁止 8K），通过 `src/lib/assets.ts` 读取 `NEXT_PUBLIC_R2_BASE_URL`（并支持 `NEXT_PUBLIC_ASSETS_PROXY_URL` 代理回退）。贴图未配置或加载失败时**必须静默降级为程序化材质**，绝不允许黑球或崩溃。

---

## 4. 关键工程、安全与 3D 规范

### 4.1 3D / WebGL / 设备分流红线
* 移动端分流由 `src/proxy.ts` + `src/lib/deviceDetect.ts` 服务端完成；桌面端挂载 `<Canvas>` 前必须执行 `detectWebGL2Support()` 预检（支持 `/?force3d=1` 调试覆盖）。
* `<Canvas>` 必须开启 `logarithmicDepthBuffer: true`；**所有自定义 `ShaderMaterial` 必须显式包含 `logdepthbuf` 着色器片段**，防止深度穿透。
* 开启 `logarithmicDepthBuffer: true` 时，`@react-three/postprocessing` 的 `<EffectComposer>` **必须保持 `multisampling={0}`**；在 WebGL2 后期 FBO 中开启 MSAA（`multisampling={2|4}`）会导致深度解析异常并输出全黑画面。
* `SceneCanvas.tsx` 需挂载 `NODE_ENV === 'development'` 专属的角落报错浮层，以便 Playwright MCP 巡检时直接捕获 WebGL/GLSL 异常。
* 严禁在 `useFrame` 内触发 React `setState`、订阅高频 Zustand 状态或每帧 `new THREE.Vector3()`；使用 `useCosmicStore.getState()` 与预分配 ref。
* 必须统一调用 `scale.ts`、`orbits.ts`、`astro.ts` 进行坐标与轨道计算；小天体按 `hitboxRadius` 附加隐形碰撞球；脉冲星闪烁严格限制 $\le 3\text{ Hz}$；尊重 `prefers-reduced-motion`。
* `/archive/**` 严禁 import 任何 Three.js / R3F 模块。

### 4.2 安全与数据红线
* **密钥职责分离**：`ADMIN_SECRET_KEY` 仅用于登录恒定时间比对（`timingSafeEqual` + IP 限流与指数退避）；`JWT_SECRET` 仅用于 `jose` 签发与校验 `HttpOnly; Secure; SameSite=Lax` Cookie。
* **杜绝草稿与私密泄露**：`GET /api/index` 仅返回 `status='published'` 且 `visibility != 'admin_only'`；管理员全量索引独立走 `GET /api/admin/index`（强制鉴权 + `Cache-Control: private, no-store`）。匿名请求 `GET /api/contents` 时必须剥离 `public_summary` 的全文。
* **强制 CSRF 与输入校验**：所有写接口（`/api/contents`、`/api/scrape`、以及启用后的 `/api/upload`）一律强制校验 JWT 与 `Origin` 头并使用 `zod` 校验请求体。
* **SSRF 与上传魔数防护**：`/api/scrape` 降级直连前限制 `http/https`、DNS 拦截私有/回环/保留 IP 段、重定向 $\le 3$、响应 $\le 5\text{ MB}$、超时 $\le 10\text{ s}$；`/api/upload` 必须校验文件头二进制 **Magic Bytes** 仅放行 PNG/JPEG/WebP/GIF（**严禁 SVG**）。
* **XSS、防盗链与安全头**：禁止 `rehype-raw`；外部正文图片加 `referrerPolicy="no-referrer"`；宿主机 Nginx 配置（`deploy/nginx/cosmographia.conf` + `deploy/nginx/security_headers.conf`，`add_header ... always`）与 `vercel.json` 必须配置一致的 HSTS、X-Frame-Options、X-Content-Type-Options、Referrer-Policy 及放行 R2/`blob:`/`data:`/`'wasm-unsafe-eval'`/Cloudflare Web Analytics 的 CSP；Nginx 反代必须显式透传 `Host`/`X-Forwarded-Host`/`X-Forwarded-Proto`，直面公网时覆写 `X-Forwarded-For $remote_addr`、`X-Real-IP $remote_addr` 并清空 `CF-Connecting-IP ""` 防止绕过登录限流，且配置 `client_max_body_size 10m`。
* **语种判定**：自动识别语种前先剔除 Markdown 代码块与 URL 再统计中文占比（$< 10\%$ 判为 `en`），并允许后台手动修正。

### 4.3 视觉与交互红线
* 深空毛玻璃底色 `rgba(10, 14, 24, 0.75)` + `backdrop-blur-md` + `border-white/10`。中文正文采用系统无衬线字体栈，数据/坐标/英文大写标签使用 `font-mono`。
* 全局快捷键（`c c`、`Enter`、`Space`、`M`、`Cmd/Ctrl+K`、`Esc`）必须严格屏蔽 `INPUT`/`TEXTAREA`/`SELECT`/`contentEditable` 焦点误触发。

---

## 5. 开发与门禁验收命令

每轮开发或 `/swarm` 波次结束后，必须按顺序执行自动化检查，再通过 `curl` 冒烟与 **Playwright MCP** 完成浏览器自检：

```bash
# 1. 数据库客户端生成（变更 schema 时）
npx prisma generate

# 2. 单元测试（数学、设备检测、鉴权、SSRF、魔数、语种）
npx vitest run

# 3. 代码规范检查
npm run lint

# 4. TypeScript 零报错静态检查
npx tsc --noEmit

# 5. 生产构建检查（验证 SSR 边界与 Standalone 输出）
npm run build
```

---

## 6. 环境变量清单（与 `.env.example` 保持同步）

* `DATABASE_URL`：PostgreSQL 连接串（本地 PG 或 Supabase 美西连接池）
* `DIRECT_URL`：PostgreSQL 直连串（Supabase 场景下执行 `prisma migrate deploy` 专用）
* `ADMIN_SECRET_KEY`：管理员后台登录凭据（建议 $\ge 24$ 位随机字符）
* `JWT_SECRET`：独立 JWT 签名密钥（建议 $\ge 32$ 位随机字符）
* `JINA_API_KEY`：（可选）Jina Reader API Key，降低抓取限流风险
* `NEXT_PUBLIC_R2_BASE_URL`：Cloudflare R2 自定义公开域名（如 `https://assets.<your-domain>`，本地留空走程序化降级）
* `NEXT_PUBLIC_ASSETS_PROXY_URL`：（可选）极端网络下经 VPS 反代素材的回退前缀
* `NEXT_PUBLIC_CF_ANALYTICS_TOKEN`：（可选）Cloudflare Web Analytics 零 Cookie 统计 Token
* `R2_ENDPOINT` / `R2_ACCESS_KEY_ID` / `R2_SECRET_ACCESS_KEY` / `R2_BUCKET_NAME`：（可选）启用后台 `/api/upload` 图片直传 R2 时配置

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
