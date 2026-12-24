# Laporan Audit & Dokumentasi Lengkap Aplikasi Kasir — GLÆZE Burger POS

> **Tanggal Laporan:** 24 Desember 2026  
> **Lokasi Proyek:** `c:\laragon\www\system_kasir`  
> **Repository Git:** `https://github.com/glaezeburger-hue/glaezeburger.git` (branch `main`, 50 commit)  
> **Tujuan Dokumen:** Referensi tunggal (*single source of truth*) untuk merombak, memperbarui, mendokumentasikan, atau menyerahkan proyek aplikasi kasir GLÆZE Burger ke developer maupun AI agent.

> [!NOTE]
> Seluruh informasi dalam laporan ini diekstrak langsung dari source code, file konfigurasi, riwayat git, aset visual, serta snapshot database **lokal** (Laragon MySQL). Rahasia sensitif (`APP_KEY`, `DB_PASSWORD`, payload merchant QRIS penuh, dan kredensial user) telah **disamarkan/diredaksi** demi keamanan. Angka penjualan/stok lokal bisa berbeda dengan database produksi di Railway.

---

## Daftar Isi

1. [Ringkasan Eksekutif](#1-ringkasan-eksekutif)
2. [Identitas Brand & Profil Bisnis](#2-identitas-brand--profil-bisnis)
3. [Katalog Produk, Menu, Resep (HPP), Variasi & Add-on](#3-katalog-produk-menu-resep-hpp-variasi--add-on)
4. [Tech Stack & Lingkungan Deployment](#4-tech-stack--lingkungan-deployment)
5. [Arsitektur Sistem & Struktur Folder](#5-arsitektur-sistem--struktur-folder)
6. [Skema Database & Relasi (34 Tabel)](#6-skema-database--relasi-34-tabel)
7. [Peta Fitur, Modul & Alur Operasional](#7-peta-fitur-modul--alur-operasional)
8. [Inventaris Teknis (Routes, Controllers, Models, Views, Assets)](#8-inventaris-teknis-routes-controllers-models-views-assets)
9. [Timeline Evolusi & Riwayat Pengembangan (Git)](#9-timeline-evolusi--riwayat-pengembangan-git)
10. [Audit Desain UI/UX & Konsistensi Brand](#10-audit-desain-uiux--konsistensi-brand)
11. [Audit Keamanan, Bug Nyata & Technical Debt](#11-audit-keamanan-bug-nyata--technical-debt)
12. [Rekomendasi & Blueprint Perombakan (Revamp Roadmap)](#12-rekomendasi--blueprint-perombakan-revamp-roadmap)

---

## 1. Ringkasan Eksekutif

Aplikasi kasir **GLÆZE Burger POS** adalah sistem **Point of Sale (POS), Kitchen Display System (KDS), Manajemen Stok Bahan Baku Berbasis Resep (BOM/HPP), Shift Kasir, Multi-Cabang, dan Laporan Keuangan (Laba Rugi)** berbasis web & PWA (*Progressive Web App*) yang dibuat khusus untuk bisnis *street smash burger*.

| Aspek | Ringkasan |
|---|---|
| **Nama Aplikasi / Brand** | GLÆZE Burger POS System (`GLÆZE Burger`) |
| **Jenis Bisnis** | F&B — *Street Smash Burger*, Side Dish, Drink & Combo |
| **Lokasi Cabang Terdaftar** | 2 Cabang (Bekasi / Cikarang Utara): **Centra Niaga Square (`CNS`)** & **Pasir Gombong (`PSG`)** |
| **Backend** | **PHP 8.2** + **Laravel 10.50.2** (Laravel Breeze + Sanctum) |
| **Frontend** | **Blade Templates** + **Tailwind CSS 3.4.19** + **Alpine.js 3.15.8** + **Vite 5.4.21** |
| **Database** | **MySQL** (34 tabel, 51 file migrasi) |
| **Library Client (CDN)** | SweetAlert2 v11, EasyQRCodeJS 4.6.1, Chart.js, Google Fonts (`Inter`, `Material Symbols`) |
| **Hardware & Integrasi** | Printer Thermal Bluetooth 58mm (**Web Bluetooth API / ESC-POS**, target **VSC MP-58A**) & **QRIS Dinamis EMVCo** (konversi lokal dari QRIS statis GoPay/merchant UMI tanpa payment gateway) |
| **Deployment** | **Railway** via `nixpacks.toml` (menjalankan `php -S 0.0.0.0:$PORT -t public`) |
| **Skala Kode** | 70 routes · 26 controllers (14 controller bisnis) · 20 models · 49 Blade views |
| **File Terbesar (Monolith)** | `resources/views/pos/index.blade.php` (**2.103 baris / ~150 KB**) |
| **Aktivitas Git** | 50 commit (19 Maret 2026 – 12 Juli 2026) + riwayat migrasi sejak 21 Februari 2026 |
| **Temuan Paling Kritis** | (1) `php -S` dipakai di produksi Railway, (2) file sisa `public/create_users.php` & route `/register` terbuka, (3) perhitungan Laba Bersih tidak konsisten antar 3 halaman, (4) bug isolasi stok multi-cabang pada Add-on & Variasi, (5) bug cetak ulang struk (`cash_received`, `change_amount`, & logo hilang), (6) `orWhere` tanpa closure yang bisa membocorkan data antar cabang. |

---

## 2. Identitas Brand & Profil Bisnis

### 2.1 Identitas Resmi & Jejak Evolusi Nama

Dalam kode dan database, terdapat beberapa jejak nama brand yang mencerminkan evolusi dari konsep awal hingga menjadi GLÆZE Burger:

| Elemen | Nilai di Kode / DB | Keterangan |
|---|---|---|
| **Nama Brand Utama** | `GLÆZE Burger` / `GLAEZE BURGER` | Nama yang tampil di sidebar, PWA manifest, judul halaman, dan KDS |
| **Tagline / Konsep** | `Street Smash Burger` | Default `receipt_header` pada struk cabang |
| **Nama Merchant QRIS** | `The Glaeze, Makanan & Min` | Terbaca dari metadata EMVCo pada `QRIS_STATIC_PAYLOAD` (lokasi: `BEKASI`, kode pos `17530`, MCC `5812` — *Eating Places/Restaurants*, skala `UMI` / Usaha Mikro, acquirer `COM.GO-JEK.WWW` / GoPay Merchant) |
| **Media Sosial** | Instagram: `@glaezeburger` · TikTok: `@glaezeburger` | Ditampilkan di footer struk thermal |
| **Call to Action Struk** | `Follow & Tag Us` | Default `receipt_footer` |
| **Jejak Nama Lama (*Legacy*)** | `The SMÆSH ST.`, `smash-blue`, `@smaesh.com`, `Glaeze Digital Architect` | Masih tersisa di `login.blade.php`, `tailwind.config.js`, dan `UserSeeder.php` — perlu disatukan saat rombak |

### 2.2 Visual Identity & Design Token

| Token | Nilai | Penggunaan |
|---|---|---|
| **Warna Utama** | `#0A56C8` (`smash-blue`) | Theme color PWA, logo, tombol aktif, sidebar active state, border KDS, SweetAlert button |
| **Background** | `#F8FAFC` / `bg-gray-50` / `bg-blue-50/20` | Latar belakang utama POS, KDS, dan admin panel |
| **Tipografi** | `Inter` (400–900), fallback `Figtree` | Google Fonts untuk UI utama & POS; `Courier New` untuk struk HTML 58mm |
| **Ikon** | Inline Heroicons SVG + Material Symbols Outlined (hanya di guest/auth) | Catatan: ada tag `<i class="fas fa-print">` di `global-printer.blade.php` padahal FontAwesome **tidak terpasang** |
| **Ikon Aplikasi (PWA)** | Huruf **"G"** putih tebal di dalam kotak membulat biru cobalt (`#0A56C8`) | Tersimpan di `public/images/icons/icon-192x192.png` & `icon-512x512.png` (keduanya ukuran file sama: 35.955 byte) |
| **Gaya UI** | Rounded besar (`rounded-xl` / `rounded-2xl` / `rounded-[2rem]`), *bold uppercase tracking*, *soft shadow*, *glassmorphism* header (`backdrop-blur-md`) | Modern POS tablet-friendly (landscape) |

### 2.3 Daftar Cabang / Outlet (Snapshot DB Lokal)

| ID | Nama Cabang | Kode (Prefix Invoice) | Alamat | Kota | Telepon | Header Struk | Status |
|---:|---|---|---|---|---|---|---|
| 1 | Centra Niaga Square | `CNS` | Centra Niaga Square | Cikarang Utara, Kab Bekasi | `-` | Street Smash Burger | Aktif |
| 2 | Pasir Gombong | `PSG` | Jl. Raya Industri No. 20, Pasirgombong, Kec Cikarang Utara, Kab Bekasi | Cikarang Utara | `08889317261` | Street Smash Burger | Aktif |

Format nomor invoice transaksi baru: `{KODE_CABANG}-{YYYYMMDD}-{URUT 4 DIGIT}` (contoh: `CNS-20260708-0001`).

### 2.4 Snapshot Operasional Database Lokal

> [!IMPORTANT]
> Angka di bawah hanya berasal dari **database lokal** (`MySQL` Laragon), bukan data live produksi di Railway.

- **Periode transaksi lokal:** `2026-02-21` s.d. `2026-07-08`
- **Total transaksi lokal:** `61` transaksi (`42` dari POS, `19` hasil import historis)
  - Status order: `57` Selesai (`Sudah`), `4` Belum (`Pending`/diproses)
  - Total omzet lokal: **Rp 15.079.000**
  - Pembayaran **QRIS**: `42` transaksi (`38` Paid = Rp 14.266.000, `4` Pending = Rp 163.000)
  - Pembayaran **Cash**: `19` transaksi (`19` Paid = Rp 650.000)
  - Total diskon manual, voucher, dan pajak PB1 pada data lokal: **Rp 0**
- **Data shift lokal (`cash_registers`):** `2` closed, `2` masih open
- **Data pengeluaran lokal:** `1` transaksi (Rp 5.000, kategori `Lain-lain`)
- **Data wastage lokal:** `0` record
- **Akun user lokal:** `8` row (`1` `super_owner` aktif, `2` `owner` aktif, serta `3` `cashier` dan `2` `kitchen` sudah soft-deleted)

---

## 3. Katalog Produk, Menu, Resep (HPP), Variasi & Add-on

GLÆZE Burger menjual **burger (smash beef, frozen patty, & crispy chicken)**, **side dish gorengan**, **minuman**, dan **paket combo**. Sistem mendukung 2 tipe stok produk:
1. **Recipe-based (`is_recipe_based = 1`)** — stok dihitung otomatis dari *bottleneck* ketersediaan bahan baku (`floor(stok_bahan / qty_resep)`), lalu HPP dihitung dari resep.
2. **Direct stock (`is_recipe_based = 0`)** — stok produk langsung dikurangi saat transaksi (contoh: `SODA KALENG`, `MINERAL WATER`).

### 3.1 Kategori Menu (4 Kategori)

`Burger` (`burger`) · `Side Dish` (`side-dish`) · `Drink` (`drink`) · `Combo` (`combo`)

### 3.2 Daftar Lengkap Produk & HPP (Snapshot DB Lokal)

| SKU | Cabang | Kategori | Nama Produk | Tipe Stok | Harga Jual (Rp) | HPP Tercatat (Rp) | Margin Kotor | Foto | Qty Terjual (Lokal) | Omzet Lokal (Rp) |
|---|---|---|---|---|---:|---:|---:|---|---:|---:|
| `B-01` | CNS (1) | Burger | **THE ORIGINAL GLÆZE** | Resep | 25.000 | 8.000 | 68,0% | Ada | 263 | 6.601.000 |
| `B-01` | PSG (2) | Burger | **THE ORIGINAL GLÆZE** | Resep | 25.000 | 9.500 | 62,0% | Ada | *(gabung di atas)* | — |
| `B-02` | CNS (1) | Burger | **THE DOUBLE TROUBLE** | Resep | 35.000 | 14.500 | 58,6% | Ada | 35 | 1.225.000 |
| `B-03` | CNS (1) | Burger | **THE CHEESE VOLCANO** | Resep | 30.000 | 8.000* | 73,3%* | Ada | 20 | 600.000 |
| `B-04` | CNS (1) | Burger | **THE JUMBO CRISPY** | Resep | 25.000 | 1.500* | 94,0%* | Ada | 60 | 1.500.000 |
| `B-05` | CNS (1) | Burger | **THE JUMBO CRISPY NASHVILLE** | Resep | 28.000 | 18.000 | 35,7% | Ada | 7 | 195.000 |
| `B-06` | CNS (1) | Burger | **THE ECONOMY GLÆZE** | Resep | 19.000 | 0* | 100,0%* | Ada | 97 | 1.843.000 |
| `B-07` | CNS (1) | Burger | **THE CHICKEN GLÆZE** | Resep | 18.000 | 10.000 | 44,4% | Tidak | 0 | 0 |
| `SD-01` | CNS (1) | Side Dish | **GLÆZE Fries** | Resep | 10.000 | 5.500 | 45,0% | Ada | 33 | 430.000 |
| `SD-02` | CNS (1) | Side Dish | **GLÆZE NUGGETS (6)** | Resep | 13.000 | 8.000 | 38,5% | Ada | 2 | 26.000 |
| `SD-03` | CNS (1) | Side Dish | **GLÆZE Sharing Platter** | Resep | 20.000 | 13.500 | 32,5% | Ada | 3 | 65.000 |
| `D-01` | CNS (1) | Drink | **SODA KALENG** | Langsung | 10.000 | 6.000 | 40,0% | Ada | 12 | 120.000 |
| `D-02` | CNS (1) | Drink | **ICE TEA** | Resep | 5.000 | 3.000 | 40,0% | Ada | 9 | 47.000 |
| `D-03` | CNS (1) | Drink | **MINERAL WATER** | Langsung | 5.000 | 2.000 | 60,0% | Tidak | 10 | 50.000 |
| `C-01` | CNS (1) | Combo | **ECONOMY COMBO** | Resep | 29.000 | 19.000 | 34,5% | Ada | 10 | 338.000 |
| `C-02` | CNS (1) | Combo | **Signature Combo** | Resep | 38.000 | 24.000 | 36,8% | Ada | 53 | 2.039.000 |

*\*HPP belum akurat pada DB lokal karena sebagian bahan baku (mis. `Mozzarella Cheese`, `Ayam 80 gram`, `Kentang Goreng`, `Nuggets`, `Sosis Cocktail`, `Teh Kotak`, `Daging Ayam Giling`) masih memiliki `cost_per_unit = Rp 0`.*

**Top 5 Produk Terlaris (Data Lokal):**
1. THE ORIGINAL GLÆZE — **263 pcs** (Rp 6.601.000)
2. THE ECONOMY GLÆZE — **97 pcs** (Rp 1.843.000)
3. THE JUMBO CRISPY — **60 pcs** (Rp 1.500.000)
4. Signature Combo — **53 pcs** (Rp 2.039.000)
5. THE DOUBLE TROUBLE — **35 pcs** (Rp 1.225.000)

### 3.3 Komposisi Resep (Bill of Materials)

| Produk | Bahan Baku & Takaran |
|---|---|
| **THE ORIGINAL GLÆZE** | 1× Bun Burger · 1× Daging Giling 80 gram · 1× Keju Slice |
| **THE DOUBLE TROUBLE** | 1× Bun Burger · 2× Daging Giling 80 gram · 2× Keju Slice |
| **THE CHEESE VOLCANO** | 1× Bun Burger · 1× Daging Giling 80 gram · 1× Keju Slice · 1× Mozzarella Cheese |
| **THE JUMBO CRISPY** | 1× Bun Burger · 1× Ayam 80 gram |
| **THE JUMBO CRISPY NASHVILLE** | 1× Bun Burger · 1× Ayam 80 gram *(bumbu/saus belum tercatat di resep)* |
| **THE ECONOMY GLÆZE** | 1× Bun Burger · 1× Patty Frozen |
| **THE CHICKEN GLÆZE** | 1× Bun Burger · 1× Daging Ayam Giling |
| **GLÆZE Fries** | 120 gram Kentang Goreng |
| **GLÆZE NUGGETS (6)** | 6 pcs Nuggets |
| **GLÆZE Sharing Platter** | 80 gram Kentang Goreng · 3 pcs Nuggets · 3 pcs Sosis Cocktail |
| **ICE TEA** | 1 pcs Teh Kotak |
| **ECONOMY COMBO** | 1× Bun Burger · 1× Patty Frozen · 110 gram Kentang Goreng · 1× Teh Kotak |
| **Signature Combo** | 1× Bun Burger · 1× Daging Giling 80 gram · 1× Keju Slice · 110 gram Kentang Goreng · 1× Teh Kotak |

*(Catatan: `THE ORIGINAL GLÆZE` cabang Pasir Gombong memakai `Daging Giling 80 gram` Rp 6.500 sehingga HPP-nya Rp 9.500, sedangkan Centra Niaga Square Rp 5.000 sehingga HPP-nya Rp 8.000.)*

### 3.4 Variasi Produk & Fitur Negative Pricing / Ingredient Exclusion

| Grup Variasi | Tipe | Wajib? | Opsi | Short Name (KDS/Struk) | Price Modifier | Cost Modifier | Default? | Bahan Baku Dikecualikan |
|---|---|---|---|---|---:|---:|---|---|
| **Spicy Level** | Single | Ya | No Spicy | No Spicy | Rp 0 | Rp 0 | Ya | — |
| | | | Medium | Medium | Rp 0 | Rp 0 | — | — |
| | | | Spicy | Hot | Rp 0 | Rp 0 | — | — |
| **Vegetables** | Multiple | Tidak | No Tomato | No Tomato | Rp 0 | Rp 0 | — | — |
| | | | No Lettuce | No Lettuce | Rp 0 | Rp 0 | — | — |
| **Cheese** | Single | Tidak | No Cheese | No Cheese | **−Rp 2.000** | **+Rp 2.000*** | — | `Keju Slice` (tidak potong stok) |

*\*Perlu verifikasi logika bisnis: pada `TransactionItem::getItemCogs()`, formula adalah `max(0, $baseCost + $variationCostModifier)`. Artinya saat memilih `No Cheese`, `cost_modifier = +2000` justru **menaikkan** HPP item Rp 2.000 — kemungkinan besar seharusnya negatif (`-1500` sesuai harga `Keju Slice`) agar penghematan bahan baku mengurangi HPP.*

**Mapping Variasi ke Produk:**
- `THE ORIGINAL GLÆZE` (CNS & PSG): Spicy Level, Vegetables, Cheese
- `THE DOUBLE TROUBLE` & `THE CHEESE VOLCANO` (CNS): Spicy Level, Vegetables

### 3.5 Add-ons (Tambahan Berbayar)

| Add-on | Harga Jual | HPP | Margin | Resep Bahan Baku | Dipetakan ke Produk |
|---|---:|---:|---:|---|---|
| **Extra cheese** | Rp 3.000 | Rp 1.500 | 50,0% | 1× `Keju Slice` | `THE ORIGINAL GLÆZE` (CNS & PSG) |
| **Daging Giling** | Rp 9.000 | Rp 6.500* | 27,8% | 1× `Daging Giling 80 gram` | `THE ORIGINAL GLÆZE` (CNS & PSG) |

### 3.6 Daftar Bahan Baku (16 Item Lokal)

- **Cabang 1 — CNS (13 item):** `Bun Burger` (`RW-01`, pcs, Rp 1.500), `Daging Giling 80 gram` (`RW-02`, pcs, Rp 5.000), `Keju Slice` (`RW-03`, pcs, Rp 1.500), `Ayam 80 gram` (`RW-04`, pcs, Rp 0), `Patty Frozen` (`RW-05`, pcs, Rp 4.000), `Mozzarella Cheese` (`RW-06`, pcs, Rp 0), `Daging Ayam Giling` (`RW-07`, pcs, Rp 0), `Kentang Goreng` (`RW-08`, gram, Rp 0), `Nuggets` (`RW-09`, pcs, Rp 0), `Sosis Cocktail` (`RW-10`, pcs, Rp 0), `Teh Kotak` (`RW-11`, pcs, Rp 0), `Soda Kaleng` (`RW-12`, pcs, Rp 0), `Caramelized Onion` (`RW-13`, pcs, Rp 1.500).
- **Cabang 2 — PSG (3 item):** `Bun Burger` (`RW-01`, Rp 1.500), `Daging Giling 80 gram` (`RW-02`, Rp 6.500), `Keju Slice` (`RW-03`, Rp 1.500).

### 3.7 Voucher & Kategori Pengeluaran

- **Voucher Lokal:** `INSTAGRAMSTORY` — diskon `15%`, min. belanja Rp 25.000, maks. diskon Rp 100.000, kuota `2` (terpakai `0`), periode `22–23 Feb 2026`, status `is_active = 1` (sudah kadaluarsa).
- **9 Kategori Pengeluaran (dari `DatabaseSeeder`):**
  - `Restock Bahan Baku` (📦, **`is_restock = true`** — tidak mengurangi laba bersih langsung, menambah stok bahan baku)
  - Operasional (`is_restock = false`): `Sewa Tempat` (🏢), `Listrik & Air` (⚡), `Gaji Karyawan` (👥), `Bahan Kemasan` (🛍️), `Transport / Ongkir` (🛵), `Perawatan Alat` (🔧), `Marketing` (📢), `Lain-lain` (📝)

---

## 4. Tech Stack & Lingkungan Deployment

### 4.1 Backend (PHP / Composer)

| Komponen | Versi Terpasang (`composer.lock`) | Constraint (`composer.json`) | Peran |
|---|---|---|---|
| **PHP** | Server/Nixpacks: **8.2** · Lokal Laragon: **8.1.10 & 8.3.38** | `8.2.*` | Runtime backend *(tidak ada PHP 8.2 di Laragon lokal!)* |
| **Laravel Framework** | `10.50.2` | `^10.10` | Framework MVC monolith utama *(Laravel 10 sudah end-of-life)* |
| **Laravel Sanctum** | `v3.3.3` | `^3.3` | Autentikasi API token (terpasang, hampir tidak dipakai — hanya 1 route `/api/user`) |
| **Laravel Breeze** | `v1.29.1` *(dev)* | `^1.29` | Scaffolding autentikasi (login, logout, reset password, profil) |
| **GuzzleHTTP** | `7.10.0` | `^7.2` | HTTP client bawaan Laravel |
| **Laravel Tinker** | `v2.11.1` | `^2.8` | REPL CLI |
| **PHPUnit** | `10.5.63` *(dev)* | `^10.1` | Unit/Feature test runner |
| **Laravel Pint / Sail / Collision / Ignition** | Dev tools standar Laravel 10 | — | Formatting, Docker dev, error handler |

**Catatan:** Aplikasi **tidak** menggunakan package pihak ketiga seperti Spatie Permission, DomPDF, Maatwebsite Excel, Livewire, Inertia, Filament, atau Midtrans/Xendit. Semua logika role, QRIS, printer, dan reporting ditulis *custom* (in-house).

### 4.2 Frontend (npm / Vite / CDN)

| Komponen | Versi Terpasang (`package-lock.json`) | Sumber | Peran |
|---|---|---|---|
| **Blade Templates** | Bawaan Laravel 10 | Server-side | Templating HTML (SSR) |
| **Tailwind CSS** | `3.4.19` | npm (Vite) | Utility-first styling (`@tailwindcss/forms` `0.5.11`) |
| **`@tailwindcss/postcss`** | **`4.2.0`** ⚠️ | npm (`devDependencies`) | **Anomali!** Versi Tailwind v4 terinstal berdampingan dengan Tailwind v3 |
| **Alpine.js** | `3.15.8` | npm (Vite) | Reaktivitas UI, state POS cart, KDS polling, modal, dropdown *(terduplikasi di `dependencies` dan `devDependencies`)* |
| **Vite** | `5.4.21` | npm | Bundler aset (`laravel-vite-plugin` `^1.0.0`) |
| **Axios** | `1.13.5` | npm | Terpasang via `bootstrap.js` (sebagian besar kode justru memakai native `fetch()`) |
| **PostCSS / Autoprefixer** | `8.5.6` / `10.4.24` | npm | Build CSS pipeline |
| **SweetAlert2** | `v11` | **CDN** (`cdn.jsdelivr.net`) | Modal konfirmasi, toast, alert error/sukses |
| **EasyQRCodeJS** | `4.6.1` | **CDN** (`cdn.jsdelivr.net`) | Render string QRIS dinamis menjadi QR Code di layar kasir |
| **Chart.js** | `@latest` *(tidak di-pin!)* | **CDN** (`cdn.jsdelivr.net`) | Grafik arus kas, pendapatan vs pengeluaran, dan donut chart kategori |
| **Google Fonts** | `Inter` (400–900), `Material Symbols Outlined`, `Figtree` (Bunny Fonts) | **CDN** | Tipografi & ikon auth page |
| **Web Audio API** | Native Browser | Built-in | Efek suara sintetis (*beep/chime*) saat tambah item, apply voucher, & checkout sukses |
| **Web Bluetooth API** | Native Browser (Chrome/Edge) | Built-in | Cetak struk langsung ke printer thermal 58mm (`VSC MP-58A`, XPrinter/ISSC) via ESC/POS |

> [!WARNING]
> Karena SweetAlert2, EasyQRCodeJS, Chart.js, dan Google Fonts dimuat dari **CDN internet**, apabila koneksi internet di outlet mati maka tampilan UI, QRIS, grafik, dan modal alert bisa gagal dimuat meskipun aplikasi sudah memasang `manifest.json` + `sw.js`.

### 4.3 Konfigurasi Runtime & Deployment (Railway)

- **File `nixpacks.toml`:**
  - Paket Nix: `php82`, `php82Packages.composer`, `nodejs_20`, `npm`
  - Install: `composer install --optimize-autoloader --no-dev --no-interaction`, `npm install && npm run build`, `chmod -R 775 storage bootstrap/cache`
  - Build: `php artisan optimize:clear`
  - **Start command:** `php artisan migrate --force && php artisan optimize && php -S 0.0.0.0:$PORT -t public`
  - ⚠️ **Masalah kritis:** `php -S` adalah server **single-threaded untuk development**, tidak cocok untuk produksi (bisa nge-lag atau timeout saat kasir & KDS polling bersamaan, dan rentan secara keamanan).
- **Konfigurasi `config/app.php`:**
  - `timezone`: `'Asia/Jakarta'` (WIB)
  - `locale` / `fallback_locale`: `'en'` (padahal teks UI campur Indonesia & Inggris)
  - `name`: default `'Laravel'` (belum diubah di `.env` lokal)
- **Driver default `.env.example` & lokal:**
  - `DB_CONNECTION=mysql`
  - `SESSION_DRIVER=file`, `CACHE_DRIVER=file`, `QUEUE_CONNECTION=sync`, `FILESYSTEM_DISK=local`
  - *(Meski tabel `sessions`, `cache`, `jobs`, `job_batches` sudah dibuat di migrasi agar siap untuk Railway)*
- **PWA (`public/manifest.json` & `public/sw.js`):**
  - Mode `standalone`, orientasi `landscape`, `start_url: "/pos"`, `theme_color: "#0A56C8"`
  - Service Worker **minimal/pass-through** (`fetch(e.request)` langsung ke jaringan — **tidak ada caching offline sama sekali**).

---

## 5. Arsitektur Sistem & Struktur Folder

### 5.1 Diagram Arsitektur Sistem

```mermaid
flowchart LR
    subgraph Client["Perangkat Outlet (Browser / PWA Chrome)"]
        POS["POS Kasir<br/>(Alpine.js + Web Audio)"]
        KDS["KDS Dapur<br/>(Polling 5 detik)"]
        Admin["Panel Owner / Super Owner<br/>(Blade + Chart.js)"]
        BT["Printer Thermal 58mm<br/>(VSC MP-58A via Web Bluetooth)"]
        QR["Layar QRIS Dinamis<br/>(EasyQRCodeJS)"]
    end

    subgraph Server["Railway Cloud (Laravel 10 Monolith / Nixpacks)"]
        MW["Middleware Stack<br/>auth → branch (SetBranchContext) → role"]
        CTRL["Controllers (14 Modul Bisnis)"]
        SVC["QrisService<br/>(EMVCo TLV + CRC16-CCITT)"]
        ORM["Eloquent Models (20)<br/>+ BranchGlobalScope"]
        STOR["Local Storage<br/>(Foto Produk & Struk Pengeluaran)"]
    end

    DB[("MySQL Database<br/>34 Tabel · Multi-Branch")]

    POS -->|HTTP/JSON + CSRF| MW
    KDS -->|GET/POST every 5s| MW
    Admin -->|SSR Blade / AJAX| MW
    MW --> CTRL
    CTRL --> SVC
    CTRL --> ORM
    CTRL --> STOR
    ORM --> DB
    POS -->|ESC/POS BLE 128B chunks| BT
    POS -->|Render QR string| QR
```

### 5.2 Struktur Direktori Utama

```text
system_kasir/
├── app/
│   ├── Http/
│   │   ├── Controllers/          # 14 controller bisnis + 9 Breeze Auth + ProfileController
│   │   ├── Middleware/           # RoleMiddleware.php, SetBranchContext.php (+ standar Laravel)
│   │   └── Requests/             # Admin/UserStoreRequest, UserUpdateRequest, Auth/LoginRequest
│   ├── Models/                   # 20 Eloquent models
│   ├── Providers/                # EventServiceProvider (catat last_login_at)
│   ├── Scopes/                   # BranchGlobalScope.php
│   ├── Services/                 # QrisService.php (satu-satunya Service class)
│   └── Traits/                   # BranchScope.php
├── config/                       # Standar Laravel + services.qris.static_payload
├── database/
│   ├── migrations/               # 51 file migrasi (2014–2026-07-08)
│   └── seeders/                  # DatabaseSeeder.php (9 expense categories), UserSeeder.php
├── public/
│   ├── build/                    # Hasil build Vite (app.css, app.js, manifest.json)
│   ├── images/icons/             # icon-192x192.png, icon-512x512.png (logo.png HILANG!)
│   ├── js/bluetooth-printer.js   # Driver ESC/POS Web Bluetooth (489 baris)
│   ├── manifest.json             # PWA Manifest
│   ├── sw.js                     # Minimal Service Worker (tanpa offline cache)
│   └── create_users.php          # ⚠️ FILE BERBAHAYA (leftover script)
├── resources/views/              # 49 file Blade (pos/index.blade.php = 2.103 baris!)
├── routes/                       # web.php (146 baris), auth.php, api.php (unused)
├── scratch/verify_hpp.php        # ⚠️ Script debug sisa
├── storage/app/public/products/  # 16 file gambar produk PNG (~19 KB – 1,1 MB per file)
├── tests/                        # Hanya test default Laravel Breeze
├── nixpacks.toml                 # Config deploy Railway
├── scratch_cleanup.php           # ⚠️ Script cleanup sisa di root
└── temp_index.blade.php          # ⚠️ File backup sementara (151 KB) di root
```

### 5.3 Mekanisme Role & Multi-Branch Isolation

**Hirarki Role (`users.role` ENUM):**
1. **`super_owner`** — Akses **semua fitur & semua cabang**. Dapat berpindah konteks cabang via query param `?switch_branch={id|all}` di `SetBranchContext`. Hanya `super_owner` yang bisa mengakses manajemen cabang (`/branches`).
2. **`owner`** — Manajemen satu cabang yang ditugaskan: Dashboard, Produk, Variasi, Add-on, Finance/P&L, Pengeluaran, Wastage, Import/Hapus Transaksi, Kelola Akun, plus seluruh akses operasional.
3. **`cashier`** — Role operasional gabungan (**POS + KDS** sejak commit `2bcc2b8`): POS, Shift Kasir, KDS, Riwayat Order (lihat & update status), Bahan Baku, Voucher.
4. **`kitchen`** *(legacy)* — Dipertahankan untuk kompatibilitas akun lama; di `User::isCashier()` dan `routes/web.php`, `kitchen` disamakan aksesnya dengan `cashier`.

**Model yang memakai `BranchScope` Trait (auto-filter `branch_id` dari session + auto-fill saat `creating`):**
`Product`, `Transaction`, `TransactionItem`, `TransactionItemVariation`, `TransactionItemAddon`, `CashRegister`, `RawMaterial`, `Expense`, `Wastage`.

**Model yang TIDAK memakai `BranchScope` (bersifat global/lintas cabang):**
`Category`, `VariationGroup`, `VariationOption`, `Addon`, `Voucher`, `ExpenseCategory`, `CashMovement` *(via `cash_register_id`)*, `ExpenseRestockItem` *(via `expense_id`)*, `ProfitSharing` *(legacy)*.

---

## 6. Skema Database & Relasi (34 Tabel)

### 6.1 Diagram Relasi Entitas (ERD Inti)

```mermaid
erDiagram
    branches ||--o{ users : "assigns"
    branches ||--o{ products : "owns"
    branches ||--o{ raw_materials : "stocks"
    branches ||--o{ cash_registers : "runs"
    branches ||--o{ transactions : "records"
    branches ||--o{ expenses : "spends"
    branches ||--o{ wastages : "logs"

    categories ||--o{ products : "groups"
    products ||--o{ product_ingredients : "recipe"
    raw_materials ||--o{ product_ingredients : "used_in"

    products ||--o{ product_variation_group : "has"
    variation_groups ||--o{ variation_options : "contains"
    variation_options ||--o{ variation_option_ingredients : "excludes"
    raw_materials ||--o{ variation_option_ingredients : "excluded"

    products ||--o{ product_addon : "offers"
    addons ||--o{ product_addon : "mapped"
    addons ||--o{ addon_ingredients : "recipe"
    raw_materials ||--o{ addon_ingredients : "used_in"

    users ||--o{ cash_registers : "opens"
    cash_registers ||--o{ cash_movements : "tracks"
    cash_registers ||--o{ transactions : "groups"

    users ||--o{ transactions : "serves"
    vouchers ||--o{ transactions : "discounts"
    transactions ||--o{ transaction_items : "contains"
    products ||--o{ transaction_items : "sold_as"
    transaction_items ||--o{ transaction_item_variations : "snapshots"
    transaction_items ||--o{ transaction_item_addons : "snapshots"

    expense_categories ||--o{ expenses : "classifies"
    expenses ||--o{ expense_restock_items : "restocks"
    raw_materials ||--o{ expense_restock_items : "replenished"
    raw_materials ||--o{ wastages : "wasted"
```

### 6.2 Daftar Lengkap 34 Tabel Database

| Domain | Nama Tabel | Fungsi Utama | Multi-Branch? |
|---|---|---|---|
| **Cabang & User** | `branches` | Master cabang, kode prefix invoice, kustomisasi header/footer/IG/TikTok struk | Root |
| | `users` | Akun staff, `role` ENUM, `status` boolean, `last_login_at`, `softDeletes` | `branch_id` FK |
| **Katalog & Resep** | `categories` | Kategori menu (`Burger`, `Side Dish`, `Drink`, `Combo`) | Global |
| | `products` | Menu jual, SKU, harga jual, `cost_price` (HPP), `is_recipe_based`, `stock`, `image_path`, `softDeletes` | `branch_id` FK |
| | `raw_materials` | Bahan baku, SKU unik per cabang, `unit`, `stock`, `low_stock_threshold`, `cost_per_unit`, `softDeletes` | `branch_id` FK |
| | `product_ingredients` | Pivot resep produk ↔ bahan baku (`quantity`) | Via produk/bahan |
| **Variasi & Add-on** | `variation_groups` | Grup variasi (`single`/`multiple`, `is_required`) | Global ⚠️ |
| | `variation_options` | Opsi variasi, `short_name`, `price_modifier` (+/-), `cost_modifier`, `is_default` | Global ⚠️ |
| | `variation_option_ingredients` | Bahan baku yang dikecualikan saat opsi dipilih (mis. `No Cheese`) | Global ⚠️ |
| | `product_variation_group` | Pivot produk ↔ grup variasi (`sort_order`) | Pivot |
| | `addons` | Master add-on berbayar (`selling_price`, `cost_price`, `is_active`, `softDeletes`) | Global ⚠️ |
| | `addon_ingredients` | Pivot resep add-on ↔ bahan baku (`quantity`) | Global ⚠️ |
| | `product_addon` | Pivot produk ↔ add-on (`sort_order`) | Pivot |
| **Transaksi & POS** | `transactions` | Header transaksi: `invoice_number`, `customer_name`, `subtotal`, diskon, voucher, `net_sales`, `tax_amount`, `total_amount`, `payment_method` (`Cash`/`QRIS`), `payment_status` (`Pending`/`Paid`), `order_status` (`Belum`/`Sudah`), `payment_reference`, `is_imported`, `cash_register_id` | `branch_id` FK |
| | `transaction_items` | Detail item terjual: **snapshot** `price` & `cost_price` (ditambah Juli 2026!), `quantity`, `subtotal`, `notes` | `branch_id` FK |
| | `transaction_item_variations` | Snapshot variasi per item (`variation_name`, `option_name`, `price_modifier`, `cost_modifier`, `excluded_ingredient_ids` JSON) | `branch_id` FK |
| | `transaction_item_addons` | Snapshot add-on per item (`addon_name`, `selling_price`, `cost_price`, `quantity`) | `branch_id` FK |
| **Shift Kasir** | `cash_registers` | Sesi shift: `opening_balance`, `closing_balance`, `expected_balance`, `total_cash_sales`, `total_qris_sales`, `difference`, `status` (`open`/`closed`), `opened_at`, `closed_at` | `branch_id` FK |
| | `cash_movements` | Mutasi kas manual (`in`/`out`) dalam shift, alasan, user | Via shift |
| **Keuangan** | `expense_categories` | Kategori pengeluaran (flag `is_restock`) | Global |
| | `expenses` | Catatan pengeluaran + upload foto struk (`receipt_image`), `payment_method` (`Cash`/`Transfer`/`QRIS`) | `branch_id` FK |
| | `expense_restock_items` | Rincian restock bahan baku (`quantity`, `unit_cost`) yang otomatis menambah stok | Via expense |
| | `wastages` | Bahan baku terbuang (`expired`, `damaged`, `spillage`, `other`); boot event otomatis kurangi/pulihkan stok | `branch_id` FK |
| **Promo** | `vouchers` | Kode voucher (`percentage`/`nominal`/`free_item`), `min_purchase`, `max_discount`, `quota`, `used_count`, periode | Global |
| **Legacy** | `profit_sharings` | Tabel bagi hasil investor lama (24 row historis ada, tetapi **tidak dipakai** lagi oleh kode mana pun) | — |
| **Sistem Laravel** | `migrations`, `password_reset_tokens`, `failed_jobs`, `personal_access_tokens`, `sessions`, `cache`, `cache_locks`, `jobs`, `job_batches` | Infrastruktur standar Laravel | — |

---

## 7. Peta Fitur, Modul & Alur Operasional

1. **Point of Sale (POS) — `/pos`**
   - Wajib memilih cabang spesifik dan memiliki shift `open`.
   - Grid menu dengan filter kategori, pencarian, status stok real-time (terhitung otomatis dari bahan baku via `calculated_stock`), dan refresh stok JSON tanpa reload (`/pos/refresh-stock`).
   - Pemilihan **variasi** (single/multiple, wajib/opsional, dukungan harga negatif & pengecualian bahan baku), **add-on** dengan kuantitas, **catatan per item**, dan **nama pelanggan** (maks 20 karakter).
   - **Diskon manual** (persentase atau nominal), **kode voucher**, dan toggle **Pajak PB1 (10%)**.
   - **Checkout Cash & QRIS** dengan `DB::transaction` + `lockForUpdate()` untuk mencegah *race condition* stok, serta snapshot harga & HPP (`cost_price`, `cost_modifier`).
   - Auto-print struk setelah bayar, mode **fullscreen**, dan efek suara **Web Audio API**.
2. **QRIS Dinamis EMVCo — `QrisService` (`/pos/qris/generate`)**
   - Mengubah payload QRIS statis dari `.env` (`QRIS_STATIC_PAYLOAD`) menjadi **QRIS dinamis** dengan Tag `01 = 12`, menyisipkan nominal transaksi ke Tag `54`, dan menghitung ulang checksum **CRC16-CCITT (0x1021)**.
   - Dirender via `EasyQRCodeJS` di modal pembayaran.
   - **Verifikasi pembayaran masih manual** (kasir klik konfirmasi → `PATCH /transactions/{id}/payment`, opsional input `payment_reference`). Tidak ada webhook bank/payment gateway.
3. **Printer Thermal Bluetooth & HTML Receipt**
   - **Direct Print ESC/POS** (`public/js/bluetooth-printer.js`): mendukung printer 58mm (32 karakter/baris, dioptimalkan untuk `VSC MP-58A` & UUID ISSC/XPrinter). Mendukung auto-reconnect `navigator.bluetooth.getDevices()`, konversi logo PNG ke bitmap 1-bit `GS v 0`, pengiriman chunk 128 byte + delay 40ms, serta progress bar overlay global (`global-printer.blade.php`).
   - **Fallback HTML Print** (`/transactions/{id}/receipt`): tampilan 58mm yang memanggil `window.print()`.
4. **Kitchen Display System (KDS) — `/kds`**
   - Polling setiap **5 detik** ke `GET /api/kds/orders` (urut FIFO berdasarkan `created_at`).
   - Menampilkan kartu pesanan dengan nomor invoice, nama pelanggan, status `WAITING PAYMENT` (border putus-putus oranye, tombol disabled) vs `IN PROGRESS` / `PRIORITY` (merah jika **≥ 10 menit**).
   - Menampilkan item, variasi (+/- dengan warna biru/merah), add-on (badge kuning ★), dan catatan dapur.
   - Tombol selesai dengan **Optimistic UI** → `POST /api/kds/orders/{id}/complete`.
5. **Shift & Cash Register — `/pos/shift`**
   - Buka shift (saldo awal), catat kas masuk/keluar manual (`CashMovement`), ringkasan real-time (saldo awal + penjualan Cash Paid + Kas Masuk − Kas Keluar).
   - **Otomatisasi:** Pengeluaran (`expenses`) metode `Cash` otomatis tercatat sebagai `cash_movement` tipe `out` pada shift yang sedang buka.
   - Tutup shift wajib mengisi catatan jika terdapat selisih kas (`difference != 0`).
   - Riwayat shift & detail per shift (`/pos/shift/history`, `/pos/shift/{shift}`).
6. **Manajemen Katalog (Owner Only)**
   - **Produk (`/products`):** CRUD lengkap, upload gambar (`max 2 MB`), resep bahan baku (auto-hitung HPP saat simpan), assign variasi & add-on, toggle aktif, serta fitur **duplikasi produk antar cabang** (ikut menyalin/membuat bahan baku, variasi, dan add-on).
   - **Kategori (`/categories`):** API JSON list & store cepat dari form produk.
   - **Variasi (`/variations`):** CRUD grup variasi, opsi, short name, `price_modifier`, `cost_modifier`, default, & excluded ingredients.
   - **Add-on (`/addons`):** CRUD add-on dengan resep bahan baku & tombol **Sync All Costs** (`/addons/sync-costs`).
7. **Inventori & Wastage**
   - **Bahan Baku (`/raw-materials`):** CRUD stok per cabang, ambang stok rendah (`low_stock_threshold`), `cost_per_unit`, SKU unik per cabang. Dapat diakses `cashier` & `owner`.
   - **Pengeluaran & Restock (`/expenses`):** Catat biaya operasional + upload foto struk. Jika kategori `is_restock`, otomatis membuat `expense_restock_items` dan menambah stok bahan baku (saat dihapus, stok dikembalikan).
   - **Wastage (`/wastages`):** Pencatatan bahan baku rusak/basi/tumpah; model boot event otomatis mengurangi stok saat dibuat dan mengembalikan stok saat dihapus.
8. **Transaksi & Import Historis (`/transactions`)**
   - Filter pencarian (invoice / nama pelanggan), metode bayar, status order, sumber (`POS`/`Imported`), rentang tanggal & preset (`today`, `7days`, `30days`).
   - Ringkasan omzet, jumlah order, dan rata-rata nilai order (AOV).
   - **Import Transaksi Historis (`/transactions/import`):** Input manual transaksi lama dengan harga custom tanpa memotong stok (`is_imported = true`, status langsung `Sudah`).
   - **Hapus Transaksi (Owner):** Rollback stok produk, resep, add-on (kecuali yang di-import) dan mengembalikan `used_count` voucher.
9. **Dashboard & Laporan Keuangan**
   - **Dashboard Utama (`/dashboard`):** KPI hari ini & bulan ini (Revenue, Orders, Net Profit, Expenses, AOV, Pending Orders), **Statistik Burger Terjual** (`burger` + `combo` harian, bulanan, & rata-rata/hari — ditambah Mei 2026), Payment Split, Sales by Category, Hourly Sales Pattern, Best Sellers Top 5, Low Stock Alert, Recent Transactions, dan grafik Revenue vs Expenses 7 hari terakhir (Chart.js).
   - **Financial Dashboard (`/finance`):** Filter periode (`today`, `7_days`, `this_month`, `last_month`, `custom`), Gross Revenue, COGS, Wastage Loss, Gross Profit, Operating Expenses (mengecualikan kategori restock), Net Profit, grafik Cash Flow (termasuk restock sebagai kas keluar), Breakdown Pengeluaran, dan Top 5 Expenses.
   - **Laporan Laba Rugi / Profit & Loss (`/finance/profit-loss`):** Format siap cetak untuk Gross Sales, Diskon, Net Sales, COGS, Wastage Loss, Gross Profit, Beban Operasional per kategori, Pajak PB1 terkumpul, dan Net Profit.
10. **Voucher (`/vouchers`), Akun (`/users`), & Cabang (`/branches`)**
    - Voucher mendukung diskon `percentage` (dengan cap `max_discount`), `nominal`, dan `free_item`.
    - Kelola akun dengan soft delete, toggle aktif/nonaktif (dicek saat login), dan tracking `last_login_at`.
    - Manajemen cabang khusus `super_owner`: CRUD, kustomisasi struk per cabang, dan toggle aktif (mencegah menonaktifkan satu-satunya cabang aktif).

---

## 8. Inventaris Teknis (Routes, Controllers, Models, Views, Assets)

### 8.1 Ringkasan Routes (70 Definisi)

- **`routes/web.php`** (146 baris): Dispatcher `/`, 2 grup `super_owner`, ~20 resource/route `owner`, ~22 route operasional `owner,cashier,kitchen`.
- **`routes/auth.php`** (59 baris): Auth lengkap Breeze (`login`, `register`, `forgot-password`, `reset-password`, `verify-email`, `confirm-password`, `password`, `logout`).
- **`routes/api.php`** (19 baris): Hanya boilerplate `/api/user` (`auth:sanctum`). Endpoint AJAX POS & KDS semuanya diletakkan di `web.php` (memakai session cookie + CSRF).

### 8.2 Controllers Bisnis (diurutkan berdasarkan ukuran baris)

| Controller | Baris | Tanggung Jawab |
|---|---:|---|
| `TransactionController.php` | 699 | History, detail, checkout POS (validasi + lock stok + snapshot), cetak/data struk, konfirmasi QRIS, import historis, hapus & rollback stok |
| `ProductController.php` | 284 | CRUD produk, resep/HPP, upload foto, toggle aktif, duplikasi lintas cabang |
| `CashRegisterController.php` | 237 | Buka/tutup shift, cash movement, summary real-time, riwayat & detail shift |
| `ExpenseController.php` | 222 | CRUD pengeluaran, restock otomatis, wastage, kategori pengeluaran AJAX |
| `VariationController.php` | 179 | CRUD grup variasi, opsi, negative pricing, excluded ingredients |
| `FinanceController.php` | 170 | Dashboard keuangan & laporan Profit & Loss |
| `DashboardController.php` | 169 | KPI dashboard owner, statistik burger terjual, chart |
| `VoucherController.php` | 158 | CRUD voucher & API validasi voucher |
| `AddonController.php` | 119 | CRUD add-on, resep, `syncAllCosts` |
| `BranchController.php` | 96 | CRUD cabang & toggle aktif (`super_owner`) |
| `RawMaterialController.php` | 89 | CRUD bahan baku per cabang |
| `PosController.php` | 86 | Halaman POS, generate QRIS dinamis, refresh stok JSON |
| `Admin/UserController.php` | 83 | Kelola akun user & soft delete |
| `KdsController.php` | 73 | Layar KDS, list pending orders, mark complete |
| `CategoryController.php` | 33 | API list & store kategori |

*(Ditambah 9 controller Auth Breeze, `ProfileController`, dan base `Controller`.)*

### 8.3 Views Terbesar (Blade Templates)

Total **49 file Blade**. Enam file terbesar yang paling berpotensi dipecah/dirapikan saat rombak:
- `pos/index.blade.php` — **2.103 baris** (150 KB) — monolith HTML + Alpine.js + Audio + QRIS + Printer!
- `products/index.blade.php` — 736 baris (62 KB)
- `transactions/index.blade.php` — 583 baris (44 KB)
- `dashboard.blade.php` — 434 baris (31 KB)
- `pos/shift.blade.php` — 402 baris (29 KB)
- `variations/index.blade.php` — 365 baris (32 KB)

### 8.4 Aset Media Lokal

- `public/images/icons/icon-192x192.png` & `icon-512x512.png` (ikon PWA).
- `storage/app/public/products/` berisi **16 gambar produk PNG** dengan ukuran cukup besar (mayoritas **600 KB – 1,15 MB per file**, idealnya dikompresi/konversi ke WebP saat rombak agar POS cepat di tablet).

---

## 9. Timeline Evolusi & Riwayat Pengembangan (Git)

Total **50 commit** di branch `main` (tanpa tag rilis formal):

| Periode | Commit Penting | Milestone |
|---|---|---|
| **21 Feb – 6 Mar 2026** | *(dari timestamp migrasi sebelum git init)* | Pembuatan fondasi: Kategori, Produk, Transaksi, Profit Sharing, Voucher, Resep Bahan Baku, Expense/Restock, Wastage, Import Historis |
| **19–20 Mar 2026** | `28a8a37` → `cfe2e65` (~25 commit) | Initial commit POS GLÆZE Burger, setup & debugging deploy Railway (`nixpacks.toml`, `nginx`/`apache`/`artisan serve`/`php -S`), QRIS Dinamis, Cash Register/Shift, migrasi `sessions`/`cache`/`jobs`, Kelola Akun, redesign halaman Auth |
| **25–28 Mar 2026** | `fa8c76a`, `5108f04` | `cost_per_unit` pada bahan baku & kalkulasi HPP; rilis **POS V.1** + sistem Variasi |
| **29–31 Mar 2026** | `e7e84dd` → `331bf34` | **POS V.1.2** & **V.1.3** (perbaikan variasi, UI/UX, hapus aksi manage shift tertentu) |
| **2–5 Apr 2026** | `c502516`, `3a445a7`, `df66dfa` | **POS V.1.4** (Cash POS Fixed), **V.1.5** (QRIS Fixed), **V.1.6** (Fitur Nama Pelanggan) |
| **16–19 Apr 2026** | `e38992d`, `9ce8143` | Fitur **Add-ons mapping**, **Negative Variation Pricing + Stock Exclusion**, fix voucher promo |
| **4–14 Mei 2026** | `2bcc2b8` → `d2efe21` | **Migrasi Multi-Branch** (`branches`, `branch_id`, `super_owner`), penyatuan role `cashier`/`kitchen`, SKU unik per cabang, fix bulk insert `branch_id`, branch-scoping produk |
| **24 Mei 2026** | `7b37b35` | Statistik burger terjual di Dashboard |
| **8–12 Jul 2026** | `4cf7f8a`, `f7a45d5` | **Snapshot `cost_price` pada `transaction_items`** agar HPP historis tidak berubah saat harga bahan baku naik; perubahan harga produk |

---

## 10. Audit Desain UI/UX & Konsistensi Brand

1. **Bahasa Campuran (Indo–Inggris):** Menu sidebar dan halaman campur aduk (mis. `Point of Sale`, `Order History`, `Financial Report`, berdampingan dengan `Riwayat Shift`, `Kelola Akun`, `Manajemen Cabang`).
2. **Inkonsistensi Copywriting Brand:** Halaman login masih menulis *"Welcome to The SMÆSH ST."*, *"Glaeze Digital Architect"*, *"© 2024"*, dan *"Terminal System v4.0.22"*, sedangkan sidebar menulis `GLÆZE BURGER`, dan struk menulis `Street Smash Burger`.
3. **Hardcoded Brand / Placeholder di Auth:** Placeholder email login `u_arch_key@glaeze.com`, sementara seeder memakai `@smaesh.com`.
4. **Ketidakkonsistenan Feedback UX:** Mayoritas halaman memakai SweetAlert2 dengan styling rounded konsisten, namun `kds/index.blade.php` masih memakai `alert()` bawaan browser.
5. **Layout & Markup Minor:** `kds/index.blade.php` membuka `<div>` (baris 53) dan menutup dengan `</main>` (baris 178); tombol selesai pesanan hanya berupa ikon centang tanpa label teks; kelas `w-4.5 h-4.5` bukan ukuran standar Tailwind v3.
6. **Tidak Ada Pengaturan Brand Terpusat:** Nama brand, logo, persentase pajak PB1 (`0.10` di-hardcode di `TransactionController`), dan aturan bisnis lainnya belum punya halaman Settings.
7. **Notifikasi Loncatan Kosong:** Ikon lonceng dengan titik merah di header `layouts/app.blade.php` (baris 46–51) bersifat **statis/dummy** (tidak terhubung ke notifikasi stok rendah atau pesanan pending).

---

## 11. Audit Keamanan, Bug Nyata & Technical Debt

Daftar seluruh masalah yang **terverifikasi langsung di kode**:

### 11.1 Tingkat KRITIS (Keamanan & Stabilitas Produksi)

| # | Temuan | Lokasi | Dampak & Tindakan |
|---|---|---|---|
| 1 | **Server produksi memakai `php -S` (dev server)** | `nixpacks.toml:17` | Single-threaded, tidak tahan beban bersamaan (POS + KDS polling), dan tidak direkomendasikan untuk produksi. Ganti ke **Nginx + PHP-FPM** atau **FrankenPHP / Caddy**. |
| 2 | **File sisa `public/create_users.php` di folder publik** | `public/create_users.php` | Membuat akun default password `12345678` (meski path `vendor` dan role `'kasir'` salah sehingga error jika diakses, tetap berisiko membocorkan struktur app). **Hapus segera.** |
| 3 | **Route `/register` masih terbuka untuk publik** | `routes/auth.php:15-18`, `RegisteredUserController.php` | Siapa saja bisa mengakses halaman registrasi publik di POS internal (saat ini akan error SQL karena `branch_id` NOT NULL tidak diisi). **Matikan route register.** |
| 4 | **Kebocoran isolasi multi-cabang akibat `orWhere` tanpa closure** | `ProductController.php:22-25`, `RawMaterialController.php:29-32` | `where('name', ...)->orWhere('sku', ...)` keluar dari scope `AND branch_id = ?` (dan mengabaikan filter `category_id`). **Bungkus dalam closure `where(function($q) { ... })`.** |
| 5 | **Potensi cross-branch stock corruption pada Add-on & Variasi** | `Addon.php`, `VariationOption.php`, `TransactionController.php:268,292,445,472` | `Addon` dan `VariationOption` bersifat **global** tetapi terhubung langsung ke ID `raw_materials` yang **branch-scoped** (milik cabang 1). Saat cabang 2 menjual `THE ORIGINAL GLÆZE` dengan Add-on atau `No Cheese`, stok cabang 1 yang terpotong (atau gagal `tidak ditemukan` karena terfilter global scope!). |

### 11.2 Tingkat TINGGI (Bug Fungsional & Akuntansi)

| # | Temuan | Lokasi | Dampak |
|---|---|---|---|
| 6 | **Rumus Laba Bersih tidak konsisten di 3 tempat** | `DashboardController.php:71,90`, `FinanceController.php:66,77`, `FinanceController.php:153-186` | `Dashboard` menghitung `total_amount` (termasuk pajak PB1!) minus COGS minus expenses (**tanpa wastage**). `Finance Dashboard` menghitung `total_amount` (termasuk PB1!) minus COGS minus wastage minus expenses. `Profit & Loss` menghitung `netSales` (tanpa PB1) minus COGS minus wastage minus expenses. **Harus disatukan ke satu Finance/Reporting Service.** |
| 7 | **Uang Tunai & Kembalian tidak tersimpan / hilang saat reprint struk** | `Transaction.php`, `TransactionController.php:524-573`, `bluetooth-printer.js:434-435` | Kolom `cash_received` & `change_amount` tidak ada di tabel `transactions` dan tidak dikirim oleh `/receipt-data`, padahal `bluetooth-printer.js` mencetak baris `Tunai` & `Kembali` (hasilnya tercetak `0`). |
| 8 | **Logo struk thermal gagal dimuat di print global** | `pos/index.blade.php:1159`, `global-printer.blade.php:72-75` | `pos/index.blade.php` menyimpan logo di `localStorage` dengan key `printerLogoDataUrl`, tetapi `global-printer.blade.php` membaca key `glaeze_logo_base64` dan fallback ke `/images/logo.png` (**file tidak ada!**). |
| 9 | **Logika `cost_modifier` pada variasi `No Cheese`** | Data DB lokal (`variation_options` id=6) & `TransactionItem.php:48` | `No Cheese` memiliki `price_modifier = -2000` tetapi `cost_modifier = +2000`, sehingga HPP item justru **bertambah** Rp 2.000 saat keju dihilangkan. |
| 10 | **HPP produk & add-on tidak otomatis tersinkronisasi saat harga bahan baku berubah** | `RawMaterialController.php:68-89` | Mengubah `cost_per_unit` di bahan baku tidak memperbarui `products.cost_price` maupun `addons.cost_price` (kecuali produk di-save ulang satu per satu atau tombol Sync Add-ons ditekan). |
| 11 | **Transaksi `importStore` tidak memakai prefix kode cabang** | `TransactionController.php:652` | Membuat invoice `INV-YYYYMMDD-XXXX` bukan `{BRANCH_CODE}-YYYYMMDD-XXXX`, dan tidak mengunci `branch_id` secara eksplisit. |
| 12 | **Query `DashboardController` tidak portabel & rawan N+1 / lambat** | `DashboardController.php:133`, `FinanceController.php:56-63` | `DB::raw('HOUR(created_at) as hour')` khusus MySQL; perhitungan `wastageLoss` menjalankan 1 query `ExpenseRestockItem::latest()->first()` di dalam loop `foreach` untuk setiap baris wastage. |
| 13 | **`TransactionController::store` memakai `product->cost_price` bukan `calculateHpp()`** | `TransactionController.php:320` | Aman hanya jika `cost_price` selalu tersinkron, namun berisiko basi jika harga bahan baku berubah tanpa sinkronisasi ulang. |

### 11.3 Tingkat MENENGAH (Maintainability & Dependency)

- **Laravel 10 sudah EOL** & ketidaksesuaian versi PHP lokal (`8.1.10` / `8.3.38`) vs `composer.json` (`8.2.*`).
- **Konflik dependensi npm:** Tailwind CSS `3.4.19` terinstal bersamaan dengan `@tailwindcss/postcss` `4.2.0`; `alpinejs` terdaftar di `dependencies` dan `devDependencies`; Chart.js CDN tidak di-pin versinya.
- **File Monolith:** `pos/index.blade.php` (2.103 baris) dan `TransactionController.php` (699 baris) sangat sulit dipelihara dan diuji; logika bisnis seharusnya dipindah ke `Services/` atau `Actions/`.
- **Offline PWA belum nyata:** `sw.js` hanya pass-through, sementara SweetAlert2, EasyQRCodeJS, Chart.js, dan font masih bergantung pada CDN.
- **Zero Automated Test Coverage:** Hanya ada `ExampleTest` dan test default Laravel Breeze; tidak ada test untuk checkout, potong stok, HPP, multi-branch isolation, shift, atau voucher.
- **Perhitungan pajak PB1 di-hardcode `0.10`** di beberapa lokasi controller.
- **Icon FontAwesome rusak:** `<i class="fas fa-print">` dipakai di `global-printer.blade.php:120` tanpa library FontAwesome.

### 11.4 Tingkat RENDAH (Kebersihan Repository & Dead Code)

- File sementara/sisa di repository: `temp_index.blade.php` (151 KB), `scratch_cleanup.php`, `scratch/verify_hpp.php`.
- `ProfitSharing` model & tabel `profit_sharings` sudah tidak digunakan lagi.
- `BranchController::edit()` me-return view `branches.edit` yang tidak ada.
- `README.md` masih boilerplate bawaan Laravel.
- `storage/app/public/products/` menyimpan PNG besar tanpa kompresi/WebP.
- `kds/index.blade.php` memiliki mismatch tag `</div>` vs `</main>` dan tombol complete tanpa teks.
- `UserSeeder.php` menggunakan password default `'password'` dan email `@smaesh.com`.
- `Chart.js` di-include tanpa atribut `integrity` (SRI) dan versi tetap.
- `VoucherController::validateVoucher()` belum memvalidasi cabang atau keamanan manipulasi subtotal dari client (meski `TransactionController::store()` tetap menghitung ulang dari DB saat checkout).

---

## 12. Rekomendasi & Blueprint Perombakan (Revamp Roadmap)

### 12.1 Quick Wins (Wajib Dilakukan Sebelum / Di Awal Rombak)

- [ ] Hapus `public/create_users.php`, `temp_index.blade.php`, `scratch_cleanup.php`, dan `scratch/verify_hpp.php`.
- [ ] Nonaktifkan route `/register` di `routes/auth.php`.
- [ ] Ganti start command `nixpacks.toml` dari `php -S` ke **Nginx + PHP-FPM** (atau **FrankenPHP**).
- [ ] Perbaiki `orWhere` closure di `ProductController::index()` dan `RawMaterialController::index()`.
- [ ] Satukan rumus Laba Bersih (Revenue tanpa pajak − COGS − Wastage − Beban Operasional) ke dalam satu `FinanceService`.
- [ ] Perbaiki bug logo printer (`printerLogoDataUrl` vs `glaeze_logo_base64` + upload/taruh `public/images/logo.png`), simpan kolom `cash_received` & `change_amount` di tabel `transactions`, dan perbaiki `<i class="fas fa-print">` menjadi SVG.
- [ ] Lengkapi `cost_per_unit` untuk seluruh bahan baku dan verifikasi ulang nilai `cost_modifier` pada opsi `No Cheese`.
- [ ] Satukan copywriting brand menjadi **GLÆZE Burger** di halaman login, sidebar, manifest, dan struk.

### 12.2 Pilihan Strategi Tech Stack untuk Perombakan

| Opsi | Stack yang Direkomendasikan | Kelebihan | Cocok Jika... |
|---|---|---|---|
| **Opsi A (Paling Cepat & Aman — *Recommended*)** | **Upgrade ke Laravel 11/12 + Livewire 3 / Alpine.js (atau Filament v3 untuk Backoffice) + Tailwind v3/v4 bersih + PostgreSQL/MySQL** | Bisa migrasi bertahap dari database & logika HPP yang sudah matang; ekosistem PHP/Railway sudah familiar; jauh lebih cepat selesai | Ingin segera dipakai ulang di outlet tanpa risiko kehilangan data/logika lama |
| **Opsi B (UI POS Paling Smooth & Offline-First)** | **Backend API Laravel 12 (Sanctum) + Frontend React / Vue 3 (Inertia.js atau SPA PWA + IndexedDB)** | POS jadi super responsif (tanpa monolith Blade 2.103 baris), mudah dibuat *true offline-first*, siap dipakai multi-platform/mobile app di masa depan | Siap investasi waktu lebih besar untuk UI kasir kelas enterprise & ekspansi banyak cabang |
| **Opsi C (Full-Stack TypeScript)** | **Next.js / Nuxt + Prisma/Drizzle + PostgreSQL** | Satu bahasa (TypeScript) end-to-end | Ingin ganti total tim/ekosistem ke JS/TS *(perlu rewrite ulang 100% termasuk ESC/POS, QRIS, HPP, & migrasi data)* |

### 12.3 Arsitektur Baru yang Disarankan

1. **Service Layer:** Pecah logika dari `TransactionController` (699 baris) dan `FinanceController` menjadi `CheckoutService`, `InventoryService`, `HppCalculationService`, `FinanceReportService`, dan `QrisService`.
2. **Branch-Scoped Recipes yang Benar:** Relasikan resep `Addon` dan `VariationOption` ke **SKU bahan baku** (bukan `raw_material_id` cabang 1), atau jadikan `Addon` & `VariationGroup` memiliki `branch_id` sendiri agar 100% aman untuk multi-cabang.
3. **Immutable Cost & Stock Ledger:** Tambahkan tabel **`stock_movements`** (*audit trail* setiap pengurangan/penambahan stok: penjualan, restock, wastage, void, stock opname, beserta `balance_after` dan `user_id`) supaya selisih stok mudah dilacak.
4. **Bundle Aset Lokal (Zero-CDN Dependency):** Install SweetAlert2, Chart.js, EasyQRCodeJS/qrcode, font Inter, dan ikon via npm/Vite agar kasir tetap jalan walau internet lambat.
5. **Automated Feature Tests:** Minimal buat test PHPUnit/Pest untuk: isolasi multi-cabang, checkout + potong stok + excluded ingredient, kalkulasi HPP snapshot, pembatalan transaksi & rollback stok, validasi voucher, dan tutup shift.

### 12.4 Ide Fitur Baru Bernilai Tinggi untuk GLÆZE Burger

- **Integrasi Pembayaran QRIS Otomatis** (Midtrans / Xendit / Duitku) dengan webhook sehingga tidak perlu konfirmasi manual dan mengurangi risiko kecurangan bukti transfer.
- **Stock Opname / Penyesuaian Stok Harian & Mingguan** dengan laporan selisih bahan baku (terutama untuk daging 80g, bun, keju, kentang).
- **Channel Pesanan & Harga Berbeda:** Dine-in, Take Away, GoFood, GrabFood, ShopeeFood (lengkap dengan komisi platform agar laporan laba bersih akurat).
- **Split Payment & Multiple Cashiers per Shift** (Cash + QRIS dalam 1 transaksi, atau void/refund parsial dengan otorisasi PIN Owner).
- **Export Laporan ke Excel / PDF** & **Pengaturan Aplikasi (Settings)** untuk pajak PB1, service charge, nama brand, logo, dan pesan struk langsung dari UI (tanpa ubah kode).
- **Real-time KDS via WebSocket (Laravel Reverb) + Notifikasi Suara Pesanan Baru** di layar dapur & lonceng notifikasi stok rendah yang aktif.
- **Struk Digital (WhatsApp / QR Link)** + cetak **Kitchen Ticket / Checker Dapur** terpisah dari struk pelanggan.
- **Bundling / Combo Builder & Manajemen Harga Grosir/Restock Rata-rata Tertimbang (*Weighted Average Cost*)** untuk perhitungan HPP otomatis saat harga belanja bahan naik-turun.

---

### Cara Menggunakan Laporan Ini

- **Sebagai brief ke developer / freelancer:** Bagikan bagian 1–8 dan 11–12 agar developer langsung paham konteks bisnis, skema DB, dan bug yang harus dibereskan.
- **Sebagai konteks/prompt ke AI Agent saat mulai rombak:** Lampirkan file ini lalu sebutkan bagian spesifik yang ingin dikerjakan (mis. *"Berdasarkan laporan ini, kerjakan Quick Wins poin 11.1 dan pecah TransactionController ke Service Layer"*).
- **Sebagai arsip bisnis & operasional:** Bagian 2–3 merekam struktur menu, resep, HPP, dan cabang GLÆZE Burger per kondisi terakhir aplikasi.
