import React, { useMemo, useRef, useState } from 'react';
import {
  Upload,
  Download,
  FileText,
  Plus,
  Search,
  Trash2,
  Edit3,
  X,
  CloudUpload,
  FolderUp,
} from 'lucide-react';
import type { SelosRecord, SelosStatusCategory } from '../types';
import { formatCurrencyBRL, uid } from '../lib/db';
import {
  classificarStatusSelos,
  exportarSelosExcel,
  gerarPdfSelosPorNucleo,
  baixarPdfSelosNucleo,
  importarPlanilhaSelos,
} from '../lib/selosEngine';
import { ConfirmModal } from './ConfirmModal';
import {
  FOLDER_INPUT_ATTRS,
  coletarArquivosDoDrop,
  isExcelOrCsvFile,
} from '../lib/fileCollector';

interface SelosViewProps {
  records: SelosRecord[];
  onChange: (next: SelosRecord[]) => void;
  onUploadBlobToDrive?: (
    name: string,
    blob: Blob,
    mimeType: string
  ) => Promise<void>;
  isDriveConnected: boolean;
  onToast: (msg: string, tone?: 'ok' | 'err' | 'info') => void;
}

const EMPTY_RECORD = (): SelosRecord => ({
  id: uid('selo'),
  municipio: 'RECIFE',
  nucleo: '',
  poligonal: '',
  quadra: '',
  uh: '',
  quadraUh: '-',
  valorOrcado: 0,
  valorMedido: 0,
  analiseRaw: '',
  statusCategory: 'vazio',
  colHOriginal: '',
  beneficiario: '',
  saldoExecutar: 0,
  retencaoTecnica: 0,
  valorLiquido: 0,
  boletimMedicao: '',
  notaFiscal: '',
  dataLiquidacao: '',
  situacaoPagamento: 'Em Aberto',
  dataExecucao: '',
  observacoes: '',
  updatedAt: new Date().toISOString(),
});

function statusCellStyle(cat: SelosStatusCategory): React.CSSProperties {
  if (cat === 'concluida') {
    return { backgroundColor: '#22C55E', color: '#FFFFFF' };
  }
  if (cat === 'em_andamento') {
    return { backgroundColor: '#FEF08A', color: '#000000' };
  }
  if (cat === 'a_iniciar') {
    return { backgroundColor: '#F40009', color: '#FFFFFF' };
  }
  return {};
}

