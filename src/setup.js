/**
 * Builds the action's configuration and prepares the local working folders.
 */
import * as core from '@actions/core';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import semver from 'semver';

import {
  getAssetFromGithubRelease,
  getFileFromGitHubRepository,
} from './github-functions.js';
import { getMetadataFileNames } from './metadata.js';

/**
 * Turn a release tag into a version string.
 *
 * `v1.2.3` becomes `1.2.3`. A tag with a version inside it (`release-1.2`)
 * is coerced to `1.2.0`. A tag with no version is returned unchanged.
 *
 * @param {string} tagName - The release tag name
 * @returns {string} The version to write into the metadata files
 */
export const getVersionFromTag = (tagName) => {
  if (semver.valid(tagName, { loose: true })) {
    return semver.clean(tagName, { loose: true });
  }

  const coerced = semver.coerce(tagName);

  if (coerced) {
    return coerced.version;
  }

  core.warning(
    `The tag name "${tagName}" does not contain a semver version. Using the tag name as the version.`,
  );

  return tagName;
};

/**
 * Create the configuration object used by every later step.
 *
 * @param {object} context - The `github.context` of the release event
 * @param {object} inputs - The parsed action inputs
 * @param {boolean} inputs.update_metadata_files - Whether to update and commit the metadata files
 * @param {boolean} inputs.codemeta_json - Whether the repository has a codemeta.json file
 * @param {boolean} inputs.citation_cff - Whether the repository has a CITATION.cff file
 * @param {boolean} inputs.zenodo_json - Whether the repository has a .zenodo.json file
 * @param {boolean} inputs.docs_compatibility_json - Whether the repository has a docs.compatibility.json file
 * @param {string} inputs.committer_name - The name of a custom committer
 * @param {string} inputs.committer_email - The email of a custom committer
 * @param {string} inputs.commit_message - The commit message template
 * @param {string} inputs.zenodo_deposition_id - The Zenodo deposition ID
 * @param {boolean} inputs.zenodo_sandbox - Whether to use the Zenodo sandbox
 * @returns {object} The configuration object
 */
export const createContextObject = (context, inputs) => {
  const { repository, release } = context.payload;

  // This action only makes sense for `release` events.
  if (!repository?.full_name || !repository?.default_branch) {
    throw new Error(
      'The event payload does not contain the repository name and default branch.',
    );
  }

  if (!release?.tag_name || !Array.isArray(release.assets)) {
    throw new Error(
      'The event payload does not contain a release. Run this action on the `release` event.',
    );
  }

  // The GitHub API needs both a name and an email for a custom committer.
  const custom_committer = Boolean(
    inputs.committer_name && inputs.committer_email,
  );

  if (!custom_committer && (inputs.committer_name || inputs.committer_email)) {
    core.warning(
      'Both committer_name and committer_email are needed for a custom committer. Using the default committer.',
    );
  }

  return {
    repository: repository.full_name,
    default_branch: repository.default_branch,
    assets: release.assets,
    tag_name: getVersionFromTag(release.tag_name),

    update_metadata_files: inputs.update_metadata_files,
    codemeta_json: inputs.codemeta_json,
    citation_cff: inputs.citation_cff,
    zenodo_json: inputs.zenodo_json,
    docs_compatibility_json: inputs.docs_compatibility_json,

    custom_committer,
    committer_name: inputs.committer_name,
    committer_email: inputs.committer_email,
    commit_message: inputs.commit_message,

    original_zenodo_deposition_id: inputs.zenodo_deposition_id,
    zenodo_url: inputs.zenodo_sandbox
      ? 'https://sandbox.zenodo.org'
      : 'https://zenodo.org',
  };
};

/**
 * Create the working folders for the metadata files and release assets.
 *
 * They are created under the runner's temp directory so they never mix with
 * a repository checked out in the workspace.
 *
 * @returns {Promise<{ metadataFolderPath: string, releaseAssetsFolderPath: string }>}
 */
export const setupFolderEnvironment = async () => {
  const root = await fs.promises.mkdtemp(
    path.join(process.env.RUNNER_TEMP || os.tmpdir(), 'upload-to-zenodo-'),
  );

  const metadataFolderPath = path.join(root, 'metadata');
  const releaseAssetsFolderPath = path.join(root, 'release-assets');

  await fs.promises.mkdir(metadataFolderPath, { recursive: true });
  await fs.promises.mkdir(releaseAssetsFolderPath, { recursive: true });

  return { metadataFolderPath, releaseAssetsFolderPath };
};

/**
 * Download the selected metadata files from the repository.
 *
 * @param {object} config - The configuration object
 * @param {string} token - The GitHub token
 * @param {string} metadataFolderPath - The folder to save the files to
 * @returns {Promise<void>}
 */
export const downloadMetadataFiles = async (
  config,
  token,
  metadataFolderPath,
) => {
  const fileNames = getMetadataFileNames(config);

  // versions.json is read (never written) to fill in docs.compatibility.json.
  if (config.docs_compatibility_json) {
    fileNames.push('versions.json');
  }

  for (const fileName of fileNames) {
    try {
      await getFileFromGitHubRepository(
        token,
        config.repository,
        fileName,
        path.join(metadataFolderPath, fileName),
      );
    } catch (error) {
      throw new Error(`Could not download ${fileName}. ${error.message}`, {
        cause: error,
      });
    }
  }
};

/**
 * Download every asset attached to the release.
 *
 * @param {object} config - The configuration object
 * @param {string} releaseAssetsFolderPath - The folder to save the assets to
 * @returns {Promise<void>}
 */
export const downloadReleaseAssets = async (
  config,
  releaseAssetsFolderPath,
) => {
  for (const asset of config.assets) {
    try {
      await getAssetFromGithubRelease(
        asset.browser_download_url,
        asset.name,
        path.join(releaseAssetsFolderPath, asset.name),
      );
    } catch (error) {
      throw new Error(
        `Could not download release asset ${asset.name}. ${error.message}`,
        { cause: error },
      );
    }
  }
};
