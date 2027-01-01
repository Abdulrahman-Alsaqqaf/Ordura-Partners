# Ordura-Partners — External Delivery Partner Apps (`Partner A` & `Partner B`)

مستودع مستقل يضم تطبيقَي محاكاة شركات التوصيل لمنصة **ORDURA** (**Partner A — «وصّلي التجريبي»** و**Partner B — «لقمة التجريبي»**) بقاعدة برمجية مشتركة واحدة (`Single Codebase`) وإعدادات وهوية وشعارات وألوان وعناوين `API` مفصولة لكل شريك، مع ربط فعلي عبر عقود **ORDURA HTTP API `v2.4.0`** (صفر اتصال مباشر بقاعدة البيانات).

> [!NOTE]
> **إخلاء مسؤولية واضح:** التطبيقان مخصّصان لمحاكاة واختبار التكامل ثنائي الاتجاه مع منصة ORDURA عبر **HTTP APIs فقط**، ولا يمثلان شركتَي توصيل تجاريتين قائمتين أو عقد API رسمياً مع أي طرف خارجي.

---

## 1. الهيكل المعماري

```text
Ordura-Partners/
├── partners/
│   ├── partner_a/               # config.ts · theme.css · logo.svg (وصّلي التجريبي)
│   ├── partner_b/               # config.ts · theme.css · logo.svg (لقمة التجريبي)
│   └── partner_configs.test.ts  # اختبارات فصل الهوية وروابط API لكل شريك
├── contracts/ordura/            # نسخة عقود التبادل، مطابقة لنسخة مستودع ORDURA
├── shared/                      # brands.ts · models.ts · pricing.ts · cancel_window.ts · seed_catalog.ts
├── bff/                         # خادم Node.js 24 أصلي (بدون loaders خارجية)
│   ├── db/
│   │   ├── schema.sql           # مخطط PostgreSQL مستقل لكل شريك (14 جدولاً + تسلسل الطلبات)
│   │   ├── pool_factory.ts      # تجمّع اتصالات مستقل لكل شريك (Partner A / Partner B)
│   │   └── migrate.ts           # ترحيل وبذرة غير متلفة (ON CONFLICT DO NOTHING)
│   ├── auth_crypto.ts           # تشفير scrypt لكلمات المرور وتجزئة SHA-256 للجلسات
│   ├── partner_store_types.ts   # واجهة PartnerBffStore وأخطاء HTTP المنظمة
│   ├── pg_partner_store.ts      # مخزن PostgreSQL الدائم (عزل فيزيائي + Idempotency + Outbox)
│   ├── ordura_payload_builders.ts
│   ├── ordura_signer.ts         # التوقيع خادمياً فقط: ORDURA-WEBHOOK-v1 للإنتاج وORDURA-DEV-AUTH-v1 للتطوير
│   ├── partner_sim_store.ts     # وضع الذاكرة الاختياري للعرض السريع والاختبارات
│   ├── server.ts                # /api/sim/* + حسابات العملاء + CORS allowlist + fail-closed /sync/*
│   ├── pg_partner.test.ts       # اختبارات PostgreSQL الحقيقية والعزل وإعادة التشغيل
│   ├── partner_sim.test.ts
│   ├── s2_partner_sync.test.ts  # عقد المزامنة الواردة من ORDURA
│   ├── sync_reliability.test.ts # التكرار والترتيب ومطابقة الأصناف
│   ├── cancel_window.test.ts    # مهلة الإلغاء (15 ثانية)
│   └── partner_integration.test.ts # اختبارات التكامل الكامل (نجاح/فشل/تكرار/عزل/Node 24)
├── web/                         # React + TypeScript + Vite RTL المشتركة
│   ├── api/partner_api_client.ts
│   ├── components/              # PartnerLogo · PartnerHeader · OrderTracker · ...
│   └── styles/partner_theme.css
├── scripts/build_brand.mjs      # بناء معزول لكل علامة (dist/partner_a وdist/partner_b)
├── .github/workflows/ci.yml     # CI على Node.js 24 LTS
├── .env.example                 # قالب المتغيرات (دون أي أسرار)
└── package.json
```

---

### صلاحيات الطلبات

يظل الكتالوج والعروض متاحين للزائر. يتطلب إنشاء الطلب ومتابعته جلسة عميل خاصة بالتطبيق، ويبقى الطلب الجديد 15 ثانية في التطبيق قبل إرساله إلى ORDURA (`shared/cancel_window.ts`). يمكن لصاحبه إلغاؤه خلالها فلا يصل إلى المطعم، ولا يمكنه الإلغاء بعدها. الطلبات القديمة التي أُنشئت دون حساب تبقى بيانات تشغيلية ولا تُنسب تلقائياً إلى أي حساب.

تعمل جلسة المتصفح بكوكي منفصل لكل علامة مع HttpOnly وSecure وSameSite=Strict، تحت مسار API الخاص بها. وجّه طلبات الواجهة عبر وسيط من نفس الأصل، مع HTTPS في النشر، ومرّر Set-Cookie دون تعديله. تسجيل الدخول يعيد بيانات العميل فقط، والخروج يلغي الجلسة في الخادم ويمسح الكوكي.

