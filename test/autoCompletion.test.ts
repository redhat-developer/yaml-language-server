/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Red Hat. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, it, before, beforeEach, afterEach } from 'node:test';

import type { TestCustomSchemaProvider } from './utils/testHelper.js';
import {
  caretPosition,
  SCHEMA_ID,
  setupLanguageService,
  setupSchemaIDTextDocument,
  toFsPath,
  withoutRegionCompletions,
} from './utils/testHelper.js';
import assert from 'assert';
import * as path from 'path';
import { createExpectedCompletion } from './utils/verifyError.js';
import { ServiceSetup } from './utils/serviceSetup.js';
import type { CompletionList, MarkupContent } from 'vscode-languageserver-types';
import { CompletionItemKind, InsertTextFormat, MarkupKind, Position, Range, TextEdit } from 'vscode-languageserver-types';
import { expect } from 'chai';
import type { SettingsState } from '../src/yamlSettings.js';
import { TextDocumentTestManager } from '../src/yamlSettings.js';
import type { LanguageService } from '../src/index.js';
import type { LanguageHandlers } from '../src/languageserver/handlers/languageHandlers.js';

import requiredPropertiesSchema from './fixtures/testRequiredProperties.json' with { type: 'json' };
import arrayMaxPropertiesSchema from './fixtures/testArrayMaxProperties.json' with { type: 'json' };
import stringArraySchema from './fixtures/testStringArray.json' with { type: 'json' };
import arrayIndentSchema from './fixtures/testArrayIndent.json' with { type: 'json' };
import arrayCompletionSchema from './fixtures/testArrayCompletionSchema.json' with { type: 'json' };

