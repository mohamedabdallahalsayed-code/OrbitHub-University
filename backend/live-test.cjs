'use strict';
const { repoRef, invalid, denied } = require('./core.cjs');
function liveTestPolicy(env) {
  if (env.ORBITHUB_LIVE_TEST_MODE !== undefined && !['0', '1', 'read-only'].includes(env.ORBITHUB_LIVE_TEST_MODE))
    throw invalid('Live test mode must be 0, 1 or read-only.');
  const mode = env.ORBITHUB_LIVE_TEST_MODE;
  if ((!mode || mode === '0') &&
      ['ORBITHUB_ALLOW_LIVE_TEST_WRITES', 'ORBITHUB_LIVE_TEST_REPO', 'ORBITHUB_APPROVED_TEST_REPO'].some(k => env[k]))
    throw invalid('Live test settings require live test mode.');
  if (!mode || mode === '0') return null;
  if (mode === '1' && env.ORBITHUB_ALLOW_LIVE_TEST_WRITES !== 'I_APPROVE_DISPOSABLE_REPOSITORY_WRITES')
    throw invalid('Live test mode requires explicit disposable-repository write approval.');
  if (mode === 'read-only' && env.ORBITHUB_ALLOW_LIVE_TEST_WRITES)
    throw invalid('Read-only test mode cannot enable writes.');
  const parse = value => {
    const parts = typeof value === 'string' ? value.split('/') : [];
    if (parts.length !== 2) throw invalid('Configure one exact approved disposable repository.');
    const ref = repoRef({ owner: parts[0], repo: parts[1] });
    return (ref.owner + '/' + ref.repo).toLowerCase();
  };
  const target = parse(env.ORBITHUB_LIVE_TEST_REPO);
  if (target !== parse(env.ORBITHUB_APPROVED_TEST_REPO) ||
      target === 'mohamed-rashwan-bonus/team-collaboration')
    throw denied('Live test repository must match the approved disposable repository.');
  const guard = ref => {
    if ((ref.owner + '/' + ref.repo).toLowerCase() !== target)
      throw denied('Live test mode permits only the approved disposable repository.');
  };
  guard.readOnly = mode === 'read-only';
  return guard;
}
module.exports = { liveTestPolicy };
