# GLÆZE Burger POS — Design System & UI Architecture (`DESIGN.md`)

> **Brand:** `GLÆZE Burger` (*Street Smash Burger*)  
> **Arah Desain:** Hybrid **80% Cotafe** (light mode bersih, Cobalt Blue `#0A56C8`, kartu foto produk `rounded-2xl`, kontrol cepat) + **20% TD coffee** (navigasi ramping/collapsible, ringkasan keranjang padat dengan sub-teks variasi, total nominal langsung di dalam tombol **Bayar**).  
> **Arsitektur Frontend:** React 19 + TypeScript + Vite + Tailwind CSS + Lucide React + `@fontsource/inter` (**Zero-CDN**), *offline-first* (`Dexie.js` + `vite-plugin-pwa`).  
> **Bahasa Antarmuka:** **100% Bahasa Indonesia**.

---

## 1. Prinsip & Filosofi Desain

1. **Speed Over Decoration:** Kasir beroperasi di jam ramai. Setiap elemen harus mempercepat pengetukan (*tap*), pembacaan nominal, dan konfirmasi pembayaran.
2. **Clarity Under Pressure:** Hierarki visual yang tegas antara nama menu, harga, variasi/add-on, dan status pesanan (KDS / QRIS / Offline).
3. **Calm Surface, Confident Accent:** Latar belakang netral lembut (`#F8FAFC` & `#FFFFFF`) agar warna aksen **Cobalt Blue `#0A56C8`** dan status semantik (*Emerald*, *Amber*, *Red*) langsung menarik perhatian hanya saat dibutuhkan.
4. **Offline-Ready Transparency:** Status koneksi (`Online` / `Offline • X Antrean`) selalu terlihat tanpa mengganggu alur transaksi.

---

## 2. Design Tokens

### 2.1 Palet Warna

| Token CSS | Hex | Kegunaan |
| :--- | :--- | :--- |
| `--color-primary` | `#0A56C8` | Tombol utama (`Bayar`), tab aktif, tombol `+`, aksen `IN PROGRESS` KDS |
| `--color-primary-hover` | `#0844A0` | State hover / pressed tombol utama |
| `--color-primary-soft` | `#EFF6FF` | Background tab aktif, badge ringan, highlight kartu terpilih |
| `--color-bg` | `#F8FAFC` | Latar belakang utama aplikasi (*Slate-50*) |
| `--color-surface` | `#FFFFFF` | Kartu produk, sidebar, panel keranjang, modal |
| `--color-surface-muted` | `#F1F5F9` | Input pencarian, *chip* netral, background thumbnail kosong |
| `--color-border` | `#E2E8F0` | Garis tepi halus kartu & pemisah panel (`1px solid`) |
| `--color-text` | `#0F172A` | Teks utama (nama produk, total, heading) |
| `--color-text-muted` | `#64748B` | Sub-teks, kategori, label sekunder |
| `--color-success` | `#10B981` | Lunas, Online, selesai, stok aman |
| `--color-warning` | `#F59E0B` | Menunggu bayar, Offline/Antrean, stok menipis |
| `--color-danger` | `#EF4444` | Void, stok habis, KDS Priority (`≥10 mnt`), pengurang harga |

### 2.2 Tipografi (`Inter` — Zero-CDN)

| Peran | Ukuran / Bobot | Kelas Tailwind | Catatan |
| :--- | :--- | :--- | :--- |
| Display Total / Modal QRIS | `28px–32px / 700` | `text-3xl font-bold tabular-nums` | Wajib rata angka |
| Page Title / Header Panel | `18px–20px / 600` | `text-lg font-semibold tracking-tight` | Ringkas, 1 baris |
| Nama Produk (Card) | `14px–15px / 600` | `text-sm font-semibold leading-snug` | Maks 2 baris (`line-clamp-2`) |
| Harga Produk / Subtotal | `14px–16px / 600–700` | `text-sm font-bold tabular-nums` | Konsisten format `Rp XX.XXX` |
| Sub-teks Variasi / Add-on | `12px / 400–500` | `text-xs text-slate-500` | Contoh: `No Cheese, Extra Patty` |
| Label Badge / Pill | `11px–12px / 600` | `text-[11px] font-semibold` | *Uppercase* hanya untuk status singkat |
| Struk Thermal (58mm) | `11px–12px / 400` | `font-mono` (`Courier New`) | Hanya untuk cetak ESC/POS |

### 2.3 Radius, Spacing & Elevation

- **Spacing Scale:** Berbasis kelipatan **`4px`** (`gap-2`, `gap-3`, `gap-4`, `p-4`, `p-5`).
- **Radius:**
  - Kartu produk & modal: `rounded-2xl` (`16px`)
  - Tombol, input, tab kategori: `rounded-xl` (`12px`)
  - Badge, pill variasi, kontrol kuantitas: `rounded-full`
