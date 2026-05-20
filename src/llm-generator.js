'use strict';

/**
 * LLM 智能数据生成器
 * 统一使用 OpenAI 兼容 API (DashScope)
 * 支持流式 (SSE) 和非流式调用
 */

async function generateLLMData(entity, existingRows, options = {}) {
  const { llmFields, prompt } = prepareLLMRequest(entity, existingRows);
  if (!llmFields) return existingRows;

  try {
    const llmRows = await callLLM(prompt, options);
    mergeLLMRows(existingRows, llmRows, llmFields);
    return existingRows;
  } catch (err) {
    console.error(`LLM 生成失败 (${entity.name}): ${err.message}`);
    return fallbackFill(existingRows, llmFields);
  }
}

async function generateLLMDataStream(entity, existingRows, options = {}, onChunk = () => {}) {
  const { llmFields, prompt } = prepareLLMRequest(entity, existingRows);
  if (!llmFields) return existingRows;

  try {
    const llmRows = await callLLMStream(prompt, options, onChunk);
    mergeLLMRows(existingRows, llmRows, llmFields);
    return existingRows;
  } catch (err) {
    console.error(`LLM 流式生成失败 (${entity.name}): ${err.message}`);
    onChunk(`\n[LLM 失败，使用本地回退: ${err.message}]\n`);
    return fallbackFill(existingRows, llmFields);
  }
}

// ========== 请求准备 ==========

function prepareLLMRequest(entity, existingRows) {
  const llmFields = entity.fields.filter((f) =>
    existingRows.some((row) => row[`__llm_${f.name}`])
  ).map((f) => ({
    name: f.name,
    type: f.type,
    comment: f.comment || '',
    constraints: f.constraints || {},
  }));

  if (llmFields.length === 0) return { llmFields: null, prompt: null };

  const rowsToFill = existingRows.filter((row) =>
    llmFields.some((f) => row[`__llm_${f.name}`])
  );
  if (rowsToFill.length === 0) return { llmFields: null, prompt: null };

  const fieldDesc = llmFields.map((f) =>
    `- ${f.name} (${f.type}): ${f.comment || '无描述'}${f.constraints.maxLength ? `, 最大长度 ${f.constraints.maxLength}` : ''}`
  ).join('\n');

  const prompt = buildPrompt(entity, fieldDesc, rowsToFill.length, llmFields);
  return { llmFields, prompt };
}

function buildPrompt(entity, fieldDesc, rowCount, llmFields) {
  return `你是一个测试数据生成器。请为 PostgreSQL 表 "${entity.name}" 生成 ${rowCount} 行测试数据中以下字段的值。

${entity.comment ? `表说明: ${entity.comment}` : ''}

需要生成的字段:
${fieldDesc}

要求:
1. 返回一个 JSON 对象，格式: { "rows": [...] }
2. 每个元素是一个对象，只包含上述字段
3. 数据要真实、多样、符合中文业务场景
4. 字符串内容要有变化，不要重复
5. 直接返回 JSON，不要 markdown 代码块，不要解释

示例:
{"rows": [${llmFields.map((f) => `{"${f.name}": "示例值"}`).join(', ')}]}`;
}

function mergeLLMRows(existingRows, llmRows, llmFields) {
  let llmIdx = 0;
  for (const row of existingRows) {
    let modified = false;
    for (const field of llmFields) {
      if (row[`__llm_${field.name}`] && llmIdx < llmRows.length) {
        row[field.name] = llmRows[llmIdx][field.name] || generateFallback(field);
        delete row[`__llm_${field.name}`];
        modified = true;
      }
    }
    if (modified) llmIdx++;
  }
}

// ========== OpenAI 兼容 流式调用 ==========

