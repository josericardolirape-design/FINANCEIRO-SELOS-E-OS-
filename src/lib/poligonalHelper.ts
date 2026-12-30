import type { PoligonalRecord } from '../types';
import {
  chaveCanonicaPoligonal,
  normalizarPoligonal,
} from './morarBemEngine';

function slugIdFromKey(key: string): string {
  const clean = key.replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 64);
  return `pol-${clean || 'geral'}`;
}

/**
 * Remove poligonais duplicadas usando chave canônica (sem acentos, caixa ou zeros à esquerda).
 * Mescla fiscais únicos, preserva maior limite autorizado e observações preenchidas.
 */
export function deduplicarPoligonais(list: PoligonalRecord[]): PoligonalRecord[] {
  const byKey = new Map<string, PoligonalRecord>();

  for (const item of list) {
    if (!item || typeof item.nome !== 'string') continue;
    const nomeFmt = normalizarPoligonal(item.nome);
    const key = chaveCanonicaPoligonal(nomeFmt);
    if (!key) continue;

    const existing = byKey.get(key);
    const fiscaisLimpos = Array.isArray(item.fiscais)
      ? item.fiscais.map((f) => String(f || '').trim()).filter(Boolean)
      : [];

    if (!existing) {
      byKey.set(key, {
        ...item,
        id: item.id || slugIdFromKey(key),
        nome: nomeFmt,
        fiscais: Array.from(new Set(fiscaisLimpos)),
        uhsAutorizadas: Math.max(0, Number(item.uhsAutorizadas) || 0),
        observacoes: item.observacoes?.trim() || undefined,
        updatedAt: item.updatedAt || new Date().toISOString(),
      });
      continue;
    }

    const fiscalSet = new Map<string, string>();
    for (const f of [...existing.fiscais, ...fiscaisLimpos]) {
      const fk = f.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
      if (!fiscalSet.has(fk)) fiscalSet.set(fk, f);
    }

    byKey.set(key, {
      ...existing,
      nome: nomeFmt,
      fiscais: Array.from(fiscalSet.values()),
      uhsAutorizadas: Math.max(
        existing.uhsAutorizadas || 0,
        Number(item.uhsAutorizadas) || 0
      ),
      observacoes: existing.observacoes || item.observacoes?.trim() || undefined,
      updatedAt:
        item.updatedAt && item.updatedAt > existing.updatedAt
          ? item.updatedAt
          : existing.updatedAt,
    });
  }

  return Array.from(byKey.values()).sort((a, b) =>
    a.nome.localeCompare(b.nome, 'pt-BR')
  );
}

/**
 * Mescla automaticamente todas as poligonais detectadas nos arquivos com o cadastro atual,
 * aplicando formatação padrão ("Mustardinha Pol 1") e sem duplicar nem sobrescrever fiscais/limites.
 */
export function mesclarPoligonaisAutomaticamente(
  atuais: PoligonalRecord[] | undefined,
  nomesDetectados: string[]
): { next: PoligonalRecord[]; changed: boolean } {
  const baseList = Array.isArray(atuais) ? atuais : [];
  const dedupAtual = deduplicarPoligonais(baseList);

  let changed = dedupAtual.length !== baseList.length;
  if (!changed) {
    for (let i = 0; i < dedupAtual.length; i++) {
      if (
        dedupAtual[i].nome !== baseList[i]?.nome ||
        dedupAtual[i].id !== baseList[i]?.id
      ) {
        changed = true;
        break;
      }
    }
  }

  const byKey = new Map<string, PoligonalRecord>();
  for (const p of dedupAtual) {
    const k = chaveCanonicaPoligonal(p.nome);
    if (k) byKey.set(k, p);
  }

  const now = new Date().toISOString();
  for (const rawName of nomesDetectados) {
    const nomeFmt = normalizarPoligonal(rawName);
    const key = chaveCanonicaPoligonal(nomeFmt);
    if (!key || byKey.has(key)) continue;
    byKey.set(key, {
      id: slugIdFromKey(key),
      nome: nomeFmt,
      fiscais: [],
      uhsAutorizadas: 0,
      updatedAt: now,
    });
    changed = true;
  }

  if (!changed) {
    return { next: baseList, changed: false };
  }

  const next = Array.from(byKey.values()).sort((a, b) =>
    a.nome.localeCompare(b.nome, 'pt-BR')
  );
  return { next, changed: true };
}
