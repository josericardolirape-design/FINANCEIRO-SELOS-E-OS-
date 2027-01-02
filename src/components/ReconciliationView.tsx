import React, { useMemo, useState } from 'react';
import { Download, FolderUp, Settings2 } from 'lucide-react';
import type { AppDatabase, MorarBemUnit } from '../types';
import { formatCurrencyBRL } from '../lib/db';
import {
  gerarCruzamentoCompleto,
  exportarCruzamentoExcel,
  DEFAULT_RESERVE_PARAMS,
  type ReconciliationRow,
} from '../lib/reconciliationEngine';
import { importarOsExcelParaUnidades } from '../lib/osSheetsEngine';
import { normalizarCpf, mascararCpf } from '../lib/auditRules';

interface ReconciliationViewProps {
  db: AppDatabase;
  onOpenBiblioteca: () => void;
  onUpdateUnits: (next: MorarBemUnit[]) => void;
  onUpdateTeto: (teto: number) => void;
  onToast: (msg: string, tone?: 'ok' | 'err' | 'info') => void;
}

function seloCurto(s: string) {
  const raw = (s || '').trim();
  if (!raw) return '—';
  // remove zeros à esquerda em padrões tipo A02 / G01
  const m = raw.match(/^([A-Za-z]+)[_\-\s]?0*(\d+)$/);
  if (m) return `${m[1].toUpperCase()}${parseInt(m[2], 10)}`;
  return raw.replace(/^0+/, '') || raw;
}

function nomeTitular(r: ReconciliationRow) {
  return r.proprietario || r.selosRecord?.beneficiario || r.morarBemUnit?.cabecalho?.nomeBeneficiario || '—';
}

function cpfTitular(r: ReconciliationRow) {
  const cpf = r.cpfLimpo || normalizarCpf(r.selosRecord?.cpf || r.morarBemUnit?.cabecalho?.cpf || '');
  return cpf ? mascararCpf(cpf) : (r.cpf || '—');
}

function motivoAjuste(r: ReconciliationRow) {
  const motivos: string[] = [];
  const obs = String(r.morarBemUnit?.cabecalho?.observacoes || '').toUpperCase();
  const temRecusa = /\b(RECUS|NÃO AUTORIZ|NAO AUTORIZ|NÃO ACEIT|NAO ACEIT|DISPENS)\b/.test(obs);
  const base = (r.hasPdf && r.hasExcel) ? Math.max(r.valorPdfOriginal || 0, r.valorExcelOrcado || 0) : (r.valorBase || 0);
  const ajustes = Number((r as any).valorAuditadoReal ?? r.valorEstimadoPosAnalise ?? 0) - base;

  if (r.status === 'divergencia' && r.hasPdf && r.hasExcel) motivos.push('Divergência PDF×Excel');
  if (r.status === 'so_pdf') motivos.push('Sem par no Excel');
  if (r.status === 'so_excel') motivos.push('Sem par no PDF');

  if (r.audit?.omissaoCeramicaWc || /\bAUSENTE|OMISS|NÃO POSSUI WC|NAO POSSUI WC\b/i.test(r.audit?.notasWc || '')) {
    if (!temRecusa && (r.acrescimoWcEstimado || 0) <= 0) motivos.push('Falta WC/Hidráulica');
  }
  if (r.audit?.eletrica?.temProblema && !temRecusa && (r.ajusteFiosLiquido || 0) <= 0) motivos.push('Falta Elétrica/Fiação');
  const cats = new Set((r.audit?.categorias || []).map((c: any) => c.category));
  const faltam: string[] = [];
  if (!cats.has('forro_pvc')) faltam.push('Forro PVC');
  if (!cats.has('cobertura')) faltam.push('Cobertura');
  if (!cats.has('piso_ceramico') && !cats.has('reboco_parede') && !cats.has('pintura')) faltam.push('Revestimento');
  if (faltam.length && !temRecusa) motivos.push(`Falta ${faltam.join(', ')}`);
  if ((r.ajusteFiosLiquido || 0) > 0) motivos.push('Ajuste fiação');
  if ((r.acrescimoWcEstimado || 0) > 0 && !motivos.some(m=>m.includes('WC'))) motivos.push('Ajuste WC');
  if (ajustes > 0 && motivos.length === 0) motivos.push('Ajuste de quantitativo');
  if (ajustes < 0) motivos.push('Recusa/ajuste a menor');
  return motivos.length ? motivos.join(' · ') : (ajustes === 0 ? 'Sem ajustes' : 'Ajuste calculado');
}

