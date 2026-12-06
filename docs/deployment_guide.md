# Cosmographia · 宇宙纪实录 — 生产部署手册

本手册面向初次上线 Cosmographia 的开发者，覆盖从空白服务器安装依赖、接入 Cloudflare R2 高清星球贴图（以**R2 自定义域作为主站的子域名**为标准场景），到安全上线验收的全流程。你可以根据自己的服务器条件，按下方路径选择对应章节顺序执行即可。

## 目录

- [1. 架构选型与阅读路径](#1-架构选型与阅读路径)
- [2. 通用前置准备（所有方案）](#2-通用前置准备所有方案)
  - [2.1 生成独立安全密钥](#21-生成独立安全密钥)
  - [2.2 域名规划与配置文件替换总对照表](#22-域名规划与配置文件替换总对照表)
  - [2.3 配置 Cloudflare R2 存储桶、自定义子域与 CORS（推荐前置）](#23-配置-cloudflare-r2-存储桶自定义子域与-cors推荐前置)
  - [2.4 创建 Supabase 数据库（仅方案 A / C）](#24-创建-supabase-数据库仅方案-a--c)
- [3. 方案 A：Vercel + Supabase（零运维快速上线）](#3-方案-avercel--supabase零运维快速上线)
- [4. VPS 基础环境搭建（方案 B / C 共用）](#4-vps-基础环境搭建方案-b--c-共用)
  - [4.1 从零安装软件包与防火墙](#41-从零安装软件包与防火墙)
  - [4.2 拉取运维配置文件](#42-拉取运维配置文件)
  - [4.3 环境变量分工与 GHCR 镜像构建说明](#43-环境变量分工与-ghcr-镜像构建说明)
- [5. VPS 容器部署与定时任务（方案 B / C 二选一）](#5-vps-容器部署与定时任务方案-b--c-二选一)
  - [5.1 方案 B：自有 VPS + 本地 PostgreSQL 16](#51-方案-b自有-vps--本地-postgresql-16)
  - [5.2 方案 C：自有 VPS + Supabase 美西区](#52-方案-c自有-vps--supabase-美西区)
- [6. 宿主机 Nginx、HTTPS 与安全加固（方案 B / C 必做）](#6-宿主机-nginxhttps-与安全加固方案-b--c-必做)
  - [6.1 部署反代配置、R2 安全头放行与自定义端口](#61-部署反代配置r2-安全头放行与自定义端口)
  - [6.2 签发 TLS 证书并启用站点](#62-签发-tls-证书并启用站点)
  - [6.3 高危安全必读：防止登录限流被请求头伪造绕过](#63-高危安全必读防止登录限流被请求头伪造绕过)
- [7. 上线验收 Checklist（所有方案）](#7-上线验收-checklist所有方案)
- [8. 进阶增强配置（按需选配）](#8-进阶增强配置按需选配)
  - [8.1 开启 GitHub Actions 自动 SSH 发布](#81-开启-github-actions-自动-ssh-发布)
  - [8.2 启用 R2 贴图 VPS 回源加速代理（`/r2-proxy/`）](#82-启用-r2-贴图-vps-回源加速代理r2-proxy)
  - [8.3 接入 Cloudflare Web Analytics 统计](#83-接入-cloudflare-web-analytics-统计)
- [9. 日常更新、一键回滚与排障 FAQ](#9-日常更新一键回滚与排障-faq)

---

## 1. 架构选型与阅读路径

### 30 秒选型对比

| 方案 | 架构组合 | 适合人群 | 运维难度 | 核心配置文件 |
| --- | --- | --- | --- | --- |
| **方案 A（最省事）** | **Vercel + Supabase（美西）+ R2** | 不想维护服务器、5 分钟上线 | ★☆☆☆☆ | `vercel.json` |
| **方案 B（推荐 VPS）** | **自有 VPS + 本地 PG 16 + 宿主机 Nginx + R2** | 已有 VPS、数据完全自主、无休眠 | ★★★☆☆ | `docker-compose.pg.yml`、`scripts/backup-pg.sh` |
| **方案 C（轻量 VPS）** | **自有 VPS + Supabase（美西）+ 宿主机 Nginx + R2** | 已有 VPS、不想自己维护数据库 | ★★☆☆☆ | `docker-compose.supabase.yml`、`scripts/supabase-keepalive.sh` |

### 阅读路径导览

```mermaid
flowchart TD
    Start["第 2 章：密钥 / 域名规划 / R2 子域与贴图 / Supabase"] --> HasVPS{"使用自有 VPS 部署？"}
    HasVPS -- 否 --> PlanA["第 3 章：方案 A（Vercel）"]
    PlanA --> Verify["第 7 章：上线验收 Checklist（含 R2 CORS/CSP）"]

    HasVPS -- 是 --> VPSInit["第 4 章：VPS 基础环境与 GHCR 变量分工"]
    VPSInit --> DBChoice{"数据库放哪里？"}
    DBChoice -- 本地 PG 16 --> PlanB["第 5.1 节：方案 B 容器 + 自动备份"]
    DBChoice -- 云端 Supabase --> PlanC["第 5.2 节：方案 C 容器 + 保活探测"]
    PlanB --> Nginx["第 6 章：宿主机 Nginx + R2 CSP 放行 + HTTPS 加固"]
    PlanC --> Nginx
    Nginx --> Verify
    Verify --> Extra["第 8 章（可选）：自动 SSH 发布 / R2 代理 / 统计"]
```

> **架构约定**：VPS 方案（B / C）均由宿主机 Nginx 承载 HTTPS 与反代，Docker 容器只负责运行应用与可选 PG 16，并默认仅监听 `127.0.0.1:3000`（支持通过 `.env` 中的 `PORT` 自定义端口），不额外启动容器化 Nginx。

---

## 2. 通用前置准备（所有方案）

### 2.1 生成独立安全密钥

在任意终端（本机或 VPS）生成两把**互相独立**的高强度随机密钥，妥善保存：

```bash
# 管理员后台登录密钥（填入 ADMIN_SECRET_KEY，建议 >= 24 字符）
openssl rand -base64 24

# JWT 会话签名密钥（填入 JWT_SECRET，必须与上面不同，建议 >= 32 字符）
openssl rand -base64 32
```

### 2.2 域名规划与配置文件替换总对照表

本手册以标准生产拓扑为例：**主站为一级子域名，Cloudflare R2 素材域为主站下的二级子域名**（与仓库内所有 `<your-domain>` / `assets.<your-domain>` 模板 100% 对齐）：

- **主站域名（`<your-domain>`）**：`cosmographia.example.com`
  - **为什么推荐根域名或一级子域名？** 如果域名接入 Cloudflare 免费版橙云代理，Cloudflare Universal SSL **仅覆盖根域名（`example.com`）与一级通配符（`*.example.com`）**；若把主站设为二级及以上多级子域名（如 `cosmographia.sub.example.com`），浏览器会直接报「连接不安全」。
- **R2 素材自定义域（`assets.<your-domain>`）**：`assets.cosmographia.example.com`
  - **二级子域名 SSL 无需担心**：即使主站本身已是一级子域名、`assets.cosmographia.example.com` 成为二级子域名，通过 Cloudflare **R2 → Settings → Public Access → Custom Domains** 直接绑定时，Cloudflare 会免费为其自动签发专属主机名 SSL 证书，**不受 Universal SSL 一级通配符限制**。

> **全篇填写总对照表**（以主站 `cosmographia.example.com` + R2 域 `assets.cosmographia.example.com` 为例，避免填错前缀或末尾斜杠 `/`）：

| 配置项 / 文件 | 应填入的值 | 注意事项 |
| --- | --- | --- |
| `NEXT_PUBLIC_SITE_URL`（构建期 + 运行期） | `https://cosmographia.example.com` | 主站地址，带 `https://`，**不要**末尾 `/` |
| `NEXT_PUBLIC_R2_BASE_URL`（构建期） | `https://assets.cosmographia.example.com` | R2 自定义域，带 `https://`，**不要**末尾 `/` |
| R2 存储桶 **CORS Policy**（`AllowedOrigins`） | `"https://cosmographia.example.com"` | 填**主站 Origin**（**不是** `assets.`），**不要**末尾 `/` |
| `cosmographia_security_headers.conf` / `vercel.json` 的 CSP `connect-src` | `https://assets.cosmographia.example.com` | 必须与 `NEXT_PUBLIC_R2_BASE_URL` **完全一致** |
| `cosmographia.conf` 的 `server_name` 与证书路径 | `cosmographia.example.com` | 纯主站域名，不带 `https://` 与 `assets.` |

> **零 R2 降级说明**：如果你首次上线暂不准备星球贴图，可以跳过第 2.3 节并让 `NEXT_PUBLIC_R2_BASE_URL` 留空——3D 场景会自动静默降级为程序化星球材质，不会出现黑球或报错；后续再随时按第 2.3 节补接并重打镜像即可。**但若打算使用高清贴图，强烈建议在首次构建镜像前先完成第 2.3 节，省去二次重打镜像。**

### 2.3 配置 Cloudflare R2 存储桶、自定义子域与 CORS（推荐前置）

#### Step 1：创建 R2 存储桶并绑定子域名

1. 登录 [Cloudflare Dashboard](https://dash.cloudflare.com/) → 左侧进入 **R2 Object Storage** → 点击 **Create bucket**，名称填 `cosmographia-assets`（位置选 Automatic 即可）。
2. 进入 `cosmographia-assets` → **Settings → Public Access → Custom Domains → Connect Domain**。
3. 输入主站下的子域名 `assets.cosmographia.example.com`（Cloudflare 会自动添加对应 DNS 记录并免费签发专属 SSL 证书，等待状态变为 **Active**）。

#### Step 2：配置存储桶 CORS Policy（允许主站跨域拉取 3D 贴图与模型）

进入 `cosmographia-assets` → **Settings → CORS Policy → Edit CORS policy**，参考仓库模板 [docs/r2-cors.json](r2-cors.json) 填入以下 JSON（**注意：`AllowedOrigins` 填的是主站域名，不含 `assets.`，末尾不加 `/`**：不需要本地调试可去掉 `http://localhost:3000`）：

```json
[
  {
    "AllowedOrigins": [
      "https://cosmographia.example.com",
      "http://localhost:3000"
    ],
    "AllowedMethods": ["GET", "HEAD"],
    "AllowedHeaders": ["Origin", "Range", "Accept"],
    "ExposeHeaders": ["Content-Length", "Content-Type", "ETag"],
    "MaxAgeSeconds": 86400
  }
]
```

#### Step 3：上传 2K / 4K WebP 贴图与模型

按 [docs/ASSETS_GUIDE.md](ASSETS_GUIDE.md) 准备好 2K WebP（地球特写 4K WebP）贴图与压缩后的 `.glb` 模型，上传至 `cosmographia-assets` 存储桶对应的目录路径（如 `textures/earth_day_2k.webp` 等）。上传后可直接用浏览器或 `curl -sI https://assets.cosmographia.example.com/textures/earth_day_2k.webp` 验证返回 `200 OK`。

#### Step 4：（可选）创建后台图片直传 S3 API 凭据

如果希望在管理员后台编辑器（**Commander Console**）中直接上传正文配图到 R2（未配置时后台会自动隐藏上传按钮且 `/api/upload` 安全返回 `501`）：

1. 在 **R2 Object Storage → Manage R2 API Tokens → Create API token**。
2. 权限选择 **Object Read & Write**，作用域限定仅允许 `cosmographia-assets` 这一个存储桶。
3. 记录下这 4 个机密值，后续写入 Vercel 环境变量或 VPS `.env`：
   - `R2_ENDPOINT`：`https://<cloudflare-account-id>.r2.cloudflarestorage.com`
   - `R2_ACCESS_KEY_ID`：生成的 Access Key ID
   - `R2_SECRET_ACCESS_KEY`：生成的 Secret Access Key
   - `R2_BUCKET_NAME`：`cosmographia-assets`

### 2.4 创建 Supabase 数据库（仅方案 A / C）

> 选用方案 B（VPS 自建 PostgreSQL 16）请跳过本节。

1. 登录 [Supabase](https://supabase.com/) 新建项目，区域优先选择 **US West（美西）**。
2. 进入项目 **Connect → Connection String**，分别获取两条连接串：
   - **Transaction Pooler（端口 `6543`）** → 作为 `DATABASE_URL`
   - **Session Pooler（端口 `5432`，IPv4 兼容，推荐用于 VPS / Docker）** 或 **Direct Connection（端口 `5432`，仅支持 IPv6）** → 作为 `DIRECT_URL`
3. **关键避坑（两条必看）**：
   - **TLS 校验**：Prisma 7 使用 `node-pg` v8，两条连接串末尾**必须同时保留** `uselibpqcompat=true&sslmode=require`，否则会报 `P1011 self-signed certificate in certificate chain`。
   - **VPS / Docker 无 IPv6 出口**：`db.<project-ref>.supabase.co:5432` 默认仅解析 IPv6，在常见 Docker 桥接网络中会导致 `P1001: Can't reach database server`。**VPS 部署（方案 C）请务必改用 Session Pooler（`*.pooler.supabase.com:5432`，用户名格式 `postgres.<project-ref>`）作为 `DIRECT_URL`**：

```env
# 运行期事务连接池（端口 6543）
DATABASE_URL="postgresql://postgres.<project-ref>:<password>@aws-0-us-west-1.pooler.supabase.com:6543/postgres?pgbouncer=true&uselibpqcompat=true&sslmode=require"

# 迁移专用连接（推荐 IPv4 兼容的 Session Pooler 5432 端口）
DIRECT_URL="postgresql://postgres.<project-ref>:<password>@aws-0-us-west-1.pooler.supabase.com:5432/postgres?uselibpqcompat=true&sslmode=require"
```

---

## 3. 方案 A：Vercel + Supabase（零运维快速上线）

### Step 1：放行 R2 子域名 CSP 并配置环境变量

1. **更新 `vercel.json` 的 CSP `connect-src`**：将仓库根目录 [vercel.json](../vercel.json) 中 `connect-src` 的 `https://assets.<your-domain>` 替换为你的实际 R2 自定义域（如 `https://assets.cosmographia.example.com`）并推送至 GitHub（否则浏览器拉取 R2 贴图/GLB 时会被 CSP 拦截）。
2. 登录 [Vercel](https://vercel.com/) → **Add New Project** → 导入 `cosmographia` 仓库。
3. 在 **Environment Variables** 中添加以下配置（请勿在 Vercel 设置 `PORT`）：

| 变量名 | 是否必填 | 填写示例 / 说明 |
| --- | --- | --- |
| `DATABASE_URL` | 必填 | Supabase `6543` 连接池串（含 `pgbouncer=true&uselibpqcompat=true&sslmode=require`） |
| `DIRECT_URL` | 必填 | Supabase `5432` 连接串（含 `uselibpqcompat=true&sslmode=require`） |
| `ADMIN_SECRET_KEY` | 必填 | 第 2.1 节生成的管理员密钥 |
| `JWT_SECRET` | 必填 | 第 2.1 节生成的 JWT 密钥 |
| `NEXT_PUBLIC_SITE_URL` | 必填 | `https://cosmographia.example.com`（不含末尾 `/`） |
| `NEXT_PUBLIC_R2_BASE_URL` | 接入 R2 时必填 | `https://assets.cosmographia.example.com`（不含末尾 `/`） |
| `R2_ENDPOINT` / `R2_ACCESS_KEY_ID` / `R2_SECRET_ACCESS_KEY` / `R2_BUCKET_NAME` | 可选 | 第 2.3 节 Step 4 获取，启用后台编辑器图片直传 |
| `JINA_API_KEY` / `NEXT_PUBLIC_CF_ANALYTICS_TOKEN` | 可选 | 提升外链抓取配额 / 接入 Cloudflare Web Analytics |

### Step 2：首次建表与绑定域名

在本地电脑配置好相同的 `DATABASE_URL` 和 `DIRECT_URL` 后执行一次生产迁移（以及可选示例种子数据）：

```bash
npx prisma migrate deploy
# 可选：写入示例内容（仅首次空库建议执行）
npm run db:seed
```

随后在 Vercel 点击 **Deploy**，并在项目 **Settings → Domains** 绑定 `cosmographia.example.com`。完成后直接跳转至 [第 7 章：上线验收 Checklist](#7-上线验收-checklist所有方案)。

---

## 4. VPS 基础环境搭建（方案 B / C 共用）

### 4.1 从零安装软件包与防火墙

以下以全新空白的 **Ubuntu 22.04 / 24.04** 或 **Debian 12** 为例（已安装对应软件的宿主机可跳过对应小步）：

#### (1) 基础系统工具

```bash
sudo apt-get update && sudo apt-get upgrade -y
sudo apt-get install -y git curl openssl ca-certificates gnupg lsb-release cron ufw
sudo systemctl enable --now cron
```

#### (2) Docker Engine 与 Docker Compose v2

```bash
curl -fsSL https://get.docker.com | sudo sh
sudo systemctl enable --now docker

# 允许当前非 root 用户直接运行 docker（重新登录 SSH 或执行 newgrp docker 后生效）
sudo usermod -aG docker "$USER"

# 校验版本
docker --version
docker compose version
```

#### (3) 宿主机 Nginx 与证书工具（Certbot）

```bash
sudo apt-get install -y nginx certbot python3-certbot-nginx
sudo systemctl enable --now nginx
sudo mkdir -p /var/www/certbot

# 校验 Nginx 版本与自动续签定时器
nginx -v
sudo systemctl list-timers | grep certbot || true
```

> - 若 `nginx -v` 低于 `1.25.1`（如 Ubuntu 22.04 默认 Nginx 1.18），启用配置前请看 [FAQ Q4](#92-常见问题-faq) 调整 `http2` 写法。
> - 若 80 端口无法对外开放、计划走 Cloudflare DNS-01 签发证书，顺手安装 `sudo apt-get install -y python3-certbot-dns-cloudflare`。
> - 习惯使用 `acme.sh` 可跳过安装 `certbot`，改用 `curl https://get.acme.sh | sh -s email=<your-email>`。

#### (4) 防火墙最小权限放行（UFW）

```bash
sudo ufw allow OpenSSH
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw --force enable
sudo ufw status
```

> **安全提示**：应用监听端口（默认 `3000`）和数据库端口（`5432`）仅监听本机回环或 Docker 内网，**严禁**对公网放行。如前端套 Cloudflare 橙云代理，请务必再看 [第 6.3 节](#63-高危安全必读防止登录限流被请求头伪造绕过) 收紧回源规则。

#### (5) （可选）低内存 VPS 扩容 Swap 与安装 `rclone`

- 若 VPS 内存 $\le 2\text{ GB}$ 且计划在 VPS 本地 `docker compose up --build`，建议先开启 2 GB Swap 防 OOM（直接拉取 GHCR 镜像可跳过）：

```bash
sudo fallocate -l 2G /swapfile
sudo chmod 600 /swapfile
sudo mkswap /swapfile
sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
```

- 方案 B 如需把备份同步至私有 Cloudflare R2，可额外安装 `rclone`：

```bash
sudo apt-get install -y rclone
```

### 4.2 拉取运维配置文件

```bash
sudo mkdir -p /opt/cosmographia
sudo chown -R "$USER:$USER" /opt/cosmographia
git clone https://github.com/Icicno/cosmographia.git /opt/cosmographia
cd /opt/cosmographia
cp .env.example .env
chmod 600 .env
```

> **为什么使用 GHCR 镜像还要拉仓库？** GHCR 镜像仅打包编译好的应用运行时，不含宿主机侧的 `docker-compose.*.yml`、`deploy/nginx/` 模板与 `scripts/` 定时脚本。使用 GHCR 方式启动（不加 `--build`）时，**实际运行的是拉取下来的容器镜像**，`src/` 源码不会在 VPS 上执行；`git clone` 只是拿齐并同步上述运维文件的最简方式。

### 4.3 环境变量分工与 GHCR 镜像构建说明

走 **GHCR 镜像部署** 时，请务必分清「构建期公开变量」与「运行期机密变量」的放置位置：Next.js（Turbopack）会在镜像 `next build` 阶段把所有 `NEXT_PUBLIC_*` **静态内联写死进前端构建产物**，因此仅把 `NEXT_PUBLIC_R2_BASE_URL` 填在 VPS `.env` 中，**不会**让已拉取的 GHCR 镜像开始加载 R2 贴图。

| 放置位置 | 需要填的变量（及示例值） | 说明 |
| --- | --- | --- |
| **GitHub Actions → Repository variables**<br>（构建镜像时写入；**切勿**设在 Environment variables） | `NEXT_PUBLIC_SITE_URL` = `https://cosmographia.example.com`<br>`NEXT_PUBLIC_R2_BASE_URL` = `https://assets.cosmographia.example.com`<br>`NEXT_PUBLIC_ASSETS_PROXY_URL`（可选，默认留空）<br>`NEXT_PUBLIC_CF_ANALYTICS_TOKEN`（可选，默认留空） | 均为公开配置；修改或新增后需重新触发一次 GHCR 构建并拉取新镜像才能生效。暂不接 R2 时将 `NEXT_PUBLIC_R2_BASE_URL` 留空即可自动降级。 |
| **VPS `/opt/cosmographia/.env`**<br>（启动容器时注入） | `COSMOGRAPHIA_IMAGE`（推荐写入，避免重建回退 `cosmographia:local`）<br>`DATABASE_URL` / `DIRECT_URL`（方案 C）或 `POSTGRES_*`（方案 B）<br>`ADMIN_SECRET_KEY`、`JWT_SECRET`<br>`NEXT_PUBLIC_SITE_URL` = `https://cosmographia.example.com`（同步填，供服务端 CSRF 校验与 `sitemap.xml` 运行时读取）<br>`NEXT_PUBLIC_R2_BASE_URL` = `https://assets.cosmographia.example.com`（若走 VPS 本地 `--build` 则必填）<br>`R2_ENDPOINT` / `R2_ACCESS_KEY_ID` / `R2_SECRET_ACCESS_KEY` / `R2_BUCKET_NAME`（可选，后台图片直传）<br>`PORT`（可选，自定义端口）、`JINA_API_KEY`（可选） | 所有密码、密钥、数据库连接串和 R2 S3 写入密钥**只放 VPS `.env`**，绝不写进 GitHub 构建参数或镜像。`docker compose` 会自动加载同目录 `.env` 并注入容器。 |
| **GitHub Actions → Repository variables + Repository secrets**<br>（仅开启自动 SSH 发布时才配） | `VPS_DEPLOY_ENABLED`、`VPS_DEPLOY_DIR`、`VPS_COMPOSE_FILE`、`VPS_APP_PORT` 及 `VPS_HOST` / `VPS_USER` / `VPS_SSH_KEY` / `VPS_PORT` | 手动在 VPS 拉镜像部署时，这一组完全不用配置；需要自动化发布时见 [第 8.1 节](#81-开启-github-actions-自动-ssh-发布)。 |

**如何在 GitHub 构建并获取含 R2 配置的 GHCR 镜像**：
1. 按上表在 GitHub 仓库 **Settings → Secrets and variables → Actions → Variables（Repository variables）** 填好 `NEXT_PUBLIC_SITE_URL` 与 `NEXT_PUBLIC_R2_BASE_URL`。
2. 推送到 `main` 会自动触发 `.github/workflows/deploy.yml`；修改完 Variables 后也可在 **Actions → Build and Publish Cosmographia Image → Run workflow** 手动重打最新镜像。
3. 构建完成后，在本次运行记录的 **Summary** 页复制不可变镜像地址 `ghcr.io/<owner>/cosmographia:<commit-sha>`。
4. **拉取权限**：首次推送的 GHCR 包默认可能是私有的。你可以在仓库右侧 **Packages → cosmographia → Package settings** 将其设为 **Public**（之后 VPS 可免登录直接拉取），或在 VPS 上用具备 `read:packages` 权限的 PAT 执行一次 `docker login ghcr.io`。

---

## 5. VPS 容器部署与定时任务（方案 B / C 二选一）

> 下面两个方案均支持通过 `.env` 中的 `PORT` 自定义启动端口（默认 `3000`），容器启动时都会自动执行 `prisma migrate deploy`。请根据你的数据库选择 **5.1** 或 **5.2**。

### 5.1 方案 B：自有 VPS + 本地 PostgreSQL 16

#### Step 1：编辑 `/opt/cosmographia/.env`

取消 `POSTGRES_*` 的注释并填入必填项（`docker-compose.pg.yml` 会自动组装容器内数据库连接串）：

```env
# 本地 PostgreSQL 16 凭据
POSTGRES_DB="cosmographia_db"
POSTGRES_USER="cosmographia"
POSTGRES_PASSWORD="替换为高强度数据库密码"

# 管理员与 JWT 密钥（两把必须不同）
ADMIN_SECRET_KEY="替换为第2.1节生成的管理员密钥"
JWT_SECRET="替换为第2.1节生成的JWT密钥"

# 站点正式访问地址与 R2 自定义子域（不含末尾斜杠）
NEXT_PUBLIC_SITE_URL="https://cosmographia.example.com"
NEXT_PUBLIC_R2_BASE_URL="https://assets.cosmographia.example.com"

# 可选：启用后台编辑器图片直传 R2（第 2.3 节 Step 4）
# R2_ENDPOINT="https://<account-id>.r2.cloudflarestorage.com"
# R2_ACCESS_KEY_ID="替换为R2 Access Key"
# R2_SECRET_ACCESS_KEY="替换为R2 Secret Key"
# R2_BUCKET_NAME="cosmographia-assets"

# 自定义启动端口（默认 3000；如宿主机 3000 已被占用，取消注释并修改如 3100）
# PORT=3000

# 推荐写入 GHCR 不可变镜像地址，避免后续重建忘记传参回退为 cosmographia:local
COSMOGRAPHIA_IMAGE="ghcr.io/<owner>/cosmographia:<commit-sha>"
```

#### Step 2：启动容器并验证本地健康

方式一（推荐，省 VPS 内存）：拉取 GitHub Actions 构建好的不可变 SHA 镜像启动（加 `--pull always --no-build` 防止拉取失败时偷偷触发 VPS 本地构建）：

```bash
cd /opt/cosmographia
# 如已在 .env 写入 COSMOGRAPHIA_IMAGE，直接执行：
docker compose -f docker-compose.pg.yml up -d --pull always --no-build

# 或在命令行临时覆盖指定镜像版本：
# COSMOGRAPHIA_IMAGE="ghcr.io/<owner>/cosmographia:<commit-sha>" \
#   docker compose -f docker-compose.pg.yml up -d --pull always --no-build
```

方式二：在 VPS 本地直接构建启动（自动读取 `.env` 中的 `NEXT_PUBLIC_*`）：

```bash
cd /opt/cosmographia
docker compose -f docker-compose.pg.yml up -d --build
```

验证容器运行与健康检查（如自定义了 `PORT`，将下方 `3000` 替换为实际端口）：

```bash
docker compose -f docker-compose.pg.yml ps
curl -fsS http://127.0.0.1:3000/api/health
# 期望返回：{"status":"ok","database":"connected",...}
```

#### Step 3：配置每日自动备份

先手动试跑一次确认 `/var/backups/cosmographia/` 下生成 `.sql.gz` 备份文件：

```bash
sudo /opt/cosmographia/scripts/backup-pg.sh
```

随后运行 `sudo crontab -e` 添加定时任务（每日 UTC 03:30 自动备份，本地默认保留 14 天）：

```cron
30 3 * * * /opt/cosmographia/scripts/backup-pg.sh >> /var/log/cosmographia-backup.log 2>&1
```

> 如需同步至私有 R2 存储桶，配置好 `rclone` 后在命令前加上 `RCLONE_REMOTE="r2:cosmographia-backups/postgres"` 即可。

---

### 5.2 方案 C：自有 VPS + Supabase 美西区

#### Step 1：编辑 `/opt/cosmographia/.env`

无需配置 `POSTGRES_*`，直接填入第 2.4 节获取的 Supabase 两条连接串：

```env
DATABASE_URL="postgresql://postgres.<project-ref>:<password>@aws-0-us-west-1.pooler.supabase.com:6543/postgres?pgbouncer=true&uselibpqcompat=true&sslmode=require"
DIRECT_URL="postgresql://postgres.<project-ref>:<password>@aws-0-us-west-1.pooler.supabase.com:5432/postgres?uselibpqcompat=true&sslmode=require"

ADMIN_SECRET_KEY="替换为第2.1节生成的管理员密钥"
JWT_SECRET="替换为第2.1节生成的JWT密钥"

# 站点正式访问地址与 R2 自定义子域（不含末尾斜杠）
NEXT_PUBLIC_SITE_URL="https://cosmographia.example.com"
NEXT_PUBLIC_R2_BASE_URL="https://assets.cosmographia.example.com"

# 可选：启用后台编辑器图片直传 R2（第 2.3 节 Step 4）
# R2_ENDPOINT="https://<account-id>.r2.cloudflarestorage.com"
# R2_ACCESS_KEY_ID="替换为R2 Access Key"
# R2_SECRET_ACCESS_KEY="替换为R2 Secret Key"
# R2_BUCKET_NAME="cosmographia-assets"

# 自定义启动端口（默认 3000）
# PORT=3000

# 推荐写入 GHCR 不可变镜像地址，避免后续重建忘记传参回退为 cosmographia:local
COSMOGRAPHIA_IMAGE="ghcr.io/<owner>/cosmographia:<commit-sha>"
```

#### Step 2：启动应用容器并验证本地健康

```bash
cd /opt/cosmographia
# 方式一（推荐）：拉取 GHCR 不可变 SHA 镜像（--no-build 防止拉取失败误触发本地构建）
docker compose -f docker-compose.supabase.yml up -d --pull always --no-build

# 方式二：VPS 本地构建
# docker compose -f docker-compose.supabase.yml up -d --build

docker compose -f docker-compose.supabase.yml ps
curl -fsS http://127.0.0.1:3000/api/health
```

#### Step 3：配置 Supabase 防休眠保活任务

`scripts/supabase-keepalive.sh` 会自动读取 `/opt/cosmographia/.env` 中的 `PORT`（若未设置则回退 `3000`；也支持通过命令行 `PORT=<端口>` 或直接传入 URL 参数覆盖）。先试跑一次探测：

```bash
/opt/cosmographia/scripts/supabase-keepalive.sh
# 期望输出：[supabase-keepalive] ... OK (200): {"status":"ok","database":"connected",...}
```

随后运行 `crontab -e` 添加每 3 天定时保活任务：

```cron
0 4 */3 * * /opt/cosmographia/scripts/supabase-keepalive.sh >> /var/log/cosmographia-keepalive.log 2>&1
```

---

## 6. 宿主机 Nginx、HTTPS 与安全加固（方案 B / C 必做）

### 6.1 部署反代配置、R2 安全头放行与自定义端口

> **模板原则**：仓库里的 [deploy/nginx/security_headers.conf](../deploy/nginx/security_headers.conf) 与 [deploy/nginx/cosmographia.conf](../deploy/nginx/cosmographia.conf) 保留 `<your-domain>` 通用占位符，**不要修改仓库原文件**，而是复制到宿主机 `/etc/nginx/` 后再替换域名（避免个人域名入库和 `git pull` 冲突）。

1. 复制安全响应头片段与站点模板并替换为你的主站域名（以 `cosmographia.example.com` 为例）：

```bash
DOMAIN="cosmographia.example.com"

sudo cp /opt/cosmographia/deploy/nginx/security_headers.conf \
  /etc/nginx/snippets/cosmographia_security_headers.conf

sudo cp /opt/cosmographia/deploy/nginx/cosmographia.conf \
  /etc/nginx/sites-available/cosmographia.conf

sudo sed -i "s/<your-domain>/${DOMAIN}/g" \
  /etc/nginx/snippets/cosmographia_security_headers.conf \
  /etc/nginx/sites-available/cosmographia.conf
```

2. **核对两份文件的替换结果（接入 R2 必查！）**：
   - `/etc/nginx/snippets/cosmographia_security_headers.conf` 末尾一行 `Content-Security-Policy` 的 `connect-src` 应已自动变为：
     ```nginx
     ... connect-src 'self' https://assets.cosmographia.example.com https://cloudflareinsights.com https://static.cloudflareinsights.com blob:; ...
     ```
     > **关键核对**：这里的 R2 域名必须与 `NEXT_PUBLIC_R2_BASE_URL` **100% 一致**。如果你的 R2 自定义域并非 `assets.<your-domain>`（例如叫 `cdn.cosmographia.example.com`），请手动把该行里的 `https://assets.cosmographia.example.com` 改成实际 R2 域名！
   - `/etc/nginx/sites-available/cosmographia.conf` 中的 `server_name` 和证书路径应已自动变为：
     ```nginx
     server_name cosmographia.example.com;
     ssl_certificate     /etc/letsencrypt/live/cosmographia.example.com/fullchain.pem;
     ssl_certificate_key /etc/letsencrypt/live/cosmographia.example.com/privkey.pem;
     ```
   运行下面两条命令 3 秒核对：
   ```bash
   tail -n 1 /etc/nginx/snippets/cosmographia_security_headers.conf
   grep -nE "server_name|ssl_certificate " /etc/nginx/sites-available/cosmographia.conf
   ```

3. **如你在 `.env` 中自定义了 `PORT`（例如 `3100`）**：只需修改 `/etc/nginx/sites-available/cosmographia.conf` 顶部的 `upstream cosmographia_upstream` 单行即可（全站反代共享该 upstream）：

```nginx
upstream cosmographia_upstream {
    server 127.0.0.1:3100;
    keepalive 16;
}
```

### 6.2 签发 TLS 证书并启用站点

> **注意**：必须先确保证书文件已就位，再启用 `cosmographia.conf`，否则 `nginx -t` 会因找不到证书文件报错。

按你的宿主机现状任选一种方式签发证书：

- **情况 1：全新 VPS，80 端口公网可达（推荐）**（先确认域名 A 记录已解析到本机 IP）：

  ```bash
  sudo systemctl stop nginx
  sudo certbot certonly --standalone -d "${DOMAIN}" \
    --agree-tos --email "<your-email>" --no-eff-email \
    --deploy-hook "nginx -t && nginx -s reload"
  sudo systemctl start nginx
  ```

- **情况 2：宿主机 Nginx 已在托管其他站点，80 端口可达但不能停服**：
  - **推荐（`--nginx` 零停机插件）**：因为 `cosmographia.conf` 尚未启用、`/var/www/certbot` 此时不会被 `${DOMAIN}` 命中，使用 `certonly --nginx` 自动临时注入验证并在完成后还原，不改动其他站点：

    ```bash
    sudo apt-get install -y python3-certbot-nginx
    sudo certbot certonly --nginx -d "${DOMAIN}" \
      --deploy-hook "nginx -t && nginx -s reload"
    ```

  - **备选（不装插件，纯 `--webroot`）**：先挂载一个仅监听 80 端口的临时 ACME 块接管 `/.well-known/acme-challenge/`，签发完成后立即删除再切回正式 `cosmographia.conf`：

    ```bash
    sudo mkdir -p /var/www/certbot
    sudo tee /etc/nginx/sites-available/cosmographia-acme.conf >/dev/null <<EOF
    server {
        listen 80;
        listen [::]:80;
        server_name ${DOMAIN};
        location ^~ /.well-known/acme-challenge/ {
            root /var/www/certbot;
            default_type "text/plain";
            allow all;
        }
    }
    EOF
    sudo ln -sf /etc/nginx/sites-available/cosmographia-acme.conf /etc/nginx/sites-enabled/cosmographia-acme.conf
    sudo nginx -t && sudo nginx -s reload

    sudo certbot certonly --webroot -w /var/www/certbot -d "${DOMAIN}" \
      --deploy-hook "nginx -t && nginx -s reload"

    sudo rm -f /etc/nginx/sites-enabled/cosmographia-acme.conf /etc/nginx/sites-available/cosmographia-acme.conf
    ```

  > 若域名已接入 Cloudflare 橙云并开启了「Always Use HTTPS」，使用 HTTP-01（情况 1 / 2）签发期间建议先临时切为灰云（DNS Only），签发并启用 `cosmographia.conf` 后再切回橙云。

- **情况 3：80 端口未开放 / 需与同机其他 Cloudflare 账号隔离（推荐 Cloudflare DNS-01）**：
  1. 在域名所属 Cloudflare 账号的 **My Profile → API Tokens → Create Token** 选择模板 **Edit zone DNS**，将 `Zone Resources` 限定为**仅当前这一个域名**。
  2. 在 VPS 上创建独立凭据文件并签发（与其他站点续签完全隔离）：

  ```bash
  sudo apt-get install -y python3-certbot-dns-cloudflare
  sudo mkdir -p /etc/letsencrypt/secrets
  sudo tee /etc/letsencrypt/secrets/cloudflare-cosmographia.ini >/dev/null <<'EOF'
  dns_cloudflare_api_token = 替换为最小权限API_Token
  EOF
  sudo chmod 600 /etc/letsencrypt/secrets/cloudflare-cosmographia.ini

  sudo certbot certonly \
    --dns-cloudflare \
    --dns-cloudflare-credentials /etc/letsencrypt/secrets/cloudflare-cosmographia.ini \
    -d "${DOMAIN}" \
    --deploy-hook "nginx -t && nginx -s reload"

  # 演练自动续签
  sudo certbot renew --dry-run --cert-name "${DOMAIN}"
  ```

- **情况 4：使用 `acme.sh`**：编辑 `/etc/nginx/sites-available/cosmographia.conf`，注释掉 Option A（Let's Encrypt 路径），取消注释并填写 Option B 的证书路径，且续签命令需附带 `--reloadcmd "nginx -t && nginx -s reload"`。

证书就绪后启用站点并校验重载（先确认 `/etc/nginx/nginx.conf` 加载的是 `sites-enabled/*` 还是仅 `conf.d/*.conf`）：

```bash
grep -nE "conf\.d|sites-enabled" /etc/nginx/nginx.conf

# 若包含 include /etc/nginx/sites-enabled/*;（Ubuntu / Debian 默认）：
sudo ln -sf /etc/nginx/sites-available/cosmographia.conf \
  /etc/nginx/sites-enabled/cosmographia.conf

# （若仅包含 include /etc/nginx/conf.d/*.conf;，则改为软链到 /etc/nginx/conf.d/cosmographia.conf）

sudo nginx -t && sudo nginx -s reload
```

### 6.3 高危安全必读：防止登录限流被请求头伪造绕过

应用后端 [src/lib/auth.ts](../src/lib/auth.ts) 中的 `getClientIp()` 按优先级读取 `cf-connecting-ip` → `x-forwarded-for` 首个 IP → `x-real-ip`，作为管理员登录接口指数退避防爆破限流的依据。

若 Nginx 沿用网上常见的 `proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;` 且未清空 `CF-Connecting-IP`，直连 VPS 时攻击者只需每次请求伪造这两个请求头即可无限轮换 IP，**彻底绕过登录限流**。请按你的网络拓扑严格执行以下对应配置：

| 网络拓扑 | 必做 Nginx 与防火墙配置 |
| --- | --- |
| **模式 1：VPS Nginx 直面公网**<br>（未开启 Cloudflare 橙云，**模板默认状态**） | 保持 `deploy/nginx/cosmographia.conf` 已内置的三条覆写指令，**严禁**改为 `$proxy_add_x_forwarded_for` 或删除 `CF-Connecting-IP ""`：<br>`proxy_set_header X-Forwarded-For $remote_addr;`<br>`proxy_set_header X-Real-IP $remote_addr;`<br>`proxy_set_header CF-Connecting-IP "";` |
| **模式 2：前端走 Cloudflare 代理**<br>（域名开启橙云 CDN） | 必须**同时**完成两项配置（缺一不可）：<br>1. 生成 `/etc/nginx/conf.d/cloudflare-realip.conf`（见下方一键命令）：Nginx 会先仅对可信 Cloudflare 回源 IP 将 `$remote_addr` 还原为真实访客 IP，随后 `cosmographia.conf` 中的三条覆写指令把还原后的真实 IP 写入 `X-Forwarded-For` 并清空原始 `CF-Connecting-IP`（**原模板那三行无需改动，是最安全写法**）。<br>2. 在 UFW / 云安全组中**删除对全网开放的回源端口**，改为**仅放行 Cloudflare 回源 IP 段**（或同时开启 Cloudflare Authenticated Origin Pulls），防止攻击者扫描源站真实 IP 绕过 CDN 伪造 `CF-Connecting-IP`。 |

模式 2 一键生成 `/etc/nginx/conf.d/cloudflare-realip.conf`（建议每半年执行一次刷新并 `sudo nginx -s reload`）：

```bash
{
  echo "# Auto-generated Cloudflare real IP configuration"
  curl -fsS https://www.cloudflare.com/ips-v4 | sed 's/^/set_real_ip_from /; s/$/;/'
  curl -fsS https://www.cloudflare.com/ips-v6 | sed 's/^/set_real_ip_from /; s/$/;/'
  echo "real_ip_header CF-Connecting-IP;"
} | sudo tee /etc/nginx/conf.d/cloudflare-realip.conf >/dev/null
```

---

## 7. 上线验收 Checklist（所有方案）

### 7.1 命令行 6 项冒烟检查

将 `DOMAIN` 替换为你的正式主站域名逐条执行：

```bash
DOMAIN="cosmographia.example.com"

# 1. 健康检查（期望 200 + status=ok 且 database=connected）
curl -fsS "https://${DOMAIN}/api/health" && echo ""

# 2. 校验 6 项安全响应头全部输出（接入 R2 时确认 connect-src 含 https://assets.${DOMAIN}）
curl -sI "https://${DOMAIN}/" | grep -iE "strict-transport|x-frame|x-content-type|referrer-policy|permissions-policy|content-security-policy"

# 3. 校验 SEO 爬虫规则与站点地图
curl -fsS "https://${DOMAIN}/robots.txt"
curl -fsS "https://${DOMAIN}/sitemap.xml" | head -n 20

# 4. 校验移动端自动分流（期望 307 + location: /archive + vary: User-Agent）
curl -sI -A "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)" "https://${DOMAIN}/" | grep -iE "HTTP/|location:|vary:"

# 5. 校验未登录访问管理员全量索引被拦截（期望返回 401）
curl -s -o /dev/null -w "%{http_code}\n" "https://${DOMAIN}/api/admin/index"

# 6. （接入 R2 时）校验 R2 自定义子域 HTTPS 与 CORS 响应头（替换为实际已上传的文件路径）
curl -sI -H "Origin: https://${DOMAIN}" "https://assets.${DOMAIN}/textures/earth_day_2k.webp" | grep -iE "HTTP/|access-control-allow-origin|content-type"
```

### 7.2 桌面浏览器 5 项目测检查

1. 打开 `https://cosmographia.example.com/`，地球开屏呈现 4K/2K 真实贴图（未配置 R2 时呈现程序化地球材质），按 `Enter` 平滑升空进入太阳系，F12 控制台 **0 报错**。
2. 打开浏览器开发者工具 **Network** 面板（接入 R2 时），确认星球贴图请求指向 `https://assets.cosmographia.example.com/...` 且返回 `200`，**无 CSP 拦截或 CORS 报错**。
3. 顶部切换「太阳系 3D / 银河系 3D / 深空天球」三尺度，确认均无黑屏与 WebGL 报错。
4. 连按 `v v` 顶部出现深空毛玻璃模式微提示并自动淡出；访问 `https://cosmographia.example.com/?body=mars` 直接跳过开屏打开火星抽屉。
5. 连按 `c c` 呼出鉴权弹窗，输入 `ADMIN_SECRET_KEY` 成功进入 **Commander Console** 并可正常新建/编辑内容（若配置了 R2 直传 4 项凭据，验证编辑器中可直接上传图片）。

---

## 8. 进阶增强配置（按需选配）

### 8.1 开启 GitHub Actions 自动 SSH 发布

仓库自带 [.github/workflows/deploy.yml](../.github/workflows/deploy.yml)，推送 `main` 时默认仅构建并推送 GHCR 不可变镜像。若希望推送后自动滚更到 VPS，在 GitHub 仓库 **Settings → Secrets and variables → Actions** 中配置以下 **Repository variables** 与 **Repository secrets**（切勿设为 Environment 级别）即可自动激活 `deploy-vps` Job：

| 类型 | 名称 | 说明 |
| --- | --- | --- |
| Variable | `VPS_DEPLOY_ENABLED` | 填 `true` 开启自动发布 |
| Variable | `VPS_DEPLOY_DIR` | VPS 项目目录，默认 `/opt/cosmographia` |
| Variable | `VPS_COMPOSE_FILE` | `docker-compose.pg.yml`（方案 B）或 `docker-compose.supabase.yml`（方案 C） |
| Variable | `VPS_APP_PORT` | 可选；留空时自动读取 VPS `.env` 中的 `PORT`（缺省 `3000`） |
| Variable | `NEXT_PUBLIC_*` | `NEXT_PUBLIC_SITE_URL`、`NEXT_PUBLIC_R2_BASE_URL` 及可选的 `NEXT_PUBLIC_ASSETS_PROXY_URL`、`NEXT_PUBLIC_CF_ANALYTICS_TOKEN` |
| Secret | `VPS_HOST` | VPS 公网 IP 或域名 |
| Secret | `VPS_USER` | 具备 `docker` 权限的 SSH 用户名 |
| Secret | `VPS_SSH_KEY` | 对应的 SSH 私钥 |
| Secret | `VPS_PORT` | 可选；SSH 端口，默认 `22` |

### 8.2 启用 R2 贴图 VPS 回源加速代理（`/r2-proxy/`）

如果部分访客直连 `https://assets.cosmographia.example.com` 较慢，可以按需开启经 VPS Nginx 反代的透明回退通道（**注意：开启后 3D 贴图流量将消耗 VPS 出站带宽**）：

1. 取消注释 `/etc/nginx/sites-available/cosmographia.conf` 中的 `location /r2-proxy/` 代码块（保留 `proxy_ssl_server_name on;` 与 `proxy_set_header Host assets.cosmographia.example.com;`），执行 `sudo nginx -t && sudo nginx -s reload`。
2. 在 GitHub **Repository variables**（或 VPS `.env` 本地构建时）新增 `NEXT_PUBLIC_ASSETS_PROXY_URL="https://cosmographia.example.com/r2-proxy"`，重新构建镜像并更新容器。

### 8.3 接入 Cloudflare Web Analytics 统计

Cloudflare Web Analytics 免费、零 Cookie，且**不要求域名托管在 Cloudflare** 也能使用（Nginx 与 `vercel.json` 的 CSP 已预先放行 `cloudflareinsights.com`）：

1. 登录 [Cloudflare Dashboard](https://dash.cloudflare.com/) → 左侧进入 **Analytics & Logs → Web Analytics** → 点击 **Add a site** 并填入主站域名。
2. 若域名已接入 Cloudflare 橙云，建议关闭“自动注入”，改用手动 JS 片段以免与本项目代码重复加载。
3. 从页面给出的 `<script ... data-cf-beacon='{"token": "xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"}'>` 中，**仅复制 `"token"` 后的 32 位字符**（不要带引号，也不要复制整段 `<script>`）。
4. 将该 Token 填入 `NEXT_PUBLIC_CF_ANALYTICS_TOKEN`：
   - **GHCR 镜像部署**：填在 GitHub 仓库 **Settings → Secrets and variables → Actions → Repository variables**，随后手动触发一次构建并在 VPS 拉取新镜像。
   - **VPS 本地 `--build`**：填在 `/opt/cosmographia/.env` 后执行 `docker compose -f <compose文件> up -d --build`。
   - **Vercel 方案 A**：填在 Vercel **Environment Variables** 后重新部署。

---

## 9. 日常更新、一键回滚与排障 FAQ

### 9.1 日常升级与一键回滚（VPS 方案）

所有生产镜像均按 commit SHA 不可变打标，升级到新版本或回滚到任意历史版本均为同一条命令（更新 `.env` 中的 `COSMOGRAPHIA_IMAGE` 或直接在命令行覆盖，并附带 `--pull always --no-build` 防止拉取失败回退本地构建）：

```bash
cd /opt/cosmographia
COSMOGRAPHIA_IMAGE="ghcr.io/<owner>/cosmographia:<target-commit-sha>" \
  docker compose -f docker-compose.pg.yml up -d --pull always --no-build
```

### 9.2 常见问题 FAQ

- **Q1：容器一直 `Restarting (1)`，日志报 `P1001: Can't reach database server at db.<ref>.supabase.co:5432`？**
  - `db.<ref>.supabase.co:5432` 默认仅支持 IPv6，在无 IPv6 出口的 VPS / Docker 网络下会连接失败。请将 `.env` 的 `DIRECT_URL` 改为 Supabase 的 **Session Pooler（IPv4 兼容，5432 端口，如 `aws-0-us-west-1.pooler.supabase.com:5432`）** 后重建容器。
- **Q2：连接 Supabase 报 `P1011: self-signed certificate in certificate chain`？**
  - 检查 `DATABASE_URL` 和 `DIRECT_URL` 末尾是否都带有 `uselibpqcompat=true&sslmode=require`，缺一不可。
- **Q3：重建容器时报错 `No such image: cosmographia:local` 或拉取失败突然触发 VPS 本地 build？**
  - 未设置 `COSMOGRAPHIA_IMAGE` 时 Compose 会回退默认值 `cosmographia:local`，且未加 `--no-build` 时拉取失败会回退本地 `Dockerfile` 构建。请将 `COSMOGRAPHIA_IMAGE="ghcr.io/<owner>/cosmographia:<sha>"` 写入 `.env`，并始终携带 `--pull always --no-build` 启动。
- **Q4：`nginx -t` 报错 `unknown directive "http2"`？**
  - 宿主机 Nginx 版本低于 `1.25.1`。将 `cosmographia.conf` 中独立的 `http2 on;` 删除，改为 `listen 443 ssl http2;` 与 `listen [::]:443 ssl http2;` 即可。
- **Q5：3D 星球仍显示程序化材质，或控制台报 CSP / CORS 拦截 R2 贴图？**
  - 依次排查 3 处：① `NEXT_PUBLIC_R2_BASE_URL` 是否填在 GitHub **Repository variables** 并**重新构建拉取了新镜像**（仅改 VPS `.env` 对 GHCR 镜像无效）；② `/etc/nginx/snippets/cosmographia_security_headers.conf`（或 `vercel.json`）的 CSP `connect-src` 是否精准包含你的 R2 自定义域（如 `https://assets.cosmographia.example.com`）；③ R2 存储桶 CORS Policy 的 `AllowedOrigins` 是否填的**主站 Origin**（`https://cosmographia.example.com`，不含 `assets.`，无末尾 `/`）。
- **Q6：开启 Cloudflare 橙云后浏览器报「您与此网站之间建立的连接不安全」或提示证书来自其他站点？**
  - 先用 `dig +short <域名>` 与 `openssl s_client -connect <域名>:443 -servername <域名> </dev/null 2>/dev/null | openssl x509 -noout -issuer -subject` 定位：① 若使用了二级以上多级子域名（如 `a.b.example.com`），免费 Universal SSL 仅覆盖一级子域名，请改用一级子域名；② 若 Nginx 未匹配到站点，检查 `sudo nginx -T | grep cosmographia.conf` 确认 `sites-enabled/` 已被 `nginx.conf` 加载，且宿主机 443 端口未被其他程序占用。
- **Q7：后台编辑器不显示图片上传按钮，或 `/api/upload` 返回 `501`？**
  - 正常降级行为，表示尚未配置 `R2_ENDPOINT` / `R2_ACCESS_KEY_ID` / `R2_SECRET_ACCESS_KEY`。补齐并重启容器即自动开启。
- **Q8：修改 `.env` 中的 `PORT` 后仍无法访问？**
  - 请确认两处同步更新：① 执行 `docker compose -f <compose文件> up -d --force-recreate --no-build web` 让新端口映射生效；② 更新 `/etc/nginx/sites-available/cosmographia.conf` 顶部的 `upstream cosmographia_upstream` 并执行 `sudo nginx -t && sudo nginx -s reload`。
- **Q9：忘记了管理员后台密码怎么办？**
  - 修改 `.env` 中的 `ADMIN_SECRET_KEY`（可选同步轮换 `JWT_SECRET` 使旧会话失效），执行 `docker compose -f <compose文件> up -d --force-recreate --no-build web` 重启容器即生效。
