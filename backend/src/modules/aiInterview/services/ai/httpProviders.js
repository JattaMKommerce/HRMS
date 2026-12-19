/**
 * The providers the HRMS already uses (Groq, Gemini, OpenAI), over their REST APIs, so the bot can
 * run on the same keys. Each returns the parsed JSON object the scorer asked for.
 */

async function postJson(url, headers, body, timeoutMs = 120000) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`AI request failed (${res.status}): ${text.slice(0, 300)}`);
  return JSON.parse(text);
}

const schemaHint = (schema) =>
  `\n\nReply with only a JSON object that follows this JSON Schema, with no other text:\n${JSON.stringify(schema)}`;

class OpenAiCompatibleProvider {
  constructor({ name, baseUrl, apiKey, model }) {
    Object.assign(this, { name, baseUrl, apiKey, model });
  }

  async completeJson({ system, user, schema }) {
    const data = await postJson(
      `${this.baseUrl}/chat/completions`,
      { Authorization: `Bearer ${this.apiKey}` },
      {
        model: this.model,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: system + schemaHint(schema) },
          { role: 'user', content: user },
        ],
      },
    );
    const content = data.choices?.[0]?.message?.content;
    if (!content) throw new Error('The AI returned an empty reply');
    return JSON.parse(content);
  }
}

class GeminiProvider {
  constructor({ apiKey, model }) {
    Object.assign(this, { name: 'gemini', apiKey, model });
  }

  async completeJson({ system, user, schema }) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(this.model)}:generateContent`;
    const data = await postJson(
      url,
      { 'x-goog-api-key': this.apiKey },
      {
        systemInstruction: { parts: [{ text: system + schemaHint(schema) }] },
        contents: [{ role: 'user', parts: [{ text: user }] }],
        generationConfig: { responseMimeType: 'application/json' },
      },
    );
    const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('');
    if (!text) throw new Error('The AI returned an empty reply');
    return JSON.parse(text);
  }
}

module.exports = { OpenAiCompatibleProvider, GeminiProvider };
