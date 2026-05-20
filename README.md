# PreDataMaker

基于 ER 图定义 + LLM，自动生成可直接执行的 PostgreSQL INSERT 脚本。

为测试环境快速搭建完整、真实、关联正确的数据底座。

## 截图

| Step 1 — 编辑 ER 模型 | Step 2 — 预览 ER 图 | Step 3 — SQL 输出 |
|:---:|:---:|:---:|
| ![Step 1](docs/step1-edit.png) | ![Step 2](docs/step2-preview.png) | ![Step 3](docs/step3-output.png) |

## 使用流程

### 1. 编辑 ER 模型

在 YAML 编辑器中定义数据库结构，或从左侧选择一个示例模板快速开始。

```yaml
metadata:
  name: 电商数据库

entities:
  users:
    row_count: 10
    comment: 系统用户表
    fields:
      - name: id
        type: serial
        pk: true
      - name: username
        type: varchar(50)
        unique: true
        comment: 用户名
      - name: email
        type: varchar(255)
        unique: true
        comment: 邮箱地址

  orders:
    row_count: 20
    fields:
      - name: id
        type: serial
        pk: true
      - name: user_id
        type: integer
        fk: users.id
      - name: total_amount
        type: decimal(12,2)
        comment: 订单总金额
      - name: status
        type: varchar(20)
        enum_values: [pending, shipped, delivered]
        default: "pending"

relationships:
  - name: user_orders
    type: 1:N
    from: { entity: users, field: id }
    to:   { entity: orders, field: user_id }

partial_data:
  users:
    - { username: "admin", email: "admin@example.com" }
```

### 2. 解析 ER 模型

点击「解析 ER 模型」，系统会：

- 解析 YAML 中的实体、字段、关系
- 拓扑排序确定生成顺序（按外键依赖）
- 检测循环依赖并给出处理策略
- 渲染可交互的 ER 关系图（支持拖拽、缩放、悬停高亮）

在「补充数据」标签页中，可以为每张表粘贴 CSV 格式的已有数据。

### 3. 生成 SQL

点击「生成 SQL」，系统会：

- 对每张表，由本地算法生成技术字段（ID、时间戳、金额等）
- 对业务文本字段（姓名、地址、商品名等），调用 LLM 生成真实多样的中文数据
- 流式输出到界面，可实时查看生成进度和 LLM 思考过程
- 最终输出完整的、按依赖顺序排列的 PostgreSQL INSERT 脚本

## 快速开始

```bash
# 安装依赖
npm install

# 配置 LLM（编辑 llm.json）
cp llm.json.example llm.json
# 填入你的 API Token

# 启动
node server.js
# 打开 http://localhost:3000
```

## LLM 配置

编辑项目根目录的 `llm.json`（已加入 .gitignore）：

```json
{
  "baseUrl": "https://coding.dashscope.aliyuncs.com/v1",
  "authToken": "your-api-token",
  "models": ["qwen3.6-plus", "MiniMax-M2.5"]
}
```

支持任何 OpenAI 兼容的 API 端点。前端可在多个模型间切换，并可开关思考模式。

## YAML 定义格式

### 实体定义

| 字段 | 说明 |
|------|------|
| `row_count` | 生成行数 |
| `comment` | 表说明（LLM 会参考） |
| `fields` | 字段列表 |
| `fields[].pk` | 主键 |
| `fields[].fk` | 外键，格式 `表名.字段名` |
| `fields[].unique` | 唯一约束 |
| `fields[].nullable` | 可空 |
| `fields[].comment` | 字段说明（LLM 会参考） |
| `fields[].enum_values` | 枚举值列表 |
| `fields[].default` | 默认值 |

### 支持的字段类型

`serial`, `bigserial`, `integer`, `bigint`, `decimal(n,m)`, `real`, `varchar(n)`, `text`, `boolean`, `date`, `timestamp`, `timestamptz`, `uuid`, `json`, `jsonb`

### 关系类型

- `1:1` — 一对一
- `1:N` — 一对多
- `N:N` — 多对多（需指定 `junction_table`）

### 部分数据

`partial_data` 允许为表预填部分字段值，未填的字段自动生成：

```yaml
partial_data:
  users:
    - { username: "zhangsan", email: "zhang@example.com" }
```

## 技术栈

- **后端**: Node.js + Express
- **前端**: 纯 HTML + CSS + JavaScript
- **ER 可视化**: D3.js 力导向图
- **LLM**: OpenAI 兼容 API（流式 SSE）
- **SQL**: PostgreSQL INSERT 语法

## 项目结构

```
PreDataMaker/
├── server.js              # Express 入口
├── config.js              # 配置加载（从 llm.json）
├── llm.json.example       # LLM 配置模板
├── public/                # 前端
│   ├── index.html
│   ├── css/main.css
│   └── js/app.js
├── src/                   # 后端核心
│   ├── api-routes.js      # API 路由
│   ├── yaml-parser.js     # YAML 解析 + 校验
│   ├── topo-sort.js       # 拓扑排序 + 环检测
│   ├── data-generator.js  # 本地数据生成
│   ├── llm-generator.js   # LLM 智能生成
│   ├── fk-resolver.js     # 外键解析
│   ├── sql-builder.js     # SQL 构建
│   └── ...
├── samples/               # 示例 YAML
│   ├── ecommerce.yaml
│   ├── blog.yaml
│   └── hr.yaml
└── docs/                  # 截图
```

## License

MIT
