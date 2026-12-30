import { describe, expect, it } from "bun:test";
import { analisarExecucaoLaudo, localizarQuadroPrincipal } from "../lib/laudoAnalysis";
const service = (descricao, valorTotal = 100) => ({ id: descricao, codigoSinapi: "TESTE", categoria: "", descricao, unidade: "UN", quantidade: 1, valorUnitario: valorTotal, valorTotal });
const unit = (observacoes, itens = []) => ({
  id: "test",
  cabecalho: { selo: "B", poligonal: "", setor: "", quadra: "B", unidadeHabitacional: "6", proprietario: "", cpf: "", cpfLimpo: "", rg: "", telefone: "", bairro: "", cidade: "", estado: "", endereco: "", cep: "", diagnosticoInicial: observacoes, diagnosticoWc: "existente_com_reforma", valorTotalLaudo: 100, auditoriaReconciliacao: "" },
  itens,
  complementos: [],
  ambientes: [],
  limiteOrcamento: 16200,
  valorOriginal: 100,
  saldoInicial: 16100,
  createdAt: "",
  updatedAt: ""
});
describe("Análise documental automática", () => {
  it("busca o quadro final sem confundir extras e aditivos", () => {
    expect(localizarQuadroPrincipal(["Laudo ilustrado", "OBSERVAÇÕES", `QUADRO RESUMIDO DE SERVIÇOS
TIPO DESCRIÇÃO`, "Continuação dos serviços", `QUADRO RESUMIDO DE SERVIÇOS EXTRAS
QUADRO RESUMIDO DE SERVIÇOS ADITIVOS`])).toBe(2);
  });
  it("mantém a primeira página do quadro quando o título se repete", () => {
    expect(localizarQuadroPrincipal(["Laudo", `QUADRO RESUMIDO DE SERVIÇOS
Item 1`, `QUADRO RESUMIDO DE SERVIÇOS
Item 2`])).toBe(1);
  });
  it("preserva a coberta em bom estado sem inventar serviços", () => {
    const result = analisarExecucaoLaudo(unit("A coberta apresenta bom estado de funcionamento."));
    expect(result.recomendacoes.find((r) => r.grupo === "Coberta / Telhado")?.status).toBe("preservar");
  });
  it("respeita a recusa explícita de reforma elétrica", () => {
    expect(analisarExecucaoLaudo(unit("A moradora não deseja reforma em sua instalação elétrica.")).recomendacoes.find((r) => r.grupo === "Elétrica")?.status).toBe("restricao");
  });
  it("não suprime automaticamente um item em conflito com a observação", () => {
    const input = unit("A moradora não deseja reforma elétrica.", [service("CABO ELÉTRICO")]);
    expect(analisarExecucaoLaudo(input).recomendacoes.find((r) => r.grupo === "Elétrica")?.status).toBe("conflito");
    expect(input.itens).toHaveLength(1);
    expect(input.complementos).toHaveLength(0);
  });
  it("usa observações e quadro sem exigir Excel", () => {
    const result = analisarExecucaoLaudo(unit("Substituição dos cabos elétricos.", [service("CABO ELÉTRICO")]));
    expect(result.recomendacoes.find((r) => r.grupo === "Elétrica")).toMatchObject({ status: "previsto", evidencias: ["Substituição dos cabos elétricos"] });
  });
  it("sinaliza serviço mencionado sem inventar preço ou quantidade", () => {
    const input = unit("Instalações hidrossanitárias necessitam de substituições.");
    expect(analisarExecucaoLaudo(input).recomendacoes.find((r) => r.grupo === "Hidrossanitária / Banheiro")?.status).toBe("verificar");
    expect(input.complementos).toEqual([]);
  });
  it("detecta uma diferença de um centavo entre soma e total", () => {
    const result = analisarExecucaoLaudo(unit("", [service("PINTURA", 99.99)]));
    expect(result.diferenca).toBe(-0.01);
    expect(result.alertas.some((a) => a.includes("-0,01"))).toBe(true);
  });
  it("confere o número declarado de serviços sem deduplicar códigos repetidos", () => {
    const input = unit("Pintura da fachada.", [service("PINTURA", 50), { ...service("PINTURA", 50), id: "second" }]);
    input.leituraPdf = { observacoes: input.cabecalho.diagnosticoInicial, paginaObservacoes: 17, quantidadeDeclarada: 2, totalDeclarado: 100 };
    expect(analisarExecucaoLaudo(input).alertas).toEqual([]);
    input.leituraPdf.quantidadeDeclarada = 3;
    expect(analisarExecucaoLaudo(input).alertas[0]).toContain("2 de 3");
  });
  it("calcula a previsão corrigida acima do teto sem cortar o serviço", () => {
    const input = unit("Revestimento necessário.", [{ ...service("REVESTIMENTO CERÂMICO", 16000), quantidade: 20, valorUnitario: 900 }]);
    input.valorOriginal = 16000;
    input.leituraPdf = { observacoes: input.cabecalho.diagnosticoInicial, paginaObservacoes: 1, quantidadeDeclarada: 1, totalDeclarado: 16000 };
    const result = analisarExecucaoLaudo(input);
    expect(result.somaCorrigida).toBe(18000);
    expect(result.somaCorrigida - input.limiteOrcamento).toBe(1800);
    expect(result.leituraCompleta).toBe(true);
    expect(input.itens[0]?.quantidade).toBe(20);
  });
  it("não trata uma leitura incompleta como previsão definitiva", () => {
    const input = unit("Serviços necessários.", [service("PINTURA")]);
    input.leituraPdf = { observacoes: input.cabecalho.diagnosticoInicial, paginaObservacoes: 1, quantidadeDeclarada: 2, totalDeclarado: 100 };
    expect(analisarExecucaoLaudo(input).leituraCompleta).toBe(false);
  });
});
