import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  LayoutDashboard,
  FolderOpen,
  Layers,
  Cloud,
  CheckCircle2,
  AlertCircle,
  Info,
  X,
  FileSearch,
  MapPin,
  Table2,
  ChevronDown,
  ArrowLeft,
  SlidersHorizontal,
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
import type { AuditStatus } from './lib/auditRules';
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
import { PainelFinanceiroView } from './components/PainelFinanceiroView';
import { AuditoriaCpfView } from './components/AuditoriaCpfView';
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

/** Abas secundárias recolhidas dentro do menu discreto "Modo Completo / Avançado". */
const ADVANCED_MENU_ITEMS: Array<{
  id: AppRoute;
  label: string;
  description: string;
  icon: React.FC<{ className?: string }>;
}> = [
  {
    id: 'biblioteca',
    label: 'Biblioteca & Uploads',
    description: 'Pastas, laudos e planilha Selos',
    icon: FolderOpen,
  },
  {
    id: 'poligonais',
    label: 'Poligonais & Equipe',
    description: 'Cadastro e deduplicação automática',
    icon: MapPin,
  },
  {
    id: 'quantitativos',
    label: 'Quantitativos & WC',
    description: '8 serviços, WC literal e fios',
    icon: Layers,
  },
  {
    id: 'relatorios',
    label: 'Relatórios Comparativos',
    description: 'Quadros consolidados e impressão',
    icon: Table2,
  },
  {
    id: 'auditoria',
    label: 'Auditoria Detalhada CPF',
    description: 'Conferência legada (tolerância R$ 0,00)',
    icon: FileSearch,
  },
  {
    id: 'sync',
    label: 'Nuvem / Config',
    description: 'Firebase Firestore e backup local',
    icon: Cloud,
  },
];

const ROUTE_TITLES: Record<AppRoute, string> = {
  dashboard: 'Visão Executiva',
  cruzamento: 'Visão Executiva',
  biblioteca: 'Biblioteca & Uploads',
  auditoria: 'Auditoria Detalhada CPF',
  quantitativos: 'Quantitativos & WC',
  poligonais: 'Poligonais & Equipe',
  relatorios: 'Relatórios Comparativos',
  sync: 'Nuvem / Config',
};

interface ToastState {
  msg: string;
  tone: 'ok' | 'err' | 'info';
}

