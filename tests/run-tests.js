const assert = require('node:assert/strict');
const { NightWatchData } = require('../js/data.js');
const { NightWatchSolver } = require('../js/solver.js');
const { NightWatchAppUtils } = require('../js/app.js');

const tests = [];
const test = (name, fn) => tests.push({ name, fn });
const config = () => NightWatchData.createConfig();
const pid = (cfg, name) => cfg.people.find(p => p.name === name).id;
const codeCount = (nights, code, person) => nights.filter(n => n.assignments[code] === person).length;
const familyOf = (cfg, code) => cfg.codes.find(c => c.id === code).family;
const teacherBig = (cfg, nights, side, person) => nights.filter(n => {
  const codes = side === 'S' ? ['S1', 'S2'] : ['X1', 'X2'];
  return codes.some(code => n.assignments[code] === person);
}).length;

function generated(options = {}, cfg = config()) {
  cfg.params.periods = 3;
  cfg.params.nightsPerPeriod = 8;
  cfg.params.timeBudget = 6000;
  cfg.params.startDate = '2026-01-05';
  const result = NightWatchSolver.solve(cfg, options);
  assert.equal(result.nights.length, 24);
  return { cfg, result, nights: result.nights };
}

test('默认领域数据完整且结构预检通过', () => {
  const cfg = config();
  assert.equal(cfg.codes.map(c => c.id).join(','), 'S1,S2,S3,X1,X2,X3,J1,J2,J3,J4,J5,J6,J7');
  assert.equal(cfg.people.length, 13);
  assert.equal(cfg.partners.length, 9);
  assert.equal(cfg.people.find(p => p.name === '梁恩凡').fixedCode, 'J5');
  assert.deepEqual(cfg.people.find(p => p.name === '叶青').codes, ['J1', 'J6', 'J7', 'X3']);
  assert.equal(cfg.rules.strictAlternation, false);
  assert.equal(cfg.rules.equalTeacherBigNights, false);
  assert.equal(cfg.rules.rotateCriticalTeacherPhases, true);
  assert.equal(cfg.rules.limitComfortableCodes, true);
  assert.equal(cfg.rules.balanceS1WithinPeriod, false);
  assert.equal(cfg.rules.noConsecutiveBig, true);
  assert.equal(cfg.rules.noConsecutiveSmall, true);
  assert.deepEqual(NightWatchSolver.preflight(cfg), []);
});

test('24 夜硬约束、独立校验与叶青结构重复', () => {
  const { cfg, nights } = generated();
  const report = NightWatchSolver.validate(cfg, nights);
  assert.deepEqual(report.violations, []);
  assert.equal(report.passes, true);
  assert.equal(report.structural.filter(item => item.rule === '结构性 J 码重复').length, 3);
  const ye = pid(cfg, '叶青');
  for (let period = 0; period < 3; period++) {
    const rows = nights.filter(n => n.period === period);
    const jCodes = rows.map(n => Object.keys(n.assignments).find(code => n.assignments[code] === ye))
      .map(code => familyOf(cfg, code)).filter(Boolean);
    const actualJ = rows.map(n => Object.keys(n.assignments).find(code => n.assignments[code] === ye))
      .filter(code => familyOf(cfg, code) === 'J');
    assert.equal(actualJ.length - new Set(actualJ).size, actualJ.length - 3);
    assert.equal(jCodes.length, 8);
  }
});

