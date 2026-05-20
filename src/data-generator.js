'use strict';

const { randomUUID } = require('crypto');

// 内嵌假数据集
const FAKE = {
  firstNames: ['张伟', '李娜', '王芳', '刘洋', '陈明', '杨秀英', '赵敏', '黄磊', '周杰', '吴彦祖',
    '林青霞', '徐静蕾', '孙俪', '马化腾', '朱婷', '胡军', '郭靖', '何炅', '罗永浩', '梁朝伟',
    '宋丹丹', '唐嫣', '韩红', '曹操', '冯小刚', '董卿', '程维', '蔡徐坤', '邓超', '许嵩'],
  lastNames: ['张', '李', '王', '刘', '陈', '杨', '赵', '黄', '周', '吴',
    '徐', '孙', '马', '朱', '胡', '郭', '何', '罗', '梁', '宋'],
  cities: ['北京', '上海', '广州', '深圳', '杭州', '成都', '武汉', '南京', '重庆', '西安',
    '苏州', '长沙', '天津', '郑州', '东莞', '青岛', '沈阳', '宁波', '昆明', '大连'],
  streets: ['中山路', '人民路', '解放路', '建设路', '和平路', '光明路', '幸福路', '文化路', '科技路', '创新大道'],
  domains: ['qq.com', '163.com', 'gmail.com', 'outlook.com', 'foxmail.com', '126.com', 'sina.com', 'yahoo.com'],
  companies: ['华为', '腾讯', '阿里巴巴', '字节跳动', '百度', '京东', '美团', '小米', '网易', '滴滴',
    '拼多多', '快手', 'B站', '携程', '蚂蚁集团'],
  productNames: ['智能手表', '蓝牙耳机', '机械键盘', '显示器', '笔记本电脑', '平板电脑', '充电宝', '数据线',
    '手机壳', '鼠标垫', '摄像头', '路由器', '音箱', '台灯', '背包'],
  words: ['创新', '科技', '未来', '智能', '卓越', '高效', '领先', '专业', '优质', '可靠',
    '稳定', '安全', '便捷', '灵活', '开放', '协作', '共赢', '发展', '生态', '平台'],
  statuses: ['active', 'inactive', 'pending', 'completed', 'cancelled'],
};

