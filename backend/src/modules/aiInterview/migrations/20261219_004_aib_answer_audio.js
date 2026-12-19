/** How much sound the microphone picked up during each recorded answer (to spot a muted microphone). */
exports.up = async function up(knex) {
  await knex.schema.alterTable('aib_answer_attempts', (t) => {
    t.text('audio_json').nullable();
  });
};

exports.down = async function down(knex) {
  await knex.schema.alterTable('aib_answer_attempts', (t) => t.dropColumn('audio_json'));
};
