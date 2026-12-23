'use client';

import React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

interface PaginationBarProps {
  totalItems: number;
  page: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
  pageSizeOptions?: number[];
}

export default function PaginationBar({
  totalItems,
  page,
  pageSize,
  onPageChange,
  onPageSizeChange,
  pageSizeOptions = [10, 20, 50, 100],
}: PaginationBarProps) {
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const start = totalItems === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const end = Math.min(totalItems, safePage * pageSize);

  const pageNumbers: (number | 'ellipsis')[] = [];
  if (totalPages <= 7) {
    for (let i = 1; i <= totalPages; i++) pageNumbers.push(i);
  } else {
    pageNumbers.push(1);
    if (safePage > 3) pageNumbers.push('ellipsis');
    const lo = Math.max(2, safePage - 1);
    const hi = Math.min(totalPages - 1, safePage + 1);
    for (let i = lo; i <= hi; i++) pageNumbers.push(i);
    if (safePage < totalPages - 2) pageNumbers.push('ellipsis');
    pageNumbers.push(totalPages);
  }

  return (
    <div
      className="flex items-center justify-between flex-wrap gap-3 px-4 py-3 border-t"
      style={{ borderColor: 'var(--border)', background: '#FAFAFA' }}
    >
      <div className="flex items-center gap-3 flex-wrap">
        <span style={{ fontSize: 12, color: 'var(--muted-foreground)' }}>
          Showing <strong>{start}</strong>–<strong>{end}</strong> of{' '}
          <strong>{totalItems}</strong> records
        </span>
        <div className="flex items-center gap-1.5">
          <span style={{ fontSize: 11.5, color: 'var(--muted-foreground)' }}>Rows:</span>
          <select
            aria-label="Rows per page"
            className="input-field"
            style={{ width: 70, padding: '4px 6px', fontSize: 12 }}
            value={pageSize}
            onChange={(e) => {
              onPageSizeChange(Number(e.target.value) || 20);
              onPageChange(1);
            }}
          >
            {pageSizeOptions.map((opt) => (
              <option key={opt} value={opt}>
                {opt}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="flex items-center gap-1">
        <button
          type="button"
          className="btn-secondary"
          style={{ padding: '4px 9px', fontSize: 12 }}
          disabled={safePage <= 1}
          onClick={() => onPageChange(safePage - 1)}
          aria-label="Previous page"
        >
          <ChevronLeft size={13} /> Prev
        </button>

        {pageNumbers.map((p, idx) =>
          p === 'ellipsis' ? (
            <span
              key={`el-${idx}`}
              className="px-1.5"
              style={{ fontSize: 12, color: 'var(--muted-foreground)' }}
            >
              …
            </span>
          ) : (
            <button
              key={p}
              type="button"
              onClick={() => onPageChange(p)}
              style={{
                minWidth: 28,
                height: 28,
                padding: '0 8px',
                borderRadius: 6,
                fontSize: 12,
                fontWeight: p === safePage ? 700 : 500,
                border: '1px solid',
                borderColor: p === safePage ? 'var(--primary)' : 'var(--border)',
                background: p === safePage ? 'var(--primary)' : '#FFFFFF',
                color: p === safePage ? '#FFFFFF' : 'var(--foreground)',
                cursor: 'pointer',
              }}
            >
              {p}
            </button>
          )
        )}

        <button
          type="button"
          className="btn-secondary"
          style={{ padding: '4px 9px', fontSize: 12 }}
          disabled={safePage >= totalPages}
          onClick={() => onPageChange(safePage + 1)}
          aria-label="Next page"
        >
          Next <ChevronRight size={13} />
        </button>
      </div>
    </div>
  );
}
