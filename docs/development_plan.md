# Cosmographia（宇宙纪实录）：分阶段开发与 Swarm 协同执行计划

> **项目名称**：**Cosmographia · 宇宙纪实录**（工程根目录：`cosmographia/`）
>
> **文档状态**：V2.1 终版定稿（整合 V2.0 复审全部整改项、拆分重载 Worker 1C/3A、采用 Vitest + `curl` + Playwright MCP 门禁）
>
> **前置依赖文档**：`docs/cosmic_website_design_spec.md`、`AGENTS.md`、`.agents/skills/*/SKILL.md`
>
> **执行模式**：`Phase 0` 单 Agent 串行初始化并锁死契约与兼容版本；`Phase 1 ~ Phase 4` 采用 `agy cli` 的 `/swarm` 并发模式推进；**每轮波次结束由单 Agent（Gate Agent）执行接线、自动化检查、Playwright MCP 巡检与 Git Tag**。

---

## 1. `/swarm` 协同开发与 Git 治理准则

1. **契约与接口桩先行**：Phase 0 锁定数据库、类型、Store、空间数学纯函数库（`scale.ts`/`orbits.ts`/`astro.ts`）、设备检测纯函数（`deviceDetect.ts`）以及跨阶段接口桩（`proxy.ts`、`assets.ts`、`usePerformanceTier.ts`、`shaders/index.ts`、`PostEffects.tsx`、`SceneRouter.tsx`、`page.tsx`）。后续 Worker 只填实现或调用签名，**严禁私自改动签名**。
2. **波次接线归属门禁 Agent**：单个 Worker 严禁越权修改 `src/app/page.tsx` 或 `src/components/canvas/SceneRouter.tsx`；每轮 `/swarm` 结束后，统一由单 Agent 模式的 **Gate Agent** 完成本波次新模块的集成接线与全量验收。
3. **负载均衡与强制引用 Skill**：原较重的 1C 与 3A 已拆分为 `1C + 1E` 和 `3A + 3E`，确保每个 Worker 上下文适中；每条 Worker 指令均显式 `@` 对应的 `SKILL.md`。
4. **Git 分支与回滚策略**：
   * 每次波次启动前确认工作区干净；
   * 每轮门禁全部通过后，立即提交并打上里程碑标签：`git tag -a wave-0-pass`、`wave-1-pass`、`wave-2-pass`、`wave-3-pass`、`wave-4-pass`；
   * 若某波次并发结果出现严重冲突或无法收敛，直接 `git reset --hard wave-<N-1>-pass` 回滚重跑单个失控 Worker。

---

## 2. 人工前置与并行准备任务表（非 Agent 任务）

| 时间节点 | 人工任务 | 说明 |
| :--- | :--- | :--- |
| **Phase 0 启动前** | 配置 `agy cli` 挂载 Playwright MCP（开启 GPU/有头模式）及云端 Supabase PostgreSQL（本地 `.env` 已配置） | 本地不安装 Docker / PG 16，开发期直连 Supabase PostgreSQL；Playwright MCP 用于每轮门禁视觉与控制台自检；Docker 与 VPS 部署延后至核心功能完成后统一验证。 |
| **Phase 1 期间** | 配置 Cloudflare R2（桶名 `cosmographia-assets`）并绑定自定义域名 | 应用 `docs/r2-cors.json`；如采用方案 C，在 Supabase **美西区域**建库并获取 `DATABASE_URL` 与 `DIRECT_URL`。 |
| **Phase 2 期间** | 按 Worker 2E 提前产出的 `docs/ASSETS_GUIDE.md` 下载并转码 2K/4K WebP 贴图上传至 R2 | 提前一阶段准备素材，保证进入 Phase 3 时即可看到真实高清星球与星云。 |
| **Phase 4 期间** | 配置 GitHub Secrets（GHCR / VPS SSH）、域名解析、外部 `/api/health` 监控与可选 CF Analytics | 完成 8 项人工三视图视觉巡检并正式上线方案 B 或方案 C。 |

---

## 3. 项目目录与 Worker 文件边界规划

