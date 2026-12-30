import React from 'react';
import { EmailAccess } from './EmailAccess';
import {
  FileSpreadsheet,
  HardDrive,
  Ruler,
  Bath,
  Table2,
  ArrowRight,
} from 'lucide-react';
import { PWAInstallButton } from './PWAInstallButton';

interface SignedOutLandingProps {
  onSignIn: () => void;
  onContinueOffline: () => void;
  isSigningIn: boolean;
  notice: string | null;
  hasLocalRecords: boolean;
}

export const SignedOutLanding: React.FC<SignedOutLandingProps> = ({
  onSignIn,
  onContinueOffline,
  isSigningIn,
  notice,
  hasLocalRecords,
}) => {
  return (
    <div className="min-h-screen bg-[#FCF9F4] text-[#231611]">
      <header className="border-b border-[#E8DFD3] bg-[#FFFDF9]">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-8 px-4 sm:px-6">
          <span className="font-display text-lg font-extrabold tracking-tight text-[#2D1B14] whitespace-nowrap shrink-0">
            Análise Serviços OS
          </span>
          <div className="flex items-center gap-3 shrink-0">
            <PWAInstallButton compact />
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-12 sm:px-6 sm:py-16">
        <div className="grid items-stretch gap-10 lg:grid-cols-12">
          <div className="flex flex-col justify-center lg:col-span-7">
            <p className="text-xs font-semibold text-[#D94826]">
              Auditoria PDF × Excel por CPF · Teto R$ 16.200,00 · Controle de Pagamentos
            </p>
            <h1 className="mt-3 text-3xl font-extrabold tracking-tight text-[#2D1B14] sm:text-4xl lg:text-5xl">
              Análise Serviços OS e Adequação Financeira
            </h1>
            <p className="mt-4 max-w-2xl text-base leading-relaxed text-[#5E4B42]">
              Visualize seus selos linha a linha como no Excel, defina primeiro o
              parâmetro global, refine apenas quando precisar e abra a memória de
              cálculo só quando quiser conferir os detalhes.
            </p>

            <div className="mt-8 grid gap-x-8 gap-y-5 border-t border-[#E8DFD3] pt-7 sm:grid-cols-2">
              <div className="flex items-start gap-3">
                <FileSpreadsheet className="mt-0.5 h-5 w-5 shrink-0 text-[#D94826]" />
                <div>
                  <h2 className="text-sm font-bold text-[#2D1B14]">
                    Selos & Morar Bem unificados
                  </h2>
                  <p className="mt-1 text-xs leading-relaxed text-[#5E4B42]">
                    Importe pastas de PDF e Excel direto no navegador com bloqueio de
                    duplicados e exportação em XLSX e PDF.
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <Ruler className="mt-0.5 h-5 w-5 shrink-0 text-[#2B7A4B]" />
                <div>
                  <h2 className="text-sm font-bold text-[#2D1B14]">
                    Fórmula calibrada de fios
                  </h2>
                  <p className="mt-1 text-xs leading-relaxed text-[#5E4B42]">
                    Parâmetro global com calibração histórica por bitola (1,5 / 2,5 /
                    4,0 mm²) e memória por cômodo ao clicar.
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <Bath className="mt-0.5 h-5 w-5 shrink-0 text-[#C97A16]" />
                <div>
                  <h2 className="text-sm font-bold text-[#2D1B14]">
                    Pesquisa de WC em campo
                  </h2>
                  <p className="mt-1 text-xs leading-relaxed text-[#5E4B42]">
                    Diagnóstico sanitário e inferência de cerâmica no WC prontos para
                    uso no celular. O acesso offline precisa do aplicativo publicado.
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <Table2 className="mt-0.5 h-5 w-5 shrink-0 text-[#D94826]" />
                <div>
                  <h2 className="text-sm font-bold text-[#2D1B14]">
                    Tabelas comparativas diretas
                  </h2>
                  <p className="mt-1 text-xs leading-relaxed text-[#5E4B42]">
                    Sem poluição visual: selos empilhados, atividades em colunas e
                    decisões claras em poucos segundos.
                  </p>
                </div>
              </div>
            </div>
          </div>

          <div className="flex flex-col justify-center lg:col-span-5">
            <div className="rounded-2xl border border-[#E8DFD3] bg-white p-6 shadow-xs sm:p-8">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#FDF0EC] text-[#D94826]">
                <HardDrive className="h-5 w-5" />
              </div>
              <h2 className="mt-4 text-xl font-extrabold text-[#2D1B14]">
                Conectar ao Lovable Cloud
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-[#5E4B42]">
                Ao entrar com sua conta Google, o aplicativo salva e sincroniza seus
                laudos PDF extraídos, pesquisas de WC, medições de fios e lotes no{' '}
                <strong className="font-semibold text-[#2D1B14]">
                  Lovable Cloud
                </strong>{' '}
                com acesso privado por conta e cópia offline para computador e celular após entrar.
              </p>

              <p className="mt-3 text-xs leading-relaxed text-[#857065]">
                Armazenamento enxuto: apenas os dados estruturados são gravados (sem
                PDF bruto nem imagens pesadas).
              </p>

              {notice && (
                <div
                  role="alert"
                  className="mt-4 rounded-xl border border-[#F6DBA2] bg-[#FEF6E6] px-3.5 py-2.5 text-xs font-medium text-[#8A500B]"
                >
                  {notice}
                </div>
              )}

              <EmailAccess />
              <div className="mt-6 flex flex-col gap-3">
                <button
                  type="button"
                  onClick={onSignIn}
                  disabled={isSigningIn}
                  className="gsi-material-button w-full" style={{borderColor:"#747775",color:"#1F1F1F",fontWeight:500,padding:"0 12px",gap:10}}
                >
                  <div className="gsi-material-button-icon">
                    <svg
                      version="1.1"
                      xmlns="http://www.w3.org/2000/svg"
                      viewBox="0 0 48 48"
                      style={{ display: 'block', width: '18px', height: '18px' }}
                    >
                      <path
                        fill="#EA4335"
                        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                      />
                      <path
                        fill="#4285F4"
                        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                      />
                      <path
                        fill="#FBBC05"
                        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                      />
                      <path
                        fill="#34A853"
                        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                      />
                    </svg>
                  </div>
                  <span className="gsi-material-button-contents">
                    {isSigningIn ? 'Conectando...' : 'Continuar com Google'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={onContinueOffline}
                  className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-[#E8DFD3] bg-[#FAF4EC] px-4 py-2 text-sm font-semibold text-[#5E4B42] transition-colors hover:bg-[#F2E9DD]"
                >
                  <span>
                    {hasLocalRecords
                      ? 'Explorar sem entrar (temporário)'
                      : 'Explorar sem entrar (temporário)'}
                  </span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
              <p className="mt-3 text-xs text-muted-foreground">Sem entrar, os dados são temporários. Entre para salvar em Lovable Cloud.</p>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
};
