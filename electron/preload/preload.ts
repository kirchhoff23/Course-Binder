import { contextBridge, ipcRenderer } from "electron";

type CourseSection = "lecture" | "exercise" | "exam_prep";
type CreateFlagInput = {
  course_id: number;
  document_id: number;
  section_type: CourseSection;
  topic_id: number;
  page_number: number;
  x: number;
  y: number;
  width: number;
  height: number;
  title?: string | null;
  note?: string | null;
  related_flag_id?: number | null;
  solution_number?: number | null;
  show_in_lecture_summary?: 0 | 1;
};
type ReviewFilters = {
  section?: CourseSection | "all";
  topicId?: number | "all";
  solution?: "all" | "has" | "none";
};
type SummaryPdfExportPage = {
  title: string;
  topicName: string;
  sourceName: string;
  note: string | null;
  previewDataUrl: string;
};
type StudyPlanEntryType = "study" | "rest";
type StudyPlanIntensity = "full_day" | "half_day";
type CreateStudyPlanEntryInput = {
  course_id?: number | null;
  entry_type: StudyPlanEntryType;
  date: string;
  intensity: StudyPlanIntensity;
};
type DocumentLibraryEntry = {
  id: number;
  course_id: number;
  section_type: CourseSection;
  original_file_name: string;
  stored_file_path: string;
  created_at: string;
  course_name: string;
  file_status: "Bulundu" | "Eksik" | "Yeniden bağlandı";
  resolved_file_path: string | null;
  last_checked_at: string;
};
type CreateExamInput = {
  course_id: number;
  title: string;
  description?: string | null;
  duration_minutes?: number | null;
  formulary_document_id?: number | null;
};

