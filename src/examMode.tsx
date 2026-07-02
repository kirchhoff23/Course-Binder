import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import type {
  Course,
  CourseSection,
  DocumentRecord,
  ExamDetail,
  ExamQuestion,
  ExamQuestionRegion,
  ExamRecord,
  ReviewFlag
} from "./shared/types";
import { getFlagPreviewSrc, loadPdfJsModule, type PreviewableFlag } from "./utils/pdfPreview";

type PendingSelection = {
  x: number;
  y: number;
  width: number;
  height: number;
};

type QuestionWithRegions = ExamQuestion & {
  regions: ExamQuestionRegion[];
  answerText: string;
};

const examSections: CourseSection[] = ["lecture", "exercise", "exam_prep"];
const MIN_ZOOM_PERCENT = 40;
const MAX_ZOOM_PERCENT = 800;
const ZOOM_STEP = 10;

function clampZoomPercent(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

function parseZoomInput(value: string) {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isFinite(parsed)) return null;
  return clampZoomPercent(parsed, MIN_ZOOM_PERCENT, MAX_ZOOM_PERCENT);
}

function rectStyle(rect: PendingSelection | PreviewableFlag) {
  return {
    left: `${rect.x * 100}%`,
    top: `${rect.y * 100}%`,
    width: `${rect.width * 100}%`,
    height: `${rect.height * 100}%`
  };
}

function normaliseRect(startX: number, startY: number, endX: number, endY: number, bounds: DOMRect): PendingSelection {
  const left = Math.max(0, Math.min(startX, endX));
  const top = Math.max(0, Math.min(startY, endY));
  const right = Math.min(bounds.width, Math.max(startX, endX));
  const bottom = Math.min(bounds.height, Math.max(startY, endY));
  return {
    x: left / bounds.width,
    y: top / bounds.height,
    width: Math.max(0, right - left) / bounds.width,
    height: Math.max(0, bottom - top) / bounds.height
  };
}

function formatClock(totalSeconds: number) {
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = Math.max(0, totalSeconds % 60);
  return [hours, minutes, seconds].map((value) => String(value).padStart(2, "0")).join(":");
}

function formatDateTime(value: string | null) {
  if (!value) return "-";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "-";
  return new Intl.DateTimeFormat("tr-TR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  }).format(date);
}

function sortExams(exams: ExamRecord[]) {
  return [...exams].sort((left, right) => {
    const leftTime = new Date(left.updated_at).getTime();
    const rightTime = new Date(right.updated_at).getTime();
    return rightTime - leftTime;
  });
}

function usePreview(flag: PreviewableFlag | null) {
  const [previewSrc, setPreviewSrc] = useState<string | null>(null);
  const [previewState, setPreviewState] = useState<"idle" | "loading" | "ready" | "error">("idle");

  useEffect(() => {
    if (!flag) {
      setPreviewSrc(null);
      setPreviewState("idle");
      return;
    }
    let cancelled = false;
    setPreviewSrc(null);
    setPreviewState("loading");
    void getFlagPreviewSrc(flag)
      .then((src) => {
        if (cancelled) return;
        setPreviewSrc(src);
        setPreviewState("ready");
      })
      .catch(() => {
        if (cancelled) return;
        setPreviewSrc(null);
        setPreviewState("error");
      });
    return () => {
      cancelled = true;
    };
  }, [flag?.id, flag?.document_id, flag?.page_number, flag?.x, flag?.y, flag?.width, flag?.height]);

  return { previewSrc, previewState };
}

function ExamRegionPreview({
  region,
  alt,
  className = ""
}: {
  region: PreviewableFlag | null;
  alt: string;
  className?: string;
}) {
  const { previewSrc, previewState } = usePreview(region);

  return (
    <div className={["exam-region-preview", className].filter(Boolean).join(" ")}>
      {previewSrc ? (
        <img src={previewSrc} alt={alt} className="exam-region-preview-image" />
      ) : (
        <div className="flag-preview-fallback">
          {previewState === "error" ? "Önizleme oluşturulamadı." : "Önizleme yükleniyor..."}
        </div>
      )}
    </div>
  );
}

function ZoomControl({
  zoomPercent,
  onChange
}: {
  zoomPercent: number;
  onChange: React.Dispatch<React.SetStateAction<number>>;
}) {
  const [inputValue, setInputValue] = useState(String(zoomPercent));

  useEffect(() => {
    setInputValue(String(zoomPercent));
  }, [zoomPercent]);

  function commitValue(rawValue: string) {
    const nextValue = parseZoomInput(rawValue);
    if (nextValue === null) {
      setInputValue(String(zoomPercent));
      return;
    }
    onChange(nextValue);
    setInputValue(String(nextValue));
  }

  return (
    <div className="toolbar-group zoom-control">
      <button onClick={() => onChange((current) => clampZoomPercent(current - ZOOM_STEP, MIN_ZOOM_PERCENT, MAX_ZOOM_PERCENT))}>
        Uzaklaştır
      </button>
      <label className="zoom-input-field">
        <input
          type="number"
          min={MIN_ZOOM_PERCENT}
          max={MAX_ZOOM_PERCENT}
          step={ZOOM_STEP}
          value={inputValue}
          onChange={(event) => setInputValue(event.target.value)}
          onBlur={(event) => commitValue(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              commitValue((event.target as HTMLInputElement).value);
              (event.target as HTMLInputElement).blur();
            }
            if (event.key === "Escape") {
              setInputValue(String(zoomPercent));
              (event.target as HTMLInputElement).blur();
            }
          }}
          aria-label="Yakınlaştırma yüzdesi"
        />
        <span>%</span>
      </label>
      <button onClick={() => onChange((current) => clampZoomPercent(current + ZOOM_STEP, MIN_ZOOM_PERCENT, MAX_ZOOM_PERCENT))}>
        Yakınlaştır
      </button>
    </div>
  );
}