```text
cosmographia/
├── docs/
│   ├── cosmic_website_design_spec.md     # 完整设计方案 (V2.1)
│   ├── development_plan.md               # 本开发计划 (V2.1)
│   ├── ASSETS_GUIDE.md                   # [Worker 2E 提前产出] 2K/4K WebP 素材收集与 R2 上传手册
│   └── r2-cors.json                      # [Worker 4A] Cloudflare R2 跨域配置模板
├── prisma/
│   ├── schema.prisma                     # [Phase 0 锁定] cosmic_contents 完整表与 Enum
│   ├── migrations/                       # [Phase 0 初始化] Prisma 迁移文件
│   └── seed.ts                           # [Phase 0 锁定] 本地开发种子数据（覆盖 4 类+空白）
├── prisma.config.ts                      # [Phase 0 锁定] Prisma 7 配置文件
├── docker-compose.dev.yml                # [可选，当前决策跳过本地 Docker/PG，开发期直连 Supabase]
├── scripts/
│   ├── build-star-data.ts                # [Worker 3B] HYG 恒星子集与星座数据预处理脚本
│   ├── backup-pg.sh                      # [Worker 4A] 方案 B pg_dump + rclone 异地备份脚本
│   └── supabase-keepalive.sh             # [Worker 4A] 方案 C Supabase 美西防休眠保活脚本
├── tests/
│   └── unit/                             # [Phase 0 / 1A / 1B] Vitest 单元测试（数学/设备检测/鉴权/SSRF/魔数/语种）
├── src/
│   ├── proxy.ts                          # [Phase 0 建骨架 -> Worker 2E 完善] Next 16 服务端移动 UA 分流至 /archive
│   ├── generated/prisma/                 # [Prisma 7 自动生成] 强类型客户端
│   ├── types/cosmic.ts                   # [Phase 0 锁定] 全局类型、DrawerMode、Visibility、API DTO
│   ├── data/
│   │   ├── celestialCatalog.ts           # [Phase 0 锁定] 23 个天体全量档案（含轨道/银河分层坐标/RA-DEC/hitboxRadius）
│   │   └── constellations.ts             # [Worker 3B] 星座连线、艺术轮廓与星表子集数据
│   ├── store/useCosmicStore.ts           # [Phase 0 锁定] Zustand 切片状态（含 transitionState/pendingFlyTo/simulationTime）
│   ├── lib/
│   │   ├── scale.ts                      # [Phase 0 锁定] 对数尺度压缩与半径映射纯函数
│   │   ├── orbits.ts                     # [Phase 0 锁定] 确定性公转坐标 getBodyPosition(id, t)
│   │   ├── astro.ts                      # [Phase 0 锁定] 赤道(RA/DEC)与银道坐标互换纯函数
│   │   ├── deviceDetect.ts               # [Phase 0 锁定] 单一事实来源：isMobileUserAgent + detectWebGL2Support + force3d 解析
│   │   ├── assets.ts                     # [Phase 0 建桩 -> Worker 3D 实现] R2 2K/4K WebP 与代理回退加载
│   │   ├── prisma.ts                     # [Worker 1A] Prisma 7 (@prisma/adapter-pg) 单例
│   │   ├── auth.ts                       # [Worker 1A] IP 限流、timingSafeEqual、JWT_SECRET Cookie、强制 CSRF Origin 校验
│   │   ├── validation.ts                 # [Worker 1A] Zod 请求校验 Schema
│   │   ├── scraper.ts                    # [Worker 1B] SSRF 防护 + Jina/Readability 抓取 + 去代码语种识别
│   │   └── upload.ts                     # [Worker 1B] 图片 Magic Bytes 校验（禁 SVG）+ 可选 R2 S3 直传
│   ├── shaders/
│   │   ├── index.ts                      # [Phase 0 建桩 -> Worker 3C 实现] 着色器材质工厂接口
│   │   ├── atmosphere.glsl.ts            # [Worker 3C] 地球昼夜灯光+菲涅尔大气（含 logdepthbuf）
│   │   ├── sunCorona.glsl.ts             # [Worker 3C] 太阳日冕流动噪点（含 logdepthbuf）
│   │   └── blackhole.glsl.ts             # [Worker 3C] 黑洞吸积盘与引力透镜（含 logdepthbuf）
│   ├── hooks/
│   │   ├── usePerformanceTier.ts         # [Phase 0 建桩 -> Worker 4C 实现] 性能分级与 WebGL2 预检 Hook
│   │   └── useGlobalShortcuts.ts         # [Worker 4B] 全局快捷键（含 c c / v v 暗号、焦点防冲突）
│   ├── app/
│   │   ├── api/
│   │   │   ├── health/route.ts           # [Worker 1A] 应用与数据库连通性健康探活
│   │   │   ├── auth/                     # [Worker 1A] login / logout / session
│   │   │   ├── index/route.ts            # [Worker 1A] 纯公开轻量索引（绝不含草稿与 admin_only）
│   │   │   ├── admin/index/route.ts      # [Worker 1A] 管理员专属全量索引（no-store）
│   │   │   ├── contents/                 # [Worker 1A] 内容查询与强鉴权 CRUD（软删除）
│   │   │   ├── scrape/route.ts           # [Worker 1B] 受 SSRF 保护的外链抓取接口
│   │   │   └── upload/route.ts           # [Worker 1B] 强制鉴权+CSRF+魔数校验的 R2 图片上传接口
│   │   ├── archive/                      # [Worker 2E] 移动端 2D 只读降级与桌面 SSR 归档页
│   │   │   ├── page.tsx                  # 2D 星空目录（零 Three.js 依赖，无管理员入口）
│   │   │   └── [slug]/page.tsx           # 独立 SSR 分享文章页（含 OG Meta + 3D 定位跳转）
│   │   ├── sitemap.ts                    # [Worker 2E] 动态 SEO Sitemap
│   │   ├── robots.ts                     # [Worker 4A] 爬虫规则（屏蔽 /api/ 并声明 Sitemap）
│   │   ├── layout.tsx                    # [Phase 0 锁定] 根布局、Cosmographia Metadata 与可选 CF Analytics
│   │   ├── globals.css                   # [Phase 0 锁定] 深空暗色与毛玻璃工具类
│   │   └── page.tsx                      # [Phase 0 集成壳 -> Gate Agent 逐波接线 -> Worker 4B 精修深链]
│   └── components/
│       ├── canvas/
│       │   ├── SceneRouter.tsx           # [Phase 0 插槽 -> Gate Agent 逐波接线] 三视图路由与跃迁容器
│       │   ├── PostEffects.tsx           # [Phase 0 实测兼容桩 -> Worker 3C 精修] <EffectComposer> + <Bloom>
│       │   ├── TransitionWarp.tsx        # [Worker 3D] 跨视图星光跃迁过渡控制器
│       │   ├── SceneCanvas.tsx / SolarSystem.tsx / CelestialBody.tsx                                 # [Worker 1C]
│       │   ├── AsteroidBelt.tsx / Comet.tsx                                                          # [Worker 1E]
│       │   ├── CameraRig.tsx / EarthSpawnOverlay.tsx                                                 # [Worker 1D]
│       │   ├── MilkyWayScene.tsx                                                                     # [Worker 3A]
│       │   ├── DeepSkyWonders.tsx                                                                    # [Worker 3E]
│       │   └── DeepSpaceSphere.tsx                                                                   # [Worker 3B]
│       ├── hud/                          # [Worker 2A / Worker 3B / Worker 3D]
│       ├── drawer/                       # [Worker 2B]
│       ├── starmap/                      # [Worker 2C]
│       └── admin/                        # [Worker 2D]
├── deploy/nginx/cosmographia.conf / deploy/nginx/security_headers.conf  # [Worker 4A] 宿主机 Nginx 反代与安全头模板（Certbot/acme.sh 自动续签）
├── Dockerfile / docker-compose.pg.yml / docker-compose.supabase.yml / vercel.json / .github/workflows/deploy.yml  # [Worker 4A]
```

---

## 4. 分阶段详细任务与门禁标准

### Phase 0：工程底座、契约锁死、设备检测骨架与版本兼容实测（单 Agent 串行）

* **核心交付**：
  1. 初始化 Next.js 16 + React 19 + TypeScript 5 + Tailwind CSS，锁定全部核心依赖精确兼容版本并生成 lockfile；`next.config.mjs` 开启 `output: 'standalone'`（不配置开放通配符 `remotePatterns`）。
  2. 安装全部生产与 Vitest 依赖（**不安装 `@playwright/test`**）；在 `PostEffects.tsx` 桩内实测导入 `@react-three/postprocessing` 的 `<EffectComposer>` 与 `<Bloom>`，通过 `tsc` 与 `next build` 验证 R3F v9 / React 19 零版本冲突。
  3. 跳过本地 Docker/PG 容器搭建，直接使用本地 `.env` 已配置的 Supabase PostgreSQL（`DATABASE_URL` 连接池 + `DIRECT_URL` 直连）；编写完整 `prisma/schema.prisma`、`prisma.config.ts`、`prisma/seed.ts`，执行首次 `migrate dev` 与 `seed`。
  4. 锁定全部核心契约与纯函数库：`src/types/cosmic.ts`、`src/data/celestialCatalog.ts`（含 `hitboxRadius`）、`src/lib/scale.ts`、`src/lib/orbits.ts`、`src/lib/astro.ts`、`src/lib/deviceDetect.ts`（服务端 UA 判定 + 客户端 WebGL2 特征检测 + `force3d` 覆盖参数）。
  5. 锁定 `src/store/useCosmicStore.ts`、Next 16 `src/proxy.ts` 骨架以及全部跨阶段接口桩：`assets.ts`、`usePerformanceTier.ts`、`shaders/index.ts`、`PostEffects.tsx`、`SceneRouter.tsx`、`page.tsx`（含挂载前 WebGL2 特征嗅探逻辑）。
  6. 编写 `tests/unit/math-and-device.spec.ts` 验证 `scale.ts`/`orbits.ts`/`astro.ts`/`deviceDetect.ts`。
* **Phase 0 门禁**：`npx vitest run && npm run lint && npx tsc --noEmit && npm run build` 全绿，Supabase PostgreSQL 迁移与种子数据就绪；打标 `wave-0-pass`。

---

### Phase 1（Swarm Wave 1）：安全后端管道 + 3D 太阳系与升空演出（5 个均衡 Worker）

* **Worker 1A（安全鉴权、健康探活、索引与 CRUD）**：`prisma.ts`、`auth.ts`、`validation.ts`、`/api/health`、`/api/auth/*`、`/api/index`（纯公开）、`/api/admin/index`（私密 `no-store`）、`/api/contents/**` + Vitest 单测。
* **Worker 1B（SSRF 防护抓取与魔数校验 R2 上传）**：`scraper.ts`、`upload.ts`、`/api/scrape`、`/api/upload`（强制 JWT + 强制 CSRF `Origin` + 文件头 Magic Bytes 校验禁 SVG，未配 R2 返回 501）+ Vitest 单测。
* **Worker 1C（3D 画布、太阳与行星主体）**：`SceneCanvas.tsx`（含 `NODE_ENV === 'development'` 角落报错浮层与 `webglcontextlost` 兜底）、`SolarSystem.tsx`、`CelestialBody.tsx`（接入 `scale.ts`/`orbits.ts`/`assets.ts` 桩/`shaders/index.ts` 桩/`hitboxRadius` 碰撞球与点亮/草稿/未探索三态）。
* **Worker 1E（小行星带、柯伊伯带与双彗星）**：`AsteroidBelt.tsx`（`InstancedMesh` 接入 `usePerformanceTier` 桩）、`Comet.tsx`（哈雷与海尔-波普彗星背日粒子彗尾与放大碰撞球）。
* **Worker 1D（相机与地球升空演出）**：`CameraRig.tsx`（对接 `orbits.ts` 锁定追踪公转）、`EarthSpawnOverlay.tsx`（4.5s GSAP 演出 + `prefers-reduced-motion` 支持）。
* **Wave 1 Gate Agent**：接线至 `SceneRouter.tsx` 与 `page.tsx`；执行自动化门禁 + `curl` 接口/安全/SSRF 冒烟 + Playwright MCP 核验地球升空与零 WebGL 报错；打标 `wave-1-pass`。

