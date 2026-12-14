const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
let html = read('index.html');
const styles = read('styles.css').replace(/<\/style/gi, '<\\/style');
const scripts = ['js/data.js', 'js/solver.js', 'js/app.js'].map(file => read(file).replace(/<\/script/gi, '<\\/script'));

html = html.replace(/<link\s+rel="stylesheet"\s+href="styles\.css"\s*\/?>/i, `<style>\n${styles}\n</style>`);
for (let index = 0; index < scripts.length; index++) {
  const file = ['js/data.js', 'js/solver.js', 'js/app.js'][index];
  const escaped = file.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(`<script\\s+src="${escaped}"></script>`, 'i');
  html = html.replace(pattern, `<script>\n${scripts[index]}\n</script>`);
}

if (/<script[^>]+\bsrc\s*=/i.test(html)) throw new Error('打包结果仍含外部脚本 src 引用');
if (/<link[^>]+\brel=["']stylesheet["']/i.test(html)) throw new Error('打包结果仍含外部 stylesheet 引用');
if (!html.includes('<style>') || !html.includes('NightWatchSolver') || !html.includes('NightWatchAppUtils')) throw new Error('打包结果缺少 CSS 或应用脚本');

const output = path.join(root, '守夜轮班排班系统.html');
fs.writeFileSync(output, html, 'utf8');
process.stdout.write(`已生成 ${path.basename(output)}（${Buffer.byteLength(html, 'utf8')} 字节），无外部脚本或样式引用。\n`);