describe('Auto Completion Tests', () => {
  let languageSettingsSetup: ServiceSetup;
  let languageService: LanguageService;
  let languageHandler: LanguageHandlers;
  let yamlSettings: SettingsState;
  let schemaProvider: TestCustomSchemaProvider;

  before(() => {
    languageSettingsSetup = new ServiceSetup().withCompletion().withSchemaFileMatch({
      uri: 'http://google.com',
      fileMatch: ['bad-schema.yaml'],
    });
    const {
      languageService: langService,
      languageHandler: langHandler,
      yamlSettings: settings,
      schemaProvider: testSchemaProvider,
    } = setupLanguageService(languageSettingsSetup.languageSettings);
    languageService = langService;
    languageHandler = langHandler;
    yamlSettings = settings;
    schemaProvider = testSchemaProvider;
  });

  /**
   * Generates a completion list for the given document and caret (cursor) position.
   * @param content The content of the document.
   * @param position The position of the caret in the document.
   * Alternatively, `position` can be omitted if the caret is located in the content using `|` bookends.
   * For example, `content = 'ab|c|d'` places the caret over the `'c'`, at `position = 2`
   * @returns A list of valid completions.
   */
  function parseSetup(content: string, position?: number): Promise<CompletionList> {
    if (typeof position === 'undefined') {
      ({ content, position } = caretPosition(content));
    }

    const testTextDocument = setupSchemaIDTextDocument(content);
    yamlSettings.documents = new TextDocumentTestManager();
    (yamlSettings.documents as TextDocumentTestManager).set(testTextDocument);
    return languageHandler
      .completionHandler({
        position: testTextDocument.positionAt(position),
        textDocument: testTextDocument,
      })
      .then(withoutRegionCompletions);
  }

  afterEach(() => {
    schemaProvider.deleteSchema(SCHEMA_ID);
    languageService.configure(languageSettingsSetup.languageSettings);
  });

  describe('YAML Completion Tests', function () {
    describe('JSON Schema Tests', function () {
      it('Autocomplete on root without word', async () => {
        schemaProvider.addSchema(SCHEMA_ID, {
          type: 'object',
          properties: {
            name: {
              type: 'string',
            },
          },
        });
        const content = '';
        const result = await parseSetup(content, 0);
        assert.equal(result.items.length, 1);
        assert.deepEqual(
          result.items[0],
          createExpectedCompletion('name', 'name: ', 0, 0, 0, 0, 10, 2, {
            documentation: '',
          })
        );
      });

      it('Autocomplete on root with partial word', async () => {
        schemaProvider.addSchema(SCHEMA_ID, {
          type: 'object',
          properties: {
            name: {
              type: 'string',
            },
          },
        });
        const content = 'na'; // len: 2
        const result = await parseSetup(content, 2);
        assert.equal(result.items.length, 1);
        assert.deepEqual(
          result.items[0],
          createExpectedCompletion('name', 'name: ', 0, 0, 0, 2, 10, 2, {
            documentation: '',
          })
        );
      });

      it('Autocomplete on default value (without :)', async () => {
        schemaProvider.addSchema(SCHEMA_ID, {
          type: 'object',
          properties: {
            name: {
              type: 'string',
              default: 'yaml',
            },
          },
        });
        const content = 'name'; // len: 4
        const result = await parseSetup(content, 10);
        assert.equal(result.items.length, 1);
        assert.deepEqual(
          result.items[0],
          createExpectedCompletion('name', 'name: ${1:yaml}', 0, 0, 0, 4, 10, 2, {
            documentation: '',
          })
        );
      });

      it('Autocomplete on default value (without value content)', async () => {
        schemaProvider.addSchema(SCHEMA_ID, {
          type: 'object',
          properties: {
            name: {
              type: 'string',
              default: 'yaml',
            },
          },
        });
        const content = 'name: '; // len: 6
        const result = await parseSetup(content, 12);
        assert.equal(result.items.length, 1);
        assert.deepEqual(
          result.items[0],
          createExpectedCompletion('yaml', 'yaml', 0, 6, 0, 6, 12, 2, {
            detail: 'Default value',
          })
        );
      });

      it('Autocomplete on default value with \\"', async () => {
        schemaProvider.addSchema(SCHEMA_ID, {
          type: 'object',
          properties: {
            name: {
              type: 'string',
              default: '"yaml"',
            },
          },
        });
        const content = 'name: '; // len: 6
        const completion = await parseSetup(content, 6);
        assert.strictEqual(completion.items.length, 1);
        assert.deepStrictEqual(
          completion.items[0],
          createExpectedCompletion('"yaml"', '"yaml"', 0, 6, 0, 6, 12, 2, {
            detail: 'Default value',
          })
        );
      });

      it('Autocomplete name and value with \\"', async () => {
        schemaProvider.addSchema(SCHEMA_ID, {
          type: 'object',
          properties: {
            name: {
              type: 'string',
              default: '"yaml"',
            },
          },
        });
        const content = 'nam|e|'; // len: 4, pos: 3
        const completion = await parseSetup(content);
        assert.strictEqual(completion.items.length, 1);
        assert.deepStrictEqual(
          completion.items[0],
          createExpectedCompletion('name', 'name: ${1:"yaml"}', 0, 0, 0, 4, 10, 2, {
            documentation: '',
          })
        );
      });

      it('Autocomplete on default value (with value content)', async () => {
        schemaProvider.addSchema(SCHEMA_ID, {
          type: 'object',
          properties: {
            name: {
              type: 'string',
              default: 'yaml',
            },
          },
        });
        const content = 'name: ya'; // len: 8
        const result = await parseSetup(content, 15);
        assert.equal(result.items.length, 1);
        assert.deepEqual(
          result.items[0],
          createExpectedCompletion('yaml', 'yaml', 0, 6, 0, 8, 12, 2, {
            detail: 'Default value',
          })
        );
      });

      it('Autocomplete on default value (with value content contains dash)', async () => {
        schemaProvider.addSchema(SCHEMA_ID, {
          type: 'object',
          properties: {
            name: {
              type: 'string',
              default: 'yaml-language',
            },
          },
        });
        const content = 'name: yaml-';
        const result = await parseSetup(content, content.length);
        assert.equal(result.items.length, 1);
        assert.deepEqual(
          result.items[0],
          createExpectedCompletion('yaml-language', 'yaml-language', 0, 6, 0, 11, 12, 2, {
            detail: 'Default value',
          })
        );
      });

      it('Autocomplete on boolean value (without value content)', async () => {
        schemaProvider.addSchema(SCHEMA_ID, {
          type: 'object',
          properties: {
            yaml: {
              type: 'boolean',
            },
          },
        });
        const content = 'yaml: '; // len: 6
        const result = await parseSetup(content, 11);
        assert.equal(result.items.length, 2);
        assert.deepEqual(
          result.items[0],
          createExpectedCompletion('true', 'true', 0, 6, 0, 6, 12, 2, {
            documentation: '',
          })
        );
        assert.deepEqual(
          result.items[1],
          createExpectedCompletion('false', 'false', 0, 6, 0, 6, 12, 2, {
            documentation: '',
          })
        );
      });

      it('Autocomplete on boolean value with key of `null`', async () => {
        schemaProvider.addSchema(SCHEMA_ID, {
          type: 'object',
          properties: {
            validation: {
              type: 'object',
              additionalProperties: false,
              properties: {
                null: {
                  type: 'boolean',
                  default: false,
                },
              },
            },
          },
        });
        const content = ''; // len: 0
        const result = await parseSetup(content, 0);
        expect(result.items.length).equal(1);
        expect(result.items[0].insertText).equal('validation:\n  "null": ${1:false}');
      });

      it('Autocomplete on boolean value (with value content)', async () => {
        schemaProvider.addSchema(SCHEMA_ID, {
          type: 'object',
          properties: {
            yaml: {
              type: 'boolean',
            },
          },
        });
        const content = 'yaml: fal'; // len: 9
        const result = await parseSetup(content, 11);
        assert.equal(result.items.length, 2);
        assert.deepEqual(
          result.items[0],
          createExpectedCompletion('true', 'true', 0, 6, 0, 9, 12, 2, {
            documentation: '',
          })
        );
        assert.deepEqual(
          result.items[1],
          createExpectedCompletion('false', 'false', 0, 6, 0, 9, 12, 2, {
            documentation: '',
          })
        );
      });

      it('Autocomplete on number value (without value content)', async () => {
        schemaProvider.addSchema(SCHEMA_ID, {
          type: 'object',
          properties: {
            timeout: {
              type: 'number',
              default: 60000,
            },
          },
        });
        const content = 'timeout: '; // len: 9
        const result = await parseSetup(content, 9);
        assert.equal(result.items.length, 1);
        assert.deepEqual(
          result.items[0],
          createExpectedCompletion('60000', '60000', 0, 9, 0, 9, 12, 2, {
            detail: 'Default value',
          })
        );
      });

      it('Autocomplete on number value (with value content)', async () => {
        schemaProvider.addSchema(SCHEMA_ID, {
          type: 'object',
          properties: {
            timeout: {
              type: 'number',
              default: 60000,
            },
          },
        });
        const content = 'timeout: 6'; // len: 10
        const result = await parseSetup(content, 10);
        assert.equal(result.items.length, 1);
        assert.deepEqual(
          result.items[0],
          createExpectedCompletion('60000', '60000', 0, 9, 0, 10, 12, 2, {
            detail: 'Default value',
          })
        );
      });

      it('Autocomplete key in middle of file', async () => {
        schemaProvider.addSchema(SCHEMA_ID, {
          type: 'object',
          properties: {
            scripts: {
              type: 'object',
              properties: {
                sample: {
                  type: 'string',
                  enum: ['test'],
                },
              },
            },
          },
        });
        const content = 'scripts:\n  |s|ample'; // len: 17, pos: 11
        const result = await parseSetup(content);
        assert.equal(result.items.length, 1);
        assert.deepEqual(
          result.items[0],
          createExpectedCompletion('sample', 'sample: ${1:test}', 1, 2, 1, 8, 10, 2, {
            documentation: '',
          })
        );
      });

      it('Autocomplete key with default value in middle of file', async () => {
        schemaProvider.addSchema(SCHEMA_ID, {
          type: 'object',
          properties: {
            scripts: {
              type: 'object',
              properties: {
                sample: {
                  type: 'string',
                  default: 'test',
                },
              },
            },
          },
        });
        const content = 'scripts:\n  |s|am'; // len: 14, pos: 11
        const result = await parseSetup(content);
        assert.equal(result.items.length, 1);
        assert.deepEqual(
          result.items[0],
          createExpectedCompletion('sample', 'sample: ${1:test}', 1, 2, 1, 5, 10, 2, {
            documentation: '',
          })
        );
      });

      it('Autocomplete without default value - not required', async () => {
        const languageSettingsSetup = new ServiceSetup().withCompletion();
        languageSettingsSetup.languageSettings.disableDefaultProperties = true;
        languageService.configure(languageSettingsSetup.languageSettings);
        schemaProvider.addSchema(SCHEMA_ID, {
          type: 'object',
          properties: {
            scripts: {
              type: 'object',
              properties: {
                sample: {
                  type: 'string',
                  default: 'test',
                },
                objectSample: {
                  type: 'object',
                },
              },
            },
          },
        });
        const content = '';
        const result = await parseSetup(content, 0);
        expect(result.items.length).to.be.equal(1);
        expect(result.items[0]).to.deep.equal(
          createExpectedCompletion('scripts', 'scripts:\n  ', 0, 0, 0, 0, 10, 2, {
            documentation: '',
          })
        );
      });
      it('Autocomplete without default value - required', async () => {
        const languageSettingsSetup = new ServiceSetup().withCompletion();
        languageSettingsSetup.languageSettings.disableDefaultProperties = true;
        languageService.configure(languageSettingsSetup.languageSettings);
        schemaProvider.addSchema(SCHEMA_ID, {
          type: 'object',
          properties: {
            scripts: {
              type: 'object',
              properties: {
                sample: {
                  type: 'string',
                  default: 'test',
                },
                objectSample: {
                  type: 'object',
                },
              },
              required: ['sample', 'objectSample'],
            },
          },
        });
        const content = '';
        const result = await parseSetup(content, 0);
        expect(result.items.length).to.be.equal(1);
        expect(result.items[0]).to.deep.equal(
          createExpectedCompletion('scripts', 'scripts:\n  sample: ${1:test}\n  objectSample:\n    $2', 0, 0, 0, 0, 10, 2, {
            documentation: '',
          })
        );
      });

      it('Autocomplete second key in middle of file', async () => {
        schemaProvider.addSchema(SCHEMA_ID, {
          type: 'object',
          properties: {
            scripts: {
              type: 'object',
              properties: {
                sample: {
                  type: 'string',
                  enum: ['test'],
                },
                myOtherSample: {
                  type: 'string',
                  enum: ['test'],
                },
              },
            },
          },
        });
        const content = 'scripts:\n  sample: test\n  myOth|e|r'; // len: 33, pos: 31
        const result = await parseSetup(content);
        assert.equal(result.items.length, 1);
        assert.deepEqual(
          result.items[0],
          createExpectedCompletion('myOtherSample', 'myOtherSample: ${1:test}', 2, 2, 2, 9, 10, 2, {
            documentation: '',
          })
        );
      });

      it('Autocomplete does not happen right after key object', async () => {
        schemaProvider.addSchema(SCHEMA_ID, {
          type: 'object',
          properties: {
            timeout: {
              type: 'number',
              default: 60000,
            },
          },
        });
        const content = 'timeout:'; // len: 8
        const result = await parseSetup(content, 9);
        assert.equal(result.items.length, 0);
      });

      it('Autocomplete does not happen right after : under an object', async () => {
        schemaProvider.addSchema(SCHEMA_ID, {
          type: 'object',
          properties: {
            scripts: {
              type: 'object',
              properties: {
                sample: {
                  type: 'string',
                  enum: ['test'],
                },
                myOtherSample: {
                  type: 'string',
                  enum: ['test'],
                },
              },
            },
          },
        });
        const content = 'scripts:\n  sample:'; // len: 18
        const result = await parseSetup(content, 21);
        assert.equal(result.items.length, 0);
      });

      it('Autocomplete with defaultSnippet markdown', async () => {
        schemaProvider.addSchema(SCHEMA_ID, {
          type: 'object',
          properties: {
            scripts: {
              type: 'object',
              properties: {},
              defaultSnippets: [
                {
                  label: 'myOtherSample snippet',
                  body: { myOtherSample: {} },
                  markdownDescription: 'snippet\n```yaml\nmyOtherSample:\n```\n',
                },
              ],
            },
          },
        });
        const content = 'scripts: ';
        const result = await parseSetup(content, content.length);
        assert.equal(result.items.length, 1);
        assert.equal(result.items[0].insertText, '\n  myOtherSample:');
        assert.equal((result.items[0].documentation as MarkupContent).value, 'snippet\n```yaml\nmyOtherSample:\n```\n');
      });

      it('Autocomplete on multi yaml documents in a single file on root', async () => {
        schemaProvider.addSchema(SCHEMA_ID, {
          type: 'object',
          properties: {
            timeout: {
              type: 'number',
              default: 60000,
            },
          },
        });
        const content = '---\ntimeout: 10\n...\n---\n...'; // len: 27
        const result = await parseSetup(content, 28);
        assert.equal(result.items.length, 1);
        assert.deepEqual(
          result.items[0],
          createExpectedCompletion('timeout', 'timeout: ${1:60000}', 4, 0, 4, 3, 10, 2, {
            documentation: '',
          })
        );
      });

      it('Autocomplete on multi yaml documents in a single file on scalar', async () => {
        schemaProvider.addSchema(SCHEMA_ID, {
          type: 'object',
          properties: {
            timeout: {
              type: 'number',
              default: 60000,
            },
          },
        });
        const content = '---\ntimeout: 10\n...\n---\nti|m|e \n...'; // len: 33, pos: 26
        const result = await parseSetup(content);
        assert.equal(result.items.length, 1);
        assert.deepEqual(
          result.items[0],
          createExpectedCompletion('timeout', 'timeout: ${1:60000}', 4, 0, 4, 4, 10, 2, {
            documentation: '',
          })
        );
      });

      it('Autocompletion has no results on value when they are not available', async () => {
        schemaProvider.addSchema(SCHEMA_ID, {
          type: 'object',
          properties: {
            time: {
              type: 'string',
            },
          },
        });
        const content = 'time: '; // len: 6
        const result = await parseSetup(content, 6);
        assert.equal(result.items.length, 0);
      });

      it('Test that properties that have multiple types get auto completed properly', async () => {
        schemaProvider.addSchema(SCHEMA_ID, {
          type: 'object',
          properties: {
            scripts: {
              type: ['string', 'boolean'],
              enum: ['test', false, true],
            },
          },
        });
        const content = 'scripts: '; // len: 9
        const result = await parseSetup(content, 9);
        assert.equal(result.items.length, 3);
        assert.equal(result.items[0].label, 'test');
        assert.equal(result.items[1].label, 'false');
        assert.equal(result.items[2].label, 'true');
      });

      it('Test that properties that have multiple enums get auto completed properly', async () => {
        const schema = {
          definitions: {
            ImageBuild: {
              type: 'object',
              properties: {
                kind: {
                  type: 'string',
                  enum: ['ImageBuild', 'ImageBuilder'],
                },
              },
            },
            ImageStream: {
              type: 'object',
              properties: {
                kind: {
                  type: 'string',
                  enum: ['ImageStream', 'ImageStreamBuilder'],
                },
              },
            },
          },
          oneOf: [
            {
              $ref: '#/definitions/ImageBuild',
            },
            {
              $ref: '#/definitions/ImageStream',
            },
          ],
        };
        schemaProvider.addSchema(SCHEMA_ID, schema);
        const content = 'kind: '; // len: 6
        const result = await parseSetup(content, 6);
        assert.equal(result.items.length, 4);
        assert.deepEqual(
          result.items[0],
          createExpectedCompletion('ImageBuild', 'ImageBuild', 0, 6, 0, 6, 12, 2, {
            documentation: undefined,
          })
        );
        assert.deepEqual(
          result.items[1],
          createExpectedCompletion('ImageBuilder', 'ImageBuilder', 0, 6, 0, 6, 12, 2, {
            documentation: undefined,
          })
        );
        assert.deepEqual(
          result.items[2],
          createExpectedCompletion('ImageStream', 'ImageStream', 0, 6, 0, 6, 12, 2, {
            documentation: undefined,
          })
        );
        assert.deepEqual(
          result.items[3],
          createExpectedCompletion('ImageStreamBuilder', 'ImageStreamBuilder', 0, 6, 0, 6, 12, 2, {
            documentation: undefined,
          })
        );
      });

      it('Insert required attributes at correct level', async () => {
        schemaProvider.addSchema(SCHEMA_ID, requiredPropertiesSchema);
        const content = '- top:\n    prop1: demo\n- ';
        const result = await parseSetup(content, content.length);
        assert.equal(result.items.length, 1);
        assert.deepEqual(
          result.items[0],
          createExpectedCompletion('top', 'top:\n      prop1: ', 2, 2, 2, 2, 10, 2, {
            documentation: '',
          })
        );
      });

      it('Insert required attributes at correct level even on first element', async () => {
        schemaProvider.addSchema(SCHEMA_ID, requiredPropertiesSchema);
        const content = '- ';
        const result = await parseSetup(content, content.length);
        assert.equal(result.items.length, 1);
        assert.deepEqual(
          result.items[0],
          createExpectedCompletion('top', 'top:\n    prop1: ', 0, 2, 0, 2, 10, 2, {
            documentation: '',
          })
        );
      });

      it('Provide the 3 types when none provided', async () => {
        schemaProvider.addSchema(SCHEMA_ID, arrayMaxPropertiesSchema);
        const content = '- ';
        const result = await parseSetup(content, content.length);
        assert.equal(result.items.length, 3);
        assert.deepEqual(
          result.items[0],
          createExpectedCompletion('prop1', 'prop1: ', 0, 2, 0, 2, 10, 2, {
            documentation: '',
          })
        );
        assert.deepEqual(
          result.items[1],
          createExpectedCompletion('prop2', 'prop2: ', 0, 2, 0, 2, 10, 2, {
            documentation: '',
          })
        );
        assert.deepEqual(
          result.items[2],
          createExpectedCompletion('prop3', 'prop3: ', 0, 2, 0, 2, 10, 2, {
            documentation: '',
          })
        );
      });

      it('Provide the 2 types when one is provided', async () => {
        schemaProvider.addSchema(SCHEMA_ID, arrayMaxPropertiesSchema);
        const content = '- prop1:\n  ';
        const result = await parseSetup(content, content.length);
        assert.equal(result.items.length, 2);
        assert.deepEqual(
          result.items[0],
          createExpectedCompletion('prop2', 'prop2: ', 1, 2, 1, 2, 10, 2, {
            documentation: '',
          })
        );
        assert.deepEqual(
          result.items[1],
          createExpectedCompletion('prop3', 'prop3: ', 1, 2, 1, 2, 10, 2, {
            documentation: '',
          })
        );
      });

      it('Provide the 2 types when one is provided and the second is typed', async () => {
        schemaProvider.addSchema(SCHEMA_ID, arrayMaxPropertiesSchema);
        const content = '- prop1:\n  p';
        const result = await parseSetup(content, content.length);
        assert.equal(result.items.length, 2);
        assert.deepEqual(
          result.items[0],
          createExpectedCompletion('prop2', 'prop2: ', 1, 2, 1, 3, 10, 2, {
            documentation: '',
          })
        );
        assert.deepEqual(
          result.items[1],
          createExpectedCompletion('prop3', 'prop3: ', 1, 2, 1, 3, 10, 2, {
            documentation: '',
          })
        );
      });

      it('Provide no completion when maxProperties reached', async () => {
        schemaProvider.addSchema(SCHEMA_ID, arrayMaxPropertiesSchema);
        const content = '- prop1:\n  prop2:\n  ';
        const result = await parseSetup(content, content.length);
        assert.equal(result.items.length, 0);
      });

      it('Autocompletion should escape @', async () => {
        schemaProvider.addSchema(SCHEMA_ID, {
          type: 'object',
          properties: {
            '@type': {
              type: 'string',
              enum: ['foo'],
            },
          },
        });
        const content = '';
        const completion = await parseSetup(content, 0);
        expect(completion.items.length).to.be.equal(1);
        expect(completion.items[0]).to.deep.equal(
          createExpectedCompletion('@type', '"@type": ${1:foo}', 0, 0, 0, 0, 10, 2, {
            documentation: '',
          })
        );
      });

      it('Autocompletion should escape colon when indicating map', async () => {
        schemaProvider.addSchema(SCHEMA_ID, {
          type: 'object',
          properties: {
            'test: colon': {
              type: 'object',
              properties: {
                none: {
                  type: 'boolean',
                  enum: [true],
                },
              },
            },
          },
        });
        const content = '';
        const completion = await parseSetup(content, 0);
        expect(completion.items.length).to.be.equal(1);
        expect(completion.items[0]).to.deep.equal(
          createExpectedCompletion('test: colon', '"test: colon":\n  ', 0, 0, 0, 0, 10, 2, {
            documentation: '',
          })
        );
      });

      it('Autocompletion should not escape colon when no white-space following', async () => {
        schemaProvider.addSchema(SCHEMA_ID, {
          type: 'object',
          properties: {
            'test:colon': {
              type: 'object',
              properties: {
                none: {
                  type: 'boolean',
                  enum: [true],
                },
              },
            },
          },
        });
        const content = '';
        const completion = await parseSetup(content, 0);
        expect(completion.items.length).to.be.equal(1);
        expect(completion.items[0]).to.deep.equal(
          createExpectedCompletion('test:colon', 'test:colon:\n  ', 0, 0, 0, 0, 10, 2, {
            documentation: '',
          })
        );
      });

      it('Autocompletion should not escape colon when no key part present', async () => {
        schemaProvider.addSchema(SCHEMA_ID, {
          type: 'object',
          properties: {
            ':colon': {
              type: 'object',
              properties: {
                none: {
                  type: 'boolean',
                  enum: [true],
                },
              },
            },
          },
        });
        const content = '';
        const completion = await parseSetup(content, 0);
        expect(completion.items.length).to.be.equal(1);
        expect(completion.items[0]).to.deep.equal(
          createExpectedCompletion(':colon', ':colon:\n  ', 0, 0, 0, 0, 10, 2, {
            documentation: '',
          })
        );
      });

      describe('Conditional Schema', () => {
        const schema = {
          type: 'object',
          title: 'basket',
          properties: {
            name: { type: 'string' },
          },
          if: {
            filePatternAssociation: SCHEMA_ID,
          },
          then: {
            properties: {
              pineapple: { type: 'string' },
            },
            required: ['pineapple'],
          },
          else: {
            properties: {
              tomato: { type: 'string' },
            },
            required: ['tomato'],
          },
        };
        it('should suggest "then" block if "if" match filePatternAssociation', async () => {
          schema.if.filePatternAssociation = SCHEMA_ID;
          schemaProvider.addSchema(SCHEMA_ID, schema);
          const content = 'name: aName\n ';
          const completion = await parseSetup(content, content.length);
          expect(completion.items.map((i) => i.label)).to.deep.equal(['pineapple', 'basket']);
        });
      });
    });

    describe('Array Specific Tests', function () {
      it('Should insert empty array item', async () => {
        schemaProvider.addSchema(SCHEMA_ID, stringArraySchema);
        const content = 'fooBa'; // len: 5
        const result = await parseSetup(content, content.lastIndexOf('Ba') + 2); // pos: 3+2
        assert.strictEqual('fooBar:\n  - ${1}', result.items[0].insertText);
      });

      it('Array autocomplete without word and extra space', async () => {
        schemaProvider.addSchema(SCHEMA_ID, {
          type: 'object',
          properties: {
            authors: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  name: {
                    type: 'string',
                  },
                },
              },
            },
          },
        });
        const content = 'authors:\n  - '; // len: 13
        const result = await parseSetup(content, 14);
        assert.equal(result.items.length, 1);
        assert.deepEqual(
          result.items[0],
          createExpectedCompletion('name', 'name: ', 1, 4, 1, 4, 10, 2, {
            documentation: '',
          })
        );
      });

      it('Array autocomplete without word and autocompletion beside -', async () => {
        schemaProvider.addSchema(SCHEMA_ID, {
          type: 'object',
          properties: {
            authors: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  name: {
                    type: 'string',
                  },
                },
              },
            },
          },
        });
        const content = 'authors:\n  -'; // len: 12
        const result = await parseSetup(content, 13);
        assert.equal(result.items.length, 1);
        assert.deepEqual(
          result.items[0],
          createExpectedCompletion('name', ' name: ', 1, 3, 1, 3, 10, 2, {
            documentation: '',
          })
        );
      });

      it('Array autocomplete without word on space before array symbol', async () => {
        schemaProvider.addSchema(SCHEMA_ID, {
          type: 'object',
          properties: {
            authors: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  name: {
                    type: 'string',
                  },
                  email: {
                    type: 'string',
                  },
                },
              },
            },
          },
        });
        const content = 'authors:\n  - name: test\n  '; // len: 26
        const result = await parseSetup(content, 26);
        assert.equal(result.items.length, 1);
        assert.deepEqual(
          result.items[0],
          createExpectedCompletion('- (array item) object', '- ', 2, 2, 2, 2, 9, 2, {
            documentation: { kind: 'markdown', value: 'Create an item of an array type `object`\n ```\n- \n```' },
          })
        );
      });

      it('Array autocomplete on empty node with array from schema', async () => {
        schemaProvider.addSchema(SCHEMA_ID, {
          type: 'object',
          properties: {
            authors: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  name: {
                    type: 'string',
                  },
                  email: {
                    type: 'string',
                  },
                },
              },
            },
          },
        });
        const content = 'authors:\n'; // len: 9
        const result = await parseSetup(content, 9);
        assert.equal(result.items.length, 1);
        assert.deepEqual(
          result.items[0],
          createExpectedCompletion('- (array item) object', '- ', 1, 0, 1, 0, 9, 2, {
            documentation: { kind: 'markdown', value: 'Create an item of an array type `object`\n ```\n- \n```' },
          })
        );
      });

      it('Array autocomplete with letter', async () => {
        schemaProvider.addSchema(SCHEMA_ID, {
          type: 'object',
          properties: {
            authors: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  name: {
                    type: 'string',
                  },
                },
              },
            },
          },
        });
        const content = 'authors:\n  - n'; // len: 14
        const result = await parseSetup(content, 14);
        assert.equal(result.items.length, 1);
        assert.deepEqual(
          result.items[0],
          createExpectedCompletion('name', 'name: ', 1, 4, 1, 5, 10, 2, {
            documentation: '',
          })
        );
      });

      it('Array autocomplete without word (second item)', async () => {
        schemaProvider.addSchema(SCHEMA_ID, {
          type: 'object',
          properties: {
            authors: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  name: {
                    type: 'string',
                  },
                  email: {
                    type: 'string',
                  },
                },
              },
            },
          },
        });
        const content = 'authors:\n  - name: test\n    '; // len: 28
        const result = await parseSetup(content, 32);
        assert.equal(result.items.length, 1);
        assert.deepEqual(
          result.items[0],
          createExpectedCompletion('email', 'email: ', 2, 4, 2, 4, 10, 2, {
            documentation: '',
          })
        );
      });

      it('Array autocomplete with letter (second item)', async () => {
        schemaProvider.addSchema(SCHEMA_ID, {
          type: 'object',
          properties: {
            authors: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  name: {
                    type: 'string',
                  },
                  email: {
                    type: 'string',
                  },
                },
              },
            },
          },
        });
        const content = 'authors:\n  - name: test\n   | |e'; // len: 29, pos: 27
        const result = await parseSetup(content);
        assert.equal(result.items.length, 1);
        assert.deepEqual(
          result.items[0],
          createExpectedCompletion('email', 'email: ', 2, 3, 2, 3, 10, 2, {
            documentation: '',
          })
        );
      });

      it('Autocompletion after array', async () => {
        schemaProvider.addSchema(SCHEMA_ID, {
          type: 'object',
          properties: {
            authors: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  name: {
                    type: 'string',
                  },
                  email: {
                    type: 'string',
                  },
                },
              },
            },
            load: {
              type: 'boolean',
            },
          },
        });
        const content = 'authors:\n  - name: test\n'; // len: 24
        const result = await parseSetup(content, 24);
        assert.equal(result.items.length, 1);
        assert.deepEqual(
          result.items[0],
          createExpectedCompletion('load', 'load: ', 2, 0, 2, 0, 10, 2, {
            documentation: '',
          })
        );
      });

      it('Autocompletion after array with depth - no indent', async () => {
        schemaProvider.addSchema(SCHEMA_ID, {
          type: 'object',
          properties: {
            archive: {
              type: 'object',
              properties: {
                exclude: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      name: {
                        type: 'string',
                        default: 'test',
                      },
                    },
                  },
                },
              },
            },
            include: {
              type: 'string',
              default: 'test',
            },
          },
        });
        const content = 'archive:\n  exclude:\n    - name: test\n|\n|'; // len: 38, pos: 37
        const result = await parseSetup(content); //don't test on the last row
        assert.equal(result.items.length, 1);
        const expectedCompletion = createExpectedCompletion('include', 'include: ${1:test}', 3, 0, 3, 0, 10, 2, {
          documentation: '',
        });
        assert.deepEqual(result.items[0], expectedCompletion);
      });

      it('Autocompletion after array with depth - indent', async () => {
        schemaProvider.addSchema(SCHEMA_ID, {
          type: 'object',
          properties: {
            archive: {
              type: 'object',
              properties: {
                exclude: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      name: {
                        type: 'string',
                        default: 'test',
                      },
                    },
                  },
                },
                include: {
                  type: 'string',
                },
              },
            },
          },
        });
        const content = 'archive:\n  exclude:\n    - nam\n    | |'; // len: 35, pos: 34
        const result = await parseSetup(content);
        assert.equal(result.items.length, 1);
        assert.deepEqual(
          result.items[0],
          createExpectedCompletion('- (array item) object', '- name: ${1:test}', 3, 4, 3, 5, 9, 2, {
            documentation: { kind: 'markdown', value: 'Create an item of an array type `object`\n ```\n- name: test\n```' },
          })
        );
      });

      it('Array of enum autocomplete without word on array symbol', async () => {
        schemaProvider.addSchema(SCHEMA_ID, {
          type: 'object',
          properties: {
            references: {
              type: 'array',
              items: {
                enum: ['Test'],
              },
            },
          },
        });
        const content = 'references:\n  -'; // len: 15
        const result = await parseSetup(content, 29);
        assert.equal(result.items.length, 1);
        assert.deepEqual(
          result.items[0],
          createExpectedCompletion('Test', ' Test', 1, 3, 1, 3, 12, 2, {
            documentation: undefined,
          })
        );
      });

      it('Array of enum autocomplete without word', async () => {
        schemaProvider.addSchema(SCHEMA_ID, {
          type: 'object',
          properties: {
            references: {
              type: 'array',
              items: {
                enum: ['Test'],
              },
            },
          },
        });
        const content = 'references:\n  - '; // len: 16
        const result = await parseSetup(content, 30);
        assert.equal(result.items.length, 1);
        assert.deepEqual(
          result.items[0],
          createExpectedCompletion('Test', 'Test', 1, 4, 1, 4, 12, 2, {
            documentation: undefined,
          })
        );
      });

      it('Array of enum autocomplete with letter', async () => {
        schemaProvider.addSchema(SCHEMA_ID, {
          type: 'object',
          properties: {
            references: {
              type: 'array',
              items: {
                enum: ['Test'],
              },
            },
          },
        });
        const content = 'references:\n  - T'; // len: 17
        const result = await parseSetup(content, 31);
        assert.equal(result.items.length, 1);
        assert.deepEqual(
          result.items[0],
          createExpectedCompletion('Test', 'Test', 1, 4, 1, 5, 12, 2, {
            documentation: undefined,
          })
        );
      });

      it('Array of objects autocomplete with 4 space indentation check', async () => {
        const languageSettingsSetup = new ServiceSetup().withCompletion().withIndentation('    ');
        languageService.configure(languageSettingsSetup.languageSettings);
        schemaProvider.addSchema(SCHEMA_ID, {
          type: 'object',
          properties: {
            metadata: {
              type: 'object',
              properties: {
                ownerReferences: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      apiVersion: {
                        type: 'string',
                      },
                      kind: {
                        type: 'string',
                      },
                      name: {
                        type: 'string',
                      },
                      uid: {
                        type: 'string',
                      },
                    },
                    required: ['apiVersion', 'kind', 'name', 'uid'],
                  },
                },
              },
            },
          },
        });

        const content = 'metadata:\n    ownerReferences'; // len: 29
        const completion = await parseSetup(content, 29);
        expect(completion.items[0]).deep.eq(
          createExpectedCompletion(
            'ownerReferences',
            'ownerReferences:\n    - apiVersion: $1\n      kind: $2\n      name: $3\n      uid: $4',
            1,
            4,
            1,
            19,
            10,
            2,
            { documentation: '' }
          )
        );
      });

      it('Array of const autocomplete', async () => {
        schemaProvider.addSchema(SCHEMA_ID, {
          type: 'object',
          properties: {
            test: {
              type: 'array',
              items: {
                anyOf: [
                  {
                    const: 'value1',
                    description: 'desc1',
                  },
                  {
                    const: 'value2',
                    description: 'desc2',
                  },
                ],
              },
            },
          },
        });
        const content = 'test:\n  - ';
        const result = await parseSetup(content, content.length);
        expect(result.items.length).to.be.equal(2);
        assert.deepEqual(
          result.items[0],
          createExpectedCompletion('value1', 'value1', 1, 4, 1, 4, CompletionItemKind.Value, 2, {
            documentation: 'desc1',
          })
        );
        assert.deepEqual(
          result.items[1],
          createExpectedCompletion('value2', 'value2', 1, 4, 1, 4, CompletionItemKind.Value, 2, {
            documentation: 'desc2',
          })
        );
      });

      it('Array of objects autocomplete with 2 space indentation check', async () => {
        const languageSettingsSetup = new ServiceSetup().withCompletion().withIndentation('  ');
        languageService.configure(languageSettingsSetup.languageSettings);
        schemaProvider.addSchema(SCHEMA_ID, {
          type: 'object',
          properties: {
            metadata: {
              type: 'object',
              properties: {
                ownerReferences: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      apiVersion: {
                        type: 'string',
                      },
                      kind: {
                        type: 'string',
                      },
                      name: {
                        type: 'string',
                      },
                      uid: {
                        type: 'string',
                      },
                    },
                    required: ['apiVersion', 'kind', 'name', 'uid'],
                  },
                },
              },
            },
          },
        });

        const content = 'metadata:\n  ownerReferences'; // len: 27
        const completion = await parseSetup(content, 27);
        expect(completion.items[0]).deep.eq(
          createExpectedCompletion(
            'ownerReferences',
            'ownerReferences:\n  - apiVersion: $1\n    kind: $2\n    name: $3\n    uid: $4',
            1,
            2,
            1,
            17,
            10,
            2,
            { documentation: '' }
          )
        );
      });

      it('Array of objects autocomplete with 3 space indentation check', async () => {
        const languageSettingsSetup = new ServiceSetup().withCompletion().withIndentation('   ');
        languageService.configure(languageSettingsSetup.languageSettings);
        schemaProvider.addSchema(SCHEMA_ID, {
          type: 'object',
          properties: {
            metadata: {
              type: 'object',
              properties: {
                ownerReferences: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      apiVersion: {
                        type: 'string',
                      },
                      kind: {
                        type: 'string',
                      },
                      name: {
                        type: 'string',
                      },
                      uid: {
                        type: 'string',
                      },
                    },
                    required: ['apiVersion', 'kind', 'name', 'uid'],
                  },
                },
              },
            },
          },
        });

        const content = 'metadata:\n   ownerReference|s|'; // len: 28, pos: 27
        const completion = await parseSetup(content);
        expect(completion.items[0]).deep.eq(
          createExpectedCompletion(
            'ownerReferences',
            'ownerReferences:\n   - apiVersion: $1\n     kind: $2\n     name: $3\n     uid: $4',
            1,
            3,
            1,
            18,
            10,
            2,
            { documentation: '' }
          )
        );
      });

      describe('Map const in the next line', async () => {
        beforeEach(() => {
          schemaProvider.addSchema(SCHEMA_ID, {
            type: 'object',
            properties: {
              test: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    constProp: {
                      type: 'string',
                      const: 'const1',
                      description: 'test desc',
                    },
                  },
                },
              },
            },
          });
        });

        it('Next line const with :', async () => {
          const content = 'test:\n  - constProp:\n    ';
          const result = await parseSetup(content, content.length);
          expect(result.items.length).to.be.equal(0);
        });
        // For some reason, this gets inserted at the cursor (char 4)
        // It should be inserted at char 2
        it.skip('Next line const no :', async () => {
          const content = 'test:\n  - constProp\n    ';
          const result = await parseSetup(content, content.length);
          expect(result.items.length).to.be.equal(1);
          assert.deepEqual(
            result.items[0],
            createExpectedCompletion(
              '- (array item) object',
              '- ',
              2,
              2,
              2,
              2,
              CompletionItemKind.Module,
              InsertTextFormat.Snippet
            )
          );
        });
        it('Next line const with |-', async () => {
          const content = 'test:\n  - constProp: |-\n      ';
          const result = await parseSetup(content, content.length);
          expect(result.items.length).to.be.equal(1);
          assert.deepEqual(
            result.items[0],
            createExpectedCompletion('const1', 'const1', 2, 6, 2, 6, CompletionItemKind.Value, InsertTextFormat.Snippet, {
              documentation: 'test desc',
            })
          );
        });
        it('Next line const with : but array level completion', async () => {
          const content = 'test:\n  - constProp:\n  ';
          const result = await parseSetup(content, content.length);
          expect(result.items.length).to.be.equal(0);
        });
        it('Next line const with : & |- but array level completion', async () => {
          const content = 'test:\n  - constProp: |-\n  ';
          const result = await parseSetup(content, content.length);
          expect(result.items.length).to.be.equal(1);
          expect(result.items[0]).contain;
          // TODO: Ideally, this would not be a deep equal, it'd be does real contain expected
          assert.deepEqual(
            result.items[0],
            createExpectedCompletion(
              '- (array item) object',
              '- ',
              2,
              2,
              2,
              2,
              CompletionItemKind.Module,
              InsertTextFormat.Snippet,
              {
                documentation: {
                  kind: 'markdown',
                  value: 'Create an item of an array type `object`\n ```\n- \n```',
                },
              }
            )
          );
        });
      });
    });

    it('Object in array with 4 space indentation check', async () => {
      const languageSettingsSetup = new ServiceSetup().withCompletion().withIndentation('    ');
      languageService.configure(languageSettingsSetup.languageSettings);
      schemaProvider.addSchema(SCHEMA_ID, {
        type: 'object',
        properties: {
          rules: {
            type: 'array',
            items: {
              title: 'rules item',
              type: 'object',
              properties: {
                id: {
                  type: 'string',
                },
                notes: {
                  type: 'string',
                },
                links: {
                  type: 'array',
                  items: {
                    properties: {
                      rel: {
                        type: 'string',
                      },
                      url: {
                        type: 'string',
                      },
                    },
                  },
                },
                nomination: {
                  type: 'string',
                  pattern: '[a-z0-9_]+',
                },
                weight: {
                  type: 'number',
                  minimum: 1,
                },
                criteria: {
                  type: 'array',
                  minItems: 1,
                  items: {
                    type: 'object',
                    properties: {
                      field: {
                        type: 'string',
                      },
                      operator: {
                        type: 'string',
                      },
                      operand: {
                        type: 'string',
                      },
                    },
                    required: ['field', 'operator', 'operand'],
                    additionalProperties: false,
                  },
                },
              },
              required: ['id', 'weight', 'criteria', 'nomination'],
            },
          },
        },
      });

      const content = 'rules:\n    -|\n|'; // len: 13, pos: 12
      const completion = await parseSetup(content);

      expect(completion.items.find((i) => i.label === 'rules item').textEdit.newText).equal(
        ' id: $1\n  nomination: $2\n  weight: ${3:0}\n  criteria:\n      - field: $4\n        operator: $5\n        operand: $6'
      );
    });
  });

  describe('JSON Schema 7 Specific Tests', function () {
    it('Autocomplete works with examples', async () => {
      schemaProvider.addSchema(SCHEMA_ID, {
        type: 'object',
        properties: {
          foodItems: {
            type: 'string',
            examples: ['Apple', 'Banana'],
            default: 'Carrot',
          },
        },
      });
      const content = 'foodItems: '; // len: 11
      const result = await parseSetup(content, 12);
      assert.equal(result.items.length, 3);
      assert.deepEqual(
        result.items[0],
        createExpectedCompletion('Carrot', 'Carrot', 0, 11, 0, 11, 12, 2, {
          detail: 'Default value',
        })
      );
      assert.deepEqual(result.items[1], createExpectedCompletion('Apple', 'Apple', 0, 11, 0, 11, 12, 2, {}));
      assert.deepEqual(result.items[2], createExpectedCompletion('Banana', 'Banana', 0, 11, 0, 11, 12, 2, {}));
    });

    it('Autocomplete works with const', async () => {
      schemaProvider.addSchema(SCHEMA_ID, {
        type: 'object',
        properties: {
          fruit: {
            const: 'Apple',
          },
        },
      });
      const content = 'fruit: Ap|p|'; // len: 10, pos: 9
      const result = await parseSetup(content);
      assert.equal(result.items.length, 1);
      assert.deepEqual(
        result.items[0],
        createExpectedCompletion('Apple', 'Apple', 0, 7, 0, 10, 12, 2, {
          documentation: undefined,
        })
      );
    });
    it('Autocomplete should suggest prop with const value', async () => {
      schemaProvider.addSchema(SCHEMA_ID, {
        type: 'object',
        properties: {
          fruit: {
            const: 'Apple',
          },
        },
      });
      const content = '';
      const result = await parseSetup(content, 0);
      assert.equal(result.items.length, 1);
      assert.deepEqual(
        result.items[0],
        createExpectedCompletion('fruit', 'fruit: Apple', 0, 0, 0, 0, 10, 2, {
          documentation: '',
        })
      );
    });
    it('Should insert quotation value if there is special char', async () => {
      schemaProvider.addSchema(SCHEMA_ID, {
        type: 'object',
        properties: {
          from: {
            type: 'string',
            const: '@test',
          },
        },
      });
      const content = 'from: ';
      const completion = await parseSetup(content, content.length);

      expect(completion.items.length).equal(1);
      expect(completion.items[0]).to.deep.equal(
        createExpectedCompletion('"@test"', '"@test"', 0, 6, 0, 6, 12, 2, {
          documentation: undefined,
        })
      );
    });
  });

  describe('Indentation Specific Tests', function () {
    it('Indent should be considered with position relative to slash', async () => {
      schemaProvider.addSchema(SCHEMA_ID, arrayIndentSchema);
      const content = 'install:\n  - he'; // len: 15
      const result = await parseSetup(content, content.lastIndexOf('he') + 2); // pos: 13+2
      assert.equal(result.items.length, 2);
      assert.deepEqual(
        result.items[0],
        createExpectedCompletion('helm', 'helm:\n    name: ', 1, 4, 1, 6, 10, 2, {
          documentation: '',
        })
      );
    });

    it('Large indent should be considered with position relative to slash', async () => {
      schemaProvider.addSchema(SCHEMA_ID, arrayIndentSchema);
      const content = 'install:\n -            he'; // len: 25
      const result = await parseSetup(content, content.lastIndexOf('he') + 2); // pos: 23+2
      assert.equal(result.items.length, 2);
      assert.deepEqual(
        result.items[0],
        createExpectedCompletion('helm', 'helm:\n               name: ', 1, 14, 1, 16, 10, 2, {
          documentation: '',
        })
      );
    });

    it('Tab indent should be considered with position relative to slash', async () => {
      schemaProvider.addSchema(SCHEMA_ID, arrayIndentSchema);
      const content = 'install:\n -\t             he'; // len: 27
      const result = await parseSetup(content, content.lastIndexOf('he') + 2); // pos: 25+2
      assert.equal(result.items.length, 2);
      assert.deepEqual(
        result.items[0],
        createExpectedCompletion('helm', 'helm:\n \t               name: ', 1, 16, 1, 18, 10, 2, {
          documentation: '',
        })
      );
    });
  });

  describe('Yaml schema defined in file', function () {
    const uri = toFsPath(path.join(import.meta.dirname, './fixtures/testArrayMaxProperties.json'));

    it('Provide completion from schema declared in file', async () => {
      const content = `# yaml-language-server: $schema=${uri}\n- `;
      const result = await parseSetup(content, content.length);
      assert.equal(result.items.length, 3);
    });

    it('Provide completion from schema declared in file with $schema: format', async () => {
      const content = `# $schema: ${uri}\n- `;
      const result = await parseSetup(content, content.length);
      assert.equal(result.items.length, 3);
    });

    it('Provide completion from schema declared in file with several attributes', async () => {
      const content = `# yaml-language-server: $schema=${uri} anothermodeline=value\n- `;
      const result = await parseSetup(content, content.length);
      assert.equal(result.items.length, 3);
    });

    it('Provide completion from schema declared in file with several documents', async () => {
      const documentContent1 = `# yaml-language-server: $schema=${uri} anothermodeline=value\n- `; // 149
      const content = `${documentContent1}|\n|---\n- `; // len: 156, pos: 149
      const result = await parseSetup(content);
      assert.equal(result.items.length, 3, `Expecting 3 items in completion but found ${result.items.length}`);

      const resultDoc2 = await parseSetup(content, content.length);
      assert.equal(resultDoc2.items.length, 0, `Expecting no items in completion but found ${resultDoc2.items.length}`);
    });

    it('should handle absolute path', async () => {
      const documentContent = `# yaml-language-server: $schema=${path.join(
        import.meta.dirname,
        './fixtures/testArrayMaxProperties.json'
      )} anothermodeline=value\n- `; // len: 142
      const content = `${documentContent}|\n|---\n- `; // len: 149, pos: 142
      const result = await parseSetup(content);
      assert.strictEqual(result.items.length, 3, `Expecting 3 items in completion but found ${result.items.length}`);
    });

    it('should handle relative path', async () => {
      const documentContent = `# yaml-language-server: $schema=./fixtures/testArrayMaxProperties.json anothermodeline=value\n- `; // 95
      const content = `${documentContent}\n---\n- `;
      const testTextDocument = setupSchemaIDTextDocument(content, path.join(import.meta.dirname, 'test.yaml'));
      yamlSettings.documents = new TextDocumentTestManager();
      (yamlSettings.documents as TextDocumentTestManager).set(testTextDocument);
      const result = await languageHandler.completionHandler({
        position: testTextDocument.positionAt(documentContent.length),
        textDocument: testTextDocument,
      });
      assert.strictEqual(result.items.length, 3, `Expecting 3 items in completion but found ${result.items.length}`);
    });

    const inlineSchemaLabel = 'Inline schema';

    it('should provide modeline completion on first character with no schema associated and no modeline yet', async () => {
      const testTextDocument = setupSchemaIDTextDocument('', path.join(import.meta.dirname, 'test.yaml'));
      yamlSettings.documents = new TextDocumentTestManager();
      (yamlSettings.documents as TextDocumentTestManager).set(testTextDocument);
      const result = withoutRegionCompletions(
        await languageHandler.completionHandler({
          position: testTextDocument.positionAt(0),
          textDocument: testTextDocument,
        })
      );
      assert.strictEqual(result.items.length, 1, `Expecting 1 item in completion but found ${result.items.length}`);
      assert.strictEqual(result.items[0].label, inlineSchemaLabel);
    });

    it('should not provide modeline completion on first character when schema is associated', async () => {
      const specificSchemaId = path.join(import.meta.dirname, 'test.yaml');
      const testTextDocument = setupSchemaIDTextDocument('', specificSchemaId);
      schemaProvider.addSchema(specificSchemaId, {
        type: 'object',
        properties: {
          name: {
            type: 'string',
          },
        },
      });
      yamlSettings.documents = new TextDocumentTestManager();
      (yamlSettings.documents as TextDocumentTestManager).set(testTextDocument);
      const result = withoutRegionCompletions(
        await languageHandler.completionHandler({
          position: testTextDocument.positionAt(0),
          textDocument: testTextDocument,
        })
      );
      assert.strictEqual(result.items.length, 1, `Expecting 1 item in completion but found ${result.items.length}`);
      assert.notStrictEqual(result.items[0].label, inlineSchemaLabel);
    });

    it('should not provide modeline completion on first character when modeline already present', async () => {
      const testTextDocument = setupSchemaIDTextDocument('# yaml-language-server:', path.join(import.meta.dirname, 'test.yaml'));
      yamlSettings.documents = new TextDocumentTestManager();
      (yamlSettings.documents as TextDocumentTestManager).set(testTextDocument);
      const result = await languageHandler.completionHandler({
        position: testTextDocument.positionAt(0),
        textDocument: testTextDocument,
      });
      assert.strictEqual(result.items.length, 0, `Expecting 0 item in completion but found ${result.items.length}`);
    });

    it('should provide schema id completion in modeline', async () => {
      const modeline = '# yaml-language-server: $schema=';
      const testTextDocument = setupSchemaIDTextDocument(modeline, path.join(import.meta.dirname, 'test.yaml'));
      yamlSettings.documents = new TextDocumentTestManager();
      (yamlSettings.documents as TextDocumentTestManager).set(testTextDocument);
      const result = await languageHandler.completionHandler({
        position: testTextDocument.positionAt(modeline.length),
        textDocument: testTextDocument,
      });
      assert.strictEqual(result.items.length, 1, `Expecting 1 item in completion but found ${result.items.length}`);
      assert.strictEqual(result.items[0].label, 'http://google.com/');
    });

    it('should provide schema id completion in modeline for any line', async () => {
      const modeline = 'foo:\n  bar\n# yaml-language-server: $schema=';
      const testTextDocument = setupSchemaIDTextDocument(modeline, path.join(import.meta.dirname, 'test.yaml'));
      yamlSettings.documents = new TextDocumentTestManager();
      (yamlSettings.documents as TextDocumentTestManager).set(testTextDocument);
      const result = await languageHandler.completionHandler({
        position: testTextDocument.positionAt(modeline.length),
        textDocument: testTextDocument,
      });
      assert.strictEqual(result.items.length, 1, `Expecting 1 item in completion but found ${result.items.length}`);
      assert.strictEqual(result.items[0].label, 'http://google.com/');
    });
  });

  describe('Configuration based indentation', () => {
    it('4 space indentation', async () => {
      const languageSettingsSetup = new ServiceSetup().withCompletion().withIndentation('    ');
      languageService.configure(languageSettingsSetup.languageSettings);
      schemaProvider.addSchema(SCHEMA_ID, {
        type: 'object',
        properties: {
          scripts: {
            type: 'object',
            properties: {
              sample: {
                type: 'string',
                enum: ['test'],
              },
              myOtherSample: {
                type: 'string',
                enum: ['test'],
              },
            },
          },
        },
      });
      const content = 'scripts:\n    sample: test\n    myOt|h|er'; // len: 37, pos: 34
      const completion = await parseSetup(content);
      assert.strictEqual(completion.items.length, 1);
      assert.deepStrictEqual(
        completion.items[0],
        createExpectedCompletion('myOtherSample', 'myOtherSample: ${1:test}', 2, 4, 2, 11, 10, 2, {
          documentation: '',
        })
      );
    });
  });

  describe('Bug fixes', () => {
    it('Object in array completion indetetion', async () => {
      schemaProvider.addSchema(SCHEMA_ID, {
        type: 'object',
        properties: {
          components: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                id: {
                  type: 'string',
                },
                settings: {
                  type: 'object',
                  required: ['data'],
                  properties: {
                    data: {
                      type: 'object',
                      required: ['arrayItems'],
                      properties: {
                        arrayItems: {
                          type: 'array',
                          items: {
                            type: 'object',
                            required: ['id'],
                            properties: {
                              show: {
                                type: 'boolean',
                                default: true,
                              },
                              id: {
                                type: 'string',
                              },
                            },
                          },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      });

      const content = 'components:\n  - id: jsakdh\n    setti'; // len: 36
      const completion = await parseSetup(content, 36);
      expect(completion.items).lengthOf(1);
      expect(completion.items[0].textEdit.newText).to.equal(
        'settings:\n  data:\n    arrayItems:\n      - show: ${1:true}\n        id: $2'
      );
    });

    it('Object completion', async () => {
      schemaProvider.addSchema(SCHEMA_ID, {
        type: 'object',
        properties: {
          env: {
            type: 'object',
            default: {
              KEY: 'VALUE',
            },
          },
        },
      });

      const content = 'env: '; // len: 5
      const result = await parseSetup(content, 5);
      assert.equal(result.items.length, 1);
      assert.deepEqual(
        result.items[0],
        createExpectedCompletion('Default value', '\n  ${1:KEY}: ${2:VALUE}\n', 0, 5, 0, 5, 9, 2, {
          detail: 'Default value',
        })
      );
    });

    it('Complex default object completion', async () => {
      schemaProvider.addSchema(SCHEMA_ID, {
        type: 'object',
        properties: {
          env: {
            type: 'object',
            default: {
              KEY: 'VALUE',
              KEY2: {
                TEST: 'TEST2',
              },
              KEY3: ['Test', 'Test2'],
            },
          },
        },
      });

      const content = 'env: '; // len: 5
      const result = await parseSetup(content, 5);
      assert.equal(result.items.length, 1);
      assert.deepEqual(
        result.items[0],
        createExpectedCompletion(
          'Default value',
          '\n  ${1:KEY}: ${2:VALUE}\n  ${3:KEY2}:\n    ${4:TEST}: ${5:TEST2}\n  ${6:KEY3}:\n    - ${7:Test}\n    - ${8:Test2}\n',
          0,
          5,
          0,
          5,
          9,
          2,
          {
            detail: 'Default value',
          }
        )
      );
    });

    it('should handle array schema without items', async () => {
      schemaProvider.addSchema(SCHEMA_ID, {
        type: 'array',
        items: {
          anyOf: [
            {
              type: 'object',
              properties: {
                fooBar: {
                  type: 'object',
                  properties: {
                    name: {
                      type: 'string',
                    },
                    aaa: {
                      type: 'array',
                    },
                  },
                  required: ['name', 'aaa'],
                },
              },
            },
          ],
        },
      });

      const content = '---\n- |\n|'; // len: 7, pos: 6
      const completion = await parseSetup(content);
      expect(completion.items).lengthOf(1);
      expect(completion.items[0].label).eq('fooBar');
      expect(completion.items[0].insertText).eq('fooBar:\n    name: $1\n    aaa:\n      - $2');
    });

    it('auto completion based on the list indentation', async () => {
      schemaProvider.addSchema(SCHEMA_ID, {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            prop1: {
              type: 'string',
            },
            prop2: {
              type: 'string',
            },
            Object: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  env_prop1: {
                    type: 'string',
                  },
                },
              },
            },
          },
        },
      });

      const content = '- prop1: value\n  object:\n  - env_prop1: value\n  '; // len: 48
      const completion = await parseSetup(content, 49);
      expect(completion.items).lengthOf(2);
      expect(completion.items[0].label).eq('prop2');
      expect(completion.items[0].insertText).eq('prop2: ');
    });

    it('should complete string which contains number in default value', async () => {
      schemaProvider.addSchema(SCHEMA_ID, {
        type: 'object',
        properties: {
          env: {
            type: 'integer',
            default: '1',
          },
          enum: {
            type: 'string',
            default: '1',
          },
        },
      });

      const content = 'enu|m|'; // len: 4, pos: 3
      const completion = await parseSetup(content);

      const enumItem = completion.items.find((i) => i.label === 'enum');
      expect(enumItem).to.not.undefined;
      expect(enumItem.textEdit.newText).equal('enum: ${1:"1"}');

      const envItem = completion.items.find((i) => i.label === 'env');
      expect(envItem).to.not.undefined;
      expect(envItem.textEdit.newText).equal('env: ${1:1}');
    });

    it('should use array property default when completing array property', async () => {
      schemaProvider.addSchema(SCHEMA_ID, {
        type: 'object',
        properties: {
          'foo-default-outside': {
            type: 'array',
            default: ['foo-default-outside'],
            items: {
              type: 'string',
            },
          },
        },
        required: ['foo-default-outside'],
      });

      const completion = await parseSetup('foo', 3);

      const defaultOutside = completion.items.find((i) => i.label === 'foo-default-outside');
      expect(defaultOutside).to.not.undefined;
      expect(defaultOutside.textEdit.newText).equal('foo-default-outside:\n  - ${1:foo-default-outside}');

      const nextItemContent = 'foo-default-outside:\n  - foo-default-outside\n  - ';
      const nextItemCompletion = await parseSetup(nextItemContent, nextItemContent.length);
      expect(nextItemCompletion.items).is.empty;
    });

    it('should use array item default when completing array property', async () => {
      schemaProvider.addSchema(SCHEMA_ID, {
        type: 'object',
        properties: {
          'foo-default-in-items': {
            type: 'array',
            items: {
              type: 'string',
              default: 'foo-default-in-items',
            },
          },
        },
        required: ['foo-default-in-items'],
      });

      const completion = await parseSetup('foo', 3);

      const defaultInItems = completion.items.find((i) => i.label === 'foo-default-in-items');
      expect(defaultInItems).to.not.undefined;
      expect(defaultInItems.textEdit.newText).equal('foo-default-in-items:\n  - ${1:foo-default-in-items}');

      const nextItemContent = 'foo-default-in-items:\n  - foo-default-in-items\n  - ';
      const nextItemCompletion = await parseSetup(nextItemContent, nextItemContent.length);
      const nextItemDefault = nextItemCompletion.items.find((i) => i.label === 'foo-default-in-items');
      expect(nextItemDefault).to.not.undefined;
      expect(nextItemDefault.textEdit.newText).equal('foo-default-in-items');
    });

    it('should prefer array property default over item default', async () => {
      schemaProvider.addSchema(SCHEMA_ID, {
        type: 'object',
        properties: {
          'foo-two-default': {
            type: 'array',
            default: ['foo-two-default'],
            items: {
              type: 'string',
              default: 'item-default',
            },
          },
        },
        required: ['foo-two-default'],
      });

      const completion = await parseSetup('foo', 3);

      const twoDefaults = completion.items.find((i) => i.label === 'foo-two-default');
      expect(twoDefaults).to.not.undefined;
      expect(twoDefaults.textEdit.newText).equal('foo-two-default:\n  - ${1:foo-two-default}');

      const nextItemContent = 'foo-two-default:\n  - foo-two-default\n  - ';
      const nextItemCompletion = await parseSetup(nextItemContent, nextItemContent.length);
      const nextItemDefault = nextItemCompletion.items.find((i) => i.label === 'item-default');
      expect(nextItemDefault).to.not.undefined;
      expect(nextItemDefault.textEdit.newText).equal('item-default');
    });

    it('should keep parent skeleton array defaults on separate snippet tab stops', async () => {
      schemaProvider.addSchema(SCHEMA_ID, {
        type: 'object',
        title: 'dummy',
        properties: {
          bar: {
            type: 'string',
            default: 'hello',
          },
          num: {
            type: 'number',
            default: '42',
          },
          'foo-two-default': {
            type: 'array',
            default: ['foo-two-default'],
            items: {
              type: 'string',
              default: 'item-default',
            },
          },
          'foo-default-in-items': {
            type: 'array',
            items: {
              type: 'string',
              default: 'foo-default-in-items',
            },
          },
          'foo-default-outside': {
            type: 'array',
            default: ['foo-default-outside'],
            items: {
              type: 'string',
            },
          },
        },
        required: ['foo-two-default', 'foo-default-in-items', 'foo-default-outside', 'bar', 'num'],
      });

      const completion = await parseSetup('dum|m|y');
      const dummy = completion.items.find((i) => i.label === 'dummy');

      expect(dummy).to.not.undefined;
      expect(dummy.textEdit.newText).equal(
        [
          'bar: hello',
          'num: 42',
          'foo-two-default:',
          '  - ${1:foo-two-default}',
          'foo-default-in-items:',
          '  - ${2:foo-default-in-items}',
          'foo-default-outside:',
          '  - ${3:foo-default-outside}',
        ].join('\n')
      );
    });

    it('should complete string which contains number in examples values', async () => {
      schemaProvider.addSchema(SCHEMA_ID, {
        type: 'object',
        properties: {
          fooBar: {
            type: 'string',
            examples: ['test', '1', 'true'],
          },
        },
      });

      const content = 'fooBar: |\n|'; // len: 9, pos: 8
      const completion = await parseSetup(content);

      const testItem = completion.items.find((i) => i.label === 'test');
      expect(testItem).to.not.undefined;
      expect(testItem.textEdit.newText).equal('test');

      const oneItem = completion.items.find((i) => i.label === '"1"');
      expect(oneItem).to.not.undefined;
      expect(oneItem.textEdit.newText).equal('"1"');

      const trueItem = completion.items.find((i) => i.label === '"true"');
      expect(trueItem).to.not.undefined;
      expect(trueItem.textEdit.newText).equal('"true"');
    });

    it('should provide label as string for examples completion item', async () => {
      schemaProvider.addSchema(SCHEMA_ID, {
        type: 'object',
        properties: {
          fooBar: {
            type: 'array',
            items: {
              type: 'string',
              examples: ['test'],
            },
          },
        },
      });

      const content = 'fooBar: |\n|'; // len: 9, pos: 8
      const completion = await parseSetup(content);

      expect(completion.items).length(1);
    });

    it('should provide completion for flow map', async () => {
      schemaProvider.addSchema(SCHEMA_ID, {
        type: 'object',
        properties: { A: { type: 'string', enum: ['a1', 'a2'] }, B: { type: 'string', enum: ['b1', 'b2'] } },
      });

      const content = '{A: |,| B: b1}'; // len: 12, pos: 4
      const completion = await parseSetup(content);
      expect(completion.items).lengthOf(2);
      expect(completion.items[0]).eql(
        createExpectedCompletion('a1', 'a1', 0, 4, 0, 4, 12, InsertTextFormat.Snippet, { documentation: undefined })
      );
      expect(completion.items[1]).eql(
        createExpectedCompletion('a2', 'a2', 0, 4, 0, 4, 12, InsertTextFormat.Snippet, { documentation: undefined })
      );
    });

    it('should provide completion for "null" enum value', async () => {
      schemaProvider.addSchema(SCHEMA_ID, {
        type: 'object',
        properties: {
          kind: {
            enum: ['project', null],
          },
        },
      });

      const content = 'kind: |\n|'; // len: 7, pos: 6
      const completion = await parseSetup(content);
      expect(completion.items).lengthOf(2);
      expect(completion.items[0]).eql(
        createExpectedCompletion('project', 'project', 0, 6, 0, 6, 12, InsertTextFormat.Snippet, { documentation: undefined })
      );
      expect(completion.items[1]).eql(
        createExpectedCompletion('null', 'null', 0, 6, 0, 6, 12, InsertTextFormat.Snippet, { documentation: undefined })
      );
    });

    it('should provide completion for empty file', async () => {
      schemaProvider.addSchema(SCHEMA_ID, {
        oneOf: [
          {
            type: 'object',
            description: 'dummy schema',
          },
          {
            properties: {
              kind: {
                type: 'string',
              },
            },
            type: 'object',
            additionalProperties: false,
          },
          {
            properties: {
              name: {
                type: 'string',
              },
            },
            type: 'object',
            additionalProperties: false,
          },
        ],
      });

      const content = ' \n\n|\n|'; // len: 4, pos: 3
      const completion = await parseSetup(content);
      expect(completion.items).lengthOf(2);
      expect(completion.items[0]).eql(
        createExpectedCompletion('kind', 'kind: ', 2, 0, 2, 0, 10, InsertTextFormat.Snippet, { documentation: '' })
      );
      expect(completion.items[1]).eql(
        createExpectedCompletion('name', 'name: ', 2, 0, 2, 0, 10, InsertTextFormat.Snippet, { documentation: '' })
      );
    });

    it('should not provide additional ":" on existing property completion', async () => {
      schemaProvider.addSchema(SCHEMA_ID, {
        type: 'object',
        properties: {
          kind: {
            type: 'string',
          },
        },
        required: ['kind'],
      });

      const content = 'kin|d|: 111\n'; // len: 10, pos: 3
      const completion = await parseSetup(content);
      expect(completion.items).lengthOf(2);
      expect(completion.items[0]).eql(
        createExpectedCompletion('kind', 'kind', 0, 0, 0, 4, 10, InsertTextFormat.Snippet, { documentation: '' })
      );
    });

    it('should not provide additional ":" on existing property completion when try to complete partial property', async () => {
      schemaProvider.addSchema(SCHEMA_ID, {
        type: 'object',
        properties: {
          kind: {
            type: 'string',
          },
        },
        required: ['kind'],
      });

      const content = 'k|i|: 111\n'; // len: 8, pos: 1
      const completion = await parseSetup(content);
      expect(completion.items).lengthOf(2);
      expect(completion.items[0]).eql(
        createExpectedCompletion('kind', 'kind', 0, 0, 0, 2, 10, InsertTextFormat.Snippet, { documentation: '' })
      );
    });

    it('should use markdownDescription for property completion', async () => {
      schemaProvider.addSchema(SCHEMA_ID, {
        type: 'object',
        properties: {
          kind: {
            type: 'string',
            description: 'Kind is a string value representing the REST',
            markdownDescription:
              '**kind** (string)\n\nKind is a string value representing the REST resource this object represents.',
          },
        },
        required: ['kind'],
      });

      const content = 'k|i|n'; // len: 3, pos: 1
      const completion = await parseSetup(content);
      expect(completion.items).lengthOf(2);
      expect(completion.items[0]).eql(
        createExpectedCompletion('kind', 'kind: ', 0, 0, 0, 3, 10, InsertTextFormat.Snippet, {
          documentation: {
            kind: MarkupKind.Markdown,
            value: '**kind** (string)\n\nKind is a string value representing the REST resource this object represents.',
          },
        })
      );
    });

    it('should follow $ref in additionalItems', async () => {
      schemaProvider.addSchema(SCHEMA_ID, {
        type: 'object',
        properties: {
          test: {
            $ref: '#/definitions/Recur',
          },
        },
        definitions: {
          Recur: {
            type: 'array',
            items: [
              {
                type: 'string',
                enum: ['and'],
              },
            ],
            additionalItems: {
              $ref: '#/definitions/Recur',
            },
          },
        },
      });

      const content = 'test:\n  - and\n  - - '; // len: 20

      const completion = await parseSetup(content, 20);
      expect(completion.items).lengthOf(1);
      expect(completion.items[0]).eql(
        createExpectedCompletion('and', 'and', 2, 6, 2, 6, 12, InsertTextFormat.Snippet, { documentation: undefined })
      );
    });

    it('should follow $ref in additionalItems: extra space after cursor', async () => {
      schemaProvider.addSchema(SCHEMA_ID, {
        type: 'object',
        properties: {
          test: {
            $ref: '#/definitions/Recur',
          },
        },
        definitions: {
          Recur: {
            type: 'array',
            items: [
              {
                type: 'string',
                enum: ['and'],
              },
            ],
            additionalItems: {
              $ref: '#/definitions/Recur',
            },
          },
        },
      });

      const content = 'test:\n  - and\n  - - | | '; // len: 22, pos: 20
      const completion = await parseSetup(content);
      expect(completion.items).lengthOf(1);
      expect(completion.items[0]).eql(
        createExpectedCompletion('and', 'and', 2, 6, 2, 8, 12, InsertTextFormat.Snippet, { documentation: undefined })
      );
    });

    it('should follow $ref in additionalItems for flow style array', async () => {
      schemaProvider.addSchema(SCHEMA_ID, {
        type: 'object',
        properties: {
          test: {
            $ref: '#/definitions/Recur',
          },
        },
        definitions: {
          Recur: {
            type: 'array',
            items: [
              {
                type: 'string',
                enum: ['and'],
              },
            ],
            additionalItems: {
              $ref: '#/definitions/Recur',
            },
          },
        },
      });

      const content = 'test:\n  - and\n  - |[|]'; // len: 20, pos: 18
      const completion = await parseSetup(content);
      expect(completion.items).lengthOf(1);
      expect(completion.items[0]).eql(
        createExpectedCompletion('and', 'and', 2, 4, 2, 4, 12, InsertTextFormat.Snippet, { documentation: undefined })
      );
    });

    it('completion should handle bad schema', async () => {
      const doc = setupSchemaIDTextDocument('foo:\n bar', 'bad-schema.yaml');
      yamlSettings.documents = new TextDocumentTestManager();
      (yamlSettings.documents as TextDocumentTestManager).set(doc);
      const result = await languageHandler.completionHandler({
        position: Position.create(0, 1),
        textDocument: doc,
      });

      expect(result.items).to.be.empty;
    });

    it('should convert to string non string completion label', async () => {
      schemaProvider.addSchema(SCHEMA_ID, {
        type: 'object',
        properties: {
          version: {
            default: 2.1,
            enum: [2, 2.1],
          },
        },
      });

      const content = 'version: '; // len: 9
      const completion = await parseSetup(content, 9);
      expect(completion.items).lengthOf(2);
      expect(completion.items[0]).eql(
        createExpectedCompletion('2', '2', 0, 9, 0, 9, 12, InsertTextFormat.Snippet, { documentation: undefined })
      );
      expect(completion.items[1]).eql(
        createExpectedCompletion('2.1', '2.1', 0, 9, 0, 9, 12, InsertTextFormat.Snippet, {
          documentation: undefined,
          detail: 'Default value',
        })
      );
    });
    it('required enum property completes with default value', async () => {
      schemaProvider.addSchema(SCHEMA_ID, {
        type: 'object',
        properties: {
          Mode: {
            type: 'integer',
            enum: [0, 1],
            default: 1,
          },
        },
        required: ['Mode'],
      });
      const completion = await parseSetup('', 0);
      expect(completion.items[0]).eql(
        createExpectedCompletion('Mode', 'Mode: 1', 0, 0, 0, 0, 10, InsertTextFormat.Snippet, { documentation: '' })
      );
    });
    it('enum completion should label the default value', async () => {
      schemaProvider.addSchema(SCHEMA_ID, {
        type: 'object',
        properties: {
          Mode: {
            type: 'integer',
            enum: [0, 1],
            default: 1,
          },
        },
      });

      const content = 'Mode: ';
      const completion = await parseSetup(content, content.length);

      const zero = completion.items.find((i) => i.label === '0');
      const one = completion.items.find((i) => i.label === '1');

      expect(zero, 'Expected enum option 0').to.not.be.undefined;
      expect(one, 'Expected enum option 1').to.not.be.undefined;

      expect(zero).eql(createExpectedCompletion('0', '0', 0, 6, 0, 6, 12, 2, { documentation: undefined }));
      expect(one).eql(
        createExpectedCompletion('1', '1', 0, 6, 0, 6, 12, 2, {
          documentation: undefined,
          detail: 'Default value',
        })
      );
    });
  });

  describe('Array completion', () => {
    it('Simple array object completion with "-" without any item', async () => {
      schemaProvider.addSchema(SCHEMA_ID, arrayCompletionSchema);
      const content = 'test_simpleArrayObject:\n  -';
      const result = await parseSetup(content, content.length);
      assert.equal(result.items.length, 2);
      assert.equal(result.items[0].label, 'obj1');
      assert.equal(result.items[0].insertText, ' obj1:\n    ');
    });

    it('Simple array object completion without "-" after array item', async () => {
      schemaProvider.addSchema(SCHEMA_ID, arrayCompletionSchema);
      const content = 'test_simpleArrayObject:\n  - obj1:\n      name: 1\n  ';
      const result = await parseSetup(content, content.length);
      assert.equal(result.items.length, 1);
      assert.equal(result.items[0].label, '- (array item) obj1');
    });

    it('Simple array object completion with "-" after array item', async () => {
      schemaProvider.addSchema(SCHEMA_ID, arrayCompletionSchema);
      const content = 'test_simpleArrayObject:\n  - obj1:\n      name: 1\n  -';
      const result = await parseSetup(content, content.length);
      assert.equal(result.items.length, 2);
      assert.equal(result.items[0].label, 'obj1');
      assert.equal(result.items[0].insertText, ' obj1:\n    ');
    });

    it('Array anyOf two objects completion with "- " without any item', async () => {
      schemaProvider.addSchema(SCHEMA_ID, arrayCompletionSchema);
      const content = 'test_array_anyOf_2objects:\n  - ';
      const result = await parseSetup(content, content.length);
      assert.equal(result.items.length, 4);
      assert.equal(result.items[0].label, 'obj1');
      assert.equal(result.items[0].kind, 10);
      assert.equal(result.items[1].label, 'obj1');
      assert.equal(result.items[1].kind, 7);
    });

    it('Array anyOf two objects completion with "-" without any item', async () => {
      schemaProvider.addSchema(SCHEMA_ID, arrayCompletionSchema);
      const content = 'test_array_anyOf_2objects:\n  -';
      const result = await parseSetup(content, content.length);
      assert.equal(result.items.length, 4);
      assert.equal(result.items[0].label, 'obj1');
      assert.equal(result.items[0].insertText, ' obj1:\n    ');
    });

    it('Simple array object completion without "-" before array empty item', async () => {
      schemaProvider.addSchema(SCHEMA_ID, arrayCompletionSchema);
      const content = 'test_simpleArrayObject:\n  |\n|  -'; // len: 30, pos: 26
      const result = await parseSetup(content);
      assert.equal(result.items.length, 1);
      assert.equal(result.items[0].label, '- (array item) obj1');
    });

    it('Array anyOf two objects completion without "-" after array item', async () => {
      schemaProvider.addSchema(SCHEMA_ID, arrayCompletionSchema);
      const content = 'test_array_anyOf_2objects:\n  - obj1:\n      name: 1\n  ';
      const result = await parseSetup(content, content.length);
      expect(result.items.map((i) => i.label)).deep.eq(['- (array item) obj1', '- (array item) obj2']);
    });

    it('Array nested anyOf without "-" should return all array items', async () => {
      schemaProvider.addSchema(SCHEMA_ID, arrayCompletionSchema);
      const content = 'test_array_nested_anyOf:\n  - obj1:\n    name:1\n  ';
      const result = await parseSetup(content, content.length);
      expect(result.items.map((i) => i.label)).deep.eq(['- (array item) obj1', '- (array item) obj2', '- (array item) obj3']);
    });

    it('Array anyOf two objects completion with "-" after array item', async () => {
      schemaProvider.addSchema(SCHEMA_ID, arrayCompletionSchema);
      const content = 'test_array_anyOf_2objects:\n  - obj1:\n      name: 1\n  -';
      const result = await parseSetup(content, content.length);
      assert.equal(result.items.length, 4);
      assert.equal(result.items[0].label, 'obj1');
      assert.equal(result.items[0].insertText, ' obj1:\n    ');
    });

    it('Array anyOf two objects completion indentation', async () => {
      schemaProvider.addSchema(SCHEMA_ID, arrayCompletionSchema);
      const content = 'test_array_anyOf_2objects:\n  - obj';
      const completion = await parseSetup(content, content.length);
      expect(completion.items.length).is.equal(4);
      const obj1 = completion.items.find((it) => it.label === 'obj1');
      expect(obj1).is.not.undefined;
      expect(obj1.textEdit.newText).equal('obj1:\n    ');
    });

    it('Autocomplete key in nested object while typing', async () => {
      schemaProvider.addSchema(SCHEMA_ID, {
        type: 'object',
        properties: {
          parent: {
            type: 'object',
            properties: {
              child: {
                type: 'object',
                properties: {
                  prop: {
                    type: 'string',
                    default: 'test',
                  },
                },
              },
            },
          },
        },
      });
      const content = 'parent:\n  child:\n    p';
      const result = await parseSetup(content, content.length);
      assert.strictEqual(result.items.length, 1);
      assert.deepEqual(
        result.items[0],
        createExpectedCompletion('prop', 'prop: ${1:test}', 2, 4, 2, 5, 10, 2, {
          documentation: '',
        })
      );
    });
  });

  describe('Parent Completion', () => {
    const obj1 = {
      properties: {
        type: {
          const: 'typeObj1',
        },
        options: {
          type: 'object',
          properties: {
            label: {
              type: 'string',
            },
          },
          required: ['label'],
        },
      },
      required: ['type', 'options'],
      type: 'object',
      description: 'Description1',
      title: 'Object1',
    };
    const obj2 = {
      properties: {
        type: {
          const: 'typeObj2',
        },
        options: {
          type: 'object',
          properties: {
            description: {
              type: 'string',
            },
          },
          required: ['description'],
        },
      },
      required: ['type', 'options'],
      type: 'object',
    };
    it('Should suggest all possible option in oneOf when content empty', async () => {
      const schema = {
        type: 'object',
        oneOf: [
          {
            additionalProperties: false,
            properties: {
              A: {
                type: 'string',
              },
            },
            required: ['A'],
          },
          {
            additionalProperties: false,
            properties: {
              B: {
                type: 'string',
              },
            },
            required: ['B'],
          },
        ],
      };
      schemaProvider.addSchema(SCHEMA_ID, schema);
      const content = '';
      const result = await parseSetup(content, content.length);

      expect(result.items.length).equal(4);
      expect(result.items[0]).to.deep.equal(
        createExpectedCompletion('A', 'A: ', 0, 0, 0, 0, 10, 2, {
          documentation: '',
        })
      );
      expect(result.items[2]).to.deep.equal(
        createExpectedCompletion('B', 'B: ', 0, 0, 0, 0, 10, 2, {
          documentation: '',
        })
      );
    });
    it('Should suggest complete object skeleton', async () => {
      const schema = {
        definitions: { obj1, obj2 },
        anyOf: [
          {
            $ref: '#/definitions/obj1',
          },
          {
            $ref: '#/definitions/obj2',
          },
        ],
      };
      schemaProvider.addSchema(SCHEMA_ID, schema);
      const content = '';
      const result = await parseSetup(content, content.length);

      expect(result.items.length).equal(5);
      expect(result.items[0]).to.deep.equal(
        createExpectedCompletion('type', 'type: ${1|typeObj1,typeObj2|}', 0, 0, 0, 0, 10, 2, { documentation: '' })
      );
      expect(result.items[1]).to.deep.equal(
        createExpectedCompletion('Object1', 'type: typeObj1\noptions:\n  label: ', 0, 0, 0, 0, 7, 2, {
          documentation: {
            kind: 'markdown',
            value: 'Description1\n\n----\n\n```yaml\ntype: typeObj1\noptions:\n  label: \n```',
          },
          sortText: '_Object1',
        })
      );
      expect(result.items[2]).to.deep.equal(
        createExpectedCompletion('options', 'options:\n  label: ', 0, 0, 0, 0, 10, 2, { documentation: '' })
      );
      expect(result.items[3]).to.deep.equal(
        createExpectedCompletion('obj2', 'type: typeObj2\noptions:\n  description: ', 0, 0, 0, 0, 7, 2, {
          documentation: {
            kind: 'markdown',
            value: '```yaml\ntype: typeObj2\noptions:\n  description: \n```',
          },
          sortText: '_obj2',
        })
      );
      expect(result.items[4]).to.deep.equal(
        createExpectedCompletion('options', 'options:\n  description: ', 0, 0, 0, 0, 10, 2, { documentation: '' })
      );
    });

    it('Should suggest complete object skeleton - array', async () => {
      const schema = {
        definitions: { obj1, obj2 },
        items: {
          anyOf: [
            {
              $ref: '#/definitions/obj1',
            },
            {
              $ref: '#/definitions/obj2',
            },
          ],
        },
        type: 'array',
      };
      schemaProvider.addSchema(SCHEMA_ID, schema);
      const content = '- ';
      const result = await parseSetup(content, content.length);

      expect(result.items.length).equal(5);
      expect(result.items[0]).to.deep.equal(
        createExpectedCompletion('type', 'type: ${1|typeObj1,typeObj2|}', 0, 2, 0, 2, 10, 2, { documentation: '' })
      );
      expect(result.items[1]).to.deep.equal(
        createExpectedCompletion('Object1', 'type: typeObj1\n  options:\n    label: ', 0, 2, 0, 2, 7, 2, {
          documentation: {
            kind: 'markdown',
            value: 'Description1\n\n----\n\n```yaml\n  type: typeObj1\n  options:\n    label: \n```',
          },
          sortText: '_Object1',
        })
      );
      expect(result.items[2]).to.deep.equal(
        createExpectedCompletion('options', 'options:\n    label: ', 0, 2, 0, 2, 10, 2, { documentation: '' })
      );
      expect(result.items[3]).to.deep.equal(
        createExpectedCompletion('obj2', 'type: typeObj2\n  options:\n    description: ', 0, 2, 0, 2, 7, 2, {
          documentation: {
            kind: 'markdown',
            value: '```yaml\n  type: typeObj2\n  options:\n    description: \n```',
          },
          sortText: '_obj2',
        })
      );
      expect(result.items[4]).to.deep.equal(
        createExpectedCompletion('options', 'options:\n    description: ', 0, 2, 0, 2, 10, 2, { documentation: '' })
      );
    });
    it('Should not aggregate suggested text from different schemas', async () => {
      const schema = {
        definitions: { obj1, obj2 },
        anyOf: [
          {
            $ref: '#/definitions/obj1',
          },
          {
            $ref: '#/definitions/obj1',
          },
        ],
      };
      schemaProvider.addSchema(SCHEMA_ID, schema);
      const content = '';
      const result = await parseSetup(content, content.length);

      expect(result.items.length).equal(3);
      expect(result.items[1]).to.deep.equal(
        createExpectedCompletion('Object1', 'type: typeObj1\noptions:\n  label: ', 0, 0, 0, 0, 7, 2, {
          documentation: {
            kind: 'markdown',
            value: 'Description1\n\n----\n\n```yaml\ntype: typeObj1\noptions:\n  label: \n```',
          },
          sortText: '_Object1',
        })
      );
    });
    it('Should suggest rest of the parent object', async () => {
      const schema = {
        definitions: { obj1 },
        $ref: '#/definitions/obj1',
      };
      schemaProvider.addSchema(SCHEMA_ID, schema);
      const content = 'type: typeObj1\n';
      const result = await parseSetup(content, content.length);

      expect(result.items.length).equal(2);
      expect(result.items[1]).to.deep.equal(
        createExpectedCompletion('Object1', 'options:\n  label: ', 1, 0, 1, 0, 7, 2, {
          documentation: {
            kind: 'markdown',
            value: 'Description1\n\n----\n\n```yaml\noptions:\n  label: \n```',
          },
          sortText: '_Object1',
        })
      );
    });
    it('Should reindex $x', async () => {
      const schema = {
        properties: {
          options: {
            type: 'object',
            properties: {
              label: {
                type: 'string',
              },
            },
            required: ['label'],
          },
          prop1: {
            type: 'string',
          },
        },
        required: ['type', 'options', 'prop1'],
        type: 'object',
      };
      schemaProvider.addSchema(SCHEMA_ID, schema);
      const content = '';
      const result = await parseSetup(content, content.length);

      expect(result.items.length).equal(3);
      expect(result.items[1]).to.deep.equal(
        createExpectedCompletion('object', 'options:\n  label: $1\nprop1: $2', 0, 0, 0, 0, 7, 2, {
          documentation: {
            kind: 'markdown',
            value: '```yaml\noptions:\n  label: \nprop1: \n```',
          },
          sortText: '_object',
        })
      );
    });
    it('object completion with default boolean and default integer', async () => {
      schemaProvider.addSchema(SCHEMA_ID, {
        type: 'object',
        properties: {
          env: {
            type: 'object',
            properties: {
              val: {
                type: 'boolean',
                default: false,
              },
            },
            required: ['val'],
          },
          salad: {
            type: 'integer',
            default: 0,
          },
        },
        required: ['env', 'salad'],
      });

      const content = '';
      const result = await parseSetup(content, 0);

      assert.equal(result.items.length, 3);
      assert.deepEqual(
        result.items[1],
        createExpectedCompletion('object', 'env:\n  val: ${1:false}\nsalad: 0', 0, 0, 0, 0, 7, 2, {
          sortText: '_object',
          documentation: {
            kind: 'markdown',
            value: '```yaml\nenv:\n  val: false\nsalad: 0\n```',
          },
        })
      );
    });
    describe('Select parent skeleton first', () => {
      beforeEach(() => {
        const languageSettingsSetup = new ServiceSetup().withCompletion();
        languageSettingsSetup.languageSettings.parentSkeletonSelectedFirst = true;
        languageService.configure(languageSettingsSetup.languageSettings);
      });
      it('Should suggest complete object skeleton', async () => {
        const schema = {
          definitions: { obj1, obj2 },
          anyOf: [
            {
              $ref: '#/definitions/obj1',
            },
            {
              $ref: '#/definitions/obj2',
            },
          ],
        };
        schemaProvider.addSchema(SCHEMA_ID, schema);
        const content = '';
        const result = await parseSetup(content, content.length);

        expect(result.items.map((i) => i.label)).to.have.members(['Object1', 'obj2']);
      });
      it('Should suggest complete object skeleton - nested', async () => {
        const schema = {
          definitions: { obj1, obj2 },
          properties: {
            name: {
              anyOf: [
                {
                  $ref: '#/definitions/obj1',
                },
                {
                  $ref: '#/definitions/obj2',
                },
              ],
            },
          },
        };
        schemaProvider.addSchema(SCHEMA_ID, schema);
        const content = 'name:\n  ';
        const result = await parseSetup(content, content.length);

        expect(result.items.map((i) => i.label)).to.have.members(['Object1', 'obj2']);
      });
      it('Should suggest complete object skeleton - array', async () => {
        const schema = {
          definitions: { obj1, obj2 },
          items: {
            anyOf: [
              {
                $ref: '#/definitions/obj1',
              },
              {
                $ref: '#/definitions/obj2',
              },
            ],
          },
          type: 'array',
        };
        schemaProvider.addSchema(SCHEMA_ID, schema);
        const content = '- ';
        const result = await parseSetup(content, content.length);

        expect(result.items.map((i) => i.label)).to.have.members(['Object1', 'obj2']);
      });
      it('Should suggest rest of the parent object', async () => {
        const schema = {
          definitions: { obj1 },
          $ref: '#/definitions/obj1',
        };
        schemaProvider.addSchema(SCHEMA_ID, schema);
        const content = 'type: typeObj1\n';
        const result = await parseSetup(content, content.length);

        expect(result.items.map((i) => i.label)).to.have.members(['options', 'Object1']);
      });
      it('Should suggest all feature when user is typing', async () => {
        const schema = {
          definitions: { obj1 },
          $ref: '#/definitions/obj1',
        };
        schemaProvider.addSchema(SCHEMA_ID, schema);
        const content = 'ty';
        const result = await parseSetup(content, content.length);

        expect(result.items.map((i) => i.label)).to.have.members(['type', 'options', 'Object1']);
      });
      it('Should suggest all properties in empty yaml with now required props', async () => {
        const schema = {
          properties: {
            fruit: {},
            vegetable: {},
          },
        };
        schemaProvider.addSchema(SCHEMA_ID, schema);
        const content = '';
        const result = await parseSetup(content, content.length);

        expect(result.items.map((i) => i.label)).to.have.members(['fruit', 'vegetable']);
      });
    });
    describe('Custom tags completion', () => {
      const customTagLabels = (result: CompletionList): string[] =>
        result.items.map((i) => i.label).filter((label) => label === '!Ref' || label === '!Sub');

      beforeEach(() => {
        languageService.configure(new ServiceSetup().withCompletion().withCustomTags(['!Ref', '!Sub sequence']).languageSettings);
      });

      it('Should offer custom tags when the word is empty', async () => {
        const content = 'key: ';
        const result = await parseSetup(content, content.length);
        expect(customTagLabels(result)).to.have.members(['!Ref', '!Sub']);
      });

      it('Should offer custom tags when the word starts with !', async () => {
        const content = 'key: !R';
        const result = await parseSetup(content, content.length);
        expect(customTagLabels(result)).to.have.members(['!Ref', '!Sub']);
      });

      it('Should offer custom tags in a flow sequence', async () => {
        const content = 'key: [!R';
        const result = await parseSetup(content, content.length);
        expect(customTagLabels(result)).to.have.members(['!Ref', '!Sub']);
      });

      it('Should offer custom tags in a block sequence', async () => {
        const content = 'key:\n  - !R';
        const result = await parseSetup(content, content.length);
        expect(customTagLabels(result)).to.have.members(['!Ref', '!Sub']);
      });

      it('Should not offer custom tags when typing a plain word after a tag', async () => {
        const content = 'key: !Ref MyBu';
        const result = await parseSetup(content, content.length);
        expect(customTagLabels(result)).to.be.empty;
        expect(result.items).to.be.empty;
      });

      it('Should not offer custom tags when typing a plain word', async () => {
        const content = 'key: abc';
        const result = await parseSetup(content, content.length);
        expect(customTagLabels(result)).to.be.empty;
        expect(result.items).to.be.empty;
      });

      it('Should not offer custom tags inside a comment', async () => {
        const content = '# !R';
        const result = await parseSetup(content, content.length);
        expect(customTagLabels(result)).to.be.empty;
        expect(result.items).to.be.empty;
      });
    });
    it('Should function when settings are undefined', async () => {
      languageService.configure({ completion: true });
      const content = '';
      await parseSetup(content, 0);
    });
  });

  describe('Region snippets', () => {
    async function getRegionItems(content: string): Promise<CompletionList['items']> {
      const position = content.indexOf('^');
      const testTextDocument = setupSchemaIDTextDocument(content.replace('^', ''));
      yamlSettings.documents = new TextDocumentTestManager();
      (yamlSettings.documents as TextDocumentTestManager).set(testTextDocument);
      const result = await languageHandler.completionHandler({
        position: testTextDocument.positionAt(position),
        textDocument: testTextDocument,
      });
      return result.items.filter((item) => item.label === '#region' || item.label === '#endregion');
    }

    async function getRegionLabels(content: string): Promise<string[]> {
      return (await getRegionItems(content)).map((item) => item.label);
    }

    it('should suggest on an empty line', async () => {
      assert.deepEqual(await getRegionLabels('tasks:\n  - build\n  ^\n'), ['#region']);
    });

    it('should suggest when typing a comment', async () => {
      assert.deepEqual(await getRegionLabels('tasks:\n  - build\n  #reg^\n'), ['#region']);
    });

    it('should suggest with a schema', async () => {
      schemaProvider.addSchema(SCHEMA_ID, {
        type: 'object',
        properties: {
          name: { type: 'string' },
        },
      });
      assert.deepEqual(await getRegionLabels('^'), ['#region']);
    });

    it('should suggest without a schema', async () => {
      assert.deepEqual(await getRegionLabels('^'), ['#region']);
    });

    it('should not suggest on a line with a key being typed', async () => {
      assert.deepEqual(await getRegionLabels('na^'), []);
    });

    it('should not suggest in a comment after a value', async () => {
      assert.deepEqual(await getRegionLabels('name: value #^'), []);
    });

    it('should not suggest when typing a comment inside a block scalar', async () => {
      assert.deepEqual(await getRegionLabels('script: |\n  #^'), []);
    });

    it('should not suggest on an empty line inside a block scalar', async () => {
      assert.deepEqual(await getRegionLabels('script: |\n  foo\n^\n  bar\n'), []);
    });

    it('should not suggest inside a multi-line quoted scalar', async () => {
      assert.deepEqual(await getRegionLabels('name: "foo\n  #^\n  bar"\n'), []);
    });

    it('should replace the typed comment', async () => {
      const items = await getRegionItems('tasks:\n  #reg^\n');
      assert.deepEqual(items[0].textEdit, TextEdit.replace(Range.create(1, 2, 1, 6), '#region ${1:RegionName}'));
    });

    it('should insert at the cursor on an empty line', async () => {
      const items = await getRegionItems('tasks:\n  ^\n');
      assert.deepEqual(items[0].textEdit, TextEdit.replace(Range.create(1, 2, 1, 2), '#region ${1:RegionName}'));
    });

    it('should select RegionName as a placeholder', async () => {
      const [item] = await getRegionItems('^');
      assert.equal(item.insertTextFormat, InsertTextFormat.Snippet);
      assert.equal(item.textEdit.newText, '#region ${1:RegionName}');
    });

    it('should sort below schema keys', async () => {
      schemaProvider.addSchema(SCHEMA_ID, {
        type: 'object',
        properties: {
          zzz: { type: 'string' },
          '~key': { type: 'string' },
        },
      });
      const content = '#region a\n';
      const testTextDocument = setupSchemaIDTextDocument(content);
      yamlSettings.documents = new TextDocumentTestManager();
      (yamlSettings.documents as TextDocumentTestManager).set(testTextDocument);
      const result = await languageHandler.completionHandler({
        position: Position.create(1, 0),
        textDocument: testTextDocument,
      });
      const sorted = result.items
        .map((item) => ({ label: item.label, sortText: item.sortText || item.label }))
        .sort((x, y) => (x.sortText < y.sortText ? -1 : 1))
        .map((item) => item.label);
      assert.deepEqual(sorted.slice(-2), ['#region', '#endregion']);
      assert.ok(sorted.includes('zzz') && sorted.includes('~key'));
    });

    it('should suggest #endregion after an unclosed #region', async () => {
      assert.deepEqual(await getRegionLabels('#region a\nfoo: bar\n^'), ['#region', '#endregion']);
    });

    it('should replace the typed comment with #endregion', async () => {
      const items = await getRegionItems('#region a\nfoo: bar\n#end^');
      assert.deepEqual(items[1].textEdit, TextEdit.replace(Range.create(2, 0, 2, 4), '#endregion'));
    });

    it('should not suggest #endregion without a #region above', async () => {
      assert.deepEqual(await getRegionLabels('foo: bar\n^\n#region a\n'), ['#region']);
    });

    it('should not suggest #endregion when the #region above is closed', async () => {
      assert.deepEqual(await getRegionLabels('#region a\nfoo: bar\n#endregion\n^'), ['#region']);
    });

    it('should not suggest #endregion when the #region above is closed below', async () => {
      assert.deepEqual(await getRegionLabels('#region a\n^\n#endregion\n'), ['#region']);
    });

    it('should suggest #endregion for a nested region inside a closed one', async () => {
      assert.deepEqual(await getRegionLabels('#region a\n#region b\n^\n#endregion\n'), ['#region', '#endregion']);
    });

    it('should ignore a #region inside a block scalar', async () => {
      assert.deepEqual(await getRegionLabels('script: |\n  #region a\nfoo: bar\n^'), ['#region']);
    });

    it('should suggest #endregion for a #region in a previous document', async () => {
      assert.deepEqual(await getRegionLabels('#region a\nfoo: bar\n---\nbaz: qux\n^'), ['#region', '#endregion']);
    });

    it('should handle CRLF line endings', async () => {
      const items = await getRegionItems('#region a\r\nfoo: bar\r\n#end^\r\nbaz: qux\r\n');
      assert.deepEqual(
        items.map((item) => item.textEdit),
        [
          TextEdit.replace(Range.create(2, 0, 2, 4), '#region ${1:RegionName}'),
          TextEdit.replace(Range.create(2, 0, 2, 4), '#endregion'),
        ]
      );
    });
  });
});
