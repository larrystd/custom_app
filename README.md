# Personal Dashboard / 个人仪表盘

<details>
<summary>English</summary>

## Overview

A full-stack personal dashboard with real-time market data, news aggregation, AI chat, and productivity tools.

**Production**: Rust (Axum) on `https://your-server-ip` HTTPS :443
**Fallback**: Go (Gin) on `http://your-server-ip:9998` HTTP :9998

## Screenshots

![Dashboard](docs/screenshots/dashboard.png)

| Stocks & News | Markets & Trending |
|---------------|-------------------|
| ![Stocks](docs/screenshots/dashboard-scroll.png) | ![Trending](docs/screenshots/trending.png) |

| News AI Analysis |
|-----------------|
| ![News Analysis](docs/screenshots/news-analysis.png) |

## Architecture

```
custom_app/
├── frontend/            # React + Vite SPA (18 components)
├── backend/             # Go (Gin) — fallback on :9998
├── backend-rust/        # Rust (Axum) — production on :443
│   └── src/
│       ├── handlers/    # HTTP handlers
│       ├── services/    # Business logic
│       ├── models/      # Data structs
│       ├── utils/       # Shared helpers (auth, sse)
│       ├── cache.rs     # Generic TTL cache
│       ├── router.rs    # Routes + auth middleware
│       └── main.rs      # Entry point + TLS
├── conf/                # Deployment config (gitignored)
├── deploy_rust.sh       # One-command Rust deploy
└── deploy_go.sh         # One-command Go deploy
```

## Features

| Module | Description | Source |
|--------|-------------|--------|
| Weather | Current + 7-day forecast | Open-Meteo |
| Stocks | US / A-shares / HK quotes | Tencent Finance |
| Commodities | Gold, Oil, Silver, Gas | Tencent Finance |
| News | RSS headlines + search | CNBC, TechCrunch, IT之家, 36氪, Variety, 中新网 |
| AI Chat | Streaming Markdown chat | Qwen (DashScope) |
| News Analysis | Article extraction + AI | LD+JSON / Next.js / Meta / Google fallback |
| Daily Brief | Weather + stocks + news AI summary | Qwen |
| Currency | Exchange rates + daily change tracking | open.er-api.com |
| Crypto | Top 5 coins, yesterday close calc | Gate.io |
| Trending | Toutiao, Baidu, Weibo, Google, X | Various |
| X/Twitter | Timeline, sync, AI summarize | X GraphQL guest API |
| Notes | File CRUD + upload | Local filesystem |
| Todos | JSON persistence | Local filesystem |

## Tech Stack

**Frontend**: React 18, TypeScript, Vite, Axios, React Markdown, SSE streaming

**Rust Backend (production, ~4,200 LOC)**: Axum 0.8, Tokio, reqwest (rustls), serde, quick-xml, chrono, HMAC-SHA256 cookie auth

**Go Backend (fallback, ~3,700 LOC)**: Gin 1.9, go-readability

## Development

```bash
cd frontend && npm install && npm run dev    # Frontend
cd backend-rust && cargo run                 # Rust backend
cd backend && go run ./cmd/server            # Go backend
```

## Deployment

```bash
# First-time: create config from templates
cp conf/env.example conf/env.production    # fill in API keys
cat > conf/remote.conf << 'EOF'
REMOTE_HOST=your.server.ip
REMOTE_USER=root
REMOTE_PORT=22
EOF

# Deploy
./deploy_rust.sh    # Frontend + Rust -> HTTPS :443
./deploy_go.sh      # Frontend + Go   -> HTTP  :9998
```

Prerequisites: `cargo-zigbuild` + `zig`, Go 1.23+, Node.js 18+

## API Endpoints

All require `dashboard_auth` cookie except `/health`, `/api/login`, `/api/auth/check`.

