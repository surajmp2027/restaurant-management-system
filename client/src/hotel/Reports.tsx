import { useEffect, useState } from 'react';
import { ArrowDownToLine, BarChart3, Clock3, FileText, ShieldCheck } from 'lucide-react';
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

const today = new Date().toISOString().slice(0, 10);
const inr = (amount: number) => `₹${Number(amount || 0).toLocaleString('en-IN')}`;

export default function Reports() {
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const [report, setReport] = useState<Report | null>(null);
  const [zReport, setZReport] = useState<ZReport | null>(null);
  const [auditLogs, setAuditLogs] = useState<AuditEntry[]>([]);
  const auditPagination = usePagination(auditLogs, 10);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const load = async () => {
    setLoading(true); setError('');
    const token = localStorage.getItem('websone-token') || '';
    try {
      const [rep, zRes, auditRes] = await Promise.all([
        apiFetch<Report>(`/reports/range?from=${from}&to=${to}`, { token }),
        apiFetch<{ zReport: ZReport }>(`/reports/z-report?date=${to}`, { token }),
        apiFetch<{ logs: AuditEntry[] }>('/audit-logs', { token }).catch(() => ({ logs: [] })),
      ]);
      setReport(rep);
      setZReport(zRes.zReport);
      setAuditLogs(auditRes.logs);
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
