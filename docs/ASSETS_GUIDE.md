# Cosmographia · 宇宙纪实录 — 2K / 4K WebP 天体素材收集、转码与 Cloudflare R2 上传手册

本手册与 `src/data/celestialCatalog.ts`（23 颗注册天体）及 `src/lib/assets.ts`（统一路径解析与静默程序化降级）保持严格同步。

---

## 1. 核心规范与分辨率红线

* **存储桶名称**：`cosmographia-assets`（Cloudflare R2）
* **公开访问域名**：必须绑定自定义子域名（如 `https://assets.<your-domain>`），**严禁在生产环境使用 `*.r2.dev` 默认测试域名**。
* **路径命名契约**（对齐 `src/lib/assets.ts` 的 `getPlanetTexturePath(textureKey, mapType, resolution)`）：
  ```text
  textures/${textureKey}_${mapType}_${resolution}.webp
  ```
  其中：
  * `mapType` 取值：`albedo` | `normal` | `clouds` | `night` | `ring`
  * `resolution` 取值：`2k` | `4k`
* **分辨率与体积红线**：
  * **标准天体**：统一 **2K WebP**（等距柱状投影 `2048×1024`，星云/光环 `2048×2048` 或 `2048×256`）。
  * **地球特写**：全站**唯一**允许使用 **4K WebP**（`4096×2048`）的天体（对应开屏 4.5s 地球升空特写）；同时建议额外准备一份 `2k` 版本供中/低性能分级回退。
  * **严禁 8K 贴图**：彻底放弃 8K 贴图以保障中国大陆直连首屏速度与 GPU 显存安全。
* **静默程序化降级铁律**：
  * 当 `.env` 中未配置 `NEXT_PUBLIC_R2_BASE_URL`（及 `NEXT_PUBLIC_ASSETS_PROXY_URL`），或任意单张贴图下载/解码失败时，`loadOptionalTexture()` 会安全返回 `null`，3D 引擎自动静默回退至程序化材质/着色器，**绝不出现黑球或白屏崩溃**。
  * 因此你可以分批上传素材，优先上传核心太阳系贴图即可立即生效。

---

## 2. 全量 23 颗天体素材清单与精确 R2 路径

### 2.1 太阳系（13 颗，`viewMode: 'solar'`）

