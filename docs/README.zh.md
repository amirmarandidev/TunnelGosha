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
- 🎨 **全新响应式毛玻璃网页面板（`/<PANEL_KEY>`）：** 零 JS、适配手机与电脑，支持英/波双语，实时切换 `video` / `balanced` / `mobile` 性能档位、复制 Telegram 链接和运行 5 阶段诊断，保存时不中断现有连接。
- ⚡ **与 [ProxyGosha v1.7.0+](https://github.com/amirmarandidev/ProxyGosha) 实时联动：** ProxyGosha 面板顶部状态栏实时显示 TunnelGosha 连通状态（绿色已连接 + 版本与延迟；红色未连接/未配置），并支持一键开关隧道模式。
- 🚀 **单行一键配对安装（`--pair=`）与交互菜单：** 从 **ProxyGosha → ⚡ Tunnel Mode** 复制一条命令粘贴到 VPS，自动安装 Node.js、Caddy 自动 HTTPS、TCP BBR、交互式 `sudo tunnelgosha` 菜单及私密网页面板。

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

1. **已部署好的 [ProxyGosha](https://github.com/amirmarandidev/ProxyGosha)（`v1.6.0+`，推荐 `v1.7.0+`）。**
2. **一台能连通 Cloudflare 的中转 VPS（Ubuntu / Debian 或 Docker）。**
3. **绑定到该 VPS IP 的域名（必需）：** 官方 Telegram WEB 代理不接受裸 IP，要求 `443` 端口具备有效 HTTPS 证书——添加 **`A` 记录**并保持 **仅 DNS（灰色云朵）**，同时放行 `80` 和 `443` 端口供 Caddy 自动签发 SSL 证书。

---

## 部署教程 — 简单三步

### 第 1 步 — 从 ProxyGosha 复制一键命令
1. 打开 **[ProxyGosha](https://github.com/amirmarandidev/ProxyGosha)** 管理面板（`https://your-cf-domain.com/<ADMIN_KEY>`）。
2. 点击顶部的 **⚡ Tunnel Mode**。
3. 复制**单行一键安装命令（`--pair=...`）**。

### 第 2 步 — 在中转 VPS 上运行

**方式一：一行自动安装（最快 — Ubuntu / Debian）**
```bash
curl -fsSL https://raw.githubusercontent.com/amirmarandidev/TunnelGosha/main/install.sh | sudo bash -s -- --pair=<YOUR_PAIR_TOKEN>
```

**方式二：Docker Compose**
```bash
git clone https://github.com/amirmarandidev/TunnelGosha.git
cd TunnelGosha && cp .env.example .env
# 将 ProxyGosha -> Tunnel Mode 中的 .env 内容粘贴进去
docker compose up -d --build
```

### 第 3 步 — 轻松管理与连接
- **网页面板管理：** 运行 `sudo tunnelgosha link` 获取私密面板地址（`https://ir.yourdomain.ir/<PANEL_KEY>`），随时切换档位、使用 **IP Scanner**、**Auto-DPI** 或 5 阶段诊断。
- **SSH 菜单：** 运行 `sudo tunnelgosha` 打开数字编号菜单，无需死记 Linux 命令。
- **ProxyGosha 实时监控：** 在 **ProxyGosha → ⚡ Tunnel Mode** 中填入 `RELAY_DOMAIN`，顶部状态栏即自动亮起**绿色（已连接）**。

---

## 常用配置项（`.env`）

| 变量名 | 必填 | 默认值 | 说明 |
|---|:---:|---|---|
| `PUBLIC_DOMAIN` | 是 | — | 指向中转 VPS 的域名（`A` 记录，灰云仅 DNS）。 |
| `UPSTREAM_URL` | 是 | — | 您的 **[ProxyGosha](https://github.com/amirmarandidev/ProxyGosha)** Worker HTTPS 地址。 |
| `RELAY_KEY` | 是 | — | 与 ProxyGosha 一致的共享访问密钥。 |
| `PROXY_SECRET` | 否 | — | 来自 ProxyGosha 的 Telegram 密钥（用于生成链接与完整诊断）。 |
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
