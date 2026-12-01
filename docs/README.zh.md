# TunnelGosha — ProxyGosha 官方可选中转伴侣

> **[ProxyGosha](https://github.com/amirmarandidev/ProxyGosha)** 的可选中转工具，可部署在 VPS 或本地运行。无 npm 依赖，内置 IP 与 DNS 扫描器、Auto-DPI 自动测路和私密网页控制面板。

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

## 主要功能

- 🔎 **面板内置 IP 与 DNS 扫描器：** 从 **Clean IP**、**DNS settings** 页面或侧边栏打开 **IP Scanner**，直接从服务器测试 DNS/DoH 解析器或扫描 Cloudflare IP 段；支持按延迟排序（最快/最慢）、单个 IP 草稿预览，或批量勾选最多 32 个纯净 IP / 最多 8 个同族兼容 DNS 服务器，仅在点击保存后生效。
- **独立的出站配置：** 保留默认 WebSocket，可选择直连、普通 SOCKS5/HTTP CONNECT 代理、通过您自行提供的 Xray 使用 VLESS-Reality，或使用您自行提供的 **Aether Core**（`MASQUE`、`MASQUE-in-MASQUE` / `mim`、`gool`、`gool-classic`、`wg`）。DNS、目标 IP 和 TLS ClientHello 分片可单独配置。**Auto-DPI** 会在应用前测试有限的一组线路。
- 🎨 **分区式响应式毛玻璃网页面板（`/<PANEL_KEY>`）：** 提供英语和波斯语支持，包含 7 个侧边栏分区（`Overview`、`Network`、`Clean IP`、`DNS settings`、`TLS fragmentation`、`Relay`、`Outbound connection`）、分区隔离保存、内置 DoH 预设（`Cloudflare`、`Google`、`AdGuard`）、5 阶段诊断以及支持 **Click to Copy** 一键复制捐赠地址的封装页脚。JavaScript 仅用于可选的剪贴板复制。
- ⚡ **与 [ProxyGosha v1.7.0+](https://github.com/amirmarandidev/ProxyGosha) 实时联动：** ProxyGosha 面板顶部状态栏实时显示 TunnelGosha 连通状态（绿色已连接 + 版本与延迟；红色未连接/未配置），并支持一键开关隧道模式。
- 🚀 **配对安装（`--pair=`）与交互菜单：** 从 **ProxyGosha → ⚡ Tunnel Mode** 私密下载配对命令，在 VPS 上设置 Node.js、Caddy 自动 HTTPS、TCP BBR、`sudo tunnelgosha` 菜单及私密网页面板。
- 🔄 **已验证的 GitHub 发布检查与原子更新：** 可在网页面板或使用 `node server.mjs --check-update` / `sudo tunnelgosha update --check` 检查新版本；在 Linux systemd 上使用 `sudo tunnelgosha update` 原子安装（含健康检查、失败回滚与可选的 `--auto-enable` 定时更新）。

---

## 这是什么

通常情况下，**[ProxyGosha](https://github.com/amirmarandidev/ProxyGosha)** 无需任何服务器即可免费使用（`Telegram → Cloudflare 上的 ProxyGosha → Telegram`）。

如果本地运营商严重限速或封锁了直连 Cloudflare 的线路，**TunnelGosha** 可以把您自己的中转 VPS 架在 ProxyGosha 前面作为加密桥梁：

```text
Telegram  ──(HTTPS/WSS :443)──▶  TunnelGosha（您的中转 VPS）  ──(TLS + RELAY_KEY)──▶  ProxyGosha（Cloudflare）  ──▶  Telegram
```

- **外观与普通网站无异：** 浏览器访问中转域名看到的是 ProxyGosha 的伪装商城页面。
- **不会解密聊天内容：** TunnelGosha 转发 Telegram 已加密的传输数据，不改变 Telegram 的加密方式。
- **管理后台严格隔离：** ProxyGosha 彻底屏蔽经由中转链路访问管理面板的请求。
- **一台 VPS 即可：** 默认 WebSocket 不需要第二台 VPS，也不需要 Worker 的 `PROXY_DO`。即使使用可选的普通出站代理、Reality 或 Aether，也可以继续使用不依赖 `PROXY_DO` 的 WebSocket。
- **无 npm 依赖：** 默认线路只需标准 Node.js（`>= 18.18`）。Xray 和 Aether 均为可选项，项目不附带也不下载它们。

---

## 准备工作

1. **已部署好的 [ProxyGosha](https://github.com/amirmarandidev/ProxyGosha) Worker。** 私密下载与新传输方式需要两项目相互兼容的源码构建。
2. **一台能访问 Worker 的中转 VPS（Ubuntu / Debian 或 Docker）。** 独立出站代理、Reality 服务端或 HTTPS 转发节点都不是必需的。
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

确保只有所有者可以读写 `.env`（Unix 权限为 `0600`，其他系统使用等效的访问控制）。系统服务安装后的 `/etc/tunnelgosha/.env` 归 `tunnelgosha` 服务账户所有。

- **网页面板管理：** 私密面板（`https://ir.yourdomain.ir/<PANEL_KEY>`）由 TunnelGosha 直接提供，即使使用 `hop` 也不会通过转发节点。面板提供 CSRF 防护，导航、表单和工具不依赖 JavaScript。唯一的脚本由 CSP nonce 放行，只用于复制到剪贴板；也可手动复制文本。HTML 和诊断结果不会回显已存储的密钥等敏感值。配置 `PROXY_SECRET` 后，在私密终端运行 `node server.mjs --print-link` 导出 Telegram 链接。`sudo tunnelgosha link` 也可显示面板地址和 Telegram 链接；请勿将这些输出写入日志。
- **SSH 菜单：** 运行 `sudo tunnelgosha` 打开数字编号菜单，无需死记 Linux 命令。
- **ProxyGosha 实时监控：** 设置 `RELAY_DOMAIN` 后，经认证的健康检查成功时状态栏才会显示绿色，并可显示 TunnelGosha 上报的活跃传输方式。

---

## 中转传输

- 默认的 `RELAY_TRANSPORT=ws` 将 WebSocket 转发给 Worker，无需 `PROXY_DO`。`auto` 在接受客户端 WebSocket 前按 `h2-mux`、`http-relay`、`ws` 的顺序尝试。已验证缺少的传输方式或标记为 `no-do` 的 `404` 会缓存五分钟；遇到暂时性故障会暂停尝试 30 秒。活动 H2 通道可通过 H1 向同一个 Durable Object 重试，不会新建替代通道。显式选择的传输方式失败时不会切换。
- `h2-mux` 在经 ALPN 协商为 `h2` 的池化 TLS 连接上串行发送上行请求，下行使用长轮询；`http-relay` 通过 HTTPS/1.1 完成同样的工作。这两种方式和 `hop` 都需要将 SQLite Durable Object `PROXY_DO` 绑定到现有 `ProxySessionDO` 类。`SETTINGS_KV` 仅用于保存 Worker 面板设置，可不绑定。转换适用于 Worker 默认的 WebSocket 桥接；`CARRIER=https` 客户端已使用 HTTP，不做转换，但完整的 `hop` 模式会封装这些请求。
- 转换后的 WebSocket 各自维护上行确认与下行游标。只有 Durable Object 与到 Telegram 数据中心的 TCP 连接都仍然存活时，短时网络中断后才能继续；不会恢复已丢失的状态。
- `MAX_TRANSLATED_WS` 默认 `256`，可设为 `1` 到 `1024`，上限不超过 `MAX_WS_CONNS`。活动通道沿用原来的线路配置。请使用两项目相互兼容的完整源码。[技术参考](llms-full.txt)

### 可选 HTTPS 转发节点

`hop` 必须显式选择，不属于 `auto` 的回退选项。默认 `HOP_FULL_PROXY=true`，将公开伪装页、桥接和会话初始化、转换后的 WebSocket 及已有 HTTPS 客户端请求全部封装加密后转发。若较旧的 Worker 只支持封装 WebSocket 转换流量，请设置 `HOP_FULL_PROXY=false`；伪装页、初始化及 HTTPS 客户端请求将经所选出站线路直接发送给 Worker，不经过转发节点，TLS 仍须验证。

- **TunnelGosha 到转发节点：** `RELAY_HOP_URL` 须为固定且严格校验 TLS 的 HTTPS 地址。面板字段只写，留空保留原值。不要在 URL 中放入凭据或片段，并对查询字符串保密。`RELAY_HOP_IP` 优先于 `RELAY_HOP_IPS`（最多 32 个地址）。两者均未设置时，使用所选自定义 DNS 或 DoH，否则使用系统 DNS。Worker 的固定 IP 和地址池不用于选择转发节点地址。
- **转发节点到 Worker：** [参考转发器](../examples/hop-forwarder.mjs) 使用 `HOP_WORKER_URL=https://your-worker.example` 指定固定的 Worker 源站；`HOP_LISTEN_PORT=8081`、`HOP_MAX_REQUESTS=288` 是默认值。HTTP 只监听 `127.0.0.1`。在前面部署 HTTPS，限制来源网络和请求速率，只公开固定的 `POST /envelope` 路由。转发器使用相同的严格 TLS 校验代码和可选的 Worker 出站配置，将二进制正文原样发给 Worker 的 `/_tg_relay/v1/envelope`；它不需要 `RELAY_KEY`，也不是通用代理。
- **限制与信任：** 元数据上限 2 KiB，转换后上行 128 KiB，旧版 HTTP 上传 512 KiB，响应正文 2 MiB，时钟窗口 120 秒。AES-GCM 保护元数据与正文，并将响应绑定到原请求。转发节点能观察封装包的大小及时间，也能在窗口内丢弃或重放。经认证的探测可用加密响应返回时钟、IP 和域名检查的布尔结果，但不返回实际值。管理路由不对中转开放，客户端 HMAC 令牌认证仍然必需。
- **Worker 策略：** `RELAY_DOMAIN` 填写您管理的 TunnelGosha 公网域名，而非转发节点域名。在 `RELAY_IP` 中放行 Worker 实际看到的转发节点出口 IP，而非用于连接 Worker 的纯净目标 IP。仅在旧版直接初始化模式下，还应放行绕过转发节点的线路出口。

## 出站线路

`OUTBOUND_MODE`（`auto`、`direct`、`proxy`、`reality`、`aether`）独立于 `RELAY_TRANSPORT`。默认 `auto` 依次选择已配置的 Reality、Aether、普通代理，最后为直连；选定线路失败后不会自动切换。`proxy` 使用 `UPSTREAM_PROXY`（`socks5://`、`socks5h://` 或 `http://` CONNECT）。普通代理、Reality 和 Aether 均可与 `ws` 搭配，不需要 `PROXY_DO`。

Worker 固定 IP `UPSTREAM_IP`、按连通状况切换的 `UPSTREAM_IPS` 地址池及自定义 DNS/DoH，与 `UPSTREAM_REALITY_CLEAN_IP` 互相独立；后者只固定 Reality 服务器的连接地址。不设 Reality 固定 IP 时，其主机名使用所选自定义 DNS/DoH，否则使用系统 DNS；Worker 地址池不会用于 Reality 服务器。

`UPSTREAM_REALITY_URL` 只接受规定参数范围内的标准 TCP、XHTTP 或 gRPC VLESS-Reality 分享链接。`XRAY_BIN` 是您自行提供并验证的 Xray 可执行文件的绝对路径。`XRAY_SOCKS_PORT` 留空或不设置时，Xray 在应用沙箱中以非 root 子进程运行，使用需要认证的临时回环 SOCKS 端口。在 systemd 安装中指定 `1024` 到 `65535` 的端口会使用 `tunnelgosha-xray.service`；请用 CLI 更新受管链接。

```bash
sudo tunnelgosha reality set [--xray-bin=/absolute/verified/xray] [--socks-port=PORT]
```

URI 只通过终端隐藏输入或私密的 stdin 提供，不要作为命令行参数。省略选项会保留原配置；用 `--socks-port=` 选择子进程模式。`sudo tunnelgosha reality` 的 `test`、`remove`、`status` 子命令可测试线路、移除配置或查看状态，不输出链接。受管模式下，`set` 会先重启 Xray 并测试线路，再重启 TunnelGosha；失败时会尝试恢复原设置及服务状态。TunnelGosha 不会下载 Xray。

`TLS_FRAGMENT_MODE` 独立生效：`tcp` 按间隔写入，`tls-record` 将 ClientHello 拆成有效的 TLS 记录，`both` 组合两者。所有传输方式的应用出站 HTTPS/WSS 连接均遵循此配置，并严格校验证书及主机名。它不修改 Xray 自己的 Reality 握手，不伪造数据包，不执行底层 DPI 失同步，也不需要内核原始套接字权限。

### 可选的 Aether 出站

即使已配置 Reality，也可以用 `OUTBOUND_MODE=aether` 显式选用 Aether。将 `AETHER_BIN` 设为您自行提供并验证的本地可执行文件的绝对路径，且应用或服务账户须可执行该文件。TunnelGosha 不附带也不下载该程序。

- `AETHER_PROTOCOL` 必须为 `masque`（默认）、`masque-h2`、`mim`、`gool`、`gool-classic` 或 `wg`。这些是 Aether 引擎的协议，不是中转传输方式。`UPSTREAM_FAMILY=4`、`6` 或 `auto` 分别向引擎传递 `-4`、`-6` 或 `--dual`。
- `AETHER_SCAN` 可留空，或设为 `turbo`、`balanced`、`thorough`、`stealth`、`ironclad`。`AETHER_NOIZE` 可留空，或设为 `off`、`light`、`firewall`、`balanced`、`gfw`、`aggressive`。留空时由引擎决定。`AETHER_FRAGMENT` 只接受 `true` 或 `false`（默认），独立于 `TLS_FRAGMENT_MODE`。
- `AETHER_PEER` 和 `AETHER_GOOL_PEER` 仅接受字面量 `IPv4:port` 或 `[IPv6]:port`，端口范围为 `1` 至 `65535`，不能填主机名或 URL。`mim` 不支持 `AETHER_PEER`，而 `AETHER_GOOL_PEER` 仅适用于 `gool`。两项都是引擎端点，不是 Worker 固定 IP。

应用仅连接 `127.0.0.1` 上的 `socks5h`。无论 `UPSTREAM_DNS_MODE` 如何设置，Worker 域名均由 Aether 远端解析，除非显式配置 `UPSTREAM_IP`；即使固定 IP，仍严格校验 Worker 的证书和主机名。未设 `RELAY_HOP_IP` 时，Aether 也会远端解析 HTTPS 转发节点的主机名。SOCKS 监听不要求认证，请勿公开绑定或向公网转发端口。`AETHER_SOCKS_PORT` 留空时，应用以非 root 子进程启动引擎，并使用临时回环端口。systemd 安装中，`1024` 至 `65535` 的固定端口用于 `tunnelgosha-aether.service`，请通过 CLI 管理其配置。

`sudo tunnelgosha aether set --aether-bin=/absolute/path/to/verified/aether` 显式选用 Aether，并在线路检查成功后重启 TunnelGosha。省略的选项保留原值；`--socks-port=` 切回子进程模式。`sudo tunnelgosha aether test` 验证到 Worker 的 TLS 路径，`sudo tunnelgosha aether status` 显示状态，`sudo tunnelgosha aether remove` 清除设置并禁用服务，但不删除可执行文件；显式 `aether` 模式会改回 `auto`。TLS 检查不能代替 Telegram 协议往返测试。[完整 CLI 选项](llms-full.txt)

**本地模式：** 在 Windows、Linux 或 macOS 上设置 `MITM_MODE=local` 或使用 `--local-mitm`。使用 `LISTEN_HOST=127.0.0.1`、`LISTEN_PORT=443`（可省略，配置后默认使用 `443`），并选择一个与 Worker 主机名不同的自有 `PUBLIC_DOMAIN`，仅在 `hosts` 中把该确切域名映射到 `127.0.0.1`，不用通配符。`node server.mjs --local-mitm --ca-init` 需使用 OpenSSL 显式初始化；`node server.mjs --local-mitm --ca-print` 只输出公开 CA 证书。信任需在应用或系统中手动添加；不会自动修改代理或信任设置，入站 CA 也不用作上游 TLS 信任。

## 更新

运行 `node server.mjs --check-update`，或在 systemd 安装中运行 `sudo tunnelgosha update --check`，只检查版本，不做安装。默认 `UPDATE_CHECK_ROUTE=direct` 直连 GitHub；`UPDATE_CHECK_ROUTE=outbound` 经选定的出站线路，但不复用 Worker 固定 IP 或地址池。两种方式均校验 TLS。检查设有超时和短期缓存；GitHub 无法访问时，应用启动、面板与流量中转不受影响。

强化隔离的 systemd 安装请使用 **`sudo tunnelgosha update`** 安装新版本；面板不执行系统级安装。独立的 `tunnelgosha-update.timer` 默认禁用，用 `sudo tunnelgosha update --auto-enable` 启用，或用 `sudo tunnelgosha update --auto-disable` 禁用。系统安装更新时直连 GitHub；上述线路选项仅用于检查版本。

更新仅使用官方仓库及固定的 GitHub HTTPS 允许列表，重定向也受限制。安装前重新获取发布元数据，校验已公布的 SHA-256 摘要，并验证发布归档或固定到发布标签所指提交的原始文件，以及版本、文件布局和语法。不降级，也不重复安装当前版本。安装仅支持 Linux，需要 `/usr/bin/python3` 标准库及支持 `renameat2(RENAME_EXCHANGE)` 原子交换目录的文件系统。保留私有 `.env`、CA 数据和受管 systemd 单元。

只有显式运行 `node server.mjs --supervise-updates`，面板才允许安装。此模式仅适用于独立的 Linux 平铺安装：使用专用非 root 账户，应用文件放在同一目录，账户须拥有该目录并能写入该目录及其父目录。不适用于 Git 工作区、Docker 或强化隔离的 systemd 安装。请在 HTTPS 反向代理后使用固定端口的回环 HTTP 监听，不使用原生监听 TLS 或本地 MITM。安装请求受 CSRF 保护。监督进程检查新版本的认证健康响应；启动失败时恢复旧版本并检查其健康状态。[技术条件和限制](llms-full.txt)

---

## 常用配置项（`.env`）

| 变量名 | 必填 | 默认值 | 说明 |
|---|:---:|---|---|
| `PUBLIC_DOMAIN` | 是 | — | 指向中转 VPS 的域名（`A` 记录，灰云仅 DNS）。 |
| `UPSTREAM_URL` | 是 | — | 您的 **[ProxyGosha](https://github.com/amirmarandidev/ProxyGosha)** Worker HTTPS 地址。 |
| `RELAY_KEY` | 是 | — | 与 ProxyGosha 一致的共享访问密钥。 |
| `PROXY_SECRET` | 否 | — | 来自 ProxyGosha 的 Telegram 密钥（用于私密 `--print-link` 导出与完整诊断）。 |
| `PANEL_KEY` | 否 | 仅 `install.sh` 自动生成 | 私密面板路径密钥 `/<PANEL_KEY>`；未设置时面板不启用。 |
| `RELAY_TRANSPORT` | 否 | `ws` | `ws`、`auto`、`h2-mux`、`http-relay` 或 `hop`。 |
| `MAX_TRANSLATED_WS` | 否 | `256` | 并发转换 WebSocket 数量（`1` 至 `1024`，不超过 `MAX_WS_CONNS`）。 |
| `RELAY_HOP_URL` | `hop` 必填 | — | 转发节点的固定 HTTPS 地址，在面板中只写。 |
| `HOP_FULL_PROXY` | 否 | `true` | 封装初始化、HTTPS 客户端请求及转换后的 WebSocket；`false` 用于兼容。 |
| `RELAY_HOP_IP` / `RELAY_HOP_IPS` | 否 | — | 转发节点固定 IP 或最多 32 个地址的池。 |
| `TUNNEL_PROFILE` | 否 | `balanced` | `video`、`balanced` 或 `mobile`。 |
| `UPSTREAM_FAMILY` | 否 | `4` | `4`（仅 IPv4）、`6` 或 `auto`。 |
| `UPSTREAM_IP` / `UPSTREAM_IPS` | 否 | — | Worker 固定 IP 或最多 32 个 Worker 目标地址。 |
| `UPSTREAM_DNS_MODE` | 否 | `system` | `system`、`custom`（`UPSTREAM_DNS`）、`doh`（`UPSTREAM_DOH`）或 `pool`（`UPSTREAM_IPS`）。 |
| `OUTBOUND_MODE` | 否 | `auto` | `auto`、`direct`、`proxy`、`reality` 或 `aether`。 |
| `UPSTREAM_PROXY` | `proxy` 必填 | — | 普通出站代理（`socks5://`、`socks5h://` 或 `http://` CONNECT）。 |
| `UPSTREAM_REALITY_URL` / `UPSTREAM_REALITY_CLEAN_IP` | `reality` 需链接；IP 可选 | — | 私密 VLESS-Reality 链接及 Reality 服务器的可选固定 IP。 |
| `XRAY_BIN` / `XRAY_SOCKS_PORT` | `reality` 需可执行文件；端口可选 | — | 已验证的 Xray 绝对路径；端口留空为子进程，`1024` 至 `65535` 为 systemd 服务。 |
| `AETHER_BIN` / `AETHER_SOCKS_PORT` | 启动 Aether 需可执行文件；端口可选 | — | 已验证的 Aether 绝对路径；端口留空为子进程，`1024` 至 `65535` 为 systemd 服务。 |
| `AETHER_PROTOCOL` / `AETHER_SCAN` / `AETHER_NOIZE` / `AETHER_FRAGMENT` | 否 | `masque` / 引擎默认 / 引擎默认 / `false` | Aether 引擎协议（`masque`、`masque-h2`、`mim`、`gool`、`gool-classic`、`wg`）及可选扫描、Noize 与分片设置。 |
| `AETHER_PEER` / `AETHER_GOOL_PEER` | 否 | — | Aether 引擎直连端点（`IPv4:port` 或 `[IPv6]:port`），独立于 Worker 固定 IP。 |
| `TLS_FRAGMENT_MODE` | 否 | `off` | `off`、`tcp`、`tls-record`、`both`，搭配 `TLS_FRAGMENT_LEN` 和 `TLS_FRAGMENT_DELAY_MS`。 |
| `UPDATE_CHECK_ROUTE` | 否 | `direct` | `direct` 直连 GitHub，`outbound` 经选定的出站线路检查版本。 |

---

## 常见问题排查

**五阶段诊断（Doctor）：** 检查地址解析、严格 TLS 校验下的出站就绪情况、直连 Worker 和认证能力探测、活动线路的桥接和会话及协议往返（应用层 PONG，HTTP 还校验上行确认和下行游标），最后检查时钟、出口与域名。往返测试需要 `PROXY_SECRET`。基线直连失败时，活动线路仍可能正常；Worker 声明支持 H2 不代表该线路的 H2 可用。

**Auto-DPI** 根据 Worker 公布的传输能力和 `PROXY_DO` 绑定状态进行有限次数的测试。缺少 `PROXY_SECRET` 时不能确认会话可用。**Auto-DPI** 和 **IP Scanner** 不会自动修改设置，必须手动保存或应用（CLI 使用 `--apply`）。

| 现象 | 解决方法 |
|---|---|
| 打开域名显示普通网店 | 完全正常，这是伪装页在生效；在网址后加上 `/<PANEL_KEY>` 即可打开面板。 |
| Telegram 卡在“正在连接” | 运行 `sudo tunnelgosha doctor` 定位具体失败环节。 |
| 诊断提示域名指向了 Cloudflare IP | 请在 DNS 中关闭橙色云朵，改为 **DNS-only（灰云）**。 |
| VPS 到 Cloudflare 线路不稳定 | 在面板中打开 **IP Scanner** 或运行 `sudo tunnelgosha auto-dpi` 优选路线。 |

---

## 面板页脚封装

重新生成页脚时，通过标准输入向 `node scripts/seal-footer.mjs` 传入 JSON 对象，包含 `credit` 字符串和 `wallets` 数组；数组各项包含 `label` 与 `address`。用输出的两条声明替换 `src/build-seal.mjs` 中的 `BUILD_SEAL` 和 `BUILD_SEAL_DIGEST`。应用校验摘要，并将摘要与解码后的字节一起绑定到面板 HMAC 密钥。封装只用于混淆，不保证保密或提供发布签名，也不能防止控制源码的人替换内容。

## 免责声明与支持

- 请遵守您 VPS 服务商的服务条款与流量配额；若国际出口完全中断，外部隧道也无法连通。
- 端到端测试使用 Node 回环环境，以 SOCKS 测试端替代真实 Xray 和 Aether，不验证线上 WARP、Cloudflare 边缘节点、Telegram 客户端或 Linux systemd 部署。
- TunnelGosha 与 **[ProxyGosha](https://github.com/amirmarandidev/ProxyGosha)** 均为免费开源项目，欢迎点亮 Star 或捐赠支持：

- **USDT (BEP20):** `0xd593ae9D32bEA690EC62460C54BF3951aFFF7803`
- **USDT (TRC20):** `THaaHzoTwXfUfcrtYTDXRsMmk9qhnXa56M`
