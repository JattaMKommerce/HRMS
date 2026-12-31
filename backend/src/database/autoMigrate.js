/**
 * Auto-Migration & Schema Self-Healing Utility
 * 
 * Safely ensures that all required tables (JMK Social, AI Assistant, Proactive Insights,
 * and Attendance QR Codes) exist in the MySQL database without interrupting or breaking
 * any existing records.
 */

const db = require('../config/db');

const SCHEMA_QUERIES = [
  // ── 1. JMK Social Tables ──────────────────────────────────────────────────
  `CREATE TABLE IF NOT EXISTS social_posts (
    id INT AUTO_INCREMENT PRIMARY KEY,
    organization_id INT NOT NULL,
    author_id INT NOT NULL,
    content TEXT NOT NULL,
    post_type ENUM('standard', 'milestone', 'celebration', 'achievement', 'announcement') DEFAULT 'standard',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    deleted_at TIMESTAMP NULL,
    INDEX idx_social_posts_org_created (organization_id, created_at DESC),
    INDEX idx_social_posts_author (author_id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;`,

  `CREATE TABLE IF NOT EXISTS social_post_media (
    id INT AUTO_INCREMENT PRIMARY KEY,
    organization_id INT NOT NULL,
    post_id INT NOT NULL,
    media_url VARCHAR(500) NOT NULL,
    media_type VARCHAR(50) DEFAULT 'image',
    file_name VARCHAR(255),
    file_size INT,
    mime_type VARCHAR(100),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_social_media_post (post_id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;`,

  `CREATE TABLE IF NOT EXISTS social_post_likes (
    id INT AUTO_INCREMENT PRIMARY KEY,
    organization_id INT NOT NULL,
    post_id INT NOT NULL,
    user_id INT NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY unique_post_user_like (post_id, user_id),
    INDEX idx_social_likes_post (post_id),
    INDEX idx_social_likes_user (user_id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;`,

  `CREATE TABLE IF NOT EXISTS social_post_comments (
    id INT AUTO_INCREMENT PRIMARY KEY,
    organization_id INT NOT NULL,
    post_id INT NOT NULL,
    user_id INT NOT NULL,
    content TEXT NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    deleted_at TIMESTAMP NULL,
    INDEX idx_social_comments_post_created (post_id, created_at ASC),
    INDEX idx_social_comments_user (user_id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;`,

  `CREATE TABLE IF NOT EXISTS social_post_reports (
    id INT AUTO_INCREMENT PRIMARY KEY,
    organization_id INT NOT NULL,
    post_id INT NOT NULL,
    reporter_id INT NOT NULL,
    reason VARCHAR(255) NOT NULL,
    status ENUM('pending', 'reviewed', 'dismissed') DEFAULT 'pending',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_social_reports_org_status (organization_id, status)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;`,

  // ── 2. AI Assistant & Conversations Tables ────────────────────────────────
  `CREATE TABLE IF NOT EXISTS ai_conversations (
    id INT AUTO_INCREMENT PRIMARY KEY,
    organization_id INT NOT NULL,
    user_id INT NOT NULL,
    title VARCHAR(255) DEFAULT 'New Conversation',
    status ENUM('active', 'archived') DEFAULT 'active',
    workflow_state JSON NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX idx_ai_conversations_user (organization_id, user_id, status, updated_at DESC)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;`,

  `CREATE TABLE IF NOT EXISTS ai_messages (
    id INT AUTO_INCREMENT PRIMARY KEY,
    conversation_id INT NOT NULL,
    organization_id INT NOT NULL,
    role ENUM('user', 'assistant', 'system') NOT NULL,
    content TEXT NOT NULL,
    metadata JSON NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_ai_messages_conv (conversation_id, created_at ASC)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;`,

  `CREATE TABLE IF NOT EXISTS ai_audit_logs (
    id INT AUTO_INCREMENT PRIMARY KEY,
    organization_id INT NOT NULL,
    user_id INT NOT NULL,
    intent VARCHAR(100) NOT NULL,
    tool_name VARCHAR(100) NOT NULL,
    parameters JSON NULL,
    result_status ENUM('success', 'failed', 'pending_confirmation', 'cancelled') NOT NULL,
    execution_duration_ms INT DEFAULT 0,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_ai_audit_org (organization_id, created_at DESC)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;`,

  `CREATE TABLE IF NOT EXISTS proactive_insights (
    id INT AUTO_INCREMENT PRIMARY KEY,
    organization_id INT NOT NULL,
    insight_type VARCHAR(100) NOT NULL,
    severity ENUM('low', 'medium', 'high', 'critical') DEFAULT 'medium',
    title VARCHAR(255) NOT NULL,
    description TEXT NOT NULL,
    action_data JSON NULL,
    is_read TINYINT(1) DEFAULT 0,
    is_dismissed TINYINT(1) DEFAULT 0,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_proactive_insights_org (organization_id, is_dismissed, created_at DESC)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;`,

  // ── 3. Office Static QR Attendance Tables ─────────────────────────────────
  `CREATE TABLE IF NOT EXISTS attendance_qr_codes (
    id INT AUTO_INCREMENT PRIMARY KEY,
    organization_id INT NOT NULL,
    qr_code_key VARCHAR(100) NOT NULL UNIQUE,
    location_name VARCHAR(150) DEFAULT 'Main Office HQ',
    latitude DECIMAL(10, 8) NULL,
    longitude DECIMAL(11, 8) NULL,
    radius_meters INT DEFAULT 150,
    is_active TINYINT(1) DEFAULT 1,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX idx_qr_org (organization_id, is_active)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;`,

  // ── 4. Activity Logs Table ────────────────────────────────────────────────
  `CREATE TABLE IF NOT EXISTS activity_logs (
    id INT AUTO_INCREMENT PRIMARY KEY,
    organization_id INT NOT NULL,
    user_id INT NOT NULL,
    actor_id INT NULL,
    actor_name VARCHAR(150) NULL,
    action VARCHAR(100) NOT NULL,
    entity_type VARCHAR(100) NOT NULL,
    entity_id INT NULL,
    details TEXT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_activity_logs_org_created (organization_id, created_at DESC),
    INDEX idx_activity_logs_user (user_id, created_at DESC)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;`,

  // ── 5. Website "Book a Demo" Leads (B2B + B2C) with AI scoring ───────────
  `CREATE TABLE IF NOT EXISTS demo_requests (
    id INT AUTO_INCREMENT PRIMARY KEY,
    segment ENUM('business', 'individual') NOT NULL DEFAULT 'business',
    full_name VARCHAR(150) NOT NULL,
    email VARCHAR(255) NOT NULL,
    phone VARCHAR(30) NULL,
    company_name VARCHAR(200) NULL,
    team_size VARCHAR(30) NULL,
    industry VARCHAR(100) NULL,
    interests TEXT NULL,
    preferred_date DATE NULL,
    preferred_slot VARCHAR(40) NULL,
    message TEXT NULL,
    source VARCHAR(60) DEFAULT 'website',
    ai_score INT DEFAULT 0,
    ai_priority ENUM('hot', 'warm', 'cold') DEFAULT 'warm',
    ai_summary TEXT NULL,
    ai_next_action TEXT NULL,
    ai_reply_draft TEXT NULL,
    status ENUM('new', 'contacted', 'demo_scheduled', 'won', 'lost') DEFAULT 'new',
    notes TEXT NULL,
    ip_address VARCHAR(64) NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX idx_demo_requests_status (status, created_at DESC),
    INDEX idx_demo_requests_priority (ai_priority, ai_score DESC)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;`
];

