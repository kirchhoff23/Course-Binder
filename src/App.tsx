import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import type { PDFDocumentProxy } from "pdfjs-dist";
import type {
  AudioNoteRecord,
  Course,
  CreateStudyPlanEntryInput,
  CourseSection,
  DocumentRecord,
  FlagDetail,
  FlagRecord,
  QuestionWorkspaceSolutionFlag,
  ReviewFlag,
  SummaryPdfExportPage,
  SolutionEntry,
  SolutionTarget,
  StudyPlanEntry,
  StudyPlanIntensity,
  TodoGroup,
  TodoItem,
  Topic
} from "./shared/types";
import { getFlagPreviewSrc, loadPdfJsModule, type PreviewableFlag } from "./utils/pdfPreview";
import { getExamCountdown } from "./utils/examCountdown";
import { ExamMode } from "./examMode";
import { FileLibrary } from "./fileLibrary";
import "./styles.css";

const sections: Array<{ id: CourseSection; label: string }> = [
  { id: "lecture", label: "Lecture" },
  { id: "exercise", label: "Exercise" },
  { id: "exam_prep", label: "Exam Prep" }
];

const sectionLabels: Record<CourseSection, string> = {
  lecture: "Lecture",
  exercise: "Exercise",
  exam_prep: "Exam Prep"
};

type PendingSelection = {
  x: number;
  y: number;
  width: number;
  height: number;
};

type PlannerDisplayMode = "month" | "expanded";
type AppViewMode = "documents" | "review" | "planner" | "exams" | "library";
type ThemeMode = "light" | "dark";
type SidebarSectionKey = "quickActions" | "courses";
type ToastState = { type: "error" | "success"; message: string } | null;
type PlannerDragItem =
  | { entryType: "study"; courseId: number }
  | { entryType: "rest" };

const weekdayLabels = ["Pzt", "Sal", "Car", "Per", "Cum", "Cmt", "Paz"];
const MIN_ZOOM_PERCENT = 25;
const MAX_ZOOM_PERCENT = 800;
const ZOOM_STEP = 10;

