import { createFileRoute, ClientOnly } from '@tanstack/react-router';
import { lazy, Suspense } from 'react';
const FinanceWorkspace = lazy(() => import('../components/FinanceWorkspace'));
export const Route = createFileRoute('/')({
  head: () => ({meta: [
    {title:'Análise Serviços OS e Adequação Financeira'},
    {name:'description',content:'Auditoria de PDF e Excel, selos, Morar Bem, pesquisa WC e adequação financeira.'},
    {property:'og:title',content:'Análise Serviços OS'},
    {property:'og:description',content:'Auditoria e adequação financeira de serviços e laudos.'},
    {property:'og:type',content:'website'},
    {name:'twitter:card',content:'summary_large_image'},
  ]}),
  component: Index,
});
function Index() {
  return <ClientOnly fallback={<p className="p-8">Carregando Análise Serviços OS...</p>}><Suspense fallback={<p className="p-8">Carregando Análise Serviços OS...</p>}><FinanceWorkspace /></Suspense></ClientOnly>;
}