- **Elevation (Flat Modern):** Hindari *drop shadow* tebal. Gunakan kombinasi `border border-slate-200` + `shadow-sm` tipis. Modal/drawer menggunakan `shadow-xl` + backdrop `bg-slate-900/40 backdrop-blur-xs`.

---

## 3. Hirarki Desain (Visual & Information Hierarchy)

### 3.1 Hirarki dari Referensi (Cotafe + TD coffee)

1. **Level 1 — Aksi Utama (Mata Jatuh Pertama):**
   - Tombol **`Bayar • Rp XX.XXX`** (Cobalt Blue penuh, `min-h-[52px]`, selalu *sticky* di dasar panel keranjang).
   - Pada **TD coffee**, menyatukan label + nominal total di satu tombol mengurangi beban baca kasir.
2. **Level 2 — Konteks Aktif & Navigasi Cepat:**
   - **Tab Kategori berikon** (dari **Cotafe**) di bagian atas grid menu dengan border & background soft blue saat aktif.
   - **Search Menu** mudah dijangkau di topbar kanan.
3. **Level 3 — Scan Katalog & Kontrol Kuantitas:**
   - **Foto Produk rasio `4:3`** (dari **Cotafe**) menjadi jangkar visual tercepat saat mencari menu.
   - Baris bawah kartu langsung menampilkan: *Nama Produk* → *Harga* → *Pill Variasi* → *Tombol `- qty +`*.
4. **Level 4 — Detail Keranjang (Ringkas ala TD coffee):**
   - Thumbnail kecil + nama menu + harga di kanan + **sub-teks variasi/add-on** tepat di bawah nama menu.
5. **Level 5 — Metadata & Status Sistem:**
   - Jam live, tanggal, nama kasir, cabang aktif, dan **Badge Online/Offline** diletakkan tenang di topbar/footer sidebar agar tidak bersaing dengan tombol transaksi.

### 3.2 Standar Hirarki Fungsional (POS)

- **Aturan 1 Layar = 1 Fokus Utama:**
  - `/pos` → Input item & checkout.
  - `/kds` → Antrean produksi dapur & timer prioritas.
  - `/orders` → Pencarian riwayat & void.
  - `/shift` → Buka/tutup kas & selisih.
  - `/reports` → Ringkasan omzet, expense, dan profit.
- **Progressive Disclosure:** Informasi sekunder (catatan dapur, opsi modifikasi detail, riwayat perubahan stok) ditaruh di **Modal/Drawer**, bukan dijejalkan ke kartu utama.

---

## 4. Responsivitas Maksimal (Mobile, Tablet & Desktop)

| Breakpoint | Perangkat Target | Struktur Navigasi | Grid Produk (POS) | Panel Keranjang |
| :--- | :--- | :--- | :--- | :--- |
| **`< 768px` (Mobile)** | Smartphone kasir / owner | **Bottom Navigation Bar** (`5` item utama) + menu lainnya di drawer | **2 kolom** (`gap-3`), foto `4:3`, tombol `+` besar | **Floating Cart Bar** di bawah (*`3 item • Rp 85.000 — Lihat`*) → buka **Bottom Sheet / Full Drawer** |
| **`768px – 1023px` (Tablet Portrait)** | iPad/Android Portrait | **Sidebar ikon ramping (`72px`)** | **2–3 kolom** (`gap-3`) | **Floating Cart Bar** → **Slide-over Drawer** kanan (`360px`) |
| **`1024px – 1279px` (Tablet Landscape)** *(Primary Target)* | Kasir & Dapur Tablet | **Sidebar ramping/collapsible (`72px` ↔ `220px`)** | **3 kolom** (`gap-4`), area `~65%` | **Sticky Panel Kanan** (`340px–380px`, `~35%`) |
| **`≥ 1280px` (Desktop)** | Admin / Back-office | **Sidebar expanded (`220px`)** | **3–4 kolom** (`max-w` terkendali) | **Sticky Panel Kanan** (`380px–400px`) |

### Aturan Touch Target & Aksesibilitas
- Semua elemen interaktif operasional (kartu menu, `-`/`+` qty, tab kategori, `Bayar`, `✓ Selesai` KDS) **wajib minimal `44px × 44px`** (tombol utama `52px`).
- Gunakan `overscroll-contain` pada area scroll grid produk dan daftar keranjang agar tidak memicu *pull-to-refresh* tidak sengaja di tablet.
- Gunakan `h-[100dvh]` (bukan `100vh`) untuk layout POS agar aman terhadap address bar browser mobile/tablet.
- Semua angka harga dan waktu menggunakan `tabular-nums` agar tidak bergeser saat kuantitas berubah.

---

## 5. Spesifikasi Komponen Kunci

### 5.1 Sidebar Kiri (Hybrid Cotafe + TD coffee)
- **Menu:** *Kasir*, *Layar Dapur*, *Riwayat Pesanan*, *Shift Kasir*, *Bahan Baku*, *Pengeluaran*, *Laporan Keuangan*, *Voucher*, *Cabang*, *Pengaturan*.
- **Footer Sidebar (Pengganti kotak promo Cotafe):**
  - **Indikator Koneksi:** `Online` (hijau) / `Offline • X Antrean` (kuning).
  - **Info Kasir & Cabang Aktif** + akses cepat **Shift Kasir**.