async function callLLMStream(prompt, options = {}, onChunk = () => {}) {
  const baseUrl = options.baseUrl || 'https://coding.dashscope.aliyuncs.com/v1';
  const authToken = options.authToken || '';
  const model = options.model || 'qwen3.6-plus';
  const thinking = options.thinking !== false;

  const body = {
    model,
    max_tokens: 8192,
    stream: true,
    messages: [{ role: 'user', content: prompt }],
    temperature: 0.8,
  };

  body.enable_thinking = thinking;

  const response = await fetch(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${authToken}`,
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(120000),
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`LLM API ${response.status}: ${errText}`);
  }

  let fullText = '';
  let thinkingText = '';
  const reader = response.body;
  const decoder = new TextDecoder();
  let buffer = '';

  for await (const chunk of reader) {
    buffer += decoder.decode(chunk, { stream: true });
    const parts = buffer.split('\n\n');
    buffer = parts.pop() || '';

    for (const part of parts) {
      let dataLine = '';
      for (const line of part.split('\n')) {
        const trimmed = line.trim();
        if (trimmed.startsWith('data:')) {
          dataLine = trimmed.startsWith('data: ') ? trimmed.slice(6) : trimmed.slice(5);
        }
      }
      if (!dataLine || dataLine === '[DONE]') continue;

      try {
        const event = JSON.parse(dataLine);
        const delta = event.choices?.[0]?.delta || {};

        if (delta.reasoning_content) {
          thinkingText += delta.reasoning_content;
          onChunk(delta.reasoning_content, true);
        }

        if (delta.content) {
          fullText += delta.content;
          onChunk(delta.content, false);
        }
      } catch { /* 忽略解析错误 */ }
    }
  }

  if (!fullText.trim()) {
    console.warn(`LLM stream: fullText 为空 (thinking: ${thinkingText.length} chars)`);
  } else {
    console.log(`LLM stream: fullText length=${fullText.length}, preview: ${fullText.substring(0, 200)}`);
  }
  return parseLLMResponse(fullText);
}

// ========== OpenAI 兼容 非流式 ==========

async function callLLM(prompt, options = {}) {
  const baseUrl = options.baseUrl || 'https://coding.dashscope.aliyuncs.com/v1';
  const authToken = options.authToken || '';
  const model = options.model || 'qwen3.6-plus';
  const thinking = options.thinking !== false;

  const body = {
    model,
    max_tokens: 8192,
    messages: [{ role: 'user', content: prompt }],
    temperature: 0.8,
  };

  body.enable_thinking = thinking;

  const response = await fetch(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${authToken}`,
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(120000),
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`LLM API ${response.status}: ${errText}`);
  }

  const result = await response.json();
  const content = result.choices?.[0]?.message?.content || '';
  return parseLLMResponse(content);
}

// ========== JSON 解析 ==========

function parseLLMResponse(content) {
  try {
    const parsed = JSON.parse(content);
    if (Array.isArray(parsed)) return parsed;
    if (parsed.rows && Array.isArray(parsed.rows)) return parsed.rows;
  } catch { /* 忽略 */ }

  const jsonBlockMatch = content.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (jsonBlockMatch) {
    try {
      const parsed = JSON.parse(jsonBlockMatch[1].trim());
      if (Array.isArray(parsed)) return parsed;
      if (parsed.rows && Array.isArray(parsed.rows)) return parsed.rows;
    } catch { /* 忽略 */ }
  }

  const objMatch = content.match(/\{[\s\S]*\}/);
  if (objMatch) {
    try {
      const parsed = JSON.parse(objMatch[0]);
      if (parsed.rows && Array.isArray(parsed.rows)) return parsed.rows;
    } catch { /* 忽略 */ }
  }

  const arrMatch = content.match(/\[[\s\S]*\]/);
  if (arrMatch) {
    try {
      return JSON.parse(arrMatch[0]);
    } catch { /* 忽略 */ }
  }

  console.warn('无法解析 LLM 返回内容:', content.slice(0, 200));
  return [];
}

// ========== 回退 ==========

function generateFallback(field) {
  const names = ['创新科技', '智能方案', '数据平台', '云服务', '数字引擎',
    '智慧系统', '信息技术', '网络科技', '未来技术', '专业服务'];
  return `${names[Math.floor(Math.random() * names.length)]}_${Math.floor(Math.random() * 999)}`;
}

function fallbackFill(rows, llmFields) {
  for (const row of rows) {
    for (const field of llmFields) {
      if (row[`__llm_${field.name}`]) {
        row[field.name] = generateFallback(field);
        delete row[`__llm_${field.name}`];
      }
    }
  }
  return rows;
}

module.exports = {
  generateLLMData,
  generateLLMDataStream,
  fallbackFill,
};
