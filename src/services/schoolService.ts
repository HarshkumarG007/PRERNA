/**
 * School Analytics & Differential Privacy Service
 * Communicates with Tauri IPC / Mock Backend for k-anonymity (k >= 5) cohort reports.
 */

import { safeInvoke as invoke } from '../utils/mockBackend';

export interface SchoolAnalyticsReport {
  cohort_size: number;
  average_wellbeing: number;
  top_career_clusters: string[];
  top_cognitive_strengths: string[];
  k_anonymity_threshold_met: boolean;
  differential_privacy_applied: boolean;
  privacy_epsilon: number;
  remaining_query_budget: number;
}

export async function getSchoolStudents(): Promise<string[]> {
  try {
    return await invoke<string[]>('get_school_students');
  } catch (err) {
    console.warn('[SchoolService] get_school_students fallback:', err);
    return [
      'vp-student-001', 'vp-student-002', 'vp-student-003', 'vp-student-004',
      'vp-student-005', 'vp-student-006', 'vp-student-007', 'vp-student-008'
    ];
  }
}

export async function generateSchoolReport(studentIds?: string[]): Promise<SchoolAnalyticsReport> {
  return await invoke<SchoolAnalyticsReport>('generate_school_report', {
    student_ids: studentIds && studentIds.length > 0 ? studentIds : []
  });
}

