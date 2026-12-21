import React, { useMemo, useState } from 'react';
import {
  Plus,
  Search,
  RefreshCw,
  Trash2,
  Edit3,
  X,
  Download,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import type {
  MorarBemUnit,
  WcDiagnosticStatus,
  WcSurveyRecord,
} from '../types';
import {
  WC_CHECKLIST_ITEMS,
  criarChecklistWcVazio,
} from '../lib/sinapiDictionary';
import { uid } from '../lib/db';
import { ConfirmModal } from './ConfirmModal';

interface WcSurveyViewProps {
  surveys: WcSurveyRecord[];
  morarBemUnits: MorarBemUnit[];
  onChange: (next: WcSurveyRecord[]) => void;
  onToast: (msg: string, tone?: 'ok' | 'err' | 'info') => void;
}

const STATUS_LABELS: Record<WcDiagnosticStatus, string> = {
  ausente: 'Ausente (construir)',
  existente_sem_reforma: 'Existente sem reforma',
  existente_com_reforma: 'Existente com reforma',
  atendido_complemento: 'Atendido via complemento',
  concluido: 'Concluído',
};

export const WcSurveyView: React.FC<WcSurveyViewProps> = ({
  surveys,
  morarBemUnits,
  onChange,
  onToast,
}) => {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('todos');
  const [editing, setEditing] = useState<WcSurveyRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<WcSurveyRecord | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return surveys.filter((s) => {
      if (statusFilter !== 'todos' && s.status !== statusFilter) return false;
      if (!q) return true;
      return [s.seloUh, s.beneficiario, s.municipio, s.nucleo, s.poligonal]
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [surveys, search, statusFilter]);

  const counts = useMemo(() => {
    const map: Record<WcDiagnosticStatus, number> = {
      ausente: 0,
      existente_sem_reforma: 0,
      existente_com_reforma: 0,
      atendido_complemento: 0,
      concluido: 0,
    };
    surveys.forEach((s) => {
      map[s.status] = (map[s.status] || 0) + 1;
    });
    return map;
  }, [surveys]);

  const handleSyncFromMorarBem = () => {
    if (morarBemUnits.length === 0) {
      onToast('Nenhuma UH no Morar Bem PE para importar.', 'info');
      return;
    }
    const existingIds = new Set(surveys.map((s) => s.morarBemId).filter(Boolean));
    const added: WcSurveyRecord[] = [];
    for (const u of morarBemUnits) {
      if (existingIds.has(u.id)) continue;
      const wcAmb = u.ambientes.find((a) => a.ehBanheiro);
      added.push({
        id: uid('wc'),
        seloUh: u.cabecalho.selo,
        beneficiario: u.cabecalho.proprietario,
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
    if (added.length === 0) {
      onToast('Todas as UHs do Morar Bem PE já estão na Pesquisa WC.', 'info');
    } else {
      onChange([...added, ...surveys]);
      onToast(`${added.length} vistoria(s) WC criada(s) a partir do Morar Bem PE.`, 'ok');
    }
  };

  const handleNew = () => {
    setEditing({
      id: uid('wc'),
      seloUh: '',
      beneficiario: '',
      municipio: 'RECIFE',
      nucleo: '',
      poligonal: '',
      status: 'existente_sem_reforma',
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
    const updated = { ...editing, updatedAt: new Date().toISOString() };
    onChange(
      exists
        ? surveys.map((s) => (s.id === updated.id ? updated : s))
        : [updated, ...surveys]
    );
    setEditing(null);
    onToast(exists ? 'Pesquisa WC atualizada.' : 'Pesquisa WC salva.', 'ok');
  };

  const handleExportExcel = () => {
    if (surveys.length === 0) {
      onToast('Sem pesquisas de WC para exportar.', 'info');
      return;
    }
    const wb = XLSX.utils.book_new();
    const aoa = [
      ['SELO/UH', 'BENEFICIÁRIO', 'MUNICÍPIO', 'NÚCLEO', 'STATUS WC', 'ÁREA (m²)', 'HIDRÁULICA OK', 'ELÉTRICA CHUVEIRO OK', 'ITENS MARCADOS', 'TÉCNICO', 'DATA', 'OBSERVAÇÕES'],
      ...surveys.map((s) => {
        const qtdItens = Object.values(s.checklist).filter(Boolean).length;
        return [
          s.seloUh,
          s.beneficiario,
          s.municipio,
          s.nucleo,
          STATUS_LABELS[s.status],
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
          <p className="text-xs font-medium text-slate-500">
            Diagnóstico sanitário · Checklist SINAPI PE · Hidráulica e circuito de chuveiro
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-950">
            Pesquisa do WC
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleNew}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-blue-900 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            <span>Nova Vistoria WC</span>
          </button>
          <button
            type="button"
            onClick={handleSyncFromMorarBem}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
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

      {/* Resumo por Status */}
      <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {(Object.keys(STATUS_LABELS) as WcDiagnosticStatus[]).map((st) => (
          <button
            key={st}
            type="button"
            onClick={() => setStatusFilter(statusFilter === st ? 'todos' : st)}
            className={`rounded-xl border p-4 text-left transition-colors ${
              statusFilter === st
                ? 'border-blue-900 bg-blue-50'
                : 'border-slate-200 bg-white hover:border-slate-300'
            }`}
          >
            <p className="text-xs font-medium text-slate-600">
              {STATUS_LABELS[st]}
            </p>
            <p className="mt-1.5 font-mono text-2xl font-bold text-slate-950 tabular-nums">
              {counts[st]}
            </p>
          </button>
        ))}
      </div>

      {/* Busca */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px] max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar UH, beneficiário, município ou núcleo..."
            className="min-h-[40px] w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-sm outline-none focus:border-blue-600"
          />
        </div>
        {statusFilter !== 'todos' && (
          <button
            type="button"
            onClick={() => setStatusFilter('todos')}
            className="text-xs font-semibold text-blue-900 hover:underline"
          >
            Limpar filtro
          </button>
        )}
      </div>

      {/* Tabela */}
      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full min-w-[820px] border-collapse text-sm">
          <thead>
            <tr className="bg-blue-950 text-left text-xs font-semibold text-white">
              <th className="px-3 py-3">Selo / UH</th>
              <th className="px-3 py-3">Beneficiário</th>
              <th className="px-3 py-3">Município</th>
              <th className="px-3 py-3">Situação WC</th>
              <th className="px-3 py-3 text-right">Área (m²)</th>
              <th className="px-3 py-3 text-center">Checklist</th>
              <th className="px-3 py-3 text-center">Hid. / Chuv.</th>
              <th className="px-3 py-3 text-center">Ações</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {filtered.length === 0 ? (
              <tr>
                <td
                  colSpan={8}
                  className="px-4 py-12 text-center text-sm text-slate-500"
                >
                  Nenhuma pesquisa de WC cadastrada. Clique em &ldquo;Nova Vistoria
                  WC&rdquo; ou importe do Morar Bem PE.
                </td>
              </tr>
            ) : (
              filtered.map((s) => {
                const area = s.larguraM * s.comprimentoM;
                const done = Object.values(s.checklist).filter(Boolean).length;
                return (
                  <tr key={s.id} className="hover:bg-slate-50">
                    <td className="px-3 py-2.5 font-mono font-semibold text-blue-900">
                      {s.seloUh || '—'}
                    </td>
                    <td className="px-3 py-2.5 text-slate-900">
                      {s.beneficiario || '—'}
                    </td>
                    <td className="px-3 py-2.5 text-slate-600">{s.municipio}</td>
                    <td className="px-3 py-2.5 text-xs font-semibold text-slate-800">
                      {STATUS_LABELS[s.status]}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                      {area.toFixed(2)}
                    </td>
                    <td className="px-3 py-2.5 text-center font-mono text-xs tabular-nums">
                      {done}/{WC_CHECKLIST_ITEMS.length}
                    </td>
                    <td className="px-3 py-2.5 text-center text-xs text-slate-700">
                      {s.hidraulicaOk ? 'Hid OK' : 'Hid pend.'} ·{' '}
                      {s.eletricaChuveiroOk ? 'Chuv OK' : 'Chuv pend.'}
                    </td>
                    <td className="px-3 py-2.5 text-center">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setEditing({ ...s, checklist: { ...s.checklist } })}
                          className="rounded p-1.5 text-slate-500 hover:bg-slate-100 hover:text-blue-900"
                          aria-label="Editar pesquisa WC"
                        >
                          <Edit3 className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(s)}
                          className="rounded p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-700"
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
      </div>

      {/* Modal de Edição */}
      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[2px]">
          <form
            onSubmit={handleSave}
            className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-slate-200 bg-white p-6 shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-lg font-semibold text-slate-900">
                Ficha de Pesquisa do WC
              </h3>
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <label className="text-xs font-medium text-slate-700">
                Selo / UH
                <input
                  required
                  value={editing.seloUh}
                  onChange={(e) =>
                    setEditing({ ...editing, seloUh: e.target.value })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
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
                Município
                <input
                  value={editing.municipio}
                  onChange={(e) =>
                    setEditing({
                      ...editing,
                      municipio: e.target.value.toUpperCase(),
                    })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </label>
              <label className="text-xs font-medium text-slate-700">
                Situação do WC
                <select
                  value={editing.status}
                  onChange={(e) =>
                    setEditing({
                      ...editing,
                      status: e.target.value as WcDiagnosticStatus,
                    })
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  {(Object.keys(STATUS_LABELS) as WcDiagnosticStatus[]).map(
                    (st) => (
                      <option key={st} value={st}>
                        {STATUS_LABELS[st]}
                      </option>
                    )
                  )}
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
                    className="mt-1 w-full rounded border border-slate-300 px-2 py-1.5 font-mono text-sm"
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
                    className="mt-1 w-full rounded border border-slate-300 px-2 py-1.5 font-mono text-sm"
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
                    className="mt-1 w-full rounded border border-slate-300 px-2 py-1.5 font-mono text-sm"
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

            <div className="mt-5 border-t border-slate-200 pt-4">
              <p className="text-xs font-semibold text-slate-800">
                Checklist de Itens SINAPI PE necessários / instalados
              </p>
              <div className="mt-2.5 grid gap-2 sm:grid-cols-2">
                {WC_CHECKLIST_ITEMS.map((item) => (
                  <label
                    key={item.key}
                    className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-700 hover:bg-slate-50"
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
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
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
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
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
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </label>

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
