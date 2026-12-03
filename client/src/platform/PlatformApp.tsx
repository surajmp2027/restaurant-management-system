import { useEffect, useState } from "react";
import {
  ArrowDownToLine,
  ArrowRight,
  Building2,
  Check,
  ChevronRight,
  CircleDollarSign,
  ExternalLink,
  Globe,
  LogOut,
  Moon,
  Plus,
  Search,
  ShieldCheck,
  Sun,
  UserRound,
  X,
} from "lucide-react";
import { apiDownload, apiFetch, apiRequest } from "../api";
import { useLanguage } from "../i18n";
import ProfileSettings from "../account/ProfileSettings";
import PasswordInput from "../components/PasswordInput";
import { useTheme } from "../theme";
import { WebsitePatternPicker, type WebsitePattern } from "../websitePatterns";

type Hotel = {
  _id: string;
  name: string;
  slug: string;
  status: "active" | "trial" | "suspended";
  city?: string;
  country?: string;
  contactName?: string;
  contactEmail?: string;
  plan?: string;
  monthlyAmount?: number;
  staffCount: number;
  adminCount: number;
  paidTotal: number;
  latestInvoice?: Invoice | null;
  website?: { enabled: boolean; pattern: WebsitePattern; googleLink: string };
};
type Invoice = {
  _id: string;
  invoiceNumber: string;
  amount: number;
  status: "due" | "paid" | "void";
  dueAt?: string;
  paidAt?: string;
  method?: string;
  reference?: string;
};
type Overview = {
  hotels: { total: number; active: number; suspended: number };
  paid: { total: number; count: number };
  due: { total: number; count: number };
  monthlyRecurring: number;
};
const tokenKey = "websone-platform-token";
const formatMoney = (value: number) =>
  `₹${Number(value || 0).toLocaleString("en-IN")}`;

