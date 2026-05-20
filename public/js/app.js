'use strict';

// PreDataMaker 前端应用
const PDM = {
  parsedModel: null,
  generatedSQL: '',
  partialData: {},
};

// ========== 初始化 ==========
document.addEventListener('DOMContentLoaded', () => {
  initSteps();
  initSubTabs();
  initButtons();
  loadModels();
  loadFromStorage();
});

// ========== 步骤导航 ==========
let currentStep = 'edit';

function initSteps() {
  document.querySelectorAll('.sb-step').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (btn.disabled) return;
      switchStep(btn.dataset.step);
    });
  });
}

function switchStep(step) {
  currentStep = step;

  document.querySelectorAll('.sb-step').forEach((s) => {
    s.classList.toggle('active', s.dataset.step === step);
  });

  document.querySelectorAll('.view').forEach((v) => v.classList.remove('active'));
  document.getElementById('view-' + step).classList.add('active');
}

function enableStep(step) {
  const btn = document.querySelector(`.sb-step[data-step="${step}"]`);
  if (btn) btn.disabled = false;
  const order = ['edit', 'preview', 'output'];
  const idx = order.indexOf(step);
  if (idx > 0) {
    const prev = document.querySelector(`.sb-step[data-step="${order[idx - 1]}"]`);
    if (prev) prev.classList.add('done');
  }
}

function initSubTabs() {
  document.querySelectorAll('.sub-tabs').forEach((bar) => {
    bar.querySelectorAll('.sub-tab').forEach((tab) => {
      tab.addEventListener('click', () => {
        const target = tab.dataset.sub;
        bar.querySelectorAll('.sub-tab').forEach((t) => t.classList.remove('active'));
        tab.classList.add('active');
        // 切换 sub-content
        document.querySelectorAll('.sub-content').forEach((sc) => {
          sc.classList.toggle('active', sc.id === 'sub-' + target);
        });
      });
    });
  });
}

// ========== 按钮事件 ==========
function initButtons() {
  document.getElementById('btn-parse').addEventListener('click', parseYAML);
  document.getElementById('btn-generate').addEventListener('click', generateSQL);
  document.getElementById('btn-download').addEventListener('click', downloadSQL);
  document.getElementById('btn-copy').addEventListener('click', copySQL);
  document.getElementById('btn-help').addEventListener('click', () => {
    document.getElementById('help-modal').classList.remove('hidden');
  });
  document.querySelector('.modal-close').addEventListener('click', () => {
    document.getElementById('help-modal').classList.add('hidden');
  });
  document.getElementById('sel-sample').addEventListener('change', loadSample);

  // 自动保存
  document.getElementById('yaml-input').addEventListener('input', debounce(saveToStorage, 1000));
}

// ========== 加载模型列表 ==========
let llmAvailable = false;

async function loadModels() {
  const sel = document.getElementById('sel-model');
  try {
    const resp = await fetch('/api/health');
    const health = await resp.json();

    llmAvailable = health.llm === 'connected';
    sel.innerHTML = '';

    if (!llmAvailable) {
      sel.innerHTML = '<option value="">LLM 不可用</option>';
      setStatus('LLM 不可用，请配置 API Token');
      return;
    }

    const modelsResp = await fetch('/api/models');
    const data = await modelsResp.json();

    if (!data.models || data.models.length === 0) {
      sel.innerHTML = '<option value="">无可用模型</option>';
      llmAvailable = false;
      return;
    }

    data.models.forEach((m) => {
      const opt = document.createElement('option');
      opt.value = m;
      opt.textContent = m;
      sel.appendChild(opt);
    });

    setStatus('就绪');
  } catch {
    sel.innerHTML = '<option value="">无法连接服务</option>';
    llmAvailable = false;
  }
}