export const ReconciliationView: React.FC<ReconciliationViewProps> = ({
  db,
  onOpenBiblioteca,
  onUpdateUnits,
  onUpdateTeto,
  onToast,
}) => {
  const [teto, setTeto] = useState<number>(db.tetoPrograma || 16200);
  const [showCfg, setShowCfg] = useState(false);
  void onUpdateUnits;
  const [reservaWc, setReservaWc] = useState<number>(DEFAULT_RESERVE_PARAMS.custoWcFaltante);
  const [reservaEletrica, setReservaEletrica] = useState<number>(DEFAULT_RESERVE_PARAMS.custoEletricaFaltante);
  const [reservaOutros, setReservaOutros] = useState<number>(DEFAULT_RESERVE_PARAMS.custoOutrosFaltantes);
  const [filtro, setFiltro] = useState<'todos'|'estoura'|'ok'|'sempar'>('todos');
  const [municipio, setMunicipio] = useState('todos');
  const [poligonal, setPoligonal] = useState('todas');
  const [busca, setBusca] = useState('');

  React.useEffect(() => { setTeto(db.tetoPrograma || 16200); }, [db.tetoPrograma]);

  const reserveParams = useMemo(() => ({
    custoWcFaltante: Number(reservaWc) || 0,
    custoEletricaFaltante: Number(reservaEletrica) || 0,
    custoOutrosFaltantes: Number(reservaOutros) || 0,
  }), [reservaWc, reservaEletrica, reservaOutros]);

  const { rows } = useMemo(() => gerarCruzamentoCompleto(db, teto || 16200, reserveParams), [db, teto, reserveParams]);

  const computed = useMemo(() => {
    const base = rows.map((r) => {
      const valorOriginal = (r.hasPdf && r.hasExcel)
        ? Math.max(r.valorPdfOriginal || 0, r.valorExcelOrcado || 0)
        : (r.hasPdf ? (r.valorPdfOriginal || 0) : (r.valorExcelOrcado || r.valorBase || 0));
      const valorFinal = Number((r as any).valorAuditadoReal ?? r.valorEstimadoPosAnalise ?? 0);
      const ajustes = Number((valorFinal - valorOriginal).toFixed(2));
      const semPar = r.status === 'so_pdf' || r.status === 'so_excel';
      const estoura = !semPar && valorFinal > (teto || 16200);
      const estouroValor = Math.max(0, valorFinal - (teto || 16200));
      return { r, valorOriginal, valorFinal, ajustes, estoura, semPar, estouroValor };
    }).sort((a,b) => b.estouroValor - a.estouroValor || b.valorFinal - a.valorFinal);

    const municipios = Array.from(new Set(base.map(x => (x.r.municipio || '—').toUpperCase()))).sort();
    const poligonais = Array.from(new Set(base.filter(x => municipio==='todos' || (x.r.municipio||'—').toUpperCase()===municipio).map(x => (x.r.poligonal || '—').toUpperCase()))).sort();
    const q = busca.trim().toLowerCase();
    const list = base.filter(x => {
      if (filtro === 'estoura' && !x.estoura) return false;
      if (filtro === 'ok' && (x.estoura || x.semPar)) return false;
      if (filtro === 'sempar' && !x.semPar) return false;
      if (municipio !== 'todos' && (x.r.municipio||'—').toUpperCase() !== municipio) return false;
      if (poligonal !== 'todas' && (x.r.poligonal||'—').toUpperCase() !== poligonal) return false;
      if (q) {
        const hay = `${seloCurto(x.r.selo)} ${nomeTitular(x.r)} ${cpfTitular(x.r)} ${x.r.cpfLimpo||''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    const totalReal = base.reduce((a,x)=>a + x.valorFinal, 0);
    const tetoTotal = base.length * (teto || 16200);
    const estouram = base.filter(x=>x.estoura);
    const ok = base.filter(x=>!x.estoura && !x.semPar);
    const semPar = base.filter(x=>x.semPar);
    return { list, base, municipios, poligonais, totalReal, tetoTotal, estouram, ok, semPar, saldo: tetoTotal - totalReal, projetoEstoura: totalReal > tetoTotal };
  }, [rows, teto, filtro, municipio, poligonal, busca]);

  const handleExport = () => {
    try {
      if (!rows.length) { onToast('Não há dados para exportar.', 'info'); return; }
      // resumo simples via CSV
      const header = ['Selo','Titular','CPF','Municipio','Poligonal','Valor Original (R$)','+ Ajustes/Erros (R$)','Motivo','Valor Final Real (R$)','Teto (R$)','Estouro vs Teto (R$)','Status'];
      const lines = [header.join(';')];
      for (const x of computed.list) {
        const r = x.r;
        lines.push([
          seloCurto(r.selo),
          `"${nomeTitular(r).replace(/"/g,'""')}"`,
          cpfTitular(r),
          r.municipio || '',
          r.poligonal || '',
          x.valorOriginal.toFixed(2),
          x.ajustes.toFixed(2),
          `"${motivoAjuste(r).replace(/"/g,'""')}"`,
          x.valorFinal.toFixed(2),
          (teto||16200).toFixed(2),
          (x.valorFinal - (teto||16200)).toFixed(2),
          x.estoura ? 'VAI ESTOURAR' : 'OK'
        ].join(';'));
      }
      const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = `estouro_real_selos_${new Date().toISOString().slice(0,10)}.csv`;
      document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
      onToast('Exportação CSV gerada.', 'ok');
    } catch (e: any) {
      onToast(e?.message || 'Falha ao exportar.', 'err');
    }
  };

  const aplicarTeto = () => {
    const v = Number(teto);
    if (!Number.isFinite(v) || v <= 0) { onToast('Informe um teto válido.', 'err'); return; }
    onUpdateTeto(v);
    onToast(`Teto aplicado: ${formatCurrencyBRL(v)}`, 'ok');
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-[#2D1B14]">Cálculo de Estouro do Selo</h1>
          <p className="mt-1 text-xs text-[#857065]">Carregue os arquivos, confira os serviços/quantitativos e veja se o valor final do selo estoura o teto.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={onOpenBiblioteca} className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-[#D94826] px-4 text-sm font-bold text-white hover:bg-[#BE3C1E]">
            <FolderUp className="h-4 w-4" /> 1. Selecionar Pasta Excel (.xlsx)
          </button>
          <button type="button" onClick={onOpenBiblioteca} className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-[#D94826] bg-white px-4 text-sm font-bold text-[#D94826] hover:bg-[#FDF0EC]">
            <FolderUp className="h-4 w-4" /> 2. Selecionar Pasta PDF (.pdf)
          </button>
          <button type="button" onClick={()=>setShowCfg(v=>!v)} className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-[#E0D3C3] bg-white px-4 text-sm font-semibold text-[#2D1B14] hover:bg-[#FBF7F1]">
            <Settings2 className="h-4 w-4" /> ⚙️ Teto e Médias
          </button>
          <button type="button" onClick={handleExport} className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-[#BCE2C8] bg-[#EDF7F0] px-4 text-sm font-bold text-[#1F5A37] hover:bg-[#DDF0E3]">
            <Download className="h-4 w-4" /> Exportar Excel
          </button>
        </div>
      </div>

      {showCfg && (
        <div className="rounded-2xl border border-[#E8DFD3] bg-white p-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
            <label className="text-[11px] font-semibold uppercase tracking-wide text-[#857065]">Teto do Projeto (R$)
              <input type="number" value={teto} onChange={e=>setTeto(Number(e.target.value))} className="mt-1 min-h-[38px] w-full rounded-lg border border-[#E0D3C3] px-3 font-mono text-sm" />
            </label>
            <label className="text-[11px] font-semibold uppercase tracking-wide text-[#857065]">Reserva WC / Hidráulica (R$)
              <input type="number" value={reservaWc} onChange={e=>setReservaWc(Number(e.target.value))} className="mt-1 min-h-[38px] w-full rounded-lg border border-[#E0D3C3] px-3 font-mono text-sm" />
            </label>
            <label className="text-[11px] font-semibold uppercase tracking-wide text-[#857065]">Reserva Elétrica / Fiação (R$)
              <input type="number" value={reservaEletrica} onChange={e=>setReservaEletrica(Number(e.target.value))} className="mt-1 min-h-[38px] w-full rounded-lg border border-[#E0D3C3] px-3 font-mono text-sm" />
            </label>
            <label className="text-[11px] font-semibold uppercase tracking-wide text-[#857065]">Reserva Outros Faltantes (R$)
              <input type="number" value={reservaOutros} onChange={e=>setReservaOutros(Number(e.target.value))} className="mt-1 min-h-[38px] w-full rounded-lg border border-[#E0D3C3] px-3 font-mono text-sm" />
            </label>
          </div>
          <div className="mt-3">
            <button type="button" onClick={aplicarTeto} className="rounded-lg bg-[#2D1B14] px-4 py-2 text-xs font-bold text-white">Aplicar teto</button>
          </div>
        </div>
      )}

      <div className={`rounded-2xl border p-5 ${computed.projetoEstoura ? 'border-[#F3C6C2] bg-[#FFF8F7]' : 'border-[#BCE2C8] bg-[#F7FCF9]'}`}>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div>
            <p className="text-xs font-bold uppercase tracking-wide text-[#857065]">Resultado do Projeto</p>
            <p className={`mt-2 text-3xl font-extrabold ${computed.projetoEstoura ? 'text-[#B91C1C]' : 'text-[#1F5A37]'}`}>
              {computed.projetoEstoura ? '🔴 VAI ESTOURAR' : '🟢 ESTÁ DENTRO'}
            </p>
            <p className="mt-2 text-sm text-[#2D1B14]">
              Valor Total Real do Projeto: <strong className="font-mono">{formatCurrencyBRL(computed.totalReal)}</strong>
              {'  '}vs{'  '}
              Teto Total Disponível: <strong className="font-mono">{formatCurrencyBRL(computed.tetoTotal)}</strong>
            </p>
            <p className={`mt-1 text-sm font-semibold ${computed.projetoEstoura ? 'text-[#B91C1C]' : 'text-[#1F5A37]'}`}>
              {computed.projetoEstoura ? `Rombo acima do teto: ${formatCurrencyBRL(Math.abs(computed.saldo))}` : `Saldo dentro do teto: ${formatCurrencyBRL(computed.saldo)}`}
            </p>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div className="rounded-xl border border-[#F3C6C2] bg-white p-4">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-[#B91C1C]">🔴 Estouram</p>
              <p className="mt-2 text-3xl font-extrabold text-[#B91C1C]">{computed.estouram.length}</p>
              <p className="mt-1 font-mono text-xs text-[#5E4B42]">{formatCurrencyBRL(computed.estouram.reduce((a,x)=>a+x.estouroValor,0))}</p>
            </div>
            <div className="rounded-xl border border-[#BCE2C8] bg-white p-4">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-[#1F5A37]">🟢 OK</p>
              <p className="mt-2 text-3xl font-extrabold text-[#1F5A37]">{computed.ok.length}</p>
              <p className="mt-1 font-mono text-xs text-[#5E4B42]">dentro do teto</p>
            </div>
            <div className="rounded-xl border border-[#F0D5A8] bg-white p-4">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-[#9A5B0C]">🟡 Sem Par</p>
              <p className="mt-2 text-3xl font-extrabold text-[#9A5B0C]">{computed.semPar.length}</p>
              <p className="mt-1 font-mono text-xs text-[#5E4B42]">aguardando par</p>
            </div>
          </div>
        </div>
      </div>

      <div className="rounded-2xl border border-[#E8DFD3] bg-white p-3">
        <div className="flex flex-wrap items-center gap-2">
          {([
            ['todos','Todos'],
            ['estoura','🔴 Estoura'],
            ['ok','🟢 OK'],
            ['sempar','🟡 Sem Par'],
          ] as const).map(([k,label]) => (
            <button key={k} type="button" onClick={()=>setFiltro(k)} className={`rounded-lg px-3 py-2 text-xs font-bold ${filtro===k ? 'bg-[#2D1B14] text-white' : 'border border-[#E0D3C3] bg-[#FCF9F4] text-[#5E4B42]'}`}>{label}</button>
          ))}
          <select value={municipio} onChange={e=>{setMunicipio(e.target.value); setPoligonal('todas');}} className="min-h-[36px] rounded-lg border border-[#E0D3C3] bg-[#FCF9F4] px-2 text-xs">
            <option value="todos">Município (todos)</option>
            {computed.municipios.map(m => <option key={m} value={m}>{m}</option>)}
          </select>
          <select value={poligonal} onChange={e=>setPoligonal(e.target.value)} className="min-h-[36px] rounded-lg border border-[#E0D3C3] bg-[#FCF9F4] px-2 text-xs">
            <option value="todas">Poligonal (todas)</option>
            {computed.poligonais.map(p => <option key={p} value={p}>{p}</option>)}
          </select>
          <input value={busca} onChange={e=>setBusca(e.target.value)} placeholder="Buscar Selo / CPF / Nome..." className="min-h-[36px] min-w-[220px] flex-1 rounded-lg border border-[#E0D3C3] bg-[#FCF9F4] px-3 text-xs" />
        </div>
      </div>

      <div className="overflow-hidden rounded-2xl border border-[#E8DFD3] bg-white">
        <div className="overflow-auto">
          <table className="w-full min-w-[980px] text-sm">
            <thead className="bg-[#F5ECE2] text-left text-[#2D1B14]">
              <tr>
                <th className="px-3 py-3 font-bold">Selo</th>
                <th className="px-3 py-3 font-bold">Titular / CPF</th>
                <th className="px-3 py-3 text-right font-bold">Valor Original (R$)</th>
                <th className="px-3 py-3 font-bold">+ Serviços/Qtd Faltantes (R$)</th>
                <th className="px-3 py-3 text-right font-bold">Valor Final Real (R$)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EFE7DC]">
              {computed.list.length === 0 ? (
                <tr><td colSpan={5} className="px-4 py-10 text-center text-sm text-[#857065]">Carregue a Pasta Excel e a Pasta PDF para ver o cálculo de estouro por selo.</td></tr>
              ) : computed.list.map(({r, valorOriginal, valorFinal, ajustes, estoura, semPar, estouroValor}) => (
                <tr key={r.id} className="hover:bg-[#FCF9F4]">
                  <td className="px-3 py-2.5 font-mono font-bold text-[#2D1B14] whitespace-nowrap">{seloCurto(r.selo)}</td>
                  <td className="px-3 py-2.5">
                    <div className="font-medium text-[#2D1B14]">{nomeTitular(r)}</div>
                    <div className="font-mono text-[11px] text-[#857065]">{cpfTitular(r)}</div>
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono tabular-nums text-[#5E4B42] whitespace-nowrap">{formatCurrencyBRL(valorOriginal)}</td>
                  <td className="px-3 py-2.5">
                    <div className={`font-mono text-xs font-semibold ${ajustes > 0 ? 'text-[#C97A16]' : ajustes < 0 ? 'text-[#2B7A4B]' : 'text-[#857065]'}`}>
                      {ajustes === 0 ? '—' : (ajustes > 0 ? `+${formatCurrencyBRL(ajustes)}` : formatCurrencyBRL(ajustes))}
                    </div>
                    <div className="text-[11px] text-[#857065]">{motivoAjuste(r)}</div>
                  </td>
                  <td className="px-3 py-2.5 text-right whitespace-nowrap">
                    <div className={`font-mono font-bold tabular-nums ${semPar ? 'text-[#9A5B0C]' : estoura ? 'text-[#B91C1C]' : 'text-[#1F5A37]'}`}>{formatCurrencyBRL(valorFinal)}</div>
                    <div className={`text-[11px] font-bold ${semPar ? 'text-[#9A5B0C]' : estoura ? 'text-[#B91C1C]' : 'text-[#1F5A37]'}`}>{semPar ? '🟡 SEM PAR' : estoura ? `🔴 ESTOURA (+${formatCurrencyBRL(estouroValor)})` : '🟢 OK'}</div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
