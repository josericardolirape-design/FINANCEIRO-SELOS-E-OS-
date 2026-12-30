import React, { useMemo, useRef, useState } from 'react';
import {
  FileUp,
  Download,
  Plus,
  Ruler,
  Trash2,
  Link2,
  FileText,
  Image as ImageIcon,
  FolderUp,
  ScanSearch,
} from 'lucide-react';
import type {
  ComplementItem,
  MorarBemUnit,
  RoomEnvironment,
  SinapiPriceEntry,
} from '../types';
import {
  LISTA_AMBIENTES_PADRAO,
  TETO_ORCAMENTO_MORAR_BEM,
  classificarStatusWcBinario,
  criarAmbientesPadraoUh,
  mesclarPrecosNoBancoPorSelo,
  normalizarChaveSelo,
  obterBancoSinapiPorSelo,
  recalcularMetricasAmbiente,
} from '../lib/sinapiDictionary';
import { formatCurrencyBRL, uid } from '../lib/db';
import {
  baixarSvgCroqui,
  exportarPdfUnificadoUh,
  exportarPlanilhaIndividualUh,
  exportarResumoGeralMorarBem,
  formatarSeloUhCodigo,
  gerarComplementosDentroDoTeto,
  gerarSvgCroqui,
  mesclarUnidadesMorarBem,
  processarLaudoPdf,
} from '../lib/morarBemEngine';
import {
  aplicarOcrNosAmbientes,
  lerCroquiDoPdfOcr,
  type CroquiOcrResult,
} from '../lib/croquiOcr';
import { cruzarCeramicaWc } from '../lib/wcCeramicEngine';
import { ConfirmModal } from './ConfirmModal';
import {
  FOLDER_INPUT_ATTRS,
  coletarArquivosDoDrop,
  isPdfFile,
} from '../lib/fileCollector';

interface MorarBemViewProps {
  units: MorarBemUnit[];
  sinapiBanco: Record<string, SinapiPriceEntry>;
  sinapiPorSelo: Record<string, Record<string, SinapiPriceEntry>>;
  onChangeUnits: (next: MorarBemUnit[]) => void;
  onUpdateSinapi: (next: Record<string, SinapiPriceEntry>) => void;
  onUpdateSinapiPorSelo: (
    next: Record<string, Record<string, SinapiPriceEntry>>
  ) => void;
  onSendToWireCalc: (unit: MorarBemUnit) => void;
  onLinkToSelos: (unit: MorarBemUnit) => void;
  onToast: (msg: string, tone?: 'ok' | 'err' | 'info') => void;
  embedded?: boolean;
}

