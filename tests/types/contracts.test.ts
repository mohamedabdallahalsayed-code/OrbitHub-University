import type { ApiFailure, BranchExecution, BranchRollback, IdentityResult, PreviewOperation } from '../../backend/contracts';

const create: PreviewOperation = { type: 'create', path: 'README.md', content: '# Project' };
const move: PreviewOperation = {
  type: 'move', path: 'docs/guide.md', from: 'guide.md', sha: 'a'.repeat(40), mode: '100644', reason: 'Organize a root file.'
};
const execution: BranchExecution = { owner: 'student', repo: 'project', planId: 'test', confirm: 'CREATE BRANCH AND PR' };
const rollback: BranchRollback = { owner: 'student', repo: 'project', branch: 'test', confirm: 'REVIEW ORBITHUB BRANCH' };
// @ts-expect-error Confirmation must match the server contract.
const invalid: BranchRollback = { owner: 'student', repo: 'project', branch: 'test', confirm: 'DELETE ORBITHUB BRANCH' };
const direction: IdentityResult['direction'] = null;
const limited: ApiFailure = { error: { code: 'rate-limit', message: 'Quota exhausted',
  details: { source: 'github', kind: 'primary', authenticated: false, remaining: 0, tokenHelpful: true } } };
void [create, move, execution, rollback, invalid, direction, limited];
