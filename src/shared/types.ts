export type CourseSection = "lecture" | "exercise" | "exam_prep";

export type Course = {
  id: number;
  name: string;
  created_at: string;
  exam_datetime: string | null;
  color: string | null;
};

export type DocumentRecord = {
  id: number;
  course_id: number;
  section_type: CourseSection;
  original_file_name: string;
  stored_file_path: string;
  created_at: string;
};

export type Topic = {
  id: number;
  course_id: number;
  name: string;
  created_at: string;
};

export type FlagType = "lecture_highlight" | "exercise_question" | "exam_question";

export type FlagRecord = {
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

export type SolutionRecord = {
  id: number;
  flag_id: number;
  solution_type: "text";
  content: string;
  created_at: string;
  updated_at: string;
};

export type SolutionEntry = {
  id: number;
  flag_id: number;
  solution_type: "text";
  content: string;
  created_at: string;
  updated_at: string;
};

export type CreateFlagInput = Omit<FlagRecord, "id" | "created_at" | "flag_type">;

export type FlagDetail = FlagRecord & {
  topic_name: string;
  original_file_name: string;
  related_flag_title?: string | null;
  solution_id: number | null;
  solution_type: "text" | null;
  solution_content: string | null;
  solution_created_at: string | null;
  solution_updated_at: string | null;
};

export type ReviewFlag = FlagRecord & {
  topic_name: string;
  original_file_name: string;
  has_solution: 0 | 1;
};

export type QuestionWorkspaceSolutionFlag = FlagRecord & {
  topic_name: string;
  original_file_name: string;
};

export type SolutionTarget = {
  id: number;
  title: string | null;
  topic_name: string;
  section_type: CourseSection;
  page_number: number;
  original_file_name: string;
};

export type ReviewFilters = {
  section?: CourseSection | "all";
  topicId?: number | "all";
  solution?: "all" | "has" | "none";
};

export type SummaryPdfExportPage = {
  title: string;
  topicName: string;
  sourceName: string;
  note: string | null;
  previewDataUrl: string;
};

export type StorageInfo = {
  dataRoot: string;
  pdfRoot: string;
  databasePath: string;
};

export type StudyPlanEntryType = "study" | "rest";
export type StudyPlanIntensity = "full_day" | "half_day";

export type StudyPlanEntry = {
  id: number;
  course_id: number | null;
  entry_type: StudyPlanEntryType;
  date: string;
  intensity: StudyPlanIntensity;
  created_at: string;
  updated_at: string;
  course_name?: string | null;
  course_color?: string | null;
};

export type CreateStudyPlanEntryInput = {
  course_id?: number | null;
  entry_type: StudyPlanEntryType;
  date: string;
  intensity: StudyPlanIntensity;
};

export type TodoGroup = {
  id: number;
  course_id: number | null;
  title: string;
  sort_order: number;
  created_at: string;
  updated_at: string;
  course_name?: string | null;
  course_color?: string | null;
};

export type TodoItem = {
  id: number;
  group_id: number;
  title: string;
  is_done: 0 | 1;
  sort_order: number;
  created_at: string;
  updated_at: string;
};

export type AudioNoteRecord = {
  id: number;
  flag_id: number;
  file_path: string;
  mime_type: string;
  created_at: string;
  updated_at: string;
};

export type ExamStatus = "draft" | "in_progress" | "completed";

export type ExamRecord = {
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

export type ExamQuestion = {
  id: number;
  exam_id: number;
  title: string | null;
  sort_order: number;
  created_at: string;
  updated_at: string;
  linked_flag_id: number | null;
  linked_flag_title?: string | null;
};

export type ExamQuestionRegion = {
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
  original_file_name?: string | null;
};

export type ExamAnswer = {
  id: number;
  exam_question_id: number;
  answer_text: string | null;
  created_at: string;
  updated_at: string;
};

export type ExamFormularyDocument = {
  id: number;
  course_id: number;
  original_file_name: string;
  stored_file_path: string;
  source_document_id: number | null;
  created_at: string;
};

export type ExamDetail = {
  exam: ExamRecord;
  questions: ExamQuestion[];
  regions: ExamQuestionRegion[];
  answers: ExamAnswer[];
  formulary: ExamFormularyDocument | null;
};

export type CreateExamInput = {
  course_id: number;
  title: string;
  description?: string | null;
  duration_minutes?: number | null;
  formulary_document_id?: number | null;
};
