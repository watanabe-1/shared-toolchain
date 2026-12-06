const allowedFiles = new Set(['aqua.yaml', '.aqua-version', 'aqua-checksums.json']);
const workflowFile = /^\.github\/workflows\/[^/]+\.ya?ml$/;

function allowedFile(file) {
  return allowedFiles.has(file) || file === '.github/renovate.json' || workflowFile.test(file);
}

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
  const pattern = /^((?:bun-|rust-)?v?)(\d+)\.(\d+)\.(\d+)$/;
  const oldVersion = pattern.exec(before);
  const newVersion = pattern.exec(after);
  if (!oldVersion || !newVersion || oldVersion[1] !== newVersion[1] || oldVersion[2] !== newVersion[2]) return false;
  const oldMinor = Number(oldVersion[3]), newMinor = Number(newVersion[3]);
  return newMinor > oldMinor || (newMinor === oldMinor && Number(newVersion[4]) >= Number(oldVersion[4]));
}

function automationChanges(file, before, after) {
  if (file !== '.github/renovate.json' && !workflowFile.test(file)) return null;
  const oldLines = before.replace(/\r\n/g, '\n').split('\n');
  const newLines = after.replace(/\r\n/g, '\n').split('\n');
  if (oldLines.length !== newLines.length) return null;
  const action = /^(\s*(?:-\s*)?uses:\s+)([\w.-]+\/[\w./-]+)@([a-f0-9]{40})(\s+#\s*)(v?\d+\.\d+\.\d+)(\s*)$/;
  const image = /^(\s*renovate-image: ghcr\.io\/renovatebot\/renovate:)(\d+\.\d+\.\d+)@(sha256:[a-f0-9]{64})(\s*)$/;
  const preset = /^(\s*"github>aquaproj\/aqua-renovate-config#)(v?\d+\.\d+\.\d+)(",?\s*)$/;
  const changes = [];
  for (let i = 0; i < oldLines.length; i++) {
    if (oldLines[i] === newLines[i]) continue;
    const oldAction = action.exec(oldLines[i]), newAction = action.exec(newLines[i]);
    if (workflowFile.test(file) && oldAction && newAction && oldAction[1] === newAction[1] &&
      oldAction[2] === newAction[2] && oldAction[4] === newAction[4] && oldAction[6] === newAction[6] &&
      oldAction[5] !== newAction[5] && nonMajorVersion(oldAction[5], newAction[5])) {
      changes.push({ kind: 'action', repository: oldAction[2].split('/').slice(0, 2).join('/'),
        beforeVersion: oldAction[5], afterVersion: newAction[5], beforeDigest: oldAction[3], afterDigest: newAction[3] });
      continue;
    }
    const oldImage = image.exec(oldLines[i]), newImage = image.exec(newLines[i]);
    if (workflowFile.test(file) && oldImage && newImage && oldImage[1] === newImage[1] && oldImage[4] === newImage[4] &&
      oldImage[2] !== newImage[2] && nonMajorVersion(oldImage[2], newImage[2])) {
      changes.push({ kind: 'image', beforeVersion: oldImage[2], afterVersion: newImage[2],
        beforeDigest: oldImage[3], afterDigest: newImage[3] });
      continue;
    }
    const oldPreset = preset.exec(oldLines[i]), newPreset = preset.exec(newLines[i]);
    if (file === '.github/renovate.json' && oldPreset && newPreset && oldPreset[1] === newPreset[1] && oldPreset[3] === newPreset[3] &&
      oldPreset[2] !== newPreset[2] && nonMajorVersion(oldPreset[2], newPreset[2])) {
      changes.push({ kind: 'preset', repository: 'aquaproj/aqua-renovate-config',
        beforeVersion: oldPreset[2], afterVersion: newPreset[2] });
      continue;
    }
    return null;
  }
  return changes.length ? changes : null;
}

function versionOnlyChange(file, before, after) {
  if (file === '.github/renovate.json' || workflowFile.test(file)) return automationChanges(file, before, after) !== null;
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

async function verifyAutomationChanges(changes, github, fetcher = globalThis.fetch, cache = new Map()) {
  for (const change of changes) {
    for (const side of ['before', 'after']) {
      const version = change[`${side}Version`];
      const digest = change[`${side}Digest`];
      const key = `${change.kind}:${change.repository ?? 'renovate-image'}:${version}`;
      if (!cache.has(key)) {
        if (change.kind === 'image') {
          // Fixed public registry and repository; no PR-supplied hosts or URLs.
          const auth = await fetcher('https://ghcr.io/token?service=ghcr.io&scope=repository:renovatebot/renovate:pull');
          if (!auth.ok) throw new Error('Could not authenticate to the public container registry');
          const { token } = await auth.json();
          if (!token) throw new Error('Missing registry token');
          const manifest = await fetcher(`https://ghcr.io/v2/renovatebot/renovate/manifests/${version}`, {
            headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.oci.image.index.v1+json, application/vnd.docker.distribution.manifest.list.v2+json' },
          });
          if (!manifest.ok) throw new Error('Could not verify Renovate image');
          cache.set(key, manifest.headers.get('docker-content-digest'));
        } else {
          const [owner, repo] = change.repository.split('/');
          const { data } = await github.rest.repos.getCommit({ owner, repo, ref: version });
          if (!/^[a-f0-9]{40}$/.test(data.sha)) throw new Error('Invalid upstream commit');
          cache.set(key, data.sha);
        }
      }
      if (digest && cache.get(key) !== digest) throw new Error('Pinned digest does not match the upstream version');
    }
  }
}

module.exports = async ({ github, context, core, fetch: fetcher = globalThis.fetch }) => {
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
  if (!files.length || files.some(file => !allowedFile(file.filename) || file.status !== 'modified')) {
    return core.info('PR includes changes requiring human review');
  }
  let versionChanged = false;
  const verificationCache = new Map();
  for (const file of files.filter(file => file.filename !== 'aqua-checksums.json')) {
    const read = async ref => {
      const { data } = await github.rest.repos.getContent({ ...request, path: file.filename, ref });
      if (data.type !== 'file' || data.encoding !== 'base64') throw new Error('Expected a regular text file');
      return Buffer.from(data.content, 'base64').toString('utf8');
    };
    const [before, after] = await Promise.all([read(pr.base.sha), read(pr.head.sha)]);
    if (!versionOnlyChange(file.filename, before, after)) return core.info('Change is not a patch/minor version update');
    await verifyAutomationChanges(automationChanges(file.filename, before, after) ?? [], github, fetcher, verificationCache);
    versionChanged = true;
  }
  if (!versionChanged) return core.info('No patch/minor version update');
  const { data: latest } = await github.rest.pulls.get({ ...request, pull_number });
  if (!eligible(latest, run, repository, context.payload.repository.default_branch, process.env.RENOVATE_BOT_LOGIN) || latest.base.sha !== pr.base.sha) {
    return core.info('PR changed during validation; wait for new CI');
  }
  // Bind approval to the exact commit that passed CI; never approve newer code.
  await github.rest.pulls.createReview({ ...request, pull_number, commit_id: pr.head.sha, event: 'APPROVE' });
  core.setOutput?.('pull_number', String(pull_number));
  core.setOutput?.('head_sha', pr.head.sha);
};
module.exports.eligible = eligible;
module.exports.nonMajorVersion = nonMajorVersion;
module.exports.versionOnlyChange = versionOnlyChange;
module.exports.automationChanges = automationChanges;
module.exports.verifyAutomationChanges = verifyAutomationChanges;