---

### Phase 2（Swarm Wave 2）：前台 UI、双模式后台、移动端 `/archive` 分流与素材手册（5 个 Worker）

* **Worker 2A（主界面极简 HUD 与致谢）**：`MainHud.tsx`、`PlanetRail.tsx`、`AstronomicalVoices.tsx`、`ViewSwitcher.tsx`、`CreditsModal.tsx`。
* **Worker 2B（右侧毛玻璃阅读面板）**：`InspectDrawer.tsx`、`ArticleView.tsx`、`ExternalView.tsx`、`RepoCardView.tsx`、`ToolLaunchpad.tsx`、`UnchartedCard.tsx`。
* **Worker 2C（星图与全局检索）**：`StarMapModal.tsx`（含右下角管理员备用微标）、`SearchSidebar.tsx`、`VectorStarMap.tsx`。
* **Worker 2D（管理员指挥官终端）**：`AdminAuthModal.tsx`、`CommanderConsole.tsx`、`ContentEditor.tsx`、`DualLangEditor.tsx`（明确支持**纯中文左编右预览** + **英文外链左右同步滚动对照编辑** + 可选 R2 粘贴/拖拽上传）。
* **Worker 2E（`proxy.ts` 移动端分流、`/archive` SSR 与素材手册）**：完善 `src/proxy.ts` 移动 UA 分流（含 `/?post=<slug>` 精准映射至 `/archive/<slug>` 与 `force3d=1` 放行）、`src/app/archive/page.tsx`、`src/app/archive/[slug]/page.tsx`、`src/app/sitemap.ts`、`docs/ASSETS_GUIDE.md`。
* **Wave 2 Gate Agent**：接线 2A–2D 至 `page.tsx`；用 `curl -I -A "iPhone"` 验证 `proxy.ts` 307 重定向至 `/archive`；用 Playwright MCP 跑通后台登录、外链抓取、双模式编辑、实时点亮与 `/archive/[slug]` 访问闭环；打标 `wave-2-pass`。

---

### Phase 3（Swarm Wave 3）：银河系 3D、分层奇观、深空天球与着色器（5 个均衡 Worker）

* **Worker 3A（银河系 3D 棒旋粒子主体）**：`MilkyWayScene.tsx`（随 `usePerformanceTier` 动态调节 10 万/5 万/2 万 GPU 粒子四旋臂与银核辉光 + 猎户臂太阳系定位标）。
* **Worker 3E（银河与河外 10 大分层深空奇观）**：`DeepSkyWonders.tsx`（艺术化对数分层排布防星云扎堆，M87\* 置于河外锚点，脉冲星严控 $\le 3\text{ Hz}$，支持点击聚焦联动阅读面板）。
* **Worker 3B（深空全天球视图与星表预处理）**：`scripts/build-star-data.ts`、`src/data/constellations.ts`、`DeepSpaceSphere.tsx`（调用 `astro.ts`）、`DeepSpaceHud.tsx`。
* **Worker 3C（带 `logdepthbuf` 的 GLSL 着色器与 `<Bloom>` 后期）**：`src/shaders/index.ts`、`atmosphere.glsl.ts`、`sunCorona.glsl.ts`、`blackhole.glsl.ts`、`PostEffects.tsx`。
* **Worker 3D（R2 2K/4K WebP 素材管道与三视图跃迁）**：`src/lib/assets.ts`、`CosmicLoader.tsx`、`TransitionWarp.tsx`。
* **Wave 3 Gate Agent**：接线至 `SceneRouter.tsx` 与 `page.tsx`；用 Playwright MCP 验证三视图跃迁与零 GLSL 报错；打标 `wave-3-pass`。

---

### Phase 4（Swarm Wave 4）：深链联动、性能兜底、安全头与双轨部署生产化（3 个 Worker）

* **Worker 4A（双轨生产部署、安全响应头、SEO 爬虫规则与可观测性）**：`Dockerfile`（适配 Prisma 7 + Next 16 standalone + 显式拷贝 `public/` 含 `public/draco/` 与 `.next/static/`）、`docker-compose.pg.yml`（仅 `cosmographia-web` 绑定 `127.0.0.1:3000:3000` + `cosmographia-db`，不含 Nginx 容器）、`docker-compose.supabase.yml`（仅 `cosmographia-web` 绑定 `127.0.0.1:3000:3000`）、宿主机 Nginx 模板 `deploy/nginx/cosmographia.conf` + `deploy/nginx/security_headers.conf`（适配宿主机 `certbot`/`acme.sh` 自动续签、完整反代头/防伪造 IP 限流绕过/`client_max_body_size 10m`/gzip 含 wasm）与 `vercel.json`（均含一致的 HSTS/X-Frame-Options/X-Content-Type-Options/Referrer-Policy 及放行 R2/`blob:`/`data:`/`'wasm-unsafe-eval'`/Cloudflare Web Analytics 的 CSP）、`.github/workflows/deploy.yml`（不可变 SHA 镜像标签）、`scripts/backup-pg.sh`、`scripts/supabase-keepalive.sh`、`.env.example`、`docs/r2-cors.json`、`src/app/robots.ts`。
* **Worker 4B（全局快捷键 `c c` / `v v`、模式切换微提示与 URL 深链双向同步）**：`src/hooks/useGlobalShortcuts.ts`、`src/app/page.tsx`（非输入态 600ms 内连按 `c c` 呼出管理员登录/控制台、连按 `v v` 切换内容展示模式 `toggleContentMode` 并弹出极简 1.8s 状态浮层，支持 `Enter`/`Space`/`M`/`Cmd+K`；严格尊重 `event.defaultPrevented` 且后台打开时绝不越权处理 `Esc`；完善 `/?body=<id>&post=<slug>` 跨视图深链——自动跳过开屏、切至目标天体 `viewMode`、含 `post` 时自动开启 `contentModeEnabled`，并以 `history.replaceState` 双向同步且保留 `force3d=1` 参数）。
* **Worker 4C（单例性能分级与 Three.js 显存 `.dispose()` 审计修复）**：`src/hooks/usePerformanceTier.ts`（重构为模块级单例探测避免 10 组件重复注册 `matchMedia`/探测，补齐 GPU 特征与运行期帧率降档保护）+ 审计并修复 `src/components/canvas/*.tsx` 中遗漏的几何体/材质/纹理 `.dispose()` 内存泄漏（不动 `SceneRouter.tsx` 与 `PostEffects.tsx` 的 `multisampling={0}` 红线；复核本地 `/draco/` 路径与无 WebGL2 降级页）。
* **Wave 4 终极门禁**：跑通全部自动化门禁、配置/脚本静态一致性校验（含 `bash -n` 与 CSP 核验）、`curl` 全链路冒烟、Playwright MCP 快捷键/深链/双视口巡检及 **8 项人工三视图视觉巡检清单**（本地不装 Docker，跳过本地 `docker build`，核心功能完成后统一部署至 VPS 验证 Docker 构建与运行）；打标 `wave-4-pass`。

---

## 5. `agy cli` 可直接复制的完整驱动指令集

### 5.1 Phase 0 指令（单 Agent 模式，不加 `/swarm`）

