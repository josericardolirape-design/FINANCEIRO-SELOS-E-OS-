import { describe, expect, it, mock } from "bun:test";
mock.module("pdfjs-dist", () => ({ GlobalWorkerOptions: {} }));
mock.module("pdfjs-dist/build/pdf.worker.min.mjs?url", () => ({ default: "worker-test" }));
const { extrairItensDoQuadroResumido } = await import("../lib/morarBemEngine");
const { auditarParteEletrica } = await import("../lib/osAuditEngine");
const { gerarCruzamentoCompleto } = await import("../lib/reconciliationEngine");
const { createEmptyDatabase } = await import("../lib/db");
const line = (y, items) => ({ y, items, text: items.map((i) => i.str).join(" ") });
const page = (lines) => ({ pageNum: 22, lines, text: lines.map((l) => l.text).join(`
`) });
const service = { id: "test", codigoSinapi: "TESTE", categoria: "OUTROS", descricao: "SERVIÇO NECESSÁRIO", unidade: "M²", quantidade: 20, valorUnitario: 900, valorTotal: 16000 };
describe("Leitura e previsão do PDF", () => {
  it("lê os serviços da última página antes do título de extras", () => {
    const items = extrairItensDoQuadroResumido([page([
      line(800, [{ x: 50, str: "TRANSPORTES" }, { x: 169, str: "TRANSPORTE DE MATERIAIS - CÓDIGO: COMP.10" }, { x: 354, str: "COMP.10" }, { x: 430, str: "3,00 M³" }, { x: 485, str: "51,00" }, { x: 545, str: "153,00" }]),
      line(750, [{ x: 50, str: "QUADRO RESUMIDO DE SERVIÇOS EXTRAS" }]),
      line(700, [{ x: 169, str: "ITEM EXTRA - CÓDIGO: 99999" }, { x: 355, str: "99999" }, { x: 430, str: "1,00 UN" }, { x: 485, str: "10,00" }, { x: 545, str: "10,00" }])
    ])], 0, {});
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ codigoSinapi: "COMP.10", valorTotal: 153 });
  });
  it("lê o código da coluna e não o código de referência da descrição", () => {
    const items = extrairItensDoQuadroResumido([page([
      line(800, [{ x: 50, str: "FACHADA" }, { x: 169, str: "RETIRADA DE GRADES (REF. 04942/ORSE) - CÓDIGO: COMP.03" }, { x: 354, str: "COMP.03" }, { x: 430, str: "1,00 M²" }, { x: 485, str: "28,81" }, { x: 545, str: "28,81" }])
    ])], 0, {});
    expect(items[0]?.codigoSinapi).toBe("COMP.03");
  });
  it("não exige circuito elétrico para chuveiro plástico simples", () => {
    const result = auditarParteEletrica([{ ...service, descricao: "CHUVEIRO PLÁSTICO BRANCO SIMPLES", categoria: "HIDRÁULICA" }], [], null, null);
    expect(result.temChuveiro).toBe(false);
  });
  it("mantém a exigência de conferência para chuveiro elétrico", () => {
    expect(auditarParteEletrica([{ ...service, descricao: "CHUVEIRO ELÉTRICO", categoria: "ELÉTRICA" }], [], null, null).temChuveiro).toBe(true);
  });
  it("leva a correção calculável do laudo à previsão e ao estouro, sem Excel", () => {
    const unit = {
      id: "test",
      nomeArquivoPdf: "test.pdf",
      leituraPdf: { observacoes: "Serviço necessário.", paginaObservacoes: 1, quantidadeDeclarada: 1, totalDeclarado: 16000 },
      cabecalho: { selo: "B", poligonal: "", setor: "", quadra: "B", unidadeHabitacional: "6", proprietario: "", cpf: "", cpfLimpo: "", rg: "", telefone: "", bairro: "", cidade: "", estado: "", endereco: "", cep: "", diagnosticoInicial: "Serviço necessário.", diagnosticoWc: "concluido", valorTotalLaudo: 16000, auditoriaReconciliacao: "" },
      itens: [service],
      complementos: [],
      ambientes: [],
      limiteOrcamento: 16200,
      valorOriginal: 16000,
      saldoInicial: 200,
      createdAt: "",
      updatedAt: ""
    };
    const db = createEmptyDatabase();
    db.morarBemUnits = [unit];
    const row = gerarCruzamentoCompleto(db).rows[0];
    expect(row).toMatchObject({ valorPdfOriginal: 16000, valorEstimadoPosAnalise: 18000, saldoTeto: -1800, acimaDoTeto: true, hasExcel: false });
    expect(unit.itens[0]?.quantidade).toBe(20);
  });
});
