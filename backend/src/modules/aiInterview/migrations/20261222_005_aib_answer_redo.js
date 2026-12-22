/**
 * Review before submit (blueprint §15: "Review / submit — confirm recording; retry per policy").
 * After recording an answer the candidate can watch nothing is lost and either submit it or record it
 * again, as many times as the role allows. Earlier recordings are kept and linked (status 'redone'),
 * never overwritten (blueprint §03).
 */
exports.up = async function up(knex) {
  await knex.schema.alterTable('aib_question_sets', (t) => {
    t.integer('answer_redos').notNullable().defaultTo(1); // how many times a candidate may record one answer again (0-2)
  });
};

exports.down = async function down(knex) {
  await knex.schema.alterTable('aib_question_sets', (t) => t.dropColumn('answer_redos'));
};
