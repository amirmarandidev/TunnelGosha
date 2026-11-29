# TunnelGosha — ProxyGosha 官方可选中转伴侣

> **[ProxyGosha](https://github.com/amirmarandidev/ProxyGosha)** 的官方可选中转 VPS 伴侣。一行命令安装、零第三方依赖、内置 IP 与 DNS 扫描器、Auto-DPI 自动测路及私密网页控制面板。

<p align="center">
  <a href="https://github.com/amirmarandidev/TunnelGosha/stargazers"><img src="https://img.shields.io/github/stars/amirmarandidev/TunnelGosha?style=for-the-badge&color=gold" alt="GitHub Stars"></a>
  <a href="https://github.com/amirmarandidev/ProxyGosha"><img src="https://img.shields.io/badge/Companion_for-ProxyGosha-F38020?style=for-the-badge&logo=cloudflare&logoColor=white" alt="Companion for ProxyGosha"></a>
  <a href="https://nodejs.org/"><img src="https://img.shields.io/badge/Node.js-18%2B%20Zero--Deps-339933?style=for-the-badge&logo=node.js&logoColor=white" alt="Node.js 18+ Zero Dependencies"></a>
  <a href="https://desktop.telegram.org/"><img src="https://img.shields.io/badge/Telegram-WEB%20Proxy-2CA5E0?style=for-the-badge&logo=telegram&logoColor=white" alt="Telegram WEB Proxy"></a>
</p>

<p align="center">
  <a href="../README.md"><b>English</b></a> •
  <a href="README.ar.md"><b>العربية</b></a> •
  <a href="README.fa.md"><b>فارسی</b></a> •
  <a href="README.ru.md"><b>Русский</b></a> •
  <a href="README.zh.md"><b>简体中文</b></a> •
  <a href="llms.txt"><b>llms.txt</b></a>
</p>

---

<p align="center">
  <a href="https://t.me/amirdotlog"><img src="https://img.shields.io/badge/Telegram-amirdotlog-2CA5E0?style=for-the-badge&logo=telegram&logoColor=white" alt="Telegram Channel"></a>
  <a href="https://www.youtube.com/@amirmarandidev"><img src="https://img.shields.io/badge/YouTube-amirmarandidev-red?style=for-the-badge&logo=youtube&logoColor=white" alt="YouTube Channel"></a>
</p>

> [!NOTE]
> 🔗 **需要先部署主项目：** TunnelGosha 需配合 **[ProxyGosha](https://github.com/amirmarandidev/ProxyGosha)**（运行在 Cloudflare Workers 上的免费 Telegram WEB 代理）使用。若尚未搭建，请先花 5 分钟完成 ProxyGosha 部署。  
> 📢 **Telegram 频道：** **[t.me/amirdotlog](https://t.me/amirdotlog)** 获取更新公告与技巧。  
> 🔴 **YouTube 频道：** **[youtube.com/@amirmarandidev](https://www.youtube.com/@amirmarandidev)** 观看视频教程。

---

## ✨ v1.2.0 版本更新内容

- 🔎 **面板内置 IP 与 DNS 扫描器：** 在网页面板的 DNS 模式旁点击 **IP Scanner**，即可直接从服务器测试 DNS/DoH 解析器或扫描 Cloudflare IP 段；验证通过的结果可一键填入表单，点击保存后生效。
- 🛡️ **智能抗 DPI 出口引擎与 Auto-DPI 自动测路：** 自由选择中转服务器连接 **[ProxyGosha](https://github.com/amirmarandidev/ProxyGosha)** 的方式——自定义 DNS/SmartDNS、DNS over HTTPS (DoH)、自动故障转移的纯净 IP 池、TLS 握手分片（严格保留证书校验）或 SOCKS5/HTTP 代理链。运行 **Auto-DPI** 即可先对比再决定是否应用。
- 🎨 **全新响应式毛玻璃网页面板（`/<PANEL_KEY>`）：** 无需 JavaScript，适配手机与电脑，提供英语和波斯语设置、`video` / `balanced` / `mobile` 性能档位切换和 5 阶段诊断。
- ⚡ **与 [ProxyGosha v1.7.0+](https://github.com/amirmarandidev/ProxyGosha) 实时联动：** ProxyGosha 面板顶部状态栏实时显示 TunnelGosha 连通状态（绿色已连接 + 版本与延迟；红色未连接/未配置），并支持一键开关隧道模式。
- 🚀 **配对安装（`--pair=`）与交互菜单：** 从 **ProxyGosha → ⚡ Tunnel Mode** 私密下载配对命令，在 VPS 上设置 Node.js、Caddy 自动 HTTPS、TCP BBR、`sudo tunnelgosha` 菜单及私密网页面板。

---

## 这是什么

通常情况下，**[ProxyGosha](https://github.com/amirmarandidev/ProxyGosha)** 无需任何服务器即可免费使用（`Telegram → Cloudflare 上的 ProxyGosha → Telegram`）。

如果本地运营商严重限速或封锁了直连 Cloudflare 的线路，**TunnelGosha** 可以把您自己的中转 VPS 架在 ProxyGosha 前面作为加密桥梁：

```text
Telegram  ──(HTTPS/WSS :443)──▶  TunnelGosha（您的中转 VPS）  ──(TLS + RELAY_KEY)──▶  ProxyGosha（Cloudflare）  ──▶  Telegram
```

- **外观与普通网站无异：** 浏览器访问中转域名看到的是 ProxyGosha 的伪装商城页面。
- **无法偷看聊天内容：** Telegram 全程端到端加密，TunnelGosha 只转发密文流量。
- **管理后台严格隔离：** ProxyGosha 彻底屏蔽经由中转链路访问管理面板的请求。
- **零外部依赖：** 仅需标准 Node.js（`>= 18.18`）。

---

## 准备工作

1. **已部署好的 [ProxyGosha](https://github.com/amirmarandidev/ProxyGosha) Worker。** 私密下载与新传输方式需要两项目相互兼容的源码构建。
2. **一台能连通 Cloudflare 的中转 VPS（Ubuntu / Debian 或 Docker）。**
3. **绑定到该 VPS IP 的域名（必需）：** 官方 Telegram WEB 代理不接受裸 IP，要求 `443` 端口具备有效 HTTPS 证书——添加 **`A` 记录**并保持 **仅 DNS（灰色云朵）**，同时放行 `80` 和 `443` 端口供 Caddy 自动签发 SSL 证书。

---

## 部署教程 — 简单三步

### 第 1 步 — 从 ProxyGosha 导出配对设置
1. 打开 **[ProxyGosha](https://github.com/amirmarandidev/ProxyGosha)** 管理面板（`https://your-cf-domain.com/<ADMIN_KEY>`）。
2. 点击顶部的 **⚡ Tunnel Mode**。
3. 下载**配对命令（`--pair=...`）**或 **TunnelGosha `.env`**。请保护这些文件，不要将内容写入日志。

### 第 2 步 — 在中转 VPS 上运行

**方式一：在 Ubuntu 或 Debian 的 TunnelGosha 源码目录运行下载的配对命令：**
```bash
sudo bash install.sh --pair=<YOUR_PAIR_TOKEN>
```

**方式二：Docker Compose**
```bash
git clone https://github.com/amirmarandidev/TunnelGosha.git
cd TunnelGosha && cp .env.example .env
# 使用从 ProxyGosha 私密下载的 .env 设置
docker compose up -d --build
```

### 第 3 步 — 轻松管理与连接
- **网页面板管理：** 私密面板（`https://ir.yourdomain.ir/<PANEL_KEY>`）用于设置和诊断，不显示含密钥的 Telegram 链接。配置 `PROXY_SECRET` 后，在私密终端运行 `node server.mjs --print-link` 导出链接。`sudo tunnelgosha link` 也可能同时显示面板地址和 Telegram 链接；请勿将这些输出写入日志。
- **SSH 菜单：** 运行 `sudo tunnelgosha` 打开数字编号菜单，无需死记 Linux 命令。
- **ProxyGosha 实时监控：** 设置 `RELAY_DOMAIN` 后，经认证的健康检查成功时状态栏才会显示绿色，并可显示 TunnelGosha 上报的活跃传输方式。

---

## 中转传输与本地模式

- `RELAY_TRANSPORT=ws` 是默认值，直接将 WebSocket 转发给 Worker。`auto` 会在接受客户端 WebSocket 前按 `h2-mux`、`http-relay`、`ws` 的顺序尝试。活跃通道的 H2 请求失败时可通过 H1 重试到同一个 Durable Object；显式选择的传输方式失败时不会切换。
- `h2-mux` 在经 ALPN 协商为 `h2` 的池化 TLS 连接上串行发送上行请求，并对下行使用长轮询；`http-relay` 则通过 HTTPS/1.1 完成同样的工作，不依赖 Worker 的双工请求。这两种方式及 `hop` 都需要将 SQLite Durable Object `PROXY_DO` 绑定到现有 `ProxySessionDO` 类。`SETTINGS_KV` 仅用于保存 Worker 面板设置，可不绑定。转换需要 Worker 默认的 WebSocket 桥接页面；`CARRIER=https` 客户端已使用 HTTP，不会被转换。
- 转换后的 WebSocket 各自维护上行确认与下行游标。只有 Durable Object 与到 Telegram 数据中心的 TCP 连接都仍然存活时，短时网络中断后才能继续；不会恢复已丢失的状态。
- `hop` 必须显式选择。`RELAY_HOP_URL` 是固定的 HTTPS POST 端点，应将二进制请求体原样转发给您自己的 Worker 的 `/_tg_relay/v1/envelope`，并原样返回状态、响应体和 `Content-Type`；不得重定向、动态选择目标或与中转端共享 `RELAY_KEY`。AES-GCM 保护请求元数据和正文，并将认证响应与对应请求绑定。初始化仍需经 TLS 直连 ProxyGosha；启用 `RELAY_IP` 时请同时放行 TunnelGosha 和中转端的实际出口 IP。
- 在无 JavaScript 且有 CSRF 防护的 TunnelGosha 面板选择传输方式。`RELAY_HOP_URL` 为只写，URL 中不得包含登录凭据，查询字符串须保密。活跃通道沿用原路由配置。Worker 独立的认证 JSON 探测只公布支持的方式，不代表 H2 可用。请使用两项目相互兼容的完整源码；端到端测试使用 Node 回环环境，没有经过 Cloudflare 边缘。**Auto-DPI** 与 **IP Scanner** 不会自动更改设置，需手动保存或应用。[技术参考](llms-full.txt)

**本地模式：** 在 Windows、Linux 或 macOS 上设置 `MITM_MODE=local` 或使用 `--local-mitm`。使用 `LISTEN_HOST=127.0.0.1`、`LISTEN_PORT=443`（可省略，配置后默认使用 `443`），并选择一个与 Worker 主机名不同的自有 `PUBLIC_DOMAIN`，仅在 `hosts` 中把该确切域名映射到 `127.0.0.1`，不用通配符。`node server.mjs --local-mitm --ca-init` 需使用 OpenSSL 显式初始化；`node server.mjs --local-mitm --ca-print` 只输出公开 CA 证书。信任需在应用或系统中手动添加；不会自动修改代理或信任设置，入站 CA 也不用作上游 TLS 信任。

---

## 常用配置项（`.env`）

| 变量名 | 必填 | 默认值 | 说明 |
|---|:---:|---|---|
| `PUBLIC_DOMAIN` | 是 | — | 指向中转 VPS 的域名（`A` 记录，灰云仅 DNS）。 |
| `UPSTREAM_URL` | 是 | — | 您的 **[ProxyGosha](https://github.com/amirmarandidev/ProxyGosha)** Worker HTTPS 地址。 |
| `RELAY_KEY` | 是 | — | 与 ProxyGosha 一致的共享访问密钥。 |
| `PROXY_SECRET` | 否 | — | 来自 ProxyGosha 的 Telegram 密钥（用于私密 `--print-link` 导出与完整诊断）。 |
| `PANEL_KEY` | 否 | *(自动)* | 网页面板私密路径密钥 `/<PANEL_KEY>`。 |
| `TUNNEL_PROFILE` | 否 | `balanced` | `video`、`balanced` 或 `mobile`。 |
| `UPSTREAM_FAMILY` | 否 | `4` | `4`（仅 IPv4）、`6` 或 `auto`。 |
| `UPSTREAM_DNS_MODE` | 否 | `system` | `system`、`custom`、`doh` 或 `pool`（纯净 IP 池）。 |
| `TLS_FRAGMENT_MODE` | 否 | `off` | TLS 握手分片（`off` / `tcp` / `tls-record` / `both`）。 |
| `UPSTREAM_PROXY` | 否 | — | 可选出口代理（`socks5://`、`socks5h://` 或 `http://`）。 |

---

## 常见问题排查

| 现象 | 解决方法 |
|---|---|
| 打开域名显示普通网店 | 完全正常，这是伪装页在生效；在网址后加上 `/<PANEL_KEY>` 即可打开面板。 |
| Telegram 卡在“正在连接” | 运行 `sudo tunnelgosha doctor` 定位具体失败环节。 |
| 诊断提示域名指向了 Cloudflare IP | 请在 DNS 中关闭橙色云朵，改为 **DNS-only（灰云）**。 |
| VPS 到 Cloudflare 线路不稳定 | 在面板中打开 **IP Scanner** 或运行 `sudo tunnelgosha auto-dpi` 优选路线。 |

---

## 免责声明与支持

- 请遵守您 VPS 服务商的服务条款与流量配额；若国际出口完全中断，外部隧道也无法连通。
- TunnelGosha 与 **[ProxyGosha](https://github.com/amirmarandidev/ProxyGosha)** 均为免费开源项目，欢迎点亮 Star 或捐赠支持：

- **USDT (BEP20):** `0xd593ae9D32bEA690EC62460C54BF3951aFFF7803`
- **USDT (TRC20):** `THaaHzoTwXfUfcrtYTDXRsMmk9qhnXa56M`
