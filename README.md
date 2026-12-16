<<<<<<< HEAD
# DineCore Restaurant Software

Multi-tenant restaurant operations software built with React, TypeScript, Tailwind CSS, Node.js, Express, MongoDB, Mongoose and Socket.IO.

The workspace UI includes operational dashboard views for floor service, kitchen tickets, orders, menu management and billing. Hotel admins can create a private workspace or sign in; staff access is role-checked by the server. Customers do not sign in: table-specific QR links open `/table/:code`.

## Local setup

Requirements: Node.js 20+ and MongoDB 7+ (local or hosted).

1. Copy `.env.example` to `server/.env` and set a private `JWT_SECRET` (32+ characters), `MONGODB_URI`, and private `PLATFORM_ADMIN_EMAIL` / `PLATFORM_ADMIN_PASSWORD` (password 10+ characters).
2. From the project root, run `npm install`.
3. Bootstrap the platform superadmin with `npm run seed --workspace server`.
4. Run `npm run dev` and open http://localhost:5173.
5. Platform console: http://localhost:5173/platform; use `PLATFORM_ADMIN_EMAIL` and `PLATFORM_ADMIN_PASSWORD`.

The seed command creates only a platform superadmin. Sign in at `/platform` to provision the first hotel workspace and its hotel superadmin, then add that hotel’s menu and tables from its workspace. There are no seeded hotel, menu, order, table, or invoice records. Customer QR codes are generated from each real table’s opaque code. Cash settlement is available. Card, wallet and Razorpay checkout remain unavailable until a provider is configured and server-side payment verification is implemented. Do not collect or store card numbers.

For browser push, set VAPID keys in `server/.env`, set `VITE_VAPID_PUBLIC_KEY` in `client/.env`, then restart the dev servers. Generate keys with `npx web-push generate-vapid-keys`.

## Tenant and security

Restaurant-owned data is scoped by `restaurantId`. Platform and hotel tokens use separate scopes; protected hotel API requests derive tenant identity from a verified JWT, verify active staff membership, and check a revocation version. Platform accounts are not hotel staff. Public QR routes use random opaque table codes, never sequential MongoDB IDs; customer Socket.IO clients join only the scanned table room. Helmet, CORS allowlisting, JWT authentication and rate limits are enabled. Production deployment still needs email verification and reset delivery, audit logging, a defined CSRF policy, HTTPS, managed secrets, and a configured payment provider.
=======
# restaurant-management-system
A web-based restaurant management system that allows customers to browse digital menus, scan QR codes to place orders, and enables restaurant staff to manage orders, tables, billing, and kitchen operations efficiently through a centralized platform.
>>>>>>> b8ac911cf114a3d75501f54dbffc1ff3097cd2e4