| # | `celestial_id` | 中文名 / 英文名 | 类别 | `textureKey` | 分辨率 | 精确 R2 对象路径（`cosmographia-assets/` 下） | 优先级 | 推荐公开素材来源 |
| :-: | :--- | :--- | :--- | :--- | :-: | :--- | :-: | :--- |
| 1 | `sun` | 太阳 · `SUN` | `star` | `sun` | `2k` | `textures/sun_albedo_2k.webp` | 推荐 | Solar System Scope (2k Sun, CC BY 4.0) |
| 2 | `mercury` | 水星 · `MERCURY` | `planet` | `mercury` | `2k` | `textures/mercury_albedo_2k.webp`<br>`textures/mercury_normal_2k.webp`（可选） | 推荐 | Solar System Scope (2k Mercury, CC BY 4.0) |
| 3 | `venus` | 金星 · `VENUS` | `planet` | `venus` | `2k` | `textures/venus_albedo_2k.webp`<br>`textures/venus_clouds_2k.webp`（可选） | 推荐 | Solar System Scope (2k Venus Surface / Atmosphere) |
| 4 | `earth` | 地球 · `EARTH` | `planet` | `earth` | **`4k`** | `textures/earth_albedo_4k.webp`（必填优先）<br>`textures/earth_normal_4k.webp`<br>`textures/earth_clouds_4k.webp`（保留 Alpha）<br>`textures/earth_night_4k.webp`<br>`textures/earth_albedo_2k.webp`（可选低配回退） | **核心必传** | Solar System Scope / NASA Blue Marble & Black Marble |
| 5 | `moon` | 月球 · `MOON` | `moon` | `moon` | `2k` | `textures/moon_albedo_2k.webp`<br>`textures/moon_normal_2k.webp`（可选） | 推荐 | Solar System Scope (2k Moon) / NASA LRO |
| 6 | `iss_station` | 近地空间站 · `ISS` | `station` | — | 程序化 | 无需球面贴图（默认程序化太阳能帆板与舱段几何体；可选 `models/iss_station.glb` 轻量化模型 `< 2 MB`） | 程序化即可 | NASA 3D Resources（Public Domain） |
| 7 | `mars` | 火星 · `MARS` | `planet` | `mars` | `2k` | `textures/mars_albedo_2k.webp`<br>`textures/mars_normal_2k.webp`（可选） | 推荐 | Solar System Scope (2k Mars, CC BY 4.0) |
| 8 | `jupiter` | 木星 · `JUPITER` | `planet` | `jupiter` | `2k` | `textures/jupiter_albedo_2k.webp` | 推荐 | Solar System Scope (2k Jupiter, CC BY 4.0) |
| 9 | `saturn` | 土星 · `SATURN` | `planet` | `saturn` | `2k` | `textures/saturn_albedo_2k.webp`<br>`textures/saturn_ring_2k.webp`（**必须保留 RGBA Alpha 通道**） | 推荐 | Solar System Scope (2k Saturn + Saturn Ring Alpha) |
| 10 | `uranus` | 天王星 · `URANUS` | `planet` | `uranus` | `2k` | `textures/uranus_albedo_2k.webp`<br>`textures/uranus_ring_2k.webp`（可选，RGBA Alpha） | 推荐 | Solar System Scope (2k Uranus, CC BY 4.0) |
| 11 | `neptune` | 海王星 · `NEPTUNE` | `planet` | `neptune` | `2k` | `textures/neptune_albedo_2k.webp` | 推荐 | Solar System Scope (2k Neptune, CC BY 4.0) |
| 12 | `halley_comet` | 哈雷彗星 · `1P/HALLEY` | `comet` | — | 程序化 | 无需外部贴图（程序化彗核 + 离子尾/尘埃尾粒子） | 程序化即可 | — |
| 13 | `hale_bopp` | 海尔-波普彗星 · `C/1995 O1 HALE-BOPP` | `comet` | — | 程序化 | 无需外部贴图（程序化双彗尾粒子系统） | 程序化即可 | — |

### 2.2 银河系与深空奇观（10 颗，`viewMode: 'milky_way'`，同步映射至深空天球）

> 银河系与 10 大深空奇观默认已具备完整的 GPU 粒子/GLSL 着色器程序化渲染；以下 `2k` WebP 图像均为**可选增强贴图**（用于近景星云公告板或天球背景增强），缺失时自动静默使用程序化渲染。

| # | `celestial_id` | 中文名 / 英文名 | 类别 | `textureKey` | 分辨率 | 可选增强 R2 路径 | 默认渲染方式 | 推荐公开素材来源 |
| :-: | :--- | :--- | :--- | :--- | :-: | :--- | :--- | :--- |
| 14 | `milky_way` | 银河系 · `MILKY WAY` | `galaxy` | — | 程序化 / `2k` | `textures/milky_way_albedo_2k.webp`（可选天球银河背景全景） | 10万/5万/2万 GPU 棒旋粒子 | ESO / Solar System Scope Milky Way (CC BY 4.0) |
| 15 | `sagittarius_a` | 人马座 A* · `SAGITTARIUS A*` | `blackhole` | — | 程序化 | 无需外部贴图 | GLSL 吸积盘与引力透镜着色器 | — |
| 16 | `orion_nebula` | 猎户座大星云 · `ORION NEBULA · M42` | `nebula` | — | `2k`（可选） | `textures/orion_nebula_albedo_2k.webp` | 程序化星云体积发光 | ESA / Hubble & JWST (CC BY 4.0) |
| 17 | `carina_nebula` | 船底座大星云 · `CARINA NEBULA · NGC 3372` | `nebula` | — | `2k`（可选） | `textures/carina_nebula_albedo_2k.webp` | 程序化星云体积发光 | NASA / ESA / JWST Cosmic Cliffs |
| 18 | `pleiades` | 昴星团 · `PLEIADES · M45` | `cluster` | — | `2k`（可选） | `textures/pleiades_albedo_2k.webp` | 程序化蓝白疏散星团粒子 | NASA / ESA / Hubble |
| 19 | `pillars_of_creation` | 创生之柱 · `PILLARS OF CREATION · M16` | `nebula` | — | `2k`（可选） | `textures/pillars_of_creation_albedo_2k.webp` | 程序化尘埃柱发光层 | NASA / ESA / JWST NIRCam |
| 20 | `crab_pulsar` | 蟹状星云脉冲星 · `CRAB PULSAR · M1` | `pulsar` | — | `2k`（可选） | `textures/crab_pulsar_albedo_2k.webp` | 程序化脉冲星双喷流（严格 $\le 3\text{ Hz}$） | NASA / ESA / Hubble & Chandra |
| 21 | `m87_blackhole` | M87* 黑洞 · `M87* BLACK HOLE` | `blackhole` | — | 程序化 | 无需外部贴图 | 河外锚点 + GLSL 吸积盘与相对论喷流 | — |
| 22 | `ring_nebula` | 环状星云 · `RING NEBULA · M57` | `nebula` | — | `2k`（可选） | `textures/ring_nebula_albedo_2k.webp` | 程序化环状行星状星云 | ESA / JWST M57 (CC BY 4.0) |
| 23 | `helix_nebula` | 螺旋星云 · `HELIX NEBULA · NGC 7293` | `nebula` | — | `2k`（可选） | `textures/helix_nebula_albedo_2k.webp` | 程序化双色环眼星云 | NASA / ESA / Hubble & Spitzer |

