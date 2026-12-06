const requiredChecks = [
  'Checksum consistency',
  'Install (ubuntu-latest)',
  'Install (macos-latest)',
  'Install (windows-latest)',
  'Automation safety',
];

function validateProtection(repo, protection, workflowPermissions, branchRules = []) {
  if (repo.default_branch !== 'main') throw new Error('Expected main as the default branch');
  if (!repo.allow_auto_merge) throw new Error('Enable Allow auto-merge first');
  if (workflowPermissions.default_workflow_permissions !== 'read' || !workflowPermissions.can_approve_pull_request_reviews) {
    throw new Error('Require read-only default token permissions and allow Actions PR approvals');
  }
  const checks = protection.required_status_checks;
  // Pin status providers too: a same-name status from another App is insufficient.
  const contexts = new Set((checks?.checks ?? []).filter(check => check.app_id === 15368).map(check => check.context));
  if (!checks?.strict || requiredChecks.some(check => !contexts.has(check))) {
    throw new Error('Require all Toolchain checks and up-to-date branches on main');
  }
  const reviews = protection.required_pull_request_reviews;
  const classicReview = reviews?.required_approving_review_count >= 1 && reviews.dismiss_stale_reviews && reviews.require_last_push_approval;
  const rulesetReview = branchRules.some(rule => rule.type === 'pull_request' &&
    rule.parameters?.required_approving_review_count >= 1 && rule.parameters.dismiss_stale_reviews_on_push &&
    rule.parameters.require_last_push_approval && rule.parameters.required_review_thread_resolution);
  if (!reviews || (!classicReview && !rulesetReview)) {
    throw new Error('Require an independent approval of the latest push and dismiss stale approvals');
  }
  const bypass = reviews.bypass_pull_request_allowances;
  if (['users', 'teams', 'apps'].some(key => bypass?.[key]?.length)) throw new Error('Remove PR review bypass allowances');
  if (!protection.enforce_admins?.enabled || protection.allow_force_pushes?.enabled || protection.allow_deletions?.enabled) {
    throw new Error('Enforce protection for admins and disable force pushes/deletions');
  }
  if (!protection.required_linear_history?.enabled || !protection.required_conversation_resolution?.enabled) {
    throw new Error('Require linear history and conversation resolution');
  }
}

module.exports = async ({ github, context }) => {
  const login = process.env.RENOVATE_BOT_LOGIN;
  if (!login || login !== `${process.env.APP_SLUG}[bot]`) throw new Error('RENOVATE_BOT_LOGIN must match the configured App');
  const request = context.repo;
  const [{ data: repo }, { data: protection }, { data: permissions }, { data: rules }] = await Promise.all([
    github.rest.repos.get(request),
    github.rest.repos.getBranchProtection({ ...request, branch: 'main' }),
    github.rest.actions.getGithubActionsDefaultWorkflowPermissionsRepository(request),
    github.request('GET /repos/{owner}/{repo}/rules/branches/{branch}', { ...request, branch: 'main' }),
  ]);
  validateProtection(repo, protection, permissions, rules);
};
module.exports.validateProtection = validateProtection;
module.exports.requiredChecks = requiredChecks;