تستخدم عمليات تغيير الحالة وإعادة إرسالها من جهة الشريك اعتماد تشغيل خادمياً خاصاً بالعلامة عبر X-Partner-Operations-Token. اضبط PARTNER_A_OPERATIONS_TOKEN وPARTNER_B_OPERATIONS_TOKEN بسرّين مختلفين فقط إن احتجت هذه العمليات. تستمر ORDURA في إرسال مزامنتها عبر اعتماد الخدمة الحالي المستقل.

## 2. التكامل الفعلي مع ORDURA Backend (`API Contract v2.4.0`)

### المسارات الفعلية المعتمدة والمرتبطة (دون اختراع أي endpoint جديد)
1. **`POST /api/v1/ingest/mock_partner_a`** و**`POST /api/v1/ingest/mock_partner_b`**
   - في الإنتاج: توقيع **`ORDURA-WEBHOOK-v1`** (`OD-07`) بمفتاح مستقل لكل مطعم وشركة.
   - محلياً: توقيع **`ORDURA-DEV-AUTH-v1`** (HMAC-SHA256 ببادئة طول بايتية مطابقة حرفياً لـ `backend/app/services/intake_service.py`).
   - يمرّر Partner A حمولة متداخلة بتوقيت `UTC` مع `revision_seq` في `ORDER_UPSERT` و`STATUS_CHANGE`.
   - يمرّر Partner B حمولة مسطّحة بتوقيت `Asia/Aden` (`UTC+03:00` مطابق لإزاحة `Asia/Riyadh` في `ordura_dev`) مع `notice_id` اختياري.
   - حماية `IDM-5`: ثبات `X-Ordura-Delivery-Id` ونفس بايتات الحمولة عند إعادة المحاولة الآمنة (`429`/`503`).
2. **`GET /api/v1/ingest/events/{raw_event_id}`**
   - طلب `GET` موقّع بجسم فارغ `b""` يقرأ الحقول الثمانية المعتمدة (`ReceiptResponse`) مع عزل `Cross-Tenant` و`Cross-Integration` (`404`).
   - متاح عبر `POST /api/sim/:brand/orders/:orderRef/receipts/refresh` وزر **«تحديث الإيصالات من ORDURA»** في الواجهة.

### المزامنة الواردة من ORDURA

ترسل ORDURA الأصناف والأسعار والتوفر والعروض وحالات الطلب إلى `/api/sim/:brand/sync/{catalog|promotions|order-status|reconcile}`. المسارات محمية بـ `X-Partner-Sync-Token`.

- التكرار لا يغيّر شيئاً، والنسخة الأقدم تُرفض بـ `STALE_VERSION_IGNORED`، والطلب المرفوض يتكرر رده نفسه عند إعادة إرساله.
- الصنف يُعرَف برقمه في التطبيق، وبالاسم المطابق فقط إذا لم يكن لأي من الطرفين رقم، فلا تُضاف نسخة ثانية عند الربط.
- حالة الطلب لا تعود إلى خطوة سابقة، ويُبلَّغ ORDURA بالحالة الجديدة عبر صندوق الإرسال. الطلب غير الموجود جوابه `404`.

لا يقرأ التطبيقان كتالوج ORDURA أو طلباتها مباشرة، لأن تلك المسارات تتطلب حساب مستخدم مطعم.

### توقيع الإنتاج (`OD-07`)

يُفعّل بـ `PARTNER_WEBHOOK_AUTH_PROTOCOL=od07`، ويتطلب وضع `live` وعنوان HTTPS. الإعدادات في [DEPLOYMENT.md](./DEPLOYMENT.md). ترفض ORDURA توقيع التطوير في الإنتاج.

### قاعدة بيانات PostgreSQL مستقلة لكل شريك (`S7`)
- **`partner_a_db`** عبر `PARTNER_A_DATABASE_URL` بدور غير متميز (`partner_a_app` دون صلاحية `CONNECT` على `partner_b_db`).
- **`partner_b_db`** عبر `PARTNER_B_DATABASE_URL` بدور غير متميز (`partner_b_app` دون صلاحية `CONNECT` على `partner_a_db`).
- صفر وصول أو اتصال بقاعدة بيانات ORDURA (`ordura_dev` أو `ordura_test`).
- تحفظ بشكل دائم: المطاعم والفروع، الأصناف والأسعار، العروض، العملاء (بـ `scrypt`) والجلسات (بـ `SHA-256`)، الطلبات وسجل الحالات، `partner_webhook_outbox`، سجل الإيصالات، مفاتيح `Idempotency`، ونسخ `sync_version`.
- مسارات العملاء الجديدة: `POST /customers/register`، `POST /customers/login`، `POST /customers/logout`، `GET /customers/me`، `GET /customers/me/orders` (جلسات معزولة كلياً لكل علامة، و`403` عند محاولة عميل الوصول لطلب عميل آخر).
- استعلام الكتالوج لأي `tenant_id`: `GET /api/sim/:brand/catalog?tenant_id=<uuid>`.

