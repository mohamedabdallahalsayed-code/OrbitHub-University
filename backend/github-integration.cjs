'use strict';
const { repoRef } = require('./core.cjs');

// Discovery is advisory. Execution always repeats the complete authorization check.
async function discoverRepositories(gh, token, guard) {
  const result = await gh('/user/installations?per_page=100&page=1', token);
  if (!Array.isArray(result?.installations)) throw Error('Invalid installation response');
  const installations = result.installations.slice(0, 10);
  let truncated = result.installations.length > 10 || result.total_count > result.installations.length;
  const found = new Map();
  for (const app of installations) {
    if (!Number.isSafeInteger(app?.id) || app.permissions?.contents !== 'write' || app.permissions?.pull_requests !== 'write') continue;
    const page = await gh('/user/installations/' + app.id + '/repositories?per_page=100&page=1', token);
    if (!Array.isArray(page?.repositories)) throw Error('Invalid repository response');
    truncated ||= page.total_count > page.repositories.length || page.repositories.length === 100;
    for (const repo of page.repositories) {
      if (repo?.private !== false || (repo.visibility && repo.visibility !== 'public') || !repo.permissions?.push ||
          repo.owner?.login?.toLowerCase() !== app.account?.login?.toLowerCase()) continue;
      try {
        const ref = repoRef({ owner: repo.owner.login, repo: repo.name });
        if (guard) { guard(ref); if (repo.owner.type !== 'Organization') continue; }
        found.set((ref.owner + '/' + ref.repo).toLowerCase(), { owner: ref.owner, repo: ref.repo });
      } catch { /* ignore invalid or out-of-scope repositories */ }
    }
  }
  return { repositories: [...found.values()], truncated };
}
module.exports = { discoverRepositories };