```text
请严格阅读 @AGENTS.md、@docs/cosmic_website_design_spec.md 与 @docs/development_plan.md，现在为 Cosmographia（宇宙纪实录）执行 Phase 0（工程底座、契约锁死、设备检测骨架与版本兼容实测）：

1. 初始化 Next.js 16 (App Router + React 19 + TypeScript 5 + Tailwind CSS) 项目，package.json 名称设为 "cosmographia"，锁定全部核心依赖精确兼容版本并生成 lockfile。在 next.config.mjs 中启用 output: 'standalone'，禁止配置开放通配符 remotePatterns。保留仓库已有的 .gitignore 与 .env.example（不要覆盖其中的敏感文件忽略规则，严禁读取或打印本地 .env）。
2. 安装全部生产与测试依赖：three、@types/three、@react-three/fiber@^9、@react-three/drei@^10、@react-three/postprocessing、postprocessing、gsap、zustand@^5、framer-motion、lucide-react、fuse.js、prisma@^7、@prisma/client@^7、@prisma/adapter-pg、pg、@types/pg、zod、jose、@mozilla/readability、jsdom、@types/jsdom、turndown、@types/turndown、react-markdown、remark-gfm、@aws-sdk/client-s3、vitest（不安装 @playwright/test）。
3. 实测兼容性：在 src/components/canvas/PostEffects.tsx 桩内真实引入 @react-three/postprocessing 的 <EffectComposer> 与 <Bloom>，确保与 R3F v9 / React 19 在 tsc 与 next build 下零冲突。
4. 数据库采用本地 .env 已配置的 Supabase PostgreSQL（本机不安装/启动 Docker 与本地 PG 16，跳过 docker-compose.dev.yml）：创建 prisma.config.ts（配置 DATABASE_URL 与 DIRECT_URL）、prisma/schema.prisma（严格包含设计文档 §5.1 全部字段与 Enum，client 输出至 src/generated/prisma）以及 prisma/seed.ts（插入 4 种内容类型样本与空白天体示例），直接对 Supabase 执行首次 npx prisma migrate dev 与种子数据写入。
5. 创建核心契约与纯函数库：
   - src/types/cosmic.ts（含 ViewMode、ContentType、DrawerMode、ContentStatus、ContentVisibility、ContentLanguage、CelestialNode、CosmicContent、CosmicIndexItem、ScraperResult）
   - src/data/celestialCatalog.ts（完整录入 23 个天体，含轨道参数、银河分层坐标、RA/DEC、主类型、hitboxRadius、物理科普参数）
   - src/lib/scale.ts、src/lib/orbits.ts、src/lib/astro.ts
   - src/lib/deviceDetect.ts（纯函数：isMobileUserAgent、detectWebGL2Support、shouldForce3D）
   - src/store/useCosmicStore.ts（Zustand 切片，含 transitionState、pendingFlyTo、simulationTime 等完整状态与 Action 签名）
6. 创建跨阶段骨架与接口桩：
   - src/proxy.ts（Next.js 16 服务端移动 UA 分流至 /archive 的初始骨架）
   - src/lib/assets.ts、src/hooks/usePerformanceTier.ts、src/shaders/index.ts、src/components/canvas/SceneRouter.tsx
   - src/app/page.tsx（含挂载前 detectWebGL2Support 预检与初始集成壳）
   - src/app/layout.tsx（title: "Cosmographia · 宇宙纪实录"，支持可选 NEXT_PUBLIC_CF_ANALYTICS_TOKEN）、src/app/globals.css
7. 配置 vitest.config.ts 与 tests/unit/math-and-device.spec.ts（测试 scale/orbits/astro/deviceDetect）。

完成后执行 npx vitest run && npm run lint && npx tsc --noEmit && npm run build，确保全绿。
```

### 5.2 Phase 1 指令（开启 `/swarm` 并发波次 1：5 Worker）

```text
/swarm 请严格遵循 @AGENTS.md、@docs/cosmic_website_design_spec.md 及 Phase 0 已锁定的契约与接口桩并发执行 Phase 1。
【严格约束】：
- 严禁修改 package.json、package-lock.json、next.config.mjs（含 turbopackPluginRuntimeStrategy: 'workerThreads'）、prisma.config.ts、prisma/schema.prisma、src/types/cosmic.ts、src/data/celestialCatalog.ts、src/store/useCosmicStore.ts、src/lib/scale.ts、src/lib/orbits.ts、src/lib/astro.ts、src/lib/deviceDetect.ts、src/proxy.ts 及 src/app/page.tsx。
- 项目已锁定 Prisma 7.10.1（客户端从 @/generated/prisma/client 导入，模型与 DTO 统一为 snake_case）、Zod v4（4.6.7，错误读取 error.issues）、Three.js 0.187（统一 THREE.SRGBColorSpace，不新增 THREE.Clock）、eslint-plugin-react-hooks v7（禁止在 useEffect 体内同步 setState）。

- Worker 1A（安全鉴权、健康探活、索引与 CRUD）：使用Gemini 4 Neon(High)
  专属文件：src/lib/prisma.ts、src/lib/auth.ts、src/lib/validation.ts、src/app/api/health/route.ts、src/app/api/auth/**、src/app/api/index/route.ts、src/app/api/admin/index/route.ts、src/app/api/contents/**、tests/unit/auth-and-validation.spec.ts
  任务：Prisma 7 单例（从 @/generated/prisma/client 导入 PrismaClient，通过 @prisma/adapter-pg + pg 接入 .env 的 DATABASE_URL，并对仅含 sslmode=require 的连接串复用 prisma/seed.ts 的 uselibpqcompat=true 规范化逻辑防 P1011）；GET /api/health 检测应用与 DB 连通性；auth.ts 实现 IP 限流与指数退避、timingSafeEqual 比对 ADMIN_SECRET_KEY、独立 JWT_SECRET 签发 HttpOnly+Secure+SameSite=Lax Cookie、写接口强制 CSRF Origin 校验；GET /api/index 仅返回 published 且非 admin_only；GET /api/admin/index 强制鉴权+private, no-store；CRUD 全量 Zod v4 校验（对齐 snake_case 字段），GET /api/contents 对匿名用户剥离 public_summary 正文，DELETE 执行软删除。补全 Vitest 单测。

- Worker 1B（SSRF 防护抓取与魔数校验 R2 上传）：使用Gemini 4 Neon(High)
  专属文件：src/lib/scraper.ts、src/lib/upload.ts、src/app/api/scrape/route.ts、src/app/api/upload/route.ts、tests/unit/scraper-and-upload.spec.ts
  任务：强鉴权+强制 CSRF 的 /api/scrape（Zod v4 校验；主通道 Jina Reader 支持 JINA_API_KEY；降级直连前拦截非 http/https、DNS 解析拦截私有/回环/保留 IP、重定向 <=3、响应 <=5MB、超时 <=10s；剔除代码块与 URL 后计算中文占比判语种）；强鉴权+强制 CSRF 的 /api/upload（若未配置 R2 写入密钥返回 501；启用时必须校验文件头二进制 Magic Bytes 仅放行 PNG/JPEG/WebP/GIF 且严禁 SVG、体积 <=5MB 后直传 R2）。编写 SSRF、语种与魔数校验 Vitest 单测。

- Worker 1C（3D 画布、太阳与行星主体）：使用Gemini 4 Neon(Medium)，请严格遵循 @.agents/skills/r3f-cosmic-engine/SKILL.md
  专属文件：src/components/canvas/SceneCanvas.tsx、src/components/canvas/SolarSystem.tsx、src/components/canvas/CelestialBody.tsx
  任务：搭建开启 logarithmicDepthBuffer: true 的 R3F 画布、斜向银河背景、webglcontextlost 2D 降级提示及 NODE_ENV=development 角落 WebGL 报错浮层；调用 scale.ts/orbits.ts/assets.ts 桩/shaders/index.ts 桩渲染太阳与八大行星/月球/ISS、土星环、hitboxRadius 放大隐形碰撞球、点亮/草稿琥珀虚线/未探索暗网格三态及双语极简悬浮标签（Three.js 0.187 统一使用 SRGBColorSpace，避免在 useEffect 内同步 setState）。

- Worker 1E（小行星带、柯伊伯带与双彗星）：使用Gemini 4 Neon(Medium)，请严格遵循 @.agents/skills/r3f-cosmic-engine/SKILL.md
  专属文件：src/components/canvas/AsteroidBelt.tsx、src/components/canvas/Comet.tsx
  任务：使用 InstancedMesh / Points 渲染火星-木星主小行星带与海王星外柯伊伯带微粒（数量随 usePerformanceTier 桩动态调节）；渲染哈雷彗星（冰蓝尾）与海尔-波普彗星（蓝+金白双尾），彗尾始终背向太阳并附加 hitboxRadius 放大碰撞球，确保卸载时 .dispose()。

- Worker 1D（相机与地球升空演出）：使用Gemini 4 Neon(High)，请严格遵循 @.agents/skills/r3f-cosmic-engine/SKILL.md
  专属文件：src/components/canvas/CameraRig.tsx、src/components/canvas/EarthSpawnOverlay.tsx
  任务：实现地球出生点与 "C O S M O G R A P H I A" / "宇 宙 纪 实 录" / "PRESS ENTER TO ASCEND"；监听 Enter 触发 4.5s GSAP 升空曲线（支持 Enter/Space 跳过，prefers-reduced-motion 时 0.5s 柔和淡入）；调用 orbits.ts 实现点击天体平滑 Fly-to 并锁定左偏 1/3 处同步跟随公转。

完成后汇总改动，等待 Gate Agent 接线验收（Wave 1 Gate 需在 page.tsx 用 SceneCanvas 替换 Phase 0 的 DynamicPhase0CanvasHost，并清理 SceneRouter.tsx 中的 Phase0CanvasHost 与 solar 占位球）。
```

