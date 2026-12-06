const { requiredChecks } = require('./renovate-preflight.cjs');

module.exports = async ({ github, context, core }) => {
  const pullNumber = process.env.APPROVED_PR_NUMBER;
  const sha = process.env.APPROVED_PR_SHA;
  const bot = process.env.RENOVATE_BOT_LOGIN;
  if (!/^[1-9]\d*$/.test(pullNumber ?? '') || !/^[a-f0-9]{40}$/.test(sha ?? '')) throw new Error('Invalid approved PR identity');
  if (!bot || bot !== `${process.env.APP_SLUG}[bot]`) throw new Error('Merge App identity mismatch');
  const request = context.repo;
  const pull_number = Number(pullNumber);
  const { data: pr } = await github.rest.pulls.get({ ...request, pull_number });
  const repository = `${request.owner}/${request.repo}`;
  if (pr.state !== 'open' || pr.draft || pr.head.sha !== sha || pr.user.login !== bot || pr.user.type !== 'Bot' ||
    pr.head.repo?.full_name !== repository || pr.base.repo?.full_name !== repository ||
    pr.base.ref !== context.payload.repository.default_branch || !pr.head.ref.startsWith('renovate/') ||
    !pr.labels.some(label => label.name === 'renovate-automerge')) return core.info('Approved PR changed; skip merge');

  const reviews = await github.paginate(github.rest.pulls.listReviews, { ...request, pull_number, per_page: 100 });
  const approval = reviews.filter(review => review.user?.login === 'github-actions[bot]').sort((a, b) => b.id - a.id)[0];
  if (!approval || approval.state !== 'APPROVED' || approval.commit_id !== sha) return core.info('Missing current GitHub Actions approval');

  const checks = await github.paginate(github.rest.checks.listForRef, { ...request, ref: sha, filter: 'latest', per_page: 100 });
  for (const name of requiredChecks) {
    const latest = checks.filter(check => check.name === name && check.app?.id === 15368).sort((a, b) => b.id - a.id)[0];
    if (!latest || latest.status !== 'completed' || latest.conclusion !== 'success') return core.info(`Required CI not successful: ${name}`);
  }
  const { data: status } = await github.rest.repos.getCombinedStatusForRef({ ...request, ref: sha });
  if (status.statuses.some(item => item.state !== 'success')) return core.info('Commit status is pending or failing');

  // The API enforces the existing rules, reviews and up-to-date checks. No admin override.
  const { data: result } = await github.rest.pulls.merge({ ...request, pull_number, sha, merge_method: 'squash' });
  if (!result.merged) throw new Error('GitHub did not merge the approved PR');
  core.info(`Automatically merged PR #${pull_number} at ${sha}`);
};
