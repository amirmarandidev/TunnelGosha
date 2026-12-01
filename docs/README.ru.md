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

## Основные возможности

- 🔎 **Встроенный сканер IP и DNS прямо в веб-панели:** Запускайте **IP Scanner** со страниц **Clean IP**, **DNS settings** или из бокового меню для проверки DNS/DoH и диапазонов Cloudflare прямо с вашего сервера. Доступна сортировка по задержке (`Fastest`/`Slowest`), черновик одного чистого IP и выбор до 32 чистых IP или до 8 совместимых DNS — изменения вступают в силу только после **Save**.
- **Независимый выбор исходящего маршрута:** Оставьте WebSocket по умолчанию и подключайтесь напрямую, через SOCKS5/HTTP CONNECT, через VLESS-Reality на предоставленном вами Xray или через предоставленный вами **Aether Core** (`MASQUE`, `MASQUE-in-MASQUE` / `mim`, `gool`, `gool-classic`, `wg`). DNS, IP назначения и фрагментация TLS ClientHello настраиваются отдельно. **Auto-DPI** сравнивает ограниченный набор маршрутов перед применением.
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
- **Без пакетов npm:** для стандартного маршрута достаточно Node.js (`>= 18.18`). Xray и Aether необязательны, не входят в комплект и не загружаются установщиком.

---

## Перед началом

