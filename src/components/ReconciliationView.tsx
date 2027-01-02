import React, { useMemo, useState } from 'react';
import {
  Download,
  Search,
  CheckCircle2,
  AlertTriangle,
  Ruler,
  Bath,
  FileUp,
  ChevronDown,
  ChevronUp,
  FolderUp,
  ShieldAlert,
  Calculator,
  Wallet,
  Zap,
  TrendingUp,
  SlidersHorizontal,
  FileWarning,
  Check,
  X,
  MapPin,
  Plus,
  Minus,
} from 'lucide-react';
import type {
  AppDatabase,
  ComplementItem,
  MorarBemUnit,
  SelosRecord,
  SinapiPriceEntry,
} from '../types';
import { formatCurrencyBRL, uid } from '../lib/db';
import {
  exportarCruzamentoExcel,
  gerarCruzamentoCompleto,
  type ReconciliationRow,
} from '../lib/reconciliationEngine';
import { formatarSeloUhCodigo } from '../lib/morarBemEngine';
import { FOLDER_INPUT_ATTRS, isExcelOrCsvFile } from '../lib/fileCollector';
import {
  importarOsExcelIndividual,
  OS_SERVICE_META,
} from '../lib/osAuditEngine';
import { mesclarPrecosNoBancoPorSelo } from '../lib/sinapiDictionary';
import { ScrollableTable } from './ScrollableTable';
import { AdequacaoDrawer } from './AdequacaoDrawer';

interface ReconciliationViewProps {
  db: AppDatabase;
  onChangeTetoPrograma: (novoTeto: number, aplicarNasUhs: boolean) => void;
  onOpenBiblioteca: () => void;
  onOpenMorarBem: (unit: MorarBemUnit) => void;
  onOpenFios: (unit: MorarBemUnit) => void;
  onOpenWc: () => void;
  onUpdateUnits?: (next: MorarBemUnit[]) => void;
  onUpdateSelosRecords?: (next: SelosRecord[]) => void;
  onUpdateSinapiPorSelo?: (
    next: Record<string, Record<string, SinapiPriceEntry>>
  ) => void;
  onToast: (msg: string, tone?: 'ok' | 'err' | 'info') => void;
}

type FilterMode =
  | 'todos'
  | 'erro_calculo'
  | 'erro_eletrica'
  | 'omissao_wc'
  | 'divergencia'
  | 'pagos'
  | 'com_adequacao'
  | 'acima_teto'
  | 'com_ceramica'
  | 'sem_ceramica'
  | 'bateu'
  | 'so_pdf'
  | 'so_excel';

const InlinePaidInput: React.FC<{
  value: number;
  onCommit: (nextVal: number) => void;
}> = ({ value, onCommit }) => {
  const [draft, setDraft] = useState<string>(value > 0 ? String(value) : '');
  React.useEffect(() => {
    setDraft(value > 0 ? String(value) : '');
  }, [value]);

  const commit = () => {
    const clean = draft.trim().replace(/[^\d.,]/g, '');
    if (!clean) {
      if (value !== 0) onCommit(0);
      return;
    }
    let parsed: number;
    if (clean.includes(',') && clean.includes('.')) {
      parsed = Number(clean.replace(/\./g, '').replace(',', '.'));
    } else if (clean.includes(',')) {
      parsed = Number(clean.replace(',', '.'));
    } else {
      parsed = Number(clean);
    }
    if (!Number.isFinite(parsed) || parsed < 0) return;
    const fixed = Number(parsed.toFixed(2));
    if (Math.abs(fixed - value) > 0.001) {
      onCommit(fixed);
    }
  };

  return (
    <input
      type="text"
      inputMode="decimal"
      value={draft}
      onClick={(e) => e.stopPropagation()}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.currentTarget.blur();
        }
      }}
      placeholder="0,00"
      aria-label="Valor pago em reais"
      className="w-24 rounded border border-[#D8CBB9] bg-white px-2 py-1 text-right font-mono text-[11px] font-semibold text-emerald-900 tabular-nums focus:border-blue-700 focus:outline-none focus:ring-1 focus:ring-blue-300"
    />
  );
};

