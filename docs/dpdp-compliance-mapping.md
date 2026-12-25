# DPDP Compliance Technical Mapping

This document maps the non-negotiable requirements of the DPDP Act (specifically concerning adolescents under 18) to the precise architectural implementation in the PRERNA codebase. It serves as an audit reference for external legal counsel.

## 1. Verifiable Parental Consent (Section 9)

**Requirement**: Verifiable consent from a parent or lawful guardian is mandatory before processing any personal data of a minor.

**Implementation**:
- `src/components/consent/AgeDeclaration.tsx`: Collects the user's age. If under 18, triggers the parent verification flow.
- `src/components/consent/ParentConsentFlow.tsx`: [SIMULATED — NOT PRODUCTION READY] Enforces that an adult must complete the verification loop (e.g., via DigiLocker ID) before the system generates a valid `consentId`.
- `src/engine/consent/ageTierGate.ts`: Middleware that permanently halts all functionality (returning a `403` equivalent) if a session attempt is made without a resolved `consentId`.

## 2. Prohibition on Behavioral Profiling / Targeted Ads (Section 9)

**Requirement**: Strict prohibition on tracking or behavioral monitoring for targeted advertising directed at children.

**Implementation**:
- `src/db/schema.sql`: Our schema entirely lacks any advertising-id tracking tables, third-party pixel ingestion endpoints, or cross-site tracking flags.
- **Architectural Guarantee**: PRERNA uses a "Transparent Assessment Engine" instead of stealth telemetry.

## 3. Disclosed Data Collection (Transparent Assessment)

**Requirement**: Every distinct data collection mechanism must provide explicit notice in plain language (Section 7 equivalent).

**Implementation**:
- `src/engine/assessment/disclosures.ts`: Central registry containing plain-language texts (in English and Hindi).
- `src/engine/consent/sessionGate.ts`: The `validateSessionCreation` function is the gatekeeper. **Global Rule 0.1-2** ensures that no component (e.g., `LifeQuests.tsx`, `SkillArena.tsx`, `MoodMirror.tsx`) can start an assessment session without providing a matching `disclosureShownId`.
- `src/components/dashboard/ActivityHistoryViewer.tsx`: Directly empowers the adolescent to review every recorded assessment choice, timestamp, and active disclosure version, ensuring full transparency of processed data.
- `src-tauri/src/commands/mod.rs` & `src/store/index.ts`: Invariant enforcement requiring `disclosure_version` and `disclosure_shown_at` on every `save_session` call. Unrecorded disclosures result in immediate session rejection. 

## 4. Safety Escalation & Teen Transparency

**Requirement**: If the system detects a threat to life/safety, the escalation must balance parental rights with the teen's right to be informed.

**Implementation**:
- `src/engine/crisis/patternDetection.ts`: Flags crisis events as `pending` strictly for human review. Takes no autonomous action.
- `src/components/crisis/HumanReviewQueue.tsx`: Admin dashboard where a clinician makes the final call.
- `src/engine/crisis/escalationRouter.ts`: Enforces **Global Rule 0.1-3**, strictly validating that no guardian is notified unless (1) the human reviewer explicitly approved it, and (2) the `teenInformedAt` timestamp is populated.

## 5. Data Subject Rights (Access & Erasure)

**Requirement**: The adolescent (or parent) must be able to view all collected data and request its deletion.

**Implementation**:
- `src/components/dashboard/SharedDashboardView.tsx`: Guarantees that the Parent and the Teen see the exact same trait profiles and activity history.
- `src/components/settings/DataExport.tsx`: Self-service tool generating a JSON blob of all local data.
- `src/components/settings/DataDelete.tsx`: Direct self-service wipe of the local SQLite database.

## 6. Educator Sanctuary & Principal Confidentiality Firewall (PRERNA for Teachers)

**Requirement**: Support for school teachers must provide clear purpose limitation, explicit consent, rapid erasure (Section 12), and strict isolation so school management/principals cannot monitor individual staff members.

**Implementation**:
- `src/components/school/TeacherIncidentAssistant.tsx`: Enforces bilingual English/Hindi *"What Your Principal Can & Cannot See"* consent notice prior to intake, plus auto-clear (`0`/`7`/`30` days), pause (`STOP`), and instant 1-click erasure (`DELETE ME`).
- `src/engine/teacher/teacherWellEngine.ts`: Redacts phone numbers, emails, and colleague/principal titles (`redactTeacherIdentifiers`), routes acute crisis (`112` / `14416`) and child safeguarding (`Childline 1098` / pending POCSO legal review) deterministically without generative advice, isolates local vault keys (`TEACHER_VAULT_KEYS`) from `InstitutionalAdminPortal`, and suppresses institutional teacher aggregates unless active teachers `>= 10`, incidents `>= 5`, and cells `>= 5` (`canReleaseTeacherAggregate`).
- `src/components/school/InstitutionalAdminPortal.tsx`: Supports zero-PII `PRERNA-STAFF-*` and student access code provisioning without storing `user_id` on `school_tokens` (`redeem_school_join_code` blocks teen-to-faculty escalation).
- `src-tauri/src/db/mod.rs`, `src-tauri/src/school_api.rs`, `src/components/school/SchoolResponderConsole.tsx`: Stores confidential peer escalations with zero reporter PII and AES-GCM encrypted redacted summaries, writes immutable `RESPONDER_THREAD_OPENED` audit records whenever a responder views an escalation thread, and enforces `active_teachers >= 10` + `total_incidents >= 5` + cell `>= 5` suppression on `get_gated_teacher_digest`.
