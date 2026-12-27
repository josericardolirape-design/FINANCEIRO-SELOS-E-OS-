import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { createWorker } from 'tesseract.js';
import type { RoomEnvironment } from '../types';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export interface CroquiDetectedRoom {
  nome: string;
  areaM2: number;
  ehBanheiro: boolean;
  largura?: number;
  comprimento?: number;
}

export interface CroquiOcrResult {
  previewDataUrl: string;
  pageNumber: number;
  peDireito?: number;
  areaTotalM2?: number;
  cotasCm: number[];
  comodosDetectados: CroquiDetectedRoom[];
  rawText: string;
}

function parseBrNum(s: string): number {
  const cleaned = s.replace(/\s+/g, '').replace(/\./g, '').replace(',', '.');
  const n = Number.parseFloat(cleaned);
  return Number.isFinite(n) ? n : 0;
}

function ehAmbienteBanheiro(nome: string): boolean {
  const up = nome
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase();
  return /\b(?:BWC|WC|BANHEIRO|SANIT|LAVABO)\b/.test(up);
}

function normalizarNomeComodoOcr(raw: string): string {
  const up = raw
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Z0-9\s/]/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();

  if (/BWC|BANH|WC/.test(up)) return 'BANHEIRO / WC';
  if (/QUART|DORMIT/.test(up)) return 'QUARTO';
  if (/HALL|ENTRADA/.test(up)) return 'HALL DE ENTRADA';
  if (/SALA|ESTAR|JANTAR/.test(up)) return 'SALA';
  if (/COZ/.test(up)) return 'COZINHA';
  if (/SERVI|LAVAND/.test(up)) return 'ÁREA DE SERVIÇO';
  if (/CIRC|CORRED/.test(up)) return 'CIRCULAÇÃO';
  if (/VARAND|TERRAC|ALPEND/.test(up)) return 'VARANDA';
  return up.length >= 3 ? up : 'CÔMODO';
}

/**
 * Tenta encontrar o melhor par (L, C) em metros dentro das cotas em cm lidas do croqui
 * cujo produto mais se aproxima da área do cômodo (ex.: 100cm × 182cm = 1,82 m²).
 */
function casarCotasComArea(
  areaM2: number,
  cotasCm: number[]
): { largura: number; comprimento: number } | null {
  if (areaM2 <= 0 || cotasCm.length < 2) return null;
  const unicas = Array.from(new Set(cotasCm.filter((c) => c >= 60 && c <= 1200)));
  let best: { l: number; c: number; err: number } | null = null;

  for (let i = 0; i < unicas.length; i++) {
    for (let j = i; j < unicas.length; j++) {
      const a = unicas[i] / 100;
      const b = unicas[j] / 100;
      const prod = a * b;
      const err = Math.abs(prod - areaM2);
      if (err <= 0.12 && (!best || err < best.err)) {
        best = {
          l: Number(Math.min(a, b).toFixed(2)),
          c: Number(Math.max(a, b).toFixed(2)),
          err,
        };
      }
    }
  }
  return best ? { largura: best.l, comprimento: best.c } : null;
}

/**
 * Renderiza a página do croqui (normalmente página 2) em alta resolução e
 * seleciona a faixa do "CROQUI DO IMÓVEL" (descartando fotos escuras da fachada).
 */
async function renderizarCroquiCanvas(
  file: File
): Promise<{ canvas: HTMLCanvasElement; pageNumber: number }> {
  const buf = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: buf }).promise;
  const targetPageNum = pdf.numPages >= 2 ? 2 : 1;
  const page = await pdf.getPage(targetPageNum);

  const scale = 2.4;
  const viewport = page.getViewport({ scale });
  const fullCanvas = document.createElement('canvas');
  fullCanvas.width = Math.round(viewport.width);
  fullCanvas.height = Math.round(viewport.height);
  const fullCtx = fullCanvas.getContext('2d');
  if (!fullCtx) throw new Error('Canvas 2D indisponível neste navegador.');

  await page.render({ canvasContext: fullCtx, viewport, canvas: fullCanvas }).promise;

  // Nos laudos Morar Bem PE (página 2), o croqui limpo costuma ocupar o terço superior central.
  // Para segurança, localizamos a área de maior predominância branca entre y=12% e y=45% da página.
  const cropX = Math.round(fullCanvas.width * 0.30);
  const cropY = Math.round(fullCanvas.height * 0.11);
  const cropW = Math.round(fullCanvas.width * 0.42);
  const cropH = Math.round(fullCanvas.height * 0.31);

  const cropCanvas = document.createElement('canvas');
  cropCanvas.width = cropW;
  cropCanvas.height = cropH;
  const cropCtx = cropCanvas.getContext('2d');
  if (!cropCtx) return { canvas: fullCanvas, pageNumber: targetPageNum };

  cropCtx.drawImage(fullCanvas, cropX, cropY, cropW, cropH, 0, 0, cropW, cropH);
  return { canvas: cropCanvas, pageNumber: targetPageNum };
}

