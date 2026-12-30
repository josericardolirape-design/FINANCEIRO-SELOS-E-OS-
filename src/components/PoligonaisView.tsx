import React, { useMemo, useState } from 'react';
import {
  MapPin,
  Plus,
  Trash2,
  UserPlus,
  Users,
  Pencil,
  Check,
  X,
  RefreshCw,
} from 'lucide-react';
import type { AppDatabase, PoligonalRecord } from '../types';
import { uid } from '../lib/db';
import { formatarPoligonal } from '../lib/morarBemEngine';
import { gerarCruzamentoCompleto } from '../lib/reconciliationEngine';

interface PoligonaisViewProps {
  db: AppDatabase;
  onChangePoligonais: (next: PoligonalRecord[]) => void;
  onToast: (msg: string, tone?: 'ok' | 'err' | 'info') => void;
}

export const PoligonaisView: React.FC<PoligonaisViewProps> = ({
  db,
  onChangePoligonais,
  onToast,
}) => {
  const poligonais = useMemo(() => db.poligonais || [], [db.poligonais]);
  const { rows } = useMemo(
    () => gerarCruzamentoCompleto(db, db.tetoPrograma),
    [db]
  );

  // Contagem de UHs encontradas nos dados por Poligonal já formatada
  const detectedStats = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of rows) {
      const p = r.poligonal && r.poligonal !== '—' ? r.poligonal : 'Sem poligonal';
      map.set(p, (map.get(p) || 0) + 1);
    }
    return map;
  }, [rows]);

  const detectedNames = useMemo(
    () =>
      Array.from(detectedStats.keys())
        .filter((n) => n !== 'Sem poligonal')
        .sort((a, b) => a.localeCompare(b, 'pt-BR')),
    [detectedStats]
  );

  const [editingId, setEditingId] = useState<string | null>(null);
  const [nome, setNome] = useState('');
  const [uhsAutorizadas, setUhsAutorizadas] = useState('');
  const [fiscais, setFiscais] = useState<string[]>(['', '']);
  const [observacoes, setObservacoes] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const resetForm = () => {
    setEditingId(null);
    setNome('');
    setUhsAutorizadas('');
    setFiscais(['', '']);
    setObservacoes('');
  };

  const handleAddFiscalField = () => {
    setFiscais((prev) => [...prev, '']);
  };

  const handleUpdateFiscal = (idx: number, val: string) => {
    setFiscais((prev) => prev.map((f, i) => (i === idx ? val : f)));
  };

  const handleRemoveFiscal = (idx: number) => {
    setFiscais((prev) => (prev.length <= 1 ? [''] : prev.filter((_, i) => i !== idx)));
  };

  const handleEdit = (rec: PoligonalRecord) => {
    setEditingId(rec.id);
    setNome(rec.nome);
    setUhsAutorizadas(rec.uhsAutorizadas > 0 ? String(rec.uhsAutorizadas) : '');
    setFiscais(rec.fiscais.length >= 2 ? [...rec.fiscais] : [...rec.fiscais, '']);
    setObservacoes(rec.observacoes || '');
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const formatted = formatarPoligonal(nome);
    if (!formatted || formatted === '—') {
      onToast('Informe o nome da poligonal (ex.: Mustardinha Pol 1).', 'err');
      return;
    }

    const fiscaisLimpos = fiscais.map((f) => f.trim()).filter(Boolean);
    const uhNum = Math.max(0, Number.parseInt(uhsAutorizadas.replace(/\D/g, ''), 10) || 0);
    const now = new Date().toISOString();

    if (editingId) {
      const next = poligonais.map((p) =>
        p.id === editingId
          ? {
              ...p,
              nome: formatted,
              fiscais: fiscaisLimpos,
              uhsAutorizadas: uhNum,
              observacoes: observacoes.trim() || undefined,
              updatedAt: now,
            }
          : p
      );
      onChangePoligonais(next);
      onToast(`Poligonal "${formatted}" atualizada.`, 'ok');
    } else {
      const exists = poligonais.some(
        (p) => p.nome.toLowerCase() === formatted.toLowerCase()
      );
      if (exists) {
        onToast(`Já existe um cadastro para "${formatted}". Clique em editar.`, 'info');
        return;
      }
      const next: PoligonalRecord[] = [
        ...poligonais,
        {
          id: uid(),
          nome: formatted,
          fiscais: fiscaisLimpos,
          uhsAutorizadas: uhNum,
          observacoes: observacoes.trim() || undefined,
          updatedAt: now,
        },
      ].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
      onChangePoligonais(next);
      onToast(`Poligonal "${formatted}" cadastrada.`, 'ok');
    }
    resetForm();
  };

  const handleDelete = (id: string) => {
    const next = poligonais.filter((p) => p.id !== id);
    onChangePoligonais(next);
    setConfirmDeleteId(null);
    if (editingId === id) resetForm();
    onToast('Poligonal removida do cadastro.', 'info');
  };

  const handleImportFromData = () => {
    if (detectedNames.length === 0) {
      onToast('Nenhuma poligonal identificada nas planilhas ainda.', 'info');
      return;
    }
    const existingKeys = new Set(poligonais.map((p) => p.nome.toLowerCase()));
    const now = new Date().toISOString();
    const novas: PoligonalRecord[] = [];
    for (const dName of detectedNames) {
      if (existingKeys.has(dName.toLowerCase())) continue;
      novas.push({
        id: uid(),
        nome: dName,
        fiscais: [],
        uhsAutorizadas: 0,
        updatedAt: now,
      });
    }
    if (novas.length === 0) {
      onToast('Todas as poligonais das planilhas já estão cadastradas.', 'info');
      return;
    }
    const next = [...poligonais, ...novas].sort((a, b) =>
      a.nome.localeCompare(b.nome, 'pt-BR')
    );
    onChangePoligonais(next);
    onToast(`${novas.length} poligonal(is) importada(s) dos seus dados.`, 'ok');
  };

  const totalAutorizadas = poligonais.reduce((a, p) => a + (p.uhsAutorizadas || 0), 0);
  const totalFiscais = poligonais.reduce((a, p) => a + p.fiscais.length, 0);
  const totalUhsNosDados = rows.length;
  const saldoUhs = totalAutorizadas - totalUhsNosDados;

  return (
    <div className="space-y-5">
      {/* Cabeçalho */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-medium text-[#857065]">
            Cadastre cada região com equipe de supervisão e limite autorizado de UHs (selos)
          </p>
          <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-[#2D1B14]">
            Cadastro de Poligonais
          </h1>
        </div>
        {detectedNames.length > 0 && (
          <button
            type="button"
            onClick={handleImportFromData}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-[#D8CBB9] bg-white px-4 text-xs font-bold text-[#2D1B14] hover:bg-[#F5ECE2] whitespace-nowrap self-start sm:self-auto"
          >
            <RefreshCw className="h-3.5 w-3.5 text-[#D94826]" />
            <span>Importar poligonais dos dados ({detectedNames.length})</span>
          </button>
        )}
      </div>

      {/* 4 Indicadores rápidos */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-[#E8DFD3] bg-white p-4">
          <p className="text-xs font-medium text-[#857065]">Poligonais Cadastradas</p>
          <p className="mt-1 font-mono text-xl font-bold text-[#2D1B14] tabular-nums">
            {poligonais.length}
          </p>
          <p className="mt-0.5 text-[11px] text-[#5E4B42]">
            {detectedNames.length} detectada(s) nos arquivos
          </p>
        </div>
        <div className="rounded-2xl border border-[#E8DFD3] bg-white p-4">
          <p className="text-xs font-medium text-[#857065]">UHs Autorizadas</p>
          <p className="mt-1 font-mono text-xl font-bold text-[#2D1B14] tabular-nums">
            {totalAutorizadas}
          </p>
          <p className="mt-0.5 text-[11px] text-[#5E4B42]">
            Soma das regiões cadastradas
          </p>
        </div>
        <div className="rounded-2xl border border-[#E8DFD3] bg-white p-4">
          <p className="text-xs font-medium text-[#857065]">UHs nos Arquivos</p>
          <p className="mt-1 font-mono text-xl font-bold text-[#2B7A4B] tabular-nums">
            {totalUhsNosDados}
          </p>
          <p className="mt-0.5 text-[11px] text-[#5E4B42]">
            {poligonais.length > 0
              ? saldoUhs >= 0
                ? `${saldoUhs} disponível(is)`
                : `${Math.abs(saldoUhs)} acima do autorizado`
              : 'Cadastre para comparar'}
          </p>
        </div>
        <div className="rounded-2xl border border-[#E8DFD3] bg-white p-4">
          <p className="text-xs font-medium text-[#857065]">Fiscais Alocados</p>
          <p className="mt-1 font-mono text-xl font-bold text-[#C97A16] tabular-nums">
            {totalFiscais}
          </p>
          <p className="mt-0.5 text-[11px] text-[#5E4B42]">
            Equipes de supervisão ativas
          </p>
        </div>
      </div>

      {/* Formulário de cadastro / edição */}
      <form
        onSubmit={handleSave}
        className="rounded-2xl border border-[#E8DFD3] bg-white p-4 sm:p-5 space-y-4"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <MapPin className="h-4 w-4 text-[#D94826]" />
            <h2 className="text-sm font-bold text-[#2D1B14]">
              {editingId ? 'Editar Poligonal' : 'Nova Poligonal'}
            </h2>
          </div>
          {editingId && (
            <button
              type="button"
              onClick={resetForm}
              className="inline-flex items-center gap-1 rounded-lg border border-[#E0D3C3] bg-[#FCF9F4] px-2.5 py-1 text-xs font-semibold text-[#5E4B42] hover:bg-[#F3E9DC]"
            >
              <X className="h-3.5 w-3.5" />
              <span>Cancelar edição</span>
            </button>
          )}
        </div>

        <div className="grid gap-3 md:grid-cols-3">
          <div className="md:col-span-2">
            <label className="block text-[11px] font-semibold text-[#5E4B42]">
              Nome da Poligonal
            </label>
            <input
              aria-label="Nome da Poligonal"
              type="text"
              list="poligonais-sugeridas"
              value={nome}
              onChange={(e) => setNome(e.target.value)}
              placeholder="Ex.: Mustardinha Pol 1 (ou 1 — Mustardinha)"
              className="mt-1 min-h-[40px] w-full rounded-xl border border-[#E0D3C3] bg-[#FCF9F4] px-3 text-xs font-medium text-[#2D1B14] focus:border-[#D94826] focus:bg-white focus:outline-none"
            />
            <datalist id="poligonais-sugeridas">
              {detectedNames.map((d) => (
                <option key={d} value={d} />
              ))}
            </datalist>
            <p className="mt-1 text-[10px] text-[#857065]">
              Dica: se digitar &ldquo;1 — Mustardinha&rdquo;, o sistema converte automaticamente para <strong>Mustardinha Pol 1</strong>.
            </p>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-[#5E4B42]">
              Qtd. UH / Selos Autorizada a Executar
            </label>
            <input
              type="text"
              inputMode="numeric"
              aria-label="Qtd. UH / Selos Autorizada a Executar"
              value={uhsAutorizadas}
              onChange={(e) => setUhsAutorizadas(e.target.value.replace(/\D/g, ''))}
              placeholder="Ex.: 50"
              className="mt-1 min-h-[40px] w-full rounded-xl border border-[#E0D3C3] bg-[#FCF9F4] px-3 font-mono text-sm font-bold text-[#2D1B14] focus:border-[#D94826] focus:bg-white focus:outline-none"
            />
          </div>
        </div>

        {/* Equipe de Supervisão (2 ou mais fiscais com botão Incluir mais fiscal) */}
        <div className="space-y-2.5 rounded-xl border border-[#EFE7DC] bg-[#FCF9F4] p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <Users className="h-4 w-4 text-[#C97A16]" />
              <span className="text-xs font-bold text-[#2D1B14]">
                Equipe de Supervisão / Fiscais ({fiscais.length})
              </span>
            </div>
            <button
              type="button"
              onClick={handleAddFiscalField}
              className="inline-flex min-h-[32px] items-center gap-1.5 rounded-lg border border-[#F2C3B5] bg-[#FDF0EC] px-3 text-xs font-bold text-[#9C2F16] hover:bg-[#FBE2DA]"
            >
              <UserPlus className="h-3.5 w-3.5" />
              <span>Incluir mais fiscal</span>
            </button>
          </div>

          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {fiscais.map((fiscal, idx) => (
              <div key={idx} className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={fiscal}
                  onChange={(e) => handleUpdateFiscal(idx, e.target.value)}
                  placeholder={`Fiscal ${idx + 1} (nome completo)`}
                  aria-label={`Nome do fiscal ${idx + 1}`}
                  className="min-h-[38px] flex-1 rounded-xl border border-[#E0D3C3] bg-white px-3 text-xs text-[#231611] focus:border-[#D94826] focus:outline-none"
                />
                {fiscais.length > 1 && (
                  <button
                    type="button"
                    onClick={() => handleRemoveFiscal(idx)}
                    aria-label={`Remover fiscal ${idx + 1}`}
                    className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-xl border border-[#E0D3C3] bg-white text-[#857065] hover:border-[#FCA5A5] hover:bg-[#FEF2F2] hover:text-[#B91C1C]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>

        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div className="flex-1">
            <label className="block text-[11px] font-semibold text-[#5E4B42]">
              Observações (opcional)
            </label>
            <input
              type="text"
              value={observacoes}
              onChange={(e) => setObservacoes(e.target.value)}
              placeholder="Ex.: Etapa 2 · Prioridade execução até março"
              className="mt-1 min-h-[38px] w-full rounded-xl border border-[#E0D3C3] bg-white px-3 text-xs text-[#231611] focus:border-[#D94826] focus:outline-none"
            />
          </div>
          <button
            type="submit"
            className="inline-flex min-h-[40px] shrink-0 items-center justify-center gap-2 rounded-xl bg-[#D94826] px-5 text-xs font-bold text-white hover:bg-[#BE3C1E]"
          >
            {editingId ? <Check className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
            <span>{editingId ? 'Salvar Alterações' : 'Cadastrar Poligonal'}</span>
          </button>
        </div>
      </form>

      {/* Lista de Poligonais cadastradas */}
      <section className="rounded-2xl border border-[#E8DFD3] bg-white overflow-hidden">
        <div className="flex items-center justify-between border-b border-[#E8DFD3] px-4 py-3.5">
          <h2 className="text-sm font-bold text-[#2D1B14]">
            Poligonais Cadastradas ({poligonais.length})
          </h2>
        </div>

        {poligonais.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm font-bold text-[#2D1B14]">
              Nenhuma poligonal cadastrada ainda
            </p>
            <p className="mx-auto mt-1 max-w-md text-xs text-[#5E4B42]">
              Use o formulário acima ou clique em <strong>Importar poligonais dos dados</strong> para puxar automaticamente as regiões das suas planilhas.
            </p>
          </div>
        ) : (
          <div className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-3">
            {poligonais.map((rec) => {
              const nosDados = detectedStats.get(rec.nome) || 0;
              const excedeu = rec.uhsAutorizadas > 0 && nosDados > rec.uhsAutorizadas;
              const isConfirming = confirmDeleteId === rec.id;

              return (
                <article
                  key={rec.id}
                  className="flex flex-col justify-between rounded-2xl border border-[#E8DFD3] bg-[#FCF9F4] p-4 space-y-3"
                >
                  <div className="space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-extrabold text-[#2D1B14]">
                          {rec.nome}
                        </h3>
                        {rec.observacoes && (
                          <p className="mt-0.5 text-[11px] text-[#857065]">
                            {rec.observacoes}
                          </p>
                        )}
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleEdit(rec)}
                          aria-label={`Editar ${rec.nome}`}
                          className="rounded-lg border border-[#E0D3C3] bg-white p-1.5 text-[#5E4B42] hover:bg-[#F5ECE2] hover:text-[#2D1B14]"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        {isConfirming ? (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => handleDelete(rec.id)}
                              className="rounded-lg bg-[#B91C1C] px-2 py-1 text-[10px] font-bold text-white hover:bg-[#991B1B]"
                            >
                              Excluir
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="rounded-lg border border-[#E0D3C3] bg-white px-2 py-1 text-[10px] font-bold text-[#5E4B42]"
                            >
                              Não
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(rec.id)}
                            aria-label={`Excluir ${rec.nome}`}
                            className="rounded-lg border border-[#E0D3C3] bg-white p-1.5 text-[#857065] hover:border-[#FCA5A5] hover:bg-[#FEF2F2] hover:text-[#B91C1C]"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Quantidade de UHs autorizadas vs nos dados */}
                    <div className="rounded-xl border border-[#EFE7DC] bg-white p-3 space-y-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-[#5E4B42]">UHs Autorizadas</span>
                        <span className="font-mono font-bold text-[#2D1B14]">
                          {rec.uhsAutorizadas} selos
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-[#5E4B42]">Nos arquivos atuais</span>
                        <span
                          className={`font-mono font-bold ${
                            excedeu ? 'text-[#B91C1C]' : 'text-[#2B7A4B]'
                          }`}
                        >
                          {nosDados} selos
                        </span>
                      </div>
                      {rec.uhsAutorizadas > 0 && (
                        <progress
                          value={Math.min(nosDados, rec.uhsAutorizadas)}
                          max={rec.uhsAutorizadas}
                          aria-label={`Execução de UHs em ${rec.nome}`}
                          className={`h-2 w-full overflow-hidden rounded-full [&::-webkit-progress-bar]:bg-[#EFE7DC] [&::-webkit-progress-bar]:rounded-full [&::-webkit-progress-value]:rounded-full ${
                            excedeu
                              ? '[&::-webkit-progress-value]:bg-[#B91C1C] [&::-moz-progress-bar]:bg-[#B91C1C]'
                              : '[&::-webkit-progress-value]:bg-[#2B7A4B] [&::-moz-progress-bar]:bg-[#2B7A4B]'
                          }`}
                        />
                      )}
                    </div>

                    {/* Equipe de Supervisão */}
                    <div>
                      <p className="text-[10px] font-bold uppercase tracking-wide text-[#857065]">
                        Equipe de Supervisão ({rec.fiscais.length})
                      </p>
                      {rec.fiscais.length === 0 ? (
                        <p className="mt-1 text-xs italic text-[#857065]">
                          Nenhum fiscal informado ainda.
                        </p>
                      ) : (
                        <ul className="mt-1 space-y-1">
                          {rec.fiscais.map((f, i) => (
                            <li
                              key={i}
                              className="flex items-center gap-1.5 text-xs font-medium text-[#2D1B14]"
                            >
                              <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[#F2E6D9] font-mono text-[10px] font-bold text-[#5E4B42]">
                                {i + 1}
                              </span>
                              <span className="truncate">{f}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