```
Auth:       POST /api/login            GET  /api/auth/check
Data:       GET  /api/weather           GET  /api/stocks/quote
            GET  /api/stocks/quotes     GET  /api/commodities
            GET  /api/currency/rates    GET  /api/crypto/markets
            GET  /api/trending          GET  /api/news/headlines
            GET  /api/news/search
AI (SSE):   POST /api/ai/chat          POST /api/ai/brief
            POST /api/news/analyze
Twitter:    GET  /api/twitter/following  GET  /api/twitter/timeline
            POST /api/twitter/sync      GET  /api/twitter/user-tweets
            POST /api/twitter/summarize
Storage:    GET|POST /api/notes         GET|DELETE /api/notes/:name
            GET /api/notes-raw/:name    POST /api/notes/upload
            GET|PUT /api/todos          GET|PUT /api/settings/layout
Health:     GET  /health
```

## Environment Variables

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `PORT` | No | 8080 | Server port |
| `QWEN_API_KEY` | Yes | - | Qwen LLM API key |
| `X_BEARER_TOKEN` | No | - | X API token (for sync) |
| `AUTH_PASSWORD` | No | kongrui | Login password |
| `TLS_CERT` / `TLS_KEY` | No | - | TLS cert/key (enables HTTPS) |
| `HTTP_PROXY` / `HTTPS_PROXY` | No | - | Outbound proxy |

</details>

---

## 概述

全栈个人仪表盘，集成实时行情、新闻聚合、AI 对话和效率工具。

**生产环境**: Rust (Axum) `https://your-server-ip` HTTPS :443
**备用**: Go (Gin) `http://your-server-ip:9998` HTTP :9998

## 截图

![主面板](docs/screenshots/dashboard.png)

| 股票与新闻 | 行情与热搜 |
|-----------|-----------|
| ![股票](docs/screenshots/dashboard-scroll.png) | ![热搜](docs/screenshots/trending.png) |

| 新闻 AI 分析 |
|-------------|
| ![新闻分析](docs/screenshots/news-analysis.png) |

## 项目结构

```
custom_app/
├── frontend/            # React + Vite 单页应用 (18 个组件)
├── backend/             # Go (Gin) 备用，端口 9998
├── backend-rust/        # Rust (Axum) 生产，端口 443
│   └── src/
│       ├── handlers/    # 请求处理 (ai, auth, brief, notes, twitter, ...)
│       ├── services/    # 业务逻辑 (ai, article, crypto, currency, news, ...)
│       ├── models/      # 数据结构 (weather, stocks, news)
│       ├── utils/       # 公共工具 (auth 认证, sse 流式响应)
│       ├── cache.rs     # 通用 TTL 缓存
│       ├── router.rs    # 路由 + 认证中间件
│       └── main.rs      # 入口 + TLS
├── conf/                # 部署配置 (已 gitignore)
│   ├── env.example      # 模板
│   ├── env.production   # 生产密钥 (已 gitignore)
│   └── remote.conf      # 服务器连接信息 (已 gitignore)
├── deploy_rust.sh       # 一键部署 Rust
└── deploy_go.sh         # 一键部署 Go
```

## 功能模块

| 模块 | 功能 | 数据源 |
|------|------|--------|
| 天气 | 当前天气 + 7 天预报 | Open-Meteo (免费) |
| 股票 | 美股 / A股 / 港股实时行情 | 腾讯财经 (免费) |
| 大宗商品 | 黄金、原油、白银、天然气 | 腾讯财经 (免费) |
| 新闻 | RSS 头条 + 搜索 | CNBC、TechCrunch、IT之家、36氪、Variety、中新网 |
| AI 对话 | 流式 Markdown 对话 | 通义千问 (DashScope) |
| 新闻分析 | 文章提取 + AI 深度分析 | LD+JSON / Next.js / Meta / Google 回退 |
| 每日简报 | 天气 + 行情 + 新闻 AI 摘要 | 通义千问 |
| 汇率 | 实时汇率 + 日变化追踪 | open.er-api.com (免费) |
| 加密货币 | Top 5 币种，昨日收盘计算涨跌 | Gate.io (免费) |
| 热搜 | 头条、百度、微博、Google、X | 各平台 (免费) |
| X/推特 | 时间线、同步关注、AI 总结 | X GraphQL 访客 API |
| 笔记 | 文件增删改查 + 上传 | 本地文件系统 |
| 待办 | JSON 持久化 | 本地文件系统 |
| 布局 | 组件顺序和折叠状态 | 本地文件系统 |

