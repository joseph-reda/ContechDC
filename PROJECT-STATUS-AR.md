# Contech DC Dashboard — ملخص المشروع وسجل العمل

**تاريخ التقرير:** 2026-11-29
**المسار المعتمد:** `F:\Projects\COntech\ContechDC`
**المستودع:** `https://github.com/joseph-reda/ContechDC`
**الفرع الحالي:** `design/direction-c`
**آخر التزام:** `dde11ef`

---

## 1. ما هو المشروع

نظام محلي لإدارة ومراقبة المستندات في مشاريع المقاولات، يعمل بالكامل على الجهاز دون خدمات خارجية.

التقنية:

```
Frontend   React 19 + Vite 7 + React Router 7 + Tailwind 4
Backend    Node.js + Express-like self-built router
Database   SQLite محلي (node:sqlite)
```

الأدوار الأربعة:

| الدور | الوظيفة |
|---|---|
| `engineer` | يرفع الطلبات ويتابع سجلات قسمه |
| `head` | رئيس قسم، نفس صلاحيات المهندس |
| `dc` | مراقب المستندات، يدير الطابور والأرشيف |
| `admin` | إدارة الحسابات والمشاريع والإعدادات |

أنواع المستندات:

```
IR       Inspection Request
CPR      Concrete Pouring Request
PPIR     Post Pour Inspection Report
TR       Test Report
SD       Shop Drawing
REVISION مراجعة مرتبطة بمستند أصلي
```

الإجراءات الأربعة: `A` معتمد، `B` معتمد مع ملاحظات، `C` أعد الإرسال، `D` مرفوض.

---

## 2. نقطة البداية

عند بداية العمل كان المشروع يحتوي ثلاثة منتجات بصرية مختلفة في مستودع واحد:

- صفحة دخول كحلية أنيقة
- جداول مراقب المستندات بكحلي مسطّح
- صفحات المهندس والإدارة بشبكة Tailwind افتراضية وإيموجي

مع مشاكل مُقاسة: تباين منخفض، عناصر لمس صغيرة، ثنائية في نظام الألوان، ولا حالات تحميل.

المطلوب كان: هوية بصرية جديدة كاملة، وحركة، وتوحيد الشاشات.

---

## 3. ما أُنجز

### 3.1 اختيار الاتجاه البصري

عرضت أربعة اتجاهات كاملة لصفحة الدخول، كل واحد صفحة حقيقية تعمل:

| الاتجاه | الهوية | الحالة |
|---|---|---|
| A — Register | ورق كريمي وحبر أسود | مرجع فقط |
| B — Drafting sheet | رصاصي وليموني حادّ | مرجع فقط |
| C — Field manual | رملي وأخضر غابات وصدأ | **المعتمد** |
| D — Hard contrast | أبيض عظمي وقرمزي | مرجع فقط |

الاتجاه C هو المطبّق الآن في التطبيق.

الخطوط (مستضافة داخل المشروع، تعمل بلا إنترنت):

```
Newsreader Variable   العناوين
Karla Variable        النصوص
Gloock                عنوان شاشة الدخول فقط
Archivo Variable      اتجاهات B و D
IBM Plex Mono         الأرقام والتسميات الصغيرة
```

### 3.2 شاشة تسجيل الدخول

`/login` صارت باتجاه C: خلفية رملية، عنوان سيريف، لوح ورقي مرتفع، وتحقّق من البيانات فعليًا أمام الواجهة البرمجية.

ملف `LoginPage.jsx` القديم ما زال على القرص لكنه غير مرتبط بأي مسار. الصفحة الحيّة هي:

```
src/pages/login-variants/LoginVariantC.jsx
```

### 3.3 سجلاتي عند المهندس

`/engineer-records` بُنيت من الصفر كمكوّن موحّد.

الإصلاح الجوهري في الخلفية: كان الخادم يرشّح بالسطر:

```js
item.user === req.user.username
```

فصار الترشيح على **القسم كاملًا**:

```js
canonicalDepartment(item.department) === canonicalDepartment(user.department)
```

النتيجة: المهندس يرى كل سجلات قسمه، بما فيها Archived، لا سجلاته وحده.

الأعمدة بعد آخر تعديل:

```
Document
Location
Description                    ← كامل بلا قص
Attachments & References
Downloaded / Archived          ← عمود واحد بسطرين وتواريخ
Action                          ← للقراءة فقط
```

### 3.4 صندوق الفلترة القابل للبحث

مكوّن جديد `Combobox` يعمل في أربع شاشات:

- الكتابة تنقّي القائمة فورًا
- أسهم و Enter و Escape من لوحة المفاتيح
- في الموقع والوصف يقبل نصًا حرًا يُترجم إلى "يحتوي"

