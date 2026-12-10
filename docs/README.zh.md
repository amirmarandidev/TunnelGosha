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
  <a href="llms.txt"><b>llms.txt</b></a> •
  <a href="llms-full.txt"><b>技术参考</b></a>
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
- **独立的出站配置：** 保留默认 WebSocket，可选择直连、普通 SOCKS5/HTTP CONNECT 代理、通过 Xray 使用 VLESS-Reality，或使用 **Aether Core**。面板可在不启用线路的情况下进行测试，也支持扫描 Aether 端点和可选的 WARP 注册。DNS、目标 IP 和 TLS ClientHello 分片可单独配置。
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
- **无 npm 依赖：** 默认线路只需标准 Node.js（`>= 18.18`）。Xray 和 Aether 均为可选项，不随项目附带，也不会自动安装。

---

## 准备工作

1. **已部署好的 [ProxyGosha](https://github.com/amirmarandidev/ProxyGosha) Worker：** 配好 `ADMIN_KEY` 与自定义域名（建议免费绑定 `SETTINGS_KV` 以实时开关隧道），使用两项目版本兼容的源码构建。默认 `ws` 传输不需要 `PROXY_DO`。
2. **一台能访问 Worker 的中转 VPS（Ubuntu / Debian 或 Docker）：** 放行 TCP `80` 和 `443` 端口（`sudo ufw allow 22,80,443/tcp`）。独立出站代理、Reality 服务端、Aether Core 或 HTTPS 转发节点均为可选项。
3. **指向该 VPS IP 的独立域名/子域名（必需）：** 官方 Telegram WEB 代理不接受裸 IP，要求 `443` 端口具备有效 HTTPS 证书——添加 **`A` 记录**并保持 **仅 DNS（灰色云朵，切勿开启橙色代理）**，并用 `getent ahostsv4 ir.yourdomain.ir` 确认解析到的是您的 VPS IP 而非 Cloudflare IP。

---

## 从零到百完整部署教程（0 到 100）

> 查看包含安装器全部 7 步交互说明、7 个面板分区表格、`sudo tunnelgosha` 完整菜单及抗封锁升级阶梯的详尽版指南，请阅读 [英文主文档](../README.md) 或 [波斯语指南](README.fa.md)。

### 第 1 步 — 从 ProxyGosha 导出配对设置
1. 从可直连 Cloudflare 的网络打开 **[ProxyGosha](https://github.com/amirmarandidev/ProxyGosha)** 管理面板（`https://your-cf-domain.com/<ADMIN_KEY>`，管理路由不可经由中转链路访问）。
2. 点击顶部的 **⚡ Tunnel Mode**。
3. 下载 **TunnelGosha `.env`** *(更推荐，避免令牌出现在命令行历史或进程列表中)* 或 **配对命令（`--pair=...`）**。妥善保管这些私密文件，不要写入日志或提交到 Git。

### 第 2 步 — 在中转 VPS 上安装并运行
- **方式 A1 — 使用私密 `.env` 安装（推荐，Ubuntu / Debian）：**
```bash
git clone https://github.com/amirmarandidev/TunnelGosha.git
cd TunnelGosha
# 将下载的 tunnelgosha.env 保存为 .env，并核对 PUBLIC_DOMAIN
chmod 600 .env
sudo bash install.sh --from-env
```
- **方式 A2 — 一键配对安装（`--pair=`，最快）：**
```bash
git clone https://github.com/amirmarandidev/TunnelGosha.git
cd TunnelGosha
sudo bash install.sh --pair=<YOUR_PAIR_TOKEN>
```
*(不带参数运行 `sudo bash install.sh` 可进入逐步交互式配置；支持 `--domain=`、`--profile=video|balanced|mobile`、`--family=4|6|auto`、`--bbr`/`--no-bbr`、`--reset`，自动部署 Node.js 22、禁用 HTTP/3 的 Caddy Auto-HTTPS 及加固版 `tunnelgosha` 系统服务。)*

- **方式 B — Docker Compose：**
```bash
git clone https://github.com/amirmarandidev/TunnelGosha.git
cd TunnelGosha && cp .env.example .env
# 填入从 ProxyGosha 私密下载的 .env 设置
chmod 600 .env
docker compose up -d --build
```

- **方式 C — 手动运行（`node server.mjs` 搭配 Caddy 或 Nginx）：** 复制 `.env.example` 为 `.env`，填写 `PUBLIC_DOMAIN`、`UPSTREAM_URL` 与 `RELAY_KEY`，运行 `node server.mjs` 并将 [Caddy](../examples/Caddyfile.example) 或 [Nginx](../examples/nginx.conf.example) 反向代理至 `127.0.0.1:8080`。

### 第 3 步 — 在 ProxyGosha 回填联动、诊断与连接
确保只有所有者可以读写 `.env`（Unix 权限为 `0600`，其他系统使用等效的访问控制）。系统服务安装后的 `/etc/tunnelgosha/.env` 归 `tunnelgosha` 服务账户所有。

1. **获取私密链接与出口 IP：** 在私密终端执行 `sudo tunnelgosha link` 获取 `tg://webproxy` 链接（装有 `qrencode` 时同步输出二维码）与网页面板地址（`https://ir.yourdomain.ir/<PANEL_KEY>` 或 `?lang=fa`），执行 `sudo tunnelgosha ips` 查看用于 Worker `RELAY_IP` 的出口 IP（手动运行可使用 `node server.mjs --print-link`）。请勿记录输出内容。
2. **在 ProxyGosha 完成回填联动：** 回到 **ProxyGosha → ⚡ Tunnel Mode**，填入 `RELAY_DOMAIN`（可选填 `RELAY_IP`），开启绿色 Tunnel Mode 开关并等待顶部状态栏变为绿色 **Connected**（显示版本、延迟和上报的活跃传输方式）。
3. **诊断与日常管理：** 运行 `sudo tunnelgosha doctor` 进行 5 阶段诊断，访问无需 JavaScript 的网页面板（`?section=overview|network|clean|dns|fragment|relay|outbound` 及 `?scanner=1` 扫描器），或随时运行 `sudo tunnelgosha` 打开数字编号交互菜单。

> 若中转 VPS 访问 Cloudflare 本身受阻：可在面板使用 **IP Scanner** 筛选纯净 IP 与 DoH，开启 `TLS fragmentation` 与 `Auto-DPI`，切换到无需 `PROXY_DO` 的 **Proxy / Reality / Aether Core（内置抗 DPI 注册 Get WARP keys）**，或在绑定 `PROXY_DO` 后启用 `h2-mux`、`http-relay` 或加密 `hop`。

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

`OUTBOUND_MODE` 独立于 `RELAY_TRANSPORT`。默认 `auto` 按 **Reality > Aether > Proxy > Direct** 的优先级选择第一个已配置的线路。选定线路失败时不会静默回退。所有出站模式都可搭配 `ws`，不需要 `PROXY_DO`。

### 出站配置面板

在 `https://ir.yourdomain.ir/<PANEL_KEY>?section=outbound` 的私密面板中打开 **Outbound connection**。**Automatic**、**Direct**、**Proxy**、**Reality** 和 **Aether Core** 标签页均通过 GET 链接导航，不依赖 JavaScript；打开标签页不会启用线路。Automatic 显示优先级、就绪状态和当前线路。即使没有可执行文件，也会显示 Aether 标签页。

- **Test Active Outbound** 测试当前线路，其他标签页的 **Test** 则测试各自的线路，可使用尚未保存的表单配置。成功表示已验证到所测 Worker 或 HTTPS 转发节点的 TLS，不代表 Telegram 协议往返成功。测试不会保存设置、切换线路或重启受管服务；受管线路使用已保存的监听端口。要验证协议往返，请配置 `PROXY_SECRET` 后运行 **Doctor**。
- **Save settings** 保存配置但不改变 `OUTBOUND_MODE`。如果该配置已启用或在 `auto` 下取得优先权，保存可能影响新连接。使用 **Use this route** 或 **Save and use** 显式启用线路。**Discard draft** 返回同一标签页的已保存配置；离开面板也不会保存草稿。现有会话可沿原线路结束。
- **Direct** 显示当前设置并提供 **DNS settings**、**Clean IP** 和 **TLS fragmentation** 跳转。`UPSTREAM_IP` 优先于系统 DNS、自定义 DNS、DoH 或 Worker 的 `UPSTREAM_IPS` 地址池。`TLS_FRAGMENT_MODE=off|tcp|tls-record|both` 独立生效，不关闭应用层 TLS 证书与主机名检查，也不改变 Xray 自身的握手。
- **Proxy** 分项填写协议（`socks5://`、`socks5h://` 或 `http://` CONNECT）、主机、端口及可选的用户名和密码。粘贴的 URL (`UPSTREAM_PROXY`) 优先于分项设置；URL 和凭据只写。相同端点可将凭据留空以保留原值；更换端点时重新输入或选择 **Use no authentication**。用 **Remove saved proxy** 清除配置。`socks5h` 和 CONNECT 仅在使用系统 DNS 且没有固定 IP 时由代理解析 Worker 主机名。

### Reality 与 Xray

填写服务器地址和端口、UUID、Flow（`none`，或仅用于 TCP 的 `xtls-rprx-vision`）、传输协议、SNI、uTLS 指纹、公钥 (`pbk`)、可选的短 ID (`sid`) 和 SpiderX (`spx`)。TCP 不使用额外标头；XHTTP 可设置路径、可选主机和 `auto|packet-up|stream-up|stream-one` 模式；gRPC 可设置服务名、可选 Authority 和 `gun|multi` 模式。支持 `chrome`、`firefox`、`safari`、`ios`、`android`、`edge`、`360`、`qq`、`random`、`randomized` 指纹。

完整链接、UUID、公钥和短 ID 均为只写。**Import as draft** 验证 `vless://` 链接并创建私密的服务端草稿，不保存或启用。敏感字段留空可保留已保存或导入的值，也可单独清空短 ID 或整个 Reality 配置。**Export vless:// link** 通过受 CSRF 保护的 POST，将有效草稿或已保存配置作为私密纯文本附件下载，不在 HTML 中显示链接。`UPSTREAM_REALITY_CLEAN_IP` 仅固定 Reality 的拨号地址，不改变其身份或 Worker 的目标地址。不设置时使用所选自定义 DNS/DoH 或系统 DNS，而非 Worker 地址池。

`XRAY_BIN` 为已验证可执行文件的绝对路径。`XRAY_SOCKS_PORT` 留空时，Xray 以非 root 子进程运行，使用需要认证的临时回环 SOCKS 端口。在 systemd 安装中，`1024` 至 `65535` 的端口由 `tunnelgosha-xray.service` 管理。已安装的二进制路径和受管配置须用 CLI 修改；子进程的配置仍可在面板中调整。

```bash
sudo tunnelgosha reality set --xray-bin=/usr/local/bin/xray --socks-port=1080
sudo tunnelgosha reality test
```

用 `--clean-ip=IP` 固定端点地址，`--clean-ip=` 清空固定地址，`--socks-port=` 切换到子进程。URI 只通过终端隐藏输入或私密 stdin 提供，不要将它作为命令行参数。`set` 显式选用 Reality；受管模式先重启并测试 Xray，再重启 TunnelGosha，失败时尝试回滚。`status` 不输出链接，`remove` 清除配置但不删除可执行文件。

### Aether Core

`AETHER_BIN` 为已验证可执行文件的绝对路径。`AETHER_SOCKS_PORT` 留空时使用非 root 子进程及临时回环端口；systemd 安装的 `1024` 至 `65535` 固定端口由 `tunnelgosha-aether.service` 管理。已安装的二进制路径和受管配置须用 CLI 修改，子进程配置仍可在面板中调整。`127.0.0.1` 上的 SOCKS5h 不要求认证，不要向外网公开。Aether 远端解析 Worker 和转发节点的主机名，除非设置相应的 `UPSTREAM_IP` 或 `RELAY_HOP_IP`；应用仍严格校验 TLS。

- **CLI 样式：** `AETHER_CLI_STYLE=auto|pattng|cluvex`。TunnelGosha 读取已配置引擎的 `--help`，核对支持的参数。默认的 IPv4 MASQUE 使用兼容参数 `--masque -4` 或 `--protocol masque --ip v4`，并使用私密配置、回环监听、HTTP/3、TLS 校验和 `balanced` 扫描。不支持的选项不会被静默替换。
- **协议和端点：** `AETHER_PROTOCOL=masque|masque-h2|mim|gool|gool-classic|wg`（默认 `masque`）是引擎协议，不是中转传输方式。`UPSTREAM_FAMILY=4|6|auto` 分别选择 IPv4、IPv6 或双栈。`AETHER_PEER` 是引擎端点，不是 Worker 固定 IP；`AETHER_GOOL_PEER` 仅用于 `gool` 的内层对端。两者都使用 `IPv4:port` 或 `[IPv6]:port`；固定外层端点需有该协议对应的受支持参数。
- **扫描、混淆和重连：** `AETHER_SCAN=default|turbo|balanced|thorough|stealth|ironclad`；`default` 使用 `balanced`，Cluvex 在帮助中声明 `verified` 时将 `stealth` 映射为 `verified`。`AETHER_NOIZE=auto|off|light|firewall|balanced|gfw|aggressive`；`auto` 使用引擎默认行为。`AETHER_FRAGMENT=false|true` 控制引擎分片，而不是应用的 TLS 分片；`AETHER_QUICK_RECONNECT=false|true` 控制快速重连。
- **出口节点：** `AETHER_EXIT_NODE=freedom|psiphon|tor|custom`，`AETHER_PSIPHON=off|auto|US|DE|NL|GB|FR|CA|JP|SG`，`AETHER_TOR=false|true`。`AETHER_DIAL_MODE` 留空或用 `oob.0`，`AETHER_FINALMASK` 留空或填通过校验的、有大小限制的 JSON 对象。原版 Cluvex 和 PattN/PattNG Aether 不提供自定义出口、`dialMode` 或 `finalMask` 的原生参数，PattN 图形界面为此使用 Xray。未声明的参数不会传给引擎，不支持的配置会被拒绝。
- **命令预览和端点扫描：** 通过受 CSRF 保护的 POST 更新预览，不显示密钥、私密状态路径或原始掩码。有兼容引擎且已完成 WARP 注册时，端点扫描通过隔离的原生子进程校验 Cloudflare WARP trace。MASQUE 的备用检测只能验证 Cloudflare TLS 证书、主机名和 ALPN `h2`，不验证 WARP、QUIC 或 UDP；WireGuard 不接受 TCP 检测结果。扫描到的地址和端口只是未保存的草稿。

```bash
sudo tunnelgosha aether set --aether-bin=/usr/local/bin/aether --cli-style=auto --socks-port=
sudo tunnelgosha aether test
sudo tunnelgosha aether status
```

`set` 显式选用 Aether，测试线路后重启 TunnelGosha。`sudo tunnelgosha aether remove` 清除线路配置并禁用受管服务，但保留可执行文件和 WARP 注册。[完整 CLI 选项](llms-full.txt)

### WARP 注册与引擎安装

**Get WARP keys** 只连接 `api.cloudflareclient.com`，严格校验 TLS 证书与主机名。默认直连使用内置 DoH 解析和自动抗 DPI TLS ClientHello 分片，仅在最后手段才回退至用户固定的池 IP；也可通过当前启用的出站线路。WireGuard X25519 和 MASQUE P-256 使用独立身份，默认保存在 `ENV_FILE` 旁仅所有者可访问的 `.aether` 目录。若覆盖 `AETHER_STATE_DIR`，必须使用私密目录的绝对路径。状态徽标只显示非敏感信息，不包含密钥或令牌。

普通 WARP 留空即可。Zero Trust 用户需在浏览器中使用有权注册的账户登录 `https://<team>.cloudflareaccess.com/warp`，提供团队标识和 WARP 应用回调 `token` 中短期有效的 Access 注册 JWT；仅有团队名不够。团队身份仅支持 `wg`、`masque` 和 `masque-h2`，不会在嵌套隧道中回退为个人身份。个人 WARP+ 许可证为可选项，不得和团队注册同时使用。JWT 和许可证均不保存。

```bash
sudo tunnelgosha aether get-warp-keys --via=direct
```

使用 `--via=outbound` 经过当前出站线路。按团队标识、JWT、许可证的顺序在隐藏提示中输入，也可通过私密 stdin 提供 0 至 3 行；前面为空而后面有值时保留空行。**Clear WARP keys** 或 `sudo tunnelgosha aether clear-warp-keys` 只清除本地注册。受管 Aether 在注册或清除后须执行 `sudo systemctl restart tunnelgosha-aether.service`；现有会话可能沿用旧身份直到结束。

```bash
sudo tunnelgosha reality install-core --file=/path/to/asset --sha256="$TRUSTED_SHA256"
sudo tunnelgosha aether install-core --file=/path/to/asset --sha256="$TRUSTED_SHA256"
```

提供可信的本地可执行文件或归档（`--file=-` 可从 stdin 读取），以及可信来源的 SHA-256。CLI 也可通过 `--url=` 显式下载允许列表中的固定版本 GitHub 发布资源。打开归档前先校验暂存副本；仅在 `/usr/local/bin/` 安装权限为 `0755` 的引擎可执行文件。下一步将打印的路径用于 `set`。安装本身不会激活线路或重启服务，面板不能下载安装引擎。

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
| `AETHER_STATE_DIR` / `AETHER_CLI_STYLE` | 否 | `ENV_FILE` 旁的 `.aether` / `auto` | 私密注册状态目录（自定义路径必须是绝对路径）；CLI 样式为 `auto`、`pattng` 或 `cluvex`。 |
| `AETHER_PROTOCOL` / `AETHER_SCAN` / `AETHER_NOIZE` / `AETHER_FRAGMENT` | 否 | `masque` / `default` / `auto` / `false` | Aether 引擎协议、扫描、混淆和分片。 |
| `AETHER_PEER` / `AETHER_GOOL_PEER` | 否 | — | Aether 引擎直连端点（`IPv4:port` 或 `[IPv6]:port`），独立于 Worker 固定 IP。 |
| `AETHER_QUICK_RECONNECT` / `AETHER_EXIT_NODE` / `AETHER_PSIPHON` / `AETHER_TOR` | 否 | `false` / `freedom` / `off` / `false` | 取决于引擎支持的重连和出口链式配置。 |
| `AETHER_DIAL_MODE` / `AETHER_FINALMASK` | 否 | 留空 / 留空 | `oob.0` 或有限大小的 JSON 掩码；原版 Aether 没有相应原生参数。 |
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
