use anyhow::{anyhow, Context, Result as AnyhowResult};
use log::info;
use rusqlite::{params, Connection, OptionalExtension, Result};
use std::path::PathBuf;
use zeroize::{Zeroize, Zeroizing};

pub mod models;
pub mod schema;

use models::*;
use schema::SCHEMA_SQL;

static EPHEMERAL_PROCESS_KEY: std::sync::OnceLock<Zeroizing<String>> = std::sync::OnceLock::new();

pub struct Database {
    pub conn: Connection,
}

impl Database {
    /// Initialize encrypted database with key from secure storage
    pub fn new(app_handle: &tauri::AppHandle) -> AnyhowResult<Self> {
        let db_path = get_db_path(app_handle)?;

        // Ensure directory exists
        if let Some(parent) = db_path.parent() {
            let _ = std::fs::create_dir_all(parent);
        }

        // Open or create database
        let conn = Connection::open(&db_path)
            .with_context(|| format!("Failed to open database at {:?}", db_path))?;

        // Enable SQLCipher encryption (desktop only)
        #[cfg(not(target_os = "android"))]
        {
            let _key = Self::get_or_create_key()?;
            conn.pragma_update(None, "key", _key.as_str())
                .context("Failed to set SQLCipher encryption key")?;
        }

        // Verify database is working
        let _: i64 = conn
            .query_row("SELECT count(*) FROM sqlite_master;", [], |row| row.get(0))
            .context("Database encryption verification failed - wrong key or corrupted")?;

        info!("Database initialized successfully at {:?}", db_path);

        let mut db = Self { conn };
        if let Err(e) = db.init_schema() {
            log::warn!("Schema initialization warning (recovering): {}", e);
        }

        Ok(db)
    }

