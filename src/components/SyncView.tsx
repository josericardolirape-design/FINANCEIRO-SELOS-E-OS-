import React, { useEffect, useRef, useState } from 'react';
import {
  Cloud,
  CloudUpload,
  CloudDownload,
  RefreshCw,
  Trash2,
  Download,
  Upload,
  HardDrive,
  ExternalLink,
  LogOut,
  Smartphone,
  Code2,
  Copy,
  Check,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import type { AppDatabase } from '../types';
import {
  clearDatabase,
  exportDatabaseJson,
  parseDatabaseJsonFile,
} from '../lib/db';
import {
  APP_FOLDER_NAME,
  DB_FILE_NAME,
  deleteDriveFile,
  downloadDatabaseFromDrive,
  listAppDriveFiles,
  syncDatabaseToDrive,
  type DriveFileSummary,
} from '../lib/googleDrive';
import { ConfirmModal } from './ConfirmModal';
import { PWAInstallButton } from './PWAInstallButton';
import {
  baixarScriptPython,
  gerarScriptPythonIntegrado,
} from '../lib/pythonExport';

interface SyncViewProps {
  db: AppDatabase;
  user: User | null;
  accessToken: string | null;
  onSignIn: () => void;
  onSignOut: () => void;
  onReplaceDb: (next: AppDatabase) => void;
  onAuthExpired: () => void;
  onToast: (msg: string, tone?: 'ok' | 'err' | 'info') => void;
}

export const SyncView: React.FC<SyncViewProps> = ({
  db,
  user,
  accessToken,
  onSignIn,
  onSignOut,
  onReplaceDb,
  onAuthExpired,
  onToast,
}) => {
  const jsonInputRef = useRef<HTMLInputElement>(null);
  const [driveFiles, setDriveFiles] = useState<DriveFileSummary[]>([]);
  const [loadingFiles, setLoadingFiles] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [showPythonCode, setShowPythonCode] = useState(true);
  const [copiedPython, setCopiedPython] = useState(false);
  const [confirmAction, setConfirmAction] = useState<
    | { type: 'upload_db' }
    | { type: 'restore_db'; file: DriveFileSummary }
    | { type: 'delete_drive'; file: DriveFileSummary }
    | { type: 'clear_local' }
    | null
  >(null);

  const pythonScript = React.useMemo(() => gerarScriptPythonIntegrado(db), [db]);

  const handleCopyPython = async () => {
    try {
      await navigator.clipboard.writeText(pythonScript);
      setCopiedPython(true);
      onToast('Código Python copiado para a área de transferência.', 'ok');
      setTimeout(() => setCopiedPython(false), 2000);
    } catch {
      onToast('Não foi possível copiar automaticamente. Use o botão Baixar .py.', 'err');
    }
  };

  const loadFiles = async () => {
    if (!accessToken) return;
    setLoadingFiles(true);
    try {
      const res = await listAppDriveFiles(accessToken);
      setDriveFiles(res.files);
    } catch (err) {
      if ((err as Error & { status?: number }).status === 401) {
        onAuthExpired();
      }
      onToast(
        err instanceof Error ? err.message : 'Erro ao listar arquivos no Drive.',
        'err'
      );
    } finally {
      setLoadingFiles(false);
    }
  };

  useEffect(() => {
    if (accessToken) {
      loadFiles();
    } else {
      setDriveFiles([]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accessToken]);

  const handleConfirm = async () => {
    if (!confirmAction) return;
    setSyncing(true);
    try {
      if (confirmAction.type === 'upload_db' && accessToken) {
        const res = await syncDatabaseToDrive(accessToken, db);
        onToast(`Backup sincronizado no Google Drive (${res.name}).`, 'ok');
        await loadFiles();
      } else if (confirmAction.type === 'restore_db' && accessToken) {
        const downloaded = await downloadDatabaseFromDrive(
          accessToken,
          confirmAction.file.id
        );
        onReplaceDb(downloaded);
        onToast('Banco offline restaurado a partir do Google Drive.', 'ok');
      } else if (confirmAction.type === 'delete_drive' && accessToken) {
        await deleteDriveFile(accessToken, confirmAction.file.id);
        setDriveFiles((prev) =>
          prev.filter((f) => f.id !== confirmAction.file.id)
        );
        onToast('Arquivo removido do Google Drive.', 'info');
      } else if (confirmAction.type === 'clear_local') {
        const empty = await clearDatabase();
        onReplaceDb(empty);
        onToast('Banco local limpo com sucesso.', 'info');
      }
    } catch (err) {
      if ((err as Error & { status?: number }).status === 401) {
        onAuthExpired();
      }
      onToast(err instanceof Error ? err.message : 'Operação falhou.', 'err');
    } finally {
      setSyncing(false);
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

  const backupFileInDrive = driveFiles.find((f) => f.name === DB_FILE_NAME);

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs font-medium text-slate-500">
          IndexedDB local offline · Google Drive da equipe · PWA + Git + Vercel
        </p>
        <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-950">
          Banco Offline & Sincronização
        </h1>
      </div>

      {/* Google Drive Card */}
      <section className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-blue-900">
              <Cloud className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Google Drive ({APP_FOLDER_NAME})
              </h2>
              <p className="mt-0.5 text-xs text-slate-600">
                {user && accessToken
                  ? `Conectado como ${user.email || user.displayName}`
                  : 'Não conectado nesta sessão — seus dados continuam salvos localmente.'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {accessToken ? (
              <>
                <button
                  type="button"
                  onClick={() => setConfirmAction({ type: 'upload_db' })}
                  className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-blue-900 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 whitespace-nowrap"
                >
                  <CloudUpload className="h-4 w-4" />
                  <span>Sincronizar Banco</span>
                </button>
                <button
                  type="button"
                  onClick={loadFiles}
                  disabled={loadingFiles}
                  className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  <RefreshCw className={`h-4 w-4 ${loadingFiles ? 'animate-spin' : ''}`} />
                  <span>Atualizar</span>
                </button>
                <button
                  type="button"
                  onClick={onSignOut}
                  className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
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

        {accessToken && (
          <div className="mt-5 border-t border-slate-200 pt-4">
            {backupFileInDrive && (
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-900">
                <span>
                  Cópia mais recente encontrada:{' '}
                  <strong className="font-mono">{backupFileInDrive.name}</strong> (
                  {new Date(backupFileInDrive.modifiedTime).toLocaleString('pt-BR')})
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setConfirmAction({ type: 'restore_db', file: backupFileInDrive })
                  }
                  className="inline-flex items-center gap-1.5 font-semibold text-emerald-900 underline"
                >
                  <CloudDownload className="h-3.5 w-3.5" />
                  <span>Restaurar neste dispositivo</span>
                </button>
              </div>
            )}

            {loadingFiles ? (
              <p className="py-6 text-center text-sm text-slate-500">
                Carregando arquivos da pasta no Google Drive...
              </p>
            ) : driveFiles.length === 0 ? (
              <p className="py-6 text-center text-sm text-slate-500">
                Nenhum arquivo sincronizado ainda. Clique em &ldquo;Sincronizar
                Banco&rdquo; ou envie planilhas e PDFs pelas abas do sistema.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[600px] border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-left font-semibold text-slate-600">
                      <th className="py-2 pr-3">Arquivo</th>
                      <th className="py-2 px-3">Atualizado em</th>
                      <th className="py-2 pl-3 text-right">Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {driveFiles.map((f) => (
                      <tr key={f.id}>
                        <td className="py-2.5 pr-3 font-medium text-slate-900">
                          {f.name}
                        </td>
                        <td className="py-2.5 px-3 font-mono text-slate-500">
                          {new Date(f.modifiedTime).toLocaleString('pt-BR')}
                        </td>
                        <td className="py-2.5 pl-3 text-right">
                          <div className="inline-flex items-center gap-2">
                            {f.name === DB_FILE_NAME && (
                              <button
                                type="button"
                                onClick={() =>
                                  setConfirmAction({ type: 'restore_db', file: f })
                                }
                                className="rounded px-2 py-1 font-semibold text-blue-900 hover:bg-blue-50"
                              >
                                Restaurar
                              </button>
                            )}
                            {f.webViewLink && (
                              <a
                                href={f.webViewLink}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 rounded px-2 py-1 text-slate-600 hover:bg-slate-100"
                              >
                                <ExternalLink className="h-3.5 w-3.5" />
                                <span>Abrir</span>
                              </a>
                            )}
                            <button
                              type="button"
                              onClick={() =>
                                setConfirmAction({ type: 'delete_drive', file: f })
                              }
                              className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-700"
                              aria-label="Excluir do Drive"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Banco Local Offline */}
      <section className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
          <div className="flex items-center gap-2.5">
            <HardDrive className="h-5 w-5 text-blue-900" />
            <h2 className="text-base font-semibold text-slate-900">
              Banco Local no Navegador (Offline)
            </h2>
          </div>
          <div className="grid grid-cols-2 gap-3 text-xs">
            <div className="rounded-lg border border-slate-100 bg-slate-50 p-3">
              <p className="text-slate-500">Registros Selos</p>
              <p className="mt-1 font-mono text-lg font-bold tabular-nums">
                {db.selosRecords.length}
              </p>
            </div>
            <div className="rounded-lg border border-slate-100 bg-slate-50 p-3">
              <p className="text-slate-500">UHs Morar Bem</p>
              <p className="mt-1 font-mono text-lg font-bold tabular-nums">
                {db.morarBemUnits.length}
              </p>
            </div>
            <div className="rounded-lg border border-slate-100 bg-slate-50 p-3">
              <p className="text-slate-500">Medições de Fios</p>
              <p className="mt-1 font-mono text-lg font-bold tabular-nums">
                {db.wireMeasurements.length}
              </p>
            </div>
            <div className="rounded-lg border border-slate-100 bg-slate-50 p-3">
              <p className="text-slate-500">Vistorias WC</p>
              <p className="mt-1 font-mono text-lg font-bold tabular-nums">
                {db.wcSurveys.length}
              </p>
            </div>
          </div>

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
              className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
            >
              <Download className="h-4 w-4" />
              <span>Exportar Backup JSON</span>
            </button>
            <button
              type="button"
              onClick={() => jsonInputRef.current?.click()}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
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
              <span>Limpar Dados</span>
            </button>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
          <div className="flex items-center gap-2.5">
            <Smartphone className="h-5 w-5 text-blue-900" />
            <h2 className="text-base font-semibold text-slate-900">
              Celular Offline, Git & Vercel
            </h2>
          </div>
          <p className="text-sm leading-relaxed text-slate-600">
            Este projeto já inclui manifesto PWA, ícones Android/iOS, service
            worker offline e arquivo <span className="font-mono text-xs">vercel.json</span>{' '}
            para publicação contínua via Git + Vercel.
          </p>
          <ol className="list-decimal space-y-1.5 pl-5 text-xs leading-relaxed text-slate-600">
            <li>
              Instale o aplicativo na tela inicial do celular para abrir mesmo sem
              internet em campo.
            </li>
            <li>
              Ao publicar o repositório no GitHub e conectar na Vercel, cada
              atualização enviada ao Git atualiza automaticamente o link da equipe.
            </li>
            <li>
              Use a pasta do Google Drive acima para trocar backups e relatórios
              consolidados entre computadores e celulares.
            </li>
          </ol>
          <div className="pt-1">
            <PWAInstallButton />
          </div>
        </div>
      </section>

      {/* Código Python (VS Code) */}
      <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-900">
              <Code2 className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Código Python para VS Code
              </h2>
              <p className="mt-0.5 text-xs text-slate-600">
                Script pronto (<span className="font-mono">selos_integrado_cli.py</span>) com suas fórmulas e calibrações atuais, compatível com o backup JSON do sistema.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleCopyPython}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap"
            >
              {copiedPython ? <Check className="h-4 w-4 text-emerald-700" /> : <Copy className="h-4 w-4" />}
              <span>{copiedPython ? 'Copiado!' : 'Copiar Código'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                baixarScriptPython(db);
                onToast('Arquivo selos_integrado_cli.py baixado.', 'ok');
              }}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-blue-900 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800 whitespace-nowrap"
            >
              <Download className="h-4 w-4" />
              <span>Baixar .py</span>
            </button>
            <button
              type="button"
              onClick={() => setShowPythonCode((v) => !v)}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              {showPythonCode ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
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
          confirmAction?.type === 'upload_db'
            ? 'Sincronizar banco no Google Drive?'
            : confirmAction?.type === 'restore_db'
              ? 'Restaurar banco do Google Drive?'
              : confirmAction?.type === 'delete_drive'
                ? 'Excluir arquivo do Google Drive?'
                : 'Limpar todos os dados locais?'
        }
        description={
          confirmAction?.type === 'upload_db'
            ? `Isso criará ou atualizará o arquivo "${DB_FILE_NAME}" na pasta "${APP_FOLDER_NAME}" do seu Google Drive com todos os registros atuais.`
            : confirmAction?.type === 'restore_db'
              ? `Substituir os dados atuais deste dispositivo pelo arquivo "${confirmAction.file.name}"? Faça um backup antes se tiver alterações não salvas.`
              : confirmAction?.type === 'delete_drive'
                ? `Remover permanentemente "${confirmAction.file.name}" do seu Google Drive? Essa ação não pode ser desfeita.`
                : 'Apagar todos os registros Selos, UHs Morar Bem, medições de fios e pesquisas WC armazenados neste navegador?'
        }
        confirmLabel={
          confirmAction?.type === 'delete_drive' ||
          confirmAction?.type === 'clear_local'
            ? 'Confirmar exclusão'
            : 'Confirmar'
        }
        variant={
          confirmAction?.type === 'delete_drive' ||
          confirmAction?.type === 'clear_local'
            ? 'danger'
            : 'primary'
        }
        busy={syncing}
        onConfirm={handleConfirm}
        onCancel={() => setConfirmAction(null)}
      />
    </div>
  );
};
