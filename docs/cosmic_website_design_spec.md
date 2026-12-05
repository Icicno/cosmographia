# Cosmographia（宇宙纪实录）：产品与技术完整设计方案

> **项目名称**：**Cosmographia · 宇宙纪实录**（工程代号：`cosmographia`）
>
> **文档状态**：V2.1 终版定稿（已清零全部 V1/V2 复审 P0 与 P1 问题，统一采用 Vitest + `curl` + Playwright MCP 门禁，可直接启动 Phase 0）
>
> **核心愿景**：构建一个以真实宇宙星空为底色、结合艺术幻想修饰的实时 3D 探索型个人网站，将个人知识库、精选外链、开源仓库与常用工具自然融入浩瀚天体之中；同时通过服务端分流与独立 SSR 归档页保障移动端轻量体验、深链分享与搜索引擎索引。

---

## 1. 产品定位、品牌规范与架构决策基准

### 1.1 品牌与命名规范

* **开屏主标题**：`C O S M O G R A P H I A`（全大写 + 宽字距等宽字体）
* **中文副标**：`宇 宙 纪 实 录`（极细字重，置于主标题下方或以 `·` 分隔）
* **浏览器标签标题**：`Cosmographia · 宇宙纪实录`
* **出生点升空提示**：`PRESS ENTER TO ASCEND`
* **管理员呼出暗号**：在任意非输入态下快速连按两次 `c` 键（`c c`，间隔 $\le 600\text{ ms}$）；同时在星图弹窗右下角保留极简触发微标作为备用入口
* **管理员后台标题**：`COSMOGRAPHIA // COMMANDER CONSOLE`
* **鉴权输入提示**：`ENTER COMMANDER KEY`
* **工程与基础设施命名**：
  * 仓库 / `package.json`：`cosmographia`
  * Docker 镜像：`ghcr.io/<owner>/cosmographia:<commit-sha>`
  * Docker 容器前缀：`cosmographia-*`
  * PostgreSQL 数据库名：`cosmographia_db`
  * Cloudflare R2 存储桶：`cosmographia-assets`（必须绑定自定义子域名如 `assets.<your-domain>`，禁止使用 `r2.dev` 默认域名）

### 1.2 已锁定的核心产品与部署决策（D1–D5）

| 决策项 | 锁定结论 |
| :--- | :--- |
| **D1 · 访客分布** | 主要访客位于中国大陆，网络、安全头与字体策略优先保障国内访问稳定性。 |
| **D2 · 移动端与 WebGL2 降级策略** | 移动端采用 **只读 2D 降级**：由 `src/proxy.ts` 服务端 UA 首次分流直达 `/archive`，不加载 Three.js / R3F Bundle 且隐藏后台入口；桌面端在挂载 3D 画布前执行 WebGL2 特征检测，不支持或运行时 `webglcontextlost` 均平滑降级至 `/archive`。 |
| **D3 · 部署主备路径** | **生产主路径**：美西优化线路 VPS 自托管（方案 B 与方案 C 并行保留，按需切换）；**预案路径**：方案 A（Vercel + Supabase）保留用于快速验证、海外分流或故障灾备。 |
| **D4 · 素材与贴图路线** | 彻底砍掉 8K 贴图；桌面端统一采用 **2K WebP**（仅地球特写使用 **4K WebP**），终端浏览器**直连 R2 自定义域名**；`src/lib/assets.ts` 预留 `NEXT_PUBLIC_ASSETS_PROXY_URL` 代理回退开关。 |
| **D5 · 数据库双轨策略** | 方案 B（VPS 本地自托管 PostgreSQL 16）与方案 C（VPS + Supabase **美西区域**云端数据库）通过统一的 Prisma Migration 保持 Schema 完全同步，支持按环境变量无缝切换。 |

### 1.3 非功能性约束（NFR）

* **浏览器支持**：桌面端最新两个版本的 Chrome、Edge、Safari、Firefox（需支持 WebGL2）；移动端现代浏览器自动进入 2D SSR 模式。
* **性能与字体预算**：桌面端 3D 渲染目标 $\ge 50\text{ FPS}$；中文正文优先使用系统无衬线字体栈（零大体积中文字体下载），仅对英文等宽标题字体做轻量加载。
* **可访问性与光敏防护**：尊重系统 `prefers-reduced-motion`（自动跳过复杂镜头震动与高频动效）；蟹状星云脉冲星等周期性闪烁天体严格限制频率 $\le 3\text{ Hz}$。

---

## 2. 宇宙空间架构与视觉设计规范

为避免真实宇宙尺度下的画面空旷与 WebGL 浮点数抖动，系统采用统一的**共享空间数学库**（`scale.ts` / `orbits.ts` / `astro.ts`）与 `logarithmicDepthBuffer: true`（对数深度缓冲，所有自定义 GLSL 着色器必须显式引入 `logdepthbuf` 片段）。

### 2.1 三段式视图切换体系与过渡机制

