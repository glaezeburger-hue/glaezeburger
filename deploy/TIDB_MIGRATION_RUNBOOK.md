# GLÆZE Burger POS — Runbook Migrasi Database ke TiDB Serverless (Opsi B)

> **Tujuan:** Memindahkan database produksi (~2,93 MB, 6.247 transaksi) dari service **`MySQL` Railway** (yang memakan **~416 MB avg / ~835 MB peak RAM 24/7**) ke **TiDB Serverless Free Tier (region Singapore)** yang MySQL-compatible.  
> **Kriteria Mutlak Go-Live:** `php artisan data:reconcile --compare=before.json` → **PASS (selisih Rp 0 / 0 baris)**.  
> **Aturan Keselamatan:** **JANGAN** hapus service `MySQL` Railway sebelum aplikasi berjalan stabil minimal **24–48 jam** di TiDB Serverless.

---

## Prasyarat & Hasil Audit Kompatibilitas

Seluruh skema Backend v2 (Laravel 12.78) dan query telah diaudit dan **kompatibel dengan TiDB Serverless**:
- **Collation:** seluruh tabel memakai `utf8mb4_unicode_ci` (0 trigger, 0 stored procedure, 0 `DEFINER`).
- **Fitur SQL yang dipakai:** `DATE_FORMAT`, `DATE()`, `whereBetween`, `UNIQUE(['branch_id', 'idempotency_key'])` dengan multiple `NULL`, `FOREIGN KEY` (`stock_movements`, `invoice_sequences`, `audit_logs`, `cash_movements.expense_id`, `transactions.voided_by/payment_confirmed_by`), `lockForUpdate()`, `SHOW INDEX`, dan `information_schema` — semua didukung TiDB Serverless.
- **Catatan Penting Dump MySQL 8:** wajib gunakan **`--set-gtid-purged=OFF`** karena TiDB menolak baris `SET @@GLOBAL.GTID_PURGED=...`.
- **SSL/TLS Wajib:** TiDB Serverless mewajibkan koneksi terenkripsi TLS pada port **`4000`**. [config/database.php](../config/database.php) sudah mendukung `MYSQL_ATTR_SSL_CA` dan `MYSQL_ATTR_SSL_VERIFY_SERVER_CERT` secara opsional (tidak mengubah koneksi lokal/Railway saat env var kosong).

---

## Langkah 1 — Buat Cluster TiDB Serverless (Dashboard TiDB Cloud)

