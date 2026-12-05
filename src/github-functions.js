/**
 * Helpers for the GitHub REST API.
 *
 * The Contents API is used instead of a git checkout so the action can run
 * without `actions/checkout` and still commit the updated metadata files.
 */
import * as core from '@actions/core';
import fs from 'node:fs';
import path from 'node:path';

import { HttpError, downloadToFile, requestJSON } from './http.js';

const GITHUB_API_URL = process.env.GITHUB_API_URL || 'https://api.github.com';

/**
 * Build the standard headers for GitHub REST API requests.
 *
 * @param {string} token - The GitHub access token
 * @returns {Record<string, string>}
 */
const githubHeaders = (token) => ({
  Accept: 'application/vnd.github+json',
  Authorization: `Bearer ${token}`,
  'X-GitHub-Api-Version': '2022-11-28',
});

/**
 * Build the Contents API URL for a file in a repository.
 *
 * @param {string} repo - The repository in `owner/name` form
 * @param {string} fileName - The path of the file in the repository
 * @returns {string}
 */
const contentsUrl = (repo, fileName) =>
  `${GITHUB_API_URL}/repos/${repo}/contents/${encodeURI(fileName)}`;

/**
 * Download a file from the default branch of a GitHub repository.
 *
 * @param {string} token - The GitHub access token
 * @param {string} repo - The repository in `owner/name` form
 * @param {string} fileName - The path of the file in the repository
 * @param {string} filePath - Where to save the file locally
 * @returns {Promise<void>}
 */
export const getFileFromGitHubRepository = async (
  token,
  repo,
  fileName,
  filePath,
) => {
  const url = contentsUrl(repo, fileName);

  core.info(`Downloading ${fileName} from ${url}`);

  const data = await requestJSON(url, { headers: githubHeaders(token) });

  // The Contents API returns the file base64 encoded.
  await fs.promises.writeFile(filePath, Buffer.from(data.content, 'base64'));

  core.info(`Wrote ${fileName} to ${filePath}`);
};

/**
 * Download a release asset.
 *
 * @param {string} url - The asset's `browser_download_url`
 * @param {string} fileName - The name of the asset (used for logging)
 * @param {string} filePath - Where to save the file locally
 * @returns {Promise<void>}
 */
export const getAssetFromGithubRelease = async (url, fileName, filePath) => {
  core.info(`Downloading ${fileName} from ${url}`);

  await downloadToFile(url, filePath);

  core.info(`Wrote ${fileName} to ${filePath}`);
};

/**
 * Get the blob SHA of a file in a repository.
 * The SHA is required by the Contents API to overwrite an existing file.
 *
 * @param {string} token - The GitHub access token
 * @param {string} repo - The repository in `owner/name` form
 * @param {string} fileName - The path of the file in the repository
 * @returns {Promise<string | undefined>} The SHA, or `undefined` if the file does not exist yet
 */
const getFileSHA = async (token, repo, fileName) => {
  try {
    const data = await requestJSON(contentsUrl(repo, fileName), {
      headers: githubHeaders(token),
    });

    return data?.sha;
  } catch (error) {
    // A missing file is fine: it will be created instead of updated.
    if (error instanceof HttpError && error.status === 404) {
      return undefined;
    }

    throw error;
  }
};

/**
 * Commit a local file to the default branch of the repository.
 *
 * @param {string} token - The GitHub access token
 * @param {object} config - The context object from `createContextObject`
 * @param {string} fileName - The path of the file in the repository
 * @param {string} filePath - The path of the local file to upload
 * @returns {Promise<void>}
 */
export const uploadFileToGitHub = async (token, config, fileName, filePath) => {
  const content = await fs.promises.readFile(filePath, { encoding: 'base64' });

  const sha = await getFileSHA(token, config.repository, fileName);
  core.info(`Current SHA for ${fileName}: ${sha ?? '(new file)'}`);

  const payload = {
    // Support the `${file_name}` placeholder in the commit message template.
    message: config.commit_message.replaceAll('${file_name}', fileName),
    content,
  };

  if (sha) {
    payload.sha = sha;
  }

  if (config.custom_committer) {
    payload.committer = {
      name: config.committer_name,
      email: config.committer_email,
    };
  }

  await requestJSON(contentsUrl(config.repository, fileName), {
    method: 'PUT',
    headers: githubHeaders(token),
    json: payload,
  });

  core.info(`Committed ${fileName} to ${config.repository}`);
};

/**
 * Download a zipball of the repository's default branch.
 *
 * The default branch is used (rather than the release tag) on purpose: it
 * includes the metadata files this action just committed, so the archive on
 * Zenodo carries the new version and DOI.
 *
 * @param {string} token - The GitHub access token
 * @param {object} config - The context object from `createContextObject`
 * @param {string} releaseAssetsFolderPath - The folder to save the zipball to
 * @returns {Promise<void>}
 */
export const getGithubRepoZipball = async (
  token,
  config,
  releaseAssetsFolderPath,
) => {
  const repoName = config.repository.split('/')[1];

  const zipFileName = `${repoName}-${config.tag_name}.zip`;
  const zipFilePath = path.join(releaseAssetsFolderPath, zipFileName);

  const url = `${GITHUB_API_URL}/repos/${config.repository}/zipball/${encodeURIComponent(config.default_branch)}`;

  core.info(`Downloading ${zipFileName} from ${url}`);

  // The token makes this work for private repositories too. fetch drops the
  // Authorization header when GitHub redirects to codeload.github.com.
  await downloadToFile(url, zipFilePath, githubHeaders(token));

  core.info(`Wrote source code zipball to ${zipFilePath}`);
};
