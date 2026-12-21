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
  CloudUpload,
  FolderUp,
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
  criarAmbientesPadraoUh,
  recalcularMetricasAmbiente,
} from '../lib/sinapiDictionary';
import { formatCurrencyBRL, uid } from '../lib/db';
import {
  baixarSvgCroqui,
  exportarPdfUnificadoUh,
  exportarPlanilhaIndividualUh,
  exportarResumoGeralMorarBem,
  gerarComplementosDentroDoTeto,
  gerarSvgCroqui,
  processarLaudoPdf,
} from '../lib/morarBemEngine';
import { ConfirmModal } from './ConfirmModal';
import {
  FOLDER_INPUT_ATTRS,
  coletarArquivosDoDrop,
  isPdfFile,
} from '../lib/fileCollector';

interface MorarBemViewProps {
  units: MorarBemUnit[];
  sinapiBanco: Record<string, SinapiPriceEntry>;
  onChangeUnits: (next: MorarBemUnit[]) => void;
  onUpdateSinapi: (next: Record<string, SinapiPriceEntry>) => void;
  onSendToWireCalc: (unit: MorarBemUnit) => void;
  onLinkToSelos: (unit: MorarBemUnit) => void;
  onUploadBlobToDrive?: (
    name: string,
    blob: Blob,
    mimeType: string
  ) => Promise<void>;
  isDriveConnected: boolean;
  onToast: (msg: string, tone?: 'ok' | 'err' | 'info') => void;
}

