import { useEffect, useState } from 'react';
import { ArrowDownToLine, BarChart3, FileText } from 'lucide-react';
import { apiFetch } from '../api';

type Report = {
  from: string;
  to: string;
  summary: { orders: number; gross: number; tips: number; settled: number; unpaid: number };
  popularItems: { _id: string; quantity: number; sales: number }[];
  settlements: { _id: string; amount: number; count: number }[];
};
const today = new Date().toISOString().slice(0, 10);
const inr = (amount: number) => `₹${Number(amount || 0).toLocaleString('en-IN')}`;

export default function Reports() {
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const load = async () => {
    setLoading(true); setError('');
    try { setReport(await apiFetch<Report>(`/reports/range?from=${from}&to=${to}`, { token: localStorage.getItem('websone-token') || '' })); }
    catch (requestError) { setError(requestError instanceof Error ? requestError.message : 'Could not load report data.'); }
    finally { setLoading(false); }
  };
  useEffect(() => { void load(); }, []);

  const exportExcel = async () => {
    if (!report) return;
    const ExcelJS = await import('exceljs');
    const workbook = new ExcelJS.Workbook();
    const summary = workbook.addWorksheet('Summary');
    summary.addRows([['Fig & Olive · Sales report'], ['From', report.from], ['Through', report.to], [], ['Metric', 'Value'], ['Orders', report.summary.orders], ['Gross sales', report.summary.gross], ['Settled', report.summary.settled], ['Outstanding', report.summary.unpaid], ['Tips', report.summary.tips]]);
    summary.getRow(1).font = { bold: true, size: 16 };
    summary.getRow(5).font = { bold: true };
    summary.columns = [{ width: 24 }, { width: 22 }];
    const items = workbook.addWorksheet('Popular items');
    items.columns = [{ header: 'Menu item', key: 'name', width: 34 }, { header: 'Quantity', key: 'quantity', width: 15 }, { header: 'Sales', key: 'sales', width: 18 }];
    items.addRows(report.popularItems.map((item) => ({ name: item._id, quantity: item.quantity, sales: item.sales })));
    items.getRow(1).font = { bold: true };
    const blob = new Blob([await workbook.xlsx.writeBuffer()], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    saveBlob(blob, `hotel-sales-${from}-to-${to}.xlsx`);
  };
  const exportPdf = async () => {
    if (!report) return;
    const { jsPDF } = await import('jspdf');
    const pdf = new jsPDF();
    pdf.setFontSize(19); pdf.text('Fig & Olive · Sales report', 18, 22);
    pdf.setFontSize(10); pdf.text(`Period: ${report.from} to ${report.to}`, 18, 31);
    pdf.setFontSize(12); pdf.text('Summary', 18, 44);
    const metrics = [['Orders', String(report.summary.orders)], ['Gross sales', inr(report.summary.gross)], ['Settled', inr(report.summary.settled)], ['Outstanding', inr(report.summary.unpaid)], ['Tips', inr(report.summary.tips)]];
    metrics.forEach(([label, amount], index) => pdf.text(`${label}: ${amount}`, 18, 54 + index * 8));
    pdf.text('Popular menu items', 18, 104);
    report.popularItems.slice(0, 12).forEach((item, index) => pdf.text(`${index + 1}. ${item._id} · ${item.quantity} sold · ${inr(item.sales)}`, 18, 114 + index * 7));
    pdf.save(`hotel-sales-${from}-to-${to}.pdf`);
  };

  return <div className="space-y-5"><header className="flex flex-wrap items-end justify-between gap-3"><div><p className="mb-1 text-[9px] font-bold tracking-[.16em] text-moss">BUSINESS PERFORMANCE</p><h1 className="m-0 font-display text-3xl font-extrabold">Sales reports</h1><p className="mb-0 mt-1 text-sm text-ink/55">Settlements, tips and item performance for your hotel.</p></div><div className="flex gap-2"><button disabled={!report} onClick={() => void exportExcel()} className="flex items-center gap-2 rounded-lg border border-ink/15 bg-white px-3 py-2.5 text-xs font-bold disabled:opacity-50"><ArrowDownToLine size={15} />Excel</button><button disabled={!report} onClick={exportPdf} className="flex items-center gap-2 rounded-lg bg-ink px-3 py-2.5 text-xs font-bold text-white disabled:opacity-50"><FileText size={15} />PDF</button></div></header>
    <section className="flex flex-wrap items-end gap-3 rounded-xl border border-ink/5 bg-white p-4 shadow-panel"><label className="text-[10px] font-bold">From<input type="date" value={from} onChange={(event) => setFrom(event.target.value)} className="mt-1.5 block rounded-lg border border-ink/10 px-3 py-2 text-xs" /></label><label className="text-[10px] font-bold">Through<input type="date" value={to} onChange={(event) => setTo(event.target.value)} className="mt-1.5 block rounded-lg border border-ink/10 px-3 py-2 text-xs" /></label><button onClick={() => void load()} disabled={loading} className="flex items-center gap-2 rounded-lg bg-ink px-4 py-2.5 text-xs font-bold text-white disabled:opacity-50"><BarChart3 size={15} />{loading ? 'Loading…' : 'Run report'}</button></section>
    {error && <p role="alert" className="rounded-lg bg-orange-50 p-3 text-xs text-coral">{error}</p>}
    {report && <><section className="grid grid-cols-2 gap-3 xl:grid-cols-5">{[['Orders', report.summary.orders], ['Gross sales', inr(report.summary.gross)], ['Settled', inr(report.summary.settled)], ['Outstanding', inr(report.summary.unpaid)], ['Tips', inr(report.summary.tips)]].map(([label, value]) => <article key={String(label)} className="rounded-xl border border-ink/5 bg-white p-4 shadow-panel"><small className="text-[10px] font-semibold text-ink/55">{String(label)}</small><b className="mt-2 block font-display text-xl font-extrabold">{String(value)}</b></article>)}</section><section className="overflow-hidden rounded-xl border border-ink/5 bg-white shadow-panel"><header className="border-b border-ink/5 p-4"><h2 className="m-0 text-sm font-bold">Popular items</h2><p className="mb-0 mt-1 text-[10px] text-ink/50">Sorted by quantity sold in the selected period.</p></header><div className="divide-y divide-ink/5">{report.popularItems.map((item, index) => <div key={item._id} className="flex items-center gap-3 px-4 py-3"><span className="grid h-8 w-8 place-items-center rounded-lg bg-paper text-[10px] font-bold text-ink/50">{String(index + 1).padStart(2, '0')}</span><b className="flex-1 text-xs">{item._id}</b><span className="text-[10px] text-ink/50">{item.quantity} sold</span><b className="w-24 text-right text-xs">{inr(item.sales)}</b></div>)}{report.popularItems.length === 0 && <p className="p-5 text-xs text-ink/50">No sales in this date range.</p>}</div></section></>}
  </div>;
}

function saveBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a'); link.href = url; link.download = filename; link.click();
  URL.revokeObjectURL(url);
}