function ReadonlyPdfModal({
  title,
  pdfBytes,
  onClose
}: {
  title: string;
  pdfBytes: ArrayBuffer;
  onClose: () => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const renderTaskRef = useRef<{ cancel: () => void; promise: Promise<void> } | null>(null);
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const [pageNumber, setPageNumber] = useState(1);
  const [zoomPercent, setZoomPercent] = useState(110);
  const [renderSize, setRenderSize] = useState({ width: 0, height: 0 });

  useEffect(() => {
    let cancelled = false;
    void loadPdfJsModule()
      .then(({ getDocument }) => getDocument({ data: new Uint8Array(pdfBytes) }).promise)
      .then((loaded) => {
        if (cancelled) {
          void loaded.destroy();
          return;
        }
        setPdf(loaded);
      });
    return () => {
      cancelled = true;
      renderTaskRef.current?.cancel();
    };
  }, [pdfBytes]);

  useEffect(() => {
    if (!pdf || !canvasRef.current) return;
    let cancelled = false;
    renderTaskRef.current?.cancel();
    renderTaskRef.current = null;
    pdf.getPage(pageNumber).then((page) => {
      if (cancelled || !canvasRef.current) return;
      const viewport = page.getViewport({ scale: zoomPercent / 100, rotation: 0 });
      const canvas = canvasRef.current;
      const context = canvas.getContext("2d");
      if (!context) return;
      canvas.width = viewport.width;
      canvas.height = viewport.height;
      canvas.style.width = `${viewport.width}px`;
      canvas.style.height = `${viewport.height}px`;
      setRenderSize({ width: viewport.width, height: viewport.height });
      const renderTask = page.render({ canvasContext: context, viewport });
      renderTaskRef.current = renderTask;
    });
    return () => {
      cancelled = true;
      renderTaskRef.current?.cancel();
      renderTaskRef.current = null;
    };
  }, [pageNumber, pdf, zoomPercent]);

  return (
    <div className="modal-backdrop">
      <div className="modal exam-formulary-modal">
        <div className="exam-formulary-header">
          <h3>{title}</h3>
          <button type="button" onClick={onClose}>Kapat</button>
        </div>
        <div className="viewer-toolbar">
          <div className="toolbar-group">
            <button disabled={pageNumber <= 1} onClick={() => setPageNumber((current) => Math.max(1, current - 1))}>
              Önceki
            </button>
            <span>Sayfa {pageNumber} / {pdf?.numPages ?? "..."}</span>
            <button
              disabled={!pdf || pageNumber >= pdf.numPages}
              onClick={() => setPageNumber((current) => Math.min(pdf?.numPages ?? current, current + 1))}
            >
              Sonraki
            </button>
          </div>
          <ZoomControl zoomPercent={zoomPercent} onChange={setZoomPercent} />
        </div>
        <div className="pdf-scroll">
          <div className="page-stage" style={{ width: renderSize.width, height: renderSize.height }}>
            <canvas ref={canvasRef} width={renderSize.width} height={renderSize.height} />
          </div>
        </div>
      </div>
    </div>
  );
}

function ExamSolutionsPanel({
  linkedFlagId,
  onError
}: {
  linkedFlagId: number | null;
  onError: (message: string) => void;
}) {
  const [solutionFlags, setSolutionFlags] = useState<ReviewFlag[]>([]);
  const [solutionEntries, setSolutionEntries] = useState<Array<{ id: number; content: string }>>([]);
  const [newSolution, setNewSolution] = useState("");
  const [loading, setLoading] = useState(false);

  const loadSolutions = useCallback(async () => {
    if (!linkedFlagId) return;
    setLoading(true);
    try {
      const [flags, entries] = await Promise.all([
        window.courseBinder.listRelatedSolutionFlags(linkedFlagId) as Promise<ReviewFlag[]>,
        window.courseBinder.listSolutionEntries(linkedFlagId) as Promise<Array<{ id: number; content: string }>>
      ]);
      setSolutionFlags(flags);
      setSolutionEntries(entries);
    } catch (error) {
      onError(error instanceof Error ? error.message : "Çözümler yüklenemedi.");
    } finally {
      setLoading(false);
    }
  }, [linkedFlagId, onError]);

  useEffect(() => {
    setSolutionFlags([]);
    setSolutionEntries([]);
    void loadSolutions();
  }, [loadSolutions]);

  async function addSolution() {
    if (!linkedFlagId || !newSolution.trim()) return;
    try {
      await window.courseBinder.createSolutionEntry(linkedFlagId, newSolution);
      setNewSolution("");
      await loadSolutions();
    } catch (error) {
      onError(error instanceof Error ? error.message : "Çözüm eklenemedi.");
    }
  }

  if (!linkedFlagId) {
    return <div className="exam-solution-empty">Bu soru için çözüm yok.</div>;
  }

  return (
    <div className="exam-solutions-panel">
      {loading && <p className="muted">Çözümler yükleniyor...</p>}
      {solutionFlags.length === 0 && solutionEntries.length === 0 && !loading && (
        <div className="exam-solution-empty">Bu soru için çözüm yok.</div>
      )}
      {solutionFlags.map((flag) => (
        <article key={flag.id} className="exam-solution-card">
          <strong>{flag.title || `Çözüm ${flag.page_number}`}</strong>
          <ExamRegionPreview region={flag} alt={flag.title || "Çözüm"} />
        </article>
      ))}
      {solutionEntries.map((entry) => (
        <article key={entry.id} className="exam-solution-card text">
          <p>{entry.content}</p>
        </article>
      ))}
      <div className="exam-solution-create">
        <label>
          Çözüm ekle
          <textarea value={newSolution} onChange={(event) => setNewSolution(event.target.value)} />
        </label>
        <button type="button" className="primary" onClick={() => void addSolution()}>
          Çözüm ekle
        </button>
      </div>
    </div>
  );
}

function PdfRegionPickerModal({
  documents,
  questions,
  initialQuestionId,
  onClose,
  onCreateQuestion,
  onAddToQuestion
}: {
  documents: DocumentRecord[];
  questions: ExamQuestion[];
  initialQuestionId: number | null;
  onClose: () => void;
  onCreateQuestion: (title: string | null, region: PendingSelection, document: DocumentRecord, pageNumber: number) => Promise<void>;
  onAddToQuestion: (questionId: number, region: PendingSelection, document: DocumentRecord, pageNumber: number) => Promise<void>;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const renderTaskRef = useRef<{ cancel: () => void; promise: Promise<void> } | null>(null);
  const [selectedDocumentId, setSelectedDocumentId] = useState<number>(documents[0]?.id ?? 0);
  const [selectedQuestionId, setSelectedQuestionId] = useState<number | "new">(initialQuestionId ?? "new");
  const [newQuestionTitle, setNewQuestionTitle] = useState("");
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const [pageNumber, setPageNumber] = useState(1);
  const [zoomPercent, setZoomPercent] = useState(110);
  const [renderSize, setRenderSize] = useState({ width: 0, height: 0 });
  const [dragStart, setDragStart] = useState<{ x: number; y: number } | null>(null);
  const [preview, setPreview] = useState<PendingSelection | null>(null);
  const [pendingSelection, setPendingSelection] = useState<PendingSelection | null>(null);

  const selectedDocument = useMemo(
    () => documents.find((document) => document.id === selectedDocumentId) ?? null,
    [documents, selectedDocumentId]
  );

  useEffect(() => {
    if (!selectedDocument) return;
    let cancelled = false;
    setPdf(null);
    setPageNumber(1);
    setPendingSelection(null);
    setPreview(null);
    void loadPdfJsModule()
      .then(({ getDocument }) =>
        window.courseBinder.readPdf(selectedDocument.id).then((buffer: ArrayBuffer) => getDocument({ data: new Uint8Array(buffer) }).promise)
      )
      .then((loaded) => {
        if (cancelled) {
          void loaded.destroy();
          return;
        }
        setPdf(loaded);
      });
    return () => {
      cancelled = true;
      renderTaskRef.current?.cancel();
      renderTaskRef.current = null;
    };
  }, [selectedDocument]);

  useEffect(() => {
    if (!pdf || !canvasRef.current) return;
    let cancelled = false;
    renderTaskRef.current?.cancel();
    renderTaskRef.current = null;
    pdf.getPage(pageNumber).then((page) => {
      if (cancelled || !canvasRef.current) return;
      const viewport = page.getViewport({ scale: zoomPercent / 100, rotation: 0 });
      const canvas = canvasRef.current;
      const context = canvas.getContext("2d");
      if (!context) return;
      canvas.width = viewport.width;
      canvas.height = viewport.height;
      canvas.style.width = `${viewport.width}px`;
      canvas.style.height = `${viewport.height}px`;
      setRenderSize({ width: viewport.width, height: viewport.height });
      const renderTask = page.render({ canvasContext: context, viewport });
      renderTaskRef.current = renderTask;
    });
    return () => {
      cancelled = true;
      renderTaskRef.current?.cancel();
      renderTaskRef.current = null;
    };
  }, [pageNumber, pdf, zoomPercent]);

  function localPoint(event: React.MouseEvent) {
    const bounds = overlayRef.current!.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(bounds.width, event.clientX - bounds.left)),
      y: Math.max(0, Math.min(bounds.height, event.clientY - bounds.top)),
      bounds
    };
  }

  function finishDrag(event: React.MouseEvent) {
    if (!dragStart || !overlayRef.current) return;
    const point = localPoint(event);
    const region = normaliseRect(dragStart.x, dragStart.y, point.x, point.y, point.bounds);
    setDragStart(null);
    setPreview(null);
    if (region.width < 0.01 || region.height < 0.01) return;
    setPendingSelection(region);
  }

  async function submit() {
    if (!pendingSelection || !selectedDocument) return;
    if (selectedQuestionId === "new") {
      await onCreateQuestion(newQuestionTitle || null, pendingSelection, selectedDocument, pageNumber);
    } else {
      await onAddToQuestion(selectedQuestionId, pendingSelection, selectedDocument, pageNumber);
    }
    onClose();
  }

  return (
    <div className="modal-backdrop">
      <div className="modal exam-picker-modal">
        <h3>Bölge ekle</h3>
        <div className="exam-picker-controls">
          <label>
            PDF
            <select value={selectedDocumentId} onChange={(event) => setSelectedDocumentId(Number(event.target.value))}>
              {documents.map((document) => (
                <option key={document.id} value={document.id}>{document.original_file_name}</option>
              ))}
            </select>
          </label>
          <label>
            Hedef
            <select
              value={selectedQuestionId}
              onChange={(event) => setSelectedQuestionId(event.target.value === "new" ? "new" : Number(event.target.value))}
            >
              <option value="new">Yeni soru oluştur</option>
              {questions.map((question) => (
                <option key={question.id} value={question.id}>{question.title || `Soru ${question.sort_order}`}</option>
              ))}
            </select>
          </label>
          {selectedQuestionId === "new" && (
            <label>
              Soru başlığı
              <input value={newQuestionTitle} onChange={(event) => setNewQuestionTitle(event.target.value)} placeholder="İsteğe bağlı" />
            </label>
          )}
        </div>
        <div className="viewer-toolbar">
          <div className="toolbar-group">
            <button disabled={pageNumber <= 1} onClick={() => setPageNumber((current) => Math.max(1, current - 1))}>
              Önceki
            </button>
            <span>Sayfa {pageNumber} / {pdf?.numPages ?? "..."}</span>
            <button
              disabled={!pdf || pageNumber >= pdf.numPages}
              onClick={() => setPageNumber((current) => Math.min(pdf?.numPages ?? current, current + 1))}
            >
              Sonraki
            </button>
          </div>
          <ZoomControl zoomPercent={zoomPercent} onChange={setZoomPercent} />
        </div>
        <div className="pdf-scroll exam-picker-scroll">
          <div className="page-stage" style={{ width: renderSize.width, height: renderSize.height }}>
            <canvas ref={canvasRef} width={renderSize.width} height={renderSize.height} />
            <div
              ref={overlayRef}
              className="overlay-layer"
              onMouseDown={(event) => {
                if (!overlayRef.current || event.button !== 0) return;
                const point = localPoint(event);
                setDragStart({ x: point.x, y: point.y });
                setPreview(null);
              }}
              onMouseMove={(event) => {
                if (!dragStart || !overlayRef.current) return;
                const point = localPoint(event);
                setPreview(normaliseRect(dragStart.x, dragStart.y, point.x, point.y, point.bounds));
              }}
              onMouseUp={finishDrag}
              onMouseLeave={finishDrag}
            >
              {preview && <div className="selection-box" style={rectStyle(preview)} />}
              {pendingSelection && <div className="selection-box final" style={rectStyle(pendingSelection)} />}
            </div>
          </div>
        </div>
        <div className="modal-actions">
          <button type="button" onClick={onClose}>İptal</button>
          <button type="button" className="primary" disabled={!pendingSelection} onClick={() => void submit()}>
            {selectedQuestionId === "new" ? "Yeni soru oluştur" : "Mevcut soruya ekle"}
          </button>
        </div>
      </div>
    </div>
  );
}