export const MorarBemView: React.FC<MorarBemViewProps> = ({
  units,
  sinapiBanco,
  onChangeUnits,
  onUpdateSinapi,
  onSendToWireCalc,
  onLinkToSelos,
  onUploadBlobToDrive,
  isDriveConnected,
  onToast,
}) => {
  const pdfRef = useRef<HTMLInputElement>(null);
  const folderRef = useRef<HTMLInputElement>(null);
  const [selectedId, setSelectedId] = useState<string>(units[0]?.id || '');
  const [subTab, setSubTab] = useState<
    'resumo' | 'laudo' | 'complementos' | 'memoria' | 'banco'
  >('resumo');
  const [processing, setProcessing] = useState(false);
  const [progressMsg, setProgressMsg] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const [deleteUnit, setDeleteUnit] = useState<MorarBemUnit | null>(null);
  const [sinapiSearch, setSinapiSearch] = useState('');

  const selected = useMemo(
    () => units.find((u) => u.id === selectedId) || units[0] || null,
    [units, selectedId]
  );

  const sinapiList = useMemo(() => {
    const q = sinapiSearch.trim().toLowerCase();
    return Object.values(sinapiBanco).filter(
      (s) =>
        !q ||
        s.codigo.toLowerCase().includes(q) ||
        s.descricao.toLowerCase().includes(q) ||
        s.categoria.toLowerCase().includes(q)
    );
  }, [sinapiBanco, sinapiSearch]);

  const processPdfBatch = async (rawFiles: File[]) => {
    const files = rawFiles.filter(isPdfFile);
    if (files.length === 0) {
      onToast('Nenhum arquivo PDF encontrado na seleção/pasta.', 'info');
      return;
    }

    setProcessing(true);
    const updatedBanco = { ...sinapiBanco };
    const createdUnits: MorarBemUnit[] = [];
    let failedCount = 0;

    try {
      for (let i = 0; i < files.length; i++) {
        setProgressMsg(`Lendo PDF ${i + 1}/${files.length}: ${files[i].name}`);
        try {
          const { unit, novosPrecos } = await processarLaudoPdf(
            files[i],
            updatedBanco
          );
          createdUnits.push(unit);
          novosPrecos.forEach((p) => {
            updatedBanco[p.codigo] = p;
          });
        } catch {
          failedCount += 1;
        }
      }

      if (createdUnits.length > 0) {
        onUpdateSinapi(updatedBanco);
        const nextUnits = [...createdUnits, ...units];
        onChangeUnits(nextUnits);
        setSelectedId(createdUnits[0].id);
        onToast(
          `${createdUnits.length} laudo(s) PDF processado(s)${failedCount > 0 ? ` (${failedCount} com erro)` : ''}.`,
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
      sinapiBanco,
      selected.cabecalho.diagnosticoWc
    );
    updateSelected((u) => ({
      ...u,
      saldoInicial: Number(
        Math.max(0, u.limiteOrcamento - u.valorOriginal).toFixed(2)
      ),
      complementos: comps,
    }));
    onToast('Complementos recalculados respeitando o teto de R$ 16.000,00.', 'ok');
  };

  const handleAddComplement = () => {
    if (!selected) return;
    const base = sinapiBanco['87247'] || Object.values(sinapiBanco)[0];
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
      motivoAdicao: 'Adicionado manualmente',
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

  const compTotal = selected
    ? selected.complementos
        .filter((c) => c.incluir)
        .reduce((a, c) => a + c.valorTotal, 0)
    : 0;
  const valorFinal = selected ? selected.valorOriginal + compTotal : 0;
  const estouro = selected ? valorFinal > selected.limiteOrcamento + 0.01 : false;

  const handleExportResumoGeral = async (alsoDrive = false) => {
    if (units.length === 0) {
      onToast('Adicione pelo menos uma UH antes de exportar.', 'info');
      return;
    }
    const blob = exportarResumoGeralMorarBem(units, sinapiBanco);
    onToast('00_RESUMO_GERAL_CONSOLIDADO.xlsx gerado (sem colunas Q e R).', 'ok');
    if (alsoDrive && onUploadBlobToDrive) {
      await onUploadBlobToDrive(
        '00_RESUMO_GERAL_CONSOLIDADO.xlsx',
        blob,
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
    }
  };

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
      onDrop={handleDropPdfs}
    >
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-xs font-medium text-slate-500">
            Teto R$ 16.000,00 · SINAPI PE · Sem colunas Q e R · Croqui SVG editável
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-950">
            Otimizador Morar Bem PE
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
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
          <button
            type="button"
            onClick={() => pdfRef.current?.click()}
            disabled={processing}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-blue-900 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-blue-800 whitespace-nowrap"
          >
            <FileUp className="h-4 w-4" />
            <span>{processing ? progressMsg || 'Processando...' : 'Importar Laudos PDF'}</span>
          </button>
          <button
            type="button"
            onClick={() => folderRef.current?.click()}
            disabled={processing}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3.5 py-2 text-sm font-semibold text-blue-900 transition-colors hover:bg-blue-100 whitespace-nowrap"
            title="Selecionar uma pasta inteira com laudos PDF"
          >
            <FolderUp className="h-4 w-4" />
            <span>Importar Pasta</span>
          </button>
          <button
            type="button"
            onClick={handleCreateManualUh}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            <span>Nova UH</span>
          </button>
          <button
            type="button"
            onClick={() => handleExportResumoGeral(false)}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-emerald-300 bg-emerald-50 px-4 py-2 text-sm font-semibold text-emerald-900 hover:bg-emerald-100 whitespace-nowrap"
          >
            <Download className="h-4 w-4" />
            <span>Resumo Geral XLSX</span>
          </button>
          {isDriveConnected && (
            <button
              type="button"
              onClick={() => handleExportResumoGeral(true)}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              <CloudUpload className="h-4 w-4 text-blue-900" />
              <span>Drive</span>
            </button>
          )}
        </div>
      </div>

      {units.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-10 text-center">
          <p className="text-base font-semibold text-slate-900">
            Nenhum laudo carregado ainda
          </p>
          <p className="mx-auto mt-1.5 max-w-lg text-sm text-slate-600">
            Importe um ou mais arquivos PDF de laudos do Morar Bem PE (processamento
            100% local no navegador) ou crie uma Unidade Habitacional manualmente para
            montar o croqui, complementos e cálculo de fios.
          </p>
          <div className="mt-5 flex justify-center gap-3">
            <button
              type="button"
              onClick={() => pdfRef.current?.click()}
              className="min-h-[42px] rounded-lg bg-blue-900 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800"
            >
              Selecionar PDFs
            </button>
            <button
              type="button"
              onClick={handleCreateManualUh}
              className="min-h-[42px] rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Criar UH Manual
            </button>
          </div>
        </div>
      ) : (
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Lista Lateral de UHs */}
          <aside className="space-y-2 lg:col-span-3">
            <p className="text-xs font-semibold text-slate-500">
              Unidades Habitacionais ({units.length})
            </p>
            <div className="space-y-2">
              {units.map((u) => {
                const cTot = u.complementos
                  .filter((c) => c.incluir)
                  .reduce((a, c) => a + c.valorTotal, 0);
                const vf = u.valorOriginal + cTot;
                const active = selected?.id === u.id;
                return (
                  <button
                    key={u.id}
                    type="button"
                    onClick={() => setSelectedId(u.id)}
                    className={`w-full rounded-xl border p-3.5 text-left transition-colors ${
                      active
                        ? 'border-blue-900 bg-blue-50/70'
                        : 'border-slate-200 bg-white hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-semibold text-blue-950 truncate">
                        {u.cabecalho.selo}
                      </span>
                      <span className="font-mono text-[11px] font-medium text-slate-600 tabular-nums shrink-0">
                        {formatCurrencyBRL(vf)}
                      </span>
                    </div>
                    <p className="mt-1 text-xs font-medium text-slate-800 truncate">
                      {u.cabecalho.proprietario}
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-500 truncate">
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
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4">
                <div>
                  <h2 className="font-display text-lg font-bold text-slate-950">
                    {selected.cabecalho.selo} · {selected.cabecalho.proprietario}
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {selected.cabecalho.poligonal} · {selected.cabecalho.cidade}/
                    {selected.cabecalho.estado} · {selected.cabecalho.auditoriaReconciliacao}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onSendToWireCalc(selected)}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-blue-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-800 whitespace-nowrap"
                  >
                    <Ruler className="h-3.5 w-3.5" />
                    <span>Calcular Fios</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onLinkToSelos(selected)}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                  >
                    <Link2 className="h-3.5 w-3.5" />
                    <span>Enviar p/ Selos</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      exportarPlanilhaIndividualUh(selected, sinapiBanco);
                      onToast('Planilha individual da UH baixada.', 'ok');
                    }}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>XLSX UH</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      exportarPdfUnificadoUh(selected);
                      onToast('Relatório PDF unificado baixado.', 'ok');
                    }}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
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
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                  >
                    <ImageIcon className="h-3.5 w-3.5" />
                    <span>SVG</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteUnit(selected)}
                    className="inline-flex min-h-[36px] items-center justify-center rounded-lg border border-slate-200 px-2.5 text-slate-500 hover:bg-red-50 hover:text-red-700"
                    aria-label="Excluir UH"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {/* Abas Internas */}
              <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1">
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
                        ? 'bg-white text-blue-950 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              {/* SubTab: RESUMO */}
              {subTab === 'resumo' && (
                <div className="grid gap-4 lg:grid-cols-2">
                  <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
                    <h3 className="text-sm font-semibold text-slate-900">
                      Identificação da Unidade
                    </h3>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <label className="text-xs font-medium text-slate-600">
                        Selo Identificador
                        <input
                          value={selected.cabecalho.selo}
                          onChange={(e) =>
                            updateSelected((u) => ({
                              ...u,
                              cabecalho: { ...u.cabecalho, selo: e.target.value },
                            }))
                          }
                          className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900"
                        />
                      </label>
                      <label className="text-xs font-medium text-slate-600">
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
                          className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                        />
                      </label>
                      <label className="text-xs font-medium text-slate-600">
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
                          className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                        />
                      </label>
                      <label className="text-xs font-medium text-slate-600">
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
                          className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                        />
                      </label>
                      <label className="text-xs font-medium text-slate-600">
                        CPF
                        <input
                          value={selected.cabecalho.cpf}
                          onChange={(e) =>
                            updateSelected((u) => ({
                              ...u,
                              cabecalho: { ...u.cabecalho, cpf: e.target.value },
                            }))
                          }
                          className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900"
                        />
                      </label>
                      <label className="text-xs font-medium text-slate-600">
                        Diagnóstico WC
                        <select
                          value={selected.cabecalho.diagnosticoWc}
                          onChange={(e) =>
                            updateSelected((u) => ({
                              ...u,
                              cabecalho: {
                                ...u.cabecalho,
                                diagnosticoWc: e.target
                                  .value as MorarBemUnit['cabecalho']['diagnosticoWc'],
                              },
                            }))
                          }
                          className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                        >
                          <option value="ausente">Ausente</option>
                          <option value="existente_sem_reforma">
                            Existente sem reforma
                          </option>
                          <option value="existente_com_reforma">
                            Existente com reforma
                          </option>
                          <option value="atendido_complemento">
                            Atendido via complemento
                          </option>
                          <option value="concluido">Concluído</option>
                        </select>
                      </label>
                    </div>
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
                    <h3 className="text-sm font-semibold text-slate-900">
                      Quadro Resumo Financeiro (Trava R$ 16.000,00)
                    </h3>
                    <div className="divide-y divide-slate-100 text-sm">
                      <div className="flex justify-between py-2.5">
                        <span className="text-slate-600">Teto do Programa</span>
                        <span className="font-mono font-semibold tabular-nums">
                          {formatCurrencyBRL(selected.limiteOrcamento)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between py-2.5">
                        <span className="text-slate-600">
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
                          className="w-36 rounded-lg border border-slate-300 px-2.5 py-1 text-right font-mono text-sm font-semibold tabular-nums"
                        />
                      </div>
                      <div className="flex justify-between py-2.5">
                        <span className="text-slate-600">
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
                        <span className="text-slate-600">
                          Complementos Regulamentares
                        </span>
                        <span className="font-mono tabular-nums">
                          {formatCurrencyBRL(compTotal)}
                        </span>
                      </div>
                      <div className="flex justify-between py-3 text-base">
                        <span className="font-semibold text-slate-900">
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
                        <span className="text-xs font-medium text-slate-600">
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
                <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
                  <table className="w-full min-w-[760px] border-collapse text-xs">
                    <thead>
                      <tr className="bg-blue-900 text-left text-white">
                        <th className="px-3 py-3 text-center">Cód.</th>
                        <th className="px-3 py-3">Categoria</th>
                        <th className="px-3 py-3">Discriminação</th>
                        <th className="px-3 py-3 text-center">Und</th>
                        <th className="px-3 py-3 text-right">Qtd</th>
                        <th className="px-3 py-3 text-right">Unit.</th>
                        <th className="px-3 py-3 text-right">Total</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {selected.itens.length === 0 ? (
                        <tr>
                          <td
                            colSpan={7}
                            className="px-4 py-10 text-center text-sm text-slate-500"
                          >
                            Nenhum item extraído do PDF. Você pode ajustar o valor
                            original da OS na aba Resumo ou adicionar complementos.
                          </td>
                        </tr>
                      ) : (
                        selected.itens.map((it) => (
                          <tr key={it.id} className="hover:bg-slate-50">
                            <td className="px-3 py-2.5 text-center font-mono font-semibold text-blue-900">
                              {it.codigoSinapi}
                            </td>
                            <td className="px-3 py-2.5 text-slate-600">
                              {it.categoria}
                            </td>
                            <td className="px-3 py-2.5 text-slate-900">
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
                    <p className="text-xs text-slate-600">
                      Total ativos:{' '}
                      <strong className="font-mono text-slate-900">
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
                        className="min-h-[36px] rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-900 hover:bg-blue-100"
                      >
                        Auto-otimizar no Teto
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

                  <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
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
                      <tbody className="divide-y divide-slate-200">
                        {selected.complementos.length === 0 ? (
                          <tr>
                            <td
                              colSpan={8}
                              className="px-4 py-10 text-center text-sm text-slate-500"
                            >
                              Sem complementos. Clique em &ldquo;Auto-otimizar no
                              Teto&rdquo; ou &ldquo;Adicionar Serviço&rdquo;.
                            </td>
                          </tr>
                        ) : (
                          selected.complementos.map((comp) => (
                            <tr key={comp.id} className="hover:bg-slate-50">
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
                                  className="w-44 rounded border border-slate-300 bg-white px-2 py-1 text-xs"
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
                                    const s = sinapiBanco[e.target.value];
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
                                  className="w-72 rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                                >
                                  {Object.values(sinapiBanco).map((s) => (
                                    <option key={s.codigo} value={s.codigo}>
                                      {s.codigo} — {s.descricao.slice(0, 56)}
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
                                  className="w-20 rounded border border-slate-300 px-2 py-1 text-right font-mono tabular-nums"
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

              {/* SubTab: CROQUI & MEMÓRIA DE CÁLCULO (inclui pontos elétricos!) */}
              {subTab === 'memoria' && (
                <div className="space-y-4">
                  <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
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
                      <tbody className="divide-y divide-slate-200">
                        {selected.ambientes.map((a) => (
                          <tr key={a.id} className="hover:bg-slate-50">
                            <td className="px-2.5 py-2 font-medium text-slate-900">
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
                                className="w-16 rounded border border-slate-300 px-1.5 py-1 text-right font-mono tabular-nums"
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
                                className="w-16 rounded border border-slate-300 px-1.5 py-1 text-right font-mono tabular-nums"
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
                                className="w-16 rounded border border-slate-300 px-1.5 py-1 text-right font-mono tabular-nums"
                              />
                            </td>
                            <td className="px-2 py-2 text-right font-mono font-semibold text-blue-900 tabular-nums">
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
                                className="w-12 rounded border border-slate-300 px-1 py-1 text-center font-mono"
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
                                className="w-12 rounded border border-slate-300 px-1 py-1 text-center font-mono"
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
                                className="w-12 rounded border border-slate-300 px-1 py-1 text-center font-mono"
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
                                className="w-12 rounded border border-slate-300 px-1 py-1 text-center font-mono"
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
                                className="w-12 rounded border border-slate-300 px-1 py-1 text-center font-mono"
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
                                className="w-16 rounded border border-slate-300 px-1.5 py-1 text-right font-mono tabular-nums"
                              />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* Preview visual seguro do Croqui SVG (via data URI em <img>, sem injeção de HTML bruto) */}
                  <div className="rounded-xl border border-slate-200 bg-white p-4">
                    <div className="mb-3 flex items-center justify-between">
                      <p className="text-xs font-semibold text-slate-700">
                        Pré-visualização do Croqui Técnico (SVG)
                      </p>
                      <button
                        type="button"
                        onClick={() => baixarSvgCroqui(selected)}
                        className="text-xs font-semibold text-blue-900 hover:underline"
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

              {/* SubTab: BANCO DE PREÇOS SINAPI PE */}
              {subTab === 'banco' && (
                <div className="space-y-3">
                  <input
                    type="text"
                    value={sinapiSearch}
                    onChange={(e) => setSinapiSearch(e.target.value)}
                    placeholder="Filtrar por código SINAPI, grupo ou descrição..."
                    className="min-h-[38px] w-full max-w-md rounded-lg border border-slate-300 bg-white px-3 text-sm outline-none focus:border-blue-600"
                  />
                  <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
                    <table className="w-full min-w-[760px] border-collapse text-xs">
                      <thead>
                        <tr className="bg-slate-900 text-left text-white">
                          <th className="px-3 py-3 text-center">Código</th>
                          <th className="px-3 py-3">Categoria</th>
                          <th className="px-3 py-3">Descrição Oficial</th>
                          <th className="px-3 py-3 text-center">Und</th>
                          <th className="px-3 py-3 text-right">Preço Unit. (R$)</th>
                          <th className="px-3 py-3 text-center">Ocorrências</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200">
                        {sinapiList.map((s) => (
                          <tr key={s.codigo} className="hover:bg-slate-50">
                            <td className="px-3 py-2 text-center font-mono font-semibold text-blue-900">
                              {s.codigo}
                            </td>
                            <td className="px-3 py-2 text-slate-600">
                              {s.categoria}
                            </td>
                            <td className="px-3 py-2 text-slate-900">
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
        description={`Remover "${deleteUnit?.cabecalho.selo} — ${deleteUnit?.cabecalho.proprietario}" e seus complementos do banco local?`}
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