### 5.2 Kartu Produk POS
- Foto `aspect-[4/3] object-cover rounded-xl` (placeholder ikon halus jika foto belum ada).
- Badge stok tipis/habis hanya muncul jika relevan (`Stok menipis` kuning / `Habis` merah + kartu *disabled*).
- Pill variasi cepat bila produk punya varian singkat; ketuk kartu untuk membuka **Modal Variasi & Add-on**.
- Kontrol **`- qty +`** sejajar di kanan bawah kartu.

### 5.3 Panel Keranjang (Order Summary)
- Header: nomor order aktif + input *Nama Pelanggan* + toggle *Dine-in / Takeaway*.
- Daftar item ringkas dengan thumbnail `44×44px`, harga kanan (`tabular-nums`), **sub-teks variasi/add-on**, serta tombol `- qty +`.
- Footer *sticky*: Ringkasan (*Subtotal*, *Diskon/Voucher*, *Total*), input *Voucher*, toggle metode bayar (**Cash** / **QRIS**), dan tombol **`Bayar • Rp XX.XXX`**.

### 5.4 Modal Variasi & Modal QRIS
- **Variasi & Add-on:** Opsi pengurang harga/bahan (mis. `No Cheese -Rp 2.000`) menggunakan aksen merah lembut (`bg-red-50 text-red-700`); add-on memakai tombol kuantitas `- / +`.
- **QRIS Dinamis:** Render QR lokal via `qrcode.react`. Wajib ada tombol **Konfirmasi Lunas** (primer) dan **Batalkan Pesanan** (sekunder bahaya → void & rollback stok).

### 5.5 Layar Dapur (KDS)
- Grid responsif (`1` kolom mobile, `2–3` kolom tablet, `4` kolom desktop).
- Kode warna status yang tegas:
  - `WAITING PAYMENT`: border putus-putus oranye (`border-dashed border-amber-400`), tombol aksi *disabled*.
  - `IN PROGRESS`: aksen biru (`border-blue-600`).
  - `PRIORITY (≥10 menit)`: aksen merah (`border-red-500`, timer merah).
- Tombol aksi wajib **ikon + teks** (contoh: **`✓ Selesai`**), bukan ikon polos.

### 5.6 Notifikasi & Konfirmasi
- **Dilarang** memakai `alert()` / `confirm()` bawaan browser.
- Gunakan **Toast** singkat untuk aksi non-destruktif (tambah item, simpan pengaturan).
- Gunakan **Modal Konfirmasi** untuk aksi berisiko (Void pesanan, batalkan QRIS, tutup shift dengan selisih kas).

---

## 6. Aturan Anti-Slop (Wajib Dipatuhi)

Aturan ini menjaga UI tetap terasa seperti produk komersial asli yang dirancang matang—bukan hasil *template generik*:

1. **Dilarang Gradient Norak & Glassmorphism Berlebihan:** Tidak ada background ungu-pink neon, tidak ada kartu transparan berlapis yang mengorbankan keterbacaan angka.
2. **Dilarang Emoji di UI Profesional:** Gunakan ikon vektor dari **`lucide-react`** dengan *stroke width* konsisten (`1.75`–`2`).
3. **Dilarang Kartu Bersarang Tanpa Tujuan (*Nested Card Hell*):** Jangan menumpuk `card` di dalam `card` di dalam `card`. Gunakan *spacing* (`gap-4`) dan garis pemisah tipis (`border-slate-200`) untuk struktur.
4. **Dilarang Teks & Data Dummy Asal:** Tidak ada *Lorem Ipsum*, nama menu acak, atau sisa brand lain. Seluruh teks menggunakan istilah operasional **GLÆZE Burger** dalam Bahasa Indonesia.
5. **Dilarang Animasi Lambat / Berlebihan:** Transisi UI maksimal `150ms–200ms` (`transition-colors`, `transition-transform`). Hindari animasi *bounce* atau *pulse* terus-menerus kecuali timer KDS *priority* atau indikator *loading* aktif.
6. **Dilarang Tombol Ikon Tanpa Label di Aksi Kritis:** Tombol seperti `Void`, `Selesai`, `Konfirmasi Lunas`, dan `Tutup Shift` wajib memiliki teks jelas + ikon.
7. **Dilarang Zero-Contrast Text:** Pastikan rasio kontras teks utama (`#0F172A`) dan teks sekunder (`#64748B`) tetap terbaca jelas di atas `#FFFFFF` / `#F8FAFC`, termasuk di bawah lampu terang area kasir/dapur.
8. **Dilarang Menumpuk Semua Fitur di Layar Kasir:** Pertahankan **Ruang Bernapas (*Whitespace*)** minimal ~15–20% di sekitar panel utama agar kasir tidak salah pencet.