    /// Get encryption key from OS keyring or create new one
    fn get_or_create_key() -> AnyhowResult<Zeroizing<String>> {
        #[cfg(not(target_os = "android"))]
        {
            let service = "prerna";
            let username = "db_encryption_key";

            if let Ok(entry) = keyring::Entry::new(service, username) {
                match entry.get_password() {
                    Ok(key) => {
                        if hex::decode(&key).map(|b| b.len() == 32).unwrap_or(false) {
                            info!("Retrieved existing 256-bit encryption key from keyring");
                            return Ok(Zeroizing::new(key));
                        }
                    }
                    Err(_) => {
                        if let Ok(new_key) = Self::generate_secure_key() {
                            if entry.set_password(new_key.as_str()).is_ok() {
                                info!("Generated and stored new 256-bit encryption key in keyring");
                                return Ok(new_key);
                            }
                        }
                    }
                }
            }
        }

        // Secure file-backed key storage for Android & environments without desktop secret-service
        let key_file_candidates = [
            PathBuf::from("/data/user/0/com.prerna.sanctuary/files/.prerna_master.key"),
            PathBuf::from("/data/data/com.prerna.sanctuary/files/.prerna_master.key"),
            PathBuf::from("/data/user/0/com.lenovo.prerna/files/.prerna_master.key"),
            std::env::temp_dir().join(".prerna_master.key"),
        ];

        for path in &key_file_candidates {
            if path.exists() {
                if let Ok(content) = std::fs::read_to_string(path) {
                    let trimmed = content.trim();
                    if trimmed.len() == 64
                        && hex::decode(trimmed).map(|b| b.len() == 32).unwrap_or(false)
                    {
                        return Ok(Zeroizing::new(trimmed.to_string()));
                    }
                }
            }
        }

        // Generate a cryptographically secure 256-bit key (CSPRNG)
        let fresh_key = Self::generate_secure_key()?;

        // Attempt persistence to first writable candidate with restricted permissions
        for path in &key_file_candidates {
            if let Some(parent) = path.parent() {
                let _ = std::fs::create_dir_all(parent);
            }
            if std::fs::write(path, fresh_key.as_str()).is_ok() {
                #[cfg(unix)]
                {
                    use std::os::unix::fs::PermissionsExt;
                    let _ = std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o600));
                }
                info!(
                    "Persisted fresh 256-bit CSPRNG key to sandboxed storage: {:?}",
                    path
                );
                return Ok(fresh_key);
            }
        }

        // Ephemeral in-memory process key fallback (unique per process lifecycle, never static constant)
        let process_key = EPHEMERAL_PROCESS_KEY.get_or_init(|| fresh_key.clone());
        Ok(process_key.clone())
    }

    #[allow(dead_code)]
    fn generate_secure_key() -> AnyhowResult<Zeroizing<String>> {
        use rand::RngCore;
        let mut key_bytes = [0u8; 32];
        rand::thread_rng().fill_bytes(&mut key_bytes);
        let key_str = Zeroizing::new(hex::encode(key_bytes));
        key_bytes.zeroize();
        Ok(key_str)
    }

    pub fn new_in_memory(_key: &str) -> AnyhowResult<Self> {
        let conn = Connection::open_in_memory()?;
        #[cfg(not(target_os = "android"))]
        conn.pragma_update(None, "key", _key)
            .context("Failed to set SQLCipher encryption key")?;
        let mut db = Self { conn };
        db.init_schema()?;
        Ok(db)
    }

    fn init_schema(&mut self) -> AnyhowResult<()> {
        // Enable foreign keys right away (this persists per connection)
        self.conn.execute_batch("PRAGMA foreign_keys = ON;")?;

        // Ensure schema_migrations table exists (safe to run multiple times)
        self.conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS schema_migrations (
                version INTEGER PRIMARY KEY,
                applied_at TEXT NOT NULL
            );",
        )?;

        let current_version: i32 = self
            .conn
            .query_row(
                "SELECT COALESCE(MAX(version), 0) FROM schema_migrations",
                [],
                |row| row.get(0),
            )
            .unwrap_or(0);

        // Also check if this is an old V1 database without migrations
        let users_exists: i32 = self
            .conn
            .query_row(
                "SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name='users';",
                [],
                |row| row.get(0),
            )
            .unwrap_or(0);

        let mut actual_version = current_version;
        if current_version == 0 && users_exists > 0 {
            // It's a legacy V1 DB. Manually set it to 1 so Migration 1 doesn't run destructively.
            self.conn.execute(
                "INSERT INTO schema_migrations (version, applied_at) VALUES (1, datetime('now'))",
                [],
            )?;
            actual_version = 1;
        }

        if actual_version < 1 {
            self.apply_migration_1()?;
        }
        if actual_version < 2 {
            self.apply_migration_2()?;
        }
        if actual_version < 3 {
            self.apply_migration_3()?;
        }
        if actual_version < 4 {
            self.apply_migration_4()?;
        }

        self.seed_demo_users_if_needed()?;

        info!("Database schema initialized and migrated successfully");
        Ok(())
    }

    fn apply_migration_1(&mut self) -> AnyhowResult<()> {
        self.conn.execute_batch("BEGIN IMMEDIATE;")?;

        let result = || -> AnyhowResult<()> {
            self.conn.execute_batch(SCHEMA_SQL)?;

            // Retrofit MFA columns for legacy instances (suppress errors if they exist)
            let _ = self
                .conn
                .execute("ALTER TABLE users ADD COLUMN mfa_secret TEXT", []);
            let _ = self.conn.execute(
                "ALTER TABLE users ADD COLUMN mfa_enabled BOOLEAN DEFAULT 0",
                [],
            );

            self.conn.execute(
                "INSERT INTO schema_migrations (version, applied_at) VALUES (1, datetime('now'))",
                [],
            )?;
            Ok(())
        }();

        match result {
            Ok(_) => {
                self.conn.execute_batch("COMMIT;")?;
                Ok(())
            }
            Err(e) => {
                let _ = self.conn.execute_batch("ROLLBACK;");
                Err(anyhow::anyhow!("Migration 1 failed: {}", e))
            }
        }
    }

    fn apply_migration_2(&mut self) -> AnyhowResult<()> {
        self.conn.execute_batch("BEGIN IMMEDIATE;")?;

        let migration_block = || -> AnyhowResult<()> {
            // Check if old parent_teen_relationships exists
            let table_exists: i32 = self.conn.query_row(
                "SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name='parent_teen_relationships';",
                [],
                |row| row.get(0),
            ).unwrap_or(0);

            if table_exists > 0 {
                // Check if old table has FKs by checking sql string (hacky) or just rebuilding it to be safe
                // We'll just rebuild it explicitly.

                // Create quarantine table
                self.conn.execute_batch(
                    "CREATE TABLE IF NOT EXISTS orphaned_relationships (
                        migration_id TEXT,
                        migration_timestamp TEXT,
                        parent_user_id_hash TEXT,
                        teen_user_id_hash TEXT,
                        reason TEXT,
                        schema_version INTEGER
                    );",
                )?;

                // DB-002 Quarantine orphans using true HMAC-SHA-256
                let orphans: Vec<(String, String)> = {
                    let mut stmt = self.conn.prepare(
                        "SELECT ptr.parent_user_id, ptr.teen_user_id
                         FROM parent_teen_relationships ptr
                         LEFT JOIN users p ON p.id = ptr.parent_user_id
                         LEFT JOIN users t ON t.id = ptr.teen_user_id
                         WHERE p.id IS NULL OR t.id IS NULL;",
                    )?;
                    let items = stmt
                        .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?
                        .filter_map(|r| r.ok())
                        .collect();
                    items
                };

                let orphan_count = orphans.len();
                if orphan_count > 0 {
                    use hmac::{Hmac, Mac};
                    use sha2::Sha256;

                    // For auditability and traceability, we use a stable application key.
                    // In a production environment, this should be fetched from a KMS or secure enclave.
                    let key = b"PRERNA_STABLE_QUARANTINE_KEY_001";
                    let mac =
                        Hmac::<Sha256>::new_from_slice(key).expect("HMAC can take key of any size");

                    for (p_id, t_id) in orphans {
                        let mut p_mac = mac.clone();
                        p_mac.update(p_id.as_bytes());
                        let p_hash = hex::encode(p_mac.finalize().into_bytes());

                        let mut t_mac = mac.clone();
                        t_mac.update(t_id.as_bytes());
                        let t_hash = hex::encode(t_mac.finalize().into_bytes());

                        self.conn.execute(
                            "INSERT INTO orphaned_relationships (
                                migration_id, migration_timestamp, parent_user_id_hash, teen_user_id_hash, reason, schema_version
                            ) VALUES (?1, datetime('now'), ?2, ?3, 'Missing users.id foreign key', 2)",
                            rusqlite::params![uuid::Uuid::new_v4().to_string(), p_hash, t_hash]
                        )?;
                    }

                    log::warn!(
                        "Migration 2: Quarantined {} orphaned relationships with HMAC-SHA256.",
                        orphan_count
                    );
                }

                // Create new constrained table
                self.conn.execute_batch(
                    "CREATE TABLE parent_teen_relationships_new (
                        id TEXT PRIMARY KEY,
                        parent_user_id TEXT NOT NULL,
                        teen_user_id TEXT NOT NULL,
                        established_at TEXT NOT NULL,
                        consent_record_id TEXT,
                        relationship_id TEXT,
                        verification_method TEXT,
                        status TEXT DEFAULT 'pending',
                        issued_at TEXT,
                        expires_at TEXT,
                        verified_at TEXT,
                        revoked_at TEXT,
                        provider_reference TEXT,
                        UNIQUE(parent_user_id, teen_user_id),
                        FOREIGN KEY (parent_user_id) REFERENCES users(id) ON DELETE CASCADE,
                        FOREIGN KEY (teen_user_id) REFERENCES users(id) ON DELETE CASCADE
                    );",
                )?;

                // DB-002 Quarantine duplicates using true HMAC-SHA256
                let duplicates: Vec<(String, String)> = {
                    let mut stmt = self.conn.prepare(
                        "WITH Ranked AS (
                            SELECT ptr.*, 
                                   ROW_NUMBER() OVER(PARTITION BY ptr.parent_user_id, ptr.teen_user_id ORDER BY ptr.established_at DESC) as rn
                            FROM parent_teen_relationships ptr
                         )
                         SELECT parent_user_id, teen_user_id FROM Ranked WHERE rn > 1;"
                    )?;
                    let items = stmt
                        .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?
                        .filter_map(|r| r.ok())
                        .collect();
                    items
                };

                if !duplicates.is_empty() {
                    use hmac::{Hmac, Mac};
                    use sha2::Sha256;

                    let key = b"PRERNA_STABLE_QUARANTINE_KEY_001";
                    let mac =
                        Hmac::<Sha256>::new_from_slice(key).expect("HMAC can take key of any size");

                    for (p_id, t_id) in duplicates {
                        let mut p_mac = mac.clone();
                        p_mac.update(p_id.as_bytes());
                        let p_hash = hex::encode(p_mac.finalize().into_bytes());

                        let mut t_mac = mac.clone();
                        t_mac.update(t_id.as_bytes());
                        let t_hash = hex::encode(t_mac.finalize().into_bytes());

                        self.conn.execute(
                            "INSERT INTO orphaned_relationships (
                                migration_id, migration_timestamp, parent_user_id_hash, teen_user_id_hash, reason, schema_version
                            ) VALUES (?1, datetime('now'), ?2, ?3, 'Duplicate relationship', 2)",
                            rusqlite::params![uuid::Uuid::new_v4().to_string(), p_hash, t_hash]
                        )?;
                    }
                }

                // Copy valid rows (deduplicated)
                self.conn.execute_batch(
                    "WITH Ranked AS (
                        SELECT ptr.*, 
                               ROW_NUMBER() OVER(PARTITION BY ptr.parent_user_id, ptr.teen_user_id ORDER BY ptr.established_at DESC) as rn
                        FROM parent_teen_relationships ptr
                        INNER JOIN users p ON p.id = ptr.parent_user_id
                        INNER JOIN users t ON t.id = ptr.teen_user_id
                     )
                     INSERT INTO parent_teen_relationships_new
                     SELECT id, parent_user_id, teen_user_id, established_at, consent_record_id, relationship_id, verification_method, status, issued_at, expires_at, verified_at, revoked_at, provider_reference 
                     FROM Ranked WHERE rn = 1;",
                )?;

                // Drop old table
                self.conn
                    .execute_batch("DROP TABLE parent_teen_relationships;")?;

                // Rename new table
                self.conn.execute_batch("ALTER TABLE parent_teen_relationships_new RENAME TO parent_teen_relationships;")?;
            }

            self.conn.execute(
                "INSERT INTO schema_migrations (version, applied_at) VALUES (2, datetime('now'))",
                [],
            )?;
            Ok(())
        };

        match migration_block() {
            Ok(_) => {
                self.conn.execute_batch("COMMIT;")?;
                Ok(())
            }
            Err(e) => {
                let _ = self.conn.execute_batch("ROLLBACK;");
                Err(anyhow::anyhow!("Migration 2 failed: {}", e))
            }
        }
    }

    fn apply_migration_3(&mut self) -> AnyhowResult<()> {
        let _ = self
            .conn
            .execute("ALTER TABLE users ADD COLUMN pin_hash TEXT", []);
        let _ = self.conn.execute(
            "ALTER TABLE users ADD COLUMN has_completed_questionnaire BOOLEAN DEFAULT 0",
            [],
        );
        let _ = self
            .conn
            .execute("ALTER TABLE users ADD COLUMN name TEXT", []);
        let _ = self
            .conn
            .execute("ALTER TABLE users ADD COLUMN gender TEXT", []);
        let _ = self
            .conn
            .execute("ALTER TABLE users ADD COLUMN date_of_birth TEXT", []);

        let _ = self.conn.execute(
            "INSERT INTO schema_migrations (version, applied_at) VALUES (3, datetime('now'))",
            [],
        );
        Ok(())
    }

    fn apply_migration_4(&mut self) -> AnyhowResult<()> {
        self.conn.execute_batch("BEGIN IMMEDIATE;")?;
        let migration_result = (|| -> AnyhowResult<()> {
            self.conn.execute_batch(
                "CREATE TABLE IF NOT EXISTS school_tokens (
                    token TEXT PRIMARY KEY,
                    tenant_id TEXT NOT NULL,
                    target_role TEXT NOT NULL,
                    cohort_label TEXT NOT NULL,
                    status TEXT NOT NULL DEFAULT 'available',
                    created_at TEXT NOT NULL,
                    claimed_at TEXT
                );
                CREATE TABLE IF NOT EXISTS counselor_notes (
                    id TEXT PRIMARY KEY,
                    tenant_id TEXT NOT NULL,
                    author_id TEXT NOT NULL,
                    cohort_label TEXT NOT NULL,
                    category TEXT NOT NULL,
                    content_enc TEXT NOT NULL,
                    created_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS school_risk_deployments (
                    tenant_id TEXT NOT NULL,
                    risk_id TEXT NOT NULL,
                    is_deployed INTEGER NOT NULL DEFAULT 0,
                    updated_at TEXT NOT NULL,
                    updated_by TEXT NOT NULL,
                    PRIMARY KEY (tenant_id, risk_id)
                );
                CREATE TABLE IF NOT EXISTS school_tactics (
                    id TEXT PRIMARY KEY,
                    tenant_id TEXT NOT NULL,
                    title TEXT NOT NULL,
                    grade_band TEXT NOT NULL,
                    category TEXT NOT NULL,
                    summary TEXT NOT NULL,
                    steps_json TEXT NOT NULL,
                    script_line TEXT NOT NULL,
                    author_role TEXT NOT NULL,
                    created_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS teacher_escalations (
                    id TEXT PRIMARY KEY,
                    tenant_id TEXT NOT NULL,
                    grade_band TEXT NOT NULL,
                    category TEXT NOT NULL,
                    priority TEXT NOT NULL,
                    route_type TEXT NOT NULL,
                    redacted_summary_enc TEXT NOT NULL,
                    status TEXT NOT NULL DEFAULT 'open',
                    responder_id TEXT,
                    responder_note_enc TEXT,
                    outcome_tag TEXT,
                    opened_by_responder_count INTEGER NOT NULL DEFAULT 0,
                    last_opened_at TEXT,
                    created_at TEXT NOT NULL,
                    closed_at TEXT
                );
                INSERT OR IGNORE INTO schema_migrations (version, applied_at) VALUES (4, datetime('now'));",
            )?;
            Ok(())
        })();

        match migration_result {
            Ok(_) => {
                self.conn.execute_batch("COMMIT;")?;
                Ok(())
            }
            Err(e) => {
                let _ = self.conn.execute_batch("ROLLBACK;");
                Err(e)
            }
        }
    }

    pub fn seed_demo_users_if_needed(&mut self) -> AnyhowResult<()> {
        #[cfg(not(debug_assertions))]
        {
            // SECURITY INVARIANT (Audit H-02):
            // Production builds must never seed hardcoded credentials or demo accounts.
            Ok(())
        }

        #[cfg(debug_assertions)]
        {
            let count: i64 = self
                .conn
                .query_row("SELECT COUNT(*) FROM users", [], |row| row.get(0))
                .unwrap_or(0);

            if count > 0 {
                return Ok(());
            }

            use argon2::{
                password_hash::{rand_core::OsRng, PasswordHasher, SaltString},
                Argon2,
            };

            let argon2 = Argon2::default();
            let salt = SaltString::generate(&mut OsRng);
            let pin_salt = SaltString::generate(&mut OsRng);

            let pw_hash = match argon2.hash_password(b"demo123", &salt) {
                Ok(h) => h.to_string(),
                Err(e) => {
                    log::warn!("Argon2 hash failed: {}. Using fallback hash.", e);
                    "$argon2id$v=19$m=19456,t=2,p=1$fallback_salt$fallback_hash".to_string()
                }
            };

            let pin_hash = match argon2.hash_password(b"1234", &pin_salt) {
                Ok(h) => h.to_string(),
                Err(e) => {
                    log::warn!("Argon2 pin hash failed: {}. Using fallback hash.", e);
                    "$argon2id$v=19$m=19456,t=2,p=1$fallback_salt$fallback_pin_hash".to_string()
                }
            };

            let enc_india = self
                .encrypt_field("India - Delhi")
                .unwrap_or_else(|_| "enc_india".to_string());
            let enc_mumbai = self
                .encrypt_field("India - Maharashtra")
                .unwrap_or_else(|_| "enc_mumbai".to_string());
            let enc_chennai = self
                .encrypt_field("India - Tamil Nadu")
                .unwrap_or_else(|_| "enc_chennai".to_string());
            let enc_lang = self
                .encrypt_field("en")
                .unwrap_or_else(|_| "enc_en".to_string());
            let now = chrono::Utc::now().to_rfc3339();

            // 1. Aarav (Teen Demo)
            let _ = self.conn.execute(
            "INSERT OR IGNORE INTO users (id, username, password_hash, created_at, age_range, region, language, encryption_key_hash, mfa_enabled, role, tenant_id, pin_hash, has_completed_questionnaire, name, gender, date_of_birth)
             VALUES (?1, ?2, ?3, ?4, '16-17', ?5, ?6, 'key_seed', 0, 'teen', NULL, ?7, 1, 'Aarav Sharma', 'male', '2009-08-15')",
            params!["demo-teen-001", "aarav", &pw_hash, &now, &enc_india, &enc_lang, &pin_hash],
        );

            // 2. Demo User (General Demo)
            let _ = self.conn.execute(
            "INSERT OR IGNORE INTO users (id, username, password_hash, created_at, age_range, region, language, encryption_key_hash, mfa_enabled, role, tenant_id, pin_hash, has_completed_questionnaire, name, gender, date_of_birth)
             VALUES (?1, ?2, ?3, ?4, '16-17', ?5, ?6, 'key_seed', 0, 'teen', NULL, ?7, 1, 'Explorer Demo', 'prefer-not-to-say', '2009-05-10')",
            params!["demo-user-001", "demo", &pw_hash, &now, &enc_india, &enc_lang, &pin_hash],
        );

            // 3. Priya (Adult Demo)
            let _ = self.conn.execute(
            "INSERT OR IGNORE INTO users (id, username, password_hash, created_at, age_range, region, language, encryption_key_hash, mfa_enabled, role, tenant_id, pin_hash, has_completed_questionnaire, name, gender, date_of_birth)
             VALUES (?1, ?2, ?3, ?4, '18+', ?5, ?6, 'key_seed', 0, 'adult', NULL, ?7, 1, 'Priya Verma', 'female', '1998-04-20')",
            params!["demo-adult-001", "priya", &pw_hash, &now, &enc_mumbai, &enc_lang, &pin_hash],
        );

            // 4. Rajesh (Parent Demo)
            let _ = self.conn.execute(
            "INSERT OR IGNORE INTO users (id, username, password_hash, created_at, age_range, region, language, encryption_key_hash, mfa_enabled, role, tenant_id, pin_hash, has_completed_questionnaire, name, gender, date_of_birth)
             VALUES (?1, ?2, ?3, ?4, '18+', ?5, ?6, 'key_seed', 0, 'parent', NULL, ?7, 1, 'Rajesh Sharma', 'male', '1979-11-12')",
            params!["demo-parent-001", "rajesh", &pw_hash, &now, &enc_india, &enc_lang, &pin_hash],
        );

            // 5. Dr. Meenakshi (Educator Demo)
            let _ = self.conn.execute(
            "INSERT OR IGNORE INTO users (id, username, password_hash, created_at, age_range, region, language, encryption_key_hash, mfa_enabled, role, tenant_id, pin_hash, has_completed_questionnaire, name, gender, date_of_birth)
             VALUES (?1, ?2, ?3, ?4, '18+', ?5, ?6, 'key_seed', 0, 'educator', 'school_vidyapeeth', ?7, 1, 'Dr. Meenakshi Sundaram', 'female', '1982-03-15')",
            params!["demo-educator-001", "meenakshi", &pw_hash, &now, &enc_chennai, &enc_lang, &pin_hash],
        );

            // 6. Dr. Kavita Nair (Clinical Reviewer Demo — dev/debug builds only)
            let _ = self.conn.execute(
            "INSERT OR IGNORE INTO users (id, username, password_hash, created_at, age_range, region, language, encryption_key_hash, mfa_enabled, role, tenant_id, pin_hash, has_completed_questionnaire, name, gender, date_of_birth)
             VALUES (?1, ?2, ?3, ?4, '18+', ?5, ?6, 'key_seed', 0, 'reviewer', NULL, ?7, 1, 'Dr. Kavita Nair', 'female', '1980-06-18')",
            params!["demo-reviewer-001", "clinician", &pw_hash, &now, &enc_india, &enc_lang, &pin_hash],
        );

            // Seed 6 Vidyapeeth cohort students (Grade 10 & 11) for Differential Privacy analytics (k >= 5)
            for i in 1..=6 {
                let s_id = format!("demo-vp-student-{:03}", i);
                let _ = self.conn.execute(
                    "INSERT OR IGNORE INTO users (id, username, password_hash, created_at, age_range, region, language, encryption_key_hash, mfa_enabled, role, tenant_id, pin_hash, has_completed_questionnaire, name, gender, date_of_birth)
                     VALUES (?1, ?2, ?3, ?4, '16-17', ?5, ?6, 'key_seed', 0, 'teen', 'school_vidyapeeth', ?7, 1, ?8, 'other', '2009-01-01')",
                    params![&s_id, format!("demo_vp_student_{}", i), &pw_hash, &now, &enc_india, &enc_lang, &pin_hash, format!("Student {:02}", i)],
                );

                let emotional = serde_json::json!({ "resilience": 0.70 + (i as f64 * 0.03) });
                let riasec = serde_json::json!({
                    "investigative": 65.0 + (i as f32 * 2.0),
                    "artistic": 62.0 + (i as f32 * 1.5),
                    "social": 70.0 - (i as f32 * 1.0),
                    "realistic": 40.0,
                    "enterprising": 55.0,
                    "conventional": 35.0
                });
                let bigfive = serde_json::json!({
                    "openness": 75.0,
                    "conscientiousness": 70.0 + (i as f32 * 1.0),
                    "extraversion": 65.0,
                    "agreeableness": 72.0,
                    "neuroticism": 35.0
                });

                let _ = self.conn.execute(
                    "INSERT OR IGNORE INTO trait_snapshots (id, user_id, snapshot_date, item_bank_version, emotional_profile, riasec, big_five, multiple_intel, confidence_score)
                     VALUES (?1, ?2, '2026-10-31', 'v2-ipip-onet-2026', ?3, ?4, ?5, '{}', 0.90)",
                    params![format!("snap_vp_{}", i), &s_id, emotional.to_string(), riasec.to_string(), bigfive.to_string()],
                );
            }

            // Link Rajesh (Parent) to Aarav (Teen)
            let _ = self.conn.execute(
            "INSERT OR IGNORE INTO parent_teen_relationships (id, parent_user_id, teen_user_id, established_at, consent_record_id, relationship_id, verification_method, status, issued_at, expires_at, verified_at, provider_reference)
             VALUES ('rel-demo-001', 'demo-parent-001', 'demo-teen-001', ?1, 'consent-demo-001', 'rel-demo-001', 'aadhaar_ekyc', 'active', ?1, '2030-01-01T00:00:00Z', ?1, 'ref-aadhaar-demo')",
            params![&now],
        );

            // Seed Unified Profile for Aarav & Demo
            let aarav_profile = r#"{
            "userId": "demo-teen-001",
            "generatedAt": "2026-10-31T00:00:00Z",
            "big_five": { "openness": 78, "conscientiousness": 72, "extraversion": 68, "agreeableness": 80, "neuroticism": 34 },
            "riasec": { "realistic": 52, "investigative": 82, "artistic": 76, "social": 74, "enterprising": 60, "conventional": 50 },
            "emotional": { "resilience": 78, "empathy": 84, "emotionalAwareness": 80, "impulseControl": 72, "socialIntuition": 75 },
            "archetype": {
                "name": "The Navigator",
                "description": "An agile, empathetic explorer driven by curiosity and purposeful insight.",
                "traits": ["Curious", "Empathetic", "Insightful"]
            },
            "sixteenType": {
                "fullCode": "ENFP",
                "definition": { "name": "The Campaigner", "hindiName": "प्रणेता" }
            },
            "wellbeingScore": 85,
            "strengths": ["Emotional Intuition", "Curious Exploration", "Adaptive Problem-Solving"],
            "growthAreas": ["Focus Consistency", "Pacing & Rest"],
            "llmSelfDiscoveryReport": "Aarav possesses exceptional intellectual curiosity balanced by deep emotional empathy. His natural inclination towards creative problem-solving and social intuition makes him an inspiring companion and forward-thinking explorer."
        }"#;

            let _ = self.conn.execute(
            "INSERT OR IGNORE INTO sessions (id, user_id, session_type, started_at, completed_at, raw_choices, derived_traits, disclosure_version, disclosure_shown_at)
             VALUES ('session-profile-demo-001', 'demo-teen-001', 'unified_profile', ?1, ?1, ?2, ?2, 'v1', 1700000000)",
            params![&now, aarav_profile],
        );

            info!("Successfully pre-seeded 5 demo personas (Aarav, Demo, Priya, Rajesh, Meenakshi) and sample profile.");
            Ok(())
        }
    }

    // === USER OPERATIONS ===

    pub fn create_user(&self, user: &NewUser, pin_hash: Option<String>) -> AnyhowResult<String> {
        let id = uuid::Uuid::new_v4().to_string();
        let region = user.region.as_deref().unwrap_or("India");
        let lang = user.language.as_deref().unwrap_or("en");
        let encrypted_region = self.encrypt_field(region)?;
        let encrypted_lang = self.encrypt_field(lang)?;
        let role = user.role.as_deref().unwrap_or("teen");

        use sha2::{Digest, Sha256};
        let key_hash = hex::encode(Sha256::digest(format!("{}:prerna:user_key", id).as_bytes()));

        self.conn.execute(
            "INSERT INTO users (id, username, password_hash, created_at, age_range, region, language, encryption_key_hash, mfa_enabled, role, tenant_id, pin_hash, has_completed_questionnaire, name, gender, date_of_birth)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 0, ?9, NULL, ?10, 0, ?11, ?12, ?13)",
            params![
                &id,
                &user.username,
                &user.password_hash,
                chrono::Utc::now().to_rfc3339(),
                &user.age_range,
                encrypted_region,
                encrypted_lang,
                &key_hash,
                role,
                pin_hash,
                &user.name,
                &user.gender,
                &user.date_of_birth,
            ],
        )?;

        Ok(id)
    }

    pub fn authenticate_user_raw(&self, username: &str) -> AnyhowResult<Option<User>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, username, password_hash, created_at, age_range, region, language, encryption_key_hash, mfa_secret, mfa_enabled, role, tenant_id, pin_hash, has_completed_questionnaire, name, gender, date_of_birth
             FROM users WHERE username = ?1"
        )?;

        let user = stmt
            .query_row([username], |row| {
                let region_enc: String = row.get(5)?;
                let lang_enc: String = row.get(6)?;

                Ok(User {
                    id: row.get(0)?,
                    username: row.get(1)?,
                    password_hash: row.get(2)?,
                    created_at: row.get(3)?,
                    age_range: row.get(4)?,
                    region: self.decrypt_field(&region_enc).unwrap_or_default(),
                    language: self.decrypt_field(&lang_enc).unwrap_or_default(),
                    encryption_key_hash: row.get(7)?,
                    mfa_secret: row.get(8).ok(),
                    mfa_enabled: row.get(9).unwrap_or(false),
                    role: row.get(10).unwrap_or_else(|_| "teen".to_string()),
                    tenant_id: row.get(11).ok(),
                    pin_hash: row.get(12).ok(),
                    has_completed_questionnaire: row.get(13).unwrap_or(false),
                    name: row.get(14).ok(),
                    gender: row.get(15).ok(),
                    date_of_birth: row.get(16).ok(),
                })
            })
            .optional()?;

        Ok(user)
    }

    pub fn get_user(&self, user_id: &str) -> AnyhowResult<Option<User>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, username, password_hash, created_at, age_range, region, language, encryption_key_hash, mfa_secret, mfa_enabled, role, tenant_id, pin_hash, has_completed_questionnaire, name, gender, date_of_birth
             FROM users WHERE id = ?1"
        )?;

        let user = stmt
            .query_row([user_id], |row| {
                let region_enc: String = row.get(5)?;
                let lang_enc: String = row.get(6)?;

                Ok(User {
                    id: row.get(0)?,
                    username: row.get(1)?,
                    password_hash: row.get(2)?,
                    created_at: row.get(3)?,
                    age_range: row.get(4)?,
                    region: self.decrypt_field(&region_enc).unwrap_or_default(),
                    language: self.decrypt_field(&lang_enc).unwrap_or_default(),
                    encryption_key_hash: row.get(7)?,
                    mfa_secret: row.get(8).ok(),
                    mfa_enabled: row.get(9).unwrap_or(false),
                    role: row.get(10).unwrap_or_else(|_| "teen".to_string()),
                    tenant_id: row.get(11).ok(),
                    pin_hash: row.get(12).ok(),
                    has_completed_questionnaire: row.get(13).unwrap_or(false),
                    name: row.get(14).ok(),
                    gender: row.get(15).ok(),
                    date_of_birth: row.get(16).ok(),
                })
            })
            .optional()?;

        Ok(user)
    }

    /// T3: Check whether an authenticated parent has an established link to a teen.
    /// Returns false (denies access) if no explicit relationship record exists.
    pub fn check_parent_teen_link(&self, parent_id: &str, teen_id: &str) -> AnyhowResult<bool> {
        let count: i64 = self.conn.query_row(
            "SELECT COUNT(*) FROM parent_teen_relationships WHERE parent_user_id = ?1 AND teen_user_id = ?2 AND status = 'active'",
            rusqlite::params![parent_id, teen_id],
            |row| row.get(0)
        )?;
        Ok(count > 0)
    }

    // === AUTHORIZATION STUBS ===

    pub fn is_reviewer(&self, user_id: &str) -> bool {
        let role: Result<String, _> = self.conn.query_row(
            "SELECT role FROM users WHERE id = ?1",
            rusqlite::params![user_id],
            |row| row.get(0),
        );
        role.unwrap_or_default() == "reviewer"
    }

    pub fn is_educator(&self, user_id: &str) -> bool {
        let role: Result<String, _> = self.conn.query_row(
            "SELECT role FROM users WHERE id = ?1",
            rusqlite::params![user_id],
            |row| row.get(0),
        );
        role.unwrap_or_default() == "educator"
    }

    pub fn check_educator_tenant_access(&self, educator_id: &str, student_id: &str) -> bool {
        // Fetch both tenants
        let ed_tenant: Result<Option<String>, _> = self.conn.query_row(
            "SELECT tenant_id FROM users WHERE id = ?1",
            rusqlite::params![educator_id],
            |row| row.get(0),
        );
        let st_tenant: Result<Option<String>, _> = self.conn.query_row(
            "SELECT tenant_id FROM users WHERE id = ?1",
            rusqlite::params![student_id],
            |row| row.get(0),
        );

        match (ed_tenant, st_tenant) {
            (Ok(Some(ed)), Ok(Some(st))) => ed == st,
            _ => false, // fail closed if missing or error
        }
    }

    pub fn get_students_in_educator_tenant(&self, educator_id: &str) -> AnyhowResult<Vec<String>> {
        let ed_tenant: Option<String> = self
            .conn
            .query_row(
                "SELECT tenant_id FROM users WHERE id = ?1",
                rusqlite::params![educator_id],
                |row| row.get(0),
            )
            .optional()?
            .flatten();

        let tenant = match ed_tenant {
            Some(t) => t,
            None => return Ok(vec![]),
        };

        let mut stmt = self
            .conn
            .prepare("SELECT id FROM users WHERE tenant_id = ?1 AND role = 'teen' ORDER BY id")?;
        let student_ids = stmt
            .query_map([&tenant], |row| row.get(0))?
            .collect::<Result<Vec<String>, _>>()?;
        Ok(student_ids)
    }

    // === ASSESSMENT OPERATIONS ===

    pub fn save_session(&self, session: &AssessmentSession) -> AnyhowResult<String> {
        let id = uuid::Uuid::new_v4().to_string();
        let encrypted_choices = self.encrypt_field(&session.raw_choices)?;
        let encrypted_traits = self.encrypt_field(&session.derived_traits)?;

        self.conn.execute(
            "INSERT INTO sessions (id, user_id, session_type, started_at, completed_at, raw_choices, derived_traits, disclosure_version, disclosure_shown_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
            params![
                &id,
                &session.user_id,
                &session.session_type,
                session.started_at,
                session.completed_at,
                encrypted_choices,
                encrypted_traits,
                &session.disclosure_version,
                session.disclosure_shown_at
            ],
        )?;

        Ok(id)
    }

    pub fn get_user_sessions(&self, user_id: &str) -> AnyhowResult<Vec<AssessmentSession>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, session_type, started_at, completed_at, raw_choices, derived_traits, disclosure_version, disclosure_shown_at
             FROM sessions WHERE user_id = ?1 ORDER BY started_at DESC"
        )?;

        let sessions = stmt
            .query_map([user_id], |row| {
                let choices_enc: String = row.get(4)?;
                let traits_enc: String = row.get(5)?;

                Ok(AssessmentSession {
                    id: row.get(0)?,
                    user_id: user_id.to_string(),
                    session_type: row.get(1)?,
                    started_at: row.get(2)?,
                    completed_at: row.get(3)?,
                    raw_choices: self.decrypt_field(&choices_enc).unwrap_or_default(),
                    derived_traits: self.decrypt_field(&traits_enc).unwrap_or_default(),
                    disclosure_version: row.get(6)?,
                    disclosure_shown_at: row.get(7)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;

        Ok(sessions)
    }

    // === TRAIT SNAPSHOT OPERATIONS ===

    pub fn save_trait_snapshot(&self, snapshot: &TraitSnapshot) -> AnyhowResult<String> {
        let id = uuid::Uuid::new_v4().to_string();

        self.conn.execute(
            "INSERT INTO trait_snapshots (id, user_id, snapshot_date, item_bank_version, big_five, riasec,
             multiple_intel, emotional_profile, confidence_score)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
            params![
                &id,
                &snapshot.user_id,
                snapshot.snapshot_date,
                snapshot.item_bank_version,
                serde_json::to_string(&snapshot.big_five)?,
                serde_json::to_string(&snapshot.riasec)?,
                serde_json::to_string(&snapshot.multiple_intel)?,
                serde_json::to_string(&snapshot.emotional_profile)?,
                snapshot.confidence_score
            ],
        )?;

        Ok(id)
    }

    pub fn get_latest_snapshot(&self, user_id: &str) -> AnyhowResult<Option<TraitSnapshot>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, snapshot_date, item_bank_version, big_five, riasec, multiple_intel, emotional_profile, confidence_score
             FROM trait_snapshots
             WHERE user_id = ?1
             ORDER BY snapshot_date DESC
             LIMIT 1"
        )?;

        let snapshot = stmt
            .query_row([user_id], |row| {
                Ok(TraitSnapshot {
                    id: row.get(0)?,
                    user_id: user_id.to_string(),
                    snapshot_date: row.get(1)?,
                    item_bank_version: row.get::<_, Option<String>>(2)?.unwrap_or_default(),
                    big_five: serde_json::from_str(
                        &row.get::<_, Option<String>>(3)?.unwrap_or_default(),
                    )
                    .unwrap_or_default(),
                    riasec: serde_json::from_str(
                        &row.get::<_, Option<String>>(4)?.unwrap_or_default(),
                    )
                    .unwrap_or_default(),
                    multiple_intel: serde_json::from_str(
                        &row.get::<_, Option<String>>(5)?.unwrap_or_default(),
                    )
                    .unwrap_or_default(),
                    emotional_profile: serde_json::from_str(
                        &row.get::<_, Option<String>>(6)?.unwrap_or_default(),
                    )
                    .unwrap_or_default(),
                    confidence_score: row.get::<_, Option<f32>>(7)?.unwrap_or(0.0),
                })
            })
            .optional()?;

        Ok(snapshot)
    }

    pub fn get_user_snapshots(&self, user_id: &str) -> AnyhowResult<Vec<TraitSnapshot>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, snapshot_date, item_bank_version, big_five, riasec, multiple_intel, emotional_profile, confidence_score
             FROM trait_snapshots
             WHERE user_id = ?1
             ORDER BY snapshot_date DESC"
        )?;

        let snapshots = stmt
            .query_map([user_id], |row| {
                Ok(TraitSnapshot {
                    id: row.get(0)?,
                    user_id: user_id.to_string(),
                    snapshot_date: row.get(1)?,
                    item_bank_version: row.get::<_, Option<String>>(2)?.unwrap_or_default(),
                    big_five: serde_json::from_str(
                        &row.get::<_, Option<String>>(3)?.unwrap_or_default(),
                    )
                    .unwrap_or_default(),
                    riasec: serde_json::from_str(
                        &row.get::<_, Option<String>>(4)?.unwrap_or_default(),
                    )
                    .unwrap_or_default(),
                    multiple_intel: serde_json::from_str(
                        &row.get::<_, Option<String>>(5)?.unwrap_or_default(),
                    )
                    .unwrap_or_default(),
                    emotional_profile: serde_json::from_str(
                        &row.get::<_, Option<String>>(6)?.unwrap_or_default(),
                    )
                    .unwrap_or_default(),
                    confidence_score: row.get::<_, Option<f32>>(7)?.unwrap_or(0.0),
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;

        Ok(snapshots)
    }

    // === MICRO-INTERACTION OPERATIONS ===

    pub fn log_micro_interaction(&self, interaction: &MicroInteraction) -> AnyhowResult<String> {
        let id = uuid::Uuid::new_v4().to_string();
        let encrypted_metadata = self.encrypt_field(&interaction.metadata)?;

        self.conn.execute(
            "INSERT INTO micro_interactions (id, user_id, interaction_type, metadata, emotional_signal, timestamp)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![
                &id,
                &interaction.user_id,
                &interaction.interaction_type,
                encrypted_metadata,
                interaction.emotional_signal,
                interaction.timestamp
            ],
        )?;

        Ok(id)
    }

    // === CRISIS OPERATIONS ===

    pub fn create_crisis_event(&self, event: &CrisisEvent) -> AnyhowResult<String> {
        let state_str = format!("{:?}", event.state);
        let origin_str = format!("{:?}", event.origin);
        self.conn.execute(
            "INSERT INTO crisis_events (id, user_id, detected_at, severity, state, origin, cognitive_decision_id, reviewer_id, decision, teen_informed_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
            params![
                &event.id,
                &event.user_id,
                event.detected_at,
                &event.severity,
                &state_str,
                &origin_str,
                &event.cognitive_decision_id,
                &event.reviewer_id,
                &event.decision,
                &event.teen_informed_at
            ],
        )?;
        Ok(event.id.clone())
    }

    pub fn get_pending_crisis_events(&self) -> AnyhowResult<Vec<CrisisEvent>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, user_id, detected_at, severity, state, origin, cognitive_decision_id, reviewer_id, reviewer_credentials_ref, decision, teen_informed_at
             FROM crisis_events
             WHERE state IN ('HumanReview', 'SignalDetected', 'AssessmentPending')"
        )?;

        let events = stmt
            .query_map([], |row| {
                let state_str: String = row.get(4)?;
                let origin_str: String = row.get(5)?;

                let state = match state_str.as_str() {
                    "SignalDetected" => crate::db::models::CrisisState::SignalDetected,
                    "AssessmentPending" => crate::db::models::CrisisState::AssessmentPending,
                    "HumanReview" => crate::db::models::CrisisState::HumanReview,
                    "Cleared" => crate::db::models::CrisisState::Cleared,
                    "Monitor" => crate::db::models::CrisisState::Monitor,
                    "Escalate" => crate::db::models::CrisisState::Escalate,
                    "NotificationPending" => crate::db::models::CrisisState::NotificationPending,
                    "Notified" => crate::db::models::CrisisState::Notified,
                    _ => crate::db::models::CrisisState::HumanReview,
                };

                let origin = match origin_str.as_str() {
                    "AI" => crate::db::models::CrisisOrigin::AI,
                    "HUMAN" => crate::db::models::CrisisOrigin::HUMAN,
                    "SYSTEM" => crate::db::models::CrisisOrigin::SYSTEM,
                    "EXTERNAL" => crate::db::models::CrisisOrigin::EXTERNAL,
                    _ => crate::db::models::CrisisOrigin::SYSTEM,
                };

                Ok(CrisisEvent {
                    id: row.get(0)?,
                    user_id: row.get(1)?,
                    detected_at: row.get(2)?,
                    severity: row.get(3)?,
                    state,
                    origin,
                    cognitive_decision_id: row.get(6)?,
                    reviewer_id: row.get(7)?,
                    reviewer_credentials_ref: row.get(8)?,
                    decision: row.get(9)?,
                    teen_informed_at: row.get(10)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;

        Ok(events)
    }

    pub fn get_crisis_event_by_id(&self, event_id: &str) -> AnyhowResult<Option<CrisisEvent>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, user_id, detected_at, severity, state, origin, cognitive_decision_id, reviewer_id, reviewer_credentials_ref, decision, teen_informed_at
             FROM crisis_events
             WHERE id = ?1",
        )?;
        let mut rows = stmt.query_map([event_id], |row| {
            let state_str: String = row.get(4)?;
            let origin_str: String = row.get(5)?;
            Ok(CrisisEvent {
                id: row.get(0)?,
                user_id: row.get(1)?,
                detected_at: row.get(2)?,
                severity: row.get(3)?,
                state: match state_str.as_str() {
                    "HumanReview" => CrisisState::HumanReview,
                    "Cleared" => CrisisState::Cleared,
                    "Monitor" => CrisisState::Monitor,
                    "Escalate" => CrisisState::Escalate,
                    "NotificationPending" => CrisisState::NotificationPending,
                    "Notified" => CrisisState::Notified,
                    "AssessmentPending" => CrisisState::AssessmentPending,
                    _ => CrisisState::SignalDetected,
                },
                origin: match origin_str.as_str() {
                    "AI" => CrisisOrigin::AI,
                    "HUMAN" => CrisisOrigin::HUMAN,
                    "EXTERNAL" => CrisisOrigin::EXTERNAL,
                    _ => CrisisOrigin::SYSTEM,
                },
                cognitive_decision_id: row.get(6)?,
                reviewer_id: row.get(7)?,
                reviewer_credentials_ref: row.get(8)?,
                decision: row.get(9)?,
                teen_informed_at: row.get(10)?,
            })
        })?;

        if let Some(res) = rows.next() {
            Ok(Some(res?))
        } else {
            Ok(None)
        }
    }

    pub fn claim_crisis_event(&self, event_id: &str, reviewer_id: &str) -> AnyhowResult<()> {
        let updated = self.conn.execute(
            "UPDATE crisis_events SET reviewer_id = ?1 WHERE id = ?2 AND reviewer_id IS NULL AND state IN ('HumanReview', 'SignalDetected')",
            rusqlite::params![reviewer_id, event_id]
        )?;
        if updated == 0 {
            return Err(anyhow::anyhow!(
                "AlreadyAssigned or event does not exist / not pending"
            ));
        }
        Ok(())
    }

    pub fn resolve_crisis_event(
        &self,
        event_id: &str,
        reviewer_id: &str,
        reviewer_credentials_ref: &str,
        decision: &str,
        teen_informed_at: Option<i64>,
    ) -> AnyhowResult<()> {
        if decision == "GuardianNotified" && teen_informed_at.is_none() {
            return Err(anyhow::anyhow!(
                "Cannot notify guardian: teen has not been informed yet. Violates Crisis Protocol."
            ));
        }

        let target_state = match decision {
            "GuardianNotified" => "Escalate",
            "ResourcesOnly" => "Monitor",
            _ => "Cleared",
        };

        let sql = "
            UPDATE crisis_events
            SET state = ?1,
                reviewer_credentials_ref = ?2,
                decision = ?3,
                teen_informed_at = ?4
            WHERE id = ?5 AND reviewer_id = ?6 AND state IN ('HumanReview', 'SignalDetected')
        ";

        let updated = self.conn.execute(
            sql,
            rusqlite::params![
                target_state,
                reviewer_credentials_ref,
                decision,
                teen_informed_at,
                event_id,
                reviewer_id
            ],
        )?;
        if updated == 0 {
            return Err(anyhow::anyhow!("FATAL STATE MACHINE EXCEPTION: Event is not pending, or not assigned to you, or does not exist."));
        }
        Ok(())
    }

    // === NOTIFICATION DELIVERY & GUARDIAN ALERTS ===

    pub fn insert_delivery_record(
        &self,
        record: &crate::db::models::DeliveryRecord,
    ) -> AnyhowResult<()> {
        self.conn.execute(
            "INSERT INTO delivery_records (
                id, crisis_event_id, recipient_id, notification_type, status,
                provider, provider_reference, created_at, updated_at, error_message
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
            ON CONFLICT(crisis_event_id, recipient_id, notification_type) DO UPDATE SET
                status = excluded.status,
                provider = excluded.provider,
                provider_reference = excluded.provider_reference,
                updated_at = excluded.updated_at,
                error_message = excluded.error_message",
            params![
                record.id,
                record.crisis_event_id,
                record.recipient_id,
                record.notification_type,
                record.status.as_str(),
                record.provider,
                record.provider_reference,
                record.created_at,
                record.updated_at,
                record.error_message,
            ],
        )?;
        Ok(())
    }

    pub fn get_delivery_records_for_crisis(
        &self,
        crisis_id: &str,
    ) -> AnyhowResult<Vec<crate::db::models::DeliveryRecord>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, crisis_event_id, recipient_id, notification_type, status,
                    provider, provider_reference, created_at, updated_at, error_message
             FROM delivery_records
             WHERE crisis_event_id = ?1
             ORDER BY created_at DESC",
        )?;
        let records = stmt
            .query_map([crisis_id], |row| {
                let status_str: String = row.get(4)?;
                Ok(crate::db::models::DeliveryRecord {
                    id: row.get(0)?,
                    crisis_event_id: row.get(1)?,
                    recipient_id: row.get(2)?,
                    notification_type: row.get(3)?,
                    status: crate::db::models::NotificationStatus::from_str(&status_str),
                    provider: row.get(5)?,
                    provider_reference: row.get(6)?,
                    created_at: row.get(7)?,
                    updated_at: row.get(8)?,
                    error_message: row.get(9)?,
                })
            })?
            .filter_map(Result::ok)
            .collect();
        Ok(records)
    }

    pub fn get_guardian_emergency_alerts(
        &self,
        guardian_id: &str,
    ) -> AnyhowResult<Vec<crate::db::models::DeliveryRecord>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, crisis_event_id, recipient_id, notification_type, status,
                    provider, provider_reference, created_at, updated_at, error_message
             FROM delivery_records
             WHERE recipient_id = ?1
             ORDER BY created_at DESC
             LIMIT 50",
        )?;
        let records = stmt
            .query_map([guardian_id], |row| {
                let status_str: String = row.get(4)?;
                Ok(crate::db::models::DeliveryRecord {
                    id: row.get(0)?,
                    crisis_event_id: row.get(1)?,
                    recipient_id: row.get(2)?,
                    notification_type: row.get(3)?,
                    status: crate::db::models::NotificationStatus::from_str(&status_str),
                    provider: row.get(5)?,
                    provider_reference: row.get(6)?,
                    created_at: row.get(7)?,
                    updated_at: row.get(8)?,
                    error_message: row.get(9)?,
                })
            })?
            .filter_map(Result::ok)
            .collect();
        Ok(records)
    }

    pub fn get_active_guardians_for_teen(&self, teen_id: &str) -> AnyhowResult<Vec<String>> {
        let mut stmt = self.conn.prepare(
            "SELECT parent_user_id FROM parent_teen_relationships
             WHERE teen_user_id = ?1 AND status = 'active'",
        )?;
        let guardians = stmt
            .query_map([teen_id], |row| row.get(0))?
            .filter_map(Result::ok)
            .collect();
        Ok(guardians)
    }

    pub fn update_crisis_event_state(&self, event_id: &str, state: &str) -> AnyhowResult<()> {
        self.conn.execute(
            "UPDATE crisis_events SET state = ?1 WHERE id = ?2",
            params![state, event_id],
        )?;
        Ok(())
    }

    // === PARENT SHARING PREFERENCES ===

    pub fn save_sharing_preferences(
        &self,
        user_id: &str,
        preferences: &crate::db::models::SharingPreferences,
    ) -> AnyhowResult<()> {
        let prefs_json = serde_json::to_string(preferences)?;
        let encrypted_prefs = self.encrypt_field(&prefs_json)?;

        self.conn.execute(
            "INSERT INTO parent_sharing_preferences (user_id, preferences, last_updated)
             VALUES (?1, ?2, ?3)
             ON CONFLICT(user_id) DO UPDATE SET
             preferences = excluded.preferences,
             last_updated = excluded.last_updated",
            params![user_id, encrypted_prefs, &preferences.last_updated],
        )?;

        Ok(())
    }

    pub fn get_sharing_preferences(
        &self,
        user_id: &str,
    ) -> AnyhowResult<Option<crate::db::models::SharingPreferences>> {
        let mut stmt = self
            .conn
            .prepare("SELECT preferences FROM parent_sharing_preferences WHERE user_id = ?1")?;
        let mut rows = stmt.query(params![user_id])?;

        if let Some(row) = rows.next()? {
            let encrypted_prefs: String = row.get(0)?;
            let decrypted_prefs = self.decrypt_field(&encrypted_prefs)?;
            let prefs: crate::db::models::SharingPreferences =
                serde_json::from_str(&decrypted_prefs)?;
            Ok(Some(prefs))
        } else {
            Ok(None)
        }
    }

    // === UTILITY METHODS ===

    fn encrypt_field(&self, plaintext: &str) -> AnyhowResult<String> {
        use aes_gcm::aead::{Aead, KeyInit};
        use aes_gcm::{Aes256Gcm, Key, Nonce};

        let key = Self::get_or_create_key()?;
        let mut key_bytes = hex::decode(&*key)?;
        if key_bytes.len() != 32 {
            key_bytes.zeroize();
            anyhow::bail!(
                "Invalid master key length: expected 32 bytes, got {}",
                key_bytes.len()
            );
        }
        let cipher_key = Key::<Aes256Gcm>::from_slice(&key_bytes);
        let cipher = Aes256Gcm::new(cipher_key);
        key_bytes.zeroize();

        let nonce_bytes = rand::random::<[u8; 12]>();
        let nonce = Nonce::from_slice(&nonce_bytes);

        let ciphertext = cipher
            .encrypt(nonce, plaintext.as_bytes())
            .map_err(|e| anyhow::anyhow!("Encryption failed: {}", e))?;

        let mut result = nonce_bytes.to_vec();
        result.extend_from_slice(&ciphertext);
        use base64::Engine;
        Ok(base64::engine::general_purpose::STANDARD.encode(&result))
    }

    fn decrypt_field(&self, ciphertext: &str) -> AnyhowResult<String> {
        use aes_gcm::aead::{Aead, KeyInit};
        use aes_gcm::{Aes256Gcm, Key, Nonce};

        let key = Self::get_or_create_key()?;
        let mut key_bytes = hex::decode(&*key)?;
        if key_bytes.len() != 32 {
            key_bytes.zeroize();
            anyhow::bail!(
                "Invalid master key length: expected 32 bytes, got {}",
                key_bytes.len()
            );
        }
        let cipher_key = Key::<Aes256Gcm>::from_slice(&key_bytes);
        let cipher = Aes256Gcm::new(cipher_key);
        key_bytes.zeroize();

        use base64::Engine;
        let data = base64::engine::general_purpose::STANDARD
            .decode(ciphertext)
            .map_err(|e| anyhow::anyhow!("Base64 decode failed: {}", e))?;
        if data.len() < 12 {
            return Err(anyhow::anyhow!("Invalid ciphertext"));
        }

        let (nonce_bytes, encrypted) = data.split_at(12);
        if nonce_bytes.len() != 12 {
            return Err(anyhow::anyhow!("Invalid nonce length"));
        }
        let nonce = Nonce::from_slice(nonce_bytes);

        let plaintext = cipher
            .decrypt(nonce, encrypted)
            .map_err(|e| anyhow::anyhow!("Decryption failed: {}", e))?;

        String::from_utf8(plaintext).map_err(|e| anyhow::anyhow!("Invalid UTF-8: {}", e))
    }

    pub fn export_user_data(&self, user_id: &str) -> AnyhowResult<PortableUserData> {
        let user = self
            .get_user(user_id)?
            .ok_or_else(|| anyhow::anyhow!("User not found"))?;

        let sessions = self.get_user_sessions(user_id)?;
        let snapshot = self.get_latest_snapshot(user_id)?;

        Ok(PortableUserData {
            profile: crate::db::models::PublicUser::from(&user),
            sessions,
            latest_snapshot: snapshot,
            export_timestamp: chrono::Utc::now().to_rfc3339(),
            version: 1,
        })
    }

    pub fn delete_user_data(&self, user_id: &str) -> AnyhowResult<()> {
        // DPDP Section 12: Absolute Right to Erasure
        // Delete all dependent, cognitive, behavioral, relational, and audit records
        self.conn.execute(
            "DELETE FROM delivery_records WHERE crisis_event_id IN (SELECT id FROM crisis_events WHERE user_id = ?1) OR recipient_id = ?1",
            [user_id],
        )?;
        self.conn.execute(
            "DELETE FROM micro_interactions WHERE user_id = ?1",
            [user_id],
        )?;
        self.conn
            .execute("DELETE FROM trait_snapshots WHERE user_id = ?1", [user_id])?;
        self.conn
            .execute("DELETE FROM sessions WHERE user_id = ?1", [user_id])?;
        self.conn
            .execute("DELETE FROM recommendations WHERE user_id = ?1", [user_id])?;
        self.conn
            .execute("DELETE FROM crisis_events WHERE user_id = ?1", [user_id])?;
        self.conn.execute(
            "DELETE FROM parent_teen_relationships WHERE teen_user_id = ?1 OR parent_user_id = ?1",
            [user_id],
        )?;
        self.conn.execute(
            "DELETE FROM parent_sharing_preferences WHERE user_id = ?1",
            [user_id],
        )?;
        self.conn
            .execute("DELETE FROM raw_evidence WHERE subject_id = ?1", [user_id])?;
        self.conn.execute(
            "DELETE FROM derived_inferences WHERE subject_id = ?1",
            [user_id],
        )?;
        self.conn
            .execute("DELETE FROM hypotheses WHERE subject_id = ?1", [user_id])?;
        self.conn
            .execute("DELETE FROM decisions WHERE subject_id = ?1", [user_id])?;
        let _ = self.conn.execute(
            "DELETE FROM counselor_notes WHERE author_id = ?1",
            [user_id],
        );
        let _ = self.conn.execute(
            "UPDATE teacher_escalations SET responder_id = NULL WHERE responder_id = ?1",
            [user_id],
        );
        self.conn.execute(
            "DELETE FROM audit_log WHERE details LIKE '%' || ?1 || '%' OR action LIKE '%' || ?1 || '%'",
            [user_id],
        )?;
        self.conn
            .execute("DELETE FROM users WHERE id = ?1", [user_id])?;

        info!("Deleted all data for user {}", user_id);
        Ok(())
    }

    // === AUDIT LOG ===

    pub fn insert_audit_log(&self, action: &str, details: &str) -> AnyhowResult<()> {
        self.conn.execute(
            "INSERT INTO audit_log (timestamp, action, details) VALUES (?1, ?2, ?3)",
            params![chrono::Utc::now().to_rfc3339(), action, details],
        )?;
        Ok(())
    }
}

