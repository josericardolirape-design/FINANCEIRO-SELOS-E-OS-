import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Search,
} from 'lucide-react';
import type { AppDatabase } from '../types';
import { formatCurrencyBRL } from '../lib/db';
import { gerarCruzamentoCompleto } from '../lib/reconciliationEngine';
import {
  buildAuditedDataset,
  EIGHT_BASIC_SERVICES,
  type WcDecision,
} from '../lib/auditRules';

interface QuantitativosWcViewProps {
  db: AppDatabase;
}

const WC_BADGE: Record<WcDecision, string> = {
  SIM: 'border-[#BCE2C8] bg-[#EDF7F0] text-[#1F5A37]',
  NÃO: 'border-[#E0D3C3] bg-[#F7F1E8] text-[#5E4B42]',
  PARCIAL: 'border-[#F0D5A8] bg-[#FEF6E7] text-[#9A5B0C]',
  INDETERMINADO: 'border-[#D8CBB9] bg-white text-[#5E4B42]',
};

/**
 * Visão limpa dos 8 serviços básicos por CPF (mascarado) / selo,
 * quantidade declarada × levantada (somente com cota explícita no OCR/croqui)
 * e decisão literal WC (SIM/NÃO/PARCIAL/INDETERMINADO).
 */
export const QuantitativosWcView: React.FC<QuantitativosWcViewProps> = ({ db }) => {
  const [subTab, setSubTab] = useState<'servicos8' | 'wc_literal' | 'catalogo'>(
    'servicos8'
  );
  const [search, setSearch] = useState('');
  const [wcFilter, setWcFilter] = useState<WcDecision | 'TODOS' | 'CONFLITOS'>('TODOS');
  const [selectedSelo, setSelectedSelo] = useState<string>('todos');
  const [limit, setLimit] = useState(60);

  const { rows } = useMemo(
    () => gerarCruzamentoCompleto(db, db.tetoPrograma),
    [db]
  );
  const { audited } = useMemo(() => buildAuditedDataset(rows), [rows]);

  const seloOptions = useMemo(() => {
    const set = new Set<string>();
    for (const a of audited) {
      if (a.seloAgrupamento && a.seloAgrupamento !== '—') set.add(a.seloAgrupamento);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [audited]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return audited.filter((a) => {
      if (selectedSelo !== 'todos' && a.seloAgrupamento !== selectedSelo) return false;
      if (subTab === 'wc_literal') {
        if (wcFilter === 'CONFLITOS' && !a.wc.conflitoRevisao) return false;
        if (
          wcFilter !== 'TODOS' &&
          wcFilter !== 'CONFLITOS' &&
          a.wc.decisao !== wcFilter
        ) {
          return false;
        }
      }
      if (q) {
        const hay =
          `${a.cpfMascarado} ${a.seloAgrupamento} ${a.row.poligonal} ${a.wc.trechoLiteral} ${a.wc.evidencia}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [audited, selectedSelo, subTab, wcFilter, search]);

  // Catálogo por selo com status VIGENTE / SUPRIMIDO
  const catalogEntries = useMemo(() => {
    const out: Array<{
      selo: string;
      codigo: string;
      descricao: string;
      unidade: string;
      preco: number;
      status: 'VIGENTE' | 'SUPRIMIDO';
    }> = [];

    const suppressedCodes = new Set<string>();
    for (const u of db.morarBemUnits) {
      for (const c of u.complementos || []) {
        if (c.incluir && c.tipo === 'supressao' && c.codigoSinapi) {
          suppressedCodes.add(`${u.cabecalho.selo}:${c.codigoSinapi}`);
        }
      }
    }

    for (const [selo, entries] of Object.entries(db.sinapiPorSelo || {})) {
      if (selectedSelo !== 'todos' && selo !== selectedSelo) continue;
      for (const item of Object.values(entries)) {
        const isSuppressed = suppressedCodes.has(`${selo}:${item.codigo}`);
        out.push({
          selo,
          codigo: item.codigo,
          descricao: item.descricao,
          unidade: item.unidade,
          preco: item.precoUnitario,
          status: isSuppressed ? 'SUPRIMIDO' : 'VIGENTE',
        });
      }
    }

    return out.sort(
      (a, b) =>
        a.selo.localeCompare(b.selo, 'pt-BR') ||
        a.codigo.localeCompare(b.codigo, 'pt-BR')
    );
  }, [db.sinapiPorSelo, db.morarBemUnits, selectedSelo]);

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 rounded-2xl border border-[#E8DFD3] bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              ['servicos8', '8 Serviços Básicos'],
              ['wc_literal', 'Decisão WC Literal'],
              ['catalogo', `Catálogo por Selo (${catalogEntries.length})`],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                setSubTab(id);
                setLimit(60);
              }}
              className={`min-h-[34px] rounded-lg px-3 text-xs font-bold transition-colors whitespace-nowrap ${
                subTab === id
                  ? 'bg-[#2D1B14] text-white'
                  : 'border border-[#E8DFD3] bg-[#FCF9F4] text-[#5E4B42] hover:bg-[#F3E9DC]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#857065]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar selo, CPF masc. ou trecho..."
              className="min-h-[34px] w-52 rounded-xl border border-[#E0D3C3] bg-[#FCF9F4] pl-8 pr-3 text-xs focus:border-[#D94826] focus:bg-white focus:outline-none"
            />
          </div>
          <select
            aria-label="Filtrar por selo"
            value={selectedSelo}
            onChange={(e) => setSelectedSelo(e.target.value)}
            className="min-h-[34px] rounded-xl border border-[#E0D3C3] bg-[#FCF9F4] px-3 text-xs font-semibold text-[#2D1B14]"
          >
            <option value="todos">Todos os selos ({seloOptions.length})</option>
            {seloOptions.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>
      </div>

      {subTab === 'servicos8' && (
        <div className="overflow-hidden rounded-2xl border border-[#E8DFD3] bg-white">
          <div className="border-b border-[#EFE7DC] bg-[#FCF9F4] px-4 py-2.5 text-[11px] text-[#5E4B42]">
            Croqui sem escala: <strong>Qtd. levantada</strong> só é preenchida quando há cota/área numérica explícita (OCR), nunca por proporção e nunca sobrescrevendo a declarada.
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1120px] text-xs tabular-nums">
              <thead className="bg-[#F5ECE2] text-left font-bold text-[#231611]">
                <tr>
                  <th className="px-3 py-3 whitespace-nowrap">CPF (masc.) / Selo</th>
                  {EIGHT_BASIC_SERVICES.map((svc) => (
                    <th
                      key={svc.id}
                      title={svc.label}
                      className="px-2.5 py-3 text-right whitespace-nowrap"
                    >
                      {svc.shortLabel}
                    </th>
                  ))}
                  <th className="px-3 py-3 text-right whitespace-nowrap">
                    Área OCR (evidência)
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFE7DC]">
                {filtered.slice(0, limit).map((a) => {
                  const catVal = new Map<string, number>();
                  for (const c of a.row.audit.categorias) {
                    catVal.set(c.category, (catVal.get(c.category) || 0) + c.totalValor);
                  }
                  const ocrArea = a.row.morarBemUnit?.croquiOcr?.areaTotalM2;
                  return (
                    <tr key={a.row.id} className="hover:bg-[#FCF9F4]">
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <p className="font-mono font-bold text-[#2D1B14]">
                          {a.cpfMascarado}
                        </p>
                        <p className="font-mono text-[10px] text-[#857065]">
                          Selo {a.seloAgrupamento}
                        </p>
                      </td>
                      {EIGHT_BASIC_SERVICES.map((svc) => {
                        const v = svc.sourceCategories.reduce(
                          (acc, cat) => acc + (catVal.get(cat) || 0),
                          0
                        );
                        return (
                          <td
                            key={svc.id}
                            className={`px-2.5 py-2.5 text-right font-mono whitespace-nowrap ${
                              v > 0 ? 'text-[#2D1B14]' : 'text-[#C8B9AA]'
                            }`}
                          >
                            {v > 0 ? formatCurrencyBRL(v) : '—'}
                          </td>
                        );
                      })}
                      <td className="px-3 py-2.5 text-right font-mono whitespace-nowrap">
                        {ocrArea && ocrArea > 0 ? (
                          <span
                            title="Área explícita detectada via OCR no croqui (fila de revisão)"
                            className="font-semibold text-[#1F5A37]"
                          >
                            {ocrArea.toFixed(2)} m²
                          </span>
                        ) : (
                          <span className="text-[#857065]">Sem evidência</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {filtered.length > limit && (
            <div className="border-t border-[#EFE7DC] bg-[#FCF9F4] px-4 py-2 text-center">
              <button
                type="button"
                onClick={() => setLimit((l) => l + 60)}
                className="text-xs font-bold text-[#D94826] hover:underline"
              >
                Carregar mais 60 CPFs ({filtered.length - limit} restante(s))
              </button>
            </div>
          )}
        </div>
      )}

      {subTab === 'wc_literal' && (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ['TODOS', 'Todas decisões'],
                ['SIM', 'SIM'],
                ['NÃO', 'NÃO'],
                ['PARCIAL', 'PARCIAL'],
                ['INDETERMINADO', 'INDETERMINADO'],
                ['CONFLITOS', 'Conflitos p/ revisão'],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setWcFilter(k)}
                className={`min-h-[30px] rounded-lg px-2.5 text-xs font-semibold whitespace-nowrap ${
                  wcFilter === k
                    ? 'bg-[#2D1B14] text-white'
                    : 'border border-[#E8DFD3] bg-white text-[#5E4B42] hover:bg-[#FCF9F4]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="overflow-hidden rounded-2xl border border-[#E8DFD3] bg-white">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[920px] text-xs tabular-nums">
                <thead className="bg-[#F5ECE2] text-left font-bold text-[#231611]">
                  <tr>
                    <th className="px-4 py-3 whitespace-nowrap">CPF (masc.) / Selo</th>
                    <th className="px-3 py-3 whitespace-nowrap">Decisão WC</th>
                    <th className="px-3 py-3">Trecho literal (OBSERVAÇÕES)</th>
                    <th className="px-3 py-3">Evidência</th>
                    <th className="px-4 py-3 text-right whitespace-nowrap">
                      Impacto (R$)
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFE7DC]">
                  {filtered.slice(0, limit).map((a) => (
                    <tr key={a.row.id} className="hover:bg-[#FCF9F4]">
                      <td className="px-4 py-2.5 whitespace-nowrap">
                        <p className="font-mono font-bold text-[#2D1B14]">
                          {a.cpfMascarado}
                        </p>
                        <p className="font-mono text-[10px] text-[#857065]">
                          Selo {a.seloAgrupamento}
                        </p>
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[11px] font-bold ${WC_BADGE[a.wc.decisao]}`}
                        >
                          {a.wc.conflitoRevisao && (
                            <AlertTriangle className="h-3 w-3 text-[#B42318]" />
                          )}
                          {a.wc.decisao}
                        </span>
                      </td>
                      <td className="max-w-[300px] px-3 py-2.5 text-[11px] text-[#231611]">
                        {a.wc.trechoLiteral || '—'}
                      </td>
                      <td className="max-w-[260px] px-3 py-2.5 text-[11px] text-[#5E4B42]">
                        {a.wc.evidencia}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono font-bold text-[#2D1B14] whitespace-nowrap">
                        {a.wc.impactoReais > 0
                          ? formatCurrencyBRL(a.wc.impactoReais)
                          : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {filtered.length > limit && (
              <div className="border-t border-[#EFE7DC] bg-[#FCF9F4] px-4 py-2 text-center">
                <button
                  type="button"
                  onClick={() => setLimit((l) => l + 60)}
                  className="text-xs font-bold text-[#D94826] hover:underline"
                >
                  Carregar mais 60 CPFs ({filtered.length - limit} restante(s))
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {subTab === 'catalogo' && (
        <div className="overflow-hidden rounded-2xl border border-[#E8DFD3] bg-white">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-xs tabular-nums">
              <thead className="bg-[#F5ECE2] text-left font-bold text-[#231611]">
                <tr>
                  <th className="px-4 py-3">Selo</th>
                  <th className="px-3 py-3">Código</th>
                  <th className="px-3 py-3">Atividade</th>
                  <th className="px-3 py-3">Unid.</th>
                  <th className="px-3 py-3 text-right">Preço (R$)</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFE7DC]">
                {catalogEntries.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-6 py-12 text-center text-[#857065]">
                      Nenhum preço por selo carregado ainda. Importe PDFs ou planilhas OS Excel.
                    </td>
                  </tr>
                ) : (
                  catalogEntries.slice(0, limit).map((item, idx) => (
                    <tr key={`${item.selo}-${item.codigo}-${idx}`} className="hover:bg-[#FCF9F4]">
                      <td className="px-4 py-2 font-mono font-bold text-[#2D1B14]">
                        {item.selo}
                      </td>
                      <td className="px-3 py-2 font-mono text-[#5E4B42]">
                        {item.codigo}
                      </td>
                      <td className="max-w-[340px] truncate px-3 py-2 text-[#231611]">
                        {item.descricao}
                      </td>
                      <td className="px-3 py-2 font-mono text-[#857065]">
                        {item.unidade}
                      </td>
                      <td className="px-3 py-2 text-right font-mono font-semibold text-[#2D1B14]">
                        {formatCurrencyBRL(item.preco)}
                      </td>
                      <td className="px-4 py-2">
                        <span
                          className={`inline-flex rounded-md border px-2 py-0.5 font-mono text-[10px] font-bold ${
                            item.status === 'VIGENTE'
                              ? 'border-[#BCE2C8] bg-[#EDF7F0] text-[#1F5A37]'
                              : 'border-[#F3C6C2] bg-[#FDECEA] text-[#B42318]'
                          }`}
                        >
                          {item.status}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          {catalogEntries.length > limit && (
            <div className="border-t border-[#EFE7DC] bg-[#FCF9F4] px-4 py-2 text-center">
              <button
                type="button"
                onClick={() => setLimit((l) => l + 60)}
                className="text-xs font-bold text-[#D94826] hover:underline"
              >
                Carregar mais 60 itens ({catalogEntries.length - limit} restante(s))
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
