/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Red Hat. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, it, before, after, afterEach } from 'node:test';
import type { TestCustomSchemaProvider } from './utils/testHelper.js';
import { SCHEMA_ID, setupLanguageService, setupSchemaIDTextDocument, getDiagnosticMessage } from './utils/testHelper.js';
import { createDiagnosticWithData, createExpectedError } from './utils/verifyError.js';
import { ServiceSetup } from './utils/serviceSetup.js';
import {
  StringTypeError,
  BooleanTypeError,
  ArrayTypeError,
  ObjectTypeError,
  IncludeWithoutValueError,
  BlockMappingEntryError,
  DuplicateKeyError,
  propertyIsNotAllowed,
  MissingRequiredPropWarning,
} from './utils/errorMessages.js';
import assert from 'assert';
import type { Diagnostic } from 'vscode-languageserver-types';
import { DiagnosticSeverity, Position } from 'vscode-languageserver-types';
import { expect } from 'chai';
import type { SettingsState } from '../src/yamlSettings.js';
import { TextDocumentTestManager } from '../src/yamlSettings.js';
import type { ValidationHandler } from '../src/languageserver/handlers/validationHandlers.js';
import type { LanguageService } from '../src/languageservice/yamlLanguageService.js';
import type { IProblem } from '../src/languageservice/parser/schemaValidation/baseValidator.js';
import type { JSONSchema } from '../src/languageservice/jsonSchema.js';
import type { TestTelemetry } from './utils/testsTypes.js';
import { ErrorCode } from '../src/languageservice/jsonLanguageTypes.js';
import { YAMLSchemaService } from '../src/languageservice/services/yamlSchemaService.js';
import { YAMLValidation } from '../src/languageservice/services/yamlValidation.js';
import { DEFAULT_KUBERNETES_SCHEMA_VERSION } from '../src/languageservice/utils/schemaUrls.js';

import multipleSimilarSchemas from './fixtures/testMultipleSimilarSchema.json' with { type: 'json' };

const KUBERNETES_SCHEMA_URL = `https://raw.githubusercontent.com/yannh/kubernetes-json-schema/master/${DEFAULT_KUBERNETES_SCHEMA_VERSION}-standalone-strict/all.json`;

