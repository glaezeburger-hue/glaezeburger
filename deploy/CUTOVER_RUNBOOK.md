# GLÆZE Burger POS — Runbook Cutover & Rollback Produksi Railway (Backend v2 / Laravel 12.78)

> **Target Branch:** `refactor/backend-v2` → merge ke `main` **hanya saat jam tutup outlet**.  
> **Tag Rollback Aman:** `v1.9-pre-revamp`  
> **Estimasi Maintenance Window:** ±10 menit  
> **Kriteria Mutlak Go-Live:** `php artisan data:reconcile --compare=before.json` → **PASS (selisih Rp 0 / 0 baris)**.

---

## Pra-Cutover Checklist (Kerjakan 15–30 Menit Sebelum Jam Tutup)

- [ ] Seluruh transaksi kasir di semua cabang sudah selesai dan tidak ada order aktif yang sedang diproses di KDS.
- [ ] Seluruh variabel lingkungan produksi di **Railway → Variables** sudah cocok dengan [RAILWAY_ENV_CHECKLIST.md](RAILWAY_ENV_CHECKLIST.md):
  - `APP_NAME="GLÆZE Burger"`
  - `APP_ENV=production`
  - `APP_DEBUG=false`
  - `APP_URL=https://<domain-railway-anda>`
  - `APP_LOCALE=id` · `APP_FALLBACK_LOCALE=id`
  - `SESSION_DRIVER=database` · `CACHE_DRIVER=database`
  - `SESSION_SECURE_COOKIE=true` · `SESSION_SAME_SITE=lax`
  - `LOG_CHANNEL=stderr` · `LOG_STDERR_FORMATTER=Monolog\Formatter\JsonFormatter`
  - `CORS_ALLOWED_ORIGINS=https://<domain-spa-anda>` *(tanpa wildcard `*`)*
  - `CORS_SUPPORTS_CREDENTIALS=true`
- [ ] Railway Healthcheck Path diset ke **`/up`**.
- [ ] Railway Cron Service disiapkan menjalankan `php artisan schedule:run` setiap **1 menit** (agar `qris:expire-pending` otomatis jalan tiap 5 menit).
- [ ] Akses CLI (`railway run` / SSH / MySQL client) dan ruang penyimpanan lokal untuk backup final sudah siap.

---

## Urutan Eksekusi Cutover (7 Langkah)

### Langkah 1 — Backup Final Database & Media Produksi
```bash
# 1. Dump penuh DB produksi Railway
mysqldump \
  --host="<RAILWAY_MYSQL_HOST>" \
  --port="<RAILWAY_MYSQL_PORT>" \
  --user="<RAILWAY_MYSQL_USER>" \
  --password="<RAILWAY_MYSQL_PASSWORD>" \
  --single-transaction --routines --triggers --hex-blob \
  "<RAILWAY_DB_NAME>" > "glaeze_prod_final_$(date +%Y%m%d_%H%M).sql"

# 2. Pastikan ukuran file backup > 0 dan valid
ls -lh glaeze_prod_final_*.sql
tail -n 5 glaeze_prod_final_*.sql   # pastikan diakhiri "-- Dump completed"

# 3. Arsipkan folder upload produk/struk (storage/app/public)
tar -czf "glaeze_storage_final_$(date +%Y%m%d_%H%M).tar.gz" storage/app/public/
```

### Langkah 2 — Aktifkan Maintenance Mode
```bash
railway run php artisan down --retry=60
```
*(Seluruh request publik/POS akan menerima `503 Service Unavailable` dengan header `Retry-After: 60` sehingga tidak ada transaksi masuk selama migrasi.)*

### Langkah 3 — Audit Shift & Simpan Baseline Checksum (`before.json`)
```bash
# Audit read-only shift open ganda/lama (catat untuk tinjauan owner!)
railway run php artisan shifts:audit

# Simpan checksum baseline sebelum migrasi v2 dijalankan
railway run php artisan data:reconcile --output=before.json
```
*(Simpan juga salinan lokal `before.json` dan output `shifts:audit` sebagai arsip cutover.)*

### Langkah 4 — Merge & Deploy Build Baru (`Laravel 12.78` + `Nginx + PHP-FPM`)
```bash
# Dari mesin lokal (setelah yakin seluruh checklist lulus):
git checkout main
git merge --no-ff refactor/backend-v2 -m "release: backend v2 (Laravel 12.78, Service Layer, API v1, stock ledger)"
git push origin main
```
Saat container baru menyala di Railway, `deploy/start.sh` akan otomatis menjalankan:
1. `php artisan storage:link` (bila belum ada)
2. `php artisan migrate --force` (seluruh 6 migrasi Fase 1 bersifat *expand-only* & *idempotent*)
3. `php artisan optimize:clear && php artisan optimize`
4. `nginx -t` → `php-fpm` → `exec nginx`

*(Pantau log deploy Railway — pastikan muncul `[start] Starting Nginx on port ...` tanpa error PHP/migrasi.)*

