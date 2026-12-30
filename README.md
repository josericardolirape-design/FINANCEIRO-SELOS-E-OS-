# Análise financeira — melhorias no Lovable

Esta versão separada preserva a branch main. Contém a aplicação migrada para TanStack Start e Lovable Cloud, com interface em português.

## Melhorias
- Planilha financeira agrupada por poligonal, sem dashboard como tela inicial.
- Comparação PDF × Excel por CPF sem tolerância, incluindo centavos.
- Adições, supressões, previsão de execução, pago, desvio, k ponderado e estouro.
- Preços SINAPI específicos do selo da UH.
- Cadastro de UHs autorizadas e múltiplos fiscais.
- Propostas sem reduzir serviços necessários para caber no teto.
- Exportações JSON, XLSX e PDF e salvamento em Lovable Cloud.

## Acesso
Os arquivos desta branch podem ser consultados no GitHub. A branch não publica um site automaticamente. A versão em funcionamento está na prévia do projeto no Lovable; a publicação é uma ação separada.

## Desenvolvimento
Use Bun: `bun install`, `bun run dev`, `bun run test --maxWorkers=2`. Configure as variáveis públicas indicadas em `.env.example` no ambiente autorizado de hospedagem. O arquivo `.env`, credenciais e registros pessoais não foram enviados.

A aplicação requer os serviços e funções SQL do Lovable Cloud já preparados no projeto. A migration em `drizzle/migrations` registra o esquema, mas não contém os dados reais. Não execute migrations novamente sobre o projeto existente.

## Validação e pendências
Os oito testes passaram antes do envio. Importação de registros legados, documentos reais, confirmação de acesso migrado e operação offline publicada continuam pendentes.
