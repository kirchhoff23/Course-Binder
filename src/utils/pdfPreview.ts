import type { PDFDocumentProxy } from "pdfjs-dist";
import type { FlagRecord } from "../shared/types";

export type PreviewableFlag = Pick<
  FlagRecord,
  "id" | "document_id" | "page_number" | "x" | "y" | "width" | "height"
>;

type PdfJsModule = typeof import("pdfjs-dist");

const PREVIEW_RENDER_SCALE = 2;

let pdfJsModulePromise: Promise<PdfJsModule> | null = null;
const pdfDocumentCache = new Map<number, Promise<PDFDocumentProxy>>();
const pageCanvasCache = new Map<string, Promise<HTMLCanvasElement>>();
const flagPreviewCache = new Map<string, Promise<string>>();

export async function loadPdfJsModule() {
  if (!pdfJsModulePromise) {
    pdfJsModulePromise = Promise.all([
      import("pdfjs-dist"),
      import("pdfjs-dist/build/pdf.worker.mjs?url")
    ]).then(([pdfJsModule, workerModule]) => {
      pdfJsModule.GlobalWorkerOptions.workerSrc = workerModule.default;
      return pdfJsModule;
    });
  }

  return pdfJsModulePromise;
}

function getFlagCacheKey(flag: PreviewableFlag) {
  return [
    flag.id,
    flag.document_id,
    flag.page_number,
    flag.x,
    flag.y,
    flag.width,
    flag.height
  ].join(":");
}

async function getPdfDocument(documentId: number) {
  let cached = pdfDocumentCache.get(documentId);
  if (!cached) {
    cached = loadPdfJsModule()
      .then(({ getDocument }) =>
        window.courseBinder.readPdf(documentId).then((buffer: ArrayBuffer) =>
          getDocument({ data: new Uint8Array(buffer) }).promise
        )
      )
      .catch((error) => {
        pdfDocumentCache.delete(documentId);
        throw error;
      });
    pdfDocumentCache.set(documentId, cached);
  }

  return cached;
}

async function getRenderedPageCanvas(documentId: number, pageNumber: number) {
  const cacheKey = `${documentId}:${pageNumber}:${PREVIEW_RENDER_SCALE}`;
  let cached = pageCanvasCache.get(cacheKey);
  if (!cached) {
    cached = getPdfDocument(documentId)
      .then(async (pdfDocument) => {
        const page = await pdfDocument.getPage(pageNumber);
        const viewport = page.getViewport({ scale: PREVIEW_RENDER_SCALE, rotation: 0 });
        const canvas = document.createElement("canvas");
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);

        const context = canvas.getContext("2d");
        if (!context) throw new Error("Preview unavailable");

        await page.render({ canvasContext: context, viewport }).promise;
        return canvas;
      })
      .catch((error) => {
        pageCanvasCache.delete(cacheKey);
        throw error;
      });
    pageCanvasCache.set(cacheKey, cached);
  }

  return cached;
}

export async function getFlagPreviewSrc(flag: PreviewableFlag) {
  const cacheKey = getFlagCacheKey(flag);
  let cached = flagPreviewCache.get(cacheKey);
  if (!cached) {
    cached = getRenderedPageCanvas(flag.document_id, flag.page_number)
      .then((pageCanvas) => {
        const cropLeft = Math.max(0, Math.floor(flag.x * pageCanvas.width));
        const cropTop = Math.max(0, Math.floor(flag.y * pageCanvas.height));
        const cropRight = Math.min(
          pageCanvas.width,
          Math.ceil((flag.x + flag.width) * pageCanvas.width)
        );
        const cropBottom = Math.min(
          pageCanvas.height,
          Math.ceil((flag.y + flag.height) * pageCanvas.height)
        );
        const cropWidth = Math.max(1, cropRight - cropLeft);
        const cropHeight = Math.max(1, cropBottom - cropTop);

        const previewCanvas = document.createElement("canvas");
        previewCanvas.width = cropWidth;
        previewCanvas.height = cropHeight;

        const previewContext = previewCanvas.getContext("2d");
        if (!previewContext) throw new Error("Preview unavailable");

        previewContext.drawImage(
          pageCanvas,
          cropLeft,
          cropTop,
          cropWidth,
          cropHeight,
          0,
          0,
          cropWidth,
          cropHeight
        );

        return previewCanvas.toDataURL("image/png");
      })
      .catch((error) => {
        flagPreviewCache.delete(cacheKey);
        throw error;
      });
    flagPreviewCache.set(cacheKey, cached);
  }

  return cached;
}