顶部提供极简的尺度切换器：**`[ 太阳系 3D ]` — `[ 银河系 3D ]` — `[ 深空天球 ]`**。跨视图切换由 Zustand 状态机（`transitionState: 'idle' | 'warping_out' | 'warping_in'` + `pendingFlyTo`）统一编排，由 `TransitionWarp.tsx` 执行约 $0.8\text{ s}$ 星光拉丝跃迁过渡后再激活目标场景。

| 空间层级 | 所属视图 | 覆盖内容 | 视觉与功能定位 |
| :--- | :--- | :--- | :--- |
| **Layer 0：出生点** | 太阳系 3D | 地球平流层/近地轨道 | 网站入口。4K 地球昼夜表面、动态云层、晨昏线城市灯光与蓝色菲涅尔大气散射。 |
| **Layer 1：内太阳系** | 太阳系 3D | 太阳、水星、金星、火星、月球、近地空间站 | **高频访问区**。升空后首屏可见，承载核心知识库与常用工具启动台。 |
| **Layer 2：外太阳系与彗星带** | 太阳系 3D | 木星、土星、天王星、海王星、小行星带、柯伊伯带、知名彗星 | **深度内容与外链区**。GPU 粒子构成行星际尘埃带，彗星沿椭圆轨道拖曳发光彗尾。 |
| **Layer 3：银河系与深空奇观** | 银河系 3D / 深空天球 | 银河系旋臂、银心黑洞、著名星云、脉冲星、河外黑洞、全天球星座 | **宏观视野与硬核资产区**。银河内近邻星云采用**艺术化对数分层排布**避免与太阳重叠；河外奇观（M87\*）置于星系外围独立锚点。 |

### 2.2 全局视觉语言与主界面基调

* **主场景基调（太阳系 3D）**：
  * **斜向银河背景**：纯黑深空底色，斜向贯穿画面的暗金色/暖褐色银河尘埃带。
  * **精致星轨与粒子**：极细低透明度椭圆轨道线；火星-木星主小行星带及柯伊伯带由 `InstancedMesh` / `Points` 渲染微粒（数量随性能档位动态调节）。
  * **克制的双语标签与隐形碰撞球**：直接悬浮 `等宽大写英文 + 极小中文副标`（如 `MARS / 火星`）；对小体积天体（`iss_station`、`moon`、`mercury`）按 `hitboxRadius` 附加透明放大碰撞球，确保俯视角下轻松点中。
  * **边缘极简 HUD**：左侧垂直彩色圆点天体快选轴（`PlanetRail`）、左上角品牌徽标与随机天文语录（`AstronomicalVoices`）、右下角极简天文素材致谢入口（`Credits`）。
* **深空天球视图（Deep Space View）**：
  * **三层叠加渲染**：底层为全天球银河带与离线预处理后的轻量级 HYG 真实色温星表；中层为低透明度古典版画风格星座连线与艺术轮廓；顶层为星云/星团几何标记。
  * **银河系高亮标注**：沿银道面绘制微光虚线，在人马座方向用动态脉冲圆环高亮标注 **`银河系中心 (Galactic Core)`**，提供 **`进入银河系 3D 视角`** 跃迁按钮。
  * **天文仪器控件**：底部实时显示赤经（RA）、赤纬（DEC）、视场角（FOV）及视星等；右侧提供 4 个图层开关（`星座插画`、`星座连线`、`深空标记`、`仅看已记录节点`）。
* **UI 面板风格**：深空毛玻璃（`rgba(10, 14, 24, 0.75)` + `backdrop-blur-md` + `1px` 微弱星光描边），克制微圆角（`rounded-sm` / `rounded-md`）。

---

## 3. 首批 23 个天体清单与内容映射规范

系统在 `src/data/celestialCatalog.ts` 中维护 23 个天体的静态档案（含 `celestial_id`、中英文名、所属视图、默认主类型、对数轨道/银河分层坐标/赤经赤纬、`hitboxRadius` 隐形碰撞半径、物理科普参数）。

* **点亮规则**：仅当该天体存在至少 1 条 **`status === 'published'` 且非 `admin_only`（未软删除）** 的内容时，对访客呈现点亮态；管理员登录后，若天体仅含草稿或私密内容，显示专属的**琥珀色虚线信标**加以区分。
* **多类型内容兼容**：每个天体定义默认主类型；若同一天体下绑定了多种内容类型，阅读面板顶部自动展示类型分 Tab（如 `知识库 (8) | 外链 (2)`）。

### 3.1 内太阳系（7 个：高频知识库与工具）