---

## 3. 本地批量转码命令（PNG/JPG → 2K / 4K WebP）

推荐安装 `webp`（`cwebp`）与 `imagemagick`（`magick`）：

```bash
# macOS (Homebrew)
brew install webp imagemagick
```

### 3.1 单张标准行星贴图转 2K WebP（`2048×1024`）

```bash
magick raw/2k_venus.jpg \
  -resize 2048x1024! \
  -strip \
  -quality 84 \
  -define webp:method=6 \
  dist/textures/venus_albedo_2k.webp
```

### 3.2 地球特写转 4K WebP（`4096×2048`，全站唯一 4K）

```bash
# 地球地表 Albedo（4K）
magick raw/earth_daymap.jpg \
  -resize 4096x2048! -strip -quality 85 -define webp:method=6 \
  dist/textures/earth_albedo_4k.webp

# 地球法线贴图 Normal（4K，提高质量避免法线块状伪影）
magick raw/earth_normal_map.tif \
  -resize 4096x2048! -strip -quality 90 -define webp:method=6 \
  dist/textures/earth_normal_4k.webp

# 地球云层 Clouds（4K；若原图为黑底白云 JPG，需将亮度转为 Alpha 透明通道并置白 RGB）
magick raw/earth_clouds.jpg \
  -resize 4096x2048! -alpha copy -channel RGB -evaluate set 100% +channel \
  -strip -quality 82 -define webp:alpha-quality=88 -define webp:method=6 \
  dist/textures/earth_clouds_4k.webp

## 保持 4K 分辨率，压缩大小（WebP 的 Alpha 通道走的是类无损压缩而非 VP8 有损 DCT，4K 高频云雾噪点在 alpha-quality=88 下几乎压缩不动）
magick raw/earth_clouds.jpg \
  -resize 4096x2048! \
  -alpha copy -channel RGB -evaluate set 100% +channel \
  -strip -quality 80 \
  -define webp:alpha-compression=1 -define webp:alpha-filtering=2 \
  -define webp:alpha-quality=50 -define webp:method=6 \
  dist/textures/earth_clouds_4k.webp

# 地球夜景灯光 Night（4K）
magick raw/earth_nightmap.jpg \
  -resize 4096x2048! -strip -quality 84 -define webp:method=6 \
  dist/textures/earth_night_4k.webp
```

### 3.3 土星环（必须保留 Alpha 透明通道）

```bash
magick raw/2k_saturn_ring_alpha.png \
  -resize 2048x256! -strip -quality 88 -define webp:alpha-quality=95 -define webp:method=6 \
  dist/textures/saturn_ring_2k.webp
```

### 3.4 体积自检建议