export function ExamMode({
  course,
  onError,
  onSuccess
}: {
  course: Course;
  onError: (message: string) => void;
  onSuccess: (message: string) => void;
}) {
  const [exams, setExams] = useState<ExamRecord[]>([]);
  const [selectedExamId, setSelectedExamId] = useState<number | null>(null);
  const [examDetail, setExamDetail] = useState<ExamDetail | null>(null);
  const [allDocuments, setAllDocuments] = useState<DocumentRecord[]>([]);
  const [flagCandidates, setFlagCandidates] = useState<ReviewFlag[]>([]);
  const [newExamTitle, setNewExamTitle] = useState("");
  const [newExamDescription, setNewExamDescription] = useState("");
  const [newExamDuration, setNewExamDuration] = useState("");
  const [newExamFormularyDocumentId, setNewExamFormularyDocumentId] = useState<number | "none">("none");
  const [activeQuestionIndex, setActiveQuestionIndex] = useState(0);
  const [pickerState, setPickerState] = useState<{ isOpen: boolean; questionId: number | null }>({
    isOpen: false,
    questionId: null
  });
  const [formularyBytes, setFormularyBytes] = useState<ArrayBuffer | null>(null);
  const [formularyTitle, setFormularyTitle] = useState("");
  const [answerDrafts, setAnswerDrafts] = useState<Record<number, string>>({});
  const [showSolutions, setShowSolutions] = useState<Record<number, boolean>>({});
  const [timerNow, setTimerNow] = useState(() => Date.now());
  const [timeExpiredWarningShown, setTimeExpiredWarningShown] = useState(false);
  const [isLoadingExam, setIsLoadingExam] = useState(false);
  const [isStartingExam, setIsStartingExam] = useState(false);
  const answerSaveTimers = useRef<Map<number, number>>(new Map());

  const reloadExams = useCallback(async () => {
    const loaded = await window.courseBinder.listExams(course.id) as ExamRecord[];
    setExams(sortExams(loaded));
    setSelectedExamId((current) => current && loaded.some((exam) => exam.id === current) ? current : loaded[0]?.id ?? null);
  }, [course.id]);

  const applyExamDetail = useCallback((detail: ExamDetail) => {
    setExamDetail(detail);
    setSelectedExamId(detail.exam.id);
    setExams((current) => {
      const existing = current.some((exam) => exam.id === detail.exam.id);
      const next = existing
        ? current.map((exam) => exam.id === detail.exam.id ? detail.exam : exam)
        : [detail.exam, ...current];
      return sortExams(next);
    });
  }, []);

  const reloadExamDetail = useCallback(async (examId: number | null) => {
    if (!examId) {
      setExamDetail(null);
      return;
    }
    const detail = await window.courseBinder.getExamDetail(examId) as ExamDetail;
    applyExamDetail(detail);
  }, [applyExamDetail]);

  useEffect(() => {
    let cancelled = false;
    async function loadInitial() {
      setIsLoadingExam(true);
      try {
        const [loadedExams, lectureDocs, exerciseDocs, examPrepDocs, reviewFlags] = await Promise.all([
          window.courseBinder.listExams(course.id) as Promise<ExamRecord[]>,
          window.courseBinder.listDocuments(course.id, "lecture") as Promise<DocumentRecord[]>,
          window.courseBinder.listDocuments(course.id, "exercise") as Promise<DocumentRecord[]>,
          window.courseBinder.listDocuments(course.id, "exam_prep") as Promise<DocumentRecord[]>,
          window.courseBinder.listReviewFlags(course.id, { section: "all", topicId: "all", solution: "all" }) as Promise<ReviewFlag[]>
        ]);
        if (cancelled) return;
        const sortedExams = sortExams(loadedExams);
        setExams(sortedExams);
        setSelectedExamId(sortedExams[0]?.id ?? null);
        setAllDocuments([...lectureDocs, ...exerciseDocs, ...examPrepDocs]);
        setFlagCandidates(reviewFlags.filter((flag) => flag.section_type !== "lecture"));
      } catch (error) {
        if (cancelled) return;
        onError(error instanceof Error ? error.message : "Sınav verileri yüklenemedi.");
      } finally {
        if (!cancelled) setIsLoadingExam(false);
      }
    }
    void loadInitial();
    return () => {
      cancelled = true;
    };
  }, [course.id, onError]);

  useEffect(() => {
    setIsLoadingExam(true);
    void reloadExamDetail(selectedExamId)
      .catch((error) => {
        onError(error instanceof Error ? error.message : "Sınav detayı yüklenemedi.");
      })
      .finally(() => {
        setIsLoadingExam(false);
      });
  }, [onError, reloadExamDetail, selectedExamId]);

  useEffect(() => {
    if (!examDetail) return;
    const nextDrafts: Record<number, string> = {};
    for (const answer of examDetail.answers) nextDrafts[answer.exam_question_id] = answer.answer_text || "";
    setAnswerDrafts(nextDrafts);
    setActiveQuestionIndex(0);
    setShowSolutions({});
    setTimeExpiredWarningShown(false);
  }, [examDetail?.exam.id]);

  useEffect(() => {
    if (examDetail?.exam.status !== "in_progress") return;
    const interval = window.setInterval(() => setTimerNow(Date.now()), 1000);
    return () => window.clearInterval(interval);
  }, [examDetail?.exam.status]);

  const questions = useMemo<QuestionWithRegions[]>(() => {
    if (!examDetail) return [];
    return examDetail.questions.map((question) => ({
      ...question,
      regions: examDetail.regions.filter((region) => region.exam_question_id === question.id),
      answerText: answerDrafts[question.id] ?? examDetail.answers.find((answer) => answer.exam_question_id === question.id)?.answer_text ?? ""
    }));
  }, [answerDrafts, examDetail]);

  const activeQuestion = questions[activeQuestionIndex] ?? null;
  const answerNoteCount = questions.filter((question) => question.answerText.trim()).length;
  const solutionAvailableCount = questions.filter((question) => question.linked_flag_id != null).length;

  useEffect(() => {
    setActiveQuestionIndex((current) => {
      if (questions.length === 0) return 0;
      return Math.min(current, questions.length - 1);
    });
  }, [questions.length]);

  const timerState = useMemo(() => {
    if (!examDetail) return null;
    const startedAt = examDetail.exam.started_at ? new Date(examDetail.exam.started_at).getTime() : Date.now();
    const elapsedSeconds = Math.max(0, Math.floor((timerNow - startedAt) / 1000));
    if (examDetail.exam.duration_minutes) {
      const remainingSeconds = Math.max(0, examDetail.exam.duration_minutes * 60 - elapsedSeconds);
      return {
        label: "Kalan süre",
        value: formatClock(remainingSeconds),
        expired: remainingSeconds <= 0,
        elapsedSeconds
      };
    }
    return {
      label: "Geçen süre",
      value: formatClock(elapsedSeconds),
      expired: false,
      elapsedSeconds
    };
  }, [examDetail, timerNow]);

  useEffect(() => {
    if (!timerState?.expired || timeExpiredWarningShown || examDetail?.exam.status !== "in_progress") return;
    setTimeExpiredWarningShown(true);
    onError("Süre doldu.");
  }, [examDetail?.exam.status, onError, timeExpiredWarningShown, timerState]);

  useEffect(() => {
    return () => {
      for (const timeoutId of answerSaveTimers.current.values()) window.clearTimeout(timeoutId);
    };
  }, []);

  async function createExam(event: React.FormEvent) {
    event.preventDefault();
    if (!newExamTitle.trim()) return;
    try {
      const created = await window.courseBinder.createExam({
        course_id: course.id,
        title: newExamTitle,
        description: newExamDescription || null,
        duration_minutes: newExamDuration ? Number(newExamDuration) : null,
        formulary_document_id: null
      }) as ExamRecord;
      if (newExamFormularyDocumentId !== "none") {
        const detail = await window.courseBinder.attachExamFormularyFromDocument(created.id, newExamFormularyDocumentId) as ExamDetail;
        applyExamDetail(detail);
      } else {
        setSelectedExamId(created.id);
        setExams((current) => sortExams([created, ...current]));
      }
      setNewExamTitle("");
      setNewExamDescription("");
      setNewExamDuration("");
      setNewExamFormularyDocumentId("none");
      await reloadExams();
      onSuccess("Sınav oluşturuldu.");
    } catch (error) {
      onError(error instanceof Error ? error.message : "Sınav oluşturulamadı.");
    }
  }

  async function updateExamMeta(updates: {
    title?: string;
    description?: string | null;
    duration_minutes?: number | null;
    formulary_document_id?: number | null;
  }) {
    if (!examDetail) return;
    try {
      const updated = await window.courseBinder.updateExam(examDetail.exam.id, updates) as ExamRecord;
      setExams((current) => sortExams(current.map((exam) => exam.id === updated.id ? updated : exam)));
      await reloadExamDetail(updated.id);
    } catch (error) {
      onError(error instanceof Error ? error.message : "Sınav güncellenemedi.");
    }
  }

  async function createQuestionWithRegion(title: string | null, region: PendingSelection, document: DocumentRecord, pageNumber: number) {
    if (!examDetail) return;
    try {
      let detail = await window.courseBinder.createExamQuestion(examDetail.exam.id, title) as ExamDetail;
      const questionId = detail.questions[detail.questions.length - 1]?.id;
      if (!questionId) return;
      detail = await window.courseBinder.addExamQuestionRegion(questionId, {
        document_id: document.id,
        page_number: pageNumber,
        x: region.x,
        y: region.y,
        width: region.width,
        height: region.height
      }) as ExamDetail;
      applyExamDetail(detail);
      onSuccess("Soru eklendi.");
    } catch (error) {
      onError(error instanceof Error ? error.message : "Yeni soru oluşturulamadı.");
    }
  }

  async function addRegionToQuestion(questionId: number, region: PendingSelection, document: DocumentRecord, pageNumber: number) {
    try {
      const detail = await window.courseBinder.addExamQuestionRegion(questionId, {
        document_id: document.id,
        page_number: pageNumber,
        x: region.x,
        y: region.y,
        width: region.width,
        height: region.height
      }) as ExamDetail;
      applyExamDetail(detail);
      onSuccess("Bölge eklendi.");
    } catch (error) {
      onError(error instanceof Error ? error.message : "Bölge eklenemedi.");
    }
  }

  async function addFlagQuestion(flagId: number) {
    if (!examDetail) return;
    try {
      const detail = await window.courseBinder.addExamQuestionFromFlag(examDetail.exam.id, flagId) as ExamDetail;
      applyExamDetail(detail);
      onSuccess("Soru eklendi.");
    } catch (error) {
      onError(error instanceof Error ? error.message : "Flag sorusu eklenemedi.");
    }
  }

  async function deleteQuestion(questionId: number) {
    if (!window.confirm("Bu soru silinsin mi?")) return;
    try {
      const detail = await window.courseBinder.deleteExamQuestion(questionId) as ExamDetail;
      applyExamDetail(detail);
      onSuccess("Soru silindi.");
    } catch (error) {
      onError(error instanceof Error ? error.message : "Soru silinemedi.");
    }
  }

  async function deleteRegion(regionId: number) {
    if (!window.confirm("Bu bölge silinsin mi?")) return;
    try {
      const detail = await window.courseBinder.deleteExamQuestionRegion(regionId) as ExamDetail;
      applyExamDetail(detail);
      onSuccess("Bölge silindi.");
    } catch (error) {
      onError(error instanceof Error ? error.message : "Bölge silinemedi.");
    }
  }

  function queueAnswerSave(questionId: number, answerText: string) {
    const previousTimer = answerSaveTimers.current.get(questionId);
    if (previousTimer) window.clearTimeout(previousTimer);
    const timeoutId = window.setTimeout(() => {
      void window.courseBinder.saveExamAnswer(questionId, answerText)
        .then((detail: ExamDetail) => applyExamDetail(detail))
        .catch((error: Error) => onError(error.message));
      answerSaveTimers.current.delete(questionId);
    }, 500);
    answerSaveTimers.current.set(questionId, timeoutId);
  }

  async function startExam() {
    if (!examDetail || questions.length === 0 || isStartingExam) return;
    setIsStartingExam(true);
    try {
      const detail = await window.courseBinder.startExam(examDetail.exam.id) as ExamDetail;
      applyExamDetail(detail);
      setTimerNow(Date.now());
      onSuccess("Sınav başlatıldı.");
    } catch (error) {
      onError(error instanceof Error ? error.message : "Sınav başlatılamadı.");
    } finally {
      setIsStartingExam(false);
    }
  }

  async function finishExam() {
    if (!examDetail) return;
    if (!window.confirm("Sınavı bitirmek istediğine emin misin? Bitirdikten sonra çözümleri görebileceksin.")) return;
    try {
      const detail = await window.courseBinder.finishExam(examDetail.exam.id) as ExamDetail;
      applyExamDetail(detail);
      onSuccess("Sınav tamamlandı.");
    } catch (error) {
      onError(error instanceof Error ? error.message : "Sınav bitirilemedi.");
    }
  }

  async function openFormulary() {
    if (!examDetail?.formulary) return;
    try {
      const bytes = await window.courseBinder.readExamFormulary(examDetail.formulary.id) as ArrayBuffer;
      setFormularyBytes(bytes);
      setFormularyTitle(examDetail.formulary.original_file_name);
    } catch (error) {
      onError(error instanceof Error ? error.message : "Formulary açılamadı.");
    }
  }

  async function attachExistingFormulary(documentId: number) {
    if (!examDetail) return;
    try {
      const detail = await window.courseBinder.attachExamFormularyFromDocument(examDetail.exam.id, documentId) as ExamDetail;
      applyExamDetail(detail);
    } catch (error) {
      onError(error instanceof Error ? error.message : "Formulary eklenemedi.");
    }
  }

  async function uploadFormulary() {
    if (!examDetail) return;
    try {
      const detail = await window.courseBinder.importExamFormulary(examDetail.exam.id) as ExamDetail;
      applyExamDetail(detail);
    } catch (error) {
      onError(error instanceof Error ? error.message : "Formulary yüklenemedi.");
    }
  }

  async function clearFormulary() {
    if (!examDetail) return;
    if (!window.confirm("Bu formulary kaldırilsin mi?")) return;
    try {
      const detail = await window.courseBinder.clearExamFormulary(examDetail.exam.id) as ExamDetail;
      applyExamDetail(detail);
      onSuccess("Formulary kaldırıldı.");
    } catch (error) {
      onError(error instanceof Error ? error.message : "Formulary kaldırılamadı.");
    }
  }

  async function renameQuestion(question: ExamQuestion) {
    const nextTitle = window.prompt("Soru başlığı", question.title || "");
    if (nextTitle === null) return;
    try {
      const detail = await window.courseBinder.renameExamQuestion(question.id, nextTitle) as ExamDetail;
      applyExamDetail(detail);
    } catch (error) {
      onError(error instanceof Error ? error.message : "Soru adı güncellenemedi.");
    }
  }

  async function deleteExam(examId: number) {
    if (!window.confirm("Bu sınav silinsin mi?")) return;
    try {
      await window.courseBinder.deleteExam(examId);
      setExamDetail((current) => current?.exam.id === examId ? null : current);
      setSelectedExamId(null);
      await reloadExams();
      onSuccess("Sınav silindi.");
    } catch (error) {
      onError(error instanceof Error ? error.message : "Sınav silinemedi.");
    }
  }

  return (
    <section className="exam-mode">
      <div className="exam-shell">
        <aside className="exam-sidebar">
          <form className="exam-create-form" onSubmit={createExam}>
            <h3>Yeni sınav oluştur</h3>
            <label>
              Sınav adı
              <input value={newExamTitle} onChange={(event) => setNewExamTitle(event.target.value)} />
            </label>
            <label>
              Süre
              <input
                type="number"
                min="0"
                placeholder="Dakika"
                value={newExamDuration}
                onChange={(event) => setNewExamDuration(event.target.value)}
              />
            </label>
            <label>
              Açıklama
              <textarea value={newExamDescription} onChange={(event) => setNewExamDescription(event.target.value)} />
            </label>
            <label>
              Formulary PDF
              <select
                value={newExamFormularyDocumentId}
                onChange={(event) => setNewExamFormularyDocumentId(event.target.value === "none" ? "none" : Number(event.target.value))}
              >
                <option value="none">Yok</option>
                {allDocuments.map((document) => (
                  <option key={document.id} value={document.id}>{document.original_file_name}</option>
                ))}
              </select>
            </label>
            <button type="submit" className="primary" disabled={!newExamTitle.trim()}>Kaydet</button>
          </form>

          <div className="exam-list">
            {exams.map((exam) => (
              <button
                key={exam.id}
                type="button"
                className={selectedExamId === exam.id ? "exam-list-item active" : "exam-list-item"}
                onClick={() => setSelectedExamId(exam.id)}
              >
                <strong>{exam.title}</strong>
                <span>{exam.status === "draft" ? "Taslak" : exam.status === "in_progress" ? "Devam ediyor" : "Tamamlandı"}</span>
                <small>{formatDateTime(exam.updated_at)}</small>
              </button>
            ))}
            {exams.length === 0 && <p className="empty-state compact">Henüz sınav yok.</p>}
          </div>
        </aside>

        <div className="exam-main">
          {isLoadingExam && <div className="inline-state">Sınav verileri yükleniyor...</div>}
          {!examDetail && <div className="empty-state">Bir sınav seçin veya yeni sınav oluşturun.</div>}

          {examDetail?.exam.status === "draft" && (
            <div className="exam-editor">
              <div className="exam-editor-header">
                <div>
                  <h3>{examDetail.exam.title}</h3>
                  <p>{examDetail.exam.description || "Açıklama yok."}</p>
                </div>
                <div className="exam-editor-actions">
                  <button
                    type="button"
                    onClick={() => void startExam()}
                    className="primary"
                    disabled={questions.length === 0 || isStartingExam}
                    title={questions.length === 0 ? "Sınavı başlatmak için en az bir soru ekleyin." : undefined}
                  >
                    {isStartingExam ? "Başlatılıyor..." : "Sınavı başlat"}
                  </button>
                  <button type="button" onClick={() => void deleteExam(examDetail.exam.id)}>Sil</button>
                </div>
              </div>

              <div className="exam-meta-grid">
                <label>
                  Sınav adı
                  <input
                    value={examDetail.exam.title}
                    onChange={(event) => void updateExamMeta({ title: event.target.value })}
                  />
                </label>
                <label>
                  Süre
                  <input
                    type="number"
                    min="0"
                    value={examDetail.exam.duration_minutes ?? ""}
                    onChange={(event) => void updateExamMeta({ duration_minutes: event.target.value ? Number(event.target.value) : null })}
                  />
                </label>
                <label className="full-width">
                  Açıklama
                  <textarea
                    value={examDetail.exam.description || ""}
                    onChange={(event) => void updateExamMeta({ description: event.target.value })}
                  />
                </label>
              </div>

              <div className="exam-formulary-editor">
                <strong>Formulary PDF</strong>
                <div className="exam-formulary-actions">
                  <select defaultValue="" onChange={(event) => {
                    if (!event.target.value) return;
                    void attachExistingFormulary(Number(event.target.value));
                    event.currentTarget.value = "";
                  }}>
                    <option value="">Mevcut PDF seç</option>
                    {allDocuments.map((document) => (
                      <option key={document.id} value={document.id}>{document.original_file_name}</option>
                    ))}
                  </select>
                  <button type="button" onClick={() => void uploadFormulary()}>Formulary ekle</button>
                  {examDetail.formulary && <button type="button" onClick={() => void clearFormulary()}>Kaldır</button>}
                </div>
                <small>{examDetail.formulary?.original_file_name || "Formulary bağlı değil."}</small>
              </div>

              <div className="exam-editor-actions secondary">
                  <button type="button" className="primary" onClick={() => setPickerState({ isOpen: true, questionId: null })}>Soru ekle</button>
              </div>

              <section className="exam-question-source">
                <div className="exam-section-header">
                  <h4>Flag sorular</h4>
                  <span>{flagCandidates.length} aday</span>
                </div>
                <div className="exam-flag-candidate-list">
                  {flagCandidates.map((flag) => (
                    <article key={flag.id} className="exam-flag-candidate">
                      <div>
                        <strong>{flag.title || `${flag.topic_name} - Sayfa ${flag.page_number}`}</strong>
                        <small>{flag.original_file_name} · {flag.topic_name}</small>
                      </div>
                      <button type="button" onClick={() => void addFlagQuestion(flag.id)}>Soru ekle</button>
                    </article>
                  ))}
                </div>
              </section>

              <section className="exam-question-list">
                <div className="exam-section-header">
                  <h4>Sorular</h4>
                  <span>{questions.length} soru</span>
                </div>
                {questions.map((question) => (
                  <article key={question.id} className="exam-question-card">
                    <div className="exam-question-card-header">
                      <div>
                        <strong>{question.title || `Soru ${question.sort_order}`}</strong>
                        <small>{question.regions.length} bölge</small>
                      </div>
                      <div className="exam-question-card-actions">
                        <button type="button" onClick={() => void renameQuestion(question)}>Yeniden adlandır</button>
                        <button type="button" onClick={() => setPickerState({ isOpen: true, questionId: question.id })}>Bölge ekle</button>
                        <button type="button" onClick={() => void deleteQuestion(question.id)}>Sil</button>
                      </div>
                    </div>
                    <div className="exam-question-region-list">
                      {question.regions.map((region) => (
                        <div key={region.id} className="exam-question-region-item">
                          <ExamRegionPreview region={region} alt={question.title || "Soru bölgesi"} />
                          <div className="exam-question-region-meta">
                            <span>{region.original_file_name} · Sayfa {region.page_number}</span>
                            <button type="button" onClick={() => void deleteRegion(region.id)}>Bölgeyi sil</button>
                          </div>
                        </div>
                      ))}
                      {question.regions.length === 0 && <p className="empty-state compact">Henüz bölge yok.</p>}
                    </div>
                  </article>
                ))}
                {questions.length === 0 && <p className="empty-state compact">Sınava henüz soru eklenmedi.</p>}
              </section>
            </div>
          )}

          {examDetail?.exam.status === "in_progress" && activeQuestion && (
            <div className="exam-taking">
              <div className="exam-taking-toolbar">
                <div>
                  <h3>{examDetail.exam.title}</h3>
                  <small>{timerState?.label}: {timerState?.value}</small>
                  {timerState?.expired && <strong className="timer-expired">Süre doldu</strong>}
                </div>
                <div className="exam-taking-actions">
                  {examDetail.formulary && <button type="button" onClick={() => void openFormulary()}>Formulary aç</button>}
                  <button type="button" className="primary" onClick={() => void finishExam()}>Sınavı bitir</button>
                </div>
              </div>
              <div className="exam-taking-body">
                <div className="exam-question-paper">
                  <div className="exam-question-paper-header">
                    <strong>{activeQuestion.title || `Soru ${activeQuestion.sort_order}`}</strong>
                    <span>Soru {activeQuestionIndex + 1} / {questions.length}</span>
                  </div>
                  <div className="exam-question-paper-regions">
                    {activeQuestion.regions.map((region) => (
                      <ExamRegionPreview key={region.id} region={region} alt={activeQuestion.title || "Soru"} className="large" />
                    ))}
                  </div>
                  <div className="exam-solution-locked">Çözümler sınav bitince açılır.</div>
                </div>
                <div className="exam-answer-panel">
                  <label>
                    Cevabım / Notlarım
                    <textarea
                      value={answerDrafts[activeQuestion.id] ?? activeQuestion.answerText}
                      onChange={(event) => {
                        const nextValue = event.target.value;
                        setAnswerDrafts((current) => ({ ...current, [activeQuestion.id]: nextValue }));
                        queueAnswerSave(activeQuestion.id, nextValue);
                      }}
                    />
                  </label>
                </div>
              </div>
              <div className="exam-nav">
                <button type="button" disabled={activeQuestionIndex <= 0} onClick={() => setActiveQuestionIndex((current) => Math.max(0, current - 1))}>
                  Önceki soru
                </button>
                <span>Soru {activeQuestionIndex + 1} / {questions.length}</span>
                <button
                  type="button"
                  disabled={activeQuestionIndex >= questions.length - 1}
                  onClick={() => setActiveQuestionIndex((current) => Math.min(questions.length - 1, current + 1))}
                >
                  Sonraki soru
                </button>
              </div>
            </div>
          )}

          {examDetail?.exam.status === "completed" && activeQuestion && (
            <div className="exam-review">
              <div className="exam-review-summary">
                <h3>Sınav özeti</h3>
                <div className="exam-summary-grid">
                  <span>Sınav başlığı</span>
                  <strong>{examDetail.exam.title}</strong>
                  <span>Tarih</span>
                  <strong>{formatDateTime(examDetail.exam.completed_at || examDetail.exam.updated_at)}</strong>
                  <span>Süre</span>
                  <strong>{timerState ? formatClock(timerState.elapsedSeconds) : "-"}</strong>
                  <span>Soru sayısı</span>
                  <strong>{questions.length}</strong>
                  <span>Not girilen soru</span>
                  <strong>{answerNoteCount}</strong>
                  <span>Çözümü olan soru</span>
                  <strong>{solutionAvailableCount}</strong>
                </div>
              </div>
              <div className="exam-taking-toolbar">
                <div>
                  <h3>{examDetail.exam.title}</h3>
                  <small>Sınav tamamlandı</small>
                </div>
                <div className="exam-taking-actions">
                  {examDetail.formulary && <button type="button" onClick={() => void openFormulary()}>Formulary aç</button>}
                </div>
              </div>
              <div className="exam-taking-body review">
                <div className="exam-question-paper">
                  <div className="exam-question-paper-header">
                    <strong>{activeQuestion.title || `Soru ${activeQuestion.sort_order}`}</strong>
                    <span>Soru {activeQuestionIndex + 1} / {questions.length}</span>
                  </div>
                  <div className="exam-question-paper-regions">
                    {activeQuestion.regions.map((region) => (
                      <ExamRegionPreview key={region.id} region={region} alt={activeQuestion.title || "Soru"} className="large" />
                    ))}
                  </div>
                  <div className="exam-answer-review">
                    <strong>Cevabım / Notlarım</strong>
                    <p>{activeQuestion.answerText || "Not girilmedi."}</p>
                  </div>
                </div>
                <div className="exam-review-side">
                  <button
                    type="button"
                    className="primary"
                    onClick={() => setShowSolutions((current) => ({ ...current, [activeQuestion.id]: !current[activeQuestion.id] }))}
                  >
                    {showSolutions[activeQuestion.id] ? "Çözümü gizle" : "Çözümü göster"}
                  </button>
                  {showSolutions[activeQuestion.id] && (
                    <ExamSolutionsPanel linkedFlagId={activeQuestion.linked_flag_id} onError={onError} />
                  )}
                </div>
              </div>
              <div className="exam-nav">
                <button type="button" disabled={activeQuestionIndex <= 0} onClick={() => setActiveQuestionIndex((current) => Math.max(0, current - 1))}>
                  Önceki soru
                </button>
                <span>Soru {activeQuestionIndex + 1} / {questions.length}</span>
                <button
                  type="button"
                  disabled={activeQuestionIndex >= questions.length - 1}
                  onClick={() => setActiveQuestionIndex((current) => Math.min(questions.length - 1, current + 1))}
                >
                  Sonraki soru
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {pickerState.isOpen && examDetail?.exam.status === "draft" && (
        <PdfRegionPickerModal
          documents={allDocuments}
          questions={examDetail.questions}
          initialQuestionId={pickerState.questionId}
          onClose={() => setPickerState({ isOpen: false, questionId: null })}
          onCreateQuestion={createQuestionWithRegion}
          onAddToQuestion={addRegionToQuestion}
        />
      )}
      {formularyBytes && (
        <ReadonlyPdfModal
          title={formularyTitle}
          pdfBytes={formularyBytes}
          onClose={() => setFormularyBytes(null)}
        />
      )}
    </section>
  );
}
