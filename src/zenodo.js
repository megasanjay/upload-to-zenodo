/**
 * Helpers for the Zenodo deposit REST API.
 * https://developers.zenodo.org/#depositions
 *
 * The token is sent in the Authorization header rather than the query
 * string so it cannot leak into logs or error messages.
 */
import * as core from '@actions/core';
import fs from 'node:fs';

import { requestJSON, uploadFile } from './http.js';

/**
 * @param {string} token - The Zenodo access token
 * @returns {Record<string, string>}
 */
const zenodoHeaders = (token) => ({ Authorization: `Bearer ${token}` });

/**
 * @param {object} context - The context object from `createContextObject`
 * @param {string | number} depositionId - The Zenodo deposition ID
 * @returns {string} The base URL for the deposition
 */
const depositionUrl = (context, depositionId) =>
  `${context.zenodo_url}/api/deposit/depositions/${depositionId}`;

/**
 * Create a new draft version of the deposition given in the action inputs.
 *
 * @param {object} context - The context object
 * @param {string} token - The Zenodo access token
 * @returns {Promise<string>} The ID of the new draft deposition
 */
export const createNewZenodoDepositionVersion = async (context, token) => {
  const data = await requestJSON(
    `${depositionUrl(context, context.original_zenodo_deposition_id)}/actions/newversion`,
    { method: 'POST', headers: zenodoHeaders(token) },
  );

  // The new draft's ID is the last path segment of `links.latest_draft`.
  const newDepositionId = data.links.latest_draft.split('/').pop();

  core.info(`Created new Zenodo draft deposition ${newDepositionId}`);

  return newDepositionId;
};

/**
 * Get a deposition's data.
 *
 * @param {object} context - The context object
 * @param {string} depositionId - The Zenodo deposition ID
 * @param {string} token - The Zenodo access token
 * @returns {Promise<object>} The Zenodo deposition
 */
export const getZenodoDeposition = async (context, depositionId, token) => {
  const deposition = await requestJSON(depositionUrl(context, depositionId), {
    headers: zenodoHeaders(token),
  });

  core.info(`Fetched Zenodo deposition ${depositionId}`);

  return deposition;
};

/**
 * Delete an unpublished deposition.
 * Used to clean up the draft when a later step fails.
 *
 * @param {object} context - The context object
 * @param {string} depositionId - The Zenodo deposition ID
 * @param {string} token - The Zenodo access token
 * @returns {Promise<void>}
 */
export const deleteZenodoDeposition = async (context, depositionId, token) => {
  core.info(`Deleting Zenodo draft deposition ${depositionId}`);

  await requestJSON(depositionUrl(context, depositionId), {
    method: 'DELETE',
    headers: zenodoHeaders(token),
  });
};

/**
 * Upload a file to a deposition's bucket.
 *
 * @param {string} token - The Zenodo access token
 * @param {string} bucketUrl - The deposition's `links.bucket` URL
 * @param {string} fileName - The name to give the file on Zenodo
 * @param {string} filePath - The path of the local file to upload
 * @returns {Promise<void>}
 */
export const uploadFileToZenodo = async (
  token,
  bucketUrl,
  fileName,
  filePath,
) => {
  const url = `${bucketUrl}/${encodeURIComponent(fileName)}`;

  core.info(`Uploading ${filePath} to ${url}`);

  await uploadFile(url, filePath, zenodoHeaders(token));

  core.info(`Uploaded ${fileName} to Zenodo`);
};

/**
 * Remove a file from a draft deposition.
 * A new version starts with the previous version's files, which are removed
 * so the draft only contains the files from this release.
 *
 * @param {object} context - The context object
 * @param {string} depositionId - The Zenodo deposition ID
 * @param {string} fileId - The Zenodo file ID
 * @param {string} token - The Zenodo access token
 * @returns {Promise<void>}
 */
export const removeFileFromZenodoDeposition = async (
  context,
  depositionId,
  fileId,
  token,
) => {
  await requestJSON(`${depositionUrl(context, depositionId)}/files/${fileId}`, {
    method: 'DELETE',
    headers: zenodoHeaders(token),
  });
};

/**
 * Replace a deposition's metadata with the contents of a `.zenodo.json` file.
 *
 * @param {object} context - The context object
 * @param {string} depositionId - The Zenodo deposition ID
 * @param {string} metadataFilePath - The path to the `.zenodo.json` file
 * @param {string} token - The Zenodo access token
 * @returns {Promise<void>}
 */
export const updateZenodoMetadata = async (
  context,
  depositionId,
  metadataFilePath,
  token,
) => {
  core.info('Updating Zenodo metadata');

  const metadata = JSON.parse(
    await fs.promises.readFile(metadataFilePath, 'utf8'),
  );

  await requestJSON(depositionUrl(context, depositionId), {
    method: 'PUT',
    headers: zenodoHeaders(token),
    json: { metadata },
  });

  core.info('Updated Zenodo metadata');
};

/**
 * Publish a deposition. This cannot be undone: published files on Zenodo
 * cannot be changed.
 *
 * @param {object} context - The context object
 * @param {string} depositionId - The Zenodo deposition ID
 * @param {string} token - The Zenodo access token
 * @returns {Promise<void>}
 */
export const publishZenodoDeposition = async (context, depositionId, token) => {
  await requestJSON(`${depositionUrl(context, depositionId)}/actions/publish`, {
    method: 'POST',
    headers: zenodoHeaders(token),
  });

  core.info(`Published Zenodo deposition ${depositionId}`);
};
