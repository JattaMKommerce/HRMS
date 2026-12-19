const { config } = require('../../config');

let override; // tests only

/** Picks the scoring provider from AI_PROVIDER. Returns null when scoring is off or has no key. */
function getProvider() {
  if (override !== undefined) return override;
  const { ai } = config;
  switch (ai.provider) {
    case 'anthropic':
    case 'claude': {
      const { AnthropicProvider } = require('./anthropicProvider');
      return new AnthropicProvider({ model: ai.anthropicModel });
    }
    case 'groq': {
      if (!ai.groqKey) return null;
      const { OpenAiCompatibleProvider } = require('./httpProviders');
      return new OpenAiCompatibleProvider({ name: 'groq', baseUrl: 'https://api.groq.com/openai/v1', apiKey: ai.groqKey, model: ai.groqModel });
    }
    case 'openai': {
      if (!ai.openaiKey) return null;
      const { OpenAiCompatibleProvider } = require('./httpProviders');
      return new OpenAiCompatibleProvider({ name: 'openai', baseUrl: 'https://api.openai.com/v1', apiKey: ai.openaiKey, model: ai.openaiModel });
    }
    case 'gemini': {
      if (!ai.geminiKey) return null;
      const { GeminiProvider } = require('./httpProviders');
      return new GeminiProvider({ apiKey: ai.geminiKey, model: ai.geminiModel });
    }
    default:
      return null;
  }
}

/** Tests: replace the provider (null turns scoring off); call with undefined to go back to AI_PROVIDER. */
function setProviderForTests(provider) {
  override = provider;
}

module.exports = { getProvider, setProviderForTests };
