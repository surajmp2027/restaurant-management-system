import { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

export function usePagination<T>(items: T[], defaultPageSize = 10) {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(defaultPageSize);

  const safePageSize = Math.max(1, Math.min(200, Math.floor(pageSize) || 10));
  const totalPages = Math.max(1, Math.ceil(items.length / safePageSize));
  const currentPage = Math.min(page, totalPages);

  useEffect(() => {
    if (page > totalPages) setPage(totalPages);
  }, [page, totalPages]);

  const pagedItems = useMemo(() => {
    const start = (currentPage - 1) * safePageSize;
    return items.slice(start, start + safePageSize);
  }, [items, currentPage, safePageSize]);

  return {
    page: currentPage,
    setPage,
    pageSize: safePageSize,
    setPageSize: (next: number) => {
      setPageSize(Math.max(1, Math.min(200, Math.floor(next) || 1)));
      setPage(1);
    },
    totalItems: items.length,
    totalPages,
    pagedItems,
  };
}

export function PaginationBar({
  page,
  totalPages,
  totalItems,
  pageSize,
  onPageChange,
  onPageSizeChange,
}: {
  page: number;
  totalPages: number;
  totalItems: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
}) {
  const [sizeInput, setSizeInput] = useState(String(pageSize));
  useEffect(() => {
    setSizeInput(String(pageSize));
  }, [pageSize]);

  if (totalItems <= 10 && totalItems <= pageSize) return null;

  const start = totalItems === 0 ? 0 : (page - 1) * pageSize + 1;
  const end = Math.min(totalItems, page * pageSize);

  const commitSize = (raw: string) => {
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed >= 1) {
      onPageSizeChange(parsed);
    } else {
      setSizeInput(String(pageSize));
    }
  };

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-ink/10 px-4 py-3 text-xs">
      <span className="text-[11px] text-ink/55">
        Showing <b>{start}–{end}</b> of <b>{totalItems}</b>
      </span>
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-1.5 text-[11px] text-ink/65">
          <span>Rows / page</span>
          <input
            type="number"
            min={1}
            max={200}
            value={sizeInput}
            onChange={(e) => {
              setSizeInput(e.target.value);
              const n = Number(e.target.value);
              if (Number.isFinite(n) && n >= 1) onPageSizeChange(n);
            }}
            onBlur={() => commitSize(sizeInput)}
            className="w-16 rounded-md border border-ink/15 bg-white px-2 py-1 text-center text-xs font-semibold"
          />
        </label>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => onPageChange(page - 1)}
            aria-label="Previous page"
            className="grid h-7 w-7 place-items-center rounded-md border border-ink/15 bg-white disabled:opacity-35"
          >
            <ChevronLeft size={14} />
          </button>
          <span className="px-1 text-[11px] font-semibold">
            {page} / {totalPages}
          </span>
          <button
            type="button"
            disabled={page >= totalPages}
            onClick={() => onPageChange(page + 1)}
            aria-label="Next page"
            className="grid h-7 w-7 place-items-center rounded-md border border-ink/15 bg-white disabled:opacity-35"
          >
            <ChevronRight size={14} />
          </button>
        </div>
      </div>
    </div>
  );
}
