/**
 * The action's workflow, run on a `release` event:
 *
 * 1. Download the selected metadata files and the release assets.
 * 2. Create a new draft version of the Zenodo deposition (this reserves the DOI).
 * 3. Update the metadata files with the new version and DOI, and commit them.
 * 4. Upload a zipball of the default branch and the release assets to the draft.
 * 5. Copy .zenodo.json into the draft's metadata, then publish if asked.
 *
 * If a step fails after the draft is created, the draft is deleted so the
 * next run can create a new one.
 */
import * as core from '@actions/core';
import * as github from '@actions/github';
import fs from 'node:fs';
import path from 'node:path';

import { getGithubRepoZipball } from './github-functions.js';
import {
  updateMetadataFiles,
  uploadMetadataFilesToGitHub,
} from './metadata.js';
import {
  createContextObject,
  downloadMetadataFiles,
  downloadReleaseAssets,
  setupFolderEnvironment,
} from './setup.js';
import {
  createNewZenodoDepositionVersion,
  deleteZenodoDeposition,
  getZenodoDeposition,
  publishZenodoDeposition,
  removeFileFromZenodoDeposition,
  updateZenodoMetadata,
  uploadFileToZenodo,
} from './zenodo.js';

/**
 * Read and validate the action inputs defined in action.yml.
 *
 * @returns {object} The parsed inputs
 */
export const getInputs = () => ({
  github_token: core.getInput('github_token', { required: true }),
  zenodo_token: core.getInput('zenodo_token', { required: true }),
  zenodo_deposition_id: core.getInput('zenodo_deposition_id', {
    required: true,
  }),
  zenodo_publish: core.getBooleanInput('zenodo_publish'),
  zenodo_sandbox: core.getBooleanInput('zenodo_sandbox'),

  committer_name: core.getInput('committer_name'),
  committer_email: core.getInput('committer_email'),
  commit_message: core.getInput('commit_message'),

  update_metadata_files: core.getBooleanInput('update_metadata_files'),
  codemeta_json: core.getBooleanInput('codemeta_json'),
  citation_cff: core.getBooleanInput('citation_cff'),
  zenodo_json: core.getBooleanInput('zenodo_json'),
  docs_compatibility_json: core.getBooleanInput('docs_compatibility_json'),
});

/**
 * Run the action.
 *
 * @returns {Promise<void>}
 */
export const run = async () => {
  // Set after the Zenodo draft is created, so it can be removed on failure.
  let draftDepositionId;
  let config;
  let zenodoToken;

  try {
    const inputs = getInputs();
    const githubToken = inputs.github_token;
    zenodoToken = inputs.zenodo_token;

    config = createContextObject(github.context, inputs);

    core.info(`Releasing ${config.repository} version ${config.tag_name}`);

    const { metadataFolderPath, releaseAssetsFolderPath } =
      await setupFolderEnvironment();

    await core.group('Download metadata files and release assets', async () => {
      await downloadMetadataFiles(config, githubToken, metadataFolderPath);
      await downloadReleaseAssets(config, releaseAssetsFolderPath);
    });

    const deposition = await core.group(
      'Create a new Zenodo draft version',
      async () => {
        draftDepositionId = await createNewZenodoDepositionVersion(
          config,
          zenodoToken,
        );

        const draft = await getZenodoDeposition(
          config,
          draftDepositionId,
          zenodoToken,
        );

        // The new version starts with the previous version's files. Remove
        // them so the draft only contains this release's files.
        for (const file of draft.files ?? []) {
          core.info(`Removing ${file.filename} from the draft`);

          await removeFileFromZenodoDeposition(
            config,
            draftDepositionId,
            file.id,
            zenodoToken,
          );
        }

        return draft;
      },
    );

    // The draft's DOI is reserved now, so it can go into the metadata files.
    config.doi = deposition.doi_url;

    if (config.update_metadata_files) {
      await core.group('Update metadata files', async () => {
        await updateMetadataFiles(config, metadataFolderPath);
        await uploadMetadataFilesToGitHub(
          githubToken,
          config,
          metadataFolderPath,
        );
      });
    }

    await core.group('Upload files to Zenodo', async () => {
      // Downloaded after the commit above so the archive has the new metadata.
      await getGithubRepoZipball(githubToken, config, releaseAssetsFolderPath);

      const fileNames = await fs.promises.readdir(releaseAssetsFolderPath);

      for (const fileName of fileNames) {
        await uploadFileToZenodo(
          zenodoToken,
          deposition.links.bucket,
          fileName,
          path.join(releaseAssetsFolderPath, fileName),
        );
      }
    });

    if (config.zenodo_json) {
      await updateZenodoMetadata(
        config,
        draftDepositionId,
        path.join(metadataFolderPath, '.zenodo.json'),
        zenodoToken,
      );
    }

    if (inputs.zenodo_publish) {
      await publishZenodoDeposition(config, draftDepositionId, zenodoToken);
    } else {
      core.info(
        `The draft was not published. Review and publish it on Zenodo: ${deposition.links.html}`,
      );
    }

    // From here on the draft must be kept, even if a later step fails.
    draftDepositionId = undefined;

    core.setOutput('doi', config.doi);
    core.setOutput('version', config.tag_name);

    core.info(`Version: ${config.tag_name}`);
    core.info(`DOI: ${config.doi}`);
  } catch (error) {
    core.setFailed(error instanceof Error ? error.message : String(error));

    if (draftDepositionId) {
      try {
        await deleteZenodoDeposition(config, draftDepositionId, zenodoToken);
      } catch (cleanupError) {
        core.warning(
          `Could not delete the Zenodo draft ${draftDepositionId}. Delete it on Zenodo before running the action again. ${cleanupError.message}`,
        );
      }
    }
  }
};
