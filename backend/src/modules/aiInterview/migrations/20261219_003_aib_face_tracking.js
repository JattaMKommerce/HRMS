/**
 * Face and eye tracking (Dec 2026): per role on or off (camera required when on), the tracking summary of
 * each answer, and an overall attention figure per interview. Disclosed to candidates in the terms; shown
 * to the hiring team next to the video; never part of the score.
 */
exports.up = async function up(knex) {
  await knex.schema.alterTable('aib_question_sets', (t) => {
    t.boolean('face_tracking').notNullable().defaultTo(true);
  });
  await knex.schema.alterTable('aib_answer_attempts', (t) => {
    t.text('proctor_json', 'mediumtext').nullable();
  });
  await knex.schema.alterTable('aib_interviews', (t) => {
    t.decimal('attention_pct', 5, 1).nullable();
    t.text('proctor_json').nullable();
  });
};

exports.down = async function down(knex) {
  await knex.schema.alterTable('aib_interviews', (t) => {
    t.dropColumn('proctor_json');
    t.dropColumn('attention_pct');
  });
  await knex.schema.alterTable('aib_answer_attempts', (t) => t.dropColumn('proctor_json'));
  await knex.schema.alterTable('aib_question_sets', (t) => t.dropColumn('face_tracking'));
};
