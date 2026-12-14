const { NightWatchData } = require('../js/data.js');
const { NightWatchSolver } = require('../js/solver.js');

const seed = Number(process.argv[2] || 1);
const cfg = NightWatchData.createConfig();
cfg.params.periods = 4;
const result = NightWatchSolver.solve(cfg, { seed });
const report = NightWatchSolver.validate(cfg, result.nights);
const rows = report.structural.map(item => ({ 类型: '结构性必然', 说明: item.message }));
const diagnostics = report.violations.map(item => ({ 类型: '可整改违规', 说明: item.message }));
process.stdout.write(JSON.stringify({ seed, 夜数: result.nights.length, 结构提示: rows, 违规: diagnostics }, null, 2) + '\n');
if (diagnostics.length) process.exitCode = 1;
