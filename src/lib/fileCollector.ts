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