| `celestial_id` | 天体名称 | 默认主类型与建议映射 | `hitboxRadius`（相对渲染半径） | 视觉特征与素材规格 |
| :--- | :--- | :--- | :--- | :--- |
| `sun` | **太阳** | `article` · 站点关于 / 个人档案 | $1.15\times$ | 动态对流日冕 Shader + `<Bloom>` 泛光（2K WebP / 程序化） |
| `earth` | **地球** | `article` · 出生点 / 个人随笔 | $1.35\times$ | 昼夜城市灯光 + 动态云层 + 菲涅尔蓝色大气散射（4K WebP） |
| `iss_station` | **近地空间站** | `tool` · 常用工具网站（主入口） | $3.50\times$（最小世界半径 $0.8$） | 精简 3D 模型/金属结构 + 绿色信标 + 显著放大碰撞球 |
| `moon` | **月球** | `article` · 碎片灵感 / 备忘录 | $2.80\times$（最小世界半径 $0.7$） | 环形山凹凸质感 + 放大碰撞球（2K WebP） |
| `mercury` | **水星** | `article` · 知识库：基础与通识 | $2.20\times$（最小世界半径 $0.75$） | 陨石坑表面 + 向阳面金属高光 + 放大碰撞球（2K WebP） |
| `venus` | **金星** | `article` · 知识库：设计与产品 | $1.40\times$ | 琥珀金色云层 + 朦胧大气光环（2K WebP） |
| `mars` | **火星** | `article` · 知识库：工程与开发 | $1.50\times$ | 赤红沙漠 + 白色极冠 + 极淡橘红光晕（2K WebP） |

### 3.2 外太阳系与彗星带（6 个：深度专栏与精选外链）

| `celestial_id` | 天体名称 | 默认主类型与建议映射 | `hitboxRadius`（相对渲染半径） | 视觉特征与素材规格 |
| :--- | :--- | :--- | :--- | :--- |
| `jupiter` | **木星** | `article` · 知识库：AI 与大模型 | $1.20\times$ | 彩色风暴条纹 + 大红斑（预留 `parent_id` 支持卫星子分类）（2K WebP） |
| `saturn` | **土星** | `article` · 知识库：架构与系统 | $1.35\times$（覆盖内星环） | 淡金色气态球体 + 半透明多层冰晶星环（2K WebP） |
| `uranus` | **天王星** | `article` · 【默认空白】未探索 | $1.35\times$ | 清透淡青色球体 + 极细垂直星环（2K WebP） |
| `neptune` | **海王星** | `article` · 【默认空白】未探索 | $1.35\times$ | 宝石蓝色风暴表面 + 未探索微网格（2K WebP） |
| `halley_comet` | **哈雷彗星** | `external` · 精选外链：技术与前沿 | $3.00\times$（最小世界半径 $0.9$） | 椭圆轨道 + 背向太阳的冰蓝色粒子彗尾 |
| `hale_bopp` | **海尔-波普彗星** | `external` · 精选外链：商业与人文 | $3.00\times$（最小世界半径 $0.9$） | 蓝 + 金白双层发光粒子彗尾 |

### 3.3 银河系与深空奇观（10 个：开源仓库、Prompts 与宏观索引）

| `celestial_id` | 天体/奇观名称 | 默认主类型与建议映射 | `hitboxRadius`（相对渲染半径） | 视觉特征与空间排布 |
| :--- | :--- | :--- | :--- | :--- |
| `milky_way` | **银河系（全景）** | `article` · 宇宙总览 / 宏观索引 | $1.25\times$（银核锚点） | GPU 粒子四旋臂棒旋星系（高配 10 万/中配 5 万/低配 2 万粒子）+ 太阳系定位标 |
| `sagittarius_a` | **人马座 A\*（银心黑洞）** | `repo` · 核心开源项目 / 置顶资产 | $1.40\times$ | 银河系正中心，漆黑视界 + 吸积盘 + 引力透镜 Shader |
| `orion_nebula` | **猎户座大星云 (M42)** | `repo` · Prompts & Skills 库 | $1.35\times$ | 紫红/青蓝发射星云体积粒子（艺术化分层坐标，不与太阳重叠） |
| `carina_nebula` | **船底座大星云 (NGC 3372)** | `repo` · 宝藏他人开源仓库 | $1.35\times$ | 韦伯“宇宙悬崖”金棕尘埃墙 + 3D 景深层 |
| `pleiades` | **昴星团 (M45 / 七姐妹)** | `tool` · 精选工具集 / 效率流 | $1.50\times$ | 七颗蓝白亮星 + 丝绸状淡蓝色反射星云 |
| `pillars_of_creation` | **创生之柱（鹰状星云）** | `article` · 深度专题 / 专栏合集 | $1.35\times$ | 三根巨型星际尘埃柱 + 内部新生恒星光点 |
| `crab_pulsar` | **蟹状星云脉冲星** | `repo` · 极客工具 / 实验性仓库 | $1.80\times$ | 中子星 + 两极蓝紫射线束（严格限频 $\le 3\text{ Hz}$） |
| `m87_blackhole` | **M87\* 黑洞（河外星系）** | `repo` · 个人旗舰开源项目 | $1.40\times$ | 置于银河外围河外锚点，吸积盘 + 相对论喷流 |
| `ring_nebula` | **环状星云 (M57)** | `article` · 【默认空白】未来扩展 | $1.50\times$ | 翡翠绿与赤红指环星云 + 中心白矮星 |
| `helix_nebula` | **螺旋星云（上帝之眼）** | `article` · 【默认空白】未来扩展 | $1.45\times$ | 红蓝双色巨眼星云环 |

