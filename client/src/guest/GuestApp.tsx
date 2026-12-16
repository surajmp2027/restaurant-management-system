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
  Mic,
  MicOff,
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
  translations?: { hi?: { name?: string; description?: string }; kn?: { name?: string; description?: string } };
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
  settings: {
    wifiSsid?: string;
    wifiPassword?: string;
    currency?: string;
    orderingPaused?: boolean;
    gstin?: string;
    fssaiNumber?: string;
    address?: string;
    promos?: Array<{ code: string; discountPct: number; minOrder: number; label: string }>;
  };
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
  items?: { itemId: string; name: string; quantity: number; price?: number }[];
};
type QueuedOfflineOrder = {
  id: string;
  items: { itemId: string; quantity: number; options: { name: string; priceDelta: number }[] }[];
  tip: number;
  pinToken: string;
  promoCode?: string;
  createdAt: string;
};
type SpeechRecognitionResultEvent = {
  results: { [index: number]: { [index: number]: { transcript: string } } };
};
type SpeechRecognitionInstance = {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: SpeechRecognitionResultEvent) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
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
  const [pinToken, setPinToken] = useState(() => sessionStorage.getItem(`dinecore-pin-${tableCode}`) || "");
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
  const [guestId] = useState(() => localStorage.getItem("dinecore-guest-id") || (() => { const id = `g_${Math.random().toString(36).slice(2, 10)}`; localStorage.setItem("dinecore-guest-id", id); return id; })());
  const [payingOnline, setPayingOnline] = useState(false);
  const [isOffline, setIsOffline] = useState(() => (typeof navigator !== "undefined" ? !navigator.onLine : false));
  const [reconnecting, setReconnecting] = useState(false);
  const [offlineQueue, setOfflineQueue] = useState<QueuedOfflineOrder[]>(() => {
    try {
      const raw = localStorage.getItem(`dinecore-offline-orders-${tableCode}`);
      return raw ? (JSON.parse(raw) as QueuedOfflineOrder[]) : [];
    } catch {
      return [];
    }
  });
  const [listening, setListening] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState("");
  const [reviewSubmitting, setReviewSubmitting] = useState(false);
  const [reviewSubmitted, setReviewSubmitted] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [callModalOpen, setCallModalOpen] = useState(false);
  const [dietaryFilter, setDietaryFilter] = useState("All");
  const [unavailableIds, setUnavailableIds] = useState<string[]>([]);
  const [cartPulse, setCartPulse] = useState(false);
  const [promoCode, setPromoCode] = useState("");
  const [detailDish, setDetailDish] = useState<MenuItem | null>(null);
  const [graceNoteOrderId, setGraceNoteOrderId] = useState<string | null>(null);
  const [graceNoteText, setGraceNoteText] = useState("");
  const [liveOccupancy, setLiveOccupancy] = useState<{ availableTables: number; totalTables: number; estimatedWaitMinutes: number } | null>(null);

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
      liveOccupancy?: { availableTables: number; totalTables: number; estimatedWaitMinutes: number };
    }>(`/public/tables/${encodeURIComponent(tableCode)}`)
      .then(({ restaurant: venue, table: scannedTable, menu: items, sharedCart: sCart, recommendations: recs, liveOccupancy: occ }) => {
        setRestaurant(venue);
        setTable(scannedTable);
        setMenu(items);
        setSharedCart(sCart || []);
        setRecommendations(recs || []);
        if (occ) setLiveOccupancy(occ);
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
    const onOnline = () => {
      setIsOffline(false);
      void flushOfflineQueue();
    };
    const onOffline = () => setIsOffline(true);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    socket.on("connect", () => setReconnecting(false));
    socket.on("disconnect", () => setReconnecting(true));
    socket.on("connect_error", () => setReconnecting(true));
    socket.on("cart:updated", (updatedCart: SharedCartItem[]) => setSharedCart(updatedCart));
    socket.on("menu:updated", () => loadTableData());
    socket.on("menu:availability", (payload: { itemId?: string; isAvailable?: boolean; name?: string }) => {
      if (!payload?.itemId) return;
      setUnavailableIds((cur) =>
        payload.isAvailable === false
          ? [...new Set([...cur, payload.itemId!])]
          : cur.filter((id) => id !== payload.itemId),
      );
      if (payload.isAvailable === false && payload.name) {
        notify(`${payload.name} just sold out.`);
      }
    });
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
  const categoryMenu = menu.filter((item) => {
    const catOk = category === "All" || item.category === category;
    if (!catOk) return false;
    if (dietaryFilter === "All") return true;
    if (dietaryFilter === "Mild") return item.spiceLevel === "none" || item.spiceLevel === "mild";
    if (dietaryFilter === "Chef's Special") return Boolean(item.isCombo);
    return item.dietary.some((d) => d.toLowerCase() === dietaryFilter.toLowerCase());
  });
  const { exactMatches: visibleMenu, suggestions: searchSuggestions } = useMemo(
    () => smartSearchMenu(categoryMenu, menuSearch),
    [categoryMenu, menuSearch],
  );
  const cartKey = (itemId: string, opts: { name: string; priceDelta: number }[]) =>
    `${itemId}::${[...opts].map((o) => o.name).sort().join("|")}`;
  const dishName = (item: MenuItem) =>
    language === "hi" || language === "kn" ? item.translations?.[language]?.name || item.name : item.name;
  const dishDesc = (item: MenuItem) =>
    language === "hi" || language === "kn" ? item.translations?.[language]?.description || item.description : item.description;

  const itemCartQty = (itemId: string) =>
    cartLines.filter((l) => l.itemId === itemId).reduce((s, l) => s + l.quantity, 0);
  const addCartLine = (item: MenuItem, opts: { name: string; priceDelta: number }[], delta = 1) => {
    if (delta > 0) {
      setCartPulse(true);
      window.setTimeout(() => setCartPulse(false), 350);
    }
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
        sessionStorage.setItem(`dinecore-pin-${tableCode}`, res.pinToken);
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

  const persistOfflineQueue = (next: QueuedOfflineOrder[]) => {
    setOfflineQueue(next);
    try {
      if (next.length) localStorage.setItem(`dinecore-offline-orders-${tableCode}`, JSON.stringify(next));
      else localStorage.removeItem(`dinecore-offline-orders-${tableCode}`);
    } catch {
      // ignore storage quota errors
    }
  };

  const flushOfflineQueue = async () => {
    let current: QueuedOfflineOrder[] = [];
    try {
      const raw = localStorage.getItem(`dinecore-offline-orders-${tableCode}`);
      current = raw ? (JSON.parse(raw) as QueuedOfflineOrder[]) : [];
    } catch {
      current = [];
    }
    if (!current.length) return;
    const remaining: QueuedOfflineOrder[] = [];
    let syncedCount = 0;
    for (const queued of current) {
      try {
        const result = await apiFetch<{ order: GuestOrder }>(
          "/public/tables/" + encodeURIComponent(tableCode) + "/orders",
          {
            method: "POST",
            body: {
              items: queued.items,
              tip: queued.tip,
              pinToken: queued.pinToken,
              promoCode: queued.promoCode,
            },
          },
        );
        setOrders((prev) => [result.order, ...prev]);
        syncedCount += 1;
      } catch (err) {
        if (!navigator.onLine || err instanceof TypeError) {
          remaining.push(queued);
        }
      }
    }
    persistOfflineQueue(remaining);
    if (syncedCount > 0) {
      notify(`Synced ${syncedCount} offline order${syncedCount > 1 ? "s" : ""} to the kitchen!`);
    }
  };

  const startVoiceSearch = () => {
    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionInstance;
      webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
    };
    const Ctor = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!Ctor) {
      notify("Voice search is not supported in this browser.");
      return;
    }
    try {
      const recognition = new Ctor();
      recognition.lang = language === "hi" ? "hi-IN" : language === "kn" ? "kn-IN" : "en-IN";
      recognition.interimResults = false;
      recognition.maxAlternatives = 1;
      setListening(true);
      recognition.onresult = (event) => {
        const transcript = event.results?.[0]?.[0]?.transcript?.trim() || "";
        if (transcript) {
          setMenuSearch(transcript);
          notify(`Searching for “${transcript}”`);
        }
      };
      recognition.onerror = () => setListening(false);
      recognition.onend = () => setListening(false);
      recognition.start();
    } catch {
      setListening(false);
    }
  };

  const submitOrder = async () => {
    if (table?.pinRequired && !pinToken) {
      setPinModalOpen(true);
      return;
    }
    const items = cartLines
      .filter((l) => l.quantity > 0)
      .map((l) => ({ itemId: l.itemId, quantity: l.quantity, options: l.options }));
    if (!items.length) return;
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      const queued: QueuedOfflineOrder = {
        id: `off_${Date.now()}`,
        items,
        tip,
        pinToken,
        promoCode: promoCode.trim() || undefined,
        createdAt: new Date().toISOString(),
      };
      persistOfflineQueue([...offlineQueue, queued]);
      setCartLines([]);
      setConfirmOrder(false);
      setPromoCode("");
      setTip(0);
      notify("No signal — order saved offline and will auto-send when online.");
      return;
    }
    try {
      const result = await apiFetch<{ order: GuestOrder }>(
        "/public/tables/" + encodeURIComponent(tableCode) + "/orders",
        { method: "POST", body: { items, tip, pinToken, promoCode: promoCode.trim() || undefined } },
      );
      setOrders((current) => [result.order, ...current]);
      setCartLines([]);
      setConfirmOrder(false);
      setPromoCode("");
      setTip(0);
      notify(`${result.order.orderNumber} sent to the kitchen`);
    } catch (requestError) {
      if ((typeof navigator !== "undefined" && !navigator.onLine) || requestError instanceof TypeError) {
        const queued: QueuedOfflineOrder = {
          id: `off_${Date.now()}`,
          items,
          tip,
          pinToken,
          promoCode: promoCode.trim() || undefined,
          createdAt: new Date().toISOString(),
        };
        persistOfflineQueue([...offlineQueue, queued]);
        setCartLines([]);
        setConfirmOrder(false);
        setPromoCode("");
        setTip(0);
        notify("Connection dropped — order queued offline and will auto-send.");
        return;
      }
      const msg = requestError instanceof Error ? requestError.message : "Order could not be sent.";
      if (msg.toLowerCase().includes("pin")) {
        sessionStorage.removeItem(`dinecore-pin-${tableCode}`);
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
        sessionStorage.removeItem(`dinecore-pin-${tableCode}`);
        setPinToken("");
        setPinModalOpen(true);
      }
      notify(msg);
    }
  };
  const dishShareAmount = (
    order: GuestOrder,
    oi: { itemId: string; name: string; quantity: number; price?: number },
  ) => {
    const matched = menu.find((m) => m._id === oi.itemId);
    const unit = Number(oi.price ?? matched?.effectivePrice ?? matched?.price ?? 0);
    if (unit > 0) return unit * oi.quantity;
    const totalQty = Math.max(
      1,
      (order.items || []).reduce((s, x) => s + Number(x.quantity || 1), 0),
    );
    return Math.round((order.total / totalQty) * oi.quantity);
  };

  const myShareTotal = useMemo(() => {
    if (!splitByItemIds.length) return 0;
    let sum = 0;
    for (const order of openOrders) {
      if (splitByItemIds.includes(order.id)) {
        sum += order.total;
        continue;
      }
      (order.items || []).forEach((oi, idx) => {
        const key = `${order.id}:${idx}:${oi.itemId}`;
        if (splitByItemIds.includes(key)) {
          sum += dishShareAmount(order, oi);
        }
      });
    }
    return Math.round(sum);
  }, [splitByItemIds, openOrders, menu]);

  const payOnline = async () => {
    const selectedTotal = splitByItemIds.length
        ? myShareTotal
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
  const callWaiter = async (reason = "help", label = "Your waiter has been notified.") => {
    setCallModalOpen(false);
    try {
      await apiFetch(
        `/public/tables/${encodeURIComponent(tableCode)}/call-staff`,
        { method: "POST", body: { reason } },
      );
      notify(label);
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

  useEffect(() => {
    const hasActive = orders.some((o) => !["served", "cancelled"].includes(o.status.toLowerCase()));
    if (!hasActive) return;
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [orders]);

  if (loading)
    return (
      <div className="min-h-screen bg-paper p-5">
        <div className="mx-auto max-w-3xl animate-pulse space-y-4">
          <div className="h-12 rounded-xl bg-white" />
          <div className="h-44 rounded-2xl bg-ink/10" />
          <div className="flex gap-2">
            <div className="h-8 w-20 rounded-full bg-white" />
            <div className="h-8 w-24 rounded-full bg-white" />
            <div className="h-8 w-20 rounded-full bg-white" />
          </div>
          <div className="space-y-3">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-24 rounded-xl bg-white p-4" />
            ))}
          </div>
        </div>
      </div>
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
        {liveOccupancy && (
          <div className="flex items-center justify-center gap-2 border-b border-ink/5 bg-leaf/50 px-4 py-1.5 text-[11px] font-bold text-moss">
            <span className="h-2 w-2 rounded-full bg-moss" />
            {liveOccupancy.availableTables > 0
              ? `Live floor: ${liveOccupancy.availableTables} of ${liveOccupancy.totalTables} tables open · No wait`
              : `Live floor: Full · ~${liveOccupancy.estimatedWaitMinutes} min avg wait`}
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
            {openOrders.length > 0 && (
              <p className="mb-2 text-[11px] font-bold text-moss">
                Tap the exact dishes you ate to pay just your share:
              </p>
            )}
            {openOrders.map((order) => {
              const items = order.items || [];
              if (!items.length) {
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
              }
              return (
                <div key={order.id} className="border-b border-ink/5 py-3">
                  <div className="mb-1.5 flex items-center justify-between text-[11px] text-ink/55">
                    <b>{order.orderNumber}</b>
                    <span>{order.status}</span>
                  </div>
                  <div className="space-y-1.5">
                    {items.map((oi, idx) => {
                      const key = `${order.id}:${idx}:${oi.itemId}`;
                      const checked = splitByItemIds.includes(key);
                      const amt = dishShareAmount(order, oi);
                      return (
                        <label
                          key={key}
                          className={`flex cursor-pointer items-center justify-between rounded-lg border px-2.5 py-2 text-xs transition ${checked ? "border-moss bg-leaf/50" : "border-ink/10 bg-paper/40"}`}
                        >
                          <span className="flex items-center gap-2">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                setSplitByItemIds((cur) =>
                                  cur.includes(key) ? cur.filter((id) => id !== key) : [...cur, key],
                                )
                              }
                            />
                            <span>
                              {oi.quantity}× {oi.name}
                            </span>
                          </span>
                          <b>{formatMoney(amt)}</b>
                        </label>
                      );
                    })}
                  </div>
                </div>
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
                {payingOnline
                  ? "Processing UPI / Razorpay…"
                  : splitByItemIds.length > 0
                    ? `Pay My Share (${formatMoney(myShareTotal)}) via UPI`
                    : "Pay online (UPI / Razorpay)"}
              </span>
              <ChevronRight size={15} />
            </button>
            <button
              onClick={() => void requestCash()}
              className="flex w-full items-center justify-between rounded-lg bg-ink p-4 text-xs font-bold text-white"
            >
              <span>
                {splitByItemIds.length > 0
                  ? `Pay My Share (${formatMoney(myShareTotal)}) via Cash`
                  : "Ask staff to collect cash"}
              </span>
              <ArrowRight size={15} />
            </button>
            <button
              onClick={() => {
                const halfTax = Math.round((taxEstimate / 2) * 100) / 100;
                const lines = [
                  `${restaurant.name} — ${table.label}`,
                  restaurant.settings.address ? restaurant.settings.address : '',
                  restaurant.settings.gstin ? `GSTIN: ${restaurant.settings.gstin}` : '',
                  restaurant.settings.fssaiNumber ? `FSSAI: ${restaurant.settings.fssaiNumber}` : '',
                  `Date: ${new Date().toLocaleString()}`,
                  `--------------------------------`,
                  ...orders.map((o) => `${o.orderNumber} (${o.status}): ${formatMoney(o.total)}`),
                  `--------------------------------`,
                  `Subtotal: ${formatMoney(billSubtotal)}`,
                  `CGST: ${formatMoney(halfTax)}`,
                  `SGST: ${formatMoney(taxEstimate - halfTax)}`,
                  `Tips: ${formatMoney(tipTotal)}`,
                  `Total: ${formatMoney(billSubtotal + taxEstimate + tipTotal)}`,
                ].filter(Boolean).join("\n");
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
                placeholder={reviewRating <= 3 ? "Tell the manager what went wrong right now — we'll fix it at your table." : "Tell us what you liked (optional)"}
                className="mt-3 w-full rounded-lg border border-ink/15 p-2.5 text-xs"
              />
              {reviewRating <= 3 && (
                <p className="mb-0 mt-1.5 rounded-md bg-orange-50 px-2.5 py-1.5 text-[10px] font-semibold text-coral">
                  Urgent table recovery: This goes directly to the floor manager immediately.
                </p>
              )}
              {reviewSubmitted && reviewRating >= 4 && (
                <p className="mb-0 mt-1.5 rounded-md bg-leaf/50 px-2.5 py-1.5 text-[10px] font-semibold text-moss">
                  Glad you loved it! Feel free to share your experience on Google Reviews too.
                </p>
              )}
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
      {liveOccupancy && (
        <div className="flex items-center justify-center gap-2 border-b border-ink/5 bg-leaf/50 px-4 py-1.5 text-[11px] font-bold text-moss">
          <span className="h-2 w-2 rounded-full bg-moss" />
          {liveOccupancy.availableTables > 0
            ? `Live floor: ${liveOccupancy.availableTables} of ${liveOccupancy.totalTables} tables open · No wait`
            : `Live floor: Full · ~${liveOccupancy.estimatedWaitMinutes} min avg wait`}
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
                void navigator.clipboard?.writeText(pass).catch(() => { });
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
        {restaurant.settings.orderingPaused && (
          <div className="mx-4 mt-3 rounded-xl border border-coral/30 bg-orange-50 px-4 py-2.5 text-xs font-semibold text-coral">
            Kitchen is currently at peak rush — online QR ordering is temporarily paused. You can still browse the menu or call your server.
          </div>
        )}
        {activeTab === "Menu" ? (
          <main className="px-4">
            {openOrders.length > 0 && (
              <section className="mt-4 rounded-xl border border-moss/20 bg-white p-4 shadow-panel">
                <p className="m-0 text-[9px] font-bold tracking-[.16em] text-moss">LIVE ORDER TRACKER</p>
                <div className="mt-2 space-y-2.5">
                  {openOrders.slice(0, 3).map((ord) => {
                    const steps = ["received", "preparing", "ready", "served"];
                    const idx = Math.max(0, steps.indexOf(ord.status.toLowerCase()));
                    const estMins = Math.max(1, ord.estimatedMinutes || 12);
                    const totalMs = estMins * 60000;
                    const createdMs = ord.createdAt ? new Date(ord.createdAt).getTime() : nowMs;
                    const elapsedMs = Math.max(0, nowMs - createdMs);
                    const remainingSec = Math.max(0, Math.ceil((totalMs - elapsedMs) / 1000));
                    const remMin = Math.floor(remainingSec / 60);
                    const remSec = remainingSec % 60;
                    const isReadyOrServed = ["ready", "served"].includes(ord.status.toLowerCase());
                    const progressPct = isReadyOrServed
                      ? 100
                      : Math.min(95, Math.max(8, Math.round((elapsedMs / totalMs) * 100)));
                    return (
                      <div key={ord.id} className="rounded-lg bg-paper p-3 text-xs">
                        <div className="flex items-center justify-between font-bold">
                          <span>{ord.orderNumber}</span>
                          <span className={isReadyOrServed ? "text-moss" : remainingSec <= 60 ? "text-coral" : "text-moss"}>
                            {ord.status.toLowerCase() === "ready"
                              ? "Ready to serve!"
                              : remainingSec > 0
                                ? `${remMin}m ${String(remSec).padStart(2, "0")}s left (~${estMins}m)`
                                : "Finishing up…"}
                          </span>
                        </div>
                        <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-white">
                          <div
                            className={`h-full rounded-full transition-all duration-700 ${isReadyOrServed ? "bg-moss" : "bg-gradient-to-r from-moss to-citrus"}`}
                            style={{ width: `${progressPct}%` }}
                          />
                        </div>
                        <div className="mt-2 grid grid-cols-4 gap-1">
                          {steps.map((st, i) => (
                            <div key={st} className={`rounded py-1 text-center text-[9px] font-bold capitalize ${i <= idx ? "bg-moss text-white" : "bg-white text-ink/40"}`}>
                              {st}
                            </div>
                          ))}
                        </div>
                        {ord.items && ord.items.length > 0 && (
                          <div className="mt-2 flex flex-wrap gap-1.5">
                            {ord.items.slice(0, 3).map((oi) => {
                              const matched = menu.find((m) => m._id === oi.itemId);
                              if (!matched || unavailableIds.includes(matched._id)) return null;
                              return (
                                <button
                                  key={`${ord.id}-${oi.itemId}`}
                                  type="button"
                                  onClick={() => {
                                    addCartLine(matched, [], 1);
                                    notify(`Added +1 ${dishName(matched)} to cart`);
                                  }}
                                  className="rounded-full border border-moss/30 bg-white px-2 py-0.5 text-[9px] font-bold text-moss hover:bg-leaf/40"
                                >
                                  +1 Repeat {dishName(matched)}
                                </button>
                              );
                            })}
                          </div>
                        )}
                        {ord.status.toLowerCase() === "received" && (!ord.createdAt || nowMs - new Date(ord.createdAt).getTime() <= 5 * 60 * 1000) && (
                          <div className="mt-2 flex flex-wrap items-center gap-1.5 border-t border-ink/5 pt-2">
                            {graceNoteOrderId === ord.id ? (
                              <>
                                <input
                                  value={graceNoteText}
                                  onChange={(e) => setGraceNoteText(e.target.value)}
                                  placeholder="Kitchen note (e.g. no onion)"
                                  className="min-w-[140px] flex-1 rounded border border-ink/15 bg-white px-2 py-1 text-[10px]"
                                />
                                <button
                                  type="button"
                                  onClick={async () => {
                                    try {
                                      await apiFetch(`/public/tables/${encodeURIComponent(tableCode)}/orders/${ord.id}/grace`, {
                                        method: "PATCH",
                                        body: { action: "note", notes: graceNoteText },
                                      });
                                      setGraceNoteOrderId(null);
                                      notify("Kitchen note updated.");
                                    } catch (err) {
                                      notify(err instanceof Error ? err.message : "Could not update note.");
                                    }
                                  }}
                                  className="rounded bg-ink px-2 py-1 text-[9px] font-bold text-white"
                                >
                                  Save note
                                </button>
                              </>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  onClick={() => { setGraceNoteOrderId(ord.id); setGraceNoteText(""); }}
                                  className="rounded border border-ink/15 bg-white px-2 py-0.5 text-[9px] font-bold"
                                >
                                  Edit note
                                </button>
                                <button
                                  type="button"
                                  onClick={async () => {
                                    try {
                                      await apiFetch(`/public/tables/${encodeURIComponent(tableCode)}/orders/${ord.id}/grace`, {
                                        method: "PATCH",
                                        body: { action: "cancel" },
                                      });
                                      setOrders((cur) => cur.filter((x) => x.id !== ord.id));
                                      notify(`${ord.orderNumber} cancelled.`);
                                    } catch (err) {
                                      notify(err instanceof Error ? err.message : "Could not cancel order.");
                                    }
                                  }}
                                  className="rounded border border-coral/30 bg-orange-50 px-2 py-0.5 text-[9px] font-bold text-coral"
                                >
                                  Undo / Cancel
                                </button>
                              </>
                            )}
                          </div>
                        )}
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
                onClick={() => setCallModalOpen(true)}
                className="rounded-full border border-ink/15 bg-white px-3 py-2 text-[10px] font-bold hover:border-moss"
              >
                {t("guest.needHelp")}
              </button>
            </div>
            <div className="mb-2.5 flex gap-1.5 overflow-x-auto pb-1">
              {["All", "Veg", "Vegan", "Gluten-Free", "Mild", "Chef's Special"].map((tag) => (
                <button
                  key={tag}
                  type="button"
                  onClick={() => setDietaryFilter(tag)}
                  className={`whitespace-nowrap rounded-full border px-2.5 py-1 text-[10px] font-bold transition ${dietaryFilter === tag ? "border-moss bg-leaf text-moss" : "border-ink/10 bg-white text-ink/60"}`}
                >
                  {tag === "All" ? "All diets" : tag}
                </button>
              ))}
            </div>
            <div className="relative mb-3">
              <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink/45" />
              <input
                value={menuSearch}
                onChange={(e) => setMenuSearch(e.target.value)}
                placeholder="Search dishes, e.g. chai, dosa, spicy, paneer…"
                className="w-full rounded-xl border border-ink/10 bg-white py-2.5 pl-9 pr-16 text-xs outline-none focus:border-moss"
              />
              {menuSearch && (
                <button
                  type="button"
                  onClick={() => setMenuSearch("")}
                  aria-label="Clear search"
                  className="absolute right-9 top-1/2 -translate-y-1/2 text-ink/45 hover:text-ink"
                >
                  <X size={14} />
                </button>
              )}
              <button
                type="button"
                onClick={startVoiceSearch}
                aria-label="Voice search"
                title="Voice search"
                className={`absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-1 transition ${listening ? "animate-pulse bg-coral text-white" : "text-ink/50 hover:text-moss"}`}
              >
                {listening ? <MicOff size={14} /> : <Mic size={14} />}
              </button>
            </div>
            {offlineQueue.length > 0 && (
              <div className="mb-3 flex items-center justify-between rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] font-bold text-amber-900">
                <span>
                  {offlineQueue.length} offline order{offlineQueue.length > 1 ? "s" : ""} queued — auto-sends when signal returns
                </span>
                {!isOffline && (
                  <button
                    type="button"
                    onClick={() => void flushOfflineQueue()}
                    className="rounded-md bg-amber-600 px-2.5 py-1 text-[10px] text-white"
                  >
                    Sync now
                  </button>
                )}
              </div>
            )}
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
                  <button
                    type="button"
                    onClick={() => setDetailDish(item)}
                    className="grid h-24 w-24 shrink-0 place-items-center overflow-hidden rounded-lg bg-leaf/60 text-left"
                    title="View dish details"
                  >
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
                  </button>
                  <div className="min-w-0 flex-1 py-1">
                    <div className="flex justify-between gap-2">
                      <h3 className="m-0 text-xs font-bold">
                        {dishName(item)}
                        {unavailableIds.includes(item._id) && <span className="ml-1.5 rounded bg-orange-100 px-1.5 py-0.5 text-[9px] text-coral">Sold out</span>}
                        {item.isCombo && <span className="ml-1.5 rounded bg-citrus/40 px-1.5 py-0.5 text-[9px]">Combo</span>}
                        {item.isHappyHour && <span className="ml-1.5 rounded bg-orange-100 px-1.5 py-0.5 text-[9px] text-coral">Happy Hour</span>}
                      </h3>
                      <b className="text-xs">
                        {item.isHappyHour && <s className="mr-1 text-[10px] text-ink/40">{formatMoney(item.price)}</s>}
                        {formatMoney(itemPrice(item))}
                      </b>
                    </div>
                    <p className="mb-2 mt-1 text-[10px] leading-4 text-ink/55">
                      {dishDesc(item)}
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
          <span className={`grid h-7 w-7 place-items-center rounded-lg bg-citrus text-xs font-extrabold text-ink transition-transform ${cartPulse ? "scale-125" : "scale-100"}`}>
            {count}
          </span>
          <b className="flex-1 text-left text-xs">View cart &amp; review order</b>
          <b className="text-xs">{formatMoney(subtotal)}</b>
          <ArrowRight size={16} />
        </button>
      )}
      {detailDish && (
        <div
          onClick={() => setDetailDish(null)}
          className="fixed inset-0 z-[999] grid place-items-center bg-black/65 p-4 backdrop-blur-sm"
        >
          <section
            onClick={(e) => e.stopPropagation()}
            className="morph-detail-enter relative w-full max-w-sm overflow-hidden rounded-2xl bg-white shadow-2xl"
          >
            <button onClick={() => setDetailDish(null)} aria-label="Close" className="absolute right-3 top-3 z-10 grid h-8 w-8 place-items-center rounded-full bg-white/90 text-ink shadow">
              <X size={16} />
            </button>
            <div className="h-48 w-full bg-leaf/50">
              {detailDish.imageUrl ? (
                <img src={detailDish.imageUrl} alt={detailDish.name} className="h-full w-full object-cover" />
              ) : (
                <div className="grid h-full w-full place-items-center text-5xl">🍽️</div>
              )}
            </div>
            <div className="p-5">
              <div className="flex items-start justify-between gap-2">
                <h2 className="m-0 font-display text-xl font-extrabold">{dishName(detailDish)}</h2>
                <b className="text-sm text-moss">{formatMoney(itemPrice(detailDish))}</b>
              </div>
              <p className="mt-1.5 text-xs leading-5 text-ink/65">{dishDesc(detailDish) || "Freshly prepared to order by our kitchen."}</p>
              <div className="mt-3 flex flex-wrap gap-1.5 text-[10px] font-bold">
                <span className="rounded-full bg-paper px-2.5 py-1">Prep ~{detailDish.prepMinutes || 12} min</span>
                <span className="rounded-full bg-paper px-2.5 py-1">{detailDish.spiceLevel} spice</span>
                <span className="rounded-full bg-paper px-2.5 py-1">{detailDish.portion || "1 serving"}</span>
                {detailDish.dietary.map((d) => <span key={d} className="rounded-full bg-leaf px-2.5 py-1 text-moss">{d}</span>)}
              </div>
              {detailDish.allergens.length > 0 && (
                <p className="mb-0 mt-2.5 text-[10px] text-coral">Allergens: {detailDish.allergens.join(", ")}</p>
              )}
              <button
                type="button"
                disabled={unavailableIds.includes(detailDish._id)}
                onClick={() => {
                  const dish = detailDish;
                  setDetailDish(null);
                  if (dish.options?.length) setOptionItem(dish);
                  else addCartLine(dish, [], 1);
                }}
                className="mt-4 w-full rounded-xl bg-ink py-3 text-xs font-bold text-white disabled:opacity-50"
              >
                {unavailableIds.includes(detailDish._id) ? "Currently Sold Out" : "Add to order"}
              </button>
            </div>
          </section>
        </div>
      )}
      {callModalOpen && (
        <div className="fixed inset-0 z-40 grid place-items-center bg-ink/55 p-4">
          <section className="relative w-full max-w-sm rounded-2xl bg-white p-5 shadow-2xl">
            <button onClick={() => setCallModalOpen(false)} aria-label="Close" className="absolute right-4 top-4">
              <X size={18} />
            </button>
            <p className="m-0 text-[9px] font-bold uppercase tracking-[.16em] text-moss">{table.label}</p>
            <h2 className="mb-1 mt-1 font-display text-xl font-extrabold">How can your server help?</h2>
            <p className="mb-4 mt-0 text-xs text-ink/55">Tap one option so staff bring exactly what you need.</p>
            <div className="grid grid-cols-2 gap-2">
              {[
                { reason: "water", label: "Water / Ice", msg: "Waiter notified for water / ice." },
                { reason: "cutlery", label: "Extra Cutlery", msg: "Waiter notified for extra cutlery." },
                { reason: "pack", label: "Pack Leftovers", msg: "Waiter notified to pack leftovers." },
                { reason: "bill", label: "Ready for Bill", msg: "Waiter notified that you're ready for the bill." },
                { reason: "help", label: "Need Assistance", msg: "Your waiter has been notified." },
              ].map((opt) => (
                <button
                  key={opt.reason}
                  type="button"
                  onClick={() => void callWaiter(opt.reason, opt.msg)}
                  className="rounded-xl border border-ink/10 bg-paper px-3 py-3 text-left text-xs font-bold hover:border-moss hover:bg-leaf/40"
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </section>
        </div>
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
            <div className="mb-3 flex items-center gap-2">
              <input
                value={promoCode}
                onChange={(e) => setPromoCode(e.target.value.toUpperCase())}
                placeholder="Promo code (e.g. LUNCH15)"
                className="flex-1 rounded-lg border border-ink/15 px-3 py-1.5 text-xs uppercase"
              />
              {(restaurant.settings.promos || []).slice(0, 2).map((p) => (
                <button
                  key={p.code}
                  type="button"
                  onClick={() => setPromoCode(p.code)}
                  className="rounded-lg bg-leaf px-2.5 py-1.5 text-[10px] font-bold text-moss"
                >
                  {p.code} (-{p.discountPct}%)
                </button>
              ))}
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
            {recommendations.filter((r) => itemCartQty(r._id) === 0 && !unavailableIds.includes(r._id)).length > 0 && (
              <div className="mb-4 rounded-xl bg-paper p-2.5">
                <p className="m-0 mb-1.5 text-[9px] font-bold uppercase tracking-wider text-moss">Pairs great with…</p>
                <div className="flex gap-2 overflow-x-auto">
                  {recommendations
                    .filter((r) => itemCartQty(r._id) === 0 && !unavailableIds.includes(r._id))
                    .slice(0, 3)
                    .map((rec) => (
                      <button
                        key={rec._id}
                        type="button"
                        onClick={() => addCartLine(rec, [])}
                        className="shrink-0 rounded-lg border border-ink/10 bg-white px-2.5 py-1.5 text-left text-[10px] font-bold hover:border-moss"
                      >
                        + {rec.name} · {formatMoney(itemPrice(rec))}
                      </button>
                    ))}
                </div>
              </div>
            )}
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
