/**
 * Run the action locally against a real repository and Zenodo deposition.
 *
 * Usage: pnpm dev  (reads variables from a .env file if one exists)
 *
 * Required environment variables:
 *   GITHUB_TOKEN          A token that can read and write the repository's contents
 *   ZENODO_TOKEN          A Zenodo (or Zenodo sandbox) token
 *   ZENODO_DEPOSITION_ID  The deposition to create a new version of
 *   DEV_REPOSITORY        The repository, as owner/name
 *   DEV_TAG               The release tag to simulate, e.g. v1.2.3
 *
 * Optional:
 *   DEV_DEFAULT_BRANCH    Defaults to main
 *   INPUT_ZENODO_SANDBOX  Defaults to true, so the real Zenodo is not touched
 *   INPUT_ZENODO_PUBLISH  Defaults to false
 *   INPUT_*               Any other action input, e.g. INPUT_CITATION_CFF=true
 *
 * Release assets are not simulated: the fake release has none.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const required = [
  'GITHUB_TOKEN',
  'ZENODO_TOKEN',
  'ZENODO_DEPOSITION_ID',
  'DEV_REPOSITORY',
  'DEV_TAG',
];
const missing = required.filter((name) => !process.env[name]);

if (missing.length > 0) {
  console.error(`Missing environment variables: ${missing.join(', ')}`);
  process.exit(1);
}

// Write a minimal `release` event payload where @actions/github expects it.
const eventPath = path.join(
  fs.mkdtempSync(path.join(os.tmpdir(), 'upload-to-zenodo-dev-')),
  'event.json',
);

fs.writeFileSync(
  eventPath,
  JSON.stringify({
    repository: {
      full_name: process.env.DEV_REPOSITORY,
      default_branch: process.env.DEV_DEFAULT_BRANCH || 'main',
    },
    release: { tag_name: process.env.DEV_TAG, assets: [] },
  }),
);

// The runner passes inputs as INPUT_<NAME> environment variables. Defaults
// mirror action.yml, except that the sandbox is on by default here.
const defaults = {
  INPUT_GITHUB_TOKEN: process.env.GITHUB_TOKEN,
  INPUT_ZENODO_TOKEN: process.env.ZENODO_TOKEN,
  INPUT_ZENODO_DEPOSITION_ID: process.env.ZENODO_DEPOSITION_ID,
  INPUT_ZENODO_PUBLISH: 'false',
  INPUT_ZENODO_SANDBOX: 'true',
  INPUT_COMMIT_MESSAGE: 'chore: update ${file_name} for Zenodo release',
  INPUT_UPDATE_METADATA_FILES: 'true',
  INPUT_CODEMETA_JSON: 'false',
  INPUT_CITATION_CFF: 'false',
  INPUT_ZENODO_JSON: 'false',
  INPUT_DOCS_COMPATIBILITY_JSON: 'false',
};

for (const [name, value] of Object.entries(defaults)) {
  process.env[name] ??= value;
}

process.env.GITHUB_EVENT_PATH = eventPath;
process.env.GITHUB_EVENT_NAME = 'release';

// Imported after the environment is set, because @actions/github reads the
// event payload when it is first loaded.
const { run } = await import('../src/main.js');
await run();
