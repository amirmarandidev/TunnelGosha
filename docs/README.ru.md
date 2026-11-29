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
- 🎨 **Обновлённая адаптивная веб-панель (`/<PANEL_KEY>`):** Настройки и диагностика на английском и персидском без JavaScript, со сменой профилей (`video` / `balanced` / `mobile`) и 5-этапной проверкой.
- ⚡ **Живая синхронизация с [ProxyGosha v1.7.0+](https://github.com/amirmarandidev/ProxyGosha):** Верхняя полоса статуса в ProxyGosha автоматически показывает зелёный статус подключения TunnelGosha (версию, пинг, профиль) и позволяет включать/выключать туннель одним кликом.
- 🚀 **Установка командой сопряжения (`--pair=`) и меню `sudo tunnelgosha`:** Закрытая команда из **ProxyGosha → ⚡ Tunnel Mode** настраивает Node.js, Caddy с авто-HTTPS, TCP BBR и веб-панель.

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

1. **Настроенный [ProxyGosha](https://github.com/amirmarandidev/ProxyGosha) на Cloudflare.** Для приватных файлов и новых транспортов нужны совместимые исходные сборки.
2. **VPS (Ubuntu / Debian или Docker)** с выходом к Cloudflare.
3. **Домен, направленный на IP вашего VPS (обязательно):** официальный Telegram WEB Proxy не принимает голый IP и требует валидный HTTPS на порту `443`. Создайте `A`-запись в режиме **DNS-only (серое облако)** и откройте порты `80` и `443`.

---

## Установка — три простых шага

### Шаг 1 — Экспортируйте настройки сопряжения из ProxyGosha
1. Откройте панель **[ProxyGosha](https://github.com/amirmarandidev/ProxyGosha)** (`https://your-cf-domain.com/<ADMIN_KEY>`).
2. Нажмите **⚡ Tunnel Mode** в верхней панели.
3. Скачайте **команду сопряжения (`--pair=...`)** или **файл `.env` для TunnelGosha**. Не публикуйте скачанные данные и не сохраняйте их в журнал.

### Шаг 2 — Запустите на VPS

**В каталоге исходников TunnelGosha на Ubuntu или Debian выполните скачанную команду:**
```bash
sudo bash install.sh --pair=<YOUR_PAIR_TOKEN>
```

**Или через Docker Compose:**
```bash
git clone https://github.com/amirmarandidev/TunnelGosha.git
cd TunnelGosha && cp .env.example .env
# Примените параметры из приватного файла .env, скачанного в ProxyGosha
docker compose up -d --build
```

### Шаг 3 — Управление без знания Linux
- **Веб-панель:** используйте закрытую панель (`https://ir.yourdomain.ir/<PANEL_KEY>`) для настроек и диагностики. Готовая ссылка Telegram в панели не отображается. Задав `PROXY_SECRET`, выполните `node server.mjs --print-link` в приватном терминале. Команда `sudo tunnelgosha link` тоже может показать ссылку Telegram вместе с адресом панели; не записывайте вывод этих команд в журнал.
- **Интерактивное меню:** введите `sudo tunnelgosha` в SSH.
- **Живой статус в ProxyGosha:** укажите домен в `RELAY_DOMAIN`. Индикатор загорается зелёным после успешной проверки с аутентификацией; он может показывать активные транспорты, о которых сообщил TunnelGosha.

---

## Транспорты ретрансляции и локальный режим

- `RELAY_TRANSPORT=ws` по умолчанию передаёт WebSocket на Worker. До принятия клиентского WebSocket режим `auto` пробует `h2-mux`, затем `http-relay` и `ws`. При сбое H2-запроса активный канал в `auto` может продолжиться через H1 на том же Durable Object. Явно выбранные транспорты не переключаются при сбое.
- `h2-mux` использует пул TLS-соединений с ALPN `h2`, `http-relay` работает по HTTPS/1.1. В обоих случаях запросы на отправку идут последовательно, а получение данных использует длинные опросы, без дуплексного запроса к Worker. Для этих режимов и `hop` нужен SQLite Durable Object `PROXY_DO` на существующем классе `ProxySessionDO`; `SETTINGS_KV` опционален и служит только для сохранения настроек панели Worker. Для преобразования нужен обычный WebSocket-мост Worker. При `CARRIER=https` клиент уже использует HTTP, и преобразования нет.
- У каждого преобразованного WebSocket свои подтверждения отправки и курсор получения. Краткий обрыв можно пережить только пока живы Durable Object и TCP-соединение с дата-центром Telegram; потерянное состояние не восстанавливается.
- `hop` выбирается явно. Фиксированный HTTPS-адрес `RELAY_HOP_URL` должен передать двоичное тело `POST` без изменений на `/_tg_relay/v1/envelope` вашего Worker и вернуть его статус, тело и `Content-Type` как есть, без перенаправлений и динамического назначения. Не передавайте посреднику `RELAY_KEY`: AES-GCM защищает данные запроса и связывает аутентифицированный ответ с запросом. Для запуска сессии всё равно нужен прямой TLS к ProxyGosha. При включённом `RELAY_IP` разрешите фактические исходящие адреса TunnelGosha и посредника.
- Панель TunnelGosha без JavaScript и с защитой CSRF позволяет выбрать транспорт; `RELAY_HOP_URL` доступен только для записи, без учётных данных в URL, а параметры запроса должны оставаться закрытыми. Открытые каналы сохраняют прежний маршрут. Отдельный JSON-ответ Worker с аутентификацией перечисляет режимы, но не подтверждает готовность H2. Используйте совместимые исходные версии обеих программ. Сквозная проверка прошла на loopback в Node, не на узлах Cloudflare. **Auto-DPI** и **IP Scanner** не меняют настройки без явного сохранения или применения. [Технический справочник](llms-full.txt)

**Локальный режим:** на Windows, Linux или macOS задайте `MITM_MODE=local` или `--local-mitm`, `LISTEN_HOST=127.0.0.1` и `LISTEN_PORT=443` (локальное значение по умолчанию). Укажите один точный `PUBLIC_DOMAIN` в вашем владении, отличный от имени Worker. В `hosts` направьте только это имя на `127.0.0.1`. Явная команда `node server.mjs --local-mitm --ca-init` требует OpenSSL; `node server.mjs --local-mitm --ca-print` выводит только открытый сертификат CA. Доверие добавляется вручную в приложении или ОС. Режим не меняет настройки прокси и доверия автоматически и не использует локальный CA для исходящего TLS.

---

## Краткий справочник настроек (`.env`)

| Переменная | Обязательно | По умолчанию | Назначение |
|---|:---:|---|---|
| `PUBLIC_DOMAIN` | Да | — | Домен вашего VPS (`A`-запись, серое облако / DNS-only). |
| `UPSTREAM_URL` | Да | — | HTTPS-адрес вашего Worker **[ProxyGosha](https://github.com/amirmarandidev/ProxyGosha)**. |
| `RELAY_KEY` | Да | — | Общий секретный ключ (совпадает с `RELAY_KEY` в ProxyGosha). |
| `PROXY_SECRET` | Нет | — | Секрет Telegram из ProxyGosha (для приватного `--print-link` и полной диагностики). |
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
