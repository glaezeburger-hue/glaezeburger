# GLÆZE Burger POS — REST API `/api/v1` Specification

> **Target Consumer:** SPA modern terpisah (React / Vue) dengan dukungan *offline-first* (IndexedDB).  
> **Base URL:** `/api/v1`  
> **Timezone:** Seluruh timestamp diserialisasi dalam format **ISO-8601 `Asia/Jakarta` (`+07:00`)**.

---

## 1. Autentikasi, Branch Context & CORS

- **Bearer Token (Sanctum):** Kirim header `Authorization: Bearer <token>` pada setiap endpoint terproteksi.
- **Akun Nonaktif:** Jika `status = false` atau user di-soft-delete, middleware `api.active` langsung mencabut seluruh token Sanctum dan mengembalikan **`401 Unauthorized`**.
- **Branch Context (`X-Branch-Id`):**
  - `super_owner`: boleh mengirim header `X-Branch-Id: <id>` (atau `all` untuk mode agregat laporan).
  - `owner` / `cashier` / `kitchen`: selalu terkunci ke cabang akunnya sendiri.
- **CORS:** Diatur via env var `CORS_ALLOWED_ORIGINS` (comma-separated). Wildcard `*` diblokir otomatis bila `CORS_SUPPORTS_CREDENTIALS=true`.

## 2. Envelope Response & Error Standar

Seluruh response `/api/v1/*` (termasuk error `401`/`403`/`404`/`409`/`419`/`422`/`429`/`500`) mengikuti struktur seragam:

```json
{
  "success": true,
  "message": "OK",
  "data": {},
  "meta": null,
  "errors": null
}
```

### Pagination Standar
Query params: `?page=1&per_page=15` (maks `per_page=100`).
```json
"meta": {
  "current_page": 1,
  "last_page": 5,
  "per_page": 15,
  "total": 61,
  "from": 1,
  "to": 15
}
```

## 3. Rate Limiting

| Endpoint | Limit |
|---|---|
| Global `/api/v1/*` | `120 req / menit` per user/IP |
| `POST /api/v1/auth/login` | `10 req / menit` per email+IP |
| `POST /api/v1/pos/vouchers/validate` | `30 req / menit` per user/IP |
| `POST /api/v1/pos/checkout` | `60 req / menit` per user/IP |

## 4. Kontrak *Offline-First* & Conflict Handling

### Katalog & Stok (`ETag` / `304 Not Modified`)
- `GET /api/v1/pos/bootstrap` & `GET /api/v1/pos/stock` mengembalikan:
  - Header **`ETag`** (SHA-256 payload)
  - Field **`sync_timestamp`** (ISO-8601 `+07:00`)
- Kirim header `If-None-Match: <etag>`. Bila tidak ada perubahan, server mengembalikan **`304 Not Modified`** tanpa body.

### Checkout Idempotent (`POST /api/v1/pos/checkout`)
- **`idempotency_key`** (UUID v4 dari client, atau header `Idempotency-Key`)
- **`client_created_at`** (ISO-8601): waktu transaksi riil di tablet kasir saat offline. Server **tetap mencatat** `synced_at` / `created_at` menggunakan waktu server (`+07:00`) demi integritas periode akuntansi.
- **Perilaku konflik:**
  - Key baru → **`201 Created`**, `meta.replayed = false`.
  - Key sama + payload identik → **`200 OK`**, `meta.replayed = true` (tidak memotong stok dua kali).
  - Key sama + payload berbeda → **`409 Conflict`**.
  - Stok kurang saat sync offline → **`422 Unprocessable Entity`** dengan `errors.stock_shortage` agar UI offline menandai antrean untuk ditinjau kasir.