function startOfMonth(date: Date) {
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

function addMonths(date: Date, amount: number) {
  return new Date(date.getFullYear(), date.getMonth() + amount, 1);
}

function toPlannerDate(value: Date) {
  const year = value.getFullYear();
  const month = String(value.getMonth() + 1).padStart(2, "0");
  const day = String(value.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function parsePlannerDate(value: string) {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year, (month || 1) - 1, day || 1);
}

function sameCalendarDay(left: Date, right: Date) {
  return (
    left.getFullYear() === right.getFullYear() &&
    left.getMonth() === right.getMonth() &&
    left.getDate() === right.getDate()
  );
}

function buildMonthGrid(monthDate: Date) {
  const firstDay = startOfMonth(monthDate);
  const startOffset = (firstDay.getDay() + 6) % 7;
  const gridStart = new Date(firstDay);
  gridStart.setDate(firstDay.getDate() - startOffset);

  return Array.from({ length: 42 }, (_, index) => {
    const cellDate = new Date(gridStart);
    cellDate.setDate(gridStart.getDate() + index);
    return {
      date: cellDate,
      isoDate: toPlannerDate(cellDate),
      isCurrentMonth: cellDate.getMonth() === monthDate.getMonth()
    };
  });
}

function monthRangeFromDates(startDate: Date, endDate: Date) {
  const alignedStart = new Date(startDate);
  alignedStart.setHours(0, 0, 0, 0);
  const alignedEnd = new Date(endDate);
  alignedEnd.setHours(0, 0, 0, 0);

  const startOffset = (alignedStart.getDay() + 6) % 7;
  const firstCell = new Date(alignedStart);
  firstCell.setDate(alignedStart.getDate() - startOffset);

  const endOffset = 6 - ((alignedEnd.getDay() + 6) % 7);
  const lastCell = new Date(alignedEnd);
  lastCell.setDate(alignedEnd.getDate() + endOffset);

  const cells: Array<{ date: Date; isoDate: string; inRange: boolean; isRangeStart: boolean; isRangeEnd: boolean }> = [];
  for (let current = new Date(firstCell); current <= lastCell; current.setDate(current.getDate() + 1)) {
    const cellDate = new Date(current);
    cells.push({
      date: cellDate,
      isoDate: toPlannerDate(cellDate),
      inRange: cellDate >= alignedStart && cellDate <= alignedEnd,
      isRangeStart: sameCalendarDay(cellDate, alignedStart),
      isRangeEnd: sameCalendarDay(cellDate, alignedEnd)
    });
  }
  return cells;
}

function monthLabel(value: Date) {
  return new Intl.DateTimeFormat("tr-TR", { month: "long", year: "numeric" }).format(value);
}

function shortCourseLabel(name: string) {
  const trimmed = name.trim();
  if (!trimmed) return "Ders";
  const words = trimmed.split(/\s+/).filter(Boolean);
  if (words.length === 1) return words[0].slice(0, 10);
  return words.slice(0, 2).map((word) => word[0]?.toUpperCase() ?? "").join("");
}

function clampZoomPercent(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

function parseZoomInput(value: string, min: number, max: number) {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isFinite(parsed)) return null;
  return clampZoomPercent(parsed, min, max);
}

function ZoomPercentControl({
  zoomPercent,
  onChange,
  minZoomPercent = MIN_ZOOM_PERCENT,
  maxZoomPercent = MAX_ZOOM_PERCENT
}: {
  zoomPercent: number;
  onChange: React.Dispatch<React.SetStateAction<number>> | ((nextZoom: number) => void);
  minZoomPercent?: number;
  maxZoomPercent?: number;
}) {
  const [inputValue, setInputValue] = useState(String(zoomPercent));

  useEffect(() => {
    setInputValue(String(zoomPercent));
  }, [zoomPercent]);

  function applyZoom(nextZoom: number) {
    onChange(clampZoomPercent(nextZoom, minZoomPercent, maxZoomPercent));
  }

  function commitValue(rawValue: string) {
    const nextZoom = parseZoomInput(rawValue, minZoomPercent, maxZoomPercent);
    if (nextZoom === null) {
      setInputValue(String(zoomPercent));
      return;
    }
    applyZoom(nextZoom);
    setInputValue(String(nextZoom));
  }

  return (
    <label className="zoom-input-field">
      <input
        type="number"
        min={minZoomPercent}
        max={maxZoomPercent}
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
  );
}

function Breadcrumbs({ items }: { items: string[] }) {
  return (
    <div className="breadcrumbs" aria-label="breadcrumb">
      {items.map((item, index) => (
        <React.Fragment key={`${item}-${index}`}>
          {index > 0 && <span className="breadcrumbs-separator">›</span>}
          <span className={index === items.length - 1 ? "breadcrumbs-item current" : "breadcrumbs-item"}>{item}</span>
        </React.Fragment>
      ))}
    </div>
  );
}

function SectionToggle({
  title,
  isOpen,
  onToggle,
  children,
  action
}: {
  title: string;
  isOpen: boolean;
  onToggle: () => void;
  children: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <section className={isOpen ? "collapsible-section open" : "collapsible-section"}>
      <div className="collapsible-section-header">
        <h3>{title}</h3>
        <div className="collapsible-section-actions">
          {action}
          <button type="button" className="ghost-button" onClick={onToggle}>
            {isOpen ? "Daralt" : "Genişlet"}
          </button>
        </div>
      </div>
      {isOpen && <div className="collapsible-section-body">{children}</div>}
    </section>
  );
}

function getPlannedStudyDays(courseId: number, examDatetime: string | null, entries: StudyPlanEntry[], today: Date) {
  if (!examDatetime) return null;
  const examDate = new Date(examDatetime);
  if (!Number.isFinite(examDate.getTime())) return null;
  const todayIso = toPlannerDate(today);
  const examIso = toPlannerDate(examDate);
  return entries
    .filter(
      (entry) =>
        entry.entry_type === "study" &&
        entry.course_id === courseId &&
        entry.date >= todayIso &&
        entry.date <= examIso
    )
    .reduce((total, entry) => total + (entry.intensity === "half_day" ? 0.5 : 1), 0);
}

function getInitialTheme(): ThemeMode {
  if (typeof window === "undefined") return "light";
  const saved = window.localStorage.getItem("coursebinder-theme");
  if (saved === "light" || saved === "dark") return saved;
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

const preferredAudioInputDeviceSettingKey = "preferredAudioInputDeviceId";

function dateLabel(value: string) {
  return new Date(value).toLocaleDateString();
}

function toLocalDateParts(value: string | null) {
  if (!value) return "";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  const offsetDate = new Date(date.getTime() - date.getTimezoneOffset() * 60 * 1000);
  return offsetDate.toISOString().slice(0, 10);
}

function toLocalTimeParts(value: string | null) {
  if (!value) return "";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  const offsetDate = new Date(date.getTime() - date.getTimezoneOffset() * 60 * 1000);
  return offsetDate.toISOString().slice(11, 16);
}

function fromLocalDateTimeParts(dateValue: string, timeValue: string) {
  if (!dateValue && !timeValue) return null;
  if (!dateValue || !timeValue) return undefined;
  const value = `${dateValue}T${timeValue}:00`;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return null;
  return value;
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

function App() {
  if (!("courseBinder" in window)) {
    return (
      <div className="browser-warning">
        <h1>CourseBinder</h1>
        <p>Veritabanı işlemleri için lütfen Electron uygulama penceresini kullanın.</p>
      </div>
    );
  }

  const [courses, setCourses] = useState<Course[]>([]);
  const [courseName, setCourseName] = useState("");
  const [selectedCourse, setSelectedCourse] = useState<Course | null>(null);
  const [activeSection, setActiveSection] = useState<CourseSection>("lecture");
  const [documents, setDocuments] = useState<DocumentRecord[]>([]);
  const [activeDocument, setActiveDocument] = useState<DocumentRecord | null>(null);
  const [topics, setTopics] = useState<Topic[]>([]);
  const [flags, setFlags] = useState<FlagRecord[]>([]);
  const [selectedFlag, setSelectedFlag] = useState<FlagDetail | null>(null);
  const [questionWorkspaceFlag, setQuestionWorkspaceFlag] = useState<ReviewFlag | null>(null);
  const [viewMode, setViewMode] = useState<AppViewMode>("documents");
  const [settingsCourse, setSettingsCourse] = useState<Course | null>(null);
  const [studyPlanEntries, setStudyPlanEntries] = useState<StudyPlanEntry[]>([]);
  const [audioNotes, setAudioNotes] = useState<AudioNoteRecord[]>([]);
  const [todoGroups, setTodoGroups] = useState<TodoGroup[]>([]);
  const [todoItems, setTodoItems] = useState<TodoItem[]>([]);
  const [plannerMonth, setPlannerMonth] = useState(() => startOfMonth(new Date()));
  const [plannerDisplayMode, setPlannerDisplayMode] = useState<PlannerDisplayMode>("month");
  const [plannerIntensity, setPlannerIntensity] = useState<StudyPlanIntensity>("full_day");
  const [themeMode, setThemeMode] = useState<ThemeMode>(() => getInitialTheme());
  const [appSettingsOpen, setAppSettingsOpen] = useState(false);
  const [preferredAudioInputDeviceId, setPreferredAudioInputDeviceId] = useState<string | null>(null);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [isFocusMode, setIsFocusMode] = useState(false);
  const [sidebarSections, setSidebarSections] = useState<Record<SidebarSectionKey, boolean>>({
    quickActions: true,
    courses: true
  });
  const [isDocumentsPanelOpen, setIsDocumentsPanelOpen] = useState(true);
  const [isFlagDetailOpen, setIsFlagDetailOpen] = useState(true);
  const [storageNote, setStorageNote] = useState("");
  const [toast, setToast] = useState<ToastState>(null);

  function showError(message: string) {
    setToast({ type: "error", message });
  }

  function showSuccess(message: string) {
    setToast({ type: "success", message });
  }

  const loadCourses = useCallback(async () => {
    const loaded = (await window.courseBinder.listCourses()) as Course[];
    setCourses(loaded);
    setSelectedCourse((current) =>
      current ? loaded.find((course) => course.id === current.id) ?? loaded[0] ?? null : loaded[0] ?? null
    );
    setSettingsCourse((current) =>
      current ? loaded.find((course) => course.id === current.id) ?? current : null
    );
  }, []);

  const loadTopics = useCallback(async (courseId: number) => {
    setTopics(await window.courseBinder.listTopics(courseId));
  }, []);

  const loadStudyPlanEntries = useCallback(async () => {
    setStudyPlanEntries(await window.courseBinder.listStudyPlanEntries());
  }, []);

  const loadAudioNotes = useCallback(async () => {
    setAudioNotes(await window.courseBinder.listAudioNotes());
  }, []);

  const loadTodos = useCallback(async () => {
    const [groups, items] = await Promise.all([
      window.courseBinder.listTodoGroups(),
      window.courseBinder.listTodoItems()
    ]);
    setTodoGroups(groups);
    setTodoItems(items);
  }, []);

  const loadSettings = useCallback(async () => {
    setPreferredAudioInputDeviceId(await window.courseBinder.getSetting(preferredAudioInputDeviceSettingKey));
  }, []);

  const loadDocuments = useCallback(async (courseId: number, section: CourseSection) => {
    const loaded = await window.courseBinder.listDocuments(courseId, section);
    setDocuments(loaded);
    setActiveDocument((current) =>
      current?.course_id === courseId && current.section_type === section ? current : loaded[0] ?? null
    );
  }, []);

  useEffect(() => {
    void loadCourses();
    void loadStudyPlanEntries();
    void loadAudioNotes();
    void loadTodos();
    void loadSettings();
    window.courseBinder.getStorageInfo().then((info) => {
      setStorageNote(`Veritabanı: ${info.databasePath}`);
    });
  }, [loadAudioNotes, loadCourses, loadSettings, loadStudyPlanEntries, loadTodos]);

  useEffect(() => {
    if (!selectedCourse) return;
    void loadTopics(selectedCourse.id);
    void loadDocuments(selectedCourse.id, activeSection);
    setSelectedFlag(null);
  }, [activeSection, loadDocuments, loadTopics, selectedCourse]);

  useEffect(() => {
    document.documentElement.dataset.theme = themeMode;
    window.localStorage.setItem("coursebinder-theme", themeMode);
  }, [themeMode]);

  async function createCourse(event: React.FormEvent) {
    event.preventDefault();
    if (!courseName.trim()) return;
    const created = await window.courseBinder.createCourse(courseName);
    setCourseName("");
    await loadCourses();
    setSelectedCourse(created);
    showSuccess("Ders oluşturuldu.");
  }

  async function importPdf() {
    if (!selectedCourse) return;
    const imported = await window.courseBinder.importPdf(selectedCourse.id, activeSection);
    if (imported) {
      await loadDocuments(selectedCourse.id, activeSection);
      setActiveDocument(imported);
      showSuccess("PDF yüklendi.");
    }
  }

  async function openFlagDetail(flagId: number) {
    const detail = await window.courseBinder.getFlagDetail(flagId);
    setSelectedFlag(detail);
  }

  async function refreshFlagsForPage(documentId: number, pageNumber: number) {
    setFlags(await window.courseBinder.listFlagsForPage(documentId, pageNumber));
  }

  async function deleteFlag(flagId: number, documentId: number, pageNumber: number) {
    await window.courseBinder.deleteFlag(flagId);
    setSelectedFlag((current) => (current?.id === flagId ? null : current));
    setQuestionWorkspaceFlag((current) => (current?.id === flagId ? null : current));
    await refreshFlagsForPage(documentId, pageNumber);
  }

  async function deleteDocument(documentToDelete: DocumentRecord) {
    if (!selectedCourse) return;
    if (!window.confirm(`"${documentToDelete.original_file_name}" silinsin mi? Bu PDF'ye bağlı flagler ve ilişkili sınav bölgeleri de kaldırılacaktır.`)) {
      return;
    }

    await window.courseBinder.deleteDocument(documentToDelete.id);
    setSelectedFlag((current) => (current?.document_id === documentToDelete.id ? null : current));
    setQuestionWorkspaceFlag((current) => (current?.document_id === documentToDelete.id ? null : current));
    setFlags((current) => current.filter((flag) => flag.document_id !== documentToDelete.id));
    await loadDocuments(selectedCourse.id, activeSection);
    showSuccess("PDF silindi.");
  }

  async function saveCourseExam(courseId: number, examDatetime: string | null) {
    const updated = await window.courseBinder.updateCourseExam(courseId, examDatetime);
    if (!updated) throw new Error("Ders bulunamadı.");
    setCourses((current) => current.map((course) => (course.id === updated.id ? updated : course)));
    setSelectedCourse((current) => (current?.id === updated.id ? updated : current));
    await loadCourses();
    setSettingsCourse(null);
    showSuccess("Ders ayarları kaydedildi.");
  }

  const currentPageTitle = questionWorkspaceFlag
    ? "Soru Ekranı"
    : viewMode === "planner"
      ? "Çalışma Planı"
      : viewMode === "exams"
        ? "Sınav"
        : viewMode === "library"
          ? "Dosya Kütüphanesi"
        : viewMode === "review"
          ? "Review List"
          : "PDFs";

  const breadcrumbItems = [
    "CourseBinder",
    selectedCourse?.name ?? "Dersler",
    currentPageTitle,
    questionWorkspaceFlag
      ? questionWorkspaceFlag.title || `${sectionLabels[questionWorkspaceFlag.section_type]} flag`
      : undefined
  ].filter(Boolean) as string[];

  function toggleSidebarSection(section: SidebarSectionKey) {
    setSidebarSections((current) => ({ ...current, [section]: !current[section] }));
  }

  return (
    <div className={[
      "app-shell",
      isSidebarCollapsed || isFocusMode ? "sidebar-collapsed" : "",
      isFocusMode ? "focus-mode" : ""
    ].filter(Boolean).join(" ")}>
      <aside className="sidebar">
        <div className="sidebar-brand">
          <div>
            <h1>CourseBinder</h1>
            <p className="sidebar-subtitle">Masaustu calisma alani</p>
          </div>
          <button type="button" className="ghost-button" onClick={() => setIsSidebarCollapsed(true)}>
            Kapat
          </button>
        </div>
        <SectionToggle title="Gezinme" isOpen={sidebarSections.quickActions} onToggle={() => toggleSidebarSection("quickActions")}>
          <form className="new-course" onSubmit={createCourse}>
            <input
              value={courseName}
              onChange={(event) => setCourseName(event.target.value)}
              placeholder="Yeni ders adı"
            />
            <button type="submit">Ders oluştur</button>
          </form>
          <nav className="sidebar-nav">
            <button className={viewMode === "documents" ? "active" : ""} onClick={() => setViewMode("documents")}>
              PDFs
            </button>
            <button className={viewMode === "review" ? "active" : ""} onClick={() => setViewMode("review")}>
              Review List
            </button>
            <button className={viewMode === "planner" ? "active" : ""} onClick={() => setViewMode("planner")}>
              Çalışma Planı
            </button>
            <button className={viewMode === "exams" ? "active" : ""} onClick={() => setViewMode("exams")}>
              Sınav
            </button>
            <button className={viewMode === "library" ? "active" : ""} onClick={() => setViewMode("library")}>
              Dosya Kütüphanesi
            </button>
            <button onClick={() => setAppSettingsOpen(true)}>Ayarlar</button>
            <button onClick={() => setThemeMode((current) => (current === "light" ? "dark" : "light"))}>
              {themeMode === "light" ? "Koyu mod" : "Açık mod"}
            </button>
          </nav>
        </SectionToggle>
        <SectionToggle
          title="Dersler"
          isOpen={sidebarSections.courses}
          onToggle={() => toggleSidebarSection("courses")}
          action={<span className="section-counter">{courses.length}</span>}
        >
          <div className="course-list">
            {courses.map((course) => (
              <div
                className={course.id === selectedCourse?.id ? "course-item active" : "course-item"}
                key={course.id}
              >
                <button
                  className="course-open"
                  onClick={() => {
                    setSelectedCourse(course);
                    setViewMode("documents");
                    setActiveDocument(null);
                    setQuestionWorkspaceFlag(null);
                  }}
                >
                  <strong>{course.name}</strong>
                  <span>{dateLabel(course.created_at)}</span>
                  {course.exam_datetime && <CourseMiniCountdown examDatetime={course.exam_datetime} />}
                </button>
                <button
                  className="course-settings"
                  aria-label={`${course.name} Ders Ayarları`}
                  title="Ders Ayarları"
                  onClick={(event) => {
                    event.stopPropagation();
                    setSettingsCourse(course);
                  }}
                >
                  ⚙
                </button>
              </div>
            ))}
            {courses.length === 0 && <p className="empty">Henüz ders yok. Soldan yeni ders oluşturun.</p>}
          </div>
        </SectionToggle>
        <small>{storageNote}</small>
      </aside>

      <main className="main-area">
        {selectedCourse || viewMode === "planner" || viewMode === "library" ? (
          <>
            {!questionWorkspaceFlag && (
              <header className={isFocusMode ? "topbar compact" : "topbar"}>
                <div className={isFocusMode ? "topbar-heading compact" : "topbar-heading"}>
                  <Breadcrumbs items={breadcrumbItems} />
                  <div className="topbar-title-row">
                    <div className={isFocusMode ? "topbar-course-meta compact" : "topbar-course-meta"}>
                      <h2>{selectedCourse?.name ?? (viewMode === "library" ? "Dosya Kütüphanesi" : "Çalışma Planı")}</h2>
                      <span>
                        {viewMode === "planner"
                          ? "Tum dersler icin calisma planlamasi"
                          : selectedCourse
                            ? `Olusturulma ${dateLabel(selectedCourse.created_at)}`
                            : ""}
                      </span>
                    </div>
                    <nav className="mode-tabs">
                      <button className={viewMode === "documents" ? "active" : ""} onClick={() => setViewMode("documents")}>
                        PDFs
                      </button>
                      <button className={viewMode === "review" ? "active" : ""} onClick={() => setViewMode("review")}>
                        Review List
                      </button>
                      <button className={viewMode === "planner" ? "active" : ""} onClick={() => setViewMode("planner")}>
                        Çalışma Planı
                      </button>
                      <button className={viewMode === "exams" ? "active" : ""} onClick={() => setViewMode("exams")}>
                        Sınav
                      </button>
                      <button className={viewMode === "library" ? "active" : ""} onClick={() => setViewMode("library")}>
                        Dosya Kütüphanesi
                      </button>
                    </nav>
                  </div>
                </div>
                <div className="topbar-actions">
                  {(isSidebarCollapsed || isFocusMode) && (
                    <button type="button" className="ghost-button" onClick={() => { setIsSidebarCollapsed(false); setIsFocusMode(false); }}>
                      Aç
                    </button>
                  )}
                  <button type="button" className={isFocusMode ? "primary" : ""} onClick={() => setIsFocusMode((current) => !current)}>
                    {isFocusMode ? "Odak modundan çık" : "Odak modu"}
                  </button>
                  <button type="button" className="ghost-button" onClick={() => setIsSidebarCollapsed((current) => !current)}>
                    {isSidebarCollapsed ? "Geniş ekran" : "Normal görünüm"}
                  </button>
                </div>
              </header>
            )}
            {!questionWorkspaceFlag && selectedCourse && !isFocusMode && (
              <ExamCountdownCard
                course={selectedCourse}
                studyPlanEntries={studyPlanEntries}
              />
            )}

            {questionWorkspaceFlag && selectedCourse ? (
              <QuestionWorkspace
                flag={questionWorkspaceFlag}
                onBack={() => setQuestionWorkspaceFlag(null)}
                onError={setError}
              />
            ) : viewMode === "documents" && selectedCourse ? (
              <>
                <div className="section-tabs">
                  {sections.map((section) => (
                    <button
                      key={section.id}
                      className={activeSection === section.id ? "active" : ""}
                      onClick={() => setActiveSection(section.id)}
                    >
                      {section.label}
                    </button>
                  ))}
                </div>
                <div className={[
                  "workspace",
                  isFocusMode ? "focus-mode" : "",
                  !isDocumentsPanelOpen ? "documents-collapsed" : "",
                  !isFlagDetailOpen ? "details-collapsed" : ""
                ].filter(Boolean).join(" ")}>
                  <section className={isDocumentsPanelOpen ? "documents-panel" : "documents-panel collapsed"}>
                    <div className="panel-toolbar">
                      <strong>PDF listesi</strong>
                      <button type="button" className="ghost-button" onClick={() => setIsDocumentsPanelOpen((current) => !current)}>
                        {isDocumentsPanelOpen ? "Daralt" : "Aç"}
                      </button>
                    </div>
                    {isDocumentsPanelOpen && (
                      <>
                        <button className="primary" onClick={importPdf}>
                          PDF yükle
                        </button>
                        {documents.map((document) => (
                          <div
                            key={document.id}
                            className={activeDocument?.id === document.id ? "document-card active" : "document-card"}
                          >
                            <button
                              className={activeDocument?.id === document.id ? "document-item active" : "document-item"}
                              onClick={() => {
                                setActiveDocument(document);
                                setSelectedFlag(null);
                              }}
                            >
                              <strong>{document.original_file_name}</strong>
                              <span>{dateLabel(document.created_at)}</span>
                            </button>
                            <button
                              type="button"
                              className="document-delete-button"
                              aria-label={`${document.original_file_name} sil`}
                              title="PDF sil"
                              onClick={(event) => {
                                event.stopPropagation();
                                void deleteDocument(document).catch((error) => {
                                  showError(error instanceof Error ? error.message : "PDF silinemedi.");
                                });
                              }}
                            >
                              ×
                            </button>
                          </div>
                        ))}
                        {documents.length === 0 && <p className="empty">Bu bölümde henüz PDF yok. Önce PDF yükleyin.</p>}
                      </>
                    )}
                  </section>
                  <section className="viewer-panel">
                    {activeDocument ? (
                      <PdfViewer
                        course={selectedCourse}
                        document={activeDocument}
                        topics={topics}
                        flags={flags}
                        setError={showError}
                        onSuccess={showSuccess}
                        onTopicsChanged={() => loadTopics(selectedCourse.id)}
                        onFlagsChanged={refreshFlagsForPage}
                        onFlagClick={openFlagDetail}
                        onDeleteFlag={deleteFlag}
                        onOpenReviewList={() => setViewMode("review")}
                        onOpenFileLibrary={() => setViewMode("library")}
                      />
                    ) : (
                      <div className="empty-state">Başlamak için bir PDF seçin veya bu bölüme yeni bir PDF yükleyin.</div>
                    )}
                  </section>
                  <FlagDetailPanel
                    flag={selectedFlag}
                    isOpen={isFlagDetailOpen}
                    onToggle={() => setIsFlagDetailOpen((current) => !current)}
                    onSaved={(flagId) => openFlagDetail(flagId)}
                    onError={showError}
                    onSuccess={showSuccess}
                  />
                </div>
              </>
            ) : viewMode === "review" && selectedCourse ? (
              <ReviewList
                course={selectedCourse}
                topics={topics}
                audioNotes={audioNotes}
                preferredAudioInputDeviceId={preferredAudioInputDeviceId}
                onAudioNotesChanged={loadAudioNotes}
                onOpenQuestionWorkspace={setQuestionWorkspaceFlag}
                onError={showError}
                onSuccess={showSuccess}
              />
            ) : viewMode === "exams" && selectedCourse ? (
              <ExamMode
                course={selectedCourse}
                onError={showError}
                onSuccess={showSuccess}
              />
            ) : viewMode === "library" ? (
              <FileLibrary onError={showError} onSuccess={showSuccess} />
            ) : (
              <StudyPlanner
                courses={courses}
                entries={studyPlanEntries}
                todoGroups={todoGroups}
                todoItems={todoItems}
                displayMode={plannerDisplayMode}
                selectedIntensity={plannerIntensity}
                visibleMonth={plannerMonth}
                onChangeDisplayMode={setPlannerDisplayMode}
                onChangeIntensity={setPlannerIntensity}
                onChangeMonth={setPlannerMonth}
                onEntriesChanged={loadStudyPlanEntries}
                onTodosChanged={loadTodos}
                onError={showError}
                onSuccess={showSuccess}
              />
            )}
          </>
        ) : (
          <div className="empty-state">Henüz ders seçili değil. Önce bir ders oluşturun, ardından Lecture, Exercise veya Exam Prep PDF'leri ekleyin.</div>
        )}
        {toast && (
          <div className={toast.type === "success" ? "toast success" : "toast"} onClick={() => setToast(null)}>
            {toast.message}
          </div>
        )}
        {settingsCourse && (
          <CourseSettingsModal
            course={settingsCourse}
            onCancel={() => setSettingsCourse(null)}
            onSave={saveCourseExam}
          />
        )}
        {appSettingsOpen && (
          <AppSettingsModal
            initialDeviceId={preferredAudioInputDeviceId}
            onCancel={() => setAppSettingsOpen(false)}
            onSave={async (deviceId) => {
              await window.courseBinder.setSetting(preferredAudioInputDeviceSettingKey, deviceId);
              setPreferredAudioInputDeviceId(deviceId);
              setAppSettingsOpen(false);
              showSuccess("Ayarlar kaydedildi.");
            }}
          />
        )}
      </main>
    </div>
  );
}

function CourseMiniCountdown({ examDatetime }: { examDatetime: string }) {
  const countdown = getExamCountdown(examDatetime, new Date());
  if (countdown.isPast) return <span className="mini-countdown">Sınav tarihi geçti</span>;
  return <span className="mini-countdown">{countdown.approximateWeeks.toFixed(1)} hafta kaldı</span>;
}

function ExamCountdownCard({
  course,
  studyPlanEntries
}: {
  course: Course;
  studyPlanEntries: StudyPlanEntry[];
}) {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const interval = window.setInterval(() => setNow(new Date()), 60 * 1000);
    return () => window.clearInterval(interval);
  }, []);

  if (!course.exam_datetime) {
    return (
      <section className="countdown-card">
        <h3>Sınava kalan süre</h3>
        <p>Sınav tarihi girilmedi</p>
        <p>Planlanan çalışma günü hesabı için sınav tarihi girilmeli</p>
      </section>
    );
  }

  const countdown = getExamCountdown(course.exam_datetime, now);
  const isUrgent = !countdown.isPast && countdown.totalMilliseconds < 7 * 24 * 60 * 60 * 1000;
  const isLastDay = !countdown.isPast && countdown.totalMilliseconds < 24 * 60 * 60 * 1000;
  const plannedStudyDays = getPlannedStudyDays(course.id, course.exam_datetime, studyPlanEntries, now);

  return (
    <section className={isUrgent ? "countdown-card urgent" : "countdown-card"}>
      <h3>Sınava kalan süre</h3>
      {countdown.isPast ? (
        <p>Sınav tarihi geçti</p>
      ) : (
        <>
          {isLastDay && <strong>Son 24 saat</strong>}
          <p>Yaklaşık {countdown.approximateWeeks.toFixed(1)} hafta kaldı</p>
          <p>
            {countdown.days} gün {countdown.hours} saat {countdown.minutes} dakika kaldı
          </p>
          <p>Sınava kadar planlanan çalışma: {plannedStudyDays?.toFixed(1).replace(".0", "") ?? "0"} gün</p>
        </>
      )}
    </section>
  );
}

function CourseSettingsModal({
  course,
  onCancel,
  onSave
}: {
  course: Course;
  onCancel: () => void;
  onSave: (courseId: number, examDatetime: string | null) => Promise<void>;
}) {
  const [examDate, setExamDate] = useState(toLocalDateParts(course.exam_datetime));
  const [examTime, setExamTime] = useState(toLocalTimeParts(course.exam_datetime));
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (isSaving) return;
    const examDatetime = fromLocalDateTimeParts(examDate, examTime);
    if (examDatetime === undefined) {
      setError("Sınav tarihi ve saati birlikte girilmelidir.");
      return;
    }
    if (examDatetime === null && (examDate || examTime)) {
      setError("Geçerli bir sınav tarihi seçin.");
      return;
    }
    try {
      setIsSaving(true);
      setError(null);
      await onSave(course.id, examDatetime);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Ders ayarları kaydedilemedi.";
      setError(
        message.includes("No handler registered")
          ? "Electron arka plan süreci eski kalmış. Uygulamayı tamamen kapatıp start.bat ile yeniden başlatın."
          : message
      );
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <div className="modal-backdrop">
      <form className="modal" onSubmit={save}>
        <h3>Ders Ayarları</h3>
        <p className="settings-course-name">{course.name}</p>
        <label>
          Sınav Tarihi
          <input
            type="date"
            value={examDate}
            onChange={(event) => {
              setExamDate(event.target.value);
              setError(null);
            }}
          />
        </label>
        <label>
          Sınav Saati
          <input
            type="time"
            value={examTime}
            onChange={(event) => {
              setExamTime(event.target.value);
              setError(null);
            }}
          />
        </label>
        {error && <p className="form-error">{error}</p>}
        <div className="modal-actions">
          <button type="button" onClick={onCancel} disabled={isSaving}>
            İptal
          </button>
          <button className="primary" type="submit" disabled={isSaving}>
            {isSaving ? "Kaydediliyor..." : "Kaydet"}
          </button>
        </div>
      </form>
    </div>
  );
}

function PdfViewer({
  course,
  document,
  topics,
  flags,
  setError,
  onSuccess,
  onTopicsChanged,
  onFlagsChanged,
  onFlagClick,
  onDeleteFlag,
  onOpenReviewList,
  onOpenFileLibrary
}: {
  course: Course;
  document: DocumentRecord;
  topics: Topic[];
  flags: FlagRecord[];
  setError: (message: string) => void;
  onSuccess: (message: string) => void;
  onTopicsChanged: () => Promise<void>;
  onFlagsChanged: (documentId: number, pageNumber: number) => Promise<void>;
  onFlagClick: (flagId: number) => Promise<void>;
  onDeleteFlag: (flagId: number, documentId: number, pageNumber: number) => Promise<void>;
  onOpenReviewList: () => void;
  onOpenFileLibrary: () => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const renderTaskRef = useRef<{ cancel: () => void; promise: Promise<void> } | null>(null);
  const renderSerialRef = useRef(0);
  const errorHandlerRef = useRef(setError);
  const flagsChangedRef = useRef(onFlagsChanged);
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const [pageNumber, setPageNumber] = useState(1);
  const [zoomPercent, setZoomPercent] = useState(110);
  const [renderSize, setRenderSize] = useState({ width: 0, height: 0 });
  const [dragStart, setDragStart] = useState<{ x: number; y: number } | null>(null);
  const [preview, setPreview] = useState<PendingSelection | null>(null);
  const [pendingSelection, setPendingSelection] = useState<PendingSelection | null>(null);
  const [loadingPdf, setLoadingPdf] = useState(true);
  const [pdfLoadError, setPdfLoadError] = useState<string | null>(null);

  function updateZoomPercent(delta: number) {
    setZoomPercent((currentZoom) => clampZoomPercent(currentZoom + delta, MIN_ZOOM_PERCENT, MAX_ZOOM_PERCENT));
  }

  useEffect(() => {
    errorHandlerRef.current = setError;
  }, [setError]);

  useEffect(() => {
    flagsChangedRef.current = onFlagsChanged;
  }, [onFlagsChanged]);

  useEffect(() => {
    let cancelled = false;
    setPdf(null);
    setLoadingPdf(true);
    setPdfLoadError(null);
    setPageNumber(1);
    setPreview(null);
    setPendingSelection(null);
    void loadPdfJsModule()
      .then(({ getDocument }) =>
        window.courseBinder.readPdf(document.id).then((buffer: ArrayBuffer) => getDocument({ data: new Uint8Array(buffer) }).promise)
      )
      .then((loaded) => {
        if (cancelled) {
          void loaded.destroy();
          return;
        }
        setPdf(loaded);
        setLoadingPdf(false);
      })
      .catch((error: Error) => {
        const message = error.message.includes("Document not found")
          ? "PDF dosyası bulunamadı. Dosya Kütüphanesi ekranından yeniden bağlayabilirsiniz."
          : error.message;
        setPdfLoadError(message);
        setLoadingPdf(false);
        errorHandlerRef.current(message);
      });
    return () => {
      cancelled = true;
      renderTaskRef.current?.cancel();
      renderTaskRef.current = null;
    };
  }, [document.id]);

  useEffect(() => {
    if (!pdf || !canvasRef.current) return;
    let cancelled = false;
    const renderSerial = renderSerialRef.current + 1;
    renderSerialRef.current = renderSerial;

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
      context.clearRect(0, 0, viewport.width, viewport.height);
      setRenderSize({ width: viewport.width, height: viewport.height });

      const renderTask = page.render({ canvasContext: context, viewport });
      renderTaskRef.current = renderTask;
      renderTask.promise
        .catch((error: Error) => {
          if (error.name !== "RenderingCancelledException") errorHandlerRef.current(error.message);
        })
        .finally(() => {
          if (renderSerialRef.current === renderSerial) renderTaskRef.current = null;
        });
    });
    void flagsChangedRef.current(document.id, pageNumber);
    return () => {
      cancelled = true;
      renderTaskRef.current?.cancel();
      renderTaskRef.current = null;
    };
  }, [document.id, pageNumber, pdf, zoomPercent]);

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

  return (
    <div className="pdf-viewer">
      <div className="viewer-toolbar">
        <div className="toolbar-group">
          <button disabled={pageNumber <= 1} onClick={() => setPageNumber((page) => Math.max(1, page - 1))}>
            Önceki
          </button>
          <span>
            Sayfa {pageNumber} / {pdf?.numPages ?? "..."}
          </span>
          <button
            disabled={!pdf || pageNumber >= pdf.numPages}
            onClick={() => setPageNumber((page) => Math.min(pdf?.numPages ?? page, page + 1))}
          >
            Sonraki
          </button>
        </div>
        <div className="toolbar-group">
          <button type="button" onClick={() => updateZoomPercent(-ZOOM_STEP)}>Uzaklaştır</button>
          <ZoomPercentControl zoomPercent={zoomPercent} onChange={setZoomPercent} />
          <button type="button" onClick={() => updateZoomPercent(ZOOM_STEP)}>Yakınlaştır</button>
          <button type="button" onClick={() => setZoomPercent(100)}>Genişliğe sığdır</button>
        </div>
        <div className="toolbar-group align-end">
          <button type="button" className="active">Bölge seç</button>
          <button type="button" onClick={onOpenReviewList}>Review List</button>
        </div>
      </div>
      <div
        className="pdf-scroll"
        onWheel={(event) => {
          if (!event.ctrlKey) return;
          event.preventDefault();
          updateZoomPercent(event.deltaY > 0 ? -ZOOM_STEP : ZOOM_STEP);
        }}
      >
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
            {flags.map((flag) => (
              <div key={flag.id} className="flag-box-shell" style={rectStyle(flag)}>
                <button
                  className="flag-box"
                  title={flag.title ?? "Flag"}
                  onClick={(event) => {
                    event.stopPropagation();
                    void onFlagClick(flag.id);
                  }}
                />
                <button
                  type="button"
                  className="flag-box-delete"
                  aria-label="Flag sil"
                  title="Flag sil"
                  onMouseDown={(event) => event.stopPropagation()}
                  onClick={(event) => {
                    event.stopPropagation();
                    if (!window.confirm("Bu flag silinsin mi?")) return;
                    void onDeleteFlag(flag.id, document.id, pageNumber).catch((error) => {
                      setError(error instanceof Error ? error.message : "Flag silinemedi.");
                    });
                  }}
                >
                  ×
                </button>
              </div>
            ))}
            {preview && <div className="selection-box" style={rectStyle(preview)} />}
          </div>
        </div>
      </div>
      {pendingSelection && (
        <FlagModal
          course={course}
          document={document}
          pageNumber={pageNumber}
          selection={pendingSelection}
          topics={topics}
          onCancel={() => setPendingSelection(null)}
          onCreated={async () => {
            setPendingSelection(null);
            await onTopicsChanged();
            await onFlagsChanged(document.id, pageNumber);
            onSuccess("Flag oluşturuldu.");
          }}
        />
      )}
      {loadingPdf && <div className="inline-state">PDF yükleniyor...</div>}
      {pdfLoadError && (
        <div className="missing-file-card">
          <strong>PDF açılamadı</strong>
          <p>{pdfLoadError}</p>
          <button type="button" onClick={onOpenFileLibrary}>Dosya Kütüphanesi</button>
        </div>
      )}
    </div>
  );
}

function rectStyle(rect: PendingSelection) {
  return {
    left: `${rect.x * 100}%`,
    top: `${rect.y * 100}%`,
    width: `${rect.width * 100}%`,
    height: `${rect.height * 100}%`
  };
}

function useFlagPreview(flag: PreviewableFlag | null) {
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

function FlagPreview({
  flag,
  alt,
  className = "",
  imageClassName = ""
}: {
  flag: PreviewableFlag | null;
  alt: string;
  className?: string;
  imageClassName?: string;
}) {
  const { previewSrc, previewState } = useFlagPreview(flag);

  return (
    <div className={["flag-preview", className].filter(Boolean).join(" ")}>
      {previewSrc ? (
        <img className={["flag-preview-image", imageClassName].filter(Boolean).join(" ")} src={previewSrc} alt={alt} />
      ) : (
        <div className="flag-preview-fallback">
          {previewState === "error" ? "Önizleme oluşturulamadı." : "Önizleme yükleniyor..."}
        </div>
      )}
    </div>
  );
}

function FlagModal({
  course,
  document,
  pageNumber,
  selection,
  topics,
  onCancel,
  onCreated
}: {
  course: Course;
  document: DocumentRecord;
  pageNumber: number;
  selection: PendingSelection;
  topics: Topic[];
  onCancel: () => void;
  onCreated: () => Promise<void>;
}) {
  const [mode, setMode] = useState<"flag" | "solution">("flag");
  const [topicId, setTopicId] = useState<number | "new">(topics[0]?.id ?? "new");
  const [newTopic, setNewTopic] = useState("");
  const [title, setTitle] = useState("");
  const [note, setNote] = useState("");
  const [solutionTargets, setSolutionTargets] = useState<SolutionTarget[]>([]);
  const [relatedFlagId, setRelatedFlagId] = useState<number | "">( "");
  const [solutionNumber, setSolutionNumber] = useState<number | "">("");
  const [showInLectureSummary, setShowInLectureSummary] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const canShowInLectureSummary = mode === "solution" || document.section_type !== "lecture";

  useEffect(() => {
    let cancelled = false;
    void window.courseBinder.listSolutionTargets(course.id).then((loaded: SolutionTarget[]) => {
      if (cancelled) return;
      setSolutionTargets(loaded);
      if (!relatedFlagId && loaded[0]) setRelatedFlagId(loaded[0].id);
    });
    return () => {
      cancelled = true;
    };
  }, [course.id]);

  useEffect(() => {
    if (mode !== "solution" || !relatedFlagId) {
      setSolutionNumber("");
      return;
    }
    let cancelled = false;
    void window.courseBinder.getNextSolutionNumber(Number(relatedFlagId)).then((nextNumber: number) => {
      if (cancelled) return;
      setSolutionNumber(nextNumber);
    });
    return () => {
      cancelled = true;
    };
  }, [mode, relatedFlagId]);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setFormError(null);
    let finalTopicId: number;
    if (topicId === "new") {
      const topic = await window.courseBinder.createTopic(course.id, newTopic || "Untitled topic");
      finalTopicId = topic.id;
    } else {
      finalTopicId = topicId;
    }
    if (mode === "solution") {
      if (!relatedFlagId) {
        setFormError("Related exercise/exam seçimi zorunlu.");
        return;
      }
      if (!solutionNumber || Number(solutionNumber) < 1) {
        setFormError("Solution number zorunlu.");
        return;
      }
    }
    await window.courseBinder.createFlag({
      course_id: course.id,
      document_id: document.id,
      section_type: document.section_type,
      topic_id: finalTopicId,
      page_number: pageNumber,
      ...selection,
      title,
      note,
      related_flag_id: mode === "solution" ? Number(relatedFlagId) : null,
      solution_number: mode === "solution" ? Number(solutionNumber) : null,
      show_in_lecture_summary: showInLectureSummary ? 1 : 0
    });
    await onCreated();
  }

  return (
    <div className="modal-backdrop">
      <form className="modal" onSubmit={save}>
        <h3>Create Flag</h3>
        <div className="flag-mode-tabs">
          <button
            type="button"
            className={mode === "flag" ? "active" : ""}
            onClick={() => setMode("flag")}
          >
            Create Flag
          </button>
          <button
            type="button"
            className={mode === "solution" ? "active" : ""}
            onClick={() => setMode("solution")}
          >
            Create Solution
          </button>
        </div>
        <label>
          Topic
          <select value={topicId} onChange={(event) => setTopicId(event.target.value === "new" ? "new" : Number(event.target.value))}>
            {topics.map((topic) => (
              <option key={topic.id} value={topic.id}>
                {topic.name}
              </option>
            ))}
            <option value="new">Create new topic</option>
          </select>
        </label>
        {topicId === "new" && (
          <label>
            New topic name
            <input value={newTopic} onChange={(event) => setNewTopic(event.target.value)} autoFocus />
          </label>
        )}
        {mode === "solution" && (
          <>
            <label>
              Related exercise/exam
              <select
                value={relatedFlagId}
                onChange={(event) => setRelatedFlagId(event.target.value ? Number(event.target.value) : "")}
              >
                <option value="">Secin</option>
                {solutionTargets.map((target) => (
                  <option key={target.id} value={target.id}>
                    {(target.title || `${sectionLabels[target.section_type]} page ${target.page_number}`)} · {target.original_file_name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Solution number
              <input
                type="number"
                min={1}
                value={solutionNumber}
                onChange={(event) => setSolutionNumber(event.target.value ? Number(event.target.value) : "")}
              />
            </label>
          </>
        )}
        {canShowInLectureSummary && (
          <label className="checkbox-field">
            <input
              type="checkbox"
              checked={showInLectureSummary}
              onChange={(event) => setShowInLectureSummary(event.target.checked)}
            />
            <span>Lecture kısmında göster</span>
          </label>
        )}
        <label>
          Optional title
          <input value={title} onChange={(event) => setTitle(event.target.value)} />
        </label>
        <label>
          Optional note
          <textarea value={note} onChange={(event) => setNote(event.target.value)} />
        </label>
        {formError && <p className="form-error">{formError}</p>}
        <div className="modal-actions">
          <button type="button" onClick={onCancel}>
            Cancel
          </button>
          <button className="primary" type="submit">
            Save Flag
          </button>
        </div>
      </form>
    </div>
  );
}

function FlagDetailPanel({
  flag,
  isOpen,
  onToggle,
  onSaved,
  onError,
  onSuccess
}: {
  flag: FlagDetail | null;
  isOpen: boolean;
  onToggle: () => void;
  onSaved: (flagId: number) => void;
  onError: (message: string) => void;
  onSuccess: (message: string) => void;
}) {
  const [solution, setSolution] = useState("");
  const [showSolution, setShowSolution] = useState(false);

  useEffect(() => {
    setSolution(flag?.solution_content ?? "");
    setShowSolution(false);
  }, [flag]);

  if (!flag) {
    return (
      <aside className={isOpen ? "detail-panel empty" : "detail-panel collapsed empty"}>
        <div className="panel-toolbar">
          <strong>Flag detayları</strong>
          <button type="button" className="ghost-button" onClick={onToggle}>
            {isOpen ? "Detayları gizle" : "Detayları göster"}
          </button>
        </div>
        {isOpen && "Detayları görmek için bir flag seçin."}
      </aside>
    );
  }

  const canSolve = flag.section_type !== "lecture";
  const flagId = flag.id;

  async function saveSolution() {
    try {
      await window.courseBinder.upsertSolution(flagId, solution);
      onSaved(flagId);
      onSuccess("Çözüm kaydedildi.");
    } catch (error) {
      onError(error instanceof Error ? error.message : "Çözüm kaydedilemedi.");
    }
  }

  return (
    <aside className={isOpen ? "detail-panel" : "detail-panel collapsed"}>
      <div className="panel-toolbar">
        <strong>{flag.title || `Flag #${flag.id}`}</strong>
        <button type="button" className="ghost-button" onClick={onToggle}>
          {isOpen ? "Detayları gizle" : "Detayları göster"}
        </button>
      </div>
      {isOpen && (
        <>
          <FlagPreview
            flag={flag}
            alt={`${flag.original_file_name} page ${flag.page_number} selected region preview`}
            className="detail-flag-preview"
          />
          <dl>
            <dt>Konu</dt>
            <dd>{flag.topic_name}</dd>
            {flag.related_flag_id && (
              <>
                <dt>İlgili soru</dt>
                <dd>{flag.related_flag_title || `Flag #${flag.related_flag_id}`}</dd>
                <dt>Çözüm numarası</dt>
                <dd>{flag.solution_number ?? "-"}</dd>
              </>
            )}
            <dt>Kaynak PDF</dt>
            <dd>{flag.original_file_name}</dd>
            <dt>Bölüm</dt>
            <dd>{sectionLabels[flag.section_type]}</dd>
            <dt>Sayfa</dt>
            <dd>{flag.page_number}</dd>
            <dt>Not</dt>
            <dd>{flag.note || "Not yok"}</dd>
          </dl>
          <div className="solution-area">
            <h4>Çözüm</h4>
            {!canSolve && <p className="muted">Lecture flagleri için çözüm gerekmiyor.</p>}
            {canSolve && (
              <>
                <button onClick={() => setShowSolution((value) => !value)} disabled={!flag.solution_content && !solution.trim()}>
                  {showSolution ? "Çözümü gizle" : "Çözümü göster"}
                </button>
                {showSolution && (
                  <>
                    <textarea value={solution} onChange={(event) => setSolution(event.target.value)} />
                    <button className="primary" onClick={saveSolution} disabled={!solution.trim()}>
                      Çözümü kaydet
                    </button>
                  </>
                )}
              </>
            )}
          </div>
        </>
      )}
    </aside>
  );
}

function AppSettingsModal({
  initialDeviceId,
  onCancel,
  onSave
}: {
  initialDeviceId: string | null;
  onCancel: () => void;
  onSave: (deviceId: string | null) => Promise<void>;
}) {
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>(initialDeviceId ?? "");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    async function loadDevices() {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        stream.getTracks().forEach((track) => track.stop());
        const availableDevices = (await navigator.mediaDevices.enumerateDevices()).filter(
          (device) => device.kind === "audioinput"
        );
        if (cancelled) return;
        setDevices(availableDevices);
        if (!selectedDeviceId && availableDevices[0]) setSelectedDeviceId(availableDevices[0].deviceId);
      } catch (mediaError) {
        if (cancelled) return;
        setError(mediaError instanceof Error ? mediaError.message : "Ses aygıtları okunamadı.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void loadDevices();
    return () => {
      cancelled = true;
    };
  }, [selectedDeviceId]);

  return (
    <div className="modal-backdrop">
      <form
        className="modal"
        onSubmit={(event) => {
          event.preventDefault();
          void onSave(selectedDeviceId || null);
        }}
      >
        <h3>Ayarlar</h3>
        <label>
          Ses aygıtı
          <select value={selectedDeviceId} onChange={(event) => setSelectedDeviceId(event.target.value)}>
            <option value="">Varsayılan aygıt</option>
            {devices.map((device, index) => (
              <option key={device.deviceId} value={device.deviceId}>
                {device.label || `Mikrofon ${index + 1}`}
              </option>
            ))}
          </select>
        </label>
        {loading && <p className="muted">Ses aygıtları yükleniyor...</p>}
        {error && <p className="form-error">{error}</p>}
        <div className="modal-actions">
          <button type="button" onClick={onCancel}>İptal</button>
          <button className="primary" type="submit">Kaydet</button>
        </div>
      </form>
    </div>
  );
}

function ReviewCardAudioControls({
  flagId,
  audioNote,
  preferredAudioInputDeviceId,
  onAudioSaved,
  onError
}: {
  flagId: number;
  audioNote: AudioNoteRecord | null;
  preferredAudioInputDeviceId: string | null;
  onAudioSaved: () => Promise<void>;
  onError: (message: string) => void;
}) {
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const streamRef = useRef<MediaStream | null>(null);
  const audioUrlRef = useRef<string | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const audioElementRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    return () => {
      streamRef.current?.getTracks().forEach((track) => track.stop());
      if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current);
      audioElementRef.current?.pause();
    };
  }, []);

  async function startRecording() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: preferredAudioInputDeviceId
          ? { deviceId: { exact: preferredAudioInputDeviceId } }
          : true
      });
      streamRef.current = stream;
      chunksRef.current = [];
      const recorder = new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunksRef.current.push(event.data);
      };
      recorder.onstop = async () => {
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || "audio/webm" });
        const bytes = Array.from(new Uint8Array(await blob.arrayBuffer()));
        await window.courseBinder.saveAudioNote(flagId, bytes, blob.type || "audio/webm");
        stream.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
        setIsRecording(false);
        await onAudioSaved();
      };
      recorder.start();
      setIsRecording(true);
    } catch (recordError) {
      onError(recordError instanceof Error ? recordError.message : "Ses kaydı başlatılamadı.");
    }
  }

  function stopRecording() {
    mediaRecorderRef.current?.stop();
  }

  async function playRecording() {
    if (!audioNote) return;
    try {
      if (audioElementRef.current && isPlaying) {
        audioElementRef.current.pause();
        setIsPlaying(false);
        return;
      }
      const audioData = await window.courseBinder.readAudioNote(flagId);
      if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current);
      const blob = new Blob([audioData.bytes], { type: audioData.mimeType });
      const url = URL.createObjectURL(blob);
      audioUrlRef.current = url;
      const audio = new Audio(url);
      audioElementRef.current = audio;
      audio.onended = () => setIsPlaying(false);
      await audio.play();
      setIsPlaying(true);
    } catch (playError) {
      onError(playError instanceof Error ? playError.message : "Ses kaydı oynatılamadı.");
    }
  }

  return (
    <div className="review-card-audio-controls">
      <button
        type="button"
        className={isRecording ? "audio-action recording" : "audio-action"}
        onClick={(event) => {
          event.stopPropagation();
          if (isRecording) {
            stopRecording();
          } else {
            void startRecording();
          }
        }}
      >
        {isRecording ? "Kaydı durdur" : "Ses kaydet"}
      </button>
      <button
        type="button"
        className="audio-action secondary"
        disabled={!audioNote}
        onClick={(event) => {
          event.stopPropagation();
          void playRecording();
        }}
      >
        {isPlaying ? "Durdur" : "Dinle"}
      </button>
    </div>
  );
}

