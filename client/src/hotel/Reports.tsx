import { useEffect, useState } from 'react';
import { ArrowDownToLine, BarChart3, Clock3, FileText, Printer, ShieldCheck } from 'lucide-react';
import { apiFetch } from '../api';
import { PaginationBar, usePagination } from '../components/Pagination';

type Report = {
  from: string;
  to: string;
  summary: { orders: number; gross: number; tips: number; settled: number; unpaid: number; avgTurnoverMinutes?: number };
  popularItems: { _id: string; quantity: number; sales: number; cost?: number; profit?: number }[];
  settlements: { _id: string; amount: number; count: number }[];
  peakHours?: { hour: number; orders: number; sales: number }[];
};

type ZReport = {
  date: string;
  totalOrders: number;
  cancelledOrders: number;
  grossSales: number;
  netSales: number;
  taxTotal: number;
  tipTotal: number;
  cashTotal: number;
  onlineTotal: number;
  unpaidTotal: number;
};

type AuditEntry = {
  _id: string;
  actorName: string;
  actorRole: string;
  action: string;
  details: string;
  createdAt: string;
};

type ShiftSummary = {
  waiterCollections: { waiterName: string; role: string; billsSettled: number; cashCollected: number }[];
  stationPrep: { station: string; totalOrders: number; servedCount: number; avgPrepMinutes: number | null }[];
  tableCalls: { resolvedToday: number; openNow: number };
  pendingCashHandovers: { orderId: string; orderNumber: string; tableLabel: string; total: number }[];
  pendingCashTotal: number;
  pettyCashEntries?: { id?: string; amount: number; reason: string; receiptNote?: string; actorName: string; createdAt: string }[];
  pettyCashTotal?: number;
};

const today = new Date().toISOString().slice(0, 10);
const inr = (amount: number) => `₹${Number(amount || 0).toLocaleString('en-IN')}`;