### 3.4 素材来源与署名致谢（Credits）

* 网站右下角提供极简 `Credits` 弹窗，规范标注所有公开素材来源：Solar System Scope（太阳系贴图，CC BY 4.0）、NASA 3D Resources（空间站模型）、ESA / Hubble & JWST（深空图像，CC BY 4.0）、HYG Star Database（核实开源授权的恒星表子集）。

---

## 4. 核心交互、设备分流降级与 UI 模块设计

### 4.1 地球升空演出（`Enter` 触发）与深链直达

* **常规入口（`/`）**：地球平流层视角居中展示 `C O S M O G R A P H I A` / `宇 宙 纪 实 录` 与 `PRESS ENTER TO ASCEND`。按 `Enter` 触发 **$4.5\text{ s}$** GSAP 贝塞尔曲线升空（`0-1.5s` 震动与 FOV 拉宽；`1.5-3.0s` 穿透大气；`3.0-4.5s` 俯瞰内太阳系定格），支持再次按 `Enter` / `Space` 跳过；若开启 `prefers-reduced-motion`，直接 $0.5\text{ s}$ 淡入巡航视角。
* **URL 状态同步**：桌面端选中天体或打开文章时，URL 同步更新为 `/?body=mars&post=<slug>`；直接访问带参深链时，自动跳过升空演出并直达目标天体与文章。

### 4.2 移动端与 WebGL2 检测分流机制 + `/archive` SSR 归档（核心架构）

为彻底消除水合闪烁、解决“设备天生不支持 WebGL2”导致的白屏风险并兼顾 SEO，建立由单一事实来源 `src/lib/deviceDetect.ts` 驱动的**三层递进分流防线**：

1. **第一层：服务端 UA 首次分流（`src/proxy.ts`，Next.js 16 规范）**
   * 拦截对根路由 `/` 的请求，调用 `deviceDetect.ts` 中的 `isMobileUserAgent(ua)`。
   * 命中移动端 UA（且未携带调试覆盖参数 `/?force3d=1`）时，服务端直接 `307` 重定向至 `/archive`（若带 `post=<slug>` 参数则精准重定向至 `/archive/<slug>`）。手机端全程零 3D JS 下载、零水合闪烁。
2. **第二层：客户端挂载前 WebGL2 特征嗅探（`src/app/page.tsx`）**
   * 桌面端进入 `/` 时，在动态加载 `SceneCanvas` **之前**调用 `detectWebGL2Support()`（尝试创建离屏 `<canvas>` 获取 `webgl2` 上下文并立即释放）。
   * 若不支持 WebGL2（且非 `/?force3d=1` 调试态），不加载 Three.js Bundle，直接平滑导航至 `/archive` 并展示温和提示条“当前浏览器未开启 WebGL2 硬件加速，已切换至 2D 星图归档”。
3. **第三层：运行时上下文丢失兜底（`SceneCanvas.tsx`）**
   * 监听 `webglcontextlost` 事件，异常丢失时优雅展示 2D 降级卡片与一键跳转 `/archive` 按钮；开发态（`NODE_ENV === 'development'`）额外挂载极简角落报错浮层，确保 Playwright MCP 巡检时一眼捕获 WebGL/GLSL 异常。

**`/archive` 与 `/archive/[slug]`（纯 SSR 轻量路由，严禁打包 Three.js/R3F）**：
* **`/archive`**：2D 星空目录页，按星域与内容类型展示索引、搜索框与阅读入口；**不暴露任何管理员入口或快捷键**。
* **`/archive/[slug]`**：独立 SSR 分享文章页（含动态 `<title>`、OpenGraph Meta 与 `sitemap.ts` 收录），支持中英双语切换与 `visibility` 过滤；桌面端访客顶部展示 **`在 3D 宇宙中定位`** 按钮直达 `/?body=<celestial_id>&post=<slug>`。

### 4.3 右侧阅读面板（`InspectDrawer`）

点击天体后镜头平滑 Fly-to 并将目标锁定在画面左偏 $1/3$ 处同步跟随公转，右侧滑出毛玻璃面板（默认 `45%`，支持 `75%` 宽屏、`临时隐藏赏星`、`Esc` 关闭）。面板模式定义为 `DrawerMode = ContentType | 'uncharted'`：

* **知识库（`article`）**：文章列表进入 Markdown 正文（`react-markdown` + `remark-gfm`，**严禁启用 `rehype-raw`** 防 XSS；支持 TOC、代码一键复制、图片灯箱、一键复制 `/archive/[slug]` 分享链接）。
* **精选外链（`external`）**：顶部固定显示来源站点、原链接与抓取日期（`fetched_at`）；正文图片统一加 `referrerPolicy="no-referrer"` 防防盗链裂图。
  * **可见性控制（`visibility`）**：
    * `public_full`：访客可看完整抓取正文及已维护译文；英文且含译文时右上角显示 `[ 原文 | 中文 | 双语对照 ]` 三态切换器。
    * `public_summary`：访客仅见摘要、个人笔记与原文直达按钮（规避版权风险）；管理员登录态下可看全文。
    * `admin_only`：仅管理员登录后可见，前台匿名接口彻底过滤。
