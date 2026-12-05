import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { createContextObject, getVersionFromTag } from '../src/setup.js';

const inputs = {
  update_metadata_files: true,
  codemeta_json: true,
  citation_cff: false,
  zenodo_json: false,
  docs_compatibility_json: false,
  committer_name: '',
  committer_email: '',
  commit_message: 'chore: update ${file_name}',
  zenodo_deposition_id: '123',
  zenodo_sandbox: false,
};

const releaseContext = (tagName = 'v1.2.3') => ({
  payload: {
    repository: { full_name: 'owner/repo', default_branch: 'main' },
    release: { tag_name: tagName, assets: [] },
  },
});

describe('getVersionFromTag', () => {
  it('strips a leading v', () => {
    assert.equal(getVersionFromTag('v1.2.3'), '1.2.3');
  });

  it('keeps prerelease identifiers', () => {
    assert.equal(getVersionFromTag('v2.0.0-beta.1'), '2.0.0-beta.1');
  });

  it('returns a string when coercing a partial version', () => {
    assert.equal(getVersionFromTag('release-1.4'), '1.4.0');
  });

  it('falls back to the tag when there is no version', () => {
    assert.equal(getVersionFromTag('latest'), 'latest');
  });
});

describe('createContextObject', () => {
  it('builds the configuration from a release event', () => {
    const config = createContextObject(releaseContext(), inputs);

    assert.equal(config.repository, 'owner/repo');
    assert.equal(config.default_branch, 'main');
    assert.equal(config.tag_name, '1.2.3');
    assert.equal(config.zenodo_url, 'https://zenodo.org');
    assert.equal(config.original_zenodo_deposition_id, '123');
    assert.equal(config.custom_committer, false);
  });

  it('uses the sandbox URL when asked', () => {
    const config = createContextObject(releaseContext(), {
      ...inputs,
      zenodo_sandbox: true,
    });

    assert.equal(config.zenodo_url, 'https://sandbox.zenodo.org');
  });

  it('needs both a committer name and email for a custom committer', () => {
    const nameOnly = createContextObject(releaseContext(), {
      ...inputs,
      committer_name: 'bot',
    });
    const both = createContextObject(releaseContext(), {
      ...inputs,
      committer_name: 'bot',
      committer_email: 'bot@example.com',
    });

    assert.equal(nameOnly.custom_committer, false);
    assert.equal(both.custom_committer, true);
  });

  it('throws for events other than a release', () => {
    assert.throws(
      () =>
        createContextObject(
          { payload: { repository: releaseContext().payload.repository } },
          inputs,
        ),
      /does not contain a release/,
    );
  });
});
