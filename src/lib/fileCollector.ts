/**
 * Utilitário para coleta recursiva de arquivos Excel/CSV e PDF
 * a partir de seleção múltipla, seleção de pasta (webkitdirectory)
 * ou arrastar-e-soltar (drag & drop) de pastas e arquivos.
 */

export interface CollectedFilesByType {
  excelFiles: File[];
  pdfFiles: File[];
  ignoredCount: number;
}

interface FileSystemEntryLike {
  isFile: boolean;
  isDirectory: boolean;
  name: string;
}

interface FileSystemFileEntryLike extends FileSystemEntryLike {
  file: (cb: (f: File) => void, err?: (e: unknown) => void) => void;
}

interface FileSystemDirectoryReaderLike {
  readEntries: (
    cb: (entries: FileSystemEntryLike[]) => void,
    err?: (e: unknown) => void
  ) => void;
}

interface FileSystemDirectoryEntryLike extends FileSystemEntryLike {
  createReader: () => FileSystemDirectoryReaderLike;
}

function readAllDirectoryEntries(
  reader: FileSystemDirectoryReaderLike
): Promise<FileSystemEntryLike[]> {
  return new Promise((resolve) => {
    const all: FileSystemEntryLike[] = [];
    const readBatch = () => {
      reader.readEntries(
        (entries) => {
          if (!entries || entries.length === 0) {
            resolve(all);
            return;
          }
          all.push(...entries);
          readBatch();
        },
        () => resolve(all)
      );
    };
    readBatch();
  });
}

async function traverseEntry(entry: FileSystemEntryLike): Promise<File[]> {
  if (entry.isFile) {
    const fileEntry = entry as FileSystemFileEntryLike;
    return new Promise((resolve) => {
      fileEntry.file(
        (file) => resolve([file]),
        () => resolve([])
      );
    });
  }
  if (entry.isDirectory) {
    const dirEntry = entry as FileSystemDirectoryEntryLike;
    const reader = dirEntry.createReader();
    const entries = await readAllDirectoryEntries(reader);
    const nested = await Promise.all(entries.map((e) => traverseEntry(e)));
    return nested.flat();
  }
  return [];
}

/** Extrai todos os arquivos de um evento DragEvent, inclusive dentro de pastas e subpastas. */
export async function coletarArquivosDoDrop(
  dataTransfer: DataTransfer
): Promise<File[]> {
  const items = Array.from(dataTransfer.items || []);
  const entries: FileSystemEntryLike[] = [];
  for (const item of items) {
    const entry =
      typeof item.webkitGetAsEntry === 'function'
        ? (item.webkitGetAsEntry() as unknown as FileSystemEntryLike | null)
        : null;
    if (entry) entries.push(entry);
  }

  if (entries.length > 0) {
    const nested = await Promise.all(entries.map((entry) => traverseEntry(entry)));
    return nested.flat();
  }

  return Array.from(dataTransfer.files || []);
}

export function isExcelOrCsvFile(file: File): boolean {
  const name = file.name.trim();
  if (!name || name.startsWith('~$') || name.startsWith('.')) return false;
  return /\.(xlsx|xls|csv)$/i.test(name);
}

export function isPdfFile(file: File): boolean {
  const name = file.name.trim();
  if (!name || name.startsWith('.')) return false;
  return /\.pdf$/i.test(name) || file.type === 'application/pdf';
}

export function separarArquivosPorTipo(files: File[]): CollectedFilesByType {
  const excelFiles: File[] = [];
  const pdfFiles: File[] = [];
  let ignoredCount = 0;

  for (const f of files) {
    if (isExcelOrCsvFile(f)) {
      excelFiles.push(f);
    } else if (isPdfFile(f)) {
      pdfFiles.push(f);
    } else {
      ignoredCount += 1;
    }
  }

  excelFiles.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  pdfFiles.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));

  return { excelFiles, pdfFiles, ignoredCount };
}

/** Atributos não padronizados de seleção de pasta compatíveis com TypeScript estrito. */
export const FOLDER_INPUT_ATTRS: Record<string, string> = {
  webkitdirectory: '',
  directory: '',
  mozdirectory: '',
};