* **仓库 / Prompts / Skills（`repo`）**：按 `subtype`（`github` / `prompt` / `skill`）区分展示；GitHub 卡片直达仓库，Prompt/Skill 卡片支持正文展开与一键复制。
* **常用工具（`tool`）**：3 列紧凑启动台（`favicon_url` + 名称 + 一句话简介 + 标签筛选 + 新标签页打开）。
* **空白天体（`uncharted`）**：展示天文物理参数与科普卡片；管理员登录态底部额外显示 **`+ 在此天体创建第一条记录`** 快捷按钮。

### 4.4 星图与全局检索（`StarMapModal`）

按 `M` 或 `Cmd/Ctrl + K` 呼出居中 `85%` 弹窗：

* **左侧检索栏（35%）**：基于 Fuse.js 对前端轻量索引（覆盖**标题、摘要、标签、天体中英文名**）进行毫秒级模糊匹配，搭配类型与星域双排筛选芯片。
* **右侧 2D 矢量星图（65%）**：支持 `[ 太阳系星轨 ]` / `[ 银河系旋臂 ]` / `[ 深空星云图 ]` 切换；悬停搜索条目时对应天体脉冲高亮，点击触发关闭星图并执行跨视图 3D 跃迁；右下角保留极简管理员备用微标。

### 4.5 管理员后台（`COSMOGRAPHIA // COMMANDER CONSOLE`）

* **呼出与安全鉴权**：任意非输入态快速连按 `c c`（间隔 $\le 600\text{ ms}$）或点击星图右下角备用微标呼出登录弹窗 `ENTER COMMANDER KEY`。后端通过恒定时间比对 `ADMIN_SECRET_KEY` 并配合按 IP 限流与指数退避，校验通过后使用独立的 **`JWT_SECRET`** 签发 `HttpOnly; Secure; SameSite=Lax` Cookie（有效期 7 天）。
* **工作台与编辑模式**：
  * 元数据支持：标题、URL `slug`（自动生成可改）、`type`、`subtype`、绑定天体（显示各天体记录数）、`visibility`（公开全文 / 仅公开摘要 / 仅自己可见）、`status`（草稿 / 已发布）、置顶（`pinned`）与手动语种切换（`zh` / `en`）。
  * **外链一键抓取**：调用 `/api/scrape` 自动填充标题、来源、抓取时间与正文；语种判定在**剔除 Markdown 代码块与 URL 后**统计中文字符占比（$< 10\%$ 判为 `en`，否则 `zh`），且允许人工修正。
  * **双模式自研编辑器（React 19 零冲突）**：
    * **纯中文模式**（知识库文章、中文外链、Prompt/Skill）：采用**左栏 Markdown 受控编辑 + 右栏 `react-markdown` 实时预览**，支持同步滚动。
    * **英文外链双语对照模式**（`type === 'external' && language === 'en'`）：自动切换为**左栏英文原文（可微调）+ 右栏中文译文编写区**（右栏顶部提供 `编辑 / 预览` 切换按钮），两栏按比例同步滚动。
  * **图片直传 R2（可选功能）**：服务器配置了 R2 写入密钥时，编辑器支持粘贴/拖拽图片调用 `/api/upload` 直传至 `cosmographia-assets/uploads/` 并插入 Markdown 图片语法；未配置时服务端返回 `501`，前端自动静默隐藏上传按钮。
  * 保存后调用 `refreshIndex()`，关闭后台即可实时看到 3D 星球点亮或状态变化。

---

## 5. 数据模型、安全架构与接口契约

### 5.1 核心数据表结构（PostgreSQL `cosmographia_db`：`cosmic_contents`）

通过 Prisma Schema 统一管理，严格执行迁移（开发环境 `prisma migrate dev`，生产环境 `prisma migrate deploy`）：