### 5.3 Phase 2 指令（开启 `/swarm` 并发波次 2：5 Worker）

```text
/swarm 请严格遵循 @AGENTS.md、@docs/cosmic_website_design_spec.md 并发执行 Phase 2（全套 2D UI、移动端 /archive 分流与素材手册）。
【严格约束】：
- 严禁修改 package.json、package-lock.json、Phase 0/1 已冻结契约文件（含 next.config.mjs、prisma.config.ts、prisma/schema.prisma、src/types/cosmic.ts、src/data/celestialCatalog.ts、src/store/useCosmicStore.ts、src/lib/*）、Phase 1 的 3D/API 文件与 src/app/page.tsx（仅 Worker 2E 获授权扩展 src/proxy.ts）。
- 依赖已全部锁版预装（fuse.js 7.5.0、react-markdown 10.1.0、remark-gfm 4.0.1、lucide-react 1.83.0、framer-motion 14.14.0、zustand 5.1.0），禁止安装新包。
- 涉及后端请求的 Worker（2A–2D）必须对齐 Phase 1 已落地的 src/app/api/** 实际契约（字段统一为 snake_case，同源写请求携带 credentials: 'same-origin'）：
  * 鉴权：POST /api/auth/login（入参 { key }，返回 { authenticated: true }，限流 429 返回 retry_after_seconds）、GET /api/auth/status（探活会话）、POST /api/auth/logout；
  * 索引与内容：GET /api/index 与 GET /api/admin/index 返回 { items, total, generated_at }；GET /api/contents 返回 { items, total }；GET/PATCH/DELETE /api/contents/[slug] 与 POST /api/contents 返回 { item }；
  * 抓取与上传：POST /api/scrape 返回 ScraperResult；POST /api/upload 未配置 R2 时返回 501（code: 'NOT_CONFIGURED'）。
- 顶层挂载组件（MainHud、InspectDrawer、StarMapModal、AdminAuthModal、CommanderConsole）须采用零必填 Props，直接消费 src/store/useCosmicStore.ts 既有状态与动作（selectBody、closeDrawer、toggleDrawerExpanded、setDrawerTempHidden、openAdminCreateForBody、refreshIndex、requestViewTransition 等），不得臆造新 action；各弹窗/面板须自带局部 Esc 关闭监听（严格屏蔽 INPUT/TEXTAREA/SELECT/contentEditable 焦点）。
- 遵循 eslint-plugin-react-hooks v7 严格规则，避免在 useEffect 体内同步调用 setState（客户端环境嗅探优先 useSyncExternalStore，状态更新放事件或异步回调中）。

- Worker 2A（主界面极简 HUD 与致谢）：使用Gemini 4 Neon(Medium)，请严格遵循 @.agents/skills/cosmographia-ui-system/SKILL.md
  专属文件：src/components/hud/MainHud.tsx、src/components/hud/PlanetRail.tsx、src/components/hud/AstronomicalVoices.tsx、src/components/hud/ViewSwitcher.tsx、src/components/hud/CreditsModal.tsx
  任务：实现左侧彩色圆点快选轴（PlanetRail 按当前 viewMode 从 CELESTIAL_CATALOG 动态列出该星域全部天体，太阳系覆盖全部 13 个天体含月球/ISS/双彗星，以配合 Phase 1 严格 1:1 真实尺寸下的直达选星）、左上角品牌与随机天文语录、顶部三段式视图切换器、右上角星图微标与右下角 Credits 致谢弹窗（Solar System Scope、NASA、ESA/JWST、HYG）。外层必须 pointer-events-none，仅可交互子元素 pointer-events-auto。

- Worker 2B（右侧毛玻璃阅读面板）：使用Gemini 4 Neon(High)，请严格遵循 @.agents/skills/cosmographia-ui-system/SKILL.md
  专属文件：src/components/drawer/InspectDrawer.tsx、src/components/drawer/ArticleView.tsx、src/components/drawer/ExternalView.tsx、src/components/drawer/RepoCardView.tsx、src/components/drawer/ToolLaunchpad.tsx、src/components/drawer/UnchartedCard.tsx
  任务：支持 45%/75% 宽屏、临时隐藏赏星、Esc 关闭与多类型分 Tab；实现全部 5 种 DrawerMode：ArticleView 禁 rehype-raw 且支持 TOC/代码复制/灯箱/复制 /archive/[slug] 链接；ExternalView 展示来源与 fetched_at、图片强制 referrerPolicy="no-referrer"、严格执行 visibility 逻辑与英文三态切换；RepoCardView 按 subtype 区分并支持 Prompt 一键复制；ToolLaunchpad 3 列启动台；UnchartedCard 科普卡仅管理员态展示快捷新建入口（调用 openAdminCreateForBody）。

- Worker 2C（星图与全局检索）：使用Gemini 4 Neon(High)，请严格遵循 @.agents/skills/cosmographia-ui-system/SKILL.md
  专属文件：src/components/starmap/StarMapModal.tsx、src/components/starmap/SearchSidebar.tsx、src/components/starmap/VectorStarMap.tsx
  任务：85% 毛玻璃弹窗（支持 Esc 关闭）；左侧 Fuse.js 模糊检索（标题/摘要/标签/天体中英文名）与类型/星域双排筛选；右侧三尺度 2D SVG 星图脉冲联动与跨视图跃迁；右下角保留极简管理员登录备用微标（触发 setAdminAuthModalOpen(true) 或直开控制台）。

- Worker 2D（管理员指挥官终端与双模式编辑器）：使用Gemini 4 Neon(High)，请严格遵循 @.agents/skills/cosmographia-ui-system/SKILL.md
  专属文件：src/components/admin/AdminAuthModal.tsx、src/components/admin/CommanderConsole.tsx、src/components/admin/ContentEditor.tsx、src/components/admin/DualLangEditor.tsx
  任务：实现 "ENTER COMMANDER KEY" 登录弹窗（支持 Esc 关闭，POST /api/auth/login 传 { key } 并展示 429 倒计时退避）与 "COSMOGRAPHIA // COMMANDER CONSOLE" 全屏工作台；支持完整元数据（slug/subtype/visibility/pinned/手动语种/带计数天体选择器）；外链调用 POST /api/scrape；自研 React 19 零冲突双模式编辑器——纯中文（文章/中文外链/Prompt）为“左 Markdown 源码 + 右 react-markdown 实时预览”，英文外链为“左英文原文 + 右中文译文同步滚动对照（含预览切换）”；支持粘贴/拖拽图片调用 POST /api/upload（若返回 501 则静默隐藏上传入口）；保存/删除后调用 store 的 refreshIndex() 实时点亮星球。

- Worker 2E（proxy.ts 移动端分流、/archive SSR 与素材手册）：使用Gemini 4 Neon(Medium)，请严格遵循 @.agents/skills/cosmographia-ui-system/SKILL.md
  专属文件：src/proxy.ts、src/app/archive/page.tsx、src/app/archive/[slug]/page.tsx、src/app/sitemap.ts、docs/ASSETS_GUIDE.md
  任务：基于 Phase 0 已就绪的 src/proxy.ts（resolveMobileArchiveRedirect 骨架）核查并补全边界处理（拦截移动端访问 / 并 307 重定向至 /archive，带 post 参数精准跳转 /archive/<slug>，带 force3d=1 放行，防循环重定向）；通过 @/lib/prisma 的懒加载函数 getPrisma()（注意不是具名 prisma 实例）与 @/lib/validation 的 serializeContent / sanitizeContentForPublic 构建零 Three.js 依赖且无管理员入口的纯 SSR /archive 目录页与 /archive/[slug] 分享页（声明 export const dynamic = 'force-dynamic'，Next.js 16 动态路由必须 await params，严格过滤 deleted_at/draft/admin_only、剥离 public_summary 正文，无 DB 时安全降级不报错，含 OG Meta 与桌面端“在 3D 宇宙中定位”按钮）；实现 sitemap.ts（同样使用 getPrisma() 并在构建期/无 DB 时安全降级）；编写详尽的 docs/ASSETS_GUIDE.md（23 天体 2K/4K WebP 转码与 R2 上传路径清单）。

完成后汇总改动，等待 Gate Agent 接线验收（Wave 2 Gate 需在 src/app/page.tsx 挂载 MainHud、InspectDrawer、StarMapModal、AdminAuthModal、CommanderConsole，并将初始化索引拉取升级为先探 GET /api/auth/status 再调用 refreshIndex()）。
```

