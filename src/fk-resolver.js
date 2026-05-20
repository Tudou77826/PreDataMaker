'use strict';

/**
 * 收集已生成数据的 PK 作为外键池
 * @param {string[]} order - 实体生成顺序
 * @param {Map<string, Object>} entities
 * @param {Map<string, Object[]>} allData - entityName -> rows
 * @returns {Object} fkPool - { "entity.field": [values] }
 */
function buildFKPool(order, entities, allData) {
  const fkPool = {};

  for (const entityName of order) {
    const entity = entities.get(entityName);
    if (!entity) continue;

    const data = allData.get(entityName) || [];
    const pkField = entity.fields.find((f) => f.pk);

    if (pkField && data.length > 0) {
      const key = `${entityName}.${pkField.name}`;
      fkPool[key] = data.map((row) => row[pkField.name]);
    }
  }

  return fkPool;
}

/**
 * 为缺失的 FK 引用自动创建父表记录
 * @param {Object} entity - 当前实体
 * @param {Object[]} rows - 已生成的行
 * @param {Object} model
 * @param {Map<string, Object[]>} allData
 * @returns {{ rows: Object[], newParentRows: Map<string, Object[]> }}
 */
function resolve(entity, rows, model, allData) {
  const newParentRows = new Map();

  for (const row of rows) {
    for (const field of entity.fields) {
      if (!field.fk) continue;

      const [parentEntityName, parentFieldName] = field.fk.split('.');
      const fkValue = row[field.name];

      if (fkValue === null || fkValue === undefined) continue;

      // 检查父表中是否存在该值
      const parentData = allData.get(parentEntityName) || [];
      const parentExists = parentData.some((pr) => pr[parentFieldName] === fkValue);

      if (!parentExists && model.entities.has(parentEntityName)) {
        // 自动创建一条父记录
        const parentEntity = model.entities.get(parentEntityName);
        const stubRow = createStubRow(parentEntity, parentFieldName, fkValue);
        if (!newParentRows.has(parentEntityName)) {
          newParentRows.set(parentEntityName, []);
        }
        // 避免重复
        const existing = newParentRows.get(parentEntityName);
        if (!existing.some((r) => r[parentFieldName] === fkValue)) {
          existing.push(stubRow);
        }
      }
    }
  }

  return { rows, newParentRows };
}

/**
 * 创建一条父表存根记录
 */
function createStubRow(parentEntity, pkFieldName, pkValue) {
  const row = {};
  for (const field of parentEntity.fields) {
    if (field.name === pkFieldName) {
      row[field.name] = pkValue;
    } else if (field.pk) {
      row[field.name] = pkValue;
    } else if (field.nullable) {
      row[field.name] = null;
    } else if (field.type.startsWith('varchar') || field.type === 'text') {
      row[field.name] = `auto_stub_${pkValue}`;
    } else if (field.type.startsWith('int')) {
      row[field.name] = 0;
    } else if (field.type === 'boolean' || field.type === 'bool') {
      row[field.name] = false;
    } else {
      row[field.name] = null;
    }
  }
  return row;
}

module.exports = { buildFKPool, resolve, createStubRow };
