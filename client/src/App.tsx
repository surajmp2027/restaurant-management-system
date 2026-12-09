import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  Bell,
  Check,
  ChevronDown,
  ChevronRight,
  Clock3,
  Command,
  BarChart3,
  CreditCard,
  ExternalLink,
  Flame,
  Globe,
  Grid2X2,
  LayoutDashboard,
  Moon,
  Package,
  Plus,
  Search,
  ShoppingBag,
  Sun,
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
import WebsiteManagement from "./hotel/WebsiteManagement";
import TableQrCodes from "./hotel/TableQrCodes";
import MenuManagement from "./hotel/MenuManagement";
import HotelBilling from "./hotel/HotelBilling";
import OperationsOverview from "./hotel/OperationsOverview";
import InventoryManagement from "./hotel/InventoryManagement";
import GuestApp from "./guest/GuestApp";
import PasswordInput from "./components/PasswordInput";
import FloorManagement, { type FloorTable } from "./hotel/FloorManagement";
import ProfileSettings from "./account/ProfileSettings";
import { useLanguage, type MessageKey } from "./i18n";
import { useTheme } from "./theme";
import { formatElapsedMinutes } from "./format";
import { PaginationBar, usePagination } from "./components/Pagination";

type View =
  | "Overview"
  | "Floor"
  | "Kitchen"
  | "Orders"
  | "Menu"
  | "Inventory"
  | "Billing"
  | "Team"
  | "Reports"
  | "Website";
type OrderStatus = "New" | "Preparing" | "Ready" | "Served";
type OrderLineItem = {
  name: string;
  quantity: number;
  unitPrice: number;
  options?: { name: string; priceDelta: number }[];
  notes?: string;
};
type Order = {
  id: string;
  apiId?: string;
  table: string;
  tableApiId?: string;
  tableFloor?: string;
  items: string;
  rawItems?: OrderLineItem[];
  subtotal?: number;
  tax?: number;
  tip?: number;
  amount: number;
  status: OrderStatus;
  paymentStatus?: string;
  paymentMethod?: string;
  station?: string;
  heldForCourse?: boolean;
  minutes: number;
  createdAt?: string;
};
type Table = FloorTable;

const viewRoutes: Record<View, string> = {
  Overview: "/overview",
  Floor: "/floor",
  Kitchen: "/kitchen",
  Orders: "/orders",
  Menu: "/menu",
  Inventory: "/inventory",
  Billing: "/billing",
  Team: "/team",
  Reports: "/reports",
  Website: "/website",
};

function viewFromPath(pathname: string): View {
  const clean = pathname.toLowerCase().replace(/\/+$/, "");
  const match = (Object.entries(viewRoutes) as [View, string][]).find(
    ([, route]) => clean === route || clean.startsWith(`${route}/`),
  );
  return match ? match[0] : "Overview";
}

