---
name: swarm-wave-gate
description: Cosmographia 项目的 /swarm 波次接线与 6 步门禁验收流程。采用 Vitest + ESLint + tsc + build + curl + 外部 Playwright MCP 组合，每轮 /swarm 并发开发结束后由单 Agent 调用。
---

# Swarm Wave Gate Skill

## 1. 适用场景

在 `docs/development_plan.md` 中的任一 `/swarm` 波次（Phase 1 / Phase 2 / Phase 3 / Phase 4）完成后，由单 Agent 执行**集成接线**与**全量门禁验收**时激活本 Skill。

## 2. 标准化 6 步门禁流水线

严格按顺序执行，任一步失败须先定位修复再重跑，直至全绿：

### Step 1：契约文件与文件边界审计

运行 `git status` 与 `git diff --stat`，核验本波次 Worker **未越权修改** Phase 0 锁定的只读契约文件：

* `package.json` / lockfile、`prisma/schema.prisma`、`prisma.config.ts`
* `src/types/cosmic.ts`、`src/data/celestialCatalog.ts`、`src/store/useCosmicStore.ts`
* `src/lib/scale.ts`、`src/lib/orbits.ts`、`src/lib/astro.ts`、`src/lib/deviceDetect.ts`

### Step 2：波次集成接线（Gate Agent 专属职责）

将本波次新完成的独立模块安全挂载到集成壳中，消除跨阶段死锁：

* **Wave 1**：将 `SceneCanvas`、`SolarSystem`、`AsteroidBelt`、`Comet`、`CameraRig`、`EarthSpawnOverlay` 接入 `SceneRouter.tsx` 与 `src/app/page.tsx`。
* **Wave 2**：将 `MainHud`、`InspectDrawer`、`StarMapModal`、`AdminAuthModal`、`CommanderConsole` 接入 `page.tsx`。
* **Wave 3**：将 `MilkyWayScene`、`DeepSkyWonders`、`DeepSpaceSphere`、`DeepSpaceHud`、`PostEffects`、`TransitionWarp`、`CosmicLoader` 接入 `SceneRouter.tsx` 与 `page.tsx`。
* **Wave 4**：核验最终 `page.tsx` 深链同步、`useGlobalShortcuts`（`c c` 暗号）与性能分级全量连通。

### Step 3：Prisma、Vitest 单测、Lint 与静态类型门禁

依次执行，要求 **0 Error**（禁止用 `@ts-ignore` 或 `as any` 掩盖契约错配）：

```bash
npx prisma generate
npx vitest run
npm run lint
npx tsc --noEmit
```

### Step 4：SSR 边界与生产构建门禁

执行生产构建，核验 Next.js 16 Standalone 输出与客户端边界：

```bash
npm run build
```

重点核查：

* 所有 Three.js / R3F 组件均含 `'use client'` 且由 `next/dynamic(..., { ssr: false })` 加载。
* `/archive` 与 `/archive/[slug]` 的构建输出中**不包含** Three.js/R3F 客户端大包。
* 需要运行时数据库的 API Route 正确声明动态渲染，不因构建期无 DB 而报错。

### Step 5：`curl` 核心链路、安全与移动 UA 冒烟检查（按波次执行）

启动本地服务（`npm run dev` 或 `npm run start`），使用 `curl` 验证以下红线：

* **Wave 1**：
  * `GET /api/health` 返回 `200` 且数据库连接正常；
  * `GET /api/index` 不含草稿与 `admin_only`；
  * 未鉴权调用 `GET /api/admin/index`、`POST /api/contents`、`POST /api/scrape`、`POST /api/upload` 均返回 `401`；
  * 登录接口下发 `HttpOnly; SameSite=Lax` Cookie；
  * 鉴权后调用 `POST /api/scrape` 请求 `http://127.0.0.1` 等内网 SSRF 地址返回 `400`/`403`；
  * 鉴权后向 `/api/upload` 上传伪造 MIME 的文本/SVG 文件被魔数校验拦截（或未配 R2 返回 `501`）。
* **Wave 2**：
  * 移动 UA 分流验证：`curl -I -A "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)" http://localhost:3000/` 必须返回 `307` 且 `Location` 指向 `/archive`；带 `/?force3d=1` 时放行返回 `200`。
  * 验证匿名态访问 `GET /api/contents` 时 `public_summary` 条目不含正文原文。
