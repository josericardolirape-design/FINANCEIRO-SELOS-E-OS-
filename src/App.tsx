import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  LayoutDashboard,
  FileSpreadsheet,
  FileUp,
  Ruler,
  Bath,
  BarChart3,
  Cloud,
  CheckCircle2,
  AlertCircle,
  Info,
  X,
  GitCompareArrows,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import type {
  AppDatabase,
  AppRoute,
  MorarBemUnit,
  SelosRecord,
  SinapiPriceEntry,
  WcSurveyRecord,
  WireFormulaParams,
  WireMeasurement,
} from './types';
import {
  createEmptyDatabase,
  loadDatabase,
  saveDatabase,
  uid,
} from './lib/db';
import { googleSignIn, googleSignOut, initAuth } from './lib/googleAuth';
import {
  listAppDriveFiles,
  uploadOrUpdateFileInDrive,
} from './lib/googleDrive';
import { SignedOutLanding } from './components/SignedOutLanding';
import { DashboardView } from './components/DashboardView';
import { ReconciliationView } from './components/ReconciliationView';
import { SelosView } from './components/SelosView';
import { MorarBemView } from './components/MorarBemView';
import { WireCalculatorView } from './components/WireCalculatorView';
import { WcSurveyView } from './components/WcSurveyView';
import { ReportsView } from './components/ReportsView';
import { SyncView } from './components/SyncView';
import {
  OfflineIndicator,
  PWAInstallButton,
} from './components/PWAInstallButton';
import { ConfirmModal } from './components/ConfirmModal';

const NAV_ITEMS: Array<{
  id: AppRoute;
  label: string;
  shortLabel: string;
  icon: React.FC<{ className?: string }>;
}> = [
  { id: 'dashboard', label: 'Visão Geral', shortLabel: 'Início', icon: LayoutDashboard },
  { id: 'cruzamento', label: 'Cruzamento & Teto', shortLabel: 'Cruzar', icon: GitCompareArrows },
  { id: 'selos', label: 'Valores Selos', shortLabel: 'Selos', icon: FileSpreadsheet },
  { id: 'morar-bem', label: 'Morar Bem PE', shortLabel: 'Laudos', icon: FileUp },
  { id: 'fios', label: 'Fios Elétricos', shortLabel: 'Fios', icon: Ruler },
  { id: 'wc', label: 'Pesquisa WC', shortLabel: 'WC', icon: Bath },
  { id: 'relatorios', label: 'Relatórios', shortLabel: 'Relat.', icon: BarChart3 },
  { id: 'sync', label: 'Offline & Drive', shortLabel: 'Drive', icon: Cloud },
];

const ROUTE_TITLES: Record<AppRoute, string> = {
  dashboard: 'Visão Geral',
  cruzamento: 'Cruzamento PDF × Excel & Teto',
  selos: 'Projeto Valores Selos',
  'morar-bem': 'Otimizador Morar Bem PE',
  fios: 'Fios Elétricos & Calibração',
  wc: 'Pesquisa do WC',
  relatorios: 'Relatórios Comparativos',
  sync: 'Banco Offline & Google Drive',
};

const MOBILE_BOTTOM_TABS: AppRoute[] = [
  'dashboard',
  'selos',
  'morar-bem',
  'fios',
  'wc',
];

interface ToastState {
  msg: string;
  tone: 'ok' | 'err' | 'info';
}

