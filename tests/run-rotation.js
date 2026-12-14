const assert = require('node:assert/strict');
const { NightWatchData } = require('../js/data.js');
const { NightWatchSolver } = require('../js/solver.js');

const seeds = Number(process.argv[2] || 8);
const budget = Number(process.argv[3] || 1500);
for (let seed = 1; seed <= seeds; seed++) {
  const cfg = NightWatchData.createConfig();
  cfg.params.periods = 3;
  cfg.params.timeBudget = budget;
  const result = NightWatchSolver.solve(cfg, { seed });
  const nights = result.nights;
  for (const [side, names] of [['S', ['荆飞', '凌世豪', '李燏']], ['X', ['王刚', '黑妍茹', '陈诗薇']]]) {
    const codes = side === 'S' ? ['S1', 'S2'] : ['X1', 'X2'];
    const counts = names.map(name => {
      const id = cfg.people.find(p => p.name === name).id;
      return nights.filter(n => codes.some(code => n.assignments[code] === id)).length;
    });
    assert.ok(Math.max(...counts) - Math.min(...counts) <= 3, `seed=${seed} ${side}=${counts}`);
    const critical = side === 'S' ? 'S1' : 'X1';
    const criticalCounts = names.map(name => {
      const id = cfg.people.find(p => p.name === name).id;
      return nights.filter(n => n.assignments[critical] === id).length;
    });
    assert.deepEqual(criticalCounts, [8, 8, 8], `seed=${seed} ${critical}=${criticalCounts}`);
  }
  assert.equal(NightWatchSolver.validate(cfg, nights).violations.length, 0, `seed=${seed}`);
  process.stdout.write(`seed ${seed}: S/X 教员大夜最大差不超过 3\n`);
}
process.stdout.write(`轮转验证通过：${seeds} 组种子，预算 ${budget}ms，S1/X1 均为 8:8:8\n`);
