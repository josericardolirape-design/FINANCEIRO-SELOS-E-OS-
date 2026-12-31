# Prompt para Google AI Studio (cole este texto)

Você é engenheiro frontend+fullstack. Ajuste meu projeto React/Vite/TypeScript (repo FINANCEIRO-SELOS-E-OS-) com foco em FINANCEIRO, layout clean/lean e regras de auditoria validadas em acervo real (1.707 CPFs, 2.352 arquivos, 47k itens PDF).

## 1) Layout/UX (clean e lean)
Objetivo: remover confusão e duplicação. Use layout simples, muito espaço em branco, tipografia legível, cards financeiros no topo, tabelas abaixo.

## 1.1) Performance (CRÍTICO — corrigir "Página sem resposta"/travamento)
- **Nunca processar PDF/Excel pesado na thread principal**: mover parsing/leitura para **Web Worker**; processar em lotes (chunks) e atualizar progresso.
- **Não renderizar milhares de linhas no DOM**: usar paginação (ex.: 50/100 por página) ou virtualização (react-window). Tabelas grandes sempre paginadas.
- **Firestore**: não usar listeners em tempo real para coleções grandes; preferir `getDocs` sob demanda + sync manual/botão. Nunca salvar PDF/base64 no Firestore. Gravar em lotes (batch) e debounced.
- **Estado**: evitar recriar arrays/objetos enormes a cada render; usar `useMemo`/`useCallback`; guardar só o necessário no state (resumo + página atual).
- **IndexedDB** para dados locais grandes (não localStorage). Carregar sob demanda.
- Mostrar indicador de progresso e manter UI responsiva (sem bloquear clique/scroll).

- Menu lateral (desktop) com apenas 5 itens:
  1. **Painel Financeiro** (home): cards grandes em R$ = Total PDF (extraído), Total Excel, Total Declarado (PDF), Diferença PDF−Excel, Impacto divergências (+/−/líquido), % CONFORME. Abaixo: tabela por status (CONFORME/DIVERGENTE/AUSENTE_NO_EXCEL/AUSENTE_NO_PDF) com qtd e R$. Sem duplicar cards.
  2. **Importar Arquivos**: uma única área de upload/leitura (Excel + PDF). Mostrar contadores: lidos, bloqueados (duplicados), órfãos.
  3. **Auditoria PDF × Excel**: tabela por CPF (mascarado) com status, total PDF, total Excel, diferença R$, evidência (página/linha). Filtros por status/tipo de divergência.
  4. **Quantitativos & WC**: 8 serviços básicos por CPF/selo + quantidade declarada x levantada (somente com evidência) + decisão WC (SIM/NÃO/PARCIAL/INDETERMINADO) com trecho literal da observação.
  5. **Nuvem/Config**: sync Google/Firebase e configurações.
- Remover rota/duplicação `cruzamento` separada se repetir o dashboard; unificar em "Painel Financeiro".
- Mobile: no máximo 4 abas (Painel, Arquivos, Auditoria, Nuvem).
- Nomes consistentes: usar "Auditoria Financeira PDF × Excel" (não alternar com nomes diferentes para a mesma coisa).
- Cada número financeiro deve ter rótulo claro (R$) e tooltip/legenda curta. Nada de "dados do sistema" sem valor financeiro junto.

## 2) Regras de negócio (OBRIGATÓRIAS)
- **CPF é a chave única** de tudo. Normalizar para 11 dígitos (preservar zeros). Validar dígito verificador. Nunca correlacionar por nome/selo/ordem. Exibir CPF mascarado `***.***.123-**`.
- **Selo = agrupamento, NÃO único**. Regra: `prefixo = letras antes do 1º bloco`; `selo = prefixo.slice(1).toUpperCase() + String(parseInt(dígitos do 2º bloco))`. Ex.: QA_U01->A1, QAB_U02->AB2, QAJ_U08->AJ8, QA_U121->A121. Validar prefixo começa com Q.
- **Entrada**: bloquear arquivos com `(1)/(2)/...`, `cópia/copy`, `~$` como `DUPLICADO_POR_VERSAO` (não analisar). Se só existir cópia sem canônico => `SEM_ARQUIVO_CANONICO` (bloqueado). Duplicado canônico do mesmo CPF (`_sem_preco`, `LE/LS/AF/RF/TF`, `_Beneficiario`): escolher o MAIS RECENTE (mtime/data), desempate: preferir sem `_sem_preco`, preferir `LE`, não `Beneficiario`; registrar os ignorados no log (não apagar).
- **Órfãos**: PDF sem Excel = `AUSENTE_NO_EXCEL`; Excel sem PDF = `AUSENTE_NO_PDF`. Nunca descartar.
- **Divergência** deve trazer evidência (página do PDF / linha da planilha) e impacto em R$.
- **8 serviços básicos**: FACHADA; COBERTURAS E TELHADOS; INSTALAÇÕES ELÉTRICAS; INSTALAÇÕES HIDRÁULICAS; PAREDES (REVESTIMENTOS/REBOCO); PINTURA EM PAREDES INTERNAS; FORRO PVC; REVESTIMENTO CERÂMICO. Catálogo por SELO (cada selo tem atividades/preços próprios), com histórico VIGENTE/SUPRIMIDO.
- **Croqui/quantitativos**: croqui tem cotas legíveis mas SEM ESCALA. Nunca inferir por proporção. Só preencher `quantidade_levantada_app` quando houver cota/área numérica explícita (texto/OCR) com evidência/confiança/fila de revisão. Nunca sobrescrever quantidade declarada.
- **WC**: decidir por `OBSERVAÇÕES` literal + itens/louças. Saídas SIM/NÃO/PARCIAL/INDETERMINADO, com trecho literal, evidência e impacto R$. Conflito (recusa + louças) => revisão.
- **LGPD**: mascarar CPF na UI; não expor CPF completo em logs/exports públicos.

## 3) Resumo financeiro (obrigatório)
No Painel e no export, mostrar:
- Total PDF (itens) R$, Total Excel R$, Total declarado PDF R$
- Diferença PDF−Excel R$ e Diferença PDF extraído−declarado R$
- Por status: qtd + R$ PDF + R$ Excel
- Divergências: qtd e impacto +/−/líquido por tipo
- WC: contagem por decisão e impacto R$

## 4) Entrega
- Aplicar mudanças no código (não só explicar).
- Manter build passando.
- Não remover dados existentes; migrar com segurança.
- Depois faça commit/push no GitHub conectado.
