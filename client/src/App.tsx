import { useEffect, useState } from "react";
import {
  ArrowRight,
  Bell,
  Check,
  ChevronDown,
  ChevronRight,
  Clock3,
  BarChart3,
  CreditCard,
  Flame,
  Grid2X2,
  LayoutDashboard,
  Plus,
  Search,
  ShoppingBag,
  Sparkles,
  Utensils,
  Users,
  X,
} from "lucide-react";
import { apiFetch, apiRequest } from "./api";
import { API_BASE_URL } from "./api";
import { io } from "socket.io-client";
import PlatformApp from "./platform/PlatformApp";
import TeamManagement from "./hotel/TeamManagement";
import Reports from "./hotel/Reports";
import TableQrCodes from "./hotel/TableQrCodes";
import MenuManagement from "./hotel/MenuManagement";
import HotelBilling from "./hotel/HotelBilling";
import OperationsOverview from "./hotel/OperationsOverview";
import GuestApp from "./guest/GuestApp";
import FloorManagement, { type FloorTable } from "./hotel/FloorManagement";
import ProfileSettings from "./account/ProfileSettings";
import { useLanguage, type MessageKey } from "./i18n";

type View =
  | "Overview"
  | "Floor"
  | "Kitchen"
  | "Orders"
  | "Menu"
  | "Billing"
  | "Team"
  | "Reports";
type OrderStatus = "New" | "Preparing" | "Ready" | "Served";
type Order = {
  id: string;
  apiId?: string;
  table: string;
  items: string;
  amount: number;
  status: OrderStatus;
  minutes: number;
};
type Table = FloorTable;

const navigation: { name: View; icon: typeof LayoutDashboard; key: MessageKey }[] = [
  { name: "Overview", icon: LayoutDashboard, key: "nav.overview" },
  { name: "Floor", icon: Grid2X2, key: "nav.floor" },
  { name: "Kitchen", icon: Flame, key: "nav.kitchen" },
  { name: "Orders", icon: ShoppingBag, key: "nav.orders" },
  { name: "Menu", icon: Utensils, key: "nav.menu" },
  { name: "Billing", icon: CreditCard, key: "nav.billing" },
  { name: "Team", icon: Users, key: "nav.team" },
  { name: "Reports", icon: BarChart3, key: "nav.reports" },
];
const inr = (value: number) => `₹${value.toLocaleString("en-IN")}`;

function mapLiveOrder(payload: Record<string, unknown>): Order {
  const status = String(payload.status || "received").toLowerCase();
  const statusMap: Record<string, OrderStatus> = {
    received: "New",
    new: "New",
    preparing: "Preparing",
    ready: "Ready",
    served: "Served",
  };
  const tableValue = payload.tableId as { label?: string } | string | undefined;
  const items = Array.isArray(payload.items)
    ? (payload.items as { quantity?: number }[])
    : [];
  return {
    id: String(
      payload.orderNumber || payload.id || payload._id || "Live order",
    ),
    apiId: String(payload._id || payload.id || ""),
    table:
      typeof tableValue === "object"
        ? tableValue?.label || "QR table"
        : String(payload.table || "QR table"),
    items: items.length
      ? `${items.reduce((sum, item) => sum + Number(item.quantity || 0), 0)} items`
      : String(payload.itemsSummary || "QR order"),
    amount: Number(payload.total || payload.amount || 0),
    status: statusMap[status] || "New",
    minutes: payload.createdAt
      ? Math.max(
          0,
          Math.floor(
            (Date.now() - new Date(String(payload.createdAt)).getTime()) /
              60000,
          ),
        )
      : 0,
  };
}

function mapLiveTable(table: {
  _id?: string;
  id?: string;
  label: string;
  seats: number;
  floor?: string;
  positionX?: number;
  positionY?: number;
  status?: string;
}): Table {
  const tableNumber = Number(table.label.match(/\d+/)?.[0] || 0);
  const statusMap: Record<string, Table["state"]> = {
    available: "Available",
    seated: "Seated",
    "needs-help": "Needs help",
    ready: "Ready",
  };
  return {
    id: tableNumber,
    apiId: String(table._id || table.id || ""),
    label: table.label,
    seats: table.seats,
    floor: table.floor || "Main dining room",
    state: statusMap[table.status || "available"] || "Available",
    positionX: table.positionX ?? 0,
    positionY: table.positionY ?? 0,
  };
}

