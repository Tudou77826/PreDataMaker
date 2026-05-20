'use strict';

const yaml = require('js-yaml');
const { createField, createEntity } = require('./er-model');

/**
 * 解析 YAML 字符串为 ParsedModel
 * @param {string} yamlString
 * @returns {{ model: Object, errors: string[] }}
 */
function parse(yamlString) {
  const errors = [];

  let raw;
  try {
    raw = yaml.load(yamlString);
  } catch (e) {
    return { model: null, errors: [`YAML 语法错误: ${e.message}`] };
  }

  if (!raw || typeof raw !== 'object') {
    return { model: null, errors: ['YAML 内容无效'] };
  }

  const entities = new Map();
  const relationships = [];

  // 解析 entities
  if (!raw.entities || typeof raw.entities !== 'object') {
    return { model: null, errors: ['缺少 entities 定义'] };
  }

  for (const [entityName, entityDef] of Object.entries(raw.entities)) {
    if (!entityDef.fields || !Array.isArray(entityDef.fields)) {
      errors.push(`实体 "${entityName}" 缺少 fields 定义`);
      continue;
    }

    const fields = entityDef.fields.map((f) => {
      const field = createField({
        name: f.name || '',
        type: (f.type || 'varchar').toLowerCase(),
        pk: !!f.pk,
        fk: f.fk || null,
        nullable: f.nullable !== undefined ? !!f.nullable : true,
        unique: !!f.unique,
        default: f.default !== undefined ? f.default : null,
        comment: f.comment || '',
        enumValues: f.enum_values || [],
        constraints: parseTypeConstraints(f.type, f),
      });
      return field;
    });

    // 检查至少一个 PK
    const hasPK = fields.some((f) => f.pk);
    if (!hasPK) {
      errors.push(`实体 "${entityName}" 没有定义主键字段`);
    }

    // 检查 FK 引用
    for (const f of fields) {
      if (f.fk) {
        const [refEntity] = f.fk.split('.');
        if (!raw.entities[refEntity]) {
          errors.push(`实体 "${entityName}" 字段 "${f.name}" 的 FK 引用了不存在的实体 "${refEntity}"`);
        }
      }
    }

    const entity = createEntity({
      name: entityName,
      schema: entityDef.schema || 'public',
      fields,
      comment: entityDef.comment || '',
      rowCount: entityDef.row_count || 5,
    });

    entities.set(entityName, entity);
  }

  // 解析 relationships
  if (raw.relationships && Array.isArray(raw.relationships)) {
    for (const rel of raw.relationships) {
      if (!rel.name || !rel.type || !rel.from || !rel.to) {
        errors.push(`关系定义不完整: ${JSON.stringify(rel)}`);
        continue;
      }

      // 校验 from/to 引用的实体存在
      if (!entities.has(rel.from.entity)) {
        errors.push(`关系 "${rel.name}" 的 from 引用了不存在的实体 "${rel.from.entity}"`);
        continue;
      }
      if (!entities.has(rel.to.entity)) {
        errors.push(`关系 "${rel.name}" 的 to 引用了不存在的实体 "${rel.to.entity}"`);
        continue;
      }

      relationships.push({
        name: rel.name,
        type: rel.type,
        from: { entity: rel.from.entity, field: rel.from.field },
        to: { entity: rel.to.entity, field: rel.to.field },
        junctionTable: rel.junction_table || null,
      });
    }
  }

  // 解析 partial_data
  const partialData = raw.partial_data || {};

  const model = { entities, relationships, partialData, metadata: raw.metadata || {} };
  return { model, errors };
}

/**
 * 从类型字符串解析约束
 * @param {string} typeStr
 * @param {Object} fieldDef
 * @returns {Object}
 */
function parseTypeConstraints(typeStr, fieldDef) {
  const constraints = {};
  if (!typeStr) return constraints;

  const lower = typeStr.toLowerCase();

  // varchar(50) -> maxLength: 50
  const varcharMatch = lower.match(/(?:varchar|character varying|char|character)\s*\((\d+)\)/);
  if (varcharMatch) {
    constraints.maxLength = parseInt(varcharMatch[1], 10);
  }

  // decimal(10,2) -> precision: 10, scale: 2
  const decimalMatch = lower.match(/(?:decimal|numeric)\s*\((\d+)\s*,\s*(\d+)\)/);
  if (decimalMatch) {
    constraints.precision = parseInt(decimalMatch[1], 10);
    constraints.scale = parseInt(decimalMatch[2], 10);
  }

  return constraints;
}

module.exports = { parse };
