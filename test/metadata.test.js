import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { beforeEach, describe, it } from 'node:test';
import * as yaml from 'js-yaml';

import { getMetadataFileNames, updateMetadataFiles } from '../src/metadata.js';

const DOI = 'https://doi.org/10.5281/zenodo.999';
const TODAY = new Date().toISOString().slice(0, 10);

let folder;

const write = (name, content) =>
  fs.writeFileSync(
    path.join(folder, name),
    typeof content === 'string' ? content : JSON.stringify(content),
  );

const readJSON = (name) =>
  JSON.parse(fs.readFileSync(path.join(folder, name), 'utf8'));

beforeEach(() => {
  folder = fs.mkdtempSync(path.join(os.tmpdir(), 'upload-to-zenodo-test-'));
});

describe('getMetadataFileNames', () => {
  it('lists only the enabled files', () => {
    assert.deepEqual(
      getMetadataFileNames({ citation_cff: true, zenodo_json: true }),
      ['CITATION.cff', '.zenodo.json'],
    );
  });
});

describe('updateMetadataFiles', () => {
  it('updates every enabled file', async () => {
    write('codemeta.json', { version: '0.0.1', identifier: 'old' });
    write('.zenodo.json', { version: '0.0.1', title: 'Test' });
    write(
      'CITATION.cff',
      'cff-version: 1.2.0\nversion: 0.0.1\nidentifiers:\n  - type: doi\n    value: old\n',
    );
    write('docs.compatibility.json', [
      { docsVersion: '0.0.1', appVersion: '1.0.0' },
    ]);
    write('versions.json', ['2.0.0', '1.0.0']);

    await updateMetadataFiles(
      {
        tag_name: '1.2.3',
        doi: DOI,
        codemeta_json: true,
        citation_cff: true,
        zenodo_json: true,
        docs_compatibility_json: true,
      },
      folder,
    );

    assert.deepEqual(readJSON('codemeta.json'), {
      version: '1.2.3',
      identifier: DOI,
      dateModified: TODAY,
    });

    assert.deepEqual(readJSON('.zenodo.json'), {
      version: '1.2.3',
      title: 'Test',
      publication_date: TODAY,
    });

    const citation = yaml.load(
      fs.readFileSync(path.join(folder, 'CITATION.cff'), 'utf8'),
    );
    assert.equal(citation.version, '1.2.3');
    assert.equal(citation.identifiers[0].value, DOI);
    assert.equal(citation['date-released'], TODAY);

    assert.deepEqual(readJSON('docs.compatibility.json').at(-1), {
      docsVersion: '1.2.3',
      appVersion: '2.0.0',
    });
  });

  it('adds a DOI identifier to CITATION.cff when there is none', async () => {
    write('CITATION.cff', 'cff-version: 1.2.0\n');

    await updateMetadataFiles(
      { tag_name: '1.0.0', doi: DOI, citation_cff: true },
      folder,
    );

    const citation = yaml.load(
      fs.readFileSync(path.join(folder, 'CITATION.cff'), 'utf8'),
    );
    assert.equal(citation.identifiers[0].type, 'doi');
    assert.equal(citation.identifiers[0].value, DOI);
  });

  it('names the file that could not be updated', async () => {
    write('codemeta.json', 'not json');

    await assert.rejects(
      updateMetadataFiles(
        { tag_name: '1.0.0', doi: DOI, codemeta_json: true },
        folder,
      ),
      /Could not update codemeta.json/,
    );
  });
});
