# برنامه: حذف کامل Dynamics 365 و مهاجرت افزونه به HubSpot (نسخه ۲.۰.۰)

**هدف:** هیچ ردی از Dynamics 365 (Xrm، OData، آدرس `*.crm.systan.com`، فیلدهای `systan_*`، BPF، فرصت‌ها) در کد، مانیفست، تنظیمات و مستندات نماند؛ افزونه فقط روی HubSpot کار کند.

## تصمیم‌های گرفته‌شده (تأیید کاربر)
- بازنویسی افزونه برای HubSpot (نه فقط پاک‌سازی).
- ماژول‌های منتقل‌شونده: **احراز هویت KYC + پیامک** و **فاکتور فارسی + گزارش فروش**.
- اتصال: **Private App token** (در تنظیمات افزونه، فقط در service worker استفاده می‌شود).
- پوش روی `main` پس از هر milestone.
- نگاشت‌ها: مخاطب→Contact، شرکت→Company، فرصت→Deal، آیتم محصول→Line Item، «برنده شدن»→deal stage با `isClosedWon`.

## ماژول‌هایی که حذف می‌شوند (وابسته به Dynamics و خارج از دامنهٔ انتخاب‌شده)
`close/` (مرحله‌ها، بستن برنده، شماره‌گذاری فرصت، ساخت فرصت، محصولات)، `session-manager/`، `quick/`، شناسهٔ `novinvn://` و قانون DNR، `shared/xrm.ts`، `shared/odata.ts`، `shared/crm-url.ts`، `types/xrm.d.ts`، `portal*`، `workspace/`، `tools/`، `content/*.js` قدیمی، تست‌های مربوط.
پاورقی چاپی (`footer/`) مستقل از CRM است و نگه داشته می‌شود (فقط الگوی سایت عوض می‌شود).

## معماری جدید
- `src/shared/hubspot.ts` — کلاینت REST (`https://api.hubapi.com`، Bearer، صفحه‌بندی `after`، batch، خطاهای فارسی).
- background: handlerهای `hs*` (جستجو/ساخت/به‌روزرسانی Contact/Company، Deal، Line Item، ساخت خودکار propertyهای سفارشی `national_code`، `birth_date_fa`، `father_name`)، به‌علاوهٔ زحل و IPPanel (بدون تغییر).
- `src/kyc/` — دکمهٔ شناور «احراز هویت» روی `*.hubspot.com` ← دیالوگ مستقل (بدون دستکاری DOM هاب‌اسپات).
- `src/invoice/` — روی صفحهٔ رکورد Deal (`/record/0-3/<id>`) دکمهٔ «چاپ فاکتور» و Ctrl+P؛ داده از background.
- `src/report/` — صفحهٔ افزونه (`report.html`)، داده از Deal‌های Closed Won و Line Itemها.
- `src/options/` — توکن HubSpot، توکن زحل، کلید IPPanel، مشخصات فروشنده، پاورقی.

## Milestoneها
- [x] **M0** نوشتن این پلن و push
- [x] **M1** حذف همهٔ Dynamics/ماژول‌های بی‌مصرف؛ اسکلت HubSpot (مانیفست، کلاینت API، تنظیمات)؛ typecheck + build سبز
- [ ] **M2** KYC روی HubSpot (Contact/Company، تکراری‌یابی، OTP، پیامک خوش‌آمد، propertyهای سفارشی) + تست
- [ ] **M3** فاکتور فارسی از Deal + Line Items + تست رندر
- [ ] **M4** گزارش فروش از Deal/Line Item + تست
- [ ] **M5** مستندات (README، docs)، نسخه ۲.۰.۰، grep نهایی «dynamics|xrm|odata|crm.systan|systan_» = صفر، build نهایی، push

## ریسک‌ها
- scopeهای Private App: `crm.objects.contacts.read/write`، `crm.objects.companies.read/write`، `crm.objects.deals.read`، `crm.objects.line_items.read`، `crm.schemas.contacts.write` (برای ساخت property)، `e-commerce` برای محصولات.
- ماژول جلسه/جلسهٔ سریع/کش‌بک/تغییر مرحله حذف می‌شوند (در انتخاب‌ها نبودند)؛ در صورت نیاز در نسخهٔ بعد روی HubSpot ساخته می‌شوند.
- نمی‌توانم با حساب واقعی HubSpot تست کنم؛ تست‌ها با mock `fetch` انجام می‌شود و باید یک بار با توکن واقعی امتحان شود.