// ========== 解析 YAML ==========
async function parseYAML() {
  const yamlInput = document.getElementById('yaml-input').value.trim();
  if (!yamlInput) {
    setStatus('请输入 YAML 定义');
    return;
  }

  setStatus('解析中...');
  try {
    const resp = await fetch('/api/parse', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ yaml: yamlInput }),
    });

    const data = await resp.json();

    if (!resp.ok || (data.errors && data.errors.length > 0 && !data.tables)) {
      showPreviewError(data.errors || [data.error]);
      return;
    }

    PDM.parsedModel = data;
    renderPreview(data);
    document.getElementById('btn-generate').disabled = false;

    // 渲染部分数据编辑区
    renderPartialDataEditor(data);

    // 保存
    saveToStorage();

    // 启用步骤2并自动跳转
    enableStep('preview');
    switchStep('preview');

    const cycleInfo = data.cycles.length > 0 ? ` | 循环: ${data.cycles.length}` : '';
    setStatus(`解析成功 | 表: ${data.tables.length} | 关系: ${data.relationships.length}${cycleInfo}`);
  } catch (err) {
    setStatus('解析失败: ' + err.message);
  }
}

// ========== 渲染预览（D3 ER 图） ==========
function renderPreview(data) {
  const container = document.getElementById('preview-content');
  let html = '';

  if (data.warnings && data.warnings.length > 0) {
    html += '<div class="warning-list"><strong>警告:</strong><ul>';
    data.warnings.forEach((w) => { html += `<li>${escHtml(w)}</li>`; });
    html += '</ul></div>';
  }

  if (data.tables && data.tables.length > 0) {
    html += '<div class="er-diagram-card" id="er-diagram-container"></div>';
  }

  if (data.cycles && data.cycles.length > 0) {
    html += '<div class="cycle-warning"><strong>循环依赖检测:</strong><ul>';
    data.cycles.forEach((c) => { html += `<li>${c.join(' ↔ ')}</li>`; });
    html += '</ul><p>将使用延迟约束检查策略处理。</p></div>';
  }

  container.innerHTML = html;

  if (data.tables && data.tables.length > 0 && typeof d3 !== 'undefined') {
    requestAnimationFrame(() => renderERDiagram(data));
  }
}

function showPreviewError(errors) {
  const container = document.getElementById('preview-content');
  let html = '<div class="error-list"><strong>解析错误:</strong><ul>';
  errors.forEach((e) => { html += `<li>${escHtml(e)}</li>`; });
  html += '</ul></div>';
  container.innerHTML = html;
  setStatus('解析失败');
}

// ========== 部分数据编辑器 ==========
function renderPartialDataEditor(data) {
  const area = document.getElementById('partial-data-area');

  if (!data.tables || data.tables.length === 0) {
    area.innerHTML = '<p class="hint">没有可用的表</p>';
    return;
  }

  let html = `<p style="color:var(--text-dim);font-size:12px;margin-bottom:12px">
    为每张表粘贴 CSV 数据（首行为列名，需与字段名一致）。留空的字段将自动生成。<br>
    支持 YAML <code>partial_data</code> 中已定义的数据，也可在此覆盖。
  </p>`;

  for (const table of data.tables) {
    const fields = table.fields.filter((f) => f.type !== 'serial' && f.type !== 'bigserial');
    if (fields.length === 0) continue;

    // 从 parsedModel 的 partial_data 中预填充
    const prefill = buildPrefillCSV(table.name, fields, data);

    html += `<div class="csv-table-block">`;
    html += `<div class="csv-table-header">`;
    html += `<h4>${escHtml(table.name)}</h4>`;
    html += `<span class="csv-columns">列: ${fields.map((f) => `<code>${escHtml(f.name)}</code>`).join(', ')}</span>`;
    html += `</div>`;
    html += `<textarea class="csv-input" data-table="${escHtml(table.name)}" spellcheck="false"`;
    html += ` placeholder="${fields.map((f) => f.name).join(',')}
${fields.map(() => '(auto)').join(', ')}"`;
    html += `>${escHtml(prefill)}</textarea>`;
    html += `</div>`;
  }

  area.innerHTML = html;
}

/**
 * 从 parsedModel 的 partial_data 构建 CSV 预填充内容
 */
