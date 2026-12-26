export type Asset = { version: string; permission: string };
type Vec = [number, number, number];
export type Shot = {
  shot_id: string;
  channel: 'vertical' | 'photo';
  source_kind: 'manual' | 'fitted' | 'hypothetical';
  camera_m: Vec;
  look_at_m: Vec;
  up: Vec;
  vertical_fov_deg: number;
  source_px: [number, number];
  crop_xywh_px: [number, number, number, number];
  output_px: [number, number];
  time_ms?: number;
  duration_ms?: number;
};
export type Manifest = {
  project_id: string;
  owner: string;
  car: Asset & { origin: Vec; length_mm: number; units: string; forward: string; up: string };
  artwork: Record<string, Asset & { minimum_mm: [number, number] }>;
  zones: Record<
    string,
    {
      mesh: string;
      triangles: number[];
      center_m: Vec;
      right: Vec;
      up: Vec;
      size_mm: [number, number];
      clear_mm: number;
      conflicts: string[];
    }
  >;
  protected: { mesh: string; triangles: number[]; reason: string }[];
  fits: Record<string, Record<string, Vec>>;
  pack: { id: string; permission: string; shots: Shot[] };
};
export type Bundle = { model: string; logos: Record<string, string>; manifest: Manifest; csv: string };
export type Report = {
  fingerprint: string;
  pack_hash: string;
  model_hash: string;
  rules_hash: string;
  scale: number;
  length_mm: number;
  mesh_count: number;
  artwork: Record<string, { sha256: string; pixels: number[] }>;
  baseline: Record<string, string>;
  rows: Array<{
    row: number;
    art_id: string;
    sponsor_id: string;
    priority: string;
    max_loss_points: string;
    eligible: string[];
    locked_zone: string;
    baseline_zone: string;
    terms: string;
  }>;
  placements: Record<string, Record<string, { center_m: Vec; size_mm: [number, number] }>>;
};
export type Version = { id: string; project_id: string; created_at: string; reviewer: string };
export type Review = {
  reviewer: string;
  approved: boolean;
  fingerprint: string;
  resolutions: Record<string, string>;
};
export type Options = { layouts: Record<string, string>[]; truncated: boolean };
export type Snapshot = { project: Bundle; review: Review; report: Report; options: Options };
