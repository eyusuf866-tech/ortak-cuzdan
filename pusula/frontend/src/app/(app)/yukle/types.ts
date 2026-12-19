import type { Issue } from "@/lib/types";

export type SubVal = { code: string; question_count: number; correct: number | null; wrong: number | null; net: string | null; percent: string | null };
export type CompSub = { blank?: number; net?: string; percent?: string; clamped_negative?: boolean };
export type RowData = {
  name: string | null;
  student_no: string | null;
  group_label: string | null;
  total_net: string | null;
  score: string | null;
  subjects: Record<string, SubVal>;
  computed?: { subjects: Record<string, CompSub>; total_net: string | null; total_rounding_diff?: string };
  match_note?: string | null;
  match_method?: string | null;
};
export type Candidate = { student_id: string; full_name: string; student_no: string | null; score: number; method: string; center: string | null; group: string | null; class: string | null; in_scope: boolean };
export type ImportRow = {
  id: string; row_index: number; page: number; line_no: number; bbox: number[] | null; raw_text: string;
  data: RowData; parsed: RowData; issues: Issue[]; status: "ok" | "warning" | "error";
  match_status: string; candidates: Candidate[]; decision: string; student_id: string | null; edited: boolean;
};
export type Summary = {
  total: number; matched: number; new: number; suspect: number; error: number; duplicate: number; missing_info: number; warnings: number;
  pending: number; skip: number; later: number; edited: number; ready_to_commit: boolean; committed_results?: number; skipped?: number;
};
export type Batch = {
  id: string; file_name: string; file_size: number; page_count: number | null; parser_name: string | null;
  status: "parsed" | "needs_mapping" | "committed" | "rolled_back" | "discarded" | "failed";
  exam_meta: Record<string, string | number | boolean | null>; summary: Summary; exam_id: string | null;
  created_at: string | null; committed_at: string | null; rolled_back_at: string | null;
  parse_report?: {
    parser?: string; confidence?: number; page_row_counts?: number[]; warnings?: string[]; wrong_divisor?: number;
    subjects?: { code: string; name: string; question_count: number }[];
    averages_check?: { label: string; pdf: string; calculated: string; ok: boolean; n: number }[];
    averages_row?: unknown;
    error?: string; preview?: { column_count: number; rows: { page: number; line: number; cells: string[] }[]; cell_count_distribution: Record<string, number> };
    detect?: [string, number][];
  };
  rows?: ImportRow[];
  possible_duplicates?: { exam_id: string; name: string; reason: string }[];
};

export const MATCH_LABEL: Record<string, string> = {
  matched: "Eşleşti", new: "Yeni öğrenci", suspect: "Şüpheli", duplicate: "Tekrarlı", error: "Hatalı",
};
export const DECISION_LABEL: Record<string, string> = {
  match: "Eşleştir", new: "Yeni öğrenci", later: "Sonra incele", skip: "Atla", pending: "Karar bekliyor",
};
