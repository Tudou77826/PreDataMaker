const express = require('express');
const path = require('path');
const config = require('./config');
const apiRoutes = require('./src/api-routes');

const app = express();

app.use(express.json({ limit: '2mb' }));
app.use(express.static(path.join(__dirname, 'public')));

app.use('/api', apiRoutes);

app.listen(config.port, () => {
  console.log(`PreDataMaker running at http://localhost:${config.port}`);
  const hasToken = !!config.llm.authToken;
  console.log(`LLM: ${hasToken ? '已连接' : '未配置 Token'} | 模型: ${config.llm.models.join(', ')}`);
});
