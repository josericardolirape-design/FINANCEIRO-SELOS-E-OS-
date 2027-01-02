import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  MinusCircle,
  PlusCircle,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { ComplementItem, SinapiPriceEntry } from '../types';
import { formatCurrencyBRL, uid } from '../lib/db';
import { formatarSeloUhCodigo } from '../lib/morarBemEngine';
import { obterBancoSinapiPorSelo } from '../lib/sinapiDictionary';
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

const STATUS = {
  previsto: 'Previsto no quadro',
  verificar: 'Conferir leitura / quantitativo',
  preservar: 'Preservar',
  restricao: 'Restrição do laudo',
  conflito: 'Conflito entre texto e quadro',
};

type DrawerTab = 'analise' | 'manual';

export const AdequacaoDrawer: React.FC<AdequacaoDrawerProps> = ({
  row,
  sinapiBanco,
  sinapiPorSelo,
  onClose,
  onSaveComplementos,
  onToast,
}) => {
  const closeRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  const [tab, setTab] = useState<DrawerTab>('analise');
  const [tipo, setTipo] = useState<'adicao' | 'supressao'>('adicao');
  const [presetCode, setPresetCode] = useState('');
  const [descricao, setDescricao] = useState('');
  const [unidade, setUnidade] = useState('M²');
  const [quantidade, setQuantidade] = useState('1');
  const [valorUnitario, setValorUnitario] = useState('');
  const [ambiente, setAmbiente] = useState('BANHEIRO / WC');
  const [motivo, setMotivo] = useState('');

  const analysis = useMemo(
    () => (row?.hasPdf && row.morarBemUnit ? analisarExecucaoLaudo(row.morarBemUnit) : null),
    [row]
  );

  const sinapiOptions = useMemo(() => {
    if (!row) return [] as SinapiPriceEntry[];
    const bank = obterBancoSinapiPorSelo(sinapiPorSelo, sinapiBanco, row.selo);
    return Object.values(bank)
      .filter((e) => e && e.codigo && e.precoUnitario > 0)
      .sort((a, b) => a.descricao.localeCompare(b.descricao, 'pt-BR'));
  }, [row, sinapiBanco, sinapiPorSelo]);

  useEffect(() => {
    if (!row) return;
    setTab('analise');
    setPresetCode('');
    setDescricao('');
    setQuantidade('1');
    setValorUnitario('');
    setMotivo('');
  }, [row?.id]);

  useEffect(() => {
    if (!row) return;
    const previous = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      previous?.focus();
    };
  }, [row, onClose]);

  if (!row) return null;

  const complementos = row.morarBemUnit?.complementos || [];
  const totalAdicoes = complementos
    .filter((c) => c.incluir && c.tipo !== 'supressao')
    .reduce((sum, c) => sum + Math.abs(c.valorTotal || 0), 0);
  const totalSupressoes = complementos
    .filter((c) => c.incluir && c.tipo === 'supressao')
    .reduce((sum, c) => sum + Math.abs(c.valorTotal || 0), 0);
  const saldoManual = totalAdicoes - totalSupressoes;

  const qtdNum = Number.parseFloat(quantidade.replace(',', '.')) || 0;
  const unitNum = Number.parseFloat(valorUnitario.replace(',', '.')) || 0;
  const previewTotal = Number(Math.max(0, qtdNum * unitNum).toFixed(2));
  const previewForecast = Number(
    Math.max(
      0,
      row.valorEstimadoPosAnalise + (tipo === 'supressao' ? -previewTotal : previewTotal)
    ).toFixed(2)
  );

  const handleSelectPreset = (code: string) => {
    setPresetCode(code);
    const found = sinapiOptions.find((e) => e.codigo === code);
    if (!found) return;
    setDescricao(found.descricao);
    setUnidade(found.unidade || 'UN');
    setValorUnitario(String(found.precoUnitario));
  };

  const handleAddManual = (e: React.FormEvent) => {
    e.preventDefault();
    if (!row.morarBemUnit) {
      onToast(
        'Para lançar adições ou supressões manuais, vincule primeiro o PDF desta UH.',
        'info'
      );
      return;
    }
    const desc = descricao.trim();
    if (!desc) {
      onToast('Informe a descrição do serviço.', 'err');
      return;
    }
    if (qtdNum <= 0 || unitNum <= 0) {
      onToast('Informe quantidade e preço unitário maiores que zero.', 'err');
      return;
    }
    const novo: ComplementItem = {
      id: uid('comp'),
      codigoSinapi: presetCode || '-',
      categoria: tipo === 'supressao' ? 'SUPRESSÃO MANUAL' : 'ADIÇÃO MANUAL',
      descricao: desc.toUpperCase(),
      unidade: unidade.trim().toUpperCase() || 'UN',
      quantidade: Number(qtdNum.toFixed(2)),
      valorUnitario: Number(unitNum.toFixed(2)),
      valorTotal: previewTotal,
      ambiente: ambiente.trim() || 'GERAL',
      motivoAdicao:
        motivo.trim() ||
        (tipo === 'supressao'
          ? 'Supressão registrada em análise técnica'
          : 'Adição registrada em análise técnica'),
      incluir: true,
      tipo,
    };
    onSaveComplementos(row, [...complementos, novo]);
    setPresetCode('');
    setDescricao('');
    setQuantidade('1');
    setValorUnitario('');
    setMotivo('');
    onToast(
      tipo === 'supressao' ? 'Supressão lançada.' : 'Adição lançada.',
      'ok'
    );
  };

  const handleToggleItem = (id: string) => {
    const next = complementos.map((c) =>
      c.id === id ? { ...c, incluir: !c.incluir } : c
    );
    onSaveComplementos(row, next);
  };

  const handleDeleteItem = (id: string) => {
    const next = complementos.filter((c) => c.id !== id);
    onSaveComplementos(row, next);
    onToast('Lançamento removido.', 'info');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-[#1D120D]/45 backdrop-blur-[2px]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Análise e adequação do laudo"
    >
      <div
        ref={panelRef}
        className="flex h-full w-full max-w-2xl flex-col border-l border-[#E8DFD3] bg-[#FCF9F4] text-[#2D1B14] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="flex items-start justify-between gap-3 border-b border-[#E8DFD3] bg-white px-5 py-4">
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-wide text-[#D94826]">
              Análise do Laudo &amp; Adequação
            </p>
            <h2 className="mt-1 text-base font-extrabold">
              {formatarSeloUhCodigo(row.selo, row.uh)} · {row.proprietario}
            </h2>
            <p className="mt-1 text-xs text-[#857065]">
              Município: <strong className="text-[#2D1B14]">{row.municipio || '—'}</strong> · Poligonal: <strong className="text-[#2D1B14]">{row.poligonal || '—'}</strong>
            </p>
            <p className="mt-0.5 text-[11px] text-[#857065]">
              PDF principal · Excel opcional para conferência
            </p>
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Fechar painel"
            className="flex min-h-[36px] shrink-0 items-center gap-1 rounded-xl border border-[#E0D3C3] px-3 text-xs font-bold hover:bg-[#F5ECE2]"
          >
            <X size={16} />
            Fechar
          </button>
        </header>

        {/* Tabs */}
        <div className="flex gap-2 border-b border-[#E8DFD3] bg-white px-5 py-2.5">
          <button
            type="button"
            onClick={() => setTab('analise')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition-colors ${
              tab === 'analise'
                ? 'bg-[#D94826] text-white'
                : 'border border-[#E0D3C3] bg-[#FCF9F4] text-[#5E4B42] hover:bg-[#F3E9DC]'
            }`}
          >
            <Sparkles size={14} />
            <span>Análise Automática</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('manual')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition-colors ${
              tab === 'manual'
                ? 'bg-[#2D1B14] text-white'
                : 'border border-[#E0D3C3] bg-[#FCF9F4] text-[#5E4B42] hover:bg-[#F3E9DC]'
            }`}
          >
            <PlusCircle size={14} />
            <span>Adição / Supressão ({complementos.length})</span>
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
          <section className="rounded-2xl border border-[#E8DFD3] bg-white p-4">
            <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
              <div>
                <p className="text-[#857065]">Total declarado PDF</p>
                <strong>
                  {row.hasPdf ? formatCurrencyBRL(row.valorPdfOriginal) : 'Sem PDF'}
                </strong>
              </div>
              <div>
                <p className="text-[#857065]">Soma do quadro</p>
                <strong>
                  {analysis ? formatCurrencyBRL(analysis.somaQuadro) : 'Pendente'}
                </strong>
              </div>
              <div>
                <p className="text-[#857065]">Previsão corrigida</p>
                <strong>{formatCurrencyBRL(row.valorEstimadoPosAnalise)}</strong>
              </div>
              <div>
                <p className="text-[#857065]">
                  {row.acimaDoTeto ? 'Estouro do teto' : 'Saldo do teto'}
                </p>
                <strong
                  className={row.acimaDoTeto ? 'text-[#B91C1C]' : 'text-[#2B7A4B]'}
                >
                  {formatCurrencyBRL(Math.abs(row.saldoTeto))}
                </strong>
              </div>
            </div>
            <p className="mt-3 border-t border-[#EFE7DC] pt-3 text-xs text-[#5E4B42]">
              Sugestões não comprovam execução nem autorizam serviços. Nenhum
              quantitativo é cortado para caber no teto.
            </p>
          </section>

          {tab === 'analise' ? (
            <>
              {!analysis ? (
                <p className="rounded-xl border border-[#E8DFD3] bg-white p-4 text-sm">
                  Importe o PDF na Biblioteca para analisar as observações e o quadro
                  resumido. O Excel sozinho não substitui o laudo.
                </p>
              ) : (
                <>
                  <section className="rounded-2xl border border-[#E8DFD3] bg-white p-4">
                    <h3 className="flex items-center gap-2 text-sm font-bold">
                      <CheckCircle2 size={16} />
                      Conferência da leitura
                    </h3>
                    <p className="mt-2 text-xs">
                      {row.morarBemUnit?.itens.length} serviços lidos
                      {analysis.quantidadeDeclarada != null
                        ? ` de ${analysis.quantidadeDeclarada} declarados`
                        : ' · quantidade declarada não identificada'}
                      .
                    </p>
                    {analysis.alertas.map((alert) => (
                      <p
                        key={alert}
                        className="mt-2 flex items-start gap-2 text-xs text-[#B91C1C]"
                      >
                        <AlertTriangle size={14} className="shrink-0" />
                        {alert}
                      </p>
                    ))}
                    {row.hasExcel ? (
                      <p className="mt-2 text-xs">
                        Conferência opcional PDF × Excel:{' '}
                        {formatCurrencyBRL(row.diferencaPdfExcel)} de diferença.
                      </p>
                    ) : (
                      <p className="mt-2 text-xs text-[#857065]">
                        Excel não enviado. A análise do PDF continua disponível.
                      </p>
                    )}
                  </section>

                  <section className="rounded-2xl border border-[#E8DFD3] bg-white p-4">
                    <h3 className="text-sm font-bold">
                      Observações do PDF
                      {row.morarBemUnit?.leituraPdf?.paginaObservacoes
                        ? ` · página ${row.morarBemUnit.leituraPdf.paginaObservacoes}`
                        : ''}
                    </h3>
                    <p className="mt-2 whitespace-pre-wrap text-xs leading-relaxed text-[#5E4B42]">
                      {analysis.observacoes || 'Não identificadas na leitura.'}
                    </p>
                  </section>

                  <section className="rounded-2xl border border-[#E8DFD3] bg-white p-4">
                    <h3 className="text-sm font-bold">
                      Ajustes identificados e impacto financeiro
                    </h3>
                    <p className="mt-2 text-xs">
                      Diferença entre a previsão corrigida e o PDF original:{' '}
                      <strong>
                        {formatCurrencyBRL(
                          row.valorEstimadoPosAnalise - row.valorPdfOriginal
                        )}
                      </strong>
                      .
                    </p>
                    <p className="mt-2 text-xs">
                      {analysis.leituraCompleta
                        ? 'Cálculos do quadro conferidos por quantidade × preço unitário.'
                        : 'Leitura ou quantitativos incompletos: a previsão ainda precisa de conferência.'}{' '}
                      Necessidades sem quantidade ou preço comprovados ficam
                      pendentes, não entram como zero definitivo.
                    </p>
                    {analysis.correcoes.map((c, index) => (
                      <p key={index} className="mt-2 text-xs">
                        {c.item.codigoSinapi}: informado{' '}
                        {formatCurrencyBRL(c.item.valorTotal)} → calculado{' '}
                        {formatCurrencyBRL(c.esperado)} ({c.item.quantidade}{' '}
                        {c.item.unidade} × {formatCurrencyBRL(c.item.valorUnitario)}).
                      </p>
                    ))}
                    {row.audit.eletrica.alertas.map((a, index) => (
                      <p key={index} className="mt-2 text-xs text-[#8A4B0F]">
                        {a.titulo}: {a.detalhe} Quantificar o ajuste necessário antes
                        de fechar a previsão.
                      </p>
                    ))}
                    {row.audit.omissaoCeramicaWc && (
                      <p className="mt-2 text-xs text-[#8A4B0F]">
                        Cerâmica WC não identificada: conferir as intervenções
                        previstas no texto e obter medidas para calcular eventual
                        complemento, sem reduzir o serviço pelo teto.
                      </p>
                    )}
                    {row.acimaDoTeto && (
                      <p className="mt-2 text-xs font-bold text-[#B91C1C]">
                        A execução prevista ultrapassa o teto em{' '}
                        {formatCurrencyBRL(Math.abs(row.saldoTeto))}. O aplicativo
                        mantém o estouro visível.
                      </p>
                    )}
                  </section>

                  <section className="space-y-3">
                    <h3 className="flex items-center gap-2 text-sm font-bold">
                      <Sparkles size={16} className="text-[#D94826]" />
                      Sugestões para execução
                    </h3>
                    {analysis.recomendacoes.map((rec) => (
                      <article
                        key={rec.grupo}
                        className="rounded-2xl border border-[#E8DFD3] bg-white p-4"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h4 className="text-sm font-bold">{rec.grupo}</h4>
                          <span
                            className={`rounded-lg px-2 py-1 text-[10px] font-bold ${
                              rec.status === 'previsto' || rec.status === 'preservar'
                                ? 'bg-[#E6F4EC] text-[#1F5A37]'
                                : 'bg-[#FFF3DF] text-[#8A4B0F]'
                            }`}
                          >
                            {STATUS[rec.status]}
                          </span>
                        </div>
                        <p className="mt-2 text-xs leading-relaxed">
                          {rec.sugestao}
                        </p>
                        {rec.evidencias.map((text, index) => (
                          <blockquote
                            key={index}
                            className="mt-2 border-l-2 border-[#E8DFD3] pl-3 text-xs leading-relaxed text-[#5E4B42]"
                          >
                            “{text}”
                          </blockquote>
                        ))}
                        <p className="mt-2 text-[11px] text-[#857065]">
                          {rec.servicos.length
                            ? `Itens do quadro: ${rec.servicos
                                .map((s) => s.codigoSinapi)
                                .join(', ')}`
                            : 'Nenhum item correspondente identificado no quadro.'}
                        </p>
                      </article>
                    ))}
                    {!analysis.recomendacoes.length && (
                      <p className="text-xs">
                        Nenhuma sugestão sustentada pela leitura. Confira o PDF antes
                        de concluir.
                      </p>
                    )}
                  </section>

                  <section className="rounded-2xl border border-[#E8DFD3] bg-white p-4">
                    <h3 className="text-sm font-bold">
                      Quadro resumido · {row.morarBemUnit?.itens.length} serviços
                    </h3>
                    <ul className="mt-2 divide-y divide-[#EFE7DC]">
                      {row.morarBemUnit?.itens.map((item) => (
                        <li key={item.id} className="py-3 text-xs">
                          <p className="font-bold">
                            {item.codigoSinapi} · {item.categoria}
                          </p>
                          <p className="mt-1 leading-relaxed">{item.descricao}</p>
                          <p className="mt-1 text-[#857065]">
                            {item.quantidade} {item.unidade} ×{' '}
                            {formatCurrencyBRL(item.valorUnitario)} ={' '}
                            {formatCurrencyBRL(item.valorTotal)}
                          </p>
                        </li>
                      ))}
                    </ul>
                  </section>
                </>
              )}
            </>
          ) : (
            <div className="space-y-4">
              {!row.morarBemUnit ? (
                <p className="rounded-xl border border-[#E8DFD3] bg-white p-4 text-xs text-[#5E4B42]">
                  Esta UH ainda não possui PDF importado. Importe o laudo na
                  Biblioteca para registrar adições ou supressões vinculadas a ela.
                </p>
              ) : (
                <form
                  onSubmit={handleAddManual}
                  className="space-y-3 rounded-2xl border border-[#E8DFD3] bg-white p-4"
                >
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setTipo('adicao')}
                      className={`flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl border text-xs font-bold ${
                        tipo === 'adicao'
                          ? 'border-[#2B7A4B] bg-[#E6F4EC] text-[#1F5A37]'
                          : 'border-[#E0D3C3] bg-[#FCF9F4] text-[#5E4B42]'
                      }`}
                    >
                      <PlusCircle size={15} />
                      <span>Adição (+)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setTipo('supressao')}
                      className={`flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl border text-xs font-bold ${
                        tipo === 'supressao'
                          ? 'border-[#B91C1C] bg-[#FDF2F2] text-[#991B1B]'
                          : 'border-[#E0D3C3] bg-[#FCF9F4] text-[#5E4B42]'
                      }`}
                    >
                      <MinusCircle size={15} />
                      <span>Supressão (−)</span>
                    </button>
                  </div>

                  {sinapiOptions.length > 0 && (
                    <div>
                      <label className="block text-[11px] font-semibold text-[#5E4B42]">
                        Item SINAPI (opcional)
                      </label>
                      <select
                        value={presetCode}
                        onChange={(e) => handleSelectPreset(e.target.value)}
                        className="mt-1 min-h-[38px] w-full rounded-xl border border-[#E0D3C3] bg-[#FCF9F4] px-3 text-xs"
                      >
                        <option value="">Selecionar do banco do selo...</option>
                        {sinapiOptions.map((opt) => (
                          <option key={opt.codigo} value={opt.codigo}>
                            {opt.codigo} — {opt.descricao.slice(0, 58)} (
                            {formatCurrencyBRL(opt.precoUnitario)}/{opt.unidade})
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  <div>
                    <label className="block text-[11px] font-semibold text-[#5E4B42]">
                      Descrição do serviço
                    </label>
                    <input
                      type="text"
                      value={descricao}
                      onChange={(e) => setDescricao(e.target.value)}
                      placeholder="Ex.: Revestimento cerâmico parede WC"
                      className="mt-1 min-h-[38px] w-full rounded-xl border border-[#E0D3C3] bg-[#FCF9F4] px-3 text-xs"
                    />
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label className="block text-[11px] font-semibold text-[#5E4B42]">
                        Unidade
                      </label>
                      <input
                        type="text"
                        value={unidade}
                        onChange={(e) => setUnidade(e.target.value)}
                        className="mt-1 min-h-[38px] w-full rounded-xl border border-[#E0D3C3] bg-[#FCF9F4] px-3 text-xs uppercase"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-[#5E4B42]">
                        Qtd.
                      </label>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={quantidade}
                        onChange={(e) => setQuantidade(e.target.value)}
                        className="mt-1 min-h-[38px] w-full rounded-xl border border-[#E0D3C3] bg-[#FCF9F4] px-3 font-mono text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-[#5E4B42]">
                        Unit. (R$)
                      </label>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={valorUnitario}
                        onChange={(e) => setValorUnitario(e.target.value)}
                        placeholder="0,00"
                        className="mt-1 min-h-[38px] w-full rounded-xl border border-[#E0D3C3] bg-[#FCF9F4] px-3 font-mono text-xs"
                      />
                    </div>
                  </div>

                  <div className="grid gap-2 sm:grid-cols-2">
                    <div>
                      <label className="block text-[11px] font-semibold text-[#5E4B42]">
                        Ambiente
                      </label>
                      <input
                        type="text"
                        value={ambiente}
                        onChange={(e) => setAmbiente(e.target.value)}
                        className="mt-1 min-h-[38px] w-full rounded-xl border border-[#E0D3C3] bg-[#FCF9F4] px-3 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-[#5E4B42]">
                        Justificativa / levantamento
                      </label>
                      <input
                        type="text"
                        value={motivo}
                        onChange={(e) => setMotivo(e.target.value)}
                        placeholder="Ex.: Medição em campo"
                        className="mt-1 min-h-[38px] w-full rounded-xl border border-[#E0D3C3] bg-[#FCF9F4] px-3 text-xs"
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#EFE7DC] bg-[#FCF9F4] px-3 py-2 text-xs">
                    <span>
                      Impacto:{' '}
                      <strong
                        className={
                          tipo === 'supressao' ? 'text-[#B91C1C]' : 'text-[#1F5A37]'
                        }
                      >
                        {tipo === 'supressao' ? '−' : '+'}
                        {formatCurrencyBRL(previewTotal)}
                      </strong>{' '}
                      → Nova previsão:{' '}
                      <strong>{formatCurrencyBRL(previewForecast)}</strong>
                    </span>
                    <button
                      type="submit"
                      className="inline-flex min-h-[34px] items-center gap-1.5 rounded-xl bg-[#D94826] px-4 text-xs font-bold text-white hover:bg-[#BE3C1E]"
                    >
                      {tipo === 'supressao' ? 'Lançar supressão' : 'Lançar adição'}
                    </button>
                  </div>
                </form>
              )}

              <section className="rounded-2xl border border-[#E8DFD3] bg-white p-4">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <h3 className="text-sm font-bold">
                    Lançamentos registrados ({complementos.length})
                  </h3>
                  <span className="font-mono font-semibold text-[#5E4B42]">
                    +{formatCurrencyBRL(totalAdicoes)} / −
                    {formatCurrencyBRL(totalSupressoes)} · Saldo:{' '}
                    {formatCurrencyBRL(saldoManual)}
                  </span>
                </div>

                {complementos.length === 0 ? (
                  <p className="mt-3 text-xs text-[#857065]">
                    Nenhuma adição ou supressão manual lançada para esta UH.
                  </p>
                ) : (
                  <ul className="mt-3 divide-y divide-[#EFE7DC]">
                    {complementos.map((c) => {
                      const isSup = c.tipo === 'supressao';
                      return (
                        <li
                          key={c.id}
                          className="flex items-start justify-between gap-3 py-2.5 text-xs"
                        >
                          <label className="flex flex-1 cursor-pointer items-start gap-2.5">
                            <input
                              type="checkbox"
                              checked={c.incluir}
                              onChange={() => handleToggleItem(c.id)}
                              className="mt-0.5 h-4 w-4 accent-[#D94826]"
                            />
                            <div className="min-w-0">
                              <p
                                className={`font-bold ${
                                  !c.incluir ? 'line-through opacity-50' : ''
                                }`}
                              >
                                <span
                                  className={`mr-1.5 rounded px-1.5 py-0.5 text-[10px] ${
                                    isSup
                                      ? 'bg-[#FDF2F2] text-[#991B1B]'
                                      : 'bg-[#E6F4EC] text-[#1F5A37]'
                                  }`}
                                >
                                  {isSup ? 'SUP −' : 'ADI +'}
                                </span>
                                {c.descricao}
                              </p>
                              <p className="mt-0.5 text-[11px] text-[#857065]">
                                {c.codigoSinapi !== '-' ? `${c.codigoSinapi} · ` : ''}
                                {c.quantidade} {c.unidade} ×{' '}
                                {formatCurrencyBRL(c.valorUnitario)} · {c.ambiente}
                              </p>
                              {c.motivoAdicao && (
                                <p className="mt-0.5 text-[11px] italic text-[#5E4B42]">
                                  {c.motivoAdicao}
                                </p>
                              )}
                            </div>
                          </label>
                          <div className="flex items-center gap-2 shrink-0">
                            <span
                              className={`font-mono font-bold ${
                                isSup ? 'text-[#B91C1C]' : 'text-[#1F5A37]'
                              } ${!c.incluir ? 'line-through opacity-50' : ''}`}
                            >
                              {isSup ? '−' : '+'}
                              {formatCurrencyBRL(Math.abs(c.valorTotal || 0))}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleDeleteItem(c.id)}
                              aria-label={`Remover ${c.descricao}`}
                              className="rounded-lg p-1.5 text-[#857065] hover:bg-[#FEF2F2] hover:text-[#B91C1C]"
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            </div>
          )}
        </div>

        <footer className="flex justify-end border-t border-[#E8DFD3] bg-white px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[36px] rounded-xl bg-[#2D1B14] px-4 text-xs font-bold text-white hover:bg-[#412A20]"
          >
            Concluir e Fechar
          </button>
        </footer>
      </div>
    </div>
  );
};