export const ReconciliationView: React.FC<ReconciliationViewProps> = ({
  db,
  onChangeTetoPrograma,
  onOpenBiblioteca,
  onOpenMorarBem,
  onOpenFios,
  onOpenWc,
  onUpdateUnits,
  onUpdateSelosRecords,
  onUpdateSinapiPorSelo,
  onToast,
}) => {
  const osFolderRef = React.useRef<HTMLInputElement | null>(null);
  const [importingOsXls, setImportingOsXls] = useState(false);
  const [importOsMsg, setImportOsMsg] = useState('');
  const [tetoInput, setTetoInput] = useState<string>(
    String(db.tetoPrograma || 16200)
  );
  React.useEffect(() => {
    setTetoInput(String(db.tetoPrograma || 16200));
  }, [db.tetoPrograma]);

  const [reservaWc, setReservaWc] = useState<string>('2800');
  const [reservaEletrica, setReservaEletrica] = useState<string>('1800');
  const [reservaOutros, setReservaOutros] = useState<string>('1200');
  const reserveParams = useMemo(() => ({
    custoWcFaltante: Number(reservaWc.replace(/\./g,'').replace(',','.')) || 0,
    custoEletricaFaltante: Number(reservaEletrica.replace(/\./g,'').replace(',','.')) || 0,
    custoOutrosFaltantes: Number(reservaOutros.replace(/\./g,'').replace(',','.')) || 0,
  }), [reservaWc, reservaEletrica, reservaOutros]);

  const [filter, setFilter] = useState<FilterMode>('todos');
  const [selectedMunicipio, setSelectedMunicipio] = useState<string>('todos');
  const [selectedPoligonal, setSelectedPoligonal] = useState<string>('todas');
  const [groupByPoligonal, setGroupByPoligonal] = useState<boolean>(false);
  const [search, setSearch] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [adequacaoRowId, setAdequacaoRowId] = useState<string | null>(null);
  const [visibleCount, setVisibleCount] = useState(60);
  const memoryRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    setVisibleCount(60);
  }, [search, filter, selectedMunicipio, selectedPoligonal, groupByPoligonal]);

  const { rows, summary } = useMemo(
    () => gerarCruzamentoCompleto(db, db.tetoPrograma, reserveParams),
    [db, reserveParams]
  );

  const poligonalCatalogMap = useMemo(() => {
    const map = new Map<string, { fiscais: string[]; uhsAutorizadas: number }>();
    for (const p of db.poligonais || []) {
      map.set(p.nome, { fiscais: p.fiscais, uhsAutorizadas: p.uhsAutorizadas });
    }
    return map;
  }, [db.poligonais]);

  const municipiosDisponiveis = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of rows) {
      const m = (r.municipio || '—').toString().trim().toUpperCase() || '—';
      map.set(m, (map.get(m) || 0) + 1);
    }
    return Array.from(map.entries())
      .map(([nome, count]) => ({ nome, count }))
      .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  }, [rows]);

  const poligonaisDisponiveis = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of rows) {
      const m = (r.municipio || '—').toString().trim().toUpperCase() || '—';
      if (selectedMunicipio !== 'todos' && m !== selectedMunicipio) continue;
      const p = (r.poligonal && r.poligonal !== '—') ? r.poligonal : '';
      if (p) map.set(p, (map.get(p) || 0) + 1);
    }
    return Array.from(map.entries())
      .map(([nome, count]) => ({ nome, count }))
      .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  }, [rows, selectedMunicipio]);

  // se município mudar e a poligonal selecionada não existir mais, reset
  React.useEffect(() => {
    if (selectedPoligonal === 'todas' || selectedPoligonal === '__sem__') return;
    if (!poligonaisDisponiveis.some((p) => p.nome === selectedPoligonal)) setSelectedPoligonal('todas');
  }, [poligonaisDisponiveis, selectedPoligonal]);

  const geoFilteredRows = useMemo(() => {
    return rows.filter((r) => {
      const mun = (r.municipio || '—').toString().trim().toUpperCase() || '—';
      if (selectedMunicipio !== 'todos' && mun !== selectedMunicipio) return false;
      if (
        selectedPoligonal !== 'todas' &&
        (selectedPoligonal === '__sem__'
          ? r.poligonal && r.poligonal !== '—'
          : r.poligonal !== selectedPoligonal)
      ) return false;
      return true;
    });
  }, [rows, selectedMunicipio, selectedPoligonal]);

  const geoSummary = useMemo(() => {
    const s = {
      total: geoFilteredRows.length,
      totalR$: 0,
      dentroCount: 0, dentroR$: 0,
      foraCount: 0, foraR$: 0,
      semParCount: 0, semParR$: 0,
      estouroProjetadoR$: 0,
    };
    for (const r of geoFilteredRows) {
      const v = Number((r as any).valorAuditadoReal ?? r.valorEstimadoPosAnalise ?? r.valorPdfOriginal ?? r.valorExcelOrcado ?? 0);
      s.totalR$ += v;
      const semPar = r.status === 'so_pdf' || r.status === 'so_excel';
      if (semPar) { s.semParCount++; s.semParR$ += v; continue; }
      const estouro = Number((r as any).estouroProjetado || 0);
      const divergenciaCritica = r.status === 'divergencia' || r.audit?.temAlgumErroCalculo || r.audit?.omissaoCeramicaWc || r.audit?.eletrica?.temProblema;
      const dentro = v <= (r.tetoPrograma || db.tetoPrograma || 16200) && !divergenciaCritica;
      if (dentro) { s.dentroCount++; s.dentroR$ += v; }
      else { s.foraCount++; s.foraR$ += v; s.estouroProjetadoR$ += estouro > 0 ? estouro : Math.max(0, v - (r.tetoPrograma || db.tetoPrograma || 16200)); }
    }
    return s;
  }, [geoFilteredRows, db.tetoPrograma]);

  const displaySort = (list: ReconciliationRow[]) => [...list].sort((a,b) => (Number((b as any).estouroProjetado||0) - Number((a as any).estouroProjetado||0)) || (Number((b as any).valorAuditadoReal||0) - Number((a as any).valorAuditadoReal||0)) || (b.diferencaPdfExcel||0) - (a.diferencaPdfExcel||0));

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const qDigits = q.replace(/\D/g, '');
    return rows.filter((r) => {
      const mun = (r.municipio || '—').toString().trim().toUpperCase() || '—';
      if (selectedMunicipio !== 'todos' && mun !== selectedMunicipio) return false;
      if (
        selectedPoligonal !== 'todas' &&
        (selectedPoligonal === '__sem__'
          ? r.poligonal && r.poligonal !== '—'
          : r.poligonal !== selectedPoligonal)
      ) {
        return false;
      }
      if (filter === 'erro_calculo' && !r.audit.temAlgumErroCalculo) return false;
      if (filter === 'erro_eletrica' && !r.audit.eletrica.temProblema) return false;
      if (filter === 'omissao_wc' && !r.audit.omissaoCeramicaWc) return false;
      if (filter === 'divergencia' && r.status !== 'divergencia') return false;
      if (filter === 'pagos' && r.valorPago <= 0) return false;
      if (
        filter === 'com_adequacao' &&
        !(r.valorAdicoes > 0 || r.valorSupressoes > 0)
      ) {
        return false;
      }
      if (filter === 'acima_teto' && !r.acimaDoTeto) return false;
      if (
        filter === 'com_ceramica' &&
        !(r.ceramicaWc.ceramicaWcFinal || r.audit.ceramicaWcInferida)
      ) {
        return false;
      }
      if (
        filter === 'sem_ceramica' &&
        (r.ceramicaWc.ceramicaWcFinal || r.audit.ceramicaWcInferida)
      ) {
        return false;
      }
      if (filter === 'bateu' && r.status !== 'bateu') return false;
      if (filter === 'so_pdf' && r.status !== 'so_pdf') return false;
      if (filter === 'so_excel' && r.status !== 'so_excel') return false;
      if (!q) return true;
      if (qDigits.length >= 4 && r.cpfLimpo.includes(qDigits)) return true;
      return [
        r.selo,
        r.uh,
        r.proprietario,
        r.cpf,
        r.municipio,
        r.poligonal,
        r.sugestaoAdequacao,
        r.wcStatusLabel,
        r.ceramicaWc.situacaoResumo,
        ...r.ceramicaWc.outrosServicosTags,
      ]
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [rows, filter, selectedMunicipio, selectedPoligonal, search]);

  const activeAdequacaoRow = useMemo(
    () => (adequacaoRowId ? rows.find((r) => r.id === adequacaoRowId) ?? null : null),
    [adequacaoRowId, rows]
  );

  const handleImportOsExcelFolder = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const files = Array.from(e.target.files || []).filter(isExcelOrCsvFile);
    e.target.value = '';
    if (files.length === 0) {
      onToast('Nenhuma planilha Excel/CSV encontrada na pasta.', 'info');
      return;
    }
    setImportingOsXls(true);
    const nextUnits = db.morarBemUnits.map((u) => ({ ...u }));
    let nextSinapiSelo = { ...(db.sinapiPorSelo || {}) };
    let matched = 0;
    let errosCalc = 0;
    let comCeramica = 0;
    let changed = false;

    try {
      for (let i = 0; i < files.length; i++) {
        setImportOsMsg(`Auditando ${i + 1}/${files.length}`);
        try {
          const { snapshot, wcAnalysis, sinapiEntries } =
            await importarOsExcelIndividual(files[i]);
          if (Math.abs(snapshot.erroSoma) > 0.5) errosCalc += 1;
          if (wcAnalysis.temCeramicaWc) comCeramica += 1;

          // Associação estrita por CPF (11 dígitos) para evitar colisão entre selos
          const snapCpf = String(snapshot.cpfLimpo || '').replace(/\D/g, '');
          const idx =
            snapCpf.length === 11
              ? nextUnits.findIndex(
                  (u) =>
                    String(u.cabecalho.cpfLimpo || '').replace(/\D/g, '') === snapCpf
                )
              : -1;

          if (idx >= 0) {
            const target = nextUnits[idx];
            nextUnits[idx] = {
              ...target,
              wcAnaliseExcel: wcAnalysis,
              osExcelSnapshot: snapshot,
              updatedAt: new Date().toISOString(),
            };
            const seloKey = target.cabecalho.selo || snapshot.seloUh || 'GERAL';
            if (sinapiEntries.length > 0) {
              nextSinapiSelo = mesclarPrecosNoBancoPorSelo(
                nextSinapiSelo,
                seloKey,
                sinapiEntries
              );
            }
            matched += 1;
            changed = true;
          }
        } catch {
          // ignora planilha ilegível isolada
        }
      }

      if (changed) {
        if (onUpdateUnits) onUpdateUnits(nextUnits);
        if (onUpdateSinapiPorSelo) onUpdateSinapiPorSelo(nextSinapiSelo);
      }

      onToast(
        `${files.length} OS Excel lida(s): ${matched} vinculada(s) por CPF/Selo · ${comCeramica} com cerâmica WC · ${errosCalc} com erro de soma.`,
        matched > 0 ? 'ok' : 'info'
      );
    } finally {
      setImportingOsXls(false);
      setImportOsMsg('');
    }
  };

  const handleValorPagoChange = (row: ReconciliationRow, nextVal: number) => {
    if (row.morarBemUnit && onUpdateUnits) {
      const nextUnits = db.morarBemUnits.map((u) =>
        u.id === row.morarBemUnit!.id
          ? {
              ...u,
              valorPago: nextVal,
              dataPagamento: nextVal > 0 ? new Date().toISOString().slice(0, 10) : '',
              updatedAt: new Date().toISOString(),
            }
          : u
      );
      onUpdateUnits(nextUnits);
    }
    if (row.selosRecord && onUpdateSelosRecords) {
      const nextSelos = db.selosRecords.map((s) =>
        s.id === row.selosRecord!.id
          ? {
              ...s,
              valorPago: nextVal,
              cpfLimpo: s.cpfLimpo || row.cpfLimpo || undefined,
              updatedAt: new Date().toISOString(),
            }
          : s
      );
      onUpdateSelosRecords(nextSelos);
    }
    onToast(
      `Valor pago de ${formatarSeloUhCodigo(row.selo, row.uh)} atualizado para ${formatCurrencyBRL(nextVal)}.`,
      'ok'
    );
  };

  const handleSaveComplementos = (
    row: ReconciliationRow,
    nextComplementos: ComplementItem[]
  ) => {
    if (!onUpdateUnits) return;
    const now = new Date().toISOString();
    if (row.morarBemUnit) {
      const nextUnits = db.morarBemUnits.map((u) =>
        u.id === row.morarBemUnit!.id
          ? {
              ...u,
              complementos: nextComplementos,
              updatedAt: now,
            }
          : u
      );
      onUpdateUnits(nextUnits);
      return;
    }
    // Permite lançar Adição/Supressão mesmo em selos vindos apenas do Excel
    const shell: MorarBemUnit = {
      id: uid(),
      cabecalho: {
        selo: row.selo,
        poligonal: row.poligonal,
        setor: '',
        quadra: row.selo,
        unidadeHabitacional: row.uh,
        proprietario: row.proprietario,
        cpf: row.cpf,
        cpfLimpo: row.cpfLimpo,
        rg: '',
        telefone: '',
        bairro: '',
        cidade: row.municipio,
        estado: 'PE',
        endereco: '',
        cep: '',
        diagnosticoInicial: '',
        diagnosticoWc: 'existente_sem_reforma',
        valorTotalLaudo: row.valorExcelOrcado,
        auditoriaReconciliacao: 'Criado para Adição/Supressão',
      },
      itens: [],
      complementos: nextComplementos,
      ambientes: [],
      limiteOrcamento: db.tetoPrograma || 16200,
      valorOriginal: row.valorExcelOrcado,
      saldoInicial: Math.max(0, (db.tetoPrograma || 16200) - row.valorExcelOrcado),
      valorPago: row.valorPago,
      createdAt: now,
      updatedAt: now,
    };
    onUpdateUnits([...db.morarBemUnits, shell]);
  };

  const parseTeto = (raw: string): number => {
    const s = raw.trim().replace(/[^\d.,]/g, '');
    if (!s) return NaN;
    if (s.includes(',') && s.includes('.')) {
      return Number(s.replace(/\./g, '').replace(',', '.'));
    }
    if (s.includes(',')) return Number(s.replace(',', '.'));
    if (/^\d+\.\d{1,2}$/.test(s)) return Number(s);
    return Number(s.replace(/\./g, ''));
  };

  const handleApplyTeto = (aplicarNasUhs: boolean, overrideVal?: number) => {
    const parsed = overrideVal ?? parseTeto(tetoInput);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      onToast(
        'Informe um valor válido maior que zero para o teto do programa.',
        'err'
      );
      return;
    }
    setTetoInput(String(parsed));
    onChangeTetoPrograma(Number(parsed.toFixed(2)), aplicarNasUhs);
    onToast(
      aplicarNasUhs
        ? `Teto atualizado para ${formatCurrencyBRL(parsed)} e aplicado em todas as UHs.`
        : `Teto atualizado para ${formatCurrencyBRL(parsed)}.`,
      'ok'
    );
  };

  const handleExport = () => {
    if (rows.length === 0) {
      onToast(
        'Importe planilhas Excel ou laudos PDF antes de exportar a auditoria.',
        'info'
      );
      return;
    }
    exportarCruzamentoExcel(rows, summary, db.tetoPrograma);
    onToast(
      'Planilha Analise_Servicos_OS_Adequacao exportada (com Valor Pago e Serviços Principais).',
      'ok'
    );
  };

  const statusLabel = (r: ReconciliationRow) => {
    if (r.status === 'bateu') {
      return { text: 'Bateu', cls: 'text-[#2B7A4B]' };
    }
    if (r.status === 'divergencia') {
      return { text: 'Divergência', cls: 'text-[#C97A16]' };
    }
    if (r.status === 'so_pdf') {
      return { text: 'Só PDF', cls: 'text-[#5E4B42]' };
    }
    return { text: 'Só Excel', cls: 'text-[#D94826]' };
  };

  const riskBadge = (risk: ReconciliationRow['riscoEstouro']) => {
    if (risk === 'estourado') {
      return { text: 'Estourado', cls: 'text-[#B91C1C]' };
    }
    if (risk === 'alto') {
      return { text: 'Alto', cls: 'text-[#C97A16]' };
    }
    if (risk === 'medio') {
      return { text: 'Atenção', cls: 'text-[#A06210]' };
    }
    return { text: 'OK', cls: 'text-[#2B7A4B]' };
  };

  const handleOverrideUnitTeto = (r: ReconciliationRow, nextTeto: number) => {
    if (!r.morarBemUnit || !Number.isFinite(nextTeto) || nextTeto <= 0) return;
    const fixed = Number(nextTeto.toFixed(2));
    const nextUnits = db.morarBemUnits.map((u) =>
      u.id === r.morarBemUnit!.id
        ? {
            ...u,
            limiteOrcamento: fixed,
            saldoInicial: Number(Math.max(0, fixed - u.valorOriginal).toFixed(2)),
            updatedAt: new Date().toISOString(),
          }
        : u
    );
    if (onUpdateUnits) {
      onUpdateUnits(nextUnits);
    }
    onToast(
      `Teto individual da UH ${r.selo} ajustado para ${formatCurrencyBRL(fixed)}.`,
      'ok'
    );
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-xs font-medium text-[#857065]">
            Selos empilhados como no Excel · clique em qualquer linha para abrir memória de cálculo e refinamento
          </p>
          <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-[#2D1B14]">
            Auditoria OS & Adequação Financeira
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onOpenBiblioteca}
            className="inline-flex min-h-[38px] items-center gap-2 rounded-xl bg-[#D94826] px-4 text-xs font-bold text-white hover:bg-[#BE3C1E] whitespace-nowrap"
          >
            <FolderUp className="h-4 w-4" />
            <span>Enviar PDF / Excel</span>
          </button>
          <button
            type="button"
            onClick={handleExport}
            className="inline-flex min-h-[38px] items-center gap-2 rounded-xl border border-[#BCE2C8] bg-[#EDF7F0] px-4 text-xs font-bold text-[#1F5A37] hover:bg-[#DDF0E3] whitespace-nowrap"
          >
            <Download className="h-4 w-4" />
            <span>Exportar XLSX</span>
          </button>
        </div>
      </div>

      {/* 1º Passo: Parâmetro Global */}
      <section className="rounded-2xl border border-[#E8DFD3] bg-white p-4 sm:p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-start gap-3 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#FDF0EC] text-[#D94826]">
              <SlidersHorizontal className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-[#2D1B14]">
                Parâmetro Global · Teto Financeiro por Selo ({formatCurrencyBRL(db.tetoPrograma || 16200)})
              </h2>
              <p className="mt-0.5 text-xs text-[#5E4B42]">
                Defina a regra geral aqui. Se precisar refinar um selo específico, clique na linha dele abaixo.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="flex items-stretch overflow-hidden rounded-xl border border-[#D8CBB9] bg-white focus-within:border-[#D94826]">
              <span className="flex items-center border-r border-[#E8DFD3] bg-[#FCF9F4] px-3 text-xs font-bold text-[#857065] select-none">
                R$
              </span>
              <input
                id="teto-programa-input"
                type="text"
                inputMode="decimal"
                value={tetoInput}
                onChange={(e) => setTetoInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleApplyTeto(true);
                }}
                className="min-h-[38px] w-28 bg-white px-3 font-mono text-sm font-bold text-[#2D1B14] tabular-nums focus:outline-none"
                placeholder="16.200,00"
                aria-label="Valor do teto financeiro em reais"
              />
            </div>
            <button
              type="button"
              onClick={() => handleApplyTeto(true)}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[#2D1B14] px-4 text-xs font-bold text-white transition-colors hover:bg-[#3F261C] whitespace-nowrap"
            >
              <Check className="h-3.5 w-3.5" />
              <span>Aplicar em todos</span>
            </button>
          </div>
        </div>
      </section>

      {/* 4 KPIs (recalculam pelo filtro Município/Poligonal) */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-[#E8DFD3] bg-white p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-[#857065]">Total Analisado</p>
            <Wallet className="h-4 w-4 text-[#2D1B14]" />
          </div>
          <p className="mt-2 font-mono text-xl font-bold text-[#2D1B14] tabular-nums">{formatCurrencyBRL(geoSummary.totalR$)}</p>
          <p className="mt-1 font-mono text-[11px] text-[#5E4B42] tabular-nums">{geoSummary.total} selo(s)</p>
        </div>

        <div className="rounded-2xl border border-[#BCE2C8] bg-[#F7FCF9] p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-[#1F5A37]">Dentro do Orçamento</p>
            <CheckCircle2 className="h-4 w-4 text-[#2B7A4B]" />
          </div>
          <p className="mt-2 font-mono text-xl font-bold text-[#2B7A4B] tabular-nums">{formatCurrencyBRL(geoSummary.dentroR$)}</p>
          <p className="mt-1 font-mono text-[11px] text-[#5E4B42] tabular-nums">{geoSummary.dentroCount} selo(s)</p>
        </div>

        <div className="rounded-2xl border border-[#F3C6C2] bg-[#FFF8F7] p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-[#B91C1C]">Fora / Risco de Estouro</p>
            <AlertTriangle className="h-4 w-4 text-[#B91C1C]" />
          </div>
          <p className="mt-2 font-mono text-xl font-bold text-[#B91C1C] tabular-nums">{formatCurrencyBRL(geoSummary.foraR$)}</p>
          <p className="mt-1 font-mono text-[11px] text-[#5E4B42] tabular-nums">{geoSummary.foraCount} selo(s) · estouro projetado {formatCurrencyBRL(geoSummary.estouroProjetadoR$)}</p>
        </div>

        <div className="rounded-2xl border border-[#E8DFD3] bg-white p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-[#857065]">Sem Par</p>
            <FileWarning className="h-4 w-4 text-[#C97A16]" />
          </div>
          <p className="mt-2 font-mono text-xl font-bold text-[#C97A16] tabular-nums">{formatCurrencyBRL(geoSummary.semParR$)}</p>
          <p className="mt-1 font-mono text-[11px] text-[#5E4B42] tabular-nums">{geoSummary.semParCount} selo(s) (só PDF / só Excel)</p>
        </div>
      </div>

      {/* Previsão Real do Lote vs Teto + Reservas Técnicas */}
      <div className="rounded-2xl border border-[#E8DFD3] bg-white p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
          <div className="flex-1">
            <p className="text-xs font-bold uppercase tracking-wide text-[#857065]">Previsão Real do Lote vs. Teto</p>
            <p className="mt-1 text-[11px] text-[#857065]">Total Auditado Real = Valor Declarado + custo estimado dos erros/serviços faltantes (reservas). Teto Total = Qtd Selos × Teto Padrão.</p>
            {(() => {
              const tetoTotal = (geoSummary.total || 0) * (db.tetoPrograma || 16200);
              const real = geoSummary.totalR$ || 0;
              const diff = tetoTotal - real;
              const estourou = real > tetoTotal && tetoTotal > 0;
              const pct = tetoTotal > 0 ? Math.min(100, (real / tetoTotal) * 100) : 0;
              return (
                <div className="mt-2">
                  <div className="mb-1 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-[#2D1B14]">Total Auditado Real: {formatCurrencyBRL(real)}</span>
                    <span className="text-[#5E4B42]">Teto Total: {formatCurrencyBRL(tetoTotal)}</span>
                  </div>
                  <div className="h-3 w-full overflow-hidden rounded-full bg-[#EFE7DC]">
                    <div className={`h-3 rounded-full ${estourou ? 'bg-[#B91C1C]' : 'bg-[#2B7A4B]'}`} style={{ width: `${pct}%` }} />
                  </div>
                  <div className={`mt-1 text-xs font-bold ${estourou ? 'text-[#B91C1C]' : 'text-[#2B7A4B]'}`}>
                    {estourou ? `ESTOURO PREVISTO NO LOTE: -${formatCurrencyBRL(Math.abs(diff))}` : `Dentro do teto do lote: ${formatCurrencyBRL(diff)}`}
                  </div>
                </div>
              );
            })()}
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 lg:w-[520px]">
            <label className="text-[10px] font-semibold uppercase tracking-wide text-[#857065]">Custo Médio WC Faltante
              <input value={reservaWc} onChange={(e)=>setReservaWc(e.target.value)} className="mt-1 min-h-[34px] w-full rounded-lg border border-[#E0D3C3] bg-[#FCF9F4] px-2 font-mono text-xs text-[#2D1B14]" />
            </label>
            <label className="text-[10px] font-semibold uppercase tracking-wide text-[#857065]">Custo Médio Elétrica Faltante
              <input value={reservaEletrica} onChange={(e)=>setReservaEletrica(e.target.value)} className="mt-1 min-h-[34px] w-full rounded-lg border border-[#E0D3C3] bg-[#FCF9F4] px-2 font-mono text-xs text-[#2D1B14]" />
            </label>
            <label className="text-[10px] font-semibold uppercase tracking-wide text-[#857065]">Outros Serviços Faltantes
              <input value={reservaOutros} onChange={(e)=>setReservaOutros(e.target.value)} className="mt-1 min-h-[34px] w-full rounded-lg border border-[#E0D3C3] bg-[#FCF9F4] px-2 font-mono text-xs text-[#2D1B14]" />
            </label>
          </div>
        </div>
      </div>

      {/* Busca, Poligonal e Filtros Enxutos */}
      <div className="flex flex-col gap-3 rounded-2xl border border-[#E8DFD3] bg-white p-3.5">
        <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-1 flex-col gap-2 sm:flex-row sm:items-center">
            <div className="relative w-full sm:max-w-xs">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#857065]" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar CPF, selo, poligonal ou nome..."
                className="min-h-[38px] w-full rounded-xl border border-[#E0D3C3] bg-[#FCF9F4] pl-9 pr-3 text-xs text-[#231611] focus:border-[#D94826] focus:bg-white focus:outline-none"
              />
            </div>

            <select
              value={selectedMunicipio}
              onChange={(e) => { setSelectedMunicipio(e.target.value); setSelectedPoligonal('todas'); }}
              aria-label="Filtrar por município"
              className="min-h-[38px] rounded-xl border border-[#E0D3C3] bg-[#FCF9F4] px-3 text-xs font-semibold text-[#2D1B14] focus:border-[#D94826] focus:outline-none"
            >
              <option value="todos">Município: Todos ({rows.length})</option>
              {municipiosDisponiveis.map((m) => (
                <option key={m.nome} value={m.nome}>{m.nome} ({m.count})</option>
              ))}
            </select>

            <select
              value={selectedPoligonal}
              onChange={(e) => setSelectedPoligonal(e.target.value)}
              aria-label="Filtrar por poligonal"
              className="min-h-[38px] rounded-xl border border-[#E0D3C3] bg-[#FCF9F4] px-3 text-xs font-semibold text-[#2D1B14] focus:border-[#D94826] focus:outline-none"
            >
              <option value="todas">Poligonal: Todas ({poligonaisDisponiveis.reduce((a,p)=>a+p.count,0)})</option>
              {poligonaisDisponiveis.map((p) => (
                <option key={p.nome} value={p.nome}>{p.nome} ({p.count})</option>
              ))}
              <option value="__sem__">Sem poligonal</option>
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
            Abra a análise do laudo para ver sugestões baseadas no PDF. Excel é opcional para conferência · edite <strong className="text-[#2D1B14]">Pago</strong> na célula.
          </p>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {(
            [
              ['todos', `Todos (${rows.length})`],
              ['acima_teto', `Acima Teto (${summary.acimaTetoCount})`],
              ['com_adequacao', `Adequados (${summary.comAdequacaoCount})`],
              ['erro_eletrica', `Elétrica (${summary.comErroEletricaCount})`],
              ['omissao_wc', `Omissão WC (${summary.omissaoCeramicaWcCount})`],
              ['erro_calculo', `Erro Cálculo (${summary.comErroCalculoCount})`],
              ['divergencia', `Divergência (${summary.divergenciaCount})`],
              ['pagos', `Pagos (${summary.pagosCount})`],
              ['bateu', `Bateu (${summary.bateuCount})`],
              ['so_excel', `Só Excel (${summary.soExcelCount})`],
            ] as Array<[FilterMode, string]>
          ).map(([key, label]) => (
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
      </div>

      {/* Tabela Excel-like: Selos empilhados */}
      {rows.length === 0 ? (
        <div className="rounded-2xl border border-[#E8DFD3] bg-white p-10 text-center">
          <p className="text-base font-bold text-[#2D1B14]">
            Nenhum dado para auditar ainda
          </p>
          <p className="mx-auto mt-1.5 max-w-lg text-sm text-[#5E4B42]">
            Envie seus laudos PDF e planilhas Excel na aba <strong>Biblioteca</strong> para auditar os selos.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="rounded-2xl border border-[#E8DFD3] bg-white">
            <ScrollableTable>
              <table className="w-full min-w-[1280px] border-collapse text-xs">
                <thead>
                  <tr className="bg-[#2D1B14] text-left font-semibold text-[#F7F1E8]">
                    <th className="sticky left-0 z-10 bg-[#2D1B14] border-r border-white/10 px-3.5 py-3">
                      Selo / CPF
                    </th>
                    <th className="border-r border-white/10 px-3 py-3">Beneficiário</th>
                    <th className="border-r border-white/10 px-3 py-3 text-right">PDF</th>
                    <th className="border-r border-white/10 px-3 py-3 text-right">Excel</th>
                    <th className="border-r border-white/10 px-3 py-3 text-right whitespace-nowrap" title="Soma de reservas/ajustes por erros e serviços faltantes (WC, elétrica, outros) menos recusas">+ Ajustes/Erros (R$)</th>
                    <th className="border-r border-white/10 px-3 py-3 text-right whitespace-nowrap" title="Base considerada (maior entre PDF/Excel) + ajustes/erros">Custo Real Previsto (R$)</th>
                    <th className="border-r border-white/10 px-3 py-3 text-right whitespace-nowrap" title="Custo Real Previsto - Teto">Estouro vs. Teto (R$)</th>
                    <th className="border-r border-white/10 px-3 py-3 text-right">Dif.</th>
                    <th className="border-r border-white/10 px-3 py-3">Sugestão</th>
                    <th className="border-r border-white/10 px-3 py-3 text-right whitespace-nowrap">
                      Adequação
                    </th>
                    <th className="border-r border-white/10 px-3 py-3 text-right bg-[#3F261C] whitespace-nowrap">
                      Pós-Análise
                    </th>
                    <th className="border-r border-white/10 px-3 py-3 text-right whitespace-nowrap">
                      Pago
                    </th>
                    <th className="border-r border-white/10 px-3 py-3">Adic. / Sup.</th>
                    <th className="border-r border-white/10 px-3 py-3 text-center">Status</th>
                    <th className="border-r border-white/10 px-2.5 py-3 text-center whitespace-nowrap">
                      + / -
                    </th>
                    <th className="px-2 py-3 w-10 text-center">Mem.</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFE7DC]">
                  {(() => {
                    const baseSlice = displaySort(filteredRows).slice(0, visibleCount);
                    const displayItems: Array<
                      | { kind: 'group'; label: string; count: number; totalPos: number; totalPago: number; fiscais: string[]; autorizadas: number }
                      | { kind: 'row'; r: ReconciliationRow; idx: number }
                    > = [];

                    if (groupByPoligonal) {
                      const grouped = new Map<string, ReconciliationRow[]>();
                      for (const r of baseSlice) {
                        const key =
                          r.poligonal && r.poligonal !== '—'
                            ? r.poligonal
                            : 'Sem poligonal';
                        const list = grouped.get(key);
                        if (list) list.push(r);
                        else grouped.set(key, [r]);
                      }
                      const sortedKeys = Array.from(grouped.keys()).sort((a, b) =>
                        a.localeCompare(b, 'pt-BR')
                      );
                      let runningIdx = 0;
                      for (const key of sortedKeys) {
                        const list = grouped.get(key)!;
                        const cat = poligonalCatalogMap.get(key);
                        displayItems.push({
                          kind: 'group',
                          label: key,
                          count: list.length,
                          totalPos: list.reduce((a, x) => a + x.valorEstimadoPosAnalise, 0),
                          totalPago: list.reduce((a, x) => a + x.valorPago, 0),
                          fiscais: cat?.fiscais || [],
                          autorizadas: cat?.uhsAutorizadas || 0,
                        });
                        for (const r of list) {
                          displayItems.push({ kind: 'row', r, idx: runningIdx++ });
                        }
                      }
                    } else {
                      baseSlice.forEach((r, idx) =>
                        displayItems.push({ kind: 'row', r, idx })
                      );
                    }

                    return displayItems.map((entry) => {
                      if (entry.kind === 'group') {
                        return (
                          <tr
                            key={`grp-${entry.label}`}
                            className="bg-[#EFE4D6] text-[#2D1B14]"
                          >
                            <td colSpan={13} className="px-3.5 py-2">
                              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="inline-flex items-center gap-1 font-extrabold">
                                    <MapPin className="h-3.5 w-3.5 text-[#D94826]" />
                                    {entry.label}
                                  </span>
                                  <span className="font-mono text-[11px] font-semibold text-[#5E4B42]">
                                    {entry.count} selo(s)
                                    {entry.autorizadas > 0
                                      ? ` / ${entry.autorizadas} aut.`
                                      : ''}
                                  </span>
                                  {entry.fiscais.length > 0 && (
                                    <span className="text-[11px] text-[#5E4B42]">
                                      · Supervisão: {entry.fiscais.join(', ')}
                                    </span>
                                  )}
                                </div>
                                <div className="font-mono text-[11px] font-bold tabular-nums">
                                  Pós: {formatCurrencyBRL(entry.totalPos)} · Pago:{' '}
                                  <span className="text-[#2B7A4B]">
                                    {formatCurrencyBRL(entry.totalPago)}
                                  </span>
                                </div>
                              </div>
                            </td>
                          </tr>
                        );
                      }

                      const { r, idx } = entry;
                      const badge = statusLabel(r);
                      const risk = riskBadge(r.riscoEstouro);
                      const isOpen = expandedId === r.id;
                      const rowBg = isOpen
                        ? 'bg-[#FBF0E4]'
                        : r.acimaDoTeto
                          ? 'bg-[#FDF2F2]/70'
                          : idx % 2 === 1
                            ? 'bg-[#FCF9F4]'
                            : 'bg-white';
                      const servResumo = [
                        ...r.itensAdicionadosResumo.map((x) => `+ ${x}`),
                        ...r.itensSuprimidosResumo.map((x) => `- ${x}`),
                      ];

                      return (
                        <tr
                          key={r.id}
                          onClick={() => {
                            const next = isOpen ? null : r.id;
                            setExpandedId(next);
                            if (next) {
                              window.setTimeout(() => {
                                memoryRef.current?.scrollIntoView({
                                  behavior: 'smooth',
                                  block: 'nearest',
                                });
                              }, 60);
                            }
                          }}
                          className={`cursor-pointer transition-colors hover:bg-[#FBF0E4] ${rowBg}`}
                        >
                          <td
                            className={`sticky left-0 z-10 border-r border-[#EFE7DC] px-3.5 py-2 whitespace-nowrap ${
                              isOpen ? 'border-l-4 border-l-[#D94826]' : ''
                            } ${rowBg}`}
                          >
                            <div className="font-mono font-bold text-[#2D1B14]">
                              {formatarSeloUhCodigo(r.selo, r.uh)}
                            </div>
                            <div className="font-mono text-[10px] text-[#857065]">
                              {r.cpf}
                            </div>
                          </td>
                          <td className="border-r border-[#EFE7DC] px-3 py-2 text-[#231611] max-w-[180px]">
                            <div className="truncate font-medium">{r.proprietario}</div>
                            <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-[#857065]">
                              {r.poligonal !== '—' && (
                                <span className="truncate">{r.poligonal}</span>
                              )}
                              {r.audit.temAlgumErroCalculo && (
                                <span className="inline-flex items-center gap-0.5 font-bold text-[#B91C1C]">
                                  <Calculator className="h-2.5 w-2.5" />
                                  Erro cálc.
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="border-r border-[#EFE7DC] px-3 py-2 text-right font-mono tabular-nums text-[#5E4B42] whitespace-nowrap">
                            {r.hasPdf ? formatCurrencyBRL(r.valorPdfOriginal) : '—'}
                          </td>
                          <td className="border-r border-[#EFE7DC] px-3 py-2 text-right font-mono tabular-nums text-[#5E4B42] whitespace-nowrap">
                            {r.hasExcel ? formatCurrencyBRL(r.valorExcelOrcado) : '—'}
                          </td>
                          <td className="border-r border-[#EFE7DC] px-3 py-2 text-right font-mono tabular-nums whitespace-nowrap text-[#C97A16]">
                            {(() => { const base = (r.hasPdf && r.hasExcel) ? Math.max(r.valorPdfOriginal||0,r.valorExcelOrcado||0) : (r.valorBase||0); const ajustes = Number((r as any).valorAuditadoReal ?? r.valorEstimadoPosAnalise ?? 0) - base; return ajustes !== 0 ? (ajustes > 0 ? `+${formatCurrencyBRL(ajustes)}` : formatCurrencyBRL(ajustes)) : '—'; })()}
                          </td>
                          <td className={`border-r border-[#EFE7DC] px-3 py-2 text-right font-mono font-bold tabular-nums whitespace-nowrap ${(Number((r as any).valorAuditadoReal ?? r.valorEstimadoPosAnalise) > (r.tetoPrograma || db.tetoPrograma || 16200)) ? 'text-[#B91C1C]' : 'text-[#2D1B14]'}`}>
                            {formatCurrencyBRL(Number((r as any).valorAuditadoReal ?? r.valorEstimadoPosAnalise ?? 0))}
                          </td>
                          <td className={`border-r border-[#EFE7DC] px-3 py-2 text-right font-mono font-bold tabular-nums whitespace-nowrap ${Number((r as any).estouroProjetado||0) > 0 ? 'text-[#B91C1C]' : 'text-[#2B7A4B]'}`}>
                            {Number((r as any).estouroProjetado||0) > 0 ? `+${formatCurrencyBRL(Number((r as any).estouroProjetado||0))} acima` : `Saldo ${formatCurrencyBRL(Math.max(0, (r.tetoPrograma||db.tetoPrograma||16200) - Number((r as any).valorAuditadoReal ?? r.valorEstimadoPosAnalise ?? 0)))}`}
                          </td>
                          <td
                            className={`border-r border-[#EFE7DC] px-3 py-2 text-right font-mono font-semibold tabular-nums whitespace-nowrap ${
                              !r.hasPdf || !r.hasExcel
                                ? 'text-[#C8B9AA]'
                                : r.diferencaPdfExcel === 0
                                  ? 'text-[#2B7A4B]'
                                  : 'text-[#C97A16]'
                            }`}
                          >
                            {r.hasPdf && r.hasExcel
                              ? formatCurrencyBRL(r.diferencaPdfExcel)
                              : '—'}
                          </td>
                          <td className="border-r border-[#EFE7DC] px-3 py-2 max-w-[175px]">
                            <span
                              className={`block truncate text-[11px] font-medium ${
                                r.sugestaoAdequacao === 'Conforme'
                                  ? 'text-[#2B7A4B]'
                                  : 'text-[#9C2F16]'
                              }`}
                              title={r.sugestaoAdequacao}
                            >
                              {r.sugestaoAdequacao}
                            </span>
                          </td>
                          <td
                            className={`border-r border-[#EFE7DC] px-3 py-2 text-right font-mono font-semibold tabular-nums whitespace-nowrap ${
                              r.saldoAdequacao > 0
                                ? 'text-[#2B7A4B]'
                                : r.saldoAdequacao < 0
                                  ? 'text-[#B91C1C]'
                                  : 'text-[#C8B9AA]'
                            }`}
                          >
                            {r.valorAdicoes > 0 || r.valorSupressoes > 0
                              ? `${r.saldoAdequacao >= 0 ? '+' : ''}${formatCurrencyBRL(
                                  r.saldoAdequacao
                                )}`
                              : '—'}
                          </td>
                          <td className="border-r border-[#EFE7DC] bg-[#FAF2E8] px-3 py-2 text-right font-mono font-bold tabular-nums text-[#2D1B14] whitespace-nowrap">
                            <div>{formatCurrencyBRL(r.valorEstimadoPosAnalise)}</div>
                            <div className={`text-[10px] font-semibold ${risk.cls}`}>
                              {risk.text}
                            </div>
                          </td>
                          <td
                            className="border-r border-[#EFE7DC] px-3 py-2 text-right whitespace-nowrap"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <InlinePaidInput
                              value={r.valorPago}
                              onCommit={(nextVal) => handleValorPagoChange(r, nextVal)}
                            />
                          </td>
                          <td className="border-r border-[#EFE7DC] px-3 py-2 max-w-[155px]">
                            {servResumo.length === 0 ? (
                              <span className="text-[#C8B9AA]">—</span>
                            ) : (
                              <span
                                className="block truncate text-[10px] text-[#5E4B42]"
                                title={servResumo.join(' | ')}
                              >
                                {servResumo.slice(0, 2).join(' · ')}
                                {servResumo.length > 2
                                  ? ` (+${servResumo.length - 2})`
                                  : ''}
                              </span>
                            )}
                          </td>
                          <td className="border-r border-[#EFE7DC] px-3 py-2 text-center font-bold whitespace-nowrap">
                            <span className={badge.cls}>{badge.text}</span>
                          </td>
                          <td
                            className="border-r border-[#EFE7DC] px-2 py-2 text-center whitespace-nowrap"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <button
                              type="button"
                              onClick={() => setAdequacaoRowId(r.id)}
                              title="Analisar observações e serviços do laudo" aria-label={`Analisar laudo ${r.selo}${r.uh}`}
                              className="inline-flex min-h-[28px] items-center gap-0.5 rounded-lg border border-[#D8CBB9] bg-white px-2 text-[11px] font-bold text-[#2D1B14] hover:border-[#D94826] hover:bg-[#FDF0EC] hover:text-[#9C2F16]"
                            >
                              <span>Analisar</span>
                            </button>
                          </td>
                          <td className="px-2 py-2 text-center text-[#857065]">
                            {isOpen ? (
                              <ChevronUp className="mx-auto h-4 w-4 text-[#D94826]" />
                            ) : (
                              <ChevronDown className="mx-auto h-4 w-4" />
                            )}
                          </td>
                        </tr>
                      );
                    });
                  })()}
                </tbody>
              </table>
            </ScrollableTable>
            {filteredRows.length > visibleCount && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#EFE7DC] bg-[#FCF9F4] px-4 py-2.5 text-xs text-[#5E4B42]">
                <span>
                  Mostrando <strong>{visibleCount}</strong> de{' '}
                  <strong>{filteredRows.length}</strong> selos (resumos e exportação usam todos).
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setVisibleCount((c) => c + 60)}
                    className="rounded-lg border border-[#D8CBB9] bg-white px-3 py-1.5 font-semibold text-[#2D1B14] hover:bg-[#F5ECE2]"
                  >
                    Carregar mais 60
                  </button>
                  <button
                    type="button"
                    onClick={() => setVisibleCount(filteredRows.length)}
                    className="rounded-lg px-2.5 py-1.5 font-semibold text-[#D94826] hover:underline"
                  >
                    Mostrar todos
                  </button>
                </div>
              </div>
            )}
          </div>

          {(() => {
            const r = expandedId
              ? filteredRows.find((row) => row.id === expandedId) ?? null
              : null;
            if (!r) return null;
            return (
              <div
                ref={memoryRef}
                className="rounded-2xl border border-[#D94826]/30 bg-[#FFFBF5] p-4 sm:p-5 shadow-sm"
              >
                <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="text-[11px] font-bold uppercase tracking-wide text-[#D94826]">
                      Memória de cálculo & dossiê do selo
                    </p>
                    <h3 className="text-sm font-extrabold text-[#2D1B14]">
                      {formatarSeloUhCodigo(r.selo, r.uh)} — {r.proprietario}
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => setExpandedId(null)}
                    className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-[#E0D3C3] bg-white px-2.5 text-xs font-semibold text-[#5E4B42] hover:bg-[#F5ECE2] hover:text-[#2D1B14]"
                  >
                    <X className="h-3.5 w-3.5" />
                    <span>Fechar</span>
                  </button>
                </div>
                <div className="grid gap-4 lg:grid-cols-3">
                              {/* Card 1: Dossiê CPF & Financeiro */}
                              <div className="rounded-lg border border-[#E8DFD3] bg-white p-3.5 space-y-1.5">
                                <p className="text-[11px] font-semibold uppercase tracking-wide text-[#857065]">
                                  Dossiê CPF & Situação Financeira ({r.matchMethod})
                                </p>
                                <p className="text-xs text-slate-700">
                                  CPF: <strong className="font-mono">{r.cpf}</strong>
                                </p>
                                <p className="text-xs text-slate-700">
                                  Local: {r.municipio} · {r.nucleo}
                                </p>
                                <p className="text-xs text-slate-700">
                                  PDF Original:{' '}
                                  <strong className="font-mono">
                                    {formatCurrencyBRL(r.valorPdfOriginal)}
                                  </strong>{' '}
                                  · Excel:{' '}
                                  <strong className="font-mono">
                                    {formatCurrencyBRL(r.valorExcelOrcado)}
                                  </strong>
                                </p>
                                <p className="text-xs text-slate-700">
                                  Valor Pago:{' '}
                                  <strong className="font-mono text-emerald-800">
                                    {formatCurrencyBRL(r.valorPago)}
                                  </strong>{' '}
                                  · Saldo a Pagar:{' '}
                                  <strong className="font-mono">
                                    {formatCurrencyBRL(r.saldoAPagar)}
                                  </strong>
                                </p>
                                <p className="text-xs text-slate-700">
                                  Acrésc. WC:{' '}
                                  <strong className="font-mono text-[#D94826]">
                                    +{formatCurrencyBRL(r.acrescimoWcEstimado)}
                                  </strong>{' '}
                                  · Fios:{' '}
                                  <strong className="font-mono text-[#D94826]">
                                    +{formatCurrencyBRL(r.ajusteFiosLiquido)}
                                  </strong>
                                </p>
                                <div className="pt-1 flex items-center gap-1.5 text-xs font-semibold">
                                  {r.acimaDoTeto ? (
                                    <>
                                      <AlertTriangle className="h-4 w-4 text-red-700" />
                                      <span className="text-red-700">
                                        Acima do teto em {formatCurrencyBRL(Math.abs(r.saldoTeto))}
                                      </span>
                                    </>
                                  ) : (
                                    <>
                                      <CheckCircle2 className="h-4 w-4 text-emerald-700" />
                                      <span className="text-emerald-800">
                                        Folga no teto: {formatCurrencyBRL(r.saldoTeto)}
                                      </span>
                                    </>
                                  )}
                                </div>
                              </div>

                              {/* Card 2: Auditoria de Cálculos e Divergências Item-a-Item */}
                              <div className="rounded-lg border border-[#E8DFD3] bg-white p-3.5 space-y-2">
                                <p className="text-[11px] font-semibold uppercase tracking-wide text-[#857065]">
                                  Auditoria de Cálculos (Qtd × Unit) & Itens
                                </p>
                                {r.audit.calculoPdf?.temErro ||
                                r.audit.calculoExcel?.temErro ? (
                                  <div className="rounded border border-red-200 bg-red-50 p-2 text-[11px] text-red-900 space-y-1">
                                    {r.audit.calculoPdf?.temErro && (
                                      <p className="flex items-start gap-1">
                                        <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                                        <span>
                                          <strong>PDF:</strong>{' '}
                                          {r.audit.calculoPdf.errosLinha.length} linha(s) com Qtd×Unit ≠ Total · soma real{' '}
                                          <span className="font-mono">
                                            {formatCurrencyBRL(r.audit.calculoPdf.somaRealItens)}
                                          </span>{' '}
                                          (dif. cabeçalho:{' '}
                                          <span className="font-mono">
                                            {formatCurrencyBRL(r.audit.calculoPdf.erroSomaHeader)}
                                          </span>)
                                        </span>
                                      </p>
                                    )}
                                    {r.audit.calculoExcel?.temErro && (
                                      <p className="flex items-start gap-1">
                                        <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                                        <span>
                                          <strong>Excel OS:</strong>{' '}
                                          {r.audit.calculoExcel.errosLinha.length} linha(s) com erro · soma real{' '}
                                          <span className="font-mono">
                                            {formatCurrencyBRL(r.audit.calculoExcel.somaRealItens)}
                                          </span>
                                        </span>
                                      </p>
                                    )}
                                  </div>
                                ) : (
                                  <p className="text-xs text-emerald-800 font-medium">
                                    Nenhum erro de multiplicação detectado nas linhas importadas.
                                  </p>
                                )}

                                {r.audit.divergenciasItens.length > 0 ? (
                                  <div className="max-h-28 overflow-auto space-y-1 text-[11px]">
                                    <p className="font-semibold text-[#5E4B42]">
                                      Maiores divergências PDF × Excel ({r.audit.divergenciasItens.length}):
                                    </p>
                                    {r.audit.divergenciasItens.slice(0, 6).map((d, i) => (
                                      <div
                                        key={i}
                                        className="flex items-center justify-between gap-2 border-b border-slate-100 pb-0.5"
                                      >
                                        <span className="truncate text-slate-700">
                                          <span className="font-mono text-[10px] text-[#857065]">
                                            {d.codigoSinapi}
                                          </span>{' '}
                                          {d.descricao}
                                        </span>
                                        <span className="font-mono font-semibold text-amber-800 whitespace-nowrap">
                                          {d.tipo === 'so_pdf'
                                            ? 'Só PDF'
                                            : d.tipo === 'so_excel'
                                              ? 'Só XLS'
                                              : formatCurrencyBRL(d.diferencaTotal)}
                                        </span>
                                      </div>
                                    ))}
                                  </div>
                                ) : (
                                  <p className="text-[11px] text-[#857065]">
                                    Importe a pasta de planilhas Excel OS individuais para comparar item a item com o PDF.
                                  </p>
                                )}
                              </div>

                              {/* Card 3: Serviços Principais & Inferência de Cerâmica */}
                              <div className="rounded-lg border border-[#E8DFD3] bg-white p-3.5 space-y-2">
                                <p className="text-[11px] font-semibold uppercase tracking-wide text-[#857065]">
                                  Serviços Principais & Local da Cerâmica
                                </p>
                                {r.audit.categorias.length > 0 ? (
                                  <div className="flex flex-wrap gap-1.5">
                                    {r.audit.categorias.map((c) => {
                                      const meta = OS_SERVICE_META[c.category];
                                      return (
                                        <span
                                          key={c.category}
                                          className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-semibold ${meta.colorClass}`}
                                          title={c.justificativaTop || `${c.count} item(ns)`}
                                        >
                                          <span>{meta.shortLabel}:</span>
                                          <span className="font-mono">
                                            {formatCurrencyBRL(c.totalValor)}
                                          </span>
                                          {c.confiancaMedia ? (
                                            <span className="opacity-75">
                                              ({c.confiancaMedia}%)
                                            </span>
                                          ) : null}
                                        </span>
                                      );
                                    })}
                                  </div>
                                ) : (
                                  <p className="text-xs text-[#857065]">
                                    Sem itens discriminados para classificar.
                                  </p>
                                )}
                                {r.audit.ceramicaWcJustificativa && (
                                  <p className="text-[11px] text-emerald-800 bg-emerald-50 border border-emerald-200 rounded px-2 py-1">
                                    <strong>Cerâm. WC ({r.audit.ceramicaWcConfiancaPct}%):</strong>{' '}
                                    {r.audit.ceramicaWcJustificativa}
                                  </p>
                                )}
                                {r.audit.omissaoCeramicaWc && (
                                  <p className="text-[11px] text-amber-900 bg-amber-50 border border-amber-200 rounded px-2 py-1">
                                    <strong>Omissão crítica:</strong> Cerâmica WC não encontrada — acréscimo estimado de{' '}
                                    <span className="font-mono font-bold">
                                      {formatCurrencyBRL(r.audit.custoCeramicaWcEstimado)}
                                    </span>.
                                  </p>
                                )}
                              </div>
                            </div>

                            {/* Auditoria da Parte Elétrica */}
                            {(r.audit.eletrica.totalItens > 0 || r.audit.eletrica.temProblema) && (
                              <div className="mt-3 rounded-lg border border-[#E8DFD3] bg-white p-3.5">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div className="flex items-center gap-2">
                                    <Zap className="h-4 w-4 text-amber-500" />
                                    <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-700">
                                      Auditoria da Parte Elétrica
                                    </p>
                                  </div>
                                  <p className="font-mono text-[11px] text-[#5E4B42] tabular-nums">
                                    1,5mm²: <strong>{r.audit.eletrica.metrosCabo15} m</strong> · 2,5mm²:{' '}
                                    <strong>{r.audit.eletrica.metrosCabo25} m</strong> · 4,0/6,0mm²:{' '}
                                    <strong>{r.audit.eletrica.metrosCabo40Plus} m</strong> · Total:{' '}
                                    <strong>{formatCurrencyBRL(r.audit.eletrica.valorTotal)}</strong>
                                  </p>
                                </div>
                                {r.audit.eletrica.alertas.length > 0 ? (
                                  <div className="mt-2.5 grid gap-2 sm:grid-cols-2">
                                    {r.audit.eletrica.alertas.map((al, i) => (
                                      <div
                                        key={i}
                                        className={`rounded-lg border px-2.5 py-2 text-[11px] ${
                                          al.severidade === 'critico'
                                            ? 'border-rose-200 bg-rose-50 text-rose-900'
                                            : 'border-amber-200 bg-amber-50 text-amber-900'
                                        }`}
                                      >
                                        <p className="font-semibold">{al.titulo}</p>
                                        <p className="mt-0.5 opacity-90">{al.detalhe}</p>
                                      </div>
                                    ))}
                                  </div>
                                ) : (
                                  <p className="mt-2 text-[11px] text-emerald-700">
                                    Nenhum erro ou inconsistência elétrica detectada nos itens desta OS.
                                  </p>
                                )}
                              </div>
                            )}

                            <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E8DFD3] bg-white px-3.5 py-2.5">
                              {r.morarBemUnit && (
                                <div className="flex flex-wrap items-center gap-2 text-xs">
                                  <span className="font-semibold text-[#2D1B14]">
                                    Refinar teto só deste selo:
                                  </span>
                                  <InlinePaidInput
                                    value={r.morarBemUnit.limiteOrcamento || db.tetoPrograma || 16200}
                                    onCommit={(nextVal) => handleOverrideUnitTeto(r, nextVal)}
                                  />
                                </div>
                              )}
                              <div className="flex flex-wrap gap-2">
                                {r.morarBemUnit && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => onOpenMorarBem(r.morarBemUnit!)}
                                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#E0D3C3] bg-white px-3 py-1.5 text-xs font-semibold text-[#2D1B14] hover:bg-[#F7F1E8]"
                                    >
                                      <FileUp className="h-3.5 w-3.5" />
                                      <span>Abrir Laudo / Croqui</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => onOpenFios(r.morarBemUnit!)}
                                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#F2C3B5] bg-[#FDF0EC] px-3 py-1.5 text-xs font-semibold text-[#9C2F16] hover:bg-[#FBE2DA]"
                                    >
                                      <Ruler className="h-3.5 w-3.5" />
                                      <span>Ajustar Fiações</span>
                                    </button>
                                  </>
                                )}
                                <button
                                  type="button"
                                  onClick={onOpenWc}
                                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#E0D3C3] bg-white px-3 py-1.5 text-xs font-semibold text-[#2D1B14] hover:bg-[#F7F1E8]"
                                >
                                  <Bath className="h-3.5 w-3.5" />
                                  <span>Pesquisa WC</span>
                                </button>
                              </div>
                            </div>
              </div>
            );
          })()}
        </div>
      )}

      <AdequacaoDrawer
        row={activeAdequacaoRow}
        sinapiBanco={db.sinapiBanco}
        sinapiPorSelo={db.sinapiPorSelo}
        onClose={() => setAdequacaoRowId(null)}
        onSaveComplementos={handleSaveComplementos}
        onToast={onToast}
      />
    </div>
  );
};
