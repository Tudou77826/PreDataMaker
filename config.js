const fs = require('fs');
const path = require('path');

const llmFile = path.join(__dirname, 'llm.json');

let llmConfig = {
  baseUrl: 'https://coding.dashscope.aliyuncs.com/v1',
  authToken: '',
  models: ['qwen3.6-plus', 'MiniMax-M2.5'],
};

try {
  if (fs.existsSync(llmFile)) {
    const loaded = JSON.parse(fs.readFileSync(llmFile, 'utf-8'));
    Object.assign(llmConfig, loaded);
  }
} catch (err) {
  console.warn(`读取 llm.json 失败: ${err.message}`);
}

// 环境变量可覆盖文件配置
if (process.env.PDM_LLM_TOKEN) llmConfig.authToken = process.env.PDM_LLM_TOKEN;
if (process.env.PDM_LLM_URL) llmConfig.baseUrl = process.env.PDM_LLM_URL;

module.exports = {
  port: process.env.PORT || 3000,
  llm: llmConfig,
};
