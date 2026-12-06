const assert = require('node:assert/strict');
const { test } = require('node:test');
const approve = require('../scripts/renovate-auto-approve.cjs');
const { eligible, nonMajorVersion, versionOnlyChange, automationChanges, verifyAutomationChanges } = approve;
const { validateProtection, requiredChecks } = require('../scripts/renovate-preflight.cjs');
const preflight = require('../scripts/renovate-preflight.cjs');

const repository = 'example/shared-toolchain';
const bot = 'example-renovate[bot]';
const sha = 'a'.repeat(40);
function pullRequest() {
  return {
    number: 7, state: 'open', draft: false, merged: false,
    user: { login: bot, type: 'Bot' },
    head: { ref: 'renovate/all-minor-patch', sha, repo: { full_name: repository } },
    base: { ref: 'main', sha: 'b'.repeat(40), repo: { full_name: repository } },
    labels: [{ name: 'renovate-automerge' }],
  };
}
function workflowRun() {
  return { path: '.github/workflows/toolchain.yml', event: 'pull_request', conclusion: 'success', head_sha: sha,
    head_branch: 'renovate/all-minor-patch', head_repository: { full_name: repository } };
}

test('only the configured same-repository bot and successful current CI qualify', () => {
  assert.equal(eligible(pullRequest(), workflowRun(), repository, 'main', bot), true);
  const cases = [
    pr => { pr.user.login = 'attacker[bot]'; },
    pr => { pr.user.type = 'User'; },
    pr => { pr.head.repo.full_name = 'attacker/fork'; },
    pr => { pr.base.repo.full_name = 'another/repo'; },
    pr => { pr.base.ref = 'release'; },
    pr => { pr.head.ref = 'feature/version-update'; },
    pr => { pr.head.sha = 'c'.repeat(40); },
    pr => { pr.labels = []; },
    pr => { pr.draft = true; },
    pr => { pr.state = 'closed'; },
  ];
  for (const mutate of cases) {
    const pr = pullRequest(); mutate(pr);
    assert.equal(eligible(pr, workflowRun(), repository, 'main', bot), false);
  }
  for (const change of [{ conclusion: 'failure' }, { event: 'push' }, { path: '.github/workflows/fake.yml' },
    { head_repository: { full_name: 'attacker/fork' } }]) {
    assert.equal(eligible(pullRequest(), { ...workflowRun(), ...change }, repository, 'main', bot), false);
  }
  assert.equal(eligible(pullRequest(), workflowRun(), repository, 'main', ''), false);
});

test('version comparison refuses major updates, downgrades, prereleases and changed prefixes', () => {
  for (const [before, after] of [['v2.66.1', 'v2.67.0'], ['bun-v1.4.5', 'bun-v1.4.6'], ['rust-v0.172.0', 'rust-v0.173.0']]) {
    assert.equal(nonMajorVersion(before, after), true);
  }
  for (const [before, after] of [['v2.66.1', 'v3.0.0'], ['v2.66.1', 'v2.65.9'], ['v2.66.1', 'v2.66.0'],
    ['v2.66.1', 'v2.67.0-rc.1'], ['bun-v1.4.5', 'v1.4.6']]) assert.equal(nonMajorVersion(before, after), false);
});

test('aqua edits must preserve package identities, policy, structure and comments', () => {
  const before = 'checksum:\n  require_checksum: true\nregistries:\n  - type: standard\n    ref: v4.596.0 # renovate: depName=aquaproj/aqua-registry\npackages:\n  - name: oven-sh/bun@bun-v1.4.5\n';
  assert.equal(versionOnlyChange('aqua.yaml', before, before.replace('v1.4.5', 'v1.4.6')), true);
  assert.equal(versionOnlyChange('aqua.yaml', before, before.replace('v4.596.0', 'v4.597.0')), true);
  for (const after of [before, before.replace('true', 'false'), before.replace('oven-sh/bun', 'attacker/bun'),
    before.replace('v1.4.5', 'v2.0.0'), before + '  - name: attacker/tool@v1.0.0\n', before.replace('depName=', 'other=')]) {
    assert.equal(Boolean(versionOnlyChange('aqua.yaml', before, after)), false);
  }
  assert.equal(versionOnlyChange('.aqua-version', 'v2.66.1\n', 'v2.66.2\n'), true);
  assert.equal(versionOnlyChange('.aqua-version', 'v2.66.1\n', 'v3.0.0\n'), false);
});