export default function Reports() {
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const [report, setReport] = useState<Report | null>(null);
  const [zReport, setZReport] = useState<ZReport | null>(null);
  const [shiftSummary, setShiftSummary] = useState<ShiftSummary | null>(null);
  const [wastageSummary, setWastageSummary] = useState<{ reasons: { reason: string; count: number; totalLoss: number }[]; totalLoss: number } | null>(null);
  const [gstin, setGstin] = useState('');
  const [fssaiNumber, setFssaiNumber] = useState('');
  const [hotelAddress, setHotelAddress] = useState('');
  const [promoCodeInput, setPromoCodeInput] = useState('');
  const [promoPctInput, setPromoPctInput] = useState('15');
  const [promoMinInput, setPromoMinInput] = useState('499');
  const [promos, setPromos] = useState<Array<{ code: string; discountPct: number; minOrder: number; label: string }>>([]);
  const [savingGst, setSavingGst] = useState(false);
  const [ownerPhone, setOwnerPhone] = useState('');
  const [eodDigest, setEodDigest] = useState<{ summaryText: string; whatsappUrl: string } | null>(null);
  const [auditLogs, setAuditLogs] = useState<AuditEntry[]>([]);
  const auditPagination = usePagination(auditLogs, 10);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [pettyAmount, setPettyAmount] = useState('');
  const [pettyReason, setPettyReason] = useState('');
  const [pettyReceipt, setPettyReceipt] = useState('');
  const [pettySaving, setPettySaving] = useState(false);
  const [denomCounts, setDenomCounts] = useState<Record<number, number>>({ 500: 0, 200: 0, 100: 0, 50: 0, 20: 0, 10: 0 });
  const countedCashTotal = Object.entries(denomCounts).reduce((sum, [denom, qty]) => sum + Number(denom) * (Number(qty) || 0), 0);

  const load = async () => {
    setLoading(true); setError('');
    const token = localStorage.getItem('dinecore-token') || '';
    try {
      const [rep, zRes, auditRes, shiftRes, wasteRes, settingsRes] = await Promise.all([
        apiFetch<Report>(`/reports/range?from=${from}&to=${to}`, { token }),
        apiFetch<{ zReport: ZReport }>(`/reports/z-report?date=${to}`, { token }),
        apiFetch<{ logs: AuditEntry[] }>('/audit-logs', { token }).catch(() => ({ logs: [] })),
        apiFetch<ShiftSummary>('/hotel/shift-summary', { token }).catch(() => null),
        apiFetch<{ reasons: { reason: string; count: number; totalLoss: number }[]; totalLoss: number }>('/hotel/wastage-summary', { token }).catch(() => null),
        apiFetch<{ settings: { gstin?: string; fssaiNumber?: string; address?: string; promos?: Array<{ code: string; discountPct: number; minOrder: number; label: string }> } }>('/hotel/settings', { token }).catch(() => null),
      ]);
      setReport(rep);
      setZReport(zRes.zReport);
      setAuditLogs(auditRes.logs);
      setShiftSummary(shiftRes);
      setWastageSummary(wasteRes);
      if (settingsRes?.settings) {
        setGstin(settingsRes.settings.gstin || '');
        setFssaiNumber(settingsRes.settings.fssaiNumber || '');
        setHotelAddress(settingsRes.settings.address || '');
        setPromos(settingsRes.settings.promos || []);
      }
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Could not load report data.');
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => { void load(); }, []);

  const exportExcel = async () => {
    if (!report) return;
    const ExcelJS = await import('exceljs');
    const workbook = new ExcelJS.Workbook();
    const summary = workbook.addWorksheet('Summary');
    summary.addRows([
      ['Sales & Z-Report'], ['From', report.from], ['Through', report.to], [],
      ['Metric', 'Value'],
      ['Orders', report.summary.orders],
      ['Gross sales', report.summary.gross],
      ['Settled', report.summary.settled],
      ['Outstanding', report.summary.unpaid],
      ['Tips', report.summary.tips],
      ['Avg turnover (min)', report.summary.avgTurnoverMinutes || 0],
    ]);
    summary.getRow(1).font = { bold: true, size: 16 };
    summary.getRow(5).font = { bold: true };
    summary.columns = [{ width: 24 }, { width: 22 }];

    const items = workbook.addWorksheet('Item Profitability');
    items.columns = [
      { header: 'Menu item', key: 'name', width: 34 },
      { header: 'Quantity', key: 'quantity', width: 15 },
      { header: 'Sales', key: 'sales', width: 18 },
      { header: 'Recipe Cost', key: 'cost', width: 18 },
      { header: 'Profit', key: 'profit', width: 18 },
    ];
    items.addRows(report.popularItems.map((item) => ({
      name: item._id,
      quantity: item.quantity,
      sales: item.sales,
      cost: item.cost || 0,
      profit: item.profit ?? item.sales,
    })));
    items.getRow(1).font = { bold: true };
    const blob = new Blob([await workbook.xlsx.writeBuffer()], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    saveBlob(blob, `hotel-sales-${from}-to-${to}.xlsx`);
  };

  const exportPdf = async () => {
    if (!report) return;
    const { jsPDF } = await import('jspdf');
    const pdf = new jsPDF();
    pdf.setFontSize(19); pdf.text('Sales & Closing Z-Report', 18, 22);
    pdf.setFontSize(10); pdf.text(`Period: ${report.from} to ${report.to}`, 18, 31);
    pdf.setFontSize(12); pdf.text('Summary', 18, 44);
    const metrics = [
      ['Orders', String(report.summary.orders)],
      ['Gross sales', inr(report.summary.gross)],
      ['Settled', inr(report.summary.settled)],
      ['Outstanding', inr(report.summary.unpaid)],
      ['Tips', inr(report.summary.tips)],
      ['Cash (Z-Report)', inr(zReport?.cashTotal || 0)],
      ['Online/UPI (Z-Report)', inr(zReport?.onlineTotal || 0)],
    ];
    metrics.forEach(([label, amount], index) => pdf.text(`${label}: ${amount}`, 18, 54 + index * 8));
    pdf.text('Popular menu items', 18, 118);
    report.popularItems.slice(0, 12).forEach((item, index) =>
      pdf.text(`${index + 1}. ${item._id} · ${item.quantity} sold · ${inr(item.sales)}`, 18, 128 + index * 7),
    );
    pdf.save(`hotel-sales-${from}-to-${to}.pdf`);
  };

  const maxHourOrders = Math.max(1, ...(report?.peakHours?.map((h) => h.orders) || [1]));

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="mb-1 text-[9px] font-bold tracking-[.16em] text-moss">BUSINESS PERFORMANCE</p>
          <h1 className="m-0 font-display text-3xl font-extrabold">Sales, margins & Z-report</h1>
          <p className="mb-0 mt-1 text-sm text-ink/55">Profitability, peak-hour heatmap, closing Z-report, and audit logs.</p>
        </div>
        <div className="flex gap-2">
          <button disabled={!report} onClick={() => void exportExcel()} className="flex items-center gap-2 rounded-lg border border-ink/15 bg-white px-3 py-2.5 text-xs font-bold disabled:opacity-50"><ArrowDownToLine size={15} />Excel</button>
          <button disabled={!report} onClick={exportPdf} className="flex items-center gap-2 rounded-lg bg-ink px-3 py-2.5 text-xs font-bold text-white disabled:opacity-50"><FileText size={15} />PDF</button>
        </div>
      </header>

      <section className="flex flex-wrap items-end gap-3 rounded-xl border border-ink/5 bg-white p-4 shadow-panel">
        <label className="text-[10px] font-bold">From<input type="date" value={from} onChange={(event) => setFrom(event.target.value)} className="mt-1.5 block rounded-lg border border-ink/10 px-3 py-2 text-xs" /></label>
        <label className="text-[10px] font-bold">Through<input type="date" value={to} onChange={(event) => setTo(event.target.value)} className="mt-1.5 block rounded-lg border border-ink/10 px-3 py-2 text-xs" /></label>
        <button onClick={() => void load()} disabled={loading} className="flex items-center gap-2 rounded-lg bg-ink px-4 py-2.5 text-xs font-bold text-white disabled:opacity-50"><BarChart3 size={15} />{loading ? 'Loading…' : 'Run report'}</button>
      </section>

      {error && <p role="alert" className="rounded-lg bg-orange-50 p-3 text-xs text-coral">{error}</p>}

      {loading && !report && (
        <div className="animate-pulse space-y-4">
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-6">
            {[1, 2, 3, 4, 5, 6].map((i) => <div key={i} className="h-20 rounded-xl bg-white" />)}
          </div>
          <div className="h-44 rounded-xl bg-white" />
        </div>
      )}

      {report && (
        <>
          <section className="grid grid-cols-2 gap-3 xl:grid-cols-6">
            {[
              ['Orders', report.summary.orders],
              ['Gross sales', inr(report.summary.gross)],
              ['Settled', inr(report.summary.settled)],
              ['Outstanding', inr(report.summary.unpaid)],
              ['Tips', inr(report.summary.tips)],
              ['Avg turnover', `${report.summary.avgTurnoverMinutes || 0} min`],
            ].map(([label, value]) => (
              <article key={String(label)} className="rounded-xl border border-ink/5 bg-white p-4 shadow-panel">
                <small className="text-[10px] font-semibold text-ink/55">{String(label)}</small>
                <b className="mt-2 block font-display text-xl font-extrabold">{String(value)}</b>
              </article>
            ))}
          </section>

          {zReport && (
            <section className="rounded-xl border border-ink/5 bg-white p-5 shadow-panel">
              <header className="mb-3 flex items-center justify-between">
                <div>
                  <h2 className="m-0 text-sm font-bold">Daily Closing Z-Report ({zReport.date})</h2>
                  <p className="mb-0 mt-1 text-[10px] text-ink/50">Cash vs. online breakdown, taxes, tips, and cancelled tickets.</p>
                </div>
                <Clock3 size={16} className="text-moss" />
              </header>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-8">
                {[
                  ['Net sales', inr(zReport.netSales)],
                  ['Taxes', inr(zReport.taxTotal)],
                  ['Tips', inr(zReport.tipTotal)],
                  ['Gross', inr(zReport.grossSales)],
                  ['Cash', inr(zReport.cashTotal)],
                  ['Online / UPI', inr(zReport.onlineTotal)],
                  ['Unpaid', inr(zReport.unpaidTotal)],
                  ['Cancelled', zReport.cancelledOrders],
                ].map(([k, v]) => (
                  <div key={String(k)} className="rounded-lg bg-paper p-3">
                    <small className="block text-[9px] font-semibold text-ink/50">{String(k)}</small>
                    <b className="mt-1 block text-xs">{String(v)}</b>
                  </div>
                ))}
              </div>
            </section>
          )}

          {report.peakHours && (
            <section className="rounded-xl border border-ink/5 bg-white p-5 shadow-panel">
              <header className="mb-3">
                <h2 className="m-0 text-sm font-bold">Peak-hour heatmap</h2>
                <p className="mb-0 mt-1 text-[10px] text-ink/50">Order volume by hour of day (00:00 – 23:00).</p>
              </header>
              <div className="grid grid-cols-12 gap-1.5 sm:grid-cols-24">
                {report.peakHours.map((slot) => {
                  const intensity = slot.orders / maxHourOrders;
                  const bg = slot.orders === 0 ? 'bg-paper text-ink/40' : intensity > 0.65 ? 'bg-ink text-white' : intensity > 0.3 ? 'bg-moss text-white' : 'bg-leaf text-moss';
                  return (
                    <div key={slot.hour} title={`${slot.hour}:00 · ${slot.orders} orders · ${inr(slot.sales)}`} className={`rounded-md p-2 text-center ${bg}`}>
                      <span className="block text-[9px] font-bold">{String(slot.hour).padStart(2, '0')}</span>
                      <b className="text-[10px]">{slot.orders}</b>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          <section className="overflow-hidden rounded-xl border border-ink/5 bg-white shadow-panel">
            <header className="border-b border-ink/5 p-4">
              <h2 className="m-0 text-sm font-bold">Item profitability & popularity</h2>
              <p className="mb-0 mt-1 text-[10px] text-ink/50">Revenue vs. recipe ingredient cost.</p>
            </header>
            <div className="divide-y divide-ink/5">
              {report.popularItems.map((item, index) => (
                <div key={item._id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                  <span className="grid h-8 w-8 place-items-center rounded-lg bg-paper text-[10px] font-bold text-ink/50">{String(index + 1).padStart(2, '0')}</span>
                  <b className="flex-1 text-xs">{item._id}</b>
                  <span className="text-[10px] text-ink/50">{item.quantity} sold</span>
                  <span className="text-[10px] text-ink/50">Cost {inr(item.cost || 0)}</span>
                  <span className="text-[10px] font-bold text-moss">Profit {inr(item.profit ?? item.sales)}</span>
                  <b className="w-24 text-right text-xs">{inr(item.sales)}</b>
                </div>
              ))}
              {report.popularItems.length === 0 && <p className="p-5 text-xs text-ink/50">No sales in this date range.</p>}
            </div>
          </section>

          {shiftSummary && (
            <section className="rounded-xl border border-ink/5 bg-white p-4 shadow-panel">
              <header className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-ink/5 pb-3">
                <div>
                  <p className="m-0 text-[9px] font-bold uppercase tracking-[.16em] text-moss">End-of-Shift Handover</p>
                  <h2 className="m-0 mt-0.5 text-sm font-bold">Waiter cash ledger, station prep &amp; table calls</h2>
                </div>
                <div className="flex flex-wrap items-center gap-2 print:hidden">
                  <input
                    value={ownerPhone}
                    onChange={(e) => setOwnerPhone(e.target.value)}
                    placeholder="Owner WhatsApp (+91…)"
                    className="w-40 rounded-lg border border-ink/15 px-2.5 py-1.5 text-xs"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        const res = await apiFetch<{ summaryText: string; whatsappUrl: string }>(
                          `/hotel/eod-digest${ownerPhone.trim() ? `?phone=${encodeURIComponent(ownerPhone.trim())}` : ''}`,
                          { token: localStorage.getItem('dinecore-token') || '' },
                        );
                        setEodDigest(res);
                        if (res.whatsappUrl) {
                          window.open(res.whatsappUrl, '_blank', 'noopener,noreferrer');
                        }
                      } catch (err) {
                        setError(err instanceof Error ? err.message : 'Could not build EOD digest.');
                      }
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-moss px-3 py-1.5 text-xs font-bold text-white"
                  >
                    Send EOD Owner Summary
                  </button>
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-ink/15 px-3 py-1.5 text-xs font-bold hover:bg-paper"
                  >
                    <Printer size={13} /> Print shift sheet
                  </button>
                </div>
              </header>
              {eodDigest && (
                <pre className="mb-3 whitespace-pre-wrap rounded-lg border border-moss/25 bg-leaf/40 p-3 font-sans text-xs text-ink">
                  {eodDigest.summaryText}
                </pre>
              )}
              <div className="grid gap-4 lg:grid-cols-3">
                <div className="rounded-lg bg-paper p-3">
                  <p className="m-0 text-[10px] font-bold uppercase tracking-wider text-ink/55">Cash collected per waiter</p>
                  <div className="mt-2 space-y-1.5 text-xs">
                    {shiftSummary.waiterCollections.length === 0 ? (
                      <p className="m-0 text-ink/45">No settled bills logged today.</p>
                    ) : (
                      shiftSummary.waiterCollections.map((w) => (
                        <div key={w.waiterName} className="flex items-center justify-between">
                          <span><b>{w.waiterName}</b> <small className="text-ink/50">({w.billsSettled} bills)</small></span>
                          <b className="text-moss">{inr(w.cashCollected)}</b>
                        </div>
                      ))
                    )}
                  </div>
                </div>
                <div className="rounded-lg bg-paper p-3">
                  <p className="m-0 text-[10px] font-bold uppercase tracking-wider text-ink/55">Avg kitchen prep per station</p>
                  <div className="mt-2 space-y-1.5 text-xs">
                    {shiftSummary.stationPrep.length === 0 ? (
                      <p className="m-0 text-ink/45">No kitchen tickets today.</p>
                    ) : (
                      shiftSummary.stationPrep.map((s) => (
                        <div key={s.station} className="flex items-center justify-between capitalize">
                          <span><b>{s.station}</b> <small className="text-ink/50">({s.servedCount}/{s.totalOrders} served)</small></span>
                          <b>{s.avgPrepMinutes !== null ? `${s.avgPrepMinutes} min` : '—'}</b>
                        </div>
                      ))
                    )}
                  </div>
                </div>
                <div className="rounded-lg bg-paper p-3">
                  <p className="m-0 text-[10px] font-bold uppercase tracking-wider text-ink/55">Calls &amp; pending handovers</p>
                  <div className="mt-2 space-y-1.5 text-xs">
                    <div className="flex justify-between">
                      <span>Table calls resolved today</span>
                      <b className="text-moss">{shiftSummary.tableCalls.resolvedToday}</b>
                    </div>
                    <div className="flex justify-between">
                      <span>Open table calls</span>
                      <b className={shiftSummary.tableCalls.openNow > 0 ? 'text-coral' : 'text-ink'}>{shiftSummary.tableCalls.openNow}</b>
                    </div>
                    <div className="flex justify-between border-t border-ink/10 pt-1.5">
                      <span>Pending cash handovers ({shiftSummary.pendingCashHandovers.length})</span>
                      <b className={shiftSummary.pendingCashTotal > 0 ? 'text-coral' : 'text-moss'}>{inr(shiftSummary.pendingCashTotal)}</b>
                    </div>
                  </div>
                </div>
              </div>
              <div className="mt-4 grid gap-4 border-t border-ink/5 pt-4 lg:grid-cols-2">
                {wastageSummary && (
                  <div className="rounded-lg bg-paper p-3">
                    <div className="flex items-center justify-between">
                      <p className="m-0 text-[10px] font-bold uppercase tracking-wider text-ink/55">Top wastage &amp; void reasons (30d)</p>
                      <b className="text-xs text-coral">Loss: {inr(wastageSummary.totalLoss)}</b>
                    </div>
                    <div className="mt-2 space-y-1.5 text-xs">
                      {wastageSummary.reasons.length === 0 ? (
                        <p className="m-0 text-ink/45">No wastage or void events recorded in the last 30 days.</p>
                      ) : (
                        wastageSummary.reasons.slice(0, 5).map((r) => (
                          <div key={r.reason} className="flex items-center justify-between">
                            <span><b>{r.reason}</b> <small className="text-ink/50">({r.count}×)</small></span>
                            <b className="text-coral">{inr(r.totalLoss)}</b>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                )}
                <div className="rounded-lg bg-paper p-3 print:hidden">
                  <p className="m-0 text-[10px] font-bold uppercase tracking-wider text-ink/55">GSTIN, FSSAI &amp; Promo Codes</p>
                  <div className="mt-2 grid gap-2 sm:grid-cols-3">
                    <input value={gstin} onChange={(e) => setGstin(e.target.value)} placeholder="GSTIN" className="rounded border border-ink/15 bg-white px-2 py-1 text-xs" />
                    <input value={fssaiNumber} onChange={(e) => setFssaiNumber(e.target.value)} placeholder="FSSAI #" className="rounded border border-ink/15 bg-white px-2 py-1 text-xs" />
                    <input value={hotelAddress} onChange={(e) => setHotelAddress(e.target.value)} placeholder="Invoice address" className="rounded border border-ink/15 bg-white px-2 py-1 text-xs" />
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    <input value={promoCodeInput} onChange={(e) => setPromoCodeInput(e.target.value.toUpperCase())} placeholder="Promo (LUNCH15)" className="w-28 rounded border border-ink/15 bg-white px-2 py-1 text-xs uppercase" />
                    <input type="number" min={1} max={80} value={promoPctInput} onChange={(e) => setPromoPctInput(e.target.value)} placeholder="%" className="w-16 rounded border border-ink/15 bg-white px-2 py-1 text-xs" />
                    <input type="number" min={0} value={promoMinInput} onChange={(e) => setPromoMinInput(e.target.value)} placeholder="Min ₹" className="w-20 rounded border border-ink/15 bg-white px-2 py-1 text-xs" />
                    <button
                      type="button"
                      onClick={() => {
                        const code = promoCodeInput.trim().toUpperCase();
                        if (!code) return;
                        setPromos((cur) => [...cur.filter((p) => p.code !== code), { code, discountPct: Number(promoPctInput) || 10, minOrder: Number(promoMinInput) || 0, label: `${promoPctInput}% off` }]);
                        setPromoCodeInput('');
                      }}
                      className="rounded border border-ink/15 bg-white px-2 py-1 text-[10px] font-bold"
                    >
                      + Promo
                    </button>
                    <button
                      type="button"
                      disabled={savingGst}
                      onClick={async () => {
                        setSavingGst(true);
                        try {
                          await apiFetch('/hotel/settings', {
                            method: 'PATCH',
                            token: localStorage.getItem('dinecore-token') || '',
                            body: { gstin, fssaiNumber, address: hotelAddress, promos },
                          });
                        } finally {
                          setSavingGst(false);
                        }
                      }}
                      className="ml-auto rounded bg-ink px-2.5 py-1 text-[10px] font-bold text-white"
                    >
                      {savingGst ? 'Saving…' : 'Save GST & Promos'}
                    </button>
                  </div>
                  {promos.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {promos.map((p) => (
                        <button
                          key={p.code}
                          type="button"
                          onClick={() => setPromos((cur) => cur.filter((x) => x.code !== p.code))}
                          className="rounded-full bg-leaf px-2 py-0.5 text-[10px] font-bold text-moss"
                          title="Click to remove promo"
                        >
                          {p.code} (-{p.discountPct}% ≥ ₹{p.minOrder}) ×
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
              <div className="mt-4 grid gap-4 border-t border-ink/5 pt-4 lg:grid-cols-2">
                <div className="rounded-lg bg-paper p-3">
                  <div className="flex items-center justify-between">
                    <p className="m-0 text-[10px] font-bold uppercase tracking-wider text-ink/55">Petty cash payouts today</p>
                    <b className="text-xs text-coral">-{inr(shiftSummary.pettyCashTotal || 0)}</b>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5 print:hidden">
                    <input
                      type="number"
                      min={1}
                      placeholder="₹ Amount"
                      value={pettyAmount}
                      onChange={(e) => setPettyAmount(e.target.value)}
                      className="w-24 rounded border border-ink/15 bg-white px-2 py-1 text-xs"
                    />
                    <input
                      placeholder="Reason (e.g. Ice, lemons)"
                      value={pettyReason}
                      onChange={(e) => setPettyReason(e.target.value)}
                      className="min-w-[140px] flex-1 rounded border border-ink/15 bg-white px-2 py-1 text-xs"
                    />
                    <input
                      placeholder="Receipt #"
                      value={pettyReceipt}
                      onChange={(e) => setPettyReceipt(e.target.value)}
                      className="w-24 rounded border border-ink/15 bg-white px-2 py-1 text-xs"
                    />
                    <button
                      type="button"
                      disabled={pettySaving}
                      onClick={async () => {
                        const amt = Number(pettyAmount);
                        if (!amt || !pettyReason.trim()) return setError('Enter petty cash amount and reason.');
                        setPettySaving(true);
                        try {
                          await apiFetch('/hotel/petty-cash', {
                            method: 'POST',
                            token: localStorage.getItem('dinecore-token') || '',
                            body: { amount: amt, reason: pettyReason.trim(), receiptNote: pettyReceipt.trim() },
                          });
                          setPettyAmount('');
                          setPettyReason('');
                          setPettyReceipt('');
                          void load();
                        } catch (err) {
                          setError(err instanceof Error ? err.message : 'Could not log petty cash.');
                        } finally {
                          setPettySaving(false);
                        }
                      }}
                      className="rounded bg-ink px-2.5 py-1 text-[10px] font-bold text-white disabled:opacity-50"
                    >
                      Log payout
                    </button>
                  </div>
                  {(shiftSummary.pettyCashEntries || []).length > 0 && (
                    <div className="mt-2 max-h-28 space-y-1 overflow-y-auto text-[11px]">
                      {(shiftSummary.pettyCashEntries || []).map((p, idx) => (
                        <div key={p.id || idx} className="flex justify-between">
                          <span>{p.reason}{p.receiptNote ? ` (${p.receiptNote})` : ''} · <small className="text-ink/50">{p.actorName}</small></span>
                          <b>-{inr(p.amount)}</b>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
                <div className="rounded-lg bg-paper p-3">
                  <div className="flex items-center justify-between">
                    <p className="m-0 text-[10px] font-bold uppercase tracking-wider text-ink/55">Cash drawer denomination counter</p>
                    <b className="text-xs text-moss">Counted: {inr(countedCashTotal)}</b>
                  </div>
                  <div className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-6">
                    {[500, 200, 100, 50, 20, 10].map((d) => (
                      <label key={d} className="block rounded border border-ink/10 bg-white p-1.5 text-center text-[10px] font-bold">
                        ₹{d}
                        <input
                          type="number"
                          min={0}
                          value={denomCounts[d] || ''}
                          placeholder="0"
                          onChange={(e) => setDenomCounts((cur) => ({ ...cur, [d]: Math.max(0, Number(e.target.value) || 0) }))}
                          className="mt-1 w-full rounded border border-ink/10 px-1 py-0.5 text-center text-xs font-normal"
                        />
                      </label>
                    ))}
                  </div>
                  {zReport && (
                    <p className="mb-0 mt-2 text-[11px] text-ink/65">
                      Expected drawer (Cash {inr(zReport.cashTotal)} − Petty {inr(shiftSummary.pettyCashTotal || 0)}):{' '}
                      <b>{inr(Math.max(0, zReport.cashTotal - (shiftSummary.pettyCashTotal || 0)))}</b>
                    </p>
                  )}
                </div>
              </div>
            </section>
          )}

          <section className="overflow-hidden rounded-xl border border-ink/5 bg-white shadow-panel">
            <header className="flex items-center gap-2 border-b border-ink/5 p-4">
              <ShieldCheck size={16} className="text-moss" />
              <h2 className="m-0 text-sm font-bold">Recent audit log</h2>
            </header>
            <div className="divide-y divide-ink/5">
              {auditPagination.pagedItems.map((log) => (
                <div key={log._id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs">
                  <div>
                    <b className="text-moss">{log.action}</b> · <span>{log.details}</span>
                  </div>
                  <small className="text-[10px] text-ink/45">
                    {log.actorName} ({log.actorRole}) · {new Date(log.createdAt).toLocaleString()}
                  </small>
                </div>
              ))}
              {auditLogs.length === 0 && <p className="p-4 text-xs text-ink/50">No audit events recorded yet.</p>}
            </div>
            <PaginationBar
              page={auditPagination.page}
              totalPages={auditPagination.totalPages}
              totalItems={auditPagination.totalItems}
              pageSize={auditPagination.pageSize}
              onPageChange={auditPagination.setPage}
              onPageSizeChange={auditPagination.setPageSize}
            />
          </section>
        </>
      )}
    </div>
  );
}

function saveBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a'); link.href = url; link.download = filename; link.click();
  URL.revokeObjectURL(url);
}