## 技术栈

**前端**: React 18、TypeScript、Vite、Axios、React Markdown、SSE 流式传输

**Rust 后端 (生产环境, 约 4,200 行)**: Axum 0.8、Tokio、reqwest (rustls)、serde、quick-xml、chrono、HMAC-SHA256 Cookie 认证

**Go 后端 (备用, 约 3,700 行)**: Gin 1.9、go-readability

## 本地开发

```bash
cd frontend && npm install && npm run dev    # 前端
cd backend-rust && cargo run                 # Rust 后端
cd backend && go run ./cmd/server            # Go 后端
```

## 部署

```bash
# 首次: 从模板创建配置
cp conf/env.example conf/env.production    # 填入 API 密钥
cat > conf/remote.conf << 'EOF'
REMOTE_HOST=服务器IP
REMOTE_USER=root
REMOTE_PORT=22
EOF

# 部署
./deploy_rust.sh    # 前端 + Rust -> HTTPS :443
./deploy_go.sh      # 前端 + Go   -> HTTP  :9998
```

每个脚本会: 构建前端 -> 交叉编译后端 -> 从 `conf/` 生成远端 `.env` -> 上传二进制和静态文件 -> 重启 systemd 服务 -> 验证健康检查。

**依赖**: `cargo-zigbuild` + `zig` (Rust 交叉编译)、Go 1.23+、Node.js 18+

## API 接口

除 `/health`、`/api/login`、`/api/auth/check` 外，所有接口需要 `dashboard_auth` Cookie 认证。

```
认证:       POST /api/login            GET  /api/auth/check
数据:       GET  /api/weather           GET  /api/stocks/quote
            GET  /api/stocks/quotes     GET  /api/commodities
            GET  /api/currency/rates    GET  /api/crypto/markets
            GET  /api/trending          GET  /api/news/headlines
            GET  /api/news/search
AI (SSE):   POST /api/ai/chat          POST /api/ai/brief
            POST /api/news/analyze
推特:       GET  /api/twitter/following  GET  /api/twitter/timeline
            POST /api/twitter/sync      GET  /api/twitter/user-tweets
            POST /api/twitter/summarize
存储:       GET|POST /api/notes         GET|DELETE /api/notes/:name
            GET /api/notes-raw/:name    POST /api/notes/upload
            GET|PUT /api/todos          GET|PUT /api/settings/layout
健康检查:   GET  /health
```

## 环境变量

| 变量 | 必填 | 默认值 | 说明 |
|------|------|--------|------|
| `PORT` | 否 | 8080 | 服务端口 |
| `QWEN_API_KEY` | 是 | - | 通义千问 API 密钥 |
| `X_BEARER_TOKEN` | 否 | - | X API Token (用于同步关注列表) |
| `AUTH_PASSWORD` | 否 | kongrui | 登录密码 |
| `TLS_CERT` / `TLS_KEY` | 否 | - | TLS 证书/密钥路径 (启用 HTTPS) |
| `HTTP_PROXY` / `HTTPS_PROXY` | 否 | - | 出站代理 |

## Systemd 服务

```ini
# /etc/systemd/system/dashboard-rust.service
[Unit]
Description=Personal Dashboard App (Rust)
After=network.target

[Service]
Type=simple
WorkingDirectory=/opt/dashboard-rust
EnvironmentFile=/opt/dashboard-rust/.env
ExecStart=/opt/dashboard-rust/server
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
```

Go 服务配置相同，路径为 `/opt/dashboard`，服务名 `dashboard.service`。