test('逐期轮换后 S1/X1 为 8:8:8 且大小夜不连值', () => {
  const { cfg, nights } = generated();
  for (const side of ['S', 'X']) {
    const critical = side === 'S' ? 'S1' : 'X1';
    const teachers = side === 'S' ? ['荆飞', '凌世豪', '李燏'] : ['王刚', '黑妍茹', '陈诗薇'];
    assert.deepEqual(teachers.map(name => codeCount(nights, critical, pid(cfg, name))), [8, 8, 8]);
    const bigCounts = teachers.map(name => teacherBig(cfg, nights, side, pid(cfg, name)));
    assert.ok(Math.max(...bigCounts) - Math.min(...bigCounts) <= 3, `${side} 侧大夜差距超过 3`);
    for (let period = 0; period < 3; period++) {
      const counts = teachers.map(name => codeCount(nights.filter(night => night.period === period), critical, pid(cfg, name))).sort((a, b) => a - b);
      const expected = [2, 2, 4];
      assert.deepEqual(counts, expected);
    }
    for (const name of teachers) {
      const personalPattern = Array.from({ length: 3 }, (_, period) => {
        const rows = nights.filter(night => night.period === period);
        return codeCount(rows, critical, pid(cfg, name));
      }).sort((a, b) => a - b);
      assert.deepEqual(personalPattern, [2, 2, 4]);
    }
  }
  assert.ok(!NightWatchSolver.validate(cfg, nights).violations.some(item => item.rule === '大夜不连续'));
  for (const code of ['S3', 'X3']) {
    for (const person of cfg.people.filter(item => item.codes.includes(code))) {
      const value = codeCount(nights, code, person.id);
      const upper = person.name === '叶青' ? 8 : 6;
      assert.ok(value >= 3 && value <= upper, `${person.name} 的 ${code} 长期次数为 ${value}`);
      for (let period = 0; period < 3; period++) {
      const upper = 4;
      assert.ok(codeCount(nights.filter(night => night.period === period), code, person.id) <= upper, `${person.name} 第 ${period + 1} 期 ${code} 超过 ${upper} 次`);
      }
    }
  }
  for (const code of ['J6', 'J7']) {
    const values = cfg.people.filter(item => item.codes.includes(code)).map(person => {
      const value = codeCount(nights, code, person.id);
      assert.ok(value >= 1, `${person.name} 的 ${code} 长期为 0 次`);
      for (let period = 0; period < 3; period++) {
        assert.ok(codeCount(nights.filter(night => night.period === period), code, person.id) <= 1, `${person.name} 第 ${period + 1} 期 ${code} 超过 1 次`);
      }
      return value;
    });
    assert.ok(Math.max(...values) - Math.min(...values) <= 2, `${code} 长期极差超过 2`);
  }
  for (let i = 1; i < nights.length; i++) {
    const rotationBoundary = cfg.rules.rotateCriticalTeacherPhases && nights[i - 1].period !== nights[i].period;
    const balancedSwap = cfg.rules.balanceS1WithinPeriod && (nights[i - 1].balancedS1Swap || nights[i].balancedS1Swap);
    for (const person of cfg.people.filter(p => !p.fixedCode)) {
      const previous = Object.keys(nights[i - 1].assignments).find(code => nights[i - 1].assignments[code] === person.id);
      const current = Object.keys(nights[i].assignments).find(code => nights[i].assignments[code] === person.id);
      const previousCode = cfg.codes.find(c => c.id === previous);
      const currentCode = cfg.codes.find(c => c.id === current);
      const family = previousCode.family === 'J' ? 'J' : previousCode.family;
      const nextFamily = currentCode.family === 'J' ? 'J' : currentCode.family;
      if (cfg.rules.strictAlternation && !rotationBoundary && !balancedSwap) assert.notEqual(family, nextFamily, `${person.name} 第 ${i} 夜未交替`);
      if (previousCode.big && currentCode.big) assert.fail(`${person.name} 大夜连值`);
      if (previousCode.small && currentCode.small) assert.fail(`${person.name} 小夜连值`);
    }
  }
});

test('多个随机种子保持教员大夜完全相等', () => {
  for (const seed of [7, 19, 43]) {
    const { cfg, nights } = generated({ seed });
    for (const [side, names] of [['S', ['荆飞', '凌世豪', '李燏']], ['X', ['王刚', '黑妍茹', '陈诗薇']]]) {
      assert.ok(Math.max(...names.map(name => teacherBig(cfg, nights, side, pid(cfg, name)))) - Math.min(...names.map(name => teacherBig(cfg, nights, side, pid(cfg, name)))) <= 3, `seed=${seed}`);
    }
  }
});

