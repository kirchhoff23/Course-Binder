import { app, BrowserWindow, dialog, ipcMain, shell } from "electron";
import path from "node:path";
import fs from "node:fs";
import crypto from "node:crypto";
import initSqlJs, { type Database as SqlDatabase } from "sql.js";

type CourseSection = "lecture" | "exercise" | "exam_prep";
type FlagType = "lecture_highlight" | "exercise_question" | "exam_question";
type StudyPlanEntryType = "study" | "rest";
type StudyPlanIntensity = "full_day" | "half_day";
type Course = { id: number; name: string; created_at: string; exam_datetime: string | null; color: string | null };
type DocumentRecord = {
  id: number;
  course_id: number;
  section_type: CourseSection;
  original_file_name: string;
  stored_file_path: string;
  created_at: string;
};
type Topic = { id: number; course_id: number; name: string; created_at: string };
type FlagRecord = {
  id: number;
  course_id: number;
  document_id: number;
  section_type: CourseSection;
  topic_id: number;
  page_number: number;
  x: number;
  y: number;
  width: number;
  height: number;
  title: string | null;
  note: string | null;
  flag_type: FlagType;
  related_flag_id: number | null;
  solution_number: number | null;
  show_in_lecture_summary: 0 | 1;
  sort_order: number;
  created_at: string;
};
type SolutionTarget = {
  id: number;
  title: string | null;
  topic_name: string;
  section_type: CourseSection;
  page_number: number;
  original_file_name: string;
};
type SolutionRecord = {
  id: number;
  flag_id: number;
  solution_type: "text";
  content: string;
  created_at: string;
  updated_at: string;
};
type SolutionEntry = {
  id: number;
  flag_id: number;
  solution_type: "text";
  content: string;
  created_at: string;
  updated_at: string;
  legacy_solution_id: number | null;
};
type ReviewFlag = FlagRecord & {
  topic_name: string;
  original_file_name: string;
  has_solution: 0 | 1;
};
type SummaryPdfExportPage = {
  title: string;
  topicName: string;
  sourceName: string;
  note: string | null;
  previewDataUrl: string;
};
type ExamStatus = "draft" | "in_progress" | "completed";
type ExamRecord = {
  id: number;
  course_id: number;
  title: string;
  description: string | null;
  duration_minutes: number | null;
  formulary_document_id: number | null;
  status: ExamStatus;
  started_at: string | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
  formulary_name?: string | null;
};
type ExamQuestion = {
  id: number;
  exam_id: number;
  title: string | null;
  sort_order: number;
  created_at: string;
  updated_at: string;
  linked_flag_id: number | null;
  linked_flag_title: string | null;
};
type ExamQuestionRegion = {
  id: number;
  exam_question_id: number;
  document_id: number;
  page_number: number;
  x: number;
  y: number;
  width: number;
  height: number;
  sort_order: number;
  created_at: string;
  original_file_name: string | null;
};
type ExamAnswer = {
  id: number;
  exam_question_id: number;
  answer_text: string | null;
  created_at: string;
  updated_at: string;
};
type ExamFormularyDocument = {
  id: number;
  course_id: number;
  original_file_name: string;
  stored_file_path: string;
  source_document_id: number | null;
  created_at: string;
};
type ExamDetail = {
  exam: ExamRecord;
  questions: ExamQuestion[];
  regions: ExamQuestionRegion[];
  answers: ExamAnswer[];
  formulary: ExamFormularyDocument | null;
};
type QuestionWorkspaceSolutionFlag = FlagRecord & {
  topic_name: string;
  original_file_name: string;
};
type StudyPlanEntry = {
  id: number;
  course_id: number | null;
  entry_type: StudyPlanEntryType;
  date: string;
  intensity: StudyPlanIntensity;
  created_at: string;
  updated_at: string;
  course_name: string | null;
  course_color: string | null;
};
type TodoGroup = {
  id: number;
  course_id: number | null;
  title: string;
  sort_order: number;
  created_at: string;
  updated_at: string;
  course_name: string | null;
  course_color: string | null;
};
type TodoItem = {
  id: number;
  group_id: number;
  title: string;
  is_done: 0 | 1;
  sort_order: number;
  created_at: string;
  updated_at: string;
};
type AudioNoteRecord = {
  id: number;
  flag_id: number;
  file_path: string;
  mime_type: string;
  created_at: string;
  updated_at: string;
};
type DocumentLibraryEntry = DocumentRecord & {
  course_name: string;
  file_status: "Bulundu" | "Eksik" | "Yeniden bağlandı";
  resolved_file_path: string | null;
  last_checked_at: string;
};

app.setName("CourseBinder");
app.disableHardwareAcceleration();
app.commandLine.appendSwitch("disable-gpu");
app.commandLine.appendSwitch("disable-gpu-compositing");

function logMain(message: string, detail?: unknown) {
  if (detail === undefined) {
    console.log(`[main] ${message}`);
    return;
  }

  console.log(`[main] ${message}`, detail);
}

let mainWindow: BrowserWindow | null = null;
let db: SqlDatabase;
let sqlModule: Awaited<ReturnType<typeof initSqlJs>>;
let dataRoot = "";
let pdfRoot = "";
let databasePath = "";
let audioNotesRoot = "";
let examFormularyRoot = "";

const sectionFlagType: Record<CourseSection, FlagRecord["flag_type"]> = {
  lecture: "lecture_highlight",
  exercise: "exercise_question",
  exam_prep: "exam_question"
};
const plannerColors = [
  "#f59e0b",
  "#10b981",
  "#3b82f6",
  "#ef4444",
  "#8b5cf6",
  "#14b8a6",
  "#f97316",
  "#84cc16",
  "#ec4899",
  "#06b6d4"
];

function now() {
  return new Date().toISOString();
}

function ensureDataDir() {
  dataRoot = app.getPath("userData");
  pdfRoot = path.join(dataRoot, "pdfs");
  audioNotesRoot = path.join(dataRoot, "audio-notes");
  examFormularyRoot = path.join(dataRoot, "exam-formularies");
  fs.mkdirSync(pdfRoot, { recursive: true });
  fs.mkdirSync(audioNotesRoot, { recursive: true });
  fs.mkdirSync(examFormularyRoot, { recursive: true });
}

function persistDb() {
  fs.writeFileSync(databasePath, Buffer.from(db.export()));
}

function loadDatabaseFromDisk() {
  if (!sqlModule) throw new Error("Database module not initialized.");
  db = fs.existsSync(databasePath)
    ? new sqlModule.Database(fs.readFileSync(databasePath))
    : new sqlModule.Database();
}

function all<T>(sql: string, params: Array<string | number | null> = []) {
  const stmt = db.prepare(sql);
  stmt.bind(params);
  const rows: T[] = [];
  while (stmt.step()) rows.push(stmt.getAsObject() as T);
  stmt.free();
  return rows;
}

function get<T>(sql: string, params: Array<string | number | null> = []) {
  return all<T>(sql, params)[0];
}

function run(sql: string, params: Array<string | number | null> = []) {
  db.run(sql, params);
  const row = get<{ id: number }>("SELECT last_insert_rowid() AS id");
  persistDb();
  return row?.id;
}

function hasColumn(table: string, column: string) {
  return all<{ name: string }>(`PRAGMA table_info(${table})`).some((info) => info.name === column);
}

function assignCourseColor(courseId: number) {
  const usedColors = new Set(all<{ color: string | null }>("SELECT color FROM courses WHERE color IS NOT NULL").map((row) => row.color));
  const availableColors = plannerColors.filter((color) => !usedColors.has(color));
  const pool = availableColors.length > 0 ? availableColors : plannerColors;
  const color = pool[crypto.randomInt(0, pool.length)];
  run("UPDATE courses SET color = ? WHERE id = ?", [color, courseId]);
  return color;
}

function ensureCourseColors() {
  const coursesWithoutColor = all<{ id: number }>("SELECT id FROM courses WHERE color IS NULL OR TRIM(color) = ''");
  for (const course of coursesWithoutColor) assignCourseColor(course.id);
}

function nextSortOrder(table: "todo_groups" | "todo_items", column: "sort_order", extraWhere = "", params: Array<string | number | null> = []) {
  const whereClause = extraWhere ? ` WHERE ${extraWhere}` : "";
  const row = get<{ value: number }>(`SELECT COALESCE(MAX(${column}), 0) + 1 AS value FROM ${table}${whereClause}`, params);
  return row?.value ?? 1;
}

function nextFlagSortOrder(courseId: number) {
  const row = get<{ value: number }>(
    "SELECT COALESCE(MAX(sort_order), 0) + 1 AS value FROM flags WHERE course_id = ?",
    [courseId]
  );
  return row?.value ?? 1;
}

