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
  Plus,
  Sparkles,
  Star,
  Wifi,
  X,
} from "lucide-react";
import { io } from "socket.io-client";
import { API_BASE_URL, apiFetch } from "../api";
import { enablePushNotifications } from "../push";
import { useLanguage } from "../i18n";

type MenuItem = {
  _id: string;
  name: string;
  description: string;
  category: string;
  price: number;
  dietary: string[];
  allergens: string[];
  spiceLevel: string;
  portion: string;
  station: string;
  imageUrl?: string;
};
type TableInfo = { id: string; label: string; seats: number };
type PublicRestaurant = {
  name: string;
  settings: { wifiSsid?: string; wifiPassword?: string; currency?: string };
};
type GuestOrder = {
  id: string;
  orderNumber: string;
  status: string;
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
  const tableCode = window.location.pathname.split("/").pop() || "";
  const [restaurant, setRestaurant] = useState<PublicRestaurant | null>(null);
  const [table, setTable] = useState<TableInfo | null>(null);
  const [menu, setMenu] = useState<MenuItem[]>([]);
  const [orders, setOrders] = useState<GuestOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [category, setCategory] = useState("All");
  const [cart, setCart] = useState<Record<string, number>>({});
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

  const notify = (text: string) => {
    setNotice(text);
    window.setTimeout(() => setNotice(""), 2800);
  };
  useEffect(() => {
    apiFetch<{
      restaurant: PublicRestaurant;
      table: TableInfo;
      menu: MenuItem[];
    }>(`/public/tables/${encodeURIComponent(tableCode)}`)
      .then(({ restaurant: venue, table: scannedTable, menu: items }) => {
        setRestaurant(venue);
        setTable(scannedTable);
        setMenu(items);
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
  }, [tableCode]);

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
    return () => {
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
  const visibleMenu = menu.filter(
    (item) => category === "All" || item.category === category,
  );
  const count = Object.values(cart).reduce(
    (sum, quantity) => sum + quantity,
    0,
  );
  const subtotal = useMemo(
    () =>
      menu.reduce((sum, item) => sum + item.price * (cart[item._id] || 0), 0),
    [cart, menu],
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

  const submitOrder = async () => {
    try {
      const items = Object.entries(cart)
        .filter(([, quantity]) => quantity > 0)
        .map(([itemId, quantity]) => ({ itemId, quantity }));
      const result = await apiFetch<{ order: GuestOrder }>(
        "/public/tables/" + encodeURIComponent(tableCode) + "/orders",
        { method: "POST", body: { items, tip } },
      );
      setOrders((current) => [result.order, ...current]);
      setCart({});
      setConfirmOrder(false);
      setTip(0);
      notify(`${result.order.orderNumber} sent to the kitchen`);
    } catch (requestError) {
      notify(
        requestError instanceof Error
          ? requestError.message
          : "Order could not be sent.",
      );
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
  const inviteTable = async () => {
    const response = window.prompt(
      "Enter another table’s QR code to invite them to quick trivia.",
    );
    if (!response) return;
    const targetCode =
      response.split("/").filter(Boolean).pop() || response.trim();
    try {
      await apiFetch(
        `/public/tables/${encodeURIComponent(tableCode)}/games/invites`,
        { method: "POST", body: { targetCode } },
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
  const submitReview = async (rating: number) => {
    try {
      await apiFetch(
        `/public/tables/${encodeURIComponent(tableCode)}/reviews`,
        { method: "POST", body: { rating } },
      );
      notify("Thank you for sharing your feedback.");
    } catch (requestError) {
      notify(
        requestError instanceof Error
          ? requestError.message
          : "Review could not be sent.",
      );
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
        <header className="mx-auto flex max-w-xl items-center justify-between py-5">
          <b className="font-display text-lg">{restaurant.name}</b>
          <button
            onClick={() => setShowBill(false)}
            className="rounded-full bg-white px-3 py-2 text-xs font-bold"
          >
            {table.label} <ChevronDown size={13} className="inline" />
          </button>
        </header>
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
            {openOrders.map((order) => (
              <div
                key={order.id}
                className="flex justify-between border-b border-ink/5 py-3 text-xs"
              >
                <span>
                  <b className="block">{order.orderNumber}</b>
                  <small className="mt-1 block text-ink/45">
                    {order.status}
                  </small>
                </span>
                <b>{formatMoney(order.total)}</b>
              </div>
            ))}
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
              onClick={() =>
                notify(
                  "Online checkout is not configured for this restaurant yet.",
                )
              }
              className="flex w-full items-center justify-between rounded-lg border border-ink/10 bg-white p-4 text-xs font-semibold"
            >
              <span className="flex items-center gap-2">
                <CreditCard size={16} />
                Card, UPI or mobile wallet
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
          </div>
          <button
            onClick={() =>
              notify(
                "Thank you for visiting. Feedback link will be available after settlement.",
              )
            }
            className="mt-5 flex items-center gap-2 text-xs font-bold text-moss"
          >
            <Star size={15} />
            Share a quick review
          </button>
        </main>
      </div>
    );

  return (
    <div className="min-h-screen bg-paper pb-24 text-ink">
      <header className="sticky top-0 z-20 flex items-center justify-between gap-2 border-b border-ink/10 bg-white/95 px-4 py-3 backdrop-blur">
        <b className="font-display text-lg">{restaurant.name}</b>
        <div className="flex items-center gap-2">
          <label className="sr-only" htmlFor="guest-language">Language</label>
          <select id="guest-language" aria-label="Language" value={language} onChange={(event) => setLanguage(event.target.value as "en" | "hi" | "kn")} className="max-w-[108px] rounded-lg border border-ink/10 bg-white px-2 py-2 text-[10px] font-semibold">
            {Object.entries(languageNames).map(([code, name]) => <option value={code} key={code}>{name}</option>)}
          </select>
          <button onClick={() => setShowBill(true)} className="rounded-full bg-paper px-3 py-2 text-xs font-bold">{table.label}⌄</button>
        </div>
      </header>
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
              if (restaurant.settings.wifiSsid)
                notify(
                  `WiFi: ${restaurant.settings.wifiSsid} · Password: ${restaurant.settings.wifiPassword || "Ask staff"}`,
                );
              else notify("Ask staff for guest WiFi details.");
            }}
            className="ml-auto flex items-center gap-1 text-xs font-bold"
          >
            <Wifi size={14} />
            {t("guest.wifi")}
          </button>
        </div>
        {activeTab === "Menu" ? (
          <main className="px-4">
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
                      <h3 className="m-0 text-xs font-bold">{item.name}</h3>
                      <b className="text-xs">{formatMoney(item.price)}</b>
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
                  <div className="flex items-end">
                    {cart[item._id] ? (
                      <div className="flex items-center gap-2 rounded-lg border border-ink/10 px-2 py-1">
                        <button
                          onClick={() =>
                            setCart((current) => ({
                              ...current,
                              [item._id]: Math.max(0, current[item._id] - 1),
                            }))
                          }
                          aria-label="Remove"
                        >
                          −
                        </button>
                        <b className="text-xs">{cart[item._id]}</b>
                        <button
                          onClick={() =>
                            setCart((current) => ({
                              ...current,
                              [item._id]: current[item._id] + 1,
                            }))
                          }
                          aria-label="Add"
                        >
                          +
                        </button>
                      </div>
                    ) : (
                      <button
                        onClick={() =>
                          setCart((current) => ({ ...current, [item._id]: 1 }))
                        }
                        className="flex items-center gap-1 rounded-lg border border-moss px-2 py-1.5 text-[9px] font-bold text-moss"
                      >
                        ADD <Plus size={11} />
                      </button>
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
            onInvite={() => void inviteTable()}
            onAnswer={(choice) => void answerQuestion(choice)}
          />
        )}
      </div>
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
            <div className="my-4 space-y-2 border-y border-ink/10 py-4">
              {Object.entries(cart)
                .filter(([, quantity]) => quantity > 0)
                .map(([id, quantity]) => {
                  const item = menu.find((entry) => entry._id === id);
                  return (
                    item && (
                      <p key={id} className="m-0 flex justify-between text-xs">
                        <span>
                          {quantity}× {item.name}
                        </span>
                        <b>{formatMoney(item.price * quantity)}</b>
                      </p>
                    )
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
  onInvite,
  onAnswer,
}: {
  game: GameSession | null;
  table: TableInfo;
  onInvite: () => void;
  onAnswer: (choice: number) => void;
}) {
  const isFrom = game?.fromTableId === table.id;
  const score = game
    ? `${isFrom ? game.scores.from : game.scores.to} – ${isFrom ? game.scores.to : game.scores.from}`
    : "";
  return (
    <section className="px-5 py-9">
      <div className="mx-auto max-w-md text-center">
        <div className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-lime-100 text-moss">
          <Sparkles size={23} />
        </div>
        <p className="mb-1 mt-4 text-[9px] font-bold tracking-[.16em] text-moss">
          AT {table.label.toUpperCase()}
        </p>
        <h2 className="m-0 font-display text-2xl font-extrabold">
          Pass the time, together.
        </h2>
        {!game || game.status === "pending" ? (
          <>
            <p className="mx-auto max-w-xs text-sm leading-6 text-ink/55">
              Challenge another table to quick trivia. Both tables play five
              questions live.
            </p>
            <button
              onClick={onInvite}
              className="mt-3 flex w-full items-center justify-center gap-2 rounded-lg bg-ink px-4 py-3 text-xs font-bold text-white"
            >
              Invite another table <ArrowRight size={15} />
            </button>
            {game?.status === "pending" && (
              <p className="mt-4 text-xs font-semibold text-moss">
                Waiting for the other table to accept…
              </p>
            )}
          </>
        ) : game.status === "completed" ? (
          <>
            <p className="mt-4 text-xs text-ink/55">Final score</p>
            <b className="mt-1 block font-display text-4xl">{score}</b>
            <button
              onClick={onInvite}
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