function buildPrefillCSV(tableName, fields, data) {
  // data 来自 parse API，没有 partial_data。
  // 从 YAML 中提取 partial_data
  const yamlInput = document.getElementById('yaml-input').value.trim();
  if (!yamlInput) return '';

  try {
    const yamlObj = jsyaml.load(yamlInput);
    const rows = yamlObj?.partial_data?.[tableName];
    if (!Array.isArray(rows) || rows.length === 0) return '';

    const header = fields.map((f) => f.name);
    const lines = [header.join(',')];

    for (const row of rows) {
      const vals = header.map((col) => {
        const v = row[col];
        if (v === undefined || v === null) return '';
        const s = String(v);
        // CSV 转义：含逗号或引号则加引号
        if (s.includes(',') || s.includes('"') || s.includes('\n')) {
          return '"' + s.replace(/"/g, '""') + '"';
        }
        return s;
      });
      lines.push(vals.join(','));
    }

    return lines.join('\n');
  } catch {
    return '';
  }
}

/**
 * 解析 CSV 文本为行数组
 */
function parseCSV(csvText) {
  const lines = csvText.trim().split('\n');
  if (lines.length < 2) return [];

  // 解析 CSV 行（处理引号内的逗号）
  function splitCSVLine(line) {
    const result = [];
    let current = '';
    let inQuotes = false;

    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (inQuotes) {
        if (ch === '"') {
          if (i + 1 < line.length && line[i + 1] === '"') {
            current += '"';
            i++;
          } else {
            inQuotes = false;
          }
        } else {
          current += ch;
        }
      } else {
        if (ch === '"') {
          inQuotes = true;
        } else if (ch === ',') {
          result.push(current);
          current = '';
        } else {
          current += ch;
        }
      }
    }
    result.push(current);
    return result;
  }

  const header = splitCSVLine(lines[0]).map((h) => h.trim());
  const rows = [];

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;

    const values = splitCSVLine(line);
    const row = {};
    let hasValue = false;

    for (let j = 0; j < header.length; j++) {
      const val = (values[j] || '').trim();
      if (val) {
        row[header[j]] = val;
        hasValue = true;
      }
    }

    if (hasValue) rows.push(row);
  }

  return rows;
}

function collectPartialData() {
  const data = {};

  document.querySelectorAll('#partial-data-area .csv-input').forEach((textarea) => {
    const table = textarea.dataset.table;
    const csv = textarea.value.trim();
    if (!csv) return;

    const rows = parseCSV(csv);
    if (rows.length > 0) {
      data[table] = rows;
    }
  });

  return data;
}

// ========== 生成 SQL（流式） ==========
async function generateSQL() {
  if (!PDM.parsedModel) {
    setStatus('请先解析 YAML');
    return;
  }

  if (!llmAvailable) {
    setStatus('LLM 不可用，无法生成数据');
    return;
  }

  const partialData = collectPartialData();

  if (Object.keys(partialData).length === 0) {
    setStatus('请先在「补充数据」中为至少一张表提供真实数据');
    switchStep('preview');
    document.querySelector('.sub-tab[data-sub="csv"]').click();
    return;
  }

  const errors = validatePartialData(partialData);
  if (errors.length > 0) {
    setStatus(`数据校验失败: ${errors.length} 个错误`);
    showValidationError(errors);
    return;
  }

  const yamlInput = document.getElementById('yaml-input').value.trim();
  const model = document.getElementById('sel-model').value;
  const thinking = document.getElementById('chk-thinking').checked;

  const btnGenerate = document.getElementById('btn-generate');
  const sqlOutput = document.getElementById('sql-output');

  setStatus('生成中...');
  btnGenerate.disabled = true;
  btnGenerate.textContent = '生成中...';

  // 清空输出并立即切换到输出视图
  sqlOutput.textContent = '';
  PDM.generatedSQL = '';
  let fullSQL = '';
  let llmAccumulator = '';
  enableStep('output');
  switchStep('output');

  try {
    const resp = await fetch('/api/generate/stream', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        yaml: yamlInput,
        partialData,
        options: { model, thinking },
      }),
    });

    if (!resp.ok) {
      const data = await resp.json();
      setStatus('生成失败: ' + (data.error || '未知错误'));
      return;
    }

    const reader = resp.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });

      // 按双换行分割 SSE 事件
      const parts = buffer.split('\n\n');
      buffer = parts.pop() || '';

      for (const part of parts) {
        const event = parseSSE(part);
        if (!event) continue;

        switch (event.type) {
          case 'parsed':
            sqlOutput.textContent = `-- 解析完成: ${event.data.tables} 张表\n`;
            break;

          case 'progress': {
            const { table, index, total, comment } = event.data;
            llmAccumulator = '';
            sqlOutput.textContent += `\n-- [${index + 1}/${total}] 正在生成: ${table}` +
              (comment ? ` (${comment})` : '') + '\n';
            break;
          }

          case 'llm_chunk': {
            llmAccumulator += event.data.text;
            updateLLMOutput(sqlOutput, event.data.table, llmAccumulator, false);
            break;
          }

          case 'llm_thinking': {
            llmAccumulator += event.data.text;
            updateLLMOutput(sqlOutput, event.data.table, llmAccumulator, true);
            break;
          }

          case 'table_done': {
            // 移除 LLM 思考区，追加实际 SQL
            removeLLMOutput(sqlOutput);
            fullSQL += event.data.sql;
            sqlOutput.textContent += event.data.sql;
            autoScrollOutput();
            break;
          }

          case 'complete':
            fullSQL = event.data.sql;
            PDM.generatedSQL = fullSQL;
            sqlOutput.textContent = fullSQL;
            setStatus(`完成 | ${event.data.stats.totalRows} 行 | ${event.data.stats.tables} 表`);
            break;

          case 'error':
            setStatus('生成失败: ' + event.data.message);
            sqlOutput.textContent += '\n-- 错误: ' + event.data.message + '\n';
            break;
        }
      }
    }

    document.getElementById('btn-download').disabled = !PDM.generatedSQL;
    document.getElementById('btn-copy').disabled = !PDM.generatedSQL;

  } catch (err) {
    setStatus('生成失败: ' + err.message);
  } finally {
    btnGenerate.disabled = false;
    btnGenerate.textContent = '生成 SQL';
  }
}