* **Wave 3**：验证 `/api/index` 与三视图资源路径在无 R2 环境变量时返回安全程序化降级。
* **Wave 4**：静态核验 `Dockerfile`、`docker-compose.pg.yml` / `docker-compose.supabase.yml`（`cosmographia-web` 仅绑定 `127.0.0.1:3000:3000`，不含容器化 Nginx）；校验宿主机 Nginx 配置（`deploy/nginx/cosmographia.conf` + `deploy/nginx/security_headers.conf`）与 `vercel.json` 均含完整安全响应头（HSTS/CSP 含 `wasm-unsafe-eval` 与 `cloudflareinsights`/X-Frame-Options/X-Content-Type-Options/Referrer-Policy，且 Nginx 均带 `always`）、反代透传头（`Host`/`X-Forwarded-Host`/`X-Forwarded-Proto`）、防伪造 IP 覆写（`X-Forwarded-For $remote_addr` + 清空 `CF-Connecting-IP`）、`client_max_body_size >= 6m` 及 ACME 续签路径；`bash -n` 校验部署脚本并核对 `.env.example` 与所有 compose/脚本变量名一致（本机无 Docker 时 `docker build` 与 `nginx -t` 留待 VPS 实地验证）。

### Step 6：Playwright MCP 交互与浏览器零报错巡检

调用外部挂载的 **Playwright MCP**（建议在 MCP 配置中开启有头模式或 GPU/SwiftShader 参数；如遇无头环境 WebGL2 退化，对 3D 场景页附带 `/?force3d=1` 参数测试）：

1. 打开 `http://localhost:3000`（或 `/?force3d=1`），检查 **Console 零 Error、React 水合零报错、WebGL/GLSL 编译零报错**，且开发环境角落报错浮层未出现。
2. 按波次执行核心交互巡检：
   * **Wave 1**：确认地球出生点渲染非黑屏，按 `Enter` 完成升空并看到太阳系。
   * **Wave 2**：点击星图右下角管理员微标或触发 `c c` 登录 $\rightarrow$ 测试双模式编辑器 $\rightarrow$ 保存后关闭后台确认星球点亮 $\rightarrow$ 打开 `/archive` 与 `/archive/[slug]` 确认移动端视口排版正常且无管理员入口。
   * **Wave 3 & 4**：依次切换太阳系 / 银河系 / 深空天球三视图，验证星光跃迁过渡流畅、右侧阅读面板与深链 `/?body=mars` 正常生效。

## 3. 上线前人工三视图视觉巡检清单（Wave 3 / Wave 4 必检）

自动化冒烟不执行脆弱的 WebGL 像素 diff，Wave 3 与 Wave 4 交付时请人工在真机浏览器中逐项确认：

- [ ] **地球出生点**：4K 昼夜城市灯光清晰，边缘蓝色菲涅尔大气散射自然无硬切边，按 `Enter` 4.5s 升空流畅。
- [ ] **太阳系全景**：斜向暗金色银河带贯穿画面，土星半透明星环层次清晰，主小行星带与柯伊伯带微粒细腻不杂乱。
- [ ] **小天体与彗星**：ISS、月球、水星在俯视角下轻松可点中；哈雷与海尔-波普彗星彗尾方向始终背离太阳。
- [ ] **银河系 3D**：四条旋臂粒子层次分明，猎户臂太阳系定位标醒目，猎户座/昴星团等近邻星云按分层坐标舒展不扎堆。
- [ ] **黑洞与着色器深度**：人马座 A\* 与河外 M87\* 引力透镜吸积盘完整，无对数深度缓冲穿透或被背景星点误遮挡。
- [ ] **脉冲星光敏安全**：蟹状星云脉冲星旋转射线节奏克制（严格 $\le 3\text{ Hz}$），无刺眼频闪。
- [ ] **深空天球视图**：银河带、古典星座艺术轮廓、连线、银心高亮跃迁按钮、底部实时 RA/DEC/FOV 栏与右侧 4 个图层开关全部协调工作。
- [ ] **移动端 `/archive` 降级**：真机微信/Safari 打开主域名直达 `/archive` 无白屏闪烁，分享 `/archive/[slug]` 标题与排版清晰。

## 4. 门禁验收报告与 Git 打标模板

全部通过后输出以下结构化结论：

```markdown
### Wave X 门禁验收报告
- **契约审计与接线**：通过（列出已接入 page.tsx / SceneRouter.tsx 的组件）
- **自动化检查 (`vitest` / `lint` / `tsc` / `build`)**：全部通过
- **`curl` 接口/安全/移动 UA 冒烟**：通过（列出已验证的关键链路）
- **Playwright MCP 浏览器零报错巡检**：通过（说明 Console 报错数为 0 及验证页面）
- **人工视觉巡检（Wave 3/4）**：待人工确认 / 已确认 8 项清单
- **建议打标命令**：`git commit -am "chore: pass wave X gate" && git tag -a wave-X-pass -m "Wave X verified"`
- **下波次注意事项**：<1-3 条>
```