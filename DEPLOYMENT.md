# نشر وصّلي ولقمة وإضافة المطاعم

## قواعد PostgreSQL المجانية

1. في [Neon Console](https://console.neon.tech/) اختر Free وأنشئ مشروعين باسم `ordura-wassali-data` و`ordura-luqma-data`. اختر منطقة Frankfurt إذا كانت متاحة. استخدم Compute وقاعدة البيانات في كل مشروع لشريك واحد، واحتفظ برابط مستقل لكل شريك. [خطط Neon](https://neon.com/docs/introduction/plans)
2. في كل مشروع اضغط **Connect** واختر رابط PostgreSQL المباشر مع TLS. ضع الرابط الأول في `PARTNER_A_DATABASE_URL` والثاني في `PARTNER_B_DATABASE_URL` في البيئة الخاصة بالتشغيل. اترك `PARTNER_DB_SSL=true` والتحقق من شهادة الخادم مفعّلًا. [اختيار الاتصال](https://neon.com/docs/connect/choose-connection)
3. من جهاز إدارة يملك الرابطين في بيئته، نفّذ:
   ```powershell
   $env:PARTNER_DISABLE_DEMO_SEED = 'true'
   $env:PARTNER_DB_SSL = 'true'
   npm run db:migrate
   ```
   الأمر ينشئ مخطط الشركاء في القاعدتين دون تحميل مطاعم ومنتجات وهمية. شغّله عند الحاجة إلى ترحيل DB قبل نشر الكود الذي يعتمد على ذلك الترحيل.

## تشغيل خادم الشركاء

استخدم [render.yaml](./render.yaml) من الفرع المعتمد لإنشاء خدمة Docker واحدة باسم `ordura-partners-bff` في مشروع ORDURA على Render. أضف رابطَي Neon في Environment، وسجّل المفاتيح التالية بقيم مستقلة. ابدأ بفحص `/api/sim/health` وتأكد أن قاعدتَي الشركاء تظهران `postgresql_up` وأن وضع الخادم `live`.

| متغير BFF | الإعداد |
| --- | --- |
| `PARTNER_A_OD07_CREDENTIALS_JSON` | JSON مفتاحه UUID المطعم وقيمته `{"key_id":"REPLACE_WITH_WASSALI_KEY_ID","secret":"REPLACE_WITH_WASSALI_64_HEX_SECRET"}` |
| `PARTNER_B_OD07_CREDENTIALS_JSON` | نفس الهيكل بمفتاح وتوقيع مستقلين للقمة |
| `PARTNER_A_SYNC_TOKEN` و`PARTNER_B_SYNC_TOKEN` | توكن مختلف لكل شركة بطول 32 حرفًا على الأقل |
| `PARTNER_A_OPERATIONS_TOKEN` و`PARTNER_B_OPERATIONS_TOKEN` | توكنان مختلفان لعمليات المشغل، مستقلان عن مفاتيح المزامنة |

في ORDURA، أضف المفاتيح المقابلة إلى `INTAKE_PRODUCTION_KEYS_JSON` وربط كل مفتاح بمعرّف المطعم والتكامل ورمز المصدر. ضع عنوان BFF وتوكن كل شركة المطابق في `OUTBOUND_SYNC_ENDPOINTS_JSON`. وصّلي تستخدم `mock_partner_a` ولقمة `mock_partner_b` داخل ORDURA. التوقيع الإنتاجي يطابق الفعل والمسار والوقت ومعرف التسليم والحمولة. جلب الإيصال GET يوقَّع بحمولة فارغة ويظل مقيدًا بالمطعم والتكامل.

## إضافة مطعم في الشركتين

1. سجّل المطعم وفروعه وتكامليه في ORDURA واحصل على UUID المطعم والفرع ومعرّف المتجر لكل شركة. في حالة وجود مطعم سابق استخدم معرّفاته الحالية. أنشئ مفتاح توقيع جديد لكل زوج مطعم/شركة وأضفه في خادم الشركاء وORDURA بنفس الربط.
2. أنشئ ملف JSON محليًا من المثال. كرّر سجل المطعم تحت `partner_b` مع معرّف متجر لقمة. احتفظ بـ UUID الفرع كما هو في ORDURA، واستعمل معرّف متجر مختلفًا لكل فرع داخل الشركة.
   ```json
   {
     "partner_a": {
       "tenantId": "REPLACE_WITH_TENANT_UUID",
       "nameAr": "REPLACE_WITH_RESTAURANT_NAME",
       "cuisineAr": "REPLACE_WITH_CUISINE",
       "deliveryFeeMinor": 0,
       "estimatedMinutes": 35,
       "branches": [{
         "branchId": "REPLACE_WITH_BRANCH_UUID",
         "branchCode": "REPLACE_WITH_BRANCH_CODE",
         "branchNameAr": "REPLACE_WITH_BRANCH_NAME",
         "cityAr": "REPLACE_WITH_CITY",
         "districtAr": "REPLACE_WITH_DISTRICT",
         "externalStoreId": "REPLACE_WITH_WASSALI_STORE_ID",
         "isActive": true
       }]
     }
   }
   ```
3. من بيئة الإدارة اضبط `PARTNER_BFF_BASE_URL` على عنوان BFF العام ووفّر توكنَي المزامنة في البيئة. نفّذ `node scripts/publish_restaurant.ts REPLACE_WITH_MANIFEST_PATH`. يمكن إعادة تشغيل الأمر بنفس الملف. إعادة التسجيل تحدّث بيانات المطعم وفروعه، والخادم يرفض نقل فرع موجود إلى مطعم مختلف. اضبط رسوم التوصيل والوقت حسب إعدادك الفعلي.
4. أرسل الكتالوج من ORDURA بعد تسجيل الفروع. افحص طلبًا من كل شريك ووصوله إلى الكاشير وعودة حالته. كرر فتح طلب من حساب عميل آخر وتحقق من استجابة الرفض.

## تحويل الواجهات والنشر لاحقًا

في Vercel على كل مشروع شريك، وجّه `/api/sim/:path*` إلى `https://REPLACE_WITH_PARTNER_BFF_HOST/api/sim/:path*` باستخدام external rewrite. اضبط `VITE_PARTNER_DATA_MODE=bff`، وأزل `VITE_PARTNER_A_API_URL` و`VITE_PARTNER_B_API_URL` و`VITE_PARTNER_BFF_BASE_URL` ليستخدم المتصفح نفس منشئ الواجهة. ضع مفاتيح التوقيع والمزامنة في الخوادم فقط. اختبر الجلسات والطلبات من Preview قبل التحويل العام.

تعديل بيانات مطعم يمر عبر أمر التسجيل والمزامنة. تعديل الكود يمر بفرع وطلب دمج وفحوصات GitHub. اربط خدمات Render بمستودعات GitHub عبر Git Provider وفعل نشر الفرع `main` بعد الدمج، بعد التأكد من صلاحيات Render على المستودعين. شركة جديدة تحتاج محوّلًا وعقد مزامنة حسب قدراتها. حافظ على قاعدة مستقلة وبيانات اعتماد مستقلة لكل شركة.

Render Free وNeon Free مناسبان للمرحلة التجريبية مع مراقبة حدود الحصة والخمول. [قيود Render Free](https://render.com/docs/free)