function parseSSE(raw) {
  let type = '';
  let data = '';
  for (const line of raw.split('\n')) {
    if (line.startsWith('event: ')) type = line.slice(7).trim();
    else if (line.startsWith('data: ')) data = line.slice(6);
  }
  if (!type) return null;
  try { return { type, data: JSON.parse(data) }; }
  catch { return null; }
}

function updateLLMOutput(el, table, text, isThinking) {
  const marker = '\n/* __LLM_OUTPUT__ */';
  const baseText = el.textContent.split(marker)[0];
  const display = text.length > 500 ? '...' + text.slice(-500) : text;
  if (isThinking) {
    el.textContent = baseText + marker + `\n-- 💭 思考 ${table}:\n-- ` + display.replace(/\n/g, '\n-- ');
  } else {
    el.textContent = baseText + marker + `\n-- ✨ 生成 ${table}:\n-- ` + display.replace(/\n/g, '\n-- ');
  }
}

function removeLLMOutput(el) {
  const marker = '\n/* __LLM_OUTPUT__ */';
  const idx = el.textContent.indexOf(marker);
  if (idx >= 0) el.textContent = el.textContent.substring(0, idx);
}

function autoScrollOutput() {
  const el = document.getElementById('sql-output');
  el.scrollTop = el.scrollHeight;
}

// ========== 渲染 SQL ==========
function renderSQL(sql) {
  const output = document.getElementById('sql-output');
  output.textContent = sql;
}