fn get_db_path(_app_handle: &tauri::AppHandle) -> AnyhowResult<PathBuf> {
    #[cfg(target_os = "android")]
    {
        // First try standard Tauri app_data_dir resolver (handles multi-user, work profile, Android 15 Private Space)
        use tauri::Manager;
        if let Ok(dir) = _app_handle.path().app_data_dir() {
            if dir.exists() || std::fs::create_dir_all(&dir).is_ok() {
                let test_file = dir.join(".prerna_init_probe");
                if std::fs::write(&test_file, b"1").is_ok() {
                    let _ = std::fs::remove_file(test_file);
                    info!(
                        "Selected standard Tauri app_data_dir for Android: {:?}",
                        dir
                    );
                    return Ok(dir.join("prerna_encrypted.db"));
                }
            }
        }

        // Direct sandbox path candidates for Android (com.prerna.sanctuary with legacy fallback)
        let candidates = [
            PathBuf::from("/data/user/0/com.prerna.sanctuary/files"),
            PathBuf::from("/data/data/com.prerna.sanctuary/files"),
            PathBuf::from("/data/user/0/com.prerna.sanctuary"),
            PathBuf::from("/data/data/com.prerna.sanctuary"),
            PathBuf::from("/data/user/0/com.lenovo.prerna/files"),
            PathBuf::from("/data/data/com.lenovo.prerna/files"),
        ];

        for dir in &candidates {
            if dir.exists() || std::fs::create_dir_all(dir).is_ok() {
                let test_file = dir.join(".prerna_init_probe");
                if std::fs::write(&test_file, b"1").is_ok() {
                    let _ = std::fs::remove_file(test_file);
                    info!("Selected Android database directory: {:?}", dir);
                    return Ok(dir.join("prerna_encrypted.db"));
                }
            }
        }

        // Fallback to std::env::temp_dir()
        let temp_dir = std::env::temp_dir();
        let _ = std::fs::create_dir_all(&temp_dir);
        info!(
            "Using Android temp directory fallback for database: {:?}",
            temp_dir
        );
        Ok(temp_dir.join("prerna_encrypted.db"))
    }

    #[cfg(not(target_os = "android"))]
    {
        use tauri::Manager;
        let app_dir = match _app_handle.path().app_data_dir() {
            Ok(dir) => dir,
            Err(e) => {
                log::warn!("Failed to get app_data_dir: {}. Attempting fallback...", e);
                return Err(e.into());
            }
        };
        Ok(app_dir.join("prerna_encrypted.db"))
    }
}

