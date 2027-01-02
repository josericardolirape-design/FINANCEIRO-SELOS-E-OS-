import React, { useMemo, useRef, useState } from 'react';
import {
  Cloud,
  CloudUpload,
  CloudDownload,
  Trash2,
  Download,
  Upload,
  HardDrive,
  LogOut,
  Smartphone,
  Code2,
  Copy,
  Check,
  ChevronDown,
  ChevronUp,
  Database,
  CheckCircle2,
  AlertCircle,
  Loader2,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import type { AppDatabase } from '../types';
import {
  clearDatabase,
  exportDatabaseJson,
  parseDatabaseJsonFile,
} from '../lib/db';
import {
  FIREBASE_PROJECT_ID,
  FIRESTORE_DATABASE_ID,
} from '../lib/firebase';
import { getFirestoreSyncSummary } from '../lib/firestoreSync';
import { ConfirmModal } from './ConfirmModal';
import { PWAInstallButton } from './PWAInstallButton';
import {
  baixarScriptPython,
  gerarScriptPythonIntegrado,
} from '../lib/pythonExport';
import {
  downloadSupabaseAuditoriaSql,
  getSupabaseAuditoriaSql,
} from '../lib/supabaseSchema';

interface CloudSyncState {
  status: 'idle' | 'loading' | 'saving' | 'ok' | 'error';
  message: string;
  lastSyncAt: string | null;
}

interface SyncViewProps {
  db: AppDatabase;
  user: User | null;
  cloudSync: CloudSyncState;
  onSignIn: () => void;
  onSignOut: () => void;
  onPushFirestore: (includeSelos: boolean) => Promise<void>;
  onPullFirestore: (includeSelos: boolean) => Promise<void>;
  onReplaceDb: (next: AppDatabase) => void;
  onToast: (msg: string, tone?: 'ok' | 'err' | 'info') => void;
}

export const SyncView: React.FC<SyncViewProps> = ({
  db,
  user,
  cloudSync,
  onSignIn,
  onSignOut,
  onPushFirestore,
  onPullFirestore,
  onReplaceDb,
  onToast,
}) => {
  const jsonInputRef = useRef<HTMLInputElement>(null);
  const [includeSelos, setIncludeSelos] = useState(
    () => db.selosRecords.length <= 5000
  );
  const [busy, setBusy] = useState(false);
  const [showPythonCode, setShowPythonCode] = useState(true);
  const [copiedPython, setCopiedPython] = useState(false);
  const [showSupabaseSql, setShowSupabaseSql] = useState(false);
  const [copiedSql, setCopiedSql] = useState(false);
  const [confirmAction, setConfirmAction] = useState<
    | { type: 'push' }
    | { type: 'pull' }
    | { type: 'clear_local' }
    | null
  >(null);

  const summary = useMemo(() => getFirestoreSyncSummary(db), [db]);
  const pythonScript = useMemo(() => gerarScriptPythonIntegrado(db), [db]);
  const supabaseSql = useMemo(() => getSupabaseAuditoriaSql(), []);

  const freeTierMb = 1024;
  const usagePct = Math.min(100, (summary.estimatedMb / freeTierMb) * 100);

  const handleCopySql = async () => {
    try {
      await navigator.clipboard.writeText(supabaseSql);
      setCopiedSql(true);
      onToast('Script SQL (Supabase) copiado para a área de transferência.', 'ok');
      setTimeout(() => setCopiedSql(false), 2000);
    } catch {
      onToast('Não foi possível copiar automaticamente. Use o botão Baixar .sql.', 'err');
    }
  };

  const handleCopyPython = async () => {
    try {
      await navigator.clipboard.writeText(pythonScript);
      setCopiedPython(true);
      onToast('Código Python copiado para a área de transferência.', 'ok');
      setTimeout(() => setCopiedPython(false), 2000);
    } catch {
      onToast(
        'Não foi possível copiar automaticamente. Use o botão Baixar .py.',
        'err'
      );
    }
  };

  const handleConfirm = async () => {
    if (!confirmAction) return;
    setBusy(true);
    try {
      if (confirmAction.type === 'push') {
        await onPushFirestore(includeSelos);
      } else if (confirmAction.type === 'pull') {
        await onPullFirestore(includeSelos);
      } else if (confirmAction.type === 'clear_local') {
        const empty = await clearDatabase();
        onReplaceDb(empty);
        onToast('Banco local limpo com sucesso.', 'info');
      }
    } finally {
      setBusy(false);
      setConfirmAction(null);
    }
  };

  const handleImportJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const parsed = await parseDatabaseJsonFile(file);
      onReplaceDb(parsed);
      onToast('Backup JSON importado para o banco offline do navegador.', 'ok');
    } catch {
      onToast('Arquivo JSON inválido.', 'err');
    } finally {
      e.target.value = '';
    }
  };

  const isWorking =
    busy || cloudSync.status === 'loading' || cloudSync.status === 'saving';

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs font-medium text-[#857065]">
          Firebase Firestore (sem Google Drive) · Cache Offline · Backup JSON
        </p>
        <h1 className="mt-1 text-2xl font-bold tracking-tight text-[#2D1B14]">
          Banco Offline & Firestore
        </h1>
      </div>

      {/* Firebase Firestore Card */}
      <section className="rounded-xl border border-[#E8DFD3] bg-white p-6 space-y-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#FDF0EC] text-[#D94826]">
              <Cloud className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-[#231611]">
                Firebase Firestore (Nuvem)
              </h2>
              <p className="mt-0.5 text-xs text-[#5E4B42]">
                {user
                  ? `Conectado como ${user.email || user.displayName} · Sincronização incremental por documento (sem usar Google Drive).`
                  : 'Não conectado nesta sessão — seus dados continuam salvos localmente no navegador.'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {user ? (
              <>
                <button
                  type="button"
                  disabled={isWorking}
                  onClick={() => setConfirmAction({ type: 'push' })}
                  className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-[#2D1B14] px-4 py-2 text-sm font-semibold text-white hover:bg-[#3F261C] disabled:opacity-60 whitespace-nowrap"
                >
                  {isWorking && cloudSync.status === 'saving' ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <CloudUpload className="h-4 w-4" />
                  )}
                  <span>Enviar p/ Firestore</span>
                </button>
                <button
                  type="button"
                  disabled={isWorking}
                  onClick={() => setConfirmAction({ type: 'pull' })}
                  className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-[#D8CBB9] bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-[#FCF9F4] disabled:opacity-60 whitespace-nowrap"
                >
                  {isWorking && cloudSync.status === 'loading' ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <CloudDownload className="h-4 w-4" />
                  )}
                  <span>Baixar do Firestore</span>
                </button>
                <button
                  type="button"
                  onClick={onSignOut}
                  className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-[#D8CBB9] bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-[#FCF9F4] whitespace-nowrap"
                >
                  <LogOut className="h-4 w-4" />
                  <span>Sair</span>
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={onSignIn}
                className="gsi-material-button"
              >
                <span className="gsi-material-button-contents">
                  Sign in with Google
                </span>
              </button>
            )}
          </div>
        </div>

        {/* Status Banner */}
        {user && (
          <div
            className={`flex flex-wrap items-center justify-between gap-3 rounded-lg border px-4 py-3 text-xs ${
              cloudSync.status === 'error'
                ? 'border-red-200 bg-red-50 text-red-900'
                : cloudSync.status === 'ok'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                  : 'border-[#E8DFD3] bg-[#FCF9F4] text-slate-700'
            }`}
          >
            <div className="flex items-center gap-2">
              {cloudSync.status === 'error' ? (
                <AlertCircle className="h-4 w-4 shrink-0" />
              ) : cloudSync.status === 'ok' ? (
                <CheckCircle2 className="h-4 w-4 shrink-0" />
              ) : isWorking ? (
                <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
              ) : (
                <Database className="h-4 w-4 shrink-0 text-[#D94826]" />
              )}
              <span>
                {cloudSync.message ||
                  'Alterações em UHs/laudos, WC e fios são enviadas automaticamente de forma incremental.'}
              </span>
            </div>
            {cloudSync.lastSyncAt && (
              <span className="font-mono text-[11px] opacity-80">
                Última sinc.:{' '}
                {new Date(cloudSync.lastSyncAt).toLocaleString('pt-BR')}
              </span>
            )}
          </div>
        )}

        {/* Storage Sizing & Quota Breakdown */}
        <div className="border-t border-[#E8DFD3] pt-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-[#231611]">
                Uso estimado no plano gratuito (1 GB)
              </h3>
              <p className="text-xs text-[#857065]">
                Projeto: <span className="font-mono">{FIREBASE_PROJECT_ID}</span> ·
                Banco: <span className="font-mono">{FIRESTORE_DATABASE_ID.slice(0, 28)}…</span>
              </p>
            </div>
            <div className="text-right">
              <p className="font-mono text-base font-bold tabular-nums text-[#2D1B14]">
                {summary.estimatedMb.toFixed(2)} MB{' '}
                <span className="text-xs font-normal text-[#857065]">
                  / 1.024 MB ({usagePct.toFixed(2)}%)
                </span>
              </p>
              <p className="text-[11px] text-[#857065]">
                {summary.totalDocs} documento(s) estruturado(s)
              </p>
            </div>
          </div>

          <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#F5ECE2]">
            <div
              className={`h-full rounded-full transition-all ${
                usagePct > 80 ? 'bg-amber-500' : 'bg-[#2D1B14]'
              }`}
              style={{ width: `${Math.max(usagePct, summary.estimatedMb > 0 ? 1 : 0)}%` }}
            />
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-3 lg:grid-cols-6">
            <div className="rounded-lg border border-emerald-200 bg-[#F3FAF6] p-3">
              <p className="font-semibold text-[#1F5A37]">auditoria_os (CPF)</p>
              <p className="mt-1 font-mono text-lg font-bold tabular-nums text-[#1F5A37]">
                {summary.auditoriaOsCount}
              </p>
              <p className="text-[11px] text-[#3C7453]">
                upsert leve · {summary.auditoriaOsMb.toFixed(3)} MB
              </p>
            </div>
            <div className="rounded-lg border border-slate-100 bg-[#FCF9F4] p-3">
              <p className="text-[#857065]">UHs / Laudos PDF</p>
              <p className="mt-1 font-mono text-lg font-bold tabular-nums text-[#2D1B14]">
                {summary.morarBemCount}
              </p>
              <p className="text-[11px] text-[#857065]">
                chave CPF · {summary.morarBemMb.toFixed(2)} MB
              </p>
            </div>
            <div className="rounded-lg border border-slate-100 bg-[#FCF9F4] p-3">
              <p className="text-[#857065]">Pesquisas WC</p>
              <p className="mt-1 font-mono text-lg font-bold tabular-nums text-[#2D1B14]">
                {summary.wcSurveysCount}
              </p>
              <p className="text-[11px] text-[#857065]">1 doc/vistoria</p>
            </div>
            <div className="rounded-lg border border-slate-100 bg-[#FCF9F4] p-3">
              <p className="text-[#857065]">Medições Fios</p>
              <p className="mt-1 font-mono text-lg font-bold tabular-nums text-[#2D1B14]">
                {summary.wireMeasurementsCount}
              </p>
              <p className="text-[11px] text-[#857065]">1 doc/medição</p>
            </div>
            <div className="rounded-lg border border-slate-100 bg-[#FCF9F4] p-3">
              <p className="text-[#857065]">SINAPI (Selos)</p>
              <p className="mt-1 font-mono text-lg font-bold tabular-nums text-[#2D1B14]">
                {summary.sinapiSelosCount}
              </p>
              <p className="text-[11px] text-[#857065]">
                +{summary.sinapiBancoBatchesCount} lote(s) global
              </p>
            </div>
            <div className="rounded-lg border border-slate-100 bg-[#FCF9F4] p-3">
              <p className="text-[#857065]">Valores Selos</p>
              <p className="mt-1 font-mono text-lg font-bold tabular-nums text-[#2D1B14]">
                {summary.selosRecordsCount}
              </p>
              <p className="text-[11px] text-[#857065]">
                {summary.selosBatchesCount} lote(s) · {summary.selosMb.toFixed(2)} MB
              </p>
            </div>
          </div>

          <label className="flex items-start gap-2.5 rounded-lg border border-[#E8DFD3] bg-[#FCF9F4] px-3.5 py-2.5 text-xs text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={includeSelos}
              onChange={(e) => setIncludeSelos(e.target.checked)}
              className="mt-0.5 rounded border-[#D8CBB9] text-[#D94826] focus:ring-[#D94826]"
            />
            <span>
              Incluir lotes de <strong>Valores Selos</strong> ({summary.selosRecordsCount}{' '}
              linhas / {summary.selosBatchesCount} lotes / ~{summary.selosMb.toFixed(2)} MB)
              ao enviar ou baixar manualmente.{' '}
              {summary.selosRecordsCount > 5000 && (
                <span className="text-amber-800 font-medium">
                  Recomendado enviar Selos manualmente para poupar a cota diária gratuita de escrita.
                </span>
              )}
            </span>
          </label>

          <p className="text-[11px] leading-relaxed text-[#857065]">
            <strong>Armazenamento Híbrido:</strong> nenhum PDF ou Excel bruto é enviado para a nuvem
            (eles permanecem no seu HD externo). O Firebase Firestore grava apenas os dados estruturados
            extraídos usando o <strong>CPF</strong> como chave única (<span className="font-mono">upsert</span> em{' '}
            <span className="font-mono">auditoria_os</span> e <span className="font-mono">morarBemUnits</span>),
            evitando duplicação ao reprocessar lotes. O IndexedDB local funciona como cache rápido e os
            dados da nuvem são carregados automaticamente ao abrir em qualquer computador.
          </p>
        </div>
      </section>

      {/* Schema SQL pronto para Supabase (opcional) */}
      <section className="rounded-xl border border-[#E8DFD3] bg-white p-6 space-y-4">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#EDF7F0] text-[#1F5A37]">
              <Database className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-[#231611]">
                Schema SQL — Tabela <span className="font-mono text-sm">auditoria_os</span> (Supabase)
              </h2>
              <p className="mt-0.5 text-xs text-[#5E4B42]">
                A nuvem ativa deste app já é o <strong>Firebase Firestore</strong>. Se desejar espelhar ou migrar para Supabase/PostgreSQL, use este script SQL pronto com chave única <span className="font-mono">(user_id, cpf)</span> e RLS.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleCopySql}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-[#D8CBB9] bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-[#FCF9F4] whitespace-nowrap"
            >
              {copiedSql ? (
                <Check className="h-4 w-4 text-emerald-700" />
              ) : (
                <Copy className="h-4 w-4" />
              )}
              <span>{copiedSql ? 'Copiado!' : 'Copiar SQL'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                downloadSupabaseAuditoriaSql();
                onToast('Arquivo auditoria_os_supabase.sql baixado.', 'ok');
              }}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-[#2B7A4B] bg-[#EDF7F0] px-4 py-2 text-xs font-semibold text-[#1F5A37] hover:bg-[#DDF0E3] whitespace-nowrap"
            >
              <Download className="h-4 w-4" />
              <span>Baixar .sql</span>
            </button>
            <button
              type="button"
              onClick={() => setShowSupabaseSql((v) => !v)}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#D8CBB9] bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-[#FCF9F4] whitespace-nowrap"
            >
              {showSupabaseSql ? (
                <ChevronUp className="h-4 w-4" />
              ) : (
                <ChevronDown className="h-4 w-4" />
              )}
              <span>{showSupabaseSql ? 'Ocultar' : 'Ver SQL'}</span>
            </button>
          </div>
        </div>

        {showSupabaseSql && (
          <div className="overflow-hidden rounded-lg border border-slate-800 bg-slate-950">
            <div className="flex items-center justify-between border-b border-slate-800 px-4 py-2 text-[11px] font-mono text-slate-300">
              <span>supabase/auditoria_os.sql</span>
              <span>PostgreSQL / Supabase (RLS + upsert por CPF)</span>
            </div>
            <pre className="max-h-[420px] overflow-auto p-4 text-[11.5px] leading-relaxed font-mono text-slate-100">
              <code>{supabaseSql}</code>
            </pre>
          </div>
        )}
      </section>

      {/* Banco Local Offline */}
      <section className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-[#E8DFD3] bg-white p-6 space-y-4">
          <div className="flex items-center gap-2.5">
            <HardDrive className="h-5 w-5 text-[#D94826]" />
            <h2 className="text-base font-semibold text-[#231611]">
              Backup Local Manual (JSON Offline)
            </h2>
          </div>
          <p className="text-xs leading-relaxed text-[#5E4B42]">
            Todos os dados continuam salvos localmente no navegador via IndexedDB e
            cache offline do Firestore. Exporte cópias JSON periodicamente como
            segurança extra.
          </p>

          <input
            ref={jsonInputRef}
            type="file"
            accept="application/json,.json"
            onChange={handleImportJson}
            className="hidden"
          />
          <div className="flex flex-wrap gap-2 pt-1">
            <button
              type="button"
              onClick={() => {
                exportDatabaseJson(db);
                onToast('Cópia de segurança JSON baixada.', 'ok');
              }}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-[#2D1B14] px-4 py-2 text-xs font-semibold text-white hover:bg-[#3F261C]"
            >
              <Download className="h-4 w-4" />
              <span>Exportar Backup JSON</span>
            </button>
            <button
              type="button"
              onClick={() => jsonInputRef.current?.click()}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-[#D8CBB9] bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-[#FCF9F4]"
            >
              <Upload className="h-4 w-4" />
              <span>Importar JSON</span>
            </button>
            <button
              type="button"
              onClick={() => setConfirmAction({ type: 'clear_local' })}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-xs font-semibold text-red-800 hover:bg-red-100"
            >
              <Trash2 className="h-4 w-4" />
              <span>Limpar Dados Locais</span>
            </button>
          </div>
        </div>

        <div className="rounded-xl border border-[#E8DFD3] bg-white p-6 space-y-4">
          <div className="flex items-center gap-2.5">
            <Smartphone className="h-5 w-5 text-[#D94826]" />
            <h2 className="text-base font-semibold text-[#231611]">
              Celular Offline, Git & Vercel
            </h2>
          </div>
          <p className="text-sm leading-relaxed text-[#5E4B42]">
            Este projeto já inclui manifesto PWA, ícones Android/iOS, service
            worker offline e arquivo <span className="font-mono text-xs">vercel.json</span>{' '}
            para uso no PC e no celular.
          </p>
          <ol className="list-decimal space-y-1.5 pl-5 text-xs leading-relaxed text-[#5E4B42]">
            <li>
              Instale o aplicativo na tela inicial do celular para abrir mesmo sem
              internet em campo.
            </li>
            <li>
              Entre com a mesma conta Google no PC e no celular para acessar os
              mesmos laudos e pesquisas no Firebase Firestore.
            </li>
            <li>
              O cache local permite consultar e editar offline; ao voltar a conexão,
              use &ldquo;Enviar p/ Firestore&rdquo; para garantir o envio.
            </li>
          </ol>
          <div className="pt-1">
            <PWAInstallButton />
          </div>
        </div>
      </section>

      {/* Código Python (VS Code) */}
      <section className="rounded-xl border border-[#E8DFD3] bg-white p-6 space-y-4">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#F5ECE2] text-[#231611]">
              <Code2 className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-[#231611]">
                Código Python para VS Code
              </h2>
              <p className="mt-0.5 text-xs text-[#5E4B42]">
                Script pronto (<span className="font-mono">selos_integrado_cli.py</span>)
                com suas fórmulas e calibrações atuais, compatível com o backup JSON do
                sistema.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleCopyPython}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-[#D8CBB9] bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-[#FCF9F4] whitespace-nowrap"
            >
              {copiedPython ? (
                <Check className="h-4 w-4 text-emerald-700" />
              ) : (
                <Copy className="h-4 w-4" />
              )}
              <span>{copiedPython ? 'Copiado!' : 'Copiar Código'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                baixarScriptPython(db);
                onToast('Arquivo selos_integrado_cli.py baixado.', 'ok');
              }}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-[#2D1B14] px-4 py-2 text-xs font-semibold text-white hover:bg-[#3F261C] whitespace-nowrap"
            >
              <Download className="h-4 w-4" />
              <span>Baixar .py</span>
            </button>
            <button
              type="button"
              onClick={() => setShowPythonCode((v) => !v)}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#D8CBB9] bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-[#FCF9F4] whitespace-nowrap"
            >
              {showPythonCode ? (
                <ChevronUp className="h-4 w-4" />
              ) : (
                <ChevronDown className="h-4 w-4" />
              )}
              <span>{showPythonCode ? 'Ocultar' : 'Ver código'}</span>
            </button>
          </div>
        </div>

        {showPythonCode && (
          <div className="overflow-hidden rounded-lg border border-slate-800 bg-slate-950">
            <div className="flex items-center justify-between border-b border-slate-800 px-4 py-2 text-[11px] font-mono text-slate-300">
              <span>selos_integrado_cli.py</span>
              <span>Python 3.10+ (sem bibliotecas externas)</span>
            </div>
            <pre className="max-h-[420px] overflow-auto p-4 text-[11.5px] leading-relaxed font-mono text-slate-100">
              <code>{pythonScript}</code>
            </pre>
          </div>
        )}
      </section>

      <ConfirmModal
        open={Boolean(confirmAction)}
        title={
          confirmAction?.type === 'push'
            ? 'Enviar alterações para o Firestore?'
            : confirmAction?.type === 'pull'
              ? 'Baixar dados do Firestore?'
              : 'Limpar todos os dados locais?'
        }
        description={
          confirmAction?.type === 'push'
            ? `Apenas os documentos novos ou modificados serão gravados (${summary.morarBemCount} UHs, ${summary.wcSurveysCount} WC, ${summary.wireMeasurementsCount} fios${includeSelos ? `, mais lotes de Valores Selos` : ''}). Nenhum PDF bruto será enviado.`
            : confirmAction?.type === 'pull'
              ? `Substituir os dados atuais deste dispositivo pelos registros salvos na sua conta do Firebase Firestore${includeSelos ? ' (incluindo Valores Selos)' : ' (sem alterar Valores Selos locais)'}?`
              : 'Apagar todos os registros Selos, UHs Morar Bem, medições de fios e pesquisas WC armazenados neste navegador? Os dados já enviados ao Firestore não serão apagados.'
        }
        confirmLabel={
          confirmAction?.type === 'clear_local'
            ? 'Confirmar exclusão'
            : 'Confirmar'
        }
        variant={confirmAction?.type === 'clear_local' ? 'danger' : 'primary'}
        busy={isWorking}
        onConfirm={handleConfirm}
        onCancel={() => setConfirmAction(null)}
      />
    </div>
  );
};
