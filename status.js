// Shows the progress of fetch_repos.js (reads runs/repo_screening.json)
const l = require('./runs/repo_screening.json');
const a = l.candidates.filter((c) => c.decision === 'accepted');
console.log(`checked: ${l.candidates.length} | accepted: ${a.length} | functions: ${a.reduce((s, c) => s + c.qualifying, 0)}`);
for (const c of a) console.log(`   ${c.repo}: ${c.qualifying} functions`);
console.log('last 5 checked:');
for (const c of l.candidates.slice(-5)) console.log(`   ${c.decision.padEnd(9)} ${c.repo}  ${c.reason || ''}`);