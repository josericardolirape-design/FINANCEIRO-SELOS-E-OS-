import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, MoveHorizontal } from 'lucide-react';

interface ScrollableTableProps {
  children: React.ReactNode;
  className?: string;
}

export const ScrollableTable: React.FC<ScrollableTableProps> = ({
  children,
  className = '',
}) => {
  const topScrollRef = useRef<HTMLDivElement>(null);
  const bottomScrollRef = useRef<HTMLDivElement>(null);
  const innerMeasureRef = useRef<HTMLDivElement>(null);
  const spacerRef = useRef<HTMLDivElement>(null);
  const syncingRef = useRef<'top' | 'bottom' | null>(null);

  const [hasOverflow, setHasOverflow] = useState(false);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const updateMetrics = useCallback(() => {
    const el = bottomScrollRef.current;
    if (!el) return;
    const sw = el.scrollWidth;
    const cw = el.clientWidth;
    const overflow = sw > cw + 2;
    setHasOverflow(overflow);
    if (spacerRef.current) {
      spacerRef.current.style.width = `${sw}px`;
    }
    setCanScrollLeft(el.scrollLeft > 2);
    setCanScrollRight(el.scrollLeft < sw - cw - 2);
  }, []);

  useEffect(() => {
    updateMetrics();
    const el = bottomScrollRef.current;
    const inner = innerMeasureRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;

    const ro = new ResizeObserver(() => {
      updateMetrics();
    });
    ro.observe(el);
    if (inner) ro.observe(inner);
    window.addEventListener('resize', updateMetrics);

    return () => {
      ro.disconnect();
      window.removeEventListener('resize', updateMetrics);
    };
  }, [updateMetrics, children]);

  const handleTopScroll = () => {
    const top = topScrollRef.current;
    const bottom = bottomScrollRef.current;
    if (!top || !bottom) return;
    if (syncingRef.current === 'bottom') {
      syncingRef.current = null;
      return;
    }
    syncingRef.current = 'top';
    bottom.scrollLeft = top.scrollLeft;
    setCanScrollLeft(bottom.scrollLeft > 2);
    setCanScrollRight(bottom.scrollLeft < bottom.scrollWidth - bottom.clientWidth - 2);
    window.requestAnimationFrame(() => {
      if (syncingRef.current === 'top') syncingRef.current = null;
    });
  };

  const handleBottomScroll = () => {
    const top = topScrollRef.current;
    const bottom = bottomScrollRef.current;
    if (!bottom) return;
    setCanScrollLeft(bottom.scrollLeft > 2);
    setCanScrollRight(bottom.scrollLeft < bottom.scrollWidth - bottom.clientWidth - 2);
    if (!top) return;
    if (syncingRef.current === 'top') {
      syncingRef.current = null;
      return;
    }
    syncingRef.current = 'bottom';
    top.scrollLeft = bottom.scrollLeft;
    window.requestAnimationFrame(() => {
      if (syncingRef.current === 'bottom') syncingRef.current = null;
    });
  };

  const scrollByStep = (direction: 'left' | 'right') => {
    const bottom = bottomScrollRef.current;
    if (!bottom) return;
    const step = Math.max(240, Math.round(bottom.clientWidth * 0.65));
    bottom.scrollBy({
      left: direction === 'left' ? -step : step,
      behavior: 'smooth',
    });
  };

  return (
    <div className={`w-full min-w-0 ${className}`}>
      {hasOverflow && (
        <div className="sticky top-14 sm:top-16 z-20 flex items-center gap-2 rounded-t-2xl border-b border-[#E8DFD3] bg-[#FAF4EC]/95 px-3 py-2 shadow-sm backdrop-blur-sm">
          <div className="hidden items-center gap-1.5 text-[11px] font-semibold text-[#6F5A4D] sm:flex shrink-0">
            <MoveHorizontal className="h-3.5 w-3.5 text-[#D94826]" />
            <span>Role para os lados:</span>
          </div>

          <button
            type="button"
            onClick={() => scrollByStep('left')}
            disabled={!canScrollLeft}
            aria-label="Rolar tabela para a esquerda"
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[#D8CBB9] bg-white text-[#2D1B14] transition-colors hover:bg-[#F2E7DA] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>

          <div
            ref={topScrollRef}
            onScroll={handleTopScroll}
            className="table-scroll h-3.5 flex-1 rounded-full bg-[#EFE5D8]"
            aria-label="Barra de rolagem horizontal da tabela"
          >
            <div ref={spacerRef} className="h-px w-full" />
          </div>

          <button
            type="button"
            onClick={() => scrollByStep('right')}
            disabled={!canScrollRight}
            aria-label="Rolar tabela para a direita"
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[#D8CBB9] bg-white text-[#2D1B14] transition-colors hover:bg-[#F2E7DA] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      )}

      <div
        ref={bottomScrollRef}
        onScroll={handleBottomScroll}
        className="table-scroll w-full"
      >
        <div ref={innerMeasureRef} className="w-fit min-w-full">
          {children}
        </div>
      </div>
    </div>
  );
};
