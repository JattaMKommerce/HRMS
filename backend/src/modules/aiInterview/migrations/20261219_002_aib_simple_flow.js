/**
 * The simple hiring flow (Dec 2026): admins write each question with the answer they expect, and an
 * interview ends on its own when the candidate leaves the interview page (they accept this in the terms).
 */
exports.up = async function up(knex) {
  await knex.schema.alterTable('aib_questions', (t) => {
    t.text('expected_answer').nullable(); // what a good answer says; the AI and the reviewers rate against it
  });
  await knex.schema.alterTable('aib_question_sets', (t) => {
    t.boolean('end_on_tab_switch').notNullable().defaultTo(true);
  });
  await knex.schema.alterTable('aib_interviews', (t) => {
    t.string('ended_reason', 30).nullable(); // left_tab: the interview ended because the candidate left the page
  });
};

exports.down = async function down(knex) {
  await knex.schema.alterTable('aib_interviews', (t) => t.dropColumn('ended_reason'));
  await knex.schema.alterTable('aib_question_sets', (t) => t.dropColumn('end_on_tab_switch'));
  await knex.schema.alterTable('aib_questions', (t) => t.dropColumn('expected_answer'));
};