function ZoomableFlagPreview({
  flag,
  zoom,
  alt,
  className = ""
}: {
  flag: PreviewableFlag | null;
  zoom: number;
  alt: string;
  className?: string;
}) {
  const { previewSrc, previewState } = useFlagPreview(flag);

  return (
    <div className={["zoomable-preview-shell", className].filter(Boolean).join(" ")}>
      <div className="zoomable-preview-scroll">
        {previewSrc ? (
          <img
            src={previewSrc}
            alt={alt}
            className="zoomable-preview-image"
            style={{ width: `${zoom}%` }}
          />
        ) : (
          <div className="flag-preview-fallback">
            {previewState === "error" ? "Önizleme oluşturulamadı." : "Önizleme yükleniyor..."}
          </div>
        )}
      </div>
    </div>
  );
}

type FitMode = "fit_auto" | "fit_width" | "fit_screen" | "manual";

function InteractiveFlagViewer({
  flag,
  alt,
  zoomPercent,
  onZoomChange,
  fitMode,
  minZoomPercent = 25,
  maxZoomPercent = MAX_ZOOM_PERCENT,
  className = "",
  onFitModeResolved
}: {
  flag: PreviewableFlag | null;
  alt: string;
  zoomPercent: number;
  onZoomChange: (nextZoom: number) => void;
  fitMode: FitMode;
  minZoomPercent?: number;
  maxZoomPercent?: number;
  className?: string;
  onFitModeResolved?: (mode: Exclude<FitMode, "fit_auto">) => void;
}) {
  const { previewSrc, previewState } = useFlagPreview(flag);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [naturalSize, setNaturalSize] = useState<{ width: number; height: number } | null>(null);

  useEffect(() => {
    setNaturalSize(null);
  }, [previewSrc]);

  useEffect(() => {
    if (!naturalSize || !containerRef.current || fitMode === "manual") return;

    const applyFit = () => {
      if (!containerRef.current || !naturalSize) return;
      const bounds = containerRef.current.getBoundingClientRect();
      if (bounds.width <= 0 || bounds.height <= 0) return;
      const resolvedMode =
        fitMode === "fit_auto"
          ? naturalSize.width >= naturalSize.height
            ? "fit_width"
            : "fit_screen"
          : fitMode;
      const ratio =
        resolvedMode === "fit_width"
          ? bounds.width / naturalSize.width
          : Math.min(bounds.width / naturalSize.width, bounds.height / naturalSize.height);
      const nextZoom = clampZoomPercent(Math.round(ratio * 100), minZoomPercent, maxZoomPercent);
      onZoomChange(nextZoom);
      if (fitMode === "fit_auto") onFitModeResolved?.(resolvedMode);
    };

    applyFit();
    const resizeObserver = new ResizeObserver(() => applyFit());
    resizeObserver.observe(containerRef.current);
    return () => resizeObserver.disconnect();
  }, [fitMode, maxZoomPercent, minZoomPercent, naturalSize, onFitModeResolved, onZoomChange]);

  return (
    <div className={["interactive-flag-viewer", className].filter(Boolean).join(" ")}>
      <div
        ref={containerRef}
        className="interactive-flag-scroll"
        onWheel={(event) => {
          if (!event.ctrlKey) return;
          event.preventDefault();
          onFitModeResolved?.("manual");
          const delta = event.deltaY > 0 ? -10 : 10;
          onZoomChange(clampZoomPercent(zoomPercent + delta, minZoomPercent, maxZoomPercent));
        }}
      >
        {previewSrc ? (
          <img
            src={previewSrc}
            alt={alt}
            className="interactive-flag-image"
            style={{ width: `${zoomPercent}%` }}
            onLoad={(event) => {
              const image = event.currentTarget;
              setNaturalSize({ width: image.naturalWidth, height: image.naturalHeight });
            }}
          />
        ) : (
          <div className="flag-preview-fallback">
            {previewState === "error" ? "Önizleme oluşturulamadı." : "Önizleme yükleniyor..."}
          </div>
        )}
      </div>
    </div>
  );
}

