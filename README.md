# Ordura-Partners — Delivery Partner Simulator Apps (`Partner A` & `Partner B`)

مستودع مستقل يضم تطبيقَي محاكاة شركات التوصيل لمنصة **ORDURA** (**Partner A — «وصّلي التجريبي»** و**Partner B — «سفرة عدن التجريبي»**) بقاعدة برمجية مشتركة واحدة (`Single Codebase`) وإعدادات وهوية وشعارات وألوان وعناوين `API` مفصولة لكل شريك.

> [!NOTE]
> **إخلاء مسؤولية واضح:** التطبيقان مخصّصان لمحاكاة التكامل ثنائي الاتجاه مع منصة ORDURA عبر **HTTP APIs فقط** (دون أي اتصال مباشر بقاعدة بيانات ORDURA)، ولا يمثلان شركتَي توصيل تجاريتين قائمتين أو عقد API رسمياً مع أي طرف خارجي.

---

## 1. الهيكل المعماري للمستودع

```text
Ordura-Partners/
├── partners/                      # إعدادات وهوية كل شريك مفصولة بالكامل
│   ├── partner_a/
│   │   ├── config.ts              # الاسم، sourceCode، الألوان، مسار الشعار، القدرات، وAPI URL
│   │   ├── theme.css              # لوحة ألوان Partner A (زمردي/مرجاني)
│   │   └── logo.svg               # شعار Partner A المستقل
│   ├── partner_b/
│   │   ├── config.ts              # الاسم، sourceCode، الألوان، مسار الشعار، القدرات، وAPI URL
│   │   ├── theme.css              # لوحة ألوان Partner B (عنابي/زعفراني)
│   │   └── logo.svg               # شعار Partner B المستقل
│   └── partner_configs.test.ts    # اختبارات فصل إعدادات وعناوين API الشريكين
├── shared/                        # نماذج البيانات المشتركة والأسعار والبذور
│   ├── brands.ts                  # السجل الموحّد لإعدادات الشركاء ومحلل API URL لكل شريك
│   ├── models.ts
│   ├── pricing.ts                 # حسابات بالريال اليمني دون كسور عائمة
│   └── seed_catalog.ts            # بذور مطاعم وأصناف يمنية مطابقة لمعرّفات ORDURA التجريبية
├── bff/                           # خادم محاكاة BFF (توقيع وWebhooks خادمية فقط)
│   ├── ordura_payload_builders.ts # حمولات mock_partner_a (UTC) وmock_partner_b (Asia/Aden)
│   ├── ordura_signer.ts           # توقيع ORDURA-DEV-AUTH-v1 خادمياً (خارج المتصفح)
│   ├── partner_sim_store.ts       # حالة المحاكاة وإعادة المحاولة الآمنة (IDM-5)
│   ├── partner_sim.test.ts
│   └── server.ts                  # خادم HTTP (`/api/sim/:brand/*`)
├── web/                           # واجهة React + TypeScript + Vite RTL المشتركة
│   ├── api/partner_api_client.ts  # عميل API-only يدعم رابط API مستقل لكل شريك
│   ├── components/                # المكوّنات المشتركة + PartnerLogo
│   ├── styles/partner_theme.css   # يستورد ملفي ألوان الشريكين المعزولين
│   ├── app.tsx
│   ├── main.tsx
│   └── partner_app.test.tsx
├── scripts/
│   └── build_brand.mjs            # بناء معزول لكل شريك (`dist/partner_a` و`dist/partner_b`)
├── .github/workflows/ci.yml       # تحقق تلقائي (Node 24 LTS: typecheck, test, both builds)
├── .env.example                   # قالب متغيرات البيئة (بدون أي أسرار)
├── .gitattributes                 # توحيد نهايات الأسطر LF
├── .gitignore
└── package.json
```

---

## 2. فصل إعدادات الشركاء

| الإعداد | Partner A (`وصّلي التجريبي`) | Partner B (`سفرة عدن التجريبي`) |
|---|---|---|
| ملف الإعدادات | `partners/partner_a/config.ts` | `partners/partner_b/config.ts` |
| ملف الألوان | `partners/partner_a/theme.css` (`#064e3b` / `#047857`) | `partners/partner_b/theme.css` (`#581228` / `#9f1239`) |
| ملف الشعار | `partners/partner_a/logo.svg` | `partners/partner_b/logo.svg` |
| متغير رابط `API` المستقل | `VITE_PARTNER_A_API_URL` | `VITE_PARTNER_B_API_URL` |
| مسار استقبال ORDURA | `/api/v1/ingest/mock_partner_a` | `/api/v1/ingest/mock_partner_b` |
| صيغة الحمولة | `Nested Rich Envelope · UTC · revision_seq` | `Flat Local-Time Ticket · Asia/Aden` |

---

## 3. التكامل مع منصة ORDURA (`API-Only` — صفر اتصال بقاعدة البيانات)

1. **مسار الطلب الوارد (`Partner App → BFF → ORDURA API`):**
   - يتواصل المتصفح مع `BFF` فقط (عبر `VITE_PARTNER_A_API_URL` / `VITE_PARTNER_B_API_URL` أو `/api/sim`) دون أي أسرار توقيع في المتصفح.
   - يوقّع `bff/ordura_signer.ts` الطلبات بـ `ORDURA-DEV-AUTH-v1` (HMAC-SHA256) ويرسلها عبر HTTP إلى `ORDURA_API_BASE_URL` (`/api/v1/ingest/mock_partner_a` و`/api/v1/ingest/mock_partner_b`) مع ثبات `X-Ordura-Delivery-Id` (`IDM-5`).
2. **مسار استقبال المزامنة (`ORDURA Sync → Partner BFF`):**
   - نقاط استقبال محمية بـ `X-Partner-Sync-Token`:
     - `POST /api/sim/:brand/sync/catalog`
     - `POST /api/sim/:brand/sync/promotions`
     - `GET /api/sim/:brand/sync/reconcile?tenant_id=...`
     - `GET /api/sim/:brand/sync/status`
   - تحمي التكرار عبر `idempotencyKey` وتمنع الكتابة بحالة أقدم عبر `syncVersion`.
   - مثال التحقق: عرض خصم `20%` على «برمة لحم بلدي» لـ Partner A فقط يغيّر سعره إلى `4,400 ر.ي` بينما يبقى سعر Partner B عند `5,500 ر.ي`، وعند انتهاء العرض يعود Partner A إلى `5,500 ر.ي`.
3. **الأمان:** لا يحتوي هذا المستودع على أي اتصال بقاعدة بيانات PostgreSQL أو أسرار حقيقية؛ انسخ `.env.example` إلى `.env.local` ولا تلتزم بملفات `.env`.

---

## 4. التشغيل والتطوير والاختبار

يتطلب **Node.js >= 22.12.0** (المعتمد في CI: **Node.js 24 LTS**).

```powershell
# تثبيت الاعتماديات
npm ci

# إعداد متغيرات البيئة المحلية (اختياري للربط الحي مع ORDURA)
Copy-Item .env.example .env.local

# التحقق من الأنواع والاختبارات
npm run typecheck
npm test

# تشغيل التطبيقين محلياً
npm run dev:web:partner-a   # http://localhost:5174
npm run dev:web:partner-b   # http://localhost:5175

# تشغيل خادم المحاكاة BFF (خادمي فقط)
npm run dev:bff             # http://127.0.0.1:8100

# بناء معزول لكل علامة (يُنتج dist/partner_a وdist/partner_b)
npm run build:partner-a
npm run build:partner-b
npm run build:all
```

---

## 5. الرفع إلى GitHub باسم `Ordura-Partners`

بعد إنشاء مستودع فارغ على GitHub باسم `Abdulrahman-Alsaqqaf/Ordura-Partners`:

```powershell
git remote add origin https://github.com/Abdulrahman-Alsaqqaf/Ordura-Partners.git
git push -u origin main
```
