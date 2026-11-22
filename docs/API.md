# API and application structure

The API is served by Express at `/api`. Hotel API routes require a hotel-scoped JWT unless marked `public QR`. Platform routes use a separate platform-scoped JWT. Every hotel record is queried with the tenant ID from the verified token or resolved opaque QR table code.

## Platform superadmin

| Method | Path | Purpose |
| --- | --- | --- |
| `POST` | `/api/platform/auth/login` | Sign in as global platform superadmin |
| `GET` | `/api/platform/session` | Current platform admin |
| `GET` | `/api/platform/overview` | Hotel counts, subscription totals and outstanding invoices |
| `GET` | `/api/platform/hotels` | Hotel directory and latest subscription state |
| `POST` | `/api/platform/hotels` | Provision hotel, first hotel superadmin and initial invoice |
| `GET` | `/api/platform/hotels/:hotelId` | Hotel details, team and invoice ledger |
| `PATCH` | `/api/platform/hotels/:hotelId/status` | Activate, set trial or suspend hotel workspace |
| `POST` | `/api/platform/hotels/:hotelId/invoices` | Create subscription invoice |
| `POST` | `/api/platform/hotels/:hotelId/invoices/:invoiceId/record-payment` | Record manually confirmed subscription payment |
| `GET` | `/api/platform/export/hotels.xlsx` | Download hotel directory and subscription ledger workbook |

## Hotel workspace

| Method | Path | Who | Purpose |
| --- | --- | --- | --- |
| `POST` | `/api/auth/login` | Hotel admin or staff | Sign in with workspace slug, email, password and selected role |
| `GET` | `/api/session` | Staff | Current user and hotel settings |
| `GET/POST/PATCH` | `/api/auth/staff` | Hotel superadmin/admin/manager | List and provision staff within this hotel |
| `PATCH` | `/api/auth/staff/:id` | Hotel superadmin/admin/manager | Update a staff account or disable it |
| `POST` | `/api/auth/staff/:id/reset-password` | Hotel superadmin/admin/manager | Reset password and revoke old sessions |
| `GET/PATCH` | `/api/auth/profile` | Staff | Read or update own profile |
| `POST/DELETE` | `/api/auth/push-subscriptions` | Staff | Enable or remove staff web-push subscription |
| `GET/POST/PATCH` | `/api/menu` | Staff / hotel admin | Read, create or update tenant menu items |
| `POST` | `/api/menu/:id/image` | Hotel admin/manager | Upload JPEG, PNG or WebP menu image (5 MB max, content-checked) |
| `GET/POST` | `/api/tables` | Staff / hotel admin | List or add floor tables and private QR codes |
| `GET` | `/api/orders` | Staff | Current hotel order queue |
| `PATCH` | `/api/orders/:id/status` | Staff or kitchen | Advance kitchen/service order status |
| `GET` | `/api/orders/calls` | Staff | List open guest requests for a waiter |
| `PATCH` | `/api/orders/calls/:id` | Staff | Acknowledge or resolve a table request |
| `GET` | `/api/billing/open` | Staff | Open checks with table labels |
| `POST` | `/api/billing/:orderId/cash` | Staff | Record cash after collection |
| `GET` | `/api/payments/cash-requests` | Staff | Pending guest cash collection requests |
| `POST` | `/api/payments/cash-requests/:id/confirm` | Staff | Confirm cash received and settle order |
| `POST` | `/api/billing/:orderId/checkout` | Staff | Returns `503` until an online payment provider is configured and verified |
| `GET` | `/api/reports/daily?date=YYYY-MM-DD` | Staff | Daily sales summary |
| `GET` | `/api/reports/range?from=YYYY-MM-DD&to=YYYY-MM-DD` | Staff | Up to 366 days of sales, tips, settlements and popular items |

## Public QR customer

No customer login is used. A random table code from the printed QR is required; invalid codes do not load a menu.

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/public/tables/:code` | Resolve table and return that hotel’s available menu/details |
| `POST` | `/api/public/tables/:code/orders` | Place order; server verifies item availability and prices |
| `GET` | `/api/public/tables/:code/orders` | Read unpaid orders for that table |
| `POST` | `/api/public/tables/:code/call-staff` | Request waiter assistance |
| `POST` | `/api/public/tables/:code/cash-request` | Ask staff to collect the open bill |
| `POST` | `/api/public/tables/:code/push-subscriptions` | Opt into ready-order alerts for the scanned table |
| `POST` | `/api/public/tables/:code/reviews` | Submit a 1–5 star table review |
| `POST` | `/api/public/tables/:code/games/invites` | Invite a different table to quick trivia |
| `POST` | `/api/public/tables/:code/games/:sessionId/respond` | Accept or decline a trivia invitation |
| `GET` | `/api/public/tables/:code/games/:sessionId` | Read the game state for a participating table |
| `POST` | `/api/public/tables/:code/games/:sessionId/answer` | Submit one answer for the table’s current question |

## Live events and exports

Staff Socket.IO connections join only `restaurant:<id>`. A QR connection joins only `table:<id>`. Events include `order:created`, `order:updated`, `table:help`, `table:call-updated`, `cash:request`, `billing:settled`, and `game:updated`. Web Push is VAPID-configured. Hotel sales are downloadable as Excel and PDF from the client; platform exports contain hotels and the subscription ledger.

## Source layout

```text
client/src/
  platform/       global platform superadmin UI
  hotel/          hotel team, menu, billing, reports, QR management
  guest/          QR-only customer ordering and table games
  App.tsx         hotel workspace shell and operations views
  RootApp.tsx     route surface selection
  api.ts          API and file-download helpers
  push.ts         VAPID browser subscription helper
server/src/
  routes/
    platform.js   platform identity, hotels and subscriptions
    hotel-admin.js hotel staff, reports, calls, uploads and push
    guest-games.js table-scoped trivia
  index.js        Express app, tenant models and order/table APIs
  seed.js         local platform admin + demo hotel bootstrap
```