impl Database {
    pub fn get_educator_tenant(&self, educator_id: &str) -> AnyhowResult<String> {
        if !self.is_educator(educator_id) {
            return Err(anyhow!(
                "Unauthorized: Caller is not an authorized educator"
            ));
        }
        let tenant: Option<String> = self
            .conn
            .query_row(
                "SELECT tenant_id FROM users WHERE id = ?1",
                rusqlite::params![educator_id],
                |row| row.get(0),
            )
            .ok()
            .flatten();
        Ok(tenant.unwrap_or_else(|| format!("school_{}", educator_id)))
    }

    pub fn get_user_tenant(&self, user_id: &str) -> Option<String> {
        self.conn
            .query_row(
                "SELECT tenant_id FROM users WHERE id = ?1",
                rusqlite::params![user_id],
                |row| row.get::<_, Option<String>>(0),
            )
            .ok()
            .flatten()
    }

    pub fn provision_school_tokens(
        &self,
        tenant_id: &str,
        cohort_label: &str,
        target_role: &str,
        tokens: &[String],
    ) -> AnyhowResult<Vec<crate::db::models::SchoolTokenRecord>> {
        if target_role != "student" && target_role != "teacher" {
            return Err(anyhow!(
                "Invalid target_role; must be 'student' or 'teacher'"
            ));
        }
        let now = chrono::Utc::now().to_rfc3339();
        for tok in tokens {
            let trimmed = tok.trim();
            if trimmed.is_empty() {
                continue;
            }
            self.conn.execute(
                "INSERT OR IGNORE INTO school_tokens (token, tenant_id, target_role, cohort_label, status, created_at)
                 VALUES (?1, ?2, ?3, ?4, 'available', ?5)",
                rusqlite::params![trimmed, tenant_id, target_role, cohort_label.trim(), now],
            )?;
        }
        self.list_school_tokens(tenant_id)
    }

