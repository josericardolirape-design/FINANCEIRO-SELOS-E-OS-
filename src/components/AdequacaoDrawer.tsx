import React, { useEffect, useMemo, useState } from 'react';
import {
  Minus,
  Plus,
  Trash2,
  X,
  CheckCircle2,
  AlertTriangle,
  Sparkles,
} from 'lucide-react';
import type {
  ComplementItem,
  SinapiPriceEntry,
} from '../types';
import { formatCurrencyBRL, uid } from '../lib/db';
import { formatarSeloUhCodigo } from '../lib/morarBemEngine';
import { DICIONARIO_SINAPI_PE, obterBancoSinapiPorSelo } from '../lib/sinapiDictionary';
import type { ReconciliationRow } from '../lib/reconciliationEngine';

interface AdequacaoDrawerProps {
  row: ReconciliationRow | null;
  sinapiBanco: Record<string, SinapiPriceEntry>;
  sinapiPorSelo?: Record<string, Record<string, SinapiPriceEntry>>;
  onClose: () => void;
  onSaveComplementos: (row: ReconciliationRow, next: ComplementItem[]) => void;
  onToast: (msg: string, tone?: 'ok' | 'err' | 'info') => void;
}

const AMBIENTES_OPCOES = [
  'WC / Banheiro',
  'Elétrica',
  'Cozinha',
  'Sala',
  'Quarto',
  'Área Externa / Fachada',
  'Coberta / Telhado',
  'Geral',
];

