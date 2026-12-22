/**
 * Next-round message: when the decision is "next round" (shortlisted), the candidate is emailed
 * automatically with the details HR gave (which round, when, where). The details and the email's
 * delivery are kept on the interview so the report can show them and HR can send it again.
 */
exports.up = async function up(knex) {
  await knex.schema.alterTable('aib_interviews', (t) => {
    t.text('next_round_json').nullable(); // { round, when, where, note }
    t.string('next_round_email_status', 20).nullable(); // pending | sent | failed | not_configured | skipped
    t.text('next_round_email_error').nullable();
    t.datetime('next_round_email_sent_at').nullable();
  });
};

exports.down = async function down(knex) {
  await knex.schema.alterTable('aib_interviews', (t) => {
    t.dropColumn('next_round_json');
    t.dropColumn('next_round_email_status');
    t.dropColumn('next_round_email_error');
    t.dropColumn('next_round_email_sent_at');
  });
};
