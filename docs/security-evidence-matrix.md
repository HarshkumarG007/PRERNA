# PRERNA Security Evidence Matrix

This matrix formalizes PRERNA's security and privacy invariants, separating aspirational design goals from verifiable evidence.

## Evidence Lifecycle

Evidence status must progress monotonically:
`IMPLEMENTED` → `TESTED` → `CI VERIFIED` → `SECURITY REVIEWED` → `EXTERNALLY VALIDATED` → `PRODUCTION VERIFIED`

## Matrix

| Security Claim | Implementation Mechanism | Test Reference | CI Verification | External Review | Status | Not Tested |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| Renderer cannot choose privileged identity | `AuthStatus` session getter & allowlisted role checks | `test_t15_2_identity_authority`, `test_ipc_resume_session_requires_active_authenticated_session`, `test_ipc_role_self_assignment_blocked` | GitHub Actions Run `48850493718` | Pending | **CI VERIFIED** | — |
| Unauthenticated users cannot invoke mentor | `AuthStatus` enforcement | `test_t15_5_unauthenticated` | GitHub Actions Run `48850493718` | N/A | **CI VERIFIED** | — |
| Pending MFA cannot invoke privileged operations | `AuthStatus` & PIN MFA gate enforcement | `test_t15_6_pending_mfa`, `test_ipc_pin_authentication_respects_mfa` | GitHub Actions Run `48850493718` | N/A | **CI VERIFIED** | — |
| Crisis events persist before returning response | Synchronous SQLite/SQLCipher DB persistence | `test_t15_1_crisis_persistence`, `test_t15_3_persistence_failure` | GitHub Actions Run `48850493718` | Required (`H1` pending) | **CI VERIFIED (Pending H1)** | External clinical sign-off (`H1`) |
| Cross-user isolation enforced for crisis events | Session ID binding & role-scoped audit isolation | `test_t15_7_cross_user_isolation`, `test_access_audit_log_isolation_h23` | GitHub Actions Run `48850493718` | N/A | **CI VERIFIED** | — |
| Duplicate crisis signals are preserved | Unique Event ID generation | `test_t15_8_duplicate_signal_preservation` | GitHub Actions Run `48850493718` | N/A | **CI VERIFIED** | — |
| Reviewer ownership enforced for resolutions | Crisis DB assignment checks & server-auth portal (`ClinicianLogin`) | `test_t15_9_reviewer_ownership`, `ClinicianLogin.test.tsx` | GitHub Actions Run `48850493718` | N/A | **CI VERIFIED** | — |
| Guardian notification ordering enforced | Backend state machine, `SovereignEmergencyAlertProvider` & `delivery_records` | `test_t15_10_notification_ordering`, `test_crisis_guardian_notification_delivery_pipeline`, `escalationRouter.test.ts`, `guardianAlertFlow.test.tsx` | GitHub Actions Run `48850493718` | Required (`H1`, `H2` pending) | **CI VERIFIED (Local DB dispatch + Parent UI live; external out-of-band SMS/Push relay pending; Pending H1/H2)** | External relay + `H1`/`H2` |
| Small cohorts suppressed below k-threshold | `school_api.rs` (`k >= 5` / $\tau=3$ suppression, differencing guard, Laplace DP $\epsilon=1.0$) | `test_differencing_attack_detection`, `test_privacy_budget_exhaustion`, `test_school_small_cell_suppression`, `test_school_cohort_analytics_e2e_privacy_drill`, `CohortAnalytics.test.tsx` | GitHub Actions Run `48850493718` | External DP audit pending | **CI VERIFIED (Pending external review)** | External DP audit |
| Crisis criteria clinically valid | Draft criteria in `docs/crisis-protocol.md` & `docs/crisis-protocol-brief.md` | — | — | Required (`H1` pending) | **PENDING (Blocked on H1 licensed clinician)** | Clinical validation (`H1`) |

*Updated from local verification and GitHub Actions Automated Testing Run [`48850493718`](https://github.com/HarshkumarG007/PRERNA/actions/runs/48850493718) (commit `210ea73`, Ubuntu & Windows Rust + Vitest suites passing).*
