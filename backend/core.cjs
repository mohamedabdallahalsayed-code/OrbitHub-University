'use strict';
const { randomBytes } = require('node:crypto');
const path = require('node:path').posix;
const { redactText } = require('../github.js');

class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    Object.assign(this, { status, code });
  }
}
const invalid = (message = 'Invalid request.') => new ApiError(400, 'input', message);
const denied = (message = 'Repository write permission is required.') => new ApiError(403, 'forbidden', message);
const names = new Set(['README.md', 'LICENSE', '.gitignore', 'SECURITY.md', 'CONTRIBUTING.md']);
function repoRef(input) {
  const owner = input?.owner, repo = input?.repo;
  if (typeof owner !== 'string' || !/^[a-z\d](?:[a-z\d-]{0,37}[a-z\d])?$/i.test(owner) ||
      typeof repo !== 'string' || !/^[a-z\d._-]{1,100}$/i.test(repo) || repo === '.' || repo === '..') throw invalid('Invalid GitHub repository.');
  return { owner, repo, path: '/repos/' + encodeURIComponent(owner) + '/' + encodeURIComponent(repo) };
}
function safeBranch(name) {
  return typeof name === 'string' && /^orbithub\/cleanup-[a-f0-9]{24}$/.test(name);
}
function classifyPath(name) {
  const base = path.basename(name).toLowerCase();
  if (base === '.env' || /^\.env\./.test(base) && !/\.(example|sample|template|dist)$/.test(base) ||
      /^(id_rsa|id_dsa|id_ecdsa|id_ed25519|\.npmrc|\.pypirc|\.netrc|\.git-credentials|kubeconfig|service-account\.json|(?:secrets?|credentials)\.(json|ya?ml|txt))$/.test(base) ||
      /\.(pem|key|p12|pfx|jks|keystore)$/.test(base)) return 'sensitive';
  if (/(^|\/)(node_modules|\.ds_store|thumbs\.db)(\/|$)|\.(log|tmp|bak)$/.test(name.toLowerCase())) return 'generated';
  if (/\.(js|jsx|ts|tsx|py|cpp|c|h|hpp|go|rs|java|css|html)$/.test(base)) return 'code';
  if (/\.(md|txt|rst)$/.test(base) || /^(readme|license|copying)$/.test(base)) return 'documentation';
  return 'other';
}
function inspectTree(tree, readme = '') {
  const paths = new Set(tree.map(entry => entry.path));
  const counts = { sensitive: 0, generated: 0, code: 0, documentation: 0, other: 0 };
  for (const entry of tree) if (entry.type === 'blob') counts[classifyPath(entry.path)]++;
  const broken = [];
  const text = readme.slice(0, 240000).replace(/^ {0,3}(```|~~~)[^\n]*\n[\s\S]*?^ {0,3}\1[^\n]*$/gm, '');
  const targets = [
    ...text.matchAll(/!?\[[^\]\n]{0,300}\]\(([^)\s]{1,500})/g),
    ...text.matchAll(/^\s{0,3}\[[^\]]+\]:\s*(\S+)/gm),
    ...text.matchAll(/\b(?:href|src)\s*=\s*["']([^"']{1,500})["']/gi),
  ];
  let truncated = readme.length > 240000;
  for (const match of targets) {
    const target = match[1].split(/[?#]/)[0];
    if (!target || /^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(target)) continue;
    let decoded;
    try { decoded = decodeURIComponent(target); } catch { continue; }
    const normalized = path.normalize(decoded.replace(/^\//, '')).replace(/^\.\//, '').replace(/\/$/, '');
    if (normalized === '..' || normalized.startsWith('../') || !paths.has(normalized)) {
      if (broken.length < 20) broken.push(redactText(target));
      else truncated = true;
    }
  }
  return { counts, brokenLinks: [...new Set(broken)], linksTruncated: truncated };
}
function createPlan(ref, base, sha, files, organization = []) {
  if (typeof base !== 'string' || !base || base.length > 255 || !/^[a-f0-9]{40}$/i.test(sha)) throw invalid('Invalid base revision.');
  if ((!files.length && !organization.length) || files.length > names.size || files.some(f => !names.has(f.file) || typeof f.content !== 'string' || f.content.length > 100000) ||
      new Set(files.map(f => f.file.toLowerCase())).size !== files.length) throw invalid('No valid missing files to propose.');
  return { id: randomBytes(24).toString('hex'), owner: ref.owner, repo: ref.repo, base, sha,
    branch: 'orbithub/cleanup-' + randomBytes(12).toString('hex'),
    operations: [...files.map(f => ({ type: 'create', path: f.file, content: f.content })), ...organization],
    commitMessage: 'docs: apply OrbitHub reviewed drafts',
    pullRequest: true, pullRequestDetails: { title: 'OrbitHub documentation improvements',
      body: 'Reviewed OrbitHub drafts. Please review these changes before merging.' },
    expires: Date.now() + 10 * 60 * 1000 };
}
async function authorize(gh, ref, token) {
  if (!token) throw new ApiError(401, 'auth', 'Sign in with GitHub to execute this plan.');
  const [user, repo] = await Promise.all([gh('/user', token), gh(ref.path, token)]);
  if (!Number.isSafeInteger(user?.id) || !Number.isSafeInteger(repo?.id) || repo.private !== false ||
      (repo.visibility && repo.visibility !== 'public') || !repo.permissions?.push) throw denied();
  // GitHub App user tokens are limited by both the user's and the installation's permissions.
  let installed = false;
  for (let page = 1; page <= 10 && !installed; page++) {
    const result = await gh('/user/installations?per_page=100&page=' + page, token);
    if (!Array.isArray(result.installations)) throw denied('A GitHub App installation is required.');
    for (const installation of result.installations) {
      if (installation.account?.login?.toLowerCase() !== ref.owner.toLowerCase() ||
          installation.permissions?.contents !== 'write' || installation.permissions?.pull_requests !== 'write') continue;
      for (let p = 1; p <= 10 && !installed; p++) {
        const available = await gh('/user/installations/' + installation.id + '/repositories?per_page=100&page=' + p, token);
        if (!Array.isArray(available.repositories)) throw denied('Cannot verify the GitHub App repository selection.');
        installed = available.repositories.some(r => r.id === repo.id && r.full_name?.toLowerCase() === (ref.owner + '/' + ref.repo).toLowerCase());
        if (available.repositories.length < 100) break;
      }
      if (installed) break;
    }
    if (result.installations.length < 100) break;
  }
  if (!installed) throw denied('Install the OrbitHub GitHub App on this repository with Contents and Pull requests write permissions.');
  return { actor: String(user.id), repo };
}
async function executePlan({ gh, ref, token, plan, audit, consume = () => {}, requireOrganization = false }) {
  if (!plan || plan.expires < Date.now() || plan.owner.toLowerCase() !== ref.owner.toLowerCase() ||
      plan.repo.toLowerCase() !== ref.repo.toLowerCase() || !safeBranch(plan.branch)) throw invalid('Plan expired or does not match this repository.');
  const { actor, repo } = await authorize(gh, ref, token);
  if (requireOrganization && repo.owner?.type !== 'Organization') throw denied('Integration testing requires a disposable organization repository.');
  const current = await gh(ref.path + '/commits/' + encodeURIComponent(plan.base), token);
  if (current?.sha !== plan.sha || repo.default_branch !== plan.base || !/^[a-f0-9]{40}$/i.test(current?.commit?.tree?.sha))
    throw new ApiError(409, 'stale', 'The default branch changed. Generate a new preview.');
  const organized = plan.operations.some(f => f.type !== 'create');
  const tree = await gh(ref.path + '/git/trees/' + current.commit.tree.sha + (organized ? '?recursive=1' : ''), token);
  if (tree.truncated || !Array.isArray(tree.tree)) throw invalid('Cannot verify the root tree.');
  require('./organizer.cjs').validate(tree.tree, plan.operations);
  const record = { actor, owner: ref.owner, repo: ref.repo, branch: plan.branch, base: plan.base, status: 'intent' };
  await audit(record);
  consume();
  const newTree = await gh(ref.path + '/git/trees', token, { base_tree: current.commit.tree.sha,
    tree: require('./organizer.cjs').treeEntries(plan.operations) });
  if (!/^[a-f0-9]{40}$/i.test(newTree?.sha)) throw new ApiError(502, 'github', 'GitHub returned an invalid tree revision.');
  const commit = await gh(ref.path + '/git/commits', token, { message: plan.commitMessage, tree: newTree.sha, parents: [plan.sha] });
  if (!/^[a-f0-9]{40}$/i.test(commit?.sha)) throw new ApiError(502, 'github', 'GitHub returned an invalid commit revision.');
  await audit({ ...record, sha: commit.sha, status: 'branch-intent' });
  try {
    await gh(ref.path + '/git/refs', token, { ref: 'refs/heads/' + plan.branch, sha: commit.sha });
  } catch (error) {
    await audit({ ...record, sha: commit.sha, status: 'branch-unconfirmed' });
    if (error.status === 401) throw error;
    throw new ApiError(502, 'branch-unconfirmed', 'Branch creation could not be confirmed. Check GitHub and audit history before retrying.');
  }
  const created = { ...record, status: 'created', sha: commit.sha };
  try { await audit(created); }
  catch { return { branch: plan.branch, sha: commit.sha, warning: 'Branch created, but the audit log could not be updated. Review it on GitHub.' }; }
  let pr;
  try {
    pr = await gh(ref.path + '/pulls', token, { ...plan.pullRequestDetails, head: plan.branch, base: plan.base });
    if (!Number.isSafeInteger(pr?.number) || typeof pr.html_url !== 'string') throw Error('Invalid pull request response');
  } catch (error) {
    try { await audit({ ...created, status: 'pr-unconfirmed' }); } catch { /* created record already exists */ }
    if (error.status === 401) throw error;
    return { branch: plan.branch, sha: commit.sha, warning: 'Branch created. Pull request creation could not be confirmed; check GitHub before retrying.' };
  }
  try { await audit({ ...created, status: 'executed', pr: pr.number }); }
  catch { return { branch: plan.branch, sha: commit.sha, pr: pr.html_url, warning: 'Pull request created, but the audit log could not be updated. Review it on GitHub.' }; }
  return { branch: plan.branch, sha: commit.sha, pr: pr.html_url, number: pr.number };
}
async function rollback({ gh, ref, token, record, audit }) {
  const { actor, repo } = await authorize(gh, ref, token);
  if (!record || record.actor !== actor || !safeBranch(record.branch) || !record.sha ||
      record.owner.toLowerCase() !== ref.owner.toLowerCase() || record.repo.toLowerCase() !== ref.repo.toLowerCase()) throw denied('No owned OrbitHub branch is available for rollback.');
  if (!/^[a-f0-9]{40}$/i.test(record.sha))
    throw denied('Cannot verify the repository or recorded commit.');
  const branch = await gh(ref.path + '/git/ref/heads/' + record.branch.split('/').map(encodeURIComponent).join('/'), token);
  if (!branch?.object?.sha) throw new ApiError(502, 'github', 'GitHub returned an invalid branch response.');
  if (branch.object.sha !== record.sha) throw new ApiError(409, 'stale', 'Branch changed after creation. Remove it manually after review.');
  const prs = await gh(ref.path + '/pulls?state=open&head=' + encodeURIComponent(ref.owner + ':' + record.branch), token);
  if (!Array.isArray(prs)) throw new ApiError(502, 'github', 'GitHub returned an invalid pull request list.');
  if (prs.length) throw new ApiError(409, 'open-pr', 'Close the pull request on GitHub before deleting the branch.');
  // GitHub cannot atomically check PR state and delete a ref. Require a human
  // to review GitHub immediately before using a SHA-conditional deletion.
  await audit({ ...record, status: 'rollback-reviewed' });
  const fullRef = 'refs/heads/' + record.branch;
  return { branch: record.branch, sha: record.sha, manualRequired: true,
    command: 'git push --force-with-lease=' + fullRef + ':' + record.sha +
      ' https://github.com/' + ref.owner + '/' + ref.repo + '.git :' + fullRef };
}
module.exports = { ApiError, invalid, denied, repoRef, safeBranch, classifyPath, inspectTree, createPlan, authorize, executePlan, rollback };
