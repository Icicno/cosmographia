---
name: r3f-cosmic-engine
description: Cosmographia 项目的 Three.js / React Three Fiber v9 / GLSL 3D 宇宙开发规范。用于 Phase 1、Phase 3、Phase 4 的太阳系、小行星带/彗星、银河系、深空奇观、深空天球、着色器、跃迁过渡及性能分级 Worker。
---

# R3F Cosmic Engine Skill 

## 1. 适用场景
当任务涉及以下模块时激活本 Skill：
- `src/components/canvas/**`（太阳系、小行星带、彗星、银河系、深空奇观、深空天球、相机剧本、跃迁过渡、`<Bloom>` 后期）
- `src/shaders/**`（地球大气散射、太阳日冕、黑洞引力透镜）
- `src/lib/assets.ts`、`src/hooks/usePerformanceTier.ts`

## 2. 共享数学与渲染硬约束

### 2.1 统一空间数学（严禁各写一套）
- 所有天体尺寸、轨道距离、公转位置与天球坐标必须调用 Phase 0 锁定的共享纯函数：
  - `src/lib/scale.ts`：对数尺度压缩映射。
  - `src/lib/orbits.ts`：`getBodyPosition(id, t)`，保证 `SolarSystem`、`Comet` 与 `CameraRig` 追踪公转坐标 100% 同步。
  - `src/lib/astro.ts`：赤道（RA/DEC）与银道坐标互换。
- 银河系内的近邻星云（如猎户座、昴星团）使用 `celestialCatalog.ts` 中的**艺术化对数分层坐标**排布，避免在 10 万光年尺度下全部挤在太阳系一点；河外天体（`m87_blackhole`）置于星系外围独立锚点。

### 2.2 对数深度缓冲与 GLSL 必选项
- `<Canvas>` 必须配置 `gl={{ antialias: true, logarithmicDepthBuffer: true, powerPreference: 'high-performance' }}`，且标注 `'use client'`。
- **自定义着色器防穿透铁律**：开启 `logarithmicDepthBuffer: true` 后，所有手写 `THREE.ShaderMaterial`（`atmosphere.glsl.ts`、`sunCorona.glsl.ts`、`blackhole.glsl.ts` 等）**必须**在顶点与片元着色器中显式引入 Three.js 内置对数深度片段：
  - Vertex：`#include <common>`、`#include <logdepthbuf_pars_vertex>` 并在末尾加 `#include <logdepthbuf_vertex>`
  - Fragment：`#include <logdepthbuf_pars_fragment>` 并在末尾加 `#include <logdepthbuf_fragment>`

### 2.3 后期泛光 API 规范
- `@react-three/postprocessing` 必须使用 `<EffectComposer>` 配合 `<Bloom mipmapBlur luminanceThreshold={0.85} intensity={...} />`，严格沿用 Phase 0 锁定的 R3F v9 / React 19 兼容次版本。
- **严禁**引用或混用 `three/examples/jsm` 的 `UnrealBloomPass`。低性能档位（`performanceTier === 'low'`）自动禁用 `<EffectComposer>`。

### 2.4 帧循环零卡顿与显存释放
- 严禁在 `useFrame` 中调用 React `setState`、订阅高频 Zustand 状态或每帧分配 `new THREE.Vector3()` / `Color()` / `Matrix4()`；通过 `useCosmicStore.getState()` 读取瞬态值并复用预分配对象。
- 小行星带、柯伊伯带、银河系旋臂必须使用 `InstancedMesh` 或 `Points` + `BufferGeometry`，粒子总量随 `usePerformanceTier()` 动态调节（如银河系：high `100_000` / medium `50_000` / low `20_000`）。
- 手动创建的 `BufferGeometry`、`Material`、`Texture` 卸载时必须 `.dispose()`。

## 3. 2K/4K WebP 贴图管道与程序化降级
- 贴图规格已锁定为 **2K WebP**（仅地球昼夜/云层特写允许 **4K WebP**，严禁引入 8K 贴图以控显存）。
- 统一通过 `src/lib/assets.ts` 拼接 `NEXT_PUBLIC_R2_BASE_URL`；若配置了 `NEXT_PUBLIC_ASSETS_PROXY_URL` 则无缝切换代理前缀。
- 加载远程纹理强制 `setCrossOrigin('anonymous')`。无环境变量、超时或跨域失败时，必须静默降级为高质量程序化材质（带噪点/菲涅尔/主题色），绝不允许黑球或未捕获异常。
- 若使用 Draco 解码器，必须使用本地 `public/` 自托管文件，严禁依赖境外第三方 CDN。

## 4. 交互体验、设备预检与可观测性硬要求
- **挂载前 WebGL2 预检与调试覆盖**：桌面端在加载 `<Canvas>` 之前调用 `deviceDetect.ts` 的 `detectWebGL2Support()`，不支持且非 `/?force3d=1` 时平滑降级至 `/archive`。
- **开发态报错浮层（服务 Playwright MCP）**：在 `SceneCanvas.tsx` 中仅于 `process.env.NODE_ENV === 'development'` 挂载极简角落报错浮层，监听 `window.onerror`、`unhandledrejection` 与 `webglcontextlost`，确保 Playwright MCP 截图或读取 DOM 时第一时间发现着色器/WebGL 异常。
- **运行时上下文丢失兜底**：监听 `webglcontextlost` 事件，异常丢失时优雅提示并提供一键跳转 `/archive` 2D 视图。
- **小天体可点击性**：对 `iss_station`、`moon`、`mercury`、`halley_comet`、`hale_bopp` 叠加透明放大交互碰撞球（严格读取 `celestialCatalog.ts` 中的 `hitboxRadius`）。
- **升空与无障碍**：$4.5\text{ s}$ GSAP 升空曲线支持 `Enter`/`Space` 跳过；检测到 `prefers-reduced-motion: reduce` 时，跳过镜头震动并采用 $0.5\text{ s}$ 柔和淡入。
- **光敏安全**：`crab_pulsar` 等周期性闪烁天体的脉冲频率严格限制在 $\le 3\text{ Hz}$。
- **三视图跃迁**：`TransitionWarp.tsx` 监听 Store 的 `transitionState`（`'idle' | 'warping_out' | 'warping_in'`）与 `pendingFlyTo`，实现太阳系 / 银河系 / 深空天球之间的无缝星光拉丝过渡。
- **点亮视觉区分**：已发布公开内容渲染亮白色信标；仅含草稿/私密内容（仅管理员可见）渲染**琥珀色虚线信标**；空白天体渲染低饱和暗色微网格。

## 5. 交付自检清单
- [ ] 所有自定义 `ShaderMaterial` 均包含 `logdepthbuf` 片段，无深度穿透。
- [ ] 使用 `<EffectComposer>` + `<Bloom>`，未出现 `UnrealBloomPass`。
- [ ] 坐标与轨道全部复用 `scale.ts` / `orbits.ts` / `astro.ts`。
- [ ] `SceneCanvas.tsx` 已包含开发态报错浮层与 `webglcontextlost` 降级处理。
- [ ] `NEXT_PUBLIC_R2_BASE_URL=""` 时仍以程序化材质无报错渲染。
- [ ] 脉冲星频率 $\le 3\text{ Hz}$，小天体严格按 `hitboxRadius` 具备放大碰撞球。