* 2K WebP 行星贴图单张目标体积：`150 KB – 450 KB`
* 4K WebP 地球贴图单张目标体积：`500 KB – 1.4 MB`
* 古典星座插画 WebP（本地归档于 `.gitignore` 忽略目录 `raw/textures/constellations/*.webp` 与打包目录 `dist/textures/constellations/*.webp`，20 张 512×512 透明底银灰铜版画，源自 Johan Meuris / Stellarium Free Art License 1.3）：单张 `28 KB – 66 KB`，总计约 `894 KB`；统一上传至 `r2:cosmographia-assets/textures/constellations/` 后由 R2 CDN 加速加载（未配置 R2 时静默降级为星座连线，不纳入 Git 仓库）。
* 若某张法线或云层贴图超过 `2 MB`，适当将 `-quality` 调整至 `80–82`。

---

## 4. 上传至 Cloudflare R2（`cosmographia-assets`）

### 4.1 方式 A：使用 `rclone` 批量同步（推荐，自动注入强缓存头）

先通过 `rclone config` 配置好名为 `r2` 的 Cloudflare R2 Remote，再执行：

```bash
rclone copy dist/textures r2:cosmographia-assets/textures \
  --header-upload "Cache-Control: public, max-age=31536000, immutable" \
  --transfers 8 \
  --progress
```

```bash
rclone copy dist/models r2:cosmographia-assets/models \
  --header-upload "Cache-Control: public, max-age=31536000, immutable" \
  --progress
```

### 4.2 方式 B：使用 `wrangler` 上传单个对象

```bash
npx wrangler r2 object put cosmographia-assets/textures/earth_albedo_4k.webp \
  --file dist/textures/earth_albedo_4k.webp \
  --content-type image/webp \
  --cache-control "public, max-age=31536000, immutable" \
  --remote
```

> 后台 `/api/upload` 上传的文章配图会自动写入同一存储桶的 `uploads/` 目录，与 `textures/` 互不冲突。

---

## 5. R2 自定义域名与 CORS 配置

1. 在 Cloudflare R2 控制台打开存储桶 `cosmographia-assets` → **Settings** → **Public Access** → 绑定自定义域名 `assets.<your-domain>`（关闭默认的 `r2.dev` 公开链接）。
2. 在 **CORS Policy** 中配置如下规则（与 `docs/r2-cors.json` 保持一致；Three.js `TextureLoader` 已启用 `crossOrigin = 'anonymous'`，缺少 CORS 会导致 WebGL 报 tainted canvas 错误）：

```json
[
  {
    "AllowedOrigins": [
      "https://<your-domain>",
      "http://localhost:3000"
    ],
    "AllowedMethods": ["GET", "HEAD"],
    "AllowedHeaders": ["Origin", "Range", "Accept"],
    "ExposeHeaders": ["Content-Length", "Content-Type", "ETag"],
    "MaxAgeSeconds": 86400
  }
]
```

3. 验证缓存与 CORS 响应头：

```bash
curl -I -H "Origin: https://<your-domain>" \
  "https://assets.<your-domain>/textures/earth_albedo_4k.webp"
```

预期返回 `HTTP/2 200`、`content-type: image/webp`、`access-control-allow-origin: https://<your-domain>` 以及 `cache-control: public, max-age=31536000, immutable`。

---

## 6. 环境变量配置与代理回退

在 `.env`（或部署平台环境变量）中配置：

```env
# 终端浏览器直连的 R2 自定义域名（留空时自动静默降级为程序化材质）
NEXT_PUBLIC_R2_BASE_URL="https://assets.<your-domain>"

# （可选）极端网络环境下经由美西 VPS 反代素材的回退前缀；配置后优先于 R2 直连
# NEXT_PUBLIC_ASSETS_PROXY_URL="https://<your-domain>/r2-proxy"
```

---

## 7. 公开素材授权与致谢核对清单

所有外部公开素材均须在主界面右下角 `Credits` 弹窗中署名致谢：

* **Solar System Scope**：太阳系行星与月球贴图（[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)）
* **NASA / JPL / LRO / 3D Resources**：地球夜景、火星/月球地形与空间站公开资源（Public Domain）
* **ESA / Hubble & JWST**：猎户座、船底座、创生之柱、环状/螺旋星云等深空图像（CC BY 4.0）
* **HYG Star Database**：深空天球恒星表子集（核实开源授权）
