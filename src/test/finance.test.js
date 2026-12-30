import { describe, test, expect, mock } from 'bun:test';
// Parsing runs in the browser; these tests exercise financial rules, not PDF.js.
mock.module('pdfjs-dist', () => ({ GlobalWorkerOptions: {} }));
mock.module('pdfjs-dist/build/pdf.worker.min.mjs?url', () => ({ default: 'worker-test' }));
const { calculateFinancials, documentDifference, weightedPaidK } = await import('../lib/financeAnalysis');
const { normalizarChaveSelo, obterBancoSinapiPorSelo, criarSinapiBancoInicial } = await import('../lib/sinapiDictionary');
const { gerarComplementosDentroDoTeto, formatarPoligonal } = await import('../lib/morarBemEngine');
const { auditarCalculoItens, compararItensPdfExcel } = await import('../lib/osAuditEngine');
const { hasAutoSyncData } = await import('../lib/autoSyncPolicy');
const adjustment=(tipo,valorTotal)=>({id:tipo,codigoSinapi:'1',categoria:'Serviço',descricao:'Serviço necessário',unidade:'m²',quantidade:1,valorUnitario:valorTotal,valorTotal,ambiente:'WC',motivoAdicao:'Campo',incluir:true,tipo});
const service={id:'item',codigoSinapi:'87247',categoria:'PISO',descricao:'REVESTIMENTO CERÂMICO',unidade:'M²',quantidade:1,valorUnitario:100,valorTotal:100};
describe('Regras financeiras preservando Vercel',()=>{
 test('diferença documental de um centavo',()=>expect(documentDifference(100.01,100)).toBe(0.01));
 test('estouro sem cortar adições necessárias',()=>expect(calculateFinancials(16200,[adjustment('adicao',800)],16200,0)).toMatchObject({forecast:17000,overrun:800}));
 test('supressões reduzem a previsão',()=>expect(calculateFinancials(1000,[adjustment('adicao',300),adjustment('supressao',100)],16200,500)).toMatchObject({forecast:1200,remaining:700,deviation:-700}));
 test('k ponderado somente nas UHs pagas',()=>expect(weightedPaidK([{forecast:100,paid:120},{forecast:900,paid:900},{forecast:10000,paid:0}])).toBe(1.02));
 test('não inventar k sem pagamento',()=>expect(calculateFinancials(1000,[],16200,0).k).toBeNull());
 test('B04 usa o selo B',()=>expect(normalizarChaveSelo('B04')).toBe('B'));
 test('preço SINAPI específico precede global',()=>{const global=criarSinapiBancoInicial();const price={...global['87247'],precoUnitario:99};expect(obterBancoSinapiPorSelo({B:{'87247':price}},global,'B04')['87247'].precoUnitario).toBe(99)});
 test('nome padronizado de poligonal',()=>expect(formatarPoligonal('1 — Mustardinha')).toBe('Mustardinha Pol 1'));
 test('auditoria da linha identifica um centavo',()=>expect(auditarCalculoItens([{...service,valorTotal:100.01}],100.01).errosLinha[0].diferenca).toBe(0.01));
 test('auditoria da soma identifica um centavo',()=>expect(auditarCalculoItens([service],100.01)).toMatchObject({temErro:true,erroSomaHeader:-0.01}));
 test('comparação entre itens identifica um centavo',()=>expect(compararItensPdfExcel([service],[{...service,valorTotal:100.01}])).toHaveLength(1));
 test('proposta mantém a área de cerâmica mesmo sem saldo no teto',()=>{const room={id:'room',nome:'SALA',areaM2:20,rebocoM2:0,largura:4,comprimento:5,altura:2.5};const result=gerarComplementosDentroDoTeto([], [room],16200,16200,criarSinapiBancoInicial(),'concluido');expect(result.find(c=>c.codigoSinapi==='87247').quantidade).toBe(20);expect(result.reduce((sum,c)=>sum+c.valorTotal,0)).toBeGreaterThan(0)});
 test('edição somente de preços globais pode sincronizar sem UH',()=>expect(hasAutoSyncData({morarBemUnits:[],wcSurveys:[],wireMeasurements:[],sinapiBanco:{'87247':service},sinapiPorSelo:{}},null)).toBe(true));
 test('edição somente de preços por selo pode sincronizar sem UH',()=>expect(hasAutoSyncData({morarBemUnits:[],wcSurveys:[],wireMeasurements:[],sinapiBanco:{},sinapiPorSelo:{B:{'87247':service}}},null)).toBe(true));
 test('base totalmente vazia não inicia envio',()=>expect(hasAutoSyncData({morarBemUnits:[],wcSurveys:[],wireMeasurements:[],sinapiBanco:{},sinapiPorSelo:{}},null)).toBe(false));
});