### Langkah 5 — Rekonsiliasi Checksum Pasca-Migrasi (`after.json`)
```bash
railway run php artisan data:reconcile --output=after.json
railway run php artisan data:reconcile --compare=before.json
```
- **Kriteria LULUS (WAJIB):** Output menampilkan:
  `PASS: Seluruh metrik rekonsiliasi identik (selisih = Rp 0 / 0 baris).` (`exit code 0`).
- **Jika muncul `FAIL`:** **JANGAN** jalankan `php artisan up`! Langsung lompat ke bagian **Prosedur Rollback Eksplisit** di bawah.

### Langkah 6 — Smoke Test Live (Saat Maintenance atau Segera Setelah Dibuka)
Verifikasi 9 poin berikut satu per satu:
1. **Healthcheck:** `curl -i https://<domain-railway>/up` → **`200 OK`**, JSON `{"status":"ok"}`, ada header **`X-Request-Id`**.
2. **Keamanan:** `GET /register` → **`404`**, `GET /create_users.php` → **`404`**.
3. **Login & Cookie:** Login sebagai `super_owner` → tidak ada `419 Page Expired` / *redirect loop*; cookie memiliki `Secure; HttpOnly; SameSite=Lax`.
4. **Branch Switcher:** Ganti cabang (`CNS` ↔ `PSG` ↔ `Semua Cabang`) berjalan normal.
5. **Shift Route:** `GET /pos/shift/active` → **`200 OK` JSON** (bukan `404`).
6. **KDS:** `GET /kds` & `/api/kds/orders` → **`200 OK`**.
7. **Checkout + Void Test (Bersih!):**
   - Buat 1 transaksi Cash kecil di POS (atau `POST /api/v1/pos/checkout` dengan `idempotency_key`).
   - Pastikan invoice terbentuk (`{CODE}-{YYYYMMDD}-{0001}`), `stock_movements` bertambah, dan `receipt-data` menyertakan `cash_received`, `change_amount`, & `logo_url`.
   - Segera **void** transaksi test tersebut (dengan alasan `"Smoke test cutover v2"`) dan pastikan stok kembali normal + `audit_logs` tercatat.
8. **Konsistensi Keuangan:** Buka **Dashboard**, **Finance Overview**, dan **Profit & Loss** untuk periode sama → pastikan **Net Profit identik** (pajak PB1 tidak masuk pendapatan!).
9. **API v1 Offline-First:** `GET /api/v1/pos/bootstrap` (Bearer token) → **`200`** + header `ETag`; kirim ulang dengan `If-None-Match: <etag>` → **`304 Not Modified`**.

### Langkah 7 — Matikan Maintenance Mode & Monitoring Hari Pertama
```bash
railway run php artisan up
```
- Pantau log `stderr` Railway (format JSON terstruktur, filter berdasarkan `request_id` atau `"level_name":"ERROR"`).
- Verifikasi eksekusi cron `php artisan schedule:run` → `qris:expire-pending --dry-run`.
- Tinjau bersama owner hasil `shifts:audit` bila ada shift lama dari bulan-bulan sebelumnya yang perlu ditutup manual melalui UI.

---

## Prosedur Rollback Eksplisit (Jika Checksum Gagal atau Error Kritis)

1. **Tahan Traffic:** Pastikan `railway run php artisan down --retry=60` tetap aktif.
2. **Pilih Jalur Pemulihan:**
   - **Skenario A — Migrasi baru bermasalah tetapi data lama utuh:**
     ```bash
     railway run php artisan migrate:rollback --step=6 --force
     railway run php artisan data:reconcile --compare=before.json
     ```
   - **Skenario B — Skema/data tidak konsisten:**
     Restore penuh dari backup final Langkah 1 ke database Railway:
     ```bash
     mysql \
       --host="<RAILWAY_MYSQL_HOST>" \
       --port="<RAILWAY_MYSQL_PORT>" \
       --user="<RAILWAY_MYSQL_USER>" \
       --password="<RAILWAY_MYSQL_PASSWORD>" \
       "<RAILWAY_DB_NAME>" < glaeze_prod_final_YYYYMMDD_HHMM.sql
     ```
3. **Redeploy Versi Stabil Lama (`v1.9-pre-revamp`):**
   - Di Railway Dashboard → **Deployments** → **Rollback** ke deployment sebelumnya, **atau** push/deploy dari tag git `v1.9-pre-revamp`:
     ```bash
     git checkout v1.9-pre-revamp
     ```
4. **Verifikasi Pasca-Rollback:**
   - Pastikan `/login` → `200`, data transaksi/stok identik dengan sebelum cutover (`SELECT COUNT(*), SUM(total_amount) FROM transactions;`).
5. **Aktifkan Kembali Layanan:**
   ```bash
   railway run php artisan up
   ```
   Lalu dokumentasikan `request_id` dan pesan error dari log JSON `stderr` untuk investigasi di `glaeze_staging_clone`.

---

## Catatan Tambahan untuk Tahap Berikutnya (Redesign Frontend SPA)
Setelah backend stabil berjalan di Railway, frontend baru (React/Vue + IndexedDB offline-first) dapat langsung dibangun mengikuti spesifikasi [docs/API_V1.md](../docs/API_V1.md).