---

## 3. أوضاع التشغيل (`Live` مقابل `Demo` الاختياري)

| المتغير | القيمة | السلوك |
|---|---|---|
| `PARTNER_BFF_MODE` | `live` | **Fail-Closed:** يرسل فعلياً إلى `ORDURA_API_BASE_URL`؛ يرفض الإرسال (`503`) إذا غابت الأسرار أو الرابط ولا يعيد `202` وهمية. يرفض `/sync/*` بـ `401` إذا لم يُضبط `PARTNER_SYNC_SHARED_TOKEN`. |
| `PARTNER_BFF_MODE` | `demo` | وضع محاكاة مستقل اختياري عند غياب خادم ORDURA. |
| `VITE_PARTNER_DATA_MODE` | `bff` | **Strict:** يتصل حصراً بالـ BFF ويعرض الأخطاء الحقيقية دون أي fallback وهمي. |
| `VITE_PARTNER_DATA_MODE` | `local` | وضع تجريبي اختياري داخل المتصفح فقط. |

### مطابقة `store_id` مع بذرة التطوير المحلية `ordura_dev`
عند الربط الحي مع `ordura_dev @ 127.0.0.1:5432` المزروعة عبر `scripts/seed_dev_database.py`، اضبط في `.env.local`:

```env
PARTNER_BFF_MODE=live
ORDURA_API_BASE_URL=http://127.0.0.1:8000
PARTNER_A_STORE_ALPHA_MAIN=MOCK-A-STORE-101
PARTNER_A_STORE_ALPHA_NORTH=MOCK-A-STORE-102
PARTNER_A_STORE_BETA_CENTRAL=MOCK-A-STORE-909
PARTNER_B_STORE_ALPHA_MAIN=MOCK-B-OUTLET-202
```

> يجب أن تطابق `PARTNER_*_SENDER_ID` و`PARTNER_*_DEV_SECRET` القيم المضبوطة في `DEV_MOCK_PARTNER_CREDENTIALS_JSON` داخل خادم ORDURA (`ALLOW_DEV_MOCK_PARTNER_AUTH=true` في `development` فقط).

---

## 4. التشغيل والاختبار والبناء (Node.js 24 LTS)

```powershell
# تثبيت الاعتماديات
npm ci

# إعداد البيئة المحلية
Copy-Item .env.example .env.local

# تهيئة/ترحيل قاعدتَي PostgreSQL المستقلتين للشريكين (اختياري عند ضبط PARTNER_*_DATABASE_URL)
npm run db:migrate

# تشغيل الـ BFF مباشرةً على Node.js 24 (بدون loaders إضافية)
npm run dev:bff               # http://127.0.0.1:8100

# تشغيل تطبيقي الشريكين
npm run dev:web:partner-a     # http://localhost:5174
npm run dev:web:partner-b     # http://localhost:5175

# الفحوصات والاختبارات والبناء
npm run typecheck
npm test
npm run build:all             # يُنتج dist/partner_a وdist/partner_b
```

اختبارات قاعدة البيانات تُتخطى دون `PARTNER_A_DATABASE_URL` و`PARTNER_B_DATABASE_URL`، وتعمل كلها في CI على قاعدتين مؤقتتين. نتائج المنصة والتطبيقين معاً في [سجل الأدلة النهائية](https://github.com/Abdulrahman-Alsaqqaf/Ordura/blob/main/docs/project/final_evidence.md).

## استئناف إرسال الطلبات بعد الانقطاع

يفحص خادم PostgreSQL في وضع `live` رسائل الطلبات عند بدء التشغيل وكل 30 ثانية أثناء عمله. يعالج حتى عشرة طلبات لكل شركة في الدورة، بترتيب إصدار أحداث كل طلب. لا يعمل المؤقت أثناء نوم الخدمة. يبدأ الفحص عند عودتها.

- يُحفظ الحجز في `partner_webhook_deliveries` قبل طلب الشبكة. يمكن استعادة `PENDING` بعد دقيقتين إذا توقف المُرسل قبل تسجيل النتيجة.
- يعود `RETRYING` للمحاولة بعد دقيقة على الأقل، مع مراعاة مهلة `Retry-After` الرقمية حتى يوم واحد. لا تُعاد الرسائل المقبولة تلقائيًا. يحتاج `FAILED` مراجعة المشغل قبل استئناف الأحداث التالية للطلب نفسه.
- تحتفظ الإعادة بمعرّف الرسالة وبايتات الطلب وتُوقّع مجددًا. قد تصل الرسالة مجددًا عند انقطاع الاتصال بعد قبولها، ويمنع مفتاح التكرار في ORDURA إنشاء طلب آخر.
- لتشغيل اختبارات الاستعادة استخدم قاعدتي PostgreSQL محليتين مؤقتتين وفارغتين باسم `partner_a_isolated` و`partner_b_isolated` على `127.0.0.1` عبر متغيرَي `PARTNER_A_DATABASE_URL` و`PARTNER_B_DATABASE_URL` ثم نفّذ `npm test`. لا تستخدم قواعد التشغيل.