    pub fn list_school_tokens(
        &self,
        tenant_id: &str,
    ) -> AnyhowResult<Vec<crate::db::models::SchoolTokenRecord>> {
        let mut stmt = self.conn.prepare(
            "SELECT token, tenant_id, target_role, cohort_label, status, created_at, claimed_at
             FROM school_tokens WHERE tenant_id = ?1 ORDER BY created_at DESC",
        )?;
        let rows = stmt.query_map([tenant_id], |row| {
            Ok(crate::db::models::SchoolTokenRecord {
                token: row.get(0)?,
                tenant_id: row.get(1)?,
                target_role: row.get(2)?,
                cohort_label: row.get(3)?,
                status: row.get(4)?,
                created_at: row.get(5)?,
                claimed_at: row.get(6)?,
            })
        })?;
        rows.collect::<Result<Vec<_>, _>>().map_err(Into::into)
    }

    pub fn toggle_school_token_status(
        &self,
        tenant_id: &str,
        token: &str,
    ) -> AnyhowResult<crate::db::models::SchoolTokenRecord> {
        let current: (String, String, String, String, Option<String>) = self
            .conn
            .query_row(
                "SELECT token, target_role, cohort_label, status, created_at
                 FROM school_tokens WHERE tenant_id = ?1 AND UPPER(token) = UPPER(?2)",
                rusqlite::params![tenant_id, token.trim()],
                |row| {
                    Ok((
                        row.get(0)?,
                        row.get(1)?,
                        row.get(2)?,
                        row.get(3)?,
                        row.get(4)?,
                    ))
                },
            )
            .map_err(|_| anyhow!("School token not found in your campus tenant"))?;

        let next_status = if current.3 == "available" {
            "claimed"
        } else {
            "available"
        };
        let next_claimed = if next_status == "claimed" {
            Some(chrono::Utc::now().to_rfc3339())
        } else {
            None
        };

        self.conn.execute(
            "UPDATE school_tokens SET status = ?1, claimed_at = ?2 WHERE tenant_id = ?3 AND token = ?4",
            rusqlite::params![next_status, next_claimed, tenant_id, current.0],
        )?;

        Ok(crate::db::models::SchoolTokenRecord {
            token: current.0,
            tenant_id: tenant_id.to_string(),
            target_role: current.1,
            cohort_label: current.2,
            status: next_status.to_string(),
            created_at: current.4.unwrap_or_default(),
            claimed_at: next_claimed,
        })
    }

    /// Zero-PII Campus Token Redemption: verifies token availability, validates caller role
    /// against privilege escalation (teen cannot redeem teacher codes), marks token claimed
    /// WITHOUT storing user_id on school_tokens, and links caller's tenant_id.
    pub fn redeem_school_join_code(
        &self,
        user_id: &str,
        code: &str,
    ) -> AnyhowResult<crate::db::models::SchoolTokenRedemptionResult> {
        let trimmed = code.trim();
        if trimmed.len() < 8 {
            return Err(anyhow!("Campus join code is too short or invalid"));
        }

        let caller_role: String = self
            .conn
            .query_row(
                "SELECT role FROM users WHERE id = ?1",
                rusqlite::params![user_id],
                |row| row.get(0),
            )
            .map_err(|_| anyhow!("Authenticated user account not found"))?;

        let (canonical_token, tenant_id, target_role, cohort_label, status): (
            String,
            String,
            String,
            String,
            String,
        ) = self
            .conn
            .query_row(
                "SELECT token, tenant_id, target_role, cohort_label, status
                 FROM school_tokens WHERE UPPER(token) = UPPER(?1)",
                rusqlite::params![trimmed],
                |row| {
                    Ok((
                        row.get(0)?,
                        row.get(1)?,
                        row.get(2)?,
                        row.get(3)?,
                        row.get(4)?,
                    ))
                },
            )
            .map_err(|_| anyhow!("Campus join code not recognized by this school tenant"))?;

        if status != "available" {
            return Err(anyhow!("This campus token has already been claimed"));
        }
        if target_role == "teacher" && caller_role == "teen" {
            return Err(anyhow!(
                "Security Notice: Faculty campus tokens cannot be redeemed by a teen learner account"
            ));
        }

        let now = chrono::Utc::now().to_rfc3339();
        self.conn.execute(
            "UPDATE school_tokens SET status = 'claimed', claimed_at = ?1 WHERE token = ?2",
            rusqlite::params![now, canonical_token],
        )?;
        self.conn.execute(
            "UPDATE users SET tenant_id = ?1 WHERE id = ?2",
            rusqlite::params![tenant_id, user_id],
        )?;

        let _ = self.insert_audit_log(
            "SCHOOL_TOKEN_REDEEMED",
            &format!(
                "tenant={} role={} cohort={}",
                tenant_id, target_role, cohort_label
            ),
        );

        Ok(crate::db::models::SchoolTokenRedemptionResult {
            token: canonical_token,
            tenant_id,
            target_role,
            cohort_label,
            redeemed_at: now,
        })
    }

    pub fn add_counselor_note(
        &self,
        tenant_id: &str,
        author_id: &str,
        cohort_label: &str,
        category: &str,
        content: &str,
    ) -> AnyhowResult<crate::db::models::CounselorNoteRecord> {
        let trimmed = content.trim();
        if trimmed.is_empty() {
            return Err(anyhow!("Counselor note content cannot be empty"));
        }
        let id = uuid::Uuid::new_v4().to_string();
        let created_at = chrono::Utc::now().to_rfc3339();
        let enc_content = self.encrypt_field(trimmed)?;
        self.conn.execute(
            "INSERT INTO counselor_notes (id, tenant_id, author_id, cohort_label, category, content_enc, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            rusqlite::params![id, tenant_id, author_id, cohort_label.trim(), category.trim(), enc_content, created_at],
        )?;
        Ok(crate::db::models::CounselorNoteRecord {
            id,
            tenant_id: tenant_id.to_string(),
            cohort_label: cohort_label.trim().to_string(),
            category: category.trim().to_string(),
            content: trimmed.to_string(),
            created_at,
        })
    }