function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll("\"", "&quot;")
    .replaceAll("'", "&#39;");
}

function getSettingValue(key: string) {
  return get<{ value: string | null }>("SELECT value FROM app_settings WHERE key = ?", [key])?.value ?? null;
}

function resolveDocumentFilePath(document: Pick<DocumentRecord, "stored_file_path" | "original_file_name">) {
  if (document.stored_file_path && fs.existsSync(document.stored_file_path)) {
    return {
      filePath: document.stored_file_path,
      status: "Bulundu" as const
    };
  }

  const sourceFolder = getSettingValue("source_pdf_folder_path");
  if (sourceFolder) {
    const candidate = path.join(sourceFolder, document.original_file_name);
    if (fs.existsSync(candidate)) {
      return {
        filePath: candidate,
        status: "Yeniden bağlandı" as const
      };
    }
  }

  return {
    filePath: null,
    status: "Eksik" as const
  };
}

function resolveDocumentFilePathById(documentId: number) {
  const document = get<DocumentRecord>("SELECT * FROM documents WHERE id = ?", [documentId]);
  if (!document) throw new Error("Document not found.");
  return resolveDocumentFilePath(document);
}

function resolveFormularyFilePath(formulary: Pick<ExamFormularyDocument, "stored_file_path" | "original_file_name" | "source_document_id">) {
  if (formulary.source_document_id) {
    const resolvedDocument = resolveDocumentFilePathById(formulary.source_document_id);
    if (resolvedDocument.filePath) {
      return {
        filePath: resolvedDocument.filePath,
        status: resolvedDocument.status
      };
    }
  }

  if (formulary.stored_file_path && fs.existsSync(formulary.stored_file_path)) {
    return {
      filePath: formulary.stored_file_path,
      status: "Bulundu" as const
    };
  }

  const sourceFolder = getSettingValue("source_pdf_folder_path");
  if (sourceFolder) {
    const candidate = path.join(sourceFolder, formulary.original_file_name);
    if (fs.existsSync(candidate)) {
      return {
        filePath: candidate,
        status: "Yeniden bağlandı" as const
      };
    }
  }

  return {
    filePath: null,
    status: "Eksik" as const
  };
}

function createPortableFileName(originalFileName: string, usedNames: Set<string>) {
  const parsed = path.parse(originalFileName);
  const extension = parsed.ext || ".pdf";
  const baseName = parsed.name || "document";
  let candidate = `${baseName}${extension}`;
  let suffix = 2;
  while (usedNames.has(candidate.toLowerCase())) {
    candidate = `${baseName}__${suffix}${extension}`;
    suffix += 1;
  }
  usedNames.add(candidate.toLowerCase());
  return candidate;
}

function nextExamQuestionSortOrder(examId: number) {
  const row = get<{ value: number }>(
    "SELECT COALESCE(MAX(sort_order), 0) + 1 AS value FROM exam_questions WHERE exam_id = ?",
    [examId]
  );
  return row?.value ?? 1;
}

function nextExamQuestionRegionSortOrder(examQuestionId: number) {
  const row = get<{ value: number }>(
    "SELECT COALESCE(MAX(sort_order), 0) + 1 AS value FROM exam_question_regions WHERE exam_question_id = ?",
    [examQuestionId]
  );
  return row?.value ?? 1;
}