### 3.5 توحيد العرض بين الشاشات الثلاث

مكوّن واحد `RecordsWorkspace` يخدم:

| الوضع | المسار | الفرق |
|---|---|---|
| `mine` | `/engineer-records` | بلا عمود إجراءات |
| `queue` | `/dc/all` | بلا عمود Action، مع أزرار عمل |
| `archive` | `/dc-archive` | Action + Restore |

### 3.6 أزرار العمل المنقولة

كانت تعيش داخل الشاشات القديمة، فنُقلت:

```
Word
Cover Word (CPR)
Checklist · 2 pages
Copy
Archive
Complete
Copy visible rows
Restore
```

مع رسائل إشعار (`toast`) بعد كل إجراء.

### 3.7 صفحة التقارير

`/dc/reports` و `/engineer/reports` على تصميم واحد:

- ستة مؤشرات
- أربعة رسوم بيانية (مشروع، نوع، Action، تاريخ)
- تصدير كل رسم `PNG` و `SVG`
- تصدير `Excel (.xlsx)` و `CSV`

وصلاحية خلفية جديدة `requireReportsAccess` تفتح التقارير للمهندس بشرط حصرها في قسمه.

### 3.8 صفحة طلب المهندس

`/engineer` أعيد تنسيقها بالكامل على اتجاه C مع الحفاظ الحرفي على كل المنطق:

- تسلسل المشروع ثم الموقع ثم الوصف
- الوصف النهائي التلقائي
- المرفقات وقائمة الـ checklist ومراجع الرسومات
- نوع CPR وحقله الخاص
- نافذة إنشاء المراجعة

وأُزيلت الرموز التعبيرية من العناوين والأزرار.

### 3.9 شاشات المراقب الفرعية

`/dc/ir` و `/dc/cpr` و `/dc/tr` استفادت من مكوّن واحد:

- رأس موحّد مع روابط الأقسام
- رؤوس جداول فاتحة بدل الكحلي الغامق
- أزرار الصف بترتيب وزني واضح

### 3.10 شاشة التنقّل بين الصفحات

استُبدل مؤشر التحميل القديم بشاشة كاملة:

- علامة Contech تُرسم بالسحب
- العنوان يصعد بتلاشٍ
- خط أفقي يمسح الشاشة كمؤشر تقدّم
- تحترم `prefers-reduced-motion`

ملف مستقل:

```
src/components/AppLoading.jsx
src/components/app-loading.css
```

### 3.11 تصاميم لوحة الإدارة

ثلاثة مفاهيم تخطيط على مسارات معاينة:

| المفهوم | المسار | التقسيم |
|---|---|---|
| A — Rail and drawer | `/design/admin/a` | شريط جانبي + نموذج في لوحة جانبية |
| B — One page | `/design/admin/b` | نموذج بعرض الصفحة في ثلاثة مجالات |
| C — Master / detail | `/design/admin/c` | قائمة يسار وسجل قابل للتحرير يمين |

القرار: **Concept A**، ولم يُبنَ بعد على `/admin`.

### 3.12 مؤشرات الجودة المُقاسة

| الفحص | النتيجة |
|---|---|
| تباين النصوص | نظيف في كل الشاشات، مكتب وجوال |
| كاشف أنماط Impeccable | صفر ملاحظات |
| اختبارات الخلفية | 19 ناجح، 0 فاشل |
| بناء الإنتاج | ناجح |
| الجوال | بلا تمرير أفقي في كل الشاشات |

---

## 4. ما لم يُنجز بعد

### 4.1 أولوية عالية

**زر تسجيل الخروج في كل الصفحات.**
موجود الآن في: تسجيل الدخول، سجلاتي، الطابور، الأرشيف، التقارير، صفحة طلب المهندس، وشاشات IR و CPR و TR.
غير موجود في: `/admin`، `/dc/shopdrawings`، وأي شاشة تعتمد شريط التنقل العام `Navbar`.
المطلوب: زر واحد موحّد مع تأكيد، في كل صفحة بلا استثناء.

**لوحة الإدارة `/admin`.**
المفهوم A اختير ولم يُبنَ. المتبقي:

- ربط النموذج بالـ API الحقيقي
- التبويبات الخمسة: Overview و Users و Projects و Data setup و DC workspace
- سحب الشاشة القديمة `SuperAdminPanel.jsx`

**صفحة `/dc/shopdrawings`.**
703 سطرًا، لم تُلمس، ما زالت بتصميمها القديم وتستخدم شريط التنقل العام.

**تعديل رقم الـ serial.**
من الشاشات القديمة فقط، لم يُنقل إلى شاشة الطابور الجديدة.

### 4.2 أولوية متوسطة

