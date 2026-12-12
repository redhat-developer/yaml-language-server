/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Red Hat, Inc. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Runs the validator against the required tests of the official JSON Schema Test Suite
 * (https://github.com/json-schema-org/JSON-Schema-Test-Suite), for each dialect the validator supports.
 *
 * `npm run fetch-json-schema-test-suite` puts the suite, pinned to a commit, in test/JSON-Schema-Test-Suite; these
 * tests are skipped when it is not there. Tests the validator is known to get wrong are listed in
 * fixtures/jsonSchemaTestSuite.knownFailures.json, per dialect and per representation. A test case fails if a test
 * outside that list gives the wrong result, and also if a listed test now passes, so that fixed bugs get taken off
 * the list. Run with UPDATE_KNOWN_FAILURES=1 to rewrite the list from the current results.
 *
 * Every instance is validated twice: as its JSON text (JSON is YAML), and converted to YAML, since the two go
 * through different parts of the YAML parser.
 */

import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import * as path from 'node:path';
import { TextDocument } from 'vscode-languageserver-textdocument';
import { stringify } from 'yaml';
import type { LanguageService } from '../src/index.js';
import { getLanguageService } from '../src/index.js';
import type { JSONSchema } from '../src/languageservice/jsonSchema.js';
import { yamlDocumentsCache } from '../src/languageservice/parser/yaml-documents.js';
import { workspaceContext } from '../src/languageservice/services/schemaRequestHandler.js';
import { formats } from '../src/languageservice/parser/schemaValidation/baseValidator.js';

interface SuiteTest {
  description: string;
  data: unknown;
  valid: boolean;
}

interface SuiteTestCase {
  description: string;
  compatibility?: string;
  tags?: string[];
  schema: JSONSchema | boolean;
  externalSchemas?: { [uri: string]: JSONSchema | boolean };
  tests: SuiteTest[];
}

interface SuiteFile {
  description: string;
  tests: SuiteTestCase[];
}

/** Dialects to run, keyed by the release number the suite uses in `compatibility`. Only bundled meta-schemas. */
const DIALECTS: { name: string; release: number; metaSchema: string }[] = [
  { name: 'draft-04', release: 4, metaSchema: 'http://json-schema.org/draft-04/schema#' },
  { name: 'draft-07', release: 7, metaSchema: 'http://json-schema.org/draft-07/schema#' },
  { name: '2019-09', release: 2019, metaSchema: 'https://json-schema.org/draft/2019-09/schema' },
  { name: '2020-12', release: 2020, metaSchema: 'https://json-schema.org/draft/2020-12/schema' },
];

/**
 * The validator asserts `format`, but only for these formats; any other format is ignored. So test cases tagged
 * `format-annotation` are skipped, and those tagged `format-assertion` only run when they use these formats.
 */
const ASSERTED_FORMATS = new Set(['uri', 'uri-reference', ...Object.keys(formats)]);

/** How an instance is written into the YAML document under validation. */
const REPRESENTATIONS: { name: string; render: (data: unknown) => string }[] = [
  { name: 'json', render: (data) => JSON.stringify(data, null, 2) },
  { name: 'yaml', render: (data) => stringify(data) },
];

/** Known failures by dialect, then by representation. */
type KnownFailures = { [dialect: string]: { [representation: string]: string[] } };

const KNOWN_FAILURES_FILE = path.join(import.meta.dirname, '../../test/fixtures/jsonSchemaTestSuite.knownFailures.json');
const UPDATE_KNOWN_FAILURES = !!process.env.UPDATE_KNOWN_FAILURES;

const SUITE_TESTS_DIR = path.join(import.meta.dirname, '../../test/JSON-Schema-Test-Suite/validation/tests');
const SUITE_MISSING = !existsSync(SUITE_TESTS_DIR);

/**
 * Whether a test case applies to a release, following the algorithm in the suite's README.
 * @param compatibility the test case's `compatibility` value, e.g. `"6,<=2019"`
 * @param release the release under test
 */
export function isCompatible(compatibility: string | undefined, release: number): boolean {
  if (!compatibility) {
    return true;
  }
  let compatible = true;
  for (const constraint of compatibility.split(',')) {
    const [, operator, version] = /^(<=|=)?(\d+)$/.exec(constraint.trim());
    const constraintRelease = Number(version);
    if (operator === '<=') {
      compatible = release <= constraintRelease;
    } else if (operator === '=') {
      compatible = release === constraintRelease;
    } else {
      compatible = release >= constraintRelease;
    }
    if (release <= constraintRelease) {
      break;
    }
  }
  return compatible;
}

/** Whether the validator implements the behaviour a test case's tags ask for. */
function isSupported(testCase: SuiteTestCase): boolean {
  return (testCase.tags ?? []).every((tag) => tag === 'format-assertion' && usesOnlyAssertedFormats(testCase.schema));
}

function usesOnlyAssertedFormats(schema: unknown): boolean {
  if (!schema || typeof schema !== 'object') {
    return true;
  }
  const format = (schema as JSONSchema).format;
  if (typeof format === 'string' && !ASSERTED_FORMATS.has(format)) {
    return false;
  }
  return Object.values(schema).every(usesOnlyAssertedFormats);
}

/** Adds `$schema` to an object schema, so that it is validated with the dialect under test. */
function withDialect(schema: JSONSchema | boolean, metaSchema: string): JSONSchema | boolean {
  return typeof schema === 'object' ? { $schema: metaSchema, ...schema } : schema;
}

function readKnownFailures(): KnownFailures {
  return JSON.parse(readFileSync(KNOWN_FAILURES_FILE, 'utf8'));
}

describe('JSON Schema Test Suite', { skip: SUITE_MISSING && 'run `npm run fetch-json-schema-test-suite` first' }, () => {
  if (SUITE_MISSING) {
    return;
  }
  const suiteFiles = readdirSync(SUITE_TESTS_DIR)
    .filter((file) => file.endsWith('.json'))
    .sort();
  const knownFailures: KnownFailures = UPDATE_KNOWN_FAILURES ? {} : readKnownFailures();
  const currentFailures: KnownFailures = {};

  let externalSchemas: { [uri: string]: string } = {};

  let languageService: LanguageService;

  before(() => {
    languageService = getLanguageService({
      schemaRequestService: (uri: string) => {
        // only the test case's own external schemas: nothing is fetched from the network
        const content = externalSchemas[uri] ?? externalSchemas[uri.replace(/#$/, '')];
        return content === undefined ? Promise.reject(`${uri} is not part of the test case`) : Promise.resolve(content);
      },
      workspaceContext,
    });
  });

  after(() => {
    if (UPDATE_KNOWN_FAILURES) {
      writeFileSync(KNOWN_FAILURES_FILE, JSON.stringify(currentFailures, null, 2) + '\n');
    }
  });

  /**
   * Validates every test of a test case and returns the descriptions of the tests that gave the wrong result.
   */
  async function runTestCase(
    testCase: SuiteTestCase,
    metaSchema: string,
    caseId: string,
    render: (data: unknown) => string
  ): Promise<string[]> {
    const schemaUri = `https://json-schema-test-suite.local/${encodeURIComponent(caseId)}/schema.json`;
    const documentUri = `file:///json-schema-test-suite/${encodeURIComponent(caseId)}.yaml`;
    externalSchemas = {};
    for (const [uri, schema] of Object.entries(testCase.externalSchemas ?? {})) {
      externalSchemas[uri] = JSON.stringify(withDialect(schema, metaSchema));
    }
    languageService.configure({
      validate: true,
      schemas: [{ uri: schemaUri, fileMatch: [documentUri], schema: withDialect(testCase.schema, metaSchema) as JSONSchema }],
    });

    const wrong: string[] = [];
    for (const test of testCase.tests) {
      yamlDocumentsCache.clear();
      const document = TextDocument.create(documentUri, 'yaml', 0, render(test.data));
      let valid: boolean;
      try {
        const diagnostics = await languageService.doValidation(document, false);
        valid = diagnostics.length === 0;
      } catch {
        valid = undefined; // a crash is always a wrong result
      }
      if (valid !== test.valid) {
        wrong.push(test.description);
      }
    }
    return wrong;
  }

  const suite = suiteFiles.map((file) => ({
    file,
    testCases: (JSON.parse(readFileSync(path.join(SUITE_TESTS_DIR, file), 'utf8')) as SuiteFile).tests,
  }));

  for (const dialect of DIALECTS) {
    describe(dialect.name, () => {
      currentFailures[dialect.name] = {};

      for (const representation of REPRESENTATIONS) {
        describe(`instances as ${representation.name.toUpperCase()}`, () => {
          const failures: string[] = [];
          currentFailures[dialect.name][representation.name] = failures;
          const expectedFailures = new Set(knownFailures[dialect.name]?.[representation.name] ?? []);

          for (const { file, testCases: allTestCases } of suite) {
            const testCases = allTestCases.filter(
              (testCase) => isCompatible(testCase.compatibility, dialect.release) && isSupported(testCase)
            );
            if (testCases.length === 0) {
              continue;
            }

            describe(file, () => {
              for (const [index, testCase] of testCases.entries()) {
                it(testCase.description, async () => {
                  const caseId = `${dialect.name}/${representation.name}/${file}#${index}`;
                  const wrong = new Set(await runTestCase(testCase, dialect.metaSchema, caseId, representation.render));
                  const unexpected: string[] = [];
                  for (const test of testCase.tests) {
                    const id = `${file} | ${testCase.description} | ${test.description}`;
                    if (wrong.has(test.description)) {
                      failures.push(id);
                    }
                    if (wrong.has(test.description) && !expectedFailures.has(id)) {
                      unexpected.push(`wrong result (expected ${test.valid ? 'valid' : 'invalid'}): ${id}`);
                    } else if (!wrong.has(test.description) && expectedFailures.has(id)) {
                      unexpected.push(`now passes, remove it from the known failures: ${id}`);
                    }
                  }
                  if (!UPDATE_KNOWN_FAILURES) {
                    assert.deepEqual(unexpected, []);
                  }
                });
              }
            });
          }
        });
      }
    });
  }
});

describe('JSON Schema Test Suite compatibility', () => {
  it('follows the algorithm from the suite README', () => {
    assert.equal(isCompatible(undefined, 4), true);
    assert.equal(isCompatible('7', 4), false);
    assert.equal(isCompatible('7', 2020), true);
    assert.equal(isCompatible('<=2019', 2019), true);
    assert.equal(isCompatible('<=2019', 2020), false);
    assert.equal(isCompatible('6,<=2019', 4), false);
    assert.equal(isCompatible('6,<=2019', 7), true);
    assert.equal(isCompatible('6,<=2019', 2020), false);
    assert.equal(isCompatible('=2020', 2020), true);
    assert.equal(isCompatible('=2020', 2019), false);
    assert.equal(isCompatible('=3,7,<=2020', 4), false);
    assert.equal(isCompatible('=3,7,<=2020', 7), true);
    assert.equal(isCompatible('<=3,7', 4), false);
    assert.equal(isCompatible('<=3,7', 2020), true);
  });
});
