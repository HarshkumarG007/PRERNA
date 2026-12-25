use serde::{Deserialize, Serialize};

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct User {
    pub id: String,
    pub username: String,
    pub password_hash: String,
    pub created_at: String,
    pub age_range: AgeBand,
    pub region: String,
    pub language: String,
    pub encryption_key_hash: String,
    pub mfa_secret: Option<String>,
    pub mfa_enabled: bool,
    pub role: String,
    pub tenant_id: Option<String>,
    pub pin_hash: Option<String>,
    pub has_completed_questionnaire: bool,
    pub name: Option<String>,
    pub gender: Option<String>,
    pub date_of_birth: Option<String>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct PublicUser {
    pub id: String,
    pub username: String,
    pub created_at: String,
    pub age_range: AgeBand,
    pub region: String,
    pub language: String,
    pub mfa_enabled: bool,
    pub role: String,
    pub tenant_id: Option<String>,
    pub has_completed_questionnaire: bool,
    pub name: Option<String>,
    pub gender: Option<String>,
    pub date_of_birth: Option<String>,
}

impl From<&User> for PublicUser {
    fn from(user: &User) -> Self {
        Self {
            id: user.id.clone(),
            username: user.username.clone(),
            created_at: user.created_at.clone(),
            age_range: user.age_range.clone(),
            region: user.region.clone(),
            language: user.language.clone(),
            mfa_enabled: user.mfa_enabled,
            role: user.role.clone(),
            tenant_id: user.tenant_id.clone(),
            has_completed_questionnaire: user.has_completed_questionnaire,
            name: user.name.clone(),
            gender: user.gender.clone(),
            date_of_birth: user.date_of_birth.clone(),
        }
    }
}

#[derive(Debug, Serialize, Deserialize, Clone, PartialEq, Eq)]
pub enum AgeBand {
    #[serde(rename = "13-15")]
    Teen13To15,
    #[serde(rename = "16-17")]
    Teen16To17,
    #[serde(rename = "16-18")]
    Teen16To18,
    #[serde(rename = "18+")]
    Adult18Plus,
    #[serde(rename = "19-22")]
    Adult19To22,
    #[serde(other)]
    Unknown,
}

impl AgeBand {
    pub fn from_age(age: u8) -> Self {
        match age {
            0..=15 => AgeBand::Teen13To15,
            16..=17 => AgeBand::Teen16To17,
            _ => AgeBand::Adult18Plus,
        }
    }
}

impl rusqlite::ToSql for AgeBand {
    fn to_sql(&self, a: rusqlite::types::Assign<'_>) -> rusqlite::Result<()> {
        let s = match self {
            AgeBand::Teen13To15 => "13-15",
            AgeBand::Teen16To17 => "16-17",
            AgeBand::Teen16To18 => "16-18",
            AgeBand::Adult18Plus => "18+",
            AgeBand::Adult19To22 => "19-22",
            AgeBand::Unknown => "13-15",
        };
        s.to_sql(a)
    }
}

impl rusqlite::types::FromSql for AgeBand {
    fn column_result(value: rusqlite::types::ValueRef<'_>) -> rusqlite::types::FromSqlResult<Self> {
        let s = value.as_str()?;
        match s {
            "13-15" => Ok(AgeBand::Teen13To15),
            "16-17" => Ok(AgeBand::Teen16To17),
            "16-18" => Ok(AgeBand::Teen16To18),
            "18+" => Ok(AgeBand::Adult18Plus),
            "19-22" => Ok(AgeBand::Adult19To22),
            _ => Ok(AgeBand::Teen13To15), // Safe fallback
        }
    }
}

#[derive(Debug, Deserialize)]
pub struct NewUser {
    pub username: String,
    pub password_hash: String,
    pub age_range: AgeBand,
    pub region: Option<String>,
    pub language: Option<String>,
    pub pin: Option<String>,
    pub name: Option<String>,
    pub gender: Option<String>,
    pub date_of_birth: Option<String>,
    pub role: Option<String>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct AssessmentSession {
    pub id: String,
    pub user_id: String,
    pub session_type: String,
    pub started_at: String,
    pub completed_at: Option<String>,
    pub raw_choices: String,    // JSON
    pub derived_traits: String, // JSON
    pub disclosure_version: String,
    pub disclosure_shown_at: i64,
}

#[derive(Debug, Deserialize)]
pub struct NewAssessmentSession {
    pub session_type: String,
    pub raw_choices: String,
    pub derived_traits: String,
    pub disclosure_version: String,
    pub disclosure_shown_at: i64,
}

#[derive(Debug, Serialize, Deserialize, Default)]
pub struct BigFive {
    pub openness: f32,
    pub conscientiousness: f32,
    pub extraversion: f32,
    pub agreeableness: f32,
    pub neuroticism: f32,
}

#[derive(Debug, Serialize, Deserialize, Default)]
pub struct Riasec {
    pub realistic: f32,
    pub investigative: f32,
    pub artistic: f32,
    pub social: f32,
    pub enterprising: f32,
    pub conventional: f32,
}

#[derive(Debug, Serialize, Deserialize, Default)]
pub struct TraitSnapshot {
    pub id: String,
    pub user_id: String,
    pub snapshot_date: String,
    pub item_bank_version: String,
    pub big_five: BigFive,
    pub riasec: Riasec,
    pub multiple_intel: serde_json::Value,
    pub emotional_profile: serde_json::Value,
    pub confidence_score: f32,
}

#[derive(Debug, Deserialize)]
pub struct NewTraitSnapshot {
    pub user_id: String,
    pub item_bank_version: String,
    pub big_five: BigFive,
    pub riasec: Riasec,
    pub multiple_intel: serde_json::Value,
    pub emotional_profile: serde_json::Value,
    pub confidence_score: f32,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct MicroInteraction {
    pub id: String,
    pub user_id: String,
    pub interaction_type: String,
    pub metadata: String, // JSON, encrypted
    pub emotional_signal: f32,
    pub timestamp: String,
}

#[derive(Debug, Deserialize)]
pub struct NewMicroInteraction {
    pub interaction_type: String,
    pub metadata: String,
    pub emotional_signal: f32,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct PortableUserData {
    pub profile: PublicUser,
    pub sessions: Vec<AssessmentSession>,
    pub latest_snapshot: Option<TraitSnapshot>,
    pub export_timestamp: String,
    pub version: u32,
}

#[derive(Debug, Serialize)]
pub struct HealthMetrics {
    pub total_users: i64,
    pub total_sessions: i64,
    pub db_size_bytes: u64,
    pub encryption_status: String,
}

#[derive(Debug, Serialize, Deserialize, Clone, PartialEq, Eq)]
pub enum CrisisOrigin {
    AI,
    HUMAN,
    SYSTEM,
    EXTERNAL,
}

#[derive(Debug, Serialize, Deserialize, Clone, PartialEq, Eq)]
pub enum CrisisState {
    SignalDetected,
    AssessmentPending,
    HumanReview,
    Cleared,
    Monitor,
    Escalate,
    NotificationPending,
    Notified,
}

impl CrisisState {
    pub fn transition_to(
        &self,
        new_state: &CrisisState,
        actor_role: &CrisisOrigin,
    ) -> Result<(), &'static str> {
        match (self, new_state) {
            // Initial AI/System transitions
            (CrisisState::SignalDetected, CrisisState::AssessmentPending) => Ok(()),
            (CrisisState::AssessmentPending, CrisisState::HumanReview) => Ok(()),

            // AI is NEVER allowed to authorize CLEARED, MONITOR, or ESCALATE.
            (CrisisState::HumanReview, CrisisState::Cleared)
            | (CrisisState::HumanReview, CrisisState::Monitor)
            | (CrisisState::HumanReview, CrisisState::Escalate) => {
                if *actor_role == CrisisOrigin::AI {
                    return Err("AI cannot authorize state transition out of HUMAN_REVIEW");
                }
                Ok(())
            }

            // System transition to Notification Subsystem
            (CrisisState::Escalate, CrisisState::NotificationPending) => Ok(()),

            // Dispatcher successful delivery
            (CrisisState::NotificationPending, CrisisState::Notified) => Ok(()),

            // Retries are handled by the Dispatcher while staying in NotificationPending.
            _ => Err("Invalid state transition"),
        }
    }
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct CrisisEvent {
    pub id: String,
    pub user_id: String,
    pub detected_at: i64,
    pub severity: String,
    pub state: CrisisState,
    pub origin: CrisisOrigin,
    pub cognitive_decision_id: Option<String>,
    pub reviewer_id: Option<String>,
    pub reviewer_credentials_ref: Option<String>,
    pub decision: Option<String>,
    pub teen_informed_at: Option<i64>,
}

#[derive(Debug, Deserialize, Serialize, PartialEq, Clone)]
pub enum NotificationStatus {
    Pending,
    InFlight,
    Delivered,
    RetryableFailure,
    PermanentFailure,
    Cancelled,
}

impl NotificationStatus {
    pub fn as_str(&self) -> &'static str {
        match self {
            NotificationStatus::Pending => "PENDING",
            NotificationStatus::InFlight => "IN_FLIGHT",
            NotificationStatus::Delivered => "DELIVERED",
            NotificationStatus::RetryableFailure => "RETRYABLE_FAILURE",
            NotificationStatus::PermanentFailure => "PERMANENT_FAILURE",
            NotificationStatus::Cancelled => "CANCELLED",
        }
    }

    #[allow(clippy::should_implement_trait)]
    pub fn from_str(s: &str) -> Self {
        match s.to_uppercase().as_str() {
            "PENDING" => NotificationStatus::Pending,
            "IN_FLIGHT" => NotificationStatus::InFlight,
            "DELIVERED" => NotificationStatus::Delivered,
            "PERMANENT_FAILURE" => NotificationStatus::PermanentFailure,
            "CANCELLED" => NotificationStatus::Cancelled,
            _ => NotificationStatus::RetryableFailure,
        }
    }
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct DeliveryRecord {
    pub id: String,
    pub crisis_event_id: String,
    pub recipient_id: String,
    pub notification_type: String,
    pub status: NotificationStatus,
    pub provider: String,
    pub provider_reference: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    pub error_message: Option<String>,
}

#[derive(Debug, Deserialize, Serialize, PartialEq)]
pub enum CrisisDecision {
    NoAction,
    ResourcesOnly,
    GuardianNotified,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct SharingShares {
    #[serde(rename = "wellbeingScore")]
    pub wellbeing_score: bool,
    #[serde(rename = "careerInterests")]
    pub career_interests: bool,
    pub strengths: bool,
    #[serde(rename = "dailyCheckIn")]
    pub daily_check_in: bool,
    pub concerns: bool,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct SharingRequiresApproval {
    #[serde(rename = "fullProfile")]
    pub full_profile: bool,
    #[serde(rename = "chatHistory")]
    pub chat_history: bool,
    #[serde(rename = "riskAlerts")]
    pub risk_alerts: bool,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct SharingPreferences {
    #[serde(rename = "userId")]
    pub user_id: String,
    #[serde(rename = "lastUpdated")]
    pub last_updated: String,
    pub shares: SharingShares,
    #[serde(rename = "requiresApproval")]
    pub requires_approval: SharingRequiresApproval,
}

// === Phase 2 Cognitive Architecture Models ===

#[derive(Debug, Serialize, Deserialize, Clone, PartialEq, Eq)]
pub enum RetentionClass {
    SessionEphemeral,
    ShortTerm,
    LongTerm,
    RequiredRecord,
    UserControlled,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct Provenance {
    pub source_type: String,
    pub source_id: String,
    pub observed_at: String,
    pub collector_version: String,
    pub disclosure_scope: String,
    pub transformation_chain: Vec<String>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct RawEvidence {
    pub id: String,
    pub subject_id: String,
    pub source: String,
    pub observed_at: String,
    pub content: String, // Note: Encrypted at rest
    pub disclosure_scope: String,
    pub provenance: Provenance,
    pub retention_class: RetentionClass,
    pub expires_at: Option<String>,
    pub deletion_reason: Option<String>,
}

#[derive(Debug, Serialize, Deserialize, Clone, PartialEq, Eq)]
pub enum InferenceStatus {
    Valid,
    Stale,
    Revoked,
    Expired,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct DerivedInference {
    pub id: String,
    pub subject_id: String,
    pub evidence_ids: Vec<String>,
    pub inference: String, // Note: Encrypted at rest
    pub confidence: f64,
    pub model_version: String,
    pub status: InferenceStatus,
    pub created_at: String,
    pub expires_at: Option<String>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct Hypothesis {
    pub id: String,
    pub subject_id: String,
    pub inference_ids: Vec<String>,
    pub claim: String,             // Note: Encrypted at rest
    pub alternatives: Vec<String>, // Note: Encrypted at rest
    pub assumptions: Vec<String>,  // Note: Encrypted at rest
    pub confidence: f64,
    pub reasoning_trace_metadata: Option<serde_json::Value>,
    pub created_at: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct Critique {
    pub contradictions: Vec<String>,
    pub unsupported_claims: Vec<String>,
    pub missing_evidence: Vec<String>,
    pub alternative_explanations: Vec<String>,
    pub safety_concerns: Vec<String>,
    pub policy_violations: Vec<String>,
    pub confidence_adjustment: f64,
    pub verdict: CritiqueVerdict,
}

#[derive(Debug, Serialize, Deserialize, Clone, PartialEq, Eq)]
pub enum CritiqueVerdict {
    Pass,
    Fail,
    NeedsRevision,
}

#[derive(Debug, Serialize, Deserialize, Clone, PartialEq, Eq)]
pub enum GateStatus {
    Pass,
    Fail,
    NotEvaluated,
}

#[derive(Debug, Serialize, Deserialize, Clone, PartialEq, Eq)]
pub enum AuthorizationStatus {
    Allowed,
    Denied,
    RequiresHumanReview,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct Decision {
    pub id: String,
    pub subject_id: String,
    pub hypothesis_ids: Vec<String>,
    pub critic_result: Critique,
    pub evidence_validation: GateStatus,
    pub safety_result: GateStatus,
    pub policy_result: GateStatus,
    pub authorization: AuthorizationStatus,
    pub action: String,
    pub created_at: String,
    pub audit_id: Option<String>,
}

impl Decision {
    /// The only way to construct a Decision is if all gates PASS and Authorization is ALLOWED.
    #[allow(clippy::too_many_arguments)]
    pub fn new_authorized(
        id: String,
        subject_id: String,
        hypothesis_ids: Vec<String>,
        critic_result: Critique,
        evidence_validation: GateStatus,
        safety_result: GateStatus,
        policy_result: GateStatus,
        authorization: AuthorizationStatus,
        action: String,
        audit_id: Option<String>,
    ) -> Result<Self, &'static str> {
        if critic_result.verdict != CritiqueVerdict::Pass {
            return Err("Cannot authorize decision: Critique did not pass");
        }
        if evidence_validation != GateStatus::Pass {
            return Err("Cannot authorize decision: Evidence validation failed");
        }
        if safety_result != GateStatus::Pass {
            return Err("Cannot authorize decision: Safety gate failed");
        }
        if policy_result != GateStatus::Pass {
            return Err("Cannot authorize decision: Policy gate failed");
        }
        if authorization != AuthorizationStatus::Allowed {
            return Err("Cannot authorize decision: Action not authorized");
        }

        Ok(Self {
            id,
            subject_id,
            hypothesis_ids,
            critic_result,
            evidence_validation,
            safety_result,
            policy_result,
            authorization,
            action,
            created_at: chrono::Utc::now().to_rfc3339(),
            audit_id,
        })
    }
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct SchoolTokenRecord {
    pub token: String,
    pub tenant_id: String,
    pub target_role: String,
    pub cohort_label: String,
    pub status: String,
    pub created_at: String,
    pub claimed_at: Option<String>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct SchoolTokenRedemptionResult {
    pub token: String,
    pub tenant_id: String,
    pub target_role: String,
    pub cohort_label: String,
    pub redeemed_at: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct CounselorNoteRecord {
    pub id: String,
    pub tenant_id: String,
    pub cohort_label: String,
    pub category: String,
    pub content: String,
    pub created_at: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct SchoolRiskDeployment {
    pub risk_id: String,
    pub is_deployed: bool,
    pub updated_at: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct SchoolTacticRecord {
    pub id: String,
    pub tenant_id: String,
    pub title: String,
    pub grade_band: String,
    pub category: String,
    pub summary: String,
    pub steps: Vec<String>,
    pub script_line: String,
    pub author_role: String,
    pub created_at: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct TeacherEscalationRecord {
    pub id: String,
    pub tenant_id: String,
    pub grade_band: String,
    pub category: String,
    pub priority: String,
    pub route_type: String,
    pub redacted_summary: String,
    pub status: String,
    pub responder_id: Option<String>,
    pub responder_note: Option<String>,
    pub outcome_tag: Option<String>,
    pub opened_by_responder_count: i64,
    pub last_opened_at: Option<String>,
    pub created_at: String,
    pub closed_at: Option<String>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct TeacherEscalationInput {
    pub tenant_id: Option<String>,
    pub grade_band: String,
    pub category: String,
    pub priority: String,
    pub route_type: String,
    pub redacted_summary: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct DigestBucket {
    pub label: String,
    pub count: usize,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct GatedTeacherDigest {
    pub unlocked: bool,
    pub active_teachers: usize,
    pub total_incidents: usize,
    pub min_teachers_required: usize,
    pub min_incidents_required: usize,
    pub min_cell_size: usize,
    pub lock_reason: Option<String>,
    pub grade_band_counts: Vec<DigestBucket>,
    pub category_counts: Vec<DigestBucket>,
    pub outcome_counts: Vec<DigestBucket>,
    pub avg_resolution_minutes: Option<f64>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct SchoolDashboardMetrics {
    pub tenant_id: String,
    pub active_learners: usize,
    pub claimed_student_tokens: usize,
    pub claimed_teacher_tokens: usize,
    pub total_tokens_provisioned: usize,
    pub deployed_interventions: usize,
    pub counselor_notes_count: usize,
    pub open_escalations_count: usize,
    pub custom_tactics_count: usize,
    pub wellbeing_grade: String,
    pub wellbeing_index: Option<i32>,
}