function protections() {
  return {
    enforce_admins: { enabled: true },
    required_status_checks: { strict: true, checks: requiredChecks.map(context => ({ context, app_id: 15368 })) },
    required_pull_request_reviews: { required_approving_review_count: 1, dismiss_stale_reviews: true, require_last_push_approval: true },
    required_linear_history: { enabled: true }, required_conversation_resolution: { enabled: true },
    allow_force_pushes: { enabled: false }, allow_deletions: { enabled: false },
  };
}
test('Renovate cannot start without required checks, approvals and branch protection', () => {
  const repo = { default_branch: 'main', allow_auto_merge: true };
  const permissions = { default_workflow_permissions: 'read', can_approve_pull_request_reviews: true };
  assert.doesNotThrow(() => validateProtection(repo, protections(), permissions));
  const cases = [
    p => { p.required_status_checks.checks.pop(); },
    p => { p.required_status_checks.checks[0].app_id = 999; },
    p => { p.required_status_checks.strict = false; },
    p => { p.required_pull_request_reviews.required_approving_review_count = 0; },
    p => { p.required_pull_request_reviews.dismiss_stale_reviews = false; },
    p => { p.required_pull_request_reviews.require_last_push_approval = false; },
    p => { p.required_conversation_resolution.enabled = false; },
    p => { p.required_linear_history.enabled = false; },
    p => { p.required_pull_request_reviews.bypass_pull_request_allowances = { apps: [{ slug: 'bypass' }] }; },
    p => { p.enforce_admins.enabled = false; },
    p => { p.allow_force_pushes.enabled = true; },
    p => { p.allow_deletions.enabled = true; },
  ];
  for (const mutate of cases) { const p = protections(); mutate(p); assert.throws(() => validateProtection(repo, p, permissions)); }
  assert.throws(() => validateProtection({ ...repo, allow_auto_merge: false }, protections(), permissions));
  assert.throws(() => validateProtection(repo, protections(), { ...permissions, default_workflow_permissions: 'write' }));
});

test('preflight reads repository protections with the documented GitHub API and checks App identity', async () => {
  const previousLogin = process.env.RENOVATE_BOT_LOGIN;
  const previousSlug = process.env.APP_SLUG;
  process.env.RENOVATE_BOT_LOGIN = bot;
  process.env.APP_SLUG = 'example-renovate';
  const github = { rest: {
    repos: {
      async get() { return { data: { default_branch: 'main', allow_auto_merge: true } }; },
      async getBranchProtection({ branch }) { assert.equal(branch, 'main'); return { data: protections() }; },
    },
    actions: {
      async getGithubActionsDefaultWorkflowPermissionsRepository() {
        return { data: { default_workflow_permissions: 'read', can_approve_pull_request_reviews: true } };
      },
    },
  }, async request(route) { assert.equal(route, 'GET /repos/{owner}/{repo}/rules/branches/{branch}'); return { data: [] }; } };
  try {
    await preflight({ github, context: { repo: { owner: 'example', repo: 'shared-toolchain' } } });
    process.env.APP_SLUG = 'another-app';
    await assert.rejects(preflight({ github, context: { repo: {} } }), /must match/);
    const template = require('../.github/branch-protection.json');
    assert.deepEqual(template.required_status_checks.checks.map(check => check.context), requiredChecks);
    assert.equal('contexts' in template.required_status_checks, false, 'GitHub API accepts either checks or contexts, never both');
    assert.ok(template.required_status_checks.checks.every(check => check.app_id === 15368));
    assert.equal('bypass_pull_request_allowances' in template.required_pull_request_reviews, false, 'Do not send organization-only bypass allowances for a personal repository');
  } finally {
    if (previousLogin === undefined) delete process.env.RENOVATE_BOT_LOGIN; else process.env.RENOVATE_BOT_LOGIN = previousLogin;
    if (previousSlug === undefined) delete process.env.APP_SLUG; else process.env.APP_SLUG = previousSlug;
  }
});

