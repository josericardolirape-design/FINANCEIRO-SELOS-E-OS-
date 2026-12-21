import type { AppDatabase } from '../types';

export interface DriveFileSummary {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime: string;
  size?: string;
  webViewLink?: string;
}

const DRIVE_API = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3';
const APP_FOLDER_NAME = 'Selos Integrado — Backup & Relatorios';
const DB_FILE_NAME = 'selos_integrado_db.json';

function authHeaders(token: string, extra?: Record<string, string>) {
  return {
    Authorization: `Bearer ${token}`,
    ...(extra || {}),
  };
}

async function handleResponse(res: Response) {
  if (res.status === 401) {
    const err = new Error('Sessão do Google Drive expirada. Conecte novamente.');
    (err as Error & { status?: number }).status = 401;
    throw err;
  }
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`Erro no Google Drive (${res.status}): ${text.slice(0, 180)}`);
  }
  return res;
}

export async function ensureAppFolder(token: string): Promise<string> {
  const q = encodeURIComponent(
    `name = '${APP_FOLDER_NAME}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`
  );
  const res = await handleResponse(
    await fetch(`${DRIVE_API}/files?q=${q}&fields=files(id,name)&pageSize=5`, {
      headers: authHeaders(token),
    })
  );
  const json = (await res.json()) as { files?: Array<{ id: string; name: string }> };
  if (json.files && json.files.length > 0) {
    return json.files[0].id;
  }

  const createRes = await handleResponse(
    await fetch(`${DRIVE_API}/files?fields=id,name`, {
      method: 'POST',
      headers: authHeaders(token, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        name: APP_FOLDER_NAME,
        mimeType: 'application/vnd.google-apps.folder',
      }),
    })
  );
  const created = (await createRes.json()) as { id: string };
  return created.id;
}

export async function listAppDriveFiles(token: string): Promise<{
  folderId: string;
  files: DriveFileSummary[];
}> {
  const folderId = await ensureAppFolder(token);
  const q = encodeURIComponent(`'${folderId}' in parents and trashed = false`);
  const res = await handleResponse(
    await fetch(
      `${DRIVE_API}/files?q=${q}&fields=files(id,name,mimeType,modifiedTime,size,webViewLink)&orderBy=modifiedTime desc&pageSize=50`,
      { headers: authHeaders(token) }
    )
  );
  const json = (await res.json()) as { files?: DriveFileSummary[] };
  return { folderId, files: json.files || [] };
}

export async function uploadOrUpdateFileInDrive(
  token: string,
  folderId: string,
  name: string,
  content: Blob | string,
  mimeType: string,
  existingFileId?: string
): Promise<DriveFileSummary> {
  const boundary = 'selos_integrado_boundary_' + Date.now();
  const metadata = existingFileId
    ? { name, mimeType }
    : { name, mimeType, parents: [folderId] };

  const blobContent =
    typeof content === 'string' ? new Blob([content], { type: mimeType }) : content;
  const contentBuffer = await blobContent.arrayBuffer();

  const part1 =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: ${mimeType}\r\n\r\n`;
  const part3 = `\r\n--${boundary}--`;

  const bodyBlob = new Blob([part1, contentBuffer, part3], {
    type: `multipart/related; boundary=${boundary}`,
  });

  const url = existingFileId
    ? `${DRIVE_UPLOAD_API}/files/${existingFileId}?uploadType=multipart&fields=id,name,mimeType,modifiedTime,size,webViewLink`
    : `${DRIVE_UPLOAD_API}/files?uploadType=multipart&fields=id,name,mimeType,modifiedTime,size,webViewLink`;

  const res = await handleResponse(
    await fetch(url, {
      method: existingFileId ? 'PATCH' : 'POST',
      headers: authHeaders(token, {
        'Content-Type': `multipart/related; boundary=${boundary}`,
      }),
      body: bodyBlob,
    })
  );
  return (await res.json()) as DriveFileSummary;
}

export async function syncDatabaseToDrive(
  token: string,
  db: AppDatabase
): Promise<DriveFileSummary> {
  const { folderId, files } = await listAppDriveFiles(token);
  const existing = files.find((f) => f.name === DB_FILE_NAME);
  return uploadOrUpdateFileInDrive(
    token,
    folderId,
    DB_FILE_NAME,
    JSON.stringify(db, null, 2),
    'application/json',
    existing?.id
  );
}

export async function downloadDatabaseFromDrive(
  token: string,
  fileId: string
): Promise<AppDatabase> {
  const res = await handleResponse(
    await fetch(`${DRIVE_API}/files/${fileId}?alt=media`, {
      headers: authHeaders(token),
    })
  );
  return (await res.json()) as AppDatabase;
}

export async function deleteDriveFile(token: string, fileId: string): Promise<void> {
  await handleResponse(
    await fetch(`${DRIVE_API}/files/${fileId}`, {
      method: 'DELETE',
      headers: authHeaders(token),
    })
  );
}

export { DB_FILE_NAME, APP_FOLDER_NAME };
