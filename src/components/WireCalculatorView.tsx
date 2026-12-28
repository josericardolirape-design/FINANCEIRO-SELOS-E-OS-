import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  FileSpreadsheet,
  FileText,
  FlaskConical,
  FolderUp,
  Pencil,
  Plus,
  RotateCcw,
  Save,
  SlidersHorizontal,
  Trash2,
  AlertTriangle,
  X,
} from 'lucide-react';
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
import { FOLDER_INPUT_ATTRS, isExcelOrCsvFile } from '../lib/fileCollector';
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

  // Memórias e refinamentos recolhidos por padrão (clique para abrir!)
  const [showRoomMemory, setShowRoomMemory] = useState(false);
  const [showRefinement, setShowRefinement] = useState(false);

  const [editingCroqui, setEditingCroqui] = useState(false);
  const [unitDraftRooms, setUnitDraftRooms] = useState<RoomEnvironment[] | null>(
    null
  );
  const [editingMeasurementId, setEditingMeasurementId] = useState<
    string | null
  >(null);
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

  useEffect(() => {
    if (activeUnitId && units.some((u) => u.id === activeUnitId)) {
      setSelectedUnitId(activeUnitId);
      setEditingCroqui(false);
      setUnitDraftRooms(null);
    }
  }, [activeUnitId, units]);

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
      u.nomeArquivoPdf || u.osExcelSnapshot?.arquivo
    );

  const selectedUnit = useMemo(
    () =>
      selectedUnitId !== 'manual'
        ? units.find((u) => u.id === selectedUnitId) || null
        : null,
    [selectedUnitId, units]
  );

  const isEditingRooms = !selectedUnit || editingCroqui;
  const activeRooms = selectedUnit
    ? editingCroqui && unitDraftRooms
      ? unitDraftRooms
      : selectedUnit.ambientes
    : manualRooms;

  const isDefaultCroqui = useMemo(
    () => Boolean(selectedUnit) && ehCroquiPadrao(activeRooms),
    [selectedUnit, activeRooms]
  );

  const calc = useMemo(
    () => calcularFiosPorCroqui(activeRooms, formula),
    [activeRooms, formula]
  );

  const inicialFromLaudo = useMemo(() => {
    if (!selectedUnit) return null;
    if (selectedUnit.itens && selectedUnit.itens.length > 0) {
      return extrairQuantitativoFiosDosItens(
        selectedUnit.itens,
        formula,
        selectedUnit.nomeArquivoPdf,
        'pdf'
      );
    }
    if (
      selectedUnit.osExcelSnapshot?.itens &&
      selectedUnit.osExcelSnapshot.itens.length > 0
    ) {
      return extrairQuantitativoFiosDosItens(
        selectedUnit.osExcelSnapshot.itens,
        formula,
        selectedUnit.osExcelSnapshot.arquivo,
        'os_excel'
      );
    }
    return null;
  }, [selectedUnit, formula]);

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
    if (inicialFromPersistedPlanilha) return inicialFromPersistedPlanilha;
    if (inicialFromLaudo && inicialFromLaudo.origem !== 'nenhum') {
      return inicialFromLaudo;
    }
    return null;
  }, [importedPlanilha, inicialFromPersistedPlanilha, inicialFromLaudo]);

  const calibration = useMemo(
    () => analisarCalibracaoHistorica(history),
    [history]
  );

  const hasSampleRows = useMemo(
    () => history.some((m) => Boolean(m.isSample)),
    [history]
  );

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
        if (files.length === 1 && lastFoundRes) {
          onToast(
            `Planilha lida${matchedCount > 0 ? ' e vinculada à UH' : ''}: ${lastFoundRes.m15.toFixed(1)} m (1,5) · ${lastFoundRes.m25.toFixed(1)} m (2,5) · ${lastFoundRes.m40.toFixed(1)} m (4,0/6,0).`,
            'ok'
          );
        } else {
          onToast(
            `${foundWireCount} planilha(s) lida(s) · ${matchedCount} vinculada(s) às UHs${failedCount > 0 ? ` (${failedCount} erro)` : ''}.`,
            'ok'
          );
        }
      } else {
        onToast(
          'Nenhum item de cabo 1,5 / 2,5 / 4,0 mm² encontrado na seleção.',
          'info'
        );
      }
    } finally {
      setImportingPlanilhas(false);
      setImportProgress('');
    }
  };

  const updateActiveRoom = (id: string, patch: Partial<RoomEnvironment>) => {
    const updater = (prev: RoomEnvironment[]) =>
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
      });

    if (selectedUnit && editingCroqui) {
      setUnitDraftRooms((prev) => updater(prev || selectedUnit.ambientes));
    } else {
      setManualRooms(updater);
    }
  };

  const handleAddRoom = () => {
    const novo: RoomEnvironment = {
      id: uid('room'),
      nome: `Cômodo ${activeRooms.length + 1}`,
      largura: 3.0,
      comprimento: 3.0,
      peDireito: 2.7,
      ...recalcularMetricasAmbiente(3.0, 3.0, 2.7),
      ehBanheiro: false,
      pontosLuz: 1,
      interruptores: 1,
      tomadas10a: 2,
      tomadas20a: 0,
      pontoChuveiro: 0,
      distanciaQdcM: 5.0,
    };
    if (selectedUnit && editingCroqui) {
      setUnitDraftRooms((prev) => [...(prev || selectedUnit.ambientes), novo]);
    } else {
      setManualRooms((prev) => [...prev, novo]);
    }
  };

  const handleRemoveRoom = (id: string) => {
    if (activeRooms.length <= 1) {
      onToast('Mantenha pelo menos 1 cômodo no croqui.', 'info');
      return;
    }
    if (selectedUnit && editingCroqui) {
      setUnitDraftRooms((prev) =>
        (prev || selectedUnit.ambientes).filter((r) => r.id !== id)
      );
    } else {
      setManualRooms((prev) => prev.filter((r) => r.id !== id));
    }
  };

  const handleSaveUnitCroqui = () => {
    if (!selectedUnit || !unitDraftRooms || !onUpdateUnits) return;
    onUpdateUnits(
      units.map((u) =>
        u.id === selectedUnit.id
          ? {
              ...u,
              ambientes: unitDraftRooms,
              updatedAt: new Date().toISOString(),
            }
          : u
      )
    );
    setEditingCroqui(false);
    setUnitDraftRooms(null);
    onToast('Áreas e pontos do croqui salvos na UH.', 'ok');
  };

  const handleOpenLogModal = () => {
    setEditingMeasurementId(null);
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
      observacao: inicialAtivo ? `Ref.: ${inicialAtivo.origemLabel}` : '',
    });
    setLogModalOpen(true);
  };

  const handleOpenEditMeasurement = (m: WireMeasurement) => {
    setEditingMeasurementId(m.id);
    setDraftMeasurement({
      seloUh: m.seloUh,
      nucleo: m.nucleo,
      municipio: m.municipio,
      data: m.data,
      orcado15: m.orcado15,
      orcado25: m.orcado25,
      orcado40: m.orcado40,
      executado15: m.executado15,
      executado25: m.executado25,
      executado40: m.executado40,
      observacao: m.observacao || '',
    });
    setLogModalOpen(true);
  };

  const handleSaveMeasurement = (e: React.FormEvent) => {
    e.preventDefault();
    if (editingMeasurementId) {
      onChangeHistory(
        history.map((m) =>
          m.id === editingMeasurementId
            ? {
                ...m,
                seloUh: draftMeasurement.seloUh.trim() || m.seloUh,
                nucleo: draftMeasurement.nucleo.trim() || 'Geral',
                municipio:
                  draftMeasurement.municipio.trim().toUpperCase() || 'RECIFE',
                data: draftMeasurement.data,
                orcado15: Number(draftMeasurement.orcado15) || 0,
                orcado25: Number(draftMeasurement.orcado25) || 0,
                orcado40: Number(draftMeasurement.orcado40) || 0,
                executado15: Number(draftMeasurement.executado15) || 0,
                executado25: Number(draftMeasurement.executado25) || 0,
                executado40: Number(draftMeasurement.executado40) || 0,
                observacao: draftMeasurement.observacao.trim(),
                isSample: false,
                updatedAt: new Date().toISOString(),
              }
            : m
        )
      );
      setLogModalOpen(false);
      setEditingMeasurementId(null);
      onToast('Medição atualizada no histórico.', 'ok');
      return;
    }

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
      `Fórmula calibrada com ${calibration.amostrasValidas} medição(ões).`,
      'ok'
    );
  };

  const handleResetCalibration = () => {
    onChangeFormula({
      ...formula,
      k15: 1,
      b15: 0,
      k25: 1,
      b25: 0,
      k40: 1,
      b40: 0,
      ultimaCalibracao: undefined,
    });
    onToast('Fatores zerados (K=1,000 · b=0,0 m).', 'info');
  };

  return (
    <div className="space-y-5">
      {/* Hidden inputs */}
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

      {/* 1º Passo: PARÂMETRO GLOBAL + Ações rápidas */}
      <section className="rounded-2xl border border-[#E8DFD3] bg-white p-4 sm:p-5 space-y-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h2 className="text-base font-extrabold text-[#2D1B14]">
              Fios Elétricos · Parâmetro Global primeiro
            </h2>
            <p className="text-xs text-[#5E4B42]">
              Escolha o selo, ajuste a perda global ou aplique a calibração do histórico. A memória por cômodo e os fatores detalhados só abrem quando você clicar.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={importingPlanilhas}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-[#E0D3C3] bg-white px-3 text-xs font-semibold text-[#2D1B14] hover:bg-[#F7F1E8]"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              <span>{importingPlanilhas ? importProgress || 'Lendo...' : 'Importar XLSX'}</span>
            </button>
            <button
              type="button"
              disabled={importingPlanilhas}
              onClick={() => folderInputRef.current?.click()}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-[#E0D3C3] bg-white px-3 text-xs font-semibold text-[#2D1B14] hover:bg-[#F7F1E8]"
            >
              <FolderUp className="h-3.5 w-3.5" />
              <span>Pasta</span>
            </button>
            <button
              type="button"
              onClick={handleOpenLogModal}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-[#D94826] px-3.5 text-xs font-bold text-white hover:bg-[#BE3C1E]"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Registrar Medição</span>
            </button>
            <button
              type="button"
              onClick={() => {
                exportarRelatorioFiosExcel(history, formula);
                onToast('Relatório de fios XLSX exportado.', 'ok');
              }}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-[#BCE2C8] bg-[#EDF7F0] px-3 text-xs font-bold text-[#1F5A37] hover:bg-[#DDF0E3]"
            >
              <Download className="h-3.5 w-3.5" />
              <span>XLSX</span>
            </button>
            <button
              type="button"
              onClick={() => {
                exportarRelatorioFiosPdf(history, formula);
                onToast('Relatório PDF de fios exportado.', 'ok');
              }}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-[#2D1B14] px-3 text-xs font-bold text-white hover:bg-[#3F261C]"
            >
              <FileText className="h-3.5 w-3.5" />
              <span>PDF</span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 border-t border-[#EFE7DC] pt-3.5">
          <div className="flex items-center gap-2 text-xs">
            <span className="font-semibold text-[#5E4B42]">Selo:</span>
            <select
              value={selectedUnitId}
              onChange={(e) => {
                setSelectedUnitId(e.target.value);
                setImportedPlanilha(null);
                setEditingCroqui(false);
                setUnitDraftRooms(null);
              }}
              className="min-h-[36px] max-w-[260px] rounded-xl border border-[#E0D3C3] bg-[#FCF9F4] px-3 text-xs font-semibold text-[#2D1B14]"
            >
              <option value="manual">Croqui avulso</option>
              {units.map((u) => (
                <option key={u.id} value={u.id}>
                  {getSeloUhDisplay(u)} — {u.cabecalho.proprietario}
                </option>
              ))}
            </select>
          </div>

          <label className="flex items-center gap-2 text-xs text-[#5E4B42]">
            <span className="font-semibold">Perda global (%):</span>
            <input
              type="number"
              step="1"
              min="0"
              max="50"
              value={formula.fatorPerdaPct}
              onChange={(e) =>
                onChangeFormula({
                  ...formula,
                  fatorPerdaPct: Number.parseFloat(e.target.value) || 0,
                })
              }
              className="min-h-[36px] w-16 rounded-xl border border-[#E0D3C3] bg-white px-2 text-center font-mono text-xs font-bold text-[#2D1B14] tabular-nums"
            />
          </label>

          <button
            type="button"
            onClick={handleApplyCalibration}
            disabled={calibration.amostrasValidas === 0}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-[#2B7A4B] px-3.5 text-xs font-bold text-white hover:bg-[#21613B] disabled:opacity-45"
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
            <span>Aplicar calibração histórica ({calibration.amostrasValidas})</span>
          </button>

          <button
            type="button"
            onClick={handleResetCalibration}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-[#E0D3C3] bg-white px-3 text-xs font-semibold text-[#5E4B42] hover:bg-[#F7F1E8]"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Resetar K/b</span>
          </button>
        </div>
      </section>

      {isDefaultCroqui && (
        <div className="flex items-start gap-2.5 rounded-xl border border-[#F6DBA2] bg-[#FEF6E6] px-4 py-3 text-xs text-[#8A500B]">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            Este selo ainda está com os <strong>6 cômodos padrão (40,4 m²)</strong>. Clique em{' '}
            <strong>Ver memória por cômodo</strong> abaixo para ajustar as áreas ou reimporte o PDF na Biblioteca.
          </span>
        </div>
      )}

      {/* Tabela Direta de Decisão: Comparativo por Bitola (sem gráfico!) */}
      <section className="overflow-hidden rounded-2xl border border-[#E8DFD3] bg-white">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E8DFD3] px-4 py-3">
          <div>
            <h3 className="text-sm font-bold text-[#2D1B14]">
              Resultado da UH ({calc.totaisGeometricos.areaTotalM2.toFixed(1)} m²)
            </h3>
            <p className="text-[11px] text-[#857065]">
              {inicialAtivo
                ? `Comparando com: ${inicialAtivo.origemLabel}`
                : 'Sem planilha/laudo com cabos elétricos vinculado a esta UH.'}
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
              className="inline-flex items-center gap-1 rounded-lg border border-[#E0D3C3] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#5E4B42] hover:bg-[#F7F1E8]"
            >
              <X className="h-3 w-3" />
              Limpar planilha
            </button>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] border-collapse text-xs">
            <thead>
              <tr className="bg-[#2D1B14] text-left font-semibold text-[#F7F1E8]">
                <th className="px-3.5 py-2.5">Bitola</th>
                <th className="px-3 py-2.5 text-right">Orçado (m)</th>
                <th className="px-3 py-2.5 text-right">Teórico Croqui (m)</th>
                <th className="px-3 py-2.5 text-right bg-[#3F261C]">Calibrado (m)</th>
                <th className="px-3 py-2.5 text-right">Dif. (Cal. − Orç.)</th>
                <th className="px-3 py-2.5 text-right">K ativo</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EFE7DC]">
              {[
                {
                  label: '1,5 mm² (Iluminação)',
                  ini: inicialAtivo?.m15 ?? null,
                  teo: calc.teorico15,
                  cal: calc.calibrado15,
                  k: formula.k15,
                },
                {
                  label: '2,5 mm² (Tomadas)',
                  ini: inicialAtivo?.m25 ?? null,
                  teo: calc.teorico25,
                  cal: calc.calibrado25,
                  k: formula.k25,
                },
                {
                  label: '4,0/6,0 mm² (Chuveiro)',
                  ini: inicialAtivo?.m40 ?? null,
                  teo: calc.teorico40,
                  cal: calc.calibrado40,
                  k: formula.k40,
                },
              ].map((r, idx) => {
                const diff = r.ini !== null ? r.cal - r.ini : null;
                return (
                  <tr
                    key={r.label}
                    className={idx % 2 === 1 ? 'bg-[#FCF9F4]' : 'bg-white'}
                  >
                    <td className="px-3.5 py-2 font-bold text-[#2D1B14]">{r.label}</td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums text-[#5E4B42]">
                      {r.ini !== null ? r.ini.toFixed(1) : '—'}
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums text-[#5E4B42]">
                      {r.teo.toFixed(1)}
                    </td>
                    <td className="bg-[#FAF2E8] px-3 py-2 text-right font-mono font-bold tabular-nums text-[#2D1B14]">
                      {r.cal.toFixed(1)}
                    </td>
                    <td
                      className={`px-3 py-2 text-right font-mono font-semibold tabular-nums ${
                        diff === null
                          ? 'text-[#C8B9AA]'
                          : Math.abs(diff) <= 5
                            ? 'text-[#2B7A4B]'
                            : 'text-[#C97A16]'
                      }`}
                    >
                      {diff === null
                        ? '—'
                        : `${diff >= 0 ? '+' : ''}${diff.toFixed(1)} m`}
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums text-[#857065]">
                      {r.k.toFixed(3)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-[#2D1B14] bg-[#F5ECE2] font-mono font-bold text-[#2D1B14]">
                <td className="px-3.5 py-2.5 font-sans">TOTAL (R$ {formatCurrencyBRL(calc.custoCalibrado).replace('R$', '').trim()})</td>
                <td className="px-3 py-2.5 text-right tabular-nums">
                  {inicialAtivo ? inicialAtivo.totalM.toFixed(1) : '—'}
                </td>
                <td className="px-3 py-2.5 text-right tabular-nums">
                  {calc.teoricoTotal.toFixed(1)}
                </td>
                <td className="bg-[#EADCCB] px-3 py-2.5 text-right tabular-nums">
                  {calc.calibradoTotal.toFixed(1)}
                </td>
                <td className="px-3 py-2.5 text-right tabular-nums">
                  {inicialAtivo
                    ? `${calc.calibradoTotal - inicialAtivo.totalM >= 0 ? '+' : ''}${(
                        calc.calibradoTotal - inicialAtivo.totalM
                      ).toFixed(1)} m`
                    : '—'}
                </td>
                <td className="px-3 py-2.5 text-right text-[#857065]">—</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </section>

      {/* Botões de Divulgação Progressiva (Memória e Refinamento OCULTOS por padrão) */}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setShowRoomMemory((v) => !v)}
          className={`inline-flex min-h-[38px] items-center gap-2 rounded-xl border px-3.5 text-xs font-bold transition-colors ${
            showRoomMemory
              ? 'border-[#2D1B14] bg-[#2D1B14] text-white'
              : 'border-[#E0D3C3] bg-white text-[#2D1B14] hover:bg-[#F7F1E8]'
          }`}
        >
          <span>Ver memória por cômodo (Croqui · {activeRooms.length})</span>
          {showRoomMemory ? (
            <ChevronUp className="h-3.5 w-3.5" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5" />
          )}
        </button>

        <button
          type="button"
          onClick={() => setShowRefinement((v) => !v)}
          className={`inline-flex min-h-[38px] items-center gap-2 rounded-xl border px-3.5 text-xs font-bold transition-colors ${
            showRefinement
              ? 'border-[#D94826] bg-[#D94826] text-white'
              : 'border-[#E0D3C3] bg-white text-[#2D1B14] hover:bg-[#F7F1E8]'
          }`}
        >
          <SlidersHorizontal className="h-3.5 w-3.5" />
          <span>Refinar fórmula e fatores (K/b)</span>
          {showRefinement ? (
            <ChevronUp className="h-3.5 w-3.5" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5" />
          )}
        </button>
      </div>

      {/* Memória por Cômodo (só renderiza ao clicar) */}
      {showRoomMemory && (
        <section className="overflow-hidden rounded-2xl border border-[#E8DFD3] bg-white">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E8DFD3] bg-[#FAF4EC] px-4 py-3">
            <p className="text-xs font-bold text-[#2D1B14]">
              Memória de cálculo por cômodo ({calc.totaisGeometricos.areaTotalM2.toFixed(1)} m²)
            </p>
            <div className="flex flex-wrap items-center gap-2">
              {selectedUnit && !editingCroqui && onUpdateUnits && (
                <button
                  type="button"
                  onClick={() => {
                    setUnitDraftRooms(selectedUnit.ambientes.map((a) => ({ ...a })));
                    setEditingCroqui(true);
                  }}
                  className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-[#F2C3B5] bg-[#FDF0EC] px-2.5 text-xs font-semibold text-[#9C2F16] hover:bg-[#FBE2DA]"
                >
                  <Pencil className="h-3.5 w-3.5" />
                  Editar áreas/pontos
                </button>
              )}
              {selectedUnit && editingCroqui && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingCroqui(false);
                      setUnitDraftRooms(null);
                    }}
                    className="inline-flex min-h-[32px] items-center rounded-lg border border-[#E0D3C3] bg-white px-2.5 text-xs font-semibold text-[#5E4B42]"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveUnitCroqui}
                    className="inline-flex min-h-[32px] items-center gap-1 rounded-lg bg-[#2B7A4B] px-3 text-xs font-bold text-white hover:bg-[#21613B]"
                  >
                    <Save className="h-3.5 w-3.5" />
                    Salvar na UH
                  </button>
                </>
              )}
              {isEditingRooms && (
                <button
                  type="button"
                  onClick={handleAddRoom}
                  className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-[#E0D3C3] bg-white px-2.5 text-xs font-semibold text-[#2D1B14]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Cômodo
                </button>
              )}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] border-collapse text-xs">
              <thead>
                <tr className="bg-[#2D1B14] text-left font-semibold text-[#F7F1E8]">
                  <th className="px-3 py-2.5">Cômodo</th>
                  <th className="px-2 py-2.5 text-right">L × C (m)</th>
                  <th className="px-2 py-2.5 text-right">Área (m²)</th>
                  <th className="px-2 py-2.5 text-center">Luz</th>
                  <th className="px-2 py-2.5 text-center">Int.</th>
                  <th className="px-2 py-2.5 text-center">TUG</th>
                  <th className="px-2 py-2.5 text-center">TUE</th>
                  <th className="px-2 py-2.5 text-center">Chuv.</th>
                  <th className="px-2 py-2.5 text-right">QDC (m)</th>
                  <th className="bg-[#3F261C] px-2.5 py-2.5 text-right">1,5</th>
                  <th className="bg-[#3F261C] px-2.5 py-2.5 text-right">2,5</th>
                  <th className="bg-[#3F261C] px-2.5 py-2.5 text-right">4,0</th>
                  {isEditingRooms && <th className="bg-[#3F261C] px-2 py-2.5 w-8" />}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFE7DC]">
                {activeRooms.map((amb, i) => {
                  const det = calc.detalhesComodos[i];
                  return (
                    <tr
                      key={amb.id}
                      className={i % 2 === 1 ? 'bg-[#FCF9F4]' : 'bg-white'}
                    >
                      <td className="px-3 py-2 font-medium text-[#2D1B14]">
                        {isEditingRooms ? (
                          <input
                            type="text"
                            value={amb.nome}
                            onChange={(e) =>
                              updateActiveRoom(amb.id, { nome: e.target.value })
                            }
                            className="w-32 rounded border border-[#D8CBB9] px-1.5 py-0.5 text-xs"
                          />
                        ) : (
                          amb.nome
                        )}
                      </td>
                      <td className="px-2 py-2 text-right font-mono tabular-nums">
                        {isEditingRooms ? (
                          <div className="inline-flex items-center gap-1">
                            <input
                              type="number"
                              step="0.1"
                              value={amb.largura}
                              onChange={(e) =>
                                updateActiveRoom(amb.id, {
                                  largura: Number.parseFloat(e.target.value) || 0,
                                })
                              }
                              className="w-12 rounded border border-[#D8CBB9] px-1 py-0.5 text-right text-xs"
                            />
                            ×
                            <input
                              type="number"
                              step="0.1"
                              value={amb.comprimento}
                              onChange={(e) =>
                                updateActiveRoom(amb.id, {
                                  comprimento: Number.parseFloat(e.target.value) || 0,
                                })
                              }
                              className="w-12 rounded border border-[#D8CBB9] px-1 py-0.5 text-right text-xs"
                            />
                          </div>
                        ) : (
                          `${amb.largura.toFixed(2)}×${amb.comprimento.toFixed(2)}`
                        )}
                      </td>
                      <td className="px-2 py-2 text-right font-mono tabular-nums">
                        {amb.areaM2.toFixed(1)}
                      </td>
                      <td className="px-2 py-2 text-center font-mono">
                        {isEditingRooms ? (
                          <input
                            type="number"
                            min="0"
                            value={amb.pontosLuz}
                            onChange={(e) =>
                              updateActiveRoom(amb.id, {
                                pontosLuz: Number.parseInt(e.target.value, 10) || 0,
                              })
                            }
                            className="w-10 rounded border border-[#D8CBB9] px-1 py-0.5 text-center text-xs"
                          />
                        ) : (
                          amb.pontosLuz
                        )}
                      </td>
                      <td className="px-2 py-2 text-center font-mono">
                        {isEditingRooms ? (
                          <input
                            type="number"
                            min="0"
                            value={amb.interruptores}
                            onChange={(e) =>
                              updateActiveRoom(amb.id, {
                                interruptores: Number.parseInt(e.target.value, 10) || 0,
                              })
                            }
                            className="w-10 rounded border border-[#D8CBB9] px-1 py-0.5 text-center text-xs"
                          />
                        ) : (
                          amb.interruptores
                        )}
                      </td>
                      <td className="px-2 py-2 text-center font-mono">
                        {isEditingRooms ? (
                          <input
                            type="number"
                            min="0"
                            value={amb.tomadas10a}
                            onChange={(e) =>
                              updateActiveRoom(amb.id, {
                                tomadas10a: Number.parseInt(e.target.value, 10) || 0,
                              })
                            }
                            className="w-10 rounded border border-[#D8CBB9] px-1 py-0.5 text-center text-xs"
                          />
                        ) : (
                          amb.tomadas10a
                        )}
                      </td>
                      <td className="px-2 py-2 text-center font-mono">
                        {isEditingRooms ? (
                          <input
                            type="number"
                            min="0"
                            value={amb.tomadas20a}
                            onChange={(e) =>
                              updateActiveRoom(amb.id, {
                                tomadas20a: Number.parseInt(e.target.value, 10) || 0,
                              })
                            }
                            className="w-10 rounded border border-[#D8CBB9] px-1 py-0.5 text-center text-xs"
                          />
                        ) : (
                          amb.tomadas20a
                        )}
                      </td>
                      <td className="px-2 py-2 text-center font-mono">
                        {isEditingRooms ? (
                          <input
                            type="number"
                            min="0"
                            value={amb.pontoChuveiro}
                            onChange={(e) =>
                              updateActiveRoom(amb.id, {
                                pontoChuveiro: Number.parseInt(e.target.value, 10) || 0,
                              })
                            }
                            className="w-10 rounded border border-[#D8CBB9] px-1 py-0.5 text-center text-xs"
                          />
                        ) : (
                          amb.pontoChuveiro
                        )}
                      </td>
                      <td className="px-2 py-2 text-right font-mono tabular-nums">
                        {isEditingRooms ? (
                          <input
                            type="number"
                            step="0.5"
                            min="0"
                            value={amb.distanciaQdcM}
                            onChange={(e) =>
                              updateActiveRoom(amb.id, {
                                distanciaQdcM: Number.parseFloat(e.target.value) || 0,
                              })
                            }
                            className="w-12 rounded border border-[#D8CBB9] px-1 py-0.5 text-right text-xs"
                          />
                        ) : (
                          amb.distanciaQdcM.toFixed(1)
                        )}
                      </td>
                      <td className="bg-[#FAF2E8] px-2.5 py-2 text-right font-mono tabular-nums text-[#2D1B14]">
                        {det?.m15.toFixed(1)}
                      </td>
                      <td className="bg-[#FAF2E8] px-2.5 py-2 text-right font-mono tabular-nums text-[#2D1B14]">
                        {det?.m25.toFixed(1)}
                      </td>
                      <td className="bg-[#FAF2E8] px-2.5 py-2 text-right font-mono tabular-nums text-[#2D1B14]">
                        {det?.m40.toFixed(1)}
                      </td>
                      {isEditingRooms && (
                        <td className="px-2 py-2 text-center">
                          <button
                            type="button"
                            onClick={() => handleRemoveRoom(amb.id)}
                            className="text-[#857065] hover:text-[#B91C1C]"
                            aria-label="Remover cômodo"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Refinamento da fórmula & K/b (só renderiza ao clicar) */}
      {showRefinement && (
        <section className="rounded-2xl border border-[#E8DFD3] bg-white p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-[#2D1B14]">
                Refinamento da fórmula e fatores K/b
              </h3>
              <p className="text-xs text-[#857065]">
                Ajuste apenas se quiser fugir do padrão automático calibrado.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                onChangeFormula(DEFAULT_WIRE_FORMULA);
                onToast('Parâmetros restaurados ao padrão.', 'info');
              }}
              className="inline-flex min-h-[32px] items-center gap-1.5 rounded-lg border border-[#E0D3C3] bg-white px-3 text-xs font-semibold text-[#5E4B42] hover:bg-[#F7F1E8]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Restaurar padrão
            </button>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {[
              { label: 'Rota horizontal', key: 'fatorRotaHorizontal', step: '0.05' },
              { label: 'Folga/ponto (m)', key: 'folgaPontoM', step: '0.05' },
              { label: 'Reserva QDC (m)', key: 'reservaQdcM', step: '0.1' },
              { label: 'Fator perda (%)', key: 'fatorPerdaPct', step: '1' },
            ].map((item) => (
              <label
                key={item.key}
                className="rounded-xl border border-[#E8DFD3] bg-[#FCF9F4] p-3 text-xs font-semibold text-[#5E4B42]"
              >
                {item.label}
                <input
                  type="number"
                  step={item.step}
                  value={formula[item.key as keyof WireFormulaParams] as number}
                  onChange={(e) =>
                    onChangeFormula({
                      ...formula,
                      [item.key]: Number.parseFloat(e.target.value) || 0,
                    })
                  }
                  className="mt-1.5 w-full rounded-lg border border-[#D8CBB9] bg-white px-2.5 py-1.5 font-mono text-sm text-[#2D1B14]"
                />
              </label>
            ))}
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            {[
              { label: '1,5 mm²', kKey: 'k15', bKey: 'b15' },
              { label: '2,5 mm²', kKey: 'k25', bKey: 'b25' },
              { label: '4,0/6,0 mm²', kKey: 'k40', bKey: 'b40' },
            ].map((g) => (
              <div
                key={g.label}
                className="rounded-xl border border-[#E8DFD3] bg-[#FCF9F4] p-3 space-y-2"
              >
                <p className="text-xs font-bold text-[#2D1B14]">{g.label}</p>
                <div className="grid grid-cols-2 gap-2">
                  <label className="text-[11px] text-[#5E4B42]">
                    K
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
                      className="mt-1 w-full rounded border border-[#D8CBB9] bg-white px-2 py-1 font-mono text-xs"
                    />
                  </label>
                  <label className="text-[11px] text-[#5E4B42]">
                    b (m)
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
                      className="mt-1 w-full rounded border border-[#D8CBB9] bg-white px-2 py-1 font-mono text-xs"
                    />
                  </label>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Histórico de Medições Passadas (Tabela Excel limpa, sem gráfico!) */}
      <section className="overflow-hidden rounded-2xl border border-[#E8DFD3] bg-white">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E8DFD3] px-4 py-3">
          <div>
            <h3 className="text-sm font-bold text-[#2D1B14]">
              Histórico de Medições ({history.length})
            </h3>
            <p className="text-[11px] text-[#857065]">
              {calibration.amostrasValidas > 0
                ? `Erro médio: Orçado ${calibration.erroMedioOrcadoGeralPct.toFixed(1)}% · Teórico ${calibration.erroMedioTeoricoGeralPct.toFixed(1)}% · Calibrado ${calibration.erroMedioCalibradoGeralPct.toFixed(1)}%`
                : 'Registre medições passadas ou carregue exemplos para testar a calibração.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {hasSampleRows ? (
              <button
                type="button"
                onClick={() => {
                  onChangeHistory(history.filter((h) => !h.isSample));
                  onToast('Exemplos removidos.', 'info');
                }}
                className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-[#F6DBA2] bg-[#FEF6E6] px-2.5 text-xs font-semibold text-[#8A500B]"
              >
                Remover exemplos
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  onChangeHistory([
                    ...gerarExemplosCalibracaoFios(),
                    ...history.filter((h) => !h.isSample),
                  ]);
                  onToast('5 exemplos carregados para teste.', 'info');
                }}
                className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-[#E0D3C3] bg-white px-2.5 text-xs font-semibold text-[#5E4B42] hover:bg-[#F7F1E8]"
              >
                <FlaskConical className="h-3.5 w-3.5" />
                Carregar exemplos
              </button>
            )}
          </div>
        </div>

        {history.length === 0 ? (
          <p className="px-4 py-8 text-center text-xs text-[#857065]">
            Nenhuma medição registrada ainda. Clique em <strong>Registrar Medição</strong> acima.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] border-collapse text-xs">
              <thead>
                <tr className="bg-[#2D1B14] text-left font-semibold text-[#F7F1E8]">
                  <th className="px-3.5 py-2.5">Selo / UH</th>
                  <th className="px-2.5 py-2.5">Data</th>
                  <th className="px-2.5 py-2.5 text-right">Orçado (m)</th>
                  <th className="px-2.5 py-2.5 text-right">Teórico (m)</th>
                  <th className="px-2.5 py-2.5 text-right">Calibrado (m)</th>
                  <th className="px-2.5 py-2.5 text-right">Executado (m)</th>
                  <th className="px-2.5 py-2.5 text-right">Desv. Orç.</th>
                  <th className="px-2.5 py-2.5 text-right">Desv. Cal.</th>
                  <th className="px-3 py-2.5 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFE7DC]">
                {history.map((m, idx) => {
                  const orc = m.orcado15 + m.orcado25 + m.orcado40;
                  const teo = m.teorico15 + m.teorico25 + m.teorico40;
                  const exec = m.executado15 + m.executado25 + m.executado40;
                  const cal =
                    Math.max(0, m.teorico15 * formula.k15 + formula.b15) +
                    Math.max(0, m.teorico25 * formula.k25 + formula.b25) +
                    Math.max(0, m.teorico40 * formula.k40 + formula.b40);
                  const dOrc = orc > 0 ? ((exec - orc) / orc) * 100 : 0;
                  const dCal = cal > 0 ? ((exec - cal) / cal) * 100 : 0;
                  return (
                    <tr
                      key={m.id}
                      className={idx % 2 === 1 ? 'bg-[#FCF9F4]' : 'bg-white'}
                    >
                      <td className="px-3.5 py-2 font-mono font-bold text-[#2D1B14]">
                        {m.seloUh}
                      </td>
                      <td className="px-2.5 py-2 font-mono text-[#857065]">
                        {m.data}
                      </td>
                      <td className="px-2.5 py-2 text-right font-mono tabular-nums">
                        {orc.toFixed(1)}
                      </td>
                      <td className="px-2.5 py-2 text-right font-mono tabular-nums text-[#5E4B42]">
                        {teo.toFixed(1)}
                      </td>
                      <td className="px-2.5 py-2 text-right font-mono font-bold tabular-nums text-[#2D1B14]">
                        {cal.toFixed(1)}
                      </td>
                      <td className="px-2.5 py-2 text-right font-mono font-bold tabular-nums text-[#2B7A4B]">
                        {exec.toFixed(1)}
                      </td>
                      <td className="px-2.5 py-2 text-right font-mono tabular-nums text-[#B91C1C]">
                        {dOrc >= 0 ? `+${dOrc.toFixed(1)}%` : `${dOrc.toFixed(1)}%`}
                      </td>
                      <td className="px-2.5 py-2 text-right font-mono font-bold tabular-nums text-[#2B7A4B]">
                        {dCal >= 0 ? `+${dCal.toFixed(1)}%` : `${dCal.toFixed(1)}%`}
                      </td>
                      <td className="px-3 py-2 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => handleOpenEditMeasurement(m)}
                          className="mr-2 text-[#5E4B42] hover:text-[#2D1B14]"
                          aria-label="Editar medição"
                        >
                          <Pencil className="inline h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(m)}
                          className="text-[#857065] hover:text-[#B91C1C]"
                          aria-label="Excluir medição"
                        >
                          <Trash2 className="inline h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Modal Registrar/Editar Medição */}
      {logModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#2D1B14]/45 p-4 backdrop-blur-[2px]">
          <form
            onSubmit={handleSaveMeasurement}
            className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-[#E8DFD3] bg-white p-6 shadow-xl"
          >
            <h3 className="text-lg font-extrabold text-[#2D1B14]">
              {editingMeasurementId
                ? 'Editar Medição Histórica'
                : 'Registrar Medição Real de Fios'}
            </h3>
            <p className="mt-1 text-xs text-[#5E4B42]">
              {editingMeasurementId
                ? 'Atualize os metros orçados ou executados — a calibração K/b recalcula na hora.'
                : `Teórico atual: ${calc.teorico15.toFixed(1)} / ${calc.teorico25.toFixed(1)} / ${calc.teorico40.toFixed(1)} m.`}
            </p>

            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <label className="text-xs font-semibold text-[#5E4B42]">
                UH / Selo
                <input
                  required
                  value={draftMeasurement.seloUh}
                  onChange={(e) =>
                    setDraftMeasurement({ ...draftMeasurement, seloUh: e.target.value })
                  }
                  className="mt-1 w-full rounded-lg border border-[#D8CBB9] px-3 py-2 text-sm text-[#231611]"
                />
              </label>
              <label className="text-xs font-semibold text-[#5E4B42]">
                Data
                <input
                  type="date"
                  value={draftMeasurement.data}
                  onChange={(e) =>
                    setDraftMeasurement({ ...draftMeasurement, data: e.target.value })
                  }
                  className="mt-1 w-full rounded-lg border border-[#D8CBB9] px-3 py-2 text-sm text-[#231611]"
                />
              </label>
              <label className="text-xs font-semibold text-[#5E4B42]">
                Núcleo / Poligonal
                <input
                  value={draftMeasurement.nucleo}
                  onChange={(e) =>
                    setDraftMeasurement({ ...draftMeasurement, nucleo: e.target.value })
                  }
                  className="mt-1 w-full rounded-lg border border-[#D8CBB9] px-3 py-2 text-sm text-[#231611]"
                />
              </label>
              <label className="text-xs font-semibold text-[#5E4B42]">
                Município
                <input
                  value={draftMeasurement.municipio}
                  onChange={(e) =>
                    setDraftMeasurement({
                      ...draftMeasurement,
                      municipio: e.target.value.toUpperCase(),
                    })
                  }
                  className="mt-1 w-full rounded-lg border border-[#D8CBB9] px-3 py-2 text-sm text-[#231611]"
                />
              </label>
            </div>

            <div className="mt-4 grid grid-cols-3 gap-3 border-t border-[#EFE7DC] pt-4">
              <p className="col-span-3 text-xs font-bold text-[#2D1B14]">
                Orçado Inicial (m)
              </p>
              {(['15', '25', '40'] as const).map((g) => (
                <label key={g} className="text-xs text-[#5E4B42]">
                  {g === '15' ? '1,5 mm²' : g === '25' ? '2,5 mm²' : '4,0/6,0 mm²'}
                  <input
                    type="number"
                    step="0.1"
                    value={draftMeasurement[`orcado${g}`]}
                    onChange={(e) =>
                      setDraftMeasurement({
                        ...draftMeasurement,
                        [`orcado${g}`]: Number.parseFloat(e.target.value) || 0,
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-[#D8CBB9] px-2 py-1.5 font-mono text-sm"
                  />
                </label>
              ))}
            </div>

            <div className="mt-4 grid grid-cols-3 gap-3">
              <p className="col-span-3 text-xs font-bold text-[#2B7A4B]">
                Executado Real Medido (m)
              </p>
              {(['15', '25', '40'] as const).map((g) => (
                <label key={g} className="text-xs text-[#5E4B42]">
                  {g === '15' ? '1,5 mm²' : g === '25' ? '2,5 mm²' : '4,0/6,0 mm²'}
                  <input
                    type="number"
                    step="0.1"
                    required
                    value={draftMeasurement[`executado${g}`]}
                    onChange={(e) =>
                      setDraftMeasurement({
                        ...draftMeasurement,
                        [`executado${g}`]: Number.parseFloat(e.target.value) || 0,
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-[#BCE2C8] px-2 py-1.5 font-mono text-sm"
                  />
                </label>
              ))}
            </div>

            <label className="mt-4 block text-xs font-semibold text-[#5E4B42]">
              Observação
              <input
                value={draftMeasurement.observacao}
                onChange={(e) =>
                  setDraftMeasurement({
                    ...draftMeasurement,
                    observacao: e.target.value,
                  })
                }
                className="mt-1 w-full rounded-lg border border-[#D8CBB9] px-3 py-2 text-sm"
              />
            </label>

            <div className="mt-6 flex justify-end gap-2 border-t border-[#EFE7DC] pt-4">
              <button
                type="button"
                onClick={() => {
                  setLogModalOpen(false);
                  setEditingMeasurementId(null);
                }}
                className="min-h-[40px] rounded-xl border border-[#E0D3C3] px-4 text-xs font-semibold text-[#5E4B42] hover:bg-[#F7F1E8]"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="min-h-[40px] rounded-xl bg-[#D94826] px-5 text-xs font-bold text-white hover:bg-[#BE3C1E]"
              >
                {editingMeasurementId ? 'Atualizar' : 'Salvar Medição'}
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
