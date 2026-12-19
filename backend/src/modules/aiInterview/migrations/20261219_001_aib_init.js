/**
 * AI interview module for the HRMS (Dec 2026). Its own tables all start with aib_ so they never clash with
 * HRMS tables (the HRMS already has `interviews` and `candidates`). Candidates and staff are the HRMS's
 * own `candidates` and `users` rows; ids pointing at them are plain INT columns without foreign keys,
 * because the HRMS deletes its rows itself. Every top-level row carries organization_id.
 *
 * Versioned question sets that cannot change once published, a snapshot per interview, answer attempts
 * kept rather than overwritten, AI rating proposals kept apart from human ratings, a score computed in
 * code, stage scores, decisions, an audit trail and a durable job table. JSON is stored as text; times
 * keep milliseconds (DATETIME(3)) so job timing and event order are exact.
 */

exports.up = async function up(knex) {
  await knex.schema.createTable('aib_question_sets', (t) => {
    t.increments('id').primary();
    t.integer('organization_id').notNullable();
    t.integer('job_opening_id').nullable(); // HRMS job_openings.id; imported candidates are filed under it
    t.integer('family_id').unsigned().nullable(); // same for every version of one set (= id of version 1)
    t.integer('version').notNullable().defaultTo(1);
    t.string('status', 20).notNullable().defaultTo('draft'); // draft | published | archived
    t.string('title', 200).notNullable();
    t.string('job_role', 200).nullable();
    t.string('brand', 80).nullable(); // TripGalileo, WOWGOA, WOWHOMESTAYS, BeyondAI...
    t.text('description').nullable();
    t.text('instructions').nullable(); // shown to the candidate before they start
    t.text('languages_json').nullable(); // e.g. ["en-IN","hi-IN"]
    t.boolean('allow_audio_only').notNullable().defaultTo(true);
    t.boolean('allow_text_mode').notNullable().defaultTo(true);
    t.integer('prep_sec').notNullable().defaultTo(15);
    t.text('thresholds_json').nullable(); // {"low_match":65,"priority":80}
    t.text('competency_minima_json').nullable(); // {"Recruitment":15}
    t.text('stage_weights_json').nullable(); // {"ai":30,"founder":40,"practical":30}
    t.dateTime('published_at', { precision: 3 }).nullable();
    t.integer('published_by').nullable(); // HRMS users.id
    t.integer('created_by').nullable(); // HRMS users.id
    t.dateTime('created_at', { precision: 3 }).notNullable().defaultTo(knex.fn.now(3));
    t.dateTime('updated_at', { precision: 3 }).notNullable().defaultTo(knex.fn.now(3));
    t.unique(['family_id', 'version']);
  });

  await knex.schema.createTable('aib_questions', (t) => {
    t.increments('id').primary();
    t.integer('question_set_id').unsigned().notNullable().references('id').inTable('aib_question_sets').onDelete('CASCADE');
    t.integer('position').notNullable();
    t.string('code', 20).nullable(); // e.g. Q04
    t.string('type', 20).notNullable(); // spoken | mcq
    t.text('prompt').notNullable();
    t.text('options_json').nullable(); // mcq choices
    t.integer('correct_option').nullable();
    t.string('competency', 80).nullable();
    t.decimal('weight', 6, 2).notNullable().defaultTo(0);
    t.boolean('scored').notNullable().defaultTo(true); // false = eligibility/setup, never sent to the AI
    t.boolean('required').notNullable().defaultTo(true);
    t.integer('time_limit_sec').notNullable().defaultTo(150);
    t.integer('prep_sec').nullable(); // overrides the set's prep time
    t.text('anchors_json').nullable(); // {"0":"..","1":"..",...,"5":".."}
    t.text('guidance').nullable(); // extra notes for the evaluator; never shown to the candidate
    t.text('clarifications_json').nullable(); // approved neutral clarifications the candidate can ask for
    t.index(['question_set_id', 'position']);
  });

  await knex.schema.createTable('aib_import_batches', (t) => {
    t.increments('id').primary();
    t.integer('organization_id').notNullable();
    t.string('filename', 255).nullable();
    t.string('source', 40).notNullable().defaultTo('apna');
    t.integer('question_set_id').unsigned().nullable().references('id').inTable('aib_question_sets').onDelete('SET NULL');
    t.integer('user_id').nullable(); // HRMS users.id
    t.integer('rows_total').notNullable().defaultTo(0);
    t.integer('rows_created').notNullable().defaultTo(0);
    t.integer('rows_skipped').notNullable().defaultTo(0);
    t.text('report_json', 'mediumtext').nullable();
    t.dateTime('created_at', { precision: 3 }).notNullable().defaultTo(knex.fn.now(3));
  });

  // Extra details for an HRMS candidate that the HRMS has no column for (other sheet columns, the batch).
  await knex.schema.createTable('aib_candidate_info', (t) => {
    t.integer('candidate_id').primary(); // HRMS candidates.id
    t.integer('organization_id').notNullable();
    t.string('external_ref', 120).nullable();
    t.text('extra_json').nullable();
    t.integer('import_batch_id').unsigned().nullable().references('id').inTable('aib_import_batches').onDelete('SET NULL');
    t.dateTime('created_at', { precision: 3 }).notNullable().defaultTo(knex.fn.now(3));
    t.dateTime('updated_at', { precision: 3 }).notNullable().defaultTo(knex.fn.now(3));
  });

  await knex.schema.createTable('aib_interviews', (t) => {
    t.increments('id').primary();
    t.integer('organization_id').notNullable();
    t.integer('candidate_id').notNullable(); // HRMS candidates.id
    t.integer('question_set_id').unsigned().notNullable().references('id').inTable('aib_question_sets');
    t.string('token_hash', 64).notNullable().unique(); // only a hash; a new link replaces the old one
    // invited | consented | in_progress | paused | submitted | review_required | reviewed | closed
    // | expired | withdrawn | cancelled | needs_support
    t.string('status', 20).notNullable().defaultTo('invited');
    t.dateTime('expires_at', { precision: 3 }).notNullable();
    t.dateTime('invited_at', { precision: 3 }).notNullable().defaultTo(knex.fn.now(3));
    t.string('email_status', 20).notNullable().defaultTo('pending'); // pending | sent | failed | not_configured | skipped
    t.text('email_error').nullable();
    t.dateTime('email_sent_at', { precision: 3 }).nullable();
    t.string('otp_hash', 64).nullable();
    t.dateTime('otp_expires_at', { precision: 3 }).nullable();
    t.integer('otp_attempts').notNullable().defaultTo(0);
    t.dateTime('otp_sent_at', { precision: 3 }).nullable();
    t.dateTime('verified_at', { precision: 3 }).nullable();
    t.string('consent_version', 20).nullable();
    t.dateTime('consent_at', { precision: 3 }).nullable();
    t.string('consent_ip', 64).nullable();
    t.text('consent_user_agent').nullable();
    t.string('answer_mode', 10).nullable(); // video | audio | text
    t.string('language', 10).nullable();
    t.dateTime('started_at', { precision: 3 }).nullable();
    t.dateTime('submitted_at', { precision: 3 }).nullable();
    t.integer('current_position').notNullable().defaultTo(0);
    t.string('session_key_hash', 64).nullable(); // rotated on every (re)start; older tabs are refused
    t.text('device_json').nullable();
    t.text('snapshot_json', 'mediumtext').nullable(); // the question set as it was when the candidate started
    t.string('snapshot_hash', 64).nullable();
    t.integer('question_count').notNullable().defaultTo(0);
    t.string('ai_status', 20).notNullable().defaultTo('pending'); // pending | running | done | failed | disabled
    t.text('ai_error').nullable();
    t.text('score_json', 'mediumtext').nullable(); // computed scoring result (AI-proposed and HR-validated)
    t.decimal('ai_score', 6, 2).nullable();
    t.decimal('validated_score', 6, 2).nullable();
    t.string('routing', 24).nullable(); // INCOMPLETE | LOW_MATCH_REVIEW | REVIEW | PRIORITY_REVIEW
    t.decimal('combined_score', 6, 2).nullable();
    t.dateTime('reviewed_at', { precision: 3 }).nullable();
    t.integer('reviewed_by').nullable(); // HRMS users.id
    t.string('decision', 20).notNullable().defaultTo('pending'); // pending | shortlisted | on_hold | rejected | selected
    t.text('decision_reason').nullable();
    t.integer('decision_by').nullable(); // HRMS users.id
    t.dateTime('decision_at', { precision: 3 }).nullable();
    t.text('recruiter_notes').nullable();
    t.dateTime('media_deleted_at', { precision: 3 }).nullable();
    t.integer('created_by').nullable(); // HRMS users.id
    t.dateTime('created_at', { precision: 3 }).notNullable().defaultTo(knex.fn.now(3));
    t.index(['organization_id', 'status', 'created_at']);
    t.index(['candidate_id']);
  });

  await knex.schema.createTable('aib_answer_attempts', (t) => {
    t.increments('id').primary();
    t.integer('interview_id').unsigned().notNullable().references('id').inTable('aib_interviews').onDelete('CASCADE');
    t.integer('position').notNullable();
    t.integer('question_id').unsigned().nullable();
    t.integer('attempt_no').notNullable();
    t.string('status', 20).notNullable().defaultTo('recording'); // recording | submitted | abandoned
    t.boolean('is_final').notNullable().defaultTo(false);
    t.string('mode', 10).notNullable(); // video | audio | text | choice
    t.string('language', 10).nullable();
    t.dateTime('started_at', { precision: 3 }).notNullable();
    t.dateTime('submitted_at', { precision: 3 }).nullable();
    t.integer('duration_ms').nullable();
    t.boolean('timed_out').notNullable().defaultTo(false);
    t.boolean('late').notNullable().defaultTo(false);
    t.text('transcript', 'mediumtext').nullable();
    t.text('segments_json', 'mediumtext').nullable(); // [{id,start_ms,end_ms,text}]
    t.integer('selected_option').nullable();
    t.string('recording_file', 255).nullable();
    t.string('recording_mime', 80).nullable();
    t.bigInteger('recording_bytes').notNullable().defaultTo(0);
    t.integer('chunks_received').notNullable().defaultTo(0);
    t.integer('expected_chunks').nullable();
    t.boolean('manifest_ok').nullable();
    t.integer('clarifications_used').notNullable().defaultTo(0);
    t.unique(['interview_id', 'position', 'attempt_no']);
  });

  await knex.schema.createTable('aib_media_chunks', (t) => {
    t.increments('id').primary();
    t.integer('attempt_id').unsigned().notNullable().references('id').inTable('aib_answer_attempts').onDelete('CASCADE');
    t.integer('ordinal').notNullable();
    t.integer('bytes').notNullable();
    t.string('sha256', 64).notNullable();
    t.dateTime('created_at', { precision: 3 }).notNullable().defaultTo(knex.fn.now(3));
    t.unique(['attempt_id', 'ordinal']);
  });

  await knex.schema.createTable('aib_evaluation_runs', (t) => {
    t.increments('id').primary();
    t.integer('interview_id').unsigned().notNullable().references('id').inTable('aib_interviews').onDelete('CASCADE');
    t.string('status', 20).notNullable().defaultTo('running'); // running | done | failed
    t.boolean('is_active').notNullable().defaultTo(false);
    t.string('provider', 40).nullable();
    t.string('model', 120).nullable();
    t.string('prompt_version', 40).nullable();
    t.integer('passes').notNullable().defaultTo(1);
    t.string('input_hash', 64).nullable();
    t.text('error').nullable();
    t.integer('requested_by').nullable(); // HRMS users.id
    t.dateTime('started_at', { precision: 3 }).notNullable().defaultTo(knex.fn.now(3));
    t.dateTime('finished_at', { precision: 3 }).nullable();
  });

  await knex.schema.createTable('aib_question_ratings', (t) => {
    t.increments('id').primary();
    t.integer('run_id').unsigned().notNullable().references('id').inTable('aib_evaluation_runs').onDelete('CASCADE');
    t.integer('attempt_id').unsigned().nullable().references('id').inTable('aib_answer_attempts').onDelete('SET NULL');
    t.integer('position').notNullable();
    t.string('status', 20).notNullable(); // ASSESSED | NOT_ASSESSED
    t.integer('rating').nullable(); // 0-5
    t.text('pass_ratings_json').nullable(); // rating from each evaluator pass
    t.text('evidence_json').nullable(); // [{segment_id,start_ms,end_ms,quote}]
    t.text('reason').nullable();
    t.text('missing_json').nullable();
    t.text('follow_up').nullable();
    t.text('flags_json').nullable();
    t.string('output_hash', 64).nullable();
    t.unique(['run_id', 'position']);
  });

  // Append-only: the newest row for a question applies; older rows stay as history.
  await knex.schema.createTable('aib_human_ratings', (t) => {
    t.increments('id').primary();
    t.integer('interview_id').unsigned().notNullable().references('id').inTable('aib_interviews').onDelete('CASCADE');
    t.integer('position').notNullable();
    t.integer('user_id').nullable(); // HRMS users.id
    t.string('status', 20).notNullable(); // ASSESSED | NOT_ASSESSED
    t.integer('rating').nullable();
    t.text('reason').notNullable();
    t.integer('ai_rating').nullable(); // the proposal shown at the time, for override-rate tracking
    t.dateTime('created_at', { precision: 3 }).notNullable().defaultTo(knex.fn.now(3));
    t.index(['interview_id', 'position']);
  });

  await knex.schema.createTable('aib_stage_scores', (t) => {
    t.increments('id').primary();
    t.integer('interview_id').unsigned().notNullable().references('id').inTable('aib_interviews').onDelete('CASCADE');
    t.string('stage', 20).notNullable(); // founder | practical
    t.integer('user_id').nullable(); // HRMS users.id
    t.decimal('score', 6, 2).notNullable(); // 0-100
    t.text('notes').nullable();
    t.dateTime('created_at', { precision: 3 }).notNullable().defaultTo(knex.fn.now(3));
    t.index(['interview_id', 'stage']);
  });

  await knex.schema.createTable('aib_interview_events', (t) => {
    t.increments('id').primary();
    t.integer('interview_id').unsigned().notNullable().references('id').inTable('aib_interviews').onDelete('CASCADE');
    t.integer('attempt_id').unsigned().nullable().references('id').inTable('aib_answer_attempts').onDelete('SET NULL');
    t.string('type', 40).notNullable();
    t.integer('offset_ms').nullable();
    t.text('data_json').nullable();
    t.dateTime('created_at', { precision: 3 }).notNullable().defaultTo(knex.fn.now(3));
    t.index(['interview_id']);
  });

  await knex.schema.createTable('aib_audit_events', (t) => {
    t.increments('id').primary();
    t.integer('organization_id').nullable();
    t.string('actor_type', 20).notNullable(); // user | candidate | system
    t.integer('actor_id').nullable();
    t.string('action', 60).notNullable();
    t.string('entity_type', 40).nullable();
    t.integer('entity_id').nullable();
    t.text('details_json').nullable();
    t.string('ip', 64).nullable();
    t.dateTime('created_at', { precision: 3 }).notNullable().defaultTo(knex.fn.now(3));
    t.index(['entity_type', 'entity_id']);
    t.index(['organization_id', 'created_at']);
  });

  // Durable work queue (invite emails, OTP emails, evaluation, retention). Idempotent by key.
  await knex.schema.createTable('aib_jobs', (t) => {
    t.increments('id').primary();
    t.string('type', 40).notNullable();
    t.string('idem_key', 190).notNullable().unique();
    t.text('payload_json').nullable();
    t.string('status', 20).notNullable().defaultTo('queued'); // queued | running | done | dead
    t.integer('attempts').notNullable().defaultTo(0);
    t.integer('max_attempts').notNullable().defaultTo(5);
    t.dateTime('run_after', { precision: 3 }).notNullable().defaultTo(knex.fn.now(3));
    t.dateTime('locked_until', { precision: 3 }).nullable();
    t.text('last_error').nullable();
    t.dateTime('created_at', { precision: 3 }).notNullable().defaultTo(knex.fn.now(3));
    t.dateTime('updated_at', { precision: 3 }).notNullable().defaultTo(knex.fn.now(3));
    t.index(['status', 'run_after']);
  });
};

exports.down = async function down(knex) {
  for (const table of [
    'aib_jobs', 'aib_audit_events', 'aib_interview_events', 'aib_stage_scores', 'aib_human_ratings', 'aib_question_ratings',
    'aib_evaluation_runs', 'aib_media_chunks', 'aib_answer_attempts', 'aib_interviews', 'aib_candidate_info',
    'aib_import_batches', 'aib_questions', 'aib_question_sets',
  ]) {
    await knex.schema.dropTableIfExists(table);
  }
};
