# TunnelGosha — خادم نفق وسيط مكمّل لـ ProxyGosha

> جسر اختياري لمشروع **[ProxyGosha](https://github.com/amirmarandidev/ProxyGosha)**، يعمل على خادم VPS أو محلياً. بلا حزم npm، مع ماسح IP وDNS واختبار Auto-DPI ولوحة تحكم خاصة عبر المتصفح.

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

## أبرز المزايا

- 🔎 **ماسح IP وDNS متقدّم داخل لوحة الويب:** افتح **IP Scanner** من صفحة **Clean IP** أو **DNS settings** أو القائمة الجانبية لفحص خوادم DNS/DoH ونطاقات Cloudflare من خادمك، مع ترتيب النتائج حسب زمن الاستجابة (`Fastest`/`Slowest`)، ومعاينة مسودة لـ IP واحد، أو اختيار متعدد حتى 32 عنوان IP نظيف / 8 خوادم DNS متوافقة — ولا يُطبَّق أي تغيير إلا بعد **الحفظ**.
- **إعدادات مستقلة لمسار الخروج:** أبقِ نقل WebSocket الافتراضي واختر الاتصال المباشر، أو بروكسي SOCKS5/HTTP CONNECT، أو مسار VLESS-Reality عبر Xray، أو **Aether Core** (`MASQUE`، `MASQUE-in-MASQUE` / `mim`، `gool`، `gool-classic`، `wg`). توفّر أنت الملف التنفيذي لأي من المحرّكين. يمكنك ضبط DNS وعناوين الوجهة وتجزئة ClientHello في TLS بشكل مستقل. تقارن أداة **Auto-DPI** عدداً محدوداً من المسارات قبل التطبيق.
- 🎨 **لوحة ويب زجاجية مقسّمة ومتجاوبة (`/<PANEL_KEY>`):** باللغتين الإنجليزية والفارسية، مع قائمة جانبية لسبعة أقسام (`Overview`، `Network`، `Clean IP`، `DNS settings`، `TLS fragmentation`، `Relay`، `Outbound connection`) وحفظ معزول لكل قسم وإعدادات DoH جاهزة (`Cloudflare`، `Google`، `AdGuard`) وتذييل مختوم مع زر **Click to Copy** لعناوين الدعم. لا يُستخدم JavaScript إلا للنسخ الاختياري إلى الحافظة.
- ⚡ **تزامن مباشر مع [ProxyGosha v1.7.0+](https://github.com/amirmarandidev/ProxyGosha):** يعرض شريط الحالة أعلى لوحة ProxyGosha اتصال TunnelGosha مباشرة باللون الأخضر مع الإصدار وزمن الاستجابة، ويتيح تشغيل أو إيقاف النفق بنقرة واحدة.
- 🚀 **تثبيت بأمر اقتران (`--pair=`) وقائمة تفاعلية:** نزّل أمر الاقتران الخاص من **ProxyGosha → ⚡ Tunnel Mode** لإعداد Node.js وHTTPS عبر Caddy وTCP BBR وقائمة `sudo tunnelgosha`.
- 🔄 **فحص وتحديثات موثّقة من GitHub:** افحص إصدارات GitHub الرسمية من اللوحة أو عبر `node server.mjs --check-update` و`sudo tunnelgosha update --check`، وثبّت التحديثات ذرياً على Linux systemd عبر `sudo tunnelgosha update` (مع التحقق الصحي والتراجع التلقائي ومؤقّت `--auto-enable` الاختياري).

---

## ما هذا المشروع؟

في الوضع العادي يعمل **[ProxyGosha](https://github.com/amirmarandidev/ProxyGosha)** مجاناً **دون أي خادم** (`تيليجرام ← ProxyGosha على Cloudflare ← تيليجرام`).

وعندما يبطّئ مزود الإنترنت الاتصال المباشر بـ Cloudflare أو يعطّله، يتيح لك **TunnelGosha** وضع خادم VPS خاص بك كجسر آمن أمام ProxyGosha:

```text
تيليجرام  ──(HTTPS/WSS :443)──▶  TunnelGosha (خادمك الوسيط)  ──(TLS + RELAY_KEY)──▶  ProxyGosha (Cloudflare)  ──▶  تيليجرام
```

- **يبدو كموقع عادي:** أي زيارة بالمتصفح تعرض نفس المتجر التمويهي الخاص بـ ProxyGosha.
- **لا يفك تشفير المحادثات:** ينقل TunnelGosha بيانات بروتوكول تيليجرام المشفرة ولا يغيّر طريقة تشفير تيليجرام.
- **لوحة الإدارة معزولة تماماً:** يحجب ProxyGosha جميع مسارات لوحة الإدارة عن حركة النفق.
- **يكفي خادم VPS واحد:** لا يحتاج WebSocket الافتراضي إلى VPS ثانٍ أو إلى `PROXY_DO` في الـ Worker، حتى مع بروكسي صادر عادي أو Reality أو Aether.
- **بلا حزم npm:** يعمل المسار الافتراضي بـ Node.js (`>= 18.18`) فقط. Xray وAether اختياريان؛ لا يأتيان مع المشروع ولا ينزّلهما المثبّت.

---

## قبل البدء

1. **خادم [ProxyGosha](https://github.com/amirmarandidev/ProxyGosha) يعمل على Cloudflare.** استخدم نسختين متوافقتين من المصدر للتنزيلات الخاصة ووسائل النقل الجديدة.
2. **خادم VPS واحد (Ubuntu / Debian أو Docker)** لديه مسار يعمل إلى الـ Worker. البروكسي المنفصل وخادم Reality ووسيط HTTPS خيارات إضافية وليست متطلبات.
3. **نطاق موجه إلى IP الخادم (إلزامي):** بروكسي WEB الرسمي في تيليجرام يرفض عناوين IP الخام ويتطلب شهادة HTTPS صالحة على المنفذ `443` — اربط سجل DNS من نوع **`A`** على وضع **DNS-only (سحابة رمادية)** وافتح المنفذين `80` و`443`.

---

## الإعداد — ثلاث خطوات بسيطة

### الخطوة 1 — صدّر إعدادات الاقتران من ProxyGosha
1. افتح لوحة **[ProxyGosha](https://github.com/amirmarandidev/ProxyGosha)** (`https://your-cf-domain.com/<ADMIN_KEY>`).
2. اضغط **⚡ Tunnel Mode** في الشريط العلوي.
3. نزّل **أمر الاقتران (`--pair=...`)** أو ملف **TunnelGosha `.env`**. احفظ التنزيل الخاص بعيداً عن السجلات.

### الخطوة 2 — شغّل TunnelGosha على خادمك

**من مجلد مصدر TunnelGosha على Ubuntu أو Debian، شغّل أمر الاقتران الذي نزّلته:**
```bash
sudo bash install.sh --pair=<YOUR_PAIR_TOKEN>
```

**أو باستخدام Docker Compose:**
```bash
git clone https://github.com/amirmarandidev/TunnelGosha.git
cd TunnelGosha && cp .env.example .env
# أدخل الإعدادات من تنزيل .env الخاص في ProxyGosha
docker compose up -d --build
```

### الخطوة 3 — الإدارة السهلة والاتصال

اجعل قراءة `.env` والكتابة فيه للمالك فقط (الصلاحية `0600` على Unix أو تحكم مكافئ في الوصول). في تثبيت الخدمة، يملك حساب `tunnelgosha` الملف `/etc/tunnelgosha/.env`.

- **لوحة المتصفح:** يقدّم TunnelGosha اللوحة الخاصة مباشرة على `https://ir.yourdomain.ir/<PANEL_KEY>`، حتى في وضع `hop`، مع حماية CSRF. يعمل التنقل والنماذج والأدوات دون JavaScript. السكربت الوحيد مسموح به عبر `nonce` في سياسة CSP، ومخصص للنسخ إلى الحافظة؛ يمكنك أيضاً نسخ النص يدوياً. لا تظهر قيم الأسرار المخزّنة في HTML أو التشخيص. بعد ضبط `PROXY_SECRET`، صدّر رابط تيليجرام في طرفية خاصة بالأمر `node server.mjs --print-link`. يمكن أن يعرض `sudo tunnelgosha link` عنوان اللوحة وروابط تيليجرام أيضاً؛ لا تسجّل مخرجات هذين الأمرين.
- **القائمة التفاعلية:** شغّل `sudo tunnelgosha` في أي وقت دون حفظ أوامر Linux.
- **المراقبة الحية من ProxyGosha:** اضبط `RELAY_DOMAIN`. يظهر الاتصال باللون الأخضر عند نجاح فحص الحالة المصادَق عليه، وقد يعرض الشريط وسائل النقل النشطة التي أبلغ عنها TunnelGosha.

---

## وسائل نقل النفق

- الإعداد الافتراضي `RELAY_TRANSPORT=ws` يمرّر WebSocket إلى الـ Worker دون `PROXY_DO`. يجرّب `auto` بالترتيب `h2-mux` ثم `http-relay` ثم `ws` قبل قبول اتصال العميل. يتذكر غياب وسيلة النقل بعد التحقق أو رد `404` الموسوم `no-do` لمدة خمس دقائق، ويتراجع 30 ثانية عند الأعطال العابرة. يمكن إعادة طلب H2 الفاشل عبر H1 إلى القناة نفسها في الـ Durable Object نفسه. الاختيار الصريح لا ينتقل إلى وسيلة أخرى عند الفشل.
- يرسل `h2-mux` طلبات الرفع بالتتابع ويستخدم استطلاعاً طويلاً للتنزيل عبر اتصالات TLS مشتركة باتفاق ALPN `h2`، ويعمل `http-relay` بالطريقة نفسها عبر HTTPS/1.1. يتطلب كلاهما و`hop` ربط SQLite Durable Object باسم `PROXY_DO` بالفئة الحالية `ProxySessionDO`. الربط `SETTINGS_KV` اختياري لحفظ إعدادات لوحة الـ Worker فقط. يُحوّل جسر WebSocket الافتراضي؛ أما `CARRIER=https` فهو HTTP أصلاً ولا يُحوّل، لكن وضع `hop` الكامل يغلّفه أيضاً.
- لكل WebSocket محوّل إقرار رفع ومؤشر تنزيل مستقلان. لا يُستأنف النقل بعد انقطاع قصير إلا إذا ظل الـ Durable Object واتصال TCP بمركز بيانات تيليجرام قائمين. لا تُستعاد الحالة المفقودة.
- القيمة الافتراضية لـ `MAX_TRANSLATED_WS` هي `256`، ومداها `1` إلى `1024` دون تجاوز `MAX_WS_CONNS`. تحتفظ القنوات النشطة بمسارها السابق. استخدم نسختين كاملتين ومتوافقتين من المصدر. [المرجع التقني](llms-full.txt)

### وسيط HTTPS اختياري

يُختار `hop` صراحةً ولا يستخدمه `auto`. الإعداد الافتراضي `HOP_FULL_PROXY=true` يغلّف صفحة التمويه والجسر وتهيئة الجلسة، وحركة WebSocket المحوّلة، ومسارات عملاء HTTPS الحالية. مع Worker أقدم يدعم أغلفة WebSocket فقط، استخدم `HOP_FULL_PROXY=false` لإرسال التمويه وبدء الجلسة وحركة عميل HTTPS إلى الـ Worker دون المرور بالوسيط، عبر المسار الصادر المحدد وTLS متحقق منه.

- **من TunnelGosha إلى الوسيط:** اضبط `RELAY_HOP_URL` على نقطة HTTPS ثابتة بهوية متحقق منها. الحقل للكتابة فقط؛ اتركه فارغاً للإبقاء على القيمة. لا تضع بيانات اعتماد أو جزء `#` في العنوان، وأبقِ الاستعلام خاصاً. يتقدم `RELAY_HOP_IP` على `RELAY_HOP_IPS` (حتى 32 عنواناً). بدونهما، يُستخدم DNS المخصص أو DoH المختار، وإلا DNS النظام. لا تحدد عناوين الـ Worker وجهة الوسيط.
- **من الوسيط إلى الـ Worker:** اضبط [الوسيط المرجعي](../examples/hop-forwarder.mjs) باستخدام `HOP_WORKER_URL=https://your-worker.example` كأصل ثابت للـ Worker، و`HOP_LISTEN_PORT=8081` و`HOP_MAX_REQUESTS=288` كقيمتين افتراضيتين. مستمع HTTP على `127.0.0.1` فقط؛ ضعه خلف HTTPS، وقيّد الوصول الشبكي ومعدل الطلبات، وأتح `POST /envelope` فقط. يمرّر الجسم الثنائي دون تغيير إلى `/_tg_relay/v1/envelope` باستخدام الشفرة نفسها للتحقق من TLS وإعدادات خروج اختيارية للـ Worker. لا يحتاج إلى `RELAY_KEY` وليس بروكسي عاماً.
- **الحدود والثقة:** حد البيانات الوصفية 2 KiB، والرفع المحوّل 128 KiB، ورفع HTTP القديم 512 KiB، وجسم الرد 2 MiB، مع نافذة زمنية قدرها 120 ثانية. يحمي AES-GCM البيانات الوصفية والمحتوى ويربط الرد بطلبه. يمكن للوسيط رصد الأحجام والتوقيت وحجب الأغلفة أو إعادة إرسالها ضمن النافذة. قد يعيد الفحص المصادَق عليه نتائج الساعة وIP والنطاق على هيئة قيم منطقية مشفّرة دون كشف القيم الفعلية. لا تُتاح مسارات الإدارة وتظل مصادقة رموز HMAC مطلوبة.
- **سياسة الـ Worker:** اجعل `RELAY_DOMAIN` نطاق TunnelGosha العام الذي تديره، لا نطاق الوسيط. في `RELAY_IP` اسمح بعنوان الخروج الفعلي للوسيط نحو الـ Worker، لا عنوان IP النظيف للوجهة. عند تهيئة الجلسة دون وسيط، اسمح أيضاً بخروج ذلك المسار.

## مسار الاتصال الصادر

`OUTBOUND_MODE` مستقل عن `RELAY_TRANSPORT`. يختار `auto` (الافتراضي) Reality إن كان مُعدّاً، ثم Aether المُعدّ، ثم البروكسي المُعدّ، وإلا `direct`، ولا يبدّل المسار عند الفشل. يَستخدم `proxy` رابط `UPSTREAM_PROXY` من نوع `socks5://` أو `socks5h://` أو `http://` CONNECT. يعمل البروكسي وReality وAether مع `ws` بلا `PROXY_DO`.

عنوان الـ Worker الثابت (`UPSTREAM_IP`) أو قائمة `UPSTREAM_IPS` التي تتكيف مع حالة الاتصال أو DNS المخصص/DoH مستقلة عن `UPSTREAM_REALITY_CLEAN_IP`، الذي يحدد عنوان خادم Reality وحده. بدونه يُحل اسم خادم Reality الخاص به عبر DNS المخصص أو DoH المختار، وإلا عبر DNS النظام؛ لا تُستخدم قائمة عناوين الـ Worker لخادم Reality.

يقبل `UPSTREAM_REALITY_URL` روابط VLESS-Reality القياسية فقط عبر TCP أو XHTTP أو gRPC، وفق قائمة معاملات مسموح بها. اجعل `XRAY_BIN` مساراً مطلقاً لملف Xray التنفيذي الذي وفّرته وتحققت منه. عندما يكون `XRAY_SOCKS_PORT` فارغاً أو غير مضبوط، يعمل Xray كعملية فرعية غير جذرية ضمن القيود الأمنية للتطبيق، مع منفذ SOCKS محلي مؤقت يتطلب المصادقة. في تثبيت systemd، يُستخدم المنفذ `1024` إلى `65535` مع خدمة `tunnelgosha-xray.service`؛ غيّر رابطها من سطر الأوامر.

```bash
sudo tunnelgosha reality set [--xray-bin=/absolute/verified/xray] [--socks-port=PORT]
```

أدخل الرابط فقط في المطالبة المخفية في الطرفية أو عبر stdin خاص، لا في وسائط الأمر. غياب أحد الخيارين يُبقي قيمته السابقة؛ استخدم `--socks-port=` لاختيار العملية الفرعية. الأوامر الفرعية `test` و`remove` و`status` في `sudo tunnelgosha reality` تختبر المسار أو تحذف الإعداد أو تعرض الحالة دون كشف الرابط. في وضع الخدمة، يعيد `set` تشغيل Xray ويختبر المسار قبل إعادة تشغيل TunnelGosha، ويحاول استعادة الإعدادات وحالة الخدمة عند الفشل. لا يُنزّل TunnelGosha برنامج Xray.

`TLS_FRAGMENT_MODE` مستقل: يباعد `tcp` بين عمليات الكتابة، ويقسّم `tls-record` رسالة ClientHello إلى سجلات TLS صالحة، ويجمع `both` بينهما. تحترم كل وسائل النقل الإعداد لاتصالات HTTPS/WSS الصادرة من التطبيق مع تحقق صارم من الشهادة واسم المضيف. لا يعدّل مصافحة Reality التي ينفّذها Xray، ولا يزوّر الحزم أو ينفّذ إرباك DPI على مستوى الحزم، ولا يتطلب صلاحيات شبكية منخفضة المستوى في النواة.

### مسار Aether الاختياري

يختار `OUTBOUND_MODE=aether` هذا المسار صراحةً حتى مع ضبط Reality. اضبط `AETHER_BIN` على المسار المطلق لملف Aether تنفيذي محلي تتحقق منه وتوفّره بنفسك ويمكن لحساب التطبيق أو الخدمة تشغيله. لا يرفقه TunnelGosha ولا ينزّله.

- يقبل `AETHER_PROTOCOL` القيم `masque` (الافتراضي) أو `masque-h2` أو `mim` أو `gool` أو `gool-classic` أو `wg`. هذه بروتوكولات محرك Aether وليست وسائل نقل للنفق. تمرّر قيم `UPSTREAM_FAMILY` وهي `4` و`6` و`auto` الخيارات `-4` و`-6` و`--dual` بالترتيب.
- `AETHER_SCAN` اختياري: `turbo` أو `balanced` أو `thorough` أو `stealth` أو `ironclad`. و`AETHER_NOIZE` اختياري: `off` أو `light` أو `firewall` أو `balanced` أو `gfw` أو `aggressive`. تركهما فارغين يبقي الاختيار للمحرك. `AETHER_FRAGMENT` إما `true` أو `false` (الافتراضي)، وهو مستقل عن `TLS_FRAGMENT_MODE`.
- يقبل `AETHER_PEER` و`AETHER_GOOL_PEER` عنوان IP حرفياً فقط: `IPv4:port` أو `[IPv6]:port`، والمنفذ من `1` إلى `65535`. لا أسماء مضيفين ولا عناوين URL. لا يُقبل `AETHER_PEER` مع `mim`، ولا يُقبل `AETHER_GOOL_PEER` إلا مع `gool`. العنوانان يخصان المحرك لا وجهة الـ Worker.

يتصل التطبيق بـ `socks5h` على `127.0.0.1` فقط. يحل Aether اسم الـ Worker عبر النفق مهما كان `UPSTREAM_DNS_MODE`، إلا عند تحديد `UPSTREAM_IP` صراحةً؛ حتى عند تثبيت العنوان تبقى شهادة TLS واسم مضيف الـ Worker قيد التحقق. يحل Aether اسم وسيط HTTPS بالطريقة نفسها ما لم يُضبط `RELAY_HOP_IP`. لا يطلب المستمع مصادقة محلية؛ لا تكشف منفذ SOCKS للشبكة. مع `AETHER_SOCKS_PORT` فارغ يعمل المحرك كعملية فرعية بلا صلاحيات الجذر على منفذ محلي مؤقت. في تثبيت systemd يخصّص المنفذ الثابت من `1024` إلى `65535` لخدمة `tunnelgosha-aether.service`؛ اضبطها من CLI.

يضبط `sudo tunnelgosha aether set --aether-bin=/absolute/path/to/verified/aether` الإعدادات ويختار Aether صراحةً، ثم يفحص المسار قبل إعادة تشغيل النفق. تبقى الخيارات غير المذكورة على قيمها؛ استخدم `--socks-port=` للعملية الفرعية. يفحص `sudo tunnelgosha aether test` اتصال TLS الموثّق بالـ Worker، ويعرض `sudo tunnelgosha aether status` الحالة. يمسح `sudo tunnelgosha aether remove` الإعدادات ويعطّل الخدمة دون حذف الملف التنفيذي، ويعيد الوضع `aether` إلى `auto`. فحص TLS ليس اختباراً كاملاً لبروتوكول تيليجرام. [خيارات CLI الكاملة](llms-full.txt)

**الوضع المحلي:** استخدم `MITM_MODE=local` أو `--local-mitm` على Windows أو Linux أو macOS. اضبط `LISTEN_HOST=127.0.0.1` واختر `LISTEN_PORT=443` (الافتراضي محلياً) واسماً واحداً تملكه لـ `PUBLIC_DOMAIN`، مختلفاً عن اسم الـ Worker ودون محارف بدل. اربط هذا الاسم وحده بـ `127.0.0.1` في ملف `hosts`. شغّل `node server.mjs --local-mitm --ca-init` للتهيئة الصريحة عبر OpenSSL و`node server.mjs --local-mitm --ca-print` لعرض الشهادة العامة فقط. أضف الثقة يدوياً في التطبيق أو النظام؛ لا يتغير البروكسي أو مخزن الثقة تلقائياً ولا تُستخدم الشهادة المحلية للتحقق من TLS الصادر.

## التحديثات

للفحص دون تثبيت، شغّل `node server.mjs --check-update` أو `sudo tunnelgosha update --check` في تثبيت systemd. الإعداد الافتراضي `UPDATE_CHECK_ROUTE=direct` يتصل بـ GitHub مباشرةً، و`UPDATE_CHECK_ROUTE=outbound` يستخدم المسار الصادر دون إعادة استخدام عنوان الـ Worker الثابت أو قائمته. يُتحقّق من TLS في الحالتين. للفحص مهلة محددة وذاكرة مؤقتة قصيرة؛ تعذّر الوصول إلى GitHub لا يمنع بدء النفق أو تشغيل اللوحة أو تمرير الحركة.

لتثبيت إصدار أحدث في تثبيت systemd المحصّن استخدم `sudo tunnelgosha update` بالضبط. لا تثبّت لوحة التحكم تحديثات النظام. المؤقّت المنفصل `tunnelgosha-update.timer` معطّل افتراضياً؛ شغّل `sudo tunnelgosha update --auto-enable` لتفعيله و`sudo tunnelgosha update --auto-disable` لتعطيله. تثبيت النظام يتصل بـ GitHub مباشرةً؛ إعداد المسار أعلاه خاص بالفحص.

يقيّد المحدّث الطلبات وإعادات التوجيه إلى وجهات HTTPS مسموح بها على GitHub للمستودع الرسمي. يفحص أحدث بيانات الإصدار وبصمة SHA-256 المنشورة إن وُجدت، ثم يتحقق من الأرشيف أو الملفات الخام المثبتة على الالتزام المرتبط بالوسم، ومن الإصدار والبنية وصياغة الملفات. لا يعود إلى إصدار أقدم ولا يعيد تثبيت الإصدار نفسه. يتطلب تثبيت Linux برنامج `/usr/bin/python3` ومكتبته القياسية ونظام ملفات يدعم التبديل الذري للمجلدات عبر `renameat2(RENAME_EXCHANGE)`. تبقى إعدادات `.env` الخاصة وبيانات CA ووحدات systemd المحمية على حالها.

لا يتاح التثبيت من اللوحة إلا مع تشغيل `node server.mjs --supervise-updates` صراحةً لحساب مخصص غير جذري على Linux يملك تثبيتاً مستقلاً بملفات التطبيق في مجلد واحد قابل للكتابة، وله صلاحية الكتابة في مجلده الأب. لا تستخدم هذا الوضع في نسخة Git أو Docker أو تثبيت systemd المحصّن. استخدم مستمع HTTP على منفذ loopback ثابت خلف وسيط HTTPS عكسي، لا TLS أصلياً أو MITM محلياً. يُحمى طلب التثبيت بـ CSRF ويُتحقّق من صحة النسخة الجديدة بالمصادقة؛ عند فشل التشغيل يستعيد المشرف النسخة السابقة ويتحقق من سلامتها. [الشروط والحدود التقنية](llms-full.txt)

---

## مرجع الإعدادات المختصر (`.env`)

| المتغير | إلزامي | الافتراضي | الوظيفة |
|---|:---:|---|---|
| `PUBLIC_DOMAIN` | نعم | — | نطاق خادمك الوسيط (سجل `A` بدون بروكسي Cloudflare). |
| `UPSTREAM_URL` | نعم | — | رابط HTTPS لـ **[ProxyGosha](https://github.com/amirmarandidev/ProxyGosha)** على Cloudflare. |
| `RELAY_KEY` | نعم | — | مفتاح الوصول المشترك المطابق لـ ProxyGosha. |
| `PROXY_SECRET` | لا | — | سر تيليجرام من ProxyGosha (للتصدير الخاص عبر `--print-link` والفحص الكامل). |
| `PANEL_KEY` | لا | يولّده `install.sh` فقط | مفتاح المسار السري `https://your-domain/<PANEL_KEY>`؛ اللوحة معطّلة إن لم يُضبط. |
| `RELAY_TRANSPORT` | لا | `ws` | `ws` أو `auto` أو `h2-mux` أو `http-relay` أو `hop`. |
| `MAX_TRANSLATED_WS` | لا | `256` | حد اتصالات WebSocket المحوّلة (`1` إلى `1024`، بما لا يتجاوز `MAX_WS_CONNS`). |
| `RELAY_HOP_URL` | مع `hop` | — | نقطة HTTPS ثابتة للوسيط، للكتابة فقط في اللوحة. |
| `HOP_FULL_PROXY` | لا | `true` | تغليف بدء الجلسة وحركة HTTPS وWebSocket المحوّلة؛ `false` للتوافق. |
| `RELAY_HOP_IP` / `RELAY_HOP_IPS` | لا | — | عنوان ثابت أو قائمة حتى 32 عنواناً للوسيط. |
| `TUNNEL_PROFILE` | لا | `balanced` | وضع الأداء: `video` أو `balanced` أو `mobile`. |
| `UPSTREAM_FAMILY` | لا | `4` | `4` (IPv4 فقط لتجنب تعارض `RELAY_IP`)، أو `6`، أو `auto`. |
| `UPSTREAM_IP` / `UPSTREAM_IPS` | لا | — | عنوان Worker ثابت أو قائمة حتى 32 عنواناً له. |
| `UPSTREAM_DNS_MODE` | لا | `system` | `system` أو `custom` (`UPSTREAM_DNS`) أو `doh` (`UPSTREAM_DOH`) أو `pool` (`UPSTREAM_IPS`). |
| `OUTBOUND_MODE` | لا | `auto` | `auto` أو `direct` أو `proxy` أو `reality` أو `aether`. |
| `UPSTREAM_PROXY` | مع `proxy` | — | بروكسي `socks5://` أو `socks5h://` أو `http://` CONNECT. |
| `UPSTREAM_REALITY_URL` / `UPSTREAM_REALITY_CLEAN_IP` | الرابط مع `reality`، والعنوان اختياري | — | رابط VLESS-Reality الخاص وعنوان ثابت اختياري لخادم Reality. |
| `XRAY_BIN` / `XRAY_SOCKS_PORT` | الملف التنفيذي مع `reality`، والمنفذ اختياري | — | مسار Xray المطلق؛ منفذ فارغ للعملية الفرعية أو من `1024` إلى `65535` لخدمة systemd. |
| `AETHER_BIN` / `AETHER_SOCKS_PORT` | الملف التنفيذي لتشغيل Aether، والمنفذ اختياري | — | المسار المطلق للملف الموثوق؛ منفذ فارغ للعملية الفرعية أو من `1024` إلى `65535` لخدمة systemd. |
| `AETHER_PROTOCOL` / `AETHER_SCAN` / `AETHER_NOIZE` / `AETHER_FRAGMENT` | لا | `masque` / الافتراضي / الافتراضي / `false` | بروتوكول Aether (`masque`، `masque-h2`، `mim`، `gool`، `gool-classic`، `wg`) وخيارات المسح وNoize والتجزئة الاختيارية. |
| `AETHER_PEER` / `AETHER_GOOL_PEER` | لا | — | نقاط اتصال محرك Aether الحرفية (`IPv4:port` أو `[IPv6]:port`)، مستقلة عن عنوان الـ Worker. |
| `TLS_FRAGMENT_MODE` | لا | `off` | `off` أو `tcp` أو `tls-record` أو `both`، مع `TLS_FRAGMENT_LEN` و`TLS_FRAGMENT_DELAY_MS`. |
| `UPDATE_CHECK_ROUTE` | لا | `direct` | `direct` لفحص GitHub مباشرةً أو `outbound` للفحص عبر المسار الصادر المختار. |

---

## استكشاف الأخطاء السريع

**فحص Doctor:** يتحقق من اختيار العنوان، وجاهزية الخروج مع TLS موثّق، والوصول المباشر إلى الـ Worker واكتشاف الإمكانات بالمصادقة، ثم الجسر والجلسة واختبار ذهاب وإياب عبر المسار النشط (PONG من التطبيق، مع إقرار الرفع ومؤشر التنزيل عند استخدام HTTP)، وأخيراً الساعة والخروج والنطاق. يتطلب اختبار الذهاب والإياب `PROXY_SECRET`. قد ينجح المسار النشط حتى إذا فشل الاختبار المباشر، وإعلان دعم H2 لا يثبت جاهزيته.

**Auto-DPI:** يجرّب عدداً محدوداً من المسارات وفق وسائل النقل التي يعلنها الـ Worker ووجود `PROXY_DO`. دون `PROXY_SECRET` لا يؤكد نجاح جلسة. لا يغيّر Auto-DPI أو **IP Scanner** الإعدادات قبل الحفظ أو التطبيق الصريح (`--apply` في CLI).

| ما تراه | الحل |
|---|---|
| فتح النطاق يعرض متجراً عادياً | طبيعي تماماً! التمويه يعمل بنجاح؛ أضف `/<PANEL_KEY>` لفتح لوحة التحكم. |
| تيليجرام يبقى على «جاري الاتصال» | شغّل `sudo tunnelgosha doctor` لمعرفة المرحلة المتعطلة بالضبط. |
| الفاحص يحذّر أن النطاق يشير إلى Cloudflare | عطّل السحابة البرتقالية في DNS واجعلها **رمادية (DNS-only)**. |
| بطء أو حجب بين الخادم وCloudflare | استخدم **IP Scanner** في اللوحة أو شغّل `sudo tunnelgosha auto-dpi` لاختيار أفضل مسار. |

---

## ملاحظات وإخلاء مسؤولية

- راجع شروط الاستخدام وحدود الترافيك لدى مزود خادم VPS الخاص بك.
- تستخدم اختبارات Node على loopback محاكيات SOCKS بدلاً من Xray وAether. لا تغطي المحرّكين الفعليين أو WARP وحافة Cloudflare في الخدمة الفعلية أو عملاء تيليجرام أو نشر systemd على Linux.
- لا يعمل أي نفق خارجي في حال الانقطاع الكامل للإنترنت الدولي.
- هذا المشروع للأغراض التعليمية والاستخدام الشخصي فقط.

### ختم تذييل اللوحة

لإعادة توليد التذييل مرّر إلى `node scripts/seal-footer.mjs` عبر stdin كائن JSON يحوي النص `credit` والمصفوفة `wallets` بعناصر `label` و`address`. استبدل التصريحين `BUILD_SEAL` و`BUILD_SEAL_DIGEST` في `src/build-seal.mjs` بالمخرجات. يتحقق التطبيق من البصمة ويربطها مع البايتات المفكوكة بمفاتيح HMAC للوحة. الختم لإخفاء تمثيل النص فقط، وليس سريّة أو توقيع إصدار أو ضماناً أمام من يتحكم في الشفرة المصدرية.

---

## الدعم

مشروعا TunnelGosha و**[ProxyGosha](https://github.com/amirmarandidev/ProxyGosha)** مجانيان ومفتوحا المصدر. لدعم التطوير امنح المستودع نجمة أو تبرّع عبر:

- **USDT (BEP20):** `0xd593ae9D32bEA690EC62460C54BF3951aFFF7803`
- **USDT (TRC20):** `THaaHzoTwXfUfcrtYTDXRsMmk9qhnXa56M`