const api = {
  getStorageInfo: () => ipcRenderer.invoke("app:getStorageInfo"),
  openPath: (targetPath: string, mode?: "file" | "directory") => ipcRenderer.invoke("app:openPath", targetPath, mode),
  listCourses: () => ipcRenderer.invoke("courses:list"),
  createCourse: (name: string) => ipcRenderer.invoke("courses:create", name),
  updateCourseExam: (courseId: number, examDatetime: string | null) =>
    ipcRenderer.invoke("courses:updateExam", courseId, examDatetime),
  listDocuments: (courseId: number, section: CourseSection) => ipcRenderer.invoke("documents:list", courseId, section),
  listDocumentLibrary: () => ipcRenderer.invoke("documents:listLibrary"),
  importPdf: (courseId: number, section: CourseSection) =>
    ipcRenderer.invoke("documents:importPdf", courseId, section),
  deleteDocument: (documentId: number) => ipcRenderer.invoke("documents:delete", documentId),
  readPdf: (documentId: number) => ipcRenderer.invoke("documents:readPdf", documentId),
  chooseSourcePdfFolder: () => ipcRenderer.invoke("documents:chooseSourceFolder"),
  relinkDocumentsFromSourceFolder: () => ipcRenderer.invoke("documents:relinkFromSourceFolder"),
  exportPortablePackage: () => ipcRenderer.invoke("library:exportPortablePackage"),
  importPortablePackage: () => ipcRenderer.invoke("library:importPortablePackage"),
  listTopics: (courseId: number) => ipcRenderer.invoke("topics:list", courseId),
  createTopic: (courseId: number, name: string) => ipcRenderer.invoke("topics:create", courseId, name),
  listFlagsForPage: (documentId: number, pageNumber: number) =>
    ipcRenderer.invoke("flags:listForPage", documentId, pageNumber),
  createFlag: (input: CreateFlagInput) => ipcRenderer.invoke("flags:create", input),
  listSolutionTargets: (courseId: number) => ipcRenderer.invoke("flags:listSolutionTargets", courseId),
  getNextSolutionNumber: (relatedFlagId: number) => ipcRenderer.invoke("flags:getNextSolutionNumber", relatedFlagId),
  listRelatedSolutionFlags: (questionFlagId: number) => ipcRenderer.invoke("flags:listRelatedSolutions", questionFlagId),
  deleteFlag: (flagId: number) => ipcRenderer.invoke("flags:delete", flagId),
  getFlagDetail: (flagId: number) => ipcRenderer.invoke("flags:getDetail", flagId),
  upsertSolution: (flagId: number, content: string) => ipcRenderer.invoke("solutions:upsert", flagId, content),
  listSolutionEntries: (flagId: number) => ipcRenderer.invoke("solutions:listEntries", flagId),
  createSolutionEntry: (flagId: number, content: string) => ipcRenderer.invoke("solutions:createEntry", flagId, content),
  listReviewFlags: (courseId: number, filters: ReviewFilters) => ipcRenderer.invoke("review:list", courseId, filters),
  saveReviewFlagOrder: (flagIds: number[]) => ipcRenderer.invoke("review:saveFlagOrder", flagIds),
  exportSummaryPdf: (courseName: string, pages: SummaryPdfExportPage[]) =>
    ipcRenderer.invoke("review:exportSummaryPdf", courseName, pages),
  listExams: (courseId: number) => ipcRenderer.invoke("exams:list", courseId),
  createExam: (input: CreateExamInput) => ipcRenderer.invoke("exams:create", input),
  getExamDetail: (examId: number) => ipcRenderer.invoke("exams:getDetail", examId),
  updateExam: (
    examId: number,
    updates: {
      title?: string;
      description?: string | null;
      duration_minutes?: number | null;
      formulary_document_id?: number | null;
    }
  ) => ipcRenderer.invoke("exams:update", examId, updates),
  deleteExam: (examId: number) => ipcRenderer.invoke("exams:delete", examId),
  createExamQuestion: (examId: number, title: string | null) => ipcRenderer.invoke("exams:createQuestion", examId, title),
  addExamQuestionFromFlag: (examId: number, flagId: number) => ipcRenderer.invoke("exams:addQuestionFromFlag", examId, flagId),
  renameExamQuestion: (questionId: number, title: string | null) => ipcRenderer.invoke("exams:renameQuestion", questionId, title),
  deleteExamQuestion: (questionId: number) => ipcRenderer.invoke("exams:deleteQuestion", questionId),
  addExamQuestionRegion: (
    questionId: number,
    region: {
      document_id: number;
      page_number: number;
      x: number;
      y: number;
      width: number;
      height: number;
    }
  ) => ipcRenderer.invoke("exams:addQuestionRegion", questionId, region),
  deleteExamQuestionRegion: (regionId: number) => ipcRenderer.invoke("exams:deleteQuestionRegion", regionId),
  saveExamAnswer: (questionId: number, answerText: string) => ipcRenderer.invoke("exams:saveAnswer", questionId, answerText),
  startExam: (examId: number) => ipcRenderer.invoke("exams:start", examId),
  finishExam: (examId: number) => ipcRenderer.invoke("exams:finish", examId),
  attachExamFormularyFromDocument: (examId: number, documentId: number) =>
    ipcRenderer.invoke("exams:attachFormularyFromDocument", examId, documentId),
  importExamFormulary: (examId: number) => ipcRenderer.invoke("exams:importFormulary", examId),
  clearExamFormulary: (examId: number) => ipcRenderer.invoke("exams:clearFormulary", examId),
  readExamFormulary: (formularyId: number) => ipcRenderer.invoke("exams:readFormulary", formularyId),
  listStudyPlanEntries: () => ipcRenderer.invoke("studyPlan:list"),
  upsertStudyPlanEntry: (input: CreateStudyPlanEntryInput) => ipcRenderer.invoke("studyPlan:upsert", input),
  deleteStudyPlanEntry: (entryId: number) => ipcRenderer.invoke("studyPlan:delete", entryId),
  updateStudyPlanIntensity: (entryId: number, intensity: StudyPlanIntensity) =>
    ipcRenderer.invoke("studyPlan:updateIntensity", entryId, intensity),
  listTodoGroups: () => ipcRenderer.invoke("todoGroups:list"),
  createTodoGroup: (title: string, courseId: number | null) => ipcRenderer.invoke("todoGroups:create", title, courseId),
  renameTodoGroup: (groupId: number, title: string) => ipcRenderer.invoke("todoGroups:rename", groupId, title),
  deleteTodoGroup: (groupId: number) => ipcRenderer.invoke("todoGroups:delete", groupId),
  listTodoItems: () => ipcRenderer.invoke("todoItems:list"),
  createTodoItem: (groupId: number, title: string) => ipcRenderer.invoke("todoItems:create", groupId, title),
  updateTodoItemTitle: (itemId: number, title: string) => ipcRenderer.invoke("todoItems:updateTitle", itemId, title),
  toggleTodoItem: (itemId: number, isDone: boolean) => ipcRenderer.invoke("todoItems:toggle", itemId, isDone),
  deleteTodoItem: (itemId: number) => ipcRenderer.invoke("todoItems:delete", itemId),
  listAudioNotes: () => ipcRenderer.invoke("audioNotes:list"),
  saveAudioNote: (flagId: number, bytes: number[], mimeType: string) =>
    ipcRenderer.invoke("audioNotes:save", flagId, bytes, mimeType),
  readAudioNote: (flagId: number) => ipcRenderer.invoke("audioNotes:read", flagId),
  getSetting: (key: string) => ipcRenderer.invoke("settings:get", key),
  setSetting: (key: string, value: string | null) => ipcRenderer.invoke("settings:set", key, value)
};

contextBridge.exposeInMainWorld("courseBinder", api);

export type CourseBinderApi = typeof api;
