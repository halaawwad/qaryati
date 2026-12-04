# قريتي — الواجهة

واجهة عربية (RTL) لـ Qaryati API: HTML وCSS وJavaScript فقط، بدون build وبدون مكتبات.

## التشغيل

1. شغّلي الـ backend (`docker compose up -d` في مجلد `qaryati`).
2. من هذا المجلد:

```powershell
python -m http.server 5173 --bind ::1
```

أو من Windows PowerShell، داخل مجلد `frontend`:

```powershell
npx.cmd --yes http-server . -p 5173 -a localhost -c-1
```

استخدام `npx.cmd` يشغّل ملف الأوامر بدلاً من `npx.ps1`، فيتجنب مشكلة سياسة تنفيذ سكربتات PowerShell دون تغيير السياسة. هذا الأمر لا يضيف اعتماداً للمشروع؛ قد ينزّل npx الأداة إلى ذاكرته المؤقتة إن لم تكن متاحة. لا تشغّلي الخادمين معاً على المنفذ نفسه.

3. افتحي http://localhost:5173

المنفذ 5173 مهم: هو المسموح في `CORS_ORIGINS` بملف `.env` تبع الـ backend.
عنوان التطوير هو `http://localhost:3000/api/v1`. إعداد `qaryati.api` القديم في localStorage لم يعد مستخدماً.
تُدار الوجهات الموثوقة في `js/config.js`؛ النشر خارج localhost يحتاج إعداداً صريحاً ومراجعة قبل استخدامه.
تستخدم الواجهة وحدات ES أصلية؛ يجب تقديمها عبر HTTP، وليس فتح `index.html` كملف محلي.

## الصفحات

| المسار | المحتوى |
|---|---|
| `#/` | الرئيسية: بحث، أرقام، قرى مختارة، صور الأرض والناس، المحافظات |
| `#/villages` | دليل القرى: بحث، فلترة بالمحافظة، ترتيب، صفحات |
| `#/village/:slug` | صفحة القرية: نبذة، بطاقة، منحنى السكان (Population Growth)، المعالم والتراث والاقتصاد والمرافق والأحداث، الأسماء البديلة، أرقام، قرى قريبة، أزرار توثيق/رفض للمراجِع، وإضافة اسم بديل للمسجّلين |
| `#/login`، `#/register` | الدخول والتسجيل كمحرّر |
| `#/about` | عن المنصة والأدوار والمصادر |

الصور من Unsplash (روابط مباشرة).

## Foundation tests

From the repository root, using the installed Node.js runtime:

```powershell
node --test frontend/tests/*.node.mjs
```

The `.node.mjs` filenames keep these dependency-free Node tests outside the backend's default Vitest test discovery. Tests use synthetic credentials, mocked fetch and small DOM adapters. They do not access a database, Redis, Nominatim, or images, and are not browser-rendering tests.

Architecture, recovery policies, limitations and the manual browser checklist are documented in [FOUNDATION.md](FOUNDATION.md).