export default function PlatformApp() {
  const { setLanguage } = useLanguage();
  const { theme, toggleTheme } = useTheme();
  const [authenticated, setAuthenticated] = useState(false);
  const [sessionChecked, setSessionChecked] = useState(false);
  const token = "";
  const [adminName, setAdminName] = useState("Platform admin");
  const [overview, setOverview] = useState<Overview | null>(null);
  const [hotels, setHotels] = useState<Hotel[]>([]);
  const [selected, setSelected] = useState<Hotel | null>(null);
  const [detail, setDetail] = useState<{
    hotel: Hotel;
    team: {
      id: string;
      name: string;
      email: string;
      role: string;
      active: boolean;
    }[];
    invoices: Invoice[];
  } | null>(null);
  const [query, setQuery] = useState("");
  const [leads, setLeads] = useState<
    Array<{
      id: string;
      restaurantName: string;
      contactName: string;
      email: string;
      phone: string;
      city: string;
      plan: string;
      utm?: Record<string, string>;
      status: string;
      createdAt: string;
    }>
  >([]);
  const [selectedLead, setSelectedLead] = useState<(typeof leads)[number] | null>(null);
  const [showOnboard, setShowOnboard] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const notify = (text: string) => {
    setMessage(text);
    window.setTimeout(() => setMessage(""), 3000);
  };
  const load = async (activeToken = token) => {
    const [stats, directory, leadsRes] = await Promise.all([
      apiFetch<Overview>("/platform/overview", { token: activeToken }),
      apiFetch<{ hotels: Hotel[] }>("/platform/hotels", { token: activeToken }),
      apiFetch<{ leads: typeof leads }>("/platform/leads", { token: activeToken }).catch(() => ({ leads: [] })),
    ]);
    setOverview(stats);
    setHotels(directory.hotels);
    setLeads(leadsRes.leads || []);
  };

  useEffect(() => {
    localStorage.removeItem(tokenKey);
    apiFetch<{ admin: { name: string; preferredLanguage?: "en" | "hi" | "kn" } }>("/platform/session")
      .then((session) => {
        setAuthenticated(true);
        setAdminName(session.admin.name);
        setLanguage(session.admin.preferredLanguage || "en");
        return load("");
      })
      .catch((requestError) => {
        setAuthenticated(false);
        if (requestError instanceof Error && !requestError.message.includes("sign-in")) {
          setError(requestError.message);
        }
      })
      .finally(() => setSessionChecked(true));
  }, []);

  const openHotel = async (hotel: Hotel) => {
    setSelected(hotel);
    try {
      setDetail(await apiFetch(`/platform/hotels/${hotel._id}`, { token }));
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Could not load hotel details.",
      );
    }
  };
  const changeStatus = async (hotel: Hotel, status: Hotel["status"]) => {
    try {
      await apiFetch(`/platform/hotels/${hotel._id}/status`, {
        method: "PATCH",
        token,
        body: { status },
      });
      await load();
      notify(`${hotel.name} status changed to ${status}`);
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Status change failed.",
      );
    }
  };
  const recordPayment = async (invoice: Invoice) => {
    if (!selected) return;
    const reference = window.prompt(
      `Payment reference for ${invoice.invoiceNumber}`,
      "",
    );
    if (reference === null) return;
    try {
      await apiFetch(
        `/platform/hotels/${selected._id}/invoices/${invoice._id}/record-payment`,
        { method: "POST", token, body: { method: "bank-transfer", reference } },
      );
      await load();
      await openHotel(selected);
      notify("Subscription payment recorded");
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Payment could not be recorded.",
      );
    }
  };

  if (!sessionChecked) {
    return (
      <div className="grid min-h-screen place-items-center bg-[#f3f6f2] text-xs font-semibold text-[#18332f]/60">
        Verifying platform session…
      </div>
    );
  }
  if (!authenticated)
    return (
      <PlatformLogin
        onLogin={(_nextToken, name, language) => {
          setAdminName(name);
          setLanguage(language);
          setAuthenticated(true);
          void load("");
        }}
      />
    );
  const filteredHotels = hotels.filter((hotel) =>
    `${hotel.name} ${hotel.slug} ${hotel.city || ""} ${hotel.contactEmail || ""}`
      .toLowerCase()
      .includes(query.toLowerCase()),
  );

  return (
    <div className="min-h-screen bg-[#f3f6f2] text-[#18332f] lg:flex">
      <aside className="hidden w-[250px] shrink-0 flex-col bg-[#18332f] px-5 py-6 text-white lg:flex">
        <a
          className="flex items-center gap-3 text-white no-underline"
          href="/platform"
        >
          <span className="grid h-9 w-9 place-items-center rounded-xl bg-[#d8ed75] font-display text-lg font-extrabold text-[#18332f]">
            s
          </span>
          <span className="font-display text-lg font-extrabold">
            suraj <i className="font-medium text-white/55">platform</i>
          </span>
        </a>
        <div className="mt-12 rounded-xl border border-white/10 bg-white/5 p-3">
          <div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-[.15em] text-[#d8ed75]">
            <ShieldCheck size={14} />
            Platform control
          </div>
          <p className="mb-0 mt-2 text-xs leading-5 text-white/55">
            Global hotel accounts, workspace access and subscription ledger.
          </p>
        </div>
        <div className="mt-8 text-[9px] font-bold uppercase tracking-[.18em] text-white/35">
          Control room
        </div>
        <div className="mt-2 flex items-center gap-3 rounded-lg bg-white/10 px-3 py-3 text-xs font-semibold">
          <Building2 size={16} /> Hotel directory
        </div>
        <button
          onClick={() => setShowOnboard(true)}
          className="mt-2 flex items-center gap-3 rounded-lg px-3 py-3 text-left text-xs font-semibold text-white/65 hover:bg-white/10 hover:text-white"
        >
          <Plus size={16} /> Provision a hotel
        </button>
        <div className="mt-auto flex items-center gap-3 border-t border-white/10 pt-5">
          <span className="grid h-9 w-9 place-items-center rounded-full bg-white/10 text-xs font-bold">
            SA
          </span>
          <span className="min-w-0 flex-1">
            <b className="block truncate text-xs">{adminName}</b>
            <small className="text-[10px] text-white/45">
              Global superadmin
            </small>
          </span>
          <button aria-label="Profile settings" onClick={() => setProfileOpen(true)} className="grid h-8 w-8 place-items-center rounded-lg hover:bg-white/10"><UserRound size={15} /></button>
          <button
            aria-label="Sign out"
            onClick={() => {
              void apiFetch("/platform/auth/logout", { method: "POST" }).catch(() => undefined);
              localStorage.removeItem(tokenKey);
              setAuthenticated(false);
            }}
          >
            <LogOut size={15} />
          </button>
        </div>
      </aside>
      <main className="min-w-0 flex-1">
        <header className="flex h-[68px] items-center justify-between border-b border-[#18332f]/10 bg-white px-5 sm:px-8">
          <div>
            <span className="text-xs text-[#18332f]/45">Suraj Labs</span>
            <ChevronRight size={13} className="mx-2 inline text-[#18332f]/30" />
            <b className="text-xs">Platform overview</b>
          </div>
          <div className="flex items-center gap-3">
            <span className="hidden rounded-full bg-[#dcefe5] px-3 py-1.5 text-[10px] font-bold text-[#285d50] sm:inline">
              SUPERADMIN
            </span>
            <button
              aria-label="Toggle dark mode"
              onClick={toggleTheme}
              className="grid h-9 w-9 place-items-center rounded-lg border border-[#18332f]/10"
            >
              {theme === "dark" ? <Sun size={16} /> : <Moon size={16} />}
            </button>
            <button aria-label="Profile settings" onClick={() => setProfileOpen(true)} className="grid h-9 w-9 place-items-center rounded-lg border border-[#18332f]/10"><UserRound size={16} /></button>
            <button
              onClick={() => setShowOnboard(true)}
              className="flex items-center gap-2 rounded-lg bg-[#18332f] px-3 py-2.5 text-xs font-bold text-white"
            >
              <Plus size={15} />
              Onboard hotel
            </button>
          </div>
        </header>
        <div className="mx-auto max-w-[1440px] px-5 py-7 sm:px-8 lg:px-10">
          <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="mb-2 text-[10px] font-bold tracking-[.17em] text-[#285d50]">
                PLATFORM CONTROL ROOM
              </p>
              <h1 className="m-0 font-display text-3xl font-extrabold tracking-tight">
                Hotel portfolio
              </h1>
              <p className="mb-0 mt-1 text-sm text-[#18332f]/55">
                Provision hotel workspaces and keep the subscription ledger in
                view.
              </p>
            </div>
            <button
              onClick={() =>
                apiDownload(
                  "/platform/export/hotels.xlsx",
                  token,
                  "suraj-hotel-revenue.xlsx",
                ).catch((downloadError) => setError(downloadError.message))
              }
              className="flex items-center gap-2 rounded-lg border border-[#18332f]/15 bg-white px-3 py-2.5 text-xs font-bold"
            >
              <ArrowDownToLine size={15} />
              Download Excel
            </button>
          </div>
          {error && (
            <div
              role="alert"
              className="mb-4 flex justify-between rounded-lg bg-orange-50 p-3 text-xs text-[#b34f36]"
            >
              {error}
              <button onClick={() => setError("")} aria-label="Dismiss">
                <X size={15} />
              </button>
            </div>
          )}
          <section className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4">
            {(
              [
                {
                  label: "Hotels in system",
                  amount: String(overview?.hotels.total ?? "—"),
                  hint: `${overview?.hotels.active ?? 0} active / trial`,
                  icon: Building2,
                },
                {
                  label: "Monthly recurring",
                  amount: formatMoney(overview?.monthlyRecurring || 0),
                  hint: "From active hotel plans",
                  icon: CircleDollarSign,
                },
                {
                  label: "Collected to date",
                  amount: formatMoney(overview?.paid.total || 0),
                  hint: `${overview?.paid.count || 0} invoice payments`,
                  icon: Check,
                },
                {
                  label: "Outstanding invoices",
                  amount: formatMoney(overview?.due.total || 0),
                  hint: `${overview?.due.count || 0} open invoices`,
                  icon: ArrowDownToLine,
                },
              ] as const
            ).map(({ label, amount, hint, icon: Icon }) => (
              <article
                key={label}
                className="rounded-xl border border-[#18332f]/5 bg-white p-4 shadow-panel sm:p-5"
              >
                <div className="flex items-center justify-between text-xs font-semibold text-[#18332f]/55">
                  <span>{label}</span>
                  <span className="grid h-8 w-8 place-items-center rounded-lg bg-[#dcefe5] text-[#285d50]">
                    <Icon size={16} />
                  </span>
                </div>
                <b className="mt-3 block font-display text-2xl font-extrabold">
                  {amount}
                </b>
                <small className="mt-1 block text-[10px] font-semibold text-[#285d50]">
                  {hint}
                </small>
              </article>
            ))}
          </section>
          <section className="overflow-hidden rounded-xl border border-[#18332f]/5 bg-white shadow-panel">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#18332f]/5 p-4">
              <div>
                <h2 className="m-0 text-sm font-bold">Hotels</h2>
                <p className="mb-0 mt-1 text-[10px] text-[#18332f]/50">
                  Each workspace has a private hotel superadmin.
                </p>
              </div>
              <label className="flex items-center gap-2 rounded-lg border border-[#18332f]/10 px-3 py-2 text-xs">
                <Search size={14} className="text-[#18332f]/45" />
                <input
                  className="w-40 border-0 outline-none"
                  placeholder="Find a hotel"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                />
              </label>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[880px] text-left text-xs">
                <thead className="bg-[#f3f6f2] text-[9px] uppercase tracking-wider text-[#18332f]/45">
                  <tr>
                    {[
                      "Hotel / workspace",
                      "Plan / monthly",
                      "Team",
                      "Paid to date",
                      "Latest invoice",
                      "Status",
                      "",
                    ].map((head) => (
                      <th key={head} className="px-4 py-3 font-bold">
                        {head}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#18332f]/5">
                  {filteredHotels.map((hotel) => (
                    <tr key={hotel._id} className="hover:bg-[#f3f6f2]/70">
                      <td className="px-4 py-3.5">
                        <button
                          className="text-left"
                          onClick={() => openHotel(hotel)}
                        >
                          <b className="block text-xs">{hotel.name}</b>
                          <small className="mt-1 block text-[10px] text-[#18332f]/45">
                            {hotel.slug} ·{" "}
                            {[hotel.city, hotel.country]
                              .filter(Boolean)
                              .join(", ") || "Location not set"}
                          </small>
                        </button>
                        {hotel.website?.enabled && (
                          <a
                            href={`/site/${hotel.slug}`}
                            target="_blank"
                            rel="noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            className="mt-1 inline-flex items-center gap-1 rounded-full bg-[#e6efe9] px-2 py-0.5 text-[9px] font-bold text-[#285d50] hover:underline"
                          >
                            <Globe size={10} /> /site/{hotel.slug} <ExternalLink size={9} />
                          </a>
                        )}
                      </td>
                      <td className="px-4 py-3.5">
                        <b>{hotel.plan || "Starter"}</b>
                        <small className="mt-1 block text-[10px] text-[#18332f]/45">
                          {formatMoney(hotel.monthlyAmount || 0)} / month
                        </small>
                      </td>
                      <td className="px-4 py-3.5">
                        {hotel.staffCount} members
                        <small className="mt-1 block text-[10px] text-[#18332f]/45">
                          {hotel.adminCount} hotel admins
                        </small>
                      </td>
                      <td className="px-4 py-3.5 font-bold">
                        {formatMoney(hotel.paidTotal)}
                      </td>
                      <td className="px-4 py-3.5">
                        {hotel.latestInvoice ? (
                          <>
                            <b>{formatMoney(hotel.latestInvoice.amount)}</b>
                            <small className="mt-1 block text-[10px] text-[#18332f]/45">
                              {hotel.latestInvoice.invoiceNumber} ·{" "}
                              {hotel.latestInvoice.status}
                            </small>
                          </>
                        ) : (
                          <span className="text-[#18332f]/40">No invoice</span>
                        )}
                      </td>
                      <td className="px-4 py-3.5">
                        <select
                          aria-label={`Set ${hotel.name} status`}
                          value={hotel.status}
                          onChange={(event) =>
                            changeStatus(
                              hotel,
                              event.target.value as Hotel["status"],
                            )
                          }
                          className={`rounded-full border-0 px-2.5 py-1.5 text-[10px] font-bold ${hotel.status === "suspended" ? "bg-orange-50 text-[#b34f36]" : hotel.status === "active" ? "bg-[#dcefe5] text-[#285d50]" : "bg-lime-50 text-[#53651e]"}`}
                        >
                          <option value="active">Active</option>
                          <option value="trial">Trial</option>
                          <option value="suspended">Suspended</option>
                        </select>
                      </td>
                      <td className="px-4 py-3.5">
                        <button
                          aria-label={`Open ${hotel.name}`}
                          onClick={() => openHotel(hotel)}
                          className="grid h-8 w-8 place-items-center rounded-lg hover:bg-[#dcefe5]"
                        >
                          <ChevronRight size={16} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {filteredHotels.length === 0 && (
                <div className="p-10 text-center text-xs text-[#18332f]/50">
                  No hotels match this search.
                </div>
              )}
            </div>
          </section>
        </div>
      </main>
      {leads.length > 0 && (
        <section className="mx-auto mt-6 max-w-7xl px-4 sm:px-6">
          <div className="overflow-hidden rounded-2xl border border-[#18332f]/10 bg-white shadow-sm">
            <div className="flex items-center justify-between border-b border-[#18332f]/10 px-5 py-4">
              <div>
                <h2 className="m-0 text-sm font-bold">Trial requests &amp; leads</h2>
                <p className="mb-0 mt-0.5 text-[11px] text-[#18332f]/55">
                  Incoming onboarding requests submitted from the public landing page.
                </p>
              </div>
              <span className="rounded-full bg-[#e6efe9] px-2.5 py-1 text-[10px] font-bold text-[#285d50]">
                {leads.filter((l) => l.status === "new").length} new
              </span>
            </div>
            <div className="divide-y divide-[#18332f]/10">
              {leads.map((lead) => (
                <div key={lead.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 text-xs">
                  <div className="min-w-0 flex-1">
                    <b className="block text-sm">{lead.restaurantName}</b>
                    <small className="text-[11px] text-[#18332f]/60">
                      {lead.contactName} · {lead.email} · {lead.phone}
                      {lead.city ? ` · ${lead.city}` : ""} · {lead.plan}
                      {lead.utm?.utm_source ? ` · UTM: ${lead.utm.utm_source}${lead.utm.utm_campaign ? `/${lead.utm.utm_campaign}` : ""}` : ""}
                    </small>
                  </div>
                  <div className="flex items-center gap-2">
                    <select
                      aria-label={`Lead status for ${lead.restaurantName}`}
                      value={lead.status}
                      onChange={async (e) => {
                        const status = e.target.value;
                        await apiFetch(`/platform/leads/${lead.id}`, {
                          method: "PATCH",
                          token,
                          body: { status },
                        });
                        setLeads((cur) => cur.map((l) => (l.id === lead.id ? { ...l, status } : l)));
                      }}
                      className="rounded-lg border border-[#18332f]/15 bg-white px-2.5 py-1.5 text-[11px] font-semibold"
                    >
                      <option value="new">New</option>
                      <option value="contacted">Contacted</option>
                      <option value="provisioned">Provisioned</option>
                      <option value="archived">Archived</option>
                    </select>
                    {lead.status !== "provisioned" && (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedLead(lead);
                          setShowOnboard(true);
                        }}
                        className="rounded-lg bg-[#18332f] px-3 py-1.5 text-[11px] font-bold text-white hover:bg-[#285d50]"
                      >
                        Provision workspace
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}
      {showOnboard && (
        <OnboardHotel
          close={() => {
            setShowOnboard(false);
            setSelectedLead(null);
          }}
          token={token}
          initialLead={selectedLead}
          onCreated={async () => {
            if (selectedLead) {
              await apiFetch(`/platform/leads/${selectedLead.id}`, {
                method: "PATCH",
                token,
                body: { status: "provisioned" },
              }).catch(() => {});
            }
            setShowOnboard(false);
            setSelectedLead(null);
            await load();
            notify("Hotel workspace provisioned");
          }}
        />
      )}
      {selected && (
        <HotelDetails
          hotel={selected}
          detail={detail}
          close={() => {
            setSelected(null);
            setDetail(null);
          }}
          onRecord={recordPayment}
        />
      )}
      {profileOpen && <ProfileSettings scope="platform" close={() => setProfileOpen(false)} />}
      {message && (
        <div
          role="status"
          className="fixed bottom-5 left-1/2 z-50 -translate-x-1/2 rounded-full bg-[#18332f] px-5 py-3 text-xs font-semibold text-white"
        >
          {message}
        </div>
      )}
    </div>
  );
}

function PlatformLogin({
  onLogin,
}: {
  onLogin: (token: string, name: string, language: "en" | "hi" | "kn") => void;
}) {
  const { theme, toggleTheme } = useTheme();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    setError("");
    try {
      const result = await apiRequest<{
        token: string;
        admin: { name: string; preferredLanguage?: "en" | "hi" | "kn" };
      }>("/platform/auth/login", { email, password });
      onLogin(result.token, result.admin.name, result.admin.preferredLanguage || "en");
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Could not sign in.",
      );
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="grid min-h-screen bg-[#f3f6f2] md:grid-cols-2">
      <section className="flex flex-col justify-between bg-[#18332f] p-8 text-white sm:p-12">
        <a
          className="flex items-center gap-3 font-display text-lg font-extrabold text-white no-underline"
          href="/platform"
        >
          <span className="grid h-9 w-9 place-items-center rounded-xl bg-[#d8ed75] text-[#18332f]">
            s
          </span>
          suraj <span className="font-medium text-white/55">platform</span>
        </a>
        <div className="max-w-lg py-16">
          <span className="text-[10px] font-bold tracking-[.2em] text-[#d8ed75]">
            GLOBAL OPERATIONS
          </span>
          <h1 className="mt-4 font-display text-4xl font-extrabold leading-tight sm:text-5xl">
            Every hotel.
            <br />
            One clear view.
          </h1>
          <p className="mt-4 max-w-md text-sm leading-6 text-white/60">
            Manage hotel workspaces, hotel superadmins and subscription accounts
            from one protected platform console.
          </p>
        </div>
        <small className="text-[10px] text-white/35">
          Restricted platform access · Suraj Labs
        </small>
      </section>
      <section className="relative grid place-items-center p-6">
        <button
          type="button"
          aria-label="Toggle dark mode"
          onClick={toggleTheme}
          className="absolute right-5 top-5 grid h-9 w-9 place-items-center rounded-lg border border-ink/15 bg-white text-ink"
        >
          {theme === "dark" ? <Sun size={16} /> : <Moon size={16} />}
        </button>
        <div className="w-full max-w-sm">
          <span className="grid h-11 w-11 place-items-center rounded-xl bg-[#dcefe5] text-[#285d50]">
            <ShieldCheck size={21} />
          </span>
          <p className="mb-2 mt-7 text-[10px] font-bold tracking-[.16em] text-[#285d50]">
            PLATFORM SUPERADMIN
          </p>
          <h2 className="m-0 font-display text-3xl font-extrabold">Sign in</h2>
          <p className="mb-7 mt-2 text-sm text-[#18332f]/55">
            Platform accounts are provisioned privately by your system operator.
          </p>
          <label className="mb-4 block text-xs font-bold">
            Email
            <input
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              type="email"
              autoComplete="username"
              className="mt-2 w-full rounded-lg border border-[#18332f]/15 bg-white p-3 text-sm font-normal"
            />
          </label>
          <label className="mb-5 block text-xs font-bold">
            Password
            <PasswordInput
              value={password}
              onChange={setPassword}
              autoComplete="current-password"
              className="mt-2 w-full rounded-lg border border-[#18332f]/15 bg-white p-3 pr-10 text-sm font-normal"
            />
          </label>
          {error && (
            <p
              role="alert"
              className="mb-4 rounded-lg bg-orange-50 p-3 text-xs text-[#b34f36]"
            >
              {error}
            </p>
          )}
          <button
            disabled={busy}
            onClick={submit}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#18332f] py-3.5 text-sm font-bold text-white disabled:opacity-60"
          >
            {busy ? "Signing in…" : "Enter platform console"}
            <ArrowRight size={16} />
          </button>
          <a
            className="mt-5 block text-center text-xs font-semibold text-[#285d50]"
            href="/"
          >
            Hotel workspace login
          </a>
        </div>
      </section>
    </div>
  );
}

function OnboardHotel({
  close,
  token,
  initialLead,
  onCreated,
}: {
  close: () => void;
  token: string;
  initialLead?: {
    restaurantName: string;
    contactName: string;
    email: string;
    phone: string;
    city: string;
    plan: string;
  } | null;
  onCreated: () => void;
}) {
  const defaultSlug = initialLead?.restaurantName
    ? initialLead.restaurantName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")
    : "";
  const [form, setForm] = useState({
    restaurantName: initialLead?.restaurantName || "",
    workspaceSlug: defaultSlug,
    contactName: initialLead?.contactName || "",
    contactEmail: initialLead?.email || "",
    phone: initialLead?.phone || "",
    city: initialLead?.city || "",
    country: "India",
    plan: initialLead?.plan || "30-Day Free Trial",
    monthlyAmount: "0",
    hotelAdminName: initialLead?.contactName || "",
    hotelAdminEmail: initialLead?.email || "",
    hotelAdminPassword: "",
  });
  const [liveWebsiteEnabled, setLiveWebsiteEnabled] = useState(true);
  const [websitePattern, setWebsitePattern] = useState<WebsitePattern>("fine-dining");
  const [googleLink, setGoogleLink] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (key: keyof typeof form, value: string) =>
    setForm((current) => ({ ...current, [key]: value }));
  const submit = async () => {
    setBusy(true);
    setError("");
    try {
      await apiFetch("/platform/hotels", {
        method: "POST",
        token,
        body: {
          ...form,
          monthlyAmount: Number(form.monthlyAmount),
          liveWebsiteEnabled,
          websitePattern,
          googleLink,
        },
      });
      onCreated();
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Hotel could not be created.",
      );
    } finally {
      setBusy(false);
    }
  };
  const field = (label: string, key: keyof typeof form, placeholder = "") => (
    <label className="block text-[10px] font-bold">
      {label}
      <input
        required
        value={form[key]}
        onChange={(event) => set(key, event.target.value)}
        placeholder={placeholder}
        className="mt-1.5 w-full rounded-lg border border-[#18332f]/15 px-3 py-2.5 text-xs font-normal"
      />
    </label>
  );
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-[#18332f]/55 p-3">
      <section className="max-h-[94vh] w-full max-w-3xl overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl sm:p-7">
        <div className="mb-5 flex items-start justify-between">
          <div>
            <p className="mb-1 text-[9px] font-bold tracking-[.16em] text-[#285d50]">
              NEW TENANT
            </p>
            <h2 className="m-0 font-display text-2xl font-extrabold">
              Provision hotel workspace
            </h2>
            <p className="mb-0 mt-1 text-xs text-[#18332f]/55">
              Creates the hotel account and first hotel superadmin on a free
              30-day trial (₹0, no invoice created).
            </p>
          </div>
          <button onClick={close} aria-label="Close">
            <X size={18} />
          </button>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {field(
            "Hotel / restaurant name",
            "restaurantName",
            "e.g. Northstar Hotel",
          )}
          {field("Workspace slug", "workspaceSlug", "northstar-hotel")}
          {field("Business contact", "contactName", "Contact name")}
          {field("Business email", "contactEmail", "accounts@hotel.com")}
          {field("Phone", "phone", "+91")}
          {field("City", "city", "Bengaluru")}
          {field("Country", "country", "India")}
          {field("Monthly subscription (INR)", "monthlyAmount", "4999")}
          <label className="block">
            <span className="text-xs font-semibold text-ink/70">Plan</span>
            <select
              value={form.plan}
              onChange={(event) => setForm({ ...form, plan: event.target.value })}
              className="mt-1.5 w-full rounded-lg border border-ink/15 bg-white px-3.5 py-2.5 text-sm outline-none focus:border-moss"
            >
              <option value="30-Day Free Trial">30-Day Free Trial</option>
              <option value="Starter">Starter</option>
              <option value="Growth">Growth</option>
              <option value="Enterprise">Enterprise</option>
            </select>
          </label>
          {field("Hotel superadmin name", "hotelAdminName", "First admin")}
          {field(
            "Hotel superadmin email",
            "hotelAdminEmail",
            "admin@hotel.com",
          )}
          <label className="block text-[10px] font-bold">
            Temporary password (10+ characters)
            <PasswordInput
              required
              value={form.hotelAdminPassword}
              onChange={(value) => set("hotelAdminPassword", value)}
              placeholder="Set a temporary password"
              className="mt-1.5 w-full rounded-lg border border-[#18332f]/15 px-3 py-2.5 pr-10 text-xs font-normal"
            />
          </label>
          <div className="rounded-xl border border-[#18332f]/10 bg-[#f3f6f2]/60 p-4 sm:col-span-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="m-0 flex items-center gap-1.5 text-xs font-bold">
                  <Globe size={14} className="text-[#285d50]" /> Live public hotel website
                </p>
                <p className="m-0 mt-0.5 text-[10px] text-[#18332f]/55">
                  Automatically creates a live landing page at{" "}
                  <code>/site/{form.workspaceSlug || "hotel-slug"}</code> managed by the hotel superadmin.
                </p>
              </div>
              <label className="flex items-center gap-2 text-xs font-bold">
                <input
                  type="checkbox"
                  checked={liveWebsiteEnabled}
                  onChange={(e) => setLiveWebsiteEnabled(e.target.checked)}
                />
                Enable live website
              </label>
            </div>
            {liveWebsiteEnabled && (
              <div className="mt-3 space-y-3 border-t border-[#18332f]/10 pt-3">
                <label className="block text-[10px] font-bold">
                  Google Maps / Google Business link (optional)
                  <input
                    type="url"
                    value={googleLink}
                    onChange={(e) => setGoogleLink(e.target.value)}
                    placeholder="https://maps.google.com/?cid=..."
                    className="mt-1.5 w-full rounded-lg border border-[#18332f]/15 bg-white px-3 py-2.5 text-xs font-normal"
                  />
                </label>
                <div>
                  <p className="mb-2 text-[10px] font-bold">Choose website design pattern</p>
                  <WebsitePatternPicker value={websitePattern} onChange={setWebsitePattern} />
                </div>
              </div>
            )}
          </div>
        </div>
        {error && (
          <p
            role="alert"
            className="mt-4 rounded-lg bg-orange-50 p-3 text-xs text-[#b34f36]"
          >
            {error}
          </p>
        )}
        <div className="mt-5 flex justify-end gap-2">
          <button
            onClick={close}
            className="rounded-lg border border-[#18332f]/15 px-4 py-2.5 text-xs font-bold"
          >
            Cancel
          </button>
          <button
            disabled={busy}
            onClick={submit}
            className="flex items-center gap-2 rounded-lg bg-[#18332f] px-4 py-2.5 text-xs font-bold text-white disabled:opacity-60"
          >
            <Plus size={15} />
            {busy ? "Creating…" : "Create hotel workspace"}
          </button>
        </div>
      </section>
    </div>
  );
}

function HotelDetails({
  hotel,
  detail,
  close,
  onRecord,
}: {
  hotel: Hotel;
  detail: {
    hotel: Hotel;
    team: {
      id: string;
      name: string;
      email: string;
      role: string;
      active: boolean;
    }[];
    invoices: Invoice[];
  } | null;
  close: () => void;
  onRecord: (invoice: Invoice) => void;
}) {
  return (
    <div
      className="fixed inset-0 z-40 flex justify-end bg-[#18332f]/40"
      onClick={close}
    >
      <aside
        onClick={(event) => event.stopPropagation()}
        className="h-full w-full max-w-lg overflow-y-auto bg-white p-5 shadow-2xl sm:p-7"
      >
        <header className="flex items-start justify-between">
          <div>
            <p className="mb-1 text-[9px] font-bold tracking-[.16em] text-[#285d50]">
              HOTEL ACCOUNT
            </p>
            <h2 className="m-0 font-display text-2xl font-extrabold">
              {hotel.name}
            </h2>
            <small className="text-xs text-[#18332f]/50">
              {hotel.slug} · {hotel.plan}
            </small>
          </div>
          <button onClick={close} aria-label="Close">
            <X size={18} />
          </button>
        </header>
        {!detail ? (
          <p className="mt-8 text-sm text-[#18332f]/55">
            Loading hotel account…
          </p>
        ) : (
          <>
            <section className="mt-6 grid grid-cols-2 gap-3">
              {[
                ["Status", hotel.status],
                ["Monthly fee", formatMoney(hotel.monthlyAmount || 0)],
                ["Paid to date", formatMoney(hotel.paidTotal)],
                ["Staff accounts", String(hotel.staffCount)],
              ].map(([label, value]) => (
                <div key={label} className="rounded-lg bg-[#f3f6f2] p-3">
                  <small className="block text-[9px] font-semibold uppercase text-[#18332f]/45">
                    {label}
                  </small>
                  <b className="mt-1 block text-sm capitalize">{value}</b>
                </div>
              ))}
            </section>
            <section className="mt-7">
              <h3 className="m-0 text-sm font-bold">Subscription ledger</h3>
              <div className="mt-3 space-y-2">
                {detail.invoices.map((invoice) => (
                  <div
                    key={invoice._id}
                    className="rounded-lg border border-[#18332f]/10 p-3"
                  >
                    <div className="flex justify-between">
                      <div>
                        <b className="text-xs">{invoice.invoiceNumber}</b>
                        <small className="mt-1 block text-[10px] text-[#18332f]/50">
                          {invoice.status} · due{" "}
                          {invoice.dueAt
                            ? new Date(invoice.dueAt).toLocaleDateString()
                            : "—"}
                        </small>
                      </div>
                      <b className="text-sm">{formatMoney(invoice.amount)}</b>
                    </div>
                    {invoice.status === "due" && (
                      <button
                        onClick={() => onRecord(invoice)}
                        className="mt-3 rounded-md bg-[#18332f] px-3 py-2 text-[10px] font-bold text-white"
                      >
                        Record payment received
                      </button>
                    )}
                    {invoice.status === "paid" && (
                      <small className="mt-2 block text-[10px] text-[#285d50]">
                        {invoice.method || "Recorded"} ·{" "}
                        {invoice.paidAt
                          ? new Date(invoice.paidAt).toLocaleDateString()
                          : ""}{" "}
                        {invoice.reference ? `· ${invoice.reference}` : ""}
                      </small>
                    )}
                  </div>
                ))}
                {detail.invoices.length === 0 && (
                  <p className="text-xs text-[#18332f]/50">No invoices yet.</p>
                )}
              </div>
            </section>
            <section className="mt-7">
              <h3 className="m-0 text-sm font-bold">Hotel team</h3>
              <div className="mt-3 divide-y divide-[#18332f]/5">
                {detail.team.map((staff) => (
                  <div
                    key={staff.id}
                    className="flex items-center justify-between py-3"
                  >
                    <span>
                      <b className="block text-xs">{staff.name}</b>
                      <small className="text-[10px] text-[#18332f]/50">
                        {staff.email}
                      </small>
                    </span>
                    <span className="text-right">
                      <b className="block text-[10px] capitalize">
                        {staff.role.replace(/-/g, " ")}
                      </b>
                      <small
                        className={
                          staff.active ? "text-[#285d50]" : "text-[#b34f36]"
                        }
                      >
                        {staff.active ? "Active" : "Disabled"}
                      </small>
                    </span>
                  </div>
                ))}
              </div>
            </section>
          </>
        )}
      </aside>
    </div>
  );
}
