const assert = require('node:assert/strict');
const { NightWatchData } = require('../js/data.js');
const { NightWatchSolver } = require('../js/solver.js');

const seeds = Number(process.argv[2] || 20);
const budget = Number(process.argv[3] || 1500);
let avoidable = 0;
for (let seed = 1; seed <= seeds; seed++) {
  const cfg = NightWatchData.createConfig();
  cfg.params.periods = 4;
  cfg.params.timeBudget = budget;
  const result = NightWatchSolver.solve(cfg, { seed });
  assert.equal(result.nights.length, 32);
  assert.equal(result.relaxed, false, `seed=${seed} 发生兜底放宽`);
  const report = NightWatchSolver.validate(cfg, result.nights);
  assert.equal(report.violations.length, 0, `seed=${seed}: ${report.violations.map(v => v.message).join('；')}`);
  avoidable += report.violations.filter(v => v.rule === '期内 J 码不重样').length;
  process.stdout.write(`seed ${seed}: 可避免 J 重复 0，结构提示 ${report.structural.length}\n`);
}
assert.equal(avoidable, 0);
process.stdout.write(`压力验证通过：${seeds} 组四期连排，可避免 J 重复 = 0\n`);