```json
{
  "idempotency_key": "550e8400-e29b-41d4-a716-446655440000",
  "client_created_at": "2026-12-24T13:45:00+07:00",
  "payment_method": "Cash",
  "cash_received": 50000,
  "customer_name": "Budi",
  "order_channel": "pos",
  "apply_tax": true,
  "cart": [
    {
      "id": 1,
      "quantity": 1,
      "notes": null,
      "variations": { "1": { "selected": [1] }, "4": { "selected": [6] } },
      "addons": [{ "id": 1, "quantity": 1 }]
    }
  ]
}
```

## 5. Daftar Endpoint `/api/v1`

| Grup | Method | Endpoint | Role |
|---|---|---|---|
| **Auth** | `POST` | `/auth/login` | Publik (`throttle:api-login`) |
| | `POST` | `/auth/logout` | Auth |
| | `GET` | `/me` | Auth |
| | `POST` | `/branches/switch` | `super_owner` |
| | `GET` / `PUT` | `/settings` | Auth (`PUT`: `owner`+) |
| **POS** | `GET` | `/pos/bootstrap` | `owner`, `cashier`, `kitchen` (`ETag`) |
| | `GET` | `/pos/stock` | `owner`, `cashier`, `kitchen` (`ETag`) |
| | `POST` | `/pos/checkout` | `owner`, `cashier`, `kitchen` (`throttle:api-checkout`) |
| | `POST` | `/pos/vouchers/validate` | `owner`, `cashier`, `kitchen` (`throttle:api-voucher`) |
| | `POST` | `/pos/qris/generate` | `owner`, `cashier`, `kitchen` |
| **Webhook** | `POST` | `/webhooks/payments/{provider}` | Publik (stub `501` siap ekspansi) |
| **Transactions** | `GET` | `/transactions` | `owner`, `cashier`, `kitchen` (paginated, `whereBetween`) |
| | `GET` | `/transactions/{id}` | `owner`, `cashier`, `kitchen` |
| | `GET` | `/transactions/{id}/receipt-data` | `owner`, `cashier`, `kitchen` |
| | `PATCH` | `/transactions/{id}/confirm-payment` | `owner`, `cashier`, `kitchen` |
| | `POST` | `/transactions/{id}/void` | `owner`+ |
| | `POST` | `/transactions/import` | `owner`+ |
| **KDS** | `GET` | `/kds/orders` | `owner`, `cashier`, `kitchen` |
| | `POST` | `/kds/orders/{id}/complete` | `owner`, `cashier`, `kitchen` |
| **Shifts** | `GET` | `/shifts/active` | `owner`, `cashier`, `kitchen` |
| | `POST` | `/shifts/open` | `owner`, `cashier`, `kitchen` |
| | `GET` | `/shifts/summary` | `owner`, `cashier`, `kitchen` |
| | `POST` | `/shifts/movements` | `owner`, `cashier`, `kitchen` |
| | `POST` | `/shifts/close` | `owner`, `cashier`, `kitchen` |
| | `GET` | `/shifts/history` | `owner`, `cashier`, `kitchen` |
| | `GET` | `/shifts/{id}` | `owner`, `cashier`, `kitchen` |
| **Catalog** | `GET` | `/products`, `/categories`, `/variations`, `/addons`, `/raw-materials` | `owner`, `cashier`, `kitchen` |
| **Vouchers** | `GET` | `/vouchers` | Auth (staff: hanya aktif) |
| | `POST`/`PUT`/`DELETE` | `/vouchers` / `/vouchers/{id}` | `owner`+ |
| **Ledger/Audit** | `GET` | `/stock-movements`, `/audit-logs` | `owner`+ (paginated, `whereBetween`) |
| **Finance** | `GET` | `/dashboard/summary`, `/finance/overview`, `/finance/profit-loss`, `/reports/export` | `owner`+ |
| **Expenses** | `GET`/`POST`/`PUT`/`DELETE` | `/expenses` / `/expenses/{id}` | `owner`+ |
| **Wastages** | `GET`/`POST`/`DELETE` | `/wastages` / `/wastages/{id}` | `owner`+ |
