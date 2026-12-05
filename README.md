# Upload a GitHub release to Zenodo

This is a Github action to update your `codemeta.json`, `CITATION.cff`, and `.zenodo.json` files with the release information and then upload your release to Zenodo.

This action uses the **tag name** of the release to update the `version` field in the metadata files. Be sure to use the correct tag name. Within your tag name, a valid `semver` version should be present.

When updated metadata files are added to your repository, the action will automatically send the new metadata files in its release. This will also mean that your GitHub release will not contain the updated metadata files. To avoid this, you can set the `update_metadata_files` option to `false` and add a `.zenodo.json` file.

Remember to remove the webhook from your repository before using this action. Otherwise, you will have two releases on Zenodo for every release on GitHub.

Currently, the following files and fields will be updated:

    * `codemeta.json`:
        * `version`: The release version
        * `identifier`: The release identifier (Zenodo version specific doi)
        * `dateModified`: Today's date

    * `CITATION.cff`:
        * `version`: The release version
        * `identifiers`: The release identifier (Zenodo version specific doi).
        This action assumes your old zenodo doi is the first item in the list.
        * `date-released`: Today's date

    * `.zenodo.json`:
        * `version`: The release version
        * `publication_date`: Today's date

    * `docs.compatibility.json`
        * A new entry will be added to this file. This entry is meant for versioned Docusaurus projects
            * `docsVersion` - The new docs version
            * `appVersion` - The latest app version

## Inputs

A list of all inputs to the action is as follows:

`github_token` - **Optional** - The GitHub token used to authenticate with GitHub. Defaults to the workflow's `GITHUB_TOKEN`, which needs `contents: write` permission.

`zenodo_token` - **Required** - The Zenodo token used to authenticate with Zenodo.

`zenodo_deposition_id` - **Required** - The Zenodo deposition ID to upload the release to.

`zenodo_publish` - **Optional** - Whether to publish the release. Defaults to `false`.

`zenodo_sandbox` - **Optional** - Whether to use the Zenodo sandbox. Defaults to `false`.

`committer_name` - **Optional** - The name of the committer. Only used if `committer_email` is also set.

`committer_email` - **Optional** - The email of the committer. Only used if `committer_name` is also set.

`commit_message` - **Optional** - The commit message. Defaults to `chore: update ${file_name} for Zenodo release`. You can use the `${file_name}` variable to refer to the metadata file name in the commit message.

`update_metadata_files` - **Optional** - Whether to update the metadata files. Defaults to `true`. This will also push the changes to GitHub.

`codemeta_json` - **Optional** - Whether a `codemeta.json` file exists in the repository and needs to be updated for the new release. Defaults to `false`.

`citation_cff` - **Optional** - Whether a `CITATION.cff` file exists in the repository and needs to be updated for the new release. Defaults to `false`.

`zenodo_json` - **Optional** - Whether a `.zenodo.json` file exists in the repository and needs to be updated for the new release. Defaults to `false`.

`docs_compatibility_json` - **Optional** - Whether a `docs.compatibility.json` file exists in the repository and needs to be updated for the new release. Defaults to `false`.

## Outputs

`doi` - The Zenodo DOI of the release.

`version` - The version of the release.

## Example usage

The action commits the updated metadata files to your default branch, so the
job needs `contents: write` permission.

```yaml
name: Release on Zenodo

on:
  release:
    types: [published]

permissions:
  contents: write

jobs:
  upload-to-zenodo:
    runs-on: ubuntu-latest
    name: Update metadata and push a release to Zenodo

    steps:
      - name: Upload to Zenodo
        id: release
        uses: megasanjay/upload-to-zenodo@v3
        with:
          github_token: ${{ secrets.GITHUB_TOKEN }}
          zenodo_token: ${{ secrets.ZENODO_TOKEN }}
          zenodo_deposition_id: SOME_DEPOSITION_ID
          zenodo_publish: true
          zenodo_sandbox: false
          commit_message: 'chore: update ${file_name} for Zenodo release'
          update_metadata_files: true
          codemeta_json: true
          citation_cff: true
          zenodo_json: true

      # Get the DOI from the `release` step
      - name: Get the output DOI
        run: echo "The released DOI was ${{ steps.release.outputs.doi }}"
```

If any step fails after the new Zenodo draft is created, the action deletes the
draft so the next run can start clean.

## Development

The toolchain (Node.js 24 and pnpm) is pinned in `mise.toml`. With
[mise](https://mise.jdx.dev) installed:

```sh
mise install
pnpm install

pnpm format   # Prettier
pnpm lint     # ESLint
pnpm test     # node:test unit tests
pnpm build    # bundle src/ into dist/index.js with Rollup
```

`dist/index.js` is what the runner executes, so commit it after every change
to `src/`. CI fails if it is out of date.

To try the action locally against a real repository, create a `.env` file
(see the top of `scripts/dev.js` for the variables) and run `pnpm dev`. It uses
the Zenodo sandbox and does not publish unless you override
`INPUT_ZENODO_SANDBOX` or `INPUT_ZENODO_PUBLISH`.

## Build and release instructions

```sh
pnpm install
pnpm all   # format check, lint, test and build

git commit -a -m "chore: release action v1.2.3"
git tag -a -m "Action v1.2.3 release" v1.2.3
git push --follow-tags
```

## PS

I originally built this to handle auto-deploying our Docusaurus documentation sites to Zenodo. This was my first GitHub action so I'm hoping to improve this soon. We have since created another tool that you might be interested in for deploying your research software to Zenodo. [Codefair](https://codefair.io) is a free and open source GitHub app that acts as your personal assistant when it comes to making your research software reusable and especially complying with the Findable, Accessible, Interoperable, Reusable (FAIR) Principles for Research Software (FAIR4RS Principles)
