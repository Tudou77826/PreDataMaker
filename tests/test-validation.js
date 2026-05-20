const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch({ headless: false });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();

  // 收集 console 日志
  const logs = [];
  page.on('console', msg => logs.push(`[${msg.type()}] ${msg.text()}`));

  // 收集页面错误
  const errors = [];
  page.on('pageerror', err => errors.push(err.message));

  await page.goto('http://localhost:3000', { waitUntil: 'networkidle' });
  await page.waitForTimeout(1000);

  // ===== Test 1: 检查初始状态 =====
  console.log('\n=== Test 1: 初始状态 ===');
  const title = await page.textContent('.sb-brand');
  console.log('标题:', title);

  const modelOptions = await page.$$eval('#sel-model option', opts => opts.map(o => o.value));
  console.log('模型列表:', modelOptions);

  // ===== Test 2: 加载 ecommerce 示例 =====
  console.log('\n=== Test 2: 加载示例 ===');
  await page.selectOption('#sel-sample', 'ecommerce');
  await page.waitForTimeout(500);

  const yamlValue = await page.inputValue('#yaml-input');
  console.log('YAML 已加载:', yamlValue.length > 0 ? 'YES' : 'NO');

  // ===== Test 3: 解析 =====
  console.log('\n=== Test 3: 解析 ER 模型 ===');
  await page.click('#btn-parse');
  await page.waitForTimeout(3000);

  const statusAfterParse = await page.textContent('#status-bar');
  console.log('解析状态:', statusAfterParse);

  const erSvg = await page.$('#er-diagram-container svg');
  console.log('ER 图已渲染:', erSvg ? 'YES' : 'NO');

  // ===== Test 4: 不填数据直接生成，应该被拦住 =====
  console.log('\n=== Test 4: 不填数据生成 ===');
  await page.click('#btn-generate');
  await page.waitForTimeout(500);

  const statusNoData = await page.textContent('#status-bar');
  console.log('拦截状态:', statusNoData);
  const blocked = statusNoData.includes('补充数据') || statusNoData.includes('提供真实数据');
  console.log('无数据拦截:', blocked ? 'PASS' : 'FAIL');

  // ===== Test 5: 填入正确数据后生成 =====
  console.log('\n=== Test 5: 填入正确数据 ===');
  // 切到 CSV 标签
  await page.click('.sub-tab[data-sub="csv"]');
  await page.waitForTimeout(500);

  // 填入 categories 表数据
  const categoriesTextarea = await page.$('textarea[data-table="categories"]');
  if (categoriesTextarea) {
    await categoriesTextarea.fill('name,comment\n电子产品,手机电脑等\n服装,衣服鞋帽');
    console.log('categories 数据已填入');
  } else {
    console.log('categories textarea 未找到');
  }

  // 填入 users 表数据
  const usersTextarea = await page.$('textarea[data-table="users"]');
  if (usersTextarea) {
    await usersTextarea.fill('username,email\nzhangsan,zhang@test.com\nlisi,li@test.com');
    console.log('users 数据已填入');
  } else {
    console.log('users textarea 未找到');
  }

  // 点击生成
  await page.click('#btn-generate');
  console.log('已点击生成...');

  // 等待完成
  for (let i = 0; i < 60; i++) {
    await page.waitForTimeout(1000);
    const status = await page.textContent('#status-bar');
    if (status.includes('完成') || status.includes('失败')) {
      console.log('生成结果:', status);
      break;
    }
    if (i === 59) {
      console.log('生成超时，当前状态:', status);
    }
  }

  // 检查 SQL 输出
  const sqlContent = await page.textContent('#sql-output');
  console.log('SQL 长度:', sqlContent.length);
  console.log('包含 INSERT:', sqlContent.includes('INSERT') ? 'YES' : 'NO');

  // ===== Test 6: 校验 - 枚举值错误 =====
  console.log('\n=== Test 6: 枚举值校验 ===');
  // 回到 Step 1 改 YAML，加 enum_values
  await page.click('.sb-step[data-step="edit"]');
  await page.waitForTimeout(500);

  // 回到 CSV 标签
  await page.click('.sb-step[data-step="preview"]');
  await page.waitForTimeout(500);
  await page.click('.sub-tab[data-sub="csv"]');
  await page.waitForTimeout(500);

  // 给 orders 表填一个错误的 status 值
  const ordersTextarea = await page.$('textarea[data-table="orders"]');
  if (ordersTextarea) {
    await ordersTextarea.fill('status\nINVALID_STATUS');
    console.log('orders 错误数据已填入');
  }

  await page.click('#btn-generate');
  await page.waitForTimeout(1000);

  const errorList = await page.$('.error-list');
  if (errorList) {
    const errorText = await errorList.textContent();
    console.log('校验错误已显示:', errorText.substring(0, 200));
  } else {
    const status = await page.textContent('#status-bar');
    console.log('状态:', status);
  }

  // ===== 汇总 =====
  console.log('\n=== 测试汇总 ===');
  console.log('页面错误:', errors.length === 0 ? '无' : errors);
  console.log('Console 错误:', logs.filter(l => l.includes('[error]')).length === 0 ? '无' : logs.filter(l => l.includes('[error]')));

  await browser.close();
})();
