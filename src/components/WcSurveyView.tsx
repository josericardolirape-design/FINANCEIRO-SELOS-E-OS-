import React, { useMemo, useState } from 'react';
import {
  Plus,
  Search,
  RefreshCw,
  Trash2,
  Edit3,
  X,
  Download,
  FileSpreadsheet,
  FolderUp,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import type {
  MorarBemUnit,
  WcDiagnosticStatus,
  WcSurveyRecord,
} from '../types';
import {
  WC_CHECKLIST_ITEMS,
  classificarStatusWcBinario,
  criarChecklistWcVazio,
  type WcStatusBinario,
} from '../lib/sinapiDictionary';
import { uid } from '../lib/db';
import {
  formatarCpf,
  formatarSeloUhCodigo,
  parseNomeArquivoLaudo,
} from '../lib/morarBemEngine';
import { ScrollableTable } from './ScrollableTable';
import {
  FOLDER_INPUT_ATTRS,
  isExcelOrCsvFile,
} from '../lib/fileCollector';
import {
  analisarPlanilhaWcExcel,
  cruzarCeramicaWc,
  type WcCrossCheckResult,
} from '../lib/wcCeramicEngine';
import { ConfirmModal } from './ConfirmModal';

interface WcSurveyViewProps {
  surveys: WcSurveyRecord[];
  morarBemUnits: MorarBemUnit[];
  onChange: (next: WcSurveyRecord[]) => void;
  onUpdateUnits?: (next: MorarBemUnit[]) => void;
  onToast: (msg: string, tone?: 'ok' | 'err' | 'info') => void;
}

const BINARIO_LABELS: Record<WcStatusBinario, string> = {
  conforme: 'Conforme',
  ausente: 'Ausente',
};

const BINARIO_BADGE_CLASS: Record<WcStatusBinario, string> = {
  conforme: 'border-emerald-200 bg-emerald-100 text-emerald-900',
  ausente: 'border-red-200 bg-red-100 text-red-900',
};

type WcCeramicFilter =
  | 'todos'
  | 'com_ceramica'
  | 'sem_ceramica'
  | 'so_outros'
  | 'divergencia';

export const WcSurveyView: React.FC<WcSurveyViewProps> = ({
  surveys,
  morarBemUnits,
  onChange,
  onUpdateUnits,
  onToast,
}) => {
  const excelRef = React.useRef<HTMLInputElement | null>(null);
  const excelFolderRef = React.useRef<HTMLInputElement | null>(null);
  const [importingExcel, setImportingExcel] = useState(false);
  const [importMsg, setImportMsg] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<WcCeramicFilter>('todos');
  const [editing, setEditing] = useState<WcSurveyRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<WcSurveyRecord | null>(null);

  const normNome = (s: string) =>
    String(s || '')
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .toUpperCase()
      .replace(/[_-]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

  const findLinkedUnit = (s: WcSurveyRecord): MorarBemUnit | undefined => {
    if (s.morarBemId) {
      const byId = morarBemUnits.find((u) => u.id === s.morarBemId);
      if (byId) return byId;
    }
    const sCpf = String(s.cpf || '').replace(/\D/g, '');
    if (sCpf.length === 11) {
      const byCpf = morarBemUnits.find((u) => u.cabecalho.cpfLimpo === sCpf);
      if (byCpf) return byCpf;
    }
    const targetNome = normNome(s.beneficiario);
    if (targetNome.length >= 4) {
      return morarBemUnits.find(
        (u) => normNome(u.cabecalho.proprietario) === targetNome
      );
    }
    return undefined;
  };

  const resolveDisplayFields = (s: WcSurveyRecord) => {
    const unit = findLinkedUnit(s);
    const parsedPdf = unit?.nomeArquivoPdf
      ? parseNomeArquivoLaudo(unit.nomeArquivoPdf)
      : null;

    const seloUh =
      parsedPdf?.matchedPattern && parsedPdf.seloUh
        ? parsedPdf.seloUh
        : unit
          ? formatarSeloUhCodigo(
              unit.cabecalho.selo || unit.cabecalho.quadra,
              unit.cabecalho.unidadeHabitacional,
              unit.nomeArquivoPdf
            )
          : formatarSeloUhCodigo(s.seloUh);

    const cpfRaw =
      s.cpf && s.cpf !== 'Não informado'
        ? s.cpf
        : parsedPdf?.matchedPattern && parsedPdf.cpfFormatado
          ? parsedPdf.cpfFormatado
          : unit?.cabecalho.cpf && unit.cabecalho.cpf !== 'Não informado'
            ? unit.cabecalho.cpf
            : unit?.cabecalho.cpfLimpo || '';

    const cpfDigits = cpfRaw.replace(/\D/g, '');
    const cpf = cpfDigits.length === 11 ? formatarCpf(cpfDigits) : '';

    return {
      seloUh: seloUh || s.seloUh || '—',
      cpf,
      cpfDigits,
      unit,
    };
  };

  const resolvedRows = useMemo(
    () =>
      surveys.map((s) => {
        const base = resolveDisplayFields(s);
        const ceramica = cruzarCeramicaWc(base.unit, s);
        return {
          survey: s,
          ...base,
          ceramica,
        };
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [surveys, morarBemUnits]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const qDigits = q.replace(/\D/g, '');
    return resolvedRows.filter(({ survey: s, seloUh, cpf, cpfDigits, ceramica }) => {
      if (statusFilter === 'com_ceramica' && !ceramica.ceramicaWcFinal) return false;
      if (statusFilter === 'sem_ceramica' && ceramica.ceramicaWcFinal) return false;
      if (statusFilter === 'so_outros' && !ceramica.apenasOutrosServicos) return false;
      if (statusFilter === 'divergencia' && !ceramica.divergenciaCeramica) return false;
      if (!q) return true;
      if (qDigits.length >= 3 && cpfDigits.includes(qDigits)) return true;
      return [
        seloUh,
        s.seloUh,
        s.beneficiario,
        cpf,
        s.municipio,
        s.nucleo,
        s.poligonal,
        ceramica.situacaoResumo,
        ...ceramica.outrosServicosTags,
      ]
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [resolvedRows, search, statusFilter]);

  const counts = useMemo(() => {
    let comCeramica = 0;
    let semCeramica = 0;
    let soOutros = 0;
    let divergencia = 0;
    resolvedRows.forEach(({ ceramica }) => {
      if (ceramica.ceramicaWcFinal) comCeramica += 1;
      else semCeramica += 1;
      if (ceramica.apenasOutrosServicos) soOutros += 1;
      if (ceramica.divergenciaCeramica) divergencia += 1;
    });
    return {
      comCeramica,
      semCeramica,
      soOutros,
      divergencia,
      total: resolvedRows.length,
    };
  }, [resolvedRows]);

  const handleImportWcExcel = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const rawFiles = Array.from(e.target.files || []);
    e.target.value = '';
    const files = rawFiles.filter(isExcelOrCsvFile);
    if (files.length === 0) {
      onToast('Nenhuma planilha Excel/CSV válida selecionada.', 'info');
      return;
    }

    setImportingExcel(true);
    const nextUnits = morarBemUnits.map((u) => ({ ...u }));
    let unitsChanged = false;
    let matchedCount = 0;
    let comCeramicaCount = 0;
    let failedCount = 0;

    try {
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        setImportMsg(`Lendo ${i + 1}/${files.length}...`);
        try {
          const { analysis, cpfLimpo, seloUh } = await analisarPlanilhaWcExcel(file);
          if (analysis.temCeramicaWc) comCeramicaCount += 1;

          const idx = nextUnits.findIndex((u) => {
            if (cpfLimpo && u.cabecalho.cpfLimpo === cpfLimpo) return true;
            if (seloUh) {
              const uSelo = formatarSeloUhCodigo(
                u.cabecalho.selo || u.cabecalho.quadra,
                u.cabecalho.unidadeHabitacional,
                u.nomeArquivoPdf
              );
              if (uSelo.toUpperCase() === seloUh.toUpperCase()) return true;
            }
            return false;
          });

          if (idx >= 0) {
            nextUnits[idx] = { ...nextUnits[idx], wcAnaliseExcel: analysis };
            unitsChanged = true;
            matchedCount += 1;
          }
        } catch {
          failedCount += 1;
        }
      }

      if (unitsChanged && onUpdateUnits) {
        onUpdateUnits(nextUnits);
      }

      onToast(
        `${files.length} planilha(s) lida(s): ${comCeramicaCount} com cerâmica WC · ${matchedCount} cruzada(s) com o PDF por CPF/Selo${failedCount > 0 ? ` (${failedCount} com erro)` : ''}.`,
        matchedCount > 0 ? 'ok' : 'info'
      );
    } finally {
      setImportingExcel(false);
      setImportMsg('');
    }
  };

  const handleSyncFromMorarBem = () => {
    if (morarBemUnits.length === 0) {
      onToast('Nenhuma UH no Morar Bem PE para importar.', 'info');
      return;
    }

    const pareceRua = (m: string) => {
      const up = String(m || '').trim().toUpperCase();
      return (
        !up ||
        up.length < 3 ||
        /^(?:RUA|TRAVESSA|TRV|TV\.?|AV\.?|AVENIDA|ALAMEDA|ESTRADA|BECO|LARGO|RODOVIA|VILA)\b/i.test(
          up
        )
      );
    };

    let updatedCount = 0;
    const syncedExisting = surveys.map((s) => {
      const { seloUh, cpf, unit } = resolveDisplayFields(s);
      const wcAmb = unit?.ambientes.find((a) => a.ehBanheiro);
      const changedSelo = seloUh && seloUh !== '—' && seloUh !== s.seloUh;
      const changedCpf = cpf && cpf !== (s.cpf || '');
      const changedLink = unit && !s.morarBemId;
      const areaAtual = s.larguraM * s.comprimentoM;
      const areaUnidade = wcAmb ? wcAmb.largura * wcAmb.comprimento : areaAtual;
      const eraPadrao280 = Math.abs(areaAtual - 2.8) <= 0.02;
      const changedDims =
        Boolean(wcAmb) &&
        Math.abs(areaUnidade - areaAtual) > 0.02 &&
        (eraPadrao280 || Math.abs(areaUnidade - 2.8) > 0.02);
      const changedMun =
        Boolean(unit?.cabecalho.cidade) &&
        !pareceRua(unit!.cabecalho.cidade) &&
        pareceRua(s.municipio);

      if (changedSelo || changedCpf || changedLink || changedDims || changedMun) {
        updatedCount += 1;
        return {
          ...s,
          seloUh: changedSelo ? seloUh : s.seloUh,
          cpf: changedCpf ? cpf : s.cpf,
          morarBemId: s.morarBemId || unit?.id,
          larguraM: changedDims && wcAmb ? wcAmb.largura : s.larguraM,
          comprimentoM: changedDims && wcAmb ? wcAmb.comprimento : s.comprimentoM,
          peDireitoM: changedDims && wcAmb ? wcAmb.peDireito : s.peDireitoM,
          municipio:
            changedMun && unit?.cabecalho.cidade
              ? unit.cabecalho.cidade.toUpperCase()
              : s.municipio,
          updatedAt: new Date().toISOString(),
        };
      }
      return s;
    });

    const existingIds = new Set(
      syncedExisting.map((s) => s.morarBemId).filter(Boolean)
    );
    const added: WcSurveyRecord[] = [];
    for (const u of morarBemUnits) {
      if (existingIds.has(u.id)) continue;
      const wcAmb = u.ambientes.find((a) => a.ehBanheiro);
      const parsed = u.nomeArquivoPdf
        ? parseNomeArquivoLaudo(u.nomeArquivoPdf)
        : null;
      const seloUhCode =
        parsed?.matchedPattern && parsed.seloUh
          ? parsed.seloUh
          : formatarSeloUhCodigo(
              u.cabecalho.selo || u.cabecalho.quadra,
              u.cabecalho.unidadeHabitacional,
              u.nomeArquivoPdf
            );
      const cpfRaw =
        parsed?.matchedPattern && parsed.cpfFormatado
          ? parsed.cpfFormatado
          : u.cabecalho.cpfLimpo
            ? formatarCpf(u.cabecalho.cpfLimpo)
            : u.cabecalho.cpf !== 'Não informado'
              ? u.cabecalho.cpf
              : '';
      added.push({
        id: uid('wc'),
        seloUh: seloUhCode,
        beneficiario:
          parsed?.matchedPattern && parsed.proprietario
            ? parsed.proprietario
            : u.cabecalho.proprietario,
        cpf: cpfRaw,
        municipio: u.cabecalho.cidade,
        nucleo: u.cabecalho.poligonal,
        poligonal: u.cabecalho.poligonal,
        morarBemId: u.id,
        status: u.cabecalho.diagnosticoWc,
        larguraM: wcAmb?.largura ?? 1.4,
        comprimentoM: wcAmb?.comprimento ?? 2.0,
        peDireitoM: wcAmb?.peDireito ?? 2.7,
        hidraulicaOk: false,
        eletricaChuveiroOk: false,
        checklist: criarChecklistWcVazio(),
        tecnico: '',
        dataVistoria: new Date().toISOString().slice(0, 10),
        observacoes: 'Importado automaticamente do Otimizador Morar Bem PE',
        updatedAt: new Date().toISOString(),
      });
    }

    if (added.length === 0 && updatedCount === 0) {
      onToast('Todas as UHs do Morar Bem PE já estão atualizadas na Pesquisa WC.', 'info');
    } else {
      onChange([...added, ...syncedExisting]);
      const parts: string[] = [];
      if (added.length > 0) parts.push(`${added.length} nova(s) vistoria(s)`);
      if (updatedCount > 0) parts.push(`${updatedCount} atualizada(s) (Selo/UH, CPF, área WC e município)`);
      onToast(`Pesquisa WC sincronizada: ${parts.join(' · ')}.`, 'ok');
    }
  };

  const handleNew = () => {
    setEditing({
      id: uid('wc'),
      seloUh: '',
      beneficiario: '',
      cpf: '',
      municipio: 'RECIFE',
      nucleo: '',
      poligonal: '',
      status: 'ausente',
      larguraM: 1.4,
      comprimentoM: 2.0,
      peDireitoM: 2.7,
      hidraulicaOk: false,
      eletricaChuveiroOk: false,
      checklist: criarChecklistWcVazio(),
      tecnico: '',
      dataVistoria: new Date().toISOString().slice(0, 10),
      observacoes: '',
      updatedAt: new Date().toISOString(),
    });
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    const exists = surveys.some((s) => s.id === editing.id);
    const cpfDigits = String(editing.cpf || '').replace(/\D/g, '');
    const updated: WcSurveyRecord = {
      ...editing,
      seloUh: formatarSeloUhCodigo(editing.seloUh),
      cpf: cpfDigits.length === 11 ? formatarCpf(cpfDigits) : editing.cpf?.trim() || '',
      updatedAt: new Date().toISOString(),
    };
    onChange(
      exists
        ? surveys.map((s) => (s.id === updated.id ? updated : s))
        : [updated, ...surveys]
    );
    setEditing(null);
    onToast(exists ? 'Pesquisa WC atualizada.' : 'Pesquisa WC salva.', 'ok');
  };

  const handleExportExcel = () => {
    if (resolvedRows.length === 0) {
      onToast('Sem pesquisas de WC para exportar.', 'info');
      return;
    }
    const wb = XLSX.utils.book_new();
    const aoa = [
      [
        'SELO/UH',
        'BENEFICIÁRIO',
        'CPF',
        'MUNICÍPIO',
        'NÚCLEO',
        'CERÂMICA WC (FINAL)',
        'CERÂMICA NO PDF',
        'CERÂMICA NO EXCEL',
        'DIVERGÊNCIA PDF×EXCEL',
        'OUTROS SERVIÇOS WC',
        'ÁREA PISO (m²)',
        'ÁREA PAREDE (m²)',
        'STATUS WC',
        'ÁREA WC (m²)',
        'HIDRÁULICA OK',
        'ELÉTRICA CHUVEIRO OK',
        'ITENS MARCADOS',
        'TÉCNICO',
        'DATA',
        'OBSERVAÇÕES',
      ],
      ...resolvedRows.map(({ survey: s, seloUh, cpf, ceramica }) => {
        const qtdItens = Object.values(s.checklist).filter(Boolean).length;
        return [
          seloUh,
          s.beneficiario,
          cpf || 'Não informado',
          s.municipio,
          s.nucleo,
          ceramica.ceramicaWcFinal ? 'COM CERÂMICA' : 'SEM CERÂMICA',
          ceramica.ceramicaWcPdf === 'sim'
            ? 'SIM'
            : ceramica.ceramicaWcPdf === 'nao'
              ? 'NÃO'
              : '—',
          ceramica.ceramicaWcExcel === 'sim'
            ? 'SIM'
            : ceramica.ceramicaWcExcel === 'nao'
              ? 'NÃO'
              : '—',
          ceramica.divergenciaCeramica ? 'DIVERGÊNCIA' : 'OK',
          ceramica.outrosServicosTags.join(' · ') || '—',
          ceramica.areaCeramicaPisoM2,
          ceramica.areaCeramicaParedeM2,
          BINARIO_LABELS[classificarStatusWcBinario(s.status)],
          Number((s.larguraM * s.comprimentoM).toFixed(2)),
          s.hidraulicaOk ? 'Sim' : 'Não',
          s.eletricaChuveiroOk ? 'Sim' : 'Não',
          `${qtdItens}/${WC_CHECKLIST_ITEMS.length}`,
          s.tecnico,
          s.dataVistoria,
          s.observacoes,
        ];
      }),
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), 'Pesquisa_WC');
    XLSX.writeFile(wb, `Pesquisa_WC_${new Date().toISOString().slice(0, 10)}.xlsx`);
    onToast('Planilha Pesquisa WC baixada.', 'ok');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-xs font-medium text-[#857065]">
            Foco em cerâmica no WC (piso/parede) × outros serviços (bacia, chuveiro, pia) · Cruzamento PDF × Excel
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-[#2D1B14]">
            Pesquisa do WC
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={excelRef}
            type="file"
            accept=".xlsx,.xls,.csv"
            multiple
            className="hidden"
            onChange={handleImportWcExcel}
          />
          <input
            ref={excelFolderRef}
            type="file"
            accept=".xlsx,.xls,.csv"
            multiple
            className="hidden"
            onChange={handleImportWcExcel}
            {...(FOLDER_INPUT_ATTRS as React.InputHTMLAttributes<HTMLInputElement>)}
          />
          <button
            type="button"
            disabled={importingExcel}
            onClick={() => excelRef.current?.click()}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-[#F2C3B5] bg-[#FDF0EC] px-3.5 py-2 text-sm font-semibold text-[#2D1B14] hover:bg-[#FBE2DA] disabled:opacity-60 whitespace-nowrap"
            title="Cruzar planilhas Excel individuais para verificar serviço de cerâmica no WC"
          >
            <FileSpreadsheet className="h-4 w-4" />
            <span>
              {importingExcel ? importMsg || 'Lendo...' : 'Importar Excel WC'}
            </span>
          </button>
          <button
            type="button"
            disabled={importingExcel}
            onClick={() => excelFolderRef.current?.click()}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-[#E8DFD3] bg-white px-3.5 py-2 text-sm font-semibold text-[#D94826] hover:bg-[#FDF0EC] disabled:opacity-60 whitespace-nowrap"
            title="Selecionar pasta inteira de planilhas Excel para cruzar cerâmica no WC"
          >
            <FolderUp className="h-4 w-4" />
            <span>Pasta Excel</span>
          </button>
          <button
            type="button"
            onClick={handleNew}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-[#2D1B14] px-4 py-2 text-sm font-semibold text-white hover:bg-[#3F261C] whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            <span>Nova Vistoria WC</span>
          </button>
          <button
            type="button"
            onClick={handleSyncFromMorarBem}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-[#D8CBB9] bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-[#FCF9F4] whitespace-nowrap"
          >
            <RefreshCw className="h-4 w-4" />
            <span>Importar do Morar Bem</span>
          </button>
          <button
            type="button"
            onClick={handleExportExcel}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-emerald-300 bg-emerald-50 px-3.5 py-2 text-sm font-semibold text-emerald-900 hover:bg-emerald-100 whitespace-nowrap"
          >
            <Download className="h-4 w-4" />
            <span>XLSX</span>
          </button>
        </div>
      </div>

      {/* Resumo por Cerâmica no WC (Cruzamento PDF × Excel) */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <button
          type="button"
          onClick={() =>
            setStatusFilter(statusFilter === 'com_ceramica' ? 'todos' : 'com_ceramica')
          }
          className={`rounded-xl border p-4 text-left transition-colors ${
            statusFilter === 'com_ceramica'
              ? 'border-emerald-700 bg-emerald-100 ring-1 ring-emerald-700'
              : 'border-emerald-200 bg-emerald-50/70 hover:border-emerald-400'
          }`}
        >
          <p className="text-xs font-semibold text-emerald-800">
            Com Cerâmica no WC
          </p>
          <p className="mt-1.5 font-mono text-2xl font-bold text-emerald-950 tabular-nums">
            {counts.comCeramica}
          </p>
        </button>

        <button
          type="button"
          onClick={() =>
            setStatusFilter(statusFilter === 'sem_ceramica' ? 'todos' : 'sem_ceramica')
          }
          className={`rounded-xl border p-4 text-left transition-colors ${
            statusFilter === 'sem_ceramica'
              ? 'border-red-700 bg-red-100 ring-1 ring-red-700'
              : 'border-red-200 bg-red-50/70 hover:border-red-400'
          }`}
        >
          <p className="text-xs font-semibold text-red-800">
            Sem Cerâmica no WC
          </p>
          <p className="mt-1.5 font-mono text-2xl font-bold text-red-950 tabular-nums">
            {counts.semCeramica}
          </p>
        </button>

        <button
          type="button"
          onClick={() =>
            setStatusFilter(statusFilter === 'so_outros' ? 'todos' : 'so_outros')
          }
          className={`rounded-xl border p-4 text-left transition-colors ${
            statusFilter === 'so_outros'
              ? 'border-amber-700 bg-amber-100 ring-1 ring-amber-700'
              : 'border-amber-200 bg-amber-50/70 hover:border-amber-400'
          }`}
        >
          <p className="text-xs font-semibold text-amber-900">
            Só Bacia / Chuveiro / Pia
          </p>
          <p className="mt-1.5 font-mono text-2xl font-bold text-amber-950 tabular-nums">
            {counts.soOutros}
          </p>
        </button>

        <button
          type="button"
          onClick={() =>
            setStatusFilter(statusFilter === 'divergencia' ? 'todos' : 'divergencia')
          }
          className={`rounded-xl border p-4 text-left transition-colors ${
            statusFilter === 'divergencia'
              ? 'border-blue-900 bg-blue-100 ring-1 ring-blue-900'
              : 'border-[#E8DFD3] bg-white hover:border-[#D8CBB9]'
          }`}
        >
          <p className="text-xs font-semibold text-[#5E4B42]">
            Divergência PDF × Excel
          </p>
          <p className="mt-1.5 font-mono text-2xl font-bold text-[#2D1B14] tabular-nums">
            {counts.divergencia}
            <span className="ml-2 text-xs font-medium text-[#857065]">
              de {counts.total}
            </span>
          </p>
        </button>
      </div>

      {/* Busca */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px] max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar Selo/UH (ex: A01), CPF, beneficiário, município ou núcleo..."
            className="min-h-[40px] w-full rounded-lg border border-[#D8CBB9] bg-white pl-9 pr-3 text-sm outline-none focus:border-blue-600"
          />
        </div>
        {statusFilter !== 'todos' && (
          <button
            type="button"
            onClick={() => setStatusFilter('todos')}
            className="text-xs font-semibold text-[#D94826] hover:underline"
          >
            Limpar filtro
          </button>
        )}
      </div>

      {/* Tabela */}
      <div className="overflow-hidden rounded-xl border border-[#E8DFD3] bg-white">
        <ScrollableTable>
          <table className="w-full min-w-[1040px] border-collapse text-sm">
          <thead>
            <tr className="bg-blue-950 text-left text-xs font-semibold text-white">
              <th className="px-3 py-3 whitespace-nowrap">Selo / UH</th>
              <th className="px-3 py-3">Beneficiário</th>
              <th className="px-3 py-3 whitespace-nowrap">CPF</th>
              <th className="px-3 py-3 whitespace-nowrap">Cerâmica WC</th>
              <th className="px-3 py-3">Outros Serviços WC</th>
              <th className="px-3 py-3 text-center whitespace-nowrap">PDF × Excel</th>
              <th className="px-3 py-3 text-right whitespace-nowrap">Área WC</th>
              <th className="px-3 py-3 text-center">Checklist</th>
              <th className="px-3 py-3 text-center">Ações</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#EFE7DC]">
            {filtered.length === 0 ? (
              <tr>
                <td
                  colSpan={9}
                  className="px-4 py-12 text-center text-sm text-[#857065]"
                >
                  Nenhuma pesquisa de WC encontrada para este filtro. Clique em
                  &ldquo;Nova Vistoria WC&rdquo;, importe do Morar Bem PE ou carregue a
                  pasta de planilhas Excel.
                </td>
              </tr>
            ) : (
              filtered.map(({ survey: s, seloUh, cpf, ceramica }) => {
                const area = s.larguraM * s.comprimentoM;
                const done = Object.values(s.checklist).filter(Boolean).length;
                const areaCerTxt =
                  ceramica.areaCeramicaPisoM2 > 0 || ceramica.areaCeramicaParedeM2 > 0
                    ? [
                        ceramica.areaCeramicaPisoM2 > 0
                          ? `Piso ${ceramica.areaCeramicaPisoM2.toFixed(2)} m²`
                          : '',
                        ceramica.areaCeramicaParedeM2 > 0
                          ? `Par. ${ceramica.areaCeramicaParedeM2.toFixed(2)} m²`
                          : '',
                      ]
                        .filter(Boolean)
                        .join(' · ')
                    : '';
                return (
                  <tr key={s.id} className="hover:bg-[#FCF9F4]">
                    <td className="px-3 py-2.5 font-mono font-bold text-[#D94826] whitespace-nowrap">
                      {seloUh}
                    </td>
                    <td className="px-3 py-2.5 text-[#231611]">
                      <div className="font-medium">{s.beneficiario || '—'}</div>
                      <div className="text-[11px] text-[#857065]">{s.municipio}</div>
                    </td>
                    <td className="px-3 py-2.5 font-mono text-xs text-slate-700 tabular-nums whitespace-nowrap">
                      {cpf || '—'}
                    </td>
                    <td className="px-3 py-2.5">
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap ${
                          ceramica.ceramicaWcFinal
                            ? BINARIO_BADGE_CLASS.conforme
                            : BINARIO_BADGE_CLASS.ausente
                        }`}
                      >
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${
                            ceramica.ceramicaWcFinal ? 'bg-emerald-600' : 'bg-red-600'
                          }`}
                        />
                        {ceramica.ceramicaWcFinal ? 'Com Cerâmica' : 'Sem Cerâmica'}
                      </span>
                      {areaCerTxt && (
                        <div className="mt-0.5 font-mono text-[10px] text-[#5E4B42]">
                          {areaCerTxt}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-xs text-slate-700">
                      {ceramica.outrosServicosTags.length > 0 ? (
                        <span className="font-medium">
                          {ceramica.outrosServicosTags.join(' · ')}
                        </span>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-center text-[11px] whitespace-nowrap">
                      <div
                        className={`font-mono font-semibold ${
                          ceramica.divergenciaCeramica
                            ? 'text-amber-800'
                            : 'text-slate-700'
                        }`}
                      >
                        PDF:{' '}
                        {ceramica.ceramicaWcPdf === 'sim'
                          ? 'Sim'
                          : ceramica.ceramicaWcPdf === 'nao'
                            ? 'Não'
                            : '—'}{' '}
                        · XLS:{' '}
                        {ceramica.ceramicaWcExcel === 'sim'
                          ? 'Sim'
                          : ceramica.ceramicaWcExcel === 'nao'
                            ? 'Não'
                            : '—'}
                      </div>
                      {ceramica.divergenciaCeramica && (
                        <div className="font-semibold text-amber-700">
                          Divergência
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono text-xs tabular-nums whitespace-nowrap">
                      {area.toFixed(2)} m²
                    </td>
                    <td className="px-3 py-2.5 text-center font-mono text-xs tabular-nums">
                      {done}/{WC_CHECKLIST_ITEMS.length}
                    </td>
                    <td className="px-3 py-2.5 text-center">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() =>
                            setEditing({
                              ...s,
                              seloUh,
                              cpf,
                              checklist: { ...s.checklist },
                            })
                          }
                          className="rounded p-1.5 text-[#857065] hover:bg-[#F5ECE2] hover:text-[#D94826]"
                          aria-label="Editar pesquisa WC"
                        >
                          <Edit3 className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(s)}
                          className="rounded p-1.5 text-[#857065] hover:bg-red-50 hover:text-red-700"
                          aria-label="Excluir pesquisa WC"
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
        </ScrollableTable>
      </div>

      {/* Modal de Edição */}
      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#2D1B14]/50 p-4 backdrop-blur-[2px]">
          <form
            onSubmit={handleSave}
            className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-[#E8DFD3] bg-white p-6 shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-[#E8DFD3] pb-3">
              <h3 className="text-lg font-semibold text-[#231611]">
                Ficha de Pesquisa do WC
              </h3>
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-[#F5ECE2]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {(() => {
              const linked = findLinkedUnit(editing);
              const cross: WcCrossCheckResult = cruzarCeramicaWc(linked, editing);
              if (!linked && !cross.temAlgumServicoWc) return null;
              return (
                <div
                  className={`mt-4 rounded-lg border p-3 text-xs ${
                    cross.ceramicaWcFinal
                      ? 'border-emerald-200 bg-emerald-50'
                      : 'border-red-200 bg-red-50'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span
                      className={`font-semibold ${
                        cross.ceramicaWcFinal ? 'text-emerald-900' : 'text-red-900'
                      }`}
                    >
                      {cross.situacaoResumo}
                    </span>
                    <span className="font-mono text-[11px] text-slate-700">
                      PDF:{' '}
                      {cross.ceramicaWcPdf === 'sim'
                        ? 'Sim'
                        : cross.ceramicaWcPdf === 'nao'
                          ? 'Não'
                          : '—'}{' '}
                      · Excel:{' '}
                      {cross.ceramicaWcExcel === 'sim'
                        ? 'Sim'
                        : cross.ceramicaWcExcel === 'nao'
                          ? 'Não'
                          : '—'}
                    </span>
                  </div>
                  {cross.outrosServicosTags.length > 0 && (
                    <p className="mt-1 text-slate-700">
                      Outros serviços no WC:{' '}
                      <strong>{cross.outrosServicosTags.join(' · ')}</strong>
                    </p>
                  )}
                  {cross.itensCeramica.length > 0 && (
                    <ul className="mt-1.5 space-y-0.5 border-t border-black/10 pt-1.5 text-[11px] text-slate-700">
                      {cross.itensCeramica.slice(0, 6).map((it, idx) => (
                        <li key={idx} className="font-mono">
                          [{it.origem.toUpperCase()}] {it.codigoSinapi} —{' '}
                          {it.descricao.slice(0, 58)} ({it.quantidade.toFixed(2)}{' '}
                          {it.unidade})
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              );
            })()}

            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <label className="text-xs font-medium text-slate-700">
                Selo / UH (ex: A01)
                <input
                  required
                  value={editing.seloUh}
                  onChange={(e) =>
                    setEditing({ ...editing, seloUh: e.target.value })
                  }
                  placeholder="A01"
                  className="mt-1 w-full rounded-lg border border-[#D8CBB9] px-3 py-2 font-mono text-sm"
                />
              </label>
              <label className="text-xs font-medium text-slate-700">
                CPF do Beneficiário
                <input
                  value={editing.cpf || ''}
                  onChange={(e) =>
                    setEditing({ ...editing, cpf: e.target.value })
                  }
                  placeholder="000.000.000-00"
                  className="mt-1 w-full rounded-lg border border-[#D8CBB9] px-3 py-2 font-mono text-sm"
                />
              </label>
              <label className="text-xs font-medium text-slate-700 sm:col-span-2">
                Beneficiário
                <input
                  value={editing.beneficiario}
                  onChange={(e) =>
                    setEditing({ ...editing, beneficiario: e.target.value })
                  }
                  className="mt-1 w-full rounded-lg border border-[#D8CBB9] px-3 py-2 text-sm"
                />
              </label>
              <label className="text-xs font-medium text-slate-700">
                Município
                <input
                  value={editing.municipio}
                  onChange={(e) =>
                    setEditing({
                      ...editing,
                      municipio: e.target.value.toUpperCase(),
                    })
                  }
                  className="mt-1 w-full rounded-lg border border-[#D8CBB9] px-3 py-2 text-sm"
                />
              </label>
              <label className="text-xs font-medium text-slate-700">
                Situação do WC
                <select
                  value={classificarStatusWcBinario(editing.status)}
                  onChange={(e) =>
                    setEditing({
                      ...editing,
                      status: (e.target.value === 'conforme'
                        ? 'existente_com_reforma'
                        : 'ausente') as WcDiagnosticStatus,
                    })
                  }
                  className={`mt-1 w-full rounded-lg border px-3 py-2 text-sm font-semibold ${
                    classificarStatusWcBinario(editing.status) === 'conforme'
                      ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                      : 'border-red-300 bg-red-50 text-red-900'
                  }`}
                >
                  <option value="conforme">Conforme</option>
                  <option value="ausente">Ausente</option>
                </select>
              </label>
              <div className="grid grid-cols-3 gap-2 sm:col-span-2">
                <label className="text-xs font-medium text-slate-700">
                  Largura (m)
                  <input
                    type="number"
                    step="0.05"
                    value={editing.larguraM}
                    onChange={(e) =>
                      setEditing({
                        ...editing,
                        larguraM: Number.parseFloat(e.target.value) || 0,
                      })
                    }
                    className="mt-1 w-full rounded border border-[#D8CBB9] px-2 py-1.5 font-mono text-sm"
                  />
                </label>
                <label className="text-xs font-medium text-slate-700">
                  Comprim. (m)
                  <input
                    type="number"
                    step="0.05"
                    value={editing.comprimentoM}
                    onChange={(e) =>
                      setEditing({
                        ...editing,
                        comprimentoM: Number.parseFloat(e.target.value) || 0,
                      })
                    }
                    className="mt-1 w-full rounded border border-[#D8CBB9] px-2 py-1.5 font-mono text-sm"
                  />
                </label>
                <label className="text-xs font-medium text-slate-700">
                  Pé-dir. (m)
                  <input
                    type="number"
                    step="0.05"
                    value={editing.peDireitoM}
                    onChange={(e) =>
                      setEditing({
                        ...editing,
                        peDireitoM: Number.parseFloat(e.target.value) || 2.7,
                      })
                    }
                    className="mt-1 w-full rounded border border-[#D8CBB9] px-2 py-1.5 font-mono text-sm"
                  />
                </label>
              </div>
              <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={editing.hidraulicaOk}
                  onChange={(e) =>
                    setEditing({ ...editing, hidraulicaOk: e.target.checked })
                  }
                />
                <span>Instalação hidráulica conferida</span>
              </label>
              <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={editing.eletricaChuveiroOk}
                  onChange={(e) =>
                    setEditing({
                      ...editing,
                      eletricaChuveiroOk: e.target.checked,
                    })
                  }
                />
                <span>Circuito elétrico do chuveiro OK</span>
              </label>
            </div>

            <div className="mt-5 border-t border-[#E8DFD3] pt-4">
              <p className="text-xs font-semibold text-slate-800">
                Checklist de Itens SINAPI PE necessários / instalados
              </p>
              <div className="mt-2.5 grid gap-2 sm:grid-cols-2">
                {WC_CHECKLIST_ITEMS.map((item) => (
                  <label
                    key={item.key}
                    className="flex items-center gap-2 rounded-lg border border-[#E8DFD3] px-3 py-2 text-xs text-slate-700 hover:bg-[#FCF9F4]"
                  >
                    <input
                      type="checkbox"
                      checked={editing.checklist[item.key]}
                      onChange={(e) =>
                        setEditing({
                          ...editing,
                          checklist: {
                            ...editing.checklist,
                            [item.key]: e.target.checked,
                          },
                        })
                      }
                    />
                    <span className="flex-1">{item.label}</span>
                    <span className="font-mono text-[10px] text-slate-400">
                      {item.sinapi}
                    </span>
                  </label>
                ))}
              </div>
            </div>

            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <label className="text-xs font-medium text-slate-700">
                Técnico responsável
                <input
                  value={editing.tecnico}
                  onChange={(e) =>
                    setEditing({ ...editing, tecnico: e.target.value })
                  }
                  className="mt-1 w-full rounded-lg border border-[#D8CBB9] px-3 py-2 text-sm"
                />
              </label>
              <label className="text-xs font-medium text-slate-700">
                Data da vistoria
                <input
                  type="date"
                  value={editing.dataVistoria}
                  onChange={(e) =>
                    setEditing({ ...editing, dataVistoria: e.target.value })
                  }
                  className="mt-1 w-full rounded-lg border border-[#D8CBB9] px-3 py-2 text-sm"
                />
              </label>
            </div>

            <label className="mt-3 block text-xs font-medium text-slate-700">
              Observações de campo
              <textarea
                rows={2}
                value={editing.observacoes}
                onChange={(e) =>
                  setEditing({ ...editing, observacoes: e.target.value })
                }
                className="mt-1 w-full rounded-lg border border-[#D8CBB9] px-3 py-2 text-sm"
              />
            </label>

            <div className="mt-6 flex justify-end gap-3 border-t border-[#E8DFD3] pt-4">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="min-h-[40px] rounded-lg border border-[#D8CBB9] px-4 py-2 text-sm font-medium text-slate-700 hover:bg-[#FCF9F4]"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="min-h-[40px] rounded-lg bg-[#2D1B14] px-5 py-2 text-sm font-semibold text-white hover:bg-[#3F261C]"
              >
                Salvar Pesquisa
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Excluir pesquisa WC?"
        description={`Remover a vistoria da UH "${deleteTarget?.seloUh}"?`}
        confirmLabel="Excluir"
        variant="danger"
        onConfirm={() => {
          if (deleteTarget) {
            onChange(surveys.filter((s) => s.id !== deleteTarget.id));
            onToast('Pesquisa WC removida.', 'info');
          }
          setDeleteTarget(null);
        }}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};