1. Daftar/login di [TiDB Cloud](https://tidbcloud.com/).
2. Buat cluster baru:
   - **Tier:** **Serverless** (Free Tier: 5 GiB storage + 50M RU/bulan — lebih dari cukup untuk 2–3 device).
   - **Region:** **AWS Singapore (`ap-southeast-1`)** — paling dekat dengan region Railway `Southeast Asia` (latensi rendah).
3. Klik tombol **Connect** → catat:
   - `Host` (contoh: `gateway01.ap-southeast-1.prod.aws.tidbcloud.com`)
   - `Port` (`4000`)
   - `User` (biasanya berformat `<prefix>.root`)
   - `Password` (klik *Generate Password* dan simpan aman di password manager — **jangan tempel di chat/git**)
4. Buat database target bernama **`glaeze_pos`** (atau gunakan `test`, tetapi lebih rapi buat database khusus `glaeze_pos`):
   ```sql
   CREATE DATABASE IF NOT EXISTS `glaeze_pos` DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
   ```
   *(Juga unduh file CA cert jika menguji dari laptop Windows; di container Railway Linux/Debian sudah tersedia bawaan di `/etc/ssl/certs/ca-certificates.crt`.)*

---

## Langkah 2 — Backup Final Railway MySQL (`--set-gtid-purged=OFF`)

Jalankan **saat jam tutup outlet** (agar tidak ada transaksi masuk selama perpindahan):

1. Jika Public Networking `:3306` service `MySQL` Railway sedang mati, nyalakan sementara di **MySQL → Settings → Networking**.
2. Ambil dump **tanpa GTID** dan simpan baseline `before.json`:
   ```powershell
   # Dump bersih kompatibel TiDB (tanpa GTID_PURGED)
   mysqldump --host="<RAILWAY_PUBLIC_HOST>" --port="<RAILWAY_PUBLIC_PORT>" `
     --user="<RAILWAY_USER>" --password `
     --single-transaction --hex-blob --set-gtid-purged=OFF `
     --default-character-set=utf8mb4 `
     --result-file="glaeze_for_tidb_$(Get-Date -Format yyyyMMdd_HHmm).sql" `
     "<RAILWAY_DB_NAME>"

   # Baseline checksum dari Railway MySQL
   php artisan data:reconcile --output="before_tidb.json"
   ```
   *(Pastikan ukuran file > 0 dan baris terakhir berbunyi `-- Dump completed`.)*
3. Verifikasi file dump **tidak** mengandung `GTID_PURGED`:
   ```powershell
   Select-String -Path "glaeze_for_tidb_*.sql" -Pattern "GTID_PURGED"
   # Harus kosong (tidak ada hasil)
   ```

---

## Langkah 3 — Import Data ke TiDB Serverless

Import melalui `mysql` client lokal dengan SSL aktif:

```powershell
mysql --host="<TIDB_HOST>" --port=4000 `
  --user="<TIDB_USER>" --password `
  --ssl-mode=VERIFY_CA --ssl-ca="<PATH_TO_ISRG_ROOT_X1_PEM>" `
  --default-character-set=utf8mb4 `
  glaeze_pos < "glaeze_for_tidb_YYYYMMDD_HHMM.sql"
```

*(Jika MySQL client 8.0 Windows memakai OpenSSL tanpa bundle default, unduh `isrgrootx1.pem` dari tombol **Connect** TiDB Cloud dan arahkan `--ssl-ca` ke file tersebut.)*

---

## Langkah 4 — Verifikasi Rekonsiliasi Wajib (Rp 0 / 0 baris)

Arahkan env sementara terminal lokal ke TiDB Serverless (jangan ubah `.env` lokal!) dan jalankan:

```powershell
$env:DB_CONNECTION="mysql"
$env:DB_HOST="<TIDB_HOST>"
$env:DB_PORT="4000"
$env:DB_DATABASE="glaeze_pos"
$env:DB_USERNAME="<TIDB_USER>"
$env:DB_PASSWORD="<TIDB_PASSWORD>"
$env:MYSQL_ATTR_SSL_CA="<PATH_TO_ISRG_ROOT_X1_PEM>"

php artisan migrate:status --no-interaction
php artisan data:reconcile --compare="before_tidb.json" --no-interaction
php artisan qris:expire-pending --dry-run --no-interaction

Remove-Item Env:DB_CONNECTION,Env:DB_HOST,Env:DB_PORT,Env:DB_DATABASE,Env:DB_USERNAME,Env:DB_PASSWORD,Env:MYSQL_ATTR_SSL_CA
```

- **Kriteria LULUS (WAJIB):**
  - Seluruh migrasi berstatus `Ran` (tidak ada `Pending`).
  - `data:reconcile --compare=before_tidb.json` menampilkan:
    `PASS: Seluruh metrik rekonsiliasi identik (selisih = Rp 0 / 0 baris).`
- **Jika `FAIL`:** **JANGAN** ubah env var Railway! Periksa selisih metrik dan ulangi import dari Langkah 3.

---

## Langkah 5 — Ganti Env Var `DB_*` di Service `glaezeburger` (Railway)

Setelah branch ini di-merge & di-deploy ke `main` (sehingga `config/database.php` terbaru aktif), buka **Railway → `glaezeburger` → Variables** dan perbarui:

| Variable | Nilai Baru (TiDB Serverless) |
| --- | --- |
| `DB_CONNECTION` | `mysql` *(tetap)* |
| `DB_HOST` | `<TIDB_HOST>` |
| `DB_PORT` | `4000` |
| `DB_DATABASE` | `glaeze_pos` |
| `DB_USERNAME` | `<TIDB_USER>` |
| `DB_PASSWORD` | `<TIDB_PASSWORD>` |
| `MYSQL_ATTR_SSL_CA` | `/etc/ssl/certs/ca-certificates.crt` |
| `MYSQL_ATTR_SSL_VERIFY_SERVER_CERT` | `true` |

*(Railway akan otomatis me-redeploy service `glaezeburger` dengan konfigurasi DB baru. Catat/backup terlebih dahulu referensi variabel lama `${{MySQL.*}}` sebelum menggantinya agar mudah rollback.)*

> **Tips:** Setelah migrasi ke TiDB, pastikan `SESSION_DRIVER=database` dan `CACHE_DRIVER=database` tetap stabil, atau jika ingin memangkas request unit (RU) TiDB lebih jauh, perhatikan polling KDS & `CACHE_DRIVER`. Untuk 2–3 device, kuota 50M RU/bulan gratis TiDB sangat longgar.

---

## Langkah 6 — Smoke Test Live Setelah Switch ke TiDB

1. `GET https://glaezeburger-production.up.railway.app/up` → `200 OK` + header `X-Request-Id`.
2. Login `super_owner` di browser → cek tidak ada error `500` / `419` / SSL error di log Railway.
3. Cek **Dashboard**, **Finance Overview**, dan **Profit & Loss** → angka Net Profit identik dengan sebelum pindah.
4. Cek `/pos/shift/active` dan halaman `/kds`.
5. Buat **1 transaksi Cash test kecil** → pastikan invoice terbentuk (`{CODE}-{YYYYMMDD}-{0001}`) & tercatat di `stock_movements`, lalu **void** kembali agar data & stok bersih.

---

## Langkah 7 — Rollback Cepat (Bila Terjadi Error di TiDB)

Karena service `MySQL` Railway **belum dihapus**:
1. Di **Railway → `glaezeburger` → Variables**, kembalikan `DB_HOST`, `DB_PORT`, `DB_DATABASE`, `DB_USERNAME`, `DB_PASSWORD` ke `${{MySQL.MYSQLHOST}}`, `${{MySQL.MYSQLPORT}}`, `${{MySQL.MYSQLDATABASE}}`, `${{MySQL.MYSQLUSER}}`, `${{MySQL.MYSQLPASSWORD}}`.
2. Hapus `MYSQL_ATTR_SSL_CA` dan `MYSQL_ATTR_SSL_VERIFY_SERVER_CERT`.
3. Tunggu redeploy selesai (~1 menit) → aplikasi langsung kembali ke MySQL Railway tanpa kehilangan data.

---

## Langkah 8 — Matikan/Hapus Service `MySQL` Railway (Setelah 24–48 Jam Stabil)

1. Setelah 1–2 hari operasional outlet berjalan mulus di TiDB Serverless:
   - Ambil 1 arsip backup akhir dari Railway MySQL jika perlu.
   - Matikan Public Networking `:3306` (jika masih aktif).
   - **Hapus service `MySQL` dan volume `mysql-volume`** di Railway Dashboard agar tagihan RAM **~416–835 MB** dan volume **$0,13** langsung hilang.
2. Pantau **Railway → Usage**: estimasi tagihan bulanan seharusnya turun drastis di bawah kredit gratis Hobby Plan **$5/bulan**!