### 5.4 Phase 3 指令（开启 `/swarm` 并发波次 3：5 Worker）

```text
/swarm 请严格遵循 @AGENTS.md、@docs/cosmic_website_design_spec.md 与 @.agents/skills/r3f-cosmic-engine/SKILL.md 并发执行 Phase 3（银河系 3D、分层奇观、深空全天球、着色器与跃迁管道）。
【严格约束】：
- 严禁修改 package.json、package-lock.json、Phase 0/1/2 已冻结契约与既有组件（含 next.config.mjs、prisma/*、src/types/cosmic.ts、src/data/celestialCatalog.ts、src/store/useCosmicStore.ts、src/lib/scale.ts、src/lib/orbits.ts、src/lib/astro.ts、src/lib/deviceDetect.ts、src/components/canvas/{SceneCanvas,SceneRouter,CameraRig,SolarSystem,CelestialBody,AsteroidBelt,Comet,EarthSpawnOverlay}.tsx、src/components/hud/{MainHud,PlanetRail,AstronomicalVoices,ViewSwitcher,CreditsModal}.tsx、src/components/{drawer,starmap,admin,ui}/**、src/proxy.ts、src/app/**）；禁止安装新包。
- 升级既有接口桩（src/shaders/index.ts、src/components/canvas/PostEffects.tsx、src/lib/assets.ts）时，必须 100% 向后兼容已有导出名与默认参数签名，严禁破坏 Phase 1 已接线调用：
  * src/shaders/index.ts 须保留 LOGDEPTHBUF_VERTEX_PARS / LOGDEPTHBUF_VERTEX_MAIN / LOGDEPTHBUF_FRAGMENT_PARS / LOGDEPTHBUF_FRAGMENT_MAIN、createEarthAtmosphereMaterial / createSunCoronaMaterial / createBlackHoleMaterial（含可选 options 默认值与 uniforms.uTime）；
  * src/lib/assets.ts 须保留 PlanetTextureMapType / TextureResolution / getAssetBaseUrl / resolveAssetUrl / getPlanetTexturePath / loadOptionalTexture；
  * src/components/canvas/PostEffects.tsx 须保留 PostEffectsProps 与 <EffectComposer multisampling={0}>（配合 logarithmicDepthBuffer: true 严禁开启 MSAA multisampling={2|4} 导致全黑画面；严禁使用 UnrealBloomPass；low 档位关闭）。
- 3D <Html> 标签层级红线：凡在 3D 场景中使用 @react-three/drei 的 <Html>（定位标、深空奇观标注、银心跃迁按钮等），必须显式传入 zIndexRange={[10, 0]}，并订阅 starMapOpen || creditsOpen || adminAuthModalOpen || adminConsoleOpen 在任意全屏弹窗打开时隐藏，杜绝穿透弹窗与误点。
- 顶层挂载 2D 组件（DeepSpaceHud、CosmicLoader）须采用零必填 Props，外层严格 pointer-events-none（仅可交互子元素 pointer-events-auto），直接消费 useCosmicStore 既有状态与动作，不得臆造新 action。
- 遵循 Three.js 0.187 规范（使用 THREE.SRGBColorSpace，不新增 THREE.Clock）、useFrame 内零 setState / 零每帧 new THREE.Vector3() / 卸载时 .dispose()，以及 eslint-plugin-react-hooks v7（禁止在 useEffect 体内同步 setState）。

- Worker 3A（银河系 3D 棒旋粒子主体）：使用 Gemini 4 Neon(High)
  专属文件：src/components/canvas/MilkyWayScene.tsx
  任务：构建随 usePerformanceTier().particleBudget.milkyWay 动态调节数量（10万/5万/2万）的 GPU 粒子四旋臂棒旋星系（带 logdepthbuf 的自定义 ShaderMaterial）+ 璀璨银核辉光 + 猎户臂“太阳系所在位置”动态定位标与返回太阳系快捷交互（调用 requestViewTransition({ viewMode: 'solar', celestialId: null })）；遵守 <Html zIndexRange={[10, 0]}> 与全屏弹窗隐藏红线；卸载时彻底 .dispose()。

- Worker 3E（银河与河外 10 大分层深空奇观）：使用 Gemini 4 Neon(High)
  专属文件：src/components/canvas/DeepSkyWonders.tsx
  任务：遍历 celestialCatalog 中全部 10 个 viewMode === 'milky_way' 节点（milky_way 银河全景锚点、sagittarius_a、orion_nebula、carina_nebula、pleiades、pillars_of_creation、crab_pulsar、m87_blackhole、ring_nebula、helix_nebula），按其 galactic.position 对数分层坐标渲染对应 3D 奇观形态（其中黑洞复用 createBlackHoleMaterial、蟹状星云脉冲星旋转与闪烁严格限频 <= 3 Hz 并尊重 reducedMotion），避免近邻星云扎堆；为每个节点附加基于 node.hitboxRadius 的隐形点击热区与 3 态内容信标（lit / draft_only / uncharted），支持点击 selectBody 联动阅读面板；<Html> 标注遵守 zIndexRange={[10, 0]} 与全屏弹窗隐藏红线。

- Worker 3B（深空全天球视图与星表预处理）：使用 Gemini 4 Neon(High)
  专属文件：scripts/build-star-data.ts、src/data/stars.ts、src/data/constellations.ts、src/components/canvas/DeepSpaceSphere.tsx、src/components/hud/DeepSpaceHud.tsx
  任务：编写离线星表预处理脚本 scripts/build-star-data.ts（支持从本地 HYG CSV 转换），并直接产出零外网依赖、立即可用的轻量确定性 J2000 真实色温亮星表 src/data/stars.ts 与古典星座连线/艺术轮廓 src/data/constellations.ts；基于 astro.ts 渲染 360° 全天球星空（Points/BufferGeometry + logdepthbuf）、银道面虚线、人马座方向“银河系中心 (Galactic Core)”脉冲高亮及“进入银河系 3D 视角”跃迁按钮（调用 requestViewTransition），并响应 deepSpaceLayers（constellationArt / constellationLines / deepSkyMarkers / onlyRecorded）控制显隐；更新 deepSpaceCursor 时必须按时间（>= 80–100 ms）或角度阈值节流，严禁在 useFrame 每帧无节流写 store；DeepSpaceHud 仅在 hasLaunched && viewMode === 'deep_space' 时渲染（零必填 Props、外层 pointer-events-none、避开 MainHud 四角），实现底部实时 RA/DEC/FOV/视星等仪表栏与右侧 4 个图层开关。

- Worker 3C（带 logdepthbuf 的 GLSL 着色器与 <Bloom> 后期）：使用 Gemini 4 Neon(xhigh)
  专属文件：src/shaders/index.ts、src/shaders/atmosphere.glsl.ts、src/shaders/sunCorona.glsl.ts、src/shaders/blackhole.glsl.ts、src/components/canvas/PostEffects.tsx
  任务：在严格向后兼容 Phase 0/1 导出签名的前提下，实现地球昼夜灯光+菲涅尔大气散射、太阳日冕流动噪点、黑洞吸积盘与引力透镜着色器，所有自定义 ShaderMaterial 必须显式包含 logdepthbuf_pars / logdepthbuf 片段防深度穿透；完善 PostEffects.tsx（使用 <EffectComposer multisampling={0}> + <Bloom mipmapBlur>，严禁开启 MSAA、严禁 UnrealBloomPass，performanceTier === 'low' 关闭）。

- Worker 3D（R2 2K/4K WebP 素材管道与三视图跃迁）：使用 Gemini 4 Neon(Medium)
  专属文件：src/lib/assets.ts、src/components/hud/CosmicLoader.tsx、src/components/canvas/TransitionWarp.tsx
  任务：在严格向后兼容 Phase 0/1 导出签名的前提下，完善 assets.ts（支持 NEXT_PUBLIC_R2_BASE_URL 与 NEXT_PUBLIC_ASSETS_PROXY_URL 代理回退、纹理缓存与加载进度发布、crossOrigin='anonymous'、THREE.SRGBColorSpace，加载失败或未配置 R2 时静默返回 null 降级为程序化材质）；实现零必填 Props 的 CosmicLoader.tsx（深空星轨加载进度指示，无 R2 配置或加载完毕后自动退场绝不卡死）；实现 TransitionWarp.tsx 消费既有 transitionState（'idle' | 'warping_out' | 'warping_in'）与 pendingFlyTo，完成 0.8s 星光跃迁：warping_out 到达中点时调用 setViewMode(pendingFlyTo.viewMode) 与 setTransitionState('warping_in') 切换视图，warping_in 结束时调用 completeViewTransition() 同步目标选中态并复位为 'idle'（reducedMotion 开启时缩短或直接调用 completeViewTransition() 完成切换）。

完成后汇总改动，等待 Wave 3 Gate Agent 接线验收（Wave 3 Gate 需在 src/components/canvas/SceneRouter.tsx 替换银河/深空占位球并挂载 MilkyWayScene、DeepSkyWonders、DeepSpaceSphere、TransitionWarp，注意不要在 SceneCanvas 重复挂载第二份 PostEffects；在 src/app/page.tsx 挂载 DeepSpaceHud、CosmicLoader）。
```