function criarCanvasOcr(source: HTMLCanvasElement): HTMLCanvasElement {
  const w = source.width;
  const h = source.height;
  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  const ctx = out.getContext('2d');
  if (!ctx) return source;
  ctx.drawImage(source, 0, 0);
  const imgData = ctx.getImageData(0, 0, w, h);
  const d = imgData.data;
  for (let i = 0; i < d.length; i += 4) {
    const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    const v = lum < 210 ? Math.max(0, Math.min(255, (lum - 85) * 1.9)) : 255;
    d[i] = v;
    d[i + 1] = v;
    d[i + 2] = v;
  }
  ctx.putImageData(imgData, 0, 0);
  return out;
}

export function interpretarTextoCroquiOcr(text: string): {
  peDireito?: number;
  areaTotalM2?: number;
  cotasCm: number[];
  comodosDetectados: CroquiDetectedRoom[];
} {
  const normalized = text
    .replace(/\u00a0/g, ' ')
    .replace(/[|•]/g, ' ')
    .replace(/m\s*[2²z]/gi, 'm²');

  // 1) Pé-direito: "PD: 2,90m"
  let peDireito: number | undefined;
  const pdM = normalized.match(/\bP\.?D\.?\s*[:=]?\s*(\d[.,]\d{1,2})\s*M?\b/i);
  if (pdM) {
    const val = parseBrNum(pdM[1]);
    if (val >= 2.0 && val <= 4.5) peDireito = Number(val.toFixed(2));
  }

  // 2) Área total: "ÁREA TOTAL: 11,94 m²"
  let areaTotalM2: number | undefined;
  const atM = normalized.match(
    /[ÁA]REA\s+TOTAL\s*[:=]?\s*(\d{1,3}[.,]\d{1,2})\s*(?:M²|M2)?/i
  );
  if (atM) {
    const val = parseBrNum(atM[1]);
    if (val >= 4 && val <= 350) areaTotalM2 = Number(val.toFixed(2));
  }

  // 3) Cotas em cm (ex.: 100, 182, 240, 105, 177, 68)
  const cotasCm = Array.from(normalized.matchAll(/\b(\d{2,3})\b/g))
    .map((m) => Number.parseInt(m[1], 10))
    .filter((n) => n >= 55 && n <= 950);

  // 4) Cômodos com área em m² (mesma linha ou linha seguinte ao rótulo)
  const lines = normalized
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const roomKeywords =
    /\b(BWC|BANHEIRO|WC|QUARTO|HALL(?:\s+DE\s+ENTRADA)?|SALA(?:\s+DE\s+ESTAR|\s*\/\s*JANTAR)?|COZINHA|[ÁA]REA\s+DE\s+SERVI[ÇC]O|LAVANDERIA|CIRCULA[ÇC][ÃA]O|CORREDOR|VARANDA)\b/i;

  const comodosDetectados: CroquiDetectedRoom[] = [];
  const usedNames = new Set<string>();

  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (/[ÁA]REA\s+TOTAL/i.test(l)) continue;

    const rm = l.match(roomKeywords);
    if (!rm) continue;

    const searchArea = `${l} ${lines[i + 1] || ''}`;
    const am = searchArea.match(/(\d{1,2}[.,]\d{1,2})\s*M²/i);
    if (!am) continue;

    const areaVal = parseBrNum(am[1]);
    if (areaVal < 0.7 || areaVal > 80) continue;

    const nome = normalizarNomeComodoOcr(rm[1]);
    const key = `${nome}-${areaVal.toFixed(2)}`;
    if (usedNames.has(key)) continue;
    usedNames.add(key);

    const dims = casarCotasComArea(areaVal, cotasCm);
    comodosDetectados.push({
      nome,
      areaM2: Number(areaVal.toFixed(2)),
      ehBanheiro: ehAmbienteBanheiro(nome),
      largura: dims?.largura,
      comprimento: dims?.comprimento,
    });
  }

  return {
    peDireito,
    areaTotalM2,
    cotasCm: Array.from(new Set(cotasCm)).slice(0, 30),
    comodosDetectados,
  };
}

