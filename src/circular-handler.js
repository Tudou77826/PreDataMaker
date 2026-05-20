'use strict';

/**
 * 处理循环依赖
 * @param {string[][]} cycles - 环组
 * @param {Object} model - ParsedModel
 * @param {string} [strategy='deferred'] - 处理策略: deferred | nullable | stub
 * @returns {{ preScript: string, postScript: string, order: string[] }}
 */
function handle(cycles, model, strategy = 'deferred') {
  if (!cycles || cycles.length === 0) {
    return { preScript: '', postScript: '', order: [] };
  }

  // 收集所有环中的实体
  const cycleEntities = cycles.flat();
  // 在环内排一个可用顺序（考虑非环依赖）
  // 简单策略：按原始顺序排列，但确保在非环实体之后
  const order = cycleEntities;

  switch (strategy) {
    case 'nullable':
      return handleNullable(order, model);
    case 'stub':
      return handleStub(order, model);
    case 'deferred':
    default:
      return handleDeferred(order);
  }
}

function handleDeferred(cycleEntities) {
  const entityList = cycleEntities.join(', ');
  const preScript = [
    `-- 循环依赖检测: [${entityList}]`,
    '-- 使用延迟约束检查策略',
    'BEGIN;',
    'SET CONSTRAINTS ALL DEFERRED;',
    '',
  ].join('\n');

  const postScript = [
    '',
    'SET CONSTRAINTS ALL IMMEDIATE;',
    'COMMIT;',
  ].join('\n');

  return { preScript, postScript, order: cycleEntities };
}

function handleNullable(cycleEntities, model) {
  // 找到环中可空的 FK，使用两趟插入策略
  const lines = [
    `-- 循环依赖检测: [${cycleEntities.join(', ')}]`,
    '-- 使用可空 FK 两趟插入策略',
  ];

  // 第一趟：插入时将环内 FK 设为 NULL
  const updateStmts = [];

  for (const entityName of cycleEntities) {
    const entity = model.entities.get(entityName);
    if (!entity) continue;

    for (const field of entity.fields) {
      if (field.fk) {
        const parentEntity = field.fk.split('.')[0];
        if (cycleEntities.includes(parentEntity)) {
          if (!field.nullable) {
            lines.push(`-- 警告: ${entityName}.${field.name} 引用 ${field.fk} 但不可为 NULL，建议使用 deferred 策略`);
          }
          // 后续需要 UPDATE 语句填充这个 FK
          updateStmts.push({ entity: entityName, field: field.name, ref: field.fk });
        }
      }
    }
  }

  const preScript = lines.join('\n') + '\n';
  const postScript = updateStmts.map((u) =>
    `-- UPDATE ${u.entity} SET ${u.field} = ... WHERE ...;  -- 需要手动补全`
  ).join('\n') + '\n';

  return { preScript, postScript, order: cycleEntities };
}

function handleStub(cycleEntities, model) {
  const lines = [
    `-- 循环依赖检测: [${cycleEntities.join(', ')}]`,
    '-- 使用占位行策略',
  ];

  // 对第一个实体创建占位行
  const firstEntity = model.entities.get(cycleEntities[0]);
  if (firstEntity) {
    const pkField = firstEntity.fields.find((f) => f.pk);
    if (pkField) {
      lines.push(`-- 占位行: ${cycleEntities[0]}`);
      const stubCols = [pkField.name];
      const stubVals = ['0'];
      for (const f of firstEntity.fields) {
        if (!f.pk && !f.fk) {
          stubCols.push(f.name);
          stubVals.push(f.nullable ? 'NULL' : "'__STUB__'");
        }
      }
      lines.push(`INSERT INTO ${cycles[0][0]} (${stubCols.join(', ')}) VALUES (${stubVals.join(', ')});`);
      lines.push('');
    }
  }

  const preScript = lines.join('\n') + '\n';
  const postScript = `\n-- 删除占位行\nDELETE FROM ${cycleEntities[0]} WHERE id = 0;\n`;

  return { preScript, postScript, order: cycleEntities };
}

module.exports = { handle };