export default function App() {
  const [auditoriaStatusFilter, setAuditoriaStatusFilter] = useState<AuditStatus | 'TODOS'>('TODOS');
  const [db, setDb] = useState<AppDatabase>(() => createEmptyDatabase());
  const [dbReady, setDbReady] = useState(false);

  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [needsAuth, setNeedsAuth] = useState(true);
  const [offlineModeAccepted, setOfflineModeAccepted] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  const [route, setRoute] = useState<AppRoute>('dashboard');
  const [advancedMenuOpen, setAdvancedMenuOpen] = useState(false);
  const [bibliotecaTab, setBibliotecaTab] = useState<BibliotecaTab>('uploads');
  const [quantTab, setQuantTab] = useState<QuantitativosTab>('resumo8');
  const [activeWireUnitId, setActiveWireUnitId] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);
  const advancedMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!advancedMenuOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (
        advancedMenuRef.current &&
        !advancedMenuRef.current.contains(e.target as Node)
      ) {
        setAdvancedMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAdvancedMenuOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [advancedMenuOpen]);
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
  const skipNextSaveRef = useRef(false);
  const skipNextCloudSyncRef = useRef(false);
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
      .then((loaded) => {
        skipNextSaveRef.current = true;
        setDb(loaded);
      })
      .finally(() => setDbReady(true));
  }, []);

  // Persist local database changes automatically (debounced + idle to avoid UI stalls)
  useEffect(() => {
    if (!dbReady) return;
    if (skipNextSaveRef.current) {
      skipNextSaveRef.current = false;
      return;
    }
    let idleId: number | null = null;
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => {
      const win = window as Window & {
        requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
        cancelIdleCallback?: (id: number) => void;
      };
      if (typeof win.requestIdleCallback === 'function') {
        idleId = win.requestIdleCallback(
          () => {
            saveDatabase(dbRef.current).catch(() => undefined);
          },
          { timeout: 2000 }
        );
      } else {
        saveDatabase(dbRef.current).catch(() => undefined);
      }
    }, 2500);
    return () => {
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
      const win = window as Window & {
        cancelIdleCallback?: (id: number) => void;
      };
      if (idleId !== null && typeof win.cancelIdleCallback === 'function') {
        win.cancelIdleCallback(idleId);
      }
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
    if (detected.length === 0) return;
    setDb((prev) => {
      const { next, changed } = mesclarPoligonaisAutomaticamente(
        prev.poligonais,
        detected
      );
      return changed ? { ...prev, poligonais: next } : prev;
    });
  }, [dbReady, db.selosRecords, db.morarBemUnits]);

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
          // Nunca dispara gravação em massa automática ao abrir o app (evita travamento da aba).
          // Selo sem zeros e Titular limpo já são exibidos imediatamente e salvos no próximo envio incremental.
          skipNextCloudSyncRef.current = true;
          setDb(res.db);
          setCloudSync({
            status: 'ok',
            message: res.needsCloudNormalization
              ? 'Dados carregados e normalizados na tela (Selo/Titular). Clique em "Enviar p/ Firestore" em Nuvem quando quiser gravar na nuvem.'
              : 'Dados sincronizados com o Firebase Firestore.',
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
    if (skipNextCloudSyncRef.current) {
      skipNextCloudSyncRef.current = false;
      return;
    }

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
        mergeLocalUnsynced: false,
        onProgress: (msg) =>
          setCloudSync((prev) => ({ ...prev, status: 'loading', message: msg })),
      });
      manifestRef.current = res.manifest;
      if (res.hasRemoteData) {
        skipNextCloudSyncRef.current = true;
        setDb(res.db);
        const msg = res.needsCloudNormalization
          ? 'Dados baixados e exibidos com Selo/Titular normalizados.'
          : 'Dados baixados do Firebase Firestore com sucesso.';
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

  const isExecutiveView = route === 'dashboard' || route === 'cruzamento';

  return (
    <div className="min-h-screen bg-[#FCF9F4] text-[#231611]">
      {/* Barra superior limpa: 3 zonas (Marca · Modo Completo/Avançado · Nuvem) */}
      <header className="no-print sticky top-0 z-30 border-b border-[#E8DFD3] bg-[#FFFDF9]">
        <div className="mx-auto flex h-14 max-w-[1380px] items-center justify-between gap-4 px-4 sm:h-16 sm:px-6">
          {/* Zona 1: Marca em 1 linha */}
          <button
            type="button"
            onClick={() => {
              setRoute('dashboard');
              setAdvancedMenuOpen(false);
            }}
            className="flex items-center gap-2.5 text-left whitespace-nowrap shrink-0"
          >
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#D94826] font-display text-xs font-extrabold text-white">
              OS
            </span>
            <span className="font-display text-[15px] font-extrabold tracking-tight text-[#2D1B14]">
              Análise Serviços OS
            </span>
          </button>

          {/* Zona 2: Menu discreto Modo Completo / Avançado */}
          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <div ref={advancedMenuRef} className="relative">
              <button
                type="button"
                aria-expanded={advancedMenuOpen}
                aria-haspopup="menu"
                onClick={() => setAdvancedMenuOpen((v) => !v)}
                className={`inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  !isExecutiveView || advancedMenuOpen
                    ? 'border-[#2D1B14] bg-[#2D1B14] text-white'
                    : 'border-[#D8CBB9] bg-white text-[#5E4B42] hover:bg-[#F5ECE2] hover:text-[#2D1B14]'
                }`}
              >
                <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" />
                <span className="hidden sm:inline">Modo Completo / Avançado</span>
                <span className="sm:hidden">Avançado</span>
                <ChevronDown
                  className={`h-3.5 w-3.5 shrink-0 transition-transform duration-150 ${
                    advancedMenuOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {advancedMenuOpen && (
                <div
                  role="menu"
                  className="absolute right-0 mt-2 w-72 overflow-hidden rounded-xl border border-[#E8DFD3] bg-white shadow-xl"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setRoute('dashboard');
                      setAdvancedMenuOpen(false);
                    }}
                    className={`flex w-full items-center gap-3 border-b border-[#EFE7DC] px-4 py-2.5 text-left transition-colors ${
                      isExecutiveView ? 'bg-[#FDF0EC] text-[#9C2F16]' : 'hover:bg-[#FCF9F4] text-[#2D1B14]'
                    }`}
                  >
                    <LayoutDashboard className="h-4 w-4 shrink-0" />
                    <div className="min-w-0">
                      <p className="text-xs font-bold">Visão Executiva</p>
                      <p className="text-[11px] text-[#7D6859]">Semáforo de Estouro (tela principal)</p>
                    </div>
                  </button>

                  <div className="py-1">
                    {ADVANCED_MENU_ITEMS.map((item) => {
                      const active = route === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setRoute(item.id);
                            setAdvancedMenuOpen(false);
                          }}
                          className={`flex w-full items-center gap-3 px-4 py-2 text-left transition-colors ${
                            active
                              ? 'bg-[#F5ECE2] text-[#2D1B14]'
                              : 'text-[#5E4B42] hover:bg-[#FCF9F4] hover:text-[#2D1B14]'
                          }`}
                        >
                          <item.icon className="h-4 w-4 shrink-0 text-[#8E7667]" />
                          <div className="min-w-0">
                            <p className="text-xs font-semibold">{item.label}</p>
                            <p className="truncate text-[11px] text-[#857065]">{item.description}</p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            <PWAInstallButton compact hideLabelOnXs />

            {/* Zona 3: Ação primária de nuvem */}
            <button
              type="button"
              onClick={() => {
                setRoute('sync');
                setAdvancedMenuOpen(false);
              }}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#D8CBB9] bg-white px-3 text-xs font-semibold text-[#2D1B14] transition-colors hover:bg-[#F5ECE2] whitespace-nowrap shrink-0"
            >
              <Cloud className="h-3.5 w-3.5 text-[#2B7A4B]" />
              <span className="hidden md:inline">
                {user ? 'Firestore ativo' : 'Conectar Nuvem'}
              </span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto w-full max-w-[1380px] px-4 py-5 pb-12 sm:px-6 lg:py-6">
        {!isExecutiveView && (
          <div className="no-print mb-4 flex items-center justify-between gap-3 border-b border-[#E8DFD3] pb-3">
            <button
              type="button"
              onClick={() => setRoute('dashboard')}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#D94826] hover:underline whitespace-nowrap"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Voltar para Visão Executiva (Semáforo)</span>
            </button>
            <span className="text-xs font-medium text-[#7D6859] whitespace-nowrap">
              Modo Avançado · {ROUTE_TITLES[route]}
            </span>
          </div>
        )}

        {isExecutiveView && (
          <PainelFinanceiroView
            db={db}
            onUpdateTeto={(tetoPrograma) => updateDb({ tetoPrograma })}
            onBatchImport={({ morarBemUnits, sinapiBanco, sinapiPorSelo }) => {
              setDb((prev) => ({
                ...prev,
                morarBemUnits:
                  morarBemUnits.length > 0
                    ? mesclarUnidadesMorarBem(prev.morarBemUnits, morarBemUnits)
                    : prev.morarBemUnits,
                sinapiBanco,
                sinapiPorSelo,
                lastModified: new Date().toISOString(),
              }));
            }}
            onUpdateUnitValorPago={(unitId, valorPago) => {
              setDb((prev) => ({
                ...prev,
                morarBemUnits: prev.morarBemUnits.map((u) =>
                  u.id === unitId
                    ? { ...u, valorPago, updatedAt: new Date().toISOString() }
                    : u
                ),
                lastModified: new Date().toISOString(),
              }));
            }}
            onToast={showToast}
          />
        )}
        {route === 'auditoria' && (
          <AuditoriaCpfView
            db={db}
            initialStatus={auditoriaStatusFilter}
            onChange={setDb}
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
            onGoToAudit={() => {
              setAuditoriaStatusFilter('TODOS');
              setRoute('dashboard');
            }}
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
