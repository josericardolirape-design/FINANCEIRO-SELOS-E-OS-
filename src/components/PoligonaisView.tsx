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
  Search,
  ChevronDown,
  ChevronUp,
  Filter,
} from 'lucide-react';
import type { AppDatabase, PoligonalRecord } from '../types';
import { uid } from '../lib/db';
import {
  chaveCanonicaPoligonal,
  formatarSeloUhCodigo,
  normalizarPoligonal,
} from '../lib/morarBemEngine';
import { gerarCruzamentoCompleto, type ReconciliationRow } from '../lib/reconciliationEngine';

interface PoligonaisViewProps {
  db: AppDatabase;
  onChangePoligonais: (next: PoligonalRecord[]) => void;
  onToast: (msg: string, tone?: 'ok' | 'err' | 'info') => void;
}

function extrairPrefixoSelo(row: ReconciliationRow): string {
  const codigo = formatarSeloUhCodigo(row.selo, row.uh);
  const m = codigo.match(/^([A-Z]+)/i);
  if (m) return m[1].toUpperCase();
  const s = (row.selo || '').trim().toUpperCase().replace(/^Q(?=[A-Z])/i, '');
  return s || '—';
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

  // Agrupa UHs / selos por chave canônica de poligonal
  const statsByKey = useMemo(() => {
    const map = new Map<
      string,
      {
        nome: string;
        rows: ReconciliationRow[];
        selosPrefixos: Set<string>;
      }
    >();

    for (const r of rows) {
      const nomeNorm = normalizarPoligonal(r.poligonal || '');
      if (!nomeNorm || nomeNorm === '—') continue;
      const key = chaveCanonicaPoligonal(nomeNorm);
      if (!key) continue;
      let entry = map.get(key);
      if (!entry) {
        entry = {
          nome: nomeNorm,
          rows: [],
          selosPrefixos: new Set<string>(),
        };
        map.set(key, entry);
      }
      entry.rows.push(r);
      const prefix = extrairPrefixoSelo(r);
      if (prefix && prefix !== '—') entry.selosPrefixos.add(prefix);
    }

    return map;
  }, [rows]);

  const selosDisponiveis = useMemo(() => {
    const set = new Set<string>();
    for (const entry of statsByKey.values()) {
      for (const s of entry.selosPrefixos) set.add(s);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [statsByKey]);

  const detectedNames = useMemo(
    () =>
      Array.from(statsByKey.values())
        .map((v) => v.nome)
        .sort((a, b) => a.localeCompare(b, 'pt-BR')),
    [statsByKey]
  );

  const [editingId, setEditingId] = useState<string | null>(null);
  const [nome, setNome] = useState('');
  const [uhsAutorizadas, setUhsAutorizadas] = useState('');
  const [fiscais, setFiscais] = useState<string[]>(['', '']);
  const [observacoes, setObservacoes] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const [searchTerm, setSearchTerm] = useState('');
  const [seloFilter, setSeloFilter] = useState('todos');
  const [expandedCardIds, setExpandedCardIds] = useState<Record<string, boolean>>({});

  const filteredPoligonais = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return poligonais.filter((rec) => {
      const key = chaveCanonicaPoligonal(rec.nome);
      const entry = statsByKey.get(key);
      if (seloFilter !== 'todos') {
        const hasPrefix = entry?.selosPrefixos.has(seloFilter);
        const hasExact = entry?.rows.some(
          (r) =>
            formatarSeloUhCodigo(r.selo, r.uh).toUpperCase() === seloFilter.toUpperCase()
        );
        if (!hasPrefix && !hasExact) return false;
      }
      if (!q) return true;
      const inName = rec.nome.toLowerCase().includes(q);
      const inFiscais = rec.fiscais.some((f) => f.toLowerCase().includes(q));
      const inObs = (rec.observacoes || '').toLowerCase().includes(q);
      const inSelos = entry?.rows.some((r) =>
        `${formatarSeloUhCodigo(r.selo, r.uh)} ${r.proprietario} ${r.cpf}`
          .toLowerCase()
          .includes(q)
      );
      return Boolean(inName || inFiscais || inObs || inSelos);
    });
  }, [poligonais, statsByKey, searchTerm, seloFilter]);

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
    const formatted = normalizarPoligonal(nome);
    const canonKey = chaveCanonicaPoligonal(formatted);
    if (!formatted || formatted === '—' || !canonKey) {
      onToast('Informe o nome da poligonal (ex.: Mustardinha Pol 1).', 'err');
      return;
    }

    const uniqueFiscaisMap = new Map<string, string>();
    for (const rawFiscal of fiscais) {
      const f = rawFiscal.trim();
      if (!f) continue;
      const fk = f.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
      if (!uniqueFiscaisMap.has(fk)) uniqueFiscaisMap.set(fk, f);
    }
    const fiscaisLimpos = Array.from(uniqueFiscaisMap.values());
    const uhNum = Math.max(0, Number.parseInt(uhsAutorizadas.replace(/\D/g, ''), 10) || 0);
    const now = new Date().toISOString();

    const duplicate = poligonais.find(
      (p) => p.id !== editingId && chaveCanonicaPoligonal(p.nome) === canonKey
    );
    if (duplicate) {
      onToast(
        `Já existe um cadastro para "${duplicate.nome}". Edite o registro existente para evitar duplicidade.`,
        'info'
      );
      return;
    }

    if (editingId) {
      const next = poligonais
        .map((p) =>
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
        )
        .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
      onChangePoligonais(next);
      onToast(`Poligonal "${formatted}" atualizada.`, 'ok');
    } else {
      const next: PoligonalRecord[] = [
        ...poligonais,
        {
          id: uid('pol'),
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

  const totalAutorizadas = poligonais.reduce((a, p) => a + (p.uhsAutorizadas || 0), 0);
  const totalFiscais = poligonais.reduce((a, p) => a + p.fiscais.length, 0);
  const totalUhsNosDados = rows.length;
  const temLimiteDefinido = totalAutorizadas > 0;
  const saldoUhs = totalAutorizadas - totalUhsNosDados;

  return (
    <div className="space-y-5">
      {/* Cabeçalho */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-medium text-[#857065]">
            Poligonais são adicionadas automaticamente das planilhas/PDFs sem duplicar · Configure supervisão e limite autorizado
          </p>
          <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-[#2D1B14]">
            Cadastro de Poligonais
          </h1>
        </div>
        <div className="inline-flex items-center gap-1.5 self-start rounded-xl border border-[#DCEADF] bg-[#F2F8F4] px-3 py-1.5 text-[11px] font-semibold text-[#1F5A37] sm:self-auto">
          <Check className="h-3.5 w-3.5" />
          <span>Sincronização automática ativa ({detectedNames.length})</span>
        </div>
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
            {temLimiteDefinido ? totalAutorizadas : 'Não definido'}
          </p>
          <p className="mt-0.5 text-[11px] text-[#5E4B42]">
            {temLimiteDefinido
              ? 'Soma dos limites informados'
              : 'Edite cada poligonal para definir'}
          </p>
        </div>
        <div className="rounded-2xl border border-[#E8DFD3] bg-white p-4">
          <p className="text-xs font-medium text-[#857065]">UHs nos Arquivos</p>
          <p className="mt-1 font-mono text-xl font-bold text-[#2B7A4B] tabular-nums">
            {totalUhsNosDados}
          </p>
          <p className="mt-0.5 text-[11px] text-[#5E4B42]">
            {temLimiteDefinido
              ? saldoUhs >= 0
                ? `${saldoUhs} disponível(is)`
                : `${Math.abs(saldoUhs)} acima do autorizado`
              : 'Sem limite configurado'}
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
              {editingId ? 'Editar Poligonal' : 'Nova Poligonal (manual)'}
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
              Padronização automática: &ldquo;1 — Mustardinha&rdquo;, &ldquo;01 - MUSTARDINHA&rdquo; ou &ldquo;Mustardinha Pol 01&rdquo; viram <strong>Mustardinha Pol 1</strong> sem duplicar.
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

        {/* Equipe de Supervisão */}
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

      {/* Lista de Poligonais cadastradas com busca e filtro por Selo */}
      <section className="rounded-2xl border border-[#E8DFD3] bg-white overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-[#E8DFD3] px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
          <h2 className="text-sm font-bold text-[#2D1B14]">
            Poligonais ({filteredPoligonais.length} de {poligonais.length})
          </h2>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 sm:w-64 sm:flex-none">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#857065]" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Buscar poligonal, fiscal ou selo..."
                aria-label="Buscar poligonal, fiscal ou selo"
                className="min-h-[36px] w-full rounded-xl border border-[#E0D3C3] bg-[#FCF9F4] pl-8 pr-3 text-xs text-[#2D1B14] focus:border-[#D94826] focus:bg-white focus:outline-none"
              />
            </div>

            <div className="relative flex items-center">
              <Filter className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-[#857065]" />
              <select
                value={seloFilter}
                onChange={(e) => setSeloFilter(e.target.value)}
                aria-label="Filtrar poligonais por selo"
                className="min-h-[36px] rounded-xl border border-[#E0D3C3] bg-[#FCF9F4] pl-8 pr-3 text-xs font-semibold text-[#2D1B14] focus:border-[#D94826] focus:bg-white focus:outline-none"
              >
                <option value="todos">Todos os selos ({selosDisponiveis.length})</option>
                {selosDisponiveis.map((s) => (
                  <option key={s} value={s}>
                    Selo {s}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {filteredPoligonais.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm font-bold text-[#2D1B14]">
              {poligonais.length === 0
                ? 'Nenhuma poligonal identificada ainda'
                : 'Nenhuma poligonal corresponde ao filtro'}
            </p>
            <p className="mx-auto mt-1 max-w-md text-xs text-[#5E4B42]">
              {poligonais.length === 0
                ? 'Assim que você importar PDFs ou planilhas Excel na Biblioteca, as poligonais aparecem aqui automaticamente sem duplicar.'
                : 'Limpe a busca ou altere o filtro de selo para visualizar todas as poligonais.'}
            </p>
          </div>
        ) : (
          <div className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-3">
            {filteredPoligonais.map((rec) => {
              const key = chaveCanonicaPoligonal(rec.nome);
              const entry = statsByKey.get(key);
              const linkedRows = entry?.rows || [];
              const filteredLinkedRows =
                seloFilter === 'todos'
                  ? linkedRows
                  : linkedRows.filter(
                      (r) => extrairPrefixoSelo(r) === seloFilter
                    );
              const nosDados = linkedRows.length;
              const excedeu = rec.uhsAutorizadas > 0 && nosDados > rec.uhsAutorizadas;
              const isConfirming = confirmDeleteId === rec.id;
              const isExpanded = Boolean(expandedCardIds[rec.id]);
              const prefixos = Array.from(entry?.selosPrefixos || []).sort();

              return (
                <article
                  key={rec.id}
                  className="flex flex-col justify-between rounded-2xl border border-[#E8DFD3] bg-[#FCF9F4] p-4 space-y-3"
                >
                  <div className="space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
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
                          {rec.uhsAutorizadas > 0
                            ? `${rec.uhsAutorizadas} selos`
                            : 'Não definido'}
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
                      {seloFilter !== 'todos' && (
                        <div className="flex items-center justify-between text-[11px] text-[#857065]">
                          <span>No filtro Selo {seloFilter}</span>
                          <span className="font-mono font-bold text-[#D94826]">
                            {filteredLinkedRows.length} UH(s)
                          </span>
                        </div>
                      )}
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
                      {prefixos.length > 0 && (
                        <p className="pt-1 text-[10px] font-medium text-[#857065]">
                          Selos: {prefixos.join(', ')}
                        </p>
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

                  {/* Lista expansível de selos vinculados */}
                  {filteredLinkedRows.length > 0 && (
                    <div className="border-t border-[#E8DFD3] pt-2.5">
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedCardIds((prev) => ({
                            ...prev,
                            [rec.id]: !isExpanded,
                          }))
                        }
                        aria-expanded={isExpanded}
                        className="flex w-full items-center justify-between text-xs font-bold text-[#9C2F16] hover:text-[#D94826]"
                      >
                        <span>
                          Ver selos vinculados ({filteredLinkedRows.length})
                        </span>
                        {isExpanded ? (
                          <ChevronUp className="h-4 w-4" />
                        ) : (
                          <ChevronDown className="h-4 w-4" />
                        )}
                      </button>

                      {isExpanded && (
                        <ul className="mt-2 max-h-48 space-y-1 overflow-y-auto pr-1">
                          {filteredLinkedRows.map((r) => (
                            <li
                              key={r.id}
                              className="flex items-center justify-between gap-2 rounded-lg border border-[#EFE7DC] bg-white px-2.5 py-1.5 text-[11px]"
                            >
                              <div className="min-w-0">
                                <span className="font-mono font-bold text-[#2D1B14]">
                                  {formatarSeloUhCodigo(r.selo, r.uh)}
                                </span>
                                <span className="ml-1.5 truncate text-[#5E4B42]">
                                  {r.proprietario}
                                </span>
                              </div>
                              <span className="shrink-0 font-mono text-[10px] text-[#857065]">
                                {r.hasPdf && r.hasExcel
                                  ? 'PDF+XLS'
                                  : r.hasPdf
                                    ? 'PDF'
                                    : 'XLS'}
                              </span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