test('single-owner review exception cannot bypass classic CI and direct-push protection', () => {
  const repo = { default_branch: 'main', allow_auto_merge: true };
  const permissions = { default_workflow_permissions: 'read', can_approve_pull_request_reviews: true };
  const protection = protections();
  protection.required_pull_request_reviews.required_approving_review_count = 0;
  protection.required_pull_request_reviews.require_last_push_approval = false;
  const reviewRules = require('../.github/review-ruleset.json');
  assert.deepEqual(reviewRules.bypass_actors, [{ actor_id: 96782802, actor_type: 'User', bypass_mode: 'pull_request' }]);
  assert.doesNotThrow(() => validateProtection(repo, protection, permissions, reviewRules.rules));
  assert.throws(() => validateProtection(repo, protection, permissions, []));
  const noReview = structuredClone(reviewRules.rules);
  noReview[0].parameters.required_approving_review_count = 0;
  assert.throws(() => validateProtection(repo, protection, permissions, noReview));
  protection.required_status_checks.checks = [];
  assert.throws(() => validateProtection(repo, protection, permissions, reviewRules.rules));
  assert.throws(() => validateProtection(repo, { ...protections(), required_pull_request_reviews: null }, permissions, reviewRules.rules));
});

test('ref writers are the owner and two approved Apps; tag control remains owner-only', () => {
  const writers = require('../.github/branch-writers-ruleset.json');
  assert.equal(writers.enforcement, 'active');
  assert.deepEqual(writers.conditions.ref_name, { include: ['~ALL'], exclude: [] });
  assert.deepEqual(writers.bypass_actors, [
    { actor_id: 96782802, actor_type: 'User', bypass_mode: 'always' },
    { actor_id: 3032436, actor_type: 'Integration', bypass_mode: 'always' },
    { actor_id: 243519, actor_type: 'Integration', bypass_mode: 'always' },
  ]);
  const tags = require('../.github/tag-ruleset.json');
  assert.deepEqual(tags.bypass_actors, [{ actor_id: 96782802, actor_type: 'User', bypass_mode: 'always' }]);
  assert.equal(tags.target, 'tag');
});

async function exercise({ files, changedPr, after = 'v2.66.2\n', contents = {}, commits = {}, onOutput = () => {} } = {}) {
  const reviews = [];
  let reads = 0;
  const pr = pullRequest();
  const github = {
    rest: {
      pulls: {
        list() {}, listFiles() {},
        async get() { reads++; return { data: reads > 1 && changedPr ? changedPr : pr }; },
        async createReview(review) { reviews.push(review); },
      },
      repos: {
        async getContent({ ref, path }) {
          const content = contents[path]?.[ref === pr.base.sha ? 'before' : 'after'] ?? (ref === pr.base.sha ? 'v2.66.1\n' : after);
          return { data: { type: 'file', encoding: 'base64', content: Buffer.from(content).toString('base64') } };
        },
        async getCommit({ owner, repo, ref }) {
          const digest = commits[`${owner}/${repo}@${ref}`];
          if (!digest) throw new Error('Unexpected upstream tag');
          return { data: { sha: digest } };
        },
      },
    },
    async paginate(method) { return method === this.rest.pulls.list ? [pr] : files ?? [{ filename: '.aqua-version', status: 'modified' }]; },
  };
  const previousLogin = process.env.RENOVATE_BOT_LOGIN;
  process.env.RENOVATE_BOT_LOGIN = bot;
  try {
    await approve({ github, core: { info() {}, setOutput: onOutput }, context: { repo: { owner: 'example', repo: 'shared-toolchain' },
      payload: { workflow_run: workflowRun(), repository: { default_branch: 'main' } } } });
  } finally {
    if (previousLogin === undefined) delete process.env.RENOVATE_BOT_LOGIN;
    else process.env.RENOVATE_BOT_LOGIN = previousLogin;
  }
  return reviews;
}
test('approval is bound to the commit whose CI passed', async () => {
  const outputs = {};
  const reviews = await exercise({ onOutput: (key, value) => { outputs[key] = value; } });
  assert.equal(reviews.length, 1);
  assert.equal(reviews[0].commit_id, sha);
  assert.deepEqual(outputs, { pull_number: '7', head_sha: sha });
});
test('unrelated workflow/config/script edits, renames and checksum-only changes never receive approval', async () => {
  for (const filename of ['.github/workflows/toolchain.yml', '.github/renovate.json', 'scripts/renovate-auto-approve.cjs', 'aqua-checksums.json']) {
    assert.deepEqual(await exercise({ files: [{ filename, status: 'modified' }] }), []);
  }
  assert.deepEqual(await exercise({ files: [{ filename: '.aqua-version', status: 'renamed' }] }), []);
  assert.deepEqual(await exercise({ after: 'v3.0.0\n' }), []);
});
test('head/base changes and labels removed during validation block approval', async () => {
  for (const change of [{ head: { ...pullRequest().head, sha: 'c'.repeat(40) } }, { labels: [] },
    { base: { ...pullRequest().base, sha: 'd'.repeat(40) } }]) {
    assert.deepEqual(await exercise({ changedPr: { ...pullRequest(), ...change } }), []);
  }
});

