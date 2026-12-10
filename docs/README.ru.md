# TunnelGosha — промежуточный VPS-мост для ProxyGosha

> Необязательный ретранслятор для **[ProxyGosha](https://github.com/amirmarandidev/ProxyGosha)**, работающий на VPS или локально. Без пакетов npm, со сканером IP и DNS, проверкой маршрутов Auto-DPI и закрытой веб-панелью.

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
  <a href="llms-full.txt"><b>Технический справочник</b></a>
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

## Основные возможности

- 🔎 **Встроенный сканер IP и DNS прямо в веб-панели:** Запускайте **IP Scanner** со страниц **Clean IP**, **DNS settings** или из бокового меню для проверки DNS/DoH и диапазонов Cloudflare прямо с вашего сервера. Доступна сортировка по задержке (`Fastest`/`Slowest`), черновик одного чистого IP и выбор до 32 чистых IP или до 8 совместимых DNS — изменения вступают в силу только после **Save**.
- **Независимый выбор исходящего маршрута:** Оставьте WebSocket по умолчанию и подключайтесь напрямую, через SOCKS5/HTTP CONNECT, через VLESS-Reality на Xray или через **Aether Core**. В панели можно проверить маршрут без его активации, просканировать конечные точки Aether и зарегистрировать WARP. DNS, IP назначения и фрагментация TLS ClientHello настраиваются отдельно.
- 🎨 **Разделённая адаптивная веб-панель (`/<PANEL_KEY>`):** На английском и персидском, с боковой навигацией по 7 разделам (`Overview`, `Network`, `Clean IP`, `DNS settings`, `TLS fragmentation`, `Relay`, `Outbound connection`), изолированным сохранением каждого раздела, готовыми пресетами DoH (`Cloudflare`, `Google`, `AdGuard`), 5-этапной проверкой и запечатанным подвалом с копированием адресов в один клик (**Click to Copy**). JavaScript используется только для необязательного копирования в буфер обмена.
- ⚡ **Живая синхронизация с [ProxyGosha v1.7.0+](https://github.com/amirmarandidev/ProxyGosha):** Верхняя полоса статуса в ProxyGosha автоматически показывает зелёный статус подключения TunnelGosha (версию, пинг, профиль) и позволяет включать/выключать туннель одним кликом.
- 🚀 **Установка командой сопряжения (`--pair=`) и меню `sudo tunnelgosha`:** Закрытая команда из **ProxyGosha → ⚡ Tunnel Mode** настраивает Node.js, Caddy с авто-HTTPS, TCP BBR и веб-панель.
- 🔄 **Проверка и атомарные обновления с GitHub:** Проверяйте официальные релизы из панели или командами `node server.mjs --check-update` / `sudo tunnelgosha update --check` и применяйте проверенные обновления атомарно на Linux systemd через `sudo tunnelgosha update` (с проверкой работоспособности, откатом при ошибке и необязательным таймером `--auto-enable`).

---

## Что это такое

По умолчанию **[ProxyGosha](https://github.com/amirmarandidev/ProxyGosha)** работает бесплатно **без сервера** (`Telegram → ProxyGosha в Cloudflare → Telegram`).

Но если оператор сильно режет или блокирует прямой доступ к Cloudflare, **TunnelGosha** позволяет поставить ваш собственный промежуточный VPS перед ProxyGosha:

```text
Telegram  ──(HTTPS/WSS :443)──▶  TunnelGosha (Ваш VPS)  ──(TLS + RELAY_KEY)──▶  ProxyGosha (Cloudflare)  ──▶  Telegram
```

- **Выглядит как обычный сайт:** браузер видит ту же страницу-маскировку от ProxyGosha.
- **Не расшифровывает переписку:** ретранслятор передаёт зашифрованные данные транспортного протокола Telegram и не меняет его схему шифрования.
- **Админ-панель защищена:** ProxyGosha полностью блокирует доступ к админским маршрутам через туннель.
- **Достаточно одного VPS:** WebSocket по умолчанию не требует второго VPS или привязки `PROXY_DO` на Worker. Обычный исходящий прокси, Reality и Aether работают с этим же транспортом без `PROXY_DO`.
- **Без пакетов npm:** для стандартного маршрута достаточно Node.js (`>= 18.18`). Xray и Aether необязательны, не входят в комплект и не устанавливаются автоматически.

---

## Перед началом

1. **Настроенный [ProxyGosha](https://github.com/amirmarandidev/ProxyGosha) на Cloudflare:** задайте `ADMIN_KEY`, привяжите свой домен (и по желанию бесплатный `SETTINGS_KV` для живого переключения). Используйте совместимые исходные сборки. Для транспорта `ws` по умолчанию `PROXY_DO` не требуется.
2. **Один VPS (Ubuntu / Debian или Docker):** откройте порты `80` и `443` (`sudo ufw allow 22,80,443/tcp`) и убедитесь в наличии рабочего маршрута до Cloudflare / Worker. Отдельный прокси, сервер Reality, Aether или HTTPS-посредник необязательны.
3. **Отдельный домен/поддомен на IP вашего VPS (обязательно):** официальный Telegram WEB Proxy не принимает голый IP и требует валидный HTTPS на порту `443`. Создайте **`A`-запись** в режиме **DNS-only (серое облако, не оранжевое!)** и проверьте через `getent ahostsv4 ir.yourdomain.ir`, что возвращается именно IP вашего VPS, а не адрес Cloudflare.

---

## Полная пошаговая установка (от 0 до 100)

> Подробное руководство со всеми 7 интерактивными шагами установщика, таблицей разделов панели, пунктами меню `sudo tunnelgosha` и пошаговым планом обхода блокировок см. в [английской документации](../README.md) или [персидской версии](README.fa.md).

### Шаг 1 — Экспортируйте настройки сопряжения из ProxyGosha
1. Откройте панель **[ProxyGosha](https://github.com/amirmarandidev/ProxyGosha)** напрямую по открытому соединению (`https://your-cf-domain.com/<ADMIN_KEY>`, не через ретранслятор).
2. Нажмите **⚡ Tunnel Mode** в верхней панели.
3. Скачайте **файл TunnelGosha `.env`** *(предпочтительнее и безопаснее, так как не передаёт секрет в аргументах процесса)* или **команду сопряжения (`--pair=...`)**. Не публикуйте эти файлы и не записывайте их в журналы или Git.

### Шаг 2 — Установите и запустите TunnelGosha на VPS
- **Вариант А1 — Установка из приватного `.env` (рекомендуется для Ubuntu / Debian):**
```bash
git clone https://github.com/amirmarandidev/TunnelGosha.git
cd TunnelGosha
# Сохраните скачанный tunnelgosha.env как .env и проверьте PUBLIC_DOMAIN
chmod 600 .env
sudo bash install.sh --from-env
```
- **Вариант А2 — Быстрая установка одной командой (`--pair=`):**
```bash
git clone https://github.com/amirmarandidev/TunnelGosha.git
cd TunnelGosha
sudo bash install.sh --pair=<YOUR_PAIR_TOKEN>
```
*(Для полностью интерактивной установки запустите `sudo bash install.sh`; также поддерживаются флаги `--domain=`, `--profile=video|balanced|mobile`, `--family=4|6|auto`, `--bbr`/`--no-bbr`, `--reset`. Скрипт настраивает Node.js 22, Caddy с авто-HTTPS без HTTP/3 и защищённый сервис `tunnelgosha`.)*

- **Вариант Б — Через Docker Compose:**
```bash
git clone https://github.com/amirmarandidev/TunnelGosha.git
cd TunnelGosha && cp .env.example .env
# Примените параметры из приватного файла .env, скачанного в ProxyGosha
chmod 600 .env
docker compose up -d --build
```

- **Вариант В — Ручной запуск (`node server.mjs` за Caddy или Nginx):** скопируйте `.env.example` в `.env`, задайте `PUBLIC_DOMAIN`, `UPSTREAM_URL`, `RELAY_KEY`, запустите `node server.mjs` и направьте [Caddy](../examples/Caddyfile.example) или [Nginx](../examples/nginx.conf.example) на `127.0.0.1:8080`.

### Шаг 3 — Ответное сопряжение в ProxyGosha, проверка и управление
Разрешите читать и менять `.env` только владельцу (`0600` в Unix или эквивалентные права). При системной установке `/etc/tunnelgosha/.env` принадлежит учётной записи `tunnelgosha`.

1. **Получение ссылок и исходящего IP:** в закрытом терминале выполните `sudo tunnelgosha link`, чтобы увидеть ссылку `tg://webproxy` (и QR при установленном `qrencode`) и адрес закрытой веб-панели (`https://ir.yourdomain.ir/<PANEL_KEY>` или `?lang=fa`), а также `sudo tunnelgosha ips` для опциональной привязки `RELAY_IP` (при ручном запуске используйте `node server.mjs --print-link`). Не сохраняйте вывод в журналы.
2. **Активация в ProxyGosha:** в **ProxyGosha → ⚡ Tunnel Mode** укажите `RELAY_DOMAIN` (и при желании `RELAY_IP`), включите переключатель Tunnel Mode (зелёный) и дождитесь зелёного статуса **Connected** с пингом и активными транспортами.
3. **Диагностика и ежедневная работа:** запустите `sudo tunnelgosha doctor`, откройте веб-панель без JavaScript (`?section=overview|network|clean|dns|fragment|relay|outbound` и сканер `?scanner=1`) или интерактивное меню `sudo tunnelgosha`.

> Если сам VPS плохо дотягивается до Cloudflare: используйте **IP Scanner** для подбора чистого IP и DoH, включите `TLS fragmentation` и `Auto-DPI`, перейдите на **Proxy / Reality / Aether Core (со встроенным Get WARP keys)** без необходимости в `PROXY_DO` или используйте `h2-mux`/`http-relay`/`hop` с `PROXY_DO`.

---

## Транспорты ретрансляции

- `RELAY_TRANSPORT=ws` по умолчанию передаёт WebSocket на Worker без `PROXY_DO`. До принятия клиентского WebSocket режим `auto` пробует `h2-mux`, затем `http-relay` и `ws`. Подтверждённое отсутствие транспорта или `404` с меткой `no-do` кэшируется на пять минут, временный сбой даёт паузу 30 секунд. При сбое H2-запроса активный канал в `auto` может продолжиться через H1 на том же Durable Object. Явно выбранный транспорт не заменяется при сбое.
- `h2-mux` использует пул TLS-соединений с ALPN `h2`, а `http-relay` работает по HTTPS/1.1. Оба отправляют данные последовательно и получают их длинными опросами. Для этих режимов и `hop` нужен SQLite Durable Object `PROXY_DO` на существующем классе `ProxySessionDO`; опциональный `SETTINGS_KV` служит только для сохранения настроек панели Worker. Преобразование рассчитано на стандартный WebSocket-мост Worker. При `CARRIER=https` клиент уже использует HTTP, и преобразования нет, но полный `hop` также шифрует и передаёт эти запросы.
- У каждого преобразованного WebSocket свои подтверждения отправки и курсор получения. Краткий обрыв можно пережить только пока живы Durable Object и TCP-соединение с дата-центром Telegram; потерянное состояние не восстанавливается.
- `MAX_TRANSLATED_WS` по умолчанию `256`, допустимо от `1` до `1024`, но не больше `MAX_WS_CONNS`. Открытые каналы сохраняют прежний маршрут. Используйте совместимые полные исходные версии обеих программ. [Технический справочник](llms-full.txt)

### Необязательный HTTPS-посредник

`hop` выбирается явно; `auto` его не использует. По умолчанию `HOP_FULL_PROXY=true`: посредник передаёт в зашифрованных конвертах публичную страницу, мост и инициализацию сессии, преобразованный WebSocket и существующие запросы HTTPS-клиентов. Для старого Worker, поддерживающего только конверты преобразованного WebSocket, задайте `HOP_FULL_PROXY=false`. Тогда публичные запросы, инициализация и HTTPS-трафик клиента идут к Worker без посредника через выбранный исходящий маршрут с проверкой TLS.

- **От TunnelGosha до посредника:** `RELAY_HOP_URL` задаёт фиксированный HTTPS-адрес с проверкой подлинности. Поле доступно только для записи; оставьте его пустым, чтобы сохранить прежний URL. Не помещайте в URL учётные данные или фрагменты; строка запроса должна оставаться закрытой. `RELAY_HOP_IP` имеет приоритет над `RELAY_HOP_IPS` (до 32 адресов). Если их нет, используется выбранный пользовательский DNS/DoH, иначе системный DNS. Адреса из настроек Worker не определяют адрес посредника.
- **От посредника до Worker:** для [примера ретранслятора](../examples/hop-forwarder.mjs) укажите фиксированный адрес Worker `HOP_WORKER_URL=https://your-worker.example`; значения по умолчанию: `HOP_LISTEN_PORT=8081` и `HOP_MAX_REQUESTS=288`. HTTP слушает только на `127.0.0.1`. Разместите его за HTTPS, ограничьте частоту запросов и сетевой доступ, откройте только `POST /envelope`. Посредник передаёт двоичное тело без изменений на `/_tg_relay/v1/envelope` Worker, используя тот же код проверенного TLS и необязательные настройки исходящего подключения к Worker. `RELAY_KEY` ему не нужен, произвольные запросы он не проксирует.
- **Лимиты и доверие:** метаданные до 2 КиБ, загрузка преобразованного WebSocket до 128 КиБ, прежняя загрузка HTTP до 512 КиБ, тело ответа до 2 МиБ. Допуск по времени составляет 120 секунд. AES-GCM защищает содержимое и метаданные, а также связывает ответ с запросом. Посредник видит размер и время передачи, может отбросить или повторить конверт в пределах окна. Аутентифицированный ping может вернуть зашифрованные логические результаты проверок часов, IP и домена без самих значений. Маршруты администратора недоступны; аутентификация клиентскими токенами HMAC сохраняется.
- **Политика Worker:** `RELAY_DOMAIN` должен содержать публичный домен TunnelGosha, которым вы управляете, а не домен посредника. Указывайте в `RELAY_IP` фактический исходящий IP посредника, видимый Worker, а не чистый IP назначения. В режиме совместимости добавьте фактический IP маршрута инициализации без посредника.

## Исходящий маршрут

`OUTBOUND_MODE` не зависит от `RELAY_TRANSPORT`. Режим `auto` по умолчанию выбирает первый настроенный маршрут в порядке **Reality > Aether > Proxy > Direct**. При сбое выбранного маршрута скрытого переключения нет. Все маршруты работают с `ws` без `PROXY_DO`.

### Вкладки исходящих маршрутов

Откройте **Outbound connection** в закрытой панели по адресу `https://ir.yourdomain.ir/<PANEL_KEY>?section=outbound`. Вкладки **Automatic**, **Direct**, **Proxy**, **Reality** и **Aether Core** являются GET-ссылками и работают без JavaScript. Открытие вкладки не активирует маршрут. Automatic показывает приоритет, готовность и активный маршрут. Aether виден даже без исполняемого файла.

- **Test Active Outbound** проверяет активный маршрут; остальные кнопки Test проверяют маршрут своей вкладки, используя черновые настройки, если это возможно. Успех означает проверенный TLS до Worker или проверяемого HTTPS-посредника, а не обмен данными Telegram. Тест ничего не сохраняет, не переключает живой трафик и не перезапускает службы. В управляемом режиме проверяется сохранённый слушатель. Для проверки протокола используйте **Doctor** с `PROXY_SECRET`.
- **Save settings** сохраняет профиль без изменения `OUTBOUND_MODE`. Если профиль уже активен или получает приоритет в `auto`, сохранение может влиять на новые соединения. Для явного выбора используйте **Use this route** или **Save and use**. **Discard draft** возвращает сохранённые значения на той же вкладке; выход из раздела тоже ничего не сохраняет. Открытые сессии могут завершиться по прежнему маршруту.
- **Direct** показывает настройки и даёт ссылки на **DNS settings**, **Clean IP** и **TLS fragmentation**. `UPSTREAM_IP` имеет приоритет над системным/пользовательским DNS, DoH и пулом `UPSTREAM_IPS` Worker. `TLS_FRAGMENT_MODE=off|tcp|tls-record|both` применяется отдельно и не отключает проверку сертификата и имени хоста и не меняет рукопожатие Xray.
- **Proxy** содержит поля схемы (`socks5://`, `socks5h://`, `http://` CONNECT), имени хоста, порта, необязательных имени пользователя и пароля. Вставленный URL (`UPSTREAM_PROXY`) имеет приоритет. URL и учётные данные доступны только для ввода. Для того же адреса пустые поля сохраняют данные; при смене адреса введите их заново или выберите **Use no authentication**. **Remove saved proxy** удаляет профиль. `socks5h` и CONNECT разрешают имя Worker на прокси только в режиме системного DNS без фиксированного IP.

### Reality на Xray

Укажите адрес и порт сервера, UUID, flow (`none` или `xtls-rprx-vision` только для TCP), транспорт, SNI, отпечаток uTLS, открытый ключ (`pbk`), необязательный короткий ID (`sid`) и SpiderX (`spx`). TCP работает без заголовка; XHTTP поддерживает путь, необязательный хост и `auto|packet-up|stream-up|stream-one`; gRPC поддерживает имя сервиса, необязательный Authority и `gun|multi`. Отпечатки: `chrome`, `firefox`, `safari`, `ios`, `android`, `edge`, `360`, `qq`, `random`, `randomized`.

Полная ссылка, UUID, открытый ключ и короткий ID доступны только для ввода. **Import as draft** проверяет ссылку `vless://` и создаёт закрытый черновик на сервере, ничего не сохраняя и не активируя. Пустые секретные поля сохраняют прежние или импортированные значения; короткий ID или весь профиль можно очистить явно. **Export vless:// link** скачивает проверенный черновик или сохранённый профиль как закрытое текстовое вложение по POST с CSRF-защитой, не выводя ссылку в HTML. `UPSTREAM_REALITY_CLEAN_IP` закрепляет только адрес подключения к серверу Reality, не его идентификатор и не адрес Worker. Без него используется выбранный DNS/DoH либо системный DNS, не пул Worker.

`XRAY_BIN` задаёт абсолютный путь к проверенному файлу. Пустой `XRAY_SOCKS_PORT` запускает дочерний процесс без root с временным аутентифицированным SOCKS на loopback. В systemd порт `1024`–`65535` предназначен для `tunnelgosha-xray.service`. Меняйте путь установленного файла или управляемый профиль через CLI; дочерний профиль можно настроить в панели.

```bash
sudo tunnelgosha reality set --xray-bin=/usr/local/bin/xray --socks-port=1080
sudo tunnelgosha reality test
```

Добавьте `--clean-ip=IP` для привязки адреса, `--clean-ip=` для снятия привязки или `--socks-port=` для дочернего процесса. Передавайте URI в скрытом запросе терминала или через закрытый stdin, не в аргументах. `set` явно выбирает Reality, перезапускает и проверяет управляемый Xray перед перезапуском TunnelGosha, а при сбое пытается восстановить настройки. `status` не выводит ссылку; `remove` очищает профиль, оставляя исполняемый файл.

### Aether Core

`AETHER_BIN` задаёт абсолютный путь к проверенному файлу. Пустой `AETHER_SOCKS_PORT` означает дочерний процесс без root и временный локальный порт; фиксированный порт `1024`–`65535` при установке systemd использует `tunnelgosha-aether.service`. Путь установленного файла и управляемый профиль меняются через CLI; настройка дочернего профиля доступна в панели. SOCKS5h на `127.0.0.1` не требует аутентификации: не открывайте его в сеть. Aether сам разрешает имена Worker и посредника без явных привязок `UPSTREAM_IP` и `RELAY_HOP_IP`; проверка TLS в приложении остаётся включённой.

- **Стиль CLI:** `AETHER_CLI_STYLE=auto|pattng|cluvex`. TunnelGosha проверяет объявленные параметры через `--help`. Совместимый MASQUE по умолчанию в IPv4 использует `--masque -4` или `--protocol masque --ip v4`, закрытую конфигурацию, слушатель loopback, HTTP/3, проверку TLS и сканирование `balanced`. Неподдерживаемые параметры не заменяются незаметно.
- **Протокол и точки подключения:** `AETHER_PROTOCOL=masque|masque-h2|mim|gool|gool-classic|wg` (по умолчанию `masque`) не задаёт транспорт ретрансляции. `UPSTREAM_FAMILY=4|6|auto` выбирает IPv4, IPv6 или оба. `AETHER_PEER` относится к движку, а не к Worker; `AETHER_GOOL_PEER` задаёт внутреннего пира только для `gool`. Используйте `IPv4:port` или `[IPv6]:port`; внешний пир требует объявленного флага для выбранного протокола.
- **Сканирование, обфускация, переподключение:** `AETHER_SCAN=default|turbo|balanced|thorough|stealth|ironclad`; `default` использует `balanced`, а `stealth` у Cluvex соответствует объявленному в справке `verified`. `AETHER_NOIZE=auto|off|light|firewall|balanced|gfw|aggressive`; `auto` оставляет выбор движку. `AETHER_FRAGMENT=false|true` управляет фрагментацией движка, не приложения; `AETHER_QUICK_RECONNECT=false|true` управляет быстрым переподключением.
- **Узел выхода:** `AETHER_EXIT_NODE=freedom|psiphon|tor|custom`, `AETHER_PSIPHON=off|auto|US|DE|NL|GB|FR|CA|JP|SG`, `AETHER_TOR=false|true`. `AETHER_DIAL_MODE` пуст или `oob.0`; `AETHER_FINALMASK` пуст или ограниченный проверяемый объект JSON. Штатные Cluvex и PattN/PattNG Aether не имеют своих флагов для произвольного выхода, `dialMode` и `finalMask`: интерфейс PattN использует для них Xray. Необъявленные флаги не передаются, неподдерживаемые настройки отклоняются.
- **Предпросмотр и сканирование:** Обновление предпросмотра команды использует POST с CSRF-защитой, без показа ключей, закрытого пути состояния или исходного значения маски. Если есть совместимый движок и регистрация, сканер проверяет WARP через изолированный экземпляр Aether и TLS-ответ Cloudflare trace. Запасная проверка для MASQUE подтверждает только сертификат, имя Cloudflare и ALPN `h2`: это не проверка WARP, QUIC или UDP. Результат TCP не принимается для WireGuard. Найденный адрес и порт остаются несохранённым черновиком.

```bash
sudo tunnelgosha aether set --aether-bin=/usr/local/bin/aether --cli-style=auto --socks-port=
sudo tunnelgosha aether test
sudo tunnelgosha aether status
```

`set` явно выбирает Aether и проверяет маршрут до перезапуска TunnelGosha. `sudo tunnelgosha aether remove` очищает профиль и отключает управляемую службу, не удаляя исполняемый файл и регистрацию WARP. [Все параметры CLI](llms-full.txt)

### Регистрация WARP и установка движков

**Get WARP keys** соединяется только с `api.cloudflareclient.com` по TLS с проверкой сертификата и имени. По умолчанию используется прямое подключение со встроенным DoH и автоматической фрагментацией TLS ClientHello для обхода DPI с обращением к пользовательскому пулу IP только в последнюю очередь; также можно выбрать активный исходящий маршрут. Раздельные идентификаторы WireGuard X25519 и MASQUE P-256 хранятся в закрытом каталоге `.aether` рядом с `ENV_FILE`. Если задан `AETHER_STATE_DIR`, путь должен быть абсолютным и доступным только владельцу. Индикаторы показывают готовность, а не ключи или токены.

Для обычного WARP оставьте поля пустыми. Для Zero Trust войдите в браузере с учётной записью, которой разрешена регистрация, на `https://<team>.cloudflareaccess.com/warp`. Укажите имя команды и короткоживущий JWT регистрации Access из параметра `token` в обратном вызове приложения WARP. Одного имени команды недостаточно. Регистрация Teams работает только с `wg`, `masque` и `masque-h2`; во вложенных туннелях личный WARP не подставляется. Личная лицензия WARP+ необязательна и несовместима с Teams. Ни JWT, ни лицензия не сохраняются.

```bash
sudo tunnelgosha aether get-warp-keys --via=direct
```

`--via=outbound` использует активный маршрут. Имя команды, JWT и лицензию вводите в скрытых запросах или передавайте через закрытый stdin, от 0 до 3 строк в этом порядке, оставляя пустые строки перед последующими значениями. **Clear WARP keys** или `sudo tunnelgosha aether clear-warp-keys` удаляет только локальную регистрацию. После регистрации или очистки управляемой службы выполните `sudo systemctl restart tunnelgosha-aether.service`; текущие сессии могут завершиться с прежней идентификацией.

```bash
sudo tunnelgosha reality install-core --file=/path/to/asset --sha256="$TRUSTED_SHA256"
sudo tunnelgosha aether install-core --file=/path/to/asset --sha256="$TRUSTED_SHA256"
```

Укажите проверенный локальный файл или архив (либо `--file=-` для stdin) и SHA-256 из доверенного источника. Только CLI принимает `--url=` для разрешённого файла выпуска GitHub с фиксированной версией. SHA-256 промежуточной копии проверяется до открытия архива. В `/usr/local/bin/` устанавливается только исполняемый файл с правами `0755`; передайте напечатанный путь в `set`. Установка не активирует маршрут и не перезапускает службы. Из веб-панели скачать движок нельзя.

**Локальный режим:** на Windows, Linux или macOS задайте `MITM_MODE=local` или `--local-mitm`, `LISTEN_HOST=127.0.0.1` и `LISTEN_PORT=443` (локальное значение по умолчанию). Укажите один точный `PUBLIC_DOMAIN` в вашем владении, отличный от имени Worker. В `hosts` направьте только это имя на `127.0.0.1`. Явная команда `node server.mjs --local-mitm --ca-init` требует OpenSSL; `node server.mjs --local-mitm --ca-print` выводит только открытый сертификат CA. Доверие добавляется вручную в приложении или ОС. Режим не меняет настройки прокси и доверия автоматически и не использует локальный CA для исходящего TLS.

## Обновления

Для проверки без установки выполните `node server.mjs --check-update` или `sudo tunnelgosha update --check` в установке systemd. По умолчанию `UPDATE_CHECK_ROUTE=direct` соединяется с GitHub напрямую. `UPDATE_CHECK_ROUTE=outbound` использует выбранный исходящий маршрут без привязки IP или пула Worker. TLS проверяется в обоих случаях. У проверки есть таймаут и кратковременный кэш; недоступность GitHub не блокирует запуск, панель или ретрансляцию.

Для установки новой версии в защищённой конфигурации systemd выполните именно `sudo tunnelgosha update`. Панель не устанавливает системные обновления. Отдельный таймер `tunnelgosha-update.timer` по умолчанию отключён; `sudo tunnelgosha update --auto-enable` включает его, а `sudo tunnelgosha update --auto-disable` отключает. При системной установке обновления используется прямое соединение с GitHub; указанная выше настройка относится к проверкам версии.

Обновление идёт из официального репозитория по HTTPS со строгим списком разрешённых адресов GitHub, включая перенаправления. Проверяются свежие метаданные, опубликованные контрольные суммы SHA-256 при их наличии, архив или исходные файлы с фиксацией на коммите тега выпуска, а также версия, состав и синтаксис файлов. Откат на старую или повторная установка текущей версии не предлагаются. Установка требует Linux, `/usr/bin/python3` со стандартной библиотекой и файловую систему с атомарным обменом каталогов через `renameat2(RENAME_EXCHANGE)`. Закрытый `.env`, данные CA и управляемые юниты systemd сохраняются.

Установка из панели доступна только если явно запустить `node server.mjs --supervise-updates` в самостоятельной плоской установке на Linux под выделенной учётной записью без root. Пользователь должен владеть каталогом приложения и иметь право записи в него и родительский каталог; режим не предназначен для клона Git, Docker или защищённой установки systemd. Нужен HTTP на фиксированном порту loopback за обратным HTTPS-прокси, без собственного TLS или локального MITM. Запрос установки защищён от CSRF. Супервизор проверяет версию и аутентифицированный отклик новой службы, а при сбое восстанавливает старую версию и проверяет её работу. [Технические условия и ограничения](llms-full.txt)

---

## Краткий справочник настроек (`.env`)

| Переменная | Обязательно | По умолчанию | Назначение |
|---|:---:|---|---|
| `PUBLIC_DOMAIN` | Да | — | Домен вашего VPS (`A`-запись, серое облако / DNS-only). |
| `UPSTREAM_URL` | Да | — | HTTPS-адрес вашего Worker **[ProxyGosha](https://github.com/amirmarandidev/ProxyGosha)**. |
| `RELAY_KEY` | Да | — | Общий секретный ключ (совпадает с `RELAY_KEY` в ProxyGosha). |
| `PROXY_SECRET` | Нет | — | Секрет Telegram из ProxyGosha (для приватного `--print-link` и полной диагностики). |
| `PANEL_KEY` | Нет | Создаётся только `install.sh` | Ключ закрытой веб-панели `/<PANEL_KEY>`; без него панель отключена. |
| `RELAY_TRANSPORT` | Нет | `ws` | `ws`, `auto`, `h2-mux`, `http-relay` или `hop`. |
| `MAX_TRANSLATED_WS` | Нет | `256` | Предел преобразованных WebSocket (`1`–`1024`, не больше `MAX_WS_CONNS`). |
| `RELAY_HOP_URL` | Для `hop` | — | Фиксированный HTTPS-адрес посредника; в панели только для записи. |
| `HOP_FULL_PROXY` | Нет | `true` | Упаковывает инициализацию, HTTPS-трафик и преобразованный WebSocket; `false` для совместимости. |
| `RELAY_HOP_IP` / `RELAY_HOP_IPS` | Нет | — | IP посредника или пул до 32 адресов. |
| `TUNNEL_PROFILE` | Нет | `balanced` | `video`, `balanced` или `mobile`. |
| `UPSTREAM_FAMILY` | Нет | `4` | `4` (только IPv4), `6` или `auto`. |
| `UPSTREAM_IP` / `UPSTREAM_IPS` | Нет | — | Фиксированный IP или пул до 32 адресов Worker. |
| `UPSTREAM_DNS_MODE` | Нет | `system` | `system`, `custom` (`UPSTREAM_DNS`), `doh` (`UPSTREAM_DOH`) или `pool` (`UPSTREAM_IPS`). |
| `OUTBOUND_MODE` | Нет | `auto` | `auto`, `direct`, `proxy`, `reality` или `aether`. |
| `UPSTREAM_PROXY` | Для `proxy` | — | Исходящий прокси `socks5://`, `socks5h://` или `http://` CONNECT. |
| `UPSTREAM_REALITY_URL` / `UPSTREAM_REALITY_CLEAN_IP` | Ссылка для `reality`; IP необязателен | — | Закрытая ссылка VLESS-Reality и необязательная привязка IP сервера Reality. |
| `XRAY_BIN` / `XRAY_SOCKS_PORT` | Файл для `reality`; порт необязателен | — | Абсолютный путь к проверенному Xray; пустой порт для дочернего процесса или `1024`–`65535` для systemd. |
| `AETHER_BIN` / `AETHER_SOCKS_PORT` | Файл для запуска Aether; порт необязателен | — | Абсолютный путь к проверенному Aether; пустой порт для дочернего процесса или от `1024` до `65535` для systemd. |
| `AETHER_STATE_DIR` / `AETHER_CLI_STYLE` | Нет | `.aether` рядом с `ENV_FILE` / `auto` | Закрытое состояние регистрации; переопределение только абсолютным путём. Стиль `auto`, `pattng` или `cluvex`. |
| `AETHER_PROTOCOL` / `AETHER_SCAN` / `AETHER_NOIZE` / `AETHER_FRAGMENT` | Нет | `masque` / `default` / `auto` / `false` | Протокол, сканирование, обфускация и фрагментация движка Aether. |
| `AETHER_PEER` / `AETHER_GOOL_PEER` | Нет | — | Буквальные конечные точки движка Aether (`IPv4:port` или `[IPv6]:port`), отдельно от привязок Worker. |
| `AETHER_QUICK_RECONNECT` / `AETHER_EXIT_NODE` / `AETHER_PSIPHON` / `AETHER_TOR` | Нет | `false` / `freedom` / `off` / `false` | Переподключение и цепочка выхода при наличии поддержки движка. |
| `AETHER_DIAL_MODE` / `AETHER_FINALMASK` | Нет | пусто / пусто | `oob.0` или ограниченный объект JSON; у штатного Aether нет этих флагов. |
| `TLS_FRAGMENT_MODE` | Нет | `off` | `off`, `tcp`, `tls-record`, `both` с параметрами `TLS_FRAGMENT_LEN` и `TLS_FRAGMENT_DELAY_MS`. |
| `UPDATE_CHECK_ROUTE` | Нет | `direct` | `direct` для прямой проверки GitHub или `outbound` для проверки через выбранный исходящий маршрут. |

---

## Быстрое решение проблем

**Doctor:** проверяет разрешение адреса, готовность исходящего маршрута с проверкой TLS, прямой доступ к Worker и обнаружение возможностей с аутентификацией, мост, инициализацию сессии и обмен по активному протоколу (PONG приложения, а в HTTP также подтверждение загрузки и курсор), затем часы, исходящий IP и домен. Для обмена нужен `PROXY_SECRET`. Активный маршрут может работать при сбое прямой проверки; объявленная поддержка H2 не доказывает, что H2 работает на этом маршруте.

**Auto-DPI** проводит ограниченный набор проверок с учётом объявленных Worker транспортов и `PROXY_DO`. Без `PROXY_SECRET` он не подтверждает работу сессии. **Auto-DPI** и **IP Scanner** не меняют настройки без явного сохранения или применения (`--apply` в CLI).

| Что происходит | Что делать |
|---|---|
| По домену открывается обычный магазин | Всё правильно! Это маскировка ProxyGosha. Для панели добавьте `/<PANEL_KEY>`. |
| Telegram завис на «Подключение…» | Запустите `sudo tunnelgosha doctor` — он точно покажет этап сбоя. |
| Doctor пишет, что DNS ведёт на Cloudflare | Выключите оранжевое облако в DNS (переключите на **DNS-only / серое облако**). |
| VPS плохо соединяется с Cloudflare | Откройте **IP Scanner** в панели или выполните `sudo tunnelgosha auto-dpi`. |

---

## Отказ от ответственности

- Проверьте условия и лимиты трафика вашего хостинг-провайдера.
- Сквозные проверки выполняются на loopback в Node с имитацией SOCKS вместо реальных Xray и Aether. Они не проверяют живой WARP, узлы Cloudflare, программы Telegram или развёртывание через systemd на Linux.
- При полном отключении международного интернета внешний туннель работать не сможет.
- Проект предназначен для образовательных целей и личного использования.

### Обфускация данных подвала

Чтобы пересоздать данные подвала, передайте `node scripts/seal-footer.mjs` через stdin объект JSON со строкой `credit` и массивом `wallets` из записей с `label` и `address`. Замените объявления `BUILD_SEAL` и `BUILD_SEAL_DIGEST` в `src/build-seal.mjs` строками из вывода. Дайджест проверяется; он и декодированные байты привязаны к ключам HMAC панели. Это обфускация, а не секретность, подпись выпуска или гарантия защиты от владельца исходного кода.

---

## Поддержка

TunnelGosha и **[ProxyGosha](https://github.com/amirmarandidev/ProxyGosha)** бесплатны и с открытым исходным кодом. Поддержите проект звёздочкой или донатом:

- **USDT (BEP20):** `0xd593ae9D32bEA690EC62460C54BF3951aFFF7803`
- **USDT (TRC20):** `THaaHzoTwXfUfcrtYTDXRsMmk9qhnXa56M`
