'use strict';
/**
 * OpenAI-compatible Chat Completions adapter. Covers Groq, OpenRouter, OpenAI, Together, LM Studio,
 * vLLM and any other server exposing /chat/completions and /embeddings.
 *
 * Interface (shared by every provider adapter):
 *   generateResponse({ messages, tools, temperature, maxTokens, json }) -> { content, toolCalls, usage }
 *   streamResponse({ messages, temperature, maxTokens }, onDelta) -> { content, usage }
 *   generateEmbedding(texts[]) -> number[][]
 *   healthCheck() -> { ok, latencyMs, error? }
 *   getModels() -> string[]
 */
const DEFAULT_BASE = {
  groq: 'https://api.groq.com/openai/v1',
  openrouter: 'https://openrouter.ai/api/v1',
  'openai-compatible': 'https://api.openai.com/v1',
};

function create({ name = 'openai-compatible', apiKey, baseUrl, model, embeddingModel, timeoutMs = 30000 }) {
  const base = (baseUrl || DEFAULT_BASE[name] || DEFAULT_BASE['openai-compatible']).replace(/\/$/, '');
  const headers = { 'Content-Type': 'application/json', ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}) };
  if (name === 'openrouter') { headers['HTTP-Referer'] = 'https://shopsphere.local'; headers['X-Title'] = 'ShopSphere AI'; }

  async function post(path, body, { stream = false } = {}) {
    const res = await fetch(`${base}${path}`, { method: 'POST', headers, body: JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      const err = new Error(`${name} API error ${res.status}: ${text.slice(0, 200)}`);
      err.status = res.status;
      throw err;
    }
    return stream ? res : res.json();
  }

  const toOpenAITools = (tools) => tools?.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.parameters } }));

  return {
    name,
    model,
    async generateResponse({ messages, tools, temperature = 0.3, maxTokens = 800, json = false }) {
      const body = { model, messages, temperature, max_tokens: maxTokens };
      if (tools?.length) { body.tools = toOpenAITools(tools); body.tool_choice = 'auto'; }
      if (json) body.response_format = { type: 'json_object' };
      const data = await post('/chat/completions', body);
      const msg = data.choices?.[0]?.message || {};
      return {
        content: msg.content || '',
        toolCalls: (msg.tool_calls || []).map((tc) => ({ id: tc.id, name: tc.function?.name, arguments: safeJson(tc.function?.arguments) })),
        rawAssistantMessage: msg,
        usage: { inputTokens: data.usage?.prompt_tokens, outputTokens: data.usage?.completion_tokens },
      };
    },
    async streamResponse({ messages, temperature = 0.3, maxTokens = 800 }, onDelta) {
      const res = await post('/chat/completions', { model, messages, temperature, max_tokens: maxTokens, stream: true, stream_options: { include_usage: true } }, { stream: true });
      let content = '';
      let usage = {};
      const decoder = new TextDecoder();
      let buffer = '';
      for await (const chunk of res.body) {
        buffer += decoder.decode(chunk, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop();
        for (const line of lines) {
          const l = line.trim();
          if (!l.startsWith('data:')) continue;
          const payload = l.slice(5).trim();
          if (payload === '[DONE]') continue;
          const evt = safeJson(payload);
          const delta = evt?.choices?.[0]?.delta?.content;
          if (delta) { content += delta; onDelta(delta); }
          if (evt?.usage) usage = { inputTokens: evt.usage.prompt_tokens, outputTokens: evt.usage.completion_tokens };
        }
      }
      return { content, usage };
    },
    async generateEmbedding(texts) {
      const data = await post('/embeddings', { model: embeddingModel || model, input: texts });
      return data.data.sort((a, b) => a.index - b.index).map((d) => d.embedding);
    },
    async healthCheck() {
      const t = Date.now();
      try {
        const res = await fetch(`${base}/models`, { headers, signal: AbortSignal.timeout(8000) });
        return { ok: res.ok, latencyMs: Date.now() - t, error: res.ok ? undefined : `HTTP ${res.status}` };
      } catch (e) { return { ok: false, latencyMs: Date.now() - t, error: e.message }; }
    },
    async getModels() {
      const res = await fetch(`${base}/models`, { headers, signal: AbortSignal.timeout(8000) });
      if (!res.ok) return [];
      const data = await res.json();
      return (data.data || []).map((m) => m.id).slice(0, 200);
    },
  };
}

function safeJson(s) {
  if (s && typeof s === 'object') return s;
  try { return JSON.parse(s || '{}'); } catch { return {}; }
}

module.exports = { create, safeJson };