export default function App() {
  if (window.location.pathname.startsWith("/platform")) return <PlatformApp />;
  const isCustomer =
    window.location.pathname.startsWith("/table/") ||
    window.location.pathname.startsWith("/t/");
  if (isCustomer) return <GuestApp />;
  return <Workspace />;
}

export function Workspace() {
  const { t, setLanguage } = useLanguage();
  const [view, setView] = useState<View>("Overview");
  const [orders, setOrders] = useState<Order[]>([]);
  const [tables, setTables] = useState<Table[]>([]);
  const [notice, setNotice] = useState("");
  const [showLogin, setShowLogin] = useState(
    !localStorage.getItem("websone-token") ||
      window.location.pathname === "/workspace",
  );
  const [showQrs, setShowQrs] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [authRefresh, setAuthRefresh] = useState(0);
  const notify = (message: string) => {
    setNotice(message);
    window.setTimeout(() => setNotice(""), 2600);
  };
  const progress = async (id: string) => {
    const target = orders.find((order) => order.id === id);
    if (!target) return;
    const status = nextStatus(target.status);
    const token = localStorage.getItem("websone-token");
    if (token && target.apiId) {
      try {
        await apiFetch(`/orders/${target.apiId}/status`, {
          method: "PATCH",
          token,
          body: { status: status.toLowerCase() },
        });
      } catch (requestError) {
        notify(
          requestError instanceof Error
            ? requestError.message
            : "Order status could not be saved.",
        );
        return;
      }
    }
    setOrders((current) =>
      current.map((order) => (order.id === id ? { ...order, status } : order)),
    );
  };
  useEffect(() => {
    const token = localStorage.getItem("websone-token");
    if (!token) return;
    apiFetch<{ user: { preferredLanguage?: "en" | "hi" | "kn" } }>("/session", { token })
      .then(({ user }) => setLanguage(user.preferredLanguage || "en"))
      .catch(() => undefined);
    apiFetch<{ orders: Record<string, unknown>[] }>("/orders", { token })
      .then(({ orders: loaded }) => setOrders(loaded.map(mapLiveOrder)))
      .catch(() => undefined);
    apiFetch<{
      tables: { _id: string; label: string; seats: number; status: string; floor?: string; positionX?: number; positionY?: number }[];
    }>("/tables", { token })
      .then(({ tables: loaded }) => setTables(loaded.map(mapLiveTable)))
      .catch(() => undefined);
    const socketOrigin = API_BASE_URL.replace(/\/api\/?$/, "");
    const socket = io(socketOrigin, {
      auth: { token },
      transports: ["websocket", "polling"],
    });
    const mergeOrder = (payload: Record<string, unknown>) => {
      const order = mapLiveOrder(payload);
      setOrders((current) =>
        current.some((existing) => existing.id === order.id)
          ? current.map((existing) =>
              existing.id === order.id ? order : existing,
            )
          : [order, ...current],
      );
    };
    socket.on("order:created", mergeOrder);
    socket.on("order:updated", mergeOrder);
    socket.on("table:updated", (payload: Record<string, unknown>) => {
      const table = mapLiveTable(payload as Parameters<typeof mapLiveTable>[0]);
      setTables((current) => current.map((entry) => entry.apiId === table.apiId ? table : entry));
    });
    socket.on("table:help", (call: { label?: string }) => {
      const id = Number(call.label?.match(/\d+/)?.[0]);
      if (id)
        setTables((current) =>
          current.map((table) =>
            table.id === id ? { ...table, state: "Needs help" } : table,
          ),
        );
      notify(`${call.label || "A table"} requested a waiter`);
    });
    socket.on(
      "table:call-updated",
      (call: { label?: string; status?: string }) => {
        const id = Number(call.label?.match(/\d+/)?.[0]);
        if (id)
          setTables((current) =>
            current.map((table) =>
              table.id === id
                ? {
                    ...table,
                    state: call.status === "resolved" ? "Seated" : "Needs help",
                  }
                : table,
            ),
          );
      },
    );
    return () => {
      socket.disconnect();
    };
  }, [authRefresh]);
  const closeLogin = () => {
    setShowLogin(false);
    setAuthRefresh((current) => current + 1);
  };
  return (
    <div className="min-h-screen bg-paper text-ink lg:flex">
      <aside className="hidden min-h-screen w-[248px] shrink-0 flex-col border-r border-ink/10 bg-white px-4 py-6 lg:flex">
        <a
          className="mb-8 flex items-center gap-2 px-2 no-underline"
          href="#home"
          onClick={(event) => event.preventDefault()}
        >
          <span className="grid h-8 w-8 place-items-center rounded-xl bg-ink text-citrus">
            <span className="text-lg font-extrabold">w</span>
          </span>
          <span className="font-display text-lg font-extrabold tracking-tight text-ink">
            websone<span className="ml-1 font-medium text-moss">labs</span>
          </span>
        </a>
        <button
          onClick={() => setShowLogin(true)}
          className="mb-7 flex items-center gap-3 rounded-xl border border-ink/10 p-3 text-left hover:bg-paper"
        >
          <span className="grid h-9 w-9 place-items-center rounded-lg bg-citrus font-bold">
            F
          </span>
          <span className="min-w-0 flex-1">
            <b className="block text-sm">Fig & Olive</b>
            <small className="block truncate text-xs text-ink/50">
              Indiranagar · Bengaluru
            </small>
          </span>
          <ChevronDown size={16} />
        </button>
        <p className="mb-2 px-3 text-[10px] font-bold uppercase tracking-[.15em] text-ink/40">
          Workspace
        </p>
        <nav className="space-y-1">
          {navigation.map(({ name, icon: Icon, key }) => (
            <button
              key={name}
              onClick={() => setView(name)}
              className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-semibold transition ${view === name ? "bg-ink text-white" : "text-ink/65 hover:bg-paper hover:text-ink"}`}
            >
              <Icon size={18} strokeWidth={1.8} />
              {t(key)}
              {name === "Kitchen" && (
                <span className="ml-auto rounded-full bg-coral px-2 py-0.5 text-[10px] text-white">
                  6
                </span>
              )}
            </button>
          ))}
        </nav>
        <p className="mb-2 mt-8 px-3 text-[10px] font-bold uppercase tracking-[.15em] text-ink/40">
          Manage
        </p>
        <button
          className="flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-semibold text-ink/65 hover:bg-paper"
          onClick={() => notify("Guest rewards opened")}
        >
          <Sparkles size={18} />
          Guest rewards
        </button>
        <button
          className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-semibold ${view === "Team" ? "bg-ink text-white" : "text-ink/65 hover:bg-paper"}`}
          onClick={() => setView("Team")}
        >
          <Users size={18} />
          Team
        </button>
        <div className="mt-auto rounded-xl bg-leaf/60 p-3">
          <div className="mb-1 flex items-center gap-2 text-sm font-bold">
            <span className="h-2 w-2 rounded-full bg-moss" />
            Need a hand?
          </div>
          <p className="m-0 text-xs leading-5 text-ink/60">
            Our restaurant support team is right here.
          </p>
          <button
            className="mt-2 text-xs font-bold text-moss"
            onClick={() => notify("Support request opened")}
          >
            Contact support →
          </button>
        </div>
        <button
          onClick={() => setProfileOpen(true)}
          className="mt-4 flex items-center gap-3 border-t border-ink/10 pt-4 text-left"
        >
          <span className="grid h-9 w-9 place-items-center rounded-full bg-orange-100 text-xs font-bold">
            AM
          </span>
          <span className="flex-1">
            <b className="block text-xs">Account profile</b>
            <small className="text-[11px] text-ink/50">Language & account</small>
          </span>
          <ChevronDown size={15} />
        </button>
      </aside>
      <main className="min-w-0 flex-1">
        <header className="flex h-[68px] items-center justify-between border-b border-ink/10 bg-white px-5 sm:px-8">
          <div className="flex items-center gap-2 text-sm">
            <span className="text-ink/45">Hotel workspace</span>
            <ChevronRight size={14} className="text-ink/30" />
            <b>{view}</b>
          </div>
          <div className="flex items-center gap-3">
            <span className="hidden items-center gap-2 text-xs font-semibold text-moss sm:flex">
              <i className="h-2 w-2 rounded-full bg-moss" />
              Service running
            </span>
            <button
              aria-label="Search"
              onClick={() => notify("Search is ready")}
              className="grid h-9 w-9 place-items-center rounded-lg text-ink/60 hover:bg-paper"
            >
              <Search size={18} />
            </button>
            <button
              aria-label="Notifications"
              onClick={() => notify("You are all caught up")}
              className="relative grid h-9 w-9 place-items-center rounded-lg text-ink/60 hover:bg-paper"
            >
              <Bell size={18} />
              <i className="absolute right-2 top-2 h-2 w-2 rounded-full bg-coral" />
            </button>
            <button
              onClick={() => setProfileOpen(true)}
              className="grid h-9 w-9 place-items-center rounded-full bg-ink text-xs font-bold text-white"
            >
              <Users size={15} />
            </button>
          </div>
        </header>
        <div className="mx-auto max-w-[1440px] px-5 py-7 sm:px-8 lg:px-10">
          <PageHeader
            view={view}
            setView={setView}
            notify={notify}
            openQrs={() => setShowQrs(true)}
          />
          {view === "Overview" && (
            <OperationsOverview orders={orders} tables={tables} setView={setView} />
          )}
          {view === "Floor" && (
            <FloorManagement tables={tables} onTablesChange={setTables} notify={notify} />
          )}
          {view === "Kitchen" && (
            <Kitchen orders={orders} progress={progress} />
          )}
          {view === "Orders" && (
            <OrderList orders={orders} progress={progress} />
          )}
          {view === "Menu" && <MenuManager />}
          {view === "Billing" && <Billing />}
          {view === "Team" && <TeamManagement />}
          {view === "Reports" && <Reports />}
        </div>
      </main>
      {notice && (
        <div
          role="status"
          className="fixed bottom-5 left-1/2 z-50 flex -translate-x-1/2 items-center gap-2 rounded-full bg-ink px-5 py-3 text-sm font-semibold text-white shadow-panel"
        >
          <Check size={16} className="text-citrus" />
          {notice}
        </div>
      )}
      {showLogin && <WorkspaceLogin close={closeLogin} notify={notify} />}
      {profileOpen && <ProfileSettings scope="hotel" close={() => setProfileOpen(false)} />}
      {showQrs && <TableQrCodes close={() => setShowQrs(false)} />}
      <nav aria-label="Hotel navigation" className="fixed inset-x-0 bottom-0 z-30 overflow-x-auto border-t border-ink/10 bg-white px-1 pb-[env(safe-area-inset-bottom)] pt-1 lg:hidden">
        <div className="flex min-w-max">
          {navigation.map(({ name, icon: Icon, key }) => (
            <button
              key={name}
              onClick={() => setView(name)}
              className={`flex min-w-[68px] flex-col items-center gap-1 px-2 py-2 text-[10px] font-semibold ${view === name ? "text-moss" : "text-ink/50"}`}
            >
              <Icon size={18} />
              {t(key)}
            </button>
          ))}
        </div>
      </nav>
    </div>
  );
}

function PageHeader({
  view,
  setView,
  notify,
  openQrs,
}: {
  view: View;
  setView: (view: View) => void;
  notify: (message: string) => void;
  openQrs: () => void;
}) {
  const { t } = useLanguage();
  const copy: Record<View, [string, string, string]> = {
    Overview: [
      "TODAY",
      t("overview.title"),
      "Live operations for your hotel.",
    ],
    Floor: [
      "GUEST EXPERIENCE",
      t("floor.title"),
      "A real-time view of every table, request and open check.",
    ],
    Kitchen: [
      "KITCHEN DISPLAY",
      "Pass & stations",
      "Tickets move as soon as guests place an order.",
    ],
    Orders: [
      "SERVICE",
      "Orders",
      "Every order from the floor, QR menu and counter.",
    ],
    Menu: [
      "CATALOG",
      t("menu.title"),
      "Manage dishes, guest-facing details and availability.",
    ],
    Billing: [
      "PAYMENTS & SETTLEMENT",
      t("billing.title"),
      "Review open checks, settlements and guest receipts.",
    ],
    Team: [
      "PEOPLE & SERVICE",
      t("team.title"),
      "Manage hotel access and answer guest calls.",
    ],
    Reports: [
      "BUSINESS PERFORMANCE",
      "Sales reports",
      "Review settlements, tips and item performance.",
    ],
  };
  const [eyebrow, title, description] = copy[view];
  return (
    <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
      <div>
        <p className="mb-2 text-[10px] font-bold tracking-[.17em] text-moss">
          {eyebrow}
        </p>
        <h1 className="m-0 font-display text-[27px] font-extrabold tracking-tight sm:text-[32px]">
          {title}
        </h1>
        <p className="mb-0 mt-1 text-sm text-ink/55">{description}</p>
      </div>
      <div className="flex gap-2">
        <button
          className="hidden rounded-lg border border-ink/15 bg-white px-3 py-2 text-xs font-bold sm:block"
          onClick={openQrs}
        >
          Table QR codes
        </button>
        <button
          className="flex items-center gap-2 rounded-lg bg-ink px-4 py-2.5 text-xs font-bold text-white hover:bg-moss"
          onClick={() =>
            view === "Overview" || view === "Orders"
              ? setView("Orders")
              : notify(`${view} action started`)
          }
        >
          <Plus size={16} />
          {view === "Menu" ? "Add dish" : "New order"}
        </button>
      </div>
    </div>
  );
}

function Kitchen({
  orders,
  progress,
}: {
  orders: Order[];
  progress: (id: string) => void;
}) {
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      {["Hot line", "Grill", "Bar"].map((station, index) => {
        const order = orders[index];
        return (
          <section
            key={station}
            className="rounded-xl border border-ink/5 bg-white p-4 shadow-panel"
          >
            <div className="mb-4 flex items-center justify-between">
              <h2 className="m-0 flex items-center gap-2 text-sm font-bold">
                <i className="h-2 w-2 rounded-full bg-moss" />
                {station}
              </h2>
              <small className="text-xs text-ink/50">
                {order ? "1 active" : "All clear"}
              </small>
            </div>
            {order ? (
              <article className="rounded-xl border border-ink/10 p-4">
                <div className="flex justify-between text-[10px] font-bold text-ink/55">
                  <span>{order.id}</span>
                  <span className="flex items-center gap-1">
                    <Clock3 size={12} />
                    {String(order.minutes).padStart(2, "0")}:12
                  </span>
                </div>
                <div className="my-2 flex justify-between">
                  <b>{order.table}</b>
                  <span className="rounded-full bg-orange-50 px-2 py-1 text-[9px] font-bold text-coral">
                    {order.status}
                  </span>
                </div>
                <p className="my-3 rounded-md bg-paper p-2 text-xs text-ink/60">
                  {order.items}
                </p>
                <button
                  onClick={() => progress(order.id)}
                  className="flex w-full items-center justify-center gap-2 rounded-lg bg-ink py-2.5 text-xs font-bold text-white"
                >
                  <Check size={14} />
                  {order.status === "Ready" ? "Mark served" : "Mark ready"}
                </button>
              </article>
            ) : (
              <div className="rounded-lg bg-paper p-5 text-center text-xs text-ink/50">
                No active tickets
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}

function OrderList({
  orders,
  progress,
}: {
  orders: Order[];
  progress: (id: string) => void;
}) {
  return (
    <section className="overflow-hidden rounded-xl border border-ink/5 bg-white shadow-panel">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink/5 p-4">
        <div className="flex gap-2">
          <button className="rounded-md bg-ink px-3 py-2 text-xs font-bold text-white">
            All <span className="ml-1 text-citrus">{orders.length}</span>
          </button>
          <button className="rounded-md px-3 py-2 text-xs font-semibold text-ink/55">
            Active
          </button>
          <button className="rounded-md px-3 py-2 text-xs font-semibold text-ink/55">
            Completed
          </button>
        </div>
        <button className="flex items-center gap-2 rounded-md border border-ink/10 px-3 py-2 text-xs font-semibold">
          Today <ChevronDown size={13} />
        </button>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[700px] text-left text-xs">
          <thead className="bg-paper text-[9px] uppercase tracking-wider text-ink/45">
            <tr>
              {[
                "Order",
                "Table / guest",
                "Items",
                "Amount",
                "Status",
                "Time",
                "",
              ].map((item) => (
                <th key={item} className="px-4 py-3 font-bold">
                  {item}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-ink/5">
            {orders.map((order) => (
              <tr key={order.id}>
                <td className="px-4 py-4 font-bold">{order.id}</td>
                <td className="px-4 py-4 font-semibold">
                  {order.table}
                  <small className="mt-1 block font-normal text-ink/45">
                    QR table guest
                  </small>
                </td>
                <td className="px-4 py-4 text-ink/60">{order.items}</td>
                <td className="px-4 py-4 font-bold">{inr(order.amount)}</td>
                <td className="px-4 py-4">
                  <span className="rounded-full bg-leaf px-2.5 py-1 text-[9px] font-bold text-moss">
                    {order.status}
                  </span>
                </td>
                <td className="px-4 py-4 text-ink/55">{order.minutes} min</td>
                <td className="px-4 py-4">
                  <button
                    onClick={() => progress(order.id)}
                    aria-label={`Advance ${order.id}`}
                  >
                    <ChevronRight size={16} />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function MenuManager() {
  return <MenuManagement />;
}

function Billing() {
  return <HotelBilling />;
}

function WorkspaceLogin({
  close,
  notify,
}: {
  close: () => void;
  notify: (message: string) => void;
}) {
  const { setLanguage } = useLanguage();
  const [role, setRole] = useState("Restaurant admin");
  const [creating, setCreatingState] = useState(false);
  const setCreating = (value: boolean) => {
    if (value) window.location.assign("/platform");
    else setCreatingState(false);
  };
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [restaurantName, setRestaurantName] = useState("");
  const [workspaceSlug, setWorkspaceSlug] = useState(
    () => localStorage.getItem("websone-last-workspace") || "",
  );
  const [savedWorkspaces] = useState<string[]>(() => {
    try {
      return JSON.parse(
        localStorage.getItem("websone-workspaces") || "[]",
      ) as string[];
    } catch {
      return [];
    }
  });
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const submit = async () => {
    setBusy(true);
    setError("");
    try {
      const body = {
        workspaceSlug,
        email,
        password,
        role: role === "Restaurant admin" ? "admin" : "staff",
      };
      const result = await apiRequest<{
        token: string;
        user: { preferredLanguage?: "en" | "hi" | "kn" };
        restaurant: { slug: string };
      }>("/auth/login", body);
      setLanguage(result.user.preferredLanguage || "en");
      localStorage.setItem("websone-token", result.token);
      localStorage.setItem("websone-last-workspace", result.restaurant.slug);
      localStorage.setItem(
        "websone-workspaces",
        JSON.stringify([
          ...new Set([...savedWorkspaces, result.restaurant.slug]),
        ]),
      );
      notify("Signed in to your workspace");
      close();
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Unable to reach the restaurant server.",
      );
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-ink/55 p-4">
      <section className="relative grid max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-2xl bg-white shadow-2xl md:grid-cols-2">
        <button
          onClick={close}
          className="absolute right-4 top-4 z-10 rounded-full bg-white/80 p-2"
          aria-label="Close"
        >
          <X size={18} />
        </button>
        <div className="hidden flex-col justify-between bg-ink p-8 text-white md:flex">
          <div>
            <div className="text-xs font-bold tracking-[.18em] text-citrus">
              WEBSONE LABS
            </div>
            <h2 className="mt-16 font-display text-4xl font-extrabold leading-tight">
              Your whole restaurant, in sync.
            </h2>
            <p className="text-sm leading-6 text-white/65">
              Floor, kitchen and guests. All working from the same table.
            </p>
          </div>
          <div className="grid grid-cols-4 gap-2">
            {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
              <span
                key={n}
                className={`grid aspect-square place-items-center rounded-lg text-xs ${n === 3 ? "bg-coral text-white" : n % 2 ? "bg-moss text-white" : "bg-white/10"}`}
              >
                {String(n).padStart(2, "0")}
              </span>
            ))}
          </div>
        </div>
        <div className="p-7 sm:p-9">
          <p className="text-[10px] font-bold tracking-[.15em] text-moss">
            HOTEL WORKSPACE
          </p>
          <h2 className="mb-1 mt-2 font-display text-2xl font-extrabold">
            {creating ? "Set up your restaurant" : "Welcome back"}
          </h2>
          <p className="mb-5 text-xs text-ink/55">
            {creating
              ? "Create a private workspace for your team."
              : "Sign in to your restaurant workspace."}
          </p>
          {creating && (
            <>
              <label className="mb-3 block text-[10px] font-bold">
                Restaurant name
                <input
                  value={restaurantName}
                  onChange={(event) => setRestaurantName(event.target.value)}
                  placeholder="Your restaurant name"
                  className="mt-1.5 w-full rounded-lg border border-ink/15 p-3 text-xs font-normal"
                />
              </label>
              <label className="mb-3 block text-[10px] font-bold">
                Workspace slug
                <input
                  list="saved-workspaces"
                  value={workspaceSlug}
                  onChange={(event) =>
                    setWorkspaceSlug(
                      event.target.value
                        .toLowerCase()
                        .replace(/[^a-z0-9-]/g, "-"),
                    )
                  }
                  placeholder="your-restaurant"
                  className="mt-1.5 w-full rounded-lg border border-ink/15 p-3 text-xs font-normal"
                />
              </label>
              <label className="mb-3 block text-[10px] font-bold">
                Admin name
                <input
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder="Your name"
                  className="mt-1.5 w-full rounded-lg border border-ink/15 p-3 text-xs font-normal"
                />
              </label>
            </>
          )}
          {!creating && (
            <>
              <label className="mb-3 block text-[10px] font-bold">
                Workspace
                <input
                  list="saved-workspaces"
                  value={workspaceSlug}
                  onChange={(event) =>
                    setWorkspaceSlug(
                      event.target.value
                        .toLowerCase()
                        .replace(/[^a-z0-9-]/g, "-"),
                    )
                  }
                  placeholder="Select or enter workspace slug"
                  className="mt-1.5 w-full rounded-lg border border-ink/15 p-3 text-xs font-normal"
                />
                <datalist id="saved-workspaces">
                  {savedWorkspaces.map((slug) => (
                    <option key={slug} value={slug} />
                  ))}
                </datalist>
              </label>
              <label className="mb-3 block text-[10px] font-bold">
                Your role
                <select
                  value={role}
                  onChange={(event) => setRole(event.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-ink/15 bg-white p-3 text-xs font-medium"
                >
                  <option>Restaurant admin</option>
                  <option>Staff member</option>
                </select>
              </label>
            </>
          )}
          <label className="mb-3 block text-[10px] font-bold">
            Email address
            <input
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              type="email"
              autoComplete="username"
              placeholder="you@restaurant.com"
              className="mt-1.5 w-full rounded-lg border border-ink/15 p-3 text-xs font-normal"
            />
          </label>
          <label className="mb-4 block text-[10px] font-bold">
            Password
            <input
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              type="password"
              autoComplete={creating ? "new-password" : "current-password"}
              placeholder={
                creating ? "At least 10 characters" : "Enter your password"
              }
              className="mt-1.5 w-full rounded-lg border border-ink/15 p-3 text-xs font-normal"
            />
          </label>
          {error && (
            <p
              role="alert"
              className="mb-3 rounded-lg bg-orange-50 p-3 text-xs text-coral"
            >
              {error}
            </p>
          )}
          <button
            disabled={busy}
            onClick={submit}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-ink py-3 text-xs font-bold text-white disabled:opacity-60"
          >
            {busy
              ? "Please wait…"
              : creating
                ? "Create workspace"
                : "Continue to workspace"}{" "}
            {!busy && <ArrowRight size={15} />}
          </button>
          <button
            onClick={() => {
              setCreating(!creating);
              setError("");
            }}
            className="mt-4 w-full text-center text-[10px] font-bold text-moss"
          >
            {creating
              ? "← Back to sign in"
              : "+ Create a new restaurant workspace"}
          </button>
          <p className="mt-5 text-center text-[9px] text-ink/45">
            Each restaurant has a private, isolated workspace.
          </p>
        </div>
      </section>
    </div>
  );
}

function nextStatus(status: OrderStatus): OrderStatus {
  return status === "New"
    ? "Preparing"
    : status === "Preparing"
      ? "Ready"
      : status === "Ready"
        ? "Served"
        : "Served";
}
