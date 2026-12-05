# Cosmographia · 宇宙纪实录 — 生产部署手册

本手册面向初次上线 Cosmographia 的开发者，覆盖从空白服务器安装依赖到安全上线验收的全流程。你可以根据自己的服务器条件，按下方路径选择对应章节顺序执行即可。

## 目录

- [1. 架构选型与阅读路径](#1-架构选型与阅读路径)
- [2. 通用前置准备（所有方案）](#2-通用前置准备所有方案)
  - [2.1 生成独立安全密钥](#21-生成独立安全密钥)
  - [2.2 准备域名与贴图策略](#22-准备域名与贴图策略)
  - [2.3 创建 Supabase 数据库（仅方案 A / C）](#23-创建-supabase-数据库仅方案-a--c)
- [3. 方案 A：Vercel + Supabase（零运维快速上线）](#3-方案-avercel--supabase零运维快速上线)
- [4. VPS 基础环境搭建（方案 B / C 共用）](#4-vps-基础环境搭建方案-b--c-共用)
  - [4.1 从零安装软件包与防火墙](#41-从零安装软件包与防火墙)
  - [4.2 拉取项目代码](#42-拉取项目代码)
- [5. VPS 容器部署与定时任务（方案 B / C 二选一）](#5-vps-容器部署与定时任务方案-b--c-二选一)
  - [5.1 方案 B：自有 VPS + 本地 PostgreSQL 16](#51-方案-b自有-vps--本地-postgresql-16)
  - [5.2 方案 C：自有 VPS + Supabase 美西区](#52-方案-c自有-vps--supabase-美西区)
- [6. 宿主机 Nginx、HTTPS 与安全加固（方案 B / C 必做）](#6-宿主机-nginxhttps-与安全加固方案-b--c-必做)
  - [6.1 部署反代配置与自定义端口](#61-部署反代配置与自定义端口)
  - [6.2 签发 TLS 证书并启用站点](#62-签发-tls-证书并启用站点)
  - [6.3 高危安全必读：防止登录限流被请求头伪造绕过](#63-高危安全必读防止登录限流被请求头伪造绕过)
- [7. 上线验收 Checklist（所有方案）](#7-上线验收-checklist所有方案)
- [8. 进阶增强配置（按需选配）](#8-进阶增强配置按需选配)
  - [8.1 开启 GitHub Actions 自动 SSH 发布](#81-开启-github-actions-自动-ssh-发布)
  - [8.2 接入 Cloudflare R2 高清贴图与后台图片直传](#82-接入-cloudflare-r2-高清贴图与后台图片直传)
  - [8.3 接入 Cloudflare Web Analytics 统计](#83-接入-cloudflare-web-analytics-统计)
- [9. 日常更新、一键回滚与排障 FAQ](#9-日常更新一键回滚与排障-faq)

---

## 1. 架构选型与阅读路径

### 30 秒选型对比

| 方案 | 架构组合 | 适合人群 | 运维难度 | 核心配置文件 |
| --- | --- | --- | --- | --- |
| **方案 A（最省事）** | **Vercel + Supabase（美西）** | 不想维护服务器、5 分钟上线 | ★☆☆☆☆ | `vercel.json` |
| **方案 B（推荐 VPS）** | **自有 VPS + 本地 PG 16 + 宿主机 Nginx** | 已有 VPS、数据完全自主、无休眠 | ★★★☆☆ | `docker-compose.pg.yml`、`scripts/backup-pg.sh` |
| **方案 C（轻量 VPS）** | **自有 VPS + Supabase（美西）+ 宿主机 Nginx** | 已有 VPS、不想自己维护数据库 | ★★☆☆☆ | `docker-compose.supabase.yml`、`scripts/supabase-keepalive.sh` |

### 阅读路径导览

```mermaid
flowchart TD
    Start["第 2 章：通用前置准备"] --> HasVPS{"使用自有 VPS 部署？"}
    HasVPS -- 否 --> PlanA["第 3 章：方案 A（Vercel）"]
    PlanA --> Verify["第 7 章：上线验收 Checklist"]

    HasVPS -- 是 --> VPSInit["第 4 章：VPS 基础环境搭建"]
    VPSInit --> DBChoice{"数据库放哪里？"}
    DBChoice -- 本地 PG 16 --> PlanB["第 5.1 节：方案 B 容器 + 自动备份"]
    DBChoice -- 云端 Supabase --> PlanC["第 5.2 节：方案 C 容器 + 保活探测"]
    PlanB --> Nginx["第 6 章：宿主机 Nginx + HTTPS + 防绕过加固"]
    PlanC --> Nginx
    Nginx --> Verify
    Verify --> Extra["第 8 章（可选）：CI 自动发布 / R2 / 统计"]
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

### 2.2 准备域名与贴图策略

- **主站域名**：例如 `cosmographia.example.com`（下文统一写作 `<your-domain>`），将 DNS A / CNAME 记录解析至 Vercel 或你的 VPS 公网 IP。
- **3D 星球贴图（可选）**：首次上线**不需要**配置 Cloudflare R2。`NEXT_PUBLIC_R2_BASE_URL` 留空时，3D 场景会自动静默降级为程序化星球材质，不会出现黑球或报错；后续按需再看 [第 8.2 节](#82-接入-cloudflare-r2-高清贴图与后台图片直传) 与 [ASSETS_GUIDE.md](ASSETS_GUIDE.md)。

### 2.3 创建 Supabase 数据库（仅方案 A / C）

> 选用方案 B（VPS 自建 PostgreSQL 16）请跳过本节。

1. 登录 [Supabase](https://supabase.com/) 新建项目，区域优先选择 **US West（美西）**。
2. 进入项目 **Connect → Connection String**，分别获取两条连接串：
   - **Transaction Pooler（端口 `6543`）** → 作为 `DATABASE_URL`
   - **Session / Direct（端口 `5432`）** → 作为 `DIRECT_URL`
3. **关键避坑**：Prisma 7 使用 `node-pg` v8，两条连接串末尾**必须同时保留** `uselibpqcompat=true&sslmode=require`，否则连接时会报 `P1011 self-signed certificate in certificate chain`：

```env
DATABASE_URL="postgresql://postgres.<project-ref>:<password>@aws-0-us-west-1.pooler.supabase.com:6543/postgres?pgbouncer=true&uselibpqcompat=true&sslmode=require"
DIRECT_URL="postgresql://postgres.<project-ref>:<password>@db.<project-ref>.supabase.co:5432/postgres?uselibpqcompat=true&sslmode=require"
```

---

## 3. 方案 A：Vercel + Supabase（零运维快速上线）

### Step 1：配置环境变量并部署

1. 若计划使用 R2 自定义域（`assets.<your-domain>`），先将仓库根目录 `vercel.json` 中的 `<your-domain>` 替换为实际域名并推送至 GitHub。
2. 登录 [Vercel](https://vercel.com/) → **Add New Project** → 导入 `cosmographia` 仓库。
3. 在 **Environment Variables** 中添加以下必填项（请勿在 Vercel 设置 `PORT`）：

| 变量名 | 说明 |
| --- | --- |
| `DATABASE_URL` | Supabase `6543` 连接池串（含 `pgbouncer=true&uselibpqcompat=true&sslmode=require`） |
| `DIRECT_URL` | Supabase `5432` 直连串（含 `uselibpqcompat=true&sslmode=require`） |
| `ADMIN_SECRET_KEY` | 第 2.1 节生成的管理员密钥 |
| `JWT_SECRET` | 第 2.1 节生成的 JWT 密钥 |
| `NEXT_PUBLIC_SITE_URL` | 正式站点地址，例如 `https://cosmographia.example.com` |

> 可选变量：`JINA_API_KEY`、`NEXT_PUBLIC_R2_BASE_URL`、`NEXT_PUBLIC_CF_ANALYTICS_TOKEN`、`R2_ENDPOINT` / `R2_ACCESS_KEY_ID` / `R2_SECRET_ACCESS_KEY` / `R2_BUCKET_NAME`。

### Step 2：首次建表与绑定域名

在本地电脑配置好相同的 `DATABASE_URL` 和 `DIRECT_URL` 后执行一次生产迁移（以及可选示例种子数据）：

```bash
npx prisma migrate deploy
# 可选：写入示例内容（仅首次空库建议执行）
npm run db:seed
```

随后在 Vercel 点击 **Deploy**，并在项目 **Settings → Domains** 绑定 `<your-domain>`。完成后直接跳转至 [第 7 章：上线验收 Checklist](#7-上线验收-checklist所有方案)。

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
sudo apt-get install -y nginx certbot
sudo systemctl enable --now nginx
sudo mkdir -p /var/www/certbot

# 校验 Nginx 版本与自动续签定时器
nginx -v
sudo systemctl list-timers | grep certbot || true
```

> - 若 `nginx -v` 低于 `1.25.1`（如 Ubuntu 22.04 默认 Nginx 1.18），启用配置前请看 [FAQ Q2](#92-常见问题-faq) 调整 `http2` 写法。
> - 习惯使用 `acme.sh` 可跳过安装 `certbot`，改用 `curl https://get.acme.sh | sh -s email=<your-email>`。

#### (4) 防火墙最小权限放行（UFW）

```bash
sudo ufw allow OpenSSH
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw --force enable
sudo ufw status
```

> **安全提示**：应用监听端口（默认 `3000`）和数据库端口（`5432`）仅监听本机回环或 Docker 内网，**严禁**对公网放行。如前端套 Cloudflare 橙云代理，请务必再看 [第 6.3 节](#63-高危安全必读防止登录限流被请求头伪造绕过) 收紧 `80/443` 回源规则。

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

### 4.2 拉取项目代码

```bash
sudo mkdir -p /opt/cosmographia
sudo chown -R "$USER:$USER" /opt/cosmographia
git clone https://github.com/Icicno/cosmographia.git /opt/cosmographia
cd /opt/cosmographia
cp .env.example .env
chmod 600 .env
```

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

# 站点正式访问地址（不含末尾斜杠）
NEXT_PUBLIC_SITE_URL="https://<your-domain>"

# 自定义启动端口（默认 3000；如宿主机 3000 已被占用，取消注释并修改如 3100）
# PORT=3000
```

#### Step 2：启动容器并验证本地健康

方式一（推荐，省 VPS 内存）：从 GitHub Actions Summary 复制本次推送构建好的不可变 SHA 镜像地址启动（私有仓库需先 `docker login ghcr.io`）：

```bash
cd /opt/cosmographia
COSMOGRAPHIA_IMAGE="ghcr.io/<owner>/cosmographia:<commit-sha>" \
  docker compose -f docker-compose.pg.yml up -d
```

方式二：在 VPS 本地直接构建启动：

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

无需配置 `POSTGRES_*`，直接填入第 2.3 节获取的 Supabase 两条连接串：

```env
DATABASE_URL="postgresql://postgres.<project-ref>:<password>@aws-0-us-west-1.pooler.supabase.com:6543/postgres?pgbouncer=true&uselibpqcompat=true&sslmode=require"
DIRECT_URL="postgresql://postgres.<project-ref>:<password>@db.<project-ref>.supabase.co:5432/postgres?uselibpqcompat=true&sslmode=require"

ADMIN_SECRET_KEY="替换为第2.1节生成的管理员密钥"
JWT_SECRET="替换为第2.1节生成的JWT密钥"
NEXT_PUBLIC_SITE_URL="https://<your-domain>"

# 自定义启动端口（默认 3000）
# PORT=3000
```

#### Step 2：启动应用容器并验证本地健康

```bash
cd /opt/cosmographia
# 方式一（推荐）：拉取 GHCR 不可变 SHA 镜像
COSMOGRAPHIA_IMAGE="ghcr.io/<owner>/cosmographia:<commit-sha>" \
  docker compose -f docker-compose.supabase.yml up -d

# 方式二：VPS 本地构建
# docker compose -f docker-compose.supabase.yml up -d --build

docker compose -f docker-compose.supabase.yml ps
curl -fsS http://127.0.0.1:3000/api/health
```

#### Step 3：配置 Supabase 防休眠保活任务

先试跑一次探测（如自定义了端口，传入 `PORT=<端口>`）：

```bash
/opt/cosmographia/scripts/supabase-keepalive.sh
# 自定义端口示例：PORT=3100 /opt/cosmographia/scripts/supabase-keepalive.sh
# 期望输出：[supabase-keepalive] ... OK (200): {"status":"ok","database":"connected",...}
```

随后运行 `crontab -e` 添加每 3 天定时保活任务：

```cron
0 4 */3 * * /opt/cosmographia/scripts/supabase-keepalive.sh >> /var/log/cosmographia-keepalive.log 2>&1
# 自定义端口示例：
# 0 4 */3 * * PORT=3100 /opt/cosmographia/scripts/supabase-keepalive.sh >> /var/log/cosmographia-keepalive.log 2>&1
```

---

## 6. 宿主机 Nginx、HTTPS 与安全加固（方案 B / C 必做）

### 6.1 部署反代配置与自定义端口

1. 复制仓库内置的安全响应头片段与站点模板：

```bash
sudo cp /opt/cosmographia/deploy/nginx/security_headers.conf \
  /etc/nginx/snippets/cosmographia_security_headers.conf

sudo cp /opt/cosmographia/deploy/nginx/cosmographia.conf \
  /etc/nginx/sites-available/cosmographia.conf
```

2. 批量替换 `<your-domain>` 为你的真实域名：

```bash
DOMAIN="cosmographia.example.com"
sudo sed -i "s/<your-domain>/${DOMAIN}/g" \
  /etc/nginx/snippets/cosmographia_security_headers.conf \
  /etc/nginx/sites-available/cosmographia.conf
```

3. **如你在 `.env` 中自定义了 `PORT`（例如 `3100`）**：只需修改 `/etc/nginx/sites-available/cosmographia.conf` 顶部的 `upstream cosmographia_upstream` 单行即可（全站反代共享该 upstream）：

```nginx
upstream cosmographia_upstream {
    server 127.0.0.1:3100;
    keepalive 16;
}
```

### 6.2 签发 TLS 证书并启用站点

> **注意**：必须先确保证书文件已就位，再将 `cosmographia.conf` 软链到 `sites-enabled/`，否则 `nginx -t` 会因找不到证书文件报错。

按你的宿主机现状任选一种方式签发证书：

- **情况 1：全新 VPS，尚未签发证书（推荐）**（先确认域名 DNS 已解析到本机 IP）：

  ```bash
  sudo systemctl stop nginx
  sudo certbot certonly --standalone -d "${DOMAIN}" \
    --agree-tos --email "<your-email>" --no-eff-email \
    --deploy-hook "nginx -t && nginx -s reload"
  sudo systemctl start nginx
  ```

- **情况 2：宿主机 Nginx 已在托管其他站点，不能停服**：

  ```bash
  sudo certbot certonly --webroot -w /var/www/certbot -d "${DOMAIN}" \
    --deploy-hook "nginx -t && nginx -s reload"
  ```

- **情况 3：使用 `acme.sh`**：编辑 `/etc/nginx/sites-available/cosmographia.conf`，注释掉 Option A（Let's Encrypt 路径），取消注释并填写 Option B 的证书路径，且续签命令需附带 `--reloadcmd "nginx -t && nginx -s reload"`。

证书就绪后启用站点并校验重载：

```bash
sudo ln -sf /etc/nginx/sites-available/cosmographia.conf \
  /etc/nginx/sites-enabled/cosmographia.conf

sudo nginx -t && sudo nginx -s reload
```

### 6.3 高危安全必读：防止登录限流被请求头伪造绕过

应用后端 [src/lib/auth.ts](../src/lib/auth.ts) 中的 `getClientIp()` 按优先级读取 `cf-connecting-ip` → `x-forwarded-for` 首个 IP → `x-real-ip`，作为管理员登录接口指数退避防爆破限流的依据。

若 Nginx 沿用网上常见的 `proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;` 且未清空 `CF-Connecting-IP`，直连 VPS 时攻击者只需每次请求伪造这两个请求头即可无限轮换 IP，**彻底绕过登录限流**。请按你的网络拓扑严格执行以下对应配置：

| 网络拓扑 | 必做 Nginx 与防火墙配置 |
| --- | --- |
| **模式 1：VPS Nginx 直面公网**<br>（未开启 Cloudflare 橙云，**模板默认状态**） | 保持 `deploy/nginx/cosmographia.conf` 已内置的三条覆写指令，**严禁**改为 `$proxy_add_x_forwarded_for` 或删除 `CF-Connecting-IP ""`：<br>`proxy_set_header X-Forwarded-For $remote_addr;`<br>`proxy_set_header X-Real-IP $remote_addr;`<br>`proxy_set_header CF-Connecting-IP "";` |
| **模式 2：前端走 Cloudflare 代理**<br>（域名开启橙云 CDN） | 必须**同时**完成两项配置（缺一不可）：<br>1. 在 `/etc/nginx/conf.d/cloudflare-realip.conf` 配置完整 Cloudflare 官方 [IPv4](https://www.cloudflare.com/ips-v4) / [IPv6](https://www.cloudflare.com/ips-v6) `set_real_ip_from` 与 `real_ip_header CF-Connecting-IP;`（Nginx 会仅对可信 Cloudflare 连接将 `$remote_addr` 还原为真实访客 IP，再由 `cosmographia.conf` 安全透传）。<br>2. 在 UFW / 云安全组中**删除对全网开放的 `80/tcp`、`443/tcp`**，改为**仅放行 Cloudflare 回源 IP 段**（或同时开启 Cloudflare Authenticated Origin Pulls），防止攻击者扫描源站真实 IP 绕过 CDN 伪造 `CF-Connecting-IP`。 |

Cloudflare 真实 IP 还原片段参考（`/etc/nginx/conf.d/cloudflare-realip.conf`）：

```nginx
# 请定期从 https://www.cloudflare.com/ips-v4 与 https://www.cloudflare.com/ips-v6 同步完整列表
# set_real_ip_from 173.245.48.0/20;
# set_real_ip_from 103.21.244.0/22;
# ...（补齐全部 Cloudflare IPv4 / IPv6 网段）
# real_ip_header CF-Connecting-IP;
```

---

## 7. 上线验收 Checklist（所有方案）

### 7.1 命令行 5 项冒烟检查

将 `<your-domain>` 替换为正式域名逐条执行：

```bash
# 1. 健康检查（期望 status=ok 且 database=connected）
curl -fsS https://<your-domain>/api/health

# 2. 校验 6 项安全响应头全部输出
curl -sI https://<your-domain>/ | grep -iE "strict-transport|x-frame|x-content-type|referrer-policy|permissions-policy|content-security-policy"

# 3. 校验 SEO 爬虫规则与站点地图
curl -fsS https://<your-domain>/robots.txt
curl -fsS https://<your-domain>/sitemap.xml | head -n 20

# 4. 校验移动端自动分流（期望 307 + Location: /archive + Vary: User-Agent）
curl -sI -A "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)" https://<your-domain>/ | grep -iE "HTTP/|location:|vary:"

# 5. 校验未登录访问管理员全量索引被拦截（期望返回 401）
curl -s -o /dev/null -w "%{http_code}\n" https://<your-domain>/api/admin/index
```

### 7.2 桌面浏览器 4 项目测检查

1. 打开 `https://<your-domain>/`，地球开屏正常渲染，按 `Enter` 平滑升空进入太阳系，F12 控制台 **0 报错**。
2. 顶部切换「太阳系 3D / 银河系 3D / 深空天球」三尺度，确认均无黑屏与 WebGL 报错。
3. 连按 `v v` 顶部出现深空毛玻璃模式微提示并自动淡出；访问 `https://<your-domain>/?body=mars` 直接跳过开屏打开火星抽屉。
4. 连按 `c c` 呼出鉴权弹窗，输入 `ADMIN_SECRET_KEY` 成功进入 **Commander Console** 并可正常新建/编辑内容。

---

## 8. 进阶增强配置（按需选配）

### 8.1 开启 GitHub Actions 自动 SSH 发布

仓库自带 [.github/workflows/deploy.yml](../.github/workflows/deploy.yml)，推送 `main` 时默认仅构建并推送 GHCR 不可变镜像。若希望推送后自动滚更到 VPS，在 GitHub 仓库 **Settings → Secrets and variables → Actions** 中配置以下项即可自动激活 `deploy-vps` Job：

| 类型 | 名称 | 说明 |
| --- | --- | --- |
| Variable | `VPS_DEPLOY_ENABLED` | 填 `true` 开启自动发布 |
| Variable | `VPS_DEPLOY_DIR` | VPS 项目目录，默认 `/opt/cosmographia` |
| Variable | `VPS_COMPOSE_FILE` | `docker-compose.pg.yml`（方案 B）或 `docker-compose.supabase.yml`（方案 C） |
| Variable | `VPS_APP_PORT` | 可选；留空时自动读取 VPS `.env` 中的 `PORT`（缺省 `3000`） |
| Variable | `NEXT_PUBLIC_*` | 可选；`NEXT_PUBLIC_SITE_URL`、`NEXT_PUBLIC_R2_BASE_URL`、`NEXT_PUBLIC_ASSETS_PROXY_URL`、`NEXT_PUBLIC_CF_ANALYTICS_TOKEN` |
| Secret | `VPS_HOST` | VPS 公网 IP 或域名 |
| Secret | `VPS_USER` | 具备 `docker` 权限的 SSH 用户名 |
| Secret | `VPS_SSH_KEY` | 对应的 SSH 私钥 |
| Secret | `VPS_PORT` | 可选；SSH 端口，默认 `22` |

### 8.2 接入 Cloudflare R2 高清贴图与后台图片直传

1. 在 Cloudflare R2 创建存储桶 `cosmographia-assets` 并绑定公开自定义域 `https://assets.<your-domain>`。
2. 将 [docs/r2-cors.json](r2-cors.json) 中的 `<your-domain>` 替换为实际主站域名，粘贴至 R2 存储桶的 **CORS Policy**。
3. 在 `.env`（及 GitHub Variables，因 `NEXT_PUBLIC_*` 在镜像构建期注入）设置 `NEXT_PUBLIC_R2_BASE_URL="https://assets.<your-domain>"`，按 [docs/ASSETS_GUIDE.md](ASSETS_GUIDE.md) 上传 2K/4K WebP 贴图后重新构建发布。
4. 如需在后台编辑器启用图片直传，补齐 `R2_ENDPOINT`、`R2_ACCESS_KEY_ID`、`R2_SECRET_ACCESS_KEY`、`R2_BUCKET_NAME` 并重启容器即可（未配置时自动隐藏上传按钮且 `/api/upload` 返回 `501`）。
5. 如访问端直连 R2 较慢，可取消注释 `cosmographia.conf` 中的 `/r2-proxy/` 反代块并配置 `NEXT_PUBLIC_ASSETS_PROXY_URL="https://<your-domain>/r2-proxy"`。

### 8.3 接入 Cloudflare Web Analytics 统计

在 Cloudflare Dashboard 创建 Web Analytics 站点，将 Token 写入 `NEXT_PUBLIC_CF_ANALYTICS_TOKEN` 后重新构建即可（Nginx 与 `vercel.json` 的 CSP 已预先放行 `cloudflareinsights.com`）。

---

## 9. 日常更新、一键回滚与排障 FAQ

### 9.1 日常升级与一键回滚（VPS 方案）

所有生产镜像均按 commit SHA 不可变打标，升级到新版本或回滚到任意历史版本均为同一条命令（只需替换 `<target-commit-sha>` 与对应 compose 文件）：

```bash
cd /opt/cosmographia
COSMOGRAPHIA_IMAGE="ghcr.io/<owner>/cosmographia:<target-commit-sha>" \
  docker compose -f docker-compose.pg.yml up -d
```

### 9.2 常见问题 FAQ

- **Q1：连接 Supabase 报 `P1011: self-signed certificate in certificate chain`？**
  - 检查 `DATABASE_URL` 和 `DIRECT_URL` 末尾是否都带有 `uselibpqcompat=true&sslmode=require`，缺一不可。
- **Q2：`nginx -t` 报错 `unknown directive "http2"`？**
  - 宿主机 Nginx 版本低于 `1.25.1`。将 `cosmographia.conf` 中独立的 `http2 on;` 删除，改为 `listen 443 ssl http2;` 与 `listen [::]:443 ssl http2;` 即可。
- **Q3：后台编辑器不显示图片上传按钮，或 `/api/upload` 返回 `501`？**
  - 正常降级行为，表示尚未配置 `R2_ENDPOINT` / `R2_ACCESS_KEY_ID` / `R2_SECRET_ACCESS_KEY`。补齐并重启容器即自动开启。
- **Q4：修改了 `NEXT_PUBLIC_*` 环境变量后线上没有生效？**
  - Next.js 的 `NEXT_PUBLIC_*` 在镜像 **build 构建期**内联进前端代码。请同步更新 GitHub Variables 或重新执行 `--build` 构建镜像并重启容器。
- **Q5：修改 `.env` 中的 `PORT` 后仍无法访问？**
  - 请确认两处同步更新：① 执行 `docker compose -f <compose文件> up -d --force-recreate web` 让新端口映射生效；② 更新 `/etc/nginx/sites-available/cosmographia.conf` 顶部的 `upstream cosmographia_upstream` 并执行 `sudo nginx -t && sudo nginx -s reload`。
- **Q6：忘记了管理员后台密码怎么办？**
  - 修改 `.env` 中的 `ADMIN_SECRET_KEY`（可选同步轮换 `JWT_SECRET` 使旧会话失效），执行 `docker compose -f <compose文件> up -d --force-recreate web` 重启容器即生效。