const navigation: { name: View; icon: typeof LayoutDashboard; key: MessageKey }[] = [
  { name: "Overview", icon: LayoutDashboard, key: "nav.overview" },
  { name: "Floor", icon: Grid2X2, key: "nav.floor" },
  { name: "Kitchen", icon: Flame, key: "nav.kitchen" },
  { name: "Orders", icon: ShoppingBag, key: "nav.orders" },
  { name: "Menu", icon: Utensils, key: "nav.menu" },
  { name: "Inventory", icon: Package, key: "nav.menu" },
  { name: "Billing", icon: CreditCard, key: "nav.billing" },
  { name: "Team", icon: Users, key: "nav.team" },
  { name: "Reports", icon: BarChart3, key: "nav.reports" },
  { name: "Website", icon: Globe, key: "nav.overview" },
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
  const tableValue = payload.tableId as { _id?: string; id?: string; label?: string; floor?: string } | string | undefined;
  const items = Array.isArray(payload.items)
    ? (payload.items as OrderLineItem[])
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
    tableApiId:
      typeof tableValue === "object"
        ? String(tableValue?._id || tableValue?.id || "")
        : typeof tableValue === "string"
          ? tableValue
          : "",
    tableFloor: typeof tableValue === "object" ? String(tableValue?.floor || "") : "",
    items: items.length
      ? `${items.reduce((sum, item) => sum + Number(item.quantity || 0), 0)} items`
      : String(payload.itemsSummary || "QR order"),
    rawItems: items,
    subtotal: Number(payload.subtotal ?? payload.total ?? 0),
    tax: Number(payload.tax ?? 0),
    tip: Number(payload.tip ?? 0),
    amount: Number(payload.total || payload.amount || 0),
    status: statusMap[status] || "New",
    paymentStatus: String(payload.paymentStatus || ""),
    paymentMethod: String(payload.paymentMethod || ""),
    createdAt: payload.createdAt ? String(payload.createdAt) : undefined,
    station: String(payload.station || "hot-line"),
    heldForCourse: Boolean(payload.heldForCourse),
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
  tablePin?: string;
  callAt?: string;
}): Table {
  const tableNumber = Number(table.label.match(/\d+/)?.[0] || 0);
  const statusMap: Record<string, Table["state"]> = {
    available: "Available",
    seated: "Seated",
    "needs-help": "Needs help",
    ready: "Ready",
    cleaning: "Cleaning",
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
    tablePin: table.tablePin || "",
    callAt: table.callAt,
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
  const { theme, toggleTheme } = useTheme();
  const [view, setViewState] = useState<View>(() => viewFromPath(window.location.pathname));
  const setView = (next: View) => {
    setViewState(next);
    const targetPath = viewRoutes[next];
    if (window.location.pathname !== targetPath) {
      window.history.pushState({}, "", targetPath);
    }
  };
  useEffect(() => {
    const onPopState = () => setViewState(viewFromPath(window.location.pathname));
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen((prev) => {
          if (!prev) {
            setSearchQuery("");
            setPaletteIndex(0);
          }
          return !prev;
        });
      }
    };
    window.addEventListener("popstate", onPopState);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("popstate", onPopState);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  const [orders, setOrders] = useState<Order[]>([]);
  const [tables, setTables] = useState<Table[]>([]);
  const [notice, setNotice] = useState("");
  const [undoAction, setUndoAction] = useState<{ label: string; run: () => void } | null>(null);
  const undoTimerRef = useRef<number | null>(null);
  const [authenticated, setAuthenticated] = useState(false);
  const [sessionReady, setSessionReady] = useState(false);
  const [showQrs, setShowQrs] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<{ id: string; category: string; title: string; subtitle: string; badge: string; view: View }[]>([]);
  const [searching, setSearching] = useState(false);
  const [focusTableId, setFocusTableId] = useState<string | null>(null);
  const [paletteIndex, setPaletteIndex] = useState(0);
  const [paletteMenu, setPaletteMenu] = useState<{ _id: string; name: string; price: number; isAvailable: boolean; category?: string }[]>([]);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [notifications, setNotifications] = useState<{ id: string; text: string; time: string }[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [supportOpen, setSupportOpen] = useState(false);
  const [authRefresh, setAuthRefresh] = useState(0);
  const [socketConnected, setSocketConnected] = useState(false);
  const [orderingPaused, setOrderingPaused] = useState(false);
  const [togglingService, setTogglingService] = useState(false);
  const [branches, setBranches] = useState<{ restaurantId: string; name: string; city: string; current: boolean }[]>([]);
  const [restaurant, setRestaurant] = useState<{ name: string; slug: string; websiteEnabled?: boolean } | null>(null);
  const [currentUser, setCurrentUser] = useState<{
    id?: string;
    name: string;
    role: string;
    permissions?: string[];
    assignedFloors?: string[];
    assignedTableIds?: string[];
  } | null>(null);

  useEffect(() => {
    if (!searchOpen || !authenticated) return;
    apiFetch<{ items: { _id: string; name: string; price: number; isAvailable: boolean; category?: string }[] }>("/menu")
      .then((res) => setPaletteMenu(res.items || []))
      .catch(() => {});
  }, [searchOpen, authenticated]);

  useEffect(() => {
    setPaletteIndex(0);
  }, [searchQuery, searchOpen]);

  useEffect(() => {
    const q = searchQuery.trim();
    if (!searchOpen || !q || !authenticated) {
      setSearchResults([]);
      setSearching(false);
      return;
    }
    setSearching(true);
    const timer = window.setTimeout(() => {
      apiFetch<{ results: { id: string; category: string; title: string; subtitle: string; badge: string; view: View }[] }>(
        `/search?q=${encodeURIComponent(q)}`,
      )
        .then((res) => setSearchResults(res.results || []))
        .catch(() => setSearchResults([]))
        .finally(() => setSearching(false));
    }, 180);
    return () => window.clearTimeout(timer);
  }, [searchQuery, searchOpen, authenticated]);
  const notify = (message: string, onUndo?: () => void) => {
    setNotice(message);
    window.setTimeout(() => setNotice(""), 2600);
    setUndoAction(onUndo ? { label: "Undo", run: onUndo } : null);
    if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
    undoTimerRef.current = window.setTimeout(() => {
      setNotice("");
      setUndoAction(null);
    }, onUndo ? 5000 : 2600);
  };
  const pushAlert = (text: string) => {
    setNotifications((cur) => [{ id: `${Date.now()}-${Math.random()}`, text, time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) }, ...cur].slice(0, 20));
    setUnreadCount((c) => c + 1);
  };
  const signOut = () => {
    void apiFetch("/auth/logout", { method: "POST" }).catch(() => undefined);
    localStorage.removeItem("websone-token");
    localStorage.removeItem("websone-role");
    localStorage.removeItem("websone-user-id");
    setAuthenticated(false);
    setProfileOpen(false);
    setRestaurant(null);
    setCurrentUser(null);
    setOrders([]);
    setTables([]);
  };
  const progress = async (id: string) => {
    const target = orders.find((order) => order.id === id);
    if (!target) return;
    const prevStatus = target.status;
    const status = nextStatus(target.status);
    if (authenticated && target.apiId) {
      try {
        await apiFetch(`/orders/${target.apiId}/status`, {
          method: "PATCH",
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
    if (authenticated && target.apiId) {
      notify(`${target.id} moved to ${status}`, async () => {
        try {
          await apiFetch(`/orders/${target.apiId}/status`, {
            method: "PATCH",
            body: { status: prevStatus.toLowerCase() },
          });
          setOrders((cur) => cur.map((o) => (o.id === id ? { ...o, status: prevStatus } : o)));
        } catch {
          // ignore
        }
      });
    }
  };
  useEffect(() => {
    localStorage.removeItem("websone-token");
    setSessionReady(false);
    apiFetch<{
      user: {
        id?: string;
        name: string;
        role: string;
        preferredLanguage?: "en" | "hi" | "kn";
        permissions?: string[];
        assignedFloors?: string[];
        assignedTableIds?: string[];
      };
      restaurant?: { name: string; slug: string; websiteEnabled?: boolean };
    }>("/session")
      .then(({ user, restaurant: venue }) => {
        setAuthenticated(true);
        localStorage.setItem("websone-role", user.role);
        localStorage.setItem("websone-user-id", user.id || "");
        setLanguage(user.preferredLanguage || "en");
        setCurrentUser({
          id: user.id,
          name: user.name,
          role: user.role,
          permissions: user.permissions,
          assignedFloors: user.assignedFloors || [],
          assignedTableIds: user.assignedTableIds || [],
        });
        if (venue) {
          setRestaurant(venue);
          if ((!venue.websiteEnabled && view === "Website") || (user.permissions && !user.permissions.includes(view))) {
            setView((user.permissions?.[0] as View) || "Overview");
          }
        } else if (user.permissions && !user.permissions.includes(view)) {
          setView((user.permissions[0] as View) || "Overview");
        }
        setSessionReady(true);
      })
      .catch(() => {
        localStorage.removeItem("websone-role");
        localStorage.removeItem("websone-user-id");
        setAuthenticated(false);
        setSessionReady(true);
      });
    apiFetch<{ orders: Record<string, unknown>[] }>("/orders")
      .then(({ orders: loaded }) => setOrders(loaded.map(mapLiveOrder)))
      .catch(() => undefined);
    apiFetch<{
      tables: { _id: string; label: string; seats: number; status: string; floor?: string; positionX?: number; positionY?: number }[];
    }>("/tables")
      .then(({ tables: loaded }) => setTables(loaded.map(mapLiveTable)))
      .catch(() => undefined);
    apiFetch<{ settings: { orderingPaused?: boolean } }>("/hotel/settings")
      .then(({ settings }) => setOrderingPaused(Boolean(settings?.orderingPaused)))
      .catch(() => undefined);
    apiFetch<{ branches: { restaurantId: string; name: string; city: string; current: boolean }[] }>("/hotel/branches")
      .then(({ branches: b }) => setBranches(b || []))
      .catch(() => undefined);
    const socketOrigin = API_BASE_URL.replace(/\/api\/?$/, "");
    const socket = io(socketOrigin, {
      withCredentials: true,
      transports: ["websocket", "polling"],
    });
    socket.on("connect", () => setSocketConnected(true));
    socket.on("disconnect", () => setSocketConnected(false));
    socket.on("restaurant:status", (payload: { orderingPaused?: boolean }) => {
      if (typeof payload?.orderingPaused === "boolean") {
        setOrderingPaused(payload.orderingPaused);
      }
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
    socket.on("order:created", (payload: Record<string, unknown>) => {
      const mapped = mapLiveOrder(payload);
      mergeOrder(payload);
      playOrderChime();
      pushAlert(`New order ${mapped.id} from ${mapped.table}`);
    });
    socket.on("order:updated", mergeOrder);
    socket.on("inventory:low", (alert: { name?: string; stock?: number; unit?: string }) => {
      const msg = `Low stock: ${alert.name || "Ingredient"} (${alert.stock ?? 0} ${alert.unit || ""})`;
      notify(msg);
      pushAlert(msg);
    });
    socket.on("table:updated", (payload: Record<string, unknown>) => {
      const table = mapLiveTable(payload as Parameters<typeof mapLiveTable>[0]);
      setTables((current) => current.map((entry) => entry.apiId === table.apiId ? table : entry));
    });
    socket.on("table:help", (call: { label?: string; reasonLabel?: string }) => {
      const id = Number(call.label?.match(/\d+/)?.[0]);
      if (id)
        setTables((current) =>
          current.map((table) =>
            table.id === id ? { ...table, state: "Needs help" } : table,
          ),
        );
      const msg = `${call.label || "A table"}: ${call.reasonLabel || "Requested a waiter"}`;
      playWaiterCallChime();
      notify(msg);
      pushAlert(msg);
    });
    socket.on("review:recovery", (payload: { tableLabel?: string; rating?: number; comment?: string }) => {
      playUrgentAlertChime();
      const msg = `Urgent ${payload.rating || 1}★ recovery alert from ${payload.tableLabel || "Table"}: ${payload.comment || "Needs immediate attention"}`;
      notify(msg);
      pushAlert(msg);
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
  const refreshOrders = () => {
    if (!authenticated) return;
    apiFetch<{ orders: Record<string, unknown>[] }>("/orders")
      .then(({ orders: loaded }) => setOrders(loaded.map(mapLiveOrder)))
      .catch(() => undefined);
  };
  useEffect(() => {
    if (authenticated && (view === "Orders" || view === "Kitchen" || view === "Overview")) {
      refreshOrders();
    }
  }, [view, authenticated]);
  const onAuthenticated = () => {
    setAuthenticated(true);
    setAuthRefresh((current) => current + 1);
  };
  if (!sessionReady) {
    return (
      <div className="min-h-screen bg-paper p-5 sm:p-8">
        <div className="mx-auto max-w-6xl space-y-5">
          <div className="flex items-center justify-between rounded-xl border border-ink/10 bg-white p-4">
            <div className="flex items-center gap-3">
              <span className="skeleton h-9 w-9 rounded-xl" />
              <span className="skeleton h-4 w-36 rounded" />
            </div>
            <span className="rounded-full bg-leaf px-3 py-1 text-[11px] font-bold text-moss">Verifying workspace…</span>
          </div>
          <div className="grid gap-4 sm:grid-cols-4">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="space-y-2 rounded-xl border border-ink/10 bg-white p-4">
                <span className="skeleton block h-3 w-20 rounded" />
                <span className="skeleton block h-7 w-16 rounded" />
              </div>
            ))}
          </div>
          <div className="space-y-3 rounded-xl border border-ink/10 bg-white p-5">
            {[1, 2, 3].map((i) => (
              <span key={i} className="skeleton block h-14 w-full rounded-lg" />
            ))}
          </div>
        </div>
      </div>
    );
  }
  if (!authenticated) {
    return <WorkspaceLogin onSuccess={onAuthenticated} notify={notify} />;
  }
  const activeKitchenCount = orders.filter((o) => o.status !== "Served").length;
  return (
    <div className="min-h-screen bg-paper text-ink lg:flex lg:h-screen lg:overflow-hidden">
      <aside className="hidden w-[248px] shrink-0 flex-col border-r border-ink/10 bg-white px-4 py-4 lg:flex lg:h-screen lg:overflow-y-auto">
        <a
          className="mb-5 flex items-center gap-2 px-2 no-underline"
          href="#home"
          onClick={(event) => event.preventDefault()}
        >
          <span className="grid h-8 w-8 place-items-center rounded-xl bg-ink text-citrus">
            <span className="text-lg font-extrabold">s</span>
          </span>
          <span className="font-display text-lg font-extrabold tracking-tight text-ink">
            suraj<span className="ml-1 font-medium text-moss">labs</span>
          </span>
        </a>
        <div
          className="mb-4 flex items-center gap-3 rounded-xl border border-ink/10 p-2.5 text-left"
        >
          <span className="grid h-9 w-9 place-items-center rounded-lg bg-citrus font-bold">
            {(restaurant?.name || "S").charAt(0).toUpperCase()}
          </span>
          <span className="min-w-0 flex-1">
            <b className="block truncate text-sm">{restaurant?.name || "Your Restaurant"}</b>
            {branches.length > 1 && (
              <select
                aria-label="Switch branch"
                value={branches.find((b) => b.current)?.restaurantId || ""}
                onChange={async (e) => {
                  const targetId = e.target.value;
                  if (!targetId) return;
                  try {
                    const res = await apiFetch<{ token: string }>("/hotel/switch-branch", {
                      method: "POST",
                      body: { restaurantId: targetId },
                    });
                    if (res.token) localStorage.setItem("websone-token", res.token);
                    window.location.reload();
                  } catch (err) {
                    notify(err instanceof Error ? err.message : "Could not switch branch.");
                  }
                }}
                className="mt-1 w-full rounded border border-ink/15 bg-paper px-1.5 py-0.5 text-[10px] font-bold"
              >
                {branches.map((b) => (
                  <option key={b.restaurantId} value={b.restaurantId}>
                    {b.name}{b.city ? ` (${b.city})` : ""}
                  </option>
                ))}
              </select>
            )}
            {restaurant?.slug && restaurant?.websiteEnabled ? (
              <a
                href={`/site/${restaurant.slug}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 truncate text-xs text-moss hover:underline"
                title="Open live hotel website"
              >
                {restaurant.slug} <ExternalLink size={10} />
              </a>
            ) : (
              <small className="block truncate text-xs text-ink/50">
                {restaurant?.slug || "Workspace"}
              </small>
            )}
          </span>
        </div>
        <p className="mb-2 px-3 text-[10px] font-bold uppercase tracking-[.15em] text-ink/40">
          Workspace
        </p>
        <nav className="space-y-1">
          {navigation
            .filter(
              ({ name }) =>
                (name !== "Website" || Boolean(restaurant?.websiteEnabled)) &&
                (!currentUser?.permissions || currentUser.permissions.includes(name)),
            )
            .map(({ name, icon: Icon, key }) => (
              <button
                key={name}
                onClick={() => setView(name)}
                className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-semibold transition ${view === name ? "bg-ink text-white" : "text-ink/65 hover:bg-paper hover:text-ink"}`}
              >
                <Icon size={18} strokeWidth={1.8} />
                {name === "Inventory" || name === "Website" ? name : t(key)}
                {name === "Kitchen" && activeKitchenCount > 0 && (
                  <span className="ml-auto rounded-full bg-coral px-2 py-0.5 text-[10px] text-white">
                    {activeKitchenCount}
                  </span>
                )}
              </button>
            ))}
        </nav>
        <button
          type="button"
          onClick={() => setSupportOpen(true)}
          className="mt-auto w-full rounded-xl bg-leaf/60 p-3 text-left transition hover:bg-leaf"
        >
          <div className="mb-1 flex items-center gap-2 text-sm font-bold">
            <span className="h-2 w-2 rounded-full bg-moss" />
            Need a hand?
          </div>
          <p className="m-0 text-xs leading-5 text-ink/60">
            Workspace tools, QR links & support.
          </p>
          <span className="mt-2 inline-block text-xs font-bold text-moss">
            Workspace help →
          </span>
        </button>
        <button
          onClick={() => setProfileOpen(true)}
          className="mt-4 flex items-center gap-3 border-t border-ink/10 pt-4 text-left"
        >
          <span className="grid h-9 w-9 place-items-center rounded-full bg-orange-100 text-xs font-bold">
            {(currentUser?.name || "U").slice(0, 2).toUpperCase()}
          </span>
          <span className="min-w-0 flex-1">
            <b className="block truncate text-xs">{currentUser?.name || "Account profile"}</b>
            <small className="block truncate text-[11px] text-ink/50">{currentUser?.role || "Profile & sign out"}</small>
          </span>
          <ChevronDown size={15} />
        </button>
      </aside>
      <main id="main-content" className="min-w-0 flex-1 lg:flex lg:h-screen lg:flex-col lg:overflow-y-auto">
        <header className="sticky top-0 z-20 flex h-[68px] shrink-0 items-center justify-between border-b border-ink/10 bg-white px-5 sm:px-8">
          <div className="flex items-center gap-2 text-sm">
            <span className="text-ink/45">Hotel workspace</span>
            <ChevronRight size={14} className="text-ink/30" />
            <b>{view}</b>
          </div>
          <div className="flex items-center gap-3">
            <span className={`hidden items-center gap-2 text-xs font-semibold sm:flex ${orderingPaused ? "text-coral" : socketConnected ? "text-moss" : "text-ink/50"}`}>
              <i className={`h-2 w-2 rounded-full ${orderingPaused ? "bg-coral" : socketConnected ? "bg-moss animate-pulse" : "bg-ink/30"}`} />
              {orderingPaused ? "QR Ordering Paused" : socketConnected ? "Live · Service running" : "Reconnecting…"}
            </span>
            {["hotel-superadmin", "hotel-admin", "admin", "manager"].includes(currentUser?.role || "") && (
              <button
                type="button"
                disabled={togglingService}
                onClick={async () => {
                  setTogglingService(true);
                  try {
                    const next = !orderingPaused;
                    const res = await apiFetch<{ settings: { orderingPaused: boolean } }>("/hotel/settings", {
                      method: "PATCH",
                      body: { orderingPaused: next },
                    });
                    setOrderingPaused(Boolean(res.settings?.orderingPaused));
                    notify(next ? "QR ordering paused for rush control." : "QR ordering resumed.");
                  } catch (err) {
                    notify(err instanceof Error ? err.message : "Could not update ordering status.");
                  } finally {
                    setTogglingService(false);
                  }
                }}
                className={`hidden rounded-lg border px-2.5 py-1 text-[11px] font-bold transition sm:inline-flex ${orderingPaused ? "border-moss/30 bg-leaf text-moss" : "border-coral/30 bg-orange-50 text-coral"}`}
              >
                {orderingPaused ? "Resume QR" : "Pause QR"}
              </button>
            )}
            <button
              aria-label="Toggle dark mode"
              onClick={toggleTheme}
              className="grid h-9 w-9 place-items-center rounded-lg text-ink/60 hover:bg-paper"
            >
              {theme === "dark" ? <Sun size={18} /> : <Moon size={18} />}
            </button>
            <button
              aria-label="Command palette (Ctrl+K)"
              onClick={() => { setSearchQuery(""); setPaletteIndex(0); setSearchOpen(true); }}
              className="flex h-9 items-center gap-2 rounded-lg border border-ink/10 bg-paper/70 px-2.5 text-xs text-ink/65 transition hover:border-moss/40 hover:text-ink"
            >
              <Search size={15} />
              <span className="hidden md:inline">Jump or 86…</span>
              <kbd className="hidden items-center gap-0.5 rounded border border-ink/15 bg-white px-1.5 py-0.5 font-mono text-[10px] font-bold text-ink/55 md:inline-flex">
                <Command size={10} />K
              </kbd>
            </button>
            <button
              aria-label="Notifications"
              onClick={() => { setNotificationsOpen((o) => !o); setUnreadCount(0); }}
              className="relative grid h-9 w-9 place-items-center rounded-lg text-ink/60 hover:bg-paper"
            >
              <Bell size={18} />
              {unreadCount > 0 && <i className="absolute right-2 top-2 h-2 w-2 rounded-full bg-coral" />}
            </button>
            <button
              aria-label="Account profile"
              onClick={() => setProfileOpen(true)}
              className="grid h-9 w-9 place-items-center rounded-full bg-ink text-xs font-bold text-white"
            >
              <Users size={15} />
            </button>
          </div>
        </header>
        <div className="mx-auto w-full max-w-[1440px] px-4 py-6 pb-24 sm:px-6 lg:px-8 lg:pb-8">
          {(view === "Overview" || view === "Kitchen" || view === "Orders") && (
            <PageHeader
              view={view}
              setView={setView}
              openQrs={() => setShowQrs(true)}
            />
          )}
          {view === "Overview" && (
            <OperationsOverview orders={orders} tables={tables} setView={setView} openQrs={() => setShowQrs(true)} />
          )}
          {view === "Floor" && (
            <FloorManagement
              tables={tables}
              onTablesChange={setTables}
              notify={notify}
              openQrs={() => setShowQrs(true)}
              assignedFloors={currentUser?.assignedFloors}
              assignedTableIds={currentUser?.assignedTableIds}
              focusTableId={focusTableId}
            />
          )}
          {view === "Kitchen" && (
            <Kitchen orders={orders} progress={progress} notify={notify} />
          )}
          {view === "Orders" && (
            <OrderList
              orders={orders}
              progress={progress}
              onRefresh={refreshOrders}
              assignedFloors={currentUser?.assignedFloors}
              assignedTableIds={currentUser?.assignedTableIds}
            />
          )}
          {view === "Menu" && <MenuManager />}
          {view === "Inventory" && <InventoryManagement />}
          {view === "Billing" && <Billing />}
          {view === "Team" && (
            <TeamManagement
              websiteEnabled={Boolean(restaurant?.websiteEnabled)}
              assignedFloors={currentUser?.assignedFloors}
              assignedTableIds={currentUser?.assignedTableIds}
            />
          )}
          {view === "Reports" && <Reports />}
          {view === "Website" && restaurant?.websiteEnabled && <WebsiteManagement notify={notify} />}
        </div>
      </main>
      {notice && (
        <div
          role="status"
          className="fixed bottom-5 left-1/2 z-50 flex -translate-x-1/2 items-center gap-2.5 rounded-full bg-ink px-5 py-3 text-sm font-semibold text-white shadow-panel"
        >
          <Check size={16} className="text-citrus" />
          <span>{notice}</span>
          {undoAction && (
            <button
              type="button"
              onClick={() => {
                const fn = undoAction.run;
                setNotice("");
                setUndoAction(null);
                fn();
              }}
              className="rounded-full bg-citrus px-3 py-0.5 text-xs font-extrabold text-ink hover:opacity-90"
            >
              {undoAction.label}
            </button>
          )}
        </div>
      )}
      {profileOpen && (
        <ProfileSettings
          scope="hotel"
          workspaceLabel={restaurant?.slug}
          onSignOut={signOut}
          close={() => setProfileOpen(false)}
        />
      )}
      {showQrs && <TableQrCodes restaurantName={restaurant?.name} close={() => setShowQrs(false)} />}
      {notificationsOpen && (
        <div className="fixed right-5 top-16 z-50 w-80 rounded-xl border border-ink/10 bg-white p-4 shadow-2xl">
          <div className="flex items-center justify-between border-b border-ink/5 pb-2">
            <b className="text-xs">Live notifications</b>
            <button onClick={() => setNotificationsOpen(false)} aria-label="Close"><X size={14} /></button>
          </div>
          <div className="mt-2 max-h-64 divide-y divide-ink/5 overflow-y-auto text-xs">
            {notifications.map((n) => (
              <div key={n.id} className="py-2">
                <p className="m-0 font-medium">{n.text}</p>
                <small className="text-[10px] text-ink/45">{n.time}</small>
              </div>
            ))}
            {notifications.length === 0 && <p className="py-4 text-center text-ink/45">No new alerts yet.</p>}
          </div>
        </div>
      )}
      {searchOpen && (() => {
        const rawQ = searchQuery.trim().toLowerCase();
        const is86Intent = rawQ.startsWith("86 ") || rawQ === "86";
        const dishTerm = is86Intent ? rawQ.replace(/^86\s*/, "").trim() : rawQ;
        const allowedNav = navigation.filter(
          ({ name }) =>
            (name !== "Website" || Boolean(restaurant?.websiteEnabled)) &&
            (!currentUser?.permissions || currentUser.permissions.includes(name)),
        );

        type PaletteItem = {
          id: string;
          category: string;
          title: string;
          subtitle: string;
          badge: string;
          run: () => void;
        };

        const toggleMenu86 = async (dish: { _id: string; name: string; isAvailable: boolean }) => {
          const next = !dish.isAvailable;
          setSearchOpen(false);
          try {
            await apiFetch(`/menu/${dish._id}`, { method: "PATCH", body: { isAvailable: next } });
            setPaletteMenu((cur) => cur.map((m) => (m._id === dish._id ? { ...m, isAvailable: next } : m)));
            notify(
              next ? `${dish.name} back in stock` : `86'd ${dish.name} (sold out)`,
              async () => {
                try {
                  await apiFetch(`/menu/${dish._id}`, { method: "PATCH", body: { isAvailable: !next } });
                  setPaletteMenu((cur) => cur.map((m) => (m._id === dish._id ? { ...m, isAvailable: !next } : m)));
                } catch { /* ignore */ }
              },
            );
          } catch (err) {
            notify(err instanceof Error ? err.message : "Could not update dish stock.");
          }
        };

        const items: PaletteItem[] = [];

        if (is86Intent || dishTerm.length >= 2) {
          paletteMenu
            .filter((d) => !dishTerm || d.name.toLowerCase().includes(dishTerm) || (d.category || "").toLowerCase().includes(dishTerm))
            .slice(0, is86Intent ? 8 : 4)
            .forEach((d) => {
              items.push({
                id: `dish-${d._id}`,
                category: d.isAvailable ? "86 Dish" : "Restock",
                title: `${d.isAvailable ? "86 (Sold out)" : "Restock"}: ${d.name}`,
                subtitle: `${d.category || "Menu"} · ${inr(d.price)}`,
                badge: d.isAvailable ? "In stock" : "86'd",
                run: () => void toggleMenu86(d),
              });
            });
        }

        if (!is86Intent) {
          tables
            .filter((tItem) => !rawQ || tItem.label.toLowerCase().includes(rawQ) || tItem.floor.toLowerCase().includes(rawQ) || tItem.state.toLowerCase().includes(rawQ))
            .slice(0, rawQ ? 6 : 3)
            .forEach((tItem) => {
              items.push({
                id: `table-${tItem.apiId || tItem.id}`,
                category: "Table",
                title: tItem.label,
                subtitle: `${tItem.floor} · ${tItem.seats} seats`,
                badge: tItem.state,
                run: () => {
                  setFocusTableId(tItem.apiId || null);
                  setView("Floor");
                  setSearchOpen(false);
                },
              });
            });

          orders
            .filter((o) => !rawQ || o.id.toLowerCase().includes(rawQ) || o.table.toLowerCase().includes(rawQ) || o.items.toLowerCase().includes(rawQ))
            .slice(0, rawQ ? 6 : 3)
            .forEach((o) => {
              items.push({
                id: `order-${o.id}`,
                category: "Order",
                title: `${o.id} · ${o.table}`,
                subtitle: o.items,
                badge: `${o.status} · ${inr(o.amount)}`,
                run: () => {
                  setView(o.status === "Served" ? "Orders" : "Kitchen");
                  setSearchOpen(false);
                },
              });
            });

          allowedNav
            .filter((n) => !rawQ || n.name.toLowerCase().includes(rawQ))
            .forEach((n) => {
              items.push({
                id: `tab-${n.name}`,
                category: "Tab",
                title: `Go to ${n.name}`,
                subtitle: viewRoutes[n.name],
                badge: "Switch tab",
                run: () => { setView(n.name); setSearchOpen(false); },
              });
            });

          if (!rawQ || "settings profile wifi gstin account".includes(rawQ) || "settings".includes(rawQ)) {
            items.push({
              id: "action-settings",
              category: "Tab",
              title: "Go to Settings & Account",
              subtitle: "Wi-Fi, GSTIN, restaurant profile & staff preferences",
              badge: "Settings",
              run: () => { setProfileOpen(true); setSearchOpen(false); },
            });
          }

          if (!rawQ || "qr print table code".includes(rawQ)) {
            items.push({
              id: "action-qrs",
              category: "Action",
              title: "Print Table QR Codes",
              subtitle: "Open printable table QR cards",
              badge: "Quick action",
              run: () => { setShowQrs(true); setSearchOpen(false); },
            });
          }

          if (!rawQ || "pause resume qr ordering rush".includes(rawQ)) {
            items.push({
              id: "action-qr-pause",
              category: "Action",
              title: orderingPaused ? "Resume QR Ordering" : "Pause QR Ordering (Rush)",
              subtitle: orderingPaused ? "Allow guests to submit new orders" : "Temporarily pause incoming guest QR orders",
              badge: orderingPaused ? "Paused" : "Live",
              run: async () => {
                setSearchOpen(false);
                const next = !orderingPaused;
                try {
                  const res = await apiFetch<{ settings?: { orderingPaused?: boolean } }>("/hotel/settings", {
                    method: "PATCH",
                    body: { orderingPaused: next },
                  });
                  setOrderingPaused(Boolean(res.settings?.orderingPaused));
                  notify(next ? "QR ordering paused for rush control." : "QR ordering resumed.");
                } catch (err) {
                  notify(err instanceof Error ? err.message : "Could not update ordering status.");
                }
              },
            });
          }

          if (!rawQ || "dark light theme mode".includes(rawQ)) {
            items.push({
              id: "action-theme",
              category: "Action",
              title: theme === "dark" ? "Switch to Light Mode" : "Switch to Dark Mode",
              subtitle: "Toggle workspace appearance",
              badge: "Theme",
              run: () => { toggleTheme(); setSearchOpen(false); },
            });
          }

          searchResults
            .filter((sr) => !items.some((i) => i.title === sr.title))
            .forEach((sr) => {
              items.push({
                id: `sr-${sr.category}-${sr.id}`,
                category: sr.category,
                title: sr.title,
                subtitle: sr.subtitle,
                badge: sr.badge,
                run: () => { setView(sr.view); setSearchOpen(false); },
              });
            });
        }

        const safeIndex = items.length ? Math.min(paletteIndex, items.length - 1) : 0;

        return (
          <div
            onClick={() => setSearchOpen(false)}
            className="fixed inset-0 z-50 flex items-start justify-center bg-ink/50 p-4 pt-16 sm:pt-20"
          >
            <section
              role="dialog"
              aria-label="Manager Command Palette"
              onClick={(e) => e.stopPropagation()}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  setSearchOpen(false);
                } else if (e.key === "ArrowDown") {
                  e.preventDefault();
                  setPaletteIndex((i) => (items.length ? (i + 1) % items.length : 0));
                } else if (e.key === "ArrowUp") {
                  e.preventDefault();
                  setPaletteIndex((i) => (items.length ? (i - 1 + items.length) % items.length : 0));
                } else if (e.key === "Enter" && items[safeIndex]) {
                  e.preventDefault();
                  items[safeIndex].run();
                }
              }}
              className="w-full max-w-xl overflow-hidden rounded-2xl border border-ink/10 bg-white shadow-2xl"
            >
              <div className="flex items-center gap-2.5 border-b border-ink/10 px-4 py-3">
                <Search size={16} className="shrink-0 text-moss" />
                <input
                  autoFocus
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Type a table, order #, '86 paneer', or tab (Floor, Kitchen, Billing, Settings)…"
                  className="flex-1 border-0 bg-transparent text-sm outline-none"
                />
                <button
                  onClick={() => setSearchOpen(false)}
                  aria-label="Close"
                  className="rounded-md p-1 text-ink/50 hover:bg-paper hover:text-ink"
                >
                  <X size={16} />
                </button>
              </div>
              <div className="max-h-80 space-y-1 overflow-y-auto p-2 text-xs">
                {searching && <p className="px-3 py-1.5 text-[11px] text-ink/45">Searching workspace…</p>}
                {items.map((item, idx) => {
                  const active = idx === safeIndex;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onMouseEnter={() => setPaletteIndex(idx)}
                      onClick={item.run}
                      className={`flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left transition ${active ? "bg-leaf/70 ring-1 ring-moss/30" : "hover:bg-paper"}`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className={`rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${item.category === "86 Dish" ? "bg-orange-100 text-coral" : item.category === "Restock" ? "bg-emerald-100 text-moss" : item.category === "Table" ? "bg-leaf text-moss" : item.category === "Order" ? "bg-amber-100 text-amber-800" : "bg-paper text-ink/60"}`}>
                            {item.category}
                          </span>
                          <b className="truncate">{item.title}</b>
                        </div>
                        <small className="block truncate text-[10px] text-ink/55">{item.subtitle}</small>
                      </div>
                      <span className="shrink-0 rounded-full bg-paper px-2.5 py-0.5 text-[10px] font-semibold text-ink/65">
                        {item.badge}
                      </span>
                    </button>
                  );
                })}
                {items.length === 0 && !searching && (
                  <p className="py-6 text-center text-ink/45">No matching tables, orders, dishes, or commands.</p>
                )}
              </div>
              <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-ink/10 bg-paper/60 px-4 py-2 text-[10px] text-ink/55">
                <span>Tip: type <b className="text-ink">86 dish</b> to mark sold out · <b className="text-ink">Table 4</b> to jump to floor</span>
                <span>↑↓ Navigate · ↵ Run · Esc Close</span>
              </footer>
            </section>
          </div>
        );
      })()}
      {supportOpen && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-ink/50 p-4">
          <section className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl sm:p-6">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="mb-1 text-[9px] font-bold tracking-[.15em] text-moss">WORKSPACE GUIDE</p>
                <b className="font-display text-xl font-extrabold">Need a hand?</b>
              </div>
              <button onClick={() => setSupportOpen(false)} aria-label="Close"><X size={18} /></button>
            </div>
            <div className="mt-3 rounded-xl bg-paper p-3 text-xs leading-5 text-ink/75">
              Signed in to <b>{restaurant?.name || "your restaurant"}</b> (<code>{restaurant?.slug || "workspace"}</code>) as <b>{currentUser?.role?.replace(/-/g, " ") || "staff"}</b>.
              {restaurant?.websiteEnabled && restaurant?.slug && (
                <>
                  {" "}Live website:{" "}
                  <a href={`/site/${restaurant.slug}`} target="_blank" rel="noreferrer" className="font-bold text-moss underline">
                    /site/{restaurant.slug}
                  </a>
                </>
              )}
            </div>
            <div className="mt-4 grid gap-2.5 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => { setSupportOpen(false); setView("Floor"); }}
                className="rounded-xl border border-ink/10 p-3 text-left transition hover:border-moss hover:bg-leaf/30"
              >
                <b className="block text-xs">1. Tables &amp; QR codes →</b>
                <p className="mb-0 mt-1 text-[11px] leading-4 text-ink/60">
                  Manage floor sections, 2D/3D table layout, and print guest QR ordering links from <b>Floor</b>.
                </p>
              </button>
              <button
                type="button"
                onClick={() => { setSupportOpen(false); setView("Menu"); }}
                className="rounded-xl border border-ink/10 p-3 text-left transition hover:border-moss hover:bg-leaf/30"
              >
                <b className="block text-xs">2. Menu &amp; Pass stations →</b>
                <p className="mb-0 mt-1 text-[11px] leading-4 text-ink/60">
                  Add dishes, categories, spice/topping customizations, and route tickets to kitchen stations.
                </p>
              </button>
              <button
                type="button"
                onClick={() => { setSupportOpen(false); setView("Orders"); }}
                className="rounded-xl border border-ink/10 p-3 text-left transition hover:border-moss hover:bg-leaf/30"
              >
                <b className="block text-xs">3. Live Orders &amp; Billing →</b>
                <p className="mb-0 mt-1 text-[11px] leading-4 text-ink/60">
                  Click any order in <b>Orders</b> for full line-item details, and settle open table checks in <b>Billing</b>.
                </p>
              </button>
              <button
                type="button"
                onClick={() => { setSupportOpen(false); setView("Team"); }}
                className="rounded-xl border border-ink/10 p-3 text-left transition hover:border-moss hover:bg-leaf/30"
              >
                <b className="block text-xs">4. Team access &amp; Search →</b>
                <p className="mb-0 mt-1 text-[11px] leading-4 text-ink/60">
                  Click any teammate in <b>Team</b> to customize which sections they can view. Press <code>Ctrl+K</code> anytime to search.
                </p>
              </button>
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              <button onClick={() => { setSupportOpen(false); setShowQrs(true); }} className="flex-1 rounded-lg bg-ink px-3 py-2.5 text-xs font-bold text-white">Open Table QRs</button>
              <button onClick={() => { setSupportOpen(false); setView("Team"); }} className="rounded-lg border border-ink/15 px-3.5 py-2.5 text-xs font-bold">Team access</button>
              <button onClick={() => setSupportOpen(false)} className="rounded-lg border border-ink/15 px-3.5 py-2.5 text-xs font-bold">Close</button>
            </div>
            {["hotel-superadmin", "hotel-admin", "admin", "manager"].includes(currentUser?.role || "") && (
              <WifiSettingsCard notify={notify} />
            )}
          </section>
        </div>
      )}
      <nav aria-label="Hotel navigation" className="fixed inset-x-0 bottom-0 z-30 overflow-x-auto border-t border-ink/10 bg-white px-1 pb-[env(safe-area-inset-bottom)] pt-1 lg:hidden">
        <div className="flex min-w-max">
          {navigation
            .filter(
              ({ name }) =>
                (name !== "Website" || Boolean(restaurant?.websiteEnabled)) &&
                (!currentUser?.permissions || currentUser.permissions.includes(name)),
            )
            .map(({ name, icon: Icon, key }) => (
              <button
                key={name}
                onClick={() => setView(name)}
                className={`flex min-w-[68px] flex-col items-center gap-1 px-2 py-2 text-[10px] font-semibold ${view === name ? "text-moss" : "text-ink/50"}`}
              >
                <Icon size={18} />
                {name === "Inventory" || name === "Website" ? name : t(key)}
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
  openQrs,
}: {
  view: View;
  setView: (view: View) => void;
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
    Inventory: [
      "RECIPE & STOCK",
      "Inventory",
      "Track ingredients, unit costs and low-stock alerts.",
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
    Website: [
      "PUBLIC PRESENCE",
      "Hotel website",
      "Manage your live website pattern, hero images, menu sections, gallery and footer.",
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
        {view === "Overview" && (
          <button
            className="hidden rounded-lg border border-ink/15 bg-white px-3 py-2 text-xs font-bold sm:block"
            onClick={openQrs}
          >
            Table QR codes
          </button>
        )}
        {view === "Overview" && (
          <button
            className="flex items-center gap-2 rounded-lg bg-ink px-4 py-2.5 text-xs font-bold text-white hover:bg-moss"
            onClick={() => setView("Orders")}
          >
            <Plus size={16} />
            View orders
          </button>
        )}
      </div>
    </div>
  );
}

function playOrderChime() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(660, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.14);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.25);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.26);
  } catch { /* ignore */ }
}

function playWaiterCallChime() {
  try {
    if (typeof navigator !== "undefined" && navigator.vibrate) navigator.vibrate([80, 40, 80]);
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    [523, 659].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(freq, ctx.currentTime + idx * 0.12);
      gain.gain.setValueAtTime(0.07, ctx.currentTime + idx * 0.12);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + idx * 0.12 + 0.18);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime + idx * 0.12);
      osc.stop(ctx.currentTime + idx * 0.12 + 0.19);
    });
  } catch { /* ignore */ }
}

