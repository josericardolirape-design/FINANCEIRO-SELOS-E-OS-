import React, { useMemo, useRef, useState } from 'react';
import {
  Calculator,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileText,
  Plus,
  RotateCcw,
  Trash2,
  SlidersHorizontal,
  FlaskConical,
  AlertTriangle,
  FolderUp,
  X,
} from 'lucide-react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from 'recharts';
import type {
  MorarBemUnit,
  RoomEnvironment,
  WireFormulaParams,
  WireMeasurement,
} from '../types';
import {
  criarAmbientesPadraoUh,
  recalcularMetricasAmbiente,
} from '../lib/sinapiDictionary';
import { DEFAULT_WIRE_FORMULA, formatCurrencyBRL, uid } from '../lib/db';
import {
  analisarCalibracaoHistorica,
  calcularFiosPorCroqui,
  ehCroquiPadrao,
  exportarRelatorioFiosExcel,
  exportarRelatorioFiosPdf,
  extrairQuantitativoFiosDosItens,
  gerarExemplosCalibracaoFios,
  importarQuantitativoFiosPlanilha,
  type InitialWireQuantities,
} from '../lib/wireEngine';
import {
  formatarSeloUhCodigo,
  parseNomeArquivoLaudo,
} from '../lib/morarBemEngine';
import {
  FOLDER_INPUT_ATTRS,
  isExcelOrCsvFile,
} from '../lib/fileCollector';
import { ConfirmModal } from './ConfirmModal';

interface WireCalculatorViewProps {
  units: MorarBemUnit[];
  activeUnitId?: string | null;
  formula: WireFormulaParams;
  history: WireMeasurement[];
  onChangeFormula: (next: WireFormulaParams) => void;
  onChangeHistory: (next: WireMeasurement[]) => void;
  onUpdateUnits?: (next: MorarBemUnit[]) => void;
  onToast: (msg: string, tone?: 'ok' | 'err' | 'info') => void;
}