1. **Настроенный [ProxyGosha](https://github.com/amirmarandidev/ProxyGosha) на Cloudflare.** Для приватных файлов и новых транспортов нужны совместимые исходные сборки.
2. **Один VPS (Ubuntu / Debian или Docker)** с рабочим маршрутом к Worker. Отдельный прокси, сервер Reality или HTTPS-посредник необязательны.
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

Разрешите читать и менять `.env` только владельцу (`0600` в Unix или эквивалентные права). При системной установке `/etc/tunnelgosha/.env` принадлежит учётной записи `tunnelgosha`.

- **Веб-панель:** закрытая панель (`https://ir.yourdomain.ir/<PANEL_KEY>`) с защитой CSRF обслуживается самим TunnelGosha даже в режиме `hop`. Навигация, формы и инструменты работают без JavaScript. Единственный скрипт разрешён через `nonce` в CSP и нужен только для копирования в буфер обмена; текст можно скопировать вручную. Сохранённые секреты не выводятся в HTML панели или диагностике. Задав `PROXY_SECRET`, получите ссылку Telegram командой `node server.mjs --print-link` в приватном терминале. `sudo tunnelgosha link` также может показать адрес панели и ссылки Telegram; не записывайте вывод этих команд в журнал.
- **Интерактивное меню:** введите `sudo tunnelgosha` в SSH.
- **Живой статус в ProxyGosha:** укажите домен в `RELAY_DOMAIN`. Индикатор загорается зелёным после успешной проверки с аутентификацией; он может показывать активные транспорты, о которых сообщил TunnelGosha.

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

`OUTBOUND_MODE` (`auto`, `direct`, `proxy`, `reality`, `aether`) не зависит от `RELAY_TRANSPORT`. `auto` выбирает настроенный Reality, затем настроенный Aether, затем настроенный прокси, иначе прямое соединение; при сбое он не переключается на другой маршрут. `UPSTREAM_PROXY` задаёт обычный `socks5://`, `socks5h://` или `http://` CONNECT. Прокси, Reality и Aether работают с `ws` без `PROXY_DO`.

Фиксированный IP Worker (`UPSTREAM_IP`), пул с учётом доступности (`UPSTREAM_IPS`) и выбранный DNS/DoH существуют независимо от `UPSTREAM_REALITY_CLEAN_IP`, который закрепляет адрес сервера Reality. Без этой привязки имя сервера Reality разрешается через выбранный пользовательский DNS/DoH или системный DNS. Пул Worker не используется для сервера Reality.

`UPSTREAM_REALITY_URL` принимает только стандартные ссылки VLESS-Reality с TCP, XHTTP или gRPC и разрешёнными параметрами. Укажите в `XRAY_BIN` абсолютный путь к предоставленному и проверенному вами исполняемому файлу. Если `XRAY_SOCKS_PORT` пуст или не задан, Xray запускается без root дочерним процессом в песочнице приложения и открывает временный SOCKS на loopback с аутентификацией. При установке через systemd порт от `1024` до `65535` использует служба `tunnelgosha-xray.service`. Меняйте её ссылку через CLI.

```bash
sudo tunnelgosha reality set [--xray-bin=/absolute/verified/xray] [--socks-port=PORT]
```

Вводите URI только в скрытом запросе терминала или через приватный stdin, не в аргументах. Если опция не указана, сохраняется её прежнее значение. `--socks-port=` выбирает дочерний процесс. Подкоманды `test`, `remove` и `status` в `sudo tunnelgosha reality` проверяют маршрут, удаляют конфигурацию или показывают состояние без вывода ссылки. Для управляемого режима `set` перезапускает Xray и проверяет маршрут до перезапуска TunnelGosha; при сбое пытается восстановить прежние настройки и состояние служб. Xray не загружается автоматически.

`TLS_FRAGMENT_MODE` не зависит от исходящего маршрута и транспорта. `tcp` отправляет части с задержкой, `tls-record` разделяет ClientHello на корректные записи TLS, а `both` совмещает оба способа. Все транспорты соблюдают эту настройку для исходящих HTTPS/WSS-соединений приложения со строгой проверкой сертификата и имени хоста. Она не меняет рукопожатие самого Xray, не подделывает пакеты и не выполняет низкоуровневую десинхронизацию DPI, не требует привилегий для работы с сырыми сокетами.

### Необязательный маршрут Aether

`OUTBOUND_MODE=aether` явно выбирает Aether, даже если настроен Reality. Задайте `AETHER_BIN` как абсолютный путь к предоставленному и проверенному вами локальному исполняемому файлу, доступному учётной записи приложения или службы. TunnelGosha не поставляет и не скачивает этот файл.

- `AETHER_PROTOCOL`: `masque` (по умолчанию), `masque-h2`, `mim`, `gool`, `gool-classic` или `wg`. Это протоколы движка, а не варианты транспорта ретрансляции. Значения `UPSTREAM_FAMILY` `4`, `6` и `auto` передаются Aether как `-4`, `-6` и `--dual` соответственно.
- Необязательный `AETHER_SCAN`: `turbo`, `balanced`, `thorough`, `stealth` или `ironclad`. Необязательный `AETHER_NOIZE`: `off`, `light`, `firewall`, `balanced`, `gfw` или `aggressive`. Если параметр пуст, используется поведение самого движка. `AETHER_FRAGMENT` принимает `true` или `false` (по умолчанию) и не зависит от `TLS_FRAGMENT_MODE`.
- `AETHER_PEER` и `AETHER_GOOL_PEER` принимают только буквальный `IPv4:port` или `[IPv6]:port` с портом от `1` до `65535`, без имён хостов или URL. `AETHER_PEER` не поддерживается для `mim`, а `AETHER_GOOL_PEER` допустим только для `gool`. Это адреса движка, не адрес назначения Worker.

Приложение подключается к `socks5h` только на `127.0.0.1`. Имя Worker разрешает Aether независимо от `UPSTREAM_DNS_MODE`, кроме случая с явно заданным `UPSTREAM_IP`. При фиксированном адресе сертификат и имя Worker всё равно проверяются. Aether так же разрешает имя HTTPS-посредника, если для него не задан `RELAY_HOP_IP`. Слушатель не требует аутентификации; не открывайте и не перенаправляйте порт SOCKS в сеть. С пустым `AETHER_SOCKS_PORT` движок запускается дочерним процессом без root на временном локальном порту. В установке systemd фиксированный порт от `1024` до `65535` предназначен для службы `tunnelgosha-aether.service`; меняйте её параметры через CLI.

`sudo tunnelgosha aether set --aether-bin=/absolute/path/to/verified/aether` явно выбирает Aether и проверяет маршрут до перезапуска TunnelGosha. Неуказанные параметры сохраняются; `--socks-port=` включает дочерний режим. `sudo tunnelgosha aether test` проверяет TLS к Worker, `sudo tunnelgosha aether status` показывает состояние, а `sudo tunnelgosha aether remove` очищает настройки и отключает службу, не удаляя файл и возвращая режим `aether` в `auto`. Проверка TLS не заменяет проверку протокола Telegram. [Все параметры CLI](llms-full.txt)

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
| `AETHER_PROTOCOL` / `AETHER_SCAN` / `AETHER_NOIZE` / `AETHER_FRAGMENT` | Нет | `masque` / по умолч. / по умолч. / `false` | Протокол Aether (`masque`, `masque-h2`, `mim`, `gool`, `gool-classic`, `wg`) и необязательные `scan`, `noize` и фрагментация. |
| `AETHER_PEER` / `AETHER_GOOL_PEER` | Нет | — | Буквальные конечные точки движка Aether (`IPv4:port` или `[IPv6]:port`), отдельно от привязок Worker. |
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
