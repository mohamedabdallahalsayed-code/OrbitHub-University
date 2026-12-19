'use strict';
const { invalid } = require('./core.cjs');

// Each sampled non-fork repository contributes one primary-language observation.
function analyzeIdentity(user, repos, pinned) {
  if (!user || typeof user.login !== 'string' || !Array.isArray(repos) ||
      repos.some(r => !r || typeof r.name !== 'string' || (r.language !== null && typeof r.language !== 'string')) ||
      (pinned !== null && !Array.isArray(pinned))) throw invalid('Invalid profile data.');
  const counts = Object.create(null);
  for (const repo of repos) if (!repo.fork && repo.language) counts[repo.language] = (counts[repo.language] || 0) + 1;
  const total = Object.values(counts).reduce((n, count) => n + count, 0);
  const languages = Object.entries(counts).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([name, count]) => ({ name, count, percent: Math.round(count / total * 1000) / 10 }));
  const checklist = [
    { item: 'Bio', passed: Boolean(user.bio), suggestion: 'Describe your current interests in your bio.' },
    { item: 'Avatar', passed: Boolean(user.avatar), suggestion: 'Add a recognizable profile image.' },
    { item: 'Topics', passed: repos.some(r => r.topics?.length), suggestion: 'Add relevant topics to your public repositories.' },
    { item: 'Pinned repositories', passed: pinned === null ? null : pinned.length > 0, suggestion: 'Pin a representative public repository.' },
  ];
  const areas = { JavaScript: 'Web development', TypeScript: 'Web development', HTML: 'Web development',
    CSS: 'Web development', SCSS: 'Web development', Python: 'Python development',
    Java: 'Java development', Go: 'Go development', Rust: 'Rust development', 'C++': 'C++ development' };
  const leaders = languages.filter(l => l.count === languages[0]?.count);
  const direction = leaders.length === 1 ? (areas[leaders[0].name] || leaders[0].name + ' development') : null;
  const output = { languages, primary: languages[0]?.name || null, observations: total, checklist, direction };
  if (output.languages.some(l => !Number.isFinite(l.percent) || l.percent < 0 || l.percent > 100)) throw invalid('Invalid identity result.');
  return output;
}
module.exports = { analyzeIdentity };