/** Remove caminho, extensão, acentos e sufixos de cópia/versão: "(1)", "(2)", "- cópia", "_copy", "_v2". */
export function normalizarNomeBaseArquivo(fileName: string): string {
  const baseOnly = String(fileName || '')
    .split(/[\\/]/)
    .pop() || '';
  const withoutExt = baseOnly.replace(/\.(xlsx|xls|csv|pdf)$/i, '');
  let cleaned = withoutExt
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

  // Remove sufixos repetidos em loop (ex: "arquivo - copia (2)" -> "arquivo")
  let prev = '';
  while (cleaned !== prev) {
    prev = cleaned;
    cleaned = cleaned
      .replace(/\s*\(\s*\d+\s*\)\s*$/g, '')
      .replace(/\s*-\s*copia(?:\s*\d+)?\s*$/g, '')
      .replace(/\s*-\s*copy(?:\s*\d+)?\s*$/g, '')
      .replace(/[\s_-]+copia(?:\s*\d+)?\s*$/g, '')
      .replace(/[\s_-]+copy(?:\s*\d+)?\s*$/g, '')
      .replace(/[\s_-]+v\d+\s*$/g, '')
      .replace(/[\s_-]+rev\.?\s*\d+\s*$/g, '')
      .replace(/[\s_-]+final\s*$/g, '')
      .trim();
  }

  return cleaned.replace(/[\s_-]+/g, ' ').trim();
}

function temSufixoCopia(fileName: string): boolean {
  const withoutExt = String(fileName || '')
    .replace(/\.(xlsx|xls|csv|pdf)$/i, '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
  return (
    /\(\s*\d+\s*\)\s*$/.test(withoutExt) ||
    /[\s_-]+(?:copia|copy)(?:\s*\d+)?\s*$/i.test(withoutExt) ||
    /[\s_-]+(?:v\d+|rev\.?\s*\d+)\s*$/i.test(withoutExt)
  );
}

export interface DeduplicateFilesResult {
  uniqueFiles: File[];
  skippedInBatch: Array<{ name: string; baseKey: string; keptName: string }>;
  skippedExisting: Array<{ name: string; baseKey: string }>;
}

/**
 * Remove arquivos duplicados e versões "(1)", "(2)", "- cópia" dentro do lote
 * e também bloqueia arquivos cuja chave base já foi importada anteriormente.
 */
export function filtrarArquivosDuplicados(
  files: File[],
  existingBaseKeys: Set<string>
): DeduplicateFilesResult {
  const groups = new Map<string, File[]>();
  for (const f of files) {
    const key = normalizarNomeBaseArquivo(f.name) || f.name.toLowerCase();
    const list = groups.get(key) || [];
    list.push(f);
    groups.set(key, list);
  }

  const uniqueFiles: File[] = [];
  const skippedInBatch: DeduplicateFilesResult['skippedInBatch'] = [];
  const skippedExisting: DeduplicateFilesResult['skippedExisting'] = [];

  for (const [baseKey, list] of groups.entries()) {
    // Prefere o arquivo sem sufixo "(1)"/"(2)"; empatando, usa o mais recente
    const sorted = [...list].sort((a, b) => {
      const aSuff = temSufixoCopia(a.name) ? 1 : 0;
      const bSuff = temSufixoCopia(b.name) ? 1 : 0;
      if (aSuff !== bSuff) return aSuff - bSuff;
      return (b.lastModified || 0) - (a.lastModified || 0);
    });
    const chosen = sorted[0];

    for (let i = 1; i < sorted.length; i++) {
      skippedInBatch.push({
        name: sorted[i].name,
        baseKey,
        keptName: chosen.name,
      });
    }

    if (existingBaseKeys.has(baseKey)) {
      skippedExisting.push({ name: chosen.name, baseKey });
    } else {
      uniqueFiles.push(chosen);
    }
  }

  uniqueFiles.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  return { uniqueFiles, skippedInBatch, skippedExisting };
}
