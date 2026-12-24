# Railway Production Environment Checklist (Fase 0)

Pastikan variabel berikut sudah terpasang di **Railway → Service → Variables** sebelum deploy:

| Variable | Nilai Wajib di Railway (HTTPS) | Nilai di Lokal Laragon (HTTP) | Catatan |
|---|---|---|---|
| `APP_ENV` | `production` | `local` | Mengaktifkan `URL::forceScheme('https')` |
| `APP_DEBUG` | `false` | `true` | Jangan aktifkan debug di produksi |
| `APP_URL` | `https://<domain-railway-anda>` | `http://localhost` | Wajib diawali `https://` |
| `SESSION_SECURE_COOKIE` | `true` | `false` | **PENTING:** di lokal tetap `false` agar browser mau menyimpan cookie di HTTP |
| `SESSION_SAME_SITE` | `lax` | `lax` | Mencegah error CSRF `419` dan redirect loop |
| `SESSION_DOMAIN` | *(kosongkan atau domain spesifik tanpa `https://`)* | *(kosongkan)* | Kosongkan jika hanya 1 domain agar cookie otomatis terikat |
| `SESSION_DRIVER` | `database` *(atau `file` sementara)* | `file` | Rekomendasi final pindah ke `database` di Fase 6 |
| `LOG_LEVEL` | `warning` atau `error` | `debug` | Hindari log debug berlebihan di produksi |

## Verifikasi Pasca-Deploy Railway
1. Akses `/login` → pastikan response `200`, header `Set-Cookie` memiliki flag `Secure; HttpOnly; SameSite=Lax`.
2. Lakukan login → pastikan tidak terjadi error **`419 Page Expired`** maupun *redirect loop*.
3. Akses `/register` → pastikan response **`404`**.
4. Akses `/public/create_users.php` dan `/create_users.php` → pastikan response **`404`**.
5. Setelah login, akses `/pos/shift/active` → pastikan response **`200` JSON** (bukan `404`).
6. Cek log Railway bahwa Nginx & PHP-FPM berjalan normal (bukan `php -S`).
