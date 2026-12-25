# GLÆZE Burger POS — Panduan Setup Cloudflare R2 (Penyimpanan Media Permanen)

> **Tujuan:** Memastikan seluruh foto menu (`products/`) dan bukti struk pengeluaran (`receipts/`) **tidak pernah hilang** saat deploy ulang, rollback, atau App Sleeping di Railway — dengan biaya **$0/bulan** (Free Tier Cloudflare R2).  
> **Mode Lokal:** Tetap memakai disk `public` (`MEDIA_DISK=public`), tidak perlu R2 saat coding di Laragon.

---

## Langkah 1 — Buat Bucket Baru di Cloudflare R2

1. Buka **Cloudflare Dashboard → R2 Object Storage → + Create bucket**.
2. Isi:
   - **Bucket name:** `glaeze-pos-media` *(pisahkan dari `engrow-db-backups` dan `votrace-assets` agar rapi & aman)*.
   - **Location:** **Automatic** (atau pilih **Asia-Pacific / APAC**).
   - **Storage Class:** **Standard**.
3. Klik **Create bucket**.

## Langkah 2 — Aktifkan Akses Publik untuk Foto Menu

1. Buka bucket `glaeze-pos-media` → tab **Settings**.
2. Di bagian **Public access**:
   - **Opsi cepat:** Aktifkan **R2.dev subdomain (`Public Development URL`)** → salin URL-nya (mis. `https://pub-xxxxxxxx.r2.dev`, **tanpa garis miring di akhir**).
   - **Opsi custom domain (opsional lebih rapi):** Hubungkan subdomain milikmu (mis. `media.glaezeburger.com`).

## Langkah 3 — Buat API Token Khusus Bucket

1. Kembali ke **R2 Object Storage → Overview** → klik **Manage R2 API Tokens** → **Create API token**.
2. Atur:
   - **Token name:** `glaeze-pos-railway`
   - **Permissions:** **Object Read & Write**
   - **Specify bucket(s):** **Apply to specific buckets only → `glaeze-pos-media`**
   - **TTL:** *Forever* (atau sesuai kebijakan keamananmu)
3. Klik **Create API Token**, lalu catat **hanya ke Railway Variables** *(jangan tempel di chat/git)*:
   - `Access Key ID`
   - `Secret Access Key`
   - `S3 API Endpoint` (format: `https://<ACCOUNT_ID>.r2.cloudflarestorage.com` — **tanpa** `/glaeze-pos-media` di belakangnya!)

## Langkah 4 — Tambahkan Environment Variables di Railway

Buka **Railway → `glaezeburger` → Variables** dan tambahkan:

| Variable | Nilai |
| --- | --- |
| `MEDIA_DISK` | `r2` |
| `CLOUDFLARE_R2_ACCESS_KEY_ID` | *(Access Key ID dari Langkah 3)* |
| `CLOUDFLARE_R2_SECRET_ACCESS_KEY` | *(Secret Access Key dari Langkah 3)* |
| `CLOUDFLARE_R2_REGION` | `auto` |
| `CLOUDFLARE_R2_BUCKET` | `glaeze-pos-media` |
| `CLOUDFLARE_R2_ENDPOINT` | `https://<ACCOUNT_ID>.r2.cloudflarestorage.com` |
| `CLOUDFLARE_R2_URL` | `https://pub-xxxxxxxx.r2.dev` *(tanpa trailing `/`)* |
| `CLOUDFLARE_R2_USE_PATH_STYLE_ENDPOINT` | `true` |

## Langkah 5 — Verifikasi Setelah Deploy

1. Upload atau ganti foto 1 produk di dashboard.
2. Cek URL gambar di DevTools / API `/api/v1/pos/bootstrap` → harus berawalan `https://pub-xxxxxxxx.r2.dev/products/<uuid>.jpg` (atau domain custom R2).
3. Cek objek muncul di bucket `glaeze-pos-media` pada Cloudflare Dashboard.
4. Lakukan redeploy di Railway → pastikan foto produk **tetap muncul 100%**!
