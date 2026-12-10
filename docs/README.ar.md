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
  <a href="llms.txt"><b>llms.txt</b></a> •
  <a href="llms-full.txt"><b>المرجع التقني</b></a>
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
- **إعدادات مستقلة لمسار الخروج:** أبقِ نقل WebSocket الافتراضي واختر الاتصال المباشر، أو بروكسي SOCKS5/HTTP CONNECT، أو VLESS-Reality عبر Xray، أو **Aether Core**. تتيح اللوحة اختبار المسار دون تفعيله، وفحص نقاط Aether والتسجيل في WARP اختيارياً. تُضبط عناوين الوجهة وDNS وتجزئة ClientHello بصورة مستقلة.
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
- **بلا حزم npm:** يعمل المسار الافتراضي بـ Node.js (`>= 18.18`) فقط. Xray وAether اختياريان؛ لا يأتيان مع المشروع ولا يُثبَّتان تلقائياً.

---

## قبل البدء

1. **خادم [ProxyGosha](https://github.com/amirmarandidev/ProxyGosha) يعمل على Cloudflare:** اربط `ADMIN_KEY` ونطاقاً مخصصاً، ويُفضَّل ربط مساحة `SETTINGS_KV` المجانية للتحكم المباشر، مع استخدام نسختين متوافقتين من المصدر. (لا حاجة إلى `PROXY_DO` مع `ws` الافتراضي).
2. **خادم VPS واحد (Ubuntu / Debian أو Docker):** افتح المنفذين `80` و`443` (`sudo ufw allow 22,80,443/tcp`) وتأكد من توفر اتصال يعمل إلى Cloudflare والـ Worker. البروكسي المنفصل وخادم Reality وAether ووسيط HTTPS خيارات إضافية وليست متطلبات.
3. **نطاق فرعي أو نطاق خاص موجه إلى IP الخادم (إلزامي):** يرفض بروكسي WEB الرسمي في تيليجرام عناوين IP الخام ويتطلب شهادة HTTPS صالحة على المنفذ `443` — أنشئ سجل DNS من نوع **`A`** على وضع **DNS-only (سحابة رمادية — وليست برتقالية!)** وتأكد عبر `getent ahostsv4 ir.yourdomain.ir` أنه يعيد IP خادمك وليس IP تابعاً لـ Cloudflare.

---

## الإعداد الكامل خطوة بخطوة (من 0 إلى 100)

> للدليل التفصيلي الموسّع (بما في ذلك جميع الخيارات التفاعلية الـ 7 وأقسام اللوحة وقائمة `sudo tunnelgosha` وإستراتيجية التدرج عند الحجب)، راجع [الدليل الإنجليزي الكامل](../README.md) أو [الدليل الفارسي](README.fa.md).

### الخطوة 1 — صدّر إعدادات الاقتران من ProxyGosha
1. افتح لوحة **[ProxyGosha](https://github.com/amirmarandidev/ProxyGosha)** مباشرةً عبر الشبكة المفتوحة (`https://your-cf-domain.com/<ADMIN_KEY>` — لا تمرّ عبر النفق).
2. اضغط **⚡ Tunnel Mode** في الشريط العلوي.
3. اختر **Download TunnelGosha `.env`** *(المُفضّل والأكثر أماناً لتجنب وضع الرمز في سطر الأوامر)* أو **Download Pairing Command** (`--pair=...`). احفظ التنزيل الخاص بعيداً عن السجلات وGit.

### الخطوة 2 — ثبّت وشغّل TunnelGosha على خادمك
- **الطريقة أ1 — التثبيت الآمن عبر `.env` (المُوصى به لـ Ubuntu / Debian):**
```bash
git clone https://github.com/amirmarandidev/TunnelGosha.git
cd TunnelGosha
# انسخ ملف tunnelgosha.env المنزّل إلى .env وتحقق من PUBLIC_DOMAIN
chmod 600 .env
sudo bash install.sh --from-env
```
- **الطريقة أ2 — التثبيت السريع بسطر واحد (`--pair=`):**
```bash
git clone https://github.com/amirmarandidev/TunnelGosha.git
cd TunnelGosha
sudo bash install.sh --pair=<YOUR_PAIR_TOKEN>
```
*(أو شغّل `sudo bash install.sh` بلا وسائط للإدخال التفاعلي الكامل؛ ويدعم المثبّت `--domain=` و`--profile=video|balanced|mobile` و`--family=4|6|auto` و`--bbr`/`--no-bbr` و`--reset` ويعدّ Node.js 22 وCaddy Auto-HTTPS بلا HTTP/3 وخدمة `tunnelgosha`.)*

- **الطريقة ب — باستخدام Docker Compose:**
```bash
git clone https://github.com/amirmarandidev/TunnelGosha.git
cd TunnelGosha && cp .env.example .env
# أدخل الإعدادات من تنزيل .env الخاص في ProxyGosha
chmod 600 .env
docker compose up -d --build
```

- **الطريقة ج — التشغيل اليدوي (`node server.mjs` خلف Caddy أو Nginx):** انسخ `.env.example` إلى `.env`، عبّئ `PUBLIC_DOMAIN` و`UPSTREAM_URL` و`RELAY_KEY`، ثم شغّل `node server.mjs` وضع [Caddy](../examples/Caddyfile.example) أو [Nginx](../examples/nginx.conf.example) أمام `127.0.0.1:8080`.

### الخطوة 3 — الربط المتبادل في ProxyGosha والتشخيص والاتصال
اجعل قراءة `.env` والكتابة فيه للمالك فقط (`0600` على Unix أو تحكم مكافئ في الوصول). في تثبيت الخدمة، يملك حساب `tunnelgosha` الملف `/etc/tunnelgosha/.env`.

1. **استخراج الروابط وعناوين الخروج:** في طرفية خاصة شغّل `sudo tunnelgosha link` للحصول على رابط `tg://webproxy` (مع QR عند توفر `qrencode`) وعنوان اللوحة الخاصة (`https://ir.yourdomain.ir/<PANEL_KEY>` أو `?lang=fa`)، وشغّل `sudo tunnelgosha ips` لمعرفة IP الخروج الاختياري لـ `RELAY_IP`. (للتشغيل اليدوي: `node server.mjs --print-link`). لا تسجّل المخرجات.
2. **إكمال الربط في ProxyGosha:** في **ProxyGosha → ⚡ Tunnel Mode** أدخل `RELAY_DOMAIN` (و`RELAY_IP` اختيارياً)، وتأكد من تشغيل مفتاح Tunnel Mode (الأخضر)، وانتظر تحوّل شريط الحالة الحي إلى **الأخضر (متصل)**.
3. **الفحص والإدارة:** شغّل `sudo tunnelgosha doctor` (أو افتح اللوحة بدون JavaScript عبر `?section=overview|network|clean|dns|fragment|relay|outbound` وماسح `?scanner=1`)، أو افتح القائمة التفاعلية الكاملة عبر `sudo tunnelgosha`.

> في حالة تعثّر اتصال الخادم بـ Cloudflare، استخدم **IP Scanner** من اللوحة لاختيار IP نظيف وDoH متوافق، وجرّب `TLS fragmentation` و`Auto-DPI`، أو فعّل مسارات **Proxy / Reality / Aether Core (مع Get WARP keys المدمج)** دون الحاجة إلى `PROXY_DO`، أو `h2-mux`/`http-relay`/`hop` مع `PROXY_DO`.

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

`OUTBOUND_MODE` مستقل عن `RELAY_TRANSPORT`. يختار `auto` (الافتراضي) أول مسار مُعدّ وفق ترتيب **Reality > Aether > Proxy > Direct**. لا ينتقل إلى مسار آخر عند فشل الاختيار. تعمل المسارات كلها مع `ws` دون `PROXY_DO`.

### تبويبات الاتصال الصادر

افتح **Outbound connection** في اللوحة الخاصة عند `https://ir.yourdomain.ir/<PANEL_KEY>?section=outbound`. تبويبات **Automatic** و**Direct** و**Proxy** و**Reality** و**Aether Core** روابط `GET` تعمل دون JavaScript؛ فتح أحدها لا يفعّله. يعرض التبويب التلقائي الأولوية والجاهزية والمسار النشط. يظهر Aether دائماً حتى دون ملف تنفيذي.

- **Test Active Outbound** يختبر المسار النشط، بينما يختبر كل تبويب مساره بإعدادات المسودة عند الإمكان. يدل النجاح على TLS متحقق منه إلى الـ Worker أو وسيط HTTPS المختبَر، لا على نجاح جلسة تيليجرام. لا يحفظ الاختبار شيئاً ولا يغيّر المسار النشط ولا يعيد تشغيل خدمة؛ تستخدم اختبارات النمط المُدار المستمع المحفوظ. استخدم **Doctor** مع `PROXY_SECRET` لاختبار البروتوكول.
- **Save settings** يحفظ الملف دون تغيير `OUTBOUND_MODE`؛ قد تتأثر الاتصالات الجديدة إذا كان هذا الملف نشطاً أو اختاره `auto`. اختر **Use this route** أو **Save and use** لتفعيل المسار صراحةً. يعيد **Discard draft** فتح التبويب نفسه بالقيم المحفوظة؛ مغادرة القسم لا تحفظ شيئاً. قد تستمر الجلسات الحالية على مسارها السابق.
- **Direct** يعرض الإعدادات ويتيح الانتقال إلى **DNS settings** و**Clean IP** و**TLS fragmentation**. يتقدم `UPSTREAM_IP` على DNS النظام أو DNS المخصص أو DoH أو قائمة `UPSTREAM_IPS` الخاصة بالـ Worker. يُطبّق `TLS_FRAGMENT_MODE=off|tcp|tls-record|both` بصورة مستقلة، مع التحقق من شهادة التطبيق واسم المضيف، ولا يغيّر مصافحة Xray.
- **Proxy** يتضمن حقول النوع (`socks5://` أو `socks5h://` أو `http://` لـ CONNECT)، والمضيف والمنفذ واسم المستخدم وكلمة المرور الاختياريين. للرابط الملصق (`UPSTREAM_PROXY`) أولوية، وهو وبيانات الاعتماد للكتابة فقط. اتركها فارغة للإبقاء عليها مع العنوان نفسه، وأعد إدخالها أو اختر **Use no authentication** عند تغيير العنوان. يزيل **Remove saved proxy** الملف المحفوظ. لا يُفوّض `socks5h` أو CONNECT حلَّ اسم الـ Worker للبروكسي إلا في وضع DNS النظام ودون IP ثابت.

### Reality عبر Xray

أدخل عنوان الخادم ومنفذه وUUID وFlow (`none` أو `xtls-rprx-vision` مع TCP فقط) ونوع النقل وSNI وبصمة uTLS والمفتاح العام (`pbk`) والمعرّف القصير الاختياري (`sid`) وSpiderX (`spx`). يعمل TCP دون ترويسة؛ يتيح XHTTP المسار والمضيف الاختياري ووضع `auto|packet-up|stream-up|stream-one`، ويتيح gRPC اسم الخدمة وAuthority اختيارية ووضع `gun|multi`. البصمات المقبولة: `chrome`، `firefox`، `safari`، `ios`، `android`، `edge`، `360`، `qq`، `random`، `randomized`.

الرابط الكامل وUUID والمفتاح العام والمعرّف القصير حقول للكتابة فقط. ينشئ **Import as draft** مسودة خاصة على الخادم بعد التحقق من رابط `vless://` دون حفظه أو تفعيله. اترك الحقول الحساسة فارغة للاحتفاظ بقيمها، أو امسح المعرّف القصير أو إعداد Reality صراحةً. يتطلب **Export vless:// link** طلب `POST` محمياً من CSRF، وينزّل المسودة الصالحة أو الملف المحفوظ كمرفق نصي خاص دون عرض الرابط في HTML. يثبّت `UPSTREAM_REALITY_CLEAN_IP` عنوان الاتصال بخادم Reality وحده، لا هوية الاتصال أو وجهة الـ Worker. في غيابه يُستخدم DNS المخصص/DoH المختار أو DNS النظام، لا قائمة عناوين الـ Worker.

`XRAY_BIN` مسار مطلق لملف تنفيذي موثوق. مع `XRAY_SOCKS_PORT` فارغ، يعمل Xray كعملية فرعية غير جذرية بمنفذ SOCKS محلي مؤقت ومصادَق عليه. المنفذ `1024` إلى `65535` في systemd يخص `tunnelgosha-xray.service`. استخدم CLI لتغيير مسار الملف المثبّت أو إعدادات الخدمة المُدارة؛ يمكن ضبط ملف العملية الفرعية من اللوحة.

```bash
sudo tunnelgosha reality set --xray-bin=/usr/local/bin/xray --socks-port=1080
sudo tunnelgosha reality test
```

أضف `--clean-ip=IP` لتثبيت العنوان، أو `--clean-ip=` لمسحه، أو `--socks-port=` للعملية الفرعية. أدخل الرابط فقط في المطالبة المخفية أو عبر stdin خاص، لا في وسائط الأمر. يختار `set` مسار Reality صراحةً، ويعيد تشغيل خدمة Xray المُدارة ويختبرها قبل إعادة تشغيل TunnelGosha مع محاولة التراجع عند الفشل. يعرض `status` الحالة دون الرابط، ويمسح `remove` الملف دون حذف البرنامج.

### Aether Core

`AETHER_BIN` هو المسار المطلق للملف التنفيذي المتحقق منه. مع `AETHER_SOCKS_PORT` فارغ يعمل Aether كعملية فرعية غير جذرية على منفذ محلي مؤقت؛ وفي systemd يُستخدم منفذ ثابت من `1024` إلى `65535` مع `tunnelgosha-aether.service`. غيّر ملف المحرك المثبّت والإعدادات المُدارة من CLI؛ يبقى ضبط العملية الفرعية متاحاً في اللوحة. SOCKS5h على `127.0.0.1` دون مصادقة؛ لا تكشفه للشبكة. يحل Aether أسماء الـ Worker والوسيط ما لم يُضبط `UPSTREAM_IP` أو `RELAY_HOP_IP` صراحةً مع استمرار التحقق من TLS في التطبيق.

- **صيغة CLI:** `AETHER_CLI_STYLE=auto|pattng|cluvex`. يفحص TunnelGosha خيارات الملف التنفيذي عبر `--help`. يستخدم MASQUE الافتراضي المتوافق على IPv4 الخيارين `--masque -4` أو `--protocol masque --ip v4`، مع إعداد خاص ومستمع محلي وHTTP/3 والتحقق من TLS والمسح `balanced`. لا يُستبدل خيار غير مدعوم بصمت.
- **البروتوكول والنقاط:** `AETHER_PROTOCOL=masque|masque-h2|mim|gool|gool-classic|wg` (الافتراضي `masque`) ليس وسيلة نقل للنفق. يحدد `UPSTREAM_FAMILY=4|6|auto` استخدام IPv4 أو IPv6 أو كليهما. `AETHER_PEER` للمحرك لا للـ Worker؛ و`AETHER_GOOL_PEER` نظير داخلي لـ `gool` فقط. استخدم `IPv4:port` أو `[IPv6]:port`؛ يتطلب تثبيت النظير الخارجي خياراً معلناً يدعمه البروتوكول.
- **المسح والتمويه وإعادة الاتصال:** `AETHER_SCAN=default|turbo|balanced|thorough|stealth|ironclad`؛ يستخدم `default` القيمة `balanced`، وتقابل `stealth` قيمة `verified` في Cluvex حين تعلنها المساعدة. `AETHER_NOIZE=auto|off|light|firewall|balanced|gfw|aggressive`، و`auto` يعني إعداد المحرك الافتراضي. `AETHER_FRAGMENT=false|true` لتجزئة المحرك لا التطبيق، و`AETHER_QUICK_RECONNECT=false|true` لإعادة الاتصال السريعة.
- **عقدة الخروج:** `AETHER_EXIT_NODE=freedom|psiphon|tor|custom`، و`AETHER_PSIPHON=off|auto|US|DE|NL|GB|FR|CA|JP|SG`، و`AETHER_TOR=false|true`. يمكن ترك `AETHER_DIAL_MODE` فارغاً أو ضبطه على `oob.0`، و`AETHER_FINALMASK` فارغ أو كائن JSON محدود ومتحقق منه. لا توفر إصدارات Aether الأصلية من Cluvex وPattN/PattNG خيارات أصلية للخروج المخصص أو `dialMode` أو `finalMask`؛ تستخدم واجهة PattN محرك Xray لها. لا تُرسل الخيارات غير المعلنة وتُرفض الإعدادات غير المدعومة.
- **المعاينة والمسح:** يُحدّث طلب `POST` محمي من CSRF معاينة الأمر دون إظهار المفاتيح أو مسار الحالة الخاصة أو قيمة القناع. يفحص مسح النقطة أثر WARP من Cloudflare عبر محرك محلي معزول عندما يتوفر محرك متوافق وتسجيل WARP. وإلا فبديل MASQUE لا يثبت إلا شهادة TLS واسم مضيف Cloudflare والتفاوض على ALPN `h2`، ولا يختبر WARP أو QUIC أو UDP. لا يُعتد بنتيجة TCP مع WireGuard. تبقى النقطة الناتجة مسودة غير محفوظة.

```bash
sudo tunnelgosha aether set --aether-bin=/usr/local/bin/aether --cli-style=auto --socks-port=
sudo tunnelgosha aether test
sudo tunnelgosha aether status
```

يختار `set` مسار Aether صراحةً ويختبره قبل إعادة تشغيل النفق. يزيل `sudo tunnelgosha aether remove` الملف ويعطّل الخدمة المُدارة، ولا يحذف الملف التنفيذي أو تسجيل WARP. [خيارات CLI الكاملة](llms-full.txt)

### التسجيل في WARP وتثبيت المحرّكات

يتصل **Get WARP keys** حصراً بـ `api.cloudflareclient.com` عبر TLS مع التحقق من الشهادة واسم المضيف. الوضع الافتراضي مباشر مع محلّل DoH مدمج وتجزئة TLS ClientHello التلقائية لتجاوز DPI، ولا يلجأ إلى عناوين التجمع المثبّتة من المستخدم إلا كملاذ أخير؛ ويمكن اختيار المسار الصادر النشط. تُخزَّن هويتا WireGuard X25519 وMASQUE P-256 منفصلتين في مجلد `.aether` الخاص بجانب `ENV_FILE` افتراضياً. إن عيّنت `AETHER_STATE_DIR` فليكن مساراً مطلقاً للمالك فقط. تعرض الشارات حالة الجاهزية لا المفاتيح أو الرموز.

اترك الحقول فارغة لـ WARP العادي. في Zero Trust سجّل الدخول في المتصفح بحساب مخوّل على `https://<team>.cloudflareaccess.com/warp` وقدّم معرّف الفريق وJWT التسجيل قصير العمر من `token` في استدعاء تطبيق WARP؛ لا يكفي اسم الفريق وحده. تعمل هوية الفريق مع `wg` و`masque` و`masque-h2` فقط؛ لا تُستبدل بهوية شخصية في الأنفاق المتداخلة. ترخيص WARP+ الشخصي اختياري ولا يُستخدم مع الفريق. لا يُحفظ JWT ولا الترخيص.

```bash
sudo tunnelgosha aether get-warp-keys --via=direct
```

يستخدم `--via=outbound` المسار الصادر النشط. أدخل معرّف الفريق ثم JWT ثم الترخيص في المطالبات المخفية، أو عبر 0 إلى 3 أسطر stdin خاصة مع إبقاء الأسطر الفارغة قبل القيم اللاحقة. يمسح **Clear WARP keys** أو `sudo tunnelgosha aether clear-warp-keys` الحالة المحلية فقط. بعد التسجيل أو المسح، نفّذ `sudo systemctl restart tunnelgosha-aether.service` للخدمة المُدارة؛ قد تنتهي الجلسات القائمة باستخدام هويتها السابقة.

```bash
sudo tunnelgosha reality install-core --file=/path/to/asset --sha256="$TRUSTED_SHA256"
sudo tunnelgosha aether install-core --file=/path/to/asset --sha256="$TRUSTED_SHA256"
```

قدّم ملفاً تنفيذياً أو أرشيفاً محلياً موثوقاً (أو `--file=-` من stdin) وبصمة SHA-256 من مصدر موثوق. يقبل CLI صراحةً `--url=` لملف إصدار محدد ومسموح به على GitHub. يُفحص SHA-256 للنسخة المرحلية قبل قراءة الأرشيف، ولا يُثبَّت سوى الملف التنفيذي بصلاحية `0755` تحت `/usr/local/bin/`. استعمل المسار المطبوع في `set`. لا يُفعّل المثبّت المسار أو يعيد تشغيل الخدمات، ولا تنزيل للمحرّكات من اللوحة.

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
| `AETHER_STATE_DIR` / `AETHER_CLI_STYLE` | لا | `.aether` بجانب `ENV_FILE` / `auto` | مجلد تسجيل خاص (مسار مطلق عند تخصيصه) وصيغة `auto` أو `pattng` أو `cluvex`. |
| `AETHER_PROTOCOL` / `AETHER_SCAN` / `AETHER_NOIZE` / `AETHER_FRAGMENT` | لا | `masque` / `default` / `auto` / `false` | بروتوكول محرك Aether والمسح والتمويه والتجزئة. |
| `AETHER_PEER` / `AETHER_GOOL_PEER` | لا | — | نقاط اتصال محرك Aether الحرفية (`IPv4:port` أو `[IPv6]:port`)، مستقلة عن عنوان الـ Worker. |
| `AETHER_QUICK_RECONNECT` / `AETHER_EXIT_NODE` / `AETHER_PSIPHON` / `AETHER_TOR` | لا | `false` / `freedom` / `off` / `false` | إعدادات إعادة الاتصال وتسلسل الخروج بحسب دعم المحرك. |
| `AETHER_DIAL_MODE` / `AETHER_FINALMASK` | لا | فارغ / فارغ | `oob.0` أو قناع JSON محدود؛ لا خيارات أصلية لهما في Aether القياسي. |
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
