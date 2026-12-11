'use strict';
/** Ollama (local models) adapter implementing the common provider interface. */
function create({ baseUrl = 'http://127.0.0.1:11434', model = 'llama3.1', embeddingModel = 'nomic-embed-text', timeoutMs = 60000 }) {
  const base = baseUrl.replace(/\/$/, '');
  async function post(path, body, stream = false) {
    const res = await fetch(`${base}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) { const t = await res.text().catch(() => ''); const e = new Error(`ollama error ${res.status}: ${t.slice(0, 200)}`); e.status = res.status; throw e; }
    return stream ? res : res.json();
  }
  const normalizeMessages = (messages) => messages.map((m) => {
    if (m.role === 'assistant' && m.tool_calls) {
      return { role: 'assistant', content: m.content || '', tool_calls: m.tool_calls.map((tc) => ({ function: { name: tc.function.name, arguments: typeof tc.function.arguments === 'string' ? JSON.parse(tc.function.arguments || '{}') : tc.function.arguments } })) };
    }
    if (m.role === 'tool') return { role: 'tool', content: m.content };
    return { role: m.role, content: m.content };
  });

  return {
    name: 'ollama',
    model,
    async generateResponse({ messages, tools, temperature = 0.3, maxTokens = 800, json = false }) {
      const body = { model, messages: normalizeMessages(messages), stream: false, options: { temperature, num_predict: maxTokens } };
      if (tools?.length) body.tools = tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.parameters } }));
      if (json) body.format = 'json';
      const data = await post('/api/chat', body);
      const toolCalls = (data.message?.tool_calls || []).map((tc, i) => ({ id: `call_${i}`, name: tc.function.name, arguments: tc.function.arguments || {} }));
      return {
        content: data.message?.content || '',
        toolCalls,
        rawAssistantMessage: { role: 'assistant', content: data.message?.content || '', tool_calls: toolCalls.map((tc) => ({ id: tc.id, type: 'function', function: { name: tc.name, arguments: JSON.stringify(tc.arguments) } })) },
        usage: { inputTokens: data.prompt_eval_count, outputTokens: data.eval_count },
      };
    },
    async streamResponse({ messages, temperature = 0.3, maxTokens = 800 }, onDelta) {
      const res = await post('/api/chat', { model, messages: normalizeMessages(messages), stream: true, options: { temperature, num_predict: maxTokens } }, true);
      const decoder = new TextDecoder();
      let buffer = ''; let content = ''; let usage = {};
      for await (const chunk of res.body) {
        buffer += decoder.decode(chunk, { stream: true });
        const lines = buffer.split('\n'); buffer = lines.pop();
        for (const line of lines) {
          if (!line.trim()) continue;
          let evt; try { evt = JSON.parse(line); } catch { continue; }
          if (evt.message?.content) { content += evt.message.content; onDelta(evt.message.content); }
          if (evt.done) usage = { inputTokens: evt.prompt_eval_count, outputTokens: evt.eval_count };
        }
      }
      return { content, usage };
    },
    async generateEmbedding(texts) {
      const data = await post('/api/embed', { model: embeddingModel, input: texts });
      return data.embeddings;
    },
    async healthCheck() {
      const t = Date.now();
      try { const res = await fetch(`${base}/api/tags`, { signal: AbortSignal.timeout(5000) }); return { ok: res.ok, latencyMs: Date.now() - t }; } catch (e) { return { ok: false, latencyMs: Date.now() - t, error: e.message }; }
    },
    async getModels() {
      const res = await fetch(`${base}/api/tags`, { signal: AbortSignal.timeout(5000) });
      if (!res.ok) return [];
      const data = await res.json();
      return (data.models || []).map((m) => m.name);
    },
  };
}

module.exports = { create };
