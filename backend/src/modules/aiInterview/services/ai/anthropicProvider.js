const Anthropic = require('@anthropic-ai/sdk');

/**
 * Claude through the official SDK. Structured outputs keep the reply to the JSON schema; server-side
 * fallbacks re-run a declined request on Anthropic's recommended model instead of failing the scoring.
 */
class AnthropicProvider {
  constructor({ model }) {
    // Reads ANTHROPIC_API_KEY (or another credential the SDK finds) from the environment.
    this.client = new Anthropic({ maxRetries: 3, timeout: 10 * 60 * 1000 });
    this.model = model;
    this.name = 'anthropic';
  }

  async completeJson({ system, user, schema }) {
    const response = await this.client.beta.messages.create({
      model: this.model,
      max_tokens: 16000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'medium', format: { type: 'json_schema', schema } },
      system,
      messages: [{ role: 'user', content: user }],
    });

    if (response.stop_reason === 'refusal') {
      throw new Error(`The AI model declined to score this interview${response.stop_details?.category ? ` (${response.stop_details.category})` : ''}`);
    }
    if (response.stop_reason === 'max_tokens') throw new Error('The AI reply was cut off before it finished');

    const text = response.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
    return JSON.parse(text);
  }
}

module.exports = { AnthropicProvider };