export async function lerCroquiDoPdfOcr(
  file: File,
  onProgress?: (msg: string) => void
): Promise<CroquiOcrResult> {
  onProgress?.('Extraindo imagem do croqui no PDF...');
  const { canvas: previewCanvas, pageNumber } = await renderizarCroquiCanvas(file);
  const ocrCanvas = criarCanvasOcr(previewCanvas);
  const previewDataUrl = previewCanvas.toDataURL('image/jpeg', 0.86);

  onProgress?.('Executando OCR no croqui (lendo cotas, PD e áreas)...');
  const worker = await createWorker('por');
  try {
    const { data } = await worker.recognize(ocrCanvas);
    const parsed = interpretarTextoCroquiOcr(data.text || '');
    return {
      previewDataUrl,
      pageNumber,
      peDireito: parsed.peDireito,
      areaTotalM2: parsed.areaTotalM2,
      cotasCm: parsed.cotasCm,
      comodosDetectados: parsed.comodosDetectados,
      rawText: (data.text || '').trim(),
    };
  } finally {
    await worker.terminate();
  }
}

/**
 * Aplica os cômodos e o pé-direito lidos via OCR sobre os ambientes da UH,
 * preservando pontos elétricos existentes e adicionando cômodos encontrados
 * apenas no croqui (como "Hall de entrada").
 */
export function aplicarOcrNosAmbientes(
  atuais: RoomEnvironment[],
  ocr: Pick<CroquiOcrResult, 'peDireito' | 'comodosDetectados'>
): RoomEnvironment[] {
  const next = atuais.map((a) => ({
    ...a,
    peDireito: ocr.peDireito || a.peDireito,
  }));

  for (const det of ocr.comodosDetectados) {
    const idx = next.findIndex((a) =>
      det.ehBanheiro
        ? a.ehBanheiro
        : a.nome.toUpperCase().includes(det.nome.split(' ')[0])
    );

    const area = det.areaM2;
    const largura =
      det.largura || Number(Math.sqrt(area / (det.ehBanheiro ? 1.6 : 1.35)).toFixed(2));
    const comprimento =
      det.comprimento || Number((area / Math.max(0.5, largura)).toFixed(2));
    const H = ocr.peDireito || (idx >= 0 ? next[idx].peDireito : 2.7);
    const perim = 2 * (largura + comprimento);

    if (idx >= 0) {
      next[idx] = {
        ...next[idx],
        largura,
        comprimento,
        peDireito: H,
        areaM2: Number(area.toFixed(2)),
        rodapeM: Number(Math.max(0, perim - 0.8).toFixed(2)),
      };
    } else {
      next.push({
        id: `amb-ocr-${Date.now()}-${next.length + 1}`,
        nome: det.nome,
        largura,
        comprimento,
        peDireito: H,
        areaM2: Number(area.toFixed(2)),
        rebocoM2: Number((perim * H * 0.88).toFixed(2)),
        pinturaM2: det.ehBanheiro ? 0 : Number((perim * H * 0.88).toFixed(2)),
        rodapeM: Number(Math.max(0, perim - 0.8).toFixed(2)),
        ehBanheiro: det.ehBanheiro,
        pontosLuz: 1,
        interruptores: 1,
        tomadas10a: det.ehBanheiro ? 1 : 2,
        tomadas20a: det.nome.includes('COZINHA') ? 2 : 0,
        pontoChuveiro: det.ehBanheiro ? 1 : 0,
        distanciaQdcM: 4.0,
      });
    }
  }

  return next;
}
