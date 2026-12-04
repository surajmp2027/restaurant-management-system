import { Lock, ShieldCheck, FileText, ArrowLeft, Cookie } from 'lucide-react';
import { openConsentPreferences } from '../lib/consent';

export type LegalDocKind = 'privacy' | 'terms' | 'security';

export default function LegalPages({ kind }: { kind: LegalDocKind }) {
  return (
    <div className="min-h-screen bg-paper text-ink">
      <header className="border-b border-ink/10 bg-white px-5 py-4">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-3">
          <a href="/" className="inline-flex items-center gap-2 text-xs font-bold text-moss no-underline hover:underline">
            <ArrowLeft size={14} /> Back to Suraj Labs
          </a>
          <nav className="flex flex-wrap items-center gap-4 text-xs font-semibold">
            <a href="/privacy" className={kind === 'privacy' ? 'font-extrabold text-moss underline' : 'text-ink/70 hover:text-ink'}>Privacy Policy</a>
            <a href="/terms" className={kind === 'terms' ? 'font-extrabold text-moss underline' : 'text-ink/70 hover:text-ink'}>Terms &amp; Conditions</a>
            <a href="/security" className={kind === 'security' ? 'font-extrabold text-moss underline' : 'text-ink/70 hover:text-ink'}>Data Security &amp; SSL</a>
            <button
              type="button"
              onClick={openConsentPreferences}
              className="inline-flex items-center gap-1 rounded-lg border border-ink/15 bg-paper px-2.5 py-1 text-[11px] font-bold hover:bg-leaf"
            >
              <Cookie size={12} className="text-moss" /> Manage / Revoke Consent
            </button>
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-5 py-10">
        {kind === 'privacy' && (
          <article className="space-y-6 rounded-2xl border border-ink/10 bg-white p-6 shadow-panel sm:p-8">
            <div className="flex items-center gap-2 text-moss">
              <ShieldCheck size={20} />
              <span className="text-[11px] font-bold uppercase tracking-wider">Privacy Policy</span>
            </div>
            <h1 className="m-0 font-display text-3xl font-extrabold">How Suraj Labs collects, uses, retains &amp; protects data</h1>
            <p className="text-sm leading-6 text-ink/75">
              Effective Date: December 2026. We follow data minimization principles so restaurants, staff, and dining guests always know what data is collected, why it is processed, how long it stays, and how consent can be withdrawn in one click.
            </p>

            <section className="space-y-2">
              <h2 className="text-lg font-bold">1. What data we collect &amp; why</h2>
              <ul className="list-disc space-y-1.5 pl-5 text-xs leading-6 text-ink/80">
                <li><b>Table QR Ordering:</b> Selected dishes, modifiers, kitchen notes, and an anonymous table PIN session token — used solely to prepare your meal and track live kitchen status.</li>
                <li><b>Reservations &amp; Waitlist:</b> Guest name, phone number, party size, and seating preference — used to reserve your table and send table-ready notifications.</li>
                <li><b>Restaurant Staff &amp; Admin Accounts:</b> Name, work email, hashed password (bcrypt), and role permissions — used for authenticated workspace access and audit accountability.</li>
                <li><b>Optional Analytics &amp; Preferences:</b> Theme mode, language selection, and UTM referral source — only stored if you grant optional consent.</li>
              </ul>
            </section>

            <section className="space-y-2">
              <h2 className="text-lg font-bold">2. How long your data stays (Retention Policy)</h2>
              <div className="overflow-hidden rounded-xl border border-ink/10">
                <table className="w-full text-left text-xs">
                  <thead className="bg-paper font-bold">
                    <tr>
                      <th className="px-3 py-2">Data Category</th>
                      <th className="px-3 py-2">Retention Period</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-ink/10">
                    <tr><td className="px-3 py-2">Guest Table PIN &amp; Cart Session</td><td className="px-3 py-2">24 hours (or cleared immediately when bill is settled)</td></tr>
                    <tr><td className="px-3 py-2">Waitlist &amp; Repeat-Guest CRM Notes</td><td className="px-3 py-2">365 days (or deleted immediately on guest request)</td></tr>
                    <tr><td className="px-3 py-2">Security &amp; Inventory Audit Logs</td><td className="px-3 py-2">180 days</td></tr>
                    <tr><td className="px-3 py-2">Tax Invoices &amp; Order Billing Records</td><td className="px-3 py-2">Up to 7 years (for statutory GST &amp; accounting compliance)</td></tr>
                  </tbody>
                </table>
              </div>
            </section>

            <section className="space-y-2">
              <h2 className="text-lg font-bold">3. Are we sharing data anywhere?</h2>
              <p className="text-xs leading-6 text-ink/80">
                <b>We never sell or rent guest or restaurant data to advertisers or third-party data brokers.</b> Data is only transmitted to strictly necessary subprocessors when triggered by an action you initiate:
              </p>
              <ul className="list-disc space-y-1 pl-5 text-xs leading-6 text-ink/80">
                <li><b>Payment Gateways (e.g., Razorpay):</b> Only when a guest chooses online UPI/Card checkout. Card details are never stored on our servers.</li>
                <li><b>Messaging (WhatsApp / Twilio SMS):</b> Only when a restaurant sends an explicit table-ready notification or purchase order.</li>
              </ul>
            </section>

            <section className="space-y-2 rounded-xl border border-moss/25 bg-leaf/40 p-4">
              <h2 className="m-0 text-sm font-bold text-moss">4. Your Consent &amp; One-Click Withdrawal</h2>
              <p className="m-0 mt-1 text-xs leading-5 text-ink/80">
                Granting or revoking optional cookie/tracking consent takes the exact same single click. Click below at any time to review or withdraw optional consent:
              </p>
              <button
                type="button"
                onClick={openConsentPreferences}
                className="mt-2 rounded-lg bg-ink px-3.5 py-2 text-xs font-bold text-white hover:bg-moss"
              >
                Open Cookie &amp; Consent Settings
              </button>
            </section>
          </article>
        )}

        {kind === 'terms' && (
          <article className="space-y-6 rounded-2xl border border-ink/10 bg-white p-6 shadow-panel sm:p-8">
            <div className="flex items-center gap-2 text-moss">
              <FileText size={20} />
              <span className="text-[11px] font-bold uppercase tracking-wider">Terms &amp; Conditions</span>
            </div>
            <h1 className="m-0 font-display text-3xl font-extrabold">Terms of Service</h1>
            <p className="text-sm leading-6 text-ink/75">
              By accessing or using the Suraj Labs platform (including restaurant workspaces, QR table ordering, and public booking websites), you agree to the following terms:
            </p>
            <ul className="list-disc space-y-2 pl-5 text-xs leading-6 text-ink/80">
              <li><b>Authorized Use:</b> Restaurant workspaces are multi-tenant and isolated per venue. Staff credentials and 4-digit Table PINs must not be shared outside authorized personnel and seated guests.</li>
              <li><b>Orders &amp; Pricing:</b> Menu prices, taxes (CGST/SGST), and availability are controlled by each restaurant. Once an order enters kitchen preparation past the 5-minute grace window, cancellations require manager approval.</li>
              <li><b>Service Availability &amp; Rush Pause:</b> Restaurants may temporarily pause online QR ordering during peak kitchen volume without affecting dine-in service.</li>
              <li><b>Prohibited Conduct:</b> Automated scraping, PIN brute-forcing, XSS/injection attempts, or unauthorized access across workspaces are strictly blocked and logged.</li>
              <li><b>Subscription &amp; Billing:</b> Platform SaaS plans are billed monthly or annually per outlet with transparent invoice history.</li>
            </ul>
          </article>
        )}

        {kind === 'security' && (
          <article className="space-y-6 rounded-2xl border border-ink/10 bg-white p-6 shadow-panel sm:p-8">
            <div className="flex items-center gap-2 text-moss">
              <Lock size={20} />
              <span className="text-[11px] font-bold uppercase tracking-wider">Data Security &amp; SSL/TLS</span>
            </div>
            <h1 className="m-0 font-display text-3xl font-extrabold">How we protect your restaurant &amp; guest data</h1>
            <div className="grid gap-4 sm:grid-cols-2">
              {[
                ['SSL / TLS Encryption & HSTS', 'All production traffic is encrypted over HTTPS (TLS 1.2/1.3) with Strict-Transport-Security (HSTS) headers and automatic HTTP-to-HTTPS redirect.'],
                ['Server-Side API Keys & Tenant Isolation', 'Database credentials, JWT signing secrets, and payment/AI keys never leave the server. Every query is scoped strictly by authenticated restaurantId.'],
                ['Session & Cookie Hardening', 'Auth tokens are stored in HttpOnly, SameSite cookies with double-submit CSRF protection and automatic token-version invalidation on password reset.'],
                ['Input Sanitization & Abuse Guards', 'Zod schema validation, NoSQL/prototype-pollution sanitization, strict CSP/clickjacking headers (X-Frame-Options: DENY), and brute-force rate limiters protect every route.'],
              ].map(([title, desc]) => (
                <div key={title} className="rounded-xl border border-ink/10 bg-paper p-4">
                  <b className="block text-sm text-moss">{title}</b>
                  <p className="mb-0 mt-1.5 text-xs leading-5 text-ink/75">{desc}</p>
                </div>
              ))}
            </div>
          </article>
        )}
      </main>
    </div>
  );
}