export const MorarBemView: React.FC<MorarBemViewProps> = ({
  units,
  sinapiBanco,
  sinapiPorSelo,
  onChangeUnits,
  onUpdateSinapi,
  onUpdateSinapiPorSelo,
  onSendToWireCalc,
  onLinkToSelos,
  onToast,
  embedded = false,
}) => {
  const pdfRef = useRef<HTMLInputElement>(null);
  const folderRef = useRef<HTMLInputElement>(null);
  const ocrPdfRef = useRef<HTMLInputElement>(null);
  const [selectedId, setSelectedId] = useState<string>(units[0]?.id || '');
  const [subTab, setSubTab] = useState<
    'resumo' | 'laudo' | 'complementos' | 'memoria' | 'banco'
  >('resumo');
  const [processing, setProcessing] = useState(false);
  const [progressMsg, setProgressMsg] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const [deleteUnit, setDeleteUnit] = useState<MorarBemUnit | null>(null);
  const [sinapiSearch, setSinapiSearch] = useState('');
  const [sinapiSeloFilter, setSinapiSeloFilter] = useState<string>('ativo');
  const [ocrBusy, setOcrBusy] = useState(false);
  const [ocrProgress, setOcrProgress] = useState('');
  const [ocrResultByUnit, setOcrResultByUnit] = useState<
    Record<string, CroquiOcrResult>
  >({});

  const getSeloUhDisplay = (u: MorarBemUnit): string =>
    formatarSeloUhCodigo(
      u.cabecalho.selo || u.cabecalho.quadra,
      u.cabecalho.unidadeHabitacional,
      u.nomeArquivoPdf
    );

  const selected = useMemo(
    () => units.find((u) => u.id === selectedId) || units[0] || null,
    [units, selectedId]
  );

  const selosDisponiveisBanco = useMemo(
    () =>
      Object.keys(sinapiPorSelo)
        .filter((k) => Object.keys(sinapiPorSelo[k] || {}).length > 0)
        .sort(),
    [sinapiPorSelo]
  );

  React.useEffect(() => { setSinapiSeloFilter('ativo'); }, [selected?.id]);

  const seloAtivoChave = selected
    ? normalizarChaveSelo(selected.cabecalho.selo || selected.cabecalho.quadra)
    : 'GERAL';

  const sinapiDoSeloSelecionado = useMemo(
    () => obterBancoSinapiPorSelo(sinapiPorSelo, sinapiBanco, seloAtivoChave),
    [sinapiPorSelo, sinapiBanco, seloAtivoChave]
  );

  const sinapiList = useMemo(() => {
    const q = sinapiSearch.trim().toLowerCase();
    let entries: Array<SinapiPriceEntry & { seloOrigem: string }> = [];

    if (sinapiSeloFilter === 'todos') {
      for (const sKey of selosDisponiveisBanco) {
        const bucket = sinapiPorSelo[sKey] || {};
        for (const item of Object.values(bucket)) {
          entries.push({ ...item, seloOrigem: `Selo ${sKey}` });
        }
      }
      if (entries.length === 0) {
        entries = Object.values(sinapiBanco).map((item) => ({
          ...item,
          seloOrigem: 'Ref. PE',
        }));
      }
    } else if (sinapiSeloFilter === 'global') {
      entries = Object.values(sinapiBanco).map((item) => ({
        ...item,
        seloOrigem: 'Ref. PE',
      }));
    } else {
      const targetSelo =
        sinapiSeloFilter === 'ativo' ? seloAtivoChave : sinapiSeloFilter;
      const bucket = sinapiPorSelo[targetSelo];
      if (bucket && Object.keys(bucket).length > 0) {
        entries = Object.values(bucket).map((item) => ({
          ...item,
          seloOrigem: `Selo ${targetSelo}`,
        }));
      } else {
        entries = Object.values(sinapiBanco).map((item) => ({
          ...item,
          seloOrigem: 'Ref. PE',
        }));
      }
    }

    return entries.filter(
      (s) =>
        !q ||
        s.codigo.toLowerCase().includes(q) ||
        s.descricao.toLowerCase().includes(q) ||
        s.categoria.toLowerCase().includes(q) ||
        s.seloOrigem.toLowerCase().includes(q)
    );
  }, [
    sinapiBanco,
    sinapiPorSelo,
    sinapiSearch,
    sinapiSeloFilter,
    seloAtivoChave,
    selosDisponiveisBanco,
  ]);

  const processPdfBatch = async (rawFiles: File[]) => {
    const files = rawFiles.filter(isPdfFile);
    if (files.length === 0) {
      onToast('Nenhum arquivo PDF encontrado na seleção/pasta.', 'info');
      return;
    }

    setProcessing(true);
    const updatedBanco = { ...sinapiBanco };
    let updatedPorSelo: Record<string, Record<string, SinapiPriceEntry>> = {
      ...sinapiPorSelo,
    };
    const createdUnits: MorarBemUnit[] = [];
    let failedCount = 0;

    try {
      for (let i = 0; i < files.length; i++) {
        setProgressMsg(`Lendo PDF ${i + 1}/${files.length}: ${files[i].name}`);
        try {
          const { unit, seloChave, novosPrecos } = await processarLaudoPdf(
            files[i],
            updatedBanco,
            updatedPorSelo
          );
          createdUnits.push(unit);
          // Atualiza apenas o bucket do Selo correspondente (preserva preços de outros Selos!)
          updatedPorSelo = mesclarPrecosNoBancoPorSelo(
            updatedPorSelo,
            seloChave,
            novosPrecos
          );
          // Preenche o global apenas se o código ainda não existir como referência base
          novosPrecos.forEach((p) => {
            if (!updatedBanco[p.codigo]) {
              updatedBanco[p.codigo] = { ...p, selo: undefined };
            }
          });
        } catch {
          failedCount += 1;
        }
      }

      if (createdUnits.length > 0) {
        onUpdateSinapi(updatedBanco);
        onUpdateSinapiPorSelo(updatedPorSelo);
        const nextUnits = mesclarUnidadesMorarBem(units, createdUnits);
        onChangeUnits(nextUnits);
        const firstMerged =
          nextUnits.find(
            (u) =>
              (createdUnits[0].cabecalho.cpfLimpo &&
                u.cabecalho.cpfLimpo === createdUnits[0].cabecalho.cpfLimpo) ||
              (createdUnits[0].nomeArquivoPdf &&
                u.nomeArquivoPdf === createdUnits[0].nomeArquivoPdf)
          ) || nextUnits[0];
        if (firstMerged) setSelectedId(firstMerged.id);
        onToast(
          `${createdUnits.length} laudo(s) PDF processado(s) e atualizado(s) com áreas reais e preços por Selo${failedCount > 0 ? ` (${failedCount} com erro)` : ''}.`,
          'ok'
        );
      } else {
        onToast('Não foi possível ler nenhum dos PDFs selecionados.', 'err');
      }
    } finally {
      setProcessing(false);
      setProgressMsg('');
    }
  };

  const handleUploadPdfs = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;
    await processPdfBatch(files);
  };

  const handleDropPdfs = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const files = await coletarArquivosDoDrop(e.dataTransfer);
    await processPdfBatch(files);
  };

  const handleCreateManualUh = () => {
    const now = new Date().toISOString();
    const amb = criarAmbientesPadraoUh();
    const novo: MorarBemUnit = {
      id: uid('mb'),
      cabecalho: {
        selo: `QD 01 - UH ${String(units.length + 1).padStart(2, '0')}`,
        poligonal: '—',
        setor: '—',
        quadra: '01',
        unidadeHabitacional: String(units.length + 1).padStart(2, '0'),
        proprietario: 'BENEFICIÁRIO NOVO',
        cpf: 'Não informado',
        cpfLimpo: '',
        rg: '—',
        telefone: 'Não informado',
        bairro: 'CENTRO',
        cidade: 'RECIFE',
        estado: 'PE',
        endereco: 'Endereço a preencher',
        cep: 'Não informado',
        diagnosticoInicial: 'Reformas prioritárias e melhorias habitacionais',
        diagnosticoWc: 'existente_sem_reforma',
        valorTotalLaudo: 0,
        auditoriaReconciliacao: 'Cadastro manual offline',
      },
      itens: [],
      complementos: [],
      ambientes: amb,
      limiteOrcamento: TETO_ORCAMENTO_MORAR_BEM,
      valorOriginal: 0,
      saldoInicial: TETO_ORCAMENTO_MORAR_BEM,
      createdAt: now,
      updatedAt: now,
    };
    onChangeUnits([novo, ...units]);
    setSelectedId(novo.id);
    setSubTab('resumo');
    onToast('Nova UH criada para preenchimento.', 'ok');
  };

  const updateSelected = (updater: (u: MorarBemUnit) => MorarBemUnit) => {
    if (!selected) return;
    onChangeUnits(
      units.map((u) =>
        u.id === selected.id
          ? { ...updater(u), updatedAt: new Date().toISOString() }
          : u
      )
    );
  };

  const handleRecalcComps = () => {
    if (!selected) return;
    const comps = gerarComplementosDentroDoTeto(
      selected.itens,
      selected.ambientes,
      selected.valorOriginal,
      selected.limiteOrcamento,
      sinapiDoSeloSelecionado,
      selected.cabecalho.diagnosticoWc
    );
    updateSelected((u) => ({
      ...u,
      saldoInicial: Number(
        Math.max(0, u.limiteOrcamento - u.valorOriginal).toFixed(2)
      ),
      complementos: comps,
    }));
    onToast(
      `Complementos recalculados com os preços do Selo ${seloAtivoChave}.`,
      'ok'
    );
  };

  const handleAddComplement = () => {
    if (!selected) return;
    const base =
      sinapiDoSeloSelecionado['87247'] ||
      Object.values(sinapiDoSeloSelecionado)[0];
    if (!base) return;
    const novo: ComplementItem = {
      id: uid('comp'),
      codigoSinapi: base.codigo,
      ambiente: LISTA_AMBIENTES_PADRAO[0],
      categoria: base.categoria,
      descricao: base.descricao,
      unidade: base.unidade,
      quantidade: 1,
      valorUnitario: base.precoUnitario,
      valorTotal: base.precoUnitario,
      motivoAdicao: `Adicionado manualmente (preço Selo ${seloAtivoChave})`,
      incluir: true,
    };
    updateSelected((u) => ({ ...u, complementos: [...u.complementos, novo] }));
  };

  const handleChangeRoom = (
    roomId: string,
    patch: Partial<RoomEnvironment>
  ) => {
    updateSelected((u) => ({
      ...u,
      ambientes: u.ambientes.map((a) => {
        if (a.id !== roomId) return a;
        const next = { ...a, ...patch };
        const metrics = recalcularMetricasAmbiente(
          next.largura,
          next.comprimento,
          next.peDireito
        );
        return { ...next, ...metrics };
      }),
    }));
  };

  const handleRunCroquiOcr = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !selected) return;
    setOcrBusy(true);
    setOcrProgress('Preparando leitura OCR do croqui...');
    try {
      const res = await lerCroquiDoPdfOcr(file, (msg) => setOcrProgress(msg));
      setOcrResultByUnit((prev) => ({ ...prev, [selected.id]: res }));
      updateSelected((u) => ({
        ...u,
        croquiOcr: {
          peDireito: res.peDireito,
          areaTotalM2: res.areaTotalM2,
          cotasCm: res.cotasCm,
          comodosDetectados: res.comodosDetectados,
          rawText: res.rawText,
          ocrAt: new Date().toISOString(),
        },
      }));
      if (res.comodosDetectados.length > 0 || res.peDireito || res.cotasCm.length > 0) {
        onToast(
          `OCR concluído: ${res.comodosDetectados.length} cômodo(s), ${res.cotasCm.length} cota(s) e ${res.peDireito ? `PD ${res.peDireito.toFixed(2)} m` : 'PD não detectado'}.`,
          'ok'
        );
      } else {
        onToast(
          'Imagem do croqui extraída, mas nenhum texto legível foi detectado automaticamente.',
          'info'
        );
      }
    } catch {
      onToast('Falha ao executar OCR no croqui deste PDF.', 'err');
    } finally {
      setOcrBusy(false);
      setOcrProgress('');
    }
  };

  const handleApplyCroquiOcr = () => {
    if (!selected) return;
    const activeOcr = ocrResultByUnit[selected.id] || selected.croquiOcr;
    if (!activeOcr) return;
    updateSelected((u) => ({
      ...u,
      ambientes: aplicarOcrNosAmbientes(u.ambientes, activeOcr),
    }));
    onToast(
      `Dimensões do OCR aplicadas ao croqui de ${getSeloUhDisplay(selected)}.`,
      'ok'
    );
  };

  const compTotal = selected
    ? selected.complementos
        .filter((c) => c.incluir)
        .reduce((a, c) => a + (c.tipo === 'supressao' ? -Math.abs(c.valorTotal) : Math.abs(c.valorTotal)), 0)
    : 0;
  const valorFinal = selected ? selected.valorOriginal + compTotal : 0;
  const estouro = selected ? valorFinal > selected.limiteOrcamento : false;

  const handleExportResumoGeral = () => {
    if (units.length === 0) {
      onToast('Adicione pelo menos uma UH antes de exportar.', 'info');
      return;
    }
    exportarResumoGeralMorarBem(units, sinapiBanco);
    onToast('00_RESUMO_GERAL_CONSOLIDADO.xlsx gerado (sem colunas Q e R).', 'ok');
  };

  return (
      <div
        className={`space-y-5 rounded-2xl transition-colors ${
          isDragging ? 'bg-[#FDF0EC] ring-2 ring-dashed ring-[#D94826] p-2' : ''
        }`}
        onDragOver={(e) => {
          e.preventDefault();
          if (!isDragging) setIsDragging(true);
        }}
        onDragLeave={(e) => {
          if (e.currentTarget === e.target) setIsDragging(false);
        }}
        onDrop={handleDropPdfs}
      >
        <input
          ref={pdfRef}
          type="file"
          accept=".pdf,application/pdf"
          multiple
          onChange={handleUploadPdfs}
          className="hidden"
        />
        <input
          ref={folderRef}
          type="file"
          accept=".pdf,application/pdf"
          multiple
          onChange={handleUploadPdfs}
          className="hidden"
          {...(FOLDER_INPUT_ATTRS as React.InputHTMLAttributes<HTMLInputElement>)}
        />

        {embedded ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E8DFD3] bg-white px-4 py-3">
            <p className="text-xs text-[#5E4B42]">
              <strong className="font-semibold text-[#2D1B14]">
                {units.length} unidade(s) carregada(s).
              </strong>{' '}
              Para enviar novos PDFs ou pastas, use a aba{' '}
              <span className="font-semibold text-[#D94826]">Uploads & Arquivos</span>.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleCreateManualUh}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#E0D3C3] bg-white px-3 text-xs font-semibold text-[#2D1B14] hover:bg-[#F9F3EC] whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Nova UH</span>
              </button>
              <button
                type="button"
                onClick={handleExportResumoGeral}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#BCE2C8] bg-[#EDF7F0] px-3 text-xs font-semibold text-[#1F5A37] hover:bg-[#DDF0E3] whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Resumo Geral XLSX</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
            <div>
              <p className="text-xs font-medium text-[#857065]">
                Teto R$ 16.200,00 · SINAPI PE · Sem colunas Q e R · Croqui SVG editável
              </p>
              <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-[#2D1B14]">
                Otimizador Morar Bem PE
              </h1>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => pdfRef.current?.click()}
                disabled={processing}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-[#D94826] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#BE3C1E] whitespace-nowrap"
              >
                <FileUp className="h-4 w-4" />
                <span>{processing ? progressMsg || 'Processando...' : 'Importar Laudos PDF'}</span>
              </button>
              <button
                type="button"
                onClick={() => folderRef.current?.click()}
                disabled={processing}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-[#F2C3B5] bg-[#FDF0EC] px-3.5 py-2 text-sm font-semibold text-[#9C2F16] transition-colors hover:bg-[#FBE2DA] whitespace-nowrap"
                title="Selecionar uma pasta inteira com laudos PDF"
              >
                <FolderUp className="h-4 w-4" />
                <span>Importar Pasta</span>
              </button>
              <button
                type="button"
                onClick={handleCreateManualUh}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-[#E0D3C3] bg-white px-4 py-2 text-sm font-semibold text-[#2D1B14] hover:bg-[#F9F3EC] whitespace-nowrap"
              >
                <Plus className="h-4 w-4" />
                <span>Nova UH</span>
              </button>
              <button
                type="button"
                onClick={handleExportResumoGeral}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-[#BCE2C8] bg-[#EDF7F0] px-4 py-2 text-sm font-semibold text-[#1F5A37] hover:bg-[#DDF0E3] whitespace-nowrap"
              >
                <Download className="h-4 w-4" />
                <span>Resumo Geral XLSX</span>
              </button>
            </div>
          </div>
        )}

      {units.length === 0 ? (
        <div className="rounded-2xl border border-[#E8DFD3] bg-white p-10 text-center">
          <p className="text-base font-bold text-[#2D1B14]">
            Nenhum laudo carregado ainda
          </p>
          <p className="mx-auto mt-1.5 max-w-lg text-sm text-[#5E4B42]">
            {embedded
              ? 'Envie os PDFs ou planilhas de OS na aba "Uploads & Arquivos" acima, ou crie uma Unidade Habitacional manualmente.'
              : 'Importe um ou mais arquivos PDF de laudos do Morar Bem PE ou crie uma Unidade Habitacional manualmente.'}
          </p>
          <div className="mt-5 flex justify-center gap-3">
            {!embedded && (
              <button
                type="button"
                onClick={() => pdfRef.current?.click()}
                className="min-h-[42px] rounded-xl bg-[#D94826] px-4 py-2 text-sm font-semibold text-white hover:bg-[#BE3C1E]"
              >
                Selecionar PDFs
              </button>
            )}
            <button
              type="button"
              onClick={handleCreateManualUh}
              className="min-h-[42px] rounded-xl border border-[#E0D3C3] bg-white px-4 py-2 text-sm font-semibold text-[#2D1B14] hover:bg-[#F9F3EC]"
            >
              Criar UH Manual
            </button>
          </div>
        </div>
      ) : (
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Lista Lateral de UHs */}
          <aside className="space-y-2 lg:col-span-3">
            <p className="text-xs font-semibold text-[#857065]">
              Selos / Unidades ({units.length})
            </p>
            <div className="space-y-2 max-h-[70vh] overflow-y-auto pr-1">
              {units.map((u) => {
                const cTot = u.complementos
                  .filter((c) => c.incluir)
                  .reduce((a, c) => a + (c.tipo === 'supressao' ? -Math.abs(c.valorTotal) : Math.abs(c.valorTotal)), 0);
                const vf = u.valorOriginal + cTot;
                const active = selected?.id === u.id;
                return (
                  <button
                    key={u.id}
                    type="button"
                    onClick={() => setSelectedId(u.id)}
                    className={`w-full rounded-xl border p-3.5 text-left transition-colors ${
                      active
                        ? 'border-[#D94826] bg-[#FDF0EC]'
                        : 'border-[#E8DFD3] bg-white hover:border-[#D0C0AE]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-bold text-[#2D1B14] truncate">
                        {getSeloUhDisplay(u)}
                      </span>
                      <span className="font-mono text-[11px] font-semibold text-[#5E4B42] tabular-nums shrink-0">
                        {formatCurrencyBRL(vf)}
                      </span>
                    </div>
                    <p className="mt-1 text-xs font-semibold text-[#231611] truncate">
                      {u.cabecalho.proprietario}
                    </p>
                    <p className="mt-0.5 text-[11px] text-[#857065] truncate">
                      {u.cabecalho.cidade} · {u.itens.length} serv. ·{' '}
                      {u.complementos.filter((c) => c.incluir).length} comp.
                    </p>
                  </button>
                );
              })}
            </div>
          </aside>

          {/* Painel da UH Selecionada */}
          {selected && (
            <section className="space-y-4 lg:col-span-9">
              {/* Barra de Ações da UH */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E8DFD3] bg-white p-4">
                <div>
                  <h2 className="font-display text-lg font-bold text-[#2D1B14]">
                    {getSeloUhDisplay(selected)} · {selected.cabecalho.proprietario}
                  </h2>
                  <p className="mt-0.5 text-xs text-[#857065]">
                    {selected.cabecalho.poligonal} · {selected.cabecalho.cidade}/
                    {selected.cabecalho.estado} · {selected.cabecalho.auditoriaReconciliacao}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onSendToWireCalc(selected)}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#2D1B14] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#3F261C] whitespace-nowrap"
                  >
                    <Ruler className="h-3.5 w-3.5" />
                    <span>Calcular Fios</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onLinkToSelos(selected)}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#D8CBB9] bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-[#FCF9F4] whitespace-nowrap"
                  >
                    <Link2 className="h-3.5 w-3.5" />
                    <span>Enviar p/ Selos</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      exportarPlanilhaIndividualUh(selected, sinapiDoSeloSelecionado);
                      onToast('Planilha individual da UH baixada.', 'ok');
                    }}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#D8CBB9] bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-[#FCF9F4] whitespace-nowrap"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>XLSX UH</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const blob = exportarPdfUnificadoUh(selected);
                      const url = URL.createObjectURL(blob);
                      const link = document.createElement('a');
                      link.href = url;
                      link.download = `RELATORIO_UNIFICADO_${(selected.cabecalho.selo || 'UH').replace(/[^A-Za-z0-9_]/g, '_')}.pdf`;
                      document.body.appendChild(link);
                      link.click();
                      link.remove();
                      setTimeout(() => URL.revokeObjectURL(url), 30_000);
                      onToast('Relatório PDF unificado baixado.', 'ok');
                    }}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#D8CBB9] bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-[#FCF9F4] whitespace-nowrap"
                  >
                    <FileText className="h-3.5 w-3.5" />
                    <span>PDF</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      baixarSvgCroqui(selected);
                      onToast('Croqui SVG baixado.', 'ok');
                    }}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#D8CBB9] bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-[#FCF9F4] whitespace-nowrap"
                  >
                    <ImageIcon className="h-3.5 w-3.5" />
                    <span>SVG</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteUnit(selected)}
                    className="inline-flex min-h-[36px] items-center justify-center rounded-lg border border-[#E8DFD3] px-2.5 text-[#857065] hover:bg-red-50 hover:text-red-700"
                    aria-label="Excluir UH"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {/* Abas Internas */}
              <div className="flex flex-wrap items-center gap-1 rounded-lg bg-[#F5ECE2] p-1">
                {[
                  { id: 'resumo', label: 'Resumo' },
                  { id: 'laudo', label: `Laudo (${selected.itens.length})` },
                  {
                    id: 'complementos',
                    label: `Complementos (${selected.complementos.filter((c) => c.incluir).length})`,
                  },
                  { id: 'memoria', label: 'Croqui & Memória' },
                  { id: 'banco', label: 'Banco SINAPI PE' },
                ].map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() =>
                      setSubTab(
                        t.id as
                          | 'resumo'
                          | 'laudo'
                          | 'complementos'
                          | 'memoria'
                          | 'banco'
                      )
                    }
                    className={`min-h-[36px] rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                      subTab === t.id
                        ? 'bg-white text-[#2D1B14] shadow-sm'
                        : 'text-[#5E4B42] hover:text-[#231611]'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              {/* SubTab: RESUMO */}
              {subTab === 'resumo' && (
                <div className="grid gap-4 lg:grid-cols-2">
                  <div className="rounded-xl border border-[#E8DFD3] bg-white p-5 space-y-3">
                    <h3 className="text-sm font-semibold text-[#231611]">
                      Identificação da Unidade
                    </h3>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <label className="text-xs font-medium text-[#5E4B42]">
                        Selo / UH (ex.: A01)
                        <div className="mt-1 flex items-center gap-2">
                          <input
                            value={selected.cabecalho.selo}
                            onChange={(e) =>
                              updateSelected((u) => ({
                                ...u,
                                cabecalho: { ...u.cabecalho, selo: e.target.value },
                              }))
                            }
                            className="w-full rounded-lg border border-[#D8CBB9] px-3 py-2 font-mono text-sm text-[#231611]"
                            title="Chave base do Selo usada para isolar a tabela SINAPI (ex.: A, B)"
                          />
                          <span className="inline-flex min-h-[38px] items-center rounded-lg border border-[#E8DFD3] bg-[#FDF0EC] px-2.5 font-mono text-xs font-bold text-[#2D1B14] whitespace-nowrap shrink-0">
                            {getSeloUhDisplay(selected)}
                          </span>
                        </div>
                      </label>
                      <label className="text-xs font-medium text-[#5E4B42]">
                        Beneficiário
                        <input
                          value={selected.cabecalho.proprietario}
                          onChange={(e) =>
                            updateSelected((u) => ({
                              ...u,
                              cabecalho: {
                                ...u.cabecalho,
                                proprietario: e.target.value.toUpperCase(),
                              },
                            }))
                          }
                          className="mt-1 w-full rounded-lg border border-[#D8CBB9] px-3 py-2 text-sm text-[#231611]"
                        />
                      </label>
                      <label className="text-xs font-medium text-[#5E4B42]">
                        Município
                        <input
                          value={selected.cabecalho.cidade}
                          onChange={(e) =>
                            updateSelected((u) => ({
                              ...u,
                              cabecalho: {
                                ...u.cabecalho,
                                cidade: e.target.value.toUpperCase(),
                              },
                            }))
                          }
                          className="mt-1 w-full rounded-lg border border-[#D8CBB9] px-3 py-2 text-sm text-[#231611]"
                        />
                      </label>
                      <label className="text-xs font-medium text-[#5E4B42]">
                        Poligonal
                        <input
                          value={selected.cabecalho.poligonal}
                          onChange={(e) =>
                            updateSelected((u) => ({
                              ...u,
                              cabecalho: {
                                ...u.cabecalho,
                                poligonal: e.target.value.toUpperCase(),
                              },
                            }))
                          }
                          className="mt-1 w-full rounded-lg border border-[#D8CBB9] px-3 py-2 text-sm text-[#231611]"
                        />
                      </label>
                      <label className="text-xs font-medium text-[#5E4B42]">
                        CPF
                        <input
                          value={selected.cabecalho.cpf}
                          onChange={(e) =>
                            updateSelected((u) => ({
                              ...u,
                              cabecalho: { ...u.cabecalho, cpf: e.target.value },
                            }))
                          }
                          className="mt-1 w-full rounded-lg border border-[#D8CBB9] px-3 py-2 font-mono text-sm text-[#231611]"
                        />
                      </label>
                      <label className="text-xs font-medium text-[#5E4B42]">
                        Diagnóstico WC
                        <select
                          value={classificarStatusWcBinario(
                            selected.cabecalho.diagnosticoWc
                          )}
                          onChange={(e) =>
                            updateSelected((u) => ({
                              ...u,
                              cabecalho: {
                                ...u.cabecalho,
                                diagnosticoWc: (e.target.value === 'conforme'
                                  ? 'existente_com_reforma'
                                  : 'ausente') as MorarBemUnit['cabecalho']['diagnosticoWc'],
                              },
                            }))
                          }
                          className={`mt-1 w-full rounded-lg border px-3 py-2 text-sm font-semibold ${
                            classificarStatusWcBinario(
                              selected.cabecalho.diagnosticoWc
                            ) === 'conforme'
                              ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                              : 'border-red-300 bg-red-50 text-red-900'
                          }`}
                        >
                          <option value="conforme">Conforme</option>
                          <option value="ausente">Ausente</option>
                        </select>
                      </label>
                    </div>
                    {(() => {
                      const cross = cruzarCeramicaWc(selected);
                      return (
                        <div
                          className={`rounded-lg border p-3 text-xs ${
                            cross.ceramicaWcFinal
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-950'
                              : 'border-red-200 bg-red-50 text-red-950'
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-semibold">
                              Cerâmica no WC:{' '}
                              {cross.ceramicaWcFinal ? 'SIM (Com Cerâmica)' : 'NÃO (Sem Cerâmica)'}
                            </span>
                            <span className="font-mono text-[11px] opacity-80">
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
                          <p className="mt-1 text-[11px] text-slate-700">
                            {cross.outrosServicosTags.length > 0 ? (
                              <>
                                Outros serviços no WC:{' '}
                                <strong>{cross.outrosServicosTags.join(' · ')}</strong>
                              </>
                            ) : (
                              'Nenhum serviço acessório de WC (bacia, chuveiro, pia) identificado.'
                            )}
                          </p>
                        </div>
                      );
                    })()}
                  </div>

                  <div className="rounded-xl border border-[#E8DFD3] bg-white p-5 space-y-3">
                    <h3 className="text-sm font-semibold text-[#231611]">
                      Quadro Resumo Financeiro (Trava {formatCurrencyBRL(selected.limiteOrcamento)})
                    </h3>
                    <div className="divide-y divide-[#EFE7DC] text-sm">
                      <div className="flex justify-between py-2.5">
                        <span className="text-[#5E4B42]">Teto do Programa</span>
                        <span className="font-mono font-semibold tabular-nums">
                          {formatCurrencyBRL(selected.limiteOrcamento)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between py-2.5">
                        <span className="text-[#5E4B42]">
                          Valor Original da OS (editável)
                        </span>
                        <input
                          type="number"
                          step="0.01"
                          value={selected.valorOriginal}
                          onChange={(e) => {
                            const v = Number.parseFloat(e.target.value) || 0;
                            updateSelected((u) => ({
                              ...u,
                              valorOriginal: v,
                              saldoInicial: Math.max(0, u.limiteOrcamento - v),
                            }));
                          }}
                          className="w-36 rounded-lg border border-[#D8CBB9] px-2.5 py-1 text-right font-mono text-sm font-semibold tabular-nums"
                        />
                      </div>
                      <div className="flex justify-between py-2.5">
                        <span className="text-[#5E4B42]">
                          Saldo Disponível Inicial
                        </span>
                        <span className="font-mono tabular-nums">
                          {formatCurrencyBRL(
                            Math.max(
                              0,
                              selected.limiteOrcamento - selected.valorOriginal
                            )
                          )}
                        </span>
                      </div>
                      <div className="flex justify-between py-2.5">
                        <span className="text-[#5E4B42]">
                          Complementos Regulamentares
                        </span>
                        <span className="font-mono tabular-nums">
                          {formatCurrencyBRL(compTotal)}
                        </span>
                      </div>
                      <div className="flex justify-between py-3 text-base">
                        <span className="font-semibold text-[#231611]">
                          Valor Final Proposto
                        </span>
                        <span
                          className={`font-mono font-bold tabular-nums ${
                            estouro ? 'text-red-700' : 'text-emerald-800'
                          }`}
                        >
                          {formatCurrencyBRL(valorFinal)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between pt-3">
                        <span className="text-xs font-medium text-[#5E4B42]">
                          Situação do Teto
                        </span>
                        <span
                          className={`text-xs font-bold ${
                            estouro ? 'text-red-700' : 'text-emerald-800'
                          }`}
                        >
                          {estouro
                            ? `ESTOURO (${formatCurrencyBRL(valorFinal - selected.limiteOrcamento)})`
                            : `DENTRO DO TETO (saldo ${formatCurrencyBRL(selected.limiteOrcamento - valorFinal)})`}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* SubTab: LAUDO ORIGINAL */}
              {subTab === 'laudo' && (
                <div className="table-scroll rounded-xl border border-[#E8DFD3] bg-white">
                  <table className="w-full min-w-[760px] border-collapse text-xs">
                    <thead>
                      <tr className="bg-[#2D1B14] text-left text-white">
                        <th className="px-3 py-3 text-center">Cód.</th>
                        <th className="px-3 py-3">Categoria</th>
                        <th className="px-3 py-3">Discriminação</th>
                        <th className="px-3 py-3 text-center">Und</th>
                        <th className="px-3 py-3 text-right">Qtd</th>
                        <th className="px-3 py-3 text-right">Unit.</th>
                        <th className="px-3 py-3 text-right">Total</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EFE7DC]">
                      {selected.itens.length === 0 ? (
                        <tr>
                          <td
                            colSpan={7}
                            className="px-4 py-10 text-center text-sm text-[#857065]"
                          >
                            Nenhum item extraído do PDF. Você pode ajustar o valor
                            original da OS na aba Resumo ou adicionar complementos.
                          </td>
                        </tr>
                      ) : (
                        selected.itens.map((it) => (
                          <tr key={it.id} className="hover:bg-[#FCF9F4]">
                            <td className="px-3 py-2.5 text-center font-mono font-semibold text-[#D94826]">
                              {it.codigoSinapi}
                            </td>
                            <td className="px-3 py-2.5 text-[#5E4B42]">
                              {it.categoria}
                            </td>
                            <td className="px-3 py-2.5 text-[#231611]">
                              {it.descricao}
                            </td>
                            <td className="px-3 py-2.5 text-center">
                              {it.unidade}
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                              {it.quantidade.toFixed(2)}
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                              {formatCurrencyBRL(it.valorUnitario)}
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono font-semibold tabular-nums">
                              {formatCurrencyBRL(it.valorTotal)}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              )}

              {/* SubTab: COMPLEMENTOS (com caixas suspensas de Ambiente e Serviço SINAPI) */}
              {subTab === 'complementos' && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs text-[#5E4B42]">
                      Total ativos:{' '}
                      <strong className="font-mono text-[#231611]">
                        {formatCurrencyBRL(compTotal)}
                      </strong>{' '}
                      · Final:{' '}
                      <strong
                        className={`font-mono ${
                          estouro ? 'text-red-700' : 'text-emerald-800'
                        }`}
                      >
                        {formatCurrencyBRL(valorFinal)}
                      </strong>
                    </p>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={handleRecalcComps}
                        className="min-h-[36px] rounded-lg border border-[#E8DFD3] bg-[#FDF0EC] px-3 py-1.5 text-xs font-semibold text-[#D94826] hover:bg-[#FBE2DA]"
                      >
                        Gerar proposta completa
                      </button>
                      <button
                        type="button"
                        onClick={handleAddComplement}
                        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>Adicionar Serviço</span>
                      </button>
                    </div>
                  </div>

                  <div className="table-scroll rounded-xl border border-[#E8DFD3] bg-white">
                    <table className="w-full min-w-[920px] border-collapse text-xs">
                      <thead>
                        <tr className="bg-emerald-700 text-left text-white">
                          <th className="px-2 py-3 text-center">Ativo</th>
                          <th className="px-2 py-3">Ambiente</th>
                          <th className="px-2 py-3">Serviço SINAPI PE</th>
                          <th className="px-2 py-3 text-center">Und</th>
                          <th className="px-2 py-3 text-right">Qtd</th>
                          <th className="px-2 py-3 text-right">Unit. (R$)</th>
                          <th className="px-2 py-3 text-right">Total (R$)</th>
                          <th className="px-2 py-3 text-center">Rem.</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#EFE7DC]">
                        {selected.complementos.length === 0 ? (
                          <tr>
                            <td
                              colSpan={8}
                              className="px-4 py-10 text-center text-sm text-[#857065]"
                            >
                              Sem complementos. Clique em &ldquo;Gerar proposta completa&rdquo; ou &ldquo;Adicionar Serviço&rdquo;.
                            </td>
                          </tr>
                        ) : (
                          selected.complementos.map((comp) => (
                            <tr key={comp.id} className="hover:bg-[#FCF9F4]">
                              <td className="px-2 py-2 text-center">
                                <input
                                  type="checkbox"
                                  checked={comp.incluir}
                                  onChange={(e) =>
                                    updateSelected((u) => ({
                                      ...u,
                                      complementos: u.complementos.map((c) =>
                                        c.id === comp.id
                                          ? { ...c, incluir: e.target.checked }
                                          : c
                                      ),
                                    }))
                                  }
                                />
                              </td>
                              <td className="px-2 py-2">
                                <select
                                  value={comp.ambiente}
                                  onChange={(e) =>
                                    updateSelected((u) => ({
                                      ...u,
                                      complementos: u.complementos.map((c) =>
                                        c.id === comp.id
                                          ? { ...c, ambiente: e.target.value }
                                          : c
                                      ),
                                    }))
                                  }
                                  className="w-44 rounded border border-[#D8CBB9] bg-white px-2 py-1 text-xs"
                                >
                                  {LISTA_AMBIENTES_PADRAO.map((a) => (
                                    <option key={a} value={a}>
                                      {a}
                                    </option>
                                  ))}
                                </select>
                              </td>
                              <td className="px-2 py-2">
                                <select
                                  value={comp.codigoSinapi}
                                  onChange={(e) => {
                                    const s = sinapiDoSeloSelecionado[e.target.value];
                                    if (!s) return;
                                    updateSelected((u) => ({
                                      ...u,
                                      complementos: u.complementos.map((c) =>
                                        c.id === comp.id
                                          ? {
                                              ...c,
                                              codigoSinapi: s.codigo,
                                              descricao: s.descricao,
                                              categoria: s.categoria,
                                              unidade: s.unidade,
                                              valorUnitario: s.precoUnitario,
                                              valorTotal: Number(
                                                (c.quantidade * s.precoUnitario).toFixed(2)
                                              ),
                                            }
                                          : c
                                      ),
                                    }));
                                  }}
                                  className="w-72 rounded border border-[#D8CBB9] bg-white px-2 py-1 text-xs"
                                >
                                  {Object.values(sinapiDoSeloSelecionado).map((s) => (
                                    <option key={s.codigo} value={s.codigo}>
                                      {s.codigo} — {s.descricao.slice(0, 48)} (R$ {s.precoUnitario.toFixed(2)})
                                    </option>
                                  ))}
                                </select>
                              </td>
                              <td className="px-2 py-2 text-center font-mono">
                                {comp.unidade}
                              </td>
                              <td className="px-2 py-2 text-right">
                                <input
                                  type="number"
                                  step="0.01"
                                  value={comp.quantidade}
                                  onChange={(e) => {
                                    const q = Number.parseFloat(e.target.value) || 0;
                                    updateSelected((u) => ({
                                      ...u,
                                      complementos: u.complementos.map((c) =>
                                        c.id === comp.id
                                          ? {
                                              ...c,
                                              quantidade: q,
                                              valorTotal: Number(
                                                (q * c.valorUnitario).toFixed(2)
                                              ),
                                            }
                                          : c
                                      ),
                                    }));
                                  }}
                                  className="w-20 rounded border border-[#D8CBB9] px-2 py-1 text-right font-mono tabular-nums"
                                />
                              </td>
                              <td className="px-2 py-2 text-right font-mono tabular-nums">
                                {formatCurrencyBRL(comp.valorUnitario)}
                              </td>
                              <td className="px-2 py-2 text-right font-mono font-semibold tabular-nums">
                                {formatCurrencyBRL(comp.valorTotal)}
                              </td>
                              <td className="px-2 py-2 text-center">
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateSelected((u) => ({
                                      ...u,
                                      complementos: u.complementos.filter(
                                        (c) => c.id !== comp.id
                                      ),
                                    }))
                                  }
                                  className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-700"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* SubTab: CROQUI & MEMÓRIA DE CÁLCULO (inclui pontos elétricos e OCR!) */}
              {subTab === 'memoria' && (
                <div className="space-y-4">
                  {/* Card OCR do Croqui do PDF */}
                  <div className="rounded-xl border border-[#E8DFD3] bg-[#FDF0EC]/50 p-4">
                    <input
                      ref={ocrPdfRef}
                      type="file"
                      accept=".pdf,application/pdf"
                      className="hidden"
                      onChange={handleRunCroquiOcr}
                    />
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                      <div>
                        <h3 className="text-sm font-semibold text-[#2D1B14]">
                          Leitura do Croqui no PDF (OCR)
                        </h3>
                        <p className="mt-0.5 text-xs text-[#5E4B42]">
                          Lê a imagem do croqui na página 2 do laudo PDF para extrair
                          pé-direito (PD), área total, cotas em cm e cômodos como Hall
                          de entrada.
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={ocrBusy}
                        onClick={() => ocrPdfRef.current?.click()}
                        className="inline-flex min-h-[38px] items-center justify-center gap-2 rounded-lg bg-[#2D1B14] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#3F261C] disabled:opacity-60 whitespace-nowrap"
                      >
                        <ScanSearch className="h-4 w-4" />
                        <span>
                          {ocrBusy ? ocrProgress || 'Lendo...' : 'Ler Croqui do PDF (OCR)'}
                        </span>
                      </button>
                    </div>

                    {(() => {
                      const memRes = ocrResultByUnit[selected.id];
                      const savedOcr = selected.croquiOcr;
                      const activeOcr = memRes || savedOcr;
                      if (!activeOcr) return null;
                      return (
                        <div className="mt-4 grid gap-4 border-t border-[#E8DFD3]/70 pt-4 md:grid-cols-12">
                          {memRes?.previewDataUrl && (
                            <div className="md:col-span-5">
                              <img
                                src={memRes.previewDataUrl}
                                alt={`Croqui extraído da página ${memRes.pageNumber}`}
                                className="max-h-64 w-full rounded-lg border border-[#E8DFD3] bg-white object-contain"
                              />
                            </div>
                          )}
                          <div
                            className={`space-y-3 text-xs ${
                              memRes?.previewDataUrl ? 'md:col-span-7' : 'md:col-span-12'
                            }`}
                          >
                            <div className="flex flex-wrap gap-3 font-mono text-slate-800">
                              <span className="rounded border border-[#E8DFD3] bg-white px-2.5 py-1">
                                PD:{' '}
                                <strong>
                                  {activeOcr.peDireito
                                    ? `${activeOcr.peDireito.toFixed(2)} m`
                                    : '—'}
                                </strong>
                              </span>
                              <span className="rounded border border-[#E8DFD3] bg-white px-2.5 py-1">
                                Área Total:{' '}
                                <strong>
                                  {activeOcr.areaTotalM2
                                    ? `${activeOcr.areaTotalM2.toFixed(2)} m²`
                                    : '—'}
                                </strong>
                              </span>
                              <span className="rounded border border-[#E8DFD3] bg-white px-2.5 py-1">
                                Cotas (cm):{' '}
                                <strong>
                                  {activeOcr.cotasCm.length > 0
                                    ? activeOcr.cotasCm.slice(0, 12).join(', ')
                                    : '—'}
                                </strong>
                              </span>
                            </div>

                            {activeOcr.comodosDetectados.length > 0 ? (
                              <div className="rounded-lg border border-[#E8DFD3] bg-white p-3">
                                <p className="mb-1.5 font-semibold text-slate-800">
                                  Cômodos detectados ({activeOcr.comodosDetectados.length}):
                                </p>
                                <div className="grid gap-1.5 sm:grid-cols-2">
                                  {activeOcr.comodosDetectados.map((c, idx) => (
                                    <div
                                      key={`${c.nome}-${idx}`}
                                      className="flex items-center justify-between rounded bg-[#FCF9F4] px-2.5 py-1 font-mono"
                                    >
                                      <span className="text-slate-800">{c.nome}</span>
                                      <span className="font-semibold text-[#D94826]">
                                        {c.areaM2.toFixed(2)} m²
                                        {c.largura && c.comprimento
                                          ? ` (${c.largura.toFixed(2)}×${c.comprimento.toFixed(2)})`
                                          : ''}
                                      </span>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            ) : (
                              <p className="text-[#5E4B42]">
                                Nenhum par cômodo + área (m²) reconhecido automaticamente.
                              </p>
                            )}

                            <div className="flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                onClick={handleApplyCroquiOcr}
                                disabled={
                                  activeOcr.comodosDetectados.length === 0 &&
                                  !activeOcr.peDireito
                                }
                                className="inline-flex min-h-[34px] items-center rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                              >
                                Aplicar Dimensões no Croqui
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })()}
                  </div>

                  <div className="table-scroll rounded-xl border border-[#E8DFD3] bg-white">
                    <table className="w-full min-w-[980px] border-collapse text-xs">
                      <thead>
                        <tr className="bg-amber-600 text-left text-white">
                          <th className="px-2.5 py-3">Ambiente</th>
                          <th className="px-2 py-3 text-right">Larg (m)</th>
                          <th className="px-2 py-3 text-right">Comp (m)</th>
                          <th className="px-2 py-3 text-right">Pé-dir (m)</th>
                          <th className="px-2 py-3 text-right">Área m²</th>
                          <th className="px-2 py-3 text-right">Reboco m²</th>
                          <th className="px-2 py-3 text-center">Luz</th>
                          <th className="px-2 py-3 text-center">Int.</th>
                          <th className="px-2 py-3 text-center">TUG 10A</th>
                          <th className="px-2 py-3 text-center">TUE 20A</th>
                          <th className="px-2 py-3 text-center">Chuv.</th>
                          <th className="px-2 py-3 text-right">Dist. QDC (m)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#EFE7DC]">
                        {selected.ambientes.map((a) => (
                          <tr key={a.id} className="hover:bg-[#FCF9F4]">
                            <td className="px-2.5 py-2 font-medium text-[#231611]">
                              {a.nome}
                            </td>
                            <td className="px-2 py-2 text-right">
                              <input
                                type="number"
                                step="0.1"
                                value={a.largura}
                                onChange={(e) =>
                                  handleChangeRoom(a.id, {
                                    largura: Number.parseFloat(e.target.value) || 0,
                                  })
                                }
                                className="w-16 rounded border border-[#D8CBB9] px-1.5 py-1 text-right font-mono tabular-nums"
                              />
                            </td>
                            <td className="px-2 py-2 text-right">
                              <input
                                type="number"
                                step="0.1"
                                value={a.comprimento}
                                onChange={(e) =>
                                  handleChangeRoom(a.id, {
                                    comprimento: Number.parseFloat(e.target.value) || 0,
                                  })
                                }
                                className="w-16 rounded border border-[#D8CBB9] px-1.5 py-1 text-right font-mono tabular-nums"
                              />
                            </td>
                            <td className="px-2 py-2 text-right">
                              <input
                                type="number"
                                step="0.1"
                                value={a.peDireito}
                                onChange={(e) =>
                                  handleChangeRoom(a.id, {
                                    peDireito: Number.parseFloat(e.target.value) || 2.7,
                                  })
                                }
                                className="w-16 rounded border border-[#D8CBB9] px-1.5 py-1 text-right font-mono tabular-nums"
                              />
                            </td>
                            <td className="px-2 py-2 text-right font-mono font-semibold text-[#D94826] tabular-nums">
                              {a.areaM2.toFixed(2)}
                            </td>
                            <td className="px-2 py-2 text-right font-mono tabular-nums">
                              {a.rebocoM2.toFixed(2)}
                            </td>
                            <td className="px-2 py-2 text-center">
                              <input
                                type="number"
                                min="0"
                                value={a.pontosLuz}
                                onChange={(e) =>
                                  handleChangeRoom(a.id, {
                                    pontosLuz: Number.parseInt(e.target.value, 10) || 0,
                                  })
                                }
                                className="w-12 rounded border border-[#D8CBB9] px-1 py-1 text-center font-mono"
                              />
                            </td>
                            <td className="px-2 py-2 text-center">
                              <input
                                type="number"
                                min="0"
                                value={a.interruptores}
                                onChange={(e) =>
                                  handleChangeRoom(a.id, {
                                    interruptores:
                                      Number.parseInt(e.target.value, 10) || 0,
                                  })
                                }
                                className="w-12 rounded border border-[#D8CBB9] px-1 py-1 text-center font-mono"
                              />
                            </td>
                            <td className="px-2 py-2 text-center">
                              <input
                                type="number"
                                min="0"
                                value={a.tomadas10a}
                                onChange={(e) =>
                                  handleChangeRoom(a.id, {
                                    tomadas10a:
                                      Number.parseInt(e.target.value, 10) || 0,
                                  })
                                }
                                className="w-12 rounded border border-[#D8CBB9] px-1 py-1 text-center font-mono"
                              />
                            </td>
                            <td className="px-2 py-2 text-center">
                              <input
                                type="number"
                                min="0"
                                value={a.tomadas20a}
                                onChange={(e) =>
                                  handleChangeRoom(a.id, {
                                    tomadas20a:
                                      Number.parseInt(e.target.value, 10) || 0,
                                  })
                                }
                                className="w-12 rounded border border-[#D8CBB9] px-1 py-1 text-center font-mono"
                              />
                            </td>
                            <td className="px-2 py-2 text-center">
                              <input
                                type="number"
                                min="0"
                                value={a.pontoChuveiro}
                                onChange={(e) =>
                                  handleChangeRoom(a.id, {
                                    pontoChuveiro:
                                      Number.parseInt(e.target.value, 10) || 0,
                                  })
                                }
                                className="w-12 rounded border border-[#D8CBB9] px-1 py-1 text-center font-mono"
                              />
                            </td>
                            <td className="px-2 py-2 text-right">
                              <input
                                type="number"
                                step="0.1"
                                min="0.5"
                                value={a.distanciaQdcM}
                                onChange={(e) =>
                                  handleChangeRoom(a.id, {
                                    distanciaQdcM:
                                      Number.parseFloat(e.target.value) || 2,
                                  })
                                }
                                className="w-16 rounded border border-[#D8CBB9] px-1.5 py-1 text-right font-mono tabular-nums"
                              />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* Preview visual seguro do Croqui SVG (via data URI em <img>, sem injeção de HTML bruto) */}
                  <div className="rounded-xl border border-[#E8DFD3] bg-white p-4">
                    <div className="mb-3 flex items-center justify-between">
                      <p className="text-xs font-semibold text-slate-700">
                        Pré-visualização do Croqui Técnico (SVG)
                      </p>
                      <button
                        type="button"
                        onClick={() => baixarSvgCroqui(selected)}
                        className="text-xs font-semibold text-[#D94826] hover:underline"
                      >
                        Baixar arquivo .svg
                      </button>
                    </div>
                    <img
                      src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(
                        gerarSvgCroqui(selected)
                      )}`}
                      alt={`Croqui técnico de ambientes da unidade ${selected.cabecalho.selo}`}
                      className="w-full rounded-lg border border-slate-100 bg-white"
                    />
                  </div>
                </div>
              )}

              {/* SubTab: BANCO DE PREÇOS SINAPI PE POR SELO */}
              {subTab === 'banco' && (
                <div className="space-y-3">
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                    <input
                      type="text"
                      value={sinapiSearch}
                      onChange={(e) => setSinapiSearch(e.target.value)}
                      placeholder="Filtrar por código SINAPI, grupo, descrição ou Selo..."
                      className="min-h-[38px] w-full max-w-md rounded-lg border border-[#D8CBB9] bg-white px-3 text-sm outline-none focus:border-blue-600"
                    />
                    <select
                      value={sinapiSeloFilter}
                      onChange={(e) => setSinapiSeloFilter(e.target.value)}
                      className="min-h-[38px] rounded-lg border border-[#D8CBB9] bg-white px-3 text-xs font-semibold text-slate-800 outline-none focus:border-blue-600"
                    >
                      <option value="ativo">
                        Selo da UH selecionada (Selo {seloAtivoChave})
                      </option>
                      <option value="todos">
                        Todos os Selos (comparar preços diferentes)
                      </option>
                      {selosDisponiveisBanco.map((sk) => (
                        <option key={sk} value={sk}>
                          Apenas Selo {sk} ({Object.keys(sinapiPorSelo[sk] || {}).length} itens)
                        </option>
                      ))}
                      <option value="global">Tabela de Referência PE (Base)</option>
                    </select>
                  </div>
                  <div className="table-scroll rounded-xl border border-[#E8DFD3] bg-white">
                    <table className="w-full min-w-[820px] border-collapse text-xs">
                      <thead>
                        <tr className="bg-[#2D1B14] text-left text-white">
                          <th className="px-3 py-3 text-center">Selo</th>
                          <th className="px-3 py-3 text-center">Código</th>
                          <th className="px-3 py-3">Categoria</th>
                          <th className="px-3 py-3">Descrição Oficial</th>
                          <th className="px-3 py-3 text-center">Und</th>
                          <th className="px-3 py-3 text-right">Preço Unit. (R$)</th>
                          <th className="px-3 py-3 text-center">Ocorrências</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#EFE7DC]">
                        {sinapiList.map((s, idx) => (
                          <tr key={`${s.seloOrigem}-${s.codigo}-${idx}`} className="hover:bg-[#FCF9F4]">
                            <td className="px-3 py-2 text-center font-mono font-bold text-slate-700 whitespace-nowrap">
                              {s.seloOrigem}
                            </td>
                            <td className="px-3 py-2 text-center font-mono font-semibold text-[#D94826]">
                              {s.codigo}
                            </td>
                            <td className="px-3 py-2 text-[#5E4B42]">
                              {s.categoria}
                            </td>
                            <td className="px-3 py-2 text-[#231611]">
                              {s.descricao}
                            </td>
                            <td className="px-3 py-2 text-center font-mono">
                              {s.unidade}
                            </td>
                            <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums">
                              {formatCurrencyBRL(s.precoUnitario)}
                            </td>
                            <td className="px-3 py-2 text-center font-mono tabular-nums">
                              {s.ocorrencias}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </section>
          )}
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteUnit)}
        title="Excluir unidade habitacional?"
        description={`Remover "${deleteUnit ? getSeloUhDisplay(deleteUnit) : ''} — ${deleteUnit?.cabecalho.proprietario}" e seus complementos do banco local?`}
        confirmLabel="Excluir"
        variant="danger"
        onConfirm={() => {
          if (deleteUnit) {
            const next = units.filter((u) => u.id !== deleteUnit.id);
            onChangeUnits(next);
            setSelectedId(next[0]?.id || '');
            onToast('UH removida.', 'info');
          }
          setDeleteUnit(null);
        }}
        onCancel={() => setDeleteUnit(null)}
      />
    </div>
  );
};