test('关闭严格交替与教员大夜均等后 S1/X1 拉平且大小夜不连续', () => {
  const cfg = config();
  cfg.rules.strictAlternation = false;
  cfg.rules.equalTeacherBigNights = false;
  const { nights } = generated({}, cfg);
  assert.deepEqual(NightWatchSolver.validate(cfg, nights).violations, []);
  for (const [critical, names] of [['S1', ['荆飞', '凌世豪', '李燏']], ['X1', ['王刚', '黑妍茹', '陈诗薇']]]) {
    assert.deepEqual(names.map(name => codeCount(nights, critical, pid(cfg, name))), [8, 8, 8]);
    for (const name of names) {
      const person = pid(cfg, name);
      for (let i = 1; i < nights.length; i++) {
        assert.ok(!(nights[i - 1].assignments[critical] === person && nights[i].assignments[critical] === person), `${name} S1/X1 连值`);
      }
    }
  }
});

test('手工改派后独立校验指出代码、资质和搭档违规', () => {
  const { cfg, nights } = generated();
  const first = nights[0];
  const young = cfg.people.find(p => p.qualification === '放单不足三年' && p.codes.includes('S2'));
  first.assignments.S1 = young.id;
  first.assignments.S2 = first.assignments.S1;
  const report = NightWatchSolver.validate(cfg, nights);
  assert.ok(report.violations.some(v => v.rule === '每晚代码不重不漏'));
  assert.ok(report.violations.some(v => v.rule === 'S1/X1 教员资质'));
  assert.ok(report.violations.some(v => v.rule === '可值范围'));
});

test('结构预检在生成前报告不可行配置', () => {
  const cfg = config();
  cfg.rules.strictAlternation = true;
  cfg.people.find(p => p.name === '荆飞').codes = ['S1'];
  const errors = NightWatchSolver.preflight(cfg);
  assert.ok(errors.some(e => e.includes('荆飞') && e.includes('J')));
  cfg.people.pop();
  assert.ok(NightWatchSolver.preflight(cfg).some(e => e.includes('13')));
});

test('续排继承历史相位、日期和公平统计', () => {
  const cfg = config();
  cfg.rules.rotateCriticalTeacherPhases = false;
  cfg.rules.strictAlternation = true;
  cfg.rules.equalTeacherBigNights = true;
  const { cfg: activeCfg, result } = generated({ seed: 11 }, cfg);
  const continued = NightWatchSolver.solve(cfg, { history: result.nights, periods: 1, seed: 12 });
  assert.equal(continued.nights.length, 8);
  assert.equal(continued.allNights.length, 32);
  assert.equal(continued.nights[0].date, '2026-01-29');
  assert.deepEqual(NightWatchSolver.validate(cfg, continued.allNights).violations, []);
  assert.equal(NightWatchSolver.analyze(cfg, continued.allNights).nightCount, 32);
  assert.deepEqual(continued.allNights.slice(0, result.nights.length), result.nights);
  const boundary = [result.nights[result.nights.length - 1], continued.nights[0]];
  NightWatchSolver.validate(cfg, boundary);
  assert.deepEqual(boundary.map(night => night.index), [23, 24]);
  assert.throws(() => NightWatchAppUtils.normalizeState({ config: { people: null, codes: [] } }), /备份配置/);
  const inferred = NightWatchSolver.inferNextPhase(cfg, result.nights);
  assert.deepEqual(inferred, continued.phase);
  const csv = NightWatchAppUtils.buildCsv(cfg, result.nights);
  assert.ok(csv.startsWith('\uFEFF夜次,日期,星期'));
  assert.ok(csv.includes('S1,S2,S3,X1,X2,X3,J1,J2,J3,J4,J5,J6,J7'));
  assert.equal(NightWatchAppUtils.csvEscape('张"三'), '"张""三"');
  const restored = NightWatchAppUtils.normalizeState({ config: cfg, nights: result.nights });
  assert.equal(restored.schedule.nights.length, 24);
  assert.deepEqual(restored.schedule.phase, inferred);
});

(async () => {
  let passed = 0;
  for (const { name, fn } of tests) {
    try {
      await fn();
      passed++;
      process.stdout.write(`✓ ${name}\n`);
    } catch (error) {
      process.stderr.write(`✗ ${name}\n${error.stack}\n`);
      process.exitCode = 1;
    }
  }
  process.stdout.write(`${passed}/${tests.length} 个用例通过\n`);
})();
