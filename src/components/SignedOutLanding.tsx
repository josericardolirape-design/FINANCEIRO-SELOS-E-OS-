import React from 'react';
import {
  FileSpreadsheet,
  HardDrive,
  Ruler,
  Bath,
  BarChart3,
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
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-8 px-4 sm:px-6">
          <span className="font-display text-lg font-bold tracking-tight text-blue-950 whitespace-nowrap shrink-0">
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
            <p className="text-xs font-medium text-blue-900">
              Auditoria PDF × Excel por CPF · Teto R$ 16.200,00 · Controle de Pagamentos
            </p>
            <h1 className="mt-3 text-3xl font-bold tracking-tight text-slate-950 sm:text-4xl lg:text-5xl">
              Análise Serviços OS e Adequação Financeira
            </h1>
            <p className="mt-4 max-w-2xl text-base leading-relaxed text-slate-600">
              Audita OS em PDF e Excel por CPF, detecta erros de cálculo (Qtd × Unitário),
              compila os serviços principais (fachada, elétrica, coberta, reboco, cerâmica
              WC/casa e forro), estima o local de aplicação da cerâmica com até 90% de
              confiança e acompanha o valor já pago frente ao teto de R$ 16.200,00.
            </p>

            <div className="mt-8 grid gap-x-8 gap-y-5 border-t border-slate-200 pt-7 sm:grid-cols-2">
              <div className="flex items-start gap-3">
                <FileSpreadsheet className="mt-0.5 h-5 w-5 shrink-0 text-blue-900" />
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">
                    Selos & Morar Bem unificados
                  </h2>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600">
                    Importe planilhas Excel/CSV e laudos PDF direto no navegador com
                    exportação em XLSX, PDF e croqui SVG.
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <Ruler className="mt-0.5 h-5 w-5 shrink-0 text-blue-900" />
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">
                    Fórmula calibrada de fios
                  </h2>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600">
                    Quantitativo por cômodo e bitola (1,5 / 2,5 / 4,0 mm²) calibrado
                    com o histórico real orçado vs. executado.
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <Bath className="mt-0.5 h-5 w-5 shrink-0 text-blue-900" />
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">
                    Pesquisa de WC em campo
                  </h2>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600">
                    Diagnóstico sanitário, checklist SINAPI PE e dimensões adaptados
                    para uso no celular sem internet.
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <BarChart3 className="mt-0.5 h-5 w-5 shrink-0 text-blue-900" />
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">
                    Comparativos em tempo real
                  </h2>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600">
                    Gráficos financeiros, desvios de fiação por obra e panorama por
                    município e núcleo.
                  </p>
                </div>
              </div>
            </div>
          </div>

          <div className="flex flex-col justify-center lg:col-span-5">
            <div className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-8">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-blue-50 text-blue-900">
                <HardDrive className="h-5 w-5" />
              </div>
              <h2 className="mt-4 text-xl font-bold text-slate-950">
                Conectar ao Firebase Firestore
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">
                Ao entrar com sua conta Google, o aplicativo salva e sincroniza seus
                laudos PDF extraídos, pesquisas de WC, medições de fios e lotes no{' '}
                <strong className="font-semibold text-slate-900">
                  Firebase Firestore
                </strong>{' '}
                — sem usar espaço do seu Google Drive e com cache offline no
                navegador para PC e celular.
              </p>

              <p className="mt-3 text-xs leading-relaxed text-slate-500">
                Armazenamento enxuto: apenas os dados estruturados são gravados (1
                documento por UH/laudo, sem PDF bruto nem imagens pesadas). Suporta
                mais de 1.000 laudos com folga no plano gratuito (1 GB).
              </p>

              {notice && (
                <div
                  role="alert"
                  className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs font-medium text-amber-900"
                >
                  {notice}
                </div>
              )}

              <div className="mt-6 flex flex-col gap-3">
                <button
                  type="button"
                  onClick={onSignIn}
                  disabled={isSigningIn}
                  className="gsi-material-button w-full"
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
                    {isSigningIn ? 'Conectando...' : 'Sign in with Google'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={onContinueOffline}
                  className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-100"
                >
                  <span>
                    {hasLocalRecords
                      ? 'Abrir banco salvo neste dispositivo'
                      : 'Continuar em modo offline local'}
                  </span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
};
