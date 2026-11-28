# TunnelGosha — تانل سرور ایران (مکمل رسمی ProxyGosha)

> پل ارتباطی اختیاری روی سرور ایران برای **[ProxyGosha](https://github.com/amirmarandidev/ProxyGosha)**. نصب با یک خط دستور، بدون وابستگی اضافه، دارای اسکنر آی‌پی و DNS داخلی، تست خودکار ضد DPI و پنل مدیریت اختصاصی در مرورگر.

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
> 🔗 **پیشنیاز اصلی:** تانل‌گشا در کنار پروژه اصلی **[ProxyGosha](https://github.com/amirmarandidev/ProxyGosha)** (پروکسی WEB رایگان تلگرام روی کلودفلر) کار می‌کند. اگر هنوز ProxyGosha را راه‌اندازی نکرده‌اید، ابتدا در ۵ دقیقه آن را بسازید!  
> 📢 **کانال تلگرام اطلاع‌رسانی:** عضو شوید در **[t.me/amirdotlog](https://t.me/amirdotlog)** برای دامنه‌های تمیز، آموزش‌ها و آپدیت‌ها.  
> 🔴 **کانال یوتیوب:** آموزش‌های ویدیویی در **[youtube.com/@amirmarandidev](https://www.youtube.com/@amirmarandidev)**.

---

## ✨ آخرین تغییرات (نسخه ۱.۲.۰ — v1.2.0)

- 🔎 **اسکنر آی‌پی و DNS داخلی در خود پنل وب:** کنار فیلد روش DNS روی دکمه **IP Scanner** بزنید تا هم سرورهای DNS و DoH و هم رنج آی‌پی‌های کلودفلر را مستقیم از داخل سرور ایران تست کنید. نتایج سالم با یک کلیک داخل فرم قرار می‌گیرند و فقط وقتی دکمه **ذخیره** را بزنید اعمال می‌شوند.
- 🛡️ **موتور هوشمند ضد DPI و تست خودکار Auto-DPI:** انتخاب آزادانه روش اتصال سرور ایران به ورکر **[ProxyGosha](https://github.com/amirmarandidev/ProxyGosha)** — شامل DNS عادی، SmartDNS/DNS سفارشی، DoH، لیست آی‌پی تمیز با جابه‌جایی خودکار، تکه‌تکه‌کردن هندشیک TLS (با حفظ کامل امنیت گواهی SSL) و اتصال از طریق پروکسی SOCKS5/HTTP. با **Auto-DPI** بهترین مسیر را قبل از اعمال تست کنید.
- 🎨 **پنل وب شیشه‌ای بازطراحی‌شده و کاملاً ریسپانسیو (`/<PANEL_KEY>`):** ظاهر مدرن تیره دو‌زبانه (فارسی/انگلیسی، بدون جاوااسکریپت و سازگار با موبایل) با ورودی‌ها و دکمه‌های اختصاصی، چیدمان تمیز دکمه **IP Scanner**، تغییر زنده پروفایل (`video` / `balanced` / `mobile`)، لینک آماده تلگرام و عیب‌یاب ۵ مرحله‌ای — بدون قطع کردن کاربران متصل هنگام ذخیره تنظیمات.
- ⚡ **هماهنگی زنده با [ProxyGosha نسخه ۱.۷.۰+](https://github.com/amirmarandidev/ProxyGosha):** نوار وضعیت بالای پنل ProxyGosha به‌صورت زنده اتصال TunnelGosha را تشخیص می‌دهد (سبز = متصل همراه با نسخه و پینگ، قرمز = قطع / کانفیگ نشده) و امکان خاموش و روشن کردن یک‌کلیکه حالت تانل را می‌دهد.
- 🚀 **نصب خودکار با یک خط دستور (`--pair=`) و منوی تعاملی:** تنها یک دستور را از بخش **⚡ حالت تانل** در ProxyGosha کپی و در سرور ایران اجرا کنید تا همه‌چیز (Node.js، SSL خودکار Caddy، بهینه‌سازی BBR، منوی `sudo tunnelgosha` و پنل وب) خودکار نصب شود.

<details>
<summary><b>نسخه قبلی (v1.1.0)</b></summary>

- **نسخه ۱.۱.۰:** اضافه شدن نصب یک‌خطی `--pair=`، منوی تعاملی `sudo tunnelgosha`، عیب‌یاب ۵ مرحله‌ای، پنل وب گلاسمورفیسم، پروفایل‌های `video`/`balanced`/`mobile`، پیش‌فرض `UPSTREAM_FAMILY=4`، فعال‌ساز BBR و تنظیمات بهینه Caddy برای ایران.

</details>

---

## این پروژه چیست؟

در حالت عادی، **[ProxyGosha](https://github.com/amirmarandidev/ProxyGosha)** کاملاً رایگان و **بدون نیاز به هیچ سروری** کار می‌کند (`تلگرام ← ProxyGosha روی کلودفلر ← تلگرام`).

اما اگر اپراتور اینترنت شما مسیر مستقیم به کلودفلر را کند یا مسدود می‌کند، **TunnelGosha** به شما اجازه می‌دهد یک **سرور مجازی ایران (VPS)** را به‌عنوان پل امن و اختصاصی جلوی ProxyGosha قرار دهید:

```text
تلگرام  ──(HTTPS/WSS :443)──▶  TunnelGosha (سرور ایران شما)  ──(TLS امن + RELAY_KEY)──▶  ProxyGosha (کلودفلر)  ──▶  تلگرام
```

- **ظاهر سایت عادی دارد:** هر کسی دامنه ایران شما را باز کند همان فروشگاه پوششی ProxyGosha را می‌بیند.
- **نمی‌تواند پیام‌های شما را بخواند:** کل ارتباط تلگرام رمزگذاری‌شده است و تانل فقط بسته‌های رمزگذاری‌شده را منتقل می‌کند.
- **امنیت کامل پنل مدیریت:** ProxyGosha دسترسی به پنل ادمین خود را از مسیر تانل کاملاً مسدود نگه می‌دارد.
- **بدون وابستگی اضافه:** فقط با Node.js استاندارد (`>= 18.18`) اجرا می‌شود.

---

## پیش از شروع

به این سه مورد نیاز دارید:

1. **یک ورکر فعال [ProxyGosha](https://github.com/amirmarandidev/ProxyGosha) روی کلودفلر (`v1.6.0+` و ترجیحاً `v1.7.0+`).** ابتدا آن را رایگان در ۵ دقیقه بسازید.
2. **یک سرور مجازی ایران (اوبونتو/دبیان یا داکر)** که به کلودفلر دسترسی داشته باشد.
3. **یک نام دامنه متصل به آی‌پی سرور ایران (الزامی):** پروکسی WEB رسمی تلگرام آی‌پی خام را نمی‌پذیرد و HTTPS معتبر روی پورت `443` می‌خواهد:
   - یک رکورد DNS نوع **`A`** (مثلاً `ir.yourdomain.ir`) مستقیم به **آی‌پی سرور ایران** وصل کنید.
   - حتماً روی حالت **DNS-only** باشد (در کلودفلر **ابر خاکستری** باشد نه نارنجی؛ وگرنه ترافیک به سرور ایران نمی‌رسد).
   - پورت‌های **80** و **443** روی فایروال سرور باز باشند تا **Caddy** خودکار گواهی SSL رایگان بگیرد.

---

## راه‌اندازی — سه مرحله ساده

### مرحله ۱ — کپی دستور نصب یک‌خطی از ProxyGosha

1. پنل **[ProxyGosha](https://github.com/amirmarandidev/ProxyGosha)** خود را باز کنید (`https://your-cf-domain.com/<ADMIN_KEY>`).
2. در نوار بالا روی **⚡ حالت تانل (Tunnel Mode)** کلیک کنید.
3. **دستور نصب یک‌خطی (`--pair=...`)** را کپی کنید *(آدرس ورکر، کلید خودکار `RELAY_KEY` و سکرت تلگرام داخل آن آماده است)*.

### مرحله ۲ — اجرا روی سرور ایران

#### روش اول: نصب خودکار یک‌خطی (سریع‌ترین — اوبونتو / دبیان)

دستوری که از **ProxyGosha → ⚡ حالت تانل** کپی کردید را داخل SSH سرور ایران پیست و اجرا کنید:

```bash
curl -fsSL https://raw.githubusercontent.com/amirmarandidev/TunnelGosha/main/install.sh | sudo bash -s -- --pair=<YOUR_PAIR_TOKEN>
```

*(اگر پوشه را قبلاً دانلود کرده‌اید: `sudo bash install.sh --pair=<YOUR_PAIR_TOKEN>` یا `sudo bash install.sh`.)*

نصب‌کننده خودش Node.js (حتی روی اوبونتو ۱۸.۰۴)، SSL رایگان Caddy، بهینه‌سازی BBR و منوی `sudo tunnelgosha` را نصب می‌کند و آدرس پنل اختصاصی (`https://ir.yourdomain.ir/<PANEL_KEY>`) را نمایش می‌دهد.

#### روش دوم: داکر کامپوز (TunnelGosha + Caddy با SSL خودکار)

```bash
git clone https://github.com/amirmarandidev/TunnelGosha.git
cd TunnelGosha
cp .env.example .env
# متن فایل .env آماده را از بخش حالت تانل ProxyGosha داخل .env پیست کنید
docker compose up -d --build
```

#### روش سوم: اجرای دستی (Node.js + Caddy یا Nginx)

```bash
git clone https://github.com/amirmarandidev/TunnelGosha.git
cd TunnelGosha
cp .env.example .env
# مقادیر PUBLIC_DOMAIN و UPSTREAM_URL و RELAY_KEY را وارد کنید
node server.mjs
```

سپس **[Caddy](../Caddyfile.example)** (پیشنهادی با SSL خودکار) یا **[Nginx](../nginx.conf.example)** را جلوی `127.0.0.1:8080` بگذارید.

### مرحله ۳ — اتصال و مدیریت بدون دستورات لینوکسی

- **از طریق پنل مرورگر (بدون SSH):** یک‌بار دستور `sudo tunnelgosha link` را بزنید تا آدرس پنل اختصاصی (`https://ir.yourdomain.ir/<PANEL_KEY>?lang=fa`) نمایش داده شود. از داخل گوشی یا کامپیوتر لینک تلگرام را کپی کنید، پروفایل (`video` / `balanced` / `mobile`) عوض کنید، **IP Scanner** یا **Auto-DPI** و **عیب‌یاب ۵ مرحله‌ای** را اجرا کنید.
- **از طریق منوی SSH (`sudo tunnelgosha`):** هر زمان خواستید منوی شماره‌دار را باز کنید و بدون حفظ کردن دستور، همه تنظیمات را انجام دهید.
- **مشاهده وضعیت زنده در ProxyGosha:** دامنه سرور ایران را در فیلد `RELAY_DOMAIN` در **[ProxyGosha](https://github.com/amirmarandidev/ProxyGosha) → ⚡ حالت تانل** ثبت کنید تا نوار بالای پنل ProxyGosha خودکار **سبز (متصل)** شود و هر زمان خواستید با یک کلیک تانل را خاموش یا روشن کنید.

---

## ابزارهای هوشمند ضد DPI، اسکنر آی‌پی و بهینه‌سازی

اگر خود سرور ایران برای رسیدن به کلودفلر با اختلال یا کندی مواجه است، این ابزارها دقیقاً برای همین ساخته شده‌اند (بدون تغییر در تنظیمات DNS سیستم سرور شما):

- **اسکنر آی‌پی (IP Scanner در پنل وب):** دقیقاً کنار گزینه روش DNS قرار دارد و دو بخش مجزا دارد:
  - **سرورهای DNS:** سرورهای DNS و DoH مختلف را تست می‌کند تا ببینید کدام‌یک واقعاً به ورکر ProxyGosha وصل می‌شوند.
  - **آی‌پی‌های تمیز (Clean IPs):** آی‌پی‌های دلخواه یا رنج‌های رسمی کلودفلر را اسکن می‌کند و اتصال واقعی به ورکر شما را می‌سنجد. با زدن **انتخاب / پر کردن فرم** مقادیر داخل فرم می‌نشینند و فقط پس از تأیید و ذخیره شما فعال می‌شوند.
- **آزمون خودکار ضد DPI (`sudo tunnelgosha auto-dpi` یا دکمه پنل):** روش‌های مختلف (مستقیم، DNS سفارشی، DoH، لیست آی‌پی تمیز، تقسیم TLS) را تست می‌کند و سریع‌ترین روش را پیشنهاد می‌دهد — بدون تغییر ناخواسته تنظیمات تا زمانی که خودتان **اعمال** را بزنید.
- **پروفایل‌های سرعت:**
  - `video` — بافر بزرگ `512 KB` و تایم‌اوت ۵ دقیقه‌ای برای دانلود روان فیلم و فایل.
  - `balanced` — حالت متعادل پیش‌فرض (`256 KB`).
  - `mobile` — بافر کوچک `64 KB` و KeepAlive سریع‌تر برای اینترنت‌های موبایل پرنوسان.
- **پشتیبانی اختیاری از ByeDPI:** در صورت نصب دستی فایل معتبر `ciadpi` در `/usr/local/bin/ciadpi`، می‌توانید با دستور `sudo tunnelgosha byedpi install` ترافیک خروجی را از طریق آن عبور دهید.

---

## راهنمای تنظیمات (`.env`)

فقط ۳ مورد اول اجباری است و بقیه مقادیر پیش‌فرض ایمن دارند.

| متغیر | الزامی | پیش‌فرض | کاربرد به زبان ساده |
|---|:---:|---|---|
| `PUBLIC_DOMAIN` | بله | — | دامنه (یا دامنه‌های) سرور ایران متصل به آی‌پی سرور (`A` record، ابر خاکستری). |
| `UPSTREAM_URL` | بله | — | آدرس HTTPS ورکر **[ProxyGosha](https://github.com/amirmarandidev/ProxyGosha)** شما روی کلودفلر. |
| `RELAY_KEY` | بله | — | کلید مشترک هماهنگ با `RELAY_KEY` در ProxyGosha (با `--pair=` خودکار پر می‌شود). |
| `PROXY_SECRET` | خیر | — | سکرت اصلی تلگرام از ProxyGosha (برای نمایش لینک آماده و تست کامل عیب‌یاب). |
| `PANEL_KEY` | خیر | *(خودکار)* | رمز مسیر مخفی برای باز کردن پنل وب در `https://your-domain/<PANEL_KEY>`. |
| `TUNNEL_PROFILE` | خیر | `balanced` | انتخاب حالت `video`، `balanced` یا `mobile`. |
| `UPSTREAM_FAMILY` | خیر | `4` | حالت `4` (فقط IPv4 — جلوگیری از خطای IPv6 در `RELAY_IP`)، `6` یا `auto`. |
| `UPSTREAM_IP` | خیر | — | آی‌پی ثابت کلودفلر (در صورت تنظیم، بر روش DNS اولویت دارد). |
| `UPSTREAM_DNS_MODE` | خیر | `system` | روش `system`، `custom` (SmartDNS/DNS سفارشی)، `doh` یا `pool` (فهرست آی‌پی تمیز). |
| `UPSTREAM_DNS` / `UPSTREAM_DOH` / `UPSTREAM_IPS` | خیر | — | سرورهای DNS سفارشی، آدرس DoH (+ اختیاری `UPSTREAM_DOH_IP`) یا تا ۳۲ آی‌پی تمیز. |
| `TLS_FRAGMENT_MODE` | خیر | `off` | تقسیم هندشیک TLS (`off`، `tcp`، `tls-record`، `both`) همراه با اندازه و تأخیر قطعه. |
| `UPSTREAM_PROXY` | خیر | — | پروکسی خروجی اختیاری (`socks5://`، `socks5h://` یا `http://`). |
| `LISTEN_HOST` / `LISTEN_PORT` | خیر | `127.0.0.1` / `8080` | آدرس و پورت اجرا پشت Caddy/Nginx (یا `0.0.0.0` / `443` با گواهی دستی `TLS_CERT` و `TLS_KEY`). |

---

## عیب‌یابی سریع

| آنچه می‌بینید | چه کار کنید |
|---|---|
| باز کردن دامنه ایران یک فروشگاه نشان می‌دهد | کاملاً طبیعی است! استتار ProxyGosha از طریق سرور شما کار می‌کند. برای پنل، `/<PANEL_KEY>` را ته آدرس اضافه کنید. |
| تلگرام روی «در حال اتصال» می‌ماند | دستور `sudo tunnelgosha doctor` یا دکمه **اجرای عیب‌یاب ۵ مرحله‌ای** در پنل را بزنید تا دقیقاً مشخص شود مشکل کجاست. |
| عیب‌یاب می‌گوید دامنه به آی‌پی کلودفلر اشاره دارد | در کلودفلر ابر کنار رکورد `A` دامنه ایران نارنجی است؛ حتماً آن را **خاکستری (DNS-only)** کنید. |
| ProxyGosha اتصال تانل را رد می‌کند (`auth-reject`) | هماهنگی `RELAY_KEY` و `PUBLIC_DOMAIN` با `RELAY_DOMAIN` را چک کنید؛ اگر `RELAY_IP` گذاشته‌اید با `sudo tunnelgosha ips` هر دو IPv4/IPv6 سرور را وارد کنید. |
| مسیر سرور ایران به کلودفلر کند یا مختل است | از **IP Scanner** داخل پنل یا `sudo tunnelgosha auto-dpi` برای یافتن DNS، DoH، آی‌پی تمیز یا تقسیم TLS سالم استفاده کنید. |
| نوار بالای پنل ProxyGosha قرمز است (کانفیگ نشده) | دامنه سرور ایران را در فیلد `RELAY_DOMAIN` در **ProxyGosha → ⚡ حالت تانل** ثبت کنید و مطمئن شوید سوییچ حالت تانل روشن است. |

---

## سوالات متداول (FAQ)

<details>
<summary><b>آیا اول باید ProxyGosha را نصب کنم؟</b></summary>
بله. تانل‌گشا پل سمت ایران است که به ورکر <b><a href="https://github.com/amirmarandidev/ProxyGosha">ProxyGosha</a></b> شما روی کلودفلر وصل می‌شود. اگر اتصال مستقیم به کلودفلر روی اینترنت شما بدون مشکل است، اصلاً نیازی به TunnelGosha ندارید.
</details>

<details>
<summary><b>آیا می‌توان به‌جای دامنه از آی‌پی خام سرور ایران استفاده کرد؟</b></summary>
خیر. پروکسی WEB رسمی تلگرام آی‌پی خام را نمی‌پذیرد و گواهی HTTPS معتبر روی پورت <code>443</code> می‌خواهد. یک دامنه یا ساب‌دامین (ابر خاکستری) به آی‌پی سرور ایران وصل کنید تا Caddy گواهی SSL را خودکار بگیرد.
</details>

<details>
<summary><b>آیا در زمان قطع کامل اینترنت بین‌الملل کار می‌کند؟</b></summary>
خیر. سرور ایران همچنان برای رسیدن به کلودفلر نیاز به دسترسی بین‌الملل دارد. در زمان فیلترینگ، کندی یا اختلال، TunnelGosha و ابزارهای ضد DPI کمک می‌کنند؛ اما در قطعی کامل بین‌الملل هیچ تانل خارجی کار نمی‌کند.
</details>

<details>
<summary><b>آیا کسی می‌تواند از طریق سرور ایران به پنل مدیریت ProxyGosha وارد شود؟</b></summary>
خیر. هر دو پروژه دسترسی به مسیرهای پنل ادمین را از طریق ترافیک تانل کاملاً مسدود می‌کنند. همچنین هرگز <code>ADMIN_KEY</code> را به‌عنوان <code>RELAY_KEY</code> استفاده نکنید.
</details>

<details>
<summary><b>چطور تست‌های خودکار پروژه را اجرا کنم؟</b></summary>
با Node.js نسخه <code>&gt;= 18.18</code> و بدون نصب هیچ پکیجی، دستور <code>npm test</code> را اجرا کنید (۱۸ تست زنده سرتاسری + تست‌های واحد IP Scanner).
</details>

---

## نکات شفافیت و سلب مسئولیت

- پیش از انتقال ترافیک سنگین، قوانین و سقف ترافیک ارائه‌دهنده سرور ایران خود را بررسی کنید.
- این پروژه صرفاً برای اهداف آموزشی و استفاده شخصی ارائه شده است و مسئولیت نحوه استفاده بر عهده شماست.

---

## حمایت از پروژه

پروژه‌های TunnelGosha و **[ProxyGosha](https://github.com/amirmarandidev/ProxyGosha)** رایگان و متن‌باز هستند. برای حمایت، به مخازن ستاره بدهید یا از طریق رمزارز حمایت کنید:

- **USDT (BEP20):** `0xd593ae9D32bEA690EC62460C54BF3951aFFF7803`
- **USDT (TRC20):** `THaaHzoTwXfUfcrtYTDXRsMmk9qhnXa56M`