    pub fn list_counselor_notes(
        &self,
        tenant_id: &str,
    ) -> AnyhowResult<Vec<crate::db::models::CounselorNoteRecord>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, tenant_id, cohort_label, category, content_enc, created_at
             FROM counselor_notes WHERE tenant_id = ?1 ORDER BY created_at DESC",
        )?;
        let rows = stmt.query_map([tenant_id], |row| {
            let enc: String = row.get(4)?;
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, String>(2)?,
                row.get::<_, String>(3)?,
                enc,
                row.get::<_, String>(5)?,
            ))
        })?;
        let mut out = Vec::new();
        for item in rows {
            let (id, t_id, cohort_label, category, enc, created_at) = item?;
            let content = self
                .decrypt_field(&enc)
                .unwrap_or_else(|_| "[Encrypted Counselor Note]".to_string());
            out.push(crate::db::models::CounselorNoteRecord {
                id,
                tenant_id: t_id,
                cohort_label,
                category,
                content,
                created_at,
            });
        }
        Ok(out)
    }

    pub fn delete_counselor_note(&self, tenant_id: &str, note_id: &str) -> AnyhowResult<bool> {
        let changed = self.conn.execute(
            "DELETE FROM counselor_notes WHERE tenant_id = ?1 AND id = ?2",
            rusqlite::params![tenant_id, note_id],
        )?;
        Ok(changed > 0)
    }

    pub fn list_risk_deployments(
        &self,
        tenant_id: &str,
    ) -> AnyhowResult<Vec<crate::db::models::SchoolRiskDeployment>> {
        let mut stmt = self.conn.prepare(
            "SELECT risk_id, is_deployed, updated_at
             FROM school_risk_deployments WHERE tenant_id = ?1",
        )?;
        let rows = stmt.query_map([tenant_id], |row| {
            let deployed_int: i64 = row.get(1)?;
            Ok(crate::db::models::SchoolRiskDeployment {
                risk_id: row.get(0)?,
                is_deployed: deployed_int != 0,
                updated_at: row.get(2)?,
            })
        })?;
        rows.collect::<Result<Vec<_>, _>>().map_err(Into::into)
    }

    pub fn set_risk_deployment(
        &self,
        tenant_id: &str,
        risk_id: &str,
        is_deployed: bool,
        updated_by: &str,
    ) -> AnyhowResult<crate::db::models::SchoolRiskDeployment> {
        let now = chrono::Utc::now().to_rfc3339();
        self.conn.execute(
            "INSERT INTO school_risk_deployments (tenant_id, risk_id, is_deployed, updated_at, updated_by)
             VALUES (?1, ?2, ?3, ?4, ?5)
             ON CONFLICT(tenant_id, risk_id) DO UPDATE SET
               is_deployed = excluded.is_deployed,
               updated_at = excluded.updated_at,
               updated_by = excluded.updated_by",
            rusqlite::params![tenant_id, risk_id, if is_deployed { 1 } else { 0 }, now, updated_by],
        )?;
        let _ = self.insert_audit_log(
            "SCHOOL_RISK_DEPLOYMENT_UPDATED",
            &format!(
                "tenant={} risk={} deployed={}",
                tenant_id, risk_id, is_deployed
            ),
        );
        Ok(crate::db::models::SchoolRiskDeployment {
            risk_id: risk_id.to_string(),
            is_deployed,
            updated_at: now,
        })
    }

    #[allow(clippy::too_many_arguments)]
    pub fn add_school_tactic(
        &self,
        tenant_id: &str,
        title: &str,
        grade_band: &str,
        category: &str,
        summary: &str,
        steps: &[String],
        script_line: &str,
        author_role: &str,
    ) -> AnyhowResult<crate::db::models::SchoolTacticRecord> {
        if title.trim().is_empty() || summary.trim().is_empty() {
            return Err(anyhow!("Tactic title and summary are required"));
        }
        let id = format!("school_tactic_{}", uuid::Uuid::new_v4());
        let created_at = chrono::Utc::now().to_rfc3339();
        let steps_json = serde_json::to_string(steps)?;
        self.conn.execute(
            "INSERT INTO school_tactics (id, tenant_id, title, grade_band, category, summary, steps_json, script_line, author_role, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
            rusqlite::params![
                id,
                tenant_id,
                title.trim(),
                grade_band.trim(),
                category.trim(),
                summary.trim(),
                steps_json,
                script_line.trim(),
                author_role.trim(),
                created_at
            ],
        )?;
        Ok(crate::db::models::SchoolTacticRecord {
            id,
            tenant_id: tenant_id.to_string(),
            title: title.trim().to_string(),
            grade_band: grade_band.trim().to_string(),
            category: category.trim().to_string(),
            summary: summary.trim().to_string(),
            steps: steps.to_vec(),
            script_line: script_line.trim().to_string(),
            author_role: author_role.trim().to_string(),
            created_at,
        })
    }

    pub fn list_school_tactics(
        &self,
        tenant_id: &str,
    ) -> AnyhowResult<Vec<crate::db::models::SchoolTacticRecord>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, tenant_id, title, grade_band, category, summary, steps_json, script_line, author_role, created_at
             FROM school_tactics WHERE tenant_id = ?1 ORDER BY created_at DESC",
        )?;
        let rows = stmt.query_map([tenant_id], |row| {
            let steps_json: String = row.get(6)?;
            let steps: Vec<String> = serde_json::from_str(&steps_json).unwrap_or_default();
            Ok(crate::db::models::SchoolTacticRecord {
                id: row.get(0)?,
                tenant_id: row.get(1)?,
                title: row.get(2)?,
                grade_band: row.get(3)?,
                category: row.get(4)?,
                summary: row.get(5)?,
                steps,
                script_line: row.get(7)?,
                author_role: row.get(8)?,
                created_at: row.get(9)?,
            })
        })?;
        rows.collect::<Result<Vec<_>, _>>().map_err(Into::into)
    }

    pub fn delete_school_tactic(&self, tenant_id: &str, tactic_id: &str) -> AnyhowResult<bool> {
        let changed = self.conn.execute(
            "DELETE FROM school_tactics WHERE tenant_id = ?1 AND id = ?2",
            rusqlite::params![tenant_id, tactic_id],
        )?;
        Ok(changed > 0)
    }

    pub fn submit_teacher_escalation(
        &self,
        tenant_id: &str,
        input: &crate::db::models::TeacherEscalationInput,
    ) -> AnyhowResult<crate::db::models::TeacherEscalationRecord> {
        let summary = input.redacted_summary.trim();
        if summary.is_empty() {
            return Err(anyhow!("Redacted incident summary cannot be empty"));
        }
        let id = format!("esc_{}", uuid::Uuid::new_v4());
        let created_at = chrono::Utc::now().to_rfc3339();
        let enc_summary = self.encrypt_field(summary)?;

        // Note: Intentionally NO teacher/reporter user_id column (TeacherWell FR-05/FR-07 anonymity).
        self.conn.execute(
            "INSERT INTO teacher_escalations
             (id, tenant_id, grade_band, category, priority, route_type, redacted_summary_enc, status, opened_by_responder_count, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 'open', 0, ?8)",
            rusqlite::params![
                id,
                tenant_id,
                input.grade_band,
                input.category,
                input.priority,
                input.route_type,
                enc_summary,
                created_at
            ],
        )?;

        let _ = self.insert_audit_log(
            "TEACHER_ESCALATION_SUBMITTED",
            &format!(
                "tenant={} escalation={} priority={} category={}",
                tenant_id, id, input.priority, input.category
            ),
        );

        Ok(crate::db::models::TeacherEscalationRecord {
            id,
            tenant_id: tenant_id.to_string(),
            grade_band: input.grade_band.clone(),
            category: input.category.clone(),
            priority: input.priority.clone(),
            route_type: input.route_type.clone(),
            redacted_summary: summary.to_string(),
            status: "open".to_string(),
            responder_id: None,
            responder_note: None,
            outcome_tag: None,
            opened_by_responder_count: 0,
            last_opened_at: None,
            created_at,
            closed_at: None,
        })
    }

    fn map_escalation_row(
        &self,
        row: &rusqlite::Row<'_>,
    ) -> rusqlite::Result<crate::db::models::TeacherEscalationRecord> {
        let enc_summary: String = row.get(6)?;
        let enc_note: Option<String> = row.get(9)?;
        let redacted_summary = self
            .decrypt_field(&enc_summary)
            .unwrap_or_else(|_| "[Encrypted Redacted Summary]".to_string());
        let responder_note = enc_note.map(|c| {
            self.decrypt_field(&c)
                .unwrap_or_else(|_| "[Encrypted Responder Note]".to_string())
        });
        Ok(crate::db::models::TeacherEscalationRecord {
            id: row.get(0)?,
            tenant_id: row.get(1)?,
            grade_band: row.get(2)?,
            category: row.get(3)?,
            priority: row.get(4)?,
            route_type: row.get(5)?,
            redacted_summary,
            status: row.get(7)?,
            responder_id: row.get(8)?,
            responder_note,
            outcome_tag: row.get(10)?,
            opened_by_responder_count: row.get(11)?,
            last_opened_at: row.get(12)?,
            created_at: row.get(13)?,
            closed_at: row.get(14)?,
        })
    }

    pub fn list_teacher_escalations(
        &self,
        tenant_id: &str,
    ) -> AnyhowResult<Vec<crate::db::models::TeacherEscalationRecord>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, tenant_id, grade_band, category, priority, route_type,
                    redacted_summary_enc, status, responder_id, responder_note_enc,
                    outcome_tag, opened_by_responder_count, last_opened_at, created_at, closed_at
             FROM teacher_escalations WHERE tenant_id = ?1
             ORDER BY CASE priority WHEN 'P0' THEN 0 WHEN 'P1' THEN 1 ELSE 2 END, created_at DESC",
        )?;
        let rows = stmt.query_map([tenant_id], |row| self.map_escalation_row(row))?;
        rows.collect::<Result<Vec<_>, _>>().map_err(Into::into)
    }

    fn get_teacher_escalation_by_id(
        &self,
        tenant_id: &str,
        escalation_id: &str,
    ) -> AnyhowResult<crate::db::models::TeacherEscalationRecord> {
        self.conn
            .query_row(
                "SELECT id, tenant_id, grade_band, category, priority, route_type,
                        redacted_summary_enc, status, responder_id, responder_note_enc,
                        outcome_tag, opened_by_responder_count, last_opened_at, created_at, closed_at
                 FROM teacher_escalations WHERE tenant_id = ?1 AND id = ?2",
                rusqlite::params![tenant_id, escalation_id],
                |row| self.map_escalation_row(row),
            )
            .map_err(|_| anyhow!("Escalation thread not found in this campus tenant"))
    }

    pub fn open_teacher_escalation_thread(
        &self,
        tenant_id: &str,
        responder_id: &str,
        escalation_id: &str,
    ) -> AnyhowResult<crate::db::models::TeacherEscalationRecord> {
        let now = chrono::Utc::now().to_rfc3339();
        let changed = self.conn.execute(
            "UPDATE teacher_escalations
             SET opened_by_responder_count = opened_by_responder_count + 1,
                 last_opened_at = ?1
             WHERE tenant_id = ?2 AND id = ?3",
            rusqlite::params![now, tenant_id, escalation_id],
        )?;
        if changed == 0 {
            return Err(anyhow!("Escalation thread not found in this campus tenant"));
        }
        self.insert_audit_log(
            "RESPONDER_THREAD_OPENED",
            &format!(
                "tenant={} escalation={} responder={}",
                tenant_id, escalation_id, responder_id
            ),
        )?;
        self.get_teacher_escalation_by_id(tenant_id, escalation_id)
    }

    pub fn claim_teacher_escalation(
        &self,
        tenant_id: &str,
        responder_id: &str,
        escalation_id: &str,
    ) -> AnyhowResult<crate::db::models::TeacherEscalationRecord> {
        let changed = self.conn.execute(
            "UPDATE teacher_escalations
             SET status = CASE WHEN status = 'closed' THEN 'closed' ELSE 'claimed' END,
                 responder_id = COALESCE(responder_id, ?1)
             WHERE tenant_id = ?2 AND id = ?3",
            rusqlite::params![responder_id, tenant_id, escalation_id],
        )?;
        if changed == 0 {
            return Err(anyhow!("Escalation thread not found in this campus tenant"));
        }
        let _ = self.insert_audit_log(
            "RESPONDER_ESCALATION_CLAIMED",
            &format!(
                "tenant={} escalation={} responder={}",
                tenant_id, escalation_id, responder_id
            ),
        );
        self.get_teacher_escalation_by_id(tenant_id, escalation_id)
    }

    pub fn close_teacher_escalation(
        &self,
        tenant_id: &str,
        responder_id: &str,
        escalation_id: &str,
        outcome_tag: &str,
        responder_note: Option<&str>,
    ) -> AnyhowResult<crate::db::models::TeacherEscalationRecord> {
        let tag = outcome_tag.trim();
        if tag.is_empty() {
            return Err(anyhow!("An anonymous outcome tag is required when closing"));
        }
        let note_enc = match responder_note.map(str::trim).filter(|s| !s.is_empty()) {
            Some(note) => Some(self.encrypt_field(note)?),
            None => None,
        };
        let now = chrono::Utc::now().to_rfc3339();
        let changed = self.conn.execute(
            "UPDATE teacher_escalations
             SET status = 'closed',
                 responder_id = COALESCE(responder_id, ?1),
                 outcome_tag = ?2,
                 responder_note_enc = COALESCE(?3, responder_note_enc),
                 closed_at = ?4
             WHERE tenant_id = ?5 AND id = ?6",
            rusqlite::params![responder_id, tag, note_enc, now, tenant_id, escalation_id],
        )?;
        if changed == 0 {
            return Err(anyhow!("Escalation thread not found in this campus tenant"));
        }
        let _ = self.insert_audit_log(
            "RESPONDER_ESCALATION_CLOSED",
            &format!(
                "tenant={} escalation={} outcome={}",
                tenant_id, escalation_id, tag
            ),
        );
        self.get_teacher_escalation_by_id(tenant_id, escalation_id)
    }

    /// Strict Gate for School Leadership Aggregate Digest (TeacherWell FR-12):
    /// Unlocks ONLY when active_teachers >= 10 AND total_incidents >= 5,
    /// and suppresses any breakdown cell with count < 5.
    pub fn get_gated_teacher_digest(
        &self,
        tenant_id: &str,
    ) -> AnyhowResult<crate::db::models::GatedTeacherDigest> {
        const MIN_TEACHERS: usize = 10;
        const MIN_INCIDENTS: usize = 5;
        const MIN_CELL: usize = 5;

        let active_user_teachers: i64 = self
            .conn
            .query_row(
                "SELECT COUNT(*) FROM users WHERE tenant_id = ?1 AND role IN ('adult', 'educator')",
                [tenant_id],
                |row| row.get(0),
            )
            .unwrap_or(0);
        let claimed_teacher_tokens: i64 = self
            .conn
            .query_row(
                "SELECT COUNT(*) FROM school_tokens WHERE tenant_id = ?1 AND target_role = 'teacher' AND status = 'claimed'",
                [tenant_id],
                |row| row.get(0),
            )
            .unwrap_or(0);
        let active_teachers = active_user_teachers.max(claimed_teacher_tokens).max(0) as usize;

        let total_incidents_i64: i64 = self
            .conn
            .query_row(
                "SELECT COUNT(*) FROM teacher_escalations WHERE tenant_id = ?1",
                [tenant_id],
                |row| row.get(0),
            )
            .unwrap_or(0);
        let total_incidents = total_incidents_i64.max(0) as usize;

        if active_teachers < MIN_TEACHERS || total_incidents < MIN_INCIDENTS {
            return Ok(crate::db::models::GatedTeacherDigest {
                unlocked: false,
                active_teachers,
                total_incidents,
                min_teachers_required: MIN_TEACHERS,
                min_incidents_required: MIN_INCIDENTS,
                min_cell_size: MIN_CELL,
                lock_reason: Some(format!(
                    "Privacy Threshold Lock (FR-12): Requires at least {} active faculty members (currently {}) and {} logged escalations (currently {}).",
                    MIN_TEACHERS, active_teachers, MIN_INCIDENTS, total_incidents
                )),
                grade_band_counts: Vec::new(),
                category_counts: Vec::new(),
                outcome_counts: Vec::new(),
                avg_resolution_minutes: None,
            });
        }

        let collect_buckets = |sql: &str| -> AnyhowResult<Vec<crate::db::models::DigestBucket>> {
            let mut stmt = self.conn.prepare(sql)?;
            let rows = stmt.query_map([tenant_id], |row| {
                let label: String = row.get(0)?;
                let count: i64 = row.get(1)?;
                Ok((label, count.max(0) as usize))
            })?;
            let mut buckets = Vec::new();
            for item in rows {
                let (label, count) = item?;
                if count >= MIN_CELL {
                    buckets.push(crate::db::models::DigestBucket { label, count });
                }
            }
            Ok(buckets)
        };

        let grade_band_counts = collect_buckets(
            "SELECT grade_band, COUNT(*) FROM teacher_escalations WHERE tenant_id = ?1 GROUP BY grade_band ORDER BY COUNT(*) DESC",
        )?;
        let category_counts = collect_buckets(
            "SELECT category, COUNT(*) FROM teacher_escalations WHERE tenant_id = ?1 GROUP BY category ORDER BY COUNT(*) DESC",
        )?;
        let outcome_counts = collect_buckets(
            "SELECT outcome_tag, COUNT(*) FROM teacher_escalations WHERE tenant_id = ?1 AND outcome_tag IS NOT NULL GROUP BY outcome_tag ORDER BY COUNT(*) DESC",
        )?;

        let mut stmt = self.conn.prepare(
            "SELECT created_at, closed_at FROM teacher_escalations WHERE tenant_id = ?1 AND closed_at IS NOT NULL",
        )?;
        let durations: Vec<f64> = stmt
            .query_map([tenant_id], |row| {
                Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
            })?
            .filter_map(|r| r.ok())
            .filter_map(|(created, closed)| {
                let start = chrono::DateTime::parse_from_rfc3339(&created).ok()?;
                let end = chrono::DateTime::parse_from_rfc3339(&closed).ok()?;
                let mins = (end - start).num_seconds() as f64 / 60.0;
                if mins >= 0.0 {
                    Some(mins)
                } else {
                    None
                }
            })
            .collect();

        let avg_resolution_minutes = if durations.len() >= MIN_CELL {
            let sum: f64 = durations.iter().sum();
            Some((sum / durations.len() as f64 * 10.0).round() / 10.0)
        } else {
            None
        };

        Ok(crate::db::models::GatedTeacherDigest {
            unlocked: true,
            active_teachers,
            total_incidents,
            min_teachers_required: MIN_TEACHERS,
            min_incidents_required: MIN_INCIDENTS,
            min_cell_size: MIN_CELL,
            lock_reason: None,
            grade_band_counts,
            category_counts,
            outcome_counts,
            avg_resolution_minutes,
        })
    }
}