export default function App() {
  const [db, setDb] = useState<AppDatabase>(() => createEmptyDatabase());
  const [dbReady, setDbReady] = useState(false);

  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [needsAuth, setNeedsAuth] = useState(true);
  const [offlineModeAccepted, setOfflineModeAccepted] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  const [route, setRoute] = useState<AppRoute>('dashboard');
  const [activeWireUnitId, setActiveWireUnitId] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [pendingDriveUpload, setPendingDriveUpload] = useState<{
    name: string;
    blob: Blob;
    mimeType: string;
  } | null>(null);
  const [uploadingDrive, setUploadingDrive] = useState(false);

  const saveTimerRef = useRef<number | null>(null);

  const showToast = useCallback(
    (msg: string, tone: 'ok' | 'err' | 'info' = 'info') => {
      setToast({ msg, tone });
    },
    []
  );

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 4200);
    return () => window.clearTimeout(t);
  }, [toast]);

  // Load local offline database on boot
  useEffect(() => {
    loadDatabase()
      .then((loaded) => setDb(loaded))
      .finally(() => setDbReady(true));
  }, []);

  // Persist local database changes automatically (debounced)
  useEffect(() => {
    if (!dbReady) return;
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => {
      saveDatabase(db).catch(() => undefined);
    }, 250);
    return () => {
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    };
  }, [db, dbReady]);

  // Listen to Firebase Auth state
  useEffect(() => {
    const unsub = initAuth(
      (signedInUser, token) => {
        setUser(signedInUser);
        setAccessToken(token);
        setNeedsAuth(false);
        setIsCheckingAuth(false);
      },
      () => {
        setUser(null);
        setAccessToken(null);
        setNeedsAuth(true);
        setIsCheckingAuth(false);
      }
    );
    return unsub;
  }, []);

  const handleLogin = async () => {
    setIsSigningIn(true);
    setAuthNotice(null);
    try {
      const res = await googleSignIn();
      if (res) {
        setUser(res.user);
        setAccessToken(res.accessToken);
        setNeedsAuth(false);
        setOfflineModeAccepted(false);
        showToast('Google Drive conectado com sucesso.', 'ok');
      }
    } catch {
      setAuthNotice(
        'Não foi possível concluir o login com o Google. Verifique se pop-ups estão permitidos ou continue em modo offline.'
      );
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleLogout = async () => {
    await googleSignOut();
    setUser(null);
    setAccessToken(null);
    setNeedsAuth(true);
    showToast('Sessão do Google Drive encerrada.', 'info');
  };

  const handleAuthExpired = () => {
    setAccessToken(null);
    setUser(null);
    showToast('Sessão expirada. Entre novamente para sincronizar no Drive.', 'err');
  };

  const requestDriveUpload = async (
    name: string,
    blob: Blob,
    mimeType: string
  ) => {
    if (!accessToken) {
      showToast('Conecte ao Google Drive primeiro na aba Drive.', 'info');
      return;
    }
    setPendingDriveUpload({ name, blob, mimeType });
  };

  const confirmDriveUpload = async () => {
    if (!pendingDriveUpload || !accessToken) return;
    setUploadingDrive(true);
    try {
      const { folderId, files } = await listAppDriveFiles(accessToken);
      const existing = files.find((f) => f.name === pendingDriveUpload.name);
      await uploadOrUpdateFileInDrive(
        accessToken,
        folderId,
        pendingDriveUpload.name,
        pendingDriveUpload.blob,
        pendingDriveUpload.mimeType,
        existing?.id
      );
      showToast(
        `"${pendingDriveUpload.name}" enviado para o Google Drive.`,
        'ok'
      );
    } catch (err) {
      if ((err as Error & { status?: number }).status === 401) {
        handleAuthExpired();
      }
      showToast(
        err instanceof Error ? err.message : 'Erro ao enviar arquivo ao Drive.',
        'err'
      );
    } finally {
      setUploadingDrive(false);
      setPendingDriveUpload(null);
    }
  };

  const updateDb = (patch: Partial<AppDatabase>) => {
    setDb((prev) => ({
      ...prev,
      ...patch,
      lastModified: new Date().toISOString(),
    }));
  };

  const handleLinkUnitToSelos = (unit: MorarBemUnit) => {
    const compTot = unit.complementos
      .filter((c) => c.incluir)
      .reduce((a, c) => a + c.valorTotal, 0);
    const totalProposto = Number((unit.valorOriginal + compTot).toFixed(2));
    const existingIdx = db.selosRecords.findIndex(
      (r) =>
        r.morarBemId === unit.id ||
        (r.quadraUh &&
          unit.cabecalho.selo &&
          r.quadraUh.toUpperCase() === unit.cabecalho.selo.toUpperCase())
    );

    if (existingIdx >= 0) {
      const next = db.selosRecords.map((r, i) =>
        i === existingIdx
          ? {
              ...r,
              valorOrcado: totalProposto,
              beneficiario: unit.cabecalho.proprietario,
              municipio: unit.cabecalho.cidade,
              poligonal: unit.cabecalho.poligonal,
              morarBemId: unit.id,
              updatedAt: new Date().toISOString(),
            }
          : r
      );
      updateDb({ selosRecords: next });
      showToast('Registro correspondente atualizado em Valores Selos.', 'ok');
    } else {
      const novo: SelosRecord = {
        id: uid('selo'),
        municipio: unit.cabecalho.cidade || 'RECIFE',
        nucleo: unit.cabecalho.poligonal || 'Morar Bem PE',
        poligonal: unit.cabecalho.poligonal || '',
        quadra: unit.cabecalho.quadra || '',
        uh: unit.cabecalho.unidadeHabitacional || '',
        quadraUh: unit.cabecalho.selo || '-',
        valorOrcado: totalProposto,
        valorMedido: 0,
        analiseRaw: 'A Iniciar',
        statusCategory: 'a_iniciar',
        colHOriginal: unit.cabecalho.selo,
        beneficiario: unit.cabecalho.proprietario,
        saldoExecutar: totalProposto,
        retencaoTecnica: 0,
        valorLiquido: 0,
        boletimMedicao: '',
        notaFiscal: '',
        dataLiquidacao: '',
        situacaoPagamento: 'Em Aberto',
        dataExecucao: '',
        observacoes: 'Vinculado do Otimizador Morar Bem PE',
        morarBemId: unit.id,
        updatedAt: new Date().toISOString(),
      };
      updateDb({ selosRecords: [novo, ...db.selosRecords] });
      showToast('UH adicionada em Projeto Valores Selos.', 'ok');
    }
    setRoute('selos');
  };

  const hasLocalRecords =
    db.selosRecords.length > 0 ||
    db.morarBemUnits.length > 0 ||
    db.wireMeasurements.length > 0 ||
    db.wcSurveys.length > 0;

  if (isCheckingAuth || !dbReady) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50">
        <div className="text-center">
          <div className="mx-auto h-8 w-8 animate-spin rounded-full border-2 border-blue-900 border-t-transparent" />
          <p className="mt-3 text-sm font-medium text-slate-600">
            Carregando Selos Integrado...
          </p>
        </div>
      </div>
    );
  }

  if (needsAuth && !offlineModeAccepted) {
    return (
      <>
        <SignedOutLanding
          onSignIn={handleLogin}
          onContinueOffline={() => setOfflineModeAccepted(true)}
          isSigningIn={isSigningIn}
          notice={authNotice}
          hasLocalRecords={hasLocalRecords}
        />
        <OfflineIndicator />
      </>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <div className="flex min-h-screen">
        {/* Desktop Sidebar */}
        <aside className="no-print hidden w-60 shrink-0 flex-col border-r border-slate-200 bg-white lg:flex">
          <div className="flex h-16 items-center border-b border-slate-200 px-5">
            <span className="font-display text-lg font-bold tracking-tight text-blue-950 whitespace-nowrap">
              Selos Integrado
            </span>
          </div>

          <nav className="flex-1 space-y-1 p-3" aria-label="Navegação principal">
            {NAV_ITEMS.map((item) => {
              const active = route === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setRoute(item.id)}
                  className={`flex min-h-[42px] w-full items-center gap-3 rounded-lg px-3.5 text-sm font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-blue-900 text-white'
                      : 'text-slate-700 hover:bg-slate-100 hover:text-slate-950'
                  }`}
                >
                  <item.icon className="h-4 w-4 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>

          <div className="border-t border-slate-200 p-4">
            <PWAInstallButton />
            {user && (
              <p className="mt-3 truncate text-xs text-slate-500">
                {user.email || user.displayName}
              </p>
            )}
          </div>
        </aside>

        {/* Main Column */}
        <div className="flex min-w-0 flex-1 flex-col">
          {/* Top Bar */}
          <header className="no-print sticky top-0 z-30 flex h-14 items-center justify-between gap-4 border-b border-slate-200 bg-white/95 px-4 backdrop-blur-sm sm:h-16 sm:px-6">
            <div className="flex min-w-0 items-center gap-2 text-sm">
              <span className="font-display font-bold text-blue-950 lg:hidden whitespace-nowrap shrink-0">
                SelosPE
              </span>
              <span className="text-slate-300 lg:hidden">/</span>
              <span className="truncate font-medium text-slate-800">
                {ROUTE_TITLES[route]}
              </span>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <div className="hidden sm:block">
                <PWAInstallButton compact />
              </div>
              <button
                type="button"
                onClick={() => setRoute('relatorios')}
                className="inline-flex min-h-[36px] items-center justify-center rounded-lg p-2 text-slate-600 hover:bg-slate-100 lg:hidden"
                aria-label="Relatórios"
              >
                <BarChart3 className="h-5 w-5" />
              </button>
              <button
                type="button"
                onClick={() => setRoute('sync')}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
              >
                <Cloud className="h-4 w-4 text-blue-900" />
                <span className="hidden sm:inline">
                  {accessToken ? 'Drive conectado' : 'Conectar Drive'}
                </span>
              </button>
            </div>
          </header>

          {/* Main Content */}
          <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 pb-24 sm:px-6 lg:py-8 lg:pb-10">
            {route === 'dashboard' && (
              <DashboardView
                db={db}
                onNavigate={setRoute}
                isDriveConnected={Boolean(accessToken)}
                onChangeTetoPrograma={(novoTeto) => {
                  setDb((prev) => ({
                    ...prev,
                    tetoPrograma: novoTeto,
                    lastModified: new Date().toISOString(),
                  }));
                }}
                onBatchImport={({ selosRecords, morarBemUnits, sinapiBanco }) => {
                  setDb((prev) => ({
                    ...prev,
                    selosRecords:
                      selosRecords.length > 0
                        ? [...selosRecords, ...prev.selosRecords]
                        : prev.selosRecords,
                    morarBemUnits:
                      morarBemUnits.length > 0
                        ? [...morarBemUnits, ...prev.morarBemUnits]
                        : prev.morarBemUnits,
                    sinapiBanco,
                    lastModified: new Date().toISOString(),
                  }));
                }}
                onToast={showToast}
              />
            )}
            {route === 'cruzamento' && (
              <ReconciliationView
                db={db}
                onChangeTetoPrograma={(novoTeto, aplicarNasUhs) => {
                  setDb((prev) => ({
                    ...prev,
                    tetoPrograma: novoTeto,
                    morarBemUnits: aplicarNasUhs
                      ? prev.morarBemUnits.map((u) => ({
                          ...u,
                          limiteOrcamento: novoTeto,
                          saldoInicial: Number(
                            Math.max(0, novoTeto - u.valorOriginal).toFixed(2)
                          ),
                          updatedAt: new Date().toISOString(),
                        }))
                      : prev.morarBemUnits,
                    lastModified: new Date().toISOString(),
                  }));
                }}
                onOpenMorarBem={() => setRoute('morar-bem')}
                onOpenFios={(u) => {
                  setActiveWireUnitId(u.id);
                  setRoute('fios');
                  showToast(
                    `Croqui da UH "${u.cabecalho.selo}" carregado no cálculo de fios.`,
                    'info'
                  );
                }}
                onOpenWc={() => setRoute('wc')}
                onUploadBlobToDrive={requestDriveUpload}
                isDriveConnected={Boolean(accessToken)}
                onToast={showToast}
              />
            )}
            {route === 'selos' && (
              <SelosView
                records={db.selosRecords}
                onChange={(selosRecords: SelosRecord[]) =>
                  updateDb({ selosRecords })
                }
                onUploadBlobToDrive={requestDriveUpload}
                isDriveConnected={Boolean(accessToken)}
                onToast={showToast}
              />
            )}
            {route === 'morar-bem' && (
              <MorarBemView
                units={db.morarBemUnits}
                sinapiBanco={db.sinapiBanco}
                onChangeUnits={(morarBemUnits: MorarBemUnit[]) =>
                  updateDb({ morarBemUnits })
                }
                onUpdateSinapi={(
                  sinapiBanco: Record<string, SinapiPriceEntry>
                ) => updateDb({ sinapiBanco })}
                onSendToWireCalc={(u) => {
                  setActiveWireUnitId(u.id);
                  setRoute('fios');
                  showToast(
                    `Croqui da UH "${u.cabecalho.selo}" carregado no cálculo de fios.`,
                    'info'
                  );
                }}
                onLinkToSelos={handleLinkUnitToSelos}
                onUploadBlobToDrive={requestDriveUpload}
                isDriveConnected={Boolean(accessToken)}
                onToast={showToast}
              />
            )}
            {route === 'fios' && (
              <WireCalculatorView
                units={db.morarBemUnits}
                activeUnitId={activeWireUnitId}
                formula={db.wireFormula}
                history={db.wireMeasurements}
                onChangeFormula={(wireFormula: WireFormulaParams) =>
                  updateDb({ wireFormula })
                }
                onChangeHistory={(wireMeasurements: WireMeasurement[]) =>
                  updateDb({ wireMeasurements })
                }
                onToast={showToast}
              />
            )}
            {route === 'wc' && (
              <WcSurveyView
                surveys={db.wcSurveys}
                morarBemUnits={db.morarBemUnits}
                onChange={(wcSurveys: WcSurveyRecord[]) =>
                  updateDb({ wcSurveys })
                }
                onToast={showToast}
              />
            )}
            {route === 'relatorios' && (
              <ReportsView db={db} onToast={showToast} />
            )}
            {route === 'sync' && (
              <SyncView
                db={db}
                user={user}
                accessToken={accessToken}
                onSignIn={handleLogin}
                onSignOut={handleLogout}
                onReplaceDb={(next) => setDb(next)}
                onAuthExpired={handleAuthExpired}
                onToast={showToast}
              />
            )}
          </main>
        </div>
      </div>

      {/* Mobile Fixed Bottom Tab Bar (thumb-zone, <= 15% viewport height with header) */}
      <nav
        className="no-print fixed bottom-0 left-0 right-0 z-40 grid grid-cols-5 border-t border-slate-200 bg-white/95 backdrop-blur-md pb-safe lg:hidden"
        aria-label="Navegação inferior"
      >
        {MOBILE_BOTTOM_TABS.map((id) => {
          const item = NAV_ITEMS.find((n) => n.id === id)!;
          const active = route === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setRoute(id)}
              className={`flex min-h-[54px] flex-col items-center justify-center gap-0.5 transition-colors ${
                active ? 'text-blue-900' : 'text-slate-500'
              }`}
            >
              <item.icon className="h-5 w-5" />
              <span className="text-[10px] font-semibold tracking-tight">
                {item.shortLabel}
              </span>
            </button>
          );
        })}
      </nav>

      {/* Toast Notification */}
      {toast && (
        <div
          role="status"
          className={`fixed right-4 top-16 z-50 flex max-w-sm items-start gap-2.5 rounded-lg border px-4 py-3 text-sm font-medium shadow-lg ${
            toast.tone === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
              : toast.tone === 'err'
                ? 'border-red-200 bg-red-50 text-red-900'
                : 'border-blue-200 bg-blue-50 text-blue-950'
          }`}
        >
          {toast.tone === 'ok' ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          ) : toast.tone === 'err' ? (
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          ) : (
            <Info className="mt-0.5 h-4 w-4 shrink-0" />
          )}
          <span className="flex-1 text-xs leading-relaxed">{toast.msg}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="text-current opacity-60 hover:opacity-100"
            aria-label="Fechar aviso"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      <OfflineIndicator />

      <ConfirmModal
        open={Boolean(pendingDriveUpload)}
        title="Enviar arquivo para o Google Drive?"
        description={`O arquivo "${pendingDriveUpload?.name ?? ''}" será salvo (ou atualizado se já existir) na pasta "Selos Integrado — Backup & Relatorios" do seu Google Drive.`}
        confirmLabel="Enviar ao Drive"
        busy={uploadingDrive}
        onConfirm={confirmDriveUpload}
        onCancel={() => setPendingDriveUpload(null)}
      />
    </div>
  );
}