function formatElapsedTime(totalSeconds: number) {
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) {
    return [hours, minutes, seconds].map((value) => String(value).padStart(2, "0")).join(":");
  }
  return [minutes, seconds].map((value) => String(value).padStart(2, "0")).join(":");
}

function QuestionWorkspace({
  flag,
  onBack,
  onError
}: {
  flag: ReviewFlag;
  onBack: () => void;
  onError: (message: string) => void;
}) {
  const [mode, setMode] = useState<"question" | "solutions">("question");
  const [questionZoomPercent, setQuestionZoomPercent] = useState(100);
  const [solutionZoomPercent, setSolutionZoomPercent] = useState(100);
  const [fullscreenSide, setFullscreenSide] = useState<null | "question" | "solutions">(null);
  const [questionFitMode, setQuestionFitMode] = useState<FitMode>("fit_auto");
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [timerRunning, setTimerRunning] = useState(false);
  const [solutionFlags, setSolutionFlags] = useState<QuestionWorkspaceSolutionFlag[]>([]);
  const [solutionEntries, setSolutionEntries] = useState<SolutionEntry[]>([]);
  const [newSolutionContent, setNewSolutionContent] = useState("");
  const [isLoadingWorkspace, setIsLoadingWorkspace] = useState(true);

  useEffect(() => {
    let cancelled = false;
    async function loadWorkspaceData() {
      try {
        setIsLoadingWorkspace(true);
        const [relatedFlags, entries] = await Promise.all([
          window.courseBinder.listRelatedSolutionFlags(flag.id),
          window.courseBinder.listSolutionEntries(flag.id)
        ]);
        if (cancelled) return;
        setSolutionFlags(relatedFlags);
        setSolutionEntries(entries);
      } catch (error) {
        if (cancelled) return;
        onError(error instanceof Error ? error.message : "Soru ekranı yüklenemedi.");
      } finally {
        if (!cancelled) setIsLoadingWorkspace(false);
      }
    }
    void loadWorkspaceData();
    return () => {
      cancelled = true;
    };
  }, [flag.id, onError]);

  useEffect(() => {
    if (!timerRunning) return;
    const interval = window.setInterval(() => setElapsedSeconds((current) => current + 1), 1000);
    return () => window.clearInterval(interval);
  }, [timerRunning]);

  useEffect(() => {
    setQuestionFitMode("fit_auto");
    setQuestionZoomPercent(100);
  }, [flag.id]);

  async function refreshSolutions() {
    const [relatedFlags, entries] = await Promise.all([
      window.courseBinder.listRelatedSolutionFlags(flag.id),
      window.courseBinder.listSolutionEntries(flag.id)
    ]);
    setSolutionFlags(relatedFlags);
    setSolutionEntries(entries);
  }

  async function addTextSolution() {
    if (!newSolutionContent.trim()) return;
    try {
      await window.courseBinder.createSolutionEntry(flag.id, newSolutionContent);
      setNewSolutionContent("");
      await refreshSolutions();
    } catch (error) {
      onError(error instanceof Error ? error.message : "Yeni çözüm eklenemedi.");
    }
  }

  const showQuestion = fullscreenSide === null || fullscreenSide === "question";
  const showSolutions = mode === "solutions" && (fullscreenSide === null || fullscreenSide === "solutions");

  return (
    <section className={fullscreenSide === "question" ? "question-workspace focus" : "question-workspace"}>
      <div className="question-workspace-header compact">
        <div className="question-workspace-leading">
          <button type="button" onClick={onBack}>Geri</button>
          <div className="question-workspace-meta compact">
            <h3>Soru Ekranı</h3>
            <p>{flag.title || `${sectionLabels[flag.section_type]} flag`} · {flag.original_file_name} · Sayfa {flag.page_number} · {flag.topic_name}</p>
          </div>
        </div>
        <div className="question-workspace-actions">
          {mode === "question" && (
            <button
              className="primary"
              type="button"
              disabled={solutionFlags.length === 0 && solutionEntries.length === 0}
              onClick={() => setMode("solutions")}
            >
              Çözümlere geç
            </button>
          )}
          <div className="question-timer compact">
            <strong>{formatElapsedTime(elapsedSeconds)}</strong>
            <div className="question-timer-actions">
              <button type="button" onClick={() => setTimerRunning(true)}>Başlat</button>
              <button type="button" onClick={() => setTimerRunning(false)}>Duraklat</button>
              <button type="button" onClick={() => { setTimerRunning(false); setElapsedSeconds(0); }}>Sıfırla</button>
            </div>
          </div>
        </div>
      </div>

      {mode === "question" && (
        <div className="question-only-view">
          {isLoadingWorkspace && <div className="inline-state">Soru ekranı yükleniyor...</div>}
          <div className="question-pane large">
            <div className="workspace-pane-toolbar">
              <span>Soru</span>
              <div className="workspace-pane-actions">
                <button type="button" onClick={() => { setQuestionFitMode("manual"); setQuestionZoomPercent((value) => clampZoomPercent(value - ZOOM_STEP, MIN_ZOOM_PERCENT, MAX_ZOOM_PERCENT)); }}>Uzaklaştır</button>
                <ZoomPercentControl
                  zoomPercent={questionZoomPercent}
                  onChange={(nextZoom) => {
                    setQuestionFitMode("manual");
                    setQuestionZoomPercent(nextZoom);
                  }}
                />
                <button type="button" onClick={() => { setQuestionFitMode("manual"); setQuestionZoomPercent((value) => clampZoomPercent(value + ZOOM_STEP, MIN_ZOOM_PERCENT, MAX_ZOOM_PERCENT)); }}>Yakınlaştır</button>
                <button type="button" onClick={() => { setQuestionFitMode("manual"); setQuestionZoomPercent(100); }}>Sıfırla</button>
                <button type="button" onClick={() => setQuestionFitMode("fit_width")}>Genişliğe sığdır</button>
                <button type="button" onClick={() => setQuestionFitMode("fit_screen")}>Ekrana sığdır</button>
                <button type="button" onClick={() => setFullscreenSide(fullscreenSide === "question" ? null : "question")}>
                  {fullscreenSide === "question" ? "Tam ekrandan çık" : "Tam ekran"}
                </button>
              </div>
            </div>
            <InteractiveFlagViewer
              flag={flag}
              zoomPercent={questionZoomPercent}
              onZoomChange={setQuestionZoomPercent}
              fitMode={questionFitMode}
              onFitModeResolved={(modeValue) => setQuestionFitMode(modeValue)}
              alt={`${flag.title || "Soru"} preview`}
              className="question-preview"
            />
          </div>
        </div>
      )}

      {mode === "solutions" && (
        <div className={fullscreenSide ? "question-split fullscreen" : "question-split"}>
          {showQuestion && (
            <div className="question-pane">
              <div className="workspace-pane-toolbar">
                <span>Soru</span>
                <div className="workspace-pane-actions">
                  <button type="button" onClick={() => { setQuestionFitMode("manual"); setQuestionZoomPercent((value) => clampZoomPercent(value - ZOOM_STEP, MIN_ZOOM_PERCENT, MAX_ZOOM_PERCENT)); }}>Uzaklaştır</button>
                  <ZoomPercentControl
                    zoomPercent={questionZoomPercent}
                    onChange={(nextZoom) => {
                      setQuestionFitMode("manual");
                      setQuestionZoomPercent(nextZoom);
                    }}
                  />
                  <button type="button" onClick={() => { setQuestionFitMode("manual"); setQuestionZoomPercent((value) => clampZoomPercent(value + ZOOM_STEP, MIN_ZOOM_PERCENT, MAX_ZOOM_PERCENT)); }}>Yakınlaştır</button>
                  <button type="button" onClick={() => { setQuestionFitMode("manual"); setQuestionZoomPercent(100); }}>Sıfırla</button>
                  <button type="button" onClick={() => setQuestionFitMode("fit_width")}>Genişliğe sığdır</button>
                  <button type="button" onClick={() => setQuestionFitMode("fit_screen")}>Ekrana sığdır</button>
                  <button type="button" onClick={() => setFullscreenSide(fullscreenSide === "question" ? null : "question")}>
                    {fullscreenSide === "question" ? "Tam ekrandan çık" : "Tam ekran"}
                  </button>
                </div>
              </div>
              <InteractiveFlagViewer
                flag={flag}
                zoomPercent={questionZoomPercent}
                onZoomChange={setQuestionZoomPercent}
                fitMode={questionFitMode}
                onFitModeResolved={(modeValue) => setQuestionFitMode(modeValue)}
                alt={`${flag.title || "Soru"} preview`}
                className="question-preview"
              />
            </div>
          )}

          {showSolutions && (
            <div className="solutions-pane">
              <div className="workspace-pane-toolbar">
                <span>Çözümler</span>
                <div className="workspace-pane-actions">
                  <button type="button" onClick={() => setSolutionZoomPercent((value) => clampZoomPercent(value - ZOOM_STEP, MIN_ZOOM_PERCENT, MAX_ZOOM_PERCENT))}>Uzaklaştır</button>
                  <ZoomPercentControl zoomPercent={solutionZoomPercent} onChange={setSolutionZoomPercent} />
                  <button type="button" onClick={() => setSolutionZoomPercent((value) => clampZoomPercent(value + ZOOM_STEP, MIN_ZOOM_PERCENT, MAX_ZOOM_PERCENT))}>Yakınlaştır</button>
                  <button type="button" onClick={() => setSolutionZoomPercent(100)}>Sıfırla</button>
                  <button type="button" onClick={() => setFullscreenSide(fullscreenSide === "solutions" ? null : "solutions")}>
                    {fullscreenSide === "solutions" ? "Tam ekrandan çık" : "Tam ekran"}
                  </button>
                </div>
              </div>
              <div className="solution-add-box">
                <label>
                  Yeni çözüm
                  <textarea value={newSolutionContent} onChange={(event) => setNewSolutionContent(event.target.value)} />
                </label>
                <button className="primary" type="button" onClick={() => void addTextSolution()}>Çözüm ekle</button>
              </div>
              <div
                className="solutions-scroll"
                style={{ fontSize: `${solutionZoomPercent}%` }}
                onWheel={(event) => {
                  if (!event.ctrlKey) return;
                  event.preventDefault();
                  setSolutionZoomPercent((value) => clampZoomPercent(value + (event.deltaY > 0 ? -ZOOM_STEP : ZOOM_STEP), MIN_ZOOM_PERCENT, MAX_ZOOM_PERCENT));
                }}
              >
                {solutionFlags.map((solutionFlag) => (
                  <article key={`flag-${solutionFlag.id}`} className="solution-card">
                    <div className="solution-card-header">
                      <strong>Çözüm Flag #{solutionFlag.solution_number ?? "-"}</strong>
                      <small>{solutionFlag.original_file_name} · Sayfa {solutionFlag.page_number}</small>
                    </div>
                    <ZoomableFlagPreview
                      flag={solutionFlag}
                      zoom={Math.max(100, solutionZoomPercent)}
                      alt={`${solutionFlag.title || "Çözüm"} preview`}
                      className="solution-flag-preview"
                    />
                    <p>{solutionFlag.note || solutionFlag.title || "Çözüm notu yok"}</p>
                  </article>
                ))}
                {solutionEntries.map((entry) => (
                  <article key={`entry-${entry.id}`} className="solution-card">
                    <div className="solution-card-header">
                      <strong>{entry.solution_type}</strong>
                      <small>
                        {new Date(entry.updated_at).toLocaleDateString()} · {new Date(entry.updated_at).toLocaleTimeString()}
                      </small>
                    </div>
                    <p className="solution-card-content">{entry.content}</p>
                  </article>
                ))}
                {solutionFlags.length === 0 && solutionEntries.length === 0 && (
                  <div className="empty-state compact">Çözüm yok</div>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

function StudyPlanner({
  courses,
  entries,
  todoGroups,
  todoItems,
  displayMode,
  selectedIntensity,
  visibleMonth,
  onChangeDisplayMode,
  onChangeIntensity,
  onChangeMonth,
  onEntriesChanged,
  onTodosChanged,
  onError,
  onSuccess
}: {
  courses: Course[];
  entries: StudyPlanEntry[];
  todoGroups: TodoGroup[];
  todoItems: TodoItem[];
  displayMode: PlannerDisplayMode;
  selectedIntensity: StudyPlanIntensity;
  visibleMonth: Date;
  onChangeDisplayMode: (mode: PlannerDisplayMode) => void;
  onChangeIntensity: (intensity: StudyPlanIntensity) => void;
  onChangeMonth: (date: Date) => void;
  onEntriesChanged: () => Promise<void>;
  onTodosChanged: () => Promise<void>;
  onError: (message: string) => void;
  onSuccess: (message: string) => void;
}) {
  const [selectedEntry, setSelectedEntry] = useState<StudyPlanEntry | null>(null);
  const [showPlannerTools, setShowPlannerTools] = useState(true);
  const [showPlannerCourses, setShowPlannerCourses] = useState(true);
  const [showPlannerTodos, setShowPlannerTodos] = useState(true);
  const [newGroupTitle, setNewGroupTitle] = useState("");
  const [newGroupCourseId, setNewGroupCourseId] = useState<string>("general");
  const [taskDrafts, setTaskDrafts] = useState<Record<number, string>>({});
  const monthGrid = useMemo(() => buildMonthGrid(visibleMonth), [visibleMonth]);
  const today = new Date();
  const futureExamDates = useMemo(
    () =>
          courses
            .filter((course) => course.exam_datetime)
            .map((course) => new Date(course.exam_datetime as string))
            .filter((date) => Number.isFinite(date.getTime()) && toPlannerDate(date) >= toPlannerDate(today))
            .sort((left, right) => left.getTime() - right.getTime()),
    [courses, today]
  );
  const lastExamDate = futureExamDates.length > 0 ? futureExamDates[futureExamDates.length - 1] : null;
  const continuousGrid = useMemo(
    () => (lastExamDate ? monthRangeFromDates(today, lastExamDate) : []),
    [lastExamDate, today]
  );

  const entriesByDate = useMemo(() => {
    const map = new Map<string, StudyPlanEntry>();
    for (const entry of entries) map.set(entry.date, entry);
    return map;
  }, [entries]);

  const examsByDate = useMemo(() => {
    const map = new Map<string, Course[]>();
    for (const course of courses) {
      if (!course.exam_datetime) continue;
      const examIso = toPlannerDate(new Date(course.exam_datetime));
      const current = map.get(examIso) ?? [];
      current.push(course);
      map.set(examIso, current);
    }
    return map;
  }, [courses]);

  const todoItemsByGroup = useMemo(() => {
    const map = new Map<number, TodoItem[]>();
    for (const item of todoItems) {
      const current = map.get(item.group_id) ?? [];
      current.push(item);
      map.set(item.group_id, current);
    }
    return map;
  }, [todoItems]);

  function setPlannerDragData(event: React.DragEvent, item: PlannerDragItem) {
    event.dataTransfer.setData("application/coursebinder-planner", JSON.stringify(item));
    event.dataTransfer.effectAllowed = "copy";
  }

  async function applyDrop(isoDate: string, item: PlannerDragItem) {
    const existing = entriesByDate.get(isoDate);
    if (existing) {
      const existingLabel = existing.entry_type === "rest" ? "İzin günü" : existing.course_name ?? "Çalışma günü";
      if (!window.confirm(`${isoDate} tarihinde zaten ${existingLabel} var. Yerine yenisi yazilsin mi?`)) return;
    }

    const payload: CreateStudyPlanEntryInput = item.entryType === "rest"
      ? { entry_type: "rest", date: isoDate, intensity: "full_day" }
      : { course_id: item.courseId, entry_type: "study", date: isoDate, intensity: selectedIntensity };

    try {
      await window.courseBinder.upsertStudyPlanEntry(payload);
      await onEntriesChanged();
      onSuccess("Çalışma günü kaydedildi.");
    } catch (error) {
      onError(error instanceof Error ? error.message : "Çalışma planı kaydedilemedi.");
    }
  }

  async function removeEntry(entryId: number) {
    if (!window.confirm("Bu çalışma günü silinsin mi?")) return;
    await window.courseBinder.deleteStudyPlanEntry(entryId);
    setSelectedEntry(null);
    await onEntriesChanged();
    onSuccess("Çalışma günü silindi.");
  }

  async function toggleEntryIntensity(entry: StudyPlanEntry) {
    const nextIntensity: StudyPlanIntensity = entry.intensity === "full_day" ? "half_day" : "full_day";
    await window.courseBinder.updateStudyPlanIntensity(entry.id, nextIntensity);
    setSelectedEntry({ ...entry, intensity: nextIntensity });
    await onEntriesChanged();
  }

  async function createTodoGroup(event: React.FormEvent) {
    event.preventDefault();
    if (!newGroupTitle.trim()) return;
    try {
      await window.courseBinder.createTodoGroup(
        newGroupTitle,
        newGroupCourseId === "general" ? null : Number(newGroupCourseId)
      );
      setNewGroupTitle("");
      setNewGroupCourseId("general");
      await onTodosChanged();
      onSuccess("Çalışma başlığı oluşturuldu.");
    } catch (error) {
      onError(error instanceof Error ? error.message : "Todo başlığı oluşturulamadı.");
    }
  }

  async function addTodoItem(groupId: number) {
    const title = taskDrafts[groupId]?.trim();
    if (!title) return;
    try {
      await window.courseBinder.createTodoItem(groupId, title);
      setTaskDrafts((current) => ({ ...current, [groupId]: "" }));
      await onTodosChanged();
      onSuccess("Görev eklendi.");
    } catch (error) {
      onError(error instanceof Error ? error.message : "Görev eklenemedi.");
    }
  }

  async function renameTodoGroup(group: TodoGroup) {
    const nextTitle = window.prompt("Yeniden adlandır", group.title);
    if (!nextTitle || nextTitle.trim() === group.title) return;
    await window.courseBinder.renameTodoGroup(group.id, nextTitle);
    await onTodosChanged();
    onSuccess("Başlık güncellendi.");
  }

  async function removeTodoGroup(groupId: number) {
    if (!window.confirm("Bu başlık ve tüm görevleri silinsin mi?")) return;
    await window.courseBinder.deleteTodoGroup(groupId);
    await onTodosChanged();
    onSuccess("Başlık silindi.");
  }

  async function toggleTodoItem(item: TodoItem) {
    await window.courseBinder.toggleTodoItem(item.id, !item.is_done);
    await onTodosChanged();
  }

  async function editTodoItem(item: TodoItem) {
    const nextTitle = window.prompt("Görevi düzenle", item.title);
    if (!nextTitle || nextTitle.trim() === item.title) return;
    await window.courseBinder.updateTodoItemTitle(item.id, nextTitle);
    await onTodosChanged();
    onSuccess("Görev güncellendi.");
  }

  async function removeTodoItem(itemId: number) {
    if (!window.confirm("Bu görev silinsin mi?")) return;
    await window.courseBinder.deleteTodoItem(itemId);
    await onTodosChanged();
    onSuccess("Görev silindi.");
  }

  function renderPlannerCell(
    cell: {
      date: Date;
      isoDate: string;
      isCurrentMonth?: boolean;
      inRange?: boolean;
      isRangeStart?: boolean;
      isRangeEnd?: boolean;
    },
    options: { showMonthBadge?: boolean; hideOutsideRange?: boolean } = {}
  ) {
    const entry = entriesByDate.get(cell.isoDate) ?? null;
    const exams = examsByDate.get(cell.isoDate) ?? [];
    const isToday = sameCalendarDay(cell.date, today);
    const inRange = cell.inRange ?? true;
    const backgroundStyle =
      entry?.entry_type === "rest"
        ? { background: "var(--planner-rest-bg)" }
        : entry?.entry_type === "study" && entry.course_color
          ? entry.intensity === "half_day"
            ? { background: `linear-gradient(135deg, ${entry.course_color} 0 50%, var(--bg-surface) 50% 100%)` }
            : { background: entry.course_color }
          : undefined;
    const showMonthBadge = options.showMonthBadge && (cell.date.getDate() === 1 || cell.isRangeStart);

    return (
      <div
        key={cell.isoDate}
        className={[
          "planner-day",
          cell.isCurrentMonth === false ? "other-month" : "",
          isToday ? "today" : "",
          entry ? "has-entry" : "",
          inRange ? "" : "range-spacer"
        ].filter(Boolean).join(" ")}
        onDragOver={(event) => {
          if (!inRange && options.hideOutsideRange) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = "copy";
        }}
        onDrop={(event) => {
          if (!inRange && options.hideOutsideRange) return;
          event.preventDefault();
          const raw = event.dataTransfer.getData("application/coursebinder-planner");
          if (!raw) return;
          const item = JSON.parse(raw) as PlannerDragItem;
          void applyDrop(cell.isoDate, item);
        }}
        onClick={() => {
          if (entry) setSelectedEntry(entry);
        }}
      >
        {inRange ? (
          <>
            <div className="planner-day-header">
              <span className="planner-day-number">{cell.date.getDate()}</span>
              {isToday && <span className="planner-today-label">Bugün</span>}
            </div>
            {showMonthBadge && <div className="planner-month-badge">{monthLabel(cell.date)}</div>}
            {entry && (
              <div className="planner-entry-card" style={backgroundStyle}>
                <span className={entry.entry_type === "study" && entry.intensity === "full_day" ? "planner-entry-text invert" : "planner-entry-text"}>
                  {entry.entry_type === "rest" ? "İzin" : `${shortCourseLabel(entry.course_name ?? "Ders")} çalış`}
                </span>
                {entry.entry_type === "study" && (
                  <small className={entry.intensity === "full_day" ? "invert" : ""}>
                    {entry.intensity === "half_day" ? "Yarım gün" : "Tam gün"}
                  </small>
                )}
              </div>
            )}
            {exams.length > 0 && (
              <div className="planner-exam-list">
                {exams.map((course) => (
                  <span key={course.id} className="planner-exam-pill">
                    {shortCourseLabel(course.name)} sınavı
                  </span>
                ))}
              </div>
            )}
          </>
        ) : (
          <div className="planner-spacer" />
        )}
      </div>
    );
  }

  return (
    <section className="planner-shell">
      <aside className="planner-sidebar">
        <SectionToggle title="Planner araçları" isOpen={showPlannerTools} onToggle={() => setShowPlannerTools((current) => !current)}>
          <div className="planner-controls">
            <div className="planner-intensity-toggle">
              <button
                className={selectedIntensity === "full_day" ? "active" : ""}
                onClick={() => onChangeIntensity("full_day")}
              >
                Tam gün
              </button>
              <button
                className={selectedIntensity === "half_day" ? "active" : ""}
                onClick={() => onChangeIntensity("half_day")}
              >
                Yarım gün
              </button>
            </div>
            <div className="planner-legend">
              <span><i className="legend-swatch study" /> Ders çalışma günü</span>
              <span><i className="legend-swatch half" /> Yarım gün</span>
              <span><i className="legend-swatch rest" /> İzin günü</span>
              <span><i className="legend-swatch exam" /> Sınav</span>
            </div>
          </div>
        </SectionToggle>
        <SectionToggle title="Dersler" isOpen={showPlannerCourses} onToggle={() => setShowPlannerCourses((current) => !current)}>
          <button
            type="button"
            draggable
            className="planner-course-item planner-rest-item"
            onDragStart={(event) => setPlannerDragData(event, { entryType: "rest" })}
          >
            <span className="planner-color-chip rest" />
            <span>İzin günü</span>
          </button>
          <div className="planner-course-list">
            {courses.map((course) => {
              const plannedStudyDays = getPlannedStudyDays(course.id, course.exam_datetime, entries, today);
              return (
                <button
                  key={course.id}
                  type="button"
                  draggable
                  className="planner-course-item"
                  onDragStart={(event) => setPlannerDragData(event, { entryType: "study", courseId: course.id })}
                >
                  <span className="planner-color-chip" style={{ backgroundColor: course.color ?? "#94a3b8" }} />
                  <span className="planner-course-copy">
                    <strong>{course.name}</strong>
                    <small>{course.exam_datetime ? `${dateLabel(course.exam_datetime)} sinavi` : "Sinav tarihi yok"}</small>
                    {course.exam_datetime && plannedStudyDays !== null && (
                      <small>Planlanan çalışma: {plannedStudyDays.toFixed(1).replace(".0", "")} gün</small>
                    )}
                  </span>
                </button>
              );
            })}
            {courses.length === 0 && <p className="empty">Calisma plani icin once bir ders olusturun.</p>}
          </div>
        </SectionToggle>
        <SectionToggle title="Çalışma To-Do" isOpen={showPlannerTodos} onToggle={() => setShowPlannerTodos((current) => !current)}>
          <form className="planner-todo-create" onSubmit={createTodoGroup}>
            <input
              value={newGroupTitle}
              onChange={(event) => setNewGroupTitle(event.target.value)}
              placeholder="Başlık ekle"
            />
            <select value={newGroupCourseId} onChange={(event) => setNewGroupCourseId(event.target.value)}>
              <option value="general">Genel</option>
              {courses.map((course) => (
                <option key={course.id} value={course.id}>
                  {course.name}
                </option>
              ))}
            </select>
            <button type="submit">Başlık ekle</button>
          </form>
          <div className="planner-todo-groups">
            {todoGroups.map((group) => (
              <div key={group.id} className="planner-todo-group">
                <div className="planner-todo-group-header">
                  <div className="planner-todo-group-title">
                    <strong>{group.title}</strong>
                    <small>
                      {group.course_name ? (
                        <>
                          <span className="planner-color-chip" style={{ backgroundColor: group.course_color ?? "#94a3b8" }} />
                          {group.course_name}
                        </>
                      ) : (
                        "Genel"
                      )}
                    </small>
                  </div>
                  <div className="planner-todo-group-actions">
                    <button type="button" onClick={() => void renameTodoGroup(group)}>Yeniden adlandır</button>
                    <button type="button" onClick={() => void removeTodoGroup(group.id)}>Sil</button>
                  </div>
                </div>
                <div className="planner-todo-items">
                  {(todoItemsByGroup.get(group.id) ?? []).map((item) => (
                    <div key={item.id} className={item.is_done ? "planner-todo-item done" : "planner-todo-item"}>
                      <input type="checkbox" checked={Boolean(item.is_done)} onChange={() => void toggleTodoItem(item)} />
                      <span>{item.title}</span>
                      <button type="button" onClick={() => void editTodoItem(item)}>Duzenle</button>
                      <button type="button" onClick={() => void removeTodoItem(item.id)}>Sil</button>
                    </div>
                  ))}
                </div>
                <div className="planner-todo-add">
                  <input
                    value={taskDrafts[group.id] ?? ""}
                    onChange={(event) => setTaskDrafts((current) => ({ ...current, [group.id]: event.target.value }))}
                    placeholder="Görev ekle"
                  />
                  <button type="button" onClick={() => void addTodoItem(group.id)}>Görev ekle</button>
                </div>
              </div>
            ))}
            {todoGroups.length === 0 && <p className="empty">Henüz bir çalışma başlığı yok.</p>}
          </div>
        </SectionToggle>
      </aside>

      <div className="planner-main">
        <div className="planner-toolbar">
          <div className="planner-nav">
            {displayMode === "month" ? (
              <>
                <button onClick={() => onChangeMonth(addMonths(visibleMonth, -1))}>◀</button>
                <strong>{monthLabel(visibleMonth)}</strong>
                <button onClick={() => onChangeMonth(addMonths(visibleMonth, 1))}>▶</button>
                <button onClick={() => onChangeMonth(startOfMonth(new Date()))}>Bugün</button>
              </>
            ) : (
              <>
                <strong>
                  {lastExamDate
                    ? `${toPlannerDate(today)} - ${toPlannerDate(lastExamDate)}`
                    : "Geniş görünüm"}
                </strong>
                <button onClick={() => onChangeMonth(startOfMonth(new Date()))}>Bugün</button>
              </>
            )}
          </div>
          <div className="planner-view-toggle">
            <button className={displayMode === "month" ? "active" : ""} onClick={() => onChangeDisplayMode("month")}>
              Ay görünümü
            </button>
            <button className={displayMode === "expanded" ? "active" : ""} onClick={() => onChangeDisplayMode("expanded")}>
              Geniş görünüm
            </button>
          </div>
        </div>

        {displayMode === "month" ? (
          <div className="planner-calendar">
            {weekdayLabels.map((label) => (
              <div key={label} className="planner-weekday">{label}</div>
            ))}
            {monthGrid.map((cell) => renderPlannerCell(cell))}
          </div>
        ) : lastExamDate ? (
          <div className="planner-calendar expanded timeline">
            {weekdayLabels.map((label) => (
              <div key={label} className="planner-weekday">{label}</div>
            ))}
            {continuousGrid.map((cell) => renderPlannerCell(cell, { showMonthBadge: true, hideOutsideRange: true }))}
          </div>
        ) : (
          <div className="planner-empty-state">
            Geniş görünüm için en az bir dersin sınav tarihi girilmeli.
          </div>
        )}
      </div>

      {selectedEntry && (
        <div className="modal-backdrop">
          <div className="modal">
            <h3>Plan detayı</h3>
            <p className="settings-course-name">{selectedEntry.date}</p>
            <p>{selectedEntry.entry_type === "rest" ? "İzin günü" : selectedEntry.course_name}</p>
            <p>{selectedEntry.intensity === "half_day" ? "Yarım gün" : "Tam gün"}</p>
            <div className="modal-actions">
              {selectedEntry.entry_type === "study" && (
                <button type="button" onClick={() => void toggleEntryIntensity(selectedEntry)}>
                  Değiştir
                </button>
              )}
              <button type="button" onClick={() => setSelectedEntry(null)}>Kapat</button>
              <button className="primary" type="button" onClick={() => void removeEntry(selectedEntry.id)}>
                Sil
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

function ReviewList({
  course,
  topics,
  audioNotes,
  preferredAudioInputDeviceId,
  onAudioNotesChanged,
  onOpenQuestionWorkspace,
  onError,
  onSuccess
}: {
  course: Course;
  topics: Topic[];
  audioNotes: AudioNoteRecord[];
  preferredAudioInputDeviceId: string | null;
  onAudioNotesChanged: () => Promise<void>;
  onOpenQuestionWorkspace: (flag: ReviewFlag) => void;
  onError: (message: string) => void;
  onSuccess: (message: string) => void;
}) {
  const [activeReviewArea, setActiveReviewArea] = useState<"summary" | "questions">("summary");
  const [section, setSection] = useState<CourseSection | "all">("all");
  const [topicId, setTopicId] = useState<number | "all">("all");
  const [solution, setSolution] = useState<"all" | "has" | "none">("all");
  const [reviewCardMode, setReviewCardMode] = useState<"compact" | "detailed">("compact");
  const [showFilters, setShowFilters] = useState(true);
  const [flags, setFlags] = useState<ReviewFlag[]>([]);
  const [selectedReviewFlag, setSelectedReviewFlag] = useState<ReviewFlag | null>(null);
  const [expandedSummaryFlags, setExpandedSummaryFlags] = useState<number[]>([]);
  const [expandedQuestionFlags, setExpandedQuestionFlags] = useState<number[]>([]);
  const [isExportingSummary, setIsExportingSummary] = useState(false);
  const [isLoadingReview, setIsLoadingReview] = useState(true);

  const filters = useMemo(() => ({ section, topicId, solution }), [section, solution, topicId]);

  const loadReviewFlags = useCallback(async () => {
    setIsLoadingReview(true);
    const loaded = await window.courseBinder.listReviewFlags(course.id, filters) as ReviewFlag[];
    setFlags(loaded);
    setSelectedReviewFlag((current) =>
      current ? loaded.find((flag) => flag.id === current.id) ?? loaded[0] ?? null : loaded[0] ?? null
    );
    setIsLoadingReview(false);
  }, [course.id, filters]);

  useEffect(() => {
    loadReviewFlags().catch((error) => {
      setIsLoadingReview(false);
      onError(error instanceof Error ? error.message : "Review kayıtları yüklenemedi.");
    });
  }, [loadReviewFlags, onError]);

  useEffect(() => {
    setExpandedSummaryFlags((current) => current.filter((flagId) => flags.some((flag) => flag.id === flagId)));
    setExpandedQuestionFlags((current) => current.filter((flagId) => flags.some((flag) => flag.id === flagId)));
  }, [flags]);

  const audioByFlagId = useMemo(() => {
    const map = new Map<number, AudioNoteRecord>();
    for (const note of audioNotes) map.set(note.flag_id, note);
    return map;
  }, [audioNotes]);

  const summaryFlags = useMemo(
    () => flags.filter((flag) => flag.section_type === "lecture" || flag.show_in_lecture_summary === 1),
    [flags]
  );

  const questionFlags = useMemo(
    () => flags.filter((flag) => flag.section_type !== "lecture"),
    [flags]
  );

  useEffect(() => {
    setSelectedReviewFlag((current) => {
      if (!summaryFlags.length) return null;
      if (!current) return summaryFlags[0];
      return summaryFlags.find((flag) => flag.id === current.id) ?? summaryFlags[0];
    });
  }, [summaryFlags]);

  function getReviewTitle(flag: ReviewFlag) {
    return flag.title || `${sectionLabels[flag.section_type]} sayfa ${flag.page_number}`;
  }

  async function moveSummaryFlag(flagId: number, neighborFlagId: number | null) {
    if (!neighborFlagId) return;
    try {
      const reorderedFlags = [...flags];
      const sourceIndex = reorderedFlags.findIndex((flag) => flag.id === flagId);
      const targetIndex = reorderedFlags.findIndex((flag) => flag.id === neighborFlagId);
      if (sourceIndex < 0 || targetIndex < 0) return;
      const [movedFlag] = reorderedFlags.splice(sourceIndex, 1);
      reorderedFlags.splice(targetIndex, 0, movedFlag);
      await window.courseBinder.saveReviewFlagOrder(reorderedFlags.map((flag) => flag.id));
      await loadReviewFlags();
    } catch (error) {
      onError(error instanceof Error ? error.message : "Sıralama güncellenemedi.");
    }
  }

  async function exportSummaryAsPdf() {
    if (!summaryFlags.length || isExportingSummary) return;
    try {
      setIsExportingSummary(true);
      const pages = await Promise.all(summaryFlags.map(async (flag) => {
        const previewDataUrl = await getFlagPreviewSrc(flag);
        const page: SummaryPdfExportPage = {
          title: getReviewTitle(flag),
          topicName: flag.topic_name,
          sourceName: flag.original_file_name,
          note: flag.note,
          previewDataUrl
        };
        return page;
      }));
      await window.courseBinder.exportSummaryPdf(course.name, pages);
      onSuccess("Özet PDF dışa aktarıldı.");
    } catch (error) {
      onError(error instanceof Error ? error.message : "Özet PDF export edilemedi.");
    } finally {
      setIsExportingSummary(false);
    }
  }

  function renderSummaryCard(flag: ReviewFlag, index: number) {
    const isExpanded = expandedSummaryFlags.includes(flag.id);

    return (
      <article
        key={flag.id}
        className={[
          selectedReviewFlag?.id === flag.id ? "review-card active" : "review-card",
          reviewCardMode === "detailed" ? "detailed" : "compact"
        ].join(" ")}
      >
        <div className="review-card-topbar">
          <button
            type="button"
            className="review-card-expand"
            aria-expanded={isExpanded}
            onClick={(event) => {
              event.stopPropagation();
              setExpandedSummaryFlags((current) =>
                current.includes(flag.id)
                  ? current.filter((item) => item !== flag.id)
                  : [...current, flag.id]
              );
            }}
          >
            {isExpanded ? "Collapse" : "Expand"}
          </button>
          <div className="review-sort-actions">
            <button
              type="button"
              className="ghost-button"
              disabled={index === 0}
              onClick={(event) => {
                event.stopPropagation();
                void moveSummaryFlag(flag.id, summaryFlags[index - 1]?.id ?? null);
              }}
            >
              Yukarı
            </button>
            <button
              type="button"
              className="ghost-button"
              disabled={index === summaryFlags.length - 1}
              onClick={(event) => {
                event.stopPropagation();
                void moveSummaryFlag(flag.id, summaryFlags[index + 1]?.id ?? null);
              }}
            >
              Aşağı
            </button>
          </div>
        </div>
        <div
          className="review-card-hitbox"
          onClick={() => setSelectedReviewFlag(flag)}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              setSelectedReviewFlag(flag);
            }
          }}
          role="button"
          tabIndex={0}
        >
          <FlagPreview
            flag={flag}
            alt={`${flag.original_file_name} page ${flag.page_number} review preview`}
            className="review-card-preview"
            imageClassName="review-card-preview-image"
          />
          <div className={isExpanded ? "review-card-meta expanded" : "review-card-meta"}>
            <strong>{getReviewTitle(flag)}</strong>
            <span>{flag.topic_name} · {sectionLabels[flag.section_type]} · {flag.original_file_name}</span>
            <div className="review-card-meta-compact">
              <span>Page {flag.page_number}</span>
              <em>{flag.has_solution ? "Çözüm var" : "Çözüm yok"}</em>
              {flag.show_in_lecture_summary === 1 && flag.section_type !== "lecture" && (
                <span className="review-card-badge">Lecture kısmında</span>
              )}
            </div>
            {(isExpanded || reviewCardMode === "detailed") && (
              <div className="review-card-meta-details">
                <p>{flag.note || "Not yok"}</p>
              </div>
            )}
          </div>
        </div>
        <div className="review-card-footer">
          <ReviewCardAudioControls
            flagId={flag.id}
            audioNote={audioByFlagId.get(flag.id) ?? null}
            preferredAudioInputDeviceId={preferredAudioInputDeviceId}
            onAudioSaved={onAudioNotesChanged}
            onError={onError}
          />
        </div>
      </article>
    );
  }

  function renderQuestionItem(flag: ReviewFlag) {
    const isExpanded = expandedQuestionFlags.includes(flag.id);

    return (
      <article key={flag.id} className={isExpanded ? "question-review-item expanded" : "question-review-item"}>
        <button
          type="button"
          className="question-review-trigger"
          aria-expanded={isExpanded}
          onClick={() => {
            setExpandedQuestionFlags((current) =>
              current.includes(flag.id)
                ? current.filter((item) => item !== flag.id)
                : [...current, flag.id]
            );
          }}
        >
          <span>{getReviewTitle(flag)}</span>
          <small>{flag.topic_name}</small>
        </button>
        {isExpanded && (
          <div className="question-review-body">
            <FlagPreview
              flag={flag}
              alt={`${flag.original_file_name} page ${flag.page_number} question preview`}
              className="review-card-preview"
              imageClassName="review-card-preview-image"
            />
            <div className="question-review-meta">
              <span>{sectionLabels[flag.section_type]} · {flag.original_file_name} · Page {flag.page_number}</span>
              <p>{flag.note || "Bu soru için not yok."}</p>
            </div>
            <div className="question-review-actions">
              <button type="button" className="primary" onClick={() => onOpenQuestionWorkspace(flag)}>
                Soruyu aç
              </button>
              <ReviewCardAudioControls
                flagId={flag.id}
                audioNote={audioByFlagId.get(flag.id) ?? null}
                preferredAudioInputDeviceId={preferredAudioInputDeviceId}
                onAudioSaved={onAudioNotesChanged}
                onError={onError}
              />
            </div>
          </div>
        )}
      </article>
    );
  }

  return (
    <section className="review-list">
      <div className="review-toolbar">
        <div className="review-view-switch">
          <button type="button" className={reviewCardMode === "compact" ? "active" : ""} onClick={() => setReviewCardMode("compact")}>
            Kompakt kartlar
          </button>
          <button type="button" className={reviewCardMode === "detailed" ? "active" : ""} onClick={() => setReviewCardMode("detailed")}>
            Detaylı kartlar
          </button>
        </div>
        <button type="button" className="ghost-button" onClick={() => setShowFilters((current) => !current)}>
          {showFilters ? "Filtreleri gizle" : "Filtreleri göster"}
        </button>
      </div>
      {showFilters && (
        <div className="review-filters">
          <select value={section} onChange={(event) => setSection(event.target.value as CourseSection | "all")}>
            <option value="all">Tüm bölümler</option>
            {sections.map((item) => (
              <option key={item.id} value={item.id}>
                {item.label}
              </option>
            ))}
          </select>
          <select value={topicId} onChange={(event) => setTopicId(event.target.value === "all" ? "all" : Number(event.target.value))}>
            <option value="all">Tüm konular</option>
            {topics.map((topic) => (
              <option key={topic.id} value={topic.id}>
                {topic.name}
              </option>
            ))}
          </select>
          <select value={solution} onChange={(event) => setSolution(event.target.value as "all" | "has" | "none")}>
            <option value="all">Tüm çözüm durumları</option>
            <option value="has">Çözümü olanlar</option>
            <option value="none">Çözümü olmayanlar</option>
          </select>
        </div>
      )}
      <div className="review-area-switch">
        <button
          type="button"
          className={activeReviewArea === "summary" ? "active" : ""}
          onClick={() => setActiveReviewArea("summary")}
        >
          Konu özeti
        </button>
        <button
          type="button"
          className={activeReviewArea === "questions" ? "active" : ""}
          onClick={() => setActiveReviewArea("questions")}
        >
          Soru çözümü
        </button>
      </div>
      <div className="review-workspace">
        {isLoadingReview && <div className="inline-state">Review List yükleniyor...</div>}
        <div className="review-sections">
          {activeReviewArea === "summary" ? (
            <section className="review-section">
              <div className="review-section-header">
                <div className="review-section-copy">
                  <h3>Konu özeti</h3>
                  <span>{summaryFlags.length} kayıt</span>
                </div>
                <button
                  type="button"
                  className="primary"
                  disabled={!summaryFlags.length || isExportingSummary}
                  onClick={() => void exportSummaryAsPdf()}
                >
                  {isExportingSummary ? "Export hazırlanıyor..." : "Export as PDF"}
                </button>
              </div>
              <div className="review-cards">
                {summaryFlags.map((flag, index) => renderSummaryCard(flag, index))}
                {summaryFlags.length === 0 && <p className="empty-state compact">Bu bölüm için kayıt yok.</p>}
              </div>
            </section>
          ) : (
            <section className="review-section">
              <div className="review-section-header">
                <div className="review-section-copy">
                  <h3>Soru çözümü</h3>
                  <span>{questionFlags.length} soru</span>
                </div>
              </div>
              <div className="question-review-list">
                {questionFlags.map(renderQuestionItem)}
                {questionFlags.length === 0 && <p className="empty-state compact">Bu bölüm için soru yok.</p>}
              </div>
            </section>
          )}
        </div>
        {activeReviewArea === "summary" && <ReviewNotePanel flag={selectedReviewFlag} />}
      </div>
    </section>
  );
}

function ReviewNotePanel({ flag }: { flag: ReviewFlag | null }) {
  if (!flag) {
    return (
      <aside className="review-note-panel empty">
        Review List'ten bir kart seçince işaretlenen alan burada gösterilir.
      </aside>
    );
  }

  return (
    <aside className="review-note-panel">
      <h3>{flag.title || "Review alani"}</h3>
      <FlagPreview
        flag={flag}
        alt={`${flag.original_file_name} page ${flag.page_number} selected region preview`}
        className="review-page-preview"
      />
      <dl>
        <dt>Konu</dt>
        <dd>{flag.topic_name}</dd>
        <dt>Kaynak</dt>
        <dd>{flag.original_file_name}</dd>
        <dt>Bolum</dt>
        <dd>{sectionLabels[flag.section_type]}</dd>
        <dt>Sayfa</dt>
        <dd>{flag.page_number}</dd>
        <dt>Notlar</dt>
        <dd>{flag.note || "Bu alan icin not yok."}</dd>
        <dt>Cozum</dt>
        <dd>{flag.has_solution ? "Cozum var" : "Cozum yok"}</dd>
      </dl>
    </aside>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