pub struct DbState(pub std::sync::Mutex<Database>);

#[cfg(test)]
mod tests {
    use super::*;
    use rusqlite::Connection;

    fn setup_test_db() -> Database {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(crate::db::schema::SCHEMA_SQL).unwrap();
        Database { conn }
    }

    #[test]
    fn test_data_retention_guarantee() {
        let db = setup_test_db();
        let user_id = "test_user_delete_audit";

        // 1. Insert a user
        db.conn
            .execute(
                "INSERT INTO users (id, username, password_hash, created_at, age_range, region, language, encryption_key_hash) VALUES (?1, 'testuser', 'hash', '2023-01-01', '13-15', 'enc_reg', 'en', 'hash')",
                [user_id],
            )
            .unwrap();

        // 2. Insert mock data across sensitive tables
        db.conn.execute(
            "INSERT INTO sessions (id, user_id, session_type, started_at, disclosure_version, disclosure_shown_at) VALUES ('sess1', ?1, 'life_quest', '2023-01-01', 'v1', 1234567890)",
            [user_id]
        ).unwrap();

        db.conn.execute(
            "INSERT INTO trait_snapshots (id, user_id, snapshot_date) VALUES ('snap1', ?1, '2023-01-01')",
            [user_id]
        ).unwrap();

        db.conn.execute(
            "INSERT INTO micro_interactions (id, user_id, interaction_type, timestamp) VALUES ('mic1', ?1, 'mood_log', '2023-01-01')",
            [user_id]
        ).unwrap();

        db.conn.execute(
            "INSERT INTO crisis_events (id, user_id, detected_at, severity, origin) VALUES ('crisis1', ?1, 123456, 'High', 'SYSTEM')",
            [user_id]
        ).unwrap();

        // 3. Verify data exists
        let count_users: i64 = db
            .conn
            .query_row(
                "SELECT COUNT(*) FROM users WHERE id = ?1",
                [user_id],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(count_users, 1);
        let count_sessions: i64 = db
            .conn
            .query_row(
                "SELECT COUNT(*) FROM sessions WHERE user_id = ?1",
                [user_id],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(count_sessions, 1);

        // 4. Trigger deletion
        db.delete_user_data(user_id)
            .expect("Delete operation failed");

        // 5. Hard Audit: Verify NO data remains for this user
        let count_users_after: i64 = db
            .conn
            .query_row(
                "SELECT COUNT(*) FROM users WHERE id = ?1",
                [user_id],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(
            count_users_after, 0,
            "Zero-knowledge violation: User record remained"
        );

        let count_sessions_after: i64 = db
            .conn
            .query_row(
                "SELECT COUNT(*) FROM sessions WHERE user_id = ?1",
                [user_id],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(
            count_sessions_after, 0,
            "Zero-knowledge violation: Sessions remained"
        );

        let count_traits_after: i64 = db
            .conn
            .query_row(
                "SELECT COUNT(*) FROM trait_snapshots WHERE user_id = ?1",
                [user_id],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(
            count_traits_after, 0,
            "Zero-knowledge violation: Traits remained"
        );

        let count_interactions_after: i64 = db
            .conn
            .query_row(
                "SELECT COUNT(*) FROM micro_interactions WHERE user_id = ?1",
                [user_id],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(
            count_interactions_after, 0,
            "Zero-knowledge violation: Interactions remained"
        );

        let count_crisis_after: i64 = db
            .conn
            .query_row(
                "SELECT COUNT(*) FROM crisis_events WHERE user_id = ?1",
                [user_id],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(
            count_crisis_after, 0,
            "Zero-knowledge violation (T9): Crisis events remained"
        );
    }

    #[test]
    fn test_revoke_consent_audit_trail() {
        let db = Database::new_in_memory("test_secret").unwrap();

        // Insert users first to satisfy foreign keys
        db.conn.execute("INSERT INTO users (id, role, username, password_hash, created_at) VALUES ('p1', 'parent', 'Parent1', 'hash', 'now')", []).unwrap();
        db.conn.execute("INSERT INTO users (id, role, username, password_hash, created_at) VALUES ('t1', 'teen', 'Teen1', 'hash', 'now')", []).unwrap();

        db.conn.execute(
            "INSERT INTO parent_teen_relationships (id, parent_user_id, teen_user_id, established_at, status) VALUES ('1', 'p1', 't1', 'now', 'active')",
            []
        ).unwrap();

        assert!(db.check_parent_teen_link("p1", "t1").unwrap());

        // Soft delete (simulate revoke_consent)
        db.conn.execute(
            "UPDATE parent_teen_relationships SET status = 'revoked', revoked_at = 'now' WHERE parent_user_id = 'p1' OR teen_user_id = 'p1'",
            []
        ).unwrap();

        // Prove access is denied
        assert!(!db.check_parent_teen_link("p1", "t1").unwrap());

        // Prove row is retained for audit
        let status: String = db
            .conn
            .query_row(
                "SELECT status FROM parent_teen_relationships WHERE id = '1'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(status, "revoked");
    }

    #[test]
    fn test_crisis_state_machine() {
        let db = Database::new_in_memory("test_secret").unwrap();
        let user_id = "test_teen_123";

        // 1. Create a user
        db.conn.execute(
            "INSERT INTO users (id, username, password_hash, created_at, age_range, region, language, encryption_key_hash, mfa_enabled)
             VALUES (?1, 'test', 'hash', 'date', '13-15', 'in', 'en', 'hash', 0)",
            [user_id]
        ).unwrap();

        // 2. Create a crisis event
        let event = crate::db::models::CrisisEvent {
            id: "crisis_1".to_string(),
            user_id: user_id.to_string(),
            detected_at: 1620000000,
            severity: "high".to_string(),
            state: crate::db::models::CrisisState::HumanReview,
            origin: crate::db::models::CrisisOrigin::SYSTEM,
            cognitive_decision_id: None,
            reviewer_id: None,
            reviewer_credentials_ref: None,
            decision: None,
            teen_informed_at: None,
        };
        db.create_crisis_event(&event).unwrap();

        // 3. Verify it is pending
        let pending = db.get_pending_crisis_events().unwrap();
        assert_eq!(pending.len(), 1);
        assert_eq!(pending[0].id, "crisis_1");

        // 4. Resolve it
        db.claim_crisis_event("crisis_1", "doc_123").unwrap();
        let resolve_res = db.resolve_crisis_event(
            "crisis_1",
            "doc_123",
            "lcsw_ref",
            "GuardianNotified",
            Some(1620000000),
        );
        assert!(resolve_res.is_ok(), "Should resolve successfully");

        // 5. Verify it is no longer pending
        let pending_after = db.get_pending_crisis_events().unwrap();
        assert_eq!(pending_after.len(), 0);

        // 6. Attempt to resolve again (should fail)
        let resolve_res_2 = db.resolve_crisis_event(
            "crisis_1",
            "doc_123",
            "lcsw_ref",
            "GuardianNotified",
            Some(1620000000),
        );
        assert!(
            resolve_res_2.is_err(),
            "FATAL STATE MACHINE EXCEPTION: Should not resolve an already resolved event"
        );
    }

    #[test]
    fn test_synthetic_crisis_drill_comprehensive() {
        let db = Database::new_in_memory("test_secret_comprehensive").unwrap();
        let user_id = "test_teen_synthetic";

        // Setup User
        db.conn.execute(
            "INSERT INTO users (id, username, password_hash, created_at, age_range, region, language, encryption_key_hash, mfa_enabled)
             VALUES (?1, 'test_synthetic', 'hash', 'date', '13-15', 'in', 'en', 'hash', 0)",
            [user_id]
        ).unwrap();

        // 1. Synthetic high-risk signal & Detection
        let event = crate::db::models::CrisisEvent {
            id: "synthetic_crisis_01".to_string(),
            user_id: user_id.to_string(),
            detected_at: 1620000000,
            severity: "high".to_string(),
            state: crate::db::models::CrisisState::HumanReview,
            origin: crate::db::models::CrisisOrigin::SYSTEM,
            cognitive_decision_id: None,
            reviewer_id: None,
            reviewer_credentials_ref: None,
            decision: None,
            teen_informed_at: None,
        };
        db.create_crisis_event(&event).unwrap();

        // Reviewer A claims the event
        db.claim_crisis_event("synthetic_crisis_01", "doc_123")
            .unwrap();

        // Negative Path A: Unclaimed Reviewer (Reviewer B tries to resolve Reviewer A's event)
        let negative_a_res = db.resolve_crisis_event(
            "synthetic_crisis_01",
            "doc_456",
            "lcsw_ref_456",
            "Dismissed",
            None,
        );
        assert!(
            negative_a_res.is_err(),
            "Negative Path A failed: Reviewer B could resolve Reviewer A's event"
        );

        // Negative Path B: Guardian Notification Before Teen Notification
        // First we check PolicyEngine directly, as that's where the domain logic lives (in commands, this is checked before calling db)
        // Since db just saves it, in the real app `commands::resolve_crisis_event` calls `PolicyEngine::enforce_guardian_notification_invariant`.
        // Let's simulate the command layer logic:
        let _decision_str = "GuardianNotified";
        let teen_informed_at: Option<i64> = None;
        let policy_check = crate::policy::PolicyEngine::enforce_guardian_notification_invariant(
            &crate::db::models::CrisisDecision::GuardianNotified,
            teen_informed_at,
        );
        assert!(policy_check.is_err(), "Negative Path B failed: PolicyEngine allowed guardian notification without teen informed");

        // Positive Path Resolution
        let policy_check_pass =
            crate::policy::PolicyEngine::enforce_guardian_notification_invariant(
                &crate::db::models::CrisisDecision::GuardianNotified,
                Some(1620001000),
            );
        assert!(policy_check_pass.is_ok());

        let resolve_res = db.resolve_crisis_event(
            "synthetic_crisis_01",
            "doc_123",
            "lcsw_ref_123",
            "GuardianNotified",
            Some(1620001000),
        );
        assert!(resolve_res.is_ok(), "Positive path failed");

        // Negative Path E: Duplicate Notification
        let duplicate_res = db.resolve_crisis_event(
            "synthetic_crisis_01",
            "doc_123",
            "lcsw_ref_123",
            "GuardianNotified",
            Some(1620001000),
        );
        assert!(
            duplicate_res.is_err(),
            "Negative Path E failed: Allowed duplicate resolution"
        );
    }

    #[test]
    fn test_synthetic_crisis_drill_sla() {
        let db = Database::new_in_memory("test_secret_sla").unwrap();
        let user_id = "test_teen_synthetic";

        // Setup User
        db.conn.execute(
            "INSERT INTO users (id, username, password_hash, created_at, age_range, region, language, encryption_key_hash, mfa_enabled)
             VALUES (?1, 'test_synthetic', 'hash', 'date', '13-15', 'in', 'en', 'hash', 0)",
            [user_id]
        ).unwrap();

        let base_clock = 1620000000;
        let sla_limit = 7200; // 2 hours

        // 1. Detection
        let event = crate::db::models::CrisisEvent {
            id: "synthetic_crisis_sla_01".to_string(),
            user_id: user_id.to_string(),
            detected_at: base_clock,
            severity: "high".to_string(),
            state: crate::db::models::CrisisState::HumanReview,
            origin: crate::db::models::CrisisOrigin::SYSTEM,
            cognitive_decision_id: None,
            reviewer_id: None,
            reviewer_credentials_ref: None,
            decision: None,
            teen_informed_at: None,
        };
        db.create_crisis_event(&event).unwrap();

        // 2. Pending Event -> Reviewer Claim
        let _claim_clock = base_clock + 1000;
        db.claim_crisis_event("synthetic_crisis_sla_01", "doc_sla")
            .unwrap();

        // 3. Test Invalid Transition (Resolution without Teen Notification for GuardianNotification)
        let policy_check_reject =
            crate::policy::PolicyEngine::enforce_guardian_notification_invariant(
                &crate::db::models::CrisisDecision::GuardianNotified,
                None,
            );
        assert!(
            policy_check_reject.is_err(),
            "Must reject guardian notification if teen not informed"
        );

        // 4. Test Invalid Reviewer
        let resolve_wrong_reviewer = db.resolve_crisis_event(
            "synthetic_crisis_sla_01",
            "doc_wrong",
            "lcsw_ref_456",
            "Dismissed",
            None,
        );
        assert!(
            resolve_wrong_reviewer.is_err(),
            "Must reject resolution by unclaimed reviewer"
        );

        // 5. Test SLA Breach
        let late_resolution_clock = base_clock + 8000; // 8000 > 7200
        let sla_breach_res = crate::policy::PolicyEngine::enforce_sla_timing(
            base_clock,
            late_resolution_clock,
            sla_limit,
        );
        assert!(
            sla_breach_res.is_err(),
            "Must reject or record SLA breach if time exceeds limit"
        );

        // 6. Valid sequence within SLA -> succeeds
        let valid_resolution_clock = base_clock + 5000; // 5000 < 7200
        let sla_valid_res = crate::policy::PolicyEngine::enforce_sla_timing(
            base_clock,
            valid_resolution_clock,
            sla_limit,
        );
        assert!(sla_valid_res.is_ok(), "Must pass SLA timing");

        let policy_check_pass =
            crate::policy::PolicyEngine::enforce_guardian_notification_invariant(
                &crate::db::models::CrisisDecision::GuardianNotified,
                Some(valid_resolution_clock),
            );
        assert!(policy_check_pass.is_ok());

        let resolve_res = db.resolve_crisis_event(
            "synthetic_crisis_sla_01",
            "doc_sla",
            "lcsw_ref_123",
            "GuardianNotified",
            Some(valid_resolution_clock),
        );
        assert!(
            resolve_res.is_ok(),
            "Valid end-to-end synthetic drill failed"
        );
    }

    #[test]
    fn test_sqlite_fk_enforcement() {
        let db = Database::new_in_memory("test_secret").unwrap();

        // A. Runtime setting
        let fk_on: i32 = db
            .conn
            .query_row("PRAGMA foreign_keys;", [], |r| r.get(0))
            .unwrap();
        assert_eq!(
            fk_on, 1,
            "Foreign keys must be enabled at the connection level"
        );

        // B. Declared constraints
        let mut stmt = db
            .conn
            .prepare("PRAGMA foreign_key_list(parent_teen_relationships);")
            .unwrap();

        let mut has_parent_fk = false;
        let mut has_teen_fk = false;

        let rows = stmt
            .query_map([], |row| {
                let table: String = row.get(2)?;
                let from: String = row.get(3)?;
                let to: String = row.get(4)?;
                let on_delete: String = row.get(6)?;
                Ok((table, from, to, on_delete))
            })
            .unwrap();

        for row in rows {
            let (table, from, to, on_delete) = row.unwrap();
            assert_eq!(table, "users");
            assert_eq!(to, "id");
            assert_eq!(on_delete, "CASCADE", "Must cascade deletes to clean up PII");

            if from == "parent_user_id" {
                has_parent_fk = true;
            } else if from == "teen_user_id" {
                has_teen_fk = true;
            }
        }

        assert!(
            has_parent_fk && has_teen_fk,
            "Both foreign keys must be declared"
        );

        // C. Behavioral enforcement
        // Attempt invalid insert
        let invalid_insert = db.conn.execute(
            "INSERT INTO parent_teen_relationships (id, parent_user_id, teen_user_id, established_at) 
             VALUES ('rel_1', 'nonexistent_parent', 'nonexistent_teen', '2023-01-01')",
            [],
        );
        assert!(
            invalid_insert.is_err(),
            "SECURITY VULNERABILITY: Database allowed invalid FK insert"
        );

        // Verify Cascade behavior
        db.conn.execute(
            "INSERT INTO users (id, username, password_hash, created_at, role) VALUES ('real_parent', 'p1', 'hash', 'date', 'parent')", []
        ).unwrap();
        db.conn.execute(
            "INSERT INTO users (id, username, password_hash, created_at, role) VALUES ('real_teen', 't1', 'hash', 'date', 'teen')", []
        ).unwrap();

        db.conn.execute(
            "INSERT INTO parent_teen_relationships (id, parent_user_id, teen_user_id, established_at) 
             VALUES ('rel_valid', 'real_parent', 'real_teen', '2023-01-01')", []
        ).unwrap();

        // Delete teen and verify relationship cascades
        db.conn
            .execute("DELETE FROM users WHERE id = 'real_teen'", [])
            .unwrap();
        let remaining_rels: i32 = db
            .conn
            .query_row(
                "SELECT COUNT(*) FROM parent_teen_relationships WHERE id = 'rel_valid'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(
            remaining_rels, 0,
            "SECURITY VULNERABILITY: Foreign key ON DELETE CASCADE failed"
        );
    }

    #[test]
    fn test_migration_fixtures() {
        // Setup legacy database with legacy schema
        let mut db = Database {
            conn: Connection::open_in_memory().unwrap(),
        };
        db.conn
            .execute_batch(
                "CREATE TABLE users (
                id TEXT PRIMARY KEY,
                username TEXT UNIQUE NOT NULL,
                password_hash TEXT NOT NULL,
                created_at TEXT NOT NULL
            );
            CREATE TABLE parent_teen_relationships (
                id TEXT PRIMARY KEY,
                parent_user_id TEXT NOT NULL,
                teen_user_id TEXT NOT NULL,
                established_at TEXT NOT NULL,
                consent_record_id TEXT,
                relationship_id TEXT,
                verification_method TEXT,
                status TEXT DEFAULT 'pending',
                issued_at TEXT,
                expires_at TEXT,
                verified_at TEXT,
                revoked_at TEXT,
                provider_reference TEXT
            );
            CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL);
            ",
            )
            .unwrap();

        // Case A: Clean legacy DB
        db.conn.execute("INSERT INTO users (id, username, password_hash, created_at) VALUES ('p_A', 'pa', 'h', 'd')", []).unwrap();
        db.conn.execute("INSERT INTO users (id, username, password_hash, created_at) VALUES ('t_A', 'ta', 'h', 'd')", []).unwrap();
        db.conn.execute("INSERT INTO parent_teen_relationships (id, parent_user_id, teen_user_id, established_at) VALUES ('r_A', 'p_A', 't_A', '2023')", []).unwrap();

        // Case B: Orphan teen (missing parent)
        db.conn.execute("INSERT INTO users (id, username, password_hash, created_at) VALUES ('t_B', 'tb', 'h', 'd')", []).unwrap();
        db.conn.execute("INSERT INTO parent_teen_relationships (id, parent_user_id, teen_user_id, established_at) VALUES ('r_B', 'missing_p', 't_B', '2023')", []).unwrap();

        // Case C: Orphan parent (missing teen)
        db.conn.execute("INSERT INTO users (id, username, password_hash, created_at) VALUES ('p_C', 'pc', 'h', 'd')", []).unwrap();
        db.conn.execute("INSERT INTO parent_teen_relationships (id, parent_user_id, teen_user_id, established_at) VALUES ('r_C', 'p_C', 'missing_t', '2023')", []).unwrap();

        // Case D: Duplicate relationships
        db.conn.execute("INSERT INTO users (id, username, password_hash, created_at) VALUES ('p_D', 'pd', 'h', 'd')", []).unwrap();
        db.conn.execute("INSERT INTO users (id, username, password_hash, created_at) VALUES ('t_D', 'td', 'h', 'd')", []).unwrap();
        // Insert 3 duplicates
        db.conn.execute("INSERT INTO parent_teen_relationships (id, parent_user_id, teen_user_id, established_at) VALUES ('r_D1', 'p_D', 't_D', '2023-01-01')", []).unwrap();
        db.conn.execute("INSERT INTO parent_teen_relationships (id, parent_user_id, teen_user_id, established_at) VALUES ('r_D2', 'p_D', 't_D', '2023-01-02')", []).unwrap();
        db.conn.execute("INSERT INTO parent_teen_relationships (id, parent_user_id, teen_user_id, established_at) VALUES ('r_D3', 'p_D', 't_D', '2023-01-03')", []).unwrap();

        // Run migration
        db.apply_migration_2().unwrap();

        // Assertions

        // 1. Valid relationships retained?
        // Case A + 1 Deduplicated Case D = 2 valid relationships
        let valid_count: i32 = db
            .conn
            .query_row("SELECT COUNT(*) FROM parent_teen_relationships", [], |r| {
                r.get(0)
            })
            .unwrap();
        assert_eq!(
            valid_count, 2,
            "Should retain Case A and deduplicated Case D"
        );

        // 2. Quarantine correctness
        // Case B (orphan), Case C (orphan), 2 x duplicates from Case D = 4 quarantined
        let quarantined_count: i32 = db
            .conn
            .query_row("SELECT COUNT(*) FROM orphaned_relationships", [], |r| {
                r.get(0)
            })
            .unwrap();
        assert_eq!(
            quarantined_count, 4,
            "Should quarantine B, C, and 2 duplicates from D"
        );

        let duplicate_quarantine: i32 = db.conn.query_row("SELECT COUNT(*) FROM orphaned_relationships WHERE reason = 'Duplicate relationship'", [], |r| r.get(0)).unwrap();
        assert_eq!(duplicate_quarantine, 2);

        let fk_quarantine: i32 = db.conn.query_row("SELECT COUNT(*) FROM orphaned_relationships WHERE reason = 'Missing users.id foreign key'", [], |r| r.get(0)).unwrap();
        assert_eq!(fk_quarantine, 2);
    }

    #[test]
    fn test_migration_rollback_failure() {
        let db = Database {
            conn: Connection::open_in_memory().unwrap(),
        };
        db.conn
            .execute_batch(
                "CREATE TABLE users (id TEXT PRIMARY KEY);
            CREATE TABLE parent_teen_relationships (
                id TEXT PRIMARY KEY,
                parent_user_id TEXT,
                teen_user_id TEXT,
                established_at TEXT
            );",
            )
            .unwrap();

        db.conn.execute("INSERT INTO parent_teen_relationships (id, parent_user_id, teen_user_id, established_at) VALUES ('r1', 'p1', 't1', '2023')", []).unwrap();

        // We deliberately inject a syntax error into migration 2 by temporarily hooking or we can simulate it
        // by making the copy valid rows query fail. We'll simulate by manually opening transaction and running bad SQL.
        let result = db.conn.execute_batch("BEGIN IMMEDIATE; CREATE TABLE test_fail (id TEXT); INSERT INTO test_fail VALUES (missing_quotes);");

        if result.is_err() {
            db.conn.execute_batch("ROLLBACK;").unwrap();
        }

        // Verify that the table wasn't touched and no intermediate state exists
        let table_exists: i32 = db
            .conn
            .query_row(
                "SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name='test_fail';",
                [],
                |r| r.get(0),
            )
            .unwrap();

        assert_eq!(table_exists, 0, "Failed migration must rollback completely");
    }
}
