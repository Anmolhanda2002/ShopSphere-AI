'use strict';
/** Google Gemini adapter (Generative Language REST API) implementing the common provider interface. */
const BASE = 'https://generativelanguage.googleapis.com/v1beta';

function toGemini(messages) {
  const system = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n');
  const contents = [];
  for (const m of messages) {
    if (m.role === 'system') continue;
    if (m.role === 'tool') {
      contents.push({ role: 'user', parts: [{ functionResponse: { name: m.name, response: { content: safeParse(m.content) } } }] });
    } else if (m.role === 'assistant' && m.tool_calls?.length) {
      contents.push({ role: 'model', parts: m.tool_calls.map((tc) => ({ functionCall: { name: tc.function.name, args: safeParse(tc.function.arguments) } })) });
    } else {
      contents.push({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content || '' }] });
    }
  }
  return { system, contents };
}

function safeParse(s) { if (s && typeof s === 'object') return s; try { return JSON.parse(s); } catch { return { text: String(s) }; } }

/** Gemini function declarations accept an OpenAPI subset; strip unsupported JSON-schema keys. */
function cleanSchema(schema) {
  if (Array.isArray(schema)) return schema.map(cleanSchema);
  if (!schema || typeof schema !== 'object') return schema;
  const out = {};
  for (const [k, v] of Object.entries(schema)) {
    if (['$schema', 'additionalProperties', 'default', 'exclusiveMinimum', 'exclusiveMaximum'].includes(k)) continue;
    out[k] = cleanSchema(v);
  }
  return out;
}

function create({ apiKey, model = 'gemini-2.0-flash', embeddingModel = 'text-embedding-004', timeoutMs = 30000 }) {
  async function post(path, body, stream = false) {
    const res = await fetch(`${BASE}${path}${path.includes('?') ? '&' : '?'}key=${encodeURIComponent(apiKey)}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) { const t = await res.text().catch(() => ''); const e = new Error(`gemini API error ${res.status}: ${t.slice(0, 200)}`); e.status = res.status; throw e; }
    return stream ? res : res.json();
  }

  return {
    name: 'gemini',
    model,
    async generateResponse({ messages, tools, temperature = 0.3, maxTokens = 800, json = false }) {
      const { system, contents } = toGemini(messages);
      const body = { contents, generationConfig: { temperature, maxOutputTokens: maxTokens, ...(json ? { responseMimeType: 'application/json' } : {}) } };
      if (system) body.systemInstruction = { parts: [{ text: system }] };
      if (tools?.length) body.tools = [{ functionDeclarations: tools.map((t) => ({ name: t.name, description: t.description, parameters: cleanSchema(t.parameters) })) }];
      const data = await post(`/models/${model}:generateContent`, body);
      const parts = data.candidates?.[0]?.content?.parts || [];
      const toolCalls = parts.filter((p) => p.functionCall).map((p, i) => ({ id: `call_${i}_${p.functionCall.name}`, name: p.functionCall.name, arguments: p.functionCall.args || {} }));
      return {
        content: parts.filter((p) => p.text).map((p) => p.text).join(''),
        toolCalls,
        rawAssistantMessage: { role: 'assistant', content: null, tool_calls: toolCalls.map((tc) => ({ id: tc.id, type: 'function', function: { name: tc.name, arguments: JSON.stringify(tc.arguments) } })) },
        usage: { inputTokens: data.usageMetadata?.promptTokenCount, outputTokens: data.usageMetadata?.candidatesTokenCount },
      };
    },
    async streamResponse({ messages, temperature = 0.3, maxTokens = 800 }, onDelta) {
      const { system, contents } = toGemini(messages);
      const body = { contents, generationConfig: { temperature, maxOutputTokens: maxTokens } };
      if (system) body.systemInstruction = { parts: [{ text: system }] };
      const res = await post(`/models/${model}:streamGenerateContent?alt=sse`, body, true);
      const decoder = new TextDecoder();
      let buffer = ''; let content = ''; let usage = {};
      for await (const chunk of res.body) {
        buffer += decoder.decode(chunk, { stream: true });
        const lines = buffer.split('\n'); buffer = lines.pop();
        for (const line of lines) {
          if (!line.startsWith('data:')) continue;
          const evt = safeParse(line.slice(5).trim());
          const text = (evt.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('');
          if (text) { content += text; onDelta(text); }
          if (evt.usageMetadata) usage = { inputTokens: evt.usageMetadata.promptTokenCount, outputTokens: evt.usageMetadata.candidatesTokenCount };
        }
      }
      return { content, usage };
    },
    async generateEmbedding(texts) {
      const data = await post(`/models/${embeddingModel}:batchEmbedContents`, { requests: texts.map((t) => ({ model: `models/${embeddingModel}`, content: { parts: [{ text: t }] } })) });
      return data.embeddings.map((e) => e.values);
    },
    async healthCheck() {
      const t = Date.now();
      try {
        const res = await fetch(`${BASE}/models/${model}?key=${encodeURIComponent(apiKey)}`, { signal: AbortSignal.timeout(8000) });
        return { ok: res.ok, latencyMs: Date.now() - t, error: res.ok ? undefined : `HTTP ${res.status}` };
      } catch (e) { return { ok: false, latencyMs: Date.now() - t, error: e.message }; }
    },
    async getModels() {
      const res = await fetch(`${BASE}/models?key=${encodeURIComponent(apiKey)}`, { signal: AbortSignal.timeout(8000) });
      if (!res.ok) return [];
      const data = await res.json();
      return (data.models || []).map((m) => m.name.replace('models/', ''));
    },
  };
}

module.exports = { create };
