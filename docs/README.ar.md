# TunnelGosha — خادم نفق وسيط مكمّل لـ ProxyGosha

> الجسر الاختياري الرسمي على خادم VPS لمشروع **[ProxyGosha](https://github.com/amirmarandidev/ProxyGosha)**. تثبيت بسطر واحد، دون أي حزم خارجية، مع ماسح IP وDNS مدمج، واختبار تلقائي ضد DPI، ولوحة تحكم خاصة عبر المتصفح.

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
> 🔗 **المشروع الأساسي مطلوب أولاً:** يعمل TunnelGosha مع **[ProxyGosha](https://github.com/amirmarandidev/ProxyGosha)** (بروكسي WEB المجاني لتيليجرام على Cloudflare Workers). إذا لم تُعدّ ProxyGosha بعد، ابدأ بدليل الإعداد هناك خلال 5 دقائق.  
> 📢 **قناة تيليجرام:** انضم إلى **[t.me/amirdotlog](https://t.me/amirdotlog)** لآخر التحديثات والنطاقات النظيفة.  
> 🔴 **قناة يوتيوب:** شاهد الشروحات على **[youtube.com/@amirmarandidev](https://www.youtube.com/@amirmarandidev)**.

---

## ✨ ما الجديد في الإصدار v1.2.0

- 🔎 **ماسح IP وDNS مدمج داخل لوحة الويب:** اضغط **IP Scanner** بجانب إعداد DNS لفحص خوادم DNS وDoH أو نطاقات IP الخاصة بـ Cloudflare مباشرة من خادمك، وتعبئة النتائج المؤكدة بنقرة واحدة قبل الحفظ.
- 🛡️ **محرك ذكي لتجاوز DPI واختبار Auto-DPI تلقائي:** اختر طريقة اتصال خادمك بـ **[ProxyGosha](https://github.com/amirmarandidev/ProxyGosha)** — DNS مخصص/SmartDNS، أو DoH، أو قائمة IP نظيفة مع تبديل تلقائي، أو تجزئة مصافحة TLS (مع بقاء التحقق الكامل من الشهادة)، أو التمرير عبر بروكسي SOCKS5/HTTP. استخدم **Auto-DPI** لمقارنة المسارات بأمان قبل التطبيق.
- 🎨 **لوحة ويب زجاجية محدّثة ومتجاوبة (`/<PANEL_KEY>`):** واجهة داكنة أنيقة باللغتين الإنجليزية والفارسية (بدون JavaScript ومتوافقة مع الهاتف)، لتبديل الأوضاع (`video` / `balanced` / `mobile`) ونسخ روابط تيليجرام وتشغيل الفحص ذي الـ 5 مراحل دون قطع الجلسات النشطة.
- ⚡ **تزامن مباشر مع [ProxyGosha v1.7.0+](https://github.com/amirmarandidev/ProxyGosha):** يعرض شريط الحالة أعلى لوحة ProxyGosha اتصال TunnelGosha مباشرة باللون الأخضر مع الإصدار وزمن الاستجابة، ويتيح تشغيل أو إيقاف النفق بنقرة واحدة.
- 🚀 **تثبيت تلقائي بسطر واحد (`--pair=`) وقائمة تفاعلية:** الصق أمراً واحداً من **ProxyGosha → ⚡ Tunnel Mode** لتثبيت Node.js وشهادة SSL التلقائية عبر Caddy وتسريع TCP BBR وقائمة `sudo tunnelgosha`.

---

## ما هذا المشروع؟

في الوضع العادي يعمل **[ProxyGosha](https://github.com/amirmarandidev/ProxyGosha)** مجاناً **دون أي خادم** (`تيليجرام ← ProxyGosha على Cloudflare ← تيليجرام`).

وعندما يبطّئ مزود الإنترنت الاتصال المباشر بـ Cloudflare أو يعطّله، يتيح لك **TunnelGosha** وضع خادم VPS خاص بك كجسر آمن أمام ProxyGosha:

```text
تيليجرام  ──(HTTPS/WSS :443)──▶  TunnelGosha (خادمك الوسيط)  ──(TLS + RELAY_KEY)──▶  ProxyGosha (Cloudflare)  ──▶  تيليجرام
```

- **يبدو كموقع عادي:** أي زيارة بالمتصفح تعرض نفس المتجر التمويهي الخاص بـ ProxyGosha.
- **لا يمكنه قراءة رسائلك:** تيليجرام يشفر كل المحادثات، ولا ينقل TunnelGosha سوى البيانات المشفرة.
- **لوحة الإدارة معزولة تماماً:** يحجب ProxyGosha جميع مسارات لوحة الإدارة عن حركة النفق.
- **بدون مكتبات خارجية:** يعمل مباشرة على Node.js (`>= 18.18`).

---

## قبل البدء

1. **خادم [ProxyGosha](https://github.com/amirmarandidev/ProxyGosha) يعمل على Cloudflare (`v1.6.0+` ويُفضل `v1.7.0+`).**
2. **خادم VPS (Ubuntu / Debian أو Docker)** يمتلك وصولاً إلى Cloudflare.
3. **نطاق موجه إلى IP الخادم (إلزامي):** بروكسي WEB الرسمي في تيليجرام يرفض عناوين IP الخام ويتطلب شهادة HTTPS صالحة على المنفذ `443` — اربط سجل DNS من نوع **`A`** على وضع **DNS-only (سحابة رمادية)** وافتح المنفذين `80` و`443`.

---

## الإعداد — ثلاث خطوات بسيطة

### الخطوة 1 — انسخ أمر التثبيت من ProxyGosha
1. افتح لوحة **[ProxyGosha](https://github.com/amirmarandidev/ProxyGosha)** (`https://your-cf-domain.com/<ADMIN_KEY>`).
2. اضغط **⚡ Tunnel Mode** في الشريط العلوي.
3. انسخ **أمر التثبيت بسطر واحد (`--pair=...`)**.

### الخطوة 2 — شغّل TunnelGosha على خادمك

**الطريقة الأسرع (سطر واحد على Ubuntu / Debian):**
```bash
curl -fsSL https://raw.githubusercontent.com/amirmarandidev/TunnelGosha/main/install.sh | sudo bash -s -- --pair=<YOUR_PAIR_TOKEN>
```

**أو باستخدام Docker Compose:**
```bash
git clone https://github.com/amirmarandidev/TunnelGosha.git
cd TunnelGosha && cp .env.example .env
# الصق محتوى .env الجاهز من ProxyGosha -> Tunnel Mode
docker compose up -d --build
```

### الخطوة 3 — الإدارة السهلة والاتصال
- **لوحة المتصفح:** شغّل `sudo tunnelgosha link` للحصول على رابط اللوحة الخاصة (`https://ir.yourdomain.ir/<PANEL_KEY>`) لإدارة السرعة و**IP Scanner** و**Auto-DPI** والفحص ذي الـ 5 مراحل.
- **القائمة التفاعلية:** شغّل `sudo tunnelgosha` في أي وقت دون حفظ أوامر Linux.
- **المراقبة الحية من ProxyGosha:** أدخل نطاق خادمك في `RELAY_DOMAIN` داخل **ProxyGosha → ⚡ Tunnel Mode** ليتحول الشريط العلوي إلى **الأخضر (متصل)** تلقائياً.

---

## مرجع الإعدادات المختصر (`.env`)

| المتغير | إلزامي | الافتراضي | الوظيفة |
|---|:---:|---|---|
| `PUBLIC_DOMAIN` | نعم | — | نطاق خادمك الوسيط (سجل `A` بدون بروكسي Cloudflare). |
| `UPSTREAM_URL` | نعم | — | رابط HTTPS لـ **[ProxyGosha](https://github.com/amirmarandidev/ProxyGosha)** على Cloudflare. |
| `RELAY_KEY` | نعم | — | مفتاح الوصول المشترك المطابق لـ ProxyGosha. |
| `PROXY_SECRET` | لا | — | سر تيليجرام من ProxyGosha (لإظهار روابط الاتصال والفحص الكامل). |
| `PANEL_KEY` | لا | *(تلقائي)* | مسار سري للوحة الويب `https://your-domain/<PANEL_KEY>`. |
| `TUNNEL_PROFILE` | لا | `balanced` | وضع الأداء: `video` أو `balanced` أو `mobile`. |
| `UPSTREAM_FAMILY` | لا | `4` | `4` (IPv4 فقط لتجنب تعارض `RELAY_IP`)، أو `6`، أو `auto`. |
| `UPSTREAM_DNS_MODE` | لا | `system` | `system`، أو `custom`، أو `doh`، أو `pool` (قائمة IP نظيفة). |
| `TLS_FRAGMENT_MODE` | لا | `off` | تجزئة مصافحة TLS (`off` / `tcp` / `tls-record` / `both`). |
| `UPSTREAM_PROXY` | لا | — | بروكسي صادر اختياري (`socks5://` أو `socks5h://` أو `http://`). |

---

## استكشاف الأخطاء السريع

| ما تراه | الحل |
|---|---|
| فتح النطاق يعرض متجراً عادياً | طبيعي تماماً! التمويه يعمل بنجاح؛ أضف `/<PANEL_KEY>` لفتح لوحة التحكم. |
| تيليجرام يبقى على «جاري الاتصال» | شغّل `sudo tunnelgosha doctor` لمعرفة المرحلة المتعطلة بالضبط. |
| الفاحص يحذّر أن النطاق يشير إلى Cloudflare | عطّل السحابة البرتقالية في DNS واجعلها **رمادية (DNS-only)**. |
| بطء أو حجب بين الخادم وCloudflare | استخدم **IP Scanner** في اللوحة أو شغّل `sudo tunnelgosha auto-dpi` لاختيار أفضل مسار. |

---

## ملاحظات وإخلاء مسؤولية

- راجع شروط الاستخدام وحدود الترافيك لدى مزود خادم VPS الخاص بك.
- لا يعمل أي نفق خارجي في حال الانقطاع الكامل للإنترنت الدولي.
- هذا المشروع للأغراض التعليمية والاستخدام الشخصي فقط.

---

## الدعم

مشروعا TunnelGosha و**[ProxyGosha](https://github.com/amirmarandidev/ProxyGosha)** مجانيان ومفتوحا المصدر. لدعم التطوير امنح المستودع نجمة أو تبرّع عبر:

- **USDT (BEP20):** `0xd593ae9D32bEA690EC62460C54BF3951aFFF7803`
- **USDT (TRC20):** `THaaHzoTwXfUfcrtYTDXRsMmk9qhnXa56M`
