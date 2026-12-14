(function (root, factory) {
  const data = root.NightWatchData || (typeof require === 'function' ? require('./data.js').NightWatchData : null);
  const solver = root.NightWatchSolver || (typeof require === 'function' ? require('./solver.js').NightWatchSolver : null);
  const api = factory(root, data, solver);
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.NightWatchAppUtils = api.NightWatchAppUtils;
  if (typeof document !== 'undefined') api.start();
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root, NightWatchData, NightWatchSolver) {
  'use strict';

  const STORAGE_KEY = 'night-watch-scheduler-v1';
  const APP_VERSION = '2026.12.14.4';
  const clone = value => JSON.parse(JSON.stringify(value));
  const escapeHtml = value => String(value == null ? '' : value).replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
  const weekday = date => ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'][new Date(`${date}T00:00:00Z`).getUTCDay()];

  function csvEscape(value) {
    let text = String(value == null ? '' : value);
    if (/^[=+\-@]/.test(text)) text = `'${text}`;
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  }

  function buildCsv(cfg, nights) {
    const people = Object.fromEntries(cfg.people.map(person => [person.id, person]));
    const header = ['夜次', '日期', '星期', ...cfg.codes.map(code => code.id)];
    const rows = nights.map(night => [
      `第${night.period + 1}期-第${night.nightInPeriod}夜`,
      night.date,
      weekday(night.date),
      ...cfg.codes.map(code => people[night.assignments[code.id]] ? people[night.assignments[code.id]].name : '')
    ]);
    return '﻿' + [header, ...rows].map(row => row.map(csvEscape).join(',')).join('\r\n');
  }

  function normalizeState(input) {
    const defaults = NightWatchData.createConfig();
    const source = input && input.config ? input.config : input && input.codes ? input : defaults;
    const config = Object.assign({}, defaults, source, {
      rules: Object.assign({}, defaults.rules, source.rules || {}),
      params: Object.assign({}, defaults.params, source.params || {})
    });
    if (!Array.isArray(config.people) || !Array.isArray(config.codes) || !Array.isArray(config.partners) || !config.people.length || !config.codes.length) {
      throw new Error('备份配置缺少有效的人员、代码或搭档列表');
    }
    const scheduleSource = input && input.schedule ? input.schedule : input || {};
    const rawNights = scheduleSource.nights || [];
    const nights = rawNights.map((night, index) => ({
      index,
      period: night.period == null ? Math.floor(index / config.params.nightsPerPeriod) : night.period,
      nightInPeriod: night.nightInPeriod || index % config.params.nightsPerPeriod + 1,
      date: night.date,
      assignments: clone(night.assignments || {})
    }));
    const phase = scheduleSource.phase || (nights.length ? NightWatchSolver.inferNextPhase(config, nights) : null);
    return {
      version: APP_VERSION,
      config,
      schedule: {
        nights,
        phases: clone(scheduleSource.phases || []),
        warnings: clone(scheduleSource.warnings || []),
        relaxed: Boolean(scheduleSource.relaxed),
        phase: phase ? clone(phase) : null
      }
    };
  }

  const ruleDefinitions = [
    ['enforceQualifications', '可值范围', '只允许人员承担名单内代码；关闭后可能安排无相应岗位经验的人员。'],
    ['requireTeacherForCritical', 'S1 / X1 必须由教员承担', '关闭后非教员也可承担关键大夜，教员轮转报告仍会单独统计。'],
    ['enforceFixedCodes', '固定代码', '梁恩凡默认固定 J5；固定人员不受交替和期内 J 去重限制。'],
    ['strictAlternation', '本族与 J 严格交替', '期内及默认跨期保持交替。开启“逐期轮换集中教员”后，仅期边界允许为换相位所必需的例外，并单独列出。'],
    ['rotateCriticalTeacherPhases', '逐期轮换集中 S1 / X1 教员', '默认开启：三名教员逐期轮换，三期 S1/X1 各 8 次，大夜仍各 12 次；关闭则跨期锁相。'],
    ['balanceS1WithinPeriod', 'S1 每期调整为 3:3:2', '从原 4:2:2 中调出 1 次给下一位轮换教员，三期仍各 8 次；两名调班教员的必要相位/大夜连值例外单列。'],
    ['noConsecutiveSameCode', '同一大类代码不连值', 'S1→S2、X1→X2 也算连值；固定代码者、叶青 X3 及集中教员换相位的期边界例外除外。'],
    ['noConsecutiveBig', '大夜不连续', '期内普通人员不得连续承担大夜；逐期更换集中教员所需的期边界例外会单列。'],
    ['noConsecutiveSmall', '小夜不连续', '期内普通人员不得连续承担 S3/X3；叶青 X3 与集中教员换相位的期边界例外除外。'],
    ['uniquePeriodJ', '期内 J 码不重样', '跨期允许重复。叶青 4 个 J 夜只有 3 个可值 J 码，结构必重复会单列。'],
    ['limitComfortableCodes', 'J6 / J7 分别限次并长期均衡', '每人每期 J6 最多 1 次、J7 最多 1 次；叶青的结构重复只落在 J1。长期分别补低，不合并两个代码计算。'],
    ['forbidYoungYoung', '禁止 少 ↔ 少', '仅作用于搭档组；关闭后两名放单不足三年人员可搭档。'],
    ['forbidYoungSemi', '禁止 少 ↔ 半', '仅作用于搭档组；关闭后放单不足三年与半放单可搭档。'],
    ['forbidSemiSemi', '禁止 半 ↔ 半', '仅作用于搭档组；默认只有梁恩凡为半放单，因此通常不影响结果。'],
    ['enforceExactlyOneTeacher', 'J2+J3 恰好一名教员', '作用于所有勾选“恰好一名教员”的搭档组；关闭后不再限制教员人数。'],
    ['allowYeQingConsecutiveX3', '允许叶青连续 X3', '必要时用叶青的连续小夜改善轮班；关闭后叶青也严格遵守连值限制。'],
    ['equalTeacherBigNights', '教员大夜完全均等', '默认 24 夜为 12:12:12。代价是同侧放单只剩 12 个大夜位，必有一人归零；关闭后回到教员 12:9:9 的均分口径。']
  ];

  function start() {
    let state = normalizeState(null);
    let storageAvailable = true;
    let storageWarningShown = false;
    let toastTimer = null;
    let busy = false;
    const locatedCodes = new Set();
    const $ = id => document.getElementById(id);
    const peopleById = () => Object.fromEntries(state.config.people.map(person => [person.id, person]));
    const codeById = () => Object.fromEntries(state.config.codes.map(code => [code.id, code]));

    function toast(message, error = false) {
      clearTimeout(toastTimer);
      $('toast').textContent = message;
      $('toast').classList.toggle('error', error);
      $('toast').hidden = false;
      toastTimer = setTimeout(() => { $('toast').hidden = true; }, error ? 7000 : 3500);
    }

    function save() {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
        storageAvailable = true;
        $('save-status').textContent = `已自动保存 ${new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}`;
      } catch (error) {
        storageAvailable = false;
        $('save-status').textContent = '本机存储不可用';
        if (!storageWarningShown) {
          toast('浏览器不允许本地自动保存，请使用“备份 JSON”保存配置与班表。', true);
          storageWarningShown = true;
        }
      }
    }

    function load() {
      let regenerateLatest = false;
      try {
        const saved = localStorage.getItem(STORAGE_KEY);
        if (saved) {
          const parsed = JSON.parse(saved);
          const nights = parsed.schedule ? parsed.schedule.nights : parsed.nights;
          regenerateLatest = Array.isArray(nights) && nights.length > 0 && parsed.version !== APP_VERSION;
          state = normalizeState(parsed);
        }
      } catch (error) {
        storageAvailable = false;
        $('save-status').textContent = '本机存储不可用';
      }
      if (!state.config.params.startDate) {
        const now = new Date();
        state.config.params.startDate = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
      }
      return regenerateLatest;
    }

    function switchTab(name) {
      document.querySelectorAll('.nav-tab').forEach(tab => {
        const active = tab.dataset.tab === name;
        tab.classList.toggle('active', active);
        tab.setAttribute('aria-selected', String(active));
      });
      document.querySelectorAll('.tab-panel').forEach(panel => {
        const active = panel.id === `panel-${name}`;
        panel.hidden = !active;
        panel.classList.toggle('active', active);
      });
      if (name === 'reports') renderReports();
      if (name === 'validation') renderValidation();
    }

    function syncParameters() {
      state.config.params.startDate = $('start-date').value;
      state.config.params.periods = Number($('periods').value);
      state.config.params.nightsPerPeriod = Number($('nights-per-period').value);
      state.config.params.timeBudget = Number($('time-budget').value);
      state.config.params.seed = Number($('seed').value);
    }

    function renderParameters() {
      $('start-date').value = state.config.params.startDate;
      $('periods').value = state.config.params.periods;
      $('nights-per-period').value = state.config.params.nightsPerPeriod;
      $('time-budget').value = state.config.params.timeBudget;
      $('seed').value = state.config.params.seed;
    }

    function codeOptions(selected) {
      return state.config.codes.map(code => `<option value="${escapeHtml(code.id)}"${code.id === selected ? ' selected' : ''}>${escapeHtml(code.id)}</option>`).join('');
    }

    function renderLocator() {
      $('locator-buttons').innerHTML = state.config.codes.map(code => `<button type="button" class="locator-code family-${code.family}" data-locate="${escapeHtml(code.id)}" aria-pressed="false" title="定位全部 ${escapeHtml(code.id)}：${escapeHtml(code.meaning)}">${escapeHtml(code.id)}</button>`).join('');
      applyCodeLocator();
    }

    function applyCodeLocator() {
      let count = 0;
      document.querySelectorAll('.code-select').forEach(select => {
        const located = locatedCodes.has(select.value);
        select.classList.toggle('is-located', located);
        select.closest('.code-cell').classList.toggle('is-located', located);
        if (located) count++;
      });
      document.querySelectorAll('.schedule-table').forEach(table => table.classList.toggle('has-location', locatedCodes.size > 0));
      document.querySelectorAll('[data-locate]').forEach(button => {
        const active = locatedCodes.has(button.dataset.locate);
        button.classList.toggle('active', active);
        button.setAttribute('aria-pressed', String(active));
      });
      $('locator-status').classList.toggle('active', locatedCodes.size > 0);
      $('locator-status').textContent = locatedCodes.size ? `已定位 ${[...locatedCodes].join('、')} · ${count} 个位置 · 点击已选代码可取消` : '未定位代码';
    }

    function toggleCodeLocator(code) {
      if (locatedCodes.has(code)) locatedCodes.delete(code);
      else locatedCodes.add(code);
      applyCodeLocator();
    }

    function renderSchedule() {
      const nights = state.schedule.nights;
      $('schedule-empty').hidden = nights.length > 0;
      $('schedule-container').hidden = nights.length === 0;
      $('continue-button').disabled = busy || nights.length === 0;
      $('csv-button').disabled = nights.length === 0;
      $('print-button').disabled = nights.length === 0;
      if (!nights.length) {
        $('schedule-container').innerHTML = '';
        renderMetrics();
        return;
      }
      const periods = new Map();
      for (const night of nights) {
        if (!periods.has(night.period)) periods.set(night.period, []);
        periods.get(night.period).push(night);
      }
      $('schedule-container').innerHTML = [...periods.entries()].map(([period, rows]) => `
        <section class="period-block">
          <div class="period-heading"><h3 id="period-title-${period}">第 ${period + 1} 期</h3><span>${escapeHtml(rows[0].date)} 至 ${escapeHtml(rows[rows.length - 1].date)} · 共 ${rows.length} 夜</span></div>
          <div class="table-shell schedule-scroll" tabindex="0" role="region" aria-labelledby="period-title-${period}"><table class="schedule-table">
            <caption class="visually-hidden">第 ${period + 1} 期人员日期轮班交叉表</caption>
            <thead><tr><th scope="col" class="person-corner">人员 / 日期</th>${rows.map(night => `<th scope="col" class="date-heading"><span>第 ${night.nightInPeriod} 夜</span><strong>${escapeHtml(night.date.slice(5))}</strong><small>${weekday(night.date)}</small></th>`).join('')}</tr></thead>
            <tbody>${state.config.people.map(person => `<tr>
              <th scope="row" class="person-heading"><span>${escapeHtml(person.name)}</span><small>${escapeHtml(person.shortQualification)}</small></th>
              ${rows.map(night => {
                const currentCode = Object.keys(night.assignments).find(code => night.assignments[code] === person.id) || '';
                const code = state.config.codes.find(item => item.id === currentCode);
                return `<td class="code-cell family-${code ? code.family : 'J'}"><select class="code-select family-${code ? code.family : 'J'}" data-night="${night.index}" data-person="${escapeHtml(person.id)}" aria-label="${escapeHtml(night.date)} ${escapeHtml(person.name)} 值班代码" title="${escapeHtml(code ? code.meaning : '未安排')}">${codeOptions(currentCode)}</select></td>`;
              }).join('')}
            </tr>`).join('')}</tbody>
          </table></div>
        </section>`).join('');
      renderMetrics();
      updateInvalidCells();
      applyCodeLocator();
    }

    function renderMetrics() {
      const nights = state.schedule.nights;
      $('metric-nights').textContent = nights.length;
      if (!nights.length) {
        $('metric-violations').textContent = '—';
        $('metric-big').textContent = '待生成';
        $('metric-phase').textContent = '未锁定';
        return;
      }
      const report = NightWatchSolver.validate(state.config, nights);
      const analysis = NightWatchSolver.analyze(state.config, nights);
      $('metric-violations').textContent = report.violations.length;
      $('metric-violations').className = report.violations.length ? 'bad' : 'good';
      const equal = ['S', 'X'].every(side => analysis.big[side].teacherEqual);
      $('metric-big').textContent = equal ? '两侧相等' : '仍有差异';
      $('metric-big').className = equal ? 'good' : 'bad';
      $('metric-phase').textContent = state.schedule.phase ? '已衔接' : '已反推';
    }

    function updateInvalidCells() {
      const nights = state.schedule.nights;
      if (!nights.length) return;
      const report = NightWatchSolver.validate(state.config, nights);
      const invalidNights = new Set(report.violations.map(item => item.night).filter(index => index != null));
      document.querySelectorAll('.code-select').forEach(select => {
        select.classList.toggle('invalid', invalidNights.has(Number(select.dataset.night)));
      });
    }

    function renderWarnings() {
      const messages = [...state.schedule.warnings];
      if (state.schedule.nights.length) {
        const report = NightWatchSolver.validate(state.config, state.schedule.nights);
        if (report.violations.length) messages.push(`当前班表有 ${report.violations.length} 条可整改违规，建议重新生成；手工改派会保留到下次生成前。`);
      }
      $('solver-warnings').innerHTML = messages.map(message => `<div class="notice">${escapeHtml(message)}</div>`).join('');
    }

    function renderPeople() {
      const qualifications = ['教员', '放单三年以上', '放单不足三年', '半放单'];
      $('people-table').querySelector('tbody').innerHTML = state.config.people.map(person => `<tr data-person="${escapeHtml(person.id)}">
        <td><input type="text" data-field="name" value="${escapeHtml(person.name)}" aria-label="人员姓名"></td>
        <td><select data-field="qualification" aria-label="${escapeHtml(person.name)} 资质">${qualifications.map(value => `<option${value === person.qualification ? ' selected' : ''}>${value}</option>`).join('')}</select></td>
        <td><select data-field="fixedCode" aria-label="${escapeHtml(person.name)} 固定代码"><option value="">不固定</option>${state.config.codes.map(code => `<option value="${code.id}"${code.id === person.fixedCode ? ' selected' : ''}>${code.id}</option>`).join('')}</select></td>
        <td><div class="code-checks">${state.config.codes.map(code => `<label class="code-check"><input type="checkbox" data-field="codes" value="${code.id}"${person.codes.includes(code.id) ? ' checked' : ''}><span>${code.id}</span></label>`).join('')}</div></td>
      </tr>`).join('');
      $('code-dictionary').innerHTML = state.config.codes.map(code => `<label class="code-item" data-code="${code.id}"><strong class="code-${code.family}">${code.id}</strong><small>${code.family} 类${code.big ? ' · 大夜' : code.small ? ' · 小夜' : ''}</small><input type="text" value="${escapeHtml(code.meaning)}" aria-label="${code.id} 含义"></label>`).join('');
    }

    function renderPartners() {
      const options = selected => state.config.codes.map(code => `<option value="${code.id}"${code.id === selected ? ' selected' : ''}>${code.id}</option>`).join('');
      $('partner-table').querySelector('tbody').innerHTML = state.config.partners.map(partner => `<tr data-partner="${partner.id}">
        <td><select class="partner-select" data-field="a">${options(partner.a)}</select></td>
        <td><select class="partner-select" data-field="b">${options(partner.b)}</select></td>
        <td><label><input type="checkbox" data-field="exactlyOneTeacher"${partner.exactlyOneTeacher ? ' checked' : ''}> 必须且只能一名</label></td>
        <td><button class="danger-button" type="button" data-delete-partner="${partner.id}">删除</button></td>
      </tr>`).join('');
    }

    function renderRules() {
      $('rule-grid').innerHTML = ruleDefinitions.map(([key, label, description]) => `<div class="rule-item"><input id="rule-${key}" type="checkbox" data-rule="${key}"${state.config.rules[key] ? ' checked' : ''}><div><label for="rule-${key}">${label}</label><p>${description}</p></div></div>`).join('');
    }

    function countRows(counts, teachers) {
      const entries = Object.entries(counts);
      const max = Math.max(1, ...entries.map(entry => entry[1]));
      const people = peopleById();
      return entries.map(([id, value]) => `<div class="count-row ${teachers ? 'teacher' : 'non-teacher'}"><span>${escapeHtml(people[id] ? people[id].name : id)}</span><div class="count-track"><div class="count-fill" style="width:${value / max * 100}%"></div></div><span class="count-value">${value}</span></div>`).join('');
    }

    function renderReports() {
      const nights = state.schedule.nights;
      if (!nights.length) {
        $('critical-report').innerHTML = '<p class="report-note">生成班表后显示 S1/X1 教员轮转。</p>';
        $('big-report').innerHTML = '<p class="report-note">生成班表后显示教员与放单大夜统计。</p>';
        $('fairness-report').innerHTML = '<p class="report-note">生成班表后显示逐代码与逐人明细。</p>';
        $('comfort-report').innerHTML = '';
        return;
      }
      const analysis = NightWatchSolver.analyze(state.config, nights);
      $('critical-report').innerHTML = ['S1', 'X1'].map(code => {
        const report = analysis.critical[code];
        return `<section class="report-side"><h4>${code} 三名教员<span>${report.changesEveryNight ? '每夜均换人' : '存在连值'}</span></h4>${countRows(report.counts, true)}<p class="report-note">${state.config.rules.balanceS1WithinPeriod ? 'S1 每期为 3:3:2，X1 保持逐期轮换；三期累计均为 8:8:8，必要调班例外单列。' : state.config.rules.rotateCriticalTeacherPhases ? '逐期轮换集中承担者，三期目标为 8:8:8；必要的期边界重接例外单列。' : state.config.rules.strictAlternation || state.config.rules.equalTeacherBigNights ? '当前规则组合下 12:6:6 是相位结构结果，不是搜索遗漏。' : '严格交替与教员大夜均等均已关闭，优先比较 8:8:8 的分散程度。'}</p></section>`;
      }).join('');
      $('big-report').innerHTML = ['S', 'X'].map(side => {
        const report = analysis.big[side];
        const teacherValues = Object.values(report.teachers);
        return `<section class="report-side"><h4>${side === 'S' ? '上半夜 S1+S2' : '下半夜 X1+X2'}<span>${report.teacherEqual ? `教员相等 ${teacherValues[0] || 0}:${teacherValues[0] || 0}:${teacherValues[0] || 0}` : '教员尚未拉平'}</span></h4>${countRows(report.teachers, true)}<p class="report-note">同侧放单大夜（含 0 次）</p>${countRows(report.nonTeachers, false)}</section>`;
      }).join('') + '<p class="report-note">教员均等时，每侧 48 个大夜位中教员占 36 个，放单只能分剩余 12 个，因此两种均等无法同时成立。</p>';
      const people = peopleById();
      $('comfort-report').innerHTML = ['J6', 'J7'].map(code => {
        const report = analysis.codes[code];
        return `<section class="report-side"><h4>${code} 独立长期分布<span>极差 ${report.range}</span></h4>${countRows(report.counts, false)}<p class="report-note">按可值人员分别比较；每人每期最多 1 次，不与另一代码合并平均。</p></section>`;
      }).join('');
      const codeRows = state.config.codes.map(code => {
        const report = analysis.codes[code.id];
        const distribution = Object.entries(report.counts).map(([id, value]) => `${people[id].name} ${value}`).join('，');
        return `<tr><td class="code-${code.family}">${code.id}</td><td>${distribution}</td><td>${report.range}</td></tr>`;
      }).join('');
      const personRows = state.config.people.map(person => {
        const report = analysis.people[person.id];
        const distribution = person.codes.map(code => `${code} ${report.counts[code]}`).join('，');
        return `<tr><td>${escapeHtml(person.name)}</td><td class="person-breakdown">${distribution}</td><td>${report.range}</td></tr>`;
      }).join('');
      $('fairness-report').innerHTML = `<div class="fairness-columns"><section><h4>逐代码承担次数与极差</h4><table class="mini-table"><thead><tr><th>代码</th><th>可值人员：次数</th><th>极差</th></tr></thead><tbody>${codeRows}</tbody></table></section><section><h4>逐人各代码次数</h4><table class="mini-table"><thead><tr><th>人员</th><th>代码：次数</th><th>极差</th></tr></thead><tbody>${personRows}</tbody></table></section></div>`;
    }

    function renderValidation() {
      const nights = state.schedule.nights;
      if (!nights.length) {
        $('validation-summary').innerHTML = '<div class="validation-banner"><h3>尚待生成班表</h3><p>结构预检会在生成前执行，生成后逐条复核全部硬约束。</p></div>';
        $('violation-list').innerHTML = '';
        $('structural-list').innerHTML = '';
        $('validation-count').textContent = '0';
        $('validation-count').classList.remove('has-errors');
        return;
      }
      const report = NightWatchSolver.validate(state.config, nights);
      $('validation-summary').innerHTML = `<div class="validation-banner${report.passes ? '' : ' failed'}"><h3>${report.passes ? '全部可整改硬约束通过' : `发现 ${report.violations.length} 条可整改违规`}</h3><p>${report.passes ? `已独立复核 ${nights.length} 夜；结构性必然 ${report.structural.length} 条单独列出，不计入违规。` : '请按夜次与人员修正，或调整配置后重新生成。'}</p></div>`;
      $('violation-list').innerHTML = report.violations.length ? report.violations.map(item => `<div class="validation-item"><strong>${escapeHtml(item.rule)}</strong><p>${escapeHtml(item.message)}</p><small>${item.correctable ? '可整改：改派或重新生成' : '当前配置下不可整改'}</small></div>`).join('') : '<div class="notice success">没有发现可整改违规。</div>';
      const exceptions = [...report.structural];
      if (state.config.rules.allowYeQingConsecutiveX3) exceptions.push({ rule: '叶青 X3 例外', message: '必要时允许叶青连续 X3，用于改善轮班；其余人员的小夜连值仍按违规处理。' });
      $('structural-list').innerHTML = exceptions.length ? exceptions.map(item => `<div class="validation-item"><strong>${escapeHtml(item.rule)}</strong><p>${escapeHtml(item.message)}</p><small>结构性说明，不计入可整改违规</small></div>`).join('') : '<div class="notice success">没有结构性必然重复。</div>';
      $('validation-count').textContent = String(report.violations.length);
      $('validation-count').classList.toggle('has-errors', report.violations.length > 0);
    }

    function renderAll() {
      renderParameters();
      renderLocator();
      renderSchedule();
      renderWarnings();
      renderPeople();
      renderPartners();
      renderRules();
      renderReports();
      renderValidation();
    }

    function configChanged() {
      save();
      renderSchedule();
      renderWarnings();
      renderReports();
      renderValidation();
    }

    async function runSolve(continuation) {
      if (busy) return;
      if (continuation && !state.schedule.nights.length) {
        toast('请先生成第一期班表，再续排下一期。', true);
        return;
      }
      syncParameters();
      const errors = NightWatchSolver.preflight(state.config);
      if (errors.length) {
        toast(`结构预检失败：${errors.join('；')}`, true);
        switchTab('people');
        return;
      }
      busy = true;
      $('generate-button').disabled = true;
      $('continue-button').disabled = true;
      $('progress-overlay').hidden = false;
      $('progress-bar').value = 0;
      $('progress-text').textContent = '结构预检通过，正在准备相位…';
      try {
        const options = continuation ? {
          history: state.schedule.nights,
          phase: state.schedule.phase,
          periods: 1,
          seed: state.config.params.seed + state.schedule.nights.length
        } : { seed: state.config.params.seed };
        const result = await NightWatchSolver.solveAsync(state.config, options, progress => {
          if (progress.type === 'phase') {
            $('progress-text').textContent = `第 ${progress.period + 1} 期：正在尝试第 ${progress.phase}/${progress.phaseCount} 个相位`;
          } else if (progress.type === 'night') {
            $('progress-text').textContent = `第 ${progress.period + 1} 期 · 第 ${progress.night} 夜：正在均衡轮转次数`;
            $('progress-bar').value = Math.min(95, (progress.night / state.config.params.nightsPerPeriod) * 90);
          }
        });
        state.schedule = {
          nights: result.allNights,
          phases: continuation ? [...state.schedule.phases, ...result.phases] : result.phases,
          warnings: result.warnings,
          relaxed: result.relaxed,
          phase: result.phase
        };
        save();
        renderAll();
        $('progress-bar').value = 100;
        toast(`${continuation ? '续排' : '生成'}完成：共 ${result.allNights.length} 夜，独立校验${NightWatchSolver.validate(state.config, result.allNights).passes ? '通过' : '发现违规'}。`);
      } catch (error) {
        toast(error.message, true);
      } finally {
        busy = false;
        $('generate-button').disabled = false;
        $('continue-button').disabled = !state.schedule.nights.length;
        $('progress-overlay').hidden = true;
      }
    }

    function download(filename, content, type) {
      const blob = new Blob([content], { type });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    document.querySelectorAll('.nav-tab').forEach(tab => tab.addEventListener('click', () => switchTab(tab.dataset.tab)));
    $('locator-buttons').addEventListener('click', event => {
      const button = event.target.closest('[data-locate]');
      if (button) toggleCodeLocator(button.dataset.locate);
    });
    $('schedule-container').addEventListener('click', event => {
      const select = event.target.closest('.code-select');
      if (select) toggleCodeLocator(select.value);
    });
    $('generate-button').addEventListener('click', () => runSolve(false));
    $('empty-generate-button').addEventListener('click', () => runSolve(false));
    $('continue-button').addEventListener('click', () => runSolve(true));
    $('parameters-form').addEventListener('change', () => { syncParameters(); save(); });
    $('schedule-container').addEventListener('change', event => {
      const select = event.target.closest('.code-select');
      if (!select) return;
      const night = state.schedule.nights[Number(select.dataset.night)];
      if (!night) return;
      const personId = select.dataset.person;
      const previousCode = Object.keys(night.assignments).find(code => night.assignments[code] === personId);
      if (!previousCode || previousCode === select.value) return;
      const otherPersonId = night.assignments[select.value];
      night.assignments[select.value] = personId;
      night.assignments[previousCode] = otherPersonId;
      const code = codeById()[select.value];
      select.className = `code-select family-${code.family}`;
      select.title = code.meaning;
      const otherSelect = document.querySelector(`.code-select[data-night="${night.index}"][data-person="${otherPersonId}"]`);
      if (otherSelect) {
        otherSelect.value = previousCode;
        const previous = codeById()[previousCode];
        otherSelect.className = `code-select family-${previous.family}`;
        otherSelect.title = previous.meaning;
      }
      save();
      renderMetrics();
      renderWarnings();
      renderReports();
      renderValidation();
      updateInvalidCells();
      applyCodeLocator();
    });
    $('people-table').addEventListener('change', event => {
      const field = event.target.dataset.field;
      const row = event.target.closest('[data-person]');
      if (!field || !row) return;
      const person = peopleById()[row.dataset.person];
      if (field === 'name') {
        person.name = event.target.value.trim() || person.name;
      } else if (field === 'qualification') {
        person.qualification = event.target.value;
        person.shortQualification = NightWatchData.qualificationShort[person.qualification];
      } else if (field === 'fixedCode') {
        person.fixedCode = event.target.value;
        if (person.fixedCode && !person.codes.includes(person.fixedCode)) person.codes.push(person.fixedCode);
        renderPeople();
      } else if (field === 'codes') {
        person.codes = [...row.querySelectorAll('input[data-field="codes"]:checked')].map(input => input.value);
        if (person.fixedCode && !person.codes.includes(person.fixedCode)) person.fixedCode = '';
      }
      configChanged();
    });
    $('people-table').addEventListener('input', event => {
      if (event.target.dataset.field !== 'name') return;
      const row = event.target.closest('[data-person]');
      const person = peopleById()[row.dataset.person];
      person.name = event.target.value;
      save();
      renderSchedule();
      renderReports();
    });
    $('code-dictionary').addEventListener('input', event => {
      const item = event.target.closest('[data-code]');
      if (!item) return;
      codeById()[item.dataset.code].meaning = event.target.value;
      save();
      renderSchedule();
    });
    $('partner-table').addEventListener('change', event => {
      const row = event.target.closest('[data-partner]');
      if (!row) return;
      const partner = state.config.partners.find(item => item.id === row.dataset.partner);
      if (event.target.dataset.field === 'a' || event.target.dataset.field === 'b') partner[event.target.dataset.field] = event.target.value;
      if (event.target.dataset.field === 'exactlyOneTeacher') partner.exactlyOneTeacher = event.target.checked;
      configChanged();
    });
    $('partner-table').addEventListener('click', event => {
      const button = event.target.closest('[data-delete-partner]');
      if (!button) return;
      state.config.partners = state.config.partners.filter(partner => partner.id !== button.dataset.deletePartner);
      renderPartners();
      configChanged();
    });
    $('add-partner-button').addEventListener('click', () => {
      const unused = state.config.codes.filter(code => code.id !== 'J5');
      state.config.partners.push({ id: `G${Date.now()}`, a: unused[0].id, b: unused[1].id, exactlyOneTeacher: false });
      renderPartners();
      configChanged();
    });
    $('rule-grid').addEventListener('change', event => {
      if (!event.target.dataset.rule) return;
      state.config.rules[event.target.dataset.rule] = event.target.checked;
      configChanged();
    });
    $('reset-rules-button').addEventListener('click', () => {
      state.config.rules = clone(NightWatchData.createConfig().rules);
      renderRules();
      configChanged();
      toast('已恢复默认规则。');
    });
    $('reset-people-button').addEventListener('click', () => {
      state.config.people = clone(NightWatchData.createConfig().people);
      renderPeople();
      configChanged();
      toast('已恢复默认人员与可值范围。');
    });
    $('revalidate-button').addEventListener('click', () => { renderValidation(); renderWarnings(); toast('已按当前配置独立复核。'); });
    $('csv-button').addEventListener('click', () => {
      if (!state.schedule.nights.length) return;
      download(`守夜轮班-${state.schedule.nights[0].date}.csv`, buildCsv(state.config, state.schedule.nights), 'text/csv;charset=utf-8');
      toast('CSV 已导出，含 UTF-8 BOM，可用 Excel 打开。');
    });
    $('print-button').addEventListener('click', () => window.print());
    $('backup-button').addEventListener('click', () => {
      download(`守夜轮班备份-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(state, null, 2), 'application/json;charset=utf-8');
      toast('备份已导出，包含配置、班表、日期和班次相位。');
    });
    $('restore-button').addEventListener('click', () => $('restore-input').click());
    $('restore-input').addEventListener('change', async event => {
      const file = event.target.files[0];
      if (!file) return;
      try {
        state = normalizeState(JSON.parse(await file.text()));
        save();
        renderAll();
        toast(`恢复成功：${state.schedule.nights.length} 夜。缺少相位的旧存档已自动反推。`);
      } catch (error) {
        toast(`恢复失败：${error.message}`, true);
      } finally {
        event.target.value = '';
      }
    });

    const regenerateLatest = load();
    renderAll();
    if (regenerateLatest) {
      toast('检测到旧版班表，正在按最新轮换规则重新生成…');
      setTimeout(() => runSolve(false), 0);
    }
    if (!storageAvailable) toast('浏览器不允许本地自动保存，请使用“备份 JSON”保存配置与班表。', true);
  }

  return { NightWatchAppUtils: { buildCsv, csvEscape, normalizeState, weekday, APP_VERSION }, start };
});