export const WireCalculatorView: React.FC<WireCalculatorViewProps> = ({
  units,
  activeUnitId,
  formula,
  history,
  onChangeFormula,
  onChangeHistory,
  onUpdateUnits,
  onToast,
}) => {
  const [selectedUnitId, setSelectedUnitId] = useState<string>(
    activeUnitId || units[0]?.id || 'manual'
  );
  const [manualRooms, setManualRooms] = useState<RoomEnvironment[]>(() =>
    criarAmbientesPadraoUh()
  );
  const [tab, setTab] = useState<'calculadora' | 'historico' | 'parametros'>(
    'calculadora'
  );
  const [logModalOpen, setLogModalOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<WireMeasurement | null>(null);
  const [draftMeasurement, setDraftMeasurement] = useState({
    seloUh: '',
    nucleo: '',
    municipio: 'RECIFE',
    data: new Date().toISOString().slice(0, 10),
    orcado15: 0,
    orcado25: 0,
    orcado40: 0,
    executado15: 0,
    executado25: 0,
    executado40: 0,
    observacao: '',
  });

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const [importingPlanilhas, setImportingPlanilhas] = useState(false);
  const [importProgress, setImportProgress] = useState('');
  const [importedPlanilha, setImportedPlanilha] =
    useState<InitialWireQuantities | null>(null);

  const getSeloUhDisplay = (u: MorarBemUnit): string =>
    formatarSeloUhCodigo(
      u.cabecalho.selo || u.cabecalho.quadra,
      u.cabecalho.unidadeHabitacional,
      u.nomeArquivoPdf
    );

  const selectedUnit = useMemo(
    () =>
      selectedUnitId !== 'manual'
        ? units.find((u) => u.id === selectedUnitId) || null
        : null,
    [selectedUnitId, units]
  );

  const activeRooms = selectedUnit ? selectedUnit.ambientes : manualRooms;

  const isDefaultCroqui = useMemo(
    () => Boolean(selectedUnit) && ehCroquiPadrao(activeRooms),
    [selectedUnit, activeRooms]
  );

  const calc = useMemo(
    () => calcularFiosPorCroqui(activeRooms, formula),
    [activeRooms, formula]
  );

  const inicialFromLaudo = useMemo(
    () =>
      selectedUnit
        ? extrairQuantitativoFiosDosItens(
            selectedUnit.itens,
            formula,
            selectedUnit.nomeArquivoPdf
          )
        : null,
    [selectedUnit, formula]
  );

  const inicialFromPersistedPlanilha: InitialWireQuantities | null = useMemo(() => {
    const fp = selectedUnit?.fiosPlanilha;
    if (!fp || fp.totalM <= 0) return null;
    return {
      origem: 'planilha',
      origemLabel: `Planilha Excel vinculada (${fp.arquivo})`,
      arquivo: fp.arquivo,
      m15: fp.m15,
      m25: fp.m25,
      m40: fp.m40,
      totalM: fp.totalM,
      unit15: fp.unit15,
      unit25: fp.unit25,
      unit40: fp.unit40,
      custo15: fp.custo15,
      custo25: fp.custo25,
      custo40: fp.custo40,
      custoTotal: fp.custoTotal,
      remocaoM: fp.remocaoM,
      eletrodutoM: fp.eletrodutoM,
    };
  }, [selectedUnit]);

  const inicialAtivo: InitialWireQuantities | null = useMemo(() => {
    if (importedPlanilha && importedPlanilha.origem === 'planilha') {
      return importedPlanilha;
    }
    if (inicialFromPersistedPlanilha) {
      return inicialFromPersistedPlanilha;
    }
    if (inicialFromLaudo && inicialFromLaudo.origem === 'laudo') {
      return inicialFromLaudo;
    }
    return null;
  }, [importedPlanilha, inicialFromPersistedPlanilha, inicialFromLaudo]);

  const comparativoData = useMemo(() => {
    if (!inicialAtivo) return [];
    return [
      {
        name: '1,5 mm²',
        Inicial: Number(inicialAtivo.m15.toFixed(1)),
        Teorico: Number(calc.teorico15.toFixed(1)),
        Calibrado: Number(calc.calibrado15.toFixed(1)),
      },
      {
        name: '2,5 mm²',
        Inicial: Number(inicialAtivo.m25.toFixed(1)),
        Teorico: Number(calc.teorico25.toFixed(1)),
        Calibrado: Number(calc.calibrado25.toFixed(1)),
      },
      {
        name: '4,0/6,0 mm²',
        Inicial: Number(inicialAtivo.m40.toFixed(1)),
        Teorico: Number(calc.teorico40.toFixed(1)),
        Calibrado: Number(calc.calibrado40.toFixed(1)),
      },
      {
        name: 'TOTAL',
        Inicial: Number(inicialAtivo.totalM.toFixed(1)),
        Teorico: Number(calc.teoricoTotal.toFixed(1)),
        Calibrado: Number(calc.calibradoTotal.toFixed(1)),
      },
    ];
  }, [inicialAtivo, calc]);

  const handleImportPlanilhaFios = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const rawFiles = Array.from(e.target.files || []);
    e.target.value = '';
    const files = rawFiles.filter(isExcelOrCsvFile);
    if (files.length === 0) {
      onToast('Nenhuma planilha Excel/CSV válida selecionada.', 'info');
      return;
    }

    setImportingPlanilhas(true);
    let matchedCount = 0;
    let foundWireCount = 0;
    let failedCount = 0;
    let lastFoundRes: InitialWireQuantities | null = null;
    const nextUnits = units.map((u) => ({ ...u }));
    let unitsChanged = false;

    try {
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        setImportProgress(`Lendo ${i + 1}/${files.length}...`);
        try {
          const res = await importarQuantitativoFiosPlanilha(file, formula);
          if (res.origem !== 'planilha' || res.totalM <= 0) continue;
          foundWireCount += 1;
          lastFoundRes = res;

          const parsed = parseNomeArquivoLaudo(file.name);
          const idx = nextUnits.findIndex((u) => {
            if (parsed.cpfLimpo && u.cabecalho.cpfLimpo === parsed.cpfLimpo) {
              return true;
            }
            if (
              parsed.matchedPattern &&
              parsed.seloUh &&
              getSeloUhDisplay(u).toUpperCase() === parsed.seloUh.toUpperCase()
            ) {
              return true;
            }
            return false;
          });

          const payload = {
            m15: res.m15,
            m25: res.m25,
            m40: res.m40,
            totalM: res.totalM,
            custoTotal: res.custoTotal,
            unit15: res.unit15,
            unit25: res.unit25,
            unit40: res.unit40,
            custo15: res.custo15,
            custo25: res.custo25,
            custo40: res.custo40,
            remocaoM: res.remocaoM,
            eletrodutoM: res.eletrodutoM,
            arquivo: file.name,
            updatedAt: new Date().toISOString(),
          };

          if (idx >= 0) {
            nextUnits[idx] = { ...nextUnits[idx], fiosPlanilha: payload };
            matchedCount += 1;
            unitsChanged = true;
          } else if (files.length === 1 && selectedUnit) {
            const selIdx = nextUnits.findIndex((u) => u.id === selectedUnit.id);
            if (selIdx >= 0) {
              nextUnits[selIdx] = { ...nextUnits[selIdx], fiosPlanilha: payload };
              matchedCount += 1;
              unitsChanged = true;
            }
            setImportedPlanilha(res);
          } else if (files.length === 1) {
            setImportedPlanilha(res);
          }
        } catch {
          failedCount += 1;
        }
      }

      if (unitsChanged && onUpdateUnits) {
        onUpdateUnits(nextUnits);
        if (files.length === 1) setImportedPlanilha(null);
      }

      if (foundWireCount > 0) {
        setTab('calculadora');
        if (files.length === 1 && lastFoundRes) {
          onToast(
            `Planilha lida${matchedCount > 0 ? ' e vinculada à UH' : ''}: ${lastFoundRes.m15.toFixed(1)} m (1,5) · ${lastFoundRes.m25.toFixed(1)} m (2,5) · ${lastFoundRes.m40.toFixed(1)} m (4,0/6,0).`,
            'ok'
          );
        } else {
          onToast(
            `${foundWireCount} planilha(s) com fios lida(s) · ${matchedCount} vinculada(s) às UHs por CPF/Selo${failedCount > 0 ? ` (${failedCount} com erro)` : ''}.`,
            'ok'
          );
        }
      } else {
        onToast(
          'Nenhum item de cabo 1,5 / 2,5 / 4,0 mm² (ex.: 91924, 91926, 91928) encontrado na seleção.',
          'info'
        );
      }
    } finally {
      setImportingPlanilhas(false);
      setImportProgress('');
    }
  };

  const calibration = useMemo(
    () => analisarCalibracaoHistorica(history),
    [history]
  );

  const updateManualRoom = (id: string, patch: Partial<RoomEnvironment>) => {
    setManualRooms((prev) =>
      prev.map((a) => {
        if (a.id !== id) return a;
        const next = { ...a, ...patch };
        return {
          ...next,
          ...recalcularMetricasAmbiente(
            next.largura,
            next.comprimento,
            next.peDireito
          ),
        };
      })
    );
  };

  const handleOpenLogModal = () => {
    setDraftMeasurement({
      seloUh: selectedUnit
        ? getSeloUhDisplay(selectedUnit)
        : `UH-${history.length + 1}`,
      nucleo: selectedUnit?.cabecalho.poligonal || '',
      municipio: selectedUnit?.cabecalho.cidade || 'RECIFE',
      data: new Date().toISOString().slice(0, 10),
      orcado15: inicialAtivo ? inicialAtivo.m15 : calc.teorico15,
      orcado25: inicialAtivo ? inicialAtivo.m25 : calc.teorico25,
      orcado40: inicialAtivo ? inicialAtivo.m40 : calc.teorico40,
      executado15: calc.calibrado15,
      executado25: calc.calibrado25,
      executado40: calc.calibrado40,
      observacao: inicialAtivo ? `Ref. inicial: ${inicialAtivo.origemLabel}` : '',
    });
    setLogModalOpen(true);
  };

  const handleSaveMeasurement = (e: React.FormEvent) => {
    e.preventDefault();
    const novo: WireMeasurement = {
      id: uid('wire'),
      seloUh: draftMeasurement.seloUh.trim() || 'UH-SEM-SELO',
      nucleo: draftMeasurement.nucleo.trim() || 'Geral',
      municipio: draftMeasurement.municipio.trim().toUpperCase() || 'RECIFE',
      morarBemId: selectedUnit?.id,
      data: draftMeasurement.data,
      areaTotalM2: calc.totaisGeometricos.areaTotalM2,
      qtdComodos: activeRooms.length,
      pontosLuz: calc.totaisGeometricos.pontosLuz,
      tomadasTotal:
        calc.totaisGeometricos.tomadas10a + calc.totaisGeometricos.tomadas20a,
      temChuveiro: calc.totaisGeometricos.chuveiros > 0,
      orcado15: Number(draftMeasurement.orcado15) || 0,
      orcado25: Number(draftMeasurement.orcado25) || 0,
      orcado40: Number(draftMeasurement.orcado40) || 0,
      teorico15: calc.teorico15,
      teorico25: calc.teorico25,
      teorico40: calc.teorico40,
      executado15: Number(draftMeasurement.executado15) || 0,
      executado25: Number(draftMeasurement.executado25) || 0,
      executado40: Number(draftMeasurement.executado40) || 0,
      observacao: draftMeasurement.observacao.trim(),
      updatedAt: new Date().toISOString(),
    };
    onChangeHistory([novo, ...history]);
    setLogModalOpen(false);
    setTab('historico');
    onToast('Medição registrada no histórico de calibração.', 'ok');
  };

  const handleApplyCalibration = () => {
    if (calibration.amostrasValidas === 0) {
      onToast('Adicione medições reais antes de calibrar a fórmula.', 'info');
      return;
    }
    const g15 = calibration.gauges.find((g) => g.gauge === '1.5')!;
    const g25 = calibration.gauges.find((g) => g.gauge === '2.5')!;
    const g40 = calibration.gauges.find((g) => g.gauge === '4.0')!;
    onChangeFormula({
      ...formula,
      k15: g15.count > 0 ? g15.suggestedK : formula.k15,
      b15: g15.count > 0 ? g15.suggestedB : formula.b15,
      k25: g25.count > 0 ? g25.suggestedK : formula.k25,
      b25: g25.count > 0 ? g25.suggestedB : formula.b25,
      k40: g40.count > 0 ? g40.suggestedK : formula.k40,
      b40: g40.count > 0 ? g40.suggestedB : formula.b40,
      ultimaCalibracao: new Date().toISOString(),
    });
    onToast(
      `Fórmula calibrada com ${calibration.amostrasValidas} medição(ões). Fatores K/b atualizados.`,
      'ok'
    );
  };

  const handleLoadSamples = () => {
    const samples = gerarExemplosCalibracaoFios();
    const semExemplos = history.filter((h) => !h.isSample);
    onChangeHistory([...samples, ...semExemplos]);
    setTab('historico');
    onToast(
      '5 exemplos ilustrativos carregados para testar a calibração. Você pode removê-los depois.',
      'info'
    );
  };

  const chartData = useMemo(
    () =>
      history
        .slice(0, 12)
        .reverse()
        .map((m) => {
          const orc = m.orcado15 + m.orcado25 + m.orcado40;
          const exec = m.executado15 + m.executado25 + m.executado40;
          const cal =
            Math.max(0, m.teorico15 * formula.k15 + formula.b15) +
            Math.max(0, m.teorico25 * formula.k25 + formula.b25) +
            Math.max(0, m.teorico40 * formula.k40 + formula.b40);
          return {
            name: m.seloUh.replace('EXEMPLO-', 'EX-').slice(0, 14),
            Orcado: Number(orc.toFixed(1)),
            Calibrado: Number(cal.toFixed(1)),
            Executado: Number(exec.toFixed(1)),
          };
        }),
    [history, formula]
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-xs font-medium text-slate-500">
            Cálculo geométrico pelo croqui · Histórico orçado × executado · Auto-calibração K/b
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-950">
            Quantitativo & Calibração de Fios Elétricos
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept=".xlsx,.xls,.csv"
            multiple
            className="hidden"
            onChange={handleImportPlanilhaFios}
          />
          <input
            ref={folderInputRef}
            type="file"
            accept=".xlsx,.xls,.csv"
            multiple
            className="hidden"
            onChange={handleImportPlanilhaFios}
            {...(FOLDER_INPUT_ATTRS as React.InputHTMLAttributes<HTMLInputElement>)}
          />
          <button
            type="button"
            disabled={importingPlanilhas}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-blue-300 bg-blue-50 px-3.5 py-2 text-sm font-semibold text-blue-950 hover:bg-blue-100 disabled:opacity-60 whitespace-nowrap"
          >
            <FileSpreadsheet className="h-4 w-4" />
            <span>
              {importingPlanilhas ? importProgress || 'Lendo...' : 'Importar Planilha(s)'}
            </span>
          </button>
          <button
            type="button"
            disabled={importingPlanilhas}
            onClick={() => folderInputRef.current?.click()}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-blue-200 bg-white px-3.5 py-2 text-sm font-semibold text-blue-900 hover:bg-blue-50 disabled:opacity-60 whitespace-nowrap"
            title="Importar pasta inteira de planilhas Excel para vincular fios por CPF/Selo"
          >
            <FolderUp className="h-4 w-4" />
            <span>Pasta Excel</span>
          </button>
          <button
            type="button"
            onClick={handleOpenLogModal}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-blue-900 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            <span>Registrar Medição Real</span>
          </button>
          <button
            type="button"
            onClick={() => {
              exportarRelatorioFiosExcel(history, formula);
              onToast('Planilha de análise e calibração de fios baixada.', 'ok');
            }}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-emerald-300 bg-emerald-50 px-3.5 py-2 text-sm font-semibold text-emerald-900 hover:bg-emerald-100 whitespace-nowrap"
          >
            <Download className="h-4 w-4" />
            <span>XLSX</span>
          </button>
          <button
            type="button"
            onClick={() => {
              exportarRelatorioFiosPdf(history, formula);
              onToast('Relatório PDF comparativo de fios baixado.', 'ok');
            }}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
          >
            <FileText className="h-4 w-4" />
            <span>PDF</span>
          </button>
        </div>
      </div>

      {/* Resumo de Resultado */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">
            Cabo 1,5 mm² (Iluminação)
          </p>
          <p className="mt-2 font-mono text-2xl font-bold text-slate-950 tabular-nums">
            {calc.calibrado15.toFixed(1)} m
          </p>
          <p className="mt-1 font-mono text-xs text-slate-500 tabular-nums">
            {inicialAtivo ? `Inicial: ${inicialAtivo.m15.toFixed(1)} m · ` : ''}
            Teórico: {calc.teorico15.toFixed(1)} m · K={formula.k15.toFixed(3)}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">
            Cabo 2,5 mm² (Tomadas)
          </p>
          <p className="mt-2 font-mono text-2xl font-bold text-slate-950 tabular-nums">
            {calc.calibrado25.toFixed(1)} m
          </p>
          <p className="mt-1 font-mono text-xs text-slate-500 tabular-nums">
            {inicialAtivo ? `Inicial: ${inicialAtivo.m25.toFixed(1)} m · ` : ''}
            Teórico: {calc.teorico25.toFixed(1)} m · K={formula.k25.toFixed(3)}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">
            Cabo 4,0/6,0 mm² (Chuveiro)
          </p>
          <p className="mt-2 font-mono text-2xl font-bold text-slate-950 tabular-nums">
            {calc.calibrado40.toFixed(1)} m
          </p>
          <p className="mt-1 font-mono text-xs text-slate-500 tabular-nums">
            {inicialAtivo ? `Inicial: ${inicialAtivo.m40.toFixed(1)} m · ` : ''}
            Teórico: {calc.teorico40.toFixed(1)} m · K={formula.k40.toFixed(3)}
          </p>
        </div>
        <div className="rounded-xl border border-blue-200 bg-blue-950 p-5 text-white">
          <p className="text-xs font-medium text-blue-200">
            Total Calibrado ({calc.totaisGeometricos.areaTotalM2.toFixed(1)} m²)
          </p>
          <p className="mt-2 font-mono text-2xl font-bold tabular-nums">
            {calc.calibradoTotal.toFixed(1)} m
          </p>
          <p className="mt-1 font-mono text-xs text-blue-200 tabular-nums">
            {inicialAtivo
              ? `Inicial: ${inicialAtivo.totalM.toFixed(1)} m · `
              : ''}
            Custo est.: {formatCurrencyBRL(calc.custoCalibrado)}
          </p>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 rounded-lg bg-slate-100 p-1">
          {[
            { id: 'calculadora', label: 'Cálculo pelo Croqui', icon: Calculator },
            {
              id: 'historico',
              label: `Histórico & Calibração (${history.length})`,
              icon: CheckCircle2,
            },
            { id: 'parametros', label: 'Fórmula & Fatores', icon: SlidersHorizontal },
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() =>
                setTab(item.id as 'calculadora' | 'historico' | 'parametros')
              }
              className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                tab === item.id
                  ? 'bg-white text-blue-950 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <item.icon className="h-3.5 w-3.5" />
              <span>{item.label}</span>
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 text-xs text-slate-600">
          <span>Origem do croqui:</span>
          <select
            value={selectedUnitId}
            onChange={(e) => {
              setSelectedUnitId(e.target.value);
              setImportedPlanilha(null);
            }}
            className="min-h-[36px] rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-800"
          >
            <option value="manual">Croqui avulso (editar aqui)</option>
            {units.map((u) => (
              <option key={u.id} value={u.id}>
                {getSeloUhDisplay(u)} — {u.cabecalho.proprietario}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Tab 1: Calculadora pelo Croqui */}
      {tab === 'calculadora' && (
        <div className="space-y-4">
          {isDefaultCroqui && (
            <div className="flex items-start gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs leading-relaxed text-amber-950">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
              <div>
                <strong className="font-semibold">
                  Atenção — origem dos valores ({calc.calibradoTotal.toFixed(1)} m):
                </strong>{' '}
                Esta UH ainda está com os <strong>6 cômodos padrão (40,4 m²)</strong>{' '}
                gravados antes da leitura automática de áreas do PDF (Sala 11,20 m²,
                Quartos 8,96 e 8,40 m², Cozinha 5,72 m², Banheiro 2,80 m² e Área de
                Serviço 3,30 m²). Como ainda há{' '}
                <strong>{history.length} medição(ões)</strong> de calibração (
                <span className="font-mono">K={formula.k15.toFixed(3)}</span>), o
                Total Calibrado está igual ao Teórico. Reimporte o PDF desta UH em{' '}
                <strong>Morar Bem PE</strong> para carregar as áreas reais do laudo.
              </div>
            </div>
          )}

          {/* Comparativo Quantitativo Inicial (Planilha / Laudo) × Total Calibrado */}
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Comparativo: Quantitativo Inicial × Total Calibrado
                </h2>
                <p className="mt-0.5 text-xs text-slate-600">
                  {inicialAtivo
                    ? `Origem inicial: ${inicialAtivo.origemLabel}${inicialAtivo.remocaoM > 0 ? ` · Remoção de cabos no laudo (104792): ${inicialAtivo.remocaoM.toFixed(2)} m` : ''}`
                    : 'Nenhum cabo elétrico encontrado nos itens desta UH. Clique em "Importar Planilha (.xlsx)" para comparar com o quantitativo inicial da planilha.'}
                </p>
              </div>
              {(importedPlanilha || selectedUnit?.fiosPlanilha) && (
                <button
                  type="button"
                  onClick={() => {
                    setImportedPlanilha(null);
                    if (selectedUnit?.fiosPlanilha && onUpdateUnits) {
                      onUpdateUnits(
                        units.map((u) =>
                          u.id === selectedUnit.id
                            ? { ...u, fiosPlanilha: undefined }
                            : u
                        )
                      );
                    }
                  }}
                  className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50"
                >
                  <X className="h-3.5 w-3.5" />
                  <span>Limpar planilha</span>
                </button>
              )}
            </div>

            {inicialAtivo ? (
              <div className="mt-4 grid gap-4 lg:grid-cols-5">
                <div className="overflow-x-auto lg:col-span-3">
                  <table className="w-full min-w-[520px] border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-900 text-left text-white">
                        <th className="px-3 py-2.5">Bitola / Item</th>
                        <th className="px-3 py-2.5 text-right">Inicial (Plan./Laudo)</th>
                        <th className="px-3 py-2.5 text-right">Teórico (Croqui)</th>
                        <th className="px-3 py-2.5 text-right">Total Calibrado</th>
                        <th className="px-3 py-2.5 text-right">Diferença (Cal. − Ini.)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {[
                        {
                          label: 'Cabo 1,5 mm² (91924)',
                          ini: inicialAtivo.m15,
                          teo: calc.teorico15,
                          cal: calc.calibrado15,
                        },
                        {
                          label: 'Cabo 2,5 mm² (91926)',
                          ini: inicialAtivo.m25,
                          teo: calc.teorico25,
                          cal: calc.calibrado25,
                        },
                        {
                          label: 'Cabo 4,0/6,0 mm² (91928)',
                          ini: inicialAtivo.m40,
                          teo: calc.teorico40,
                          cal: calc.calibrado40,
                        },
                      ].map((row) => {
                        const diff = row.cal - row.ini;
                        const pct = row.ini > 0 ? (diff / row.ini) * 100 : null;
                        return (
                          <tr key={row.label} className="hover:bg-slate-50">
                            <td className="px-3 py-2 font-medium text-slate-900">
                              {row.label}
                            </td>
                            <td className="px-3 py-2 text-right font-mono font-semibold text-slate-900 tabular-nums">
                              {row.ini.toFixed(2)} m
                            </td>
                            <td className="px-3 py-2 text-right font-mono text-slate-600 tabular-nums">
                              {row.teo.toFixed(1)} m
                            </td>
                            <td className="px-3 py-2 text-right font-mono font-semibold text-blue-900 tabular-nums">
                              {row.cal.toFixed(1)} m
                            </td>
                            <td
                              className={`px-3 py-2 text-right font-mono font-semibold tabular-nums ${
                                Math.abs(diff) <= 5
                                  ? 'text-emerald-800'
                                  : diff > 0
                                    ? 'text-amber-800'
                                    : 'text-blue-800'
                              }`}
                            >
                              {diff >= 0 ? `+${diff.toFixed(1)}` : diff.toFixed(1)} m
                              {pct !== null
                                ? ` (${pct >= 0 ? '+' : ''}${pct.toFixed(0)}%)`
                                : ''}
                            </td>
                          </tr>
                        );
                      })}
                      <tr className="bg-slate-100 font-semibold">
                        <td className="px-3 py-2.5 text-slate-950">TOTAL DE CABOS</td>
                        <td className="px-3 py-2.5 text-right font-mono text-slate-950 tabular-nums">
                          {inicialAtivo.totalM.toFixed(2)} m
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono text-slate-800 tabular-nums">
                          {calc.teoricoTotal.toFixed(1)} m
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono text-blue-950 tabular-nums">
                          {calc.calibradoTotal.toFixed(1)} m
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono text-slate-900 tabular-nums">
                          {(() => {
                            const d = calc.calibradoTotal - inicialAtivo.totalM;
                            const p =
                              inicialAtivo.totalM > 0
                                ? (d / inicialAtivo.totalM) * 100
                                : 0;
                            return `${d >= 0 ? '+' : ''}${d.toFixed(1)} m (${p >= 0 ? '+' : ''}${p.toFixed(0)}%)`;
                          })()}
                        </td>
                      </tr>
                      <tr className="bg-blue-50/60">
                        <td className="px-3 py-2.5 font-semibold text-blue-950">
                          CUSTO ESTIMADO (R$)
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono font-semibold text-slate-900 tabular-nums">
                          {formatCurrencyBRL(inicialAtivo.custoTotal)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono text-slate-700 tabular-nums">
                          {formatCurrencyBRL(calc.custoTeorico)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono font-semibold text-blue-950 tabular-nums">
                          {formatCurrencyBRL(calc.custoCalibrado)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono font-semibold text-slate-900 tabular-nums">
                          {(() => {
                            const dc = calc.custoCalibrado - inicialAtivo.custoTotal;
                            return `${dc >= 0 ? '+' : ''}${formatCurrencyBRL(dc)}`;
                          })()}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                <div className="h-52 lg:col-span-2">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={comparativoData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                      <YAxis tick={{ fontSize: 10 }} />
                      <Tooltip />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                      <Bar
                        dataKey="Inicial"
                        name="Inicial (m)"
                        fill="#059669"
                        radius={[3, 3, 0, 0]}
                      />
                      <Bar
                        dataKey="Teorico"
                        name="Teórico (m)"
                        fill="#94a3b8"
                        radius={[3, 3, 0, 0]}
                      />
                      <Bar
                        dataKey="Calibrado"
                        name="Calibrado (m)"
                        fill="#1e3a8a"
                        radius={[3, 3, 0, 0]}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            ) : (
              <div className="mt-3 rounded-lg border border-dashed border-slate-300 bg-slate-50 px-4 py-4 text-xs text-slate-600">
                Envie a planilha Excel (ex.: <span className="font-mono">QAC_UO2_LE_...xlsx</span> ou{' '}
                <span className="font-mono">OTIMIZADOR_*.xlsx</span>) pelo botão{' '}
                <strong>Importar Planilha (.xlsx)</strong> ou reimporte o PDF da UH em{' '}
                <strong>Morar Bem PE</strong> para comparar automaticamente os metros de cabo
                iniciais com o Total Calibrado.
              </div>
            )}
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4 text-xs leading-relaxed text-slate-600">
            <strong className="text-slate-900">Fórmula aplicada:</strong> Para cada
            cômodo, calcula-se o trecho horizontal (distância ao QDC + fração do
            perímetro × fator de rota {formula.fatorRotaHorizontal.toFixed(2)}), soma-se
            as subidas/descidas verticais pelo pé-direito, multiplica-se pelo nº de
            condutores (fase, neutro, retorno/terra), adiciona-se folgas nas caixas (
            {formula.folgaPontoM.toFixed(2)} m/ponto), reserva do QDC (
            {formula.reservaQdcM.toFixed(2)} m/circuito), perda de{' '}
            {formula.fatorPerdaPct}% e aplica-se a calibração histórica{' '}
            <span className="font-mono text-slate-900">
              M_cal = M_teo × K + b
            </span>
            .
          </div>

          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full min-w-[920px] border-collapse text-xs">
              <thead>
                <tr className="bg-blue-950 text-left text-white">
                  <th className="px-3 py-3">Cômodo (Croqui)</th>
                  <th className="px-2 py-3 text-right">L × C (m)</th>
                  <th className="px-2 py-3 text-right">Área m²</th>
                  <th className="px-2 py-3 text-center">Luz</th>
                  <th className="px-2 py-3 text-center">Int.</th>
                  <th className="px-2 py-3 text-center">TUG 10A</th>
                  <th className="px-2 py-3 text-center">TUE 20A</th>
                  <th className="px-2 py-3 text-center">Chuv.</th>
                  <th className="px-2 py-3 text-right">QDC (m)</th>
                  <th className="bg-slate-800 px-3 py-3 text-right">1,5 mm²</th>
                  <th className="bg-slate-800 px-3 py-3 text-right">2,5 mm²</th>
                  <th className="bg-slate-800 px-3 py-3 text-right">4,0 mm²</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {activeRooms.map((amb, i) => {
                  const det = calc.detalhesComodos[i];
                  const editable = !selectedUnit;
                  return (
                    <tr key={amb.id} className="hover:bg-slate-50">
                      <td className="px-3 py-2 font-medium text-slate-900">
                        {amb.nome}
                      </td>
                      <td className="px-2 py-2 text-right font-mono tabular-nums">
                        {editable ? (
                          <div className="inline-flex items-center gap-1">
                            <input
                              type="number"
                              step="0.1"
                              value={amb.largura}
                              onChange={(e) =>
                                updateManualRoom(amb.id, {
                                  largura: Number.parseFloat(e.target.value) || 0.5,
                                })
                              }
                              className="w-14 rounded border border-slate-300 px-1 py-0.5 text-right"
                            />
                            <span>×</span>
                            <input
                              type="number"
                              step="0.1"
                              value={amb.comprimento}
                              onChange={(e) =>
                                updateManualRoom(amb.id, {
                                  comprimento:
                                    Number.parseFloat(e.target.value) || 0.5,
                                })
                              }
                              className="w-14 rounded border border-slate-300 px-1 py-0.5 text-right"
                            />
                          </div>
                        ) : (
                          `${amb.largura.toFixed(1)}×${amb.comprimento.toFixed(1)}`
                        )}
                      </td>
                      <td className="px-2 py-2 text-right font-mono font-semibold text-blue-900 tabular-nums">
                        {det.areaM2.toFixed(2)}
                      </td>
                      <td className="px-2 py-2 text-center">
                        {editable ? (
                          <input
                            type="number"
                            min="0"
                            value={amb.pontosLuz}
                            onChange={(e) =>
                              updateManualRoom(amb.id, {
                                pontosLuz: Number.parseInt(e.target.value, 10) || 0,
                              })
                            }
                            className="w-12 rounded border border-slate-300 px-1 py-0.5 text-center font-mono"
                          />
                        ) : (
                          amb.pontosLuz
                        )}
                      </td>
                      <td className="px-2 py-2 text-center">
                        {editable ? (
                          <input
                            type="number"
                            min="0"
                            value={amb.interruptores}
                            onChange={(e) =>
                              updateManualRoom(amb.id, {
                                interruptores:
                                  Number.parseInt(e.target.value, 10) || 0,
                              })
                            }
                            className="w-12 rounded border border-slate-300 px-1 py-0.5 text-center font-mono"
                          />
                        ) : (
                          amb.interruptores
                        )}
                      </td>
                      <td className="px-2 py-2 text-center">
                        {editable ? (
                          <input
                            type="number"
                            min="0"
                            value={amb.tomadas10a}
                            onChange={(e) =>
                              updateManualRoom(amb.id, {
                                tomadas10a:
                                  Number.parseInt(e.target.value, 10) || 0,
                              })
                            }
                            className="w-12 rounded border border-slate-300 px-1 py-0.5 text-center font-mono"
                          />
                        ) : (
                          amb.tomadas10a
                        )}
                      </td>
                      <td className="px-2 py-2 text-center">
                        {editable ? (
                          <input
                            type="number"
                            min="0"
                            value={amb.tomadas20a}
                            onChange={(e) =>
                              updateManualRoom(amb.id, {
                                tomadas20a:
                                  Number.parseInt(e.target.value, 10) || 0,
                              })
                            }
                            className="w-12 rounded border border-slate-300 px-1 py-0.5 text-center font-mono"
                          />
                        ) : (
                          amb.tomadas20a
                        )}
                      </td>
                      <td className="px-2 py-2 text-center">
                        {editable ? (
                          <input
                            type="number"
                            min="0"
                            value={amb.pontoChuveiro}
                            onChange={(e) =>
                              updateManualRoom(amb.id, {
                                pontoChuveiro:
                                  Number.parseInt(e.target.value, 10) || 0,
                              })
                            }
                            className="w-12 rounded border border-slate-300 px-1 py-0.5 text-center font-mono"
                          />
                        ) : (
                          amb.pontoChuveiro
                        )}
                      </td>
                      <td className="px-2 py-2 text-right">
                        {editable ? (
                          <input
                            type="number"
                            step="0.1"
                            min="0.5"
                            value={amb.distanciaQdcM}
                            onChange={(e) =>
                              updateManualRoom(amb.id, {
                                distanciaQdcM:
                                  Number.parseFloat(e.target.value) || 1,
                              })
                            }
                            className="w-14 rounded border border-slate-300 px-1 py-0.5 text-right font-mono"
                          />
                        ) : (
                          amb.distanciaQdcM.toFixed(1)
                        )}
                      </td>
                      <td className="bg-slate-50 px-3 py-2 text-right font-mono font-semibold text-slate-900 tabular-nums">
                        {det.m15.toFixed(1)} m
                      </td>
                      <td className="bg-slate-50 px-3 py-2 text-right font-mono font-semibold text-slate-900 tabular-nums">
                        {det.m25.toFixed(1)} m
                      </td>
                      <td className="bg-slate-50 px-3 py-2 text-right font-mono font-semibold text-slate-900 tabular-nums">
                        {det.m40.toFixed(1)} m
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {selectedUnit && (
            <p className="text-xs text-slate-500">
              Editando diretamente pela UH do Morar Bem PE. Para alterar dimensões
              ou pontos desta UH, vá em <strong>Morar Bem PE → Croqui & Memória</strong>.
            </p>
          )}
        </div>
      )}

      {/* Tab 2: Histórico & Calibração */}
      {tab === 'historico' && (
        <div className="space-y-5">
          {/* Painel de Calibração Estatística */}
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Diagnóstico de Calibração ({calibration.amostrasValidas} amostra(s) válida(s))
                </h2>
                <p className="mt-0.5 text-xs text-slate-600">
                  {calibration.amostrasValidas > 0
                    ? `Erro médio orçado: ${calibration.erroMedioOrcadoGeralPct}% · Erro após calibração: ${calibration.erroMedioCalibradoGeralPct}% (redução de ${calibration.reducaoErroPct} p.p.)`
                    : 'Registre medições reais (orçado vs. executado) para calcular os fatores K e b ideais.'}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {history.length === 0 && (
                  <button
                    type="button"
                    onClick={handleLoadSamples}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <FlaskConical className="h-3.5 w-3.5" />
                    <span>Carregar exemplos de teste</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleApplyCalibration}
                  disabled={calibration.amostrasValidas === 0}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-emerald-700 px-4 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  <span>Aplicar Calibração à Fórmula</span>
                </button>
              </div>
            </div>

            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[700px] border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-left font-semibold text-slate-700">
                    <th className="px-3 py-2.5">Bitola</th>
                    <th className="px-3 py-2.5 text-center">Amostras</th>
                    <th className="px-3 py-2.5 text-right">K Sugerido</th>
                    <th className="px-3 py-2.5 text-right">Offset b (m)</th>
                    <th className="px-3 py-2.5 text-right">Erro Orçado</th>
                    <th className="px-3 py-2.5 text-right">Erro Teórico</th>
                    <th className="px-3 py-2.5 text-right">Erro Calibrado</th>
                    <th className="px-3 py-2.5 text-right">R²</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {calibration.gauges.map((g) => (
                    <tr key={g.gauge}>
                      <td className="px-3 py-2.5 font-semibold text-slate-900">
                        {g.label}
                      </td>
                      <td className="px-3 py-2.5 text-center font-mono tabular-nums">
                        {g.count}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono font-semibold text-blue-900 tabular-nums">
                        {g.suggestedK.toFixed(3)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                        {g.suggestedB >= 0 ? `+${g.suggestedB.toFixed(1)}` : g.suggestedB.toFixed(1)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono text-red-700 tabular-nums">
                        {g.mapeOrcadoPct.toFixed(1)}%
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono text-amber-700 tabular-nums">
                        {g.mapeTeoricoPct.toFixed(1)}%
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono font-semibold text-emerald-800 tabular-nums">
                        {g.mapeCalibradoPct.toFixed(1)}%
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                        {g.r2.toFixed(3)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {chartData.length > 0 && (
            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <h3 className="text-sm font-semibold text-slate-900">
                Comparativo por Obra (metros totais)
              </h3>
              <div className="mt-4 h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <Bar dataKey="Orcado" name="Orçado (m)" fill="#94a3b8" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="Calibrado" name="Fórmula Calibrada (m)" fill="#1e3a8a" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="Executado" name="Executado Real (m)" fill="#059669" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}

          {/* Tabela de Histórico */}
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full min-w-[880px] border-collapse text-xs">
              <thead>
                <tr className="bg-slate-900 text-left text-white">
                  <th className="px-3 py-3">UH / Selo</th>
                  <th className="px-3 py-3">Data</th>
                  <th className="px-3 py-3">Núcleo</th>
                  <th className="px-2 py-3 text-right">Área m²</th>
                  <th className="px-2 py-3 text-right">Orçado Total</th>
                  <th className="px-2 py-3 text-right">Calibrado</th>
                  <th className="px-2 py-3 text-right">Executado Real</th>
                  <th className="px-2 py-3 text-right">Desvio Orç.</th>
                  <th className="px-2 py-3 text-right">Desvio Cal.</th>
                  <th className="px-2 py-3 text-center">Ação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {history.length === 0 ? (
                  <tr>
                    <td
                      colSpan={10}
                      className="px-4 py-10 text-center text-sm text-slate-500"
                    >
                      Nenhuma medição histórica registrada ainda.
                    </td>
                  </tr>
                ) : (
                  history.map((m) => {
                    const orc = m.orcado15 + m.orcado25 + m.orcado40;
                    const exec = m.executado15 + m.executado25 + m.executado40;
                    const cal =
                      Math.max(0, m.teorico15 * formula.k15 + formula.b15) +
                      Math.max(0, m.teorico25 * formula.k25 + formula.b25) +
                      Math.max(0, m.teorico40 * formula.k40 + formula.b40);
                    const dOrc = orc > 0 ? ((exec - orc) / orc) * 100 : 0;
                    const dCal = cal > 0 ? ((exec - cal) / cal) * 100 : 0;
                    return (
                      <tr key={m.id} className="hover:bg-slate-50">
                        <td className="px-3 py-2.5 font-mono font-semibold text-blue-950">
                          {m.seloUh}
                          {m.isSample && (
                            <span className="ml-1.5 text-[10px] font-sans font-normal text-amber-700">
                              (exemplo)
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2.5 font-mono text-slate-600">
                          {m.data}
                        </td>
                        <td className="px-3 py-2.5 text-slate-700">{m.nucleo}</td>
                        <td className="px-2 py-2.5 text-right font-mono tabular-nums">
                          {m.areaTotalM2.toFixed(1)}
                        </td>
                        <td className="px-2 py-2.5 text-right font-mono tabular-nums">
                          {orc.toFixed(1)} m
                        </td>
                        <td className="px-2 py-2.5 text-right font-mono font-semibold text-blue-900 tabular-nums">
                          {cal.toFixed(1)} m
                        </td>
                        <td className="px-2 py-2.5 text-right font-mono font-semibold text-slate-900 tabular-nums">
                          {exec.toFixed(1)} m
                        </td>
                        <td
                          className={`px-2 py-2.5 text-right font-mono font-semibold tabular-nums ${
                            Math.abs(dOrc) > 15 ? 'text-red-700' : 'text-slate-700'
                          }`}
                        >
                          {dOrc >= 0 ? `+${dOrc.toFixed(1)}%` : `${dOrc.toFixed(1)}%`}
                        </td>
                        <td
                          className={`px-2 py-2.5 text-right font-mono font-semibold tabular-nums ${
                            Math.abs(dCal) <= 10 ? 'text-emerald-800' : 'text-amber-800'
                          }`}
                        >
                          {dCal >= 0 ? `+${dCal.toFixed(1)}%` : `${dCal.toFixed(1)}%`}
                        </td>
                        <td className="px-2 py-2.5 text-center">
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(m)}
                            className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-700"
                            aria-label="Excluir medição"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab 3: Parâmetros da Fórmula */}
      {tab === 'parametros' && (
        <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-6">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Parâmetros de Engenharia & Coeficientes Calibrados
              </h2>
              <p className="text-xs text-slate-500">
                {formula.ultimaCalibracao
                  ? `Última calibração automática: ${new Date(formula.ultimaCalibracao).toLocaleString('pt-BR')}`
                  : 'Usando parâmetros padrão NBR 5410 / obra habitacional PE'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                onChangeFormula({ ...DEFAULT_WIRE_FORMULA });
                onToast('Fórmula restaurada para os parâmetros padrão.', 'info');
              }}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Restaurar padrão</span>
            </button>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[
              { key: 'fatorRotaHorizontal', label: 'Fator de rota horizontal (eletroduto)', step: '0.01' },
              { key: 'fatorPerimetroComodo', label: 'Fração do perímetro percorrida', step: '0.05' },
              { key: 'fatorPerdaPct', label: 'Perda e desperdício (%)', step: '0.5' },
              { key: 'folgaPontoM', label: 'Folga por caixa/ponto (m)', step: '0.05' },
              { key: 'reservaQdcM', label: 'Reserva técnica QDC/circuito (m)', step: '0.1' },
              { key: 'condutoresIluminacao', label: 'Condutores médios iluminação', step: '0.1' },
              { key: 'condutoresTomada', label: 'Condutores por tomada (F+N+T)', step: '0.5' },
              { key: 'condutoresChuveiro', label: 'Condutores chuveiro (F+N+T)', step: '0.5' },
              { key: 'precoMetro15', label: 'Preço cabo 1,5 mm² (R$/m)', step: '0.1' },
              { key: 'precoMetro25', label: 'Preço cabo 2,5 mm² (R$/m)', step: '0.1' },
              { key: 'precoMetro40', label: 'Preço cabo 4,0/6,0 mm² (R$/m)', step: '0.1' },
            ].map((field) => (
              <label
                key={field.key}
                className="text-xs font-medium text-slate-700"
              >
                {field.label}
                <input
                  type="number"
                  step={field.step}
                  value={formula[field.key as keyof WireFormulaParams] as number}
                  onChange={(e) =>
                    onChangeFormula({
                      ...formula,
                      [field.key]: Number.parseFloat(e.target.value) || 0,
                    })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums"
                />
              </label>
            ))}
          </div>

          <div className="border-t border-slate-200 pt-5">
            <h3 className="text-sm font-semibold text-slate-900">
              Ajuste Linear Calibrado (M_cal = M_teo × K + b)
            </h3>
            <div className="mt-3 grid gap-4 sm:grid-cols-3">
              {[
                { label: '1,5 mm²', kKey: 'k15', bKey: 'b15' },
                { label: '2,5 mm²', kKey: 'k25', bKey: 'b25' },
                { label: '4,0/6,0 mm²', kKey: 'k40', bKey: 'b40' },
              ].map((g) => (
                <div
                  key={g.label}
                  className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 space-y-2"
                >
                  <p className="text-xs font-semibold text-slate-800">{g.label}</p>
                  <div className="grid grid-cols-2 gap-2">
                    <label className="text-[11px] text-slate-600">
                      Fator K
                      <input
                        type="number"
                        step="0.01"
                        value={formula[g.kKey as keyof WireFormulaParams] as number}
                        onChange={(e) =>
                          onChangeFormula({
                            ...formula,
                            [g.kKey]: Number.parseFloat(e.target.value) || 1,
                          })
                        }
                        className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1 font-mono text-xs tabular-nums"
                      />
                    </label>
                    <label className="text-[11px] text-slate-600">
                      Offset b (m)
                      <input
                        type="number"
                        step="0.5"
                        value={formula[g.bKey as keyof WireFormulaParams] as number}
                        onChange={(e) =>
                          onChangeFormula({
                            ...formula,
                            [g.bKey]: Number.parseFloat(e.target.value) || 0,
                          })
                        }
                        className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1 font-mono text-xs tabular-nums"
                      />
                    </label>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Modal Registrar Medição Real */}
      {logModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[2px]">
          <form
            onSubmit={handleSaveMeasurement}
            className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-xl border border-slate-200 bg-white p-6 shadow-xl"
          >
            <h3 className="text-lg font-semibold text-slate-900">
              Registrar Medição Real de Fios (para calibração)
            </h3>
            <p className="mt-1 text-xs text-slate-500">
              O quantitativo teórico atual ({calc.teorico15.toFixed(1)} /{' '}
              {calc.teorico25.toFixed(1)} / {calc.teorico40.toFixed(1)} m) será
              salvo junto com o orçado e o executado real.
            </p>

            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <label className="text-xs font-medium text-slate-700">
                UH / Selo
                <input
                  required
                  value={draftMeasurement.seloUh}
                  onChange={(e) =>
                    setDraftMeasurement({ ...draftMeasurement, seloUh: e.target.value })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </label>
              <label className="text-xs font-medium text-slate-700">
                Data
                <input
                  type="date"
                  value={draftMeasurement.data}
                  onChange={(e) =>
                    setDraftMeasurement({ ...draftMeasurement, data: e.target.value })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </label>
              <label className="text-xs font-medium text-slate-700">
                Núcleo / Poligonal
                <input
                  value={draftMeasurement.nucleo}
                  onChange={(e) =>
                    setDraftMeasurement({ ...draftMeasurement, nucleo: e.target.value })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </label>
              <label className="text-xs font-medium text-slate-700">
                Município
                <input
                  value={draftMeasurement.municipio}
                  onChange={(e) =>
                    setDraftMeasurement({
                      ...draftMeasurement,
                      municipio: e.target.value.toUpperCase(),
                    })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </label>
            </div>

            <div className="mt-4 grid grid-cols-3 gap-3 border-t border-slate-100 pt-4">
              <p className="col-span-3 text-xs font-semibold text-slate-700">
                Orçado Inicial (metros)
              </p>
              <label className="text-xs text-slate-600">
                1,5 mm²
                <input
                  type="number"
                  step="0.1"
                  value={draftMeasurement.orcado15}
                  onChange={(e) =>
                    setDraftMeasurement({
                      ...draftMeasurement,
                      orcado15: Number.parseFloat(e.target.value) || 0,
                    })
                  }
                  className="mt-1 w-full rounded border border-slate-300 px-2 py-1.5 font-mono text-sm"
                />
              </label>
              <label className="text-xs text-slate-600">
                2,5 mm²
                <input
                  type="number"
                  step="0.1"
                  value={draftMeasurement.orcado25}
                  onChange={(e) =>
                    setDraftMeasurement({
                      ...draftMeasurement,
                      orcado25: Number.parseFloat(e.target.value) || 0,
                    })
                  }
                  className="mt-1 w-full rounded border border-slate-300 px-2 py-1.5 font-mono text-sm"
                />
              </label>
              <label className="text-xs text-slate-600">
                4,0/6,0 mm²
                <input
                  type="number"
                  step="0.1"
                  value={draftMeasurement.orcado40}
                  onChange={(e) =>
                    setDraftMeasurement({
                      ...draftMeasurement,
                      orcado40: Number.parseFloat(e.target.value) || 0,
                    })
                  }
                  className="mt-1 w-full rounded border border-slate-300 px-2 py-1.5 font-mono text-sm"
                />
              </label>
            </div>

            <div className="mt-4 grid grid-cols-3 gap-3">
              <p className="col-span-3 text-xs font-semibold text-emerald-800">
                Executado Real Medido em Obra (metros)
              </p>
              <label className="text-xs text-slate-600">
                1,5 mm²
                <input
                  type="number"
                  step="0.1"
                  required
                  value={draftMeasurement.executado15}
                  onChange={(e) =>
                    setDraftMeasurement({
                      ...draftMeasurement,
                      executado15: Number.parseFloat(e.target.value) || 0,
                    })
                  }
                  className="mt-1 w-full rounded border border-emerald-300 px-2 py-1.5 font-mono text-sm"
                />
              </label>
              <label className="text-xs text-slate-600">
                2,5 mm²
                <input
                  type="number"
                  step="0.1"
                  required
                  value={draftMeasurement.executado25}
                  onChange={(e) =>
                    setDraftMeasurement({
                      ...draftMeasurement,
                      executado25: Number.parseFloat(e.target.value) || 0,
                    })
                  }
                  className="mt-1 w-full rounded border border-emerald-300 px-2 py-1.5 font-mono text-sm"
                />
              </label>
              <label className="text-xs text-slate-600">
                4,0/6,0 mm²
                <input
                  type="number"
                  step="0.1"
                  required
                  value={draftMeasurement.executado40}
                  onChange={(e) =>
                    setDraftMeasurement({
                      ...draftMeasurement,
                      executado40: Number.parseFloat(e.target.value) || 0,
                    })
                  }
                  className="mt-1 w-full rounded border border-emerald-300 px-2 py-1.5 font-mono text-sm"
                />
              </label>
            </div>

            <label className="mt-4 block text-xs font-medium text-slate-700">
              Observação (emendas, desvios de eletroduto, reforma parcial)
              <input
                value={draftMeasurement.observacao}
                onChange={(e) =>
                  setDraftMeasurement({
                    ...draftMeasurement,
                    observacao: e.target.value,
                  })
                }
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </label>

            <div className="mt-6 flex justify-end gap-3 border-t border-slate-200 pt-4">
              <button
                type="button"
                onClick={() => setLogModalOpen(false)}
                className="min-h-[40px] rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="min-h-[40px] rounded-lg bg-blue-900 px-5 py-2 text-sm font-semibold text-white hover:bg-blue-800"
              >
                Salvar Medição
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Remover medição do histórico?"
        description={`Excluir a medição da UH "${deleteTarget?.seloUh}"?`}
        confirmLabel="Excluir"
        variant="danger"
        onConfirm={() => {
          if (deleteTarget) {
            onChangeHistory(history.filter((h) => h.id !== deleteTarget.id));
            onToast('Medição removida.', 'info');
          }
          setDeleteTarget(null);
        }}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};
