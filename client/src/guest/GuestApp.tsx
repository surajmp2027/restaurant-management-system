import { useEffect, useMemo, useState } from "react";
import {
  ArrowRight,
  Bell,
  Check,
  ChevronDown,
  ChevronRight,
  Clock3,
  Coffee,
  CreditCard,
  KeyRound,
  Moon,
  Plus,
  Search,
  Sparkles,
  Star,
  Sun,
  Wifi,
  X,
} from "lucide-react";
import { io } from "socket.io-client";
import { API_BASE_URL, apiFetch } from "../api";
import { smartSearchMenu } from "../lib/smart-search";
import { enablePushNotifications } from "../push";
import { useLanguage } from "../i18n";
import { useTheme } from "../theme";

type MenuOption = { name: string; choices: { name: string; priceDelta: number }[] };
type MenuItem = {
  _id: string;
  name: string;
  description: string;
  category: string;
  price: number;
  effectivePrice?: number;
  isHappyHour?: boolean;
  isCombo?: boolean;
  prepMinutes?: number;
  options?: MenuOption[];
  dietary: string[];
  allergens: string[];
  spiceLevel: string;
  portion: string;
  station: string;
  imageUrl?: string;
};
type SharedCartItem = {
  guestId: string;
  guestName: string;
  itemId: string;
  name: string;
  quantity: number;
  unitPrice: number;
  options: { name: string; priceDelta: number }[];
  notes: string;
};
type TableInfo = { id: string; label: string; seats: number; pinRequired?: boolean };
type PublicRestaurant = {
  name: string;
  settings: { wifiSsid?: string; wifiPassword?: string; currency?: string };
};
type GuestOrder = {
  id: string;
  orderNumber: string;
  status: string;
  station?: string;
  estimatedMinutes?: number;
  subtotal?: number;
  tax?: number;
  tip?: number;
  total: number;
  createdAt?: string;
};
type GameSession = {
  id: string;
  status: string;
  fromTableId: string;
  toTableId: string;
  questionIndex: number;
  questionCount: number;
  question: { prompt: string; choices: string[] } | null;
  scores: { from: number; to: number };
};

