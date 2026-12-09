# Trade Milad | میلاد ترید

<p align="center">
  <strong>پلتفرم شخصی تحلیل و مدیریت معاملات بازارهای مالی</strong>
</p>

---

## معرفی پروژه

**Trade Milad** یک نرم‌افزار معاملاتی با هدف فراهم‌کردن محیطی یکپارچه برای مشاهده و تحلیل بازارهای مالی، بررسی نمودار قیمت و مدیریت معاملات است.

این پروژه با استفاده از Python در سمت بک‌اند و Vue.js در سمت فرانت‌اند توسعه داده شده است. تمرکز اصلی آن ایجاد یک محیط کاربردی، سریع و قابل توسعه برای معامله‌گران است.

Trade Milad با رویکرد اجرای محلی طراحی شده و امکان بسته‌بندی برنامه به‌صورت فایل اجرایی ویندوز را نیز فراهم می‌کند.

## امکانات پروژه

- نمایش نمودارهای قیمتی بازار
- دریافت اطلاعات بازار و داده‌های معاملاتی
- ارتباط با سرویس‌های داده بازار
- ژورنال معاملاتی برای ثبت و مدیریت معاملات
- ثبت، ویرایش و حذف معاملات
- محاسبه سود و زیان معاملات
- محاسبه نسبت ریسک به ریوارد (Risk/Reward)
- بررسی عملکرد معاملاتی و Win Rate
- فیلتر و جست‌وجوی معاملات
- واردکردن اطلاعات معاملات از فایل Excel
- خروجی گرفتن از اطلاعات ژورنال در قالب CSV
- رابط کاربری تاریک و مناسب استفاده طولانی‌مدت

## تکنولوژی‌های استفاده‌شده

### Backend
- Python 3.13
- FastAPI
- Piccolo ORM
- SQLite
- Uvicorn

### Frontend
- Vue 3
- TypeScript
- Vite
- HTML5
- CSS3

### ابزارهای توسعه و انتشار
- uv
- npm
- PyInstaller
- Git

## ساختار پروژه

```text
Trade-Milad/
│
├── backend/
│   ├── app/
│   │   ├── config/
│   │   └── main.py
│   │
│   └── launcher.py
│
├── frontend/
│   ├── src/
│   ├── public/
│   ├── package.json
│   └── vite.config.ts
│
├── plugins/
│
├── release/
│
├── pyproject.toml
│
└── Build-Trade-Fixed-v7.ps1
```

*ساختار بالا نمای کلی پروژه است و ممکن است شامل تمام فایل‌ها و پوشه‌های داخلی نباشد.*

## پیش‌نیازها

برای توسعه و ساخت نسخه ویندوز به ابزارهای زیر نیاز دارید:

- Python 3.13
- Node.js
- npm
- uv

## نصب و راه‌اندازی

ابتدا مخزن پروژه را دریافت کنید:

```bash
git clone YOUR_REPOSITORY_URL
```

وارد پوشه پروژه شوید:

```bash
cd Trade-Milad
```

برای نصب وابستگی‌های فرانت‌اند:

```bash
cd frontend
npm install
```

برای ساخت نسخه Production فرانت‌اند:

```bash
npm run build
```

برای نصب وابستگی‌های Python، از تنظیمات پروژه با ابزار uv استفاده کنید.

## ساخت نسخه ویندوز

یکی از قابلیت‌های پروژه، امکان ساخت نسخه اجرایی مستقل ویندوز با استفاده از PyInstaller است.

در پوشه اصلی پروژه، PowerShell را باز کرده و دستور زیر را اجرا کنید:

```powershell
.\Build-Trade-Fixed-v7.ps1
```

پس از تکمیل موفقیت‌آمیز مراحل ساخت، فایل اجرایی در مسیر زیر قرار می‌گیرد:

```text
release/
└── Trade.exe
```

پایگاه داده SQLite نیز در کنار فایل اجرایی نگهداری می‌شود.

**نکته:** برای استفاده از برنامه، پوشه حاوی فایل اجرایی باید مجوز نوشتن داشته باشد.

## توسعه پروژه

Trade Milad با هدف توسعه‌پذیری طراحی شده است و می‌تواند در آینده قابلیت‌های بیشتری در زمینه تحلیل بازار، مدیریت سرمایه و بررسی عملکرد معاملاتی دریافت کند.

## مشارکت در پروژه

اگر پیشنهادی برای بهبود پروژه دارید یا با مشکلی مواجه شده‌اید، می‌توانید از طریق بخش Issues مخزن GitHub آن را مطرح کنید.

همچنین مشارکت در توسعه، ارائه پیشنهادهای فنی و گزارش خطاها مورد استقبال قرار می‌گیرد.

## وضعیت پروژه

این پروژه در حال توسعه است و ممکن است برخی قابلیت‌ها در نسخه‌های بعدی تغییر کنند یا امکانات جدیدی به آن اضافه شوند.

---

<p align="center">
  ساخته‌شده با ❤️ برای علاقه‌مندان به بازارهای مالی
</p>

## Backend: FastAPI + Piccolo ORM

From `backend/`, install dependencies and start the API:

```powershell
uv sync --locked --extra dev
uv run uvicorn app.main:app --reload
```

The SQLite file is `backend/trade.sqlite3` by default. Set `TRADE_DATA_DIR` to
an absolute directory to use another existing database (the Windows launcher
uses its persistent application data directory). Piccolo creates missing tables
at application startup and preserves rows in existing SQLite files. Back up
`trade.sqlite3` before upgrading an existing installation. Run backend tests
with `uv run pytest tests` from `backend/`; tests use a separate SQLite file.

The Windows executable is built using `Build-Trade-Fixed-v7.ps1` from the
repository root. No Django setup or migration command is required.