| 字段名 | 类型与约束 | 说明 |
| :--- | :--- | :--- |
| `id` | `UUID PK` | 内容唯一标识 |
| `slug` | `VARCHAR(160) UNIQUE NOT NULL` | 用于 `/archive/[slug]` 与深链分享 |
| `celestial_id` | `VARCHAR(64) NOT NULL` | 绑定天体 ID（API 层由 Zod 校验必须在 23 个天体目录中） |
| `parent_id` | `UUID NULL` | 预留二级子分类/卫星归属外键 |
| `type` | `Enum (article \| external \| repo \| tool)` | 内容主类型 |
| `subtype` | `VARCHAR(32) NULL` | 子类型（如 `github` / `prompt` / `skill`） |
| `status` | `Enum (draft \| published)` | 发布状态（默认 `draft`） |
| `visibility` | `Enum (public_full \| public_summary \| admin_only)` | 对外可见粒度（默认 `public_full`） |
| `language` | `Enum (zh \| en)` | 语种标识（默认 `zh`） |
| `title` | `VARCHAR(255) NOT NULL` | 标题 |
| `summary` | `TEXT` | 摘要（用于卡片、摘要模式与前端索引搜索） |
| `content_zh` | `TEXT` | 中文 Markdown 正文 / 译文 / Prompt 全文 |
| `content_en` | `TEXT` | 英文 Markdown 原文（英文外链专用） |
| `source_url` | `TEXT` | 原文 / GitHub / 工具目标地址（活跃记录软去重提示） |
| `source_name` | `VARCHAR(128)` | 来源站点名称 |
| `favicon_url` | `TEXT` | 工具站点图标地址 |
| `tags` | `TEXT[] DEFAULT '{}'` | 标签数组 |
| `pinned` | `BOOLEAN DEFAULT false` | 是否置顶 |
| `sort_order` | `INTEGER DEFAULT 0` | 自定义排序权重 |
| `fetched_at` | `TIMESTAMPTZ NULL` | 外链实际抓取时间 |
| `deleted_at` | `TIMESTAMPTZ NULL` | 软删除时间戳 |
| `created_at` / `updated_at` | `TIMESTAMPTZ` | 创建与更新时间 |

### 5.2 核心 API 与安全隔离设计

| 路由 | 权限与缓存策略 | 核心安全与业务约束 |
| :--- | :--- | :--- |
| `GET /api/health` | 公开 · `no-store` | 轻量健康探活接口（检测应用存活 + `SELECT 1` 数据库连通性），供 Docker healthcheck 与外部可用性监控调用。 |
| `POST /api/auth/login` | 公开 · `no-store` | 按 IP 限流 + 指数退避；`timingSafeEqual` 比对 `ADMIN_SECRET_KEY`；用 `JWT_SECRET` 签发 `HttpOnly; Secure; SameSite=Lax` Cookie。 |
| `GET /api/index` | 公开 · 允许短缓存 | **仅返回** `deleted_at IS NULL`、`status = 'published'` 且 `visibility != 'admin_only'` 的轻量索引字段，彻底杜绝草稿泄露。 |
| `GET /api/admin/index` | 强鉴权 · `private, no-store` | 管理员专属索引接口，返回含 `draft` 与 `admin_only` 的全量记录。 |
| `GET /api/contents` | 公开 / 鉴权差异响应 | 未登录用户自动过滤草稿与 `admin_only`，且对 `public_summary` 记录剥离 `content_zh`/`content_en` 原文；鉴权响应强制 `private, no-store`。 |
| `POST/PUT/DELETE /api/contents` | **强鉴权 + 强制 CSRF `Origin` 校验** | 全字段 Zod 校验；`celestial_id` 必须在 23 个合法天体中；`DELETE` 执行软删除（写 `deleted_at`）。 |
| `POST /api/scrape` | **强鉴权 + 强制 CSRF + SSRF 防护** | 主通道 Jina Reader（支持可选 `JINA_API_KEY`）；降级直连前仅放行 `http/https`、执行 DNS 解析并**拦截私有/回环/保留 IP 段**、最多 3 次重定向、响应体上限 `5MB`、超时 `10s`。 |
| `POST /api/upload` | **强鉴权 + 强制 CSRF（功能本身可选启用）** | 当配置 R2 写入密钥启用本接口时，与所有写接口同等强制校验 JWT 与 `Origin`；除检查体积上限（`5MB`）外，**必须读取文件头二进制魔数（Magic Bytes）**仅放行 PNG/JPEG/WebP/GIF（**严禁 SVG** 以防存储型 XSS），通过 S3 协议直传 `cosmographia-assets/uploads/`；未配置 R2 写入密钥时返回 `501`。 |

---

## 6. 技术栈选型、版本锁定与质检体系

所有核心包在 Phase 0 一次性锁定精确兼容版本并提交 `package-lock.json`：