// ========== 下载 ==========
function downloadSQL() {
  if (!PDM.generatedSQL) return;

  const metadata = PDM.parsedModel?.metadata || {};
  const filename = (metadata.name || 'predatamaker').replace(/\s+/g, '_') + '.sql';

  const blob = new Blob([PDM.generatedSQL], { type: 'text/sql;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

// ========== 复制 ==========
async function copySQL() {
  if (!PDM.generatedSQL) return;

  try {
    await navigator.clipboard.writeText(PDM.generatedSQL);
    setStatus('已复制到剪贴板');
  } catch {
    // 降级方案
    const ta = document.createElement('textarea');
    ta.value = PDM.generatedSQL;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    document.body.removeChild(ta);
    setStatus('已复制到剪贴板');
  }
}

// ========== 加载示例 ==========
async function loadSample() {
  const sel = document.getElementById('sel-sample');
  const name = sel.value;
  if (!name) return;

  try {
    const resp = await fetch(`/api/samples/${name}`);
    if (!resp.ok) throw new Error('示例文件不存在');
    const yaml = await resp.text();
    document.getElementById('yaml-input').value = yaml;
    sel.value = '';
    saveToStorage();
    setStatus(`已加载示例: ${name}`);
  } catch (err) {
    setStatus('加载示例失败: ' + err.message);
  }
}

// ========== 本地存储 ==========
function saveToStorage() {
  try {
    localStorage.setItem('pdm_yaml', document.getElementById('yaml-input').value);
  } catch { /* 忽略 */ }
}

function loadFromStorage() {
  try {
    const yaml = localStorage.getItem('pdm_yaml');
    if (yaml) {
      document.getElementById('yaml-input').value = yaml;
    }
  } catch { /* 忽略 */ }
}

// ========== ER 可视化 (D3.js) ==========

function renderERDiagram(data) {
  const container = document.getElementById('er-diagram-container');
  if (!container) return;
  container.innerHTML = '';

  const CW = 236, HH = 38, RH = 24, PY = 8;

  const nodes = data.tables.map(t => {
    const hH = t.comment ? 52 : HH;
    return {
      id: t.name, name: t.name, comment: t.comment || '',
      rowCount: t.rowCount || 0, fields: t.fields || [],
      cardW: CW, headerH: hH,
      cardH: hH + PY * 2 + (t.fields || []).length * RH + 4,
      x: 0, y: 0,
    };
  });

  const links = (data.relationships || []).map(r => ({
    source: r.from.entity, target: r.to.entity,
    type: r.type, name: r.name,
  }));

  const nodeMap = {};
  nodes.forEach(n => { nodeMap[n.id] = n; n.x = 400 + (Math.random() - .5) * 300; n.y = 300 + (Math.random() - .5) * 200; });

  const boxW = container.clientWidth || 800;
  const boxH = container.clientHeight || boxW * 0.7 || window.innerHeight - 60;

  const svg = d3.select(container).append('svg')
    .attr('width', '100%').attr('height', '100%')
    .attr('viewBox', `0 0 ${boxW} ${boxH}`)
    .style('background', 'var(--bg)').style('cursor', 'grab');

  const defs = svg.append('defs');

  defs.append('filter').attr('id', 'es').attr('x', '-8%').attr('y', '-8%').attr('width', '116%').attr('height', '125%')
    .append('feDropShadow').attr('dx', 0).attr('dy', 2).attr('stdDeviation', 5)
    .attr('flood-color', 'rgba(0,0,0,0.07)');

  defs.append('filter').attr('id', 'eh').attr('x', '-12%').attr('y', '-12%').attr('width', '124%').attr('height', '140%')
    .append('feDropShadow').attr('dx', 0).attr('dy', 4).attr('stdDeviation', 10)
    .attr('flood-color', 'rgba(122,92,58,0.18)');

  defs.append('marker').attr('id', 'ea')
    .attr('viewBox', '0 0 12 12').attr('refX', 12).attr('refY', 6)
    .attr('markerWidth', 9).attr('markerHeight', 9).attr('orient', 'auto-start-reverse')
    .append('path').attr('d', 'M2 2L10 6L2 10z').attr('fill', '#7a5c3a').attr('opacity', .6);

  defs.append('marker').attr('id', 'ea-dim')
    .attr('viewBox', '0 0 12 12').attr('refX', 12).attr('refY', 6)
    .attr('markerWidth', 9).attr('markerHeight', 9).attr('orient', 'auto-start-reverse')
    .append('path').attr('d', 'M2 2L10 6L2 10z').attr('fill', '#bbb').attr('opacity', .3);

  const g = svg.append('g');
  const zm = d3.zoom().scaleExtent([.25, 2.5]).on('zoom', e => g.attr('transform', e.transform));
  svg.call(zm);

  const gLinks = g.append('g');
  const gNodes = g.append('g');

  const sim = d3.forceSimulation(nodes)
    .force('link', d3.forceLink(links).id(d => d.id).distance(400).strength(.3))
    .force('charge', d3.forceManyBody().strength(-1500))
    .force('center', d3.forceCenter(boxW / 2, boxH / 2))
    .force('collision', d3.forceCollide().radius(d => Math.max(d.cardW, d.cardH) / 2 + 40))
    .force('x', d3.forceX(boxW / 2).strength(.02))
    .force('y', d3.forceY(boxH / 2).strength(.02))
    .alphaDecay(0.025);

  // Links
  const linkG = gLinks.selectAll('g').data(links).enter().append('g');

  const linkPath = linkG.append('path')
    .attr('fill', 'none').attr('stroke', '#7a5c3a')
    .attr('stroke-width', 1.5).attr('stroke-opacity', .35)
    .attr('marker-end', 'url(#ea)');

  const linkName = linkG.append('text')
    .attr('text-anchor', 'middle').attr('dy', -8)
    .attr('fill', '#999').attr('font-size', '11px').attr('font-weight', '600')
    .text(d => d.name);

  const linkCS = linkG.append('text').attr('class', 'cs')
    .attr('text-anchor', 'middle').attr('dy', -7)
    .attr('fill', '#7a5c3a').attr('font-size', '12px').attr('font-weight', '700')
    .text(d => d.type === '1:1' ? '1' : d.type === '1:N' ? '1' : 'N');

  const linkCT = linkG.append('text').attr('class', 'ct')
    .attr('text-anchor', 'middle').attr('dy', -7)
    .attr('fill', '#7a5c3a').attr('font-size', '12px').attr('font-weight', '700')
    .text(d => d.type === '1:1' ? '1' : 'N');

  // Nodes
  const nodeG = gNodes.selectAll('g').data(nodes).enter().append('g').style('cursor', 'grab');

  nodeG.append('rect').attr('class', 'ebg')
    .attr('width', d => d.cardW).attr('height', d => d.cardH)
    .attr('rx', 10).attr('ry', 10)
    .attr('fill', '#fff').attr('stroke', '#d9d5d0').attr('stroke-width', 1)
    .attr('filter', 'url(#es)');

  nodeG.append('rect')
    .attr('width', d => d.cardW).attr('height', d => d.headerH)
    .attr('rx', 10).attr('ry', 10).attr('fill', '#f5ebe0');
  nodeG.append('rect')
    .attr('y', d => d.headerH - 10).attr('width', d => d.cardW).attr('height', 10).attr('fill', '#f5ebe0');
  nodeG.append('line')
    .attr('y1', d => d.headerH).attr('y2', d => d.headerH).attr('x2', d => d.cardW)
    .attr('stroke', '#e0dbd4').attr('stroke-width', 1);

  nodeG.append('text')
    .attr('x', 12).attr('y', 25)
    .attr('fill', '#1a1a1a').attr('font-size', '14px').attr('font-weight', '700')
    .text(d => d.name);
  nodeG.append('text')
    .attr('x', d => d.cardW - 10).attr('y', 25)
    .attr('text-anchor', 'end').attr('fill', '#aaa').attr('font-size', '11px').attr('font-weight', '500')
    .text(d => `${d.rowCount} 行`);
  nodeG.filter(d => d.comment).append('text')
    .attr('x', 12).attr('y', 40)
    .attr('fill', '#888').attr('font-size', '11px')
    .text(d => d.comment);

  nodeG.each(function(d) {
    const g2 = d3.select(this);
    d.fields.forEach((f, i) => {
      const ry = d.headerH + PY + i * RH;
      let badge = '', bc = '';
      if (f.pk) { badge = 'PK'; bc = '#b56e00'; }
      else if (f.fk) { badge = 'FK'; bc = '#2d8a4e'; }
      else if (f.unique) { badge = 'UQ'; bc = '#c42b1c'; }

      if (badge) {
        g2.append('rect').attr('x', 8).attr('y', ry + 4).attr('width', 24).attr('height', 15).attr('rx', 3)
          .attr('fill', bc).attr('opacity', .12);
        g2.append('text').attr('x', 20).attr('y', ry + 15).attr('text-anchor', 'middle')
          .attr('fill', bc).attr('font-size', '9px').attr('font-weight', '700').text(badge);
      }

      g2.append('text').attr('x', badge ? 38 : 10).attr('y', ry + 15)
        .attr('fill', f.pk || f.fk ? '#333' : '#555')
        .attr('font-size', '12px').attr('font-weight', f.pk ? '700' : '500')
        .text(f.name);

      const rightText = f.comment || f.type;
      g2.append('text').attr('x', d.cardW - 10).attr('y', ry + 15)
        .attr('text-anchor', 'end').attr('fill', '#999').attr('font-size', '10px')
        .attr('font-family', f.comment ? 'inherit' : 'SF Mono,Consolas,monospace')
        .text(rightText);
    });
  });

  // Drag
  nodeG.call(d3.drag()
    .on('start', (e, d) => { if (!e.active) sim.alphaTarget(.3).restart(); d.fx = d.x; d.fy = d.y; })
    .on('drag', (e, d) => { d.fx = e.x; d.fy = e.y; })
    .on('end', (e, d) => { if (!e.active) sim.alphaTarget(0); d.fx = null; d.fy = null; })
  );

  // Hover
  nodeG.on('mouseenter', function(e, d) {
    d3.select(this).select('.ebg').attr('filter', 'url(#eh)').attr('stroke', '#b8935f').attr('stroke-width', 1.5);
    linkG.each(function(l) {
      const on = l.source.id === d.id || l.target.id === d.id;
      d3.select(this).select('path').attr('stroke-opacity', on ? .8 : .08).attr('stroke-width', on ? 2.5 : 1)
        .attr('marker-end', on ? 'url(#ea)' : 'url(#ea-dim)');
      d3.select(this).selectAll('text').attr('opacity', on ? 1 : .1);
    });
    nodeG.each(function(n) {
      if (n.id === d.id) return;
      const connected = links.some(l =>
        (l.source.id === d.id && l.target.id === n.id) || (l.target.id === d.id && l.source.id === n.id));
      d3.select(this).select('.ebg').attr('opacity', connected ? 1 : .35);
    });
  }).on('mouseleave', function() {
    d3.select(this).select('.ebg').attr('filter', 'url(#es)').attr('stroke', '#d9d5d0').attr('stroke-width', 1);
    linkG.each(function() {
      d3.select(this).select('path').attr('stroke-opacity', .35).attr('stroke-width', 1.5)
        .attr('marker-end', 'url(#ea)');
      d3.select(this).selectAll('text').attr('opacity', 1);
    });
    nodeG.selectAll('.ebg').attr('opacity', 1);
  });

  // Entrance animation
  nodeG.style('opacity', 0).transition().duration(400).delay((_, i) => i * 70).style('opacity', 1);
  linkG.style('opacity', 0).transition().duration(600).delay(nodes.length * 70).style('opacity', 1);

  // Tick
  sim.on('tick', () => {
    nodeG.attr('transform', d => `translate(${d.x - d.cardW / 2},${d.y - d.cardH / 2})`);

    linkG.each(function(d) {
      const s = edgePt(d.source.x, d.source.y, d.source.cardW, d.source.cardH, d.target.x, d.target.y);
      const t = edgePt(d.target.x, d.target.y, d.target.cardW, d.target.cardH, d.source.x, d.source.y);
      const dx = t.x - s.x, dy = t.y - s.y;
      const dist = Math.sqrt(dx * dx + dy * dy) || 1;
      const bend = dist * .12;
      const mx = (s.x + t.x) / 2 - dy / dist * bend;
      const my = (s.y + t.y) / 2 + dx / dist * bend;

      d3.select(this).select('path').attr('d', `M${s.x},${s.y} Q${mx},${my} ${t.x},${t.y}`);
      d3.select(this).select('text').text(`${d.name} (${d.type})`).attr('x', mx).attr('y', my);
      d3.select(this).select('.cs').attr('x', s.x + (mx - s.x) * .25).attr('y', s.y + (my - s.y) * .25);
      d3.select(this).select('.ct').attr('x', t.x + (mx - t.x) * .25).attr('y', t.y + (my - t.y) * .25);
    });
  });

  // Auto-fit
  setTimeout(() => {
    try {
      const bb = g.node().getBBox();
      if (!bb.width) return;
      const pad = 50;
      const sc = Math.min(boxW / (bb.width + pad * 2), boxH / (bb.height + pad * 2), 1.2);
      const tx = boxW / 2 - (bb.x + bb.width / 2) * sc;
      const ty = boxH / 2 - (bb.y + bb.height / 2) * sc;
      svg.transition().duration(600).call(zm.transform, d3.zoomIdentity.translate(tx, ty).scale(sc));
    } catch {}
  }, 2500);
}

function edgePt(cx, cy, w, h, tx, ty) {
  const dx = tx - cx, dy = ty - cy;
  if (!dx && !dy) return { x: cx, y: cy - h / 2 };
  const hw = w / 2, hh = h / 2;
  const s = Math.abs(dx) * hh > Math.abs(dy) * hw ? hw / Math.abs(dx) : hh / Math.abs(dy);
  return { x: cx + dx * s, y: cy + dy * s };
}

// ========== 数据校验 ==========

function validatePartialData(partialData) {
  const errors = [];
  if (!PDM.parsedModel) return errors;

  const tables = PDM.parsedModel.tables;
  const tableMap = {};
  tables.forEach(t => { tableMap[t.name] = t; });

  // 1. 逐表逐行校验字段约束
  for (const [tableName, rows] of Object.entries(partialData)) {
    const table = tableMap[tableName];
    if (!table) continue;

    const fieldMap = {};
    table.fields.forEach(f => { fieldMap[f.name] = f; });

    const pkValues = new Set();

    rows.forEach((row, rowIdx) => {
      const rowNum = rowIdx + 1;

      for (const [col, val] of Object.entries(row)) {
        const field = fieldMap[col];
        if (!field) continue;

        // 枚举值
        if (field.enumValues && field.enumValues.length > 0 && val) {
          if (!field.enumValues.includes(val)) {
            errors.push(`${tableName} 第 ${rowNum} 行: "${col}" 的值 "${val}" 不在 [${field.enumValues.join(', ')}] 中`);
          }
        }

        // PK 唯一性
        if (field.pk && val) {
          if (pkValues.has(val)) {
            errors.push(`${tableName}: 主键 "${col}" 值 "${val}" 重复（第 ${rowNum} 行）`);
          }
          pkValues.add(val);
        }
      }
    });
  }

  // 2. 基于 relationships 校验业务引用完整性
  const relationships = PDM.parsedModel.relationships || [];
  for (const rel of relationships) {
    const parentTable = rel.from.entity;
    const parentField = rel.from.field;
    const childTable = rel.to.entity;
    const childField = rel.to.field;

    const childRows = partialData[childTable];
    if (!childRows) continue; // 子表没提供数据，跳过

    // 收集父表所有已知值（从用户数据或 YAML partial_data）
    let parentValues = [];
    const parentRows = partialData[parentTable];
    if (parentRows) {
      parentValues = parentRows.map(r => r[parentField]).filter(Boolean);
    }

    // 如果父表有数据，校验子表引用
    if (parentValues.length === 0) continue;

    childRows.forEach((row, rowIdx) => {
      const val = row[childField];
      if (!val) return; // 空值跳过，系统会自动填充
      if (!parentValues.includes(val)) {
        errors.push(`${childTable} 第 ${rowIdx + 1} 行: "${childField}" = "${val}" 在 ${parentTable}.${parentField} 中找不到对应值（关系: ${rel.name}）`);
      }
    });
  }

  return errors;
}

function showValidationError(errors) {
  switchStep('preview');
  const container = document.getElementById('preview-content');
  const existing = container.querySelector('.error-list');
  if (existing) existing.remove();

  let html = '<div class="error-list"><strong>数据校验失败:</strong><ul>';
  errors.forEach(e => { html += `<li>${escHtml(e)}</li>`; });
  html += '</ul></div>';
  container.insertAdjacentHTML('afterbegin', html);
}

// ========== 工具函数 ==========
function setStatus(text) {
  document.getElementById('status-bar').textContent = text;
}

function escHtml(str) {
  if (!str) return '';
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

function debounce(fn, ms) {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), ms);
  };
}
