<div align="center">

# C O S M O G R A P H I A

**宇 宙 纪 实 录**

*“我们生于尘埃，却总忍不住抬头望向星海。”*
*Born of stardust, built for those who still look up — a living 3D cosmic observatory and personal archive of human curiosity.*

[简体中文](#简体中文) · [English](#english) · [生产部署手册 (Deployment Guide)](docs/deployment_guide.md) · [贴图与资源指南](docs/ASSETS_GUIDE.md)

</div>

---

## 简体中文

### 序言：写给仰望星空的人

人类从未停止过向深空发问。从最初在篝火旁辨认星座，到把望远镜推向拉格朗日点，每一次抬头，都是理性与好奇心向未知伸出的触角。

**Cosmographia（宇宙纪实录）** 正是这样一座漂浮在浏览器里的私人天文台与航海日志。推开门时，它先让你停留在那颗熟悉的蔚蓝摇篮之外；当你按下 `Enter`，星海缓缓向身后退去——你可以顺着行星的呼吸穿过**太阳系 3D**，越过尘埃与冰封的彗星，跃迁进旋臂翻涌的**银河系 3D**，最终站在**深空天球**的穹顶之下，凝视十万光年外古老星辰留下的微光。

它不只是一幅会呼吸的星图，也是一座替你安放思想的星际档案馆：每一颗沉默运转的天体，都可以寄托你的文章、开源仓库、读书笔记与远方拾来的精读资料。若你只想安静看星，宇宙会为你隐去人间文字；若你想翻阅思想，它便在星轨之侧悄然展开一页深空纪实。

### 这座天文台如何呼吸

- **三尺度实时 3D 宇宙：从摇篮到深空的跃迁**
  - **太阳系 3D（13 处熟悉坐标）**：太阳在自定义 GLSL 日冕中缓慢脉动，八大行星守着各自的倾角与昼夜轮转；地球披着流动的云层与大气微光，国际空间站（ISS）与月球悄然绕行；主小行星带与柯伊伯带低语般铺开，哈雷与海尔-波普彗星拖着蓝色离子与金色尘埃的双色彗尾划过黄道。
  - **银河系 3D（10 处深空奇观）**：十万级粒子织成缓缓旋舞的银河星盘；人马座 A* 黑洞用引力弯折周遭的星光，猎户座星云在暗夜里舒展尘纱，蟹状星云深处的脉冲星克制地以安全节律（$\le 3\text{ Hz}$）闪烁着遗迹的心跳。
  - **深空天球（Celestial Sphere）**：真实星表点亮整片穹顶，20 座古典星座插画与星线浮现于夜幕，梅西耶与 NGC 深空坐标静待造访；下方天文仪器 HUD 实时报出赤经（RA）、赤纬（DEC）与视场角（FOV），带你穿过银心传送门重返立体星海。
  - **克制而稳健的深空工程**：全链路开启 `logarithmicDepthBuffer` 防止亿万公里跨度下的深度穿透；自托管本地 `/draco/` 解码器，不向任何境外 CDN 低头；即便暂未配置 R2 高清贴图，星球也会静默披上程序化材质继续运转，绝不黑球或崩溃；模块级单例 GPU / 低帧率自适应分级与全量 Three.js `.dispose()` 显存回收，让长时间观星依旧从容流畅。
- **观星与求知的双轨默契**
  - 随时在非输入态连按 `v v`，就能在「**纯净天文模式**」与「**内容展示模式**」之间轻声切换，顶部浮现一抹 1.8 秒后悄然隐去的深空毛玻璃提示。
  - 支持 `/?body=<celestial_id>&post=<slug>` 跨尺度深链：把某个坐标或某篇文章分享给同路人，打开即跳过开屏跃迁至对应天体（携带 `post` 时自动唤醒内容模式），并用 `history.replaceState` 双向同步地址栏，完整保留 `force3d=1` 等调试标记。
  - **不让任何求知者吃闭门羹**：手机端来访时，`src/proxy.ts` 在服务端优雅 `307` 引流至零 3D 依赖的纯 SSR 归档站 `/archive`（附带 `/?force3d=1` 仍可强制探星）；不支持 WebGL2 的桌面设备也会在挂载前被温和接住，平稳落脚于 `/archive?reason=webgl2`。
- **藏在星海背面的舰桥：Commander Console**
  - 无需重新构建或重启服务，在任意非输入态 $600\text{ ms}$ 内连按 `c c`（或轻点星图右下角隐蔽微标），即可唤醒隐藏的管理员鉴权与指挥台。
  - 内置自研 React 19 双模式 Markdown 编辑器：中文创作时左编右预览，精读英文外链时左右双栏同步滚动对照，一键切入纯享写作态（Zen Mode）。
  - 自带外链采集器（`/api/scrape`，Jina Reader + 直连降级 + 完整 SSRF 私网拦截与大小/超时保护）、可选 Cloudflare R2 图片直传（`/api/upload`，二进制 Magic Bytes 魔数校验并严禁 SVG）、语种自动识别与草稿/公开/仅摘要/仅管理员的可见性分层。
- **守望边界的安全底座**
  - 密钥职责严格隔离：`ADMIN_SECRET_KEY` 专司恒定时间比对（`timingSafeEqual` + IP 指数退避防爆破），`JWT_SECRET` 独立签发 `HttpOnly; Secure; SameSite=Lax` 会话 Cookie。
  - 所有写接口强制校验 JWT + `Origin` CSRF 防护 + `zod` Schema 校验；Markdown 渲染禁用 `rehype-raw` 杜绝 XSS；宿主机 Nginx 与 Vercel 保持 6 项安全响应头（HSTS、CSP、X-Frame-Options 等）严丝合缝。

### 舰桥操控手势（全局快捷键）

所有快捷键在输入文字或中文输入法组合态时自动退让，绝不打断思绪（弹窗聚焦输入框时仅放行 `Esc` 退出）：

| 快捷键 | 航行指令 |
| --- | --- |
| `Enter` | 从地球开屏点火升空；升空途中再次按下可跳过过渡直抵太阳系 |
| `Space` | 已升空且无弹窗遮挡时，让太阳系时间静止或重新流转 |
| `M` | 展开 / 收起宇宙星图概览 |
| `Cmd / Ctrl + K` | 唤醒星图并直接落焦天体与知识检索框 |
| `v v`（600ms 内连按） | 在「内容展示模式」与「纯净天文模式」之间切换 |
| `c c`（600ms 内连按） | 呼出指挥官鉴权弹窗（已认证时直达 Commander Console） |
| `Esc` | 逐层收起当前弹窗或抽屉；在后台编辑页内由编辑器分级接管，非纯享态绝不误退后台 |

### 星舰构件（技术栈）

| 模块 | 核心技术 |
| --- | --- |
| 框架与语言 | Next.js 16.4 (App Router, `standalone`) · React 19.3 · TypeScript 5.9 |
| 3D 与着色器 | Three.js 0.187 · `@react-three/fiber` v9 · `@react-three/drei` v10 · `@react-three/postprocessing` v3 · 自定义 GLSL · GSAP |
| 界面与状态 | Tailwind CSS 4 · Framer Motion · Lucide Icons · Zustand 5 · Fuse.js |
| 数据与鉴权 | Prisma 7.10 (`@prisma/adapter-pg` + `pg`) · PostgreSQL 16 / Supabase · `zod` v4 · `jose` |
| 知识与采集 | `react-markdown` · `remark-gfm` · `@mozilla/readability` · `turndown` · `@aws-sdk/client-s3` (R2) |
| 验证与交付 | Vitest 5 · ESLint 9 · Docker Multi-Stage · Host Nginx · Vercel · GitHub Actions (GHCR) |

### 舱室蓝图（项目结构）

```text
cosmographia/
├── src/
│   ├── app/                  # App Router 入口（/ 3D 天文台、/archive SSR 归档、robots.ts、sitemap.ts）与 /api/*
│   ├── components/
│   │   ├── canvas/           # 太阳系、银河系、深空天球、彗星/小行星带、跃迁过渡与后期辉光
│   │   └── ui/               # 天文仪表 HUD、深空阅读抽屉、星图检索、Commander Console 舰桥后台
│   ├── data/                 # 23 个天体坐标、20 座星座连线与真实星表数据
│   ├── hooks/                # 全局快捷键 useGlobalShortcuts、单例性能分级 usePerformanceTier
│   ├── lib/                  # 尺度/轨道/天文数学、鉴权与限流、SSRF 抓取、R2 贴图与魔数上传校验
│   ├── store/                # Zustand 全局宇宙与交互状态
│   └── proxy.ts              # Next.js 16 服务端移动 UA 分流中间件
├── prisma/                   # Prisma 7 Schema、数据库迁移与示例种子
├── public/draco/             # 自托管本地 Draco WebAssembly 解码器
├── deploy/nginx/             # 宿主机 Nginx 反代模板与安全响应头片段
├── scripts/                  # PG 16 自动备份脚本、Supabase 防休眠探测脚本、星表构建脚本
├── docker-compose.*.yml      # 方案 B（本地 PG 16）与方案 C（Supabase）编排配置
├── Dockerfile / vercel.json  # 多阶段生产容器与 Vercel 方案 A 配置
└── docs/                     # 设计规范、开发计划、贴图指南、R2 CORS 与生产部署手册
```

### 在本地点亮第一颗星

**前置环境**：Node.js 22+、PostgreSQL 16（或免费 Supabase 数据库）。

```bash
# 1. 克隆代码并安装依赖
git clone https://github.com/Icicno/cosmographia.git
cd cosmographia
npm install

# 2. 复制环境变量模板并填写真实配置
cp .env.example .env
# 必填：DATABASE_URL、DIRECT_URL、ADMIN_SECRET_KEY（>=24位）、JWT_SECRET（>=32位）
# 提示：NEXT_PUBLIC_R2_BASE_URL 留空即可，本地会自动以程序化星球材质起航

# 3. 生成 Prisma 客户端、执行迁移并写入示例纪实（可选）
npm run db:generate
npm run db:migrate
npm run db:seed

# 4. 点火启动（默认 3000 端口，支持自定义如 PORT=3100 npm run dev）
npm run dev
```

打开浏览器访问 `http://localhost:3000` 即可从地球轨道启程；访问 `http://localhost:3000/archive` 可体验零 3D 依赖的静谧归档站。

**航前自检命令**：

```bash
npm test           # Vitest 单元测试
npm run lint       # ESLint 代码规范检查
npm run typecheck  # TypeScript 零报错检查
npm run build      # Next.js 生产 standalone 构建
```

### 驶向公网（部署上线）

项目内置 **Vercel（方案 A）**、**VPS + 本地 PG 16（方案 B）** 与 **VPS + Supabase（方案 C）** 三套生产方案（均支持自定义启动端口），从空白服务器装包到 HTTPS 安全加固的完整步骤请查阅 **[生产部署手册](docs/deployment_guide.md)**。

---

## English

### Prologue: Built for Those Who Still Look Up

Humanity has never stopped asking the dark what lies beyond the horizon. From tracing mythic shapes around ancient campfires to sending glass eyes to Lagrange points, every upward glance is curiosity reaching into the unknown.

**Cosmographia** is a personal observatory and starship logbook living inside your browser. It opens just above our pale blue cradle; press `Enter`, and gravity lets go. Drift through the **3D Solar System**, weave past sunlit dust belts and twin-tailed comets, leap into the swirling arms of the **3D Milky Way**, and finally stand beneath the **Deep Space Celestial Sphere** where real starlight and classical constellations keep watch across millennia.

Yet this universe does more than shimmer — it remembers. Each of its 23 celestial coordinates can anchor essays, open-source repositories, reading notes, and curated dispatches from across the web. When you want pure silence among the stars, the words step aside; when curiosity calls, a glassmorphism archive unfolds beside the orbit.

### How the Observatory Breathes

- **Tri-Scale Real-Time 3D Universe**
  - **Solar System (13 coordinates)**: A custom GLSL solar corona breathing at the center, eight planets keeping their inclined orbits and axial spins, Earth wrapped in drifting clouds and atmospheric glow, the ISS and Moon on patient vigil, instanced asteroid & Kuiper belts, and Halley & Hale-Bopp comets trailing ion-blue and dust-gold tails.
  - **Milky Way (10 deep-sky wonders)**: A 100k-class spiral particle disk, Sagittarius A* bending starlight around its accretion ring, the Orion Nebula glowing in cosmic dust, and the Crab Nebula's pulsar beating at a strictly safe cadence ($\le 3\text{ Hz}$).
  - **Deep Space Celestial Sphere**: Real star catalog rendering, 20 classical constellation engravings and asterisms, Messier/NGC landmarks, a live RA/DEC/FOV observatory HUD, and a Galactic Core portal back into 3D space.
  - **Resilient Cosmic Engineering**: Full `logarithmicDepthBuffer` across every custom shader, self-hosted `/draco/` WASM decoders (zero external CDN dependency), silent procedural planet fallbacks when R2 textures are unset (never a black sphere or crash), module-level singleton GPU/FPS adaptive tiering, and audited Three.js `.dispose()` memory reclamation.
- **Wonder & Knowledge in Tandem**
  - Press `v v` anytime to glide between **Pure Astronomy Mode** and **Content Showcase Mode**, greeted by a minimalist 1.8s deep-space glassmorphism toast.
  - Share exact coordinates with bidirectional deep links (`/?body=<id>&post=<slug>`): travelers skip the launch sequence, arrive directly at the right cosmic scale (auto-enabling content mode when `post` is present), and keep URLs synced via `history.replaceState` without dropping flags like `force3d=1`.
  - **Graceful Arrival on Every Device**: Mobile visitors are routed server-side via `src/proxy.ts` (`307`) to the zero-3D SSR archive (`/archive`, with `/?force3d=1` override for testing); desktop browsers without WebGL2 are caught pre-mount and guided smoothly to `/archive?reason=webgl2`.
- **The Hidden Bridge: Commander Console**
  - Press `c c` within 600ms from any non-input state to summon Commander authentication — zero rebuilds required to publish new discoveries.
  - Custom React 19 dual-mode Markdown editor: side-by-side Chinese authoring with live preview, synchronized split-scroll reading for English external articles, and a distraction-free Zen Mode.
  - Integrated URL scraper (`/api/scrape` with Jina Reader, direct fallback, and full SSRF private-IP/size/timeout guards), optional Cloudflare R2 image uploads (`/api/upload` with binary Magic Bytes validation, SVG blocked), automatic language detection, and fine-grained draft/visibility controls.
- **Defense-in-Depth Security**
  - Strict secret separation (`ADMIN_SECRET_KEY` verified via `timingSafeEqual` with IP exponential backoff; independent `JWT_SECRET` signing `HttpOnly; Secure; SameSite=Lax` cookies).
  - Mandatory JWT + `Origin` CSRF validation + `zod` schema parsing on every write route; `rehype-raw` disabled to neutralize XSS; 6 synchronized security headers (HSTS, CSP, X-Frame-Options, etc.) shared across host Nginx and `vercel.json`.

### Bridge Controls (Keyboard Shortcuts)

Shortcuts automatically step aside whenever you are typing or composing via IME (only `Esc` remains active to dismiss modals):

| Shortcut | Command |
| --- | --- |
| `Enter` | Ignite ascent from Earth spawn (press again mid-flight to skip straight to the Solar System) |
| `Space` | Pause or resume Solar System orbital time (when ascended with no modal open) |
| `M` | Toggle the Star Map overview |
| `Cmd / Ctrl + K` | Open Star Map and focus the celestial & archive search bar |
| `v v` (within 600ms) | Toggle between Content Showcase Mode and Pure Astronomy Mode |
| `c c` (within 600ms) | Summon Commander authentication (or open Commander Console if already signed in) |
| `Esc` | Dismiss the topmost overlay layer by layer (delegated safely inside the admin editor) |

### Vessel Architecture (Tech Stack)

- **Core**: Next.js 16.4 (`standalone`), React 19.3, TypeScript 5.9, Tailwind CSS 4
- **3D & Shaders**: Three.js 0.187, `@react-three/fiber` v9, `@react-three/drei` v10, `@react-three/postprocessing` v3, Custom GLSL, GSAP, Framer Motion
- **Data & Security**: Prisma 7.10 (`@prisma/adapter-pg` + `pg`), PostgreSQL 16 / Supabase, `zod` v4, `jose`, Zustand 5
- **Testing & Delivery**: Vitest 5, ESLint 9, Multi-stage Docker, Host Nginx, Vercel, GitHub Actions (GHCR)

### Light the First Star Locally

Prerequisites: Node.js 22+ and PostgreSQL 16 (or Supabase).

```bash
git clone https://github.com/Icicno/cosmographia.git
cd cosmographia
npm install
cp .env.example .env
# Set DATABASE_URL, DIRECT_URL, ADMIN_SECRET_KEY (>=24 chars), JWT_SECRET (>=32 chars)
# Leave NEXT_PUBLIC_R2_BASE_URL empty locally to launch with procedural planet materials

npm run db:generate
npm run db:migrate
npm run db:seed   # optional sample dispatches
npm run dev       # defaults to port 3000; override with `PORT=3100 npm run dev`
```

Visit `http://localhost:3000` to lift off from Earth orbit, or `http://localhost:3000/archive` for the lightweight SSR archive.

### Launch to Production

Three production blueprints (**Vercel + Supabase**, **VPS + Local PG 16**, and **VPS + Supabase** — with custom port support, from-scratch VPS setup, and anti-spoofing Nginx hardening) are documented step by step in **[docs/deployment_guide.md](docs/deployment_guide.md)**.