function playUrgentAlertChime() {
  try {
    if (typeof navigator !== "undefined" && navigator.vibrate) navigator.vibrate([150, 60, 150, 60, 150]);
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    [880, 740, 880].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(freq, ctx.currentTime + idx * 0.11);
      gain.gain.setValueAtTime(0.06, ctx.currentTime + idx * 0.11);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + idx * 0.11 + 0.14);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime + idx * 0.11);
      osc.stop(ctx.currentTime + idx * 0.11 + 0.15);
    });
  } catch { /* ignore */ }
}

function Kitchen({
  orders,
  progress,
  notify,
}: {
  orders: Order[];
  progress: (id: string) => void;
  notify: (message: string, onUndo?: () => void) => void;
}) {
  const [stationFilter, setStationFilter] = useState("all");
  const [muted, setMuted] = useState(false);
  const [highContrast, setHighContrast] = useState(false);
  const [menuItems, setMenuItems] = useState<{ _id: string; name: string; station: string; isAvailable: boolean }[]>([]);
  const [stationsList, setStationsList] = useState<string[]>(["hot-line", "grill", "bar", "dessert"]);
  const [stationMgrOpen, setStationMgrOpen] = useState(false);
  const [newStationName, setNewStationName] = useState("");
  const [renamingStation, setRenamingStation] = useState<{ oldName: string; newName: string } | null>(null);
  const [stationError, setStationError] = useState("");
  const token = localStorage.getItem("websone-token") || "";
  const canManageStations = (() => {
    const role = localStorage.getItem("websone-role") || "";
    return ["hotel-superadmin", "hotel-admin", "admin", "manager"].includes(role);
  })();

  const loadKitchenMenu = () => {
    apiFetch<{ items: { _id: string; name: string; station: string; isAvailable: boolean }[]; stations?: string[] }>("/menu")
      .then((res) => {
        setMenuItems(res.items);
        if (res.stations && res.stations.length > 0) setStationsList(res.stations);
      })
      .catch(() => undefined);
  };

  useEffect(() => {
    loadKitchenMenu();
  }, []);

  const addStation = async () => {
    const name = newStationName.trim().toLowerCase();
    if (!name) return setStationError("Enter a station name.");
    try {
      const res = await apiFetch<{ stations: string[] }>("/menu/stations", { method: "POST", token, body: { name } });
      setStationsList(res.stations);
      setNewStationName("");
      setStationError("");
      notify(`Station "${name}" added`);
    } catch (err) { setStationError(err instanceof Error ? err.message : "Could not add station."); }
  };

  const saveRenameStation = async () => {
    if (!renamingStation) return;
    const newName = renamingStation.newName.trim().toLowerCase();
    if (!newName) return setStationError("Station name cannot be empty.");
    try {
      const res = await apiFetch<{ stations: string[] }>("/menu/stations", {
        method: "PATCH",
        token,
        body: { oldName: renamingStation.oldName, newName },
      });
      setStationsList(res.stations);
      if (stationFilter === renamingStation.oldName) setStationFilter(newName);
      setRenamingStation(null);
      setStationError("");
      notify(`Station renamed to "${newName}"`);
      loadKitchenMenu();
    } catch (err) { setStationError(err instanceof Error ? err.message : "Could not rename station."); }
  };

  const deleteStation = async (name: string) => {
    try {
      const res = await apiFetch<{ stations: string[] }>("/menu/stations", { method: "DELETE", token, body: { name } });
      setStationsList(res.stations);
      if (stationFilter === name) setStationFilter("all");
      setStationError("");
      notify(`Station "${name}" removed`);
      loadKitchenMenu();
    } catch (err) { setStationError(err instanceof Error ? err.message : "Could not delete station."); }
  };

  const toggle86 = async (item: { _id: string; name: string; isAvailable: boolean }) => {
    try {
      const res = await apiFetch<{ item: { _id: string; name: string; station: string; isAvailable: boolean } }>(
        `/menu/${item._id}`,
        { method: "PATCH", token, body: { isAvailable: !item.isAvailable } },
      );
      setMenuItems((cur) => cur.map((entry) => (entry._id === item._id ? res.item : entry)));
      notify(res.item.isAvailable ? `${item.name} back in stock` : `86'd: ${item.name} marked out of stock`);
      notify(res.item.isAvailable ? `${item.name} back in stock` : `86'd: ${item.name} marked out of stock`, async () => {
        try {
          const revert = await apiFetch<{ item: { _id: string; name: string; station: string; isAvailable: boolean } }>(
            `/menu/${item._id}`,
            { method: "PATCH", token, body: { isAvailable: item.isAvailable } },
          );
          setMenuItems((cur) => cur.map((entry) => (entry._id === item._id ? revert.item : entry)));
        } catch {
          // ignore
        }
      });
    } catch (err) {
      notify(err instanceof Error ? err.message : "Could not update item.");
    }
  };

  const stations = ["all", ...stationsList];
  const activeOrders = orders.filter((o) => o.status !== "Served");
  const visibleOrders = stationFilter === "all"
    ? activeOrders
    : activeOrders.filter((o) => (o.station || "hot-line").toLowerCase() === stationFilter || o.station === "multiple");
  const kitchenPagination = usePagination(visibleOrders, 10);

  const allDayItems = useMemo(() => {
    const counts = new Map<string, number>();
    for (const ord of visibleOrders) {
      for (const part of String(ord.items || "").split(",").map((s) => s.trim()).filter(Boolean)) {
        const m = /^(\d+)\s*[×x]\s*(.+)$/i.exec(part);
        const qty = m ? Number(m[1]) || 1 : 1;
        const name = (m ? m[2] : part).replace(/\([^)]*\)/g, "").trim();
        if (name) counts.set(name, (counts.get(name) || 0) + qty);
      }
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8);
  }, [visibleOrders]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (e.key === "Enter" && visibleOrders.length > 0) {
        e.preventDefault();
        progress(visibleOrders[visibleOrders.length - 1].id);
      } else if (/^[1-9]$/.test(e.key)) {
        const idx = Number(e.key) - 1;
        if (kitchenPagination.pagedItems[idx]) {
          e.preventDefault();
          progress(kitchenPagination.pagedItems[idx].id);
        }
      } else if (e.key.toLowerCase() === "h" && visibleOrders[0]?.apiId) {
        e.preventDefault();
        void apiFetch(`/orders/${visibleOrders[0].apiId}/hold`, {
          method: "PATCH",
          body: { held: !visibleOrders[0].heldForCourse },
        }).catch(() => undefined);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [visibleOrders, kitchenPagination.pagedItems]);

  const touchStartX = useRef<Record<string, number>>({});

  return (
    <div className="space-y-5">
      {allDayItems.length > 0 && (
        <section className="sticky top-[68px] z-10 flex flex-wrap items-center gap-2 rounded-xl border border-moss/25 bg-white/95 px-4 py-2.5 shadow-panel backdrop-blur">
          <b className="text-[10px] uppercase tracking-wider text-moss">All-Day Summary:</b>
          {allDayItems.map(([name, qty]) => (
            <span key={name} className="rounded-full bg-leaf px-2.5 py-0.5 text-[11px] font-bold text-moss">
              {qty}× {name}
            </span>
          ))}
          <span className="ml-auto hidden text-[10px] text-ink/45 xl:inline">
            Shortcuts: 1–9 bump card · Enter oldest · H hold/fire · Swipe right to advance
          </span>
        </section>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          {stations.map((st) => (
            <button
              key={st}
              onClick={() => setStationFilter(st)}
              className={`min-h-[44px] rounded-lg px-3.5 py-2 text-xs font-bold capitalize ${stationFilter === st ? "bg-ink text-white" : "bg-white text-ink/60"}`}
            >
              {st === "all" ? `All stations (${activeOrders.length})` : st}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canManageStations && (
            <button
              onClick={() => { setStationError(""); setRenamingStation(null); setStationMgrOpen(true); }}
              className="min-h-[44px] rounded-lg border border-ink/10 bg-white px-3.5 py-2 text-xs font-bold hover:bg-paper"
            >
              Manage stations
            </button>
          )}
          <button
            type="button"
            onClick={() => setHighContrast((hc) => !hc)}
            aria-pressed={highContrast}
            className={`min-h-[44px] rounded-lg border px-3.5 py-2 text-xs font-bold transition ${highContrast ? "border-ink bg-ink text-amber-300" : "border-ink/10 bg-white text-ink"}`}
          >
            {highContrast ? "High contrast: On" : "High contrast"}
          </button>
          <button
            onClick={() => {
              setMuted((m) => !m);
              if (muted) playOrderChime();
            }}
            className="min-h-[44px] rounded-lg border border-ink/10 bg-white px-3.5 py-2 text-xs font-bold"
          >
            {muted ? "Sound: Muted" : "Sound: On"}
          </button>
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {kitchenPagination.pagedItems.map((order) => {
          const agingColor = highContrast
            ? order.minutes >= 18
              ? "border-2 border-coral bg-ink text-white"
              : order.minutes >= 10
                ? "border-2 border-amber-400 bg-ink text-white"
                : "border-2 border-white/40 bg-ink text-white"
            : order.minutes >= 18
              ? "border-coral bg-orange-50/60"
              : order.minutes >= 10
                ? "border-amber-400 bg-amber-50/30"
                : "border-moss/25 bg-white";
          const timerBadge = highContrast
            ? order.minutes >= 18
              ? "text-coral animate-pulse font-extrabold"
              : order.minutes >= 10
                ? "text-amber-300 font-bold"
                : "text-emerald-300 font-bold"
            : order.minutes >= 18
              ? "text-coral animate-pulse font-extrabold"
              : order.minutes >= 10
                ? "text-amber-700"
                : "text-moss";
          return (
            <article
              key={order.id}
              onTouchStart={(e) => { touchStartX.current[order.id] = e.changedTouches[0]?.clientX || 0; }}
              onTouchEnd={(e) => {
                const startX = touchStartX.current[order.id] ?? 0;
                const endX = e.changedTouches[0]?.clientX || 0;
                if (endX - startX > 65) progress(order.id);
              }}
              className={`rounded-xl border p-4 shadow-panel ${agingColor}`}
            >
              <div className={`flex justify-between text-[10px] font-bold ${highContrast ? "text-white/80" : "text-ink/55"}`}>
                <span>{order.id} · {order.station || "hot-line"}</span>
                <span className={`flex items-center gap-1 ${timerBadge}`}>
                  <Clock3 size={12} />
                  {formatElapsedMinutes(order.minutes)}
                </span>
              </div>
              <div className="my-2 flex items-center justify-between gap-2">
                <b>{order.table}</b>
                <div className="flex items-center gap-1.5">
                  {order.heldForCourse && (
                    <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[9px] font-bold text-amber-800">
                      HOLD COURSE
                    </span>
                  )}
                  <span className={`rounded-full px-2 py-1 text-[9px] font-bold ${highContrast ? "bg-amber-300 text-ink" : "bg-orange-50 text-coral"}`}>
                    {order.status}
                  </span>
                </div>
              </div>
              <p className={`my-3 rounded-md p-2 text-xs ${highContrast ? "bg-white/10 text-white font-semibold" : "bg-paper text-ink/70"}`}>
                {order.items}
              </p>
              <div className="flex gap-2">
                {order.apiId && (
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await apiFetch(`/orders/${order.apiId}/hold`, {
                          method: "PATCH",
                          body: { held: !order.heldForCourse },
                        });
                      } catch {
                        // ignore
                      }
                    }}
                    className={`min-h-[44px] rounded-lg border px-3 py-2.5 text-[11px] font-bold transition ${order.heldForCourse ? "border-moss bg-leaf text-moss" : "border-amber-300 bg-amber-50 text-amber-800"}`}
                  >
                    {order.heldForCourse ? "Fire now" : "Hold"}
                  </button>
                )}
                <button
                  onClick={() => progress(order.id)}
                  className={`flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-lg py-2.5 text-xs font-bold ${highContrast ? "bg-amber-300 text-ink hover:bg-amber-200" : "bg-ink text-white"}`}
                >
                  <Check size={14} />
                  {order.status === "Ready" ? "Mark served" : order.status === "Preparing" ? "Mark ready" : "Start preparing"}
                </button>
              </div>
            </article>
          );
        })}
          {visibleOrders.length === 0 && (
            <div className="rounded-xl bg-white p-8 text-center text-xs text-ink/50 md:col-span-2 xl:col-span-3">
              All clear — no active tickets for this station.
            </div>
          )}
        </div>
        <div className="overflow-hidden rounded-xl bg-white shadow-panel">
          <PaginationBar
            page={kitchenPagination.page}
            totalPages={kitchenPagination.totalPages}
            totalItems={kitchenPagination.totalItems}
            pageSize={kitchenPagination.pageSize}
            onPageChange={kitchenPagination.setPage}
            onPageSizeChange={kitchenPagination.setPageSize}
          />
        </div>

        {menuItems.length > 0 && (
          <section className="rounded-xl border border-ink/5 bg-white p-4 shadow-panel">
            <h3 className="mb-3 mt-0 text-xs font-bold uppercase tracking-wider text-ink/55">Quick 86'd / Out-of-Stock Toggle</h3>
            <div className="flex flex-wrap gap-2">
              {menuItems.map((item) => (
                <button
                  key={item._id}
                  onClick={() => void toggle86(item)}
                  className={`rounded-full px-3 py-1.5 text-[11px] font-bold transition ${item.isAvailable ? "bg-leaf text-moss" : "bg-orange-100 text-coral line-through"}`}
                >
                  {item.name}
                </button>
              ))}
            </div>
          </section>
        )}
        {stationMgrOpen && (
          <div className="fixed inset-0 z-50 grid place-items-center bg-ink/55 p-4">
            <section className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl">
              <header className="mb-4 flex items-start justify-between">
                <div>
                  <p className="mb-1 text-[9px] font-bold tracking-[.15em] text-moss">KITCHEN DISPLAY</p>
                  <h2 className="m-0 font-display text-xl font-extrabold">Manage Pass &amp; Stations</h2>
                </div>
                <button onClick={() => setStationMgrOpen(false)} aria-label="Close"><X size={18} /></button>
              </header>
              <div className="flex gap-2">
                <input
                  value={newStationName}
                  onChange={(e) => setNewStationName(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter") void addStation(); }}
                  placeholder="New station (e.g. tandoor, cold-bar)"
                  className="flex-1 rounded-lg border border-ink/15 px-3 py-2 text-xs"
                />
                <button onClick={() => void addStation()} className="rounded-lg bg-ink px-3.5 py-2 text-xs font-bold text-white">Add</button>
              </div>
              {stationError && <p role="alert" className="mt-2 rounded-lg bg-orange-50 p-2.5 text-xs text-coral">{stationError}</p>}
              <div className="mt-4 max-h-60 space-y-2 overflow-y-auto">
                {stationsList.map((st) => (
                  <div key={st} className="flex items-center justify-between gap-2 rounded-lg border border-ink/10 px-3 py-2">
                    {renamingStation?.oldName === st ? (
                      <div className="flex flex-1 items-center gap-2">
                        <input
                          value={renamingStation.newName}
                          onChange={(e) => setRenamingStation({ ...renamingStation, newName: e.target.value })}
                          onKeyDown={(e) => { if (e.key === "Enter") void saveRenameStation(); }}
                          className="flex-1 rounded-md border border-ink/20 px-2 py-1 text-xs"
                          autoFocus
                        />
                        <button onClick={() => void saveRenameStation()} className="rounded-md bg-moss px-2.5 py-1 text-[10px] font-bold text-white">Save</button>
                        <button onClick={() => setRenamingStation(null)} className="rounded-md border border-ink/15 px-2 py-1 text-[10px] font-bold">Cancel</button>
                      </div>
                    ) : (
                      <>
                        <span className="text-xs font-semibold capitalize">{st}</span>
                        <div className="flex items-center gap-1.5">
                          <button onClick={() => setRenamingStation({ oldName: st, newName: st })} className="rounded-md border border-ink/10 px-2 py-1 text-[10px] font-bold hover:bg-paper">Rename</button>
                          <button
                            onClick={() => void deleteStation(st)}
                            disabled={stationsList.length <= 1}
                            className="rounded-md border border-ink/10 px-2 py-1 text-[10px] font-bold text-coral hover:bg-orange-50 disabled:opacity-30"
                          >
                            Remove
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                ))}
              </div>
              <p className="mb-0 mt-3 text-[10px] text-ink/50">Renaming or removing a station automatically updates menu items assigned to it.</p>
            </section>
          </div>
        )}
      </div>
      );
            }

      function OrderList({
        orders,
        progress,
        onRefresh,
        assignedFloors = [],
        assignedTableIds = [],
            }: {
        orders: Order[];
              progress: (id: string) => void;
              onRefresh?: () => void;
      assignedFloors?: string[];
      assignedTableIds?: string[];
            }) {
                const [filter, setFilter] = useState<"all" | "active" | "completed">("all");
                const hasOwnAssignments = assignedFloors.length > 0 || assignedTableIds.length > 0;
      const [showAllTables, setShowAllTables] = useState(false);
      const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
                const selectedOrder = orders.find((o) => o.id === selectedOrderId) || null;
                const visible = orders.filter((o) => {
                  const statusOk =
      filter === "active" ? o.status !== "Served" : filter === "completed" ? o.status === "Served" : true;
      if (!statusOk) return false;
      if (!hasOwnAssignments || showAllTables) return true;
      return (
      (o.tableApiId && assignedTableIds.includes(o.tableApiId)) ||
                    (o.tableFloor && assignedFloors.some((f) => f.toLowerCase() === o.tableFloor!.toLowerCase()))
      );
                });
      const orderPagination = usePagination(visible, 10);
      return (
      <section className="overflow-hidden rounded-xl border border-ink/5 bg-white shadow-panel">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink/5 p-4">
          <div className="flex gap-2">
            <button
              onClick={() => setFilter("all")}
              className={`rounded-md px-3 py-2 text-xs font-bold ${filter === "all" ? "bg-ink text-white" : "text-ink/55 hover:bg-paper"}`}
            >
              All <span className="ml-1 text-citrus">{orders.length}</span>
            </button>
            <button
              onClick={() => setFilter("active")}
              className={`rounded-md px-3 py-2 text-xs font-semibold ${filter === "active" ? "bg-ink text-white" : "text-ink/55 hover:bg-paper"}`}
            >
              Active
            </button>
            <button
              onClick={() => setFilter("completed")}
              className={`rounded-md px-3 py-2 text-xs font-semibold ${filter === "completed" ? "bg-ink text-white" : "text-ink/55 hover:bg-paper"}`}
            >
              Completed
            </button>
            {hasOwnAssignments && (
              <button
                onClick={() => setShowAllTables((v) => !v)}
                className={`rounded-md border px-3 py-2 text-xs font-bold ${!showAllTables
                  ? "border-moss bg-leaf text-moss"
                  : "border-ink/15 text-ink/65 hover:bg-paper"
                  }`}
              >
                {showAllTables ? "My tables" : "My tables · Show all"}
              </button>
            )}
          </div>
          {onRefresh && (
            <button
              onClick={onRefresh}
              className="flex items-center gap-2 rounded-md border border-ink/10 px-3 py-2 text-xs font-semibold hover:bg-paper"
            >
              Refresh
            </button>
          )}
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
              {orderPagination.pagedItems.map((order) => (
                <tr
                  key={order.id}
                  onClick={() => setSelectedOrderId(order.id)}
                  className="cursor-pointer transition hover:bg-paper/70"
                >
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
                  <td className="px-4 py-4 text-ink/55">{formatElapsedMinutes(order.minutes)}</td>
                  <td className="px-4 py-4">
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedOrderId(order.id);
                      }}
                      aria-label={`View ${order.id} details`}
                      className="rounded-md p-1 hover:bg-paper"
                    >
                      <ChevronRight size={16} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <PaginationBar
          page={orderPagination.page}
          totalPages={orderPagination.totalPages}
          totalItems={orderPagination.totalItems}
          pageSize={orderPagination.pageSize}
          onPageChange={orderPagination.setPage}
          onPageSizeChange={orderPagination.setPageSize}
        />
        {selectedOrder && (
          <div className="fixed inset-0 z-50 grid place-items-center bg-ink/55 p-4">
            <section className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl sm:p-6">
              <header className="flex items-start justify-between gap-3 border-b border-ink/10 pb-3">
                <div>
                  <p className="mb-1 text-[9px] font-bold tracking-[.15em] text-moss">ORDER DETAILS</p>
                  <h2 className="m-0 font-display text-xl font-extrabold">{selectedOrder.id}</h2>
                  <p className="mb-0 mt-0.5 text-xs text-ink/55">
                    {selectedOrder.table} · {selectedOrder.station || "hot-line"} · {formatElapsedMinutes(selectedOrder.minutes)} ago
                  </p>
                </div>
                <button onClick={() => setSelectedOrderId(null)} aria-label="Close"><X size={18} /></button>
              </header>

              <div className="my-4 space-y-2.5">
                {selectedOrder.rawItems && selectedOrder.rawItems.length > 0 ? (
                  selectedOrder.rawItems.map((item, idx) => (
                    <div key={idx} className="rounded-lg bg-paper p-3 text-xs">
                      <div className="flex items-start justify-between gap-2">
                        <b>{item.quantity}× {item.name}</b>
                        <b>{inr(item.quantity * Number(item.unitPrice || 0))}</b>
                      </div>
                      {item.options && item.options.length > 0 && (
                        <p className="mb-0 mt-1 text-[10px] text-ink/60">
                          {item.options.map((o) => `${o.name}${o.priceDelta > 0 ? ` (+${inr(o.priceDelta)})` : ""}`).join(", ")}
                        </p>
                      )}
                      {item.notes && (
                        <p className="mb-0 mt-1 text-[10px] italic text-ink/55">Note: {item.notes}</p>
                      )}
                    </div>
                  ))
                ) : (
                  <p className="rounded-lg bg-paper p-3 text-xs text-ink/65">{selectedOrder.items}</p>
                )}
              </div>

              <div className="space-y-1.5 border-t border-ink/10 pt-3 text-xs">
                {selectedOrder.subtotal !== undefined && (
                  <div className="flex justify-between text-ink/60"><span>Subtotal</span><span>{inr(selectedOrder.subtotal)}</span></div>
                )}
                {Boolean(selectedOrder.tax) && (
                  <div className="flex justify-between text-ink/60"><span>Tax</span><span>{inr(selectedOrder.tax || 0)}</span></div>
                )}
                {Boolean(selectedOrder.tip) && (
                  <div className="flex justify-between text-ink/60"><span>Tip</span><span>{inr(selectedOrder.tip || 0)}</span></div>
                )}
                <div className="flex justify-between pt-1 text-sm font-extrabold">
                  <span>Total</span>
                  <span>{inr(selectedOrder.amount)}</span>
                </div>
                {selectedOrder.paymentStatus && (
                  <p className="mb-0 pt-1 text-[10px] text-ink/55">
                    Payment: <b className="uppercase">{selectedOrder.paymentStatus}</b>
                    {selectedOrder.paymentMethod ? ` (${selectedOrder.paymentMethod})` : ""}
                  </p>
                )}
              </div>

              <footer className="mt-5 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const win = window.open("", "_blank", "width=380,height=600");
                    if (!win) return;
                    const linesHtml = (selectedOrder.rawItems || [])
                      .map(
                        (i) =>
                          `<div style="margin:6px 0;"><b>${i.quantity}x ${i.name}</b>${i.options?.length ? `<div style="font-size:11px;color:#555;">${i.options.map((o) => o.name).join(", ")}</div>` : ""
                          }${i.notes ? `<div style="font-size:11px;font-style:italic;">Note: ${i.notes}</div>` : ""}</div>`,
                      )
                      .join("");
                    win.document.write(
                      `<html><body style="font-family:monospace;padding:16px;"><h3 style="margin:0;">KOT · ${selectedOrder.id}</h3><p style="margin:4px 0;">${selectedOrder.table} · ${selectedOrder.station || "hot-line"}</p><p style="margin:4px 0;font-size:11px;">${new Date().toLocaleString()}</p><hr/>${linesHtml || `<p>${selectedOrder.items}</p>`}<hr/><p><b>Total: ${inr(selectedOrder.amount)}</b></p></body></html>`,
                    );
                    win.document.close();
                    win.print();
                  }}
                  className="rounded-lg border border-ink/15 px-3.5 py-2.5 text-xs font-bold hover:bg-paper"
                >
                  Print KOT
                </button>
                {selectedOrder.status !== "Served" && (
                  <button
                    onClick={() => progress(selectedOrder.id)}
                    className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-ink py-2.5 text-xs font-bold text-white"
                  >
                    <Check size={14} />
                    {selectedOrder.status === "Ready"
                      ? "Mark served"
                      : selectedOrder.status === "Preparing"
                        ? "Mark ready"
                        : "Start preparing"}
                  </button>
                )}
                <button
                  onClick={() => setSelectedOrderId(null)}
                  className="rounded-lg border border-ink/15 px-4 py-2.5 text-xs font-bold"
                >
                  Close
                </button>
              </footer>
            </section>
          </div>
        )}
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
        onSuccess,
        notify,
              }: {
        onSuccess: () => void;
                notify: (message: string) => void;
              }) {
                const {setLanguage} = useLanguage();
      const [role, setRole] = useState("Restaurant admin");
      const [busy, setBusy] = useState(false);
      const [error, setError] = useState("");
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
                      user: {id ?: string; role?: string; preferredLanguage?: "en" | "hi" | "kn" };
      restaurant: {slug: string };
                    }>("/auth/login", body);
      setLanguage(result.user.preferredLanguage || "en");
      if (result.user.role) localStorage.setItem("websone-role", result.user.role);
      if (result.user.id) localStorage.setItem("websone-user-id", result.user.id);
      localStorage.setItem("websone-last-workspace", result.restaurant.slug);
      localStorage.setItem(
      "websone-workspaces",
      JSON.stringify([
      ...new Set([...savedWorkspaces, result.restaurant.slug]),
      ]),
      );
      notify("Signed in to your workspace");
      onSuccess();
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
      <div className="grid min-h-screen place-items-center bg-paper p-4">
        <section className="relative grid max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-2xl bg-white shadow-2xl md:grid-cols-2">
          <div className="hidden flex-col justify-between bg-ink p-8 text-white md:flex">
            <div>
              <div className="text-xs font-bold tracking-[.18em] text-citrus">
                SURAJ LABS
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
              Welcome back
            </h2>
            <p className="mb-5 text-xs text-ink/55">
              Sign in to your restaurant workspace.
            </p>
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
              <PasswordInput
                value={password}
                onChange={setPassword}
                autoComplete="current-password"
                placeholder="Enter your password"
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
              {busy ? "Please wait…" : "Continue to workspace"}{" "}
              {!busy && <ArrowRight size={15} />}
            </button>
            <p className="mt-5 text-center text-[10px] leading-4 text-ink/50">
              Access is restricted to workspaces provisioned by your Platform Admin.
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

      function WifiSettingsCard({notify}: {notify: (text: string) => void }) {
                const [ssid, setSsid] = useState("");
      const [password, setPassword] = useState("");
      const [saving, setSaving] = useState(false);

                useEffect(() => {
        apiFetch<{ settings: { wifiSsid: string; wifiPassword: string } }>("/hotel/settings")
          .then((res) => {
            setSsid(res.settings.wifiSsid || "");
            setPassword(res.settings.wifiPassword || "");
          })
          .catch(() => { });
                }, []);

                const saveWifi = async (e: React.FormEvent) => {
        e.preventDefault();
      setSaving(true);
      try {
        await apiFetch("/hotel/settings", {
          method: "PATCH",
          body: { wifiSsid: ssid.trim(), wifiPassword: password.trim() },
        });
      notify("Guest Wi-Fi details saved");
                  } catch (err) {
        notify(err instanceof Error ? err.message : "Could not save Wi-Fi settings");
                  } finally {
        setSaving(false);
                  }
                };

      return (
      <form onSubmit={(e) => void saveWifi(e)} className="mt-4 space-y-2.5 border-t border-ink/10 pt-4">
        <b className="block text-xs">Guest Wi-Fi setup (shown on table QR menu)</b>
        <div className="grid gap-2 sm:grid-cols-2">
          <input
            value={ssid}
            onChange={(e) => setSsid(e.target.value)}
            placeholder="Wi-Fi network name (SSID)"
            className="rounded-lg border border-ink/15 px-3 py-2 text-xs"
          />
          <input
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Wi-Fi password"
            className="rounded-lg border border-ink/15 px-3 py-2 text-xs"
          />
        </div>
        <button
          type="submit"
          disabled={saving}
          className="rounded-lg bg-ink px-4 py-2 text-xs font-bold text-white disabled:opacity-50"
        >
          {saving ? "Saving…" : "Save Wi-Fi"}
        </button>
      </form>
      );
              }