### 5.5 Phase 4 指令（开启 `/swarm` 并发波次 4：3 Worker）

```text
/swarm 请严格遵循 @AGENTS.md、@docs/cosmic_website_design_spec.md 并发执行 Phase 4（双轨生产部署、安全头、快捷键深链与性能兜底）。
【严格约束】：
- 严禁修改 next.config.mjs（保留 output: 'standalone' 与 turbopackPluginRuntimeStrategy: 'workerThreads'）及 Phase 0 锁定契约。
- 遵循 eslint-plugin-react-hooks v7（page.tsx 保留 useSyncExternalStore 的 WebGL2 预检模式，禁止在 useEffect 体内同步 setState，禁止渲染回调内修改外部变量）。
- 严格遵守既有交互红线：内容编辑页非纯享态按 Esc 严禁退出后台，纯享态按 Esc 优先退出纯享模式；PostEffects.tsx 必须保持 multisampling={0}。

- Worker 4A（双轨生产部署、安全响应头、SEO 爬虫规则与可观测性）：使用 Gemini 4 Neon(High)
  专属文件：Dockerfile、docker-compose.pg.yml、docker-compose.supabase.yml、deploy/nginx/cosmographia.conf、deploy/nginx/security_headers.conf、vercel.json、.github/workflows/deploy.yml、scripts/backup-pg.sh、scripts/supabase-keepalive.sh、.env.example、docs/r2-cors.json、src/app/robots.ts
  任务：落地设计文档 §7 全部配置并补齐爬虫规则（宿主机已有 Nginx + certbot/acme.sh 自动续签，不启容器化 Nginx）：
  1) 多阶段 Dockerfile：适配 Prisma 7（含 prisma.config.ts + src/generated/prisma 生成，启动脚本执行 npx prisma migrate deploy）与 Next 16 standalone（必须显式 COPY public/ 含 public/draco/ 与 .next/static/ 至 standalone 运行目录）；
  2) 方案 B（docker-compose.pg.yml：仅包含 cosmographia-web 与 cosmographia-db，web 仅绑定 127.0.0.1:3000:3000 由宿主机 Nginx 反代，PG 16 healthcheck + scripts/backup-pg.sh）；
  3) 方案 C（docker-compose.supabase.yml：仅包含 cosmographia-web 绑定 127.0.0.1:3000:3000 + Supabase 美西区 + scripts/supabase-keepalive.sh 探测 /api/health）；
  4) 方案 A（vercel.json）；
  5) 宿主机 Nginx 模板（deploy/nginx/cosmographia.conf + deploy/nginx/security_headers.conf）与 vercel.json 强制配置一致的安全头：HSTS、X-Frame-Options、X-Content-Type-Options、Referrer-Policy 及完整 CSP（必须放行 R2 自定义域/blob:/data:、本地 Draco 解码所需的 'wasm-unsafe-eval'、以及 layout.tsx 已接入的 Cloudflare Web Analytics 域 https://static.cloudflareinsights.com 与 https://cloudflareinsights.com）；Nginx 配置还必须满足：
     - security_headers.conf 中每条 add_header 均带 always，且所有自定义 add_header 的 location 均重新 include 防止继承丢失；
     - 80 端口保留 /.well-known/acme-challenge/ 供宿主机 certbot/acme.sh 自动续签，其余 301 跳 HTTPS；443 启用 http2 on 与 server_tokens off，并注释标明 Let's Encrypt / acme.sh 证书路径与续签后 nginx -s reload；
     - 反代 http://127.0.0.1:3000 显式透传 proxy_http_version 1.1、Host $host、X-Forwarded-Host $host、X-Forwarded-Proto $scheme（保障 CSRF 校验、Secure Cookie 与移动端 307 跳转）；
     - 强制覆写 X-Forwarded-For $remote_addr、X-Real-IP $remote_addr 并清空 CF-Connecting-IP ""（防止直连公网时伪造请求头绕过 getClientIp() 登录限流）；
     - 设置 client_max_body_size 10m（兼容 5 MB 图片上传及 multipart 开销）、proxy_read_timeout 60s（兼容 /api/scrape 降级超时）、gzip on（含 application/wasm、application/javascript、application/json），禁止对 / 开启忽略 User-Agent 的 proxy_cache，并附带可选 /r2-proxy/（含 proxy_ssl_server_name on）注释块；
  6) .github/workflows/deploy.yml 使用不可变 commit SHA 镜像标签推送 GHCR；
  7) 核对现有 .env.example（严格保留 Phase 0 已配置的 uselibpqcompat=true&sslmode=require 与注释，仅按需补漏）及 docs/r2-cors.json；
  8) 新增 src/app/robots.ts（禁止抓取 /api/，允许抓取 / 与 /archive，声明 sitemap.xml）。
  本机不安装 Docker，仅产齐并静态校验上述配置（含 bash -n 校验脚本语法），容器构建（docker build）、nginx -t 与编排验证留待上 VPS 执行。

- Worker 4B（全局快捷键 c c / v v、模式切换微提示与 URL 深链双向同步）：使用 Gemini 4 Neon(High)，请严格遵循 @.agents/skills/cosmographia-ui-system/SKILL.md
  专属文件：src/hooks/useGlobalShortcuts.ts、src/app/page.tsx
  任务：
  1) 实现全局快捷键调度 src/hooks/useGlobalShortcuts.ts（严格屏蔽 INPUT/TEXTAREA/SELECT/contentEditable 焦点误触发）：
     - 任意非输入态 600ms 内连按 c c：已登录直接打开 CommanderConsole，未登录呼出 AdminAuthModal（已在控制台/登录弹窗内时不重复触发）；
     - 任意非输入态 600ms 内连按 v v：调用 useCosmicStore.toggleContentMode() 切换纯净天文模式与内容展示模式，并在 page.tsx 顶部居中呈现 1.8s 自动淡出的极简深空毛玻璃状态微提示（如「内容展示模式已开启 / 纯净天文模式」）；
     - Space：仅在已升空且无任何弹窗/后台打开时切换太阳系公转暂停/恢复；
     - M 与 Cmd/Ctrl+K：后台未打开时开关星图弹窗（Cmd/Ctrl+K 自动聚焦检索框）；
     - Enter：仅在开屏态触发升空（避免与 EarthSpawnOverlay 重复执行）；
     - Esc 边界铁律：严格尊重 event.defaultPrevented，且当 adminConsoleOpen === true 时全局监听器绝对不得关闭后台（交由 CommanderConsole / ContentEditor 现有分级 Esc 逻辑接管，保留「非纯享编辑态按 Esc 不退出后台」与「纯享态先退出纯享」）；
  2) 在 src/app/page.tsx（保留既有 useSyncExternalStore WebGL2 预检与降级逻辑）挂载 useGlobalShortcuts() 并完善 /?body=<id>&post=<slug> URL 深链双向同步：
     - 首次挂载解析查询参数：若含合法 body（经 getCelestialById 校验）或 post，自动跳过地球开屏动画、按目标天体的 viewMode 自动切至对应视图（solar/milky_way/deep_space）并聚焦/打开右侧抽屉；仅当深链携带 post 参数时自动将 contentModeEnabled 置为 true；
     - 状态变化反向同步 URL 时必须使用 window.history.replaceState（避免 router.push 引发重渲染循环），并完整保留 force3d=1 等无关查询参数不误删。

- Worker 4C（单例性能分级与 Three.js 显存 .dispose() 审计修复）：使用 Gemini 4 Neon(High)，请严格遵循 @.agents/skills/r3f-cosmic-engine/SKILL.md
  专属文件：src/hooks/usePerformanceTier.ts、src/components/canvas/*.tsx（仅限修复确认遗漏的 .dispose() 显存泄漏；严禁修改 SceneRouter.tsx 与 PostEffects.tsx 的 multisampling={0}，严禁改变视觉效果）
  任务：
  1) 在 100% 向后兼容现有返回字段（tier/particleBudget/enablePostProcessing/dpr/reducedMotion）与 getParticleBudget 签名的前提下，将 src/hooks/usePerformanceTier.ts 重构为模块级单例探测（当前有 10 个组件同时调用该 Hook，需消除重复注册 matchMedia 与重复硬件探测），增强 GPU WebGL2 renderer 特征分级（识别低端集显/软渲染/高分辨率小内存设备）与运行期低帧率温和降档防抖保护；
  2) 逐一审计 src/components/canvas/*.tsx（含 SolarSystem、CelestialBody、AsteroidBelt、Comet、PlanetaryMoons、MilkyWayScene、DeepSkyWonders、DeepSpaceSphere、DeepStarfieldBackdrop、TransitionWarp）中通过 useMemo/new 创建的 BufferGeometry、Material、Texture、ShaderMaterial，补齐卸载时的 .dispose() 清理防止切换视图或重挂载显存泄漏；
  3) 复核确认所有 Draco 解码器均指向本地自托管 /draco/（无境外 CDN 引用）及桌面端无 WebGL2 降级提示页运行完好，在汇报中列出完整显存审计结果表。

完成后交由 Gate Agent 执行终极门禁与视觉巡检。
```

