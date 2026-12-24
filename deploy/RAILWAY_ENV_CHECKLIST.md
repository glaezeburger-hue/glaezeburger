# Railway Production Environment Checklist (Fase 6 — Final)

Pastikan variabel berikut sudah terpasang di **Railway → Service → Variables** sebelum deploy:

| Variable | Nilai Wajib di Railway (HTTPS) | Nilai di Lokal Laragon (HTTP) | Catatan |
|---|---|---|---|
| `APP_NAME` | `"GLÆZE Burger"` | `"GLÆZE Burger"` | Nama aplikasi terstandarisasi |
| `APP_ENV` | `production` | `local` | Mengaktifkan `URL::forceScheme('https')` |
| `APP_DEBUG` | `false` | `true` | Jangan aktifkan debug di produksi |
| `APP_URL` | `https://<domain-railway-anda>` | `http://localhost` | Wajib diawali `https://` |
| `APP_LOCALE` | `id` | `id` | Locale default Bahasa Indonesia |
| `APP_FALLBACK_LOCALE` | `id` | `id` | Fallback locale |
| `SESSION_DRIVER` | `database` | `file` | Aman untuk multi-worker & restart container |
| `CACHE_DRIVER` | `database` *(atau `redis`)* | `file` | Cache cabang konsisten lintas worker |
| `SESSION_SECURE_COOKIE` | `true` | `false` | **PENTING:** di lokal tetap `false` agar browser menyimpan cookie HTTP |
| `SESSION_SAME_SITE` | `lax` | `lax` | Mencegah CSRF `419` dan redirect loop |
| `SESSION_DOMAIN` | *(kosongkan jika 1 domain)* | *(kosongkan)* | Otomatis terikat host aktif |
| `LOG_CHANNEL` | `stderr` | `stderr` / `stack` | Railway menangkap log dari `stderr` |
| `LOG_STDERR_FORMATTER` | `Monolog\Formatter\JsonFormatter` | *(default sudah JSON)* | Structured JSON logs + `request_id` |
| `LOG_LEVEL` | `warning` atau `info` | `debug` | Hindari log debug berlebihan di produksi |
| `CORS_ALLOWED_ORIGINS` | `https://<domain-spa-anda>` | `http://localhost:3000,http://localhost:5173` | Jangan gunakan `*` saat credentials=true |
| `CORS_SUPPORTS_CREDENTIALS` | `true` | `true` | Untuk cookie Sanctum opsional |

## Healthcheck & Scheduler di Railway
- **Healthcheck Path:** `GET /up` (merespons `200 OK` JSON + ping database; `503` jika DB putus).
- **Cron Scheduler:** Jalankan `php artisan schedule:run` tiap 1 menit (Railway Cron Service / worker) agar command **`qris:expire-pending`** otomatis berjalan tiap 5 menit.

## Verifikasi Pasca-Deploy Railway
1. `GET /up` → `200 OK` + header `X-Request-Id`.
2. `GET /login` → `200`, cookie `Secure; HttpOnly; SameSite=Lax`, login tanpa `419` / redirect loop.
3. `GET /register` & `/create_users.php` → `404`.
4. `GET /pos/shift/active` (authenticated) → `200 JSON`.
5. Log Railway menampilkan JSON terstruktur lengkap dengan `request_id`.