const oldDigest = '1'.repeat(40), newDigest = '2'.repeat(40);
const oldAction = `      - uses: aquaproj/aqua-installer@${oldDigest} # v4.0.4\n`;
const newAction = `      - uses: aquaproj/aqua-installer@${newDigest} # v4.1.2\n`;

test('Actions and the official preset allow only patch/minor version replacements', () => {
  const workflow = '.github/workflows/toolchain.yml';
  assert.equal(versionOnlyChange(workflow, oldAction, newAction), true);
  for (const after of [newAction.replace('v4.1.2', 'v5.0.0'), newAction.replace('v4.1.2', 'v4.0.3'),
    newAction.replace('aquaproj/aqua-installer', 'attacker/installer'), newAction + '      - run: malicious-command\n',
    newAction.replace('v4.1.2', 'v4.0.4'), newAction.replace(newDigest, 'v4.1.2')]) {
    assert.equal(versionOnlyChange(workflow, oldAction, after), false);
  }
  const before = '    "github>aquaproj/aqua-renovate-config#2.13.0",\n';
  assert.equal(versionOnlyChange('.github/renovate.json', before, before.replace('2.13.0', '2.15.0')), true);
  assert.equal(versionOnlyChange('.github/renovate.json', before, before.replace('2.13.0', '3.0.0')), false);
  assert.equal(versionOnlyChange('.github/renovate.json', before, before.replace('aquaproj/', 'attacker/')), false);
  assert.equal(versionOnlyChange(workflow, 'permissions: {}\n' + oldAction, 'permissions: write-all\n' + newAction), false);
});

test('Action SHA pins are verified against upstream tags before approval', async () => {
  const calls = [];
  const github = { rest: { repos: { async getCommit({ ref }) {
    calls.push(ref);
    return { data: { sha: ref === 'v4.0.4' ? oldDigest : newDigest } };
  } } } };
  const changes = automationChanges('.github/workflows/toolchain.yml', oldAction, newAction);
  await verifyAutomationChanges([...changes, ...changes], github);
  assert.deepEqual(calls, ['v4.0.4', 'v4.1.2']);
  await assert.rejects(verifyAutomationChanges([{ ...changes[0], afterDigest: '3'.repeat(40) }], github), /does not match/);
});

test('Renovate container updates retain the registry/repository and require matching version digests', async () => {
  const beforeDigest = `sha256:${'a'.repeat(64)}`, afterDigest = `sha256:${'b'.repeat(64)}`;
  const before = `          renovate-image: ghcr.io/renovatebot/renovate:44.264.1@${beforeDigest}\n`;
  const after = `          renovate-image: ghcr.io/renovatebot/renovate:44.265.0@${afterDigest}\n`;
  const file = '.github/workflows/renovate.yml';
  assert.equal(versionOnlyChange(file, before, after), true);
  for (const invalid of [after.replace('44.265.0', '45.0.0'), after.replace('ghcr.io', 'attacker.example'),
    after.replace('44.265.0', '44.264.1')]) assert.equal(versionOnlyChange(file, before, invalid), false);
  const fetcher = async url => url.includes('/token?')
    ? { ok: true, async json() { return { token: 'public-registry-test-token' }; } }
    : { ok: true, headers: { get() { return url.endsWith('/44.264.1') ? beforeDigest : afterDigest; } } };
  const changes = automationChanges(file, before, after);
  await verifyAutomationChanges(changes, {}, fetcher);
  await assert.rejects(verifyAutomationChanges([{ ...changes[0], afterDigest: `sha256:${'c'.repeat(64)}` }], {}, fetcher), /does not match/);
  await assert.rejects(verifyAutomationChanges(changes, {}, async () => ({ ok: false })), /authenticate/);
});

