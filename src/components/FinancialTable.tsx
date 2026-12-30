import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Download,
  FileWarning,
  MapPin,
  Maximize2,
  Scale,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Upload,
  Wallet,
  X,
  Zap,
} from 'lucide-react';
import type { AppDatabase, ComplementItem } from '../types';
import {
  exportarCruzamentoExcel,
  gerarCruzamentoCompleto,
  type ReconciliationRow,
} from '../lib/reconciliationEngine';
import { formatCurrencyBRL } from '../lib/db';
import { weightedPaidK } from '../lib/financeAnalysis';
import { chaveCanonicaPoligonal } from '../lib/morarBemEngine';
import { AdequacaoDrawer } from './AdequacaoDrawer';

type FilterMode =
  | 'revisao'
  | 'todos'
  | 'ok_auto'
  | 'acima_teto'
  | 'com_adequacao'
  | 'erro_eletrica'
  | 'omissao_wc'
  | 'erro_calculo'
  | 'divergencia'
  | 'pagos'
  | 'pago_acima'
  | 'bateu'
  | 'so_excel'
  | 'pendentes';

type ReviewStatusKey = 'ok' | 'estouro' | 'divergencia' | 'revisar';

interface UhDiagnostico {
  status: ReviewStatusKey;
  label: string;
  badgeClass: string;
  needsReview: boolean;
  isIncompletePdf: boolean;
  isWithoutPdf: boolean;
  refValue: number;
  refIsExcel: boolean;
  overrunRef: number;
  acimaTetoRef: boolean;
  desvioPago: number | null;
  kPago: number | null;
  impactoTecnico: number;
  reasons: string[];
}

interface Props {
  db: AppDatabase;
  onChange: (db: AppDatabase) => void;
  onChangeTetoPrograma: (novoTeto: number, aplicarNasUhs: boolean) => void;
  onOpenBiblioteca: () => void;
  onOpenOverview: () => void;
  onToast: (msg: string, tone?: 'ok' | 'err' | 'info') => void;
}

const DEFAULT_GROUP_LIMIT = 50;

function valorReferenciaUh(r: ReconciliationRow): number {
  return r.hasExcel ? r.valorExcelOrcado : r.valorPdfOriginal;
}

function isIncompletePdfRead(r: ReconciliationRow): boolean {
  if (!r.hasPdf) return false;
  const leitura = r.morarBemUnit?.leituraPdf;
  if (!leitura || !r.morarBemUnit) return false;
  const sum = Number(
    r.morarBemUnit.itens.reduce((acc, i) => acc + i.valorTotal, 0).toFixed(2)
  );
  const totalDiff = Number((sum - r.valorPdfOriginal).toFixed(2));
  return leitura.quantidadeDeclarada !== r.morarBemUnit.itens.length || totalDiff !== 0;
}

function diagnosticarUh(r: ReconciliationRow): UhDiagnostico {
  const reasons: string[] = [];
  const refValue = Number(valorReferenciaUh(r).toFixed(2));
  const refIsExcel = r.hasExcel;
  const overrunRef = Math.max(0, Number((refValue - r.tetoPrograma).toFixed(2)));
  const acimaTetoRef = refValue > r.tetoPrograma;
  const hasDocDiff = r.hasPdf && r.hasExcel && r.diferencaPdfExcel !== 0;
  const isWithoutPdf = !r.hasPdf;
  const isIncompletePdf = isIncompletePdfRead(r);
  const desvioPago =
    r.valorPago > 0 ? Number((r.valorPago - refValue).toFixed(2)) : null;
  const kPago = r.valorPago > 0 && refValue > 0 ? r.valorPago / refValue : null;
  const impactoTecnico = Number(
    (
      r.acrescimoWcEstimado +
      r.ajusteFiosLiquido +
      r.valorAdicoes -
      r.valorSupressoes
    ).toFixed(2)
  );

  if (acimaTetoRef) reasons.push('Acima do teto (Excel)');
  if (hasDocDiff) reasons.push('PDF ≠ Excel');
  if (r.audit.temAlgumErroCalculo) reasons.push('Erro de cálculo');
  if (r.audit.eletrica.temProblema) reasons.push('Alerta elétrica (PDF)');
  if (r.audit.omissaoCeramicaWc) reasons.push('Omissão WC (PDF)');
  if (isIncompletePdf) reasons.push('Leitura PDF incompleta');

  if (acimaTetoRef) {
    return {
      status: 'estouro',
      label: 'Estouro',
      badgeClass: 'border-[#F3C6C2] bg-[#FDECEA] text-[#B42318]',
      needsReview: true,
      isIncompletePdf,
      isWithoutPdf,
      refValue,
      refIsExcel,
      overrunRef,
      acimaTetoRef,
      desvioPago,
      kPago,
      impactoTecnico,
      reasons,
    };
  }

  if (
    hasDocDiff ||
    r.audit.temAlgumErroCalculo ||
    r.audit.eletrica.temProblema ||
    r.audit.omissaoCeramicaWc
  ) {
    return {
      status: 'divergencia',
      label: 'Divergência',
      badgeClass: 'border-[#F0D5A8] bg-[#FEF6E7] text-[#9A5B0C]',
      needsReview: true,
      isIncompletePdf,
      isWithoutPdf,
      refValue,
      refIsExcel,
      overrunRef,
      acimaTetoRef,
      desvioPago,
      kPago,
      impactoTecnico,
      reasons,
    };
  }

  if (isIncompletePdf) {
    return {
      status: 'revisar',
      label: 'Revisar',
      badgeClass: 'border-[#E0D3C3] bg-[#F7F1E8] text-[#5E4B42]',
      needsReview: true,
      isIncompletePdf,
      isWithoutPdf,
      refValue,
      refIsExcel,
      overrunRef,
      acimaTetoRef,
      desvioPago,
      kPago,
      impactoTecnico,
      reasons,
    };
  }

  return {
    status: 'ok',
    label: 'OK',
    badgeClass: 'border-[#BCE2C8] bg-[#EDF7F0] text-[#1F5A37]',
    needsReview: false,
    isIncompletePdf,
    isWithoutPdf,
    refValue,
    refIsExcel,
    overrunRef,
    acimaTetoRef,
    desvioPago,
    kPago,
    impactoTecnico,
    reasons: isWithoutPdf
      ? ['Excel dentro do teto · sem PDF para análise técnica']
      : ['Dentro do teto · sem divergência'],
  };
}

function parseCurrencyInput(raw: string): number {
  const cleaned = raw.replace(/[^\d.,]/g, '').trim();
  if (!cleaned) return 0;
  if (cleaned.includes(',') && cleaned.includes('.')) {
    return Number.parseFloat(cleaned.replace(/\./g, '').replace(',', '.')) || 0;
  }
  if (cleaned.includes(',')) {
    return Number.parseFloat(cleaned.replace(',', '.')) || 0;
  }
  return Number.parseFloat(cleaned) || 0;
}

