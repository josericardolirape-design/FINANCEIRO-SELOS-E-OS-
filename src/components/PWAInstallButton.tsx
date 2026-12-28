import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Monitor,
  Share2,
  Smartphone,
  WifiOff,
  X,
} from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';

const SHARED_APP_URL =
  'https://ais-pre-vqlw2ykmazsu7r4zzh62k5-777090149089.us-east1.run.app';

async function copyTextSafe(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export const PWAInstallButton: React.FC<{
  compact?: boolean;
  hideLabelOnXs?: boolean;
  dark?: boolean;
}> = ({ compact = false, hideLabelOnXs = false, dark = false }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showModal, setShowModal] = useState(false);
  const [copied, setCopied] = useState(false);

  if (isInstalled) return null;

  const isInIframe =
    typeof window !== 'undefined' && window.self !== window.top;
  const isDevHost =
    typeof window !== 'undefined' &&
    window.location.hostname.startsWith('ais-dev-');
  const shareUrl =
    typeof window !== 'undefined'
      ? isInIframe || isDevHost
        ? SHARED_APP_URL
        : window.location.origin
      : SHARED_APP_URL;
  const canNativeShare =
    typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  const handlePrimaryClick = () => {
    if (isInstallable) {
      void install();
      return;
    }
    setShowModal(true);
  };

  const handleCopyLink = async () => {
    if (!shareUrl) return;
    const ok = await copyTextSafe(shareUrl);
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    }
  };

  const handleShareLink = async () => {
    if (!canNativeShare || !shareUrl) return;
    try {
      await navigator.share({
        title: 'Análise Serviços OS e Adequação Financeira',
        text: 'Acesse e instale o aplicativo Análise Serviços OS e Adequação Financeira:',
        url: shareUrl,
      });
    } catch {
      // Usuário cancelou o compartilhamento
    }
  };

  const label = isInstallable
    ? 'Instalar App'
    : isIOS
    ? 'Baixar App'
    : 'Instalar no PC';

  return (
    <>
      <button
        type="button"
        onClick={handlePrimaryClick}
        title="Instalar aplicativo no PC ou celular"
        className={`inline-flex min-h-[38px] items-center justify-center gap-2 rounded-lg border font-semibold transition-colors whitespace-nowrap shrink-0 ${
          dark
            ? 'border-white/20 bg-white/10 text-white hover:bg-white/20'
            : 'border-[#E8DFD3] bg-[#FDF0EC] text-[#D94826] hover:bg-[#FBE2DA]'
        } ${
          compact ? 'px-2.5 sm:px-3 py-1.5 text-xs' : 'w-full px-4 py-2 text-sm'
        }`}
      >
        <Download className="h-4 w-4 shrink-0" />
        <span className={hideLabelOnXs ? 'hidden sm:inline' : ''}>{label}</span>
      </button>

      {showModal &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[100] flex items-center justify-center overflow-y-auto bg-[#2D1B14]/50 p-4 backdrop-blur-[2px]"
            onClick={() => setShowModal(false)}
          >
            <div
              className="my-auto w-full max-w-md max-h-[calc(100vh-2rem)] overflow-y-auto rounded-2xl border border-[#E8DFD3] bg-white p-5 sm:p-6 shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-base font-bold text-[#2D1B14]">
                    Instalar no PC ou Celular
                  </h3>
                  <p className="mt-1 text-xs text-[#857065]">
                    Análise Serviços OS e Adequação Financeira
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="rounded-lg p-1.5 text-[#857065] hover:bg-[#F5ECE2] hover:text-[#2D1B14]"
                  aria-label="Fechar"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {isInIframe && (
                <div className="mt-4 rounded-xl border border-[#E9C98E] bg-[#FDF5E4] p-3 text-xs leading-relaxed text-[#7A4A0A]">
                  <strong>Você está dentro da prévia:</strong> o Chrome e o Edge
                  bloqueiam a instalação nesta janela interna. Clique em{' '}
                  <strong>Abrir em nova aba</strong> abaixo e siga o passo a
                  passo do seu navegador.
                </div>
              )}

              <div className="mt-4 rounded-xl border border-[#E8DFD3] bg-[#FCF9F4] p-3">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-[#857065]">
                  Link para abrir e instalar
                </p>
                <div className="mt-2 flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={shareUrl}
                    onFocus={(e) => e.currentTarget.select()}
                    className="min-w-0 flex-1 rounded-lg border border-[#D8CBB9] bg-white px-3 py-2 font-mono text-xs text-[#3F2E26]"
                  />
                  <button
                    type="button"
                    onClick={handleCopyLink}
                    className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-lg bg-[#2D1B14] px-3 text-xs font-semibold text-white transition-colors hover:bg-[#3F261C]"
                  >
                    {copied ? (
                      <>
                        <Check className="h-3.5 w-3.5" />
                        Copiado
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        Copiar
                      </>
                    )}
                  </button>
                </div>

                <div className="mt-2 flex flex-col gap-2 sm:flex-row">
                  <a
                    href={shareUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-[36px] flex-1 items-center justify-center gap-2 rounded-lg bg-[#D94826] px-3 text-xs font-semibold text-white transition-colors hover:bg-[#B83B1D]"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    Abrir em nova aba
                  </a>
                  {canNativeShare && (
                    <button
                      type="button"
                      onClick={handleShareLink}
                      className="inline-flex min-h-[36px] flex-1 items-center justify-center gap-2 rounded-lg border border-[#D8CBB9] bg-white px-3 text-xs font-semibold text-[#3F2E26] hover:bg-[#F5ECE2]"
                    >
                      <Share2 className="h-3.5 w-3.5" />
                      Compartilhar
                    </button>
                  )}
                </div>
              </div>

              <div className="mt-4 space-y-3 text-xs text-[#5E4B42]">
                <div className="rounded-xl border border-[#E8DFD3] bg-[#FFFBF7] p-3">
                  <div className="flex items-start gap-2.5">
                    <Monitor className="mt-0.5 h-4 w-4 shrink-0 text-[#D94826]" />
                    <div className="space-y-1.5">
                      <p className="font-bold text-[#2D1B14]">
                        PC — sempre funciona pelo menu
                      </p>
                      <p>
                        <strong>Google Chrome:</strong> clique em{' '}
                        <strong>⋮</strong> →{' '}
                        <strong>Transmitir, salvar e compartilhar</strong> →{' '}
                        <strong>Instalar página como aplicativo</strong> (ou{' '}
                        <strong>Criar atalho…</strong> e marque{' '}
                        <em>Abrir como janela</em>).
                      </p>
                      <p>
                        <strong>Microsoft Edge:</strong> clique em{' '}
                        <strong>⋯</strong> → <strong>Aplicativos</strong> →{' '}
                        <strong>Instalar este site como um aplicativo</strong>.
                      </p>
                    </div>
                  </div>
                </div>

                {!isInstallable && (
                  <p className="text-[11px] leading-relaxed text-[#857065]">
                    O botão automático não apareceu nesta janela — use o caminho
                    manual do Chrome ou Edge acima para criar o ícone no desktop
                    e na barra de tarefas.
                  </p>
                )}

                <div className="flex items-start gap-2.5 px-1">
                  <Smartphone className="mt-0.5 h-4 w-4 shrink-0 text-[#D94826]" />
                  <div>
                    <p className="font-semibold text-[#231611]">
                      Android (Chrome)
                    </p>
                    <p className="mt-0.5">
                      Menu <strong>⋮</strong> →{' '}
                      <strong>Instalar aplicativo</strong> ou{' '}
                      <strong>Adicionar à tela inicial</strong>.
                    </p>
                  </div>
                </div>

                <div className="flex items-start gap-2.5 px-1">
                  <Smartphone className="mt-0.5 h-4 w-4 shrink-0 text-[#D94826]" />
                  <div>
                    <p className="font-semibold text-[#231611]">
                      iPhone / iPad (Safari)
                    </p>
                    <p className="mt-0.5">
                      <strong>Compartilhar</strong> →{' '}
                      <strong>Adicionar à Tela de Início</strong> →{' '}
                      <strong>Adicionar</strong>.
                    </p>
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="mt-5 min-h-[40px] w-full rounded-lg bg-[#F5ECE2] text-sm font-semibold text-[#2D1B14] transition-colors hover:bg-[#E8DFD3]"
              >
                Fechar
              </button>
            </div>
          </div>,
          document.body
        )}
    </>
  );
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fixed bottom-20 left-4 right-4 z-50 flex items-center justify-center gap-2 rounded-lg border border-[#E9C98E] bg-[#FDF5E4] px-4 py-2.5 text-xs font-semibold text-[#7A4A0A] shadow-md md:bottom-4 md:left-auto md:right-4"
    >
      <WifiOff className="h-4 w-4 shrink-0" />
      <span>Modo offline ativo — dados salvos neste dispositivo.</span>
    </div>
  );
};
