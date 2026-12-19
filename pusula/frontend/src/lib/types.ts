export type Me = {
  id: string;
  email: string;
  full_name: string;
  role: string;
  role_name: string;
  scope: "all" | "center" | "class" | "advisor";
  permissions: string[];
  assignments: { id: number; center_id: number | null; class_id: number | null; subject_code: string | null }[];
};

export type SubjectDef = { id: number; code: string; name: string; question_count: number };
export type ExamType = { id: number; code: string; name: string; family: string; wrong_divisor: number; subjects: SubjectDef[] };
export type Center = { id: number; name: string; short_name: string | null; address: string | null; is_active: boolean };
export type AcademicYear = { id: number; name: string; start_date: string; end_date: string; is_current: boolean };
export type Group = { id: number; name: string; exam_family: string; is_active: boolean };
export type SchoolClass = { id: number; name: string; center_id: number; academic_year_id: number; group_id: number | null; field: string | null; is_active: boolean };
export type Meta = {
  centers: Center[];
  academic_years: AcademicYear[];
  groups: Group[];
  classes: SchoolClass[];
  exam_types: ExamType[];
  publishers: { id: number; name: string }[];
  fields: string[] | Record<string, string>;
};

export type Issue = { level: "error" | "warning" | "info"; code: string; field?: string; message: string };