export function FinancialTable({
  db,
  onChange,
  onChangeTetoPrograma,
  onOpenBiblioteca,
  onOpenOverview,
  onToast,
}: Props) {
  const { rows, summary } = useMemo(
    () => gerarCruzamentoCompleto(db, db.tetoPrograma),
    [db]
  );

  const [filter, setFilter] = useState<FilterMode>('revisao');
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false);
  const [poligonal, setPoligonal] = useState('todas');
  const [groupByPoligonal, setGroupByPoligonal] = useState(true);
  const [search, setSearch] = useState('');
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [groupLimits, setGroupLimits] = useState<Record<string, number>>({});
  const [flatLimit, setFlatLimit] = useState(50);
  const [active, setActive] = useState<string | null>(null);
  const [large, setLarge] = useState(false);
  const [tetoInput, setTetoInput] = useState(String(db.tetoPrograma || 16200));

  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    setTetoInput(String(db.tetoPrograma || 16200));
  }, [db.tetoPrograma]);

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (large && !dlg.open) dlg.showModal();
    else if (!large && dlg.open) dlg.close();
  }, [large]);

  const poligonalByKey = useMemo(() => {
    const map = new Map<string, NonNullable<AppDatabase['poligonais']>[number]>();
    for (const p of db.poligonais || []) {
      const k = chaveCanonicaPoligonal(p.nome);
      if (k) map.set(k, p);
    }
    return map;
  }, [db.poligonais]);

  const poligonaisOptions = useMemo(() => {
    const set = new Set<string>();
    for (const r of rows) {
      if (r.poligonal && r.poligonal !== '—') set.add(r.poligonal);
    }
    for (const p of db.poligonais || []) {
      if (p.nome && p.nome !== '—') set.add(p.nome);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [rows, db.poligonais]);

  const hasSemPoligonal = useMemo(
    () => rows.some((r) => !r.poligonal || r.poligonal === '—'),
    [rows]
  );

  const diagnosticoById = useMemo(() => {
    const map = new Map<string, UhDiagnostico>();
    for (const r of rows) {
      map.set(r.id, diagnosticarUh(r));
    }
    return map;
  }, [rows]);

  const scopeRows = useMemo(() => {
    if (poligonal === 'todas') return rows;
    if (poligonal === '__sem__') {
      return rows.filter((r) => !r.poligonal || r.poligonal === '—');
    }
    return rows.filter((r) => r.poligonal === poligonal);
  }, [rows, poligonal]);

  const scopeStats = useMemo(() => {
    let orcamento = 0;
    let totalRef = 0;
    let acimaTeto = 0;
    let revisao = 0;
    let okAuto = 0;
    let semPdf = 0;
    let docDiv = 0;
    let erroCalc = 0;
    let eletrica = 0;
    let wcCount = 0;
    let wcValor = 0;
    let fiosValor = 0;
    let adicoesValor = 0;
    let supressoesValor = 0;

    // 2ª Análise: Pago (Real) vs. Excel
    let pagosCount = 0;
    let pagoTotal = 0;
    let refPagas = 0;
    let pagoAcimaCount = 0;

    for (const r of scopeRows) {
      const d = diagnosticoById.get(r.id)!;
      orcamento += r.tetoPrograma;
      totalRef += d.refValue;
      if (d.acimaTetoRef) acimaTeto += 1;
      if (d.needsReview) revisao += 1;
      else okAuto += 1;
      if (d.isWithoutPdf || d.isIncompletePdf) semPdf += 1;
      if (r.hasPdf && r.hasExcel && r.diferencaPdfExcel !== 0) docDiv += 1;
      if (r.audit.temAlgumErroCalculo) erroCalc += 1;
      if (r.audit.eletrica.temProblema) eletrica += 1;
      if (r.audit.omissaoCeramicaWc) wcCount += 1;
      wcValor += r.acrescimoWcEstimado;
      fiosValor += r.ajusteFiosLiquido;
      adicoesValor += r.valorAdicoes;
      supressoesValor += r.valorSupressoes;

      if (r.valorPago > 0) {
        pagosCount += 1;
        pagoTotal += r.valorPago;
        refPagas += d.refValue;
        if (r.valorPago > d.refValue) pagoAcimaCount += 1;
      }
    }

    orcamento = Number(orcamento.toFixed(2));
    totalRef = Number(totalRef.toFixed(2));
    const saldo = Number((orcamento - totalRef).toFixed(2));
    const pctRaw = orcamento > 0 ? (totalRef / orcamento) * 100 : 0;
    const pctBar = Math.min(100, Math.max(0, pctRaw));

    pagoTotal = Number(pagoTotal.toFixed(2));
    refPagas = Number(refPagas.toFixed(2));
    const desvioPagoTotal = Number((pagoTotal - refPagas).toFixed(2));
    const kGlobalPago = refPagas > 0 && pagoTotal > 0 ? pagoTotal / refPagas : null;

    let tone: 'ok' | 'warn' | 'bad' | 'empty' = 'ok';
    let title = 'Dentro do orçamento';
    let subtitle = '';

    if (scopeRows.length === 0) {
      tone = 'empty';
      title = 'Aguardando importação de dados';
      subtitle =
        'Envie os laudos PDF ou planilhas Excel para o aplicativo fazer a análise automaticamente.';
    } else if (saldo < 0) {
      tone = 'bad';
      title = 'Acima do orçamento';
      subtitle = `Excel excede o teto em ${formatCurrencyBRL(Math.abs(saldo))} · ${acimaTeto} UH(s) acima de ${formatCurrencyBRL(db.tetoPrograma || 16200)}.`;
    } else if (acimaTeto > 0) {
      tone = 'warn';
      title = 'No limite: há estouros pontuais';
      subtitle = `Folga geral de ${formatCurrencyBRL(saldo)}, mas ${acimaTeto} UH(s) passam do teto no Excel.`;
    } else if (revisao > 0) {
      tone = 'warn';
      title = 'Dentro do orçamento · revisar alertas';
      subtitle = `Folga de ${formatCurrencyBRL(saldo)} · ${revisao} UH(s) com divergência ou alerta do PDF.`;
    } else {
      tone = 'ok';
      title = 'Dentro do orçamento';
      subtitle = `Folga de ${formatCurrencyBRL(saldo)} · nenhuma divergência no Excel.`;
    }

    return {
      total: scopeRows.length,
      orcamento,
      totalRef,
      saldo,
      pctRaw,
      pctBar,
      acimaTeto,
      revisao,
      okAuto,
      semPdf,
      docDiv,
      erroCalc,
      eletrica,
      wcCount,
      wcValor: Number(wcValor.toFixed(2)),
      fiosValor: Number(fiosValor.toFixed(2)),
      adicoesValor: Number(adicoesValor.toFixed(2)),
      supressoesValor: Number(supressoesValor.toFixed(2)),
      pagosCount,
      pagoTotal,
      refPagas,
      desvioPagoTotal,
      kGlobalPago,
      pagoAcimaCount,
      tone,
      title,
      subtitle,
    };
  }, [scopeRows, diagnosticoById, db.tetoPrograma]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return scopeRows.filter((r) => {
      if (
        q &&
        !`${r.selo}${r.uh} ${r.proprietario} ${r.cpf} ${r.poligonal}`
          .toLowerCase()
          .includes(q)
      ) {
        return false;
      }
      const d = diagnosticoById.get(r.id)!;
      switch (filter) {
        case 'revisao':
          return d.needsReview;
        case 'ok_auto':
          return !d.needsReview;
        case 'acima_teto':
          return d.acimaTetoRef;
        case 'com_adequacao':
          return r.valorAdicoes > 0 || r.valorSupressoes > 0;
        case 'erro_eletrica':
          return r.audit.eletrica.temProblema;
        case 'omissao_wc':
          return r.audit.omissaoCeramicaWc;
        case 'erro_calculo':
          return r.audit.temAlgumErroCalculo;
        case 'divergencia':
          return r.hasPdf && r.hasExcel && r.diferencaPdfExcel !== 0;
        case 'pagos':
          return r.valorPago > 0;
        case 'pago_acima':
          return d.desvioPago !== null && d.desvioPago > 0;
        case 'bateu':
          return r.status === 'bateu';
        case 'so_excel':
          return r.status === 'so_excel';
        case 'pendentes':
          return d.isWithoutPdf || d.isIncompletePdf;
        default:
          return true;
      }
    });
  }, [scopeRows, diagnosticoById, filter, search]);

  const groups = useMemo(() => {
    const result = new Map<string, ReconciliationRow[]>();
    for (const row of filtered) {
      const name =
        !row.poligonal || row.poligonal === '—' ? 'Sem poligonal' : row.poligonal;
      const bucket = result.get(name);
      if (bucket) bucket.push(row);
      else result.set(name, [row]);
    }
    return [...result].sort((a, b) => a[0].localeCompare(b[0], 'pt-BR'));
  }, [filtered]);

  const activeRow = useMemo(
    () => (active ? rows.find((r) => r.id === active) || null : null),
    [rows, active]
  );

  const handleApplyTeto = () => {
    const val = parseCurrencyInput(tetoInput);
    if (!Number.isFinite(val) || val <= 0) {
      onToast('Informe um valor de teto válido maior que zero.', 'err');
      return;
    }
    onChangeTetoPrograma(Number(val.toFixed(2)), true);
    onToast(
      `Teto global atualizado para ${formatCurrencyBRL(val)} e aplicado em todas as UHs.`,
      'ok'
    );
  };

  const handleExport = () => {
    if (filtered.length === 0) {
      onToast('Não há linhas visíveis para exportar.', 'info');
      return;
    }
    exportarCruzamentoExcel(filtered, summary, db.tetoPrograma);
    onToast(`Planilha exportada com ${filtered.length} UH(s).`, 'ok');
  };

  function save(row: ReconciliationRow, next: ComplementItem[]) {
    if (!row.morarBemUnit) {
      onToast(
        'Importe o PDF desta UH na Biblioteca para registrar adições ou supressões.',
        'info'
      );
      return;
    }
    const now = new Date().toISOString();
    onChange({
      ...db,
      morarBemUnits: db.morarBemUnits.map((u) =>
        u.id === row.morarBemUnit?.id
          ? { ...u, complementos: next, updatedAt: now }
          : u
      ),
      lastModified: now,
    });
  }

  function pay(row: ReconciliationRow, paid: number) {
    if (!row.morarBemUnit && !row.selosRecord) return;
    const now = new Date().toISOString();
    onChange({
      ...db,
      morarBemUnits: row.morarBemUnit
        ? db.morarBemUnits.map((u) =>
            u.id === row.morarBemUnit?.id
              ? { ...u, valorPago: paid, updatedAt: now }
              : u
          )
        : db.morarBemUnits,
      selosRecords: row.selosRecord
        ? db.selosRecords.map((s) =>
            s.id === row.selosRecord?.id
              ? { ...s, valorPago: paid, updatedAt: now }
              : s
          )
        : db.selosRecords,
      lastModified: now,
    });
  }

  const totals = useMemo(() => {
    let ref = 0;
    let pdf = 0;
    let diff = 0;
    let overrun = 0;
    let paid = 0;
    let desvioPago = 0;
    let tecnico = 0;
    const paidItems: Array<{ forecast: number; paid: number }> = [];

    for (const r of filtered) {
      const d = diagnosticoById.get(r.id)!;
      ref += d.refValue;
      pdf += r.valorPdfOriginal;
      if (r.hasPdf && r.hasExcel) diff += r.diferencaPdfExcel;
      overrun += d.overrunRef;
      paid += r.valorPago;
      if (d.desvioPago !== null) desvioPago += d.desvioPago;
      tecnico += d.impactoTecnico;
      paidItems.push({ forecast: d.refValue, paid: r.valorPago });
    }

    return {
      ref,
      pdf,
      diff,
      overrun,
      paid,
      desvioPago,
      tecnico,
      k: weightedPaidK(paidItems),
    };
  }, [filtered, diagnosticoById]);

  const renderUhRow = (r: ReconciliationRow) => {
    const d = diagnosticoById.get(r.id) ?? diagnosticarUh(r);
    return (
      <tr key={r.id} className="border-t border-[#E8DFD3] hover:bg-[#FCF9F4]/70">
        <td className="px-3 py-2.5">
          <strong>
            {r.selo}
            {r.uh}
          </strong>
          {!groupByPoligonal && r.poligonal && r.poligonal !== '—' && (
            <span className="ml-1.5 text-[10px] font-medium text-[#857065]">
              · {r.poligonal}
            </span>
          )}
          <p className="max-w-52 truncate text-[#231611]">{r.proprietario}</p>
          <p className="font-mono text-[10px] text-[#857065]">{r.cpf}</p>
        </td>
        <td className="px-3 py-2.5 whitespace-nowrap">
          <span
            title={d.reasons.join(' · ')}
            className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-bold ${d.badgeClass}`}
          >
            {d.label}
          </span>
        </td>
        <td className="px-3 py-2.5 whitespace-nowrap font-semibold text-[#2D1B14]">
          <span title={d.refIsExcel ? 'Valor oficial do Excel' : 'Sem Excel — usando PDF'}>
            {formatCurrencyBRL(d.refValue)}
          </span>
          {!d.refIsExcel && (
            <span className="ml-1 text-[10px] font-normal text-[#857065]">PDF</span>
          )}
        </td>
        <td className="px-3 py-2.5 whitespace-nowrap text-[#5E4B42]">
          {r.hasPdf ? formatCurrencyBRL(r.valorPdfOriginal) : '—'}
        </td>
        <td className="px-3 py-2.5 whitespace-nowrap">
          {r.hasPdf && r.hasExcel ? (
            <span
              className={
                r.diferencaPdfExcel !== 0
                  ? 'font-bold text-[#B42318]'
                  : 'text-[#2B7A4B]'
              }
            >
              {formatCurrencyBRL(r.diferencaPdfExcel)}
            </span>
          ) : (
            <span className="text-[#857065]">—</span>
          )}
        </td>
        <td className="px-3 py-2.5 whitespace-nowrap font-semibold text-[#B42318]">
          {d.overrunRef > 0 ? formatCurrencyBRL(d.overrunRef) : '—'}
        </td>
        <td className="px-3 py-2.5">
          <input
            aria-label={`Valor pago ${r.selo}${r.uh}`}
            type="number"
            min="0"
            step="0.01"
            defaultValue={r.valorPago}
            key={`${r.id}-${r.valorPago}`}
            onBlur={(e) => {
              const paid = Number(e.target.value);
              if (Number.isFinite(paid) && paid >= 0 && paid !== r.valorPago) {
                pay(r, paid);
              }
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                (e.currentTarget as HTMLInputElement).blur();
              }
            }}
            className="w-24 rounded-lg border border-[#E0D3C3] bg-white px-2 py-1.5 font-mono text-xs"
          />
        </td>
        <td className="px-3 py-2.5 whitespace-nowrap">
          {d.desvioPago !== null ? (
            <span
              className={`font-semibold ${
                d.desvioPago > 0 ? 'text-[#B42318]' : 'text-[#1F5A37]'
              }`}
            >
              {d.desvioPago > 0 ? '+' : ''}
              {formatCurrencyBRL(d.desvioPago)}
            </span>
          ) : (
            <span className="text-[#857065]">—</span>
          )}
        </td>
        <td className="px-3 py-2.5 whitespace-nowrap text-[#5E4B42]">
          {d.kPago !== null ? d.kPago.toFixed(4) : '—'}
        </td>
        <td className="px-3 py-2.5 whitespace-nowrap font-mono text-[11px] text-[#5E4B42]">
          {d.impactoTecnico !== 0 ? (
            <span title="Estimativa técnica separada (WC / Fios / Adições / Supressões) — não altera o Excel">
              {d.impactoTecnico > 0 ? '+' : ''}
              {formatCurrencyBRL(d.impactoTecnico)}
            </span>
          ) : (
            '—'
          )}
        </td>
        <td className="px-3 py-2.5">
          <button
            type="button"
            onClick={() => setActive(r.id)}
            className="whitespace-nowrap rounded-lg border border-[#E0D3C3] bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#2D1B14] hover:bg-[#F5ECE2]"
          >
            Analisar / Adequar
          </button>
        </td>
      </tr>
    );
  };

  const renderTable = () => (
    <div className="min-h-0 flex-1 overflow-auto rounded-2xl border border-[#E8DFD3] bg-[#FFFDF9]">
      <table className="w-full min-w-[1160px] text-xs tabular-nums">
        <thead className="sticky top-0 z-10 bg-[#F5ECE2] text-[#231611]">
          <tr>
            {[
              groupByPoligonal ? 'Poligonal / UH' : 'UH / Beneficiário',
              'Status',
              'Excel (ref.)',
              'PDF',
              'Dif. PDF×Excel',
              'Estouro teto',
              'Pago (real)',
              'Desvio pago',
              'k',
              'Análise PDF',
              'Ações',
            ].map((h) => (
              <th key={h} className="whitespace-nowrap px-3 py-3 text-left font-bold">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {filtered.length === 0 ? (
            <tr>
              <td colSpan={11} className="px-6 py-14 text-center">
                {rows.length === 0 ? (
                  <div className="mx-auto max-w-md space-y-3">
                    <p className="text-sm font-semibold text-[#2D1B14]">
                      Nenhum registro importado ainda
                    </p>
                    <p className="text-xs text-[#857065]">
                      Envie os laudos PDF ou planilhas Excel para que o aplicativo faça a análise automaticamente.
                    </p>
                    <button
                      type="button"
                      onClick={onOpenBiblioteca}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-[#D94826] px-4 text-xs font-bold text-white hover:bg-[#BE3C1E]"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      <span>Enviar PDF / Excel</span>
                    </button>
                  </div>
                ) : filter === 'revisao' && scopeStats.revisao === 0 ? (
                  <div className="mx-auto max-w-md space-y-3">
                    <CheckCircle2 className="mx-auto h-7 w-7 text-[#2B7A4B]" />
                    <p className="text-sm font-bold text-[#1F5A37]">
                      Nenhuma divergência encontrada
                    </p>
                    <p className="text-xs text-[#5E4B42]">
                      Todas as {scopeRows.length} UH(s) estão dentro do teto no Excel e sem divergências documentais.
                    </p>
                    <button
                      type="button"
                      onClick={() => setFilter('todos')}
                      className="inline-flex min-h-[34px] items-center rounded-xl border border-[#D8CBB9] bg-white px-3.5 text-xs font-bold text-[#2D1B14] hover:bg-[#F5ECE2]"
                    >
                      Ver todas as UHs
                    </button>
                  </div>
                ) : (
                  <p className="text-[#857065]">
                    Nenhum registro corresponde aos filtros selecionados.
                  </p>
                )}
              </td>
            </tr>
          ) : groupByPoligonal ? (
            groups.map(([name, items]) => {
              const open = expanded[name] === true;
              const limit = groupLimits[name] ?? DEFAULT_GROUP_LIMIT;
              let gRef = 0;
              let gPdf = 0;
              let gDiff = 0;
              let gOver = 0;
              let gPaid = 0;
              let gDesvioPago = 0;
              let gTec = 0;
              let gBudget = 0;
              let gReview = 0;
              const paidItems: Array<{ forecast: number; paid: number }> = [];

              for (const r of items) {
                const d = diagnosticoById.get(r.id)!;
                gRef += d.refValue;
                gPdf += r.valorPdfOriginal;
                if (r.hasPdf && r.hasExcel) gDiff += r.diferencaPdfExcel;
                gOver += d.overrunRef;
                gPaid += r.valorPago;
                if (d.desvioPago !== null) gDesvioPago += d.desvioPago;
                gTec += d.impactoTecnico;
                gBudget += r.tetoPrograma;
                if (d.needsReview) gReview += 1;
                paidItems.push({ forecast: d.refValue, paid: r.valorPago });
              }

              const gSaldo = Number((gBudget - gRef).toFixed(2));
              const k = weightedPaidK(paidItems);
              const registration = poligonalByKey.get(chaveCanonicaPoligonal(name));

              return (
                <Fragment key={name}>
                  <tr className="border-t border-[#E8DFD3] bg-[#FCF9F4] font-semibold">
                    <td className="px-3 py-3">
                      <button
                        type="button"
                        aria-expanded={open}
                        onClick={() =>
                          setExpanded((prev) => ({ ...prev, [name]: !open }))
                        }
                        className="flex items-center gap-2 text-left text-[#2D1B14]"
                      >
                        {open ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                        <span>
                          {name} · {items.length} UH
                        </span>
                      </button>
                      {registration && (
                        <p className="mt-1 pl-5 text-[10px] font-normal text-[#857065]">
                          {registration.uhsAutorizadas > 0
                            ? `${registration.uhsAutorizadas} autorizadas`
                            : 'Limite não definido'}
                          {registration.fiscais.length > 0
                            ? ` · ${registration.fiscais.join(', ')}`
                            : ''}
                        </p>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3">
                      {gSaldo < 0 ? (
                        <span className="inline-flex items-center rounded-md border border-[#F3C6C2] bg-[#FDECEA] px-2 py-0.5 text-[10px] font-bold text-[#B42318]">
                          Acima
                        </span>
                      ) : gReview > 0 ? (
                        <span className="inline-flex items-center rounded-md border border-[#F0D5A8] bg-[#FEF6E7] px-2 py-0.5 text-[10px] font-bold text-[#9A5B0C]">
                          {gReview} rev.
                        </span>
                      ) : (
                        <span className="inline-flex items-center rounded-md border border-[#BCE2C8] bg-[#EDF7F0] px-2 py-0.5 text-[10px] font-bold text-[#1F5A37]">
                          Dentro
                        </span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-[#2D1B14]">
                      {formatCurrencyBRL(gRef)}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-[#5E4B42]">
                      {formatCurrencyBRL(gPdf)}
                    </td>
                    <td
                      className={`whitespace-nowrap px-3 py-3 ${
                        gDiff !== 0 ? 'text-[#B42318]' : ''
                      }`}
                    >
                      {formatCurrencyBRL(gDiff)}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-[#B42318]">
                      {gOver > 0 ? formatCurrencyBRL(gOver) : '—'}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3">
                      {formatCurrencyBRL(gPaid)}
                    </td>
                    <td
                      className={`whitespace-nowrap px-3 py-3 ${
                        gPaid > 0
                          ? gDesvioPago > 0
                            ? 'text-[#B42318]'
                            : 'text-[#1F5A37]'
                          : 'text-[#857065]'
                      }`}
                    >
                      {gPaid > 0
                        ? `${gDesvioPago > 0 ? '+' : ''}${formatCurrencyBRL(gDesvioPago)}`
                        : '—'}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3">
                      {k?.toFixed(4) ?? '—'}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 font-mono text-[11px] text-[#5E4B42]">
                      {gTec !== 0
                        ? `${gTec > 0 ? '+' : ''}${formatCurrencyBRL(gTec)}`
                        : '—'}
                    </td>
                    <td />
                  </tr>
                  {open && items.slice(0, limit).map(renderUhRow)}
                  {open && items.length > limit && (
                    <tr>
                      <td colSpan={11}>
                        <button
                          type="button"
                          onClick={() =>
                            setGroupLimits((prev) => ({
                              ...prev,
                              [name]: limit + 50,
                            }))
                          }
                          className="p-3 font-semibold text-[#D94826] hover:underline"
                        >
                          Carregar mais 50 UHs ({items.length - limit} restante(s))
                        </button>
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })
          ) : (
            <>
              {filtered.slice(0, flatLimit).map(renderUhRow)}
              {filtered.length > flatLimit && (
                <tr>
                  <td colSpan={11}>
                    <button
                      type="button"
                      onClick={() => setFlatLimit((prev) => prev + 50)}
                      className="p-3 font-semibold text-[#D94826] hover:underline"
                    >
                      Carregar mais 50 UHs ({filtered.length - flatLimit} restante(s))
                    </button>
                  </td>
                </tr>
              )}
            </>
          )}
        </tbody>
        <tfoot className="sticky bottom-0 bg-[#F5ECE2] font-bold text-[#2D1B14]">
          <tr>
            <td className="px-3 py-3">TOTAL · {filtered.length} UH</td>
            <td />
            <td className="whitespace-nowrap px-3">{formatCurrencyBRL(totals.ref)}</td>
            <td className="whitespace-nowrap px-3">{formatCurrencyBRL(totals.pdf)}</td>
            <td
              className={`whitespace-nowrap px-3 ${
                totals.diff !== 0 ? 'text-[#B42318]' : ''
              }`}
            >
              {formatCurrencyBRL(totals.diff)}
            </td>
            <td className="whitespace-nowrap px-3 text-[#B42318]">
              {totals.overrun > 0 ? formatCurrencyBRL(totals.overrun) : '—'}
            </td>
            <td className="whitespace-nowrap px-3">{formatCurrencyBRL(totals.paid)}</td>
            <td
              className={`whitespace-nowrap px-3 ${
                totals.paid > 0
                  ? totals.desvioPago > 0
                    ? 'text-[#B42318]'
                    : 'text-[#1F5A37]'
                  : 'text-[#857065]'
              }`}
            >
              {totals.paid > 0
                ? `${totals.desvioPago > 0 ? '+' : ''}${formatCurrencyBRL(totals.desvioPago)}`
                : '—'}
            </td>
            <td className="whitespace-nowrap px-3">
              {totals.k !== null ? totals.k.toFixed(4) : '—'}
            </td>
            <td className="whitespace-nowrap px-3 font-mono text-[11px] text-[#5E4B42]">
              {totals.tecnico !== 0
                ? `${totals.tecnico > 0 ? '+' : ''}${formatCurrencyBRL(totals.tecnico)}`
                : '—'}
            </td>
            <td />
          </tr>
        </tfoot>
      </table>
    </div>
  );

  const advancedFilterChips: Array<[FilterMode, string]> = [
    ['acima_teto', `Acima teto Excel (${scopeStats.acimaTeto})`],
    ['divergencia', `PDF ≠ Excel (${scopeStats.docDiv})`],
    ['erro_calculo', `Erro cálculo (${scopeStats.erroCalc})`],
    ['erro_eletrica', `Alerta elétrica (${scopeStats.eletrica})`],
    ['omissao_wc', `Omissão WC (${scopeStats.wcCount})`],
    ['pagos', `Pagos (${scopeStats.pagosCount})`],
    ['pago_acima', `Pago > Excel (${scopeStats.pagoAcimaCount})`],
    ['com_adequacao', `Com ajustes manuais (${summary.comAdequacaoCount})`],
    ['bateu', `PDF = Excel (${summary.bateuCount})`],
    ['so_excel', `Só Excel (${summary.soExcelCount})`],
    ['pendentes', `Sem PDF / incompleto (${scopeStats.semPdf})`],
  ];

  const isAdvancedActive = !['revisao', 'todos', 'ok_auto'].includes(filter);

  const scopeLabel =
    poligonal === 'todas'
      ? 'Projeto inteiro'
      : poligonal === '__sem__'
      ? 'Sem poligonal'
      : poligonal;

  const verdictStyle =
    scopeStats.tone === 'ok'
      ? {
          card: 'border-[#BCE2C8] bg-[#F2FBF5]',
          iconWrap: 'bg-[#E1F4E7] text-[#1F5A37]',
          title: 'text-[#1F5A37]',
        }
      : scopeStats.tone === 'bad'
      ? {
          card: 'border-[#F3C6C2] bg-[#FEF4F3]',
          iconWrap: 'bg-[#FBE2DF] text-[#B42318]',
          title: 'text-[#B42318]',
        }
      : scopeStats.tone === 'warn'
      ? {
          card: 'border-[#F0D5A8] bg-[#FFFAF0]',
          iconWrap: 'bg-[#FBECCE] text-[#9A5B0C]',
          title: 'text-[#9A5B0C]',
        }
      : {
          card: 'border-[#E8DFD3] bg-white',
          iconWrap: 'bg-[#F5ECE2] text-[#857065]',
          title: 'text-[#2D1B14]',
        };

  return (
    <section className="space-y-4">
      {/* Cabeçalho unificado */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-medium text-[#857065]">
            Excel como valor oficial · PDF para análise técnica · Pago real como 2ª análise
          </p>
          <h1 className="mt-0.5 text-2xl font-extrabold tracking-tight text-[#2D1B14]">
            Análise Financeira &amp; Auditoria OS
          </h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={onOpenOverview}
            className="inline-flex min-h-[38px] items-center rounded-xl border border-[#D8CBB9] bg-white px-3.5 text-xs font-bold text-[#2D1B14] hover:bg-[#F5ECE2] whitespace-nowrap"
          >
            Visão geral
          </button>
          <button
            type="button"
            onClick={onOpenBiblioteca}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[#D94826] px-4 text-xs font-bold text-white hover:bg-[#BE3C1E] whitespace-nowrap"
          >
            <Upload className="h-3.5 w-3.5" />
            <span>Enviar PDF / Excel</span>
          </button>
          <button
            type="button"
            onClick={handleExport}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#BCE2C8] bg-[#EDF7F0] px-3.5 text-xs font-bold text-[#1F5A37] hover:bg-[#DFF0E5] whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Exportar XLSX</span>
          </button>
          <button
            type="button"
            onClick={() => setLarge(true)}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#D8CBB9] bg-white px-3.5 text-xs font-bold text-[#2D1B14] hover:bg-[#F5ECE2] whitespace-nowrap"
          >
            <Maximize2 className="h-3.5 w-3.5" />
            <span>Ampliar planilha</span>
          </button>
        </div>
      </div>

      {/* Duas análises claras: (1) Orçamento vs. Excel  |  (2) Pago Real vs. Excel */}
      <div className="grid gap-3 lg:grid-cols-3">
        <section
          className={`rounded-2xl border p-4 sm:p-5 lg:col-span-2 ${verdictStyle.card}`}
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex items-start gap-3">
              <div
                className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${verdictStyle.iconWrap}`}
              >
                {scopeStats.tone === 'ok' ? (
                  <ShieldCheck className="h-5 w-5" />
                ) : scopeStats.tone === 'empty' ? (
                  <SlidersHorizontal className="h-5 w-5" />
                ) : (
                  <AlertTriangle className="h-5 w-5" />
                )}
              </div>
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-[#857065]">
                  1ª análise · Orçamento vs. Excel · {scopeLabel}
                </p>
                <h2
                  className={`mt-0.5 text-xl font-extrabold tracking-tight ${verdictStyle.title}`}
                >
                  {scopeStats.title}
                </h2>
                <p className="mt-0.5 text-xs text-[#5E4B42]">{scopeStats.subtitle}</p>
              </div>
            </div>

            {scopeStats.total > 0 && (
              <div className="grid grid-cols-3 gap-3 shrink-0">
                <div>
                  <p className="text-[11px] font-medium text-[#857065]">Orçamento</p>
                  <p className="mt-0.5 font-mono text-xs font-bold text-[#2D1B14] tabular-nums whitespace-nowrap">
                    {formatCurrencyBRL(scopeStats.orcamento)}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] font-medium text-[#857065]">Excel</p>
                  <p className="mt-0.5 font-mono text-xs font-bold text-[#2D1B14] tabular-nums whitespace-nowrap">
                    {formatCurrencyBRL(scopeStats.totalRef)}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] font-medium text-[#857065]">
                    {scopeStats.saldo < 0 ? 'Estouro' : 'Folga'}
                  </p>
                  <p
                    className={`mt-0.5 font-mono text-xs font-bold tabular-nums whitespace-nowrap ${
                      scopeStats.saldo < 0 ? 'text-[#B42318]' : 'text-[#1F5A37]'
                    }`}
                  >
                    {formatCurrencyBRL(Math.abs(scopeStats.saldo))}
                  </p>
                </div>
              </div>
            )}
          </div>

          {scopeStats.total > 0 && (
            <div className="mt-4 space-y-2">
              <progress
                max={100}
                value={scopeStats.pctBar}
                aria-label={`Percentual do orçamento utilizado: ${scopeStats.pctRaw.toFixed(1)}%`}
                className={`h-2.5 w-full overflow-hidden rounded-full appearance-none [&::-webkit-progress-bar]:rounded-full [&::-webkit-progress-value]:rounded-full [&::-moz-progress-bar]:rounded-full ${
                  scopeStats.tone === 'ok'
                    ? '[&::-webkit-progress-bar]:bg-[#D7EDDE] [&::-webkit-progress-value]:bg-[#2B7A4B] [&::-moz-progress-bar]:bg-[#2B7A4B] bg-[#D7EDDE]'
                    : scopeStats.tone === 'bad'
                    ? '[&::-webkit-progress-bar]:bg-[#F5D6D2] [&::-webkit-progress-value]:bg-[#D94826] [&::-moz-progress-bar]:bg-[#D94826] bg-[#F5D6D2]'
                    : '[&::-webkit-progress-bar]:bg-[#F3E2C2] [&::-webkit-progress-value]:bg-[#C97A16] [&::-moz-progress-bar]:bg-[#C97A16] bg-[#F3E2C2]'
                }`}
              />
              <div className="flex flex-col gap-1 text-xs text-[#5E4B42] sm:flex-row sm:items-center sm:justify-between">
                <p className="tabular-nums">
                  <strong className="text-[#2D1B14]">
                    {scopeStats.pctRaw.toFixed(1)}%
                  </strong>{' '}
                  do teto · <strong className="text-[#1F5A37]">{scopeStats.okAuto}</strong>{' '}
                  OK automático ·{' '}
                  <strong
                    className={
                      scopeStats.revisao > 0 ? 'text-[#B42318]' : 'text-[#2D1B14]'
                    }
                  >
                    {scopeStats.revisao}
                  </strong>{' '}
                  para revisão
                </p>
                <p className="text-[11px] text-[#857065] tabular-nums">
                  Estimativa PDF separada: WC +{formatCurrencyBRL(scopeStats.wcValor)} ·
                  Fios +{formatCurrencyBRL(scopeStats.fiosValor)}
                </p>
              </div>
            </div>
          )}
        </section>

        {/* 2ª Análise: Pago (Real) vs. Excel */}
        <section className="flex flex-col justify-between rounded-2xl border border-[#E8DFD3] bg-white p-4 sm:p-5">
          <div>
            <div className="flex items-center justify-between gap-2">
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#857065]">
                2ª análise · Pago vs. Excel
              </p>
              <Scale className="h-4 w-4 text-[#5E4B42]" />
            </div>

            {scopeStats.pagosCount === 0 ? (
              <div className="mt-2.5">
                <p className="text-base font-extrabold text-[#2D1B14]">
                  Aguardando pagamentos
                </p>
                <p className="mt-1 text-xs text-[#857065]">
                  Preencha a coluna <strong>Pago (real)</strong> na planilha para comparar com o Excel (a mais ou a menos).
                </p>
              </div>
            ) : (
              <div className="mt-2 space-y-1.5">
                <p className="font-mono text-xl font-extrabold text-[#2D1B14] tabular-nums">
                  {formatCurrencyBRL(scopeStats.pagoTotal)}
                </p>
                <p className="text-xs text-[#5E4B42] tabular-nums">
                  Excel das pagas: {formatCurrencyBRL(scopeStats.refPagas)}
                </p>
                <p
                  className={`font-mono text-xs font-bold tabular-nums ${
                    scopeStats.desvioPagoTotal > 0
                      ? 'text-[#B42318]'
                      : 'text-[#1F5A37]'
                  }`}
                >
                  {scopeStats.desvioPagoTotal > 0 ? 'Acima do Excel: +' : 'Economia: '}
                  {formatCurrencyBRL(Math.abs(scopeStats.desvioPagoTotal))}
                </p>
              </div>
            )}
          </div>

          <div className="mt-3 flex items-center justify-between border-t border-[#F0E8DC] pt-2.5 text-[11px] text-[#857065] tabular-nums">
            <span>
              {scopeStats.pagosCount} paga(s)
              {scopeStats.pagoAcimaCount > 0
                ? ` · ${scopeStats.pagoAcimaCount} acima`
                : ''}
            </span>
            <span className="font-mono font-bold text-[#2D1B14]">
              k: {scopeStats.kGlobalPago !== null ? scopeStats.kGlobalPago.toFixed(4) : '—'}
            </span>
          </div>
        </section>
      </div>

      {/* 4 KPIs Limpos (clicáveis) */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <button
          type="button"
          onClick={() => setFilter('acima_teto')}
          className="rounded-2xl border border-[#E8DFD3] bg-white p-4 text-left transition-colors hover:border-[#D94826]/50 hover:bg-[#FCF9F4]"
        >
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-[#857065]">Excel vs. Teto</p>
            <ShieldCheck className="h-4 w-4 text-[#D94826]" />
          </div>
          <p
            className={`mt-2 font-mono text-xl font-bold tabular-nums ${
              scopeStats.saldo < 0 ? 'text-[#B42318]' : 'text-[#1F5A37]'
            }`}
          >
            {scopeStats.acimaTeto} acima
          </p>
          <p className="mt-1 font-mono text-[11px] text-[#5E4B42] tabular-nums">
            Excel {formatCurrencyBRL(scopeStats.totalRef)}
          </p>
        </button>

        <button
          type="button"
          onClick={() => setFilter('divergencia')}
          className="rounded-2xl border border-[#E8DFD3] bg-white p-4 text-left transition-colors hover:border-[#C97A16]/50 hover:bg-[#FCF9F4]"
        >
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-[#857065]">PDF ≠ Excel</p>
            <FileWarning className="h-4 w-4 text-[#C97A16]" />
          </div>
          <p className="mt-2 font-mono text-lg font-bold text-[#2D1B14] tabular-nums whitespace-nowrap">
            {scopeStats.docDiv} div. · {scopeStats.erroCalc} erro(s)
          </p>
          <p className="mt-1 font-mono text-[11px] text-[#5E4B42] tabular-nums">
            {scopeStats.semPdf} sem PDF ou incompleto
          </p>
        </button>

        <button
          type="button"
          onClick={() => setFilter('omissao_wc')}
          className="rounded-2xl border border-[#E8DFD3] bg-white p-4 text-left transition-colors hover:border-[#C97A16]/50 hover:bg-[#FCF9F4]"
        >
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-[#857065]">Análise PDF (WC &amp; Elétr.)</p>
            <Zap className="h-4 w-4 text-[#C97A16]" />
          </div>
          <p className="mt-2 font-mono text-lg font-bold text-[#C97A16] tabular-nums whitespace-nowrap">
            {scopeStats.eletrica} elétr. · {scopeStats.wcCount} WC
          </p>
          <p className="mt-1 font-mono text-[11px] text-[#5E4B42] tabular-nums">
            WC +{formatCurrencyBRL(scopeStats.wcValor)} · Fios +
            {formatCurrencyBRL(scopeStats.fiosValor)}
          </p>
        </button>

        <button
          type="button"
          onClick={() => setFilter('pagos')}
          className="rounded-2xl border border-[#E8DFD3] bg-white p-4 text-left transition-colors hover:border-[#2B7A4B]/50 hover:bg-[#FCF9F4]"
        >
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-[#857065]">Pago (real)</p>
            <Wallet className="h-4 w-4 text-[#2B7A4B]" />
          </div>
          <p className="mt-2 font-mono text-xl font-bold text-[#2B7A4B] tabular-nums">
            {formatCurrencyBRL(scopeStats.pagoTotal)}
          </p>
          <p className="mt-1 font-mono text-[11px] text-[#5E4B42] tabular-nums">
            {scopeStats.pagosCount} pago(s) · {scopeStats.pagoAcimaCount} acima do Excel
          </p>
        </button>
      </div>

      {/* Barra compacta do Teto Global */}
      <section className="rounded-2xl border border-[#E8DFD3] bg-white px-4 py-3">
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2.5">
            <SlidersHorizontal className="h-4 w-4 shrink-0 text-[#D94826]" />
            <p className="text-xs font-semibold text-[#2D1B14]">
              Teto global por selo:{' '}
              <span className="font-mono font-bold">
                {formatCurrencyBRL(db.tetoPrograma || 16200)}
              </span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="flex items-stretch overflow-hidden rounded-xl border border-[#D8CBB9] bg-white focus-within:border-[#D94826]">
              <span className="flex items-center border-r border-[#E8DFD3] bg-[#FCF9F4] px-2.5 text-xs font-bold text-[#857065] select-none">
                R$
              </span>
              <input
                id="teto-programa-input"
                type="text"
                inputMode="decimal"
                value={tetoInput}
                onChange={(e) => setTetoInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleApplyTeto();
                }}
                className="min-h-[34px] w-24 bg-white px-2.5 font-mono text-xs font-bold text-[#2D1B14] tabular-nums focus:outline-none"
                placeholder="16.200,00"
                aria-label="Valor do teto financeiro em reais"
              />
            </div>
            <button
              type="button"
              onClick={handleApplyTeto}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-xl bg-[#2D1B14] px-3 text-xs font-bold text-white transition-colors hover:bg-[#3F261C] whitespace-nowrap"
            >
              <Check className="h-3.5 w-3.5" />
              <span>Aplicar</span>
            </button>
          </div>
        </div>
      </section>

      {/* Modo de revisão, busca e Poligonal */}
      <div className="flex flex-col gap-3 rounded-2xl border border-[#E8DFD3] bg-white p-3.5">
        <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setFilter('revisao')}
              className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-xl px-3 text-xs font-bold transition-colors whitespace-nowrap ${
                filter === 'revisao'
                  ? 'bg-[#D94826] text-white'
                  : 'border border-[#E0D3C3] bg-[#FCF9F4] text-[#2D1B14] hover:bg-[#F3E9DC]'
              }`}
            >
              <AlertTriangle className="h-3.5 w-3.5" />
              <span>Só divergências ({scopeStats.revisao})</span>
            </button>
            <button
              type="button"
              onClick={() => setFilter('ok_auto')}
              className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-xl px-3 text-xs font-bold transition-colors whitespace-nowrap ${
                filter === 'ok_auto'
                  ? 'bg-[#1F5A37] text-white'
                  : 'border border-[#E0D3C3] bg-[#FCF9F4] text-[#2D1B14] hover:bg-[#F3E9DC]'
              }`}
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              <span>OK automático ({scopeStats.okAuto})</span>
            </button>
            <button
              type="button"
              onClick={() => setFilter('todos')}
              className={`inline-flex min-h-[34px] items-center rounded-xl px-3 text-xs font-bold transition-colors whitespace-nowrap ${
                filter === 'todos'
                  ? 'bg-[#2D1B14] text-white'
                  : 'border border-[#E0D3C3] bg-[#FCF9F4] text-[#2D1B14] hover:bg-[#F3E9DC]'
              }`}
            >
              Todas ({scopeStats.total})
            </button>
          </div>

          <button
            type="button"
            onClick={() => setShowAdvancedFilters((v) => !v)}
            className={`inline-flex min-h-[34px] items-center gap-1.5 self-start rounded-xl px-3 text-xs font-semibold transition-colors whitespace-nowrap lg:self-auto ${
              showAdvancedFilters || isAdvancedActive
                ? 'bg-[#F5ECE2] text-[#2D1B14]'
                : 'text-[#5E4B42] hover:bg-[#FCF9F4]'
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            <span>{showAdvancedFilters ? 'Ocultar filtros' : 'Mais filtros'}</span>
          </button>
        </div>

        <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-1 flex-col gap-2 sm:flex-row sm:items-center">
            <div className="relative w-full sm:max-w-xs">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#857065]" />
              <input
                aria-label="Buscar CPF, selo, poligonal ou beneficiário"
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar CPF, selo, poligonal ou nome..."
                className="min-h-[38px] w-full rounded-xl border border-[#E0D3C3] bg-[#FCF9F4] pl-9 pr-3 text-xs text-[#231611] focus:border-[#D94826] focus:bg-white focus:outline-none"
              />
            </div>

            <select
              aria-label="Filtrar poligonal"
              value={poligonal}
              onChange={(e) => setPoligonal(e.target.value)}
              className="min-h-[38px] rounded-xl border border-[#E0D3C3] bg-[#FCF9F4] px-3 text-xs font-semibold text-[#2D1B14] focus:border-[#D94826] focus:outline-none"
            >
              <option value="todas">
                Todas as poligonais ({poligonaisOptions.length})
              </option>
              {poligonaisOptions.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
              {hasSemPoligonal && <option value="__sem__">Sem poligonal</option>}
            </select>

            <button
              type="button"
              onClick={() => setGroupByPoligonal((g) => !g)}
              className={`inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl px-3 text-xs font-bold transition-colors whitespace-nowrap ${
                groupByPoligonal
                  ? 'bg-[#2D1B14] text-white'
                  : 'border border-[#E0D3C3] bg-[#FCF9F4] text-[#2D1B14] hover:bg-[#F3E9DC]'
              }`}
            >
              <MapPin className="h-3.5 w-3.5" />
              <span>Agrupar por Poligonal</span>
            </button>
          </div>

          <p className="text-[11px] text-[#857065]">
            Edite <strong className="text-[#2D1B14]">Pago (real)</strong> direto na célula.
          </p>
        </div>

        {(showAdvancedFilters || isAdvancedActive) && (
          <div className="flex flex-wrap gap-1.5 border-t border-[#F0E8DC] pt-2.5">
            {advancedFilterChips.map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilter(key)}
                className={`min-h-[30px] rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
                  filter === key
                    ? 'bg-[#2D1B14] text-white'
                    : 'border border-[#E8DFD3] bg-[#FCF9F4] text-[#5E4B42] hover:bg-[#F3E9DC]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Planilha limpa */}
      {!large && renderTable()}

      {/* Pop-up ampliado */}
      <dialog
        ref={dialogRef}
        onCancel={() => setLarge(false)}
        onClose={() => setLarge(false)}
        onClick={(e) => {
          if (e.target === dialogRef.current) setLarge(false);
        }}
        aria-labelledby="financial-dialog-title"
        className="m-auto h-[92vh] w-[96vw] max-w-none rounded-2xl border border-[#E8DFD3] bg-[#FCF9F4] p-0 text-[#231611] shadow-2xl backdrop:bg-black/45"
      >
        <div className="flex h-full flex-col gap-3 p-4">
          <div className="flex items-center justify-between gap-3 border-b border-[#E8DFD3] pb-3">
            <div>
              <h2
                id="financial-dialog-title"
                className="text-base font-extrabold text-[#2D1B14]"
              >
                Planilha financeira ampliada
              </h2>
              <p className="text-xs text-[#857065]">
                {filtered.length} UH(s) · Pressione ESC ou clique em Fechar para sair
              </p>
            </div>
            <button
              type="button"
              onClick={() => setLarge(false)}
              aria-label="Fechar planilha ampliada"
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#D8CBB9] bg-white px-3.5 text-xs font-bold text-[#2D1B14] hover:bg-[#F5ECE2]"
            >
              <X size={16} />
              <span>Fechar</span>
            </button>
          </div>
          {large && renderTable()}
        </div>
      </dialog>

      <AdequacaoDrawer
        row={activeRow}
        sinapiBanco={db.sinapiBanco}
        sinapiPorSelo={db.sinapiPorSelo}
        onClose={() => setActive(null)}
        onSaveComplementos={save}
        onToast={onToast}
      />
    </section>
  );
}
