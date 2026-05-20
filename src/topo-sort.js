'use strict';

/**
 * Kahn 拓扑排序 + 环检测
 * @param {Object} model - ParsedModel { entities: Map, relationships: Array }
 * @returns {{ order: string[], cycles: string[][] }}
 */
function sort(model) {
  const entityNames = [...model.entities.keys()];
  const n = entityNames.length;

  if (n === 0) return { order: [], cycles: [] };

  // 构建邻接表和入度
  const adj = new Map();   // parent -> [child, ...]
  const inDegree = new Map();

  for (const name of entityNames) {
    adj.set(name, []);
    inDegree.set(name, 0);
  }

  // 从实体的 FK 字段推导依赖边
  for (const [entityName, entity] of model.entities) {
    for (const field of entity.fields) {
      if (field.fk) {
        const parentEntity = field.fk.split('.')[0];
        if (parentEntity !== entityName && model.entities.has(parentEntity)) {
          adj.get(parentEntity).push(entityName);
          inDegree.set(entityName, inDegree.get(entityName) + 1);
        }
      }
    }
  }

  // 从 relationships 推导（补充）
  for (const rel of model.relationships) {
    if (rel.type === '1:1' || rel.type === '1:N') {
      // from 是 parent, to 是 child
      const parent = rel.from.entity;
      const child = rel.to.entity;
      if (parent !== child && adj.has(parent) && adj.has(child)) {
        // 避免重复边
        if (!adj.get(parent).includes(child)) {
          adj.get(parent).push(child);
          inDegree.set(child, inDegree.get(child) + 1);
        }
      }
    }
    // N:N 的中间表依赖两个端点，中间表定义中已有 FK
  }

  // Kahn 算法
  const queue = [];
  for (const [name, deg] of inDegree) {
    if (deg === 0) queue.push(name);
  }

  const order = [];
  while (queue.length > 0) {
    const node = queue.shift();
    order.push(node);

    for (const neighbor of adj.get(node)) {
      inDegree.set(neighbor, inDegree.get(neighbor) - 1);
      if (inDegree.get(neighbor) === 0) {
        queue.push(neighbor);
      }
    }
  }

  // 检测环
  const cycles = [];
  if (order.length < n) {
    const remaining = entityNames.filter((name) => !order.includes(name));
    // DFS 找环组
    const visited = new Set();
    for (const start of remaining) {
      if (visited.has(start)) continue;
      const cycle = [];
      const stack = [start];
      while (stack.length > 0) {
        const node = stack.pop();
        if (visited.has(node)) continue;
        visited.add(node);
        cycle.push(node);
        // 跟踪剩余节点中的出边
        const entity = model.entities.get(node);
        for (const field of entity.fields) {
          if (field.fk) {
            const parent = field.fk.split('.')[0];
            if (remaining.includes(parent) && !visited.has(parent)) {
              stack.push(parent);
            }
          }
        }
      }
      if (cycle.length > 0) cycles.push(cycle);
    }
  }

  return { order, cycles };
}

module.exports = { sort };
