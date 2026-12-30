import { describe,it,expect } from 'vitest';
import { calculateFinancials,documentDifference,weightedPaidK } from '../lib/financeAnalysis';
import { normalizarChaveSelo,obterBancoSinapiPorSelo,criarSinapiBancoInicial } from '../lib/sinapiDictionary';
import type { ComplementItem } from '../types';
const adjustment=(tipo:'adicao'|'supressao',valorTotal:number):ComplementItem=>({id:tipo,codigoSinapi:'1',categoria:'Serviço',descricao:'Serviço necessário',unidade:'m²',quantidade:1,valorUnitario:valorTotal,valorTotal,ambiente:'WC',motivoAdicao:'Campo',incluir:true,tipo});
describe('Financial requirements',()=>{
 it('detects one cent without tolerance',()=>expect(documentDifference(100.01,100)).toBe(0.01));
 it('shows overrun without cutting necessary additions',()=>expect(calculateFinancials(16200,[adjustment('adicao',800)],16200,0)).toMatchObject({forecast:17000,overrun:800}));
 it('subtracts suppressions rather than adding them',()=>expect(calculateFinancials(1000,[adjustment('adicao',300),adjustment('supressao',100)],16200,500)).toMatchObject({forecast:1200,remaining:700,deviation:-700}));
 it('calculates k only from paid units using weighted values',()=>expect(weightedPaidK([{forecast:100,paid:120},{forecast:900,paid:900},{forecast:10000,paid:0}])).toBe(1.02));
 it('does not invent k before payment',()=>expect(calculateFinancials(1000,[],16200,0).k).toBeNull());
 it('maps B04 to the B seal rather than A',()=>expect(normalizarChaveSelo('B04')).toBe('B'));
 it('uses corresponding seal price before global price',()=>{const global=criarSinapiBancoInicial();const price={...global['87247'],codigo:'87247',precoUnitario:99};expect(obterBancoSinapiPorSelo({B:{'87247':price}},global,'B04')['87247'].precoUnitario).toBe(99)});
});