describe('Validation Tests', () => {
  let languageSettingsSetup: ServiceSetup;
  let validationHandler: ValidationHandler;
  let languageService: LanguageService;
  let yamlSettings: SettingsState;
  let telemetry: TestTelemetry;
  let schemaProvider: TestCustomSchemaProvider;

  before(() => {
    languageSettingsSetup = new ServiceSetup()
      .withValidate()
      .withCompletion()
      .withSchemaFileMatch({ uri: KUBERNETES_SCHEMA_URL, fileMatch: ['.drone.yml'] })
      .withSchemaFileMatch({ uri: 'https://json.schemastore.org/drone', fileMatch: ['.drone.yml'] })
      .withSchemaFileMatch({ uri: KUBERNETES_SCHEMA_URL, fileMatch: ['test.yml'] })
      .withSchemaFileMatch({
        uri: 'https://raw.githubusercontent.com/composer/composer/master/res/composer-schema.json',
        fileMatch: ['test.yml'],
      });
    const {
      languageService: langService,
      validationHandler: valHandler,
      yamlSettings: settings,
      telemetry: testTelemetry,
      schemaProvider: testSchemaProvider,
    } = setupLanguageService(languageSettingsSetup.languageSettings);
    languageService = langService;
    validationHandler = valHandler;
    yamlSettings = settings;
    telemetry = testTelemetry;
    schemaProvider = testSchemaProvider;
  });

  function parseSetup(content: string, customSchemaID?: string): Promise<Diagnostic[]> {
    const testTextDocument = setupSchemaIDTextDocument(content, customSchemaID);
    yamlSettings.documents = new TextDocumentTestManager();
    (yamlSettings.documents as TextDocumentTestManager).set(testTextDocument);
    return validationHandler.validateTextDocument(testTextDocument);
  }

  function configureCustomTags(customTags: string[]): void {
    languageSettingsSetup.languageSettings.customTags = customTags;
    languageService.configure(languageSettingsSetup.languageSettings);
  }

  afterEach(() => {
    configureCustomTags([]);
    schemaProvider.deleteSchema(SCHEMA_ID);
  });

  it('returns a schema-load diagnostic on root for the IBM schema 404', async () => {
    const schemaUri = 'https://ibm.com/schemas/zosconfig/v0/meta/zos_meta.schema.json';
    const response = '<!DOCTYPE html><html>404 Not Found<script>JSON.parse(data)</script></html>';
    const requests: string[] = [];
    const service = new YAMLSchemaService(async (uri) => {
      requests.push(uri);
      throw response;
    });
    const validation = new YAMLValidation(service);
    validation.configure({ validate: true, customTags: [], yamlVersion: '1.2' });
    const document = setupSchemaIDTextDocument(`# yaml-language-server: $schema=${schemaUri}\nroot:\n  content: words`);

    const diagnostics = await validation.doValidation(document);

    assert.strictEqual(diagnostics.length, 1);
    assert.strictEqual(getDiagnosticMessage(diagnostics[0]), `Unable to load schema from '${schemaUri}': ${response}.`);
    assert.strictEqual(diagnostics[0].code, ErrorCode.SchemaResolveError);
    assert.deepStrictEqual(diagnostics[0].range, {
      start: Position.create(1, 0),
      end: Position.create(1, 1),
    });
    assert.deepStrictEqual(requests, [schemaUri]);
  });

  describe('Boolean tests', () => {
    it('Boolean true test', async () => {
      schemaProvider.addSchema(SCHEMA_ID, {
        type: 'object',
        properties: {
          analytics: {
            type: 'boolean',
          },
        },
      });
      const content = 'analytics: true';
      const result = await parseSetup(content);
      assert.equal(result.length, 0);
    });

    it('Basic false test', async () => {
      schemaProvider.addSchema(SCHEMA_ID, {
        type: 'object',
        properties: {
          analytics: {
            type: 'boolean',
          },
        },
      });
      const content = 'analytics: false';
      const result = await parseSetup(content);
      assert.equal(result.length, 0);
    });

    it('Test that boolean value without quotations is valid', async () => {
      schemaProvider.addSchema(SCHEMA_ID, {
        type: 'object',
        properties: {
          analytics: {
            type: 'boolean',
          },
        },
      });
      const content = '%YAML 1.1\n---\nanalytics: no';
      const result = await parseSetup(content);
      assert.equal(result.length, 0);
    });

    it('Test that boolean value in quotations is interpreted as string not boolean', async () => {
      schemaProvider.addSchema(SCHEMA_ID, {
        type: 'object',
        properties: {
          analytics: {
            type: 'boolean',
          },
        },
      });
      const content = 'analytics: "no"';
      const result = await parseSetup(content);
      assert.strictEqual(result.length, 1);
      assert.deepStrictEqual(
        result[0],
        createDiagnosticWithData(
          BooleanTypeError,
          0,
          11,
          0,
          15,
          DiagnosticSeverity.Error,
          `yaml-schema: file:///${SCHEMA_ID}`,
          `file:///${SCHEMA_ID}`
        )
      );
    });

    it('Error on incorrect value type (boolean)', async () => {
      schemaProvider.addSchema(SCHEMA_ID, {
        type: 'object',
        properties: {
          cwd: {
            type: 'string',
          },
        },
      });
      const content = 'cwd: False';
      const result = await parseSetup(content);
      assert.equal(result.length, 1);
      assert.deepEqual(
        result[0],
        createDiagnosticWithData(
          StringTypeError,
          0,
          5,
          0,
          10,
          DiagnosticSeverity.Error,
          `yaml-schema: file:///${SCHEMA_ID}`,
          `file:///${SCHEMA_ID}`
        )
      );
    });

    it('Test that boolean value can be used in enum', async () => {
      schemaProvider.addSchema(SCHEMA_ID, {
        type: 'object',
        properties: {
          analytics: {
            enum: [true, false],
          },
        },
      });
      const content = 'analytics: true';
      const result = await parseSetup(content);
      assert.deepStrictEqual(result, []);
    });

    it('Test that boolean value can be used in const', async () => {
      schemaProvider.addSchema(SCHEMA_ID, {
        type: 'object',
        properties: {
          analytics: {
            const: true,
          },
        },
      });
      const content = 'analytics: true';
      const result = await parseSetup(content);
      assert.deepStrictEqual(result, []);
    });

    it('Test object enum value containing a nested boolean', async () => {
      schemaProvider.addSchema(SCHEMA_ID, {
        type: 'object',
        properties: {
          parameter: {
            type: 'object',
            enum: [
              {
                required: true,
              },
            ],
          },
        },
      });
      const content = 'parameter:\n  required: true';
      const result = await parseSetup(content);
      assert.deepStrictEqual(result, []);
    });

    it('Test array enum value containing a nested boolean', async () => {
      schemaProvider.addSchema(SCHEMA_ID, {
        type: 'object',
        properties: {
          flags: {
            type: 'array',
            enum: [[true]],
          },
        },
      });
      const content = 'flags:\n  - true';
      const result = await parseSetup(content);
      assert.deepStrictEqual(result, []);
    });

    it('Test object const value containing a nested boolean', async () => {
      schemaProvider.addSchema(SCHEMA_ID, {
        type: 'object',
        properties: {
          parameter: {
            type: 'object',
            const: {
              required: true,
            },
          },
        },
      });
      const content = 'parameter:\n  required: true';
      const result = await parseSetup(content);
      assert.deepStrictEqual(result, []);
    });

    it('Test array const value containing a nested boolean', async () => {
      schemaProvider.addSchema(SCHEMA_ID, {
        type: 'object',
        properties: {
          flags: {
            type: 'array',
            const: [true],
          },
        },
      });
      const content = 'flags:\n  - true';
      const result = await parseSetup(content);
      assert.deepStrictEqual(result, []);
    });

    it('Test that YAML 1.1 boolean "True" can be used in enum', async () => {
      // This test requires YAML 1.1 mode where "True" is parsed as a boolean
      languageService.configure(languageSettingsSetup.withYamlVersion('1.1').languageSettings);
      schemaProvider.addSchema(SCHEMA_ID, {
        type: 'object',
        properties: {
          enabled: {
            enum: [true, false],
          },
        },
      });
      const content = 'enabled: True';
      const result = await parseSetup(content);
      assert.deepStrictEqual(result, []);
      // Reset to default YAML version
      languageService.configure(languageSettingsSetup.withYamlVersion('1.2').languageSettings);
    });

    it('Test that YAML 1.1 boolean "False" can be used in enum', async () => {
      languageService.configure(languageSettingsSetup.withYamlVersion('1.1').languageSettings);
      schemaProvider.addSchema(SCHEMA_ID, {
        type: 'object',
        properties: {
          enabled: {
            enum: [true, false],
          },
        },
      });
      const content = 'enabled: False';
      const result = await parseSetup(content);
      assert.deepStrictEqual(result, []);
      languageService.configure(languageSettingsSetup.withYamlVersion('1.2').languageSettings);
    });

    it('Test that YAML 1.1 boolean "yes" can be used with const', async () => {
      languageService.configure(languageSettingsSetup.withYamlVersion('1.1').languageSettings);
      schemaProvider.addSchema(SCHEMA_ID, {
        type: 'object',
        properties: {
          confirmed: {
            const: true,
          },
        },
      });
      const content = 'confirmed: yes';
      const result = await parseSetup(content);
      assert.deepStrictEqual(result, []);
      languageService.configure(languageSettingsSetup.withYamlVersion('1.2').languageSettings);
    });

    it('Test that YAML 1.1 boolean "no" can be used with const', async () => {
      languageService.configure(languageSettingsSetup.withYamlVersion('1.1').languageSettings);
      schemaProvider.addSchema(SCHEMA_ID, {
        type: 'object',
        properties: {
          disabled: {
            const: false,
          },
        },
      });
      const content = 'disabled: no';
      const result = await parseSetup(content);
      assert.deepStrictEqual(result, []);
      languageService.configure(languageSettingsSetup.withYamlVersion('1.2').languageSettings);
    });
  });

  describe('String tests', () => {
    it('Test that boolean inside of quotations is of type string', async () => {
      schemaProvider.addSchema(SCHEMA_ID, {
        type: 'object',
        properties: {
          analytics: {
            type: 'string',
          },
        },
      });
      const content = 'analytics: "no"';
      const result = await parseSetup(content);
      assert.equal(result.length, 0);
    });

    it('Type string validates under children', async () => {
      schemaProvider.addSchema(SCHEMA_ID, {
        type: 'object',
        properties: {
          scripts: {
            type: 'object',
            properties: {
              register: {
                type: 'string',
              },
            },
          },
        },
      });
      const content = 'registry:\n  register: file://test_url';
      const result = await parseSetup(content);
      assert.equal(result.length, 0);
    });

    it('Type String does not error on valid node', async () => {
      schemaProvider.addSchema(SCHEMA_ID, {
        type: 'object',
        properties: {
          cwd: {
            type: 'string',
          },
        },
      });
      const content = 'cwd: this';
      const result = await parseSetup(content);
      assert.equal(result.length, 0);
    });

    it('Error on incorrect value type (string)', async () => {
      schemaProvider.addSchema(SCHEMA_ID, {
        type: 'object',
        properties: {
          analytics: {
            type: 'boolean',
          },
        },
      });
      const content = 'analytics: hello';
      const result = await parseSetup(content);
      assert.equal(result.length, 1);
      assert.deepEqual(
        result[0],
        createDiagnosticWithData(
          BooleanTypeError,
          0,
          11,
          0,
          16,
          DiagnosticSeverity.Error,
          `yaml-schema: file:///${SCHEMA_ID}`,
          `file:///${SCHEMA_ID}`
        )
      );
    });

    it('Test that boolean is invalid when no strings present and schema wants string', async () => {
      schemaProvider.addSchema(SCHEMA_ID, {
        type: 'object',
        properties: {
          cwd: {
            type: 'string',
          },
        },
      });
      const content = '%YAML 1.1\n---\ncwd: no';
      const result = await parseSetup(content);
      assert.equal(result.length, 1);
      assert.deepEqual(
        result[0],
        createDiagnosticWithData(
          StringTypeError,
          2,
          5,
          2,
          7,
          DiagnosticSeverity.Error,
          `yaml-schema: file:///${SCHEMA_ID}`,
          `file:///${SCHEMA_ID}`
        )
      );
    });

    it('Test that minLength and maxLength count code points', async () => {
      schemaProvider.addSchema(SCHEMA_ID, {
        type: 'object',
        properties: {
          name: { type: 'string', maxLength: 3 },
          icon: { type: 'string', minLength: 2 },
        },
      });
      const result = await parseSetup('name: "a\\U0001F44Db"\nicon: "\\U0001F44D"');
      assert.deepStrictEqual(result.map(getDiagnosticMessage), ['String is shorter than the minimum length of 2.']);
    });
  });

  describe('Pattern tests', () => {
    it('Test a valid Unicode pattern', async () => {
      schemaProvider.addSchema(SCHEMA_ID, {
        type: 'object',
        properties: {
          prop: {
            type: 'string',
            pattern: '^tes\\p{Letter}$',
          },
        },
      });
      const result = await parseSetup('prop: "tesT"');
      assert.equal(result.length, 0);
    });
    it('Test an invalid Unicode pattern', async () => {
      schemaProvider.addSchema(SCHEMA_ID, {
        type: 'object',
        properties: {
          prop: {
            type: 'string',
            pattern: '^tes\\p{Letter}$',
          },
        },
      });
      const result = await parseSetup('prop: "tes "');
      assert.equal(result.length, 1);
      assert.ok(getDiagnosticMessage(result[0]).startsWith('String does not match the pattern'));
      assert.deepEqual(
        result[0],
        createDiagnosticWithData(
          getDiagnosticMessage(result[0]),
          0,
          6,
          0,
          12,
          DiagnosticSeverity.Error,
          `yaml-schema: file:///${SCHEMA_ID}`,
          `file:///${SCHEMA_ID}`
        )
      );
    });

    it('Test a valid Unicode patternProperty', async () => {
      schemaProvider.addSchema(SCHEMA_ID, {
        type: 'object',
        patternProperties: {
          '^tes\\p{Letter}$': true,
        },
        additionalProperties: false,
      });
      const result = await parseSetup('tesT: true');
      assert.equal(result.length, 0);
    });
    it('Test that patternProperties apply to keys matched by properties or an earlier pattern', async () => {
      schemaProvider.addSchema(SCHEMA_ID, {
        type: 'object',
        properties: { port: { type: 'integer' } },
        patternProperties: { '^x_': { type: 'integer' }, '^p|_port$': { minimum: 1024 } },
      });
      const result = await parseSetup('port: 80\nx_port: 80');
      assert.deepStrictEqual(result.map(getDiagnosticMessage), [
        'Value is below the minimum of 1024.',
        'Value is below the minimum of 1024.',
      ]);
    });
    it('Test an invalid Unicode patternProperty', async () => {
      schemaProvider.addSchema(SCHEMA_ID, {
        type: 'object',
        patternProperties: {
          '^tes\\p{Letter}$': true,
        },
        additionalProperties: false,
      });
      const result = await parseSetup('tes9: true');
      assert.equal(result.length, 1);
      assert.deepEqual(
        result[0],
        createDiagnosticWithData(
          'Property tes9 is not allowed.',
          0,
          0,
          0,
          4,
          DiagnosticSeverity.Error,
          `yaml-schema: file:///${SCHEMA_ID}`,
          `file:///${SCHEMA_ID}`,
          ErrorCode.PropertyExpected
        )
      );
    });
    it('Test inline pattern modifiers', async () => {
      schemaProvider.addSchema(SCHEMA_ID, {
        type: 'object',
        properties: {
          caseInsensitiveField: {
            type: 'string',
            pattern: '(?i)^(yes|no)$',
          },
          multilineOnly: {
            type: 'string',
            pattern: '(?m)^start.*end$',
          },
          dotallOnly: {
            type: 'string',
            pattern: '(?s)^start.*end$',
          },
          multilineAndDotallCombinedFlags: {
            type: 'string',
            pattern: '(?ms)^start.*end$',
          },
          dotallAndCaseInsensitiveFieldFlags: {
            type: 'string',
            pattern: '(?s)(?i)test.*content',
          },
          allFlags: {
            type: 'string',
            pattern: '(?ims)^START.*END$',
          },
        },
      });
      const content = [
        'caseInsensitiveField: YES',
        '',
        'multilineOnly: |-',
        '  other text',
        '  start middle content end',
        '  more text',
        '',
        'dotallOnly: |-',
        '  start',
        '  middle content',
        '  end',
        '',
        'multilineAndDotallCombinedFlags: |-',
        '  other text',
        '  start',
        '  middle content',
        '  end',
        '  more text',
        '',
        'dotallAndCaseInsensitiveFieldFlags: |-',
        '  TEST',
        '  middle content',
        '  CONTENT',
        '',
        'allFlags: |-',
        '  other text',
        '  start',
        '  middle content',
        '  end',
        '  more text',
      ].join('\n');
      const result = await parseSetup(content);
      assert.equal(result.length, 0);
    });
    it('Test an unsupported pattern', async () => {
      schemaProvider.addSchema(SCHEMA_ID, {
        type: 'object',
        properties: {
          unsupportedPattern: {
            type: 'string',
            pattern: '(?x)text .*',
          },
        },
      });
      const result = await parseSetup('unsupportedPattern: text content');
      assert.equal(result.length, 1);
      assert.deepEqual(
        result[0],
        createDiagnosticWithData(
          'Invalid pattern: "(?x)text .*"',
          0,
          20,
          0,
          32,
          DiagnosticSeverity.Error,
          `yaml-schema: file:///${SCHEMA_ID}`,
          `file:///${SCHEMA_ID}`
        )
      );
    });
  });

  describe('Number tests', () => {
    it('Type Number does not error on valid node', async () => {
      schemaProvider.addSchema(SCHEMA_ID, {
        type: 'object',
        properties: {
          timeout: {
            type: 'number',
          },
        },
      });
      const content = 'timeout: 60000';
      const result = await parseSetup(content);
      assert.equal(result.length, 0);
    });

    it('Error on incorrect value type (number)', async () => {
      schemaProvider.addSchema(SCHEMA_ID, {
        type: 'object',
        properties: {
          cwd: {
            type: 'string',
          },
        },
      });
      const content = 'cwd: 100000';
      const result = await parseSetup(content);
      assert.equal(result.length, 1);
      assert.deepEqual(
        result[0],
        createDiagnosticWithData(
          StringTypeError,
          0,
          5,
          0,
          11,
          DiagnosticSeverity.Error,
          `yaml-schema: file:///${SCHEMA_ID}`,
          `file:///${SCHEMA_ID}`
        )
      );
    });
  });

  describe('Null tests', () => {
    it('Basic test on nodes with null', async () => {
      schemaProvider.addSchema(SCHEMA_ID, {
        type: 'object',
        additionalProperties: false,
        properties: {
          columns: {
            type: 'object',
            patternProperties: {
              '^[a-zA-Z]+$': {
                type: 'object',
                properties: {
                  int: {
                    type: 'null',
                  },
                  long: {
                    type: 'null',
                  },
                  id: {
                    type: 'null',
                  },
                  unique: {
                    type: 'null',
                  },
                },
                oneOf: [
                  {
                    required: ['int'],
                  },
                  {
                    required: ['long'],
                  },
                ],
              },
            },
          },
        },
      });
      const content = 'columns:\n  ColumnA: { int, id }\n  ColumnB: { long, unique }\n  ColumnC: { long, unique }';
      const result = await parseSetup(content);
      assert.equal(result.length, 0);
    });
  });

  describe('Object tests', () => {
    it('Basic test on nodes with children', async () => {
      schemaProvider.addSchema(SCHEMA_ID, {
        type: 'object',
        properties: {
          scripts: {
            type: 'object',
            properties: {
              preinstall: {
                type: 'string',
              },
              postinstall: {
                type: 'string',
              },
            },
          },
        },
      });
      const content = 'scripts:\n  preinstall: test1\n  postinstall: test2';
      const result = await parseSetup(content);
      assert.equal(result.length, 0);
    });

    it('Test with multiple nodes with children', async () => {
      schemaProvider.addSchema(SCHEMA_ID, {
        type: 'object',
        properties: {
          analytics: {
            type: 'boolean',
          },
          cwd: {
            type: 'string',
          },
          scripts: {
            type: 'object',
            properties: {
              preinstall: {
                type: 'string',
              },
              postinstall: {
                type: 'string',
              },
            },
          },
        },
      });
      const content = 'analytics: true\ncwd: this\nscripts:\n  preinstall: test1\n  postinstall: test2';
      const result = await parseSetup(content);
      assert.equal(result.length, 0);
    });

    it('Type Object does not error on valid node', async () => {
      schemaProvider.addSchema(SCHEMA_ID, {
        type: 'object',
        properties: {
          registry: {
            type: 'object',
            properties: {
              search: {
                type: 'string',
              },
            },
          },
        },
      });
      const content = 'registry:\n  search: file://test_url';
      const result = await parseSetup(content);
      assert.equal(result.length, 0);
    });

    it('Error on incorrect value type (object)', async () => {
      schemaProvider.addSchema(SCHEMA_ID, {
        type: 'object',
        title: 'Object',
        properties: {
          scripts: {
            type: 'object',
            properties: {
              search: {
                type: 'string',
              },
            },
          },
        },
      });
      const content = 'scripts: test';
      const result = await parseSetup(content);
      assert.equal(result.length, 1);
      assert.deepEqual(
        result[0],
        createDiagnosticWithData(
          'Incorrect type. Expected "object(Object)".',
          0,
          9,
          0,
          13,
          DiagnosticSeverity.Error,
          `yaml-schema: Object`,
          `file:///${SCHEMA_ID}`
        )
      );
    });

    it('Should keep validating when the schema of another property is not an object or a boolean', async () => {
      schemaProvider.addSchema(SCHEMA_ID, {
        type: 'object',
        properties: {
          type: 'object',
          port: { type: 'number' },
        },
      } as unknown as JSONSchema);
      const result = await parseSetup('type: server\nport: abc');
      assert.deepStrictEqual(
        result.map((diagnostic) => diagnostic.message),
        ['Incorrect type. Expected "number".']
      );
      expect(telemetry.messages).to.be.empty;
    });
  });

  describe('Array tests', () => {
    it('Type Array does not error on valid node', async () => {
      schemaProvider.addSchema(SCHEMA_ID, {
        type: 'object',
        properties: {
          resolvers: {
            type: 'array',
            items: {
              type: 'string',
            },
          },
        },
      });
      const content = 'resolvers:\n  - test\n  - test\n  - test';
      const result = await parseSetup(content);
      assert.equal(result.length, 0);
    });

    it('Error on incorrect value type (array)', async () => {
      schemaProvider.addSchema(SCHEMA_ID, {
        type: 'object',
        properties: {
          resolvers: {
            type: 'array',
          },
        },
      });
      const content = 'resolvers: test';
      const result = await parseSetup(content);
      assert.equal(result.length, 1);
      assert.deepEqual(
        result[0],
        createDiagnosticWithData(
          ArrayTypeError,
          0,
          11,
          0,
          15,
          DiagnosticSeverity.Error,
          `yaml-schema: file:///${SCHEMA_ID}`,
          `file:///${SCHEMA_ID}`
        )
      );
    });

    it('Test that uniqueItems detects duplicate objects and arrays', async () => {
      schemaProvider.addSchema(SCHEMA_ID, {
        type: 'object',
        properties: {
          objects: { type: 'array', uniqueItems: true },
          arrays: { type: 'array', uniqueItems: true },
        },
      });
      const result = await parseSetup('objects:\n  - a: 1\n  - a: 1\narrays:\n  - [1, 2]\n  - [1, 2]');
      assert.deepStrictEqual(result.map(getDiagnosticMessage), ['Array has duplicate items.', 'Array has duplicate items.']);
    });
  });

  describe('Anchor tests', () => {
    it('Anchor should not error', async () => {
      schemaProvider.addSchema(SCHEMA_ID, {
        type: 'object',
        properties: {
          default: {
            type: 'object',
            properties: {
              name: {
                type: 'string',
              },
            },
          },
        },
      });
      const content = 'default: &DEFAULT\n  name: Anchor\nanchor_test:\n  <<: *DEFAULT';
      const result = await parseSetup(content);
      assert.equal(result.length, 0);
    });

    it('Anchor with multiple references should not error', async () => {
      schemaProvider.addSchema(SCHEMA_ID, {
        type: 'object',
        properties: {
          default: {
            type: 'object',
            properties: {
              name: {
                type: 'string',
              },
            },
          },
        },
      });
      const content = 'default: &DEFAULT\n  name: Anchor\nanchor_test:\n  <<: *DEFAULT\nanchor_test2:\n  <<: *DEFAULT';
      const result = await parseSetup(content);
      assert.equal(result.length, 0);
    });

    it('Multiple Anchor in array of references should not error', async () => {
      schemaProvider.addSchema(SCHEMA_ID, {
        type: 'object',
        properties: {
          default: {
            type: 'object',
            properties: {
              name: {
                type: 'string',
              },
            },
          },
        },
      });
      const content =
        'default: &DEFAULT\n  name: Anchor\ncustomname: &CUSTOMNAME\n  custom_name: Anchor\nanchor_test:\n  <<: [*DEFAULT, *CUSTOMNAME]';
      const result = await parseSetup(content);
      assert.equal(result.length, 0);
    });

    it('Multiple Anchors being referenced in same level at same time for yaml 1.1', async () => {
      schemaProvider.addSchema(SCHEMA_ID, {
        type: 'object',
        properties: {
          customize: {
            type: 'object',
            properties: {
              register: {
                type: 'string',
              },
            },
          },
        },
      });
      const content =
        '%YAML 1.1\n---\ndefault: &DEFAULT\n  name: Anchor\ncustomname: &CUSTOMNAME\n  custom_name: Anchor\nanchor_test:\n  <<: *DEFAULT\n  <<: *CUSTOMNAME\n';
      const result = await parseSetup(content);

      assert.strictEqual(result.length, 0);
    });

    it('Multiple Anchors being referenced in same level at same time for yaml generate error for 1.2', async () => {
      schemaProvider.addSchema(SCHEMA_ID, {
        type: 'object',
        properties: {
          customize: {
            type: 'object',
            properties: {
              register: {
                type: 'string',
              },
            },
          },
        },
      });
      const content =
        'default: &DEFAULT\n  name: Anchor\ncustomname: &CUSTOMNAME\n  custom_name: Anchor\nanchor_test:\n  <<: *DEFAULT\n  <<: *CUSTOMNAME\n';
      const result = await parseSetup(content);

      assert.strictEqual(result.length, 1);
      assert.deepStrictEqual(result[0], createExpectedError('Map keys must be unique', 6, 2, 6, 18, DiagnosticSeverity.Error));
    });

    it('Nested object anchors should expand properly', async () => {
      schemaProvider.addSchema(SCHEMA_ID, {
        type: 'object',
        additionalProperties: {
          type: 'object',
          additionalProperties: false,
          properties: {
            akey: {
              type: 'string',
            },
          },
          required: ['akey'],
        },
      });
      const content = `
        l1: &l1
          akey: avalue

        l2: &l2
          <<: *l1

        l3: &l3
          <<: *l2

        l4:
          <<: *l3
      `;
      const validator = await parseSetup(content);

      assert.strictEqual(validator.length, 0);
    });

    it('Anchor reference with a validation error in a sub-object emits the error in the right location', async () => {
      schemaProvider.addSchema(SCHEMA_ID, {
        type: 'object',
        properties: {
          src: {},
          dest: {
            type: 'object',
            properties: {
              outer: {
                type: 'object',
                required: ['otherkey'],
              },
            },
          },
        },
        required: ['src', 'dest'],
      });
      const content = `
        src: &src
          outer:
            akey: avalue

        dest:
          <<: *src
      `;
      const result = await parseSetup(content);
      assert.equal(result.length, 1);
      // The key thing we're checking is *where* the validation error gets reported.
      // "outer" isn't required to contain "otherkey" inside "src", but it is inside
      // "dest". Since "outer" doesn't appear inside "dest" because of the alias, we
      // need to move the error into "src".
      assert.deepEqual(
        result[0],
        createDiagnosticWithData(
          MissingRequiredPropWarning.replace('{0}', 'otherkey'),
          2,
          10,
          2,
          15,
          DiagnosticSeverity.Error,
          `yaml-schema: file:///${SCHEMA_ID}`,
          `file:///${SCHEMA_ID}`
        )
      );
    });

    it('Array Anchor merge', async () => {
      schemaProvider.addSchema(SCHEMA_ID, {
        type: 'object',
        properties: {
          arr: {
            type: 'array',
            items: {
              type: 'number',
            },
          },
          obj: {
            properties: {
              arr2: {
                type: 'array',
                items: {
                  type: 'string',
                },
              },
            },
          },
        },
      });
      const content = `
arr: &a
  - 1
  - 2
obj:
  <<: *a
  arr2:
    - << *a
`;
      const result = await parseSetup(content);
      assert.equal(result.length, 0);
    });
  });

  describe('Custom tag tests', () => {
    it('Custom Tags without type', async () => {
      configureCustomTags(['!Test']);
      schemaProvider.addSchema(SCHEMA_ID, {
        type: 'object',
        properties: {
          analytics: {
            type: 'boolean',
          },
        },
      });
      const content = 'analytics: !Test false';
      const result = await parseSetup(content);
      assert.equal(result.length, 1);
      assert.deepStrictEqual(
        result[0],
        createDiagnosticWithData(
          BooleanTypeError,
          0,
          17,
          0,
          22,
          DiagnosticSeverity.Error,
          `yaml-schema: file:///${SCHEMA_ID}`,
          `file:///${SCHEMA_ID}`
        )
      );
    });

    it('Custom Tags with type', async () => {
      configureCustomTags(['!Ref sequence']);
      schemaProvider.addSchema(SCHEMA_ID, {
        type: 'object',
        properties: {
          resolvers: {
            type: 'array',
            items: {
              type: 'string',
            },
          },
        },
      });
      const content = 'resolvers: !Ref\n  - test';
      const result = await parseSetup(content);
      assert.equal(result.length, 0);
    });

    it('Include with value should not error', async () => {
      schemaProvider.addSchema(SCHEMA_ID, {
        type: 'object',
        properties: {
          customize: {
            type: 'string',
          },
        },
      });
      const content = 'customize: !include customize.yaml';
      const result = await parseSetup(content);
      assert.equal(result.length, 0);
    });

    it('Include without value should error', async () => {
      const content = 'customize: !include';
      const result = await parseSetup(content);
      assert.equal(result.length, 1);
      assert.deepEqual(result[0], createExpectedError(IncludeWithoutValueError, 0, 11, 0, 19));
    });

    it('Custom Tags with return type validate against evaluated schema type', async () => {
      configureCustomTags(['!Ref scalar:string', '!FindInMap sequence:string']);
      schemaProvider.addSchema(SCHEMA_ID, {
        type: 'object',
        properties: {
          ImageId: {
            type: 'string',
          },
        },
      });
      const content = 'ImageId: !FindInMap [AWSRegionArch2AMI, !Ref "AWS::Region", HVM64]';
      const result = await parseSetup(content);
      assert.equal(result.length, 0);
    });

    it('Custom Tags without return type still validate against input node type', async () => {
      configureCustomTags(['!Ref scalar:string', '!FindInMap sequence']);
      schemaProvider.addSchema(SCHEMA_ID, {
        type: 'object',
        properties: {
          ImageId: {
            type: 'string',
          },
        },
      });
      const content = 'ImageId: !FindInMap [AWSRegionArch2AMI, !Ref "AWS::Region", HVM64]';
      const result = await parseSetup(content);
      assert.equal(result.length, 1);
      assert.ok(getDiagnosticMessage(result[0]).includes('Incorrect type. Expected "string".'));
    });
  });

  describe('Multiple type tests', function () {
    it("Do not error when there are multiple types in schema and they're valid", async () => {
      schemaProvider.addSchema(SCHEMA_ID, {
        type: 'object',
        properties: {
          license: {
            type: ['string', 'boolean'],
          },
        },
      });
      const content = 'license: MIT';
      const result = await parseSetup(content);
      assert.equal(result.length, 0);
    });
  });

  describe('Invalid YAML errors', function () {
    it("Error when there's a finished untyped item", async () => {
      schemaProvider.addSchema(SCHEMA_ID, {
        type: 'object',
        properties: {
          cwd: {
            type: 'string',
          },
          analytics: {
            type: 'boolean',
          },
        },
      });
      const content = 'cwd: hello\nan';
      const result = await parseSetup(content);
      assert.equal(result.length, 1);
      assert.deepEqual(result[0], createExpectedError(BlockMappingEntryError, 1, 0, 1, 2));
    });

    it("Error when there's no value for a node", async () => {
      schemaProvider.addSchema(SCHEMA_ID, {
        type: 'object',
        properties: {
          cwd: {
            type: 'string',
          },
        },
      });
      const content = 'cwd:';
      const result = await parseSetup(content);
      assert.equal(result.length, 1);
      assert.deepEqual(
        result[0],
        createDiagnosticWithData(
          StringTypeError,
          0,
          4,
          0,
          4,
          DiagnosticSeverity.Error,
          `yaml-schema: file:///${SCHEMA_ID}`,
          `file:///${SCHEMA_ID}`
        )
      );
    });
  });

  describe('Test with no schemas', () => {
    it('Duplicate properties are reported', async () => {
      const content = 'kind: a\ncwd: b\nkind: c';
      const result = await parseSetup(content);
      assert.equal(result.length, 1);
      assert.deepEqual(result[0], createExpectedError(DuplicateKeyError, 2, 0, 2, 7));
    });
  });

  describe('Test anchors', function () {
    it('Test that anchors with a schema do not report Property << is not allowed', async () => {
      const schema = {
        type: 'object',
        properties: {
          sample: {
            type: 'object',
            properties: {
              prop1: {
                type: 'string',
              },
              prop2: {
                type: 'string',
              },
            },
            additionalProperties: false,
          },
        },
        $schema: 'http://json-schema.org/draft-07/schema#',
      };
      schemaProvider.addSchema(SCHEMA_ID, schema);
      const content = 'test: &test\n  prop1: hello\nsample:\n  <<: *test\n  prop2: another_test';
      const result = await parseSetup(content);
      assert.equal(result.length, 0);
    });
  });

  describe('Test with custom kubernetes schemas', function () {
    after(() => {
      languageSettingsSetup.languageSettings.schemas.pop();
      languageService.configure(languageSettingsSetup.languageSettings);
    });
    it('Test that properties that match multiple enums get validated properly', async () => {
      languageService.configure(languageSettingsSetup.withKubernetes().languageSettings);
      yamlSettings.specificValidatorPaths = ['*.yml', '*.yaml'];

      const schema = {
        definitions: {
          ImageStreamImport: {
            type: 'object',
            properties: {
              kind: {
                type: 'string',
                enum: ['ImageStreamImport'],
              },
            },
          },
          ImageStreamLayers: {
            type: 'object',
            properties: {
              kind: {
                type: 'string',
                enum: ['ImageStreamLayers'],
              },
            },
          },
        },
        oneOf: [
          {
            $ref: '#/definitions/ImageStreamImport',
          },
          {
            $ref: '#/definitions/ImageStreamLayers',
          },
        ],
      };
      schemaProvider.addSchema(SCHEMA_ID, schema);
      const content = 'kind: ';
      const result = await parseSetup(content);
      assert.equal(result.length, 2);
      assert.equal(result[1].message, `Value is not accepted. Valid values: "ImageStreamImport", "ImageStreamLayers".`);
    });

    it('does not report error for direct Kubernetes standalone-strict/all.json schema associations', async () => {
      const schemaUri =
        'https://raw.githubusercontent.com/yannh/kubernetes-json-schema/master/v1.32.9-standalone-strict/all.json';
      languageService.configure(
        new ServiceSetup().withValidate().withSchemaFileMatch({ uri: schemaUri, fileMatch: ['*.yaml'] }).languageSettings
      );
      yamlSettings.specificValidatorPaths = ['*.yaml'];

      try {
        const result = await parseSetup(
          `apiVersion: v1
kind: Service
metadata:
  name: longhorn-ui-nodeport
  namespace: longhorn-system
spec:
  type: NodePort
  ports:
  - port: 80
    targetPort: 80
    nodePort: 30080
  selector:
    app: longhorn-ui`,
          'file://~/Desktop/vscode-yaml/service.yaml'
        );

        expect(result.map((diagnostic) => diagnostic.message)).not.include(
          'Matches multiple schemas when only one must validate.'
        );
        expect(result.map((diagnostic) => diagnostic.message)).deep.equal([]);
      } finally {
        yamlSettings.specificValidatorPaths = [];
      }
    });

    it('does not report error for direct Kubernetes standalone-strict/all.json modelines', async () => {
      const schemaUri =
        'https://raw.githubusercontent.com/yannh/kubernetes-json-schema/master/v1.32.9-standalone-strict/all.json';
      languageService.configure(languageSettingsSetup.withKubernetes(false).languageSettings);
      yamlSettings.specificValidatorPaths = [];

      try {
        const result = await parseSetup(
          `# yaml-language-server: $schema=${schemaUri}
apiVersion: v1
kind: Service
metadata:
  name: longhorn-ui-nodeport
  namespace: longhorn-system
spec:
  type: NodePort
  ports:
  - port: 80
    targetPort: 80
    nodePort: 30080
  selector:
    app: longhorn-ui`,
          'file://~/Desktop/vscode-yaml/service.yaml'
        );

        expect(result.map((diagnostic) => diagnostic.message)).not.include(
          'Matches multiple schemas when only one must validate.'
        );
        expect(result.map((diagnostic) => diagnostic.message)).deep.equal([]);
      } finally {
        languageService.configure(languageSettingsSetup.withKubernetes().languageSettings);
      }
    });

    it('Test that it validates against the correct schema based on the GroupVersionKind', async () => {
      languageService.configure(
        languageSettingsSetup.withKubernetes().withSchemaFileMatch({ uri: KUBERNETES_SCHEMA_URL, fileMatch: ['*.yml', '*.yaml'] })
          .languageSettings
      );
      yamlSettings.specificValidatorPaths = ['*.yml', '*.yaml'];
      const content = `apiVersion: autoscaling/v2
kind: HorizontalPodAutoscaler
metadata:
  name: foo
spec:
  foo: bar
  scaleTargetRef:
    apiVersion: apps/v1
    kind: Deployment
    name: foo
  minReplicas: 2
  maxReplicas: 3
  metrics:
  - type: Resource
    resource:
      name: cpu
      target:
        type: Utilization
        averageUtilization: 80`;
      const result = await parseSetup(content);
      assert.equal(result.length, 1);
      assert.equal(result[0].message, `Property foo is not allowed.`);
    });
  });

  // https://github.com/redhat-developer/yaml-language-server/issues/118
  describe('Null literals', () => {
    ['NULL', 'Null', 'null', '~', ''].forEach((content) => {
      it(`Test type null is parsed from [${content}]`, async () => {
        const schema = {
          type: 'object',
          properties: {
            nulltest: {
              type: 'null',
            },
          },
        };
        schemaProvider.addSchema(SCHEMA_ID, schema);
        const result = await parseSetup('nulltest: ' + content);
        assert.equal(result.length, 0);
      });
    });

    it('Test type null is working correctly in array', async () => {
      const schema = {
        properties: {
          values: {
            type: 'array',
            items: {
              type: 'null',
            },
          },
        },
        required: ['values'],
      };
      schemaProvider.addSchema(SCHEMA_ID, schema);
      const content = 'values: [Null, NULL, null, ~,]';
      const result = await parseSetup(content);
      assert.equal(result.length, 0);
    });
  });

  describe('Multi Document schema validation tests', () => {
    it('Document does not error when --- is present with schema', async () => {
      schemaProvider.addSchema(SCHEMA_ID, {
        type: 'object',
        properties: {
          cwd: {
            type: 'string',
          },
        },
      });
      const content = '---\n# this is a test\ncwd: this';
      const result = await parseSetup(content);
      assert.equal(result.length, 0);
    });

    it('Multi Document does not error when --- is present with schema', async () => {
      schemaProvider.addSchema(SCHEMA_ID, {
        type: 'object',
        properties: {
          cwd: {
            type: 'string',
          },
        },
      });
      const content = '---\n# this is a test\ncwd: this...\n---\n# second comment\ncwd: hello\n...';
      const result = await parseSetup(content);
      assert.equal(result.length, 0);
    });
  });

  describe('Schema with title', () => {
    it('validator uses schema title instead of url', async () => {
      schemaProvider.addSchema(SCHEMA_ID, {
        type: 'object',
        title: 'Schema Super title',
        properties: {
          analytics: {
            type: 'string',
          },
        },
      });
      const content = 'analytics: 1';
      const result = await parseSetup(content);
      expect(result[0]).deep.equal(
        createDiagnosticWithData(
          StringTypeError,
          0,
          11,
          0,
          12,
          DiagnosticSeverity.Error,
          'yaml-schema: Schema Super title',
          'file:///default_schema_id.yaml'
        )
      );
    });
  });

  describe('Multiple schema for single file', () => {
    after(() => {
      // remove Kubernetes setting not to affect next tests
      languageService.configure(languageSettingsSetup.withKubernetes(false).languageSettings);
      yamlSettings.specificValidatorPaths = [];
    });
    it('should add proper source to diagnostic', async () => {
      const content = `
      abandoned: v1
      archive:
        exclude:
          asd: asd`;
      languageService.configure(languageSettingsSetup.withKubernetes().languageSettings);
      yamlSettings.specificValidatorPaths = ['*.yml', '*.yaml'];
      const result = await parseSetup(content, 'file://~/Desktop/vscode-yaml/test.yml');
      expect(result[0]).deep.equal(
        createDiagnosticWithData(
          ArrayTypeError,
          4,
          10,
          4,
          18,
          DiagnosticSeverity.Error,
          'yaml-schema: Composer Package',
          'https://raw.githubusercontent.com/composer/composer/master/res/composer-schema.json'
        )
      );
    });

    it('should add proper source to diagnostic in case of drone', async () => {
      const content = `
      apiVersion: v1
      kind: Deployment
      `;

      const result = await parseSetup(content, 'file://~/Desktop/vscode-yaml/.drone.yml');
      expect(result[5]).deep.equal(
        createDiagnosticWithData(
          propertyIsNotAllowed('apiVersion'),
          1,
          6,
          1,
          16,
          DiagnosticSeverity.Error,
          'yaml-schema: Drone CI configuration file',
          'https://json.schemastore.org/drone',
          ErrorCode.PropertyExpected,
          {
            properties: [
              'type',
              'environment',
              'steps',
              'volumes',
              'services',
              'image_pull_secrets',
              'node',
              'concurrency',
              'name',
              'platform',
              'workspace',
              'clone',
              'trigger',
              'depends_on',
            ],
          }
        )
      );
    });
  });

  describe('Conditional Schema', () => {
    it('validator use "then" block if "if" valid', async () => {
      schemaProvider.addSchema(SCHEMA_ID, {
        type: 'object',
        default: [],
        properties: {
          name: {
            type: 'string',
          },
          var: {
            type: 'string',
          },
        },
        if: {
          properties: {
            var: {
              type: 'string',
            },
          },
        },
        then: {
          required: ['pineapple'],
        },
        else: {
          required: ['tomato'],
        },
        additionalProperties: true,
      });
      const content = `
      name: aName
      var: something
      inputs:`;
      const result = await parseSetup(content);
      expect(result[0].message).to.eq('Missing property "pineapple".');
    });
    it('should add errorMessage from schema when the property is missing', async () => {
      schemaProvider.addSchema(SCHEMA_ID, {
        type: 'object',
        properties: {
          icon: {
            type: 'string',
          },
        },
        required: ['title'],
        errorMessage: 'Custom message',
      });
      const content = '';
      const result = await parseSetup(content);
      expect(result[0].message).to.eq('Custom message');
    });
    it('should add errorMessage from sub-schema when the property is missing', async () => {
      schemaProvider.addSchema(SCHEMA_ID, {
        type: 'object',
        properties: {
          icon: {
            type: 'string',
          },
          title: {
            type: 'string',
          },
        },
        anyOf: [
          {
            required: ['title'],
            errorMessage: 'At least one of `title` or `icon` must be defined.',
          },
          {
            required: ['icon'],
          },
        ],
      });
      const content = '';
      const result = await parseSetup(content);
      expect(result[0].message).to.eq('At least one of `title` or `icon` must be defined.');
    });

    describe('filePatternAssociation', () => {
      const schema = {
        type: 'object',
        properties: {
          name: {
            type: 'string',
          },
        },
        if: {
          filePatternAssociation: SCHEMA_ID,
        },
        then: {
          required: ['pineapple'],
        },
        else: {
          required: ['tomato'],
        },
      };
      it('validator use "then" block if "if" match filePatternAssociation', async () => {
        schema.if.filePatternAssociation = SCHEMA_ID;
        schemaProvider.addSchema(SCHEMA_ID, schema);
        const content = 'name: aName';
        const result = await parseSetup(content);

        expect(result.map((r) => r.message)).to.deep.eq(['Missing property "pineapple".']);
      });
      it('validator use "then" block if "if" match filePatternAssociation - regexp', async () => {
        schema.if.filePatternAssociation = '*.yaml'; // SCHEMA_ID: "default_schema_id.yaml"
        schemaProvider.addSchema(SCHEMA_ID, schema);
        const content = 'name: aName';
        const result = await parseSetup(content);

        expect(result.map((r) => r.message)).to.deep.eq(['Missing property "pineapple".']);
      });
      it('validator use "else" block if "if" not match filePatternAssociation', async () => {
        schema.if.filePatternAssociation = 'wrong';
        schemaProvider.addSchema(SCHEMA_ID, schema);
        const content = 'name: aName';
        const result = await parseSetup(content);

        expect(result.map((r) => r.message)).to.deep.eq(['Missing property "tomato".']);
      });
    });
  });

  describe('Schema with uri-reference', () => {
    it('should validate multiple uri-references', async () => {
      const schemaWithURIReference = {
        type: 'object',
        properties: {
          one: {
            type: 'string',
            format: 'uri-reference',
          },
        },
      };
      schemaProvider.addSchema(SCHEMA_ID, schemaWithURIReference);
      let content = `
      one: '//foo/bar'
      `;
      let result = await parseSetup(content);
      expect(result.length).to.eq(0);

      content = `
      one: '#/components/schemas/service'
      `;
      result = await parseSetup(content);
      expect(result.length).to.eq(0);

      content = `
      one: 'some/relative/path/foo.schema.yaml'
      `;
      result = await parseSetup(content);
      expect(result.length).to.eq(0);

      content = `
      one: 'http://foo/bar'
      `;
      result = await parseSetup(content);
      expect(result.length).to.eq(0);
    });

    it('should not validate empty uri-reference', async () => {
      const schemaWithURIReference = {
        type: 'object',
        properties: {
          one: {
            type: 'string',
            format: 'uri-reference',
          },
        },
      };
      schemaProvider.addSchema(SCHEMA_ID, schemaWithURIReference);
      const content = `
      one: ''
      `;
      const result = await parseSetup(content);
      expect(result.length).to.eq(1);
      expect(result[0].message).to.eq('String is not a URI: URI expected.');
    });
  });

  describe('Multiple similar schemas validation', () => {
    const sharedSchemaId = 'sharedSchema.json';
    before(() => {
      // remove Kubernetes setting set by previous test
      languageService.configure(languageSettingsSetup.withKubernetes(false).languageSettings);
      yamlSettings.specificValidatorPaths = [];
    });
    afterEach(() => {
      schemaProvider.deleteSchema(SCHEMA_ID);
      schemaProvider.deleteSchema(sharedSchemaId);
    });
    it('should distinguish types in error "Incorrect type (Expected "type1 | type2 | type3")"', async () => {
      schemaProvider.addSchemaWithUri(SCHEMA_ID, 'file:///sharedSchema.json', multipleSimilarSchemas.sharedSchema);
      schemaProvider.addSchema(SCHEMA_ID, multipleSimilarSchemas.schema);
      const content = 'test_anyOf_objects:\n  ';
      const result = await parseSetup(content);

      assert.strictEqual(result.length, 1);
      assert.strictEqual(result[0].message, 'Incorrect type. Expected "type1 | type2 | type3".');
      assert.strictEqual(result[0].source, 'yaml-schema: file:///sharedSchema.json | file:///default_schema_id.yaml');
      assert.deepStrictEqual((result[0].data as IProblem).schemaUri, [
        'file:///sharedSchema.json',
        'file:///default_schema_id.yaml',
      ]);
    });
    it('should combine types in "Incorrect type error"', async () => {
      schemaProvider.addSchemaWithUri(SCHEMA_ID, 'file:///sharedSchema.json', multipleSimilarSchemas.sharedSchema);
      schemaProvider.addSchema(SCHEMA_ID, multipleSimilarSchemas.schema);
      const content = 'test_anyOf_objects:\n  propA:';
      const result = await parseSetup(content);

      assert.strictEqual(result.length, 3);
      assert.strictEqual(result[2].message, 'Incorrect type. Expected "string".');
      assert.strictEqual(result[2].source, 'yaml-schema: file:///sharedSchema.json | file:///default_schema_id.yaml');
    });
    it('should combine const value', async () => {
      schemaProvider.addSchemaWithUri(SCHEMA_ID, 'file:///sharedSchema.json', multipleSimilarSchemas.sharedSchema);
      schemaProvider.addSchema(SCHEMA_ID, multipleSimilarSchemas.schema);
      const content = 'test_anyOf_objects:\n  constA:';
      const result = await parseSetup(content);

      assert.strictEqual(result.length, 4);
      assert.strictEqual(result[3].message, 'Value must be "constForType1" | "constForType3".');
      assert.strictEqual(result[3].source, 'yaml-schema: file:///sharedSchema.json | file:///default_schema_id.yaml');
    });
    it('should distinguish types in error: "Missing property from multiple schemas"', async () => {
      schemaProvider.addSchemaWithUri(sharedSchemaId, 'file:///sharedSchema.json', multipleSimilarSchemas.sharedSchema);
      schemaProvider.addSchema(SCHEMA_ID, multipleSimilarSchemas.schema);
      const content = 'test_anyOf_objects:\n  someProp:';
      const result = await parseSetup(content);

      assert.strictEqual(result.length, 3);
      assert.strictEqual(result[0].message, 'Missing property "objA".');
      assert.strictEqual(result[0].source, 'yaml-schema: file:///sharedSchema.json | file:///default_schema_id.yaml');
      assert.deepStrictEqual((result[0].data as IProblem).schemaUri, [
        'file:///sharedSchema.json',
        'file:///default_schema_id.yaml',
      ]);
      assert.strictEqual(result[1].message, 'Missing property "propA".');
      assert.strictEqual(result[1].source, 'yaml-schema: file:///sharedSchema.json | file:///default_schema_id.yaml');
      assert.deepStrictEqual((result[1].data as IProblem).schemaUri, [
        'file:///sharedSchema.json',
        'file:///default_schema_id.yaml',
      ]);
      assert.strictEqual(result[2].message, 'Missing property "constA".');
      assert.strictEqual(result[2].source, 'yaml-schema: file:///sharedSchema.json | file:///default_schema_id.yaml');
      assert.deepStrictEqual((result[2].data as IProblem).schemaUri, [
        'file:///sharedSchema.json',
        'file:///default_schema_id.yaml',
      ]);
    });
    it('should report "object" instead of schema file names when multiple schemas expect an object', async () => {
      schemaProvider.addSchemaWithUri(SCHEMA_ID, 'file:///schema1.json', {
        type: 'object',
        properties: {
          name: {
            type: 'string',
          },
        },
      });
      schemaProvider.addSchemaWithUri(SCHEMA_ID, 'file:///schema2.json', {
        type: 'object',
        properties: {
          enabled: {
            type: 'boolean',
          },
        },
      });
      const content = '- invalid';
      const result = await parseSetup(content);

      assert.ok(result.length >= 1);
      for (const diagnostic of result) {
        assert.strictEqual(diagnostic.message, ObjectTypeError);
      }
    });
    it('should report "object" instead of schema file names when schema files use the ".schema.json" extension', async () => {
      schemaProvider.addSchemaWithUri(SCHEMA_ID, 'file:///schema1.schema.json', {
        type: 'object',
        properties: {
          name: {
            type: 'string',
          },
        },
      });
      schemaProvider.addSchemaWithUri(SCHEMA_ID, 'file:///schema2.schema.json', {
        type: 'object',
        properties: {
          enabled: {
            type: 'boolean',
          },
        },
      });
      const content = '- invalid';
      const result = await parseSetup(content);

      assert.ok(result.length >= 1);
      for (const diagnostic of result) {
        assert.strictEqual(diagnostic.message, ObjectTypeError);
      }
    });
  });

  describe('Empty document validation', () => {
    it('should provide validation for empty document', async () => {
      schemaProvider.addSchema(SCHEMA_ID, {
        type: 'object',
        properties: {
          scripts: {
            type: 'string',
          },
        },
        required: ['scripts'],
      });
      const content = '';
      const result = await parseSetup(content);
      assert.strictEqual(result.length, 1);
      assert.deepStrictEqual(
        result[0],
        createDiagnosticWithData(
          MissingRequiredPropWarning.replace('{0}', 'scripts'),
          0,
          0,
          0,
          0,
          DiagnosticSeverity.Error,
          `yaml-schema: file:///${SCHEMA_ID}`,
          `file:///${SCHEMA_ID}`
        )
      );
    });

    it('should provide validation for document which contains only whitespaces', async () => {
      schemaProvider.addSchema(SCHEMA_ID, {
        type: 'object',
        properties: {
          scripts: {
            type: 'string',
          },
        },
        required: ['scripts'],
      });
      const content = '  \n   \n';
      const result = await parseSetup(content);
      assert.deepStrictEqual(
        result[0],
        createDiagnosticWithData(
          MissingRequiredPropWarning.replace('{0}', 'scripts'),
          0,
          0,
          0,
          1,
          DiagnosticSeverity.Error,
          `yaml-schema: file:///${SCHEMA_ID}`,
          `file:///${SCHEMA_ID}`
        )
      );
    });
  });
  describe('Additional properties validation', () => {
    it('should allow additional props on object by default', async () => {
      const schema = {
        type: 'object',
        properties: {
          prop1: {
            type: 'string',
          },
        },
      };
      schemaProvider.addSchema(SCHEMA_ID, schema);
      const content = `prop2: you could be there 'prop2'`;
      const result = await parseSetup(content);
      expect(result.length).to.eq(0);
    });

    describe('Additional properties validation with enabled disableAdditionalProperties', () => {
      before(() => {
        languageSettingsSetup.languageSettings.disableAdditionalProperties = true;
        languageService.configure(languageSettingsSetup.languageSettings);
      });
      after(() => {
        languageSettingsSetup.languageSettings.disableAdditionalProperties = false;
      });

      it('should return additional prop error when there is extra prop', async () => {
        const schema = {
          type: 'object',
          properties: {
            prop1: {
              type: 'string',
            },
          },
        };
        schemaProvider.addSchema(SCHEMA_ID, schema);
        const content = `prop2: you should not be there 'prop2'`;
        const result = await parseSetup(content);
        expect(result.length).to.eq(1);
        expect(result[0].message).to.eq('Property prop2 is not allowed.');
        expect((result[0].data as { properties: unknown })?.properties).to.deep.eq(['prop1']);
      });

      it('should return additional prop error when there is unknown prop - suggest missing props)', async () => {
        const schema = {
          type: 'object',
          properties: {
            prop1: {
              type: 'string',
            },
            prop2: {
              type: 'string',
            },
          },
        };
        schemaProvider.addSchema(SCHEMA_ID, schema);
        const content = `prop1: value1\npropX: you should not be there 'propX'`;
        const result = await parseSetup(content);
        expect(
          result.map((r) => ({
            message: r.message,
            properties: (r.data as { properties: unknown })?.properties,
          }))
        ).to.deep.eq([
          {
            message: 'Property propX is not allowed.',
            properties: ['prop2'],
          },
        ]);
      });

      it('should return error with possible props', async () => {
        const schema = {
          type: 'object',
          properties: {
            // prop0 is missing, should be added as a possible prop
            prop0: {
              type: 'string',
            },
            // prop1 is already defined in the yaml
            prop1: {
              type: 'string',
            },
            // prop2 is not suggested
            prop2: {
              type: 'string',
              doNotSuggest: true,
            },
            // prop3 is deprecated
            prop3: {
              type: 'string',
              deprecationMessage: 'prop3 is deprecated',
            },
          },
        };
        schemaProvider.addSchema(SCHEMA_ID, schema);
        const content = `prop1: value1\npropX: you should not be there 'propX'`;
        const result = await parseSetup(content);
        expect(
          result.map((r) => ({
            message: r.message,
            properties: (r.data as { properties: unknown })?.properties,
          }))
        ).to.deep.eq([
          {
            message: 'Property propX is not allowed.',
            properties: ['prop0'],
          },
        ]);
      });

      it('should allow additional props on object when additionalProp is true on object', async () => {
        const schema = {
          type: 'object',
          properties: {
            prop1: {
              type: 'string',
            },
          },
          additionalProperties: true,
        };
        schemaProvider.addSchema(SCHEMA_ID, schema);
        const content = `prop2: you could be there 'prop2'`;
        const result = await parseSetup(content);
        expect(result.length).to.eq(0);
      });
    });
  });

  describe('Bug fixes', () => {
    describe('Base URI + $id resolution', () => {
      it('$id URI fragments in Draft-07 (plain-name fragment resolution)"', async () => {
        const schema = {
          $schema: 'http://json-schema.org/draft-07/schema#',
          $id: 'https://example.com/schema/root',
          type: 'object',
          properties: {
            phoneLocal: { $ref: '#Phone' },
            phoneAbsolute: { $ref: 'https://example.com/schema/root#Phone' },
          },
          required: ['phoneLocal', 'phoneAbsolute'],
          $defs: {
            phoneDef: {
              $id: 'https://example.com/schema/root#Phone',
              type: 'string',
              pattern: '^[0-9]{3}-[0-9]{3}-[0-9]{4}$',
            },
          },
        };
        schemaProvider.addSchema(SCHEMA_ID, schema);
        const invalid = `phoneLocal: "4165551234"\nphoneAbsolute: "4165551234"`;
        const result = await parseSetup(invalid);
        expect(result).to.have.length(2);
        expect(result[0].message).to.include('String does not match the pattern');
        expect(result[1].message).to.include('String does not match the pattern');
      });

      it('should resolve plain-name fragment via subschema $id (fragment form)', async () => {
        const schema: JSONSchema = {
          $schema: 'http://json-schema.org/draft-07/schema#',
          definitions: {
            Name: {
              $id: '#Thing',
              type: 'string',
              minLength: 2,
            },
          },
          $ref: '#Thing',
        };
        schemaProvider.addSchema(SCHEMA_ID, schema);
        const result = await parseSetup('A');
        expect(result).to.have.length(1);
        expect(result[0].message).to.include('String is shorter than the minimum length of 2.');
      });

      it('root $id updates base URI for resolving relative $ref targets', async () => {
        const other: JSONSchema = {
          $schema: 'http://json-schema.org/draft-07/schema#',
          $id: 'http://example.com/other.json',
          definitions: {
            X: {
              $id: '#bar',
              type: 'string',
              minLength: 2,
            },
          },
        };
        const root: JSONSchema = {
          $schema: 'http://json-schema.org/draft-07/schema#',
          $id: 'http://example.com/root.json',
          type: 'object',
          properties: {
            x: { $ref: 'other.json#bar' },
          },
          required: ['x'],
        };
        schemaProvider.addSchemaWithUri(SCHEMA_ID, 'http://example.com/other.json', other);
        schemaProvider.addSchemaWithUri(SCHEMA_ID, 'file:///root.schema.json', root);
        const yaml = `# yaml-language-server: $schema=file:///root.schema.json
x: A
`;
        const result = await parseSetup(yaml, 'file:///root.schema.json');
        expect(result.some((d) => /Problems loading reference/i.test(getDiagnosticMessage(d)))).to.eq(false);
        expect(result).to.have.length(1);
        expect(result[0].message).to.include('String is shorter than the minimum length of 2.');
      });

      it('subschema $id updates base URI for relative $ref inside that subschema', async () => {
        const nestedTarget: JSONSchema = {
          $schema: 'http://json-schema.org/draft-07/schema#',
          type: 'string',
          minLength: 2,
        };
        const root: JSONSchema = {
          $schema: 'http://json-schema.org/draft-07/schema#',
          $id: 'http://example.com/root.json',
          type: 'object',
          properties: {
            x: {
              $id: 'http://example.com/other/',
              $ref: 'sub.json',
            },
          },
          required: ['x'],
        };
        schemaProvider.addSchemaWithUri(SCHEMA_ID, 'http://example.com/other/sub.json', nestedTarget);
        schemaProvider.addSchemaWithUri(SCHEMA_ID, 'file:///nested-base.schema.json', root);
        const yaml = `# yaml-language-server: $schema=file:///nested-base.schema.json
x: A
`;
        const result = await parseSetup(yaml, 'file:///nested-base.schema.json');
        expect(result.some((d) => /Problems loading reference/i.test(getDiagnosticMessage(d)))).to.eq(false);
        expect(result).to.have.length(1);
        expect(result[0].message).to.include('String is shorter than the minimum length of 2.');
      });

      it('should resolve embedded resource $id for relative $ref without external load', async () => {
        const root: JSONSchema = {
          $schema: 'http://json-schema.org/draft-07/schema#',
          type: 'object',
          properties: {
            x: { $ref: 'other.json#bar' },
          },
          required: ['x'],
          definitions: {
            B: {
              $id: 'other.json',
              definitions: {
                X: {
                  $id: '#bar',
                  type: 'string',
                  minLength: 2,
                },
              },
            },
          },
        };
        schemaProvider.addSchemaWithUri(SCHEMA_ID, 'file:///embedded-resource.schema.json', root);
        const yaml = `# yaml-language-server: $schema=file:///embedded-resource.schema.json
x: A
`;
        const result = await parseSetup(yaml, 'file:///embedded-resource.schema.json');
        expect(result.some((d) => /Problems loading reference/i.test(getDiagnosticMessage(d)))).to.eq(false);
        expect(result).to.have.length(1);
        expect(result[0].message).to.include('String is shorter than the minimum length of 2.');
      });

      it('root $id can switch base scheme/host for resolution', async () => {
        const remotePackageSchema: JSONSchema = {
          $schema: 'http://json-schema.org/draft-07/schema#',
          type: 'object',
        };
        const baseOk: JSONSchema = {
          $schema: 'http://json-schema.org/draft-07/schema#',
          $id: 'https://www.schemastore.org/',
          type: 'object',
          properties: {
            pkg: { $ref: 'package.json' },
          },
          required: ['pkg'],
        };
        schemaProvider.addSchemaWithUri(SCHEMA_ID, 'https://www.schemastore.org/package.json', remotePackageSchema);
        schemaProvider.addSchemaWithUri(SCHEMA_ID, 'file:///baseuri-ok.schema.json', baseOk);
        const yaml = `# yaml-language-server: $schema=file:///baseuri-ok.schema.json
pkg: 123
`;
        const result = await parseSetup(yaml, 'file:///baseuri-ok.schema.json');
        expect(result.some((d) => /Problems loading reference/i.test(getDiagnosticMessage(d)))).to.eq(false);
        expect(result[0].message).to.include('Incorrect type.');
      });

      it('without root $id, relative $ref resolves against the retrieval URI and can fail', async () => {
        const baseFail: JSONSchema = {
          $schema: 'http://json-schema.org/draft-07/schema#',
          type: 'object',
          properties: {
            pkg: { $ref: 'package.json' },
          },
          required: ['pkg'],
        };
        schemaProvider.addSchemaWithUri(SCHEMA_ID, 'file:///baseuri-fail.schema.json', baseFail);
        const yaml = `# yaml-language-server: $schema=file:///baseuri-fail.schema.json
pkg: 123
`;
        const result = await parseSetup(yaml, 'file:///baseuri-fail.schema.json');
        expect(result).to.not.be.empty;
        expect(
          result.some(
            (d) => /Problems loading reference/i.test(getDiagnosticMessage(d)) && /No content/i.test(getDiagnosticMessage(d))
          )
        ).to.eq(true);
      });

      it('root $id ending in the loaded schema filename should not break embedded resource refs', async () => {
        const root: JSONSchema = {
          $schema: 'https://json-schema.org/draft/2020-12/schema',
          $id: 'https://example.com/test_schema.json',
          type: 'object',
          properties: {
            option: { $ref: 'subschema/schema.json' },
          },
          $defs: {
            'https://example.com/subschema/schema.json': {
              $schema: 'https://json-schema.org/draft/2020-12/schema',
              $id: 'https://example.com/subschema/schema.json',
              type: 'object',
              properties: {
                suboption: { $ref: '#/$defs/sub_options' },
              },
              $defs: {
                sub_options: {
                  type: 'string',
                },
              },
            },
          },
        };

        schemaProvider.addSchemaWithUri(SCHEMA_ID, 'file:///test_schema.json', root);
        const yaml = `# yaml-language-server: $schema=file:///test_schema.json
option:
  suboption: 1
`;
        const result = await parseSetup(yaml, 'file:///validated.yaml');
        expect(result.some((d) => /\$ref '\/\$defs\/sub_options'/.test(getDiagnosticMessage(d)))).to.eq(false);
        expect(result).to.have.length(1);
        expect(result[0].message).to.include('Incorrect type. Expected "string".');
      });

      it('local sibling fallback preserves source URI for internal refs in the loaded schema', async () => {
        const primaryUri = 'file:///schemas/primary.json';
        const secondaryUri = 'file:///schemas/secondary.json';
        const primary: JSONSchema = {
          $schema: 'https://json-schema.org/draft/2020-12/schema',
          $id: 'https://example.com/schemas/primary.json',
          type: 'object',
          properties: {
            option: { $ref: 'secondary.json' },
          },
          required: ['option'],
        };
        const secondary: JSONSchema = {
          $schema: 'https://json-schema.org/draft/2020-12/schema',
          $id: 'https://example.com/schemas/secondary.json',
          type: 'object',
          properties: {
            suboption: { $ref: '#/$defs/sub_options' },
          },
          required: ['suboption'],
          $defs: {
            sub_options: {
              type: 'string',
            },
          },
        };

        schemaProvider.addSchemaWithUri(SCHEMA_ID, primaryUri, primary);
        schemaProvider.addSchemaWithUri(SCHEMA_ID, secondaryUri, secondary);

        const yaml = `# yaml-language-server: $schema=${primaryUri}
option:
  suboption: 1
`;
        const result = await parseSetup(yaml, 'file:///validated-local-sibling.yaml');
        expect(result.some((d) => /Problems loading reference/i.test(getDiagnosticMessage(d)))).to.eq(false);
        expect(result.some((d) => /\$ref '\/\$defs\/sub_options'/.test(getDiagnosticMessage(d)))).to.eq(false);
        expect(result).to.have.length(1);
        expect(result[0].message).to.include('Incorrect type. Expected "string".');
      });

      it('embedded resource resolution takes precedence over same-name local sibling schema files', async () => {
        const primaryUri = 'file:///schemas/primary-with-embedded.json';
        const localSiblingUri = 'file:///schemas/secondary.json';
        const primary: JSONSchema = {
          $schema: 'https://json-schema.org/draft/2020-12/schema',
          $id: 'https://example.com/schemas/primary-with-embedded.json',
          type: 'object',
          properties: {
            option: { $ref: 'secondary.json' },
          },
          required: ['option'],
          $defs: {
            'https://example.com/schemas/secondary.json': {
              $schema: 'https://json-schema.org/draft/2020-12/schema',
              $id: 'https://example.com/schemas/secondary.json',
              type: 'string',
              enum: ['embedded'],
            },
          },
        };
        const localSibling: JSONSchema = {
          $schema: 'https://json-schema.org/draft/2020-12/schema',
          type: 'string',
          enum: ['local'],
        };

        schemaProvider.addSchemaWithUri(SCHEMA_ID, primaryUri, primary);
        schemaProvider.addSchemaWithUri(SCHEMA_ID, localSiblingUri, localSibling);

        const yaml = `# yaml-language-server: $schema=${primaryUri}
option: local
`;
        const result = await parseSetup(yaml, 'file:///validated-embedded-precedence.yaml');
        expect(result.some((d) => /Problems loading reference/i.test(getDiagnosticMessage(d)))).to.eq(false);
        expect(result).to.have.length(1);
        expect(result[0].message).to.include('embedded');
      });
    });

    it('Resolving $refs: should ignore sibling keywords next to $ref', async () => {
      schemaProvider.addSchema(SCHEMA_ID, {
        $schema: 'http://json-schema.org/draft-07/schema#',
        type: 'object',
        properties: {
          value: {
            $ref: '#/definitions/A',
            type: 'number',
          },
        },
        definitions: {
          A: { type: 'string' },
        },
      } as JSONSchema);

      expect(await parseSetup(`value: hello`)).to.be.empty;
      const bad = await parseSetup(`value: 1`);
      expect(bad[0].message).to.include('Incorrect type. Expected');
      expect(bad[0].message).to.include('string');
    });

    it('Resolving $refs: should resolve a root $ref through non-standard schema container', async () => {
      schemaProvider.addSchema(SCHEMA_ID, {
        $schema: 'http://json-schema.org/draft-07/schema#',
        $ref: '#/customSchemas/Root',
        customSchemas: {
          Root: {
            type: 'object',
            properties: {
              name: { type: 'string' },
              child: { $ref: '#/customSchemas/Child' },
            },
          },
          Child: {
            type: 'object',
            properties: {
              value: { type: 'integer' },
            },
          },
        },
      } as JSONSchema);

      expect(await parseSetup(`name: hello\nchild:\n  value: 42`)).to.be.empty;
      const bad = await parseSetup(`name: 123`);
      expect(bad[0].message).to.include('Incorrect type. Expected');
      expect(bad[0].message).to.include('string');
    });

    it('Resolving $refs: should resolve a nested Draft-07 $ref through non-standard schema container and ignore constraint siblings', async () => {
      schemaProvider.addSchema(SCHEMA_ID, {
        $schema: 'http://json-schema.org/draft-07/schema#',
        type: 'object',
        properties: {
          config: {
            $ref: '#/customSchemas/Config',
            type: 'number',
          },
        },
        customSchemas: {
          Config: {
            type: 'object',
            properties: {
              enabled: { type: 'boolean' },
            },
          },
        },
      } as JSONSchema);

      expect(await parseSetup(`config:\n  enabled: true`)).to.be.empty;
      const bad = await parseSetup(`config:\n  enabled: 1`);
      expect(bad[0].message).to.include('Incorrect type. Expected');
      expect(bad[0].message).to.include('boolean');
    });

    it('Resolving $refs: should resolve canonical $id self-references through non-standard schema container', async () => {
      schemaProvider.addSchema(SCHEMA_ID, {
        $schema: 'http://json-schema.org/draft-07/schema#',
        $id: SCHEMA_ID,
        $ref: '#/customSchemas/Root',
        customSchemas: {
          Root: {
            type: 'object',
            properties: {
              name: { type: 'string' },
              child: { $ref: `${SCHEMA_ID}#/customSchemas/Child` },
            },
          },
          Child: {
            type: 'object',
            properties: {
              value: { type: 'integer' },
            },
          },
        },
      } as JSONSchema);

      expect(await parseSetup(`name: hello\nchild:\n  value: 42`)).to.be.empty;
      const bad = await parseSetup(`name: hello\nchild:\n  value: not_int`);
      expect(bad[0].message).to.include('Incorrect type. Expected');
      expect(bad[0].message).to.include('integer');
    });

    it('Resolving $refs: should validate a relative local self-reference through non-standard schema container after an absolute root reference', async () => {
      const schemaUri = 'file:///schemas/schema3.json';
      schemaProvider.addSchemaWithUri(SCHEMA_ID, schemaUri, {
        $schema: 'http://json-schema.org/draft-07/schema#',
        $id: 'https://example.com/test-schema',
        $ref: 'https://example.com/test-schema#/customSchemas/Root',
        customSchemas: {
          Root: {
            type: 'object',
            properties: {
              name: { type: 'string' },
              child: { $ref: './schema3.json#/customSchemas/Child' },
            },
          },
          Child: {
            type: 'object',
            properties: {
              value: { type: 'integer' },
            },
          },
        },
      } as JSONSchema);

      expect(await parseSetup(`name: hello\nchild:\n  value: 42`)).to.be.empty;
      const bad = await parseSetup(`name: hello\nchild:\n  value: e`);
      expect(bad).to.have.length(1);
      expect(bad[0].message).to.include('Incorrect type. Expected');
      expect(bad[0].message).to.include('integer');
    });

    it('schema should validate additionalProp oneOf', async () => {
      const schema = {
        properties: {
          env: {
            $ref: 'https://json.schemastore.org/github-workflow.json#/definitions/env',
          },
        },
      };
      schemaProvider.addSchema(SCHEMA_ID, schema);
      const content = `env: \${{ matrix.env1 }`;
      const result = await parseSetup(content);
      expect(result).to.be.not.empty;
      expect(telemetry.messages).to.be.empty;
      expect(result.length).to.eq(1);
      assert.deepStrictEqual(result[0].message, 'String does not match the pattern of "^.*\\$\\{\\{(.|[\r\n])*\\}\\}.*$".');
    });

    it('schema should validate ipv4 format - Negative Case', async () => {
      const schema = {
        type: 'array',
        items: {
          type: 'string',
          format: 'ipv4',
        },
      };
      schemaProvider.addSchema(SCHEMA_ID, schema);
      const content = `- 10.15.12.500`;
      const result = await parseSetup(content);
      expect(result).to.be.not.empty;
      expect(telemetry.messages).to.be.empty;
      expect(result.length).to.eq(1);
      assert.deepStrictEqual(result[0].message, 'String does not match IPv4 format.');
    });

    it('schema should validate ipv4 format - Positive Case', async () => {
      const schema = {
        type: 'array',
        items: {
          type: 'string',
          format: 'ipv4',
        },
      };
      schemaProvider.addSchema(SCHEMA_ID, schema);
      const content = `- 255.255.255.255`;
      const result = await parseSetup(content);
      expect(result).to.be.empty;
      expect(telemetry.messages).to.be.empty;
    });

    for (const format of ['date', 'date-time']) {
      it(`schema should check calendar dates for ${format}`, async () => {
        schemaProvider.addSchema(SCHEMA_ID, { type: 'string', format });
        const suffix = format === 'date' ? '' : 'T23:30:00-02:00';
        for (const date of ['0100-02-29', '2023-02-29', '2024-02-30', '2024-04-31']) {
          const result = await parseSetup(`"${date}${suffix}"`);
          expect(result, date).to.have.lengthOf(1);
          assert.deepStrictEqual(result[0].message, `String is not a RFC3339 ${format}.`);
        }
        for (const date of ['2000-02-29', '2024-02-29', '2024-04-30', '2024-12-31']) {
          expect(await parseSetup(`"${date}${suffix}"`), date).to.be.empty;
        }
        expect(telemetry.messages).to.be.empty;
      });
    }

    it('schema should only accept a date-time leap second that was added to UTC', async () => {
      schemaProvider.addSchema(SCHEMA_ID, { type: 'string', format: 'date-time' });
      for (const value of [
        '1998-12-31T23:59:60Z',
        '1998-12-31T15:59:60.123-08:00',
        '1999-01-01T00:29:60+00:30',
        '1999-01-01T23:58:60+23:59',
        '1972-06-30T23:59:60Z',
        '2016-12-31T23:59:60Z',
      ]) {
        expect(await parseSetup(`"${value}"`), value).to.be.empty;
      }
      for (const value of [
        '1998-12-31T23:58:60Z',
        '1998-12-31T22:59:60Z',
        '1998-12-31T23:59:60-08:00',
        '1999-12-31T23:59:60Z',
        '2016-06-30T23:59:60Z',
        '0000-01-01T00:00:60+00:01',
      ]) {
        const result = await parseSetup(`"${value}"`);
        expect(result, value).to.have.lengthOf(1);
        assert.deepStrictEqual(result[0].message, 'String is not a RFC3339 date-time.');
      }
      expect(telemetry.messages).to.be.empty;
    });

    it('schema should validate ipv6 format - Negative Case', async () => {
      const schema = {
        type: 'array',
        items: {
          type: 'string',
          format: 'ipv6',
        },
      };
      schemaProvider.addSchema(SCHEMA_ID, schema);
      for (const value of ['10.15.12.500', '1:2', '2001:db8::1::2', '::ffff:192.168.0.01', '::1\t', '::1]/path']) {
        const content = `- ${JSON.stringify(value)}`;
        const result = await parseSetup(content);
        expect(result, content).to.have.lengthOf(1);
        assert.deepStrictEqual(result[0].message, 'String does not match IPv6 format.');
      }
      expect(telemetry.messages).to.be.empty;
    });

    it('schema should validate ipv6 format - Positive Case', async () => {
      const schema = {
        type: 'array',
        items: {
          type: 'string',
          format: 'ipv6',
        },
      };
      schemaProvider.addSchema(SCHEMA_ID, schema);
      const content = `- 2001:0db8:85a3:0000:0000:8a2e:0370:7334\n- FEDC:BA98:7654:3210:FEDC:BA98:7654:3210\n- 1080::8:800:200C:417A\n- FF01::101\n- ::1\n- ::ffff:192.0.2.1`;
      const result = await parseSetup(content);
      expect(result).to.be.empty;
      expect(telemetry.messages).to.be.empty;
    });

    it('should handle bad schema refs', async () => {
      const schema = {
        type: 'object',
        properties: {
          bar: {
            oneOf: ['array', 'boolean'],
          },
        },
        additionalProperties: true,
      };
      schemaProvider.addSchema(SCHEMA_ID, schema as JSONSchema);
      const content = `bar: ddd`;
      const result = await parseSetup(content);
      expect(result.length).to.eq(1);
      expect(telemetry.messages).to.be.empty;
    });

    it('should not use same AST for completion and validation', async () => {
      const schema = {
        type: 'object',
        properties: {
          container: {
            type: 'object',
            properties: {
              image: {
                type: 'string',
              },
              command: {
                type: 'array',
                items: {
                  type: 'string',
                },
              },
            },
          },
        },
      };
      schemaProvider.addSchema(SCHEMA_ID, schema);
      const content = `container:
  image: alpine
  command:
  - aaa
  - bbb
  - dddddd
  - ccc`;
      const testTextDocument = setupSchemaIDTextDocument(content);
      yamlSettings.documents = new TextDocumentTestManager();
      (yamlSettings.documents as TextDocumentTestManager).set(testTextDocument);
      await languageService.doComplete(testTextDocument, Position.create(6, 8), false);
      const result = await validationHandler.validateTextDocument(testTextDocument);
      expect(result).to.be.empty;
    });
  });

  describe('Enum tests', () => {
    afterEach(() => {
      schemaProvider.deleteSchema(SCHEMA_ID);
    });

    it('Enum Validation with invalid enum value', async () => {
      schemaProvider.addSchema(SCHEMA_ID, {
        type: 'object',
        properties: {
          first: {
            type: 'string',
            enum: ['a', 'b'],
          },
          second: {
            type: 'number',
            enum: [1, 2],
          },
        },
      });
      const content = 'first: c\nsecond: 3';
      const result = await parseSetup(content);
      expect(result.length).to.eq(2);
      expect(telemetry.messages).to.be.empty;
    });

    it('Enum Validation with invalid type', async () => {
      schemaProvider.addSchema(SCHEMA_ID, {
        type: 'object',
        properties: {
          first: {
            type: 'string',
            enum: ['a', 'b'],
          },
          second: {
            type: 'number',
            enum: [1, 2],
          },
        },
      });
      const content = 'first: c\nsecond: a';
      const result = await parseSetup(content);
      expect(result.length).to.eq(3);
      expect(telemetry.messages).to.be.empty;
    });

    it('Enum Validation with invalid data', async () => {
      schemaProvider.addSchema(SCHEMA_ID, {
        definitions: {
          rule: {
            description: 'A rule',
            type: 'object',
            properties: {
              kind: {
                description: 'The kind of rule',
                type: 'string',
                enum: ['tested'],
              },
            },
            required: ['kind'],
            additionalProperties: false,
          },
        },
        properties: {
          rules: {
            description: 'Rule list',
            type: 'array',
            items: {
              $ref: '#/definitions/rule',
            },
            minProperties: 1,
            additionalProperties: false,
          },
        },
      });
      const content = 'rules:\n    - kind: test';
      const result = await parseSetup(content);
      expect(result.length).to.eq(1);
      expect(result[0].message).to.eq('Value is not accepted. Valid values: "tested".');
    });

    it('value matches more than one schema in oneOf - but among one is format matches', async () => {
      schemaProvider.addSchema(SCHEMA_ID, {
        type: 'object',
        properties: {
          repository: {
            oneOf: [
              {
                type: 'string',
                format: 'uri',
              },
              {
                type: 'string',
                pattern: '^@',
              },
            ],
          },
        },
      });
      const content = `repository: '@bittrr'`;
      const result = await parseSetup(content);
      expect(result.length).to.eq(0);
      expect(telemetry.messages).to.be.empty;
    });

    it('value matches more than one schema in oneOf', async () => {
      schemaProvider.addSchema(SCHEMA_ID, {
        type: 'object',
        properties: {
          foo: {},
          bar: {},
        },
        oneOf: [
          {
            required: ['foo'],
          },
          {
            required: ['bar'],
          },
        ],
      });
      const content = `foo: bar\nbar: baz`;
      const result = await parseSetup(content);
      expect(result.length).to.eq(1);
      expect(result[0].message).to.eq('Matches multiple schemas when only one must validate.');
      expect(telemetry.messages).to.be.empty;
    });
  });

  describe('uniqueItems', () => {
    const uniqueItemsSchema: JSONSchema = {
      type: 'object',
      properties: { a: { type: 'array', uniqueItems: true } },
    };

    it('reports objects with the same properties in a different order as duplicates', async () => {
      schemaProvider.addSchema(SCHEMA_ID, uniqueItemsSchema);
      const result = await parseSetup('a: [{x: 1, y: 2}, {y: 2, x: 1}]');
      expect(result).to.have.length(1);
      expect(result[0].message).to.equal('Array has duplicate items.');
    });

    it('accepts items that differ only in type', async () => {
      schemaProvider.addSchema(SCHEMA_ID, uniqueItemsSchema);
      const result = await parseSetup('a: [1, "1"]');
      expect(result).to.be.empty;
    });

    it('does not report a single NaN item as a duplicate of itself', async () => {
      schemaProvider.addSchema(SCHEMA_ID, uniqueItemsSchema);
      const result = await parseSetup('a: [.nan]');
      expect(result).to.be.empty;
    });
  });

  describe('Schema meta-validation', () => {
    it('should handle not valid schema object', async () => {
      const schema = 'Foo';
      schemaProvider.addSchema(SCHEMA_ID, schema as JSONSchema);
      const content = `foo: bar`;
      const result = await parseSetup(content);
      expect(result).to.have.length(1);
      expect(result[0].message).to.include('default_schema_id.yaml');
      expect(result[0].message).to.include('is not valid:');
      expect(result[0].message).to.include('expected a JSON Schema object or boolean, got');
      expect(result[0].message).to.include('string');
      expect(telemetry.messages).to.be.empty;
    });

    const content = '6';

    for (const draft of ['draft-04', 'draft-07']) {
      it(`${draft}: rejects enum entries with identical object values`, async () => {
        schemaProvider.addSchema(SCHEMA_ID, {
          $schema: `http://json-schema.org/${draft}/schema#`,
          enum: [
            { name: 'x', enabled: true },
            { enabled: true, name: 'x' },
          ],
        });
        const result = await parseSetup(content);
        expect(result).to.have.length(1);
        expect(result[0].message).to.include('/enum : Array has duplicate items.');
      });
    }

    it('treats a "<<" property name as a plain property, not a YAML merge key', async () => {
      schemaProvider.addSchema(SCHEMA_ID, {
        $schema: 'http://json-schema.org/draft-07/schema#',
        properties: { '<<': { type: 'string' } },
      });
      const result = await parseSetup(content);
      expect(result).to.be.empty;
    });

    it('does not assert format keywords from the meta-schema', async () => {
      // "" is a valid uri-reference, but the format check would reject it.
      schemaProvider.addSchema(SCHEMA_ID, {
        $schema: 'http://json-schema.org/draft-07/schema#',
        $id: '',
      });
      const result = await parseSetup(content);
      expect(result).to.be.empty;
    });

    it('2020-12: reports an error repeated by each vocabulary only once', async () => {
      schemaProvider.addSchema(SCHEMA_ID, {
        $schema: 'https://json-schema.org/draft/2020-12/schema',
        items: [{}],
      } as unknown as JSONSchema);
      const result = await parseSetup(content);
      expect(result).to.have.length(1);
      expect((result[0].message as string).split('/items : ')).to.have.length(2);
    });

    it('draft-04: exclusiveMinimum must be boolean', async () => {
      const schema = {
        $schema: 'http://json-schema.org/draft-04/schema#',
        type: 'number',
        minimum: 5,
        exclusiveMinimum: 5,
      } as unknown as JSONSchema;
      schemaProvider.addSchema(SCHEMA_ID, schema);
      const result = await parseSetup(content);
      expect(result).to.have.length(1);
      expect(result[0].message).to.include('default_schema_id.yaml');
      expect(result[0].message).to.include('is not valid:');
      expect(result[0].message).to.include('exclusiveMinimum');
    });

    it('draft-07: exclusiveMinimum must be number', async () => {
      const schema: JSONSchema = {
        $schema: 'http://json-schema.org/draft-07/schema#',
        type: 'number',
        minimum: 5,
        exclusiveMinimum: true,
      };
      schemaProvider.addSchema(SCHEMA_ID, schema);
      const result = await parseSetup(content);
      expect(result).to.have.length(1);
      expect(result[0].message).to.include('default_schema_id.yaml');
      expect(result[0].message).to.include('is not valid:');
      expect(result[0].message).to.include('exclusiveMinimum');
    });

    it('draft-2019-09: should handle invalid type in $defs', async () => {
      const schema: JSONSchema = {
        $schema: 'https://json-schema.org/draft/2019-09/schema',
        $defs: {
          foo: {
            type: 'object',
            properties: {
              bar: {
                type: ['foo', 'bar'],
              },
            },
          },
        },
      };
      schemaProvider.addSchema(SCHEMA_ID, schema);
      const result = await parseSetup(content);
      expect(result).to.have.length(1);
      expect(result[0].message).to.include('default_schema_id.yaml');
      expect(result[0].message).to.include('is not valid:');
      expect(result[0].message).to.include('$defs');
    });

    it('draft-2020-12: prefixItems must be an array', async () => {
      const schema = {
        $schema: 'https://json-schema.org/draft/2020-12/schema',
        type: 'number',
        prefixItems: 'foo',
      } as unknown as JSONSchema;
      schemaProvider.addSchema(SCHEMA_ID, schema);
      const result = await parseSetup(content);
      expect(result).to.have.length(1);
      expect(result[0].message).to.include('default_schema_id.yaml');
      expect(result[0].message).to.include('is not valid:');
      expect(result[0].message).to.include('prefixItems');
    });
  });

  it('Nested AnyOf const should correctly evaluate and merge problems', async () => {
    // note that 'missing form property' is necessary to trigger the bug (there has to be some problem in both subSchemas)
    // order of the object in `anyOf` is also important
    const schema: JSONSchema = {
      type: 'object',
      properties: {
        options: {
          anyOf: [
            {
              type: 'object',
              properties: {
                form: {
                  type: 'string',
                },
                provider: {
                  type: 'string',
                  const: 'test1',
                },
              },
              required: ['form', 'provider'],
            },
            {
              type: 'object',
              properties: {
                form: {
                  type: 'string',
                },
                provider: {
                  anyOf: [
                    {
                      type: 'string',
                      const: 'testX',
                    },
                  ],
                },
              },
              required: ['form', 'provider'],
            },
          ],
        },
      },
    };
    schemaProvider.addSchema(SCHEMA_ID, schema);
    const content = `options:\n  provider: testX`;
    const result = await parseSetup(content);
    assert.deepEqual(
      result.map((e) => e.message),
      ['Missing property "form".'] // not inclide provider error
    );
  });

  it('URL-encoded characters in $ref', async () => {
    // note that 'missing form property' is necessary to trigger the bug (there has to be some problem in both subSchemas)
    // order of the object in `anyOf` is also important
    const schema: JSONSchema = {
      type: 'object',
      properties: {
        myProperty: {
          $ref: '#/definitions/Interface%3Ctype%3E',
        },
      },
      definitions: {
        'Interface<type>': {
          type: 'object',
          properties: {
            foo: {
              type: 'string',
            },
          },
        },
      },
    };
    schemaProvider.addSchema(SCHEMA_ID, schema);
    const content = `myProperty:\n  foo: bar`;
    const result = await parseSetup(content);
    assert.equal(result.length, 0);
  });

  it('value should match as per schema const on boolean', async () => {
    schemaProvider.addSchema(SCHEMA_ID, {
      type: 'object',
      properties: {
        prop: {
          const: true,
          type: 'boolean',
        },
      },
    });

    let content = `prop: false`;
    let result = await parseSetup(content);
    expect(result.length).to.eq(1);
    expect(result[0].message).to.eq('Value must be true.');

    content = `prop: true`;
    result = await parseSetup(content);
    expect(result.length).to.eq(0);
  });

  it('draft-04 schema', async () => {
    const schema: JSONSchema = {
      $schema: 'http://json-schema.org/draft-04/schema#',
      type: 'object',
      properties: {
        myProperty: {
          $ref: '#/definitions/Interface%3Ctype%3E',
        },
      },
      definitions: {
        'Interface<type>': {
          type: 'object',
          properties: {
            foo: {
              type: 'string',
            },
            multipleOf: {
              type: 'number',
              minimum: 0,
              exclusiveMinimum: true,
            },
          },
        },
      },
    };
    schemaProvider.addSchema(SCHEMA_ID, schema);
    const content = `myProperty:\n  foo: bar\n  multipleOf: 1`;
    const result = await parseSetup(content);
    assert.equal(result.length, 0);
  });

  it('draft-04 schema with https in metaschema URI', async () => {
    const schema: JSONSchema = {
      $schema: 'https://json-schema.org/draft-04/schema#',
      type: 'object',
      properties: {
        myProperty: {
          $ref: '#/definitions/Interface%3Ctype%3E',
        },
      },
      definitions: {
        'Interface<type>': {
          type: 'object',
          properties: {
            foo: {
              type: 'string',
            },
            multipleOf: {
              type: 'number',
              minimum: 0,
              exclusiveMinimum: true,
            },
          },
        },
      },
    };
    schemaProvider.addSchema(SCHEMA_ID, schema);
    const content = `myProperty:\n  foo: bar\n  multipleOf: 1`;
    const result = await parseSetup(content);
    assert.equal(result.length, 0);
  });

  it('resolves relative $ref using local sibling schema path before remote $id ref', async () => {
    const primaryUri = 'file:///schemas/primary.json';
    const secondaryUri = 'file:///schemas/secondary.json';
    const primarySchema: JSONSchema = {
      $id: 'https://example.com/schemas/primary.json',
      type: 'object',
      properties: {
        mode: { $ref: 'secondary.json' },
      },
      required: ['mode'],
    };
    const secondarySchema: JSONSchema = {
      $id: 'https://example.com/schemas/secondary.json',
      type: 'string',
      enum: ['dev', 'prod'],
    };

    schemaProvider.addSchemaWithUri(SCHEMA_ID, primaryUri, primarySchema);
    schemaProvider.addSchemaWithUri(SCHEMA_ID, secondaryUri, secondarySchema);

    const content = `# yaml-language-server: $schema=${primaryUri}\nmode: stage`;
    const result = await parseSetup(content);
    expect(result).to.have.length(1);
    expect(result[0].message).to.include('Value is not accepted. Valid values');
  });

  it('resolves explicit remote $ref instead of same-named local sibling when local schema has no matching $id', async () => {
    const editorUri = 'file:///workspace/values.editor.schema.json';
    const localValuesUri = 'file:///workspace/values.schema.json';
    const remoteUri = 'https://example.com/charts/flux-operator/values.schema.json';

    const editorSchema: JSONSchema = {
      $schema: 'https://json-schema.org/draft-07/schema#',
      type: 'object',
      properties: {
        fluxOperator: { $ref: remoteUri },
      },
    };
    const localValuesSchema: JSONSchema = {
      type: 'object',
      properties: {
        name: { type: 'integer' },
      },
      additionalProperties: false,
    };
    const remoteSchema: JSONSchema = {
      type: 'object',
      properties: {
        logLevel: { type: 'string', enum: ['debug', 'info', 'error'] },
      },
      additionalProperties: false,
    };

    schemaProvider.addSchemaWithUri(SCHEMA_ID, editorUri, editorSchema);
    schemaProvider.addSchemaWithUri(SCHEMA_ID, localValuesUri, localValuesSchema);
    schemaProvider.addSchemaWithUri(SCHEMA_ID, remoteUri, remoteSchema);

    const content = `# yaml-language-server: $schema=${editorUri}\nfluxOperator:\n  logLevel: verbose`;
    const result = await parseSetup(content);
    expect(result).to.have.length(1);
    expect(result[0].message).to.include('Value is not accepted. Valid values');
  });
});
