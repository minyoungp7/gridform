export type Layout = Record<string, string>;
export type Scenario = {
  vertical_share: number;
  photo_min: number;
  max_loss_points: number;
  locked: boolean;
};
export type SponsorScore = {
  id: string;
  zone: string;
  vertical_passes: number;
  vertical_total: number;
  photo_passes: number;
  photo_total: number;
  vertical_score: number;
  photo_score: number;
  blended_score: number;
  priority: number;
};
export type LayoutScore = { layout: Layout; code: string; team_score: number; sponsors: SponsorScore[] };
export type Run = {
  run_id: string;
  status: 'optimal' | 'infeasible';
  evidence_type: string;
  frame_evidence_available: boolean;
  approval: string;
  scenario: Scenario;
  baseline: LayoutScore;
  candidate: LayoutScore | null;
  team_delta: number | null;
  sponsor_deltas: {
    id: string;
    vertical_points: number;
    photo_points: number;
    blended_points: number;
    vertical_seconds: number;
    photo_count: number;
    from_zone: string;
    to_zone: string;
  }[];
  alternatives: {
    code: string;
    layout: Layout;
    team_score: number;
    feasible: boolean;
    selected: boolean;
    reasons: string[];
    moved: number;
  }[];
  sensitivity: {
    vertical_share: number;
    code: string | null;
    status: string;
    baseline_score: number;
    candidate_score: number | null;
    delta: number | null;
  }[];
  sensitive: boolean;
  reasons: string[];
  created_at: string;
};
export type Project = {
  id: string;
  title: string;
  evidence_type: string;
  frame_evidence_available: boolean;
  sponsors: {
    id: string;
    priority: number;
    color: string;
    eligible_zones: string[];
    baseline_zone: string;
    locked_zone: string | null;
    max_loss_points: number;
  }[];
  zones: { id: string; name: string }[];
  sample_counts: { vertical: number; photo: number };
  default_scenario: Scenario;
  disclaimer: string;
};