export default function GuestApp() {
  const { language, setLanguage, languageNames, t } = useLanguage();
  const { theme, toggleTheme } = useTheme();
  const tableCode = window.location.pathname.split("/").filter(Boolean).pop() || "";
  const [restaurant, setRestaurant] = useState<PublicRestaurant | null>(null);
  const [table, setTable] = useState<TableInfo | null>(null);
  const [menu, setMenu] = useState<MenuItem[]>([]);
  const [orders, setOrders] = useState<GuestOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [category, setCategory] = useState("All");
  const [menuSearch, setMenuSearch] = useState("");
  const [pinToken, setPinToken] = useState(() => sessionStorage.getItem(`websone-pin-${tableCode}`) || "");
  const [pinModalOpen, setPinModalOpen] = useState(false);
  const [pinInput, setPinInput] = useState("");
  const [pinError, setPinError] = useState("");
  const [pinBusy, setPinBusy] = useState(false);
  const [cartLines, setCartLines] = useState<{ key: string; itemId: string; options: { name: string; priceDelta: number }[]; quantity: number }[]>([]);
  const [activeTab, setActiveTab] = useState<"Menu" | "Rewards" | "Games">(
    "Menu",
  );
  const [showBill, setShowBill] = useState(false);
  const [confirmOrder, setConfirmOrder] = useState(false);
  const [incomingInvite, setIncomingInvite] = useState<{
    id: string;
    fromLabel: string;
  } | null>(null);
  const [game, setGame] = useState<GameSession | null>(null);
  const [notice, setNotice] = useState("");
  const [tip, setTip] = useState(0);
  const [splitCount, setSplitCount] = useState(1);
  const [splitByItemIds, setSplitByItemIds] = useState<string[]>([]);
  const [sharedCart, setSharedCart] = useState<SharedCartItem[]>([]);
  const [recommendations, setRecommendations] = useState<MenuItem[]>([]);
  const [selectedOptions, setSelectedOptions] = useState<Record<string, { name: string; priceDelta: number }[]>>({});
  const [optionItem, setOptionItem] = useState<MenuItem | null>(null);
  const [guestId] = useState(() => localStorage.getItem("websone-guest-id") || (() => { const id = `g_${Math.random().toString(36).slice(2, 10)}`; localStorage.setItem("websone-guest-id", id); return id; })());
  const [payingOnline, setPayingOnline] = useState(false);
  const [isOffline, setIsOffline] = useState(() => (typeof navigator !== "undefined" ? !navigator.onLine : false));
  const [reconnecting, setReconnecting] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState("");
  const [reviewSubmitting, setReviewSubmitting] = useState(false);
  const [reviewSubmitted, setReviewSubmitted] = useState(false);

  const notify = (text: string) => {
    setNotice(text);
    window.setTimeout(() => setNotice(""), 2800);
  };
  const loadTableData = () => {
    apiFetch<{
      restaurant: PublicRestaurant;
      table: TableInfo;
      menu: MenuItem[];
      sharedCart?: SharedCartItem[];
      recommendations?: MenuItem[];
    }>(`/public/tables/${encodeURIComponent(tableCode)}`)
      .then(({ restaurant: venue, table: scannedTable, menu: items, sharedCart: sCart, recommendations: recs }) => {
        setRestaurant(venue);
        setTable(scannedTable);
        setMenu(items);
        setSharedCart(sCart || []);
        setRecommendations(recs || []);
        setLoadError("");
      })
      .catch((requestError) =>
        setLoadError(
          requestError instanceof Error
            ? requestError.message
            : "This table QR code could not be verified.",
        ),
      )
      .finally(() => setLoading(false));
  };
  useEffect(() => { loadTableData(); }, [tableCode]);

  useEffect(() => {
    if (!table || !tableCode) return;
    void loadOrders();
    const socket = io(API_BASE_URL.replace(/\/api\/?$/, ""), {
      auth: { tableCode },
      transports: ["websocket", "polling"],
    });
    socket.on(
      "order:updated",
      (event: { id?: string; orderNumber?: string; status?: string }) => {
        setOrders((current) =>
          current.map((order) =>
            order.id === event.id || order.orderNumber === event.orderNumber
              ? { ...order, status: event.status || order.status }
              : order,
          ),
        );
        notify(`Order update: ${String(event.status || "changed")}`);
      },
    );
    socket.on("game:invite", (invite: { id: string; fromLabel: string }) =>
      setIncomingInvite(invite),
    );
    socket.on("game:updated", (update: GameSession) => {
      setGame(update);
      setIncomingInvite(null);
    });
    socket.on("table:help:received", () =>
      notify("Your waiter has been notified."),
    );
    const onOnline = () => setIsOffline(false);
    const onOffline = () => setIsOffline(true);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    socket.on("connect", () => setReconnecting(false));
    socket.on("disconnect", () => setReconnecting(true));
    socket.on("connect_error", () => setReconnecting(true));
    socket.on("cart:updated", (updatedCart: SharedCartItem[]) => setSharedCart(updatedCart));
    socket.on("menu:updated", () => loadTableData());
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      socket.disconnect();
    };
  }, [table, tableCode]);

  const loadOrders = async () => {
    try {
      setOrders(
        (
          await apiFetch<{ orders: GuestOrder[] }>(
            `/public/tables/${encodeURIComponent(tableCode)}/orders`,
          )
        ).orders,
      );
    } catch {
      setOrders([]);
    }
  };
  const categoryMenu = menu.filter(
    (item) => category === "All" || item.category === category,
  );
  const { exactMatches: visibleMenu, suggestions: searchSuggestions } = useMemo(
    () => smartSearchMenu(categoryMenu, menuSearch),
    [categoryMenu, menuSearch],
  );
  const cartKey = (itemId: string, opts: { name: string; priceDelta: number }[]) =>
    `${itemId}::${[...opts].map((o) => o.name).sort().join("|")}`;
  const itemCartQty = (itemId: string) =>
    cartLines.filter((l) => l.itemId === itemId).reduce((s, l) => s + l.quantity, 0);
  const addCartLine = (item: MenuItem, opts: { name: string; priceDelta: number }[], delta = 1) => {
    const key = cartKey(item._id, opts);
    setCartLines((cur) => {
      const idx = cur.findIndex((l) => l.key === key);
      if (idx >= 0) {
        const nextQty = cur[idx].quantity + delta;
        return nextQty <= 0 ? cur.filter((l) => l.key !== key) : cur.map((l, i) => (i === idx ? { ...l, quantity: nextQty } : l));
      }
      return delta > 0 ? [...cur, { key, itemId: item._id, options: opts, quantity: delta }] : cur;
    });
  };
  const adjustCartLine = (key: string, delta: number) => {
    setCartLines((cur) =>
      cur
        .map((l) => (l.key === key ? { ...l, quantity: l.quantity + delta } : l))
        .filter((l) => l.quantity > 0),
    );
  };
  const count = cartLines.reduce((sum, l) => sum + l.quantity, 0);
  const itemPrice = (item: MenuItem, opts = selectedOptions[item._id] || []) => {
    const base = item.effectivePrice ?? item.price;
    const delta = opts.reduce((s, o) => s + (o.priceDelta || 0), 0);
    return base + delta;
  };
  const subtotal = useMemo(
    () =>
      cartLines.reduce((sum, line) => {
        const item = menu.find((m) => m._id === line.itemId);
        return item ? sum + itemPrice(item, line.options) * line.quantity : sum;
      }, 0),
    [cartLines, menu],
  );
  const openOrders = orders.filter(
    (order) => order.status !== "cancelled" && order.status !== "paid",
  );
  const billSubtotal = openOrders.reduce(
    (sum, order) => sum + (order.subtotal ?? order.total),
    0,
  );
  const taxEstimate = openOrders.reduce(
    (sum, order) => sum + (order.tax ?? 0),
    0,
  );
  const tipTotal = openOrders.reduce((sum, order) => sum + (order.tip ?? 0), 0);

  const verifyTablePin = async (e: React.FormEvent) => {
    e.preventDefault();
    setPinBusy(true);
    setPinError("");
    try {
      const res = await apiFetch<{ ok: boolean; pinToken: string }>(
        `/public/tables/${encodeURIComponent(tableCode)}/verify-pin`,
        { method: "POST", body: { pin: pinInput.trim() } },
      );
      if (res.pinToken) {
        sessionStorage.setItem(`websone-pin-${tableCode}`, res.pinToken);
        setPinToken(res.pinToken);
      }
      setPinModalOpen(false);
      setPinInput("");
      notify("Table verified! You can place your order now.");
    } catch (err) {
      setPinError(err instanceof Error ? err.message : "Invalid table PIN.");
    } finally {
      setPinBusy(false);
    }
  };

  const submitOrder = async () => {
    if (table?.pinRequired && !pinToken) {
      setPinModalOpen(true);
      return;
    }
    try {
      const items = cartLines
        .filter((l) => l.quantity > 0)
        .map((l) => ({ itemId: l.itemId, quantity: l.quantity, options: l.options }));
      const result = await apiFetch<{ order: GuestOrder }>(
        "/public/tables/" + encodeURIComponent(tableCode) + "/orders",
        { method: "POST", body: { items, tip, pinToken } },
      );
      setOrders((current) => [result.order, ...current]);
      setCartLines([]);
      setConfirmOrder(false);
      setTip(0);
      notify(`${result.order.orderNumber} sent to the kitchen`);
    } catch (requestError) {
      const msg = requestError instanceof Error ? requestError.message : "Order could not be sent.";
      if (msg.toLowerCase().includes("pin")) {
        sessionStorage.removeItem(`websone-pin-${tableCode}`);
        setPinToken("");
        setPinModalOpen(true);
      }
      notify(msg);
    }
  };
  const syncSharedItem = async (item: MenuItem, quantity: number) => {
    try {
      const res = await apiFetch<{ sharedCart: SharedCartItem[] }>(
        `/public/tables/${encodeURIComponent(tableCode)}/cart`,
        {
          method: "POST",
          body: { guestId, guestName: "Table guest", itemId: item._id, quantity, options: selectedOptions[item._id] || [], pinToken },
        },
      );
      setSharedCart(res.sharedCart);
    } catch { /* ignore */ }
  };
  const submitSharedOrder = async () => {
    if (!sharedCart.length) return;
    if (table?.pinRequired && !pinToken) {
      setPinModalOpen(true);
      return;
    }
    try {
      const items = sharedCart.map((c) => ({ itemId: c.itemId, quantity: c.quantity, options: c.options || [], notes: c.notes || "" }));
      const result = await apiFetch<{ order: GuestOrder }>(
        `/public/tables/${encodeURIComponent(tableCode)}/orders`,
        { method: "POST", body: { items, tip, clearSharedCart: true, pinToken } },
      );
      setOrders((cur) => [result.order, ...cur]);
      setSharedCart([]);
      notify(`Group order ${result.order.orderNumber} sent!`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not send group order.";
      if (msg.toLowerCase().includes("pin")) {
        sessionStorage.removeItem(`websone-pin-${tableCode}`);
        setPinToken("");
        setPinModalOpen(true);
      }
      notify(msg);
    }
  };
  const payOnline = async () => {
    const selectedTotal = splitByItemIds.length
      ? openOrders.filter((o) => splitByItemIds.includes(o.id)).reduce((s, o) => s + o.total, 0)
      : Math.ceil((billSubtotal + taxEstimate + tipTotal) / splitCount);
    setPayingOnline(true);
    try {
      const init = await apiFetch<{ provider: string; orderId: string; amount: number; verificationToken?: string }>(
        `/public/tables/${encodeURIComponent(tableCode)}/checkout`,
        { method: "POST", body: { amount: selectedTotal } },
      );
      await apiFetch(`/public/tables/${encodeURIComponent(tableCode)}/checkout/verify`, {
        method: "POST",
        body: {
          provider: init.provider,
          orderId: init.orderId,
          paymentId: `pay_${Date.now()}`,
          verificationToken: init.verificationToken,
          splitMode: splitByItemIds.length ? "by-item" : splitCount > 1 ? "equal" : "full",
        },
      });
      notify("Payment verified and table settled!");
      await loadOrders();
      setShowBill(false);
    } catch (err) {
      notify(err instanceof Error ? err.message : "Online checkout failed.");
    } finally {
      setPayingOnline(false);
    }
  };
  const callWaiter = async () => {
    try {
      await apiFetch(
        `/public/tables/${encodeURIComponent(tableCode)}/call-staff`,
        { method: "POST", body: {} },
      );
      notify("Your waiter has been notified.");
    } catch (requestError) {
      notify(
        requestError instanceof Error
          ? requestError.message
          : "Could not reach your waiter.",
      );
    }
  };
  const requestPush = async () => {
    try {
      await enablePushNotifications(
        `/public/tables/${encodeURIComponent(tableCode)}/push-subscriptions`,
      );
      notify("Ready-order notifications enabled.");
    } catch (requestError) {
      notify(
        requestError instanceof Error
          ? requestError.message
          : "Could not enable notifications.",
      );
    }
  };
  const inviteTable = async (targetTableId: string, targetLabel: string) => {
    if (!targetTableId && !targetLabel.trim()) {
      notify("Select or enter a table number to invite.");
      return;
    }
    try {
      await apiFetch(
        `/public/tables/${encodeURIComponent(tableCode)}/games/invites`,
        {
          method: "POST",
          body: targetTableId ? { targetTableId } : { targetLabel: targetLabel.trim() },
        },
      );
      notify("Trivia invite sent to the other table.");
    } catch (requestError) {
      notify(
        requestError instanceof Error
          ? requestError.message
          : "Invite could not be sent.",
      );
    }
  };
  const respondInvite = async (accept: boolean) => {
    if (!incomingInvite) return;
    try {
      const result = await apiFetch<{ session: GameSession }>(
        `/public/tables/${encodeURIComponent(tableCode)}/games/${incomingInvite.id}/respond`,
        { method: "POST", body: { accept } },
      );
      setGame(result.session);
      setIncomingInvite(null);
    } catch (requestError) {
      notify(
        requestError instanceof Error
          ? requestError.message
          : "Invitation expired.",
      );
      setIncomingInvite(null);
    }
  };
  const answerQuestion = async (choice: number) => {
    if (!game) return;
    try {
      const result = await apiFetch<{ correct: boolean; session: GameSession }>(
        `/public/tables/${encodeURIComponent(tableCode)}/games/${game.id}/answer`,
        { method: "POST", body: { choice } },
      );
      setGame(result.session);
      notify(result.correct ? "Correct answer!" : "Answer sent.");
    } catch (requestError) {
      notify(
        requestError instanceof Error
          ? requestError.message
          : "Answer could not be sent.",
      );
    }
  };
  const requestCash = async () => {
    try {
      await apiFetch(
        `/public/tables/${encodeURIComponent(tableCode)}/cash-request`,
        { method: "POST", body: {} },
      );
      notify("Your server has been asked to collect cash.");
      await loadOrders();
    } catch (requestError) {
      notify(
        requestError instanceof Error
          ? requestError.message
          : "Cash request could not be sent.",
      );
    }
  };
  const submitReview = async (rating: number, comment = ""): Promise<boolean> => {
    setReviewSubmitting(true);
    try {
      await apiFetch(
        `/public/tables/${encodeURIComponent(tableCode)}/reviews`,
        { method: "POST", body: { rating, comment } },
      );
      notify("Thank you for sharing your feedback.");
      return true;
    } catch (requestError) {
      notify(
        requestError instanceof Error
          ? requestError.message
          : "Review could not be sent.",
      );
      return false;
    } finally {
      setReviewSubmitting(false);
    }
  };

  if (loading)
    return (
      <GuestState
        title="Opening your table"
        detail="Checking this QR code with the restaurant…"
      />
    );
  if (!restaurant || !table || loadError)
    return (
      <GuestState
        title="This table link isn’t active"
        detail={loadError || "Ask your server for the correct table QR code."}
      />
    );

  if (showBill)
    return (
      <div className="min-h-screen bg-paper px-4 pb-10 text-ink">
        <header className="mx-auto flex max-w-xl items-center justify-between gap-2 py-5">
          <b className="min-w-0 truncate font-display text-lg">{restaurant.name}</b>
          <button
            onClick={() => setShowBill(false)}
            className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-white px-3 py-2 text-xs font-bold"
          >
            <span>{table.label}</span> <ChevronDown size={13} />
          </button>
        </header>
      {(isOffline || reconnecting) && (
        <div role="status" className="bg-amber-50 px-4 py-2 text-center text-[11px] font-bold text-amber-800 border-b border-amber-200">
          {isOffline ? "You are offline — showing cached menu. Reconnecting when network returns…" : "Weak connection · Reconnecting to live kitchen updates…"}
        </div>
      )}
        <main className="mx-auto max-w-xl">
          <button
            className="mb-6 text-xs font-bold text-moss"
            onClick={() => setShowBill(false)}
          >
            ← Back to menu
          </button>
          <p className="text-[10px] font-bold tracking-[.15em] text-moss">
            YOUR TABLE
          </p>
          <h1 className="mt-2 font-display text-3xl font-extrabold">
            Bill & payment
          </h1>
          <p className="text-sm text-ink/55">
            Review your open orders, add a tip and split the total.
          </p>
          <section className="mt-6 rounded-xl bg-white p-5">
            {openOrders.map((order) => {
              const checked = splitByItemIds.includes(order.id);
              return (
                <label
                  key={order.id}
                  className="flex cursor-pointer items-center justify-between border-b border-ink/5 py-3 text-xs"
                >
                  <span className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setSplitByItemIds((cur) =>
                          cur.includes(order.id) ? cur.filter((id) => id !== order.id) : [...cur, order.id],
                        )
                      }
                    />
                    <span>
                      <b className="block">{order.orderNumber}</b>
                      <small className="mt-1 block text-ink/45">{order.status}</small>
                    </span>
                  </span>
                  <b>{formatMoney(order.total)}</b>
                </label>
              );
            })}
            <BillLine
              label="Food & drinks"
              amount={formatMoney(billSubtotal)}
            />
            <BillLine label="Tax" amount={formatMoney(taxEstimate)} />
            <BillLine label="Tips" amount={formatMoney(tipTotal)} />
            <div className="my-3 border-t border-ink/10 pt-3">
              <b className="text-xs">Split this bill</b>
              <div className="mt-2 flex gap-2">
                {[1, 2, 3, 4].map((share) => (
                  <button
                    key={share}
                    onClick={() => setSplitCount(share)}
                    className={`rounded-md px-3 py-2 text-[10px] font-bold ${splitCount === share ? "bg-ink text-white" : "bg-paper"}`}
                  >
                    {share === 1 ? "All" : `${share} ways`}
                  </button>
                ))}
              </div>
            </div>
            <div className="mt-3 flex justify-between border-t border-ink/10 pt-4">
              <b>Total due</b>
              <b>{formatMoney(billSubtotal + taxEstimate + tipTotal)}</b>
            </div>
            {splitCount > 1 && (
              <small className="mt-2 block text-right text-ink/50">
                Per share ·{" "}
                {formatMoney(
                  Math.ceil(
                    (billSubtotal + taxEstimate + tipTotal) / splitCount,
                  ),
                )}
              </small>
            )}
          </section>
          <section className="mt-5 rounded-xl bg-white p-4">
            <b className="text-xs">Leave a tip</b>
            <div className="mt-3 flex gap-2">
              {[0, 5, 10, 15].map((rate) => (
                <button
                  key={rate}
                  onClick={() =>
                    setTip(Math.round((billSubtotal * rate) / 100))
                  }
                  className={`rounded-md px-3 py-2 text-[10px] font-bold ${tip === Math.round((billSubtotal * rate) / 100) ? "bg-leaf text-moss" : "bg-paper"}`}
                >
                  {rate ? `${rate}%` : "No tip"}
                </button>
              ))}
            </div>
          </section>
          <div className="mt-5 space-y-2">
            <button
              disabled={payingOnline || openOrders.length === 0}
              onClick={() => void payOnline()}
              className="flex w-full items-center justify-between rounded-lg border border-moss/30 bg-leaf/60 p-4 text-xs font-bold text-moss disabled:opacity-50"
            >
              <span className="flex items-center gap-2">
                <CreditCard size={16} />
                {payingOnline ? "Processing UPI / Razorpay…" : "Pay online (UPI / Razorpay)"}
              </span>
              <ChevronRight size={15} />
            </button>
            <button
              onClick={() => void requestCash()}
              className="flex w-full items-center justify-between rounded-lg bg-ink p-4 text-xs font-bold text-white"
            >
              <span>Ask staff to collect cash</span>
              <ArrowRight size={15} />
            </button>
            <button
              onClick={() => {
                const lines = [
                  `${restaurant.name} — ${table.label}`,
                  `Date: ${new Date().toLocaleString()}`,
                  `--------------------------------`,
                  ...orders.map((o) => `${o.orderNumber} (${o.status}): ${formatMoney(o.total)}`),
                  `--------------------------------`,
                  `Subtotal: ${formatMoney(billSubtotal)}`,
                  `Tax: ${formatMoney(taxEstimate)}`,
                  `Tips: ${formatMoney(tipTotal)}`,
                  `Total: ${formatMoney(billSubtotal + taxEstimate + tipTotal)}`,
                ].join("\n");
                const blob = new Blob([lines], { type: "text/plain;charset=utf-8" });
                const url = URL.createObjectURL(blob);
                const a = document.createElement("a");
                a.href = url;
                a.download = `${table.label.replace(/\s+/g, "-")}-receipt.txt`;
                a.click();
                URL.revokeObjectURL(url);
              }}
              className="flex w-full items-center justify-between rounded-lg border border-ink/15 bg-white p-3.5 text-xs font-bold"
            >
              <span>Download receipt</span>
              <ChevronRight size={15} />
            </button>
          </div>
          <button
            onClick={() => setReviewOpen((open) => !open)}
            className="mt-5 flex items-center gap-2 text-xs font-bold text-moss"
          >
            <Star size={15} />
            {reviewSubmitted ? "Review submitted · Edit" : "Share a quick review"}
          </button>
          {reviewOpen && (
            <section className="mt-3 rounded-xl border border-ink/10 bg-white p-4">
              <div className="flex items-center justify-between">
                <b className="text-xs">Rate your experience</b>
                <div className="flex items-center gap-1">
                  {[1, 2, 3, 4, 5].map((star) => (
                    <button
                      key={star}
                      type="button"
                      aria-label={`Rate ${star} star${star > 1 ? "s" : ""}`}
                      onClick={() => setReviewRating(star)}
                      className={`text-lg leading-none ${star <= reviewRating ? "text-coral" : "text-ink/20"}`}
                    >
                      ★
                    </button>
                  ))}
                </div>
              </div>
              <textarea
                rows={2}
                maxLength={500}
                value={reviewComment}
                onChange={(e) => setReviewComment(e.target.value)}
                placeholder="Tell us what you liked or what we can improve (optional)"
                className="mt-3 w-full rounded-lg border border-ink/15 p-2.5 text-xs"
              />
              <div className="mt-2.5 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setReviewOpen(false)}
                  className="rounded-lg border border-ink/15 px-3 py-1.5 text-xs font-bold"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={reviewSubmitting}
                  onClick={() => {
                    void submitReview(reviewRating, reviewComment).then((ok) => {
                      if (ok) {
                        setReviewSubmitted(true);
                        setReviewOpen(false);
                      }
                    });
                  }}
                  className="rounded-lg bg-ink px-3.5 py-1.5 text-xs font-bold text-white disabled:opacity-50"
                >
                  {reviewSubmitting ? "Sending…" : "Submit review"}
                </button>
              </div>
            </section>
          )}
        </main>
        {notice && (
          <div
            role="status"
            className="fixed bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-full bg-ink px-4 py-3 text-xs font-bold text-white shadow-lg"
          >
            {notice}
          </div>
        )}
      </div>
    );

  return (
    <div className="min-h-screen bg-paper pb-24 text-ink">
      <header className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-2 border-b border-ink/10 bg-white/95 px-3 py-2.5 backdrop-blur sm:flex-nowrap sm:px-4 sm:py-3">
        <b className="min-w-0 flex-1 truncate font-display text-base sm:text-lg">{restaurant.name}</b>
        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          <button
            aria-label="Toggle dark mode"
            onClick={toggleTheme}
            className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-ink/10 bg-white text-ink/70"
          >
            {theme === "dark" ? <Sun size={14} /> : <Moon size={14} />}
          </button>
          <label className="sr-only" htmlFor="guest-language">Language</label>
          <select id="guest-language" aria-label="Language" value={language} onChange={(event) => setLanguage(event.target.value as "en" | "hi" | "kn")} className="w-[78px] shrink-0 rounded-lg border border-ink/10 bg-white px-1.5 py-1.5 text-[10px] font-semibold sm:w-auto sm:max-w-[108px] sm:px-2 sm:py-2">
            {Object.entries(languageNames).map(([code, name]) => <option value={code} key={code}>{name}</option>)}
          </select>
          <button
            onClick={() => setShowBill(true)}
            className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-paper px-2.5 py-1.5 text-[11px] font-bold sm:px-3 sm:py-2 sm:text-xs"
          >
            <span className="max-w-[84px] truncate sm:max-w-none">{table.label}</span>
            <ChevronDown size={13} />
          </button>
        </div>
      </header>
      {(isOffline || reconnecting) && (
        <div role="status" className="bg-amber-50 px-4 py-2 text-center text-[11px] font-bold text-amber-800 border-b border-amber-200">
          {isOffline ? "You are offline — showing cached menu. Reconnecting when network returns…" : "Weak connection · Reconnecting to live kitchen updates…"}
        </div>
      )}
      <section className="relative overflow-hidden bg-ink px-5 py-10 text-white sm:px-8">
        <div className="absolute -right-5 -top-16 h-64 w-64 rounded-full border-[40px] border-citrus/10" />
        <div className="relative mx-auto max-w-3xl">
          <span className="text-[9px] font-bold tracking-[.2em] text-citrus">
            A GOOD PLACE TO GATHER
          </span>
          <h1 className="mt-3 font-display text-4xl font-extrabold leading-tight sm:text-5xl">
            Made fresh.
            <br />
            Made for you.
          </h1>
          <p className="mt-2 text-sm text-white/60">
            Seasonal plates, honest ingredients, good company.
          </p>
          <div className="mt-5 flex flex-wrap gap-4 text-[10px] font-semibold text-white/70">
            <span>
              <Clock3 size={13} className="mr-1 inline" />
              12–20 min
            </span>
            <button
              onClick={() => void requestPush()}
              className="flex items-center gap-1"
            >
              <Bell size={13} />
              Get ready alerts
            </button>
          </div>
        </div>
      </section>
      <div className="mx-auto max-w-3xl">
        <div className="sticky top-[57px] z-10 flex gap-5 overflow-x-auto border-b border-ink/10 bg-paper px-4 py-3">
          <button
            onClick={() => setActiveTab("Menu")}
            className={`text-xs font-bold ${activeTab === "Menu" ? "text-moss" : "text-ink/50"}`}
          >
            {t("guest.menu")}
          </button>
          <button
            onClick={() => setActiveTab("Rewards")}
            className={`text-xs font-bold ${activeTab === "Rewards" ? "text-moss" : "text-ink/50"}`}
          >
            {t("guest.rewards")} ✦
          </button>
          <button
            onClick={() => setActiveTab("Games")}
            className={`text-xs font-bold ${activeTab === "Games" ? "text-moss" : "text-ink/50"}`}
          >
            {t("guest.games")}
          </button>
          <button
            onClick={() => {
              const ssid = restaurant.settings.wifiSsid;
              const pass = restaurant.settings.wifiPassword;
              if (pass) {
                void navigator.clipboard?.writeText(pass).catch(() => {});
                notify(`Wi-Fi${ssid ? ` (${ssid})` : ""} password copied: ${pass}`);
              } else if (ssid) {
                notify(`Wi-Fi: ${ssid} · Ask staff for password`);
              } else {
                notify("Ask staff for guest Wi-Fi details.");
              }
            }}
            className="ml-auto flex items-center gap-1 text-xs font-bold"
          >
            <Wifi size={14} />
            {t("guest.wifi")}
          </button>
        </div>
        {activeTab === "Menu" ? (
          <main className="px-4">
            {openOrders.length > 0 && (
              <section className="mt-4 rounded-xl border border-moss/20 bg-white p-4 shadow-panel">
                <p className="m-0 text-[9px] font-bold tracking-[.16em] text-moss">LIVE ORDER TRACKER</p>
                <div className="mt-2 space-y-2.5">
                  {openOrders.slice(0, 3).map((ord) => {
                    const steps = ["received", "preparing", "ready", "served"];
                    const idx = Math.max(0, steps.indexOf(ord.status.toLowerCase()));
                    return (
                      <div key={ord.id} className="rounded-lg bg-paper p-3 text-xs">
                        <div className="flex justify-between font-bold">
                          <span>{ord.orderNumber}</span>
                          <span className="text-moss">~{ord.estimatedMinutes || 12} min ETA</span>
                        </div>
                        <div className="mt-2 grid grid-cols-4 gap-1">
                          {steps.map((st, i) => (
                            <div key={st} className={`rounded py-1 text-center text-[9px] font-bold capitalize ${i <= idx ? "bg-moss text-white" : "bg-white text-ink/40"}`}>
                              {st}
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}
            {sharedCart.length > 0 && (
              <section className="mt-4 rounded-xl border border-ink/10 bg-white p-4 shadow-panel">
                <div className="flex items-center justify-between">
                  <b className="text-xs">Group table cart ({sharedCart.reduce((s, c) => s + c.quantity, 0)} items)</b>
                  <button onClick={() => void submitSharedOrder()} className="rounded-lg bg-ink px-3 py-1.5 text-[10px] font-bold text-white">
                    Send group order
                  </button>
                </div>
              </section>
            )}
            {recommendations.length > 0 && (
              <section className="mt-4">
                <p className="mb-2 text-[9px] font-bold tracking-[.16em] text-moss">FREQUENTLY ORDERED TOGETHER</p>
                <div className="flex gap-2 overflow-x-auto pb-1">
                  {recommendations.map((rec) => (
                    <button
                      key={rec._id}
                      onClick={() => addCartLine(rec, [], 1)}
                      className="shrink-0 rounded-xl border border-ink/10 bg-white px-3 py-2 text-left text-[11px]"
                    >
                      <b className="block">{rec.name}</b>
                      <span className="text-moss">{formatMoney(rec.effectivePrice ?? rec.price)} · + Add</span>
                    </button>
                  ))}
                </div>
              </section>
            )}
            <div className="flex items-end justify-between py-5">
              <div>
                <p className="m-0 text-[9px] font-bold tracking-[.16em] text-moss">
                  GOOD FOOD, GOOD MOOD
                </p>
                <h2 className="mb-0 mt-1 font-display text-2xl font-extrabold">
                  Our menu
                </h2>
              </div>
              <button
                onClick={() => void callWaiter()}
                className="rounded-full border border-ink/15 bg-white px-3 py-2 text-[10px] font-bold"
              >
                {t("guest.needHelp")}
              </button>
            </div>
            <div className="relative mb-3">
              <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink/45" />
              <input
                value={menuSearch}
                onChange={(e) => setMenuSearch(e.target.value)}
                placeholder="Search dishes, e.g. chai, dosa, spicy, paneer…"
                className="w-full rounded-xl border border-ink/10 bg-white py-2.5 pl-9 pr-8 text-xs outline-none focus:border-moss"
              />
              {menuSearch && (
                <button
                  type="button"
                  onClick={() => setMenuSearch("")}
                  aria-label="Clear search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-ink/45 hover:text-ink"
                >
                  <X size={14} />
                </button>
              )}
            </div>
            <div className="mb-4 flex gap-2 overflow-x-auto">
              {["All", ...new Set(menu.map((item) => item.category))].map(
                (value) => (
                  <button
                    key={value}
                    onClick={() => setCategory(value)}
                    className={`whitespace-nowrap rounded-full px-3 py-2 text-[10px] font-bold ${category === value ? "bg-ink text-white" : "bg-white text-ink/55"}`}
                  >
                    {value}
                  </button>
                ),
              )}
            </div>
            {visibleMenu.length === 0 && menuSearch.trim() && (
              <section className="mb-4 rounded-xl border border-moss/25 bg-white p-4">
                <p className="m-0 text-xs font-bold text-ink">
                  No exact match for “{menuSearch}” — are you looking for this?
                </p>
                <p className="mb-3 mt-0.5 text-[11px] text-ink/55">
                  Available kitchen picks that match your search:
                </p>
                <div className="space-y-2">
                  {searchSuggestions.map((item) => (
                    <div key={item._id} className="flex items-center justify-between gap-3 rounded-lg border border-ink/10 bg-paper p-2.5 text-xs">
                      <div className="min-w-0 flex-1">
                        <b className="block truncate">{item.name}</b>
                        <small className="text-[10px] text-ink/55">{item.category} · {formatMoney(itemPrice(item))}</small>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          if (item.options?.length) setOptionItem(item);
                          else addCartLine(item, [], 1);
                        }}
                        className="rounded-lg bg-ink px-3 py-1.5 text-[10px] font-bold text-white"
                      >
                        + Add
                      </button>
                    </div>
                  ))}
                </div>
              </section>
            )}
            <div className="space-y-3">
              {visibleMenu.map((item) => (
                <article
                  key={item._id}
                  className="flex gap-3 rounded-xl border border-ink/5 bg-white p-3"
                >
                  <div className="grid h-24 w-24 shrink-0 place-items-center overflow-hidden rounded-lg bg-leaf/60">
                    {item.imageUrl ? (
                      <img
                        src={item.imageUrl}
                        alt={item.name}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <span className="text-3xl">
                        {item.category.toLowerCase().includes("drink")
                          ? "☕"
                          : "🥗"}
                      </span>
                    )}
                  </div>
                  <div className="min-w-0 flex-1 py-1">
                    <div className="flex justify-between gap-2">
                      <h3 className="m-0 text-xs font-bold">
                        {item.name}
                        {item.isCombo && <span className="ml-1.5 rounded bg-citrus/40 px-1.5 py-0.5 text-[9px]">Combo</span>}
                        {item.isHappyHour && <span className="ml-1.5 rounded bg-orange-100 px-1.5 py-0.5 text-[9px] text-coral">Happy Hour</span>}
                      </h3>
                      <b className="text-xs">
                        {item.isHappyHour && <s className="mr-1 text-[10px] text-ink/40">{formatMoney(item.price)}</s>}
                        {formatMoney(itemPrice(item))}
                      </b>
                    </div>
                    <p className="mb-2 mt-1 text-[10px] leading-4 text-ink/55">
                      {item.description}
                    </p>
                    <div className="flex flex-wrap gap-1 text-[8px] font-semibold text-moss">
                      {item.dietary.map((tag) => (
                        <span
                          key={tag}
                          className="rounded-full bg-leaf px-2 py-1"
                        >
                          {tag}
                        </span>
                      ))}
                      <span className="rounded-full bg-paper px-2 py-1">
                        {item.spiceLevel} spice
                      </span>
                      <span className="rounded-full bg-paper px-2 py-1">
                        {item.portion || "1 serving"}
                      </span>
                    </div>
                    <button
                      onClick={() =>
                        notify(
                          item.allergens.length
                            ? `Contains: ${item.allergens.join(", ")}`
                            : "No listed allergens. Ask staff about cross-contact.",
                        )
                      }
                      className="mt-2 text-[9px] font-bold text-ink/45"
                    >
                      Allergy details:{" "}
                      {item.allergens.length
                        ? item.allergens.join(", ")
                        : "none listed"}
                    </button>
                  </div>
                  <div className="flex flex-col items-end justify-end gap-1">
                    {itemCartQty(item._id) > 0 ? (
                      <>
                        <div className="flex items-center gap-2 rounded-lg border border-ink/10 px-2 py-1">
                          <button
                            onClick={() => {
                              const lastLine = [...cartLines].reverse().find((l) => l.itemId === item._id);
                              if (lastLine) adjustCartLine(lastLine.key, -1);
                            }}
                            aria-label="Remove"
                          >
                            −
                          </button>
                          <b className="text-xs">{itemCartQty(item._id)}</b>
                          <button
                            onClick={() => {
                              if (item.options && item.options.length > 0) {
                                setSelectedOptions((cur) => ({ ...cur, [item._id]: [] }));
                                setOptionItem(item);
                              } else {
                                addCartLine(item, [], 1);
                              }
                            }}
                            aria-label="Add"
                          >
                            +
                          </button>
                        </div>
                        {item.options && item.options.length > 0 && (
                          <button
                            onClick={() => {
                              setSelectedOptions((cur) => ({ ...cur, [item._id]: [] }));
                              setOptionItem(item);
                            }}
                            className="text-[9px] font-bold text-moss underline"
                          >
                            + Add variant
                          </button>
                        )}
                      </>
                    ) : (
                      <>
                        <button
                          onClick={() => {
                            if (item.options && item.options.length > 0) {
                              setSelectedOptions((cur) => ({ ...cur, [item._id]: [] }));
                              setOptionItem(item);
                            } else {
                              addCartLine(item, [], 1);
                              void syncSharedItem(item, 1);
                            }
                          }}
                          className="flex items-center gap-1 rounded-lg border border-moss px-2 py-1.5 text-[9px] font-bold text-moss"
                        >
                          ADD <Plus size={11} />
                        </button>
                        {item.options && item.options.length > 0 && (
                          <span className="text-[8px] font-semibold text-ink/45">
                            Customizable
                          </span>
                        )}
                      </>
                    )}
                  </div>
                </article>
              ))}
            </div>
          </main>
        ) : activeTab === "Rewards" ? (
          <section className="px-5 py-10 text-center">
            <div className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-leaf">
              <Sparkles size={22} />
            </div>
            <h2 className="mt-4 font-display text-2xl font-extrabold">
              Good things add up.
            </h2>
            <p className="mx-auto max-w-sm text-sm leading-6 text-ink/55">
              Earn points with each visit. Ask your server to add your receipt
              to the hotel rewards program.
            </p>
            <button
              onClick={() => setShowBill(true)}
              className="mt-3 rounded-lg bg-ink px-4 py-3 text-xs font-bold text-white"
            >
              Add rewards at checkout
            </button>
          </section>
        ) : (
          <GuestGames
            game={game}
            table={table}
            tableCode={tableCode}
            onInvite={(tid, tlabel) => void inviteTable(tid, tlabel)}
            onAnswer={(choice) => void answerQuestion(choice)}
            notify={notify}
          />
        )}
      </div>
      {optionItem && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-ink/55 p-4">
          <section className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-2xl">
            <div className="flex items-center justify-between">
              <div>
                <b className="text-sm">{optionItem.name}</b>
                <p className="m-0 text-[10px] text-ink/55">
                  Base {formatMoney(optionItem.effectivePrice ?? optionItem.price)}
                  {(selectedOptions[optionItem._id] || []).length > 0 &&
                    ` + Add-ons ${formatMoney(
                      (selectedOptions[optionItem._id] || []).reduce((s, o) => s + (o.priceDelta || 0), 0),
                    )}`}
                </p>
              </div>
              <button onClick={() => setOptionItem(null)} aria-label="Close"><X size={16} /></button>
            </div>
            <div className="mt-4 max-h-64 space-y-3 overflow-y-auto pr-1">
              {optionItem.options?.map((opt) => (
                <div key={opt.name}>
                  <small className="block text-[10px] font-bold uppercase tracking-wider text-ink/55">{opt.name}</small>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {opt.choices.map((ch) => {
                      const label = `${opt.name}: ${ch.name}`;
                      const active = (selectedOptions[optionItem._id] || []).some((s) => s.name === label);
                      return (
                        <button
                          key={ch.name}
                          type="button"
                          onClick={() =>
                            setSelectedOptions((cur) => {
                              const currentList = cur[optionItem._id] || [];
                              const nextList = active
                                ? currentList.filter((s) => s.name !== label)
                                : [...currentList, { name: label, priceDelta: ch.priceDelta }];
                              return { ...cur, [optionItem._id]: nextList };
                            })
                          }
                          className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold ${active ? "border-moss bg-leaf text-moss" : "border-ink/15"}`}
                        >
                          {ch.name}{ch.priceDelta > 0 ? ` (+${formatMoney(ch.priceDelta)})` : ""}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
            <button
              onClick={() => {
                const chosen = selectedOptions[optionItem._id] || [];
                addCartLine(optionItem, chosen, 1);
                void syncSharedItem(optionItem, itemCartQty(optionItem._id) + 1);
                setOptionItem(null);
              }}
              className="mt-5 w-full rounded-lg bg-ink py-3 text-xs font-bold text-white"
            >
              Add to order · {formatMoney(itemPrice(optionItem))}
            </button>
          </section>
        </div>
      )}
      {pinModalOpen && (
        <div className="fixed inset-0 z-40 grid place-items-center bg-ink/60 p-4" role="dialog" aria-modal="true">
          <section className="relative w-full max-w-xs rounded-2xl bg-white p-6 shadow-2xl">
            <button
              onClick={() => setPinModalOpen(false)}
              aria-label="Close"
              className="absolute right-4 top-4"
            >
              <X size={18} />
            </button>
            <span className="grid h-10 w-10 place-items-center rounded-full bg-leaf text-moss">
              <KeyRound size={18} />
            </span>
            <p className="mt-4 text-[9px] font-bold tracking-[.15em] text-moss">TABLE VERIFICATION</p>
            <h2 className="mt-1 font-display text-xl font-extrabold">Enter 4-digit table PIN</h2>
            <p className="text-xs leading-5 text-ink/60">
              Ask your server for the active PIN for <b>{table.label}</b> to confirm you are seated at the table.
            </p>
            {pinError && <p role="alert" className="mt-2 rounded-lg bg-orange-50 p-2 text-[11px] font-semibold text-coral">{pinError}</p>}
            <form onSubmit={(e) => void verifyTablePin(e)} className="mt-3 space-y-3">
              <input
                autoFocus
                inputMode="numeric"
                maxLength={4}
                required
                value={pinInput}
                onChange={(e) => setPinInput(e.target.value.replace(/\D/g, '').slice(0, 4))}
                placeholder="••••"
                className="w-full rounded-xl border border-ink/20 py-3 text-center font-mono text-xl font-extrabold tracking-[0.5em]"
              />
              <button
                type="submit"
                disabled={pinBusy || pinInput.length < 4}
                className="w-full rounded-xl bg-ink py-3 text-xs font-bold text-white disabled:opacity-50"
              >
                {pinBusy ? "Verifying…" : "Verify & unlock ordering"}
              </button>
            </form>
          </section>
        </div>
      )}
      {count > 0 && (
        <button
          onClick={() => setConfirmOrder(true)}
          className="fixed bottom-4 left-4 right-4 z-20 mx-auto flex max-w-3xl items-center gap-3 rounded-xl bg-ink px-4 py-3 text-white shadow-xl"
        >
          <span className="grid h-7 w-7 place-items-center rounded-lg bg-citrus text-xs font-extrabold text-ink">
            {count}
          </span>
          <b className="flex-1 text-left text-xs">Review order</b>
          <b className="text-xs">{formatMoney(subtotal)}</b>
          <ArrowRight size={16} />
        </button>
      )}
      {confirmOrder && (
        <div className="fixed inset-0 z-30 grid place-items-center bg-ink/55 p-4">
          <section className="relative w-full max-w-sm rounded-2xl bg-white p-6">
            <button
              onClick={() => setConfirmOrder(false)}
              aria-label="Close"
              className="absolute right-4 top-4"
            >
              <X size={18} />
            </button>
            <span className="grid h-10 w-10 place-items-center rounded-full bg-leaf text-moss">
              <Check size={20} />
            </span>
            <p className="mt-5 text-[9px] font-bold tracking-[.15em] text-moss">
              {table.label}
            </p>
            <h2 className="mt-1 font-display text-2xl font-extrabold">
              Send this order?
            </h2>
            <p className="text-xs leading-5 text-ink/55">
              Your order goes straight to the kitchen. You can add more any
              time.
            </p>
            <div className="my-4 max-h-60 space-y-2.5 overflow-y-auto border-y border-ink/10 py-4">
              {cartLines.map((line) => {
                const item = menu.find((entry) => entry._id === line.itemId);
                if (!item) return null;
                return (
                  <div key={line.key} className="text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="min-w-0 flex-1 truncate font-semibold">
                        {item.name}
                      </span>
                      <div className="flex items-center gap-1.5 rounded border border-ink/15 px-1.5 py-0.5">
                        <button type="button" onClick={() => adjustCartLine(line.key, -1)} aria-label="Decrease">−</button>
                        <b className="text-[11px]">{line.quantity}</b>
                        <button type="button" onClick={() => adjustCartLine(line.key, 1)} aria-label="Increase">+</button>
                      </div>
                      <b className="w-16 text-right">{formatMoney(itemPrice(item, line.options) * line.quantity)}</b>
                    </div>
                    {line.options.length > 0 && (
                      <p className="m-0 mt-0.5 text-[10px] text-ink/55">
                        {line.options.map((o) => `${o.name}${o.priceDelta > 0 ? ` (+${formatMoney(o.priceDelta)})` : ""}`).join(", ")}
                      </p>
                    )}
                  </div>
                );
              })}
              <p className="m-0 flex justify-between border-t border-ink/5 pt-2 text-xs font-bold">
                <span>Subtotal</span>
                <b>{formatMoney(subtotal)}</b>
              </p>
            </div>
            <div className="mb-4 flex gap-2">
              {[0, 5, 10].map((rate) => (
                <button
                  key={rate}
                  onClick={() => setTip(Math.round((subtotal * rate) / 100))}
                  className={`rounded-md px-3 py-2 text-[9px] font-bold ${tip === Math.round((subtotal * rate) / 100) ? "bg-leaf text-moss" : "bg-paper"}`}
                >
                  {rate ? `${rate}% tip` : "No tip"}
                </button>
              ))}
            </div>
            <button
              onClick={() => void submitOrder()}
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-ink py-3 text-xs font-bold text-white"
            >
              Send order to kitchen <ArrowRight size={15} />
            </button>
          </section>
        </div>
      )}
      {incomingInvite && (
        <div className="fixed inset-0 z-40 grid place-items-center bg-ink/55 p-4">
          <section className="w-full max-w-sm rounded-2xl bg-white p-6">
            <span className="grid h-10 w-10 place-items-center rounded-full bg-lime-100 text-moss">
              <Coffee size={20} />
            </span>
            <p className="mt-4 text-[9px] font-bold tracking-[.15em] text-moss">
              TABLE GAME INVITE
            </p>
            <h2 className="mt-1 font-display text-2xl font-extrabold">
              Quick trivia?
            </h2>
            <p className="text-xs text-ink/55">
              {incomingInvite.fromLabel} invited your table to a five-question
              game.
            </p>
            <div className="mt-5 flex gap-2">
              <button
                onClick={() => void respondInvite(false)}
                className="flex-1 rounded-lg border border-ink/15 py-3 text-xs font-bold"
              >
                Not now
              </button>
              <button
                onClick={() => void respondInvite(true)}
                className="flex-1 rounded-lg bg-ink py-3 text-xs font-bold text-white"
              >
                Join game
              </button>
            </div>
          </section>
        </div>
      )}
      {notice && (
        <div
          role="status"
          className="fixed bottom-20 left-1/2 z-50 -translate-x-1/2 rounded-full bg-ink px-4 py-3 text-xs font-bold text-white"
        >
          {notice}
        </div>
      )}
      <footer className="mx-auto mt-8 flex max-w-3xl justify-center gap-5 px-4 text-[9px] font-semibold text-ink/45">
        <span>Secure table ordering</span>
        <button onClick={() => setShowBill(true)}>Bill & payment</button>
        <span className="flex items-center gap-1">
          <span>Review</span>
          {[1, 2, 3, 4, 5].map((rating) => (
            <button
              key={rating}
              aria-label={`${rating} star review`}
              onClick={() => void submitReview(rating)}
              className="text-coral"
            >
              ★
            </button>
          ))}
        </span>
      </footer>
    </div>
  );
}

function GuestGames({
  game,
  table,
  tableCode,
  onInvite,
  onAnswer,
  notify,
}: {
  game: GameSession | null;
  table: TableInfo;
  tableCode: string;
  onInvite: (targetTableId: string, targetLabel: string) => void;
  onAnswer: (choice: number) => void;
  notify: (msg: string) => void;
}) {
  const [spinReward, setSpinReward] = useState("");
  const [spinning, setSpinning] = useState(false);
  const [wheelAngle, setWheelAngle] = useState(0);
  const [leaderboard, setLeaderboard] = useState<{ tableId: string; label: string; score: number }[]>([]);
  const [otherTables, setOtherTables] = useState<{ id: string; label: string; floor: string }[]>([]);
  const [targetTableId, setTargetTableId] = useState("");
  const [targetLabel, setTargetLabel] = useState("");

  useEffect(() => {
    apiFetch<{ leaderboard: { tableId: string; label: string; score: number }[] }>(
      `/public/tables/${encodeURIComponent(tableCode)}/games/leaderboard`,
    )
      .then((res) => setLeaderboard(res.leaderboard))
      .catch(() => undefined);
  }, [tableCode, game?.status]);

  useEffect(() => {
    apiFetch<{ tables: { id: string; label: string; floor: string }[] }>(
      `/public/tables/${encodeURIComponent(tableCode)}/games/tables`,
    )
      .then((res) => {
        setOtherTables(res.tables || []);
        if (res.tables?.length) setTargetTableId(res.tables[0].id);
      })
      .catch(() => undefined);
  }, [tableCode]);

  const spinWheel = async () => {
    if (spinning) return;
    setSpinning(true);
    try {
      const res = await apiFetch<{ reward: string; segments?: string[] }>(
        `/public/tables/${encodeURIComponent(tableCode)}/games/spin-wheel`,
        { method: "POST", body: {} },
      );
      const segments = res.segments || [];
      const idx = Math.max(0, segments.indexOf(res.reward));
      const slice = 360 / Math.max(1, segments.length || 6);
      setWheelAngle((prev) => prev + 1440 + (360 - idx * slice - slice / 2));
      window.setTimeout(() => {
        setSpinReward(res.reward);
        setSpinning(false);
        notify(`Wheel result: ${res.reward}`);
      }, 3000);
    } catch (err) {
      setSpinning(false);
      notify(err instanceof Error ? err.message : "Could not spin wheel.");
    }
  };

  const isFrom = game?.fromTableId === table.id;
  const score = game
    ? `${isFrom ? game.scores.from : game.scores.to} – ${isFrom ? game.scores.to : game.scores.from}`
    : "";
  return (
    <section className="px-5 py-9">
      <div className="mx-auto max-w-md space-y-6 text-center">
        <div>
          <div className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-lime-100 text-moss">
            <Sparkles size={23} />
          </div>
          <p className="mb-1 mt-4 text-[9px] font-bold tracking-[.16em] text-moss">
            AT {table.label.toUpperCase()}
          </p>
          <h2 className="m-0 font-display text-2xl font-extrabold">
            Pass the time, together.
          </h2>
        </div>

        <div className="rounded-xl bg-white p-5 shadow-panel">
          <b className="block text-sm">Spin the Wheel</b>
          <p className="mt-1 text-xs text-ink/55">Try your luck once every 30 minutes for a table reward.</p>
          <div className="relative mx-auto my-4 h-44 w-44">
            <div className="absolute left-1/2 -top-2 z-10 -translate-x-1/2 border-x-8 border-t-[14px] border-x-transparent border-t-coral" />
            <div
              style={{
                transform: `rotate(${wheelAngle}deg)`,
                transition: "transform 3s cubic-bezier(0.17, 0.67, 0.12, 0.99)",
                background: "conic-gradient(#285d50 0deg 60deg, #d8ed75 60deg 120deg, #18332f 120deg 180deg, #e76f51 180deg 240deg, #dcefe5 240deg 300deg, #f4a261 300deg 360deg)",
              }}
              className="grid h-full w-full place-items-center rounded-full border-4 border-ink/15 shadow-inner"
            >
              <span className="grid h-10 w-10 place-items-center rounded-full bg-white text-[10px] font-extrabold text-ink shadow">
                SPIN
              </span>
            </div>
          </div>
          {spinReward && <p className="mt-2 rounded-lg bg-leaf p-2.5 text-xs font-bold text-moss">Reward: {spinReward}</p>}
          <button
            disabled={spinning}
            onClick={() => void spinWheel()}
            className="mt-2 w-full rounded-lg bg-moss py-2.5 text-xs font-bold text-white disabled:opacity-60"
          >
            {spinning ? "Spinning…" : "Spin now"}
          </button>
        </div>

        {!game || game.status === "pending" ? (
          <div className="space-y-3 rounded-xl bg-white p-4 shadow-panel">
            <p className="m-0 text-xs leading-5 text-ink/65">
              Challenge another table to quick trivia. Both tables play five questions live.
            </p>
            {otherTables.length > 0 ? (
              <select
                value={targetTableId}
                onChange={(e) => setTargetTableId(e.target.value)}
                className="w-full rounded-lg border border-ink/15 bg-white px-3 py-2.5 text-xs font-semibold"
              >
                {otherTables.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label} ({t.floor})
                  </option>
                ))}
              </select>
            ) : (
              <input
                value={targetLabel}
                onChange={(e) => setTargetLabel(e.target.value)}
                placeholder="Enter table number (e.g. table-2)"
                className="w-full rounded-lg border border-ink/15 px-3 py-2.5 text-xs"
              />
            )}
            <button
              onClick={() => onInvite(targetTableId, targetLabel)}
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-ink px-4 py-3 text-xs font-bold text-white"
            >
              Invite selected table <ArrowRight size={15} />
            </button>
            {game?.status === "pending" && (
              <p className="m-0 text-xs font-semibold text-moss">
                Waiting for the other table to accept…
              </p>
            )}
          </div>
        ) : game.status === "completed" ? (
          <>
            <p className="mt-4 text-xs text-ink/55">Final score</p>
            <b className="mt-1 block font-display text-4xl">{score}</b>
            <button
              onClick={() => onInvite(targetTableId, targetLabel)}
              className="mt-5 rounded-lg bg-ink px-4 py-3 text-xs font-bold text-white"
            >
              Play another round
            </button>
          </>
        ) : game.status === "active" ? (
          <>
            <div className="mt-5 rounded-xl bg-white p-5 text-left shadow-panel">
              <div className="flex justify-between text-[10px] font-bold text-ink/50">
                <span>
                  QUESTION {game.questionIndex + 1} / {game.questionCount}
                </span>
                <span>SCORE {score}</span>
              </div>
              <h3 className="mt-4 text-base font-bold">
                {game.question?.prompt}
              </h3>
              <div className="mt-4 grid gap-2">
                {game.question?.choices.map((choice, index) => (
                  <button
                    onClick={() => onAnswer(index)}
                    key={choice}
                    className="rounded-lg border border-ink/10 px-3 py-3 text-left text-xs font-semibold hover:border-moss hover:bg-leaf/40"
                  >
                    {String.fromCharCode(65 + index)} · {choice}
                  </button>
                ))}
              </div>
            </div>
            <p className="text-[10px] text-ink/50">
              Answers update on both tables automatically.
            </p>
          </>
        ) : (
          <p className="mt-4 text-sm text-ink/55">
            The invite was declined. Try another table.
          </p>
        )}

        {leaderboard.length > 0 && (
          <div className="rounded-xl bg-white p-4 text-left shadow-panel">
            <b className="block text-xs uppercase tracking-wider text-ink/55">Table Leaderboard</b>
            <div className="mt-2 divide-y divide-ink/5 text-xs">
              {leaderboard.map((row, idx) => (
                <div key={row.tableId} className="flex justify-between py-2">
                  <span>#{idx + 1} · {row.label}</span>
                  <b>{row.score} pts</b>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}

function BillLine({ label, amount }: { label: string; amount: string }) {
  return (
    <div className="flex justify-between py-2 text-sm">
      <span className="text-ink/55">{label}</span>
      <b>{amount}</b>
    </div>
  );
}

function GuestState({ title, detail }: { title: string; detail: string }) {
  return (
    <main className="grid min-h-screen place-items-center bg-paper p-6 text-center text-ink">
      <section className="max-w-sm">
        <span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-leaf text-moss">
          <Wifi size={22} />
        </span>
        <h1 className="mt-5 font-display text-2xl font-extrabold">{title}</h1>
        <p className="text-sm leading-6 text-ink/55">{detail}</p>
      </section>
    </main>
  );
}

function formatMoney(value: number) {
  return `₹${Number(value || 0).toLocaleString("en-IN")}`;
}
