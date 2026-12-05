/**
 * Updates the version, DOI and dates in the repository's metadata files.
 */
import * as core from '@actions/core';
import fs from 'node:fs';
import path from 'node:path';
import * as yaml from 'js-yaml';

import { uploadFileToGitHub } from './github-functions.js';

/**
 * Today's date as `YYYY-MM-DD` (UTC), the format used by codemeta,
 * CITATION.cff and Zenodo.
 *
 * @returns {string}
 */
const today = () => new Date().toISOString().slice(0, 10);

/**
 * List the metadata files the user enabled in the action inputs.
 *
 * @param {object} config - The configuration object
 * @returns {string[]} File names, relative to the repository root
 */
export const getMetadataFileNames = (config) => {
  const fileNames = [];

  if (config.codemeta_json) fileNames.push('codemeta.json');
  if (config.citation_cff) fileNames.push('CITATION.cff');
  if (config.zenodo_json) fileNames.push('.zenodo.json');
  if (config.docs_compatibility_json) fileNames.push('docs.compatibility.json');

  return fileNames;
};

/**
 * Read a JSON file.
 *
 * @param {string} filePath
 * @returns {Promise<any>}
 */
const readJSON = async (filePath) =>
  JSON.parse(await fs.promises.readFile(filePath, 'utf8'));

/**
 * Write a value to a JSON file with two-space indentation.
 *
 * @param {string} filePath
 * @param {unknown} value
 * @returns {Promise<void>}
 */
const writeJSON = (filePath, value) =>
  fs.promises.writeFile(
    filePath,
    `${JSON.stringify(value, null, 2)}\n`,
    'utf8',
  );

/**
 * Update codemeta.json or .zenodo.json.
 *
 * - Both: `version`
 * - codemeta.json: `identifier` (the new DOI) and `dateModified`
 * - .zenodo.json: `publication_date`
 *
 * @param {object} config - The configuration object (needs `tag_name` and `doi`)
 * @param {string} filePath - The path to the file
 * @param {string} fileName - Either `codemeta.json` or `.zenodo.json`
 * @returns {Promise<void>}
 */
export const updateJSON = async (config, filePath, fileName) => {
  core.info(`Updating ${filePath}`);

  const json = await readJSON(filePath);

  json.version = config.tag_name;

  if (fileName === 'codemeta.json') {
    json.identifier = config.doi;
    json.dateModified = today();
  }

  if (fileName === '.zenodo.json') {
    json.publication_date = today();
  }

  await writeJSON(filePath, json);
};

/**
 * Add an entry to docs.compatibility.json, a file used by versioned
 * Docusaurus sites to map docs versions to app versions.
 *
 * The new entry maps the release version (`docsVersion`) to the first
 * entry of versions.json (`appVersion`), which Docusaurus keeps newest first.
 *
 * @param {object} config - The configuration object
 * @param {string} filePath - The path to docs.compatibility.json
 * @param {string} versionsFilePath - The path to versions.json
 * @returns {Promise<void>}
 */
export const updateDocsCompatibility = async (
  config,
  filePath,
  versionsFilePath,
) => {
  core.info(`Updating ${filePath}`);

  const entries = await readJSON(filePath);
  const versions = await readJSON(versionsFilePath);

  entries.push({ docsVersion: config.tag_name, appVersion: versions[0] });

  await writeJSON(filePath, entries);
};

/**
 * Update CITATION.cff: `version`, `date-released` and the DOI identifier.
 *
 * The Zenodo DOI is assumed to be the first entry of `identifiers`. If there
 * are no identifiers, a DOI identifier is added.
 *
 * @param {object} config - The configuration object (needs `tag_name` and `doi`)
 * @param {string} filePath - The path to CITATION.cff
 * @returns {Promise<void>}
 */
export const updateYAML = async (config, filePath) => {
  core.info(`Updating ${filePath}`);

  const citation = yaml.load(await fs.promises.readFile(filePath, 'utf8'));

  citation.version = config.tag_name;
  citation['date-released'] = today();

  if (Array.isArray(citation.identifiers) && citation.identifiers.length > 0) {
    citation.identifiers[0].value = config.doi;
  } else {
    citation.identifiers = [
      {
        description: "DOI for this application's record on Zenodo",
        type: 'doi',
        value: config.doi,
      },
    ];
  }

  await fs.promises.writeFile(filePath, yaml.dump(citation), 'utf8');
};

/**
 * Update every enabled metadata file in the metadata folder.
 *
 * @param {object} config - The configuration object
 * @param {string} metadataFolderPath - The folder holding the downloaded files
 * @returns {Promise<void>}
 */
export const updateMetadataFiles = async (config, metadataFolderPath) => {
  for (const fileName of getMetadataFileNames(config)) {
    const filePath = path.join(metadataFolderPath, fileName);

    try {
      if (fileName === 'CITATION.cff') {
        await updateYAML(config, filePath);
      } else if (fileName === 'docs.compatibility.json') {
        await updateDocsCompatibility(
          config,
          filePath,
          path.join(metadataFolderPath, 'versions.json'),
        );
      } else {
        await updateJSON(config, filePath, fileName);
      }
    } catch (error) {
      throw new Error(`Could not update ${fileName}. ${error.message}`, {
        cause: error,
      });
    }
  }
};

/**
 * Commit every enabled metadata file back to the repository.
 * Each file is a separate commit, because the Contents API commits one file
 * at a time.
 *
 * @param {string} token - The GitHub token
 * @param {object} config - The configuration object
 * @param {string} metadataFolderPath - The folder holding the updated files
 * @returns {Promise<void>}
 */
export const uploadMetadataFilesToGitHub = async (
  token,
  config,
  metadataFolderPath,
) => {
  for (const fileName of getMetadataFileNames(config)) {
    await uploadFileToGitHub(
      token,
      config,
      fileName,
      path.join(metadataFolderPath, fileName),
    );
  }
};
