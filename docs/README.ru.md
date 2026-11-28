# TunnelGosha — промежуточный VPS-мост для ProxyGosha

> Официальный опциональный VPS-ретранслятор для **[ProxyGosha](https://github.com/amirmarandidev/ProxyGosha)**. Установка одной строкой, ноль сторонних зависимостей, встроенный сканер IP и DNS, автоподбор обхода DPI и приватная веб-панель.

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
> 🔗 **Сначала установите основной проект:** TunnelGosha работает в связке с **[ProxyGosha](https://github.com/amirmarandidev/ProxyGosha)** (бесплатным Telegram WEB-прокси на Cloudflare Workers). Если он ещё не настроен — сначала пройдите 5-минутную установку там.  
> 📢 **Telegram-канал:** **[t.me/amirdotlog](https://t.me/amirdotlog)** — рабочие домены, обновления и советы.  
> 🔴 **YouTube-канал:** **[youtube.com/@amirmarandidev](https://www.youtube.com/@amirmarandidev)** — видеогайды.

---

## ✨ Что нового в версии 1.2.0 (v1.2.0)

- 🔎 **Встроенный сканер IP и DNS прямо в веб-панели:** Нажмите **IP Scanner** рядом с режимом DNS, чтобы проверить DNS/DoH-резолверы или диапазоны IP Cloudflare прямо с вашего сервера и подставить проверенные адреса в форму одним кликом (применяются только после нажатия **Save**).
- 🛡️ **Гибкий анти-DPI маршрутизатор и Auto-DPI:** Настройте, как сервер выходит к **[ProxyGosha](https://github.com/amirmarandidev/ProxyGosha)** — через свой DNS/SmartDNS, DNS over HTTPS (DoH), пул чистых IP с автопереключением, фрагментацию TLS-рукопожатия (с полной проверкой сертификата) или цепочку через SOCKS5/HTTP-прокси. Команда `sudo tunnelgosha auto-dpi` безопасно сравнивает маршруты перед применением.
- 🎨 **Обновлённая адаптивная Glassmorphism веб-панель (`/<PANEL_KEY>`):** Современный тёмный интерфейс на английском и персидском (без JS, удобно с телефона), переключение профилей (`video` / `balanced` / `mobile`), ссылки для Telegram и 5-этапная диагностика — без разрыва текущих сессий при сохранении.
- ⚡ **Живая синхронизация с [ProxyGosha v1.7.0+](https://github.com/amirmarandidev/ProxyGosha):** Верхняя полоса статуса в ProxyGosha автоматически показывает зелёный статус подключения TunnelGosha (версию, пинг, профиль) и позволяет включать/выключать туннель одним кликом.
- 🚀 **Установка одной строкой (`--pair=`) и меню `sudo tunnelgosha`:** Одна команда из **ProxyGosha → ⚡ Tunnel Mode** сама ставит Node.js, Caddy с авто-HTTPS, TCP BBR и веб-панель.

---

## Что это такое

По умолчанию **[ProxyGosha](https://github.com/amirmarandidev/ProxyGosha)** работает бесплатно **без сервера** (`Telegram → ProxyGosha в Cloudflare → Telegram`).

Но если оператор сильно режет или блокирует прямой доступ к Cloudflare, **TunnelGosha** позволяет поставить ваш собственный промежуточный VPS перед ProxyGosha:

```text
Telegram  ──(HTTPS/WSS :443)──▶  TunnelGosha (Ваш VPS)  ──(TLS + RELAY_KEY)──▶  ProxyGosha (Cloudflare)  ──▶  Telegram
```

- **Выглядит как обычный сайт:** браузер видит ту же страницу-маскировку от ProxyGosha.
- **Не может читать переписку:** Telegram шифрует трафик сквозным шифрованием, ретранслятор передаёт только шифротекст.
- **Админ-панель защищена:** ProxyGosha полностью блокирует доступ к админским маршрутам через туннель.
- **Ноль внешних пакетов:** только стандартный Node.js (`>= 18.18`).

---

## Перед началом

1. **Настроенный [ProxyGosha](https://github.com/amirmarandidev/ProxyGosha) на Cloudflare (`v1.6.0+`, лучше `v1.7.0+`).**
2. **VPS (Ubuntu / Debian или Docker)** с выходом к Cloudflare.
3. **Домен, направленный на IP вашего VPS (обязательно):** официальный Telegram WEB Proxy не принимает голый IP и требует валидный HTTPS на порту `443`. Создайте `A`-запись в режиме **DNS-only (серое облако)** и откройте порты `80` и `443`.

---

## Установка — три простых шага

### Шаг 1 — Скопируйте команду из ProxyGosha
1. Откройте панель **[ProxyGosha](https://github.com/amirmarandidev/ProxyGosha)** (`https://your-cf-domain.com/<ADMIN_KEY>`).
2. Нажмите **⚡ Tunnel Mode** в верхней панели.
3. Скопируйте **однострочную команду установки (`--pair=...`)**.

### Шаг 2 — Запустите на VPS

**Быстрый способ (одной строкой на Ubuntu / Debian):**
```bash
curl -fsSL https://raw.githubusercontent.com/amirmarandidev/TunnelGosha/main/install.sh | sudo bash -s -- --pair=<YOUR_PAIR_TOKEN>
```

**Или через Docker Compose:**
```bash
git clone https://github.com/amirmarandidev/TunnelGosha.git
cd TunnelGosha && cp .env.example .env
# Вставьте готовый .env из ProxyGosha -> Tunnel Mode
docker compose up -d --build
```

### Шаг 3 — Управление без знания Linux
- **Веб-панель:** выполните `sudo tunnelgosha link`, чтобы получить приватную ссылку `https://ir.yourdomain.ir/<PANEL_KEY>` — там доступны профили, **IP Scanner**, **Auto-DPI** и **5-этапный Doctor**.
- **Интерактивное меню:** введите `sudo tunnelgosha` в SSH.
- **Живой статус в ProxyGosha:** укажите ваш домен в `RELAY_DOMAIN` в **ProxyGosha → ⚡ Tunnel Mode**, чтобы верхняя карточка в ProxyGosha стала **зелёной (Подключено)**.

---

## Краткий справочник настроек (`.env`)

| Переменная | Обязательно | По умолчанию | Назначение |
|---|:---:|---|---|
| `PUBLIC_DOMAIN` | Да | — | Домен вашего VPS (`A`-запись, серое облако / DNS-only). |
| `UPSTREAM_URL` | Да | — | HTTPS-адрес вашего Worker **[ProxyGosha](https://github.com/amirmarandidev/ProxyGosha)**. |
| `RELAY_KEY` | Да | — | Общий секретный ключ (совпадает с `RELAY_KEY` в ProxyGosha). |
| `PROXY_SECRET` | Нет | — | Секрет Telegram из ProxyGosha (для ссылок и полной диагностики). |
| `PANEL_KEY` | Нет | *(авто)* | Секретный путь для веб-панели `/<PANEL_KEY>`. |
| `TUNNEL_PROFILE` | Нет | `balanced` | `video`, `balanced` или `mobile`. |
| `UPSTREAM_FAMILY` | Нет | `4` | `4` (только IPv4), `6` или `auto`. |
| `UPSTREAM_DNS_MODE` | Нет | `system` | `system`, `custom`, `doh` или `pool` (список чистых IP). |
| `TLS_FRAGMENT_MODE` | Нет | `off` | Фрагментация TLS (`off`, `tcp`, `tls-record`, `both`). |
| `UPSTREAM_PROXY` | Нет | — | Опциональный исходящий прокси (`socks5://`, `socks5h://`, `http://`). |

---

## Быстрое решение проблем

| Что происходит | Что делать |
|---|---|
| По домену открывается обычный магазин | Всё правильно! Это маскировка ProxyGosha. Для панели добавьте `/<PANEL_KEY>`. |
| Telegram завис на «Подключение…» | Запустите `sudo tunnelgosha doctor` — он точно покажет этап сбоя. |
| Doctor пишет, что DNS ведёт на Cloudflare | Выключите оранжевое облако в DNS (переключите на **DNS-only / серое облако**). |
| VPS плохо соединяется с Cloudflare | Откройте **IP Scanner** в панели или выполните `sudo tunnelgosha auto-dpi`. |

---

## Отказ от ответственности

- Проверьте условия и лимиты трафика вашего хостинг-провайдера.
- При полном отключении международного интернета внешний туннель работать не сможет.
- Проект предназначен для образовательных целей и личного использования.

---

## Поддержка

TunnelGosha и **[ProxyGosha](https://github.com/amirmarandidev/ProxyGosha)** бесплатны и с открытым исходным кодом. Поддержите проект звёздочкой или донатом:

- **USDT (BEP20):** `0xd593ae9D32bEA690EC62460C54BF3951aFFF7803`
- **USDT (TRC20):** `THaaHzoTwXfUfcrtYTDXRsMmk9qhnXa56M`