export const AdequacaoDrawer: React.FC<AdequacaoDrawerProps> = ({
  row,
  sinapiBanco,
  sinapiPorSelo,
  onClose,
  onSaveComplementos,
  onToast,
}) => {
  const [tipo, setTipo] = useState<'adicao' | 'supressao'>('adicao');
  const [sinapiPick, setSinapiPick] = useState('');
  const [codigoSinapi, setCodigoSinapi] = useState('');
  const [descricao, setDescricao] = useState('');
  const [ambiente, setAmbiente] = useState('WC / Banheiro');
  const [unidade, setUnidade] = useState('M²');
  const [quantidade, setQuantidade] = useState('1');
  const [valorUnitario, setValorUnitario] = useState('');
  const [motivo, setMotivo] = useState('');

  useEffect(() => {
    if (!row) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [row, onClose]);

  const presetOptions = useMemo(() => {
    const items: Array<{ code: string; desc: string; und: string; unit: number }> = [];
    const seen = new Set<string>();
    for (const [code, meta] of Object.entries(DICIONARIO_SINAPI_PE)) {
      if (seen.has(code)) continue;
      seen.add(code);
      const customPrice = obterBancoSinapiPorSelo(sinapiPorSelo, sinapiBanco, row?.selo || '')[code]?.precoUnitario;
      items.push({
        code,
        desc: meta.desc,
        und: meta.und,
        unit: customPrice && customPrice > 0 ? customPrice : meta.unit,
      });
    }
    return items.slice(0, 60);
  }, [sinapiBanco, sinapiPorSelo, row?.selo]);

  if (!row) return null;

  const complementos = row.morarBemUnit?.complementos || [];
  const parseNum = (raw: string) => {
    const s = raw.trim().replace(/[^\d.,]/g, '');
    if (!s) return 0;
    if (s.includes(',') && s.includes('.')) {
      return Number(s.replace(/\./g, '').replace(',', '.')) || 0;
    }
    return Number(s.replace(',', '.')) || 0;
  };

  const qtdNum = parseNum(quantidade);
  const unitNum = parseNum(valorUnitario);
  const totalPreview = Number((Math.max(0, qtdNum) * Math.max(0, unitNum)).toFixed(2));

  const adicoesSum = complementos
    .filter((c) => c.incluir && c.tipo !== 'supressao')
    .reduce((a, c) => a + Math.abs(c.valorTotal || 0), 0);
  const supressoesSum = complementos
    .filter((c) => c.incluir && c.tipo === 'supressao')
    .reduce((a, c) => a + Math.abs(c.valorTotal || 0), 0);
  const totalFinalPreview = Math.max(
    0,
    Number(
      (
        row.valorBase +
        row.acrescimoWcEstimado +
        row.ajusteFiosLiquido +
        adicoesSum -
        supressoesSum
      ).toFixed(2)
    )
  );
  const saldoTetoPreview = Number((row.tetoPrograma - totalFinalPreview).toFixed(2));
  const acimaTetoPreview = totalFinalPreview > row.tetoPrograma;

  const handleSelectPreset = (code: string) => {
    setSinapiPick(code);
    const found = presetOptions.find((p) => p.code === code);
    if (!found) return;
    setCodigoSinapi(found.code);
    setDescricao(found.desc);
    setUnidade(found.und);
    setValorUnitario(found.unit.toFixed(2).replace('.', ','));
  };

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const descLimpa = descricao.trim();
    if (!descLimpa) {
      onToast('Informe a descrição do serviço.', 'err');
      return;
    }
    if (totalPreview <= 0) {
      onToast('Informe quantidade e valor unitário maiores que zero.', 'err');
      return;
    }

    const item: ComplementItem = {
      id: uid(),
      codigoSinapi: codigoSinapi.trim() || '-',
      categoria: tipo === 'supressao' ? 'SUPRESSÃO' : 'ADIÇÃO',
      descricao: descLimpa,
      unidade: unidade.trim() || 'UN',
      quantidade: Number(qtdNum.toFixed(2)),
      valorUnitario: Number(unitNum.toFixed(2)),
      valorTotal: totalPreview,
      ambiente,
      motivoAdicao:
        motivo.trim() ||
        (tipo === 'supressao' ? 'Adequação ao teto' : 'Complemento de serviço'),
      incluir: true,
      tipo,
    };

    onSaveComplementos(row, [...complementos, item]);
    setSinapiPick('');
    setCodigoSinapi('');
    setDescricao('');
    setQuantidade('1');
    setValorUnitario('');
    setMotivo('');
    onToast(
      tipo === 'supressao'
        ? `Supressão de ${formatCurrencyBRL(totalPreview)} lançada.`
        : `Adição de ${formatCurrencyBRL(totalPreview)} lançada.`,
      'ok'
    );
  };

  const handleToggleItem = (id: string) => {
    const next = complementos.map((c) =>
      c.id === id ? { ...c, incluir: !c.incluir } : c
    );
    onSaveComplementos(row, next);
  };

  const handleRemoveItem = (id: string) => {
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
      aria-label="Adição e Supressão de Serviços"
    >
      <div
        className="flex h-full w-full max-w-xl flex-col bg-[#FCF9F4] shadow-2xl border-l border-[#E8DFD3]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Cabeçalho */}
        <header className="flex items-start justify-between gap-3 border-b border-[#E8DFD3] bg-white px-5 py-4">
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-wide text-[#D94826]">
              Adição &amp; Supressão de Serviços
            </p>
            <h2 className="mt-0.5 truncate text-base font-extrabold text-[#2D1B14]">
              {formatarSeloUhCodigo(row.selo, row.uh)} · {row.proprietario}
            </h2>
            <p className="mt-0.5 font-mono text-[11px] text-[#857065]">
              {row.poligonal !== '—' ? `${row.poligonal} · ` : ''}CPF {row.cpf}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar painel"
            className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-xl border border-[#E0D3C3] bg-[#FCF9F4] px-3 text-xs font-bold text-[#2D1B14] hover:bg-[#F3E9DC]"
          >
            <X className="h-4 w-4" />
            <span>Fechar</span>
          </button>
        </header>

        {/* Conteúdo rolável */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {/* Resumo ao vivo contra o Teto */}
          <div className="rounded-2xl border border-[#E8DFD3] bg-white p-4 space-y-3">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 text-xs">
              <div>
                <p className="text-[10px] font-semibold uppercase text-[#857065]">Base</p>
                <p className="mt-0.5 font-mono font-bold text-[#2D1B14] tabular-nums">
                  {formatCurrencyBRL(row.valorBase)}
                </p>
              </div>
              <div>
                <p className="text-[10px] font-semibold uppercase text-[#2B7A4B]">
                  + Adições
                </p>
                <p className="mt-0.5 font-mono font-bold text-[#2B7A4B] tabular-nums">
                  +{formatCurrencyBRL(adicoesSum)}
                </p>
              </div>
              <div>
                <p className="text-[10px] font-semibold uppercase text-[#B91C1C]">
                  - Supressões
                </p>
                <p className="mt-0.5 font-mono font-bold text-[#B91C1C] tabular-nums">
                  -{formatCurrencyBRL(supressoesSum)}
                </p>
              </div>
              <div>
                <p className="text-[10px] font-semibold uppercase text-[#857065]">
                  Total Final
                </p>
                <p
                  className={`mt-0.5 font-mono font-extrabold tabular-nums ${
                    acimaTetoPreview ? 'text-[#B91C1C]' : 'text-[#2D1B14]'
                  }`}
                >
                  {formatCurrencyBRL(totalFinalPreview)}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#EFE7DC] pt-2.5 text-xs">
              <span className="inline-flex items-center gap-1.5 text-[#5E4B42]">
                <Sparkles className="h-3.5 w-3.5 text-[#C97A16]" />
                <span>
                  Sugestão: <strong className="text-[#2D1B14]">{row.sugestaoAdequacao}</strong>
                </span>
              </span>
              <span
                className={`inline-flex items-center gap-1 font-mono font-bold tabular-nums ${
                  acimaTetoPreview ? 'text-[#B91C1C]' : 'text-[#2B7A4B]'
                }`}
              >
                {acimaTetoPreview ? (
                  <AlertTriangle className="h-3.5 w-3.5" />
                ) : (
                  <CheckCircle2 className="h-3.5 w-3.5" />
                )}
                <span>
                  {acimaTetoPreview
                    ? `Excede ${formatCurrencyBRL(Math.abs(saldoTetoPreview))}`
                    : `Folga ${formatCurrencyBRL(saldoTetoPreview)}`}
                </span>
              </span>
            </div>
          </div>

          {/* Formulário rápido */}
          <form
            onSubmit={handleAdd}
            className="rounded-2xl border border-[#E8DFD3] bg-white p-4 space-y-3"
          >
            <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-[#F5ECE2] p-1">
              <button
                type="button"
                onClick={() => setTipo('adicao')}
                className={`inline-flex min-h-[36px] items-center justify-center gap-1.5 rounded-lg text-xs font-bold transition-colors ${
                  tipo === 'adicao'
                    ? 'bg-[#2B7A4B] text-white shadow-sm'
                    : 'text-[#5E4B42] hover:text-[#2D1B14]'
                }`}
              >
                <Plus className="h-4 w-4" />
                <span>Adicionar serviço (+)</span>
              </button>
              <button
                type="button"
                onClick={() => setTipo('supressao')}
                className={`inline-flex min-h-[36px] items-center justify-center gap-1.5 rounded-lg text-xs font-bold transition-colors ${
                  tipo === 'supressao'
                    ? 'bg-[#B91C1C] text-white shadow-sm'
                    : 'text-[#5E4B42] hover:text-[#2D1B14]'
                }`}
              >
                <Minus className="h-4 w-4" />
                <span>Suprimir serviço (-)</span>
              </button>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#5E4B42]">
                Atalho SINAPI (opcional)
              </label>
              <select
                aria-label="Atalho SINAPI"
                value={sinapiPick}
                onChange={(e) => handleSelectPreset(e.target.value)}
                className="mt-1 min-h-[38px] w-full rounded-xl border border-[#E0D3C3] bg-[#FCF9F4] px-3 text-xs text-[#2D1B14] focus:border-[#D94826] focus:outline-none"
              >
                <option value="">Selecionar item da tabela SINAPI...</option>
                {presetOptions.map((p) => (
                  <option key={p.code} value={p.code}>
                    {p.code} · {p.desc.slice(0, 56)} ({formatCurrencyBRL(p.unit)}/{p.und})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#5E4B42]">
                Descrição do serviço
              </label>
              <input
                aria-label="Descrição do serviço"
                type="text"
                value={descricao}
                onChange={(e) => setDescricao(e.target.value)}
                placeholder="Ex.: Revestimento cerâmico piso WC"
                className="mt-1 min-h-[38px] w-full rounded-xl border border-[#E0D3C3] bg-white px-3 text-xs text-[#231611] focus:border-[#D94826] focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <div>
                <label className="block text-[11px] font-semibold text-[#5E4B42]">
                  Qtd.
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  aria-label="Quantidade do serviço"
                  value={quantidade}
                  onChange={(e) => setQuantidade(e.target.value)}
                  className="mt-1 min-h-[38px] w-full rounded-xl border border-[#E0D3C3] bg-white px-2.5 font-mono text-xs text-[#2D1B14] focus:border-[#D94826] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[#5E4B42]">
                  Unid.
                </label>
                <input
                  type="text"
                  value={unidade}
                  onChange={(e) => setUnidade(e.target.value)}
                  className="mt-1 min-h-[38px] w-full rounded-xl border border-[#E0D3C3] bg-white px-2.5 font-mono text-xs text-[#2D1B14] focus:border-[#D94826] focus:outline-none"
                />
              </div>
              <div className="col-span-2">
                <label className="block text-[11px] font-semibold text-[#5E4B42]">
                  Valor Unitário (R$)
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  aria-label="Valor unitário do serviço"
                  value={valorUnitario}
                  onChange={(e) => setValorUnitario(e.target.value)}
                  placeholder="0,00"
                  className="mt-1 min-h-[38px] w-full rounded-xl border border-[#E0D3C3] bg-white px-2.5 font-mono text-xs text-[#2D1B14] focus:border-[#D94826] focus:outline-none"
                />
              </div>
            </div>

            <div className="grid gap-2.5 sm:grid-cols-2">
              <div>
                <label className="block text-[11px] font-semibold text-[#5E4B42]">
                  Ambiente / Grupo
                </label>
                <select
                  value={ambiente}
                  onChange={(e) => setAmbiente(e.target.value)}
                  className="mt-1 min-h-[38px] w-full rounded-xl border border-[#E0D3C3] bg-[#FCF9F4] px-3 text-xs text-[#2D1B14] focus:border-[#D94826] focus:outline-none"
                >
                  {AMBIENTES_OPCOES.map((a) => (
                    <option key={a} value={a}>
                      {a}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[#5E4B42]">
                  Motivo / Justificativa
                </label>
                <input
                  type="text"
                  value={motivo}
                  onChange={(e) => setMotivo(e.target.value)}
                  placeholder={
                    tipo === 'supressao' ? 'Adequação ao teto' : 'Item omitido no laudo'
                  }
                  className="mt-1 min-h-[38px] w-full rounded-xl border border-[#E0D3C3] bg-white px-3 text-xs text-[#231611] focus:border-[#D94826] focus:outline-none"
                />
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 pt-1">
              <p className="font-mono text-xs font-bold text-[#2D1B14]">
                Impacto:{' '}
                <span className={tipo === 'supressao' ? 'text-[#B91C1C]' : 'text-[#2B7A4B]'}>
                  {tipo === 'supressao' ? '-' : '+'}
                  {formatCurrencyBRL(totalPreview)}
                </span>
              </p>
              <button
                type="submit"
                className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-4 text-xs font-bold text-white transition-colors ${
                  tipo === 'supressao'
                    ? 'bg-[#B91C1C] hover:bg-[#991B1B]'
                    : 'bg-[#2B7A4B] hover:bg-[#21613B]'
                }`}
              >
                {tipo === 'supressao' ? (
                  <Minus className="h-3.5 w-3.5" />
                ) : (
                  <Plus className="h-3.5 w-3.5" />
                )}
                <span>{tipo === 'supressao' ? 'Lançar Supressão' : 'Lançar Adição'}</span>
              </button>
            </div>
          </form>

          {/* Lista de lançamentos existentes */}
          <div className="rounded-2xl border border-[#E8DFD3] bg-white overflow-hidden">
            <div className="flex items-center justify-between border-b border-[#EFE7DC] bg-[#F5ECE2] px-4 py-2.5">
              <h3 className="text-xs font-bold text-[#2D1B14]">
                Serviços Lançados ({complementos.length})
              </h3>
              <span className="text-[11px] text-[#5E4B42]">
                Desmarque para simular sem o item
              </span>
            </div>

            {complementos.length === 0 ? (
              <p className="px-4 py-6 text-center text-xs text-[#857065]">
                Nenhuma adição ou supressão lançada para este selo ainda.
              </p>
            ) : (
              <ul className="divide-y divide-[#EFE7DC]">
                {complementos.map((item) => {
                  const isSup = item.tipo === 'supressao';
                  return (
                    <li
                      key={item.id}
                      className={`flex items-start gap-3 px-4 py-3 text-xs ${
                        item.incluir ? 'bg-white' : 'bg-[#FCF9F4] opacity-60'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={item.incluir}
                        onChange={() => handleToggleItem(item.id)}
                        aria-label={`Ativar ${item.descricao}`}
                        className="mt-0.5 h-4 w-4 rounded border-[#C8B9AA] text-[#D94826] focus:ring-[#D94826]"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                              isSup
                                ? 'bg-[#FDE8E8] text-[#B91C1C]'
                                : 'bg-[#E6F4EC] text-[#1F5A37]'
                            }`}
                          >
                            {isSup ? 'Supressão -' : 'Adição +'}
                          </span>
                          <span className="font-mono text-[10px] text-[#857065]">
                            {item.codigoSinapi}
                          </span>
                          <span className="text-[10px] text-[#857065]">
                            · {item.ambiente}
                          </span>
                        </div>
                        <p className="mt-1 font-medium text-[#231611]">{item.descricao}</p>
                        <p className="mt-0.5 text-[11px] text-[#857065]">
                          {item.quantidade} {item.unidade} × {formatCurrencyBRL(item.valorUnitario)}
                          {item.motivoAdicao ? ` · ${item.motivoAdicao}` : ''}
                        </p>
                      </div>
                      <div className="flex flex-col items-end gap-1.5 shrink-0">
                        <span
                          className={`font-mono font-bold tabular-nums ${
                            isSup ? 'text-[#B91C1C]' : 'text-[#2B7A4B]'
                          }`}
                        >
                          {isSup ? '-' : '+'}
                          {formatCurrencyBRL(Math.abs(item.valorTotal || 0))}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleRemoveItem(item.id)}
                          aria-label={`Remover ${item.descricao}`}
                          className="rounded-lg p-1 text-[#857065] hover:bg-[#FDE8E8] hover:text-[#B91C1C]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>

        {/* Rodapé com indicação clara de fechar */}
        <footer className="flex items-center justify-between border-t border-[#E8DFD3] bg-white px-5 py-3">
          <span className="text-[11px] text-[#857065]">
            Pressione <kbd className="rounded border border-[#E0D3C3] bg-[#FCF9F4] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#5E4B42]">ESC</kbd> ou clique em Fechar para voltar
          </span>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[36px] rounded-xl bg-[#2D1B14] px-4 text-xs font-bold text-white hover:bg-[#3F261C]"
          >
            Concluir e Fechar
          </button>
        </footer>
      </div>
    </div>
  );
};
