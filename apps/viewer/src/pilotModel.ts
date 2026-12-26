import { request } from './project';
export type FormDataMap = Record<string, unknown>;
export const api = <T>(path: string, body: FormDataMap) => request<T>('/api/pilots/' + path, body);
export type Shot = { shot_id: string; channel: string; source_kind: string; output_px: [number, number] };
export type Source = { run: string; version: string; example: boolean; shots: Shot[] };
export type Stimulus = {
  slot: number;
  example: boolean;
  duration: number;
  done: number;
  total: number;
  sample?: string;
  image?: string;
  width: number;
  height: number;
  sponsors: string[];
};
export type Criteria = { coverage: number; edge_tenths: number };
export type Counts = {
  total: number;
  true_pass: number;
  true_fail: number;
  false_pass: number;
  false_fail: number;
  unresolved: number;
  split: number;
  precision: number | null;
  recall: number | null;
};
export type Case = {
  case: string;
  family: string;
  shot: string;
  event: string;
  sponsor: string;
  label: string;
  split: boolean;
  answers: Record<string, number>;
  pass_predicted: boolean;
  outcome: string;
  image: string;
  render: string;
  diagnosis?: { cause: string; note: string };
};
export type Partition = {
  shots: number;
  events: number;
  votes: number;
  thresholds?: Criteria;
  counts?: Counts;
  families?: Record<string, Counts>;
  records?: Case[];
};
export type Suggestion = { suggestion: string; decision: string; reason: string };
export type Meeting = {
  team: string;
  lead: string;
  at: string;
  setup: number;
  usual: number;
  repeat: number;
  violations: number;
  decision: string;
  followup: string;
  suggestions: Suggestion[];
};
export type Summary = { id: string; name: string; example: boolean };
export type Study = Summary & {
  run: string;
  duration: number;
  created: string;
  sets: { tuning: Partition; held: Partition };
  freeze?: { thresholds: Criteria; reviewer: string; reason: string };
  seats: Array<{ slot: number; done: number; token: string }>;
  meetings: Meeting[];
};
export type Save = (data: FormDataMap) => Promise<boolean>;
export function download(filename: string, content: string, type = 'text/plain') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([content], { type }));
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
export function fail(e: unknown) {
  return e instanceof Error ? e.message : 'Check the project service.';
}

export function count(value: number, unit: string) {
  return value + ' ' + unit + (value === 1 ? '' : 's');
}