test('a verified Action patch/minor update receives approval on the successful CI commit', async () => {
  const file = '.github/workflows/toolchain.yml';
  const reviews = await exercise({ files: [{ filename: file, status: 'modified' }],
    contents: { [file]: { before: oldAction, after: newAction } },
    commits: { 'aquaproj/aqua-installer@v4.0.4': oldDigest, 'aquaproj/aqua-installer@v4.1.2': newDigest } });
  assert.equal(reviews.length, 1);
  assert.equal(reviews[0].commit_id, sha);
  await assert.rejects(exercise({ files: [{ filename: file, status: 'modified' }],
    contents: { [file]: { before: oldAction, after: newAction } },
    commits: { 'aquaproj/aqua-installer@v4.0.4': oldDigest, 'aquaproj/aqua-installer@v4.1.2': '3'.repeat(40) } }), /does not match/);
});

async function exerciseMerge({ mutatePr = () => {}, mutateChecks = () => {}, mutateReviews = () => {}, statuses = [], env = {} } = {}) {
  const calls = [];
  const pr = pullRequest(); mutatePr(pr);
  const checks = requiredChecks.map((name, id) => ({ id, name, app: { id: 15368 }, status: 'completed', conclusion: 'success' }));
  mutateChecks(checks);
  const reviews = [{ id: 1, user: { login: 'github-actions[bot]' }, state: 'APPROVED', commit_id: sha }];
  mutateReviews(reviews);
  const github = { rest: {
    pulls: {
      async get() { return { data: pr }; },
      listReviews() {},
      async merge(input) { calls.push(input); return { data: { merged: true } }; },
    },
    checks: { listForRef() {} },
    repos: { async getCombinedStatusForRef() { return { data: { statuses } }; } },
  }, async paginate(method) { return method === this.rest.pulls.listReviews ? reviews : checks; } };
  const values = { APPROVED_PR_NUMBER: '7', APPROVED_PR_SHA: sha, RENOVATE_BOT_LOGIN: bot, APP_SLUG: 'example-renovate', ...env };
  const previous = Object.fromEntries(Object.keys(values).map(key => [key, process.env[key]]));
  Object.assign(process.env, values);
  try {
    await require('../scripts/renovate-merge.cjs')({ github, core: { info() {} },
      context: { repo: { owner: 'example', repo: 'shared-toolchain' }, payload: { repository: { default_branch: 'main' } } } });
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  }
  return calls;
}

test('the authorized App merges only the approved SHA with no admin override', async () => {
  assert.deepEqual(await exerciseMerge(), [{ owner: 'example', repo: 'shared-toolchain', pull_number: 7, sha, merge_method: 'squash' }]);
});

test('the merge job rejects changed PR identity and invalid upstream approval output', async () => {
  for (const mutatePr of [pr => { pr.head.sha = 'c'.repeat(40); }, pr => { pr.user.login = 'another[bot]'; },
    pr => { pr.head.repo.full_name = 'attacker/fork'; }, pr => { pr.labels = []; }, pr => { pr.draft = true; }]) {
    assert.deepEqual(await exerciseMerge({ mutatePr }), []);
  }
  await assert.rejects(exerciseMerge({ env: { APP_SLUG: 'another-app' } }), /identity mismatch/);
  await assert.rejects(exerciseMerge({ env: { APPROVED_PR_SHA: 'invalid' } }), /Invalid/);
});

test('the merge job requires current approval and every real required CI', async () => {
  for (const mutateReviews of [reviews => { reviews[0].state = 'DISMISSED'; }, reviews => { reviews[0].commit_id = 'd'.repeat(40); },
    reviews => { reviews[0].user.login = 'attacker[bot]'; }]) assert.deepEqual(await exerciseMerge({ mutateReviews }), []);
  for (const mutateChecks of [checks => { checks.pop(); }, checks => { checks[0].app.id = 999; },
    checks => { checks[0].conclusion = 'failure'; }, checks => { checks.push({ ...checks[0], id: 100, conclusion: 'failure' }); }]) {
    assert.deepEqual(await exerciseMerge({ mutateChecks }), []);
  }
  assert.deepEqual(await exerciseMerge({ statuses: [{ state: 'pending', context: 'renovate/stability-days' }] }), []);
});
