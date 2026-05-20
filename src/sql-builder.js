'use strict';

/**
 * 构建完整的 INSERT SQL 脚本
 * @param {string[]} order - 实体插入顺序
 * @param {Map<string, Object>} entities
 * @param {Map<string, Object[]>} allData - entityName -> rows
 * @param {Object} [options={}] - { batchSize }
 * @param {string} [preScript='']
 * @param {string} [postScript='']
 * @returns {string}
 */
function build(order, entities, allData, options = {}, preScript = '', postScript = '') {
  const batchSize = options.batchSize || 50;
  const lines = [];

  lines.push('-- PreDataMaker: 自动生成的 PostgreSQL INSERT 脚本');
  lines.push(`-- 生成时间: ${new Date().toISOString()}`);
  lines.push('');

  if (preScript) {
    lines.push(preScript);
    lines.push('');
  }

  for (const entityName of order) {
    const entity = entities.get(entityName);
    if (!entity) continue;

    const rows = allData.get(entityName) || [];
    if (rows.length === 0) continue;

    // 过滤掉内部标记字段
    const cleanRows = rows.map((row) => {
      const clean = {};
      for (const [k, v] of Object.entries(row)) {
        if (!k.startsWith('__')) clean[k] = v;
      }
      return clean;
    });

    lines.push(`-- 表: ${entityName} (${cleanRows.length} 行)`);
    if (entity.comment) {
      lines.push(`-- ${entity.comment}`);
    }

    // 确定列名（排除有 DEFAULT 值且值为 null 的字段）
    const fieldNames = entity.fields
      .filter((f) => !(f.default !== null && cleanRows[0]?.[f.name] === null))
      .map((f) => f.name);

    if (fieldNames.length === 0) {
      lines.push(`-- 跳过 ${entityName}（所有字段都有默认值）`);
      lines.push('');
      continue;
    }

    // 分批生成 INSERT
    for (let i = 0; i < cleanRows.length; i += batchSize) {
      const batch = cleanRows.slice(i, i + batchSize);
      lines.push(`INSERT INTO ${entityName} (${fieldNames.join(', ')})`);
      lines.push('VALUES');

      const valueLines = batch.map((row, idx) => {
        const vals = fieldNames.map((fn) => {
          const field = entity.fields.find((f) => f.name === fn);
          return escapeValue(row[fn], field);
        });
        const sep = idx < batch.length - 1 ? ',' : ';';
        return `  (${vals.join(', ')})${sep}`;
      });

      lines.push(valueLines.join('\n'));
      lines.push('');
    }
  }

  if (postScript) {
    lines.push('');
    lines.push(postScript);
  }

  return lines.join('\n');
}

/**
 * 转义单个值为 PostgreSQL 字面量
 * @param {*} value
 * @param {Object} field
 * @returns {string}
 */
function escapeValue(value, field) {
  if (value === null || value === undefined) return 'NULL';

  const type = (field?.type || '').toLowerCase();

  // 布尔
  if (type === 'boolean' || type === 'bool') {
    return value ? 'TRUE' : 'FALSE';
  }

  // 数值类型
  const numericTypes = ['serial', 'bigserial', 'smallint', 'integer', 'int', 'bigint',
    'decimal', 'numeric', 'real', 'double precision', 'float', 'money'];
  for (const nt of numericTypes) {
    if (type.startsWith(nt)) return String(value);
  }

  // 对象（JSON/JSONB）
  if (typeof value === 'object' && !Array.isArray(value)) {
    return "'" + JSON.stringify(value).replace(/'/g, "''") + "'";
  }

  // 数组
  if (Array.isArray(value)) {
    return "'" + JSON.stringify(value).replace(/'/g, "''") + "'";
  }

  // 字符串转义
  const escaped = String(value).replace(/'/g, "''");
  return `'${escaped}'`;
}

module.exports = { build, escapeValue };