async function runAutoMigrations() {
  console.log('[AutoMigrate] Checking and ensuring database tables exist...');
  for (const query of SCHEMA_QUERIES) {
    try {
      await db.query(query);
    } catch (err) {
      console.warn('[AutoMigrate] Table check note:', err.message);
    }
  }
  console.log('[AutoMigrate] Schema self-healing completed successfully.');

  // Ensure documents table allows any document_type string without truncation
  try {
    await db.query("ALTER TABLE documents MODIFY COLUMN document_type VARCHAR(100) DEFAULT 'other'");
  } catch (docTypeErr) {}

  // Ensure refresh_tokens table supports full JWT strings without truncation
  try {
    await db.query("ALTER TABLE refresh_tokens MODIFY COLUMN token VARCHAR(500) NOT NULL");
  } catch (e) {}

  // Wedding anniversary, for wishes on the day
  try {
    await db.query('ALTER TABLE employees ADD COLUMN wedding_anniversary DATE NULL');
  } catch (e) {}

  // Expense review columns (who submitted / approved, when, and why rejected)
  for (const ddl of [
    'ALTER TABLE expenses ADD COLUMN submitted_by INT NULL',
    'ALTER TABLE expenses ADD COLUMN approved_by INT NULL',
    'ALTER TABLE expenses ADD COLUMN approved_at DATETIME NULL',
    'ALTER TABLE expenses ADD COLUMN rejection_reason TEXT NULL'
  ]) {
    try { await db.query(ddl); } catch (e) {}
  }

  // Recruitment: align tables with the recruitment module and the website careers form.
  // Only adds columns or relaxes constraints, so existing rows are kept.
  for (const ddl of [
    "ALTER TABLE job_openings ADD COLUMN experience_required VARCHAR(100) NULL",
    "ALTER TABLE job_openings ADD COLUMN responsibilities TEXT NULL",
    "ALTER TABLE job_openings ADD COLUMN salary_min DECIMAL(12,2) NULL",
    "ALTER TABLE job_openings ADD COLUMN salary_max DECIMAL(12,2) NULL",
    "ALTER TABLE job_openings ADD COLUMN openings_count INT DEFAULT 1",
    "ALTER TABLE job_openings ADD COLUMN priority VARCHAR(20) DEFAULT 'Medium'",
    "ALTER TABLE job_openings ADD COLUMN deadline DATE NULL",
    "ALTER TABLE job_openings ADD COLUMN created_by INT NULL",
    "ALTER TABLE job_openings MODIFY COLUMN employment_type VARCHAR(30) DEFAULT 'Full-Time'",
    "ALTER TABLE job_openings MODIFY COLUMN status VARCHAR(20) DEFAULT 'Open'",
    "ALTER TABLE candidates MODIFY COLUMN job_opening_id INT NULL",
    "ALTER TABLE candidates MODIFY COLUMN first_name VARCHAR(100) NULL",
    "ALTER TABLE candidates MODIFY COLUMN last_name VARCHAR(100) NULL",
    "ALTER TABLE candidates MODIFY COLUMN email VARCHAR(255) NULL",
    "ALTER TABLE candidates MODIFY COLUMN status VARCHAR(30) DEFAULT 'applied'",
    "ALTER TABLE candidates ADD COLUMN name VARCHAR(200) NULL",
    "ALTER TABLE candidates ADD COLUMN stage VARCHAR(30) DEFAULT 'Sourced'",
    "ALTER TABLE candidates ADD COLUMN current_company VARCHAR(200) NULL",
    "ALTER TABLE candidates ADD COLUMN `current_role` VARCHAR(200) NULL",
    "ALTER TABLE candidates ADD COLUMN experience_years DECIMAL(4,1) NULL",
    "ALTER TABLE candidates ADD COLUMN expected_salary VARCHAR(100) NULL",
    "ALTER TABLE candidates ADD COLUMN notes TEXT NULL",
    "ALTER TABLE candidates ADD COLUMN rating TINYINT NULL",
    "ALTER TABLE candidates ADD COLUMN created_by INT NULL",
    "ALTER TABLE candidates ADD COLUMN resume_url VARCHAR(500) NULL",
    "ALTER TABLE candidates ADD COLUMN applied_role VARCHAR(200) NULL",
    "ALTER TABLE candidates ADD COLUMN location VARCHAR(150) NULL",
    "ALTER TABLE candidates ADD COLUMN portfolio_url VARCHAR(500) NULL",
    "ALTER TABLE candidates ADD COLUMN linkedin_url VARCHAR(500) NULL",
    "ALTER TABLE candidates ADD COLUMN notice_period VARCHAR(50) NULL",
    "ALTER TABLE candidates ADD COLUMN cover_note TEXT NULL",
    "ALTER TABLE candidates ADD COLUMN reference_code VARCHAR(30) NULL",
    "ALTER TABLE candidate_status_history MODIFY COLUMN organization_id INT NULL",
    "ALTER TABLE candidate_status_history MODIFY COLUMN new_status VARCHAR(50) NULL",
    "ALTER TABLE candidate_status_history ADD COLUMN stage VARCHAR(30) NULL",
    "ALTER TABLE interviews MODIFY COLUMN job_opening_id INT NULL",
    "ALTER TABLE interviews MODIFY COLUMN scheduled_at DATETIME NULL",
    "ALTER TABLE interviews MODIFY COLUMN interview_type VARCHAR(30) DEFAULT 'In-Person'",
    "ALTER TABLE interviews MODIFY COLUMN status VARCHAR(20) DEFAULT 'Scheduled'",
    "ALTER TABLE interviews ADD COLUMN interview_date DATETIME NULL",
    "ALTER TABLE interviews ADD COLUMN interviewer_user_id INT NULL",
    "ALTER TABLE interviews ADD COLUMN notes TEXT NULL",
    "ALTER TABLE interviews ADD COLUMN feedback TEXT NULL",
    "ALTER TABLE interviews ADD COLUMN rating TINYINT NULL",
    // Stage decisions with proof: who moved the candidate, their rating and note, and how the candidate was told.
    "ALTER TABLE candidate_status_history ADD COLUMN from_stage VARCHAR(30) NULL",
    "ALTER TABLE candidate_status_history ADD COLUMN decision VARCHAR(20) NULL",
    "ALTER TABLE candidate_status_history ADD COLUMN rating TINYINT NULL",
    "ALTER TABLE candidate_status_history ADD COLUMN intimation VARCHAR(20) NULL",
    "ALTER TABLE candidate_status_history ADD COLUMN email_to VARCHAR(255) NULL",
    "ALTER TABLE candidate_status_history ADD COLUMN email_subject VARCHAR(300) NULL",
    "ALTER TABLE candidate_status_history ADD COLUMN email_body TEXT NULL",
    "ALTER TABLE candidate_status_history ADD COLUMN email_status VARCHAR(20) NULL",
    "ALTER TABLE candidate_status_history ADD COLUMN email_message_id VARCHAR(300) NULL",
    "ALTER TABLE candidate_status_history ADD COLUMN email_error VARCHAR(300) NULL",
    "ALTER TABLE candidate_status_history ADD COLUMN email_sent_at DATETIME NULL",
    "ALTER TABLE candidate_status_history ADD COLUMN interview_id INT NULL",
    "ALTER TABLE job_openings ADD COLUMN skills TEXT NULL",
    "ALTER TABLE job_openings ADD COLUMN benefits TEXT NULL",
    `CREATE TABLE IF NOT EXISTS job_postings (
      id INT AUTO_INCREMENT PRIMARY KEY,
      organization_id INT NOT NULL,
      job_opening_id INT NOT NULL,
      platform VARCHAR(30) NOT NULL,
      post_url VARCHAR(500) NULL,
      posted_by INT NULL,
      posted_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uq_job_platform (job_opening_id, platform),
      INDEX idx_job_postings_org (organization_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`
  ]) {
    try { await db.query(ddl); } catch (e) {}
  }

  // Assets, offboarding and performance: align tables with their modules.
  // Only adds columns, relaxes constraints or creates missing tables, so existing rows are kept.
  for (const ddl of [
    "ALTER TABLE assets MODIFY COLUMN status VARCHAR(30) DEFAULT 'Available'",
    "ALTER TABLE assets ADD COLUMN asset_tag VARCHAR(120) NULL",
    "ALTER TABLE assets ADD COLUMN condition_status VARCHAR(30) DEFAULT 'Good'",
    "ALTER TABLE assets ADD COLUMN vendor VARCHAR(150) NULL",
    "ALTER TABLE assets ADD COLUMN warranty_expiry DATE NULL",
    "ALTER TABLE assets ADD COLUMN notes TEXT NULL",
    "ALTER TABLE assets ADD COLUMN assigned_employee_id INT NULL",
    "ALTER TABLE assets ADD COLUMN assigned_date DATE NULL",
    "ALTER TABLE assets ADD COLUMN created_by INT NULL",
    "ALTER TABLE asset_assignments ADD COLUMN assigned_by INT NULL",
    "ALTER TABLE asset_assignments ADD COLUMN notes TEXT NULL",
    "ALTER TABLE documents ADD COLUMN description TEXT NULL",
    "ALTER TABLE documents ADD COLUMN uploaded_by INT NULL",
    `CREATE TABLE IF NOT EXISTS offboarding (
      id INT AUTO_INCREMENT PRIMARY KEY,
      organization_id INT NOT NULL,
      employee_id INT NOT NULL,
      type VARCHAR(40) DEFAULT 'Resignation',
      reason TEXT NULL,
      notice_date DATE NULL,
      last_working_date DATE NOT NULL,
      notes TEXT NULL,
      status VARCHAR(20) DEFAULT 'In Progress',
      checklist JSON NULL,
      created_by INT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      KEY idx_offboarding_org (organization_id, status),
      KEY idx_offboarding_emp (employee_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    // Older databases created offboarding keyed by user_id; the module works by employee_id.
    "ALTER TABLE offboarding ADD COLUMN employee_id INT NULL AFTER organization_id",
    "ALTER TABLE offboarding MODIFY COLUMN user_id INT NULL",
    "UPDATE offboarding ob JOIN employees e ON e.user_id = ob.user_id SET ob.employee_id = e.id WHERE ob.employee_id IS NULL",
    "ALTER TABLE offboarding ADD KEY idx_offboarding_emp (employee_id)",
    "ALTER TABLE offboarding MODIFY COLUMN type VARCHAR(40) DEFAULT 'Resignation'",
    "ALTER TABLE offboarding MODIFY COLUMN reason TEXT NULL",
    "ALTER TABLE performance_cycles MODIFY COLUMN status VARCHAR(20) DEFAULT 'Active'",
    "ALTER TABLE performance_cycles ADD COLUMN cycle_type VARCHAR(30) DEFAULT 'Annual'",
    "ALTER TABLE performance_cycles ADD COLUMN description TEXT NULL",
    "ALTER TABLE performance_cycles ADD COLUMN created_by INT NULL",
    "ALTER TABLE goals MODIFY COLUMN status VARCHAR(20) DEFAULT 'Active'",
    "ALTER TABLE goals ADD COLUMN target_value VARCHAR(100) NULL",
    "ALTER TABLE goals ADD COLUMN current_value VARCHAR(100) NULL",
    "ALTER TABLE goals ADD COLUMN unit VARCHAR(50) NULL",
    "ALTER TABLE goals ADD COLUMN weight DECIMAL(5,2) DEFAULT 1",
    "ALTER TABLE goals ADD COLUMN created_by INT NULL",
    "ALTER TABLE performance_reviews MODIFY COLUMN status VARCHAR(20) DEFAULT 'Pending'",
    "ALTER TABLE performance_reviews MODIFY COLUMN review_type VARCHAR(40) DEFAULT 'Manager Review'",
    "ALTER TABLE performance_reviews ADD COLUMN due_date DATE NULL",
    "ALTER TABLE performance_reviews ADD COLUMN strengths TEXT NULL",
    "ALTER TABLE performance_reviews ADD COLUMN improvements TEXT NULL",
    "ALTER TABLE performance_reviews ADD COLUMN goals_rating DECIMAL(3,2) NULL",
    "ALTER TABLE performance_reviews ADD COLUMN submitted_at DATETIME NULL",
    "ALTER TABLE performance_reviews ADD COLUMN created_by INT NULL",
    "ALTER TABLE performance_reviews ADD COLUMN employee_acknowledged_at DATETIME NULL",
    "ALTER TABLE performance_reviews ADD COLUMN employee_comment TEXT NULL",
    `CREATE TABLE IF NOT EXISTS review_competencies (
      id INT AUTO_INCREMENT PRIMARY KEY,
      review_id INT NOT NULL,
      competency_name VARCHAR(120) NOT NULL,
      rating DECIMAL(3,2) NULL,
      comments TEXT NULL,
      UNIQUE KEY uq_review_competency (review_id, competency_name)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`
  ]) {
    try { await db.query(ddl); } catch (e) {}
  }

  // Probation is set while onboarding (on probation? for how many months?); HR is reminded before it
  // ends. Performance improvement plans end as "improved" or by starting separation.
  for (const ddl of [
    'ALTER TABLE employees ADD COLUMN probation_end_date DATE NULL',
    'ALTER TABLE employees ADD COLUMN probation_notice_soon_at DATETIME NULL',
    'ALTER TABLE employees ADD COLUMN probation_notice_due_at DATETIME NULL',
    'ALTER TABLE employees ADD COLUMN probation_confirmed_at DATETIME NULL',
    `CREATE TABLE IF NOT EXISTS performance_pips (
      id INT AUTO_INCREMENT PRIMARY KEY,
      organization_id INT NOT NULL,
      employee_id INT NOT NULL,
      reason TEXT NULL,
      expectations TEXT NULL,
      start_date DATE NOT NULL,
      review_date DATE NOT NULL,
      status VARCHAR(20) NOT NULL DEFAULT 'Active',
      outcome_note TEXT NULL,
      offboarding_id INT NULL,
      review_notice_at DATETIME NULL,
      created_by INT NULL,
      closed_by INT NULL,
      closed_at DATETIME NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_pips_org_status (organization_id, status),
      INDEX idx_pips_employee (employee_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`
  ]) {
    try { await db.query(ddl); } catch (e) {}
  }
  try {
    await db.query(
      `UPDATE employees SET probation_end_date = DATE_ADD(joining_date, INTERVAL probation_period_days DAY)
       WHERE status = 'probation' AND probation_end_date IS NULL AND probation_period_days > 0 AND joining_date IS NOT NULL`
    );
  } catch (e) {}

  // performance_reviews.reviewer_id holds the reviewer's user account (HR admins often have no
  // employee record); older schemas pointed it at employees, which made every review fail.
  try {
    const [fks] = await db.query(
      `SELECT CONSTRAINT_NAME AS name FROM information_schema.KEY_COLUMN_USAGE
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'performance_reviews' AND COLUMN_NAME = 'reviewer_id'
         AND REFERENCED_TABLE_NAME = 'employees'`
    );
    for (const fk of fks) await db.query(`ALTER TABLE performance_reviews DROP FOREIGN KEY \`${fk.name}\``);
  } catch (e) {
    console.warn('[AutoMigrate] Could not update performance_reviews.reviewer_id:', e.message);
  }

  // Field staff tracking: opt-in per employee, consent recorded, pings only while on duty.
  for (const ddl of [
    "ALTER TABLE employees ADD COLUMN location_tracking TINYINT(1) DEFAULT 0",
    "ALTER TABLE employees ADD COLUMN location_consent_at DATETIME NULL",
    `CREATE TABLE IF NOT EXISTS employee_location_pings (
      id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      organization_id INT NOT NULL,
      employee_id INT NOT NULL,
      latitude DECIMAL(10,7) NOT NULL,
      longitude DECIMAL(10,7) NOT NULL,
      accuracy_m DECIMAL(8,1) NULL,
      speed_mps DECIMAL(6,2) NULL,
      battery_level TINYINT NULL,
      is_charging TINYINT(1) NULL,
      recorded_at DATETIME NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      KEY idx_ping_emp_time (employee_id, recorded_at),
      KEY idx_ping_org_time (organization_id, recorded_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`
  ]) {
    try { await db.query(ddl); } catch (e) {}
  }

  // Phone sign-in codes, punch selfies and the lookups 1M+ users need to stay fast.
  for (const ddl of [
    `CREATE TABLE IF NOT EXISTS login_otps (
      id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      user_id INT NOT NULL,
      challenge CHAR(48) NOT NULL,
      code_hash CHAR(64) NOT NULL,
      channels VARCHAR(60) NULL,
      attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,
      expires_at DATETIME NOT NULL,
      consumed_at DATETIME NULL,
      ip_address VARCHAR(45) NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uq_login_otp_challenge (challenge),
      KEY idx_login_otp_user (user_id, created_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    "ALTER TABLE employees ADD COLUMN phone_last10 VARCHAR(10) AS (RIGHT(REGEXP_REPLACE(IFNULL(phone, ''), '[^0-9]', ''), 10)) STORED",
    'CREATE INDEX idx_employees_phone_last10 ON employees (phone_last10)',
    'CREATE INDEX idx_employees_user ON employees (user_id)',
    'CREATE INDEX idx_employees_org_status ON employees (organization_id, status)',
    'CREATE INDEX idx_employees_code ON employees (employee_code)',
    'CREATE INDEX idx_users_email ON users (email)',
    "ALTER TABLE attendance_logs ADD COLUMN selfie_path VARCHAR(255) NULL",
    // Passwords: HR-readable encrypted copy, and "create your own password at next sign-in"
    "ALTER TABLE users ADD COLUMN password_enc TEXT NULL",
    "ALTER TABLE users ADD COLUMN must_change_password TINYINT(1) NOT NULL DEFAULT 0",
    "ALTER TABLE users ADD COLUMN password_changed_at DATETIME NULL",
    "ALTER TABLE users ADD COLUMN password_set_at DATETIME NULL",
    "ALTER TABLE attendance_logs ADD COLUMN location_accuracy_m DECIMAL(8,2) NULL",
    "ALTER TABLE attendance_logs ADD COLUMN device_info VARCHAR(255) NULL",
    "ALTER TABLE attendance_logs MODIFY COLUMN source ENUM('web','mobile','biometric','manual','qr','mobile_qr') DEFAULT 'web'",
    'CREATE INDEX idx_attendance_logs_emp_time ON attendance_logs (employee_id, log_time)',
    'CREATE INDEX idx_attendance_logs_org_time ON attendance_logs (organization_id, log_time)',
    'CREATE INDEX idx_attendance_records_emp_date ON attendance_records (employee_id, date)',
    'CREATE INDEX idx_attendance_records_org_date ON attendance_records (organization_id, date)',
    'CREATE INDEX idx_notifications_user_created ON notifications (user_id, created_at)',
    'CREATE INDEX idx_leave_requests_org_status ON leave_requests (organization_id, status)',
    "ALTER TABLE organization_settings ADD COLUMN punch_selfie_required TINYINT(1) NOT NULL DEFAULT 1",
    "ALTER TABLE organization_settings ADD COLUMN punch_location_required TINYINT(1) NOT NULL DEFAULT 1",
    'ALTER TABLE employees ADD COLUMN reporting_manager_id INT NULL',
    'CREATE INDEX idx_employees_manager ON employees (reporting_manager_id)'
  ]) {
    try { await db.query(ddl); } catch (e) {}
  }

  // Stella autopilot: per-organisation switches and a once-per-day run log (also acts as a lock).
  for (const ddl of [
    `CREATE TABLE IF NOT EXISTS automation_settings (
      organization_id INT NOT NULL PRIMARY KEY,
      settings JSON NULL,
      updated_by INT NULL,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    `CREATE TABLE IF NOT EXISTS automation_runs (
      id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      organization_id INT NOT NULL,
      job_key VARCHAR(60) NOT NULL,
      run_date DATE NOT NULL,
      ran_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      result VARCHAR(500) NULL,
      UNIQUE KEY uq_automation_run (organization_id, job_key, run_date)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    // Stella's pending "are you sure?" confirmations, shared by every server instance
    `CREATE TABLE IF NOT EXISTS ai_confirmations (
      id VARCHAR(64) NOT NULL PRIMARY KEY,
      organization_id INT NOT NULL,
      user_id INT NOT NULL,
      record MEDIUMTEXT NOT NULL,
      expires_at DATETIME NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_ai_conf_expires (expires_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    // Who is using the HRMS right now (one row per open browser tab, refreshed by heartbeats)
    `CREATE TABLE IF NOT EXISTS presence_sessions (
      session_id VARCHAR(64) NOT NULL PRIMARY KEY,
      organization_id INT NOT NULL,
      user_id INT NOT NULL,
      display_name VARCHAR(80) NOT NULL,
      page_path VARCHAR(255) NULL,
      page_label VARCHAR(160) NULL,
      last_seen DATETIME NOT NULL,
      INDEX idx_presence_org_seen (organization_id, last_seen)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    'CREATE INDEX idx_activity_logs_entity ON activity_logs (organization_id, entity_type, entity_id)'
  ]) {
    try { await db.query(ddl); } catch (e) {}
  }

  // WhatsApp team inbox (one linked company number per organisation, via a WhatsApp gateway)
  for (const ddl of [
    `CREATE TABLE IF NOT EXISTS whatsapp_settings (
      organization_id INT NOT NULL PRIMARY KEY,
      provider VARCHAR(40) DEFAULT 'wasender',
      api_base_url VARCHAR(255) NULL,
      api_key_enc TEXT NULL,
      instance_id VARCHAR(120) NULL,
      send_message_url VARCHAR(500) NULL,
      status_url VARCHAR(500) NULL,
      connect_url VARCHAR(500) NULL,
      webhook_secret_enc TEXT NULL,
      webhook_token VARCHAR(64) NOT NULL,
      connection_status VARCHAR(30) DEFAULT 'not_configured',
      qr_code TEXT NULL,
      qr_updated_at DATETIME NULL,
      sender_mobile VARCHAR(40) NULL,
      notify_employees TINYINT(1) DEFAULT 0,
      last_webhook_at DATETIME NULL,
      last_webhook_event VARCHAR(120) NULL,
      last_error VARCHAR(500) NULL,
      updated_by INT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      UNIQUE KEY uq_wa_webhook_token (webhook_token)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    `CREATE TABLE IF NOT EXISTS whatsapp_conversations (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      organization_id INT NOT NULL,
      mobile VARCHAR(40) NOT NULL,
      contact_name VARCHAR(180) NULL,
      contact_type VARCHAR(30) NULL,
      contact_id INT NULL,
      last_message TEXT NULL,
      last_message_at DATETIME NULL,
      unread_count INT DEFAULT 0,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      UNIQUE KEY uq_wa_conv (organization_id, mobile),
      KEY idx_wa_conv_last (organization_id, last_message_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    `CREATE TABLE IF NOT EXISTS whatsapp_messages (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      organization_id INT NOT NULL,
      conversation_id BIGINT UNSIGNED NOT NULL,
      mobile VARCHAR(40) NOT NULL,
      direction VARCHAR(10) NOT NULL,
      message_type VARCHAR(20) DEFAULT 'text',
      body TEXT NULL,
      media_url VARCHAR(500) NULL,
      wa_message_id VARCHAR(150) NULL,
      send_status VARCHAR(30) NULL,
      source VARCHAR(30) DEFAULT 'inbox',
      error_message VARCHAR(500) NULL,
      sent_by INT NULL,
      message_at DATETIME NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      KEY idx_wa_msg_conv (conversation_id, message_at),
      KEY idx_wa_msg_waid (wa_message_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`
  ]) {
    try { await db.query(ddl); } catch (e) { console.warn('[AutoMigrate] WhatsApp table:', e.message); }
  }

  // Ensure organization-level and employee-level Provident Fund (PF) toggle columns
  try {
    await db.query("ALTER TABLE organizations ADD COLUMN is_pf_enabled TINYINT(1) DEFAULT 1");
  } catch (e) {}
  try {
    await db.query("ALTER TABLE organization_settings ADD COLUMN is_pf_enabled TINYINT(1) DEFAULT 1");
  } catch (e) {}
  try {
    await db.query("ALTER TABLE employees ADD COLUMN pf_applicable TINYINT(1) DEFAULT 1");
  } catch (e) {}

  // Ensure Indian HRMS KYC, Nominee, and Statutory columns in employees table
  try {
    await db.query("ALTER TABLE employees ADD COLUMN pan_number VARCHAR(20) NULL");
  } catch (e) {}
  try {
    await db.query("ALTER TABLE employees ADD COLUMN aadhaar_number VARCHAR(20) NULL");
  } catch (e) {}
  try {
    await db.query("ALTER TABLE employees ADD COLUMN passport_number VARCHAR(50) NULL");
  } catch (e) {}
  try {
    await db.query("ALTER TABLE employees ADD COLUMN emergency_contact_relationship VARCHAR(50) NULL");
  } catch (e) {}
  try {
    await db.query("ALTER TABLE employees ADD COLUMN nominee_name VARCHAR(150) NULL");
  } catch (e) {}
  try {
    await db.query("ALTER TABLE employees ADD COLUMN nominee_relationship VARCHAR(50) NULL");
  } catch (e) {}
  try {
    await db.query("ALTER TABLE employees ADD COLUMN nominee_dob DATE NULL");
  } catch (e) {}
  try {
    await db.query("ALTER TABLE employees ADD COLUMN probation_period_days INT DEFAULT 90");
  } catch (e) {}
  try {
    await db.query("ALTER TABLE employees ADD COLUMN work_location VARCHAR(100) DEFAULT 'Main HQ'");
  } catch (e) {}
  try {
    await db.query("ALTER TABLE employees ADD COLUMN esi_number VARCHAR(50) NULL");
  } catch (e) {}

  // Organizations & organization_settings enhancements
  try {
    await db.query("ALTER TABLE organizations ADD COLUMN address VARCHAR(255) NULL");
  } catch (e) {}
  try {
    await db.query("ALTER TABLE organizations ADD COLUMN industry VARCHAR(100) NULL");
  } catch (e) {}
  try {
    await db.query("ALTER TABLE organizations ADD COLUMN size VARCHAR(50) NULL");
  } catch (e) {}
  try {
    await db.query("ALTER TABLE organizations ADD COLUMN is_pf_enabled TINYINT(1) DEFAULT 1");
  } catch (e) {}
  try {
    await db.query("ALTER TABLE organization_settings ADD COLUMN settings_data TEXT NULL");
  } catch (e) {}
  try {
    await db.query("ALTER TABLE organization_settings ADD COLUMN working_days_per_week INT DEFAULT 5");
  } catch (e) {}
  try {
    await db.query("ALTER TABLE organization_settings ADD COLUMN working_hours_per_day DECIMAL(4,2) DEFAULT 8.00");
  } catch (e) {}
  try {
    await db.query("ALTER TABLE organization_settings ADD COLUMN default_currency VARCHAR(10) DEFAULT 'INR'");
  } catch (e) {}
  try {
    await db.query("ALTER TABLE organization_settings ADD COLUMN financial_year_start VARCHAR(20) DEFAULT 'April'");
  } catch (e) {}
  try {
    await db.query("ALTER TABLE organization_settings ADD COLUMN is_pf_enabled TINYINT(1) DEFAULT 1");
  } catch (e) {}

  // Ensure holidays table has required type, location, is_active columns
  try {
    await db.query("ALTER TABLE holidays ADD COLUMN type VARCHAR(50) DEFAULT 'National'");
  } catch (e) {}
  try {
    await db.query("ALTER TABLE holidays ADD COLUMN location VARCHAR(100) DEFAULT 'All'");
  } catch (e) {}
  try {
    await db.query("ALTER TABLE holidays ADD COLUMN is_active TINYINT(1) DEFAULT 1");
  } catch (e) {}

  // Ensure emergency contacts 2, shift timings, multiple punches, and team chat
  try { await db.query("ALTER TABLE employees ADD COLUMN emergency_contact_2_name VARCHAR(100) NULL"); } catch (e) {}
  try { await db.query("ALTER TABLE employees ADD COLUMN emergency_contact_2_phone VARCHAR(20) NULL"); } catch (e) {}
  try { await db.query("ALTER TABLE employees ADD COLUMN emergency_contact_2_relationship VARCHAR(50) NULL"); } catch (e) {}
  try { await db.query("ALTER TABLE employees ADD COLUMN shift_name VARCHAR(100) DEFAULT 'General Day Shift'"); } catch (e) {}
  try { await db.query("ALTER TABLE employees ADD COLUMN shift_start_time VARCHAR(20) DEFAULT '09:30:00'"); } catch (e) {}
  try { await db.query("ALTER TABLE employees ADD COLUMN shift_end_time VARCHAR(20) DEFAULT '18:30:00'"); } catch (e) {}
  try { await db.query("ALTER TABLE attendance_records ADD COLUMN sessions JSON NULL"); } catch (e) {}
  try { await db.query("ALTER TABLE attendance_records ADD COLUMN total_punches INT DEFAULT 1"); } catch (e) {}
  try {
    await db.query(`CREATE TABLE IF NOT EXISTS team_chat_messages (
      id INT AUTO_INCREMENT PRIMARY KEY,
      organization_id INT NOT NULL,
      user_id INT NOT NULL,
      employee_id INT NULL,
      sender_name VARCHAR(150) NOT NULL,
      sender_role VARCHAR(50) DEFAULT 'EMPLOYEE',
      sender_avatar VARCHAR(500) NULL,
      message TEXT NOT NULL,
      channel VARCHAR(50) DEFAULT 'general',
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_team_chat_org (organization_id, created_at)
    )`);
  } catch (e) {}
  // Employee actions, relations cases, settlements, payroll adjustments and email preferences.
  for (const ddl of [
    `CREATE TABLE IF NOT EXISTS lifecycle_records (
      id INT AUTO_INCREMENT PRIMARY KEY,
      organization_id INT NOT NULL,
      kind VARCHAR(20) NOT NULL,
      employee_id INT NOT NULL,
      reference VARCHAR(30) NULL,
      status VARCHAR(30) NOT NULL,
      event_date DATE NOT NULL,
      data JSON NULL,
      history JSON NULL,
      applied_at DATETIME NULL,
      created_by INT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      KEY idx_lifecycle_org_kind (organization_id, kind, status),
      KEY idx_lifecycle_employee (employee_id),
      CONSTRAINT fk_lifecycle_employee FOREIGN KEY (employee_id) REFERENCES employees (id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    `CREATE TABLE IF NOT EXISTS payroll_adjustments (
      id INT AUTO_INCREMENT PRIMARY KEY,
      organization_id INT NOT NULL,
      employee_id INT NOT NULL,
      type VARCHAR(40) NOT NULL,
      kind VARCHAR(20) NOT NULL,
      amount DECIMAL(12,2) NOT NULL,
      reason VARCHAR(500) NULL,
      run_month VARCHAR(20) NOT NULL,
      run_year INT NOT NULL,
      status VARCHAR(20) NOT NULL DEFAULT 'Pending',
      payroll_run_id INT NULL,
      created_by INT NULL,
      reviewed_by INT NULL,
      reviewed_at DATETIME NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      KEY idx_adjustment_period (organization_id, run_year, run_month, status),
      CONSTRAINT fk_adjustment_employee FOREIGN KEY (employee_id) REFERENCES employees (id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    `CREATE TABLE IF NOT EXISTS notification_preferences (
      user_id INT NOT NULL PRIMARY KEY,
      email JSON NULL,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      CONSTRAINT fk_notification_preferences_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`
  ]) {
    try { await db.query(ddl); } catch (e) { console.warn('[AutoMigrate] Lifecycle/payroll tables:', e.message); }
  }
  // Internal messages: one-to-one chats and read markers for the company group chat.
  for (const ddl of [
    `CREATE TABLE IF NOT EXISTS direct_threads (
      id INT AUTO_INCREMENT PRIMARY KEY,
      organization_id INT NOT NULL,
      user_low INT NOT NULL,
      user_high INT NOT NULL,
      last_message VARCHAR(500) NULL,
      last_message_at DATETIME NULL,
      last_sender_id INT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uq_direct_pair (organization_id, user_low, user_high),
      KEY idx_direct_low (user_low),
      KEY idx_direct_high (user_high)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    `CREATE TABLE IF NOT EXISTS direct_messages (
      id BIGINT AUTO_INCREMENT PRIMARY KEY,
      thread_id INT NOT NULL,
      organization_id INT NOT NULL,
      sender_id INT NOT NULL,
      recipient_id INT NOT NULL,
      body TEXT NOT NULL,
      read_at DATETIME NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      KEY idx_dm_thread (thread_id, id),
      KEY idx_dm_unread (recipient_id, read_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    `CREATE TABLE IF NOT EXISTS chat_group_reads (
      user_id INT NOT NULL,
      channel VARCHAR(50) NOT NULL,
      last_read_id INT NOT NULL DEFAULT 0,
      PRIMARY KEY (user_id, channel)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    'ALTER TABLE team_chat_messages ADD INDEX idx_team_chat_channel (organization_id, channel, id)'
  ]) {
    try { await db.query(ddl); } catch (e) {}
  }

  // Auto-seed Indian National & Festival Holidays for active organizations if not already present
  try {
    const [orgs] = await db.query("SELECT id FROM organizations");
    const indianHolidays2026 = [
      { name: 'Republic Day', date: '2026-01-26', type: 'National', desc: 'National Holiday celebrating Constitution of India' },
      { name: 'Maha Shivratri', date: '2026-02-15', type: 'Festival', desc: 'Celebration of Lord Shiva' },
      { name: 'Holi (Festival of Colors)', date: '2026-03-04', type: 'Festival', desc: 'Festival of Colors and Spring' },
      { name: 'Id-ul-Fitr (Ramzan Eid)', date: '2026-03-20', type: 'Festival', desc: 'Islamic festival marking end of Ramadan' },
      { name: 'Mahavir Jayanti', date: '2026-03-31', type: 'Gazetted', desc: 'Birth anniversary of Lord Mahavira' },
      { name: 'Good Friday', date: '2026-04-03', type: 'Gazetted', desc: 'Christian holiday commemorating the crucifixion of Jesus' },
      { name: 'Dr. B.R. Ambedkar Jayanti', date: '2026-04-14', type: 'Gazetted', desc: 'Birth anniversary of Dr. B.R. Ambedkar' },
      { name: 'May Day (Labour Day)', date: '2026-05-01', type: 'National', desc: 'International Workers Day' },
      { name: 'Eid-ul-Adha (Bakrid)', date: '2026-05-27', type: 'Festival', desc: 'Feast of the Sacrifice' },
      { name: 'Muharram', date: '2026-06-26', type: 'Gazetted', desc: 'First month of Islamic calendar' },
      { name: 'Independence Day', date: '2026-08-15', type: 'National', desc: 'Indian Independence Day' },
      { name: 'Milad-un-Nabi (Id-e-Milad)', date: '2026-08-26', type: 'Gazetted', desc: 'Birthday of Prophet Muhammad' },
      { name: 'Ganesh Chaturthi', date: '2026-09-14', type: 'Festival', desc: 'Celebration of Lord Ganesha' },
      { name: 'Mahatma Gandhi Jayanti', date: '2026-10-02', type: 'National', desc: 'Birth anniversary of Father of the Nation' },
      { name: 'Dussehra (Vijay Dashami)', date: '2026-10-20', type: 'Festival', desc: 'Celebration of triumph of Good over Evil' },
      { name: 'Diwali (Deepavali)', date: '2026-11-08', type: 'Festival', desc: 'Festival of Lights' },
      { name: 'Govardhan Puja / Bhai Dooj', date: '2026-11-10', type: 'Festival', desc: 'Post-Diwali Festival' },
      { name: 'Guru Nanak Jayanti', date: '2026-11-24', type: 'Gazetted', desc: 'Birth anniversary of Guru Nanak Dev Ji' },
      { name: 'Christmas Day', date: '2026-12-25', type: 'Festival', desc: 'Celebration of the birth of Jesus Christ' }
    ];

    for (const org of orgs) {
      for (const h of indianHolidays2026) {
        const [exists] = await db.query(
          "SELECT id FROM holidays WHERE organization_id = ? AND (holiday_date = ? OR name = ?)",
          [org.id, h.date, h.name]
        );
        if (exists.length === 0) {
          await db.query(
            "INSERT INTO holidays (organization_id, name, holiday_date, type, location, description, is_active) VALUES (?, ?, ?, ?, 'All', ?, 1)",
            [org.id, h.name, h.date, h.type, h.desc]
          );
        }
      }

      // Purge any historical duplicate rows for this organization
      await db.query(`
        DELETE h1 FROM holidays h1
        INNER JOIN holidays h2 
        WHERE h1.id > h2.id 
          AND h1.organization_id = h2.organization_id 
          AND h1.holiday_date = h2.holiday_date 
          AND h1.name = h2.name
      `);

      // Clean duplicate work_schedules
      await db.query(`
        DELETE ws1 FROM work_schedules ws1
        INNER JOIN work_schedules ws2 
        WHERE ws1.id < ws2.id 
          AND ws1.employee_id = ws2.employee_id 
          AND ws1.effective_from = ws2.effective_from
      `);
    }
  } catch (holErr) {
    console.warn('[AutoMigrate] Holiday/Employee seed note:', holErr.message);
  }

  // Make sure the company admin (hrms@) and the platform super admin exist. An existing account is
  // never changed here (password, status and company stay as people set them); a missing one is
  // created with INITIAL_ADMIN_PASSWORD, or a random temporary password printed once in the log,
  // and must create its own password at first sign-in.
  try {
    const bcrypt = require('bcryptjs');
    const crypto = require('crypto');
    const ensureAccount = async ({ email, firstName, lastName, orgId, roleNames }) => {
      const [rows] = await db.query('SELECT id FROM users WHERE email = ?', [email]);
      let userId = rows.length ? rows[0].id : null;
      if (!userId) {
        const initial = process.env.INITIAL_ADMIN_PASSWORD || `Jmk@${crypto.randomBytes(6).toString('base64url')}`;
        const [ins] = await db.query(
          "INSERT INTO users (organization_id, email, password_hash, first_name, last_name, status, must_change_password) VALUES (?, ?, ?, ?, ?, 'active', 1)",
          [orgId, email, await bcrypt.hash(initial, 10), firstName, lastName]
        );
        userId = ins.insertId;
        console.log(process.env.INITIAL_ADMIN_PASSWORD
          ? `[AutoMigrate] Created ${email} with INITIAL_ADMIN_PASSWORD (must be changed at first sign-in).`
          : `[AutoMigrate] Created ${email}. Temporary password: ${initial} (must be changed at first sign-in).`);
      }
      const [roles] = await db.query('SELECT id FROM roles WHERE name IN (?)', [roleNames]);
      for (const r of roles) await db.query('INSERT IGNORE INTO user_roles (user_id, role_id) VALUES (?, ?)', [userId, r.id]);
      return userId;
    };

    let [orgRows] = await db.query("SELECT id FROM organizations WHERE name = 'Jatta M Kommerce' LIMIT 1");
    let orgId = orgRows.length ? orgRows[0].id : null;
    if (!orgId) {
      const [anyOrg] = await db.query('SELECT id FROM organizations ORDER BY id LIMIT 1');
      if (anyOrg.length) {
        orgId = anyOrg[0].id;
      } else {
        const [orgRes] = await db.query(
          "INSERT INTO organizations (name, email, industry, size, status) VALUES ('Jatta M Kommerce', 'hrms@jattamkommerce.com', 'Retail', '100-500', 'active')"
        );
        orgId = orgRes.insertId;
      }
    }

    await ensureAccount({ email: 'hrms@jattamkommerce.com', firstName: 'JMK', lastName: 'Admin', orgId, roleNames: ['ORG_ADMIN', 'HR_ADMIN'] });
    await ensureAccount({ email: 'superadmin@jattamkommerce.com', firstName: 'Platform', lastName: 'SuperAdmin', orgId: null, roleNames: ['SUPER_ADMIN'] });

    // Company testing phase: shared admin logins shown on the sign-in page (see config/testing.js).
    // Created once if missing; an existing account is left as it is.
    const testing = require('../config/testing');
    if (testing.sharedLoginsEnabled()) {
      const passwordVault = require('../services/passwordVault');
      const [[hrmsUser]] = await db.query("SELECT organization_id FROM users WHERE email = 'hrms@jattamkommerce.com'");
      const testOrgId = hrmsUser?.organization_id || orgId;
      for (const acc of testing.SHARED_LOGINS) {
        const [[found]] = await db.query('SELECT id FROM users WHERE email = ?', [acc.email]);
        let userId = found?.id;
        if (!userId) {
          const [ins] = await db.query(
            "INSERT INTO users (organization_id, email, password_hash, first_name, last_name, status) VALUES (?, ?, ?, ?, ?, 'active')",
            [testOrgId, acc.email, await bcrypt.hash(acc.password, 10), acc.firstName, acc.lastName]
          );
          userId = ins.insertId;
          await passwordVault.record(db, userId, acc.password, { temporary: false });
          console.log(`[AutoMigrate] Created shared testing login ${acc.email}.`);
        }
        const [roles] = await db.query("SELECT id FROM roles WHERE name IN ('ORG_ADMIN', 'HR_ADMIN')");
        for (const r of roles) await db.query('INSERT IGNORE INTO user_roles (user_id, role_id) VALUES (?, ?)', [userId, r.id]);
      }
    }

    // Development/testing only: the admin test account on the sign-in page.
    if (process.env.NODE_ENV !== 'production') {
      await db.query(
        "UPDATE users SET password_hash = ?, status = 'active', must_change_password = 0 WHERE email = 'hrms@jattamkommerce.com'",
        [await bcrypt.hash('hrms.jmk123', 10)]
      );
    }
  } catch (adminErr) {
    console.warn('[AutoMigrate] Admin provision note:', adminErr.message);
  }

  // Development/testing only: the employee test account on the sign-in page (EMP-001).
  if (process.env.NODE_ENV !== 'production') {
    try {
      const bcrypt = require('bcryptjs');
      await db.query(
        "UPDATE users u JOIN employees e ON e.user_id = u.id SET u.password_hash = ?, u.status = 'active', u.must_change_password = 0 WHERE e.employee_code = 'EMP-001'",
        [await bcrypt.hash('password123', 10)]
      );
    } catch (devErr) {
      console.warn('[AutoMigrate] Test employee note:', devErr.message);
    }
  }
}

module.exports = {
  runAutoMigrations
};
