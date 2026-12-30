import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  LayoutDashboard,
  FolderOpen,
  Layers,
  Table2,
  Cloud,
  CheckCircle2,
  AlertCircle,
  Info,
  X,
  GitCompareArrows,
  MapPin,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import type {
  AppDatabase,
  AppRoute,
  MorarBemUnit,
  PoligonalRecord,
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
import { mesclarUnidadesMorarBem } from './lib/morarBemEngine';
import { mesclarPoligonaisAutomaticamente } from './lib/poligonalHelper';
import {
  formatFirestoreErrorMessage,
  testConnection,
} from './lib/firebase';
import {
  createEmptyManifest,
  loadDatabaseFromFirestore,
  syncDatabaseDiffToFirestore,
  type RemoteSyncManifest,
} from './lib/firestoreSync';
import { googleSignIn, googleSignOut, initAuth } from './lib/googleAuth';
import { SignedOutLanding } from './components/SignedOutLanding';
import { hasAutoSyncData } from './lib/autoSyncPolicy';
import { FinancialTable } from './components/FinancialTable';
import { DashboardView } from './components/DashboardView';
import { ReconciliationView } from './components/ReconciliationView';
import {
  BibliotecaView,
  type BibliotecaTab,
} from './components/BibliotecaView';
import {
  QuantitativosView,
  type QuantitativosTab,
} from './components/QuantitativosView';
import { ReportsView } from './components/ReportsView';
import { SyncView } from './components/SyncView';
import { PoligonaisView } from './components/PoligonaisView';
import {
  OfflineIndicator,
  PWAInstallButton,
} from './components/PWAInstallButton';

const NAV_ITEMS: Array<{
  id: AppRoute;
  label: string;
  shortLabel: string;
  icon: React.FC<{ className?: string }>;
}> = [
  { id: 'dashboard', label: 'Análise Financeira', shortLabel: 'Início', icon: LayoutDashboard },
  { id: 'biblioteca', label: 'Biblioteca', shortLabel: 'Arquivos', icon: FolderOpen },
  { id: 'poligonais', label: 'Poligonais', shortLabel: 'Polig.', icon: MapPin },
  { id: 'cruzamento', label: 'Auditoria OS & Teto', shortLabel: 'Auditoria', icon: GitCompareArrows },
  { id: 'quantitativos', label: 'Quantitativos', shortLabel: 'Serviços', icon: Layers },
  { id: 'relatorios', label: 'Relatórios', shortLabel: 'Relat.', icon: Table2 },
  { id: 'sync', label: 'Nuvem', shortLabel: 'Nuvem', icon: Cloud },
];

const ROUTE_TITLES: Record<AppRoute, string> = {
  dashboard: 'Planilha Financeira por Poligonal',
  biblioteca: 'Biblioteca de Arquivos & Laudos',
  poligonais: 'Cadastro de Poligonais & Equipe',
  cruzamento: 'Auditoria OS & Adequação Financeira',
  quantitativos: 'Quantitativos de Serviços',
  relatorios: 'Relatórios Comparativos',
  sync: 'Nuvem & Backup',
};

const MOBILE_BOTTOM_TABS: AppRoute[] = [
  'dashboard',
  'biblioteca',
  'cruzamento',
  'quantitativos',
  'sync',
];

interface ToastState {
  msg: string;
  tone: 'ok' | 'err' | 'info';
}

export default function App() {
  const [showOverview, setShowOverview] = useState(false);
  const [db, setDb] = useState<AppDatabase>(() => createEmptyDatabase());
  const [dbReady, setDbReady] = useState(false);

  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [needsAuth, setNeedsAuth] = useState(true);
  const [offlineModeAccepted, setOfflineModeAccepted] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  const [route, setRoute] = useState<AppRoute>('dashboard');
  const [bibliotecaTab, setBibliotecaTab] = useState<BibliotecaTab>('uploads');
  const [quantTab, setQuantTab] = useState<QuantitativosTab>('servicos');
  const [activeWireUnitId, setActiveWireUnitId] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [cloudSync, setCloudSync] = useState<{
    status: 'idle' | 'loading' | 'saving' | 'ok' | 'error';
    message: string;
    lastSyncAt: string | null;
  }>({
    status: 'idle',
    message: '',
    lastSyncAt: null,
  });

  const saveTimerRef = useRef<number | null>(null);
  const cloudSyncTimerRef = useRef<number | null>(null);
  const manifestRef = useRef<RemoteSyncManifest>(createEmptyManifest());
  const cloudLoadedForUidRef = useRef<string | null>(null);
  const isSyncingCloudRef = useRef(false);
  const dbRef = useRef<AppDatabase>(db);
  dbRef.current = db;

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

  // Test Firestore backend reachability once on startup
  useEffect(() => {
    testConnection().catch(() => undefined);
  }, []);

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
    }, 800);
    return () => {
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    };
  }, [db, dbReady]);

  // Adiciona e deduplica automaticamente as Poligonais detectadas nos PDFs e planilhas Excel
  useEffect(() => {
    if (!dbReady) return;
    const detected: string[] = [];
    for (const r of db.selosRecords) {
      if (r.poligonal && r.poligonal !== '—') detected.push(r.poligonal);
      else if (r.nucleo && r.nucleo !== '—') detected.push(r.nucleo);
    }
    for (const u of db.morarBemUnits) {
      if (u.cabecalho.poligonal && u.cabecalho.poligonal !== '—') {
        detected.push(u.cabecalho.poligonal);
      }
    }
    if (detected.length === 0 && (!db.poligonais || db.poligonais.length === 0)) {
      return;
    }
    const { next, changed } = mesclarPoligonaisAutomaticamente(
      db.poligonais,
      detected
    );
    if (changed) {
      setDb((prev) => ({
        ...prev,
        poligonais: next,
      }));
    }
  }, [dbReady, db.selosRecords, db.morarBemUnits, db.poligonais]);

  // Listen to Firebase Auth state
  useEffect(() => {
    const unsub = initAuth(
      (signedInUser) => {
        setUser(signedInUser);
        setNeedsAuth(false);
        setIsCheckingAuth(false);
      },
      () => {
        setUser(null);
        manifestRef.current = createEmptyManifest();
        cloudLoadedForUidRef.current = null;
        setNeedsAuth(true);
        setIsCheckingAuth(false);
      }
    );
    return unsub;
  }, []);

  // Load Firestore data once after auth + local db are ready
  useEffect(() => {
    if (!dbReady || !user) return;
    if (cloudLoadedForUidRef.current === user.uid) return;
    cloudLoadedForUidRef.current = user.uid;

    let cancelled = false;
    setCloudSync({
      status: 'loading',
      message: 'Carregando registros do Firebase Firestore...',
      lastSyncAt: manifestRef.current.lastSyncAt,
    });

    loadDatabaseFromFirestore(user.uid, dbRef.current, {
      includeSelos: true,
      onProgress: (msg) => {
        if (!cancelled) {
          setCloudSync((prev) => ({ ...prev, status: 'loading', message: msg }));
        }
      },
    })
      .then((res) => {
        if (cancelled) return;
        manifestRef.current = res.manifest;
        if (res.hasRemoteData) {
          setDb(res.db);
          setCloudSync({
            status: 'ok',
            message: 'Dados sincronizados com o Firebase Firestore.',
            lastSyncAt: res.manifest.lastSyncAt,
          });
        } else {
          setCloudSync({
            status: 'idle',
            message:
              'Conta conectada. Clique em "Enviar p/ Firestore" ou edite registros para salvar na nuvem.',
            lastSyncAt: null,
          });
        }
      })
      .catch((error) => {
        if (cancelled) return;
        const msg = formatFirestoreErrorMessage(error);
        setCloudSync({ status: 'error', message: msg, lastSyncAt: null });
      });

    return () => {
      cancelled = true;
    };
  }, [dbReady, user]);

  // Incremental debounced cloud sync for UHs, WC, fios, and SINAPI (never raw PDFs/base64, never Selos bulk)
  useEffect(() => {
    if (!dbReady || !user || !user.emailVerified) return;
    if (cloudLoadedForUidRef.current !== user.uid) return;
    if (cloudSync.status === 'loading') return;

    const hasAnySmallData = hasAutoSyncData(db, manifestRef.current.rootHash);
    if (!hasAnySmallData) return;

    if (cloudSyncTimerRef.current) window.clearTimeout(cloudSyncTimerRef.current);
    cloudSyncTimerRef.current = window.setTimeout(async () => {
      if (isSyncingCloudRef.current) return;
      isSyncingCloudRef.current = true;
      try {
        const res = await syncDatabaseDiffToFirestore(
          user.uid,
          dbRef.current,
          manifestRef.current,
          {
            includeSelos: false,
            includeSinapiGlobal: true,
            onManifestProgress: (partialManifest) => {
              manifestRef.current = partialManifest;
            },
          }
        );
        manifestRef.current = res.manifest;
        if (res.writtenDocs > 0 || res.deletedDocs > 0) {
          setCloudSync({
            status: 'ok',
            message: `Salvo no Firestore: ${res.writtenDocs} atualizado(s), ${res.deletedDocs} removido(s).`,
            lastSyncAt: res.manifest.lastSyncAt,
          });
        }
      } catch (error) {
        const msg = formatFirestoreErrorMessage(error);
        setCloudSync((prev) => ({
          status: 'error',
          message: msg,
          lastSyncAt: prev.lastSyncAt,
        }));
      } finally {
        isSyncingCloudRef.current = false;
      }
    }, 3500);

    return () => {
      if (cloudSyncTimerRef.current) window.clearTimeout(cloudSyncTimerRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    db.morarBemUnits,
    db.wcSurveys,
    db.wireMeasurements,
    db.wireFormula,
    db.tetoPrograma,
    db.sinapiPorSelo,
    db.sinapiBanco,
    dbReady,
    user,
  ]);

  const handleLogin = async () => {
    setIsSigningIn(true);
    setAuthNotice(null);
    try {
      const res = await googleSignIn();
      if (res) {
        setUser(res.user);
        setNeedsAuth(false);
        setOfflineModeAccepted(false);
        showToast('Conectado ao Firebase Firestore com sucesso.', 'ok');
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
    manifestRef.current = createEmptyManifest();
    cloudLoadedForUidRef.current = null;
    setCloudSync({ status: 'idle', message: '', lastSyncAt: null });
    setNeedsAuth(true);
    showToast('Sessão encerrada. Dados locais permanecem neste dispositivo.', 'info');
  };

  const handlePushFirestore = async (includeSelos: boolean) => {
    if (!user) {
      showToast('Entre com sua conta Google primeiro.', 'info');
      return;
    }
    if (!user.emailVerified) {
      showToast('Sua conta Google precisa estar com e-mail verificado para gravar no Firestore.', 'err');
      return;
    }
    if (isSyncingCloudRef.current) return;
    isSyncingCloudRef.current = true;
    setCloudSync((prev) => ({
      ...prev,
      status: 'saving',
      message: 'Preparando envio incremental para o Firestore...',
    }));
    try {
      const res = await syncDatabaseDiffToFirestore(
        user.uid,
        dbRef.current,
        manifestRef.current,
        {
          includeSelos,
          includeSinapiGlobal: true,
          onProgress: (msg) =>
            setCloudSync((prev) => ({ ...prev, status: 'saving', message: msg })),
          onManifestProgress: (partialManifest) => {
            manifestRef.current = partialManifest;
          },
        }
      );
      manifestRef.current = res.manifest;
      const summaryMsg =
        res.writtenDocs === 0 && res.deletedDocs === 0
          ? 'Tudo já estava atualizado no Firestore (0 gravações).'
          : `Firestore atualizado: ${res.writtenDocs} enviado(s), ${res.deletedDocs} removido(s), ${res.skippedDocs} sem alteração.`;
      setCloudSync({
        status: 'ok',
        message: summaryMsg,
        lastSyncAt: res.manifest.lastSyncAt,
      });
      showToast(summaryMsg, 'ok');
    } catch (error) {
      const msg = formatFirestoreErrorMessage(error);
      setCloudSync((prev) => ({
        status: 'error',
        message: msg,
        lastSyncAt: prev.lastSyncAt,
      }));
      showToast(msg, 'err');
    } finally {
      isSyncingCloudRef.current = false;
    }
  };

  const handlePullFirestore = async (includeSelos: boolean) => {
    if (!user) {
      showToast('Entre com sua conta Google primeiro.', 'info');
      return;
    }
    setCloudSync((prev) => ({
      ...prev,
      status: 'loading',
      message: 'Baixando registros do Firestore...',
    }));
    try {
      const res = await loadDatabaseFromFirestore(user.uid, dbRef.current, {
        includeSelos,
        onProgress: (msg) =>
          setCloudSync((prev) => ({ ...prev, status: 'loading', message: msg })),
      });
      manifestRef.current = res.manifest;
      if (res.hasRemoteData) {
        setDb(res.db);
        const msg = 'Dados baixados do Firebase Firestore com sucesso.';
        setCloudSync({
          status: 'ok',
          message: msg,
          lastSyncAt: res.manifest.lastSyncAt,
        });
        showToast(msg, 'ok');
      } else {
        const msg = 'Nenhum dado encontrado ainda na nuvem para esta conta.';
        setCloudSync({ status: 'idle', message: msg, lastSyncAt: null });
        showToast(msg, 'info');
      }
    } catch (error) {
      const msg = formatFirestoreErrorMessage(error);
      setCloudSync((prev) => ({
        status: 'error',
        message: msg,
        lastSyncAt: prev.lastSyncAt,
      }));
      showToast(msg, 'err');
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
      .reduce((a, c) => a + (c.tipo === 'supressao' ? -Math.abs(c.valorTotal) : Math.abs(c.valorTotal)), 0);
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
      showToast('UH adicionada em Planilha Selos (Biblioteca).', 'ok');
    }
    setBibliotecaTab('selos');
    setRoute('biblioteca');
  };

  const hasLocalRecords =
    db.selosRecords.length > 0 ||
    db.morarBemUnits.length > 0 ||
    db.wireMeasurements.length > 0 ||
    db.wcSurveys.length > 0;

  if (isCheckingAuth || !dbReady) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#FCF9F4]">
        <div className="text-center">
          <div className="mx-auto h-8 w-8 animate-spin rounded-full border-2 border-[#D94826] border-t-transparent" />
          <p className="mt-3 text-sm font-medium text-[#5E4B42]">
            Carregando Análise Serviços OS...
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
    <div className="min-h-screen bg-[#FCF9F4] text-[#231611]">
      <div className="flex min-h-screen">
        {/* Desktop Sidebar */}
        <aside className="no-print hidden w-64 shrink-0 flex-col border-r border-[#E8DFD3] bg-[#FBF6EE] text-[#2D1B14] lg:flex">
          <div className="flex h-16 items-center gap-3 border-b border-[#E8DFD3] px-5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#D94826] text-white font-display text-sm font-extrabold shadow-sm">
              OS
            </div>
            <div className="min-w-0">
              <p className="truncate font-display text-sm font-extrabold leading-tight tracking-tight text-[#2D1B14]">
                Análise Serviços OS
              </p>
              <p className="truncate text-[11px] text-[#857065]">
                Decisão rápida · Teto R$ 16.200
              </p>
            </div>
          </div>

          <nav className="flex-1 space-y-1 p-3" aria-label="Navegação principal">
            {NAV_ITEMS.map((item) => {
              const active = route === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setRoute(item.id)}
                  className={`flex min-h-[42px] w-full items-center gap-3 rounded-xl px-3.5 text-sm font-semibold transition-all whitespace-nowrap ${
                    active
                      ? 'bg-[#D94826] text-white shadow-sm'
                      : 'text-[#5E4B42] hover:bg-[#F2E9DD] hover:text-[#2D1B14]'
                  }`}
                >
                  <item.icon
                    className={`h-4 w-4 shrink-0 ${
                      active ? 'text-white' : 'text-[#8E7667]'
                    }`}
                  />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>

          <div className="border-t border-[#E8DFD3] p-4 space-y-3">
            <PWAInstallButton />
            {user && (
              <div className="flex items-center gap-2 rounded-xl border border-[#E8DFD3] bg-white px-3 py-2">
                <span className="h-2 w-2 shrink-0 rounded-full bg-[#2B7A4B]" />
                <p className="truncate text-[11px] font-medium text-[#5E4B42]">
                  {user.email || user.displayName}
                </p>
              </div>
            )}
          </div>
        </aside>

        {/* Main Column */}
        <div className="flex min-w-0 flex-1 flex-col">
          {/* Top Bar */}
          <header className="no-print sticky top-0 z-30 flex h-14 items-center justify-between gap-4 border-b border-[#E8DFD3] bg-[#FFFDF9]/95 px-4 backdrop-blur-md sm:h-16 sm:px-6">
            <div className="flex min-w-0 items-center gap-2.5 text-sm">
              <span className="font-display font-extrabold text-[#2D1B14] lg:hidden whitespace-nowrap shrink-0">
                Análise OS
              </span>
              <span className="text-[#C8B2A2] lg:hidden">/</span>
              <span className="truncate font-display font-bold text-[#231611] text-[15px]">
                {ROUTE_TITLES[route]}
              </span>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <PWAInstallButton compact hideLabelOnXs />
              <button
                type="button"
                onClick={() => setRoute('relatorios')}
                className="inline-flex min-h-[36px] items-center justify-center rounded-lg p-2 text-[#5E4B42] hover:bg-[#F5ECE2] lg:hidden"
                aria-label="Relatórios"
              >
                <Table2 className="h-5 w-5" />
              </button>
              <button
                type="button"
                onClick={() => setRoute('sync')}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#E0D3C3] bg-white px-3 py-1.5 text-xs font-semibold text-[#2D1B14] hover:bg-[#F9F3EC] whitespace-nowrap"
              >
                <Cloud className="h-4 w-4 text-[#2B7A4B]" />
                <span className="hidden sm:inline">
                  {user ? 'Firestore ativo' : 'Conectar Nuvem'}
                </span>
              </button>
            </div>
          </header>

          {/* Main Content */}
          <main className="mx-auto w-full max-w-[1380px] flex-1 px-4 py-5 pb-24 sm:px-6 lg:py-6 lg:pb-10">
            {route === 'dashboard' && !showOverview && (<FinancialTable db={db} onChange={setDb} onOpenAudit={() => setRoute('cruzamento')} onOpenOverview={() => setShowOverview(true)} onToast={showToast} />)}
            {route === 'dashboard' && showOverview && (<button type="button" onClick={() => setShowOverview(false)} className="mb-4 rounded-lg border border-[#E0D3C3] px-3 py-2 text-sm">Voltar à planilha financeira</button>)}
            {route === 'dashboard' && showOverview && (
              <DashboardView
                db={db}
                onNavigate={setRoute}
                isCloudConnected={Boolean(user)}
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
                onBatchImport={({
                  selosRecords,
                  morarBemUnits,
                  sinapiBanco,
                  sinapiPorSelo,
                }) => {
                  setDb((prev) => {
                    const mergedSelos =
                      selosRecords.length > 0
                        ? (() => {
                            const map = new Map<string, SelosRecord>();
                            const keyOf = (r: SelosRecord) => {
                              const cpf = (r.cpfLimpo || '').replace(/\D/g, '');
                              if (cpf.length === 11) return `cpf:${cpf}`;
                              return `${(r.quadraUh || r.beneficiario || '').toLowerCase().trim()}|${(r.municipio || '').toLowerCase().trim()}|${Number(r.valorOrcado || 0).toFixed(2)}`;
                            };
                            for (const ex of prev.selosRecords) map.set(keyOf(ex), ex);
                            for (const n of selosRecords) {
                              const k = keyOf(n);
                              const ex = map.get(k);
                              map.set(k, ex ? { ...ex, ...n, id: ex.id } : n);
                            }
                            return Array.from(map.values());
                          })()
                        : prev.selosRecords;
                    return {
                      ...prev,
                      selosRecords: mergedSelos,
                      morarBemUnits:
                        morarBemUnits.length > 0
                          ? mesclarUnidadesMorarBem(prev.morarBemUnits, morarBemUnits)
                          : prev.morarBemUnits,
                      sinapiBanco,
                      sinapiPorSelo,
                      lastModified: new Date().toISOString(),
                    };
                  });
                }}
                onToast={showToast}
              />
            )}
            {route === 'biblioteca' && (
              <BibliotecaView
                db={db}
                initialTab={bibliotecaTab}
                onUpdateUnits={(morarBemUnits: MorarBemUnit[]) =>
                  updateDb({ morarBemUnits })
                }
                onUpdateSelosRecords={(selosRecords: SelosRecord[]) =>
                  updateDb({ selosRecords })
                }
                onUpdateSinapi={(
                  sinapiBanco: Record<string, SinapiPriceEntry>
                ) => updateDb({ sinapiBanco })}
                onUpdateSinapiPorSelo={(
                  sinapiPorSelo: Record<
                    string,
                    Record<string, SinapiPriceEntry>
                  >
                ) => updateDb({ sinapiPorSelo })}
                onBatchImport={({
                  selosRecords,
                  morarBemUnits,
                  sinapiBanco,
                  sinapiPorSelo,
                }) => {
                  setDb((prev) => {
                    const mergedSelos =
                      selosRecords.length > 0
                        ? (() => {
                            const map = new Map<string, SelosRecord>();
                            const keyOf = (r: SelosRecord) => {
                              const cpf = (r.cpfLimpo || '').replace(/\D/g, '');
                              if (cpf.length === 11) return `cpf:${cpf}`;
                              return `${(r.quadraUh || r.beneficiario || '').toLowerCase().trim()}|${(r.municipio || '').toLowerCase().trim()}|${Number(r.valorOrcado || 0).toFixed(2)}`;
                            };
                            for (const ex of prev.selosRecords) map.set(keyOf(ex), ex);
                            for (const n of selosRecords) {
                              const k = keyOf(n);
                              const ex = map.get(k);
                              map.set(k, ex ? { ...ex, ...n, id: ex.id } : n);
                            }
                            return Array.from(map.values());
                          })()
                        : prev.selosRecords;
                    return {
                      ...prev,
                      selosRecords: mergedSelos,
                      morarBemUnits:
                        morarBemUnits.length > 0
                          ? mesclarUnidadesMorarBem(prev.morarBemUnits, morarBemUnits)
                          : prev.morarBemUnits,
                      sinapiBanco,
                      sinapiPorSelo,
                      lastModified: new Date().toISOString(),
                    };
                  });
                }}
                onSendToWireCalc={(u) => {
                  setActiveWireUnitId(u.id);
                  setQuantTab('fios');
                  setRoute('quantitativos');
                  showToast(
                    `Croqui da UH "${u.cabecalho.selo}" carregado em Quantitativos → Fios.`,
                    'info'
                  );
                }}
                onLinkToSelos={handleLinkUnitToSelos}
                onGoToAudit={() => setRoute('cruzamento')}
                onToast={showToast}
              />
            )}
            {route === 'poligonais' && (
              <PoligonaisView
                db={db}
                onChangePoligonais={(poligonais: PoligonalRecord[]) =>
                  updateDb({ poligonais })
                }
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
                onOpenBiblioteca={() => {
                  setBibliotecaTab('uploads');
                  setRoute('biblioteca');
                }}
                onOpenMorarBem={() => {
                  setBibliotecaTab('laudos');
                  setRoute('biblioteca');
                }}
                onOpenFios={(u) => {
                  setActiveWireUnitId(u.id);
                  setQuantTab('fios');
                  setRoute('quantitativos');
                  showToast(
                    `Croqui da UH "${u.cabecalho.selo}" carregado em Quantitativos → Fios.`,
                    'info'
                  );
                }}
                onOpenWc={() => {
                  setQuantTab('wc');
                  setRoute('quantitativos');
                }}
                onUpdateUnits={(morarBemUnits: MorarBemUnit[]) =>
                  updateDb({ morarBemUnits })
                }
                onUpdateSelosRecords={(selosRecords: SelosRecord[]) =>
                  updateDb({ selosRecords })
                }
                onUpdateSinapiPorSelo={(
                  sinapiPorSelo: Record<
                    string,
                    Record<string, SinapiPriceEntry>
                  >
                ) => updateDb({ sinapiPorSelo })}
                onToast={showToast}
              />
            )}
            {route === 'quantitativos' && (
              <QuantitativosView
                db={db}
                initialTab={quantTab}
                activeWireUnitId={activeWireUnitId}
                onChangeFormula={(wireFormula: WireFormulaParams) =>
                  updateDb({ wireFormula })
                }
                onChangeHistory={(wireMeasurements: WireMeasurement[]) =>
                  updateDb({ wireMeasurements })
                }
                onChangeWcSurveys={(wcSurveys: WcSurveyRecord[]) =>
                  updateDb({ wcSurveys })
                }
                onUpdateUnits={(morarBemUnits: MorarBemUnit[]) =>
                  updateDb({ morarBemUnits })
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
                cloudSync={cloudSync}
                onSignIn={handleLogin}
                onSignOut={handleLogout}
                onPushFirestore={handlePushFirestore}
                onPullFirestore={handlePullFirestore}
                onReplaceDb={(next) => setDb(next)}
                onToast={showToast}
              />
            )}
          </main>
        </div>
      </div>

      {/* Mobile Fixed Bottom Tab Bar (thumb-zone, <= 15% viewport height with header) */}
      <nav
        className="no-print fixed bottom-0 left-0 right-0 z-40 grid grid-cols-5 border-t border-[#E8DFD3] bg-[#FFFDF9]/95 backdrop-blur-md pb-safe lg:hidden"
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
                active ? 'text-[#D94826]' : 'text-[#857065]'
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
          className={`fixed right-4 top-16 z-50 flex max-w-sm items-start gap-2.5 rounded-xl border px-4 py-3 text-sm font-medium shadow-lg ${
            toast.tone === 'ok'
              ? 'border-[#BCE2C8] bg-[#EDF7F0] text-[#1F5A37]'
              : toast.tone === 'err'
                ? 'border-[#F5C2C2] bg-[#FDF2F2] text-[#991B1B]'
                : 'border-[#F6DBA2] bg-[#FEF6E6] text-[#8A500B]'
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
    </div>
  );
}