function pickRandom(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

function randomInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function randomFloat(min, max, decimals = 2) {
  return parseFloat((Math.random() * (max - min) + min).toFixed(decimals));
}

function randomDate() {
  const start = new Date('2020-01-01').getTime();
  const end = Date.now();
  const d = new Date(start + Math.random() * (end - start));
  return d.toISOString().split('T')[0];
}

function randomTimestamp() {
  const start = new Date('2020-01-01').getTime();
  const end = Date.now();
  const d = new Date(start + Math.random() * (end - start));
  return d.toISOString().replace('T', ' ').replace('Z', '+00');
}

function fakeEmail() {
  const name = pickRandom(['zhangsan', 'lisi', 'wangwu', 'user', 'admin', 'test', 'demo', 'hello'])
    + randomInt(1, 999);
  return `${name}@${pickRandom(FAKE.domains)}`;
}

function fakePhone() {
  const prefixes = ['138', '139', '150', '151', '186', '187', '188', '135', '136', '158'];
  return pickRandom(prefixes) + String(randomInt(10000000, 99999999));
}

function fakeName() {
  return pickRandom(FAKE.lastNames) + pickRandom(FAKE.firstNames);
}

function fakeUrl() {
  return `https://www.${pickRandom(FAKE.companies).toLowerCase()}.com/${pickRandom(FAKE.words).toLowerCase()}`;
}

function fakeAddress() {
  return `${pickRandom(FAKE.cities)}市${pickRandom(FAKE.streets)}${randomInt(1, 200)}号`;
}

function fakeUsername() {
  return pickRandom(['user', 'admin', 'test', 'dev', 'zhang', 'li', 'wang']) + randomInt(1, 999);
}

function fakeTitle() {
  return `${pickRandom(FAKE.words)}${pickRandom(FAKE.words)}${pickRandom(['方案', '报告', '计划', '总结', '分析', '设计'])}`;
}

// 基于注释关键词的提示映射
const COMMENT_HINTS = [
  { keywords: ['email', 'e-mail', '邮箱', '邮件'], generator: () => fakeEmail() },
  { keywords: ['phone', 'tel', '手机', '电话', 'mobile'], generator: () => fakePhone() },
  { keywords: ['name', '姓名', '名字', 'username', '用户名'], generator: () => fakeName() },
  { keywords: ['address', '地址', '住址'], generator: () => fakeAddress() },
  { keywords: ['city', '城市'], generator: () => pickRandom(FAKE.cities) },
  { keywords: ['url', 'website', '链接', '网址'], generator: () => fakeUrl() },
  { keywords: ['title', '标题', 'subject'], generator: () => fakeTitle() },
  { keywords: ['description', '描述', 'body', 'content', '内容', '备注'], generator: () => `${pickRandom(FAKE.words)}${pickRandom(FAKE.words)}，${pickRandom(FAKE.words)}${pickRandom(FAKE.words)}。` },
  { keywords: ['price', '价格', '金额', 'salary', '薪水', 'cost', 'fee'], generator: () => randomFloat(1, 10000, 2) },
  { keywords: ['status', '状态'], generator: () => pickRandom(FAKE.statuses) },
  { keywords: ['company', '公司', '企业'], generator: () => pickRandom(FAKE.companies) },
  { keywords: ['product', '商品', '产品名'], generator: () => pickRandom(FAKE.productNames) },
  { keywords: ['ip'], generator: () => `192.168.${randomInt(0, 255)}.${randomInt(1, 254)}` },
  { keywords: ['slug', '别名', 'alias'], generator: () => `${pickRandom(FAKE.words).toLowerCase()}-${randomInt(1, 999)}` },
];

/**
 * 判断字段是否适合 LLM 生成（业务文本）
 * @param {Object} field
 * @returns {boolean}
 */
function isLLMField(field) {
  if (field.pk || field.fk) return false;
  if (field.default !== null) return false;
  if (field.enumValues && field.enumValues.length > 0) return false;

  const type = field.type.toLowerCase();
  const techTypes = [
    'serial', 'bigserial', 'smallint', 'integer', 'int', 'bigint',
    'decimal', 'numeric', 'real', 'double precision', 'float',
    'boolean', 'bool',
    'date', 'timestamp', 'timestamptz', 'timestamp without time zone', 'timestamp with time zone',
    'time', 'timetz',
    'uuid',
    'json', 'jsonb',
    'bytea', 'bit', 'bit varying',
    'inet', 'cidr', 'macaddr',
    'money',
  ];

  // 如果类型匹配技术类型，不走 LLM
  for (const tt of techTypes) {
    if (type.startsWith(tt)) return false;
  }

  // varchar/char/text 类型 + 有业务注释 -> 适合 LLM
  if (['varchar', 'character varying', 'char', 'character', 'text'].some(t => type.startsWith(t))) {
    // 没有注释也走 LLM（生成更有意义的数据）
    return true;
  }

  return false;
}

/**
 * 获取需要 LLM 生成的字段名列表
 * @param {Object} entity
 * @returns {string[]}
 */
function getLLMFields(entity) {
  return entity.fields.filter((f) => isLLMField(f)).map((f) => f.name);
}

/**
 * 本地生成单个字段值
 * @param {Object} field
 * @param {Object} ctx - { rowIndex, fkPool, entityName }
 * @returns {*}
 */
function generateValue(field, ctx = {}) {
  // FK 字段
  if (field.fk && ctx.fkPool) {
    const pool = ctx.fkPool[field.fk];
    if (pool && pool.length > 0) {
      return pickRandom(pool);
    }
    return null;
  }

  // 有默认值且非用户覆盖
  if (field.default !== null && field.default !== undefined) {
    return null; // SQL 中使用 DEFAULT
  }

  // nullable 字段有 10% 概率为 NULL
  if (field.nullable && Math.random() < 0.1) {
    return null;
  }

  const type = field.type.toLowerCase();

  // auto PK
  if (type === 'serial' || type === 'bigserial') {
    return (ctx.rowIndex || 0) + 1;
  }

  // 枚举
  if (field.enumValues && field.enumValues.length > 0) {
    return pickRandom(field.enumValues);
  }

  // 注释提示
  if (field.comment) {
    for (const hint of COMMENT_HINTS) {
      if (hint.keywords.some((k) => field.comment.toLowerCase().includes(k.toLowerCase()))) {
        return hint.generator();
      }
    }
  }

  // 按类型生成
  if (type.startsWith('smallint')) return randomInt(1, 32767);
  if (type.startsWith('int') || type.startsWith('bigint')) return randomInt(1, 100000);
  if (type.startsWith('decimal') || type.startsWith('numeric')) {
    const scale = field.constraints?.scale || 2;
    return randomFloat(1, 10000, scale);
  }
  if (type.startsWith('real') || type.startsWith('double') || type.startsWith('float')) {
    return randomFloat(1, 10000, 6);
  }
  if (type.startsWith('varchar') || type.startsWith('character varying') || type.startsWith('char') || type.startsWith('character')) {
    const maxLen = field.constraints?.maxLength || 20;
    return fakeUsername().slice(0, maxLen);
  }
  if (type === 'text') return `${pickRandom(FAKE.words)}${pickRandom(FAKE.words)}${pickRandom(FAKE.words)}`;
  if (type === 'boolean' || type === 'bool') return Math.random() > 0.3;
  if (type === 'date') return randomDate();
  if (type.startsWith('timestamp')) return randomTimestamp();
  if (type === 'time') return `${String(randomInt(0, 23)).padStart(2, '0')}:${String(randomInt(0, 59)).padStart(2, '0')}:${String(randomInt(0, 59)).padStart(2, '0')}`;
  if (type === 'uuid') return randomUUID();
  if (type === 'inet') return `192.168.${randomInt(0, 255)}.${randomInt(1, 254)}`;
  if (type === 'json' || type === 'jsonb') return { key: pickRandom(FAKE.words) };
  if (type === 'money') return randomFloat(1, 10000, 2);

  // 默认
  return pickRandom(FAKE.words);
}

/**
 * 为一张表生成所有行（本地算法部分）
 * @param {Object} entity
 * @param {Object[]} partialRows - 用户提供的行
 * @param {Object} fkPool - { "entity.field": [values] }
 * @returns {Object[]} 行数据数组
 */
function generateRows(entity, partialRows = [], fkPool = {}) {
  const rows = [];
  const targetCount = entity.rowCount || 5;
  const uniqueTrackers = new Map(); // fieldName -> Set<value>

  for (let i = 0; i < targetCount; i++) {
    // 以 partialData 为基础
    const base = i < partialRows.length ? { ...partialRows[i] } : {};
    const row = {};

    for (const field of entity.fields) {
      if (field.pk && (field.type === 'serial' || field.type === 'bigserial')) {
        // 自增主键
        row[field.name] = i + 1;
        continue;
      }

      if (base[field.name] !== undefined) {
        // 用户提供的值
        row[field.name] = base[field.name];
        continue;
      }

      if (isLLMField(field)) {
        // LLM 字段先跳过，后续由 LLM 填充
        row[field.name] = null;
        row[`__llm_${field.name}`] = true;
        continue;
      }

      const value = generateValue(field, { rowIndex: i, fkPool, entityName: entity.name });

      // UNIQUE 检查
      if (field.unique && value !== null) {
        if (!uniqueTrackers.has(field.name)) {
          uniqueTrackers.set(field.name, new Set());
        }
        const used = uniqueTrackers.get(field.name);
        let finalVal = value;
        let attempts = 0;
        while (used.has(String(finalVal)) && attempts < 10) {
          finalVal = String(value) + '_' + i + '_' + randomInt(1, 999);
          attempts++;
        }
        used.add(String(finalVal));
        row[field.name] = finalVal;
      } else {
        row[field.name] = value;
      }
    }

    rows.push(row);
  }

  return rows;
}

module.exports = {
  generateValue,
  generateRows,
  isLLMField,
  getLLMFields,
  FAKE,
};