- المحرك الرسومي في التقارير: الرسوم أشرطة بسيطة، وتحتاج صورًا أقوى عند كثرة البيانات.
- تصدير الرسم `PNG` يعتمد `canvas`، فقد يختلف الخط عن الرسم داخل الصفحة.
- حذف الصفحات القديمة غير المرتبطة: `LoginPage.jsx` و `EngineerRecords.jsx` و `EngineerReportsPage.jsx` و `DcAllPage` و `DcIrPage` و `DcCprPage` و `DcTrPage` و `DcArchive` و `DcReportsPage`.
- الدمج مع `master`: الفرع الحالي محلي فقط ولم يُرفع إلى GitHub.

### 4.3 ملاحظات معلّقة

- اختبار `Word` في `integration.test.js` كان فاشلًا قبل أي تعديل مني، وهو خارج نطاق العمل الحالي.
- لم يُحدَّث `PRODUCT.md` ولا `DESIGN.md` ليعكسا الاتجاه C.
- لا توجد ملفات ESLint أو Vitest في المشروع، فالتحقق يعتمد على الاختبارات الخلفية والفحص اليدوي بالمتصفح.

---

## 5. خريطة المسارات

| المسار | الحالة |
|---|---|
| `/login` | اتجاه C — مطبّق |
| `/engineer` | اتجاه C — مطبّق |
| `/engineer-records` | مكوّن موحّد — مطبّق |
| `/engineer/reports` | صفحة التقارير — مطبّقة |
| `/dc/all` | مكوّن موحّد — مطبّق |
| `/dc/ir` · `/dc/cpr` · `/dc/tr` | اتجاه C — مطبّق |
| `/dc-archive` | مكوّن موحّد — مطبّق |
| `/dc/reports` | صفحة التقارير — مطبّقة |
| `/dc/shopdrawings` | قديم — لم يُلمس |
| `/admin` | قديم — لم يُلمس |
| `/design` | فهرس المعاينات |
| `/design/a` … `/design/d` | اتجاهات الدخول |
| `/design/admin/a` … `/c` | تصاميم الإدارة |

---

## 6. أهم الملفات المضافة

```
src/records/
  records-workspace.jsx     الشاشات الثلاث الموحّدة
  records-workspace.css
  reports-page.jsx          صفحة التقارير
  reports-page.css
  combobox.jsx              صندوق الفلترة القابل للبحث
  combobox.css

src/pages/login-variants/
  LoginVariantC.jsx         شاشة الدخول الحيّة
  variant-c.css
  use-login.js              منطق الدخول المشترك
  LoginDesignIndex.jsx      فهرس المعاينات
  EngineerDirectionB.jsx    معاينة تخطيط بديل
  EngineerDirectionC.jsx

src/pages/admin-concepts/
  AdminConceptA.jsx         المفهوم المختار
  AdminConceptB.jsx
  AdminConceptC.jsx
  parts.jsx
  demo-data.js

src/pages/engineer-c.css      طبقة تصميم صفحة المهندس
src/components/dc/dc-workspace-c.css
src/components/AppLoading.jsx
src/components/app-loading.css
```

### ملفات عُدّلت

```
backend/server.js                    نطاق القسم، الفلاتر، صلاحية التقارير
backend/test/integration.test.js     عقد اختبار السجلات الجديد
src/App.jsx                          المسارات وإخفاء الشريط العام
package.json                         حزم الخطوط الخمس
src/pages/EngineerPage.jsx           الرأس والتصميم
src/components/dc/DcWorkspacePage.jsx
src/pages/DcIrPage.jsx · DcCprPage.jsx · DcTrPage.jsx
```

---

## 7. التزامات الفرع

```
dde11ef  Add admin layout concepts and a new route-change screen
d4f945b  Restyle the IR, CPR and TR document-control workspaces onto direction C
a008140  Trim My Records columns and merge people into one column
fdfab9f  Restyle the engineer request page onto direction C
dcdf3c4  Promote direction C to the live routes
9569182  Update integration tests for discipline-scoped engineer records
218da7d  Add direction C screens: login, unified records, engineer reports
```

شجرة العمل نظيفة، والفرع `design/direction-c` محلي ولم يُرفع.

---

## 8. الترتيب المقترح لما تبقّى

1. زر تسجيل الخروج في كل صفحة، كطلبك الحالي.
2. بناء `/admin` على المفهوم A مع التبويبات الخمسة.
3. نقل تعديل الـ serial إلى شاشة الطابور.
4. تحويل `/dc/shopdrawings` إلى اتجاه C.
5. تنظيف الصفحات القديمة غير المرتبطة.
6. تحديث `PRODUCT.md` و `DESIGN.md`.
7. مراجعة الشجرة كاملة ثم الدمج مع `master`.
