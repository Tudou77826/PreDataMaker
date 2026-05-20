'use strict';

const express = require('express');
const { parse } = require('./yaml-parser');
const { sort } = require('./topo-sort');
const { handle: handleCircular } = require('./circular-handler');
const { generateRows } = require('./data-generator');
const { buildFKPool, resolve } = require('./fk-resolver');
const { build } = require('./sql-builder');
const { generateLLMData, generateLLMDataStream, fallbackFill } = require('./llm-generator');
const config = require('../config');

const router = express.Router();

/**
 * POST /api/parse - 解析 YAML 并返回模型
 */
router.post('/parse', (req, res) => {
  try {
    const { yaml: yamlString } = req.body;
    if (!yamlString) {
      return res.status(400).json({ error: '缺少 yaml 参数' });
    }

    const { model, errors } = parse(yamlString);

    if (errors.length > 0 && !model) {
      return res.status(400).json({ errors });
    }

    const { order, cycles } = sort(model);

    const tables = [...model.entities.values()].map((e) => ({
      name: e.name,
      schema: e.schema,
      comment: e.comment,
      rowCount: e.rowCount,
      fields: e.fields.map((f) => ({
        name: f.name,
        type: f.type,
        pk: f.pk,
        fk: f.fk,
        nullable: f.nullable,
        unique: f.unique,
        comment: f.comment,
        enumValues: f.enumValues || [],
      })),
    }));

    const relationships = model.relationships.map((r) => ({
      name: r.name,
      type: r.type,
      from: r.from,
      to: r.to,
      junctionTable: r.junctionTable,
    }));

    res.json({
      tables,
      relationships,
      order,
      cycles,
      warnings: errors,
      metadata: model.metadata,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * POST /api/generate - 生成完整 INSERT SQL
 */
router.post('/generate', async (req, res) => {
  try {
    const {
      yaml: yamlString,
      partialData: requestPartialData,
      options = {},
    } = req.body;

    if (!yamlString) {
      return res.status(400).json({ error: '缺少 yaml 参数' });
    }

    const useLLM = options.useLLM !== false;
    let llmOptions;
    try {
      llmOptions = buildLLMOptions(options);
    } catch (err) {
      return res.status(400).json({ error: err.message });
    }
    const circularStrategy = options.circularStrategy || 'deferred';
    const batchSize = options.batchSize || 50;

    // 1. 解析 YAML
    const { model, errors } = parse(yamlString);
    if (!model) {
      return res.status(400).json({ errors });
    }

    // 2. 拓扑排序
    const { order, cycles } = sort(model);

    // 3. 循环依赖处理
    let preScript = '';
    let postScript = '';

    if (cycles.length > 0) {
      const result = handleCircular(cycles, model, circularStrategy);
      preScript = result.preScript;
      postScript = result.postScript;
      for (const entityName of result.order) {
        if (!order.includes(entityName)) {
          order.push(entityName);
        }
      }
    }

    // 4. 按顺序生成数据
    const allData = new Map();
    const partialData = requestPartialData || model.partialData || {};

    for (const entityName of order) {
      const entity = model.entities.get(entityName);
      if (!entity) continue;

      const fkPool = buildFKPool(order, model.entities, allData);
      const entityPartial = partialData[entityName] || [];

      let rows = generateRows(entity, entityPartial, fkPool);

      // LLM 补充业务文本字段
      if (useLLM) {
        try {
          rows = await generateLLMData(entity, rows, llmOptions);
        } catch (err) {
          console.warn(`LLM 生成失败 (${entityName}): ${err.message}`);
        }
      }

      // 本地回退：填充 LLM 未处理的字段
      const llmFields = entity.fields.filter((f) =>
        rows.some((r) => r[`__llm_${f.name}`])
      ).map((f) => ({ name: f.name, type: f.type }));
      if (llmFields.length > 0) {
        fallbackFill(rows, llmFields);
      }

      // 清理内部标记
      rows = rows.map((row) => {
        const clean = {};
        for (const [k, v] of Object.entries(row)) {
          if (!k.startsWith('__')) clean[k] = v;
        }
        return clean;
      });

      allData.set(entityName, rows);
    }

    // 5. 外键解析
    for (const entityName of order) {
      const entity = model.entities.get(entityName);
      const rows = allData.get(entityName) || [];
      const { newParentRows } = resolve(entity, rows, model, allData);

      for (const [parentName, parentRows] of newParentRows) {
        const existing = allData.get(parentName) || [];
        for (const newRow of parentRows) {
          const parentEntity = model.entities.get(parentName);
          const pkField = parentEntity?.fields.find((f) => f.pk);
          if (pkField && !existing.some((r) => r[pkField.name] === newRow[pkField.name])) {
            existing.push(newRow);
          }
        }
        allData.set(parentName, existing);
      }
    }

    // 6. 构建 SQL
    const sql = build(order, model.entities, allData, { batchSize }, preScript, postScript);

    let totalRows = 0;
    for (const [, rows] of allData) {
      totalRows += rows.length;
    }

    res.json({
      sql,
      stats: {
        tables: order.length,
        totalRows,
        cycles: cycles.length,
        order,
      },
      warnings: errors,
    });
  } catch (err) {
    console.error('生成失败:', err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * POST /api/generate/stream - 流式生成 SQL (SSE)
 */
router.post('/generate/stream', async (req, res) => {
  const {
    yaml: yamlString,
    partialData: requestPartialData,
    options = {},
  } = req.body;

  if (!yamlString) {
    return res.status(400).json({ error: '缺少 yaml 参数' });
  }

  // SSE 头
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });

  const send = (event, data) => {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  try {
    const useLLM = options.useLLM !== false;
    let llmOptions;
    try {
      llmOptions = buildLLMOptions(options);
    } catch (err) {
      send('error', { message: err.message });
      res.end();
      return;
    }
    const circularStrategy = options.circularStrategy || 'deferred';

    // 1. 解析
    const { model, errors } = parse(yamlString);
    if (!model) {
      send('error', { message: '解析失败', errors });
      res.end();
      return;
    }

    // 2. 拓扑排序
    const { order, cycles } = sort(model);

    send('parsed', { tables: order.length, order, cycles, warnings: errors });

    // 3. 循环依赖
    let preScript = '';
    let postScript = '';
    if (cycles.length > 0) {
      const result = handleCircular(cycles, model, circularStrategy);
      preScript = result.preScript;
      postScript = result.postScript;
      for (const e of result.order) {
        if (!order.includes(e)) order.push(e);
      }
    }

    // 4. 流式生成
    const allData = new Map();
    const partialData = requestPartialData || model.partialData || {};
    let sqlParts = [];

    sqlParts.push(`-- PreDataMaker: 自动生成的 PostgreSQL INSERT 脚本`);
    sqlParts.push(`-- 生成时间: ${new Date().toISOString()}\n`);
    if (preScript) sqlParts.push(preScript + '\n');

    let totalRows = 0;

    for (let i = 0; i < order.length; i++) {
      const entityName = order[i];
      const entity = model.entities.get(entityName);
      if (!entity) continue;

      send('progress', {
        table: entityName,
        index: i,
        total: order.length,
        comment: entity.comment || '',
      });

      const fkPool = buildFKPool(order, model.entities, allData);
      const entityPartial = partialData[entityName] || [];
      let rows = generateRows(entity, entityPartial, fkPool);

      // 流式 LLM
      if (useLLM) {
        try {
          rows = await generateLLMDataStream(entity, rows, llmOptions, (chunk, isThinking) => {
            if (isThinking) {
              send('llm_thinking', { table: entityName, text: chunk });
            } else {
              send('llm_chunk', { table: entityName, text: chunk });
            }
          });
        } catch (err) {
          send('llm_chunk', { table: entityName, text: `\n[失败: ${err.message}]\n` });
        }
      }

      // 回退 + 清理
      const llmFields = entity.fields.filter((f) =>
        rows.some((r) => r[`__llm_${f.name}`])
      ).map((f) => ({ name: f.name, type: f.type }));
      if (llmFields.length > 0) fallbackFill(rows, llmFields);

      rows = rows.map((row) => {
        const clean = {};
        for (const [k, v] of Object.entries(row)) {
          if (!k.startsWith('__')) clean[k] = v;
        }
        return clean;
      });

      allData.set(entityName, rows);
      totalRows += rows.length;

      // 生成这张表的 SQL 并立即推送
      const tableSQL = buildTableSQL(entity, rows);
      sqlParts.push(tableSQL);

      send('table_done', {
        table: entityName,
        rows: rows.length,
        sql: tableSQL,
      });
    }

    // 5. 外键解析（补 SQL）
    for (const entityName of order) {
      const entity = model.entities.get(entityName);
      const rows = allData.get(entityName) || [];
      const { newParentRows } = resolve(entity, rows, model, allData);
      for (const [parentName, parentRows] of newParentRows) {
        const existing = allData.get(parentName) || [];
        for (const newRow of parentRows) {
          const parentEntity = model.entities.get(parentName);
          const pkField = parentEntity?.fields.find((f) => f.pk);
          if (pkField && !existing.some((r) => r[pkField.name] === newRow[pkField.name])) {
            existing.push(newRow);
          }
        }
        allData.set(parentName, existing);
      }
    }

    if (postScript) sqlParts.push('\n' + postScript);

    const fullSQL = sqlParts.join('\n');

    send('complete', {
      sql: fullSQL,
      stats: { tables: order.length, totalRows, cycles: cycles.length, order },
    });

    res.end();
  } catch (err) {
    console.error('流式生成失败:', err);
    send('error', { message: err.message });
    res.end();
  }
});

/**
 * 单表 SQL 构建（从 sql-builder 抽取）
 */
function buildTableSQL(entity, rows) {
  if (rows.length === 0) return '';

  const cleanRows = rows.map((row) => {
    const clean = {};
    for (const [k, v] of Object.entries(row)) {
      if (!k.startsWith('__')) clean[k] = v;
    }
    return clean;
  });

  const fieldNames = entity.fields
    .filter((f) => !(f.default !== null && cleanRows[0]?.[f.name] === null))
    .map((f) => f.name);

  if (fieldNames.length === 0) return `-- 跳过 ${entity.name}（所有字段都有默认值）\n`;

  const { escapeValue } = require('./sql-builder');
  const lines = [];
  lines.push(`-- 表: ${entity.name} (${cleanRows.length} 行)`);
  if (entity.comment) lines.push(`-- ${entity.comment}`);

  lines.push(`INSERT INTO ${entity.name} (${fieldNames.join(', ')})`);
  lines.push('VALUES');

  const valueLines = cleanRows.map((row, idx) => {
    const vals = fieldNames.map((fn) => {
      const field = entity.fields.find((f) => f.name === fn);
      return escapeValue(row[fn], field);
    });
    const sep = idx < cleanRows.length - 1 ? ',' : ';';
    return `  (${vals.join(', ')})${sep}`;
  });

  lines.push(valueLines.join('\n'));
  return lines.join('\n') + '\n';
}

/**
 * GET /api/models - 获取可用模型列表
 */
router.get('/models', (req, res) => {
  res.json({ models: config.llm.models });
});

/**
 * GET /api/samples/:name - 获取示例 YAML
 */
router.get('/samples/:name', (req, res) => {
  const fs = require('fs');
  const path = require('path');
  const name = req.params.name;
  const allowed = ['ecommerce', 'blog', 'hr'];

  if (!allowed.includes(name)) {
    return res.status(404).json({ error: '示例不存在' });
  }

  const filePath = path.join(__dirname, '..', 'samples', `${name}.yaml`);
  if (!fs.existsSync(filePath)) {
    return res.status(404).json({ error: '示例文件不存在' });
  }

  res.type('text/yaml').sendFile(filePath);
});

/**
 * GET /api/health - 健康检查
 */
router.get('/health', (req, res) => {
  const connected = !!config.llm.authToken;
  res.json({
    status: connected ? 'ok' : 'error',
    llm: connected ? 'connected' : 'disconnected',
    models: config.llm.models,
  });
});

/**
 * 根据 provider id 构建 LLM 选项
 */
function buildLLMOptions(overrides = {}) {
  if (!config.llm.authToken) {
    throw new Error('LLM 不可用，请配置 PDM_LLM_TOKEN');
  }

  return {
    baseUrl: config.llm.baseUrl,
    authToken: config.llm.authToken,
    model: overrides.model || config.llm.models[0] || 'qwen3.6-plus',
    thinking: overrides.thinking !== false,
  };
}

module.exports = router;
