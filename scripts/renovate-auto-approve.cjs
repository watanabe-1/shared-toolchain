const allowedFiles = new Set(['aqua.yaml', '.aqua-version', 'aqua-checksums.json']);

function eligible(pr, run, repository, defaultBranch, botLogin) {
  return Boolean(botLogin && botLogin.endsWith('[bot]') &&
    run.path === '.github/workflows/toolchain.yml' && run.event === 'pull_request' && run.conclusion === 'success' &&
    run.head_repository?.full_name === repository &&
    pr.state === 'open' && !pr.draft && !pr.merged &&
    pr.user?.login === botLogin && pr.user?.type === 'Bot' &&
    pr.head?.repo?.full_name === repository && pr.base?.repo?.full_name === repository &&
    pr.base.ref === defaultBranch && pr.head.ref.startsWith('renovate/') &&
    pr.head.sha === run.head_sha && pr.labels.some(label => label.name === 'renovate-automerge'));
}

function nonMajorVersion(before, after) {
  const pattern = /^((?:bun-|rust-)?v)(\d+)\.(\d+)\.(\d+)$/;
  const oldVersion = pattern.exec(before);
  const newVersion = pattern.exec(after);
  if (!oldVersion || !newVersion || oldVersion[1] !== newVersion[1] || oldVersion[2] !== newVersion[2]) return false;
  const oldMinor = Number(oldVersion[3]), newMinor = Number(newVersion[3]);
  return newMinor > oldMinor || (newMinor === oldMinor && Number(newVersion[4]) >= Number(oldVersion[4]));
}

function versionOnlyChange(file, before, after) {
  if (file === '.aqua-version') return before.trim() !== after.trim() && nonMajorVersion(before.trim(), after.trim());
  if (file !== 'aqua.yaml') return false;
  const oldLines = before.replace(/\r\n/g, '\n').split('\n');
  const newLines = after.replace(/\r\n/g, '\n').split('\n');
  if (oldLines.length !== newLines.length || before === after) return false;
  const pattern = /^(\s+(?:- name: [\w./-]+@|ref: ))((?:bun-|rust-)?v\d+\.\d+\.\d+)(\s*(?:#.*)?)$/;
  return oldLines.every((line, index) => {
    if (line === newLines[index]) return true;
    const oldMatch = pattern.exec(line), newMatch = pattern.exec(newLines[index]);
    return oldMatch && newMatch && oldMatch[1] === newMatch[1] && oldMatch[3] === newMatch[3] && nonMajorVersion(oldMatch[2], newMatch[2]);
  });
}

module.exports = async ({ github, context, core }) => {
  const request = context.repo;
  const run = context.payload.workflow_run;
  const repository = `${request.owner}/${request.repo}`;
  const candidates = await github.paginate(github.rest.pulls.list, {
    ...request, state: 'open', head: `${request.owner}:${run.head_branch}`, per_page: 100,
  });
  if (candidates.length !== 1) return core.info('No unique open PR for this workflow run');
  const pull_number = candidates[0].number;
  const { data: pr } = await github.rest.pulls.get({ ...request, pull_number });
  if (!eligible(pr, run, repository, context.payload.repository.default_branch, process.env.RENOVATE_BOT_LOGIN)) {
    return core.info('PR does not meet automatic approval requirements');
  }
  const files = await github.paginate(github.rest.pulls.listFiles, { ...request, pull_number, per_page: 100 });
  if (!files.length || files.some(file => !allowedFiles.has(file.filename) || file.status !== 'modified')) {
    return core.info('PR includes changes requiring human review');
  }
  let versionChanged = false;
  for (const file of files.filter(file => file.filename !== 'aqua-checksums.json')) {
    const read = async ref => {
      const { data } = await github.rest.repos.getContent({ ...request, path: file.filename, ref });
      if (data.type !== 'file' || data.encoding !== 'base64') throw new Error('Expected a regular text file');
      return Buffer.from(data.content, 'base64').toString('utf8');
    };
    const [before, after] = await Promise.all([read(pr.base.sha), read(pr.head.sha)]);
    if (!versionOnlyChange(file.filename, before, after)) return core.info('Change is not a patch/minor version update');
    versionChanged = true;
  }
  if (!versionChanged) return core.info('No tool/registry/aqua version update');
  const { data: latest } = await github.rest.pulls.get({ ...request, pull_number });
  if (!eligible(latest, run, repository, context.payload.repository.default_branch, process.env.RENOVATE_BOT_LOGIN) || latest.base.sha !== pr.base.sha) {
    return core.info('PR changed during validation; wait for new CI');
  }
  // Bind approval to the exact commit that passed CI; never approve newer code.
  await github.rest.pulls.createReview({ ...request, pull_number, commit_id: pr.head.sha, event: 'APPROVE' });
};
module.exports.eligible = eligible;
module.exports.nonMajorVersion = nonMajorVersion;
module.exports.versionOnlyChange = versionOnlyChange;
