// Checks every simulator challenge: the starter must FAIL the check and the solution must PASS.
// Usage: node tools/check-sim.js
global.window = global; const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
eval(fs.readFileSync(path.join(root, 'js/sim.js'), 'utf8'));
const dir = path.join(root, 'js/lessons');
fs.readdirSync(dir).sort().forEach(f => eval(fs.readFileSync(path.join(dir, f), 'utf8')));
let bad = 0;
for (const l of window.LESSONS) {
  const ch = l.challenge; if (!ch) continue;
  const s = ch.check(SIM.run(ch.starter), ch.starter), o = ch.check(SIM.run(ch.solution), ch.solution);
  const ok = s !== true && o === true; if (!ok) bad++;
  console.log((ok ? 'ok  ' : 'FAIL') + ' ' + l.id.padEnd(18) + ' starter→ ' + String(s).slice(0, 50).padEnd(50) + ' solution→ ' + o);
}
console.log(bad ? bad + ' challenge(s) broken' : 'all challenges ok'); process.exit(bad ? 1 : 0);