| 维度 | 锁定选型与版本基线 | 选型与避坑说明 |
| :--- | :--- | :--- |
| **全栈框架** | **Next.js 16 (App Router) + React 19 + TypeScript 5.x** | 开启 `output: 'standalone'`；服务端移动端分流遵循 Next 16 的 `src/proxy.ts` 规范；外部图片直出 `<img referrerPolicy="no-referrer">`，不开放通配符 `remotePatterns`。 |
| **3D 渲染与后期** | **Three.js + `@react-three/fiber` v9 + `@react-three/drei` v10 + `@react-three/postprocessing` + 自定义 GLSL** | Phase 0 必须实测锁定 `@react-three/postprocessing` 与 R3F v9 / React 19 的精确兼容次版本（在 `PostEffects.tsx` 桩内实测 `<EffectComposer><Bloom /></EffectComposer>` 通过 `tsc` 与 `build`）；严禁误用 `UnrealBloomPass`；自定义 Shader 强制引入 `logdepthbuf` 片段；Draco 解码器采用 `public/` 本地自托管。 |
| **动画与状态** | **GSAP 3 + Zustand 5** | 按业务切片划分 Store，帧循环内通过 `getState()` 零开销读取。 |
| **UI 与编辑器** | **Tailwind CSS + Framer Motion + Lucide + `react-markdown` (`remark-gfm`)** | 自研双模式 Markdown 编辑器（纯中文实时预览 + 英文外链双栏同步滚动），零 React 19 peer 冲突；严禁启用 `rehype-raw`。 |
| **数据与校验** | **Prisma 7 + `@prisma/adapter-pg` + `pg` + `zod`** | 遵循 Prisma 7 规范：使用 `prisma.config.ts` 与驱动适配器，客户端生成至 `src/generated/prisma`；兼容 `DATABASE_URL`（连接池）与 `DIRECT_URL`（直连迁移）。 |
| **安全与抓取** | **`jose` + `@mozilla/readability` + `jsdom` + `turndown` + `Fuse.js` + `@aws-sdk/client-s3`** | 涵盖 JWT 签名、SSRF 防护、图片 Magic Bytes 校验、外链解析与前端毫秒搜索。 |
| **测试与门禁体系** | **Vitest + ESLint + `curl` + Playwright MCP（外部挂载）** | 项目仓库仅安装轻量 `vitest` 覆盖纯函数/安全/魔数/语种单测（**不安装 `@playwright/test` 重型包**）；接口与移动 UA 跳转用 `curl` 冒烟；WebGL 渲染、控制台零报错与复杂后台交互由外部挂载的 **Playwright MCP**（启用 GPU/有头模式）执行巡检。 |

---

## 7. 双轨生产部署、安全头与可观测性架构

### 7.1 主/备部署路径总览

| 方案 | 定位 | 架构组成 | 适用场景 |
| :--- | :--- | :--- | :--- |
| **方案 B（生产主用）** | 美西优化线路 VPS 全自托管 | 宿主机 Nginx（Certbot/acme.sh 自动续签）+ Next.js Standalone + 本地 PostgreSQL 16 + Cloudflare R2 直连 | 数据 100% 物理自主、无冷启动、无免费层暂停风险（1核 2G 即可流畅运行，适配宿主机多站点共存） |
| **方案 C（生产主用）** | 美西优化线路 VPS + 云端库 | 宿主机 Nginx（Certbot/acme.sh 自动续签）+ Next.js Standalone + Supabase（**美西区域**）+ Cloudflare R2 直连 | 卸下 VPS 数据库运维负担，保留 Supabase Studio 可视化管理，复用宿主机 Nginx |
| **方案 A（部署预案）** | Serverless 备份预案 | Vercel + Supabase + Cloudflare R2 | 快速预览验证、VPS 故障灾备或海外访客分流 |

### 7.2 方案 B 与方案 C 核心运维要点

* **方案 B（`docker-compose.pg.yml`）**：不启容器化 Nginx，由宿主机已有 Nginx 反代；`cosmographia-web` 仅绑定 `127.0.0.1:3000:3000`；PostgreSQL 16 配置 `pg_isready` 健康检查，`web` 容器通过 `depends_on: { db: { condition: service_healthy } }` 确保就绪后再启动；启动入口执行 `npx prisma migrate deploy`；宿主机每日凌晨通过 `scripts/backup-pg.sh` 执行 `pg_dump` 经 `rclone` 同步至私有 R2 备份桶（`cosmographia-backups`）。
* **方案 C（`docker-compose.supabase.yml`）**：仅运行 `cosmographia-web`（绑定 `127.0.0.1:3000:3000`），由宿主机 Nginx 反代并由 `certbot` / `acme.sh` 自动续签 TLS 证书；VPS 位于美西优化线路，Supabase 项目**必须选美西区域（如 US West）**避免跨洋延迟；同时配置连接池 `DATABASE_URL` 与直连 `DIRECT_URL`；宿主机 `cron` 每 3 天运行 `scripts/supabase-keepalive.sh` 请求 `/api/health` 实现免费层永久保活。
* **方案 A（Vercel 预案）**：美西 VPS 异常时，导入 `cosmographia` 仓库至 Vercel 并填入方案 C 环境变量，5 分钟内切换 DNS CNAME 恢复服务。

### 7.3 安全响应头与宿主机 Nginx 反代基线（`deploy/nginx/` & `vercel.json` 强制配置）

生产入口必须统一注入以下 HTTP 安全响应头（Nginx 需抽离独立 `security_headers.conf` 且全部带 `always`，避免子 `location` 覆写丢头或 4xx/5xx 漏头），且 CSP 精确放行 R2 自定义域名与 WebGL/Draco 所需协议：

