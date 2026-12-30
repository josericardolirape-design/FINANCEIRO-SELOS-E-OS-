import React, { useEffect, useMemo, useRef } from 'react';
import { AlertTriangle, CheckCircle2, Sparkles, X } from 'lucide-react';
import type { ComplementItem, SinapiPriceEntry } from '../types';
import { formatCurrencyBRL } from '../lib/db';
import { formatarSeloUhCodigo } from '../lib/morarBemEngine';
import { analisarExecucaoLaudo } from '../lib/laudoAnalysis';
import type { ReconciliationRow } from '../lib/reconciliationEngine';

interface AdequacaoDrawerProps {
  row: ReconciliationRow | null;
  sinapiBanco: Record<string, SinapiPriceEntry>;
  sinapiPorSelo?: Record<string, Record<string, SinapiPriceEntry>>;
  onClose: () => void;
  onSaveComplementos: (row: ReconciliationRow, next: ComplementItem[]) => void;
  onToast: (msg: string, tone?: 'ok' | 'err' | 'info') => void;
}
const STATUS = { previsto: 'Previsto no quadro', verificar: 'Conferir leitura / quantitativo', preservar: 'Preservar', restricao: 'Restrição do laudo', conflito: 'Conflito entre texto e quadro' };

export const AdequacaoDrawer: React.FC<AdequacaoDrawerProps> = ({ row, onClose }) => {
  const closeRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const analysis = useMemo(() => row?.hasPdf && row.morarBemUnit ? analisarExecucaoLaudo(row.morarBemUnit) : null, [row]);
  useEffect(() => {
    if (!row) return;
    const previous = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'Tab') {
        const controls = panelRef.current?.querySelectorAll<HTMLButtonElement>('button');
        const first = controls?.[0], last = controls?.[controls.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('keydown', onKey); previous?.focus(); };
  }, [row, onClose]);
  if (!row) return null;
  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-[#1D120D]/45 backdrop-blur-[2px]" onClick={onClose} role="dialog" aria-modal="true" aria-label="Análise automática do laudo">
      <div ref={panelRef} className="flex h-full w-full max-w-2xl flex-col border-l border-[#E8DFD3] bg-[#FCF9F4] text-[#2D1B14] shadow-2xl" onClick={e => e.stopPropagation()}>
        <header className="flex items-start justify-between gap-3 border-b border-[#E8DFD3] bg-white px-5 py-4">
          <div className="min-w-0"><p className="text-[11px] font-bold uppercase tracking-wide text-[#D94826]">Análise automática do laudo</p><h2 className="mt-1 text-base font-extrabold">{formatarSeloUhCodigo(row.selo, row.uh)} · {row.proprietario}</h2><p className="mt-1 text-xs text-[#857065]">PDF principal · Excel opcional para conferência</p></div>
          <button ref={closeRef} type="button" onClick={onClose} aria-label="Fechar painel" className="flex min-h-[36px] shrink-0 items-center gap-1 rounded-xl border border-[#E0D3C3] px-3 text-xs font-bold"><X size={16}/>Fechar</button>
        </header>
        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
          <section className="rounded-2xl border border-[#E8DFD3] bg-white p-4">
            <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
              <div><p className="text-[#857065]">Total declarado PDF</p><strong>{row.hasPdf ? formatCurrencyBRL(row.valorPdfOriginal) : 'Sem PDF'}</strong></div>
              <div><p className="text-[#857065]">Soma do quadro</p><strong>{analysis ? formatCurrencyBRL(analysis.somaQuadro) : 'Pendente'}</strong></div>
              <div><p className="text-[#857065]">Previsão corrigida</p><strong>{formatCurrencyBRL(row.valorEstimadoPosAnalise)}</strong></div>
              <div><p className="text-[#857065]">{row.acimaDoTeto ? 'Estouro do teto' : 'Saldo do teto'}</p><strong className={row.acimaDoTeto ? 'text-[#B91C1C]' : 'text-[#2B7A4B]'}>{formatCurrencyBRL(Math.abs(row.saldoTeto))}</strong></div>
            </div>
            <p className="mt-3 border-t border-[#EFE7DC] pt-3 text-xs text-[#5E4B42]">Sugestões não comprovam execução nem autorizam serviços. Nenhum quantitativo é cortado para caber no teto.</p>
          </section>
          {!analysis ? <p className="rounded-xl border border-[#E8DFD3] bg-white p-4 text-sm">Importe o PDF na Biblioteca para analisar as observações e o quadro resumido. O Excel sozinho não substitui o laudo.</p> : <>
            <section className="rounded-2xl border border-[#E8DFD3] bg-white p-4">
              <h3 className="flex items-center gap-2 text-sm font-bold"><CheckCircle2 size={16}/>Conferência da leitura</h3>
              <p className="mt-2 text-xs">{row.morarBemUnit?.itens.length} serviços lidos{analysis.quantidadeDeclarada != null ? ` de ${analysis.quantidadeDeclarada} declarados` : ' · quantidade declarada não identificada'}.</p>
              {analysis.alertas.map(alert => <p key={alert} className="mt-2 flex items-start gap-2 text-xs text-[#B91C1C]"><AlertTriangle size={14} className="shrink-0"/>{alert}</p>)}
              {row.hasExcel ? <p className="mt-2 text-xs">Conferência opcional PDF × Excel: {formatCurrencyBRL(row.diferencaPdfExcel)} de diferença.</p> : <p className="mt-2 text-xs text-[#857065]">Excel não enviado. A análise do PDF continua disponível.</p>}
            </section>
            <section className="rounded-2xl border border-[#E8DFD3] bg-white p-4"><h3 className="text-sm font-bold">Observações do PDF{row.morarBemUnit?.leituraPdf?.paginaObservacoes ? ` · página ${row.morarBemUnit.leituraPdf.paginaObservacoes}` : ''}</h3><p className="mt-2 whitespace-pre-wrap text-xs leading-relaxed text-[#5E4B42]">{analysis.observacoes || 'Não identificadas na leitura.'}</p></section>
            <section className="rounded-2xl border border-[#E8DFD3] bg-white p-4">
              <h3 className="text-sm font-bold">Ajustes identificados e impacto financeiro</h3>
              <p className="mt-2 text-xs">Diferença entre a previsão corrigida e o PDF original: <strong>{formatCurrencyBRL(row.valorEstimadoPosAnalise - row.valorPdfOriginal)}</strong>.</p>
              <p className="mt-2 text-xs">{analysis.leituraCompleta ? 'Cálculos do quadro conferidos por quantidade × preço unitário.' : 'Leitura ou quantitativos incompletos: a previsão ainda precisa de conferência.'} Necessidades sem quantidade ou preço comprovados ficam pendentes, não entram como zero definitivo.</p>
              {analysis.correcoes.map((c, index) => <p key={index} className="mt-2 text-xs">{c.item.codigoSinapi}: informado {formatCurrencyBRL(c.item.valorTotal)} → calculado {formatCurrencyBRL(c.esperado)} ({c.item.quantidade} {c.item.unidade} × {formatCurrencyBRL(c.item.valorUnitario)}).</p>)}
              {row.audit.eletrica.alertas.map((a, index) => <p key={index} className="mt-2 text-xs text-[#8A4B0F]">{a.titulo}: {a.detalhe} Quantificar o ajuste necessário antes de fechar a previsão.</p>)}
              {row.audit.omissaoCeramicaWc && <p className="mt-2 text-xs text-[#8A4B0F]">Cerâmica WC não identificada: conferir as intervenções previstas no texto e obter medidas para calcular eventual complemento, sem reduzir o serviço pelo teto.</p>}
              {row.acimaDoTeto && <p className="mt-2 text-xs font-bold text-[#B91C1C]">A execução prevista ultrapassa o teto em {formatCurrencyBRL(Math.abs(row.saldoTeto))}. O aplicativo mantém o estouro visível.</p>}
            </section>
            <section className="space-y-3"><h3 className="flex items-center gap-2 text-sm font-bold"><Sparkles size={16} className="text-[#D94826]"/>Sugestões para execução</h3>
              {analysis.recomendacoes.map(rec => <article key={rec.grupo} className="rounded-2xl border border-[#E8DFD3] bg-white p-4">
                <div className="flex flex-wrap items-center justify-between gap-2"><h4 className="text-sm font-bold">{rec.grupo}</h4><span className={`rounded-lg px-2 py-1 text-[10px] font-bold ${rec.status === 'previsto' || rec.status === 'preservar' ? 'bg-[#E6F4EC] text-[#1F5A37]' : 'bg-[#FFF3DF] text-[#8A4B0F]'}`}>{STATUS[rec.status]}</span></div>
                <p className="mt-2 text-xs leading-relaxed">{rec.sugestao}</p>
                {rec.evidencias.map((text, index) => <blockquote key={index} className="mt-2 border-l-2 border-[#E8DFD3] pl-3 text-xs leading-relaxed text-[#5E4B42]">“{text}”</blockquote>)}
                <p className="mt-2 text-[11px] text-[#857065]">{rec.servicos.length ? `Itens do quadro: ${rec.servicos.map(s => s.codigoSinapi).join(', ')}` : 'Nenhum item correspondente identificado no quadro.'}</p>
              </article>)}
              {!analysis.recomendacoes.length && <p className="text-xs">Nenhuma sugestão sustentada pela leitura. Confira o PDF antes de concluir.</p>}
            </section>
            <section className="rounded-2xl border border-[#E8DFD3] bg-white p-4"><h3 className="text-sm font-bold">Quadro resumido · {row.morarBemUnit?.itens.length} serviços</h3><ul className="mt-2 divide-y divide-[#EFE7DC]">{row.morarBemUnit?.itens.map(item => <li key={item.id} className="py-3 text-xs"><p className="font-bold">{item.codigoSinapi} · {item.categoria}</p><p className="mt-1 leading-relaxed">{item.descricao}</p><p className="mt-1 text-[#857065]">{item.quantidade} {item.unidade} × {formatCurrencyBRL(item.valorUnitario)} = {formatCurrencyBRL(item.valorTotal)}</p></li>)}</ul></section>
          </>}
          {!!row.morarBemUnit?.complementos.length && <p className="rounded-xl border border-[#E8DFD3] p-3 text-xs text-[#857065]">Lançamentos anteriores foram preservados. Esta análise não adiciona nem suprime valores sem quantitativos comprovados.</p>}
        </div>
        <footer className="flex justify-end border-t border-[#E8DFD3] bg-white px-5 py-3"><button type="button" onClick={onClose} className="min-h-[36px] rounded-xl bg-[#2D1B14] px-4 text-xs font-bold text-white">Concluir e Fechar</button></footer>
      </div>
    </div>
  );
};
