# Ordura-Partners — External Delivery Partner Apps (`Partner A` & `Partner B`)

مستودع مستقل يضم تطبيقَي محاكاة شركات التوصيل لمنصة **ORDURA** (**Partner A — «وصّلي التجريبي»** و**Partner B — «سفرة عدن التجريبي»**) بقاعدة برمجية مشتركة واحدة (`Single Codebase`) وإعدادات وهوية وشعارات وألوان وعناوين `API` مفصولة لكل شريك، مع ربط فعلي عبر عقود **ORDURA HTTP API `v2.3.0`** (صفر اتصال مباشر بقاعدة البيانات).

> [!NOTE]
> **إخلاء مسؤولية واضح:** التطبيقان مخصّصان لمحاكاة واختبار التكامل ثنائي الاتجاه مع منصة ORDURA عبر **HTTP APIs فقط**، ولا يمثلان شركتَي توصيل تجاريتين قائمتين أو عقد API رسمياً مع أي طرف خارجي.

---

## 1. الهيكل المعماري

```text
Ordura-Partners/
├── partners/
│   ├── partner_a/               # config.ts · theme.css · logo.svg (وصّلي التجريبي)
│   ├── partner_b/               # config.ts · theme.css · logo.svg (سفرة عدن التجريبي)
│   └── partner_configs.test.ts  # اختبارات فصل الهوية وروابط API لكل شريك
├── shared/                      # brands.ts · models.ts · pricing.ts · seed_catalog.ts
├── bff/                         # خادم Node.js 24 أصلي (بدون loaders خارجية)
│   ├── ordura_payload_builders.ts
│   ├── ordura_signer.ts         # توقيع ORDURA-DEV-AUTH-v1 خادمياً فقط
│   ├── partner_sim_store.ts     # Fail-closed live mode + demo mode + Receipt polling
│   ├── server.ts                # /api/sim/* + CORS allowlist + fail-closed /sync/*
│   ├── partner_sim.test.ts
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

## 2. التكامل الفعلي مع ORDURA Backend (`API Contract v2.3.0`)

### المسارات الفعلية المعتمدة والمرتبطة (دون اختراع أي endpoint جديد)
1. **`POST /api/v1/ingest/mock_partner_a`** و**`POST /api/v1/ingest/mock_partner_b`**
   - توقيع **`ORDURA-DEV-AUTH-v1`** (HMAC-SHA256 ببادئة طول بايتية مطابقة حرفياً لـ `backend/app/services/intake_service.py`).
   - يمرّر Partner A حمولة متداخلة بتوقيت `UTC` مع `revision_seq` في `ORDER_UPSERT` و`STATUS_CHANGE`.
   - يمرّر Partner B حمولة مسطّحة بتوقيت `Asia/Aden` (`UTC+03:00` مطابق لإزاحة `Asia/Riyadh` في `ordura_dev`) مع `notice_id` اختياري.
   - حماية `IDM-5`: ثبات `X-Ordura-Delivery-Id` ونفس بايتات الحمولة عند إعادة المحاولة الآمنة (`429`/`503`).
2. **`GET /api/v1/ingest/events/{raw_event_id}`**
   - طلب `GET` موقّع بجسم فارغ `b""` يقرأ الحقول الثمانية المعتمدة (`ReceiptResponse`) مع عزل `Cross-Tenant` و`Cross-Integration` (`404`).
   - متاح عبر `POST /api/sim/:brand/orders/:orderRef/receipts/refresh` وزر **«تحديث الإيصالات من ORDURA»** في الواجهة.

### النواقص الموثّقة في عقد ORDURA `v2.3.0` (لا توجد Endpoints لها حالياً)
1. **قراءة الكتالوج والأسعار والتوفر للشركاء:** مسارات `/api/v1/catalog/*` تتطلب `Bearer JWT` لمستخدم مطعم ولا تتضمن `base_price` أو `description` أو `is_available` أو `promotions`.
2. **قراءة حالة الطلب القانونية للشركاء:** مسارات `/api/v1/orders/*` تتطلب `Bearer JWT` لمستخدم مطعم؛ المتاح للشريك هو إيصال الاستيعاب `derived_state` فقط عبر `/api/v1/ingest/events/{raw_event_id}`.
3. **المزامنة الصادرة (`ORDURA → Partner`):** غير مبنية في Backend `v2.3.0` (تنتظر قرار `ADR-007` و`Migration 007` و`v2.4.0`).
4. **بروتوكول التوقيع الإنتاجي (`OD-07`):** المتاح حالياً `ORDURA-DEV-AUTH-v1` (بيئتا `development` و`testing` فقط)؛ الإنتاج يفشل مغلقاً لحين اعتماد `OD-07`.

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