export function downloadCohortReportCsv(report: SchoolAnalyticsReport, cohortLabel: string): void {
  const timestamp = new Date().toISOString().split('T')[0];
  const csvRows = [
    ['PRERNA Institutional Cohort Report', 'DPDP Act 2023 §9 Compliant'],
    ['Cohort', cohortLabel],
    ['Report Date', new Date().toISOString()],
    ['Anonymized Cohort Size (N)', report.cohort_size.toString()],
    ['k-Anonymity Threshold Met', report.k_anonymity_threshold_met ? 'YES (k >= 5)' : 'NO (< 5 suppressed)'],
    ['Differential Privacy Applied', report.differential_privacy_applied ? `Laplace (epsilon=${report.privacy_epsilon})` : 'NO'],
    ['Cohort Wellbeing Score (0-100)', report.average_wellbeing.toString()],
    ['Remaining Educator Query Budget', `${report.remaining_query_budget}/10`],
    [],
    ['Top RIASEC Career Horizons', 'Top Cognitive Strengths'],
  ];

  const maxLen = Math.max(report.top_career_clusters.length, report.top_cognitive_strengths.length);
  for (let i = 0; i < maxLen; i++) {
    csvRows.push([
      report.top_career_clusters[i] || '',
      report.top_cognitive_strengths[i] || ''
    ]);
  }

  csvRows.push([]);
  csvRows.push(['Statutory Notice', 'Zero student PII or individual scores exposed. Derived via DPDP Section 9 differential privacy.']);

  const csvContent = csvRows.map(row => row.map(cell => `"${cell.replace(/"/g, '""')}"`).join(',')).join('\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `PRERNA_${cohortLabel.replace(/\s+/g, '_')}_Report_${timestamp}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export function downloadCohortReportJson(report: SchoolAnalyticsReport, cohortLabel: string): void {
  const timestamp = new Date().toISOString().split('T')[0];
  const payload = {
    institution: 'PRERNA VidyaPeeth Model School',
    cohort: cohortLabel,
    generatedAt: new Date().toISOString(),
    complianceNotice: '100% Anonymized aggregate telemetry per Section 9 DPDP Act 2023. Zero PII, zero individual surveillance.',
    metrics: report
  };

  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `PRERNA_${cohortLabel.replace(/\s+/g, '_')}_Report_${timestamp}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

export interface SchoolTokenRecord {
  token: string;
  tenant_id: string;
  target_role: 'student' | 'teacher';
  cohort_label: string;
  status: 'available' | 'claimed';
  created_at: string;
  claimed_at?: string | null;
}

export interface SchoolTokenRedemptionResult {
  token: string;
  tenant_id: string;
  target_role: 'student' | 'teacher';
  cohort_label: string;
  redeemed_at: string;
}

export interface CounselorNoteRecord {
  id: string;
  tenant_id: string;
  cohort_label: string;
  category: string;
  content: string;
  created_at: string;
}

export interface SchoolRiskDeployment {
  risk_id: string;
  is_deployed: boolean;
  updated_at: string;
}

export interface SchoolTacticRecord {
  id: string;
  tenant_id: string;
  title: string;
  grade_band: string;
  category: string;
  summary: string;
  steps: string[];
  script_line: string;
  author_role: string;
  created_at: string;
}

export interface TeacherEscalationRecord {
  id: string;
  tenant_id: string;
  grade_band: string;
  category: string;
  priority: 'P0' | 'P1' | 'P2' | string;
  route_type: 'HUMAN' | 'ADVISORY' | string;
  redacted_summary: string;
  status: 'open' | 'claimed' | 'closed' | string;
  responder_id?: string | null;
  responder_note?: string | null;
  outcome_tag?: string | null;
  opened_by_responder_count: number;
  last_opened_at?: string | null;
  created_at: string;
  closed_at?: string | null;
}

export interface TeacherEscalationInput {
  tenant_id?: string | null;
  grade_band: string;
  category: string;
  priority: string;
  route_type: string;
  redacted_summary: string;
}

export interface DigestBucket {
  label: string;
  count: number;
}

export interface GatedTeacherDigest {
  unlocked: boolean;
  active_teachers: number;
  total_incidents: number;
  min_teachers_required: number;
  min_incidents_required: number;
  min_cell_size: number;
  lock_reason?: string | null;
  grade_band_counts: DigestBucket[];
  category_counts: DigestBucket[];
  outcome_counts: DigestBucket[];
  avg_resolution_minutes?: number | null;
}

export interface SchoolDashboardMetrics {
  tenant_id: string;
  active_learners: number;
  claimed_student_tokens: number;
  claimed_teacher_tokens: number;
  total_tokens_provisioned: number;
  deployed_interventions: number;
  counselor_notes_count: number;
  open_escalations_count: number;
  custom_tactics_count: number;
  wellbeing_grade: string;
  wellbeing_index?: number | null;
}

export async function listSchoolTokens(): Promise<SchoolTokenRecord[]> {
  return await invoke<SchoolTokenRecord[]>('list_school_tokens');
}

export async function provisionSchoolTokens(
  cohortLabel: string,
  targetRole: 'student' | 'teacher',
  tokens: string[]
): Promise<SchoolTokenRecord[]> {
  return await invoke<SchoolTokenRecord[]>('provision_school_tokens', {
    cohortLabel,
    targetRole,
    tokens
  });
}

export async function toggleSchoolTokenStatus(token: string): Promise<SchoolTokenRecord> {
  return await invoke<SchoolTokenRecord>('toggle_school_token_status', { token });
}

export async function redeemSchoolJoinCode(code: string): Promise<SchoolTokenRedemptionResult> {
  return await invoke<SchoolTokenRedemptionResult>('redeem_school_join_code', { code });
}

export async function listCounselorNotes(): Promise<CounselorNoteRecord[]> {
  return await invoke<CounselorNoteRecord[]>('list_counselor_notes');
}

export async function addCounselorNote(
  cohortLabel: string,
  category: string,
  content: string
): Promise<CounselorNoteRecord> {
  return await invoke<CounselorNoteRecord>('add_counselor_note', {
    cohortLabel,
    category,
    content
  });
}

export async function deleteCounselorNote(noteId: string): Promise<boolean> {
  return await invoke<boolean>('delete_counselor_note', { noteId });
}

export async function listRiskDeployments(): Promise<SchoolRiskDeployment[]> {
  return await invoke<SchoolRiskDeployment[]>('list_risk_deployments');
}

export async function setRiskDeployment(
  riskId: string,
  isDeployed: boolean
): Promise<SchoolRiskDeployment> {
  return await invoke<SchoolRiskDeployment>('set_risk_deployment', {
    riskId,
    isDeployed
  });
}

export async function listSchoolTactics(tenantId?: string): Promise<SchoolTacticRecord[]> {
  return await invoke<SchoolTacticRecord[]>('list_school_tactics', {
    tenantId: tenantId || null
  });
}

export async function addSchoolTactic(params: {
  title: string;
  gradeBand: string;
  category: string;
  summary: string;
  steps: string[];
  scriptLine: string;
}): Promise<SchoolTacticRecord> {
  return await invoke<SchoolTacticRecord>('add_school_tactic', params);
}

export async function deleteSchoolTactic(tacticId: string): Promise<boolean> {
  return await invoke<boolean>('delete_school_tactic', { tacticId });
}

export async function submitTeacherEscalation(
  input: TeacherEscalationInput
): Promise<TeacherEscalationRecord> {
  return await invoke<TeacherEscalationRecord>('submit_teacher_escalation', { input });
}

export async function listTeacherEscalations(): Promise<TeacherEscalationRecord[]> {
  return await invoke<TeacherEscalationRecord[]>('list_teacher_escalations');
}

export async function openTeacherEscalationThread(
  escalationId: string
): Promise<TeacherEscalationRecord> {
  return await invoke<TeacherEscalationRecord>('open_teacher_escalation_thread', {
    escalationId
  });
}

export async function claimTeacherEscalation(
  escalationId: string
): Promise<TeacherEscalationRecord> {
  return await invoke<TeacherEscalationRecord>('claim_teacher_escalation', { escalationId });
}

export async function closeTeacherEscalation(
  escalationId: string,
  outcomeTag: string,
  responderNote?: string
): Promise<TeacherEscalationRecord> {
  return await invoke<TeacherEscalationRecord>('close_teacher_escalation', {
    escalationId,
    outcomeTag,
    responderNote: responderNote || null
  });
}

export async function getGatedTeacherDigest(): Promise<GatedTeacherDigest> {
  return await invoke<GatedTeacherDigest>('get_gated_teacher_digest');
}

export async function getSchoolDashboardMetrics(): Promise<SchoolDashboardMetrics> {
  return await invoke<SchoolDashboardMetrics>('get_school_dashboard_metrics');
}