### 5.6 每轮波次后通用“门禁接线与验收”指令（单 Agent 模式）

```text
请严格激活并遵循 @.agents/skills/swarm-wave-gate/SKILL.md 执行本波次（Wave X）的集成接线与门禁验收：
1. 核查 git status 与 git diff，确认无越权修改 Phase 0 契约文件（含 package.json、next.config.mjs、prisma.config.ts、prisma/schema.prisma 及核心数学/状态契约）；
2. 将本波次新产出的组件/视图按设计文档接线至 src/app/page.tsx 或 src/components/canvas/SceneRouter.tsx（Wave 1 需用 SceneCanvas 替换 Phase 0 的 DynamicPhase0CanvasHost 并清理 Phase0CanvasHost 与占位球；Wave 3 需替换其余视图占位球并接入 TransitionWarp）；
3. 依次运行 npx prisma generate、npx vitest run、npm run lint、npx tsc --noEmit、npm run build，逐一修复所有报错；
4. 全程基于本地服务（http://localhost:3000）+ Supabase PostgreSQL 执行本波次对应的 curl 接口/安全/移动 UA 冒烟测试，并调用已挂载的 Playwright MCP 实地巡检页面渲染与控制台 0 Console Error / 0 Page Error / 0 WebGL-GLSL Error（忽略 R3F v9.8.2 与 Three.js 0.187 内部无害的 THREE.Clock 弃用提示；Wave 4 本地跳过 docker build，静态核验 Dockerfile/compose（web 仅绑定 127.0.0.1:3000、无容器化 Nginx）/deploy/nginx/cosmographia.conf & security_headers.conf（含 add_header ... always、Host/X-Forwarded-Proto/X-Forwarded-Host、防伪造 X-Forwarded-For=$remote_addr 与清空 CF-Connecting-IP、client_max_body_size >= 6m、ACME 路径与 wasm gzip）/vercel.json/CSP 含 wasm-unsafe-eval 与 cloudflareinsights、执行 bash -n 校验脚本并检查 robots.txt，同时用 Playwright 实测 v v / c c / Space / M / Cmd+K 快捷键、输入框屏蔽、编辑页非纯享态 Esc 防误退及 /?body=...&post=...&force3d=1 跨视图深链，容器构建、nginx -t 与运行统一留待 VPS 验证）；
5. 输出标准门禁验收报告（Wave 3/4 附带 8 项人工三视图视觉巡检清单）；如遇本机安全策略拦截远程 DB 迁移或 git tag 推送，列出准确命令交由用户手动执行，最后给出 git tag -a wave-X-pass 命令。
```