export const SelosView: React.FC<SelosViewProps> = ({
  records,
  onChange,
  onUploadBlobToDrive,
  isDriveConnected,
  onToast,
}) => {
  const fileRef = useRef<HTMLInputElement>(null);
  const folderRef = useRef<HTMLInputElement>(null);
  const [tab, setTab] = useState<'resumo' | 'detalhado' | 'municipios'>('resumo');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('todos');
  const [munFilter, setMunFilter] = useState<string>('todos');
  const [selectedNucleoPdf, setSelectedNucleoPdf] = useState<string>('');
  const [importing, setImporting] = useState(false);
  const [progressMsg, setProgressMsg] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const [editing, setEditing] = useState<SelosRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<SelosRecord | null>(null);
  const [replacePrompt, setReplacePrompt] = useState<{
    records: SelosRecord[];
    filesCount: number;
    summaryLabel: string;
  } | null>(null);

  const municipios = useMemo(
    () =>
      Array.from(
        new Set(records.map((r) => r.municipio.trim().toUpperCase()).filter(Boolean))
      ).sort(),
    [records]
  );

  const nucleos = useMemo(
    () =>
      Array.from(
        new Set(records.map((r) => r.nucleo.trim()).filter(Boolean))
      ).sort((a, b) => a.localeCompare(b, 'pt-BR')),
    [records]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return records.filter((r) => {
      if (statusFilter !== 'todos' && r.statusCategory !== statusFilter) return false;
      if (munFilter !== 'todos' && r.municipio.toUpperCase() !== munFilter) {
        return false;
      }
      if (!q) return true;
      return [
        r.municipio,
        r.nucleo,
        r.poligonal,
        r.quadraUh,
        r.beneficiario,
        r.analiseRaw,
        r.boletimMedicao,
        r.notaFiscal,
      ]
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [records, search, statusFilter, munFilter]);

  const totals = useMemo(() => {
    const orcado = filtered.reduce((a, r) => a + r.valorOrcado, 0);
    const medido = filtered.reduce((a, r) => a + r.valorMedido, 0);
    const saldo = orcado - medido;
    const pct = orcado > 0 ? (medido / orcado) * 100 : 0;
    const retencao = filtered.reduce((a, r) => a + r.retencaoTecnica, 0);
    const liquido = filtered.reduce((a, r) => a + r.valorLiquido, 0);
    return { orcado, medido, saldo, pct, retencao, liquido };
  }, [filtered]);

  const processExcelBatch = async (rawFiles: File[]) => {
    const excelFiles = rawFiles.filter(isExcelOrCsvFile);
    if (excelFiles.length === 0) {
      onToast(
        'Nenhum arquivo Excel (.xlsx, .xls) ou CSV encontrado na seleção/pasta.',
        'info'
      );
      return;
    }

    setImporting(true);
    const collected: SelosRecord[] = [];
    let okFiles = 0;
    let failedFiles = 0;
    let lastSheetInfo = '';

    try {
      for (let i = 0; i < excelFiles.length; i++) {
        const f = excelFiles[i];
        setProgressMsg(`Lendo ${i + 1}/${excelFiles.length}: ${f.name}`);
        try {
          const res = await importarPlanilhaSelos(f);
          if (res.records.length > 0) {
            collected.push(...res.records);
            okFiles += 1;
            lastSheetInfo = `aba "${res.sheetName}" (linha ${res.headerRowIndex + 1})`;
          }
        } catch {
          failedFiles += 1;
        }
      }

      if (collected.length === 0) {
        onToast('Nenhum registro válido encontrado nos arquivos selecionados.', 'err');
      } else if (records.length > 0) {
        const summaryLabel =
          okFiles === 1
            ? `1 planilha (${lastSheetInfo})`
            : `${okFiles} planilhas consolidadas`;
        setReplacePrompt({
          records: collected,
          filesCount: okFiles,
          summaryLabel,
        });
      } else {
        onChange(collected);
        onToast(
          `${collected.length} registro(s) importado(s) de ${okFiles} arquivo(s)${failedFiles > 0 ? ` (${failedFiles} com erro)` : ''}.`,
          'ok'
        );
      }
    } finally {
      setImporting(false);
      setProgressMsg('');
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;
    await processExcelBatch(files);
  };

  const handleDropFiles = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const files = await coletarArquivosDoDrop(e.dataTransfer);
    await processExcelBatch(files);
  };

  const handleExportExcel = async (alsoDrive = false) => {
    if (records.length === 0) {
      onToast('Importe ou cadastre registros antes de exportar.', 'info');
      return;
    }
    const blob = exportarSelosExcel(records);
    onToast('Planilha consolidada Projeto_Valores_Selos gerada com sucesso.', 'ok');
    if (alsoDrive && onUploadBlobToDrive) {
      const dt = new Date().toLocaleDateString('pt-BR').replace(/\//g, '-');
      await onUploadBlobToDrive(
        `Projeto_Valores_Selos_Consolidado_${dt}.xlsx`,
        blob,
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
    }
  };

  const handleExportPdfNucleo = async (alsoDrive = false) => {
    const targetNucleo = selectedNucleoPdf || nucleos[0];
    if (!targetNucleo) {
      onToast('Selecione um núcleo para gerar o PDF.', 'info');
      return;
    }
    const subset = records.filter((r) => r.nucleo.trim() === targetNucleo);
    if (alsoDrive && onUploadBlobToDrive) {
      const doc = gerarPdfSelosPorNucleo(targetNucleo, subset);
      const blob = doc.output('blob');
      const safeName = targetNucleo.replace(/[^\w-]/g, '_');
      await onUploadBlobToDrive(`${safeName}.pdf`, blob, 'application/pdf');
      return;
    }
    baixarPdfSelosNucleo(targetNucleo, subset);
    onToast(`Relatório PDF do núcleo "${targetNucleo}" baixado.`, 'ok');
  };

  const handleSaveEdit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    const statusInfo = classificarStatusSelos(editing.analiseRaw);
    const quadraUh =
      editing.quadra && editing.uh
        ? `${editing.quadra}${editing.uh}`
        : editing.quadraUh || editing.quadra || editing.uh || '-';
    const saldo = Number((editing.valorOrcado - editing.valorMedido).toFixed(2));
    const retencao = Number((editing.valorMedido * 0.05).toFixed(2));
    const normalized: SelosRecord = {
      ...editing,
      quadraUh,
      analiseRaw: statusInfo.label,
      statusCategory: statusInfo.category,
      saldoExecutar: saldo,
      retencaoTecnica: editing.retencaoTecnica || retencao,
      valorLiquido:
        editing.valorLiquido || Number((editing.valorMedido - retencao).toFixed(2)),
      updatedAt: new Date().toISOString(),
    };

    const exists = records.some((r) => r.id === normalized.id);
    onChange(
      exists
        ? records.map((r) => (r.id === normalized.id ? normalized : r))
        : [normalized, ...records]
    );
    setEditing(null);
    onToast(exists ? 'Registro atualizado.' : 'Registro adicionado.', 'ok');
  };

  const municipioBreakdown = useMemo(() => {
    return municipios.map((mun) => {
      const rows = records.filter((r) => r.municipio.toUpperCase() === mun);
      const orcado = rows.reduce((a, r) => a + r.valorOrcado, 0);
      const medido = rows.reduce((a, r) => a + r.valorMedido, 0);
      const concluidas = rows.filter((r) => r.statusCategory === 'concluida').length;
      const andamento = rows.filter((r) => r.statusCategory === 'em_andamento').length;
      const aIniciar = rows.filter((r) => r.statusCategory === 'a_iniciar').length;
      return {
        municipio: mun,
        total: rows.length,
        orcado,
        medido,
        saldo: orcado - medido,
        pct: orcado > 0 ? (medido / orcado) * 100 : 0,
        concluidas,
        andamento,
        aIniciar,
      };
    });
  }, [municipios, records]);

  return (
    <div
      className={`space-y-6 rounded-2xl transition-colors ${
        isDragging ? 'bg-blue-50/70 ring-2 ring-dashed ring-blue-500 p-2' : ''
      }`}
      onDragOver={(e) => {
        e.preventDefault();
        if (!isDragging) setIsDragging(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setIsDragging(false);
      }}
      onDrop={handleDropFiles}
    >
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-xs font-medium text-slate-500">
            Resumo_Valores · Abas por Município · Valores_Detalhados (19 colunas)
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-950">
            Projeto Valores Selos
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileRef}
            type="file"
            accept=".xlsx,.xls,.csv"
            multiple
            onChange={handleImportFile}
            className="hidden"
          />
          <input
            ref={folderRef}
            type="file"
            accept=".xlsx,.xls,.csv"
            multiple
            onChange={handleImportFile}
            className="hidden"
            {...(FOLDER_INPUT_ATTRS as React.InputHTMLAttributes<HTMLInputElement>)}
          />
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            disabled={importing}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-blue-900 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-blue-800 whitespace-nowrap"
          >
            <Upload className="h-4 w-4" />
            <span>{importing ? progressMsg || 'Lendo...' : 'Importar Excel / CSV'}</span>
          </button>
          <button
            type="button"
            onClick={() => folderRef.current?.click()}
            disabled={importing}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3.5 py-2 text-sm font-semibold text-blue-900 transition-colors hover:bg-blue-100 whitespace-nowrap"
            title="Selecionar uma pasta inteira com planilhas Excel/CSV"
          >
            <FolderUp className="h-4 w-4" />
            <span>Importar Pasta</span>
          </button>
          <button
            type="button"
            onClick={() => setEditing(EMPTY_RECORD())}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            <span>Novo Registro</span>
          </button>
          <button
            type="button"
            onClick={() => handleExportExcel(false)}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-emerald-300 bg-emerald-50 px-4 py-2 text-sm font-semibold text-emerald-900 transition-colors hover:bg-emerald-100 whitespace-nowrap"
          >
            <Download className="h-4 w-4" />
            <span>Exportar XLSX</span>
          </button>
          {isDriveConnected && (
            <button
              type="button"
              onClick={() => handleExportExcel(true)}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap"
              title="Enviar planilha consolidada para o Google Drive"
            >
              <CloudUpload className="h-4 w-4 text-blue-900" />
              <span>Enviar Drive</span>
            </button>
          )}
        </div>
      </div>

      {/* Linha 4 Consolidado no Topo (espelhando o layout clássico Python) */}
      <div className="grid gap-3 rounded-xl border border-slate-200 bg-slate-900 p-4 text-white sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <p className="text-xs text-slate-300">
            Total Consolidado ({filtered.length} registros)
          </p>
          <p className="mt-1 font-mono text-lg font-semibold tabular-nums">
            {formatCurrencyBRL(totals.orcado)}
          </p>
          <p className="text-[11px] text-slate-400">Coluna E · Valor Orçado</p>
        </div>
        <div>
          <p className="text-xs text-amber-200">Valor Medido</p>
          <p className="mt-1 font-mono text-lg font-semibold text-amber-300 tabular-nums">
            {formatCurrencyBRL(totals.medido)}
          </p>
          <p className="text-[11px] text-slate-400">Coluna F · Total Medido</p>
        </div>
        <div>
          <p className="text-xs text-slate-300">Saldo (E − F)</p>
          <p
            className={`mt-1 font-mono text-lg font-semibold tabular-nums ${
              totals.saldo < 0 ? 'text-red-300' : 'text-emerald-300'
            }`}
          >
            {formatCurrencyBRL(totals.saldo)}
          </p>
          <p className="text-[11px] text-slate-400">
            {totals.saldo < 0
              ? 'Negativo (vermelho)'
              : 'Positivo (verde)'}
          </p>
        </div>
        <div>
          <p className="text-xs text-blue-200">% Medição Financeira</p>
          <p className="mt-1 font-mono text-lg font-semibold text-blue-200 tabular-nums">
            {totals.pct.toFixed(1)}%
          </p>
          <p className="text-[11px] text-slate-400">Coluna H · F / E</p>
        </div>
      </div>

      {/* Toolbar: Abas + Busca + Filtros + PDF por Núcleo */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="inline-flex items-center gap-1 rounded-lg bg-slate-100 p-1">
          {[
            { id: 'resumo', label: 'Resumo_Valores' },
            { id: 'detalhado', label: 'Valores_Detalhados' },
            { id: 'municipios', label: 'Por Município' },
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id as 'resumo' | 'detalhado' | 'municipios')}
              className={`min-h-[36px] rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                tab === item.id
                  ? 'bg-white text-blue-950 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[200px] sm:flex-none">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar núcleo, quadra/UH, beneficiário..."
              className="min-h-[38px] w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-sm text-slate-900 outline-none focus:border-blue-600 sm:w-64"
            />
          </div>

          <select
            value={munFilter}
            onChange={(e) => setMunFilter(e.target.value)}
            className="min-h-[38px] rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-700 outline-none focus:border-blue-600"
          >
            <option value="todos">Todos municípios</option>
            {municipios.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="min-h-[38px] rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-700 outline-none focus:border-blue-600"
          >
            <option value="todos">Todos status</option>
            <option value="concluida">Concluída</option>
            <option value="em_andamento">Em Andamento</option>
            <option value="a_iniciar">A Iniciar</option>
            <option value="vazio">Em branco</option>
          </select>
        </div>
      </div>

      {/* Relatório PDF Oficial por Núcleo */}
      {nucleos.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3">
          <div className="flex items-center gap-2 text-sm text-slate-700">
            <FileText className="h-4 w-4 text-blue-900" />
            <span>
              Relatório PDF por núcleo (filtra apenas <strong>Em andamento</strong> e{' '}
              <strong>Concluídas</strong>):
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={selectedNucleoPdf || nucleos[0] || ''}
              onChange={(e) => setSelectedNucleoPdf(e.target.value)}
              className="min-h-[36px] rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-800"
            >
              {nucleos.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => handleExportPdfNucleo(false)}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Baixar PDF</span>
            </button>
            {isDriveConnected && (
              <button
                type="button"
                onClick={() => handleExportPdfNucleo(true)}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
              >
                <CloudUpload className="h-3.5 w-3.5 text-blue-900" />
                <span>PDF p/ Drive</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Content Tables */}
      {tab === 'municipios' ? (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full min-w-[720px] border-collapse text-sm">
            <thead>
              <tr className="bg-blue-950 text-left text-xs font-semibold text-white">
                <th className="px-4 py-3">Município</th>
                <th className="px-4 py-3 text-center">Registros</th>
                <th className="px-4 py-3 text-right">Valor Orçado</th>
                <th className="px-4 py-3 text-right">Valor Medido</th>
                <th className="px-4 py-3 text-right">Saldo (E − F)</th>
                <th className="px-4 py-3 text-center">% Medição</th>
                <th className="px-4 py-3 text-center">Concl. / And. / A Inic.</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {municipioBreakdown.length === 0 ? (
                <tr>
                  <td
                    colSpan={7}
                    className="px-4 py-12 text-center text-sm text-slate-500"
                  >
                    Nenhum município carregado. Importe uma planilha Excel/CSV.
                  </td>
                </tr>
              ) : (
                municipioBreakdown.map((m) => (
                  <tr
                    key={m.municipio}
                    className="cursor-pointer transition-colors hover:bg-slate-50"
                    onClick={() => {
                      setMunFilter(m.municipio);
                      setTab('resumo');
                    }}
                  >
                    <td className="px-4 py-3 font-semibold text-slate-900">
                      {m.municipio}
                    </td>
                    <td className="px-4 py-3 text-center font-mono tabular-nums">
                      {m.total}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums">
                      {formatCurrencyBRL(m.orcado)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums">
                      {formatCurrencyBRL(m.medido)}
                    </td>
                    <td
                      className={`px-4 py-3 text-right font-mono font-semibold tabular-nums ${
                        m.saldo < 0
                          ? 'bg-red-50 text-red-800'
                          : 'bg-emerald-50 text-emerald-800'
                      }`}
                    >
                      {formatCurrencyBRL(m.saldo)}
                    </td>
                    <td className="px-4 py-3 text-center font-mono font-semibold text-blue-900 tabular-nums">
                      {m.pct.toFixed(1)}%
                    </td>
                    <td className="px-4 py-3 text-center font-mono text-xs text-slate-700 tabular-nums">
                      {m.concluidas} · {m.andamento} · {m.aIniciar}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      ) : tab === 'resumo' ? (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full min-w-[920px] border-collapse text-sm">
            <thead>
              <tr className="text-xs font-semibold text-white">
                <th className="bg-slate-800 px-3 py-3 text-left">[A] Município</th>
                <th className="bg-blue-900 px-3 py-3 text-left">[B] Núcleo</th>
                <th className="bg-blue-900 px-3 py-3 text-left">[C] Poligonal</th>
                <th className="bg-blue-900 px-3 py-3 text-center">[D] Quadra / UH</th>
                <th className="bg-slate-700 px-3 py-3 text-right">[E] Valor Orçado</th>
                <th className="bg-blue-600 px-3 py-3 text-right">[F] Valor Medido</th>
                <th className="bg-emerald-600 px-3 py-3 text-right">[G] SALDO (E - F)</th>
                <th className="bg-amber-600 px-3 py-3 text-center">[H] % Medição</th>
                <th className="bg-blue-900 px-3 py-3 text-center">[I] Análise</th>
                <th className="bg-slate-800 px-3 py-3 text-center">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {filtered.length === 0 ? (
                <tr>
                  <td
                    colSpan={10}
                    className="px-4 py-12 text-center text-sm text-slate-500"
                  >
                    Nenhum registro encontrado. Importe uma planilha Excel/CSV do
                    Projeto Valores Selos ou clique em &ldquo;Novo Registro&rdquo;.
                  </td>
                </tr>
              ) : (
                filtered.map((rec) => {
                  const saldo = rec.valorOrcado - rec.valorMedido;
                  const pct =
                    rec.valorOrcado > 0
                      ? (rec.valorMedido / rec.valorOrcado) * 100
                      : 0;
                  return (
                    <tr key={rec.id} className="hover:bg-slate-50">
                      <td className="px-3 py-2.5 text-slate-900">{rec.municipio}</td>
                      <td className="px-3 py-2.5 font-medium text-slate-900">
                        {rec.nucleo}
                      </td>
                      <td className="px-3 py-2.5 text-slate-600">{rec.poligonal}</td>
                      <td className="px-3 py-2.5 text-center font-mono font-semibold text-blue-900 tabular-nums">
                        {rec.quadraUh}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                        {formatCurrencyBRL(rec.valorOrcado)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                        {formatCurrencyBRL(rec.valorMedido)}
                      </td>
                      <td
                        className={`px-3 py-2.5 text-right font-mono font-semibold tabular-nums ${
                          saldo < 0
                            ? 'bg-red-100 text-red-900'
                            : 'bg-emerald-50 text-emerald-800'
                        }`}
                      >
                        {formatCurrencyBRL(saldo)}
                      </td>
                      <td className="bg-blue-50/70 px-3 py-2.5 text-center font-mono font-semibold text-blue-900 tabular-nums">
                        {pct.toFixed(1)}%
                      </td>
                      <td
                        className="px-3 py-2.5 text-center text-xs font-semibold"
                        style={statusCellStyle(rec.statusCategory)}
                      >
                        {rec.analiseRaw}
                      </td>
                      <td className="px-3 py-2.5 text-center">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setEditing({ ...rec })}
                            className="rounded p-1.5 text-slate-500 hover:bg-slate-100 hover:text-blue-900"
                            aria-label="Editar registro"
                          >
                            <Edit3 className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(rec)}
                            className="rounded p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-700"
                            aria-label="Excluir registro"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full min-w-[1680px] border-collapse text-xs">
            <thead>
              <tr className="text-white">
                <th className="bg-slate-800 px-2.5 py-3 text-left">[A] Município</th>
                <th className="bg-blue-900 px-2.5 py-3 text-left">[B] Núcleo</th>
                <th className="bg-blue-900 px-2.5 py-3 text-left">[C] Poligonal</th>
                <th className="bg-blue-900 px-2.5 py-3 text-center">[D] Quadra/UH</th>
                <th className="bg-slate-700 px-2.5 py-3 text-right">[E] Orçado</th>
                <th className="bg-blue-600 px-2.5 py-3 text-right">[F] Medido</th>
                <th className="bg-emerald-600 px-2.5 py-3 text-right">[G] SALDO</th>
                <th className="bg-blue-900 px-2.5 py-3 text-center">[H] Col H</th>
                <th className="bg-blue-900 px-2.5 py-3 text-left">[I] Beneficiário</th>
                <th className="bg-slate-700 px-2.5 py-3 text-right">[J] Saldo Exec.</th>
                <th className="bg-amber-600 px-2.5 py-3 text-center">[K] % Med.</th>
                <th className="bg-slate-700 px-2.5 py-3 text-right">[L] Retenção</th>
                <th className="bg-blue-600 px-2.5 py-3 text-right">[M] Vlr Líquido</th>
                <th className="bg-blue-900 px-2.5 py-3 text-center">[N] BM</th>
                <th className="bg-blue-900 px-2.5 py-3 text-center">[O] NF</th>
                <th className="bg-blue-900 px-2.5 py-3 text-center">[P] Liquidação</th>
                <th className="bg-emerald-600 px-2.5 py-3 text-center">[Q] Pagamento</th>
                <th className="bg-blue-900 px-2.5 py-3 text-center">[R] Execução</th>
                <th className="bg-slate-600 px-2.5 py-3 text-left">[S] Obs.</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {filtered.length === 0 ? (
                <tr>
                  <td
                    colSpan={19}
                    className="px-4 py-12 text-center text-sm text-slate-500"
                  >
                    Nenhum registro detalhado disponível.
                  </td>
                </tr>
              ) : (
                filtered.map((rec) => {
                  const saldo = rec.valorOrcado - rec.valorMedido;
                  const pct =
                    rec.valorOrcado > 0
                      ? (rec.valorMedido / rec.valorOrcado) * 100
                      : 0;
                  return (
                    <tr key={rec.id} className="hover:bg-slate-50">
                      <td className="px-2.5 py-2">{rec.municipio}</td>
                      <td className="px-2.5 py-2 font-medium">{rec.nucleo}</td>
                      <td className="px-2.5 py-2">{rec.poligonal}</td>
                      <td className="px-2.5 py-2 text-center font-mono font-semibold text-blue-900">
                        {rec.quadraUh}
                      </td>
                      <td className="px-2.5 py-2 text-right font-mono tabular-nums">
                        {formatCurrencyBRL(rec.valorOrcado)}
                      </td>
                      <td className="px-2.5 py-2 text-right font-mono tabular-nums">
                        {formatCurrencyBRL(rec.valorMedido)}
                      </td>
                      <td
                        className={`px-2.5 py-2 text-right font-mono font-semibold tabular-nums ${
                          saldo < 0
                            ? 'bg-red-100 text-red-900'
                            : 'bg-emerald-50 text-emerald-800'
                        }`}
                      >
                        {formatCurrencyBRL(saldo)}
                      </td>
                      <td className="px-2.5 py-2 text-center">{rec.colHOriginal}</td>
                      <td className="px-2.5 py-2">{rec.beneficiario || '—'}</td>
                      <td className="px-2.5 py-2 text-right font-mono tabular-nums">
                        {formatCurrencyBRL(rec.saldoExecutar)}
                      </td>
                      <td className="px-2.5 py-2 text-center font-mono tabular-nums">
                        {pct.toFixed(1)}%
                      </td>
                      <td className="px-2.5 py-2 text-right font-mono tabular-nums">
                        {formatCurrencyBRL(rec.retencaoTecnica)}
                      </td>
                      <td className="px-2.5 py-2 text-right font-mono tabular-nums">
                        {formatCurrencyBRL(rec.valorLiquido)}
                      </td>
                      <td className="px-2.5 py-2 text-center font-mono">
                        {rec.boletimMedicao || '—'}
                      </td>
                      <td className="px-2.5 py-2 text-center font-mono">
                        {rec.notaFiscal || '—'}
                      </td>
                      <td className="px-2.5 py-2 text-center font-mono">
                        {rec.dataLiquidacao || '—'}
                      </td>
                      <td className="px-2.5 py-2 text-center">
                        {rec.situacaoPagamento || '—'}
                      </td>
                      <td className="px-2.5 py-2 text-center font-mono">
                        {rec.dataExecucao || '—'}
                      </td>
                      <td className="px-2.5 py-2 text-slate-600">
                        {rec.observacoes || '—'}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* Modal Adicionar / Editar Registro */}
      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[2px]">
          <form
            onSubmit={handleSaveEdit}
            className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-slate-200 bg-white p-6 shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-lg font-semibold text-slate-900">
                {records.some((r) => r.id === editing.id)
                  ? 'Editar Registro Selos'
                  : 'Novo Registro Selos'}
              </h3>
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <label className="text-xs font-medium text-slate-700">
                Município
                <input
                  required
                  value={editing.municipio}
                  onChange={(e) =>
                    setEditing({ ...editing, municipio: e.target.value.toUpperCase() })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </label>
              <label className="text-xs font-medium text-slate-700">
                Núcleo
                <input
                  required
                  value={editing.nucleo}
                  onChange={(e) => setEditing({ ...editing, nucleo: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </label>
              <label className="text-xs font-medium text-slate-700">
                Poligonal
                <input
                  value={editing.poligonal}
                  onChange={(e) =>
                    setEditing({ ...editing, poligonal: e.target.value })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </label>
              <div className="grid grid-cols-2 gap-2">
                <label className="text-xs font-medium text-slate-700">
                  Quadra (E)
                  <input
                    value={editing.quadra}
                    onChange={(e) =>
                      setEditing({ ...editing, quadra: e.target.value })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </label>
                <label className="text-xs font-medium text-slate-700">
                  UH (G)
                  <input
                    value={editing.uh}
                    onChange={(e) => setEditing({ ...editing, uh: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </label>
              </div>
              <label className="text-xs font-medium text-slate-700">
                Valor Orçado (R$)
                <input
                  type="number"
                  step="0.01"
                  value={editing.valorOrcado}
                  onChange={(e) =>
                    setEditing({
                      ...editing,
                      valorOrcado: Number.parseFloat(e.target.value) || 0,
                    })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                />
              </label>
              <label className="text-xs font-medium text-slate-700">
                Valor Medido (R$)
                <input
                  type="number"
                  step="0.01"
                  value={editing.valorMedido}
                  onChange={(e) =>
                    setEditing({
                      ...editing,
                      valorMedido: Number.parseFloat(e.target.value) || 0,
                    })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                />
              </label>
              <label className="text-xs font-medium text-slate-700">
                Análise / Status (Col K)
                <select
                  value={editing.analiseRaw}
                  onChange={(e) =>
                    setEditing({ ...editing, analiseRaw: e.target.value })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="">Em branco (traço / indefinido)</option>
                  <option value="Concluída">Concluída</option>
                  <option value="Em Andamento">Em Andamento</option>
                  <option value="A Iniciar">A Iniciar</option>
                </select>
              </label>
              <label className="text-xs font-medium text-slate-700">
                Beneficiário
                <input
                  value={editing.beneficiario}
                  onChange={(e) =>
                    setEditing({ ...editing, beneficiario: e.target.value })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </label>
              <label className="text-xs font-medium text-slate-700">
                Nº Boletim de Medição
                <input
                  value={editing.boletimMedicao}
                  onChange={(e) =>
                    setEditing({ ...editing, boletimMedicao: e.target.value })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </label>
              <label className="text-xs font-medium text-slate-700">
                Nota Fiscal / Fatura
                <input
                  value={editing.notaFiscal}
                  onChange={(e) =>
                    setEditing({ ...editing, notaFiscal: e.target.value })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </label>
              <label className="text-xs font-medium text-slate-700">
                Data de Execução
                <input
                  placeholder="DD/MM/AAAA"
                  value={editing.dataExecucao}
                  onChange={(e) =>
                    setEditing({ ...editing, dataExecucao: e.target.value })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </label>
              <label className="text-xs font-medium text-slate-700">
                Situação do Pagamento
                <input
                  value={editing.situacaoPagamento}
                  onChange={(e) =>
                    setEditing({ ...editing, situacaoPagamento: e.target.value })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </label>
            </div>

            <div className="mt-6 flex justify-end gap-3 border-t border-slate-200 pt-4">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="min-h-[40px] rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="min-h-[40px] rounded-lg bg-blue-900 px-5 py-2 text-sm font-semibold text-white hover:bg-blue-800"
              >
                Salvar
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Excluir registro de Selos?"
        description={`Remover "${deleteTarget?.nucleo} · ${deleteTarget?.quadraUh}" do banco local?`}
        confirmLabel="Excluir"
        variant="danger"
        onConfirm={() => {
          if (deleteTarget) {
            onChange(records.filter((r) => r.id !== deleteTarget.id));
            onToast('Registro removido.', 'info');
          }
          setDeleteTarget(null);
        }}
        onCancel={() => setDeleteTarget(null)}
      />

      {replacePrompt && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <h3 className="text-base font-semibold text-slate-900">
              Como deseja importar {replacePrompt.filesCount > 1 ? 'as planilhas' : 'a planilha'}?
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              Encontrados <strong>{replacePrompt.records.length}</strong> registro(s) em{' '}
              {replacePrompt.summaryLabel}. Escolha se deseja{' '}
              <strong>Adicionar</strong> aos {records.length} registros existentes ou{' '}
              <strong>Substituir</strong> a base atual.
            </p>
            <div className="mt-5 flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => setReplacePrompt(null)}
                className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => {
                  onChange([...replacePrompt.records, ...records]);
                  onToast(
                    `${replacePrompt.records.length} registro(s) adicionados à base local.`,
                    'ok'
                  );
                  setReplacePrompt(null);
                }}
                className="min-h-[40px] rounded-lg border border-emerald-300 bg-emerald-50 px-4 py-2 text-sm font-semibold text-emerald-900 hover:bg-emerald-100"
              >
                Adicionar à base
              </button>
              <button
                type="button"
                onClick={() => {
                  onChange(replacePrompt.records);
                  onToast(
                    `${replacePrompt.records.length} registro(s) substituíram a base local.`,
                    'ok'
                  );
                  setReplacePrompt(null);
                }}
                className="min-h-[40px] rounded-lg bg-blue-900 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800"
              >
                Substituir base
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