async function initDb() {
  logMain("Initializing database");
  ensureDataDir();
  databasePath = path.join(dataRoot, "coursebinder.sqlite");
  sqlModule = await initSqlJs({
    locateFile: (file) => path.join(app.getAppPath(), "node_modules", "sql.js", "dist", file)
  });
  loadDatabaseFromDisk();
  db.exec(`
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS courses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      created_at TEXT NOT NULL,
      exam_datetime TEXT,
      color TEXT
    );

    CREATE TABLE IF NOT EXISTS documents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
      section_type TEXT NOT NULL CHECK(section_type IN ('lecture','exercise','exam_prep')),
      original_file_name TEXT NOT NULL,
      stored_file_path TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS topics (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE(course_id, name)
    );

    CREATE TABLE IF NOT EXISTS flags (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
      document_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
      section_type TEXT NOT NULL CHECK(section_type IN ('lecture','exercise','exam_prep')),
      topic_id INTEGER NOT NULL REFERENCES topics(id) ON DELETE CASCADE,
      page_number INTEGER NOT NULL,
      x REAL NOT NULL,
      y REAL NOT NULL,
      width REAL NOT NULL,
      height REAL NOT NULL,
      title TEXT,
      note TEXT,
      flag_type TEXT NOT NULL CHECK(flag_type IN ('lecture_highlight','exercise_question','exam_question')),
      related_flag_id INTEGER REFERENCES flags(id) ON DELETE SET NULL,
      solution_number INTEGER,
      show_in_lecture_summary INTEGER NOT NULL DEFAULT 0,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS solutions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      flag_id INTEGER NOT NULL UNIQUE REFERENCES flags(id) ON DELETE CASCADE,
      solution_type TEXT NOT NULL CHECK(solution_type IN ('text')),
      content TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS study_plan_entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      course_id INTEGER REFERENCES courses(id) ON DELETE CASCADE,
      entry_type TEXT NOT NULL CHECK(entry_type IN ('study', 'rest')),
      date TEXT NOT NULL,
      intensity TEXT NOT NULL CHECK(intensity IN ('full_day', 'half_day')),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS todo_groups (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      course_id INTEGER REFERENCES courses(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS todo_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      group_id INTEGER NOT NULL REFERENCES todo_groups(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      is_done INTEGER NOT NULL DEFAULT 0,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS audio_notes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      flag_id INTEGER NOT NULL UNIQUE REFERENCES flags(id) ON DELETE CASCADE,
      file_path TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value TEXT,
      updated_at TEXT
    );

    CREATE TABLE IF NOT EXISTS solution_entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      flag_id INTEGER NOT NULL REFERENCES flags(id) ON DELETE CASCADE,
      solution_type TEXT NOT NULL CHECK(solution_type IN ('text')),
      content TEXT NOT NULL,
      legacy_solution_id INTEGER UNIQUE,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS exam_formulary_documents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
      original_file_name TEXT NOT NULL,
      stored_file_path TEXT NOT NULL,
      source_document_id INTEGER REFERENCES documents(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS exams (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      description TEXT,
      duration_minutes INTEGER,
      formulary_document_id INTEGER REFERENCES exam_formulary_documents(id) ON DELETE SET NULL,
      status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft', 'in_progress', 'completed')),
      started_at TEXT,
      completed_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS exam_questions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      exam_id INTEGER NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
      title TEXT,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS exam_question_regions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      exam_question_id INTEGER NOT NULL REFERENCES exam_questions(id) ON DELETE CASCADE,
      document_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
      page_number INTEGER NOT NULL,
      x REAL NOT NULL,
      y REAL NOT NULL,
      width REAL NOT NULL,
      height REAL NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS exam_answers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      exam_question_id INTEGER NOT NULL UNIQUE REFERENCES exam_questions(id) ON DELETE CASCADE,
      answer_text TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS exam_question_links (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      exam_question_id INTEGER NOT NULL UNIQUE REFERENCES exam_questions(id) ON DELETE CASCADE,
      flag_id INTEGER REFERENCES flags(id) ON DELETE SET NULL
    );
  `);
  if (!hasColumn("courses", "exam_datetime")) {
    db.run("ALTER TABLE courses ADD COLUMN exam_datetime TEXT");
  }
  if (!hasColumn("courses", "color")) {
    db.run("ALTER TABLE courses ADD COLUMN color TEXT");
  }
  if (!hasColumn("flags", "related_flag_id")) {
    db.run("ALTER TABLE flags ADD COLUMN related_flag_id INTEGER REFERENCES flags(id) ON DELETE SET NULL");
  }
  if (!hasColumn("flags", "solution_number")) {
    db.run("ALTER TABLE flags ADD COLUMN solution_number INTEGER");
  }
  if (!hasColumn("flags", "show_in_lecture_summary")) {
    db.run("ALTER TABLE flags ADD COLUMN show_in_lecture_summary INTEGER NOT NULL DEFAULT 0");
  }
  if (!hasColumn("flags", "sort_order")) {
    db.run("ALTER TABLE flags ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0");
    const orderedFlags = all<{ id: number }>(
      `SELECT id
       FROM flags
       ORDER BY course_id ASC, COALESCE(related_flag_id, id) ASC, COALESCE(solution_number, 0) ASC, created_at ASC`
    );
    orderedFlags.forEach((flag, index) => {
      db.run("UPDATE flags SET sort_order = ? WHERE id = ?", [index + 1, flag.id]);
    });
  }
  if (!hasColumn("exams", "started_at")) {
    db.run("ALTER TABLE exams ADD COLUMN started_at TEXT");
  }
  if (!hasColumn("exams", "completed_at")) {
    db.run("ALTER TABLE exams ADD COLUMN completed_at TEXT");
  }
  if (!hasColumn("app_settings", "updated_at")) {
    db.run("ALTER TABLE app_settings ADD COLUMN updated_at TEXT");
    db.run("UPDATE app_settings SET updated_at = ? WHERE updated_at IS NULL", [now()]);
  }
  for (const legacySolution of all<SolutionRecord>("SELECT * FROM solutions")) {
    const migrated = get<{ id: number }>("SELECT id FROM solution_entries WHERE legacy_solution_id = ?", [legacySolution.id]);
    if (migrated) continue;
    run(
      `INSERT INTO solution_entries (flag_id, solution_type, content, legacy_solution_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        legacySolution.flag_id,
        legacySolution.solution_type,
        legacySolution.content,
        legacySolution.id,
        legacySolution.created_at,
        legacySolution.updated_at
      ]
    );
  }
  ensureCourseColors();
  persistDb();
  logMain("Database ready", { databasePath });
}

function createWindow() {
  logMain("Creating browser window");
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 1100,
    minHeight: 720,
    show: true,
    backgroundColor: "#f8fafc",
    webPreferences: {
      preload: path.join(__dirname, "../preload/preload.js"),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  mainWindow.on("ready-to-show", () => {
    logMain("Window ready-to-show");
  });

  mainWindow.on("show", () => {
    logMain("Window shown");
    mainWindow?.focus();
  });

  mainWindow.on("closed", () => {
    logMain("Window closed");
  });

  mainWindow.webContents.on("did-fail-load", (_event, errorCode, errorDescription) => {
    console.error("[main] Renderer load failed", { errorCode, errorDescription });
    mainWindow?.show();
  });

  mainWindow.webContents.on("did-finish-load", () => {
    logMain("Renderer finished load");
    mainWindow?.show();
  });

  const devServerUrl = process.env.VITE_DEV_SERVER_URL;
  if (devServerUrl) {
    logMain("Loading dev server URL", { devServerUrl });
    void mainWindow.loadURL(devServerUrl).catch((error) => {
      console.error("[main] Failed to load dev server URL", error);
      mainWindow?.show();
    });
  } else {
    logMain("Loading built renderer file");
    void mainWindow.loadFile(path.join(__dirname, "../../dist-renderer/index.html")).catch((error) => {
      console.error("[main] Failed to load renderer file", error);
      mainWindow?.show();
    });
  }

  mainWindow.show();
  mainWindow.focus();
}

function clampRegion(value: number) {
  return Math.max(0, Math.min(1, value));
}

app.whenReady()
  .then(async () => {
    logMain("App ready");
    await initDb();
    createWindow();
  })
  .catch((error) => {
    console.error("[main] Startup failed", error);
  });

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

app.on("activate", () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});

function getExamRecord(examId: number) {
  return get<ExamRecord>(
    `SELECT exams.*, exam_formulary_documents.original_file_name AS formulary_name
     FROM exams
     LEFT JOIN exam_formulary_documents ON exam_formulary_documents.id = exams.formulary_document_id
     WHERE exams.id = ?`,
    [examId]
  );
}

function getExamDetail(examId: number): ExamDetail {
  const exam = getExamRecord(examId);
  if (!exam) throw new Error("Sınav bulunamadı.");
  const questions = all<ExamQuestion>(
    `SELECT exam_questions.*, exam_question_links.flag_id AS linked_flag_id, flags.title AS linked_flag_title
     FROM exam_questions
     LEFT JOIN exam_question_links ON exam_question_links.exam_question_id = exam_questions.id
     LEFT JOIN flags ON flags.id = exam_question_links.flag_id
     WHERE exam_questions.exam_id = ?
     ORDER BY exam_questions.sort_order ASC, exam_questions.created_at ASC`,
    [examId]
  );
  const regions = all<ExamQuestionRegion>(
    `SELECT exam_question_regions.*, documents.original_file_name
     FROM exam_question_regions
     JOIN exam_questions ON exam_questions.id = exam_question_regions.exam_question_id
     JOIN documents ON documents.id = exam_question_regions.document_id
     WHERE exam_questions.exam_id = ?
     ORDER BY exam_questions.sort_order ASC, exam_question_regions.sort_order ASC, exam_question_regions.created_at ASC`,
    [examId]
  );
  const answers = all<ExamAnswer>(
    `SELECT exam_answers.*
     FROM exam_answers
     JOIN exam_questions ON exam_questions.id = exam_answers.exam_question_id
     WHERE exam_questions.exam_id = ?`,
    [examId]
  );
  const formulary = exam.formulary_document_id
    ? get<ExamFormularyDocument>("SELECT * FROM exam_formulary_documents WHERE id = ?", [exam.formulary_document_id])
    : null;
  return { exam, questions, regions, answers, formulary };
}

ipcMain.handle("app:getStorageInfo", () => ({
  dataRoot,
  pdfRoot,
  databasePath
}));

ipcMain.handle("app:openPath", async (_event, targetPath: string, mode: "file" | "directory" = "directory") => {
  if (!targetPath) throw new Error("Yol bulunamadı.");
  if (mode === "file") {
    shell.showItemInFolder(targetPath);
    return { success: true };
  }
  const result = await shell.openPath(targetPath);
  if (result) throw new Error(result);
  return { success: true };
});

ipcMain.handle("courses:list", () => {
  ensureCourseColors();
  return all<Course>("SELECT * FROM courses ORDER BY created_at DESC");
});

ipcMain.handle("courses:create", (_event, name: string) => {
  const cleanName = name.trim();
  if (!cleanName) throw new Error("Course name is required.");
  const id = run("INSERT INTO courses (name, created_at) VALUES (?, ?)", [cleanName, now()]);
  if (id) assignCourseColor(id);
  return get<Course>("SELECT * FROM courses WHERE id = ?", [id ?? null]);
});

ipcMain.handle("courses:updateExam", (_event, courseId: number, examDatetime: string | null) => {
  if (examDatetime) {
    const parsed = new Date(examDatetime);
    if (!Number.isFinite(parsed.getTime())) throw new Error("Invalid exam date.");
  }
  run("UPDATE courses SET exam_datetime = ? WHERE id = ?", [examDatetime, courseId]);
  return get<Course>("SELECT * FROM courses WHERE id = ?", [courseId]);
});

ipcMain.handle("documents:list", (_event, courseId: number, section: CourseSection) => {
  return all<DocumentRecord>(
    "SELECT * FROM documents WHERE course_id = ? AND section_type = ? ORDER BY created_at DESC",
    [courseId, section]
  );
});

ipcMain.handle("documents:listLibrary", () => {
  const checkedAt = now();
  const documents = all<(DocumentRecord & { course_name: string })>(
    `SELECT documents.*, courses.name AS course_name
     FROM documents
     JOIN courses ON courses.id = documents.course_id
     ORDER BY documents.original_file_name COLLATE NOCASE ASC, documents.created_at ASC`
  );
  return documents.map((document) => {
    const resolved = resolveDocumentFilePath(document);
    const entry: DocumentLibraryEntry = {
      ...document,
      file_status: resolved.status,
      resolved_file_path: resolved.filePath,
      last_checked_at: checkedAt
    };
    return entry;
  });
});

ipcMain.handle("documents:importPdf", async (_event, courseId: number, section: CourseSection) => {
  const result = await dialog.showOpenDialog(mainWindow!, {
    title: "Import PDF",
    filters: [{ name: "PDF files", extensions: ["pdf"] }],
    properties: ["openFile"]
  });
  if (result.canceled || !result.filePaths[0]) return null;

  const sourcePath = result.filePaths[0];
  const originalFileName = path.basename(sourcePath);
  const coursePdfDir = path.join(pdfRoot, String(courseId), section);
  fs.mkdirSync(coursePdfDir, { recursive: true });
  const storedName = `${crypto.randomUUID()}-${originalFileName}`;
  const storedPath = path.join(coursePdfDir, storedName);

  // Non-destructive principle: imported PDFs are copied once and then only read.
  fs.copyFileSync(sourcePath, storedPath, fs.constants.COPYFILE_EXCL);
  const id = run(`
    INSERT INTO documents (course_id, section_type, original_file_name, stored_file_path, created_at)
    VALUES (?, ?, ?, ?, ?)
  `, [courseId, section, originalFileName, storedPath, now()]);

  return get<DocumentRecord>("SELECT * FROM documents WHERE id = ?", [id ?? null]);
});

ipcMain.handle("documents:readPdf", (_event, documentId: number) => {
  const resolved = resolveDocumentFilePathById(documentId);
  if (!resolved.filePath) throw new Error("Document not found.");
  return fs.readFileSync(resolved.filePath);
});

ipcMain.handle("documents:delete", (_event, documentId: number) => {
  const documentRecord = get<DocumentRecord>("SELECT * FROM documents WHERE id = ?", [documentId]);
  if (!documentRecord) throw new Error("PDF bulunamadı.");

  run("DELETE FROM documents WHERE id = ?", [documentId]);

  if (documentRecord.stored_file_path && fs.existsSync(documentRecord.stored_file_path)) {
    try {
      fs.unlinkSync(documentRecord.stored_file_path);
    } catch (error) {
      logMain("Stored PDF could not be removed after database delete", {
        documentId,
        storedPath: documentRecord.stored_file_path,
        error: error instanceof Error ? error.message : String(error)
      });
    }
  }

  return { success: true };
});

ipcMain.handle("documents:chooseSourceFolder", async () => {
  const result = await dialog.showOpenDialog(mainWindow!, {
    title: "Kaynak PDF klasörü seç",
    properties: ["openDirectory"]
  });
  if (result.canceled || !result.filePaths[0]) return null;
  return result.filePaths[0];
});

ipcMain.handle("documents:relinkFromSourceFolder", () => {
  const checkedAt = now();
  const documents = all<DocumentRecord>("SELECT * FROM documents ORDER BY created_at ASC");
  let foundCount = 0;
  let missingCount = 0;
  documents.forEach((document) => {
    const resolved = resolveDocumentFilePath(document);
    if (resolved.filePath) {
      foundCount += 1;
    } else {
      missingCount += 1;
    }
  });
  return {
    foundCount,
    missingCount,
    checkedAt
  };
});

ipcMain.handle("library:exportPortablePackage", async () => {
  const exportRootResult = await dialog.showOpenDialog(mainWindow!, {
    title: "Paylaşım paketi klasörü seç",
    properties: ["openDirectory", "createDirectory"]
  });
  if (exportRootResult.canceled || !exportRootResult.filePaths[0]) return { canceled: true };

  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const packageDir = path.join(exportRootResult.filePaths[0], `CourseBinder_Export_${timestamp}`);
  const pdfDir = path.join(packageDir, "PDFs");
  fs.mkdirSync(pdfDir, { recursive: true });

  persistDb();
  fs.copyFileSync(databasePath, path.join(packageDir, "coursebinder.sqlite"));

  const usedNames = new Set<string>();
  const documentRows = all<(DocumentRecord & { course_name: string })>(
    `SELECT documents.*, courses.name AS course_name
     FROM documents
     JOIN courses ON courses.id = documents.course_id
     ORDER BY documents.created_at ASC`
  );
  const formularyRows = all<(ExamFormularyDocument & { course_name: string; exam_title: string })>(
    `SELECT exam_formulary_documents.*, courses.name AS course_name, exams.title AS exam_title
     FROM exam_formulary_documents
     JOIN courses ON courses.id = exam_formulary_documents.course_id
     LEFT JOIN exams ON exams.formulary_document_id = exam_formulary_documents.id
     ORDER BY exam_formulary_documents.created_at ASC`
  );

  const manifestDocuments: Array<Record<string, unknown>> = [];
  const missingDocuments: Array<Record<string, unknown>> = [];
  const requiredLines = ["CourseBinder required PDF files", ""];

  for (const document of documentRows) {
    const resolved = resolveDocumentFilePath(document);
    const sectionType = document.section_type;
    if (resolved.filePath) {
      const exportedFileName = createPortableFileName(document.original_file_name, usedNames);
      fs.copyFileSync(resolved.filePath, path.join(pdfDir, exportedFileName));
      manifestDocuments.push({
        kind: "document",
        documentId: document.id,
        courseName: document.course_name,
        sectionType,
        originalFileName: document.original_file_name,
        exportedFileName,
        status: "included"
      });
      requiredLines.push(`Course: ${document.course_name}`);
      requiredLines.push(`Section: ${sectionType}`);
      requiredLines.push(`File: ${document.original_file_name}`);
      requiredLines.push("Status: included");
      requiredLines.push("");
    } else {
      missingDocuments.push({
        kind: "document",
        documentId: document.id,
        courseName: document.course_name,
        sectionType,
        originalFileName: document.original_file_name,
        status: "missing"
      });
      requiredLines.push(`Course: ${document.course_name}`);
      requiredLines.push(`Section: ${sectionType}`);
      requiredLines.push(`File: ${document.original_file_name}`);
      requiredLines.push("Status: missing");
      requiredLines.push("");
    }
  }

  for (const formulary of formularyRows) {
    const resolved = resolveFormularyFilePath(formulary);
    if (resolved.filePath) {
      const exportedFileName = createPortableFileName(formulary.original_file_name, usedNames);
      fs.copyFileSync(resolved.filePath, path.join(pdfDir, exportedFileName));
      manifestDocuments.push({
        kind: "formulary",
        formularyId: formulary.id,
        courseName: formulary.course_name,
        sectionType: "Formulary",
        examTitle: formulary.exam_title,
        originalFileName: formulary.original_file_name,
        exportedFileName,
        status: "included"
      });
      requiredLines.push(`Course: ${formulary.course_name}`);
      requiredLines.push("Section: Formulary");
      requiredLines.push(`File: ${formulary.original_file_name}`);
      requiredLines.push("Status: included");
      requiredLines.push("");
    } else {
      missingDocuments.push({
        kind: "formulary",
        formularyId: formulary.id,
        courseName: formulary.course_name,
        sectionType: "Formulary",
        examTitle: formulary.exam_title,
        originalFileName: formulary.original_file_name,
        status: "missing"
      });
      requiredLines.push(`Course: ${formulary.course_name}`);
      requiredLines.push("Section: Formulary");
      requiredLines.push(`File: ${formulary.original_file_name}`);
      requiredLines.push("Status: missing");
      requiredLines.push("");
    }
  }

  const manifest = {
    exportedAt: now(),
    app: "CourseBinder",
    version: 1,
    databaseFile: "coursebinder.sqlite",
    pdfFolder: "PDFs",
    documents: manifestDocuments,
    missingDocuments
  };

  fs.writeFileSync(path.join(packageDir, "manifest.json"), JSON.stringify(manifest, null, 2), "utf8");
  fs.writeFileSync(path.join(packageDir, "required-files.txt"), requiredLines.join("\n"), "utf8");
  fs.writeFileSync(
    path.join(packageDir, "missing-files.txt"),
    missingDocuments.map((item) => `${String(item.originalFileName)} | ${String(item.courseName)} | ${String(item.sectionType)}`).join("\n"),
    "utf8"
  );

  return {
    canceled: false,
    packageDir,
    includedCount: manifestDocuments.length,
    missingCount: missingDocuments.length
  };
});

ipcMain.handle("library:importPortablePackage", async () => {
  const result = await dialog.showOpenDialog(mainWindow!, {
    title: "Paylaşım paketini seç",
    properties: ["openDirectory"]
  });
  if (result.canceled || !result.filePaths[0]) return { canceled: true };

  const packageDir = result.filePaths[0];
  const databaseFile = path.join(packageDir, "coursebinder.sqlite");
  const manifestFile = path.join(packageDir, "manifest.json");
  const pdfFolder = path.join(packageDir, "PDFs");
  if (!fs.existsSync(databaseFile) || !fs.existsSync(manifestFile) || !fs.existsSync(pdfFolder)) {
    throw new Error("Seçilen klasör geçerli bir paylaşım paketi değil.");
  }

  const backupPath = `${databasePath}.backup-${Date.now()}`;
  persistDb();
  if (fs.existsSync(databasePath)) {
    fs.copyFileSync(databasePath, backupPath);
  }
  fs.copyFileSync(databaseFile, databasePath);
  loadDatabaseFromDisk();

  const existing = get<{ key: string }>("SELECT key FROM app_settings WHERE key = ?", ["source_pdf_folder_path"]);
  if (existing) {
    run("UPDATE app_settings SET value = ?, updated_at = ? WHERE key = ?", [pdfFolder, now(), "source_pdf_folder_path"]);
  } else {
    run("INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)", ["source_pdf_folder_path", pdfFolder, now()]);
  }

  const relinkSummary = (() => {
    const documents = all<DocumentRecord>("SELECT * FROM documents ORDER BY created_at ASC");
    let foundCount = 0;
    let missingCount = 0;
    documents.forEach((document) => {
      const resolved = resolveDocumentFilePath(document);
      if (resolved.filePath) foundCount += 1;
      else missingCount += 1;
    });
    return { foundCount, missingCount };
  })();

  return {
    canceled: false,
    packageDir,
    databaseImported: true,
    pdfFolder,
    relinkedCount: relinkSummary.foundCount,
    missingCount: relinkSummary.missingCount,
    backupPath
  };
});

ipcMain.handle("topics:list", (_event, courseId: number) => {
  return all<Topic>("SELECT * FROM topics WHERE course_id = ? ORDER BY name", [courseId]);
});

ipcMain.handle("topics:create", (_event, courseId: number, name: string) => {
  const cleanName = name.trim();
  if (!cleanName) throw new Error("Topic name is required.");
  run("INSERT OR IGNORE INTO topics (course_id, name, created_at) VALUES (?, ?, ?)", [courseId, cleanName, now()]);
  return get<Topic>("SELECT * FROM topics WHERE course_id = ? AND name = ?", [courseId, cleanName]);
});

ipcMain.handle("flags:listForPage", (_event, documentId: number, pageNumber: number) => {
  return all<FlagRecord>(
    "SELECT * FROM flags WHERE document_id = ? AND page_number = ? ORDER BY COALESCE(solution_number, 0), created_at",
    [documentId, pageNumber]
  );
});

ipcMain.handle("flags:listSolutionTargets", (_event, courseId: number) => {
  return all<SolutionTarget>(`
    SELECT
      flags.id,
      flags.title,
      topics.name AS topic_name,
      flags.section_type,
      flags.page_number,
      documents.original_file_name
    FROM flags
    JOIN topics ON topics.id = flags.topic_id
    JOIN documents ON documents.id = flags.document_id
    WHERE flags.course_id = ?
      AND flags.section_type IN ('exercise', 'exam_prep')
      AND flags.related_flag_id IS NULL
    ORDER BY flags.section_type, flags.page_number, flags.created_at
  `, [courseId]);
});

ipcMain.handle("flags:getNextSolutionNumber", (_event, relatedFlagId: number) => {
  const row = get<{ value: number }>(
    "SELECT COALESCE(MAX(solution_number), 0) + 1 AS value FROM flags WHERE related_flag_id = ?",
    [relatedFlagId]
  );
  return row?.value ?? 1;
});

ipcMain.handle("flags:listRelatedSolutions", (_event, questionFlagId: number) => {
  return all<QuestionWorkspaceSolutionFlag>(`
    SELECT
      flags.*,
      topics.name AS topic_name,
      documents.original_file_name
    FROM flags
    JOIN topics ON topics.id = flags.topic_id
    JOIN documents ON documents.id = flags.document_id
    WHERE flags.related_flag_id = ?
    ORDER BY COALESCE(flags.solution_number, 0) ASC, flags.created_at ASC
  `, [questionFlagId]);
});

ipcMain.handle("flags:delete", (_event, flagId: number) => {
  run("DELETE FROM flags WHERE id = ?", [flagId]);
  return { success: true };
});

ipcMain.handle(
  "flags:create",
  (
    _event,
    input: {
      course_id: number;
      document_id: number;
      section_type: CourseSection;
      topic_id: number;
      page_number: number;
      x: number;
      y: number;
      width: number;
      height: number;
      title?: string;
      note?: string;
      related_flag_id?: number | null;
      solution_number?: number | null;
      show_in_lecture_summary?: 0 | 1;
    }
  ) => {
    if ((input.related_flag_id ?? null) !== null) {
      if (!input.solution_number || input.solution_number < 1) {
        throw new Error("Solution number is required.");
      }
      const relatedFlag = get<{ id: number; section_type: CourseSection }>(
        "SELECT id, section_type FROM flags WHERE id = ?",
        [input.related_flag_id ?? null]
      );
      if (!relatedFlag || !["exercise", "exam_prep"].includes(relatedFlag.section_type)) {
        throw new Error("Related exercise/exam question is required.");
      }
    }
    const id = run(`
      INSERT INTO flags (
        course_id, document_id, section_type, topic_id, page_number,
        x, y, width, height, title, note, flag_type, related_flag_id, solution_number, show_in_lecture_summary, sort_order, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, [
      input.course_id,
      input.document_id,
      input.section_type,
      input.topic_id,
      input.page_number,
      clampRegion(input.x),
      clampRegion(input.y),
      clampRegion(input.width),
      clampRegion(input.height),
      input.title?.trim() || null,
      input.note?.trim() || null,
      sectionFlagType[input.section_type],
      input.related_flag_id ?? null,
      input.solution_number ?? null,
      input.show_in_lecture_summary ?? 0,
      nextFlagSortOrder(input.course_id),
      now()
    ]);
    return get<FlagRecord>("SELECT * FROM flags WHERE id = ?", [id ?? null]);
  }
);

ipcMain.handle("flags:getDetail", (_event, flagId: number) => {
  return get(`
    SELECT
      flags.*,
      topics.name AS topic_name,
      documents.original_file_name,
      related_flags.title AS related_flag_title,
      solutions.id AS solution_id,
      solutions.solution_type,
      solutions.content AS solution_content,
      solutions.created_at AS solution_created_at,
      solutions.updated_at AS solution_updated_at
    FROM flags
    JOIN topics ON topics.id = flags.topic_id
    JOIN documents ON documents.id = flags.document_id
    LEFT JOIN flags AS related_flags ON related_flags.id = flags.related_flag_id
    LEFT JOIN solutions ON solutions.flag_id = flags.id
    WHERE flags.id = ?
  `, [flagId]);
});

ipcMain.handle("solutions:upsert", (_event, flagId: number, content: string) => {
  const existing = get<SolutionRecord>("SELECT * FROM solutions WHERE flag_id = ?", [flagId]);
  if (existing) {
    run("UPDATE solutions SET content = ?, updated_at = ? WHERE flag_id = ?", [content, now(), flagId]);
  } else {
    run("INSERT INTO solutions (flag_id, solution_type, content, created_at, updated_at) VALUES (?, 'text', ?, ?, ?)", [
      flagId,
      content,
      now(),
      now()
    ]);
  }
  return get<SolutionRecord>("SELECT * FROM solutions WHERE flag_id = ?", [flagId]);
});

ipcMain.handle("solutions:listEntries", (_event, flagId: number) => {
  return all<SolutionEntry>(
    "SELECT id, flag_id, solution_type, content, created_at, updated_at, legacy_solution_id FROM solution_entries WHERE flag_id = ? ORDER BY created_at ASC",
    [flagId]
  );
});

ipcMain.handle("solutions:createEntry", (_event, flagId: number, content: string) => {
  const cleanContent = content.trim();
  if (!cleanContent) throw new Error("Çözüm içeriği gerekli.");
  const id = run(
    `INSERT INTO solution_entries (flag_id, solution_type, content, legacy_solution_id, created_at, updated_at)
     VALUES (?, 'text', ?, NULL, ?, ?)`,
    [flagId, cleanContent, now(), now()]
  );
  return get<SolutionEntry>(
    "SELECT id, flag_id, solution_type, content, created_at, updated_at, legacy_solution_id FROM solution_entries WHERE id = ?",
    [id ?? null]
  );
});

ipcMain.handle(
  "review:list",
  (_event, courseId: number, filters: { section?: CourseSection | "all"; topicId?: number | "all"; solution?: string }) => {
    const clauses = ["flags.course_id = ?", "flags.related_flag_id IS NULL"];
    const params: Array<string | number> = [courseId];
    if (filters.section && filters.section !== "all") {
      clauses.push("flags.section_type = ?");
      params.push(filters.section);
    }
    if (filters.topicId && filters.topicId !== "all") {
      clauses.push("flags.topic_id = ?");
      params.push(filters.topicId);
    }
    if (filters.solution === "has") {
      clauses.push("(solutions.id IS NOT NULL OR solution_entries.id IS NOT NULL OR related_solutions.id IS NOT NULL)");
    }
    if (filters.solution === "none") {
      clauses.push("(solutions.id IS NULL AND solution_entries.id IS NULL AND related_solutions.id IS NULL)");
    }

    return all<ReviewFlag>(`
      SELECT
        flags.*,
        topics.name AS topic_name,
        documents.original_file_name,
        CASE
          WHEN solutions.id IS NULL AND solution_entries.id IS NULL AND related_solutions.id IS NULL THEN 0
          ELSE 1
        END AS has_solution
      FROM flags
      JOIN topics ON topics.id = flags.topic_id
      JOIN documents ON documents.id = flags.document_id
      LEFT JOIN solutions ON solutions.flag_id = flags.id
      LEFT JOIN solution_entries ON solution_entries.flag_id = flags.id
      LEFT JOIN flags AS related_solutions ON related_solutions.related_flag_id = flags.id
      WHERE ${clauses.join(" AND ")}
      GROUP BY flags.id
      ORDER BY flags.sort_order ASC, flags.created_at ASC
    `, params);
  }
);

ipcMain.handle("review:saveFlagOrder", (_event, flagIds: number[]) => {
  if (!Array.isArray(flagIds) || flagIds.length === 0) throw new Error("Geçerli bir sıra listesi gerekli.");
  const rows = all<{ id: number; course_id: number; related_flag_id: number | null }>(
    `SELECT id, course_id, related_flag_id
     FROM flags
     WHERE id IN (${flagIds.map(() => "?").join(",")})`,
    flagIds
  );
  if (rows.length !== flagIds.length) throw new Error("Bazı flagler bulunamadı.");
  const courseIds = new Set(rows.map((row) => row.course_id));
  if (courseIds.size !== 1) throw new Error("Sıralama tek ders içinde yapılmalı.");
  if (rows.some((row) => row.related_flag_id !== null)) throw new Error("Sadece ana review flagleri sıralanabilir.");

  flagIds.forEach((flagId, index) => {
    run("UPDATE flags SET sort_order = ? WHERE id = ?", [index + 1, flagId]);
  });
  return { saved: true };
});

ipcMain.handle("review:exportSummaryPdf", async (_event, courseName: string, pages: SummaryPdfExportPage[]) => {
  if (!pages.length) throw new Error("Export için en az bir özet alanı gerekli.");

  const result = await dialog.showSaveDialog(mainWindow!, {
    title: "Özeti PDF olarak kaydet",
    defaultPath: `${courseName.replace(/[\\/:*?"<>|]+/g, "_") || "course"}-konu-ozeti.pdf`,
    filters: [{ name: "PDF", extensions: ["pdf"] }]
  });
  if (result.canceled || !result.filePath) return { canceled: true };

  const html = `<!DOCTYPE html>
  <html lang="tr">
    <head>
      <meta charset="UTF-8" />
      <style>
        body {
          font-family: Arial, sans-serif;
          color: #17202a;
          margin: 0;
          padding: 28px;
        }
        .page {
          break-after: page;
          page-break-after: always;
        }
        .page:last-child {
          break-after: auto;
          page-break-after: auto;
        }
        h1, h2, p {
          margin: 0 0 10px;
        }
        .meta {
          color: #64748b;
          font-size: 13px;
          margin-bottom: 14px;
        }
        .preview {
          background: #f8fafc;
          border: 1px solid #dde4ec;
          border-radius: 10px;
          margin-bottom: 14px;
          max-width: 100%;
          padding: 10px;
        }
        .preview img {
          display: block;
          height: auto;
          max-width: 100%;
        }
        .note {
          background: #f8fafc;
          border-left: 4px solid #2f80ed;
          border-radius: 6px;
          padding: 12px 14px;
          white-space: pre-wrap;
        }
      </style>
    </head>
    <body>
      ${pages.map((page, index) => `
        <section class="page">
          ${index === 0 ? `<h1>${escapeHtml(courseName)} - Konu Özeti</h1>` : ""}
          <h2>${escapeHtml(page.title)}</h2>
          <p class="meta">${escapeHtml(page.topicName)} · ${escapeHtml(page.sourceName)}</p>
          <div class="preview"><img src="${page.previewDataUrl}" alt="${escapeHtml(page.title)}" /></div>
          <div class="note">${escapeHtml(page.note?.trim() || "Not yok.")}</div>
        </section>
      `).join("")}
    </body>
  </html>`;

  const exportWindow = new BrowserWindow({
    show: false,
    webPreferences: {
      sandbox: true
    }
  });

  try {
    await exportWindow.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
    const pdfBuffer = await exportWindow.webContents.printToPDF({
      printBackground: true,
      preferCSSPageSize: true
    });
    fs.writeFileSync(result.filePath, pdfBuffer);
    return { canceled: false, filePath: result.filePath };
  } finally {
    if (!exportWindow.isDestroyed()) exportWindow.destroy();
  }
});

ipcMain.handle("exams:list", (_event, courseId: number) => {
  return all<ExamRecord>(
    `SELECT exams.*, exam_formulary_documents.original_file_name AS formulary_name
     FROM exams
     LEFT JOIN exam_formulary_documents ON exam_formulary_documents.id = exams.formulary_document_id
     WHERE exams.course_id = ?
     ORDER BY exams.updated_at DESC, exams.created_at DESC`,
    [courseId]
  );
});

ipcMain.handle(
  "exams:create",
  (
    _event,
    input: {
      course_id: number;
      title: string;
      description?: string | null;
      duration_minutes?: number | null;
      formulary_document_id?: number | null;
    }
  ) => {
    const cleanTitle = input.title.trim();
    if (!cleanTitle) throw new Error("Sınav adı gerekli.");
    const duration = input.duration_minutes == null || input.duration_minutes === 0
      ? null
      : Math.max(1, Math.floor(input.duration_minutes));
    const id = run(
      `INSERT INTO exams (
        course_id, title, description, duration_minutes, formulary_document_id, status, started_at, completed_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, 'draft', NULL, NULL, ?, ?)`,
      [
        input.course_id,
        cleanTitle,
        input.description?.trim() || null,
        duration,
        input.formulary_document_id ?? null,
        now(),
        now()
      ]
    );
    return getExamRecord(id ?? null);
  }
);

ipcMain.handle("exams:getDetail", (_event, examId: number) => {
  return getExamDetail(examId);
});

ipcMain.handle(
  "exams:update",
  (
    _event,
    examId: number,
    updates: {
      title?: string;
      description?: string | null;
      duration_minutes?: number | null;
      formulary_document_id?: number | null;
    }
  ) => {
    const exam = get<ExamRecord>("SELECT * FROM exams WHERE id = ?", [examId]);
    if (!exam) throw new Error("Sınav bulunamadı.");
    const title = updates.title === undefined ? exam.title : updates.title.trim();
    if (!title) throw new Error("Sınav adı gerekli.");
    const duration = updates.duration_minutes === undefined
      ? exam.duration_minutes
      : updates.duration_minutes == null || updates.duration_minutes === 0
        ? null
        : Math.max(1, Math.floor(updates.duration_minutes));
    run(
      `UPDATE exams
       SET title = ?, description = ?, duration_minutes = ?, formulary_document_id = ?, updated_at = ?
       WHERE id = ?`,
      [
        title,
        updates.description === undefined ? exam.description : updates.description?.trim() || null,
        duration,
        updates.formulary_document_id === undefined ? exam.formulary_document_id : updates.formulary_document_id,
        now(),
        examId
      ]
    );
    return getExamRecord(examId);
  }
);

ipcMain.handle("exams:delete", (_event, examId: number) => {
  run("DELETE FROM exams WHERE id = ?", [examId]);
  return { success: true };
});

ipcMain.handle("exams:createQuestion", (_event, examId: number, title: string | null) => {
  const exam = get<ExamRecord>("SELECT * FROM exams WHERE id = ?", [examId]);
  if (!exam) throw new Error("Sınav bulunamadı.");
  const sortOrder = nextExamQuestionSortOrder(examId);
  const cleanTitle = title?.trim() || `Soru ${sortOrder}`;
  const id = run(
    `INSERT INTO exam_questions (exam_id, title, sort_order, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?)`,
    [examId, cleanTitle, sortOrder, now(), now()]
  );
  run("UPDATE exams SET updated_at = ? WHERE id = ?", [now(), examId]);
  return getExamDetail(examId);
});

ipcMain.handle("exams:addQuestionFromFlag", (_event, examId: number, flagId: number) => {
  const exam = get<ExamRecord>("SELECT * FROM exams WHERE id = ?", [examId]);
  const flag = get<FlagRecord>("SELECT * FROM flags WHERE id = ?", [flagId]);
  if (!exam || !flag) throw new Error("Sınav veya soru flagi bulunamadı.");
  if (exam.course_id !== flag.course_id) throw new Error("Flag bu derse ait değil.");
  const questionSortOrder = nextExamQuestionSortOrder(examId);
  const questionId = run(
    `INSERT INTO exam_questions (exam_id, title, sort_order, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?)`,
    [examId, flag.title?.trim() || `Soru ${questionSortOrder}`, questionSortOrder, now(), now()]
  );
  run(
    `INSERT INTO exam_question_regions (
      exam_question_id, document_id, page_number, x, y, width, height, sort_order, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [questionId ?? null, flag.document_id, flag.page_number, flag.x, flag.y, flag.width, flag.height, 1, now()]
  );
  run(
    `INSERT INTO exam_question_links (exam_question_id, flag_id)
     VALUES (?, ?)`,
    [questionId ?? null, flag.id]
  );
  run("UPDATE exams SET updated_at = ? WHERE id = ?", [now(), examId]);
  return getExamDetail(examId);
});

ipcMain.handle("exams:renameQuestion", (_event, questionId: number, title: string | null) => {
  const question = get<{ exam_id: number }>("SELECT exam_id FROM exam_questions WHERE id = ?", [questionId]);
  if (!question) throw new Error("Soru bulunamadı.");
  run("UPDATE exam_questions SET title = ?, updated_at = ? WHERE id = ?", [title?.trim() || null, now(), questionId]);
  run("UPDATE exams SET updated_at = ? WHERE id = ?", [now(), question.exam_id]);
  return getExamDetail(question.exam_id);
});

ipcMain.handle("exams:deleteQuestion", (_event, questionId: number) => {
  const question = get<{ exam_id: number }>("SELECT exam_id FROM exam_questions WHERE id = ?", [questionId]);
  if (!question) throw new Error("Soru bulunamadı.");
  run("DELETE FROM exam_questions WHERE id = ?", [questionId]);
  run("UPDATE exams SET updated_at = ? WHERE id = ?", [now(), question.exam_id]);
  return getExamDetail(question.exam_id);
});

ipcMain.handle(
  "exams:addQuestionRegion",
  (
    _event,
    questionId: number,
    region: {
      document_id: number;
      page_number: number;
      x: number;
      y: number;
      width: number;
      height: number;
    }
  ) => {
    const question = get<{ exam_id: number }>("SELECT exam_id FROM exam_questions WHERE id = ?", [questionId]);
    if (!question) throw new Error("Soru bulunamadı.");
    run(
      `INSERT INTO exam_question_regions (
        exam_question_id, document_id, page_number, x, y, width, height, sort_order, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        questionId,
        region.document_id,
        region.page_number,
        clampRegion(region.x),
        clampRegion(region.y),
        clampRegion(region.width),
        clampRegion(region.height),
        nextExamQuestionRegionSortOrder(questionId),
        now()
      ]
    );
    run("UPDATE exam_questions SET updated_at = ? WHERE id = ?", [now(), questionId]);
    run("UPDATE exams SET updated_at = ? WHERE id = ?", [now(), question.exam_id]);
    return getExamDetail(question.exam_id);
  }
);

ipcMain.handle("exams:deleteQuestionRegion", (_event, regionId: number) => {
  const region = get<{ exam_question_id: number }>(
    "SELECT exam_question_id FROM exam_question_regions WHERE id = ?",
    [regionId]
  );
  if (!region) throw new Error("Bölge bulunamadı.");
  const question = get<{ exam_id: number }>("SELECT exam_id FROM exam_questions WHERE id = ?", [region.exam_question_id]);
  if (!question) throw new Error("Soru bulunamadı.");
  run("DELETE FROM exam_question_regions WHERE id = ?", [regionId]);
  run("UPDATE exam_questions SET updated_at = ? WHERE id = ?", [now(), region.exam_question_id]);
  run("UPDATE exams SET updated_at = ? WHERE id = ?", [now(), question.exam_id]);
  return getExamDetail(question.exam_id);
});

ipcMain.handle("exams:saveAnswer", (_event, questionId: number, answerText: string) => {
  const question = get<{ exam_id: number }>("SELECT exam_id FROM exam_questions WHERE id = ?", [questionId]);
  if (!question) throw new Error("Soru bulunamadı.");
  const existing = get<{ id: number }>("SELECT id FROM exam_answers WHERE exam_question_id = ?", [questionId]);
  if (existing) {
    run("UPDATE exam_answers SET answer_text = ?, updated_at = ? WHERE exam_question_id = ?", [answerText, now(), questionId]);
  } else {
    run(
      `INSERT INTO exam_answers (exam_question_id, answer_text, created_at, updated_at)
       VALUES (?, ?, ?, ?)`,
      [questionId, answerText, now(), now()]
    );
  }
  run("UPDATE exams SET updated_at = ? WHERE id = ?", [now(), question.exam_id]);
  return getExamDetail(question.exam_id);
});

ipcMain.handle("exams:start", (_event, examId: number) => {
  const exam = get<ExamRecord>("SELECT * FROM exams WHERE id = ?", [examId]);
  if (!exam) throw new Error("Sınav bulunamadı.");
  if (exam.status === "completed") throw new Error("Tamamlanan sınav yeniden başlatılamaz.");
  const questionCount = get<{ value: number }>("SELECT COUNT(*) AS value FROM exam_questions WHERE exam_id = ?", [examId])?.value ?? 0;
  if (questionCount === 0) throw new Error("Sınavı başlatmak için önce soru ekleyin.");
  run(
    `UPDATE exams
     SET status = 'in_progress',
         started_at = COALESCE(started_at, ?),
         completed_at = NULL,
         updated_at = ?
     WHERE id = ?`,
    [now(), now(), examId]
  );
  return getExamDetail(examId);
});

ipcMain.handle("exams:finish", (_event, examId: number) => {
  const exam = get<ExamRecord>("SELECT * FROM exams WHERE id = ?", [examId]);
  if (!exam) throw new Error("Sınav bulunamadı.");
  run(
    `UPDATE exams
     SET status = 'completed',
         completed_at = ?,
         updated_at = ?
     WHERE id = ?`,
    [now(), now(), examId]
  );
  return getExamDetail(examId);
});

ipcMain.handle("exams:attachFormularyFromDocument", (_event, examId: number, documentId: number) => {
  const exam = get<ExamRecord>("SELECT * FROM exams WHERE id = ?", [examId]);
  const source = get<DocumentRecord>("SELECT * FROM documents WHERE id = ?", [documentId]);
  if (!exam || !source) throw new Error("Sınav veya PDF bulunamadı.");
  if (exam.course_id !== source.course_id) throw new Error("PDF bu derse ait değil.");
  const resolvedSource = resolveDocumentFilePath(source);
  let formulary = get<ExamFormularyDocument>(
    "SELECT * FROM exam_formulary_documents WHERE course_id = ? AND source_document_id = ?",
    [exam.course_id, documentId]
  );
  if (!formulary) {
    const id = run(
      `INSERT INTO exam_formulary_documents (course_id, original_file_name, stored_file_path, source_document_id, created_at)
       VALUES (?, ?, ?, ?, ?)`,
      [exam.course_id, source.original_file_name, resolvedSource.filePath ?? source.stored_file_path, source.id, now()]
    );
    formulary = get<ExamFormularyDocument>("SELECT * FROM exam_formulary_documents WHERE id = ?", [id ?? null]);
  }
  run("UPDATE exams SET formulary_document_id = ?, updated_at = ? WHERE id = ?", [formulary?.id ?? null, now(), examId]);
  return getExamDetail(examId);
});

ipcMain.handle("exams:importFormulary", async (_event, examId: number) => {
  const exam = get<ExamRecord>("SELECT * FROM exams WHERE id = ?", [examId]);
  if (!exam) throw new Error("Sınav bulunamadı.");
  const result = await dialog.showOpenDialog(mainWindow!, {
    title: "Formulary PDF seç",
    filters: [{ name: "PDF files", extensions: ["pdf"] }],
    properties: ["openFile"]
  });
  if (result.canceled || !result.filePaths[0]) return getExamDetail(examId);

  const sourcePath = result.filePaths[0];
  const originalFileName = path.basename(sourcePath);
  const courseDir = path.join(examFormularyRoot, String(exam.course_id));
  fs.mkdirSync(courseDir, { recursive: true });
  const storedName = `${crypto.randomUUID()}-${originalFileName}`;
  const storedPath = path.join(courseDir, storedName);
  fs.copyFileSync(sourcePath, storedPath, fs.constants.COPYFILE_EXCL);
  const formularyId = run(
    `INSERT INTO exam_formulary_documents (course_id, original_file_name, stored_file_path, source_document_id, created_at)
     VALUES (?, ?, ?, NULL, ?)`,
    [exam.course_id, originalFileName, storedPath, now()]
  );
  run("UPDATE exams SET formulary_document_id = ?, updated_at = ? WHERE id = ?", [formularyId ?? null, now(), examId]);
  return getExamDetail(examId);
});

ipcMain.handle("exams:clearFormulary", (_event, examId: number) => {
  const exam = get<ExamRecord>("SELECT * FROM exams WHERE id = ?", [examId]);
  if (!exam) throw new Error("Sınav bulunamadı.");
  run("UPDATE exams SET formulary_document_id = NULL, updated_at = ? WHERE id = ?", [now(), examId]);
  return getExamDetail(examId);
});

ipcMain.handle("exams:readFormulary", (_event, formularyId: number) => {
  const formulary = get<ExamFormularyDocument>("SELECT * FROM exam_formulary_documents WHERE id = ?", [formularyId]);
  if (!formulary) throw new Error("Formulary bulunamadı.");
  if (formulary.source_document_id) {
    const resolved = resolveDocumentFilePathById(formulary.source_document_id);
    if (!resolved.filePath) throw new Error("Formulary bulunamadı.");
    return fs.readFileSync(resolved.filePath);
  }
  return fs.readFileSync(formulary.stored_file_path);
});

ipcMain.handle("studyPlan:list", () => {
  return all<StudyPlanEntry>(`
    SELECT
      study_plan_entries.*,
      courses.name AS course_name,
      courses.color AS course_color
    FROM study_plan_entries
    LEFT JOIN courses ON courses.id = study_plan_entries.course_id
    ORDER BY study_plan_entries.date ASC, study_plan_entries.created_at ASC
  `);
});

ipcMain.handle(
  "studyPlan:upsert",
  (
    _event,
    input: {
      course_id?: number | null;
      entry_type: StudyPlanEntryType;
      date: string;
      intensity: StudyPlanIntensity;
    }
  ) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date)) throw new Error("Invalid plan date.");
    if (input.entry_type === "study" && !input.course_id) throw new Error("Study entries require a course.");
    const existing = get<{ id: number }>("SELECT id FROM study_plan_entries WHERE date = ?", [input.date]);
    if (existing) {
      run(
        "UPDATE study_plan_entries SET course_id = ?, entry_type = ?, intensity = ?, updated_at = ? WHERE id = ?",
        [input.entry_type === "rest" ? null : input.course_id ?? null, input.entry_type, input.intensity, now(), existing.id]
      );
      return get<StudyPlanEntry>(
        `SELECT study_plan_entries.*, courses.name AS course_name, courses.color AS course_color
         FROM study_plan_entries
         LEFT JOIN courses ON courses.id = study_plan_entries.course_id
         WHERE study_plan_entries.id = ?`,
        [existing.id]
      );
    }

    const id = run(
      `INSERT INTO study_plan_entries (course_id, entry_type, date, intensity, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [input.entry_type === "rest" ? null : input.course_id ?? null, input.entry_type, input.date, input.intensity, now(), now()]
    );
    return get<StudyPlanEntry>(
      `SELECT study_plan_entries.*, courses.name AS course_name, courses.color AS course_color
       FROM study_plan_entries
       LEFT JOIN courses ON courses.id = study_plan_entries.course_id
       WHERE study_plan_entries.id = ?`,
      [id ?? null]
    );
  }
);

ipcMain.handle("studyPlan:delete", (_event, entryId: number) => {
  run("DELETE FROM study_plan_entries WHERE id = ?", [entryId]);
  return { success: true };
});

ipcMain.handle("studyPlan:updateIntensity", (_event, entryId: number, intensity: StudyPlanIntensity) => {
  run("UPDATE study_plan_entries SET intensity = ?, updated_at = ? WHERE id = ?", [intensity, now(), entryId]);
  return get<StudyPlanEntry>(
    `SELECT study_plan_entries.*, courses.name AS course_name, courses.color AS course_color
     FROM study_plan_entries
     LEFT JOIN courses ON courses.id = study_plan_entries.course_id
     WHERE study_plan_entries.id = ?`,
    [entryId]
  );
});

ipcMain.handle("todoGroups:list", () => {
  return all<TodoGroup>(`
    SELECT
      todo_groups.*,
      courses.name AS course_name,
      courses.color AS course_color
    FROM todo_groups
    LEFT JOIN courses ON courses.id = todo_groups.course_id
    ORDER BY todo_groups.sort_order ASC, todo_groups.created_at ASC
  `);
});

ipcMain.handle("todoGroups:create", (_event, title: string, courseId: number | null) => {
  const cleanTitle = title.trim();
  if (!cleanTitle) throw new Error("Todo başlığı gerekli.");
  const id = run(
    `INSERT INTO todo_groups (course_id, title, sort_order, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?)`,
    [courseId, cleanTitle, nextSortOrder("todo_groups", "sort_order"), now(), now()]
  );
  return get<TodoGroup>(
    `SELECT todo_groups.*, courses.name AS course_name, courses.color AS course_color
     FROM todo_groups
     LEFT JOIN courses ON courses.id = todo_groups.course_id
     WHERE todo_groups.id = ?`,
    [id ?? null]
  );
});

ipcMain.handle("todoGroups:rename", (_event, groupId: number, title: string) => {
  const cleanTitle = title.trim();
  if (!cleanTitle) throw new Error("Todo başlığı gerekli.");
  run("UPDATE todo_groups SET title = ?, updated_at = ? WHERE id = ?", [cleanTitle, now(), groupId]);
  return get<TodoGroup>(
    `SELECT todo_groups.*, courses.name AS course_name, courses.color AS course_color
     FROM todo_groups
     LEFT JOIN courses ON courses.id = todo_groups.course_id
     WHERE todo_groups.id = ?`,
    [groupId]
  );
});

ipcMain.handle("todoGroups:delete", (_event, groupId: number) => {
  run("DELETE FROM todo_groups WHERE id = ?", [groupId]);
  return { success: true };
});

ipcMain.handle("todoItems:list", () => {
  return all<TodoItem>("SELECT * FROM todo_items ORDER BY group_id ASC, sort_order ASC, created_at ASC");
});

ipcMain.handle("todoItems:create", (_event, groupId: number, title: string) => {
  const cleanTitle = title.trim();
  if (!cleanTitle) throw new Error("Görev başlığı gerekli.");
  const id = run(
    `INSERT INTO todo_items (group_id, title, is_done, sort_order, created_at, updated_at)
     VALUES (?, ?, 0, ?, ?, ?)`,
    [groupId, cleanTitle, nextSortOrder("todo_items", "sort_order", "group_id = ?", [groupId]), now(), now()]
  );
  return get<TodoItem>("SELECT * FROM todo_items WHERE id = ?", [id ?? null]);
});

ipcMain.handle("todoItems:updateTitle", (_event, itemId: number, title: string) => {
  const cleanTitle = title.trim();
  if (!cleanTitle) throw new Error("Görev başlığı gerekli.");
  run("UPDATE todo_items SET title = ?, updated_at = ? WHERE id = ?", [cleanTitle, now(), itemId]);
  return get<TodoItem>("SELECT * FROM todo_items WHERE id = ?", [itemId]);
});

ipcMain.handle("todoItems:toggle", (_event, itemId: number, isDone: boolean) => {
  run("UPDATE todo_items SET is_done = ?, updated_at = ? WHERE id = ?", [isDone ? 1 : 0, now(), itemId]);
  return get<TodoItem>("SELECT * FROM todo_items WHERE id = ?", [itemId]);
});

ipcMain.handle("todoItems:delete", (_event, itemId: number) => {
  run("DELETE FROM todo_items WHERE id = ?", [itemId]);
  return { success: true };
});

ipcMain.handle("audioNotes:list", () => {
  return all<AudioNoteRecord>("SELECT * FROM audio_notes ORDER BY updated_at DESC");
});

ipcMain.handle("audioNotes:save", (_event, flagId: number, bytes: number[], mimeType: string) => {
  const existing = get<AudioNoteRecord>("SELECT * FROM audio_notes WHERE flag_id = ?", [flagId]);
  const fileName = `${flagId}-${crypto.randomUUID()}.webm`;
  const filePath = path.join(audioNotesRoot, fileName);
  fs.writeFileSync(filePath, Buffer.from(bytes));

  if (existing) {
    if (existing.file_path && fs.existsSync(existing.file_path)) {
      fs.unlinkSync(existing.file_path);
    }
    run(
      "UPDATE audio_notes SET file_path = ?, mime_type = ?, updated_at = ? WHERE flag_id = ?",
      [filePath, mimeType, now(), flagId]
    );
    return get<AudioNoteRecord>("SELECT * FROM audio_notes WHERE flag_id = ?", [flagId]);
  }

  const id = run(
    `INSERT INTO audio_notes (flag_id, file_path, mime_type, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?)`,
    [flagId, filePath, mimeType, now(), now()]
  );
  return get<AudioNoteRecord>("SELECT * FROM audio_notes WHERE id = ?", [id ?? null]);
});

ipcMain.handle("audioNotes:read", (_event, flagId: number) => {
  const note = get<AudioNoteRecord>("SELECT * FROM audio_notes WHERE flag_id = ?", [flagId]);
  if (!note) throw new Error("Audio note not found.");
  return {
    mimeType: note.mime_type,
    bytes: fs.readFileSync(note.file_path)
  };
});

ipcMain.handle("settings:get", (_event, key: string) => {
  return getSettingValue(key);
});

ipcMain.handle("settings:set", (_event, key: string, value: string | null) => {
  const existing = get<{ key: string }>("SELECT key FROM app_settings WHERE key = ?", [key]);
  if (existing) {
    run("UPDATE app_settings SET value = ?, updated_at = ? WHERE key = ?", [value, now(), key]);
  } else {
    run("INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)", [key, value, now()]);
  }
  return { success: true };
});