* `Strict-Transport-Security: max-age=31536000; includeSubDomains; preload`
* `X-Frame-Options: DENY`
* `X-Content-Type-Options: nosniff`
* `Referrer-Policy: strict-origin-when-cross-origin`
* `Content-Security-Policy`：`default-src 'self'`；`img-src 'self' https: data: blob:`（兼容外链正文图片与 R2 贴图）；`connect-src 'self' https://assets.<your-domain> https://cloudflareinsights.com`；`worker-src 'self' blob:`（兼容 WebGL/解码器 Worker）；`script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' https://static.cloudflareinsights.com`；`style-src 'self' 'unsafe-inline'`；`frame-ancestors 'none'`。

宿主机 Nginx（`deploy/nginx/cosmographia.conf`）还须落实以下反代红线：
* 80 端口放行 `/.well-known/acme-challenge/` 供 `certbot`/`acme.sh` 自动续签，其余请求 301 跳转 HTTPS；443 启用 `http2 on` 与 `server_tokens off`；
* 显式设置 `proxy_http_version 1.1`、`Host $host`、`X-Forwarded-Host $host`、`X-Forwarded-Proto $scheme`（保障 `verifyCsrfOrigin`、Secure Cookie 与 `src/proxy.ts` 移动端 307 跳转）；
* 直面公网时强制设置 `X-Forwarded-For $remote_addr`、`X-Real-IP $remote_addr` 并清空 `CF-Connecting-IP ""`（防止伪造请求头绕过 `getClientIp()` 登录防爆破限流）；
* 设置 `client_max_body_size 10m`（匹配 `/api/upload` 5 MB 上限及 multipart 开销）、`proxy_read_timeout 60s`（兼容 `/api/scrape` 降级超时），开启 `gzip`（含 `application/wasm`、`application/javascript`、`application/json`），**严禁对 `/` 开启忽略 `User-Agent` 的 `proxy_cache`**。

### 7.4 通用运维与轻量可观测性

* **Cloudflare R2（`cosmographia-assets`）**：绑定自定义域名并应用 `docs/r2-cors.json`（仅放行主站域名与 `http://localhost:3000`）；设置强缓存 `Cache-Control: public, max-age=31536000, immutable`；`assets.ts` 预留 `NEXT_PUBLIC_ASSETS_PROXY_URL` 代理回退开关。
* **不可变镜像 CI/CD**：GitHub Actions 推送 **不可变 Commit SHA 标签**（`ghcr.io/<owner>/cosmographia:${{ github.sha }}`）并同步 `latest`，VPS 预先 `docker login ghcr.io` 后按 SHA 拉起，支持秒级回滚。
* **轻量可观测性**：
  * **可用性探活**：配置免费外部监控（如 UptimeRobot / Cloudflare Health Checks）每 5 分钟探测 `https://<your-domain>/api/health` 及 R2 自定义域名连通性；
  * **访问统计**：支持在 `layout.tsx` 中通过可选环境变量 `NEXT_PUBLIC_CF_ANALYTICS_TOKEN` 注入轻量零 Cookie 的 Cloudflare Web Analytics 脚本。

---

## 8. 统一研发里程碑（与开发计划 Phase 0–4 严格对齐）

| 阶段 | 核心目标 | 门禁验收标准 |
| :--- | :--- | :--- |
| **Phase 0** | **工程底座、契约锁死、设备检测骨架与版本实测** | 锁定精确版本（实测 postprocessing + R3F v9 兼容）、建空间数学库与全部接口桩（含 `deviceDetect.ts` 与 `proxy.ts` 骨架）、起本地 PG（migrate + seed）、跑通 Vitest/ESLint/Build，完成美西 VPS 首次骨架部署验证。 |
| **Phase 1** | **安全后端管道 + 3D 太阳系与升空（5 Worker 均衡拆分）** | 完成鉴权/CRUD/`/api/health`/SSRF 防护抓取/魔数校验 R2 上传 API 及 Vitest 单测；完成太阳系行星与太阳（1C）、小行星带与双彗星（1E）及 4.5s 地球升空（1D）；门禁 Agent 接线入 `page.tsx`。 |
| **Phase 2** | **全套 2D UI + 移动端 `/archive` 分流与素材手册** | 完成主 HUD、5 形态阅读面板、星图检索、双模式管理员后台、`/archive` + `proxy.ts` 完整分流与 SEO 路由，并提前产出 `ASSETS_GUIDE.md` 启动人工素材准备。 |
| **Phase 3** | **银河系 3D、深空奇观、全天球与着色器（5 Worker 均衡拆分）** | 完成银河系粒子（3A）、分层深空奇观（3E）、全天球星座深空视图（3B）、带 `logdepthbuf` 的 GLSL 着色器与 `<Bloom>` 后期（3C）、R2 2K/4K WebP 与三视图跃迁（3D）。 |
| **Phase 4** | **深链联动、性能兜底、视觉巡检与双轨生产上线** | 完成 `c c` 快捷键与深链同步、性能分级与 WebGL2 降级、宿主机 Nginx 安全头与可观测性配置、方案 B/C/A 脚手架及 Playwright MCP + 8 项人工三视图视觉巡检。 |