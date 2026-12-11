import { describe, it, before, beforeEach, afterEach } from 'node:test';
import assert from 'assert';
import * as parser from '../src/languageservice/parser/yamlParser07.js';
import * as SchemaService from '../src/languageservice/services/yamlSchemaService.js';
import type * as JsonSchema from '../src/languageservice/jsonSchema.js';
import requestLight from 'request-light';
import type { SchemaDeletions } from '../src/languageservice/services/yamlSchemaService.js';
import { MODIFICATION_ACTIONS } from '../src/languageservice/services/yamlSchemaService.js';
import { EMPTY_SCHEMA_URL, DEFAULT_KUBERNETES_SCHEMA_VERSION } from '../src/languageservice/utils/schemaUrls.js';
import { expect } from 'chai';
import { ServiceSetup } from './utils/serviceSetup.js';
import type { TestCustomSchemaProvider } from './utils/testHelper.js';
import { SCHEMA_ID, setupLanguageService, setupSchemaIDTextDocument, setupTextDocument, TEST_URI } from './utils/testHelper.js';
import type { LanguageService } from '../src/index.js';
import { SchemaPriority } from '../src/index.js';
import type { ValidationHandler } from '../src/languageserver/handlers/validationHandlers.js';
import type { SettingsState } from '../src/yamlSettings.js';
import { TextDocumentTestManager } from '../src/yamlSettings.js';
import type { Diagnostic, MarkupContent } from 'vscode-languageserver-types';
import { Position } from 'vscode-languageserver-types';
import { getSchemaFromModeline } from '../src/languageservice/services/modelineUtil.js';
import { getGroupVersionKindFromDocument } from '../src/languageservice/services/k8sSchemaUtil.js';

import schemaAssociationSample from './fixtures/sample-association.json' with { type: 'json' };
import schemaStoreSample from './fixtures/sample-schemastore.json' with { type: 'json' };
import schemaSettingsSample from './fixtures/sample-settings.json' with { type: 'json' };
import schemaDefaultSnippetSample from './fixtures/defaultSnippets-const-if-else.json' with { type: 'json' };

import schemaModelineSample from './fixtures/sample-modeline.json' with { type: 'json' };
import schemaDollarSample from './fixtures/sample-dollar-schema.json' with { type: 'json' };

const KUBERNETES_SCHEMA_URL = `https://raw.githubusercontent.com/yannh/kubernetes-json-schema/master/${DEFAULT_KUBERNETES_SCHEMA_VERSION}-standalone-strict/all.json`;

const requestServiceMock = function (uri: string): Promise<string> {
  return Promise.reject<string>(`Resource ${uri} not found.`);
};

const workspaceContext = {
  resolveRelativePath: (relativePath: string, resource: string) => {
    return new URL(relativePath, resource).toString();
  },
};

const schemaRequestServiceForURL = async (uri: string): Promise<string> => {
  const headers = { 'Accept-Encoding': 'gzip, deflate' };
  try {
    const response = await requestLight.xhr({ url: uri, followRedirects: 5, headers });
    return response.responseText;
  } catch (error) {
    throw error.responseText || error.toString();
  }
};

describe('JSON Schema', () => {
  let languageSettingsSetup: ServiceSetup;
  let languageService: LanguageService;

  beforeEach(() => {
    languageSettingsSetup = new ServiceSetup()
      .withValidate()
      .withCustomTags(['!Test', '!Ref sequence'])
      .withSchemaFileMatch({ uri: KUBERNETES_SCHEMA_URL, fileMatch: ['.drone.yml'] })
      .withSchemaFileMatch({ uri: 'https://json.schemastore.org/drone', fileMatch: ['.drone.yml'] })
      .withSchemaFileMatch({ uri: KUBERNETES_SCHEMA_URL, fileMatch: ['test.yml'] })
      .withSchemaFileMatch({ uri: 'https://json.schemastore.org/composer', fileMatch: ['test.yml'] });
    const { languageService: langService } = setupLanguageService(languageSettingsSetup.languageSettings);
    languageService = langService;
  });

  it('Resolving $refs', async function () {
    const service = new SchemaService.YAMLSchemaService(requestServiceMock, workspaceContext);
    service.setSchemaContributions({
      schemas: {
        'https://myschemastore/main': {
          id: 'https://myschemastore/main',
          type: 'object',
          properties: {
            child: {
              $ref: 'https://myschemastore/child',
            },
          },
        },
        'https://myschemastore/child': {
          id: 'https://myschemastore/child',
          type: 'bool',
          description: 'Test description',
        },
      },
    });

    const solvedSchema = await service.getResolvedSchema('https://myschemastore/main');
    assert.deepEqual(solvedSchema.schema.properties['child'], {
      id: 'https://myschemastore/child',
      type: 'bool',
      description: 'Test description',
      _$ref: 'https://myschemastore/child',
      url: 'https://myschemastore/child',
      _baseUri: 'https://myschemastore/child',
      _sourceUri: 'https://myschemastore/child',
    });
  });

  it('Resolving $refs 2', async function () {
    const service = new SchemaService.YAMLSchemaService(requestServiceMock, workspaceContext);
    service.setSchemaContributions({
      schemas: {
        'https://json.schemastore.org/swagger-2.0': {
          id: 'https://json.schemastore.org/swagger-2.0',
          type: 'object',
          properties: {
            responseValue: {
              $ref: '#/definitions/jsonReference',
            },
          },
          definitions: {
            jsonReference: {
              type: 'object',
              required: ['$ref'],
              properties: {
                $ref: {
                  type: 'string',
                },
              },
            },
          },
        },
      },
    });

    const fs = await service.getResolvedSchema('https://json.schemastore.org/swagger-2.0');
    assert.deepEqual(fs.schema.properties['responseValue'], {
      type: 'object',
      required: ['$ref'],
      properties: {
        $ref: {
          type: 'string',
          _sourceUri: 'https://json.schemastore.org/swagger-2.0',
        },
      },
      _$ref: '#/definitions/jsonReference',
      _sourceUri: 'https://json.schemastore.org/swagger-2.0',
    });
  });

  it('Resolving $refs 3', async function () {
    const service = new SchemaService.YAMLSchemaService(requestServiceMock, workspaceContext);
    service.setSchemaContributions({
      schemas: {
        'https://myschemastore/main/schema1.json': {
          id: 'https://myschemastore/main/schema1.json',
          type: 'object',
          properties: {
            p1: {
              $ref: 'schema2.json#/definitions/hello',
            },
            p2: {
              $ref: './schema2.json#/definitions/hello',
            },
            p3: {
              $ref: '/main/schema2.json#/definitions/hello',
            },
          },
        },
        'https://myschemastore/main/schema2.json': {
          id: 'https://myschemastore/main/schema2.json',
          definitions: {
            hello: {
              type: 'string',
              enum: ['object'],
            },
          },
        },
      },
    });

    const fs = await service.getResolvedSchema('https://myschemastore/main/schema1.json');
    assert.deepEqual(fs.schema.properties['p1'], {
      type: 'string',
      enum: ['object'],
      _$ref: 'schema2.json#/definitions/hello',
      _baseUri: 'https://myschemastore/main/schema2.json',
      _sourceUri: 'https://myschemastore/main/schema2.json',
      url: 'https://myschemastore/main/schema2.json',
    });
    assert.deepEqual(fs.schema.properties['p2'], {
      type: 'string',
      enum: ['object'],
      _$ref: './schema2.json#/definitions/hello',
      _baseUri: 'https://myschemastore/main/schema2.json',
      _sourceUri: 'https://myschemastore/main/schema2.json',
      url: 'https://myschemastore/main/schema2.json',
    });
    assert.deepEqual(fs.schema.properties['p3'], {
      type: 'string',
      enum: ['object'],
      _$ref: '/main/schema2.json#/definitions/hello',
      _baseUri: 'https://myschemastore/main/schema2.json',
      _sourceUri: 'https://myschemastore/main/schema2.json',
      url: 'https://myschemastore/main/schema2.json',
    });
  });

  it('Resolving absolute-path $refs without top-level id', async function () {
    const service = new SchemaService.YAMLSchemaService(requestServiceMock, workspaceContext);
    service.setSchemaContributions({
      schemas: {
        'file:///main/schema.json': {
          type: 'object',
          properties: {
            name: {
              $ref: '/main/schema2.json',
            },
          },
          required: ['name'],
        },
        'file:///main/schema2.json': {
          type: 'string',
          enum: ['alice', 'bob'],
          description: 'Allowed names.',
        },
      },
    });

    const fs = await service.getResolvedSchema('file:///main/schema.json');
    assert.deepEqual(fs.errors, []);
    assert.deepEqual(fs.schema.properties['name'], {
      type: 'string',
      enum: ['alice', 'bob'],
      description: 'Allowed names.',
      _$ref: '/main/schema2.json',
      _baseUri: 'file:///main/schema2.json',
      _sourceUri: 'file:///main/schema2.json',
      url: 'file:///main/schema2.json',
    });
  });

  it('Preserves markdownDescription on $ref siblings', async function () {
    const service = new SchemaService.YAMLSchemaService(requestServiceMock, workspaceContext);
    service.setSchemaContributions({
      schemas: {
        'https://myschemastore/main/schema.json': {
          $schema: 'http://json-schema.org/draft-07/schema#',
          id: 'https://myschemastore/main/schema.json',
          type: 'object',
          properties: {
            bar: {
              $ref: '#/$defs/veggie',
              title: 'bar title',
              description: 'bar desc',
              markdownDescription: 'bar md desc **bold** \n * line \n* another \n\n',
            },
          },
          $defs: {
            veggie: {
              type: 'string',
              enum: ['potato', 'carrot'],
            },
          },
        },
      },
    });

    const resolvedSchema = await service.getResolvedSchema('https://myschemastore/main/schema.json');
    const barSchema = resolvedSchema.schema.properties['bar'] as JsonSchema.JSONSchema;
    assert.strictEqual(barSchema.description, 'bar desc');
    assert.strictEqual(barSchema.markdownDescription, 'bar md desc **bold** \n * line \n* another \n\n');
    assert.deepStrictEqual(barSchema.enum, ['potato', 'carrot']);
  });

  describe('Compound Schema Documents', () => {
    let validationHandler: ValidationHandler;
    let yamlSettings: SettingsState;
    let schemaProvider: TestCustomSchemaProvider;

    before(() => {
      const languageSettingsSetup = new ServiceSetup().withValidate();
      const {
        validationHandler: valHandler,
        yamlSettings: settings,
        schemaProvider: provider,
      } = setupLanguageService(languageSettingsSetup.languageSettings);
      validationHandler = valHandler;
      yamlSettings = settings;
      schemaProvider = provider;
    });

    function parseSetup(content: string, customSchemaID?: string): Promise<Diagnostic[]> {
      const testTextDocument = setupSchemaIDTextDocument(content, customSchemaID);
      yamlSettings.documents = new TextDocumentTestManager();
      (yamlSettings.documents as TextDocumentTestManager).set(testTextDocument);
      return validationHandler.validateTextDocument(testTextDocument);
    }

    describe('embedded resources', () => {
      const ROOT_URI = 'https://example.com/schema/customer';
      const rootSchema: JsonSchema.JSONSchema = {
        $schema: 'https://json-schema.org/draft/2020-12/schema',
        $id: 'https://example.com/schema/customer',
        type: 'object',
        properties: {
          name: { type: 'string' },
          phone: { $ref: '/schema/common#/$defs/phone' },
          address: { $ref: '/schema/address' },
        },
        required: ['name', 'phone', 'address'],
        additionalProperties: false,
        $defs: {
          'https://example.com/schema/address': {
            $id: 'https://example.com/schema/address',
            type: 'object',
            properties: {
              address: { type: 'string' },
              city: { type: 'string' },
              postalCode: { $ref: '/schema/common#USZip' },
              state: { $ref: '#/$defs/states' },
            },
            required: ['address', 'city', 'postalCode', 'state'],
            additionalProperties: false,
            $defs: {
              states: {
                enum: ['CA', 'NY'],
              },
            },
          },
          'https://example.com/schema/common': {
            $schema: 'https://json-schema.org/draft/2019-09/schema',
            $id: 'https://example.com/schema/common',
            $defs: {
              phone: {
                type: 'string',
                pattern: '^[+]?[(]?[0-9]{3}[)]?[-s.]?[0-9]{3}[-s.]?[0-9]{4,6}$',
              },
              usaPostalCode: {
                $anchor: 'USZip',
                type: 'string',
                pattern: '^[0-9]{5}(?:-[0-9]{4})?$',
              },
              unsignedInt: {
                type: 'integer',
                minimum: 0,
              },
            },
          },
        },
      };

      beforeEach(() => {
        schemaProvider.addSchemaWithUri(ROOT_URI, ROOT_URI, rootSchema);
      });

      afterEach(() => {
        schemaProvider.deleteSchema(ROOT_URI);
      });

      it('accepts valid instances that reference embedded resources', async () => {
        const content = `name: "Customer1"
phone: "123-123-1234"
address:
  address: "123 King St"
  city: "San Francisco"
  postalCode: "12345-6789"
  state: "CA"
`;
        const result = await parseSetup(content, ROOT_URI);
        expect(result).to.be.empty;
      });

      it('reports validation errors across embedded resources', async () => {
        const content = `name: 123
phone: "not a phone"
address:
  address: "123 King St"
  city: "Toronto"
  postalCode: "ABCDE"
  state: "ZZ"
`;
        const result = await parseSetup(content, ROOT_URI);
        expect(result).to.have.length(4);
        expect(result[0].message).to.include('Incorrect type.');
        expect(result[0].message).to.include('string');
        expect(result[1].message).to.include('String does not match the pattern');
        expect(result[2].message).to.include('String does not match the pattern');
        expect(result[3].message).to.include('Value is not accepted. Valid values:');
        expect(result[3].message).to.include('CA');
        expect(result[3].message).to.include('NY');
      });
    });

    describe('cross-dialect behavior', () => {
      describe('ref sibling semantics across dialects', () => {
        const ROOT_URI = 'https://example.com/schema/root';

        describe('draft-07 root with draft-2019-09 embedded resource', () => {
          const rootSchema: JsonSchema.JSONSchema = {
            $schema: 'http://json-schema.org/draft-07/schema#',
            $id: 'https://example.com/schema/root',
            type: 'object',
            properties: {
              code: { $ref: '/schema/embedded' },
            },
            required: ['code'],
            additionalProperties: false,
            $defs: {
              'https://example.com/schema/embedded': {
                $schema: 'https://json-schema.org/draft/2019-09/schema',
                $id: 'https://example.com/schema/embedded',
                $defs: {
                  BaseString: { type: 'string' },
                },
                allOf: [
                  {
                    $ref: '#/$defs/BaseString',
                    minLength: 5,
                    pattern: '^foo',
                  },
                ],
              },
            },
          };

          beforeEach(() => {
            schemaProvider.addSchemaWithUri(ROOT_URI, ROOT_URI, rootSchema);
          });

          afterEach(() => {
            schemaProvider.deleteSchema(ROOT_URI);
          });

          it('applies $ref sibling constraints inside embedded 2019-09 resource', async () => {
            const content = `code: "bar"`;
            const result = await parseSetup(content, ROOT_URI);
            expect(result).to.have.length(2);
            expect(result[0].message).to.include('String is shorter than the minimum length of 5.');
            expect(result[1].message).to.include('String does not match the pattern');
          });

          it('accepts value that satisfies embedded 2019-09 constraints', async () => {
            const content = `code: "foobar"`;
            const result = await parseSetup(content, ROOT_URI);
            expect(result).to.be.empty;
          });
        });

        describe('draft-2019-09 root with draft-07 embedded resource', () => {
          const rootSchema: JsonSchema.JSONSchema = {
            $schema: 'https://json-schema.org/draft/2019-09/schema',
            $id: 'https://example.com/schema/root',
            type: 'object',
            properties: {
              code: { $ref: '/schema/embedded' },
            },
            required: ['code'],
            additionalProperties: false,
            $defs: {
              'https://example.com/schema/embedded': {
                $schema: 'http://json-schema.org/draft-07/schema#',
                $id: 'https://example.com/schema/embedded',
                $defs: {
                  BaseString: { type: 'string' },
                },
                allOf: [
                  {
                    $ref: '#/$defs/BaseString',
                    minLength: 999,
                    pattern: '^SHOULD_NOT_APPLY$',
                  },
                ],
              },
            },
          };

          beforeEach(() => {
            schemaProvider.addSchemaWithUri(ROOT_URI, ROOT_URI, rootSchema);
          });

          afterEach(() => {
            schemaProvider.deleteSchema(ROOT_URI);
          });

          it('ignores $ref sibling constraints inside embedded draft-07 resource', async () => {
            const content = `code: "bar"`;
            const result = await parseSetup(content, ROOT_URI);
            expect(result).to.be.empty;
          });

          it('still enforces the referenced target schema (type string)', async () => {
            const content = `code: 123`;
            const result = await parseSetup(content, ROOT_URI);
            expect(result).to.have.length(1);
            expect(result[0].message).to.include('Incorrect type.');
            expect(result[0].message).to.include('string');
          });
        });
      });

      describe('meta validation for mixed-dialect subschemas', () => {
        afterEach(() => {
          schemaProvider.deleteSchema(SCHEMA_ID);
        });

        it('draft-2020 root with draft-04 subschema', async () => {
          const schema: JsonSchema.JSONSchema = {
            $schema: 'https://json-schema.org/draft/2020-12/schema',
            type: 'object',
            properties: {
              age: {
                allOf: [
                  {
                    $schema: 'http://json-schema.org/draft-04/schema#',
                    type: 'number',
                    minimum: 0,
                    exclusiveMinimum: 0,
                  },
                ],
              },
            },
          };
          schemaProvider.addSchema(SCHEMA_ID, schema);
          const failResult = await parseSetup('age: 0');
          expect(failResult).to.have.length(1);
          expect(failResult[0].message).to.include('is not valid:');
          expect(failResult[0].message).to.include(SCHEMA_ID);
          expect(failResult[0].message).to.include('/exclusiveMinimum : Incorrect type. Expected "boolean".');
        });

        it('draft-2020 root with draft-07 subschema', async () => {
          const schema: JsonSchema.JSONSchema = {
            $schema: 'https://json-schema.org/draft/2020-12/schema',
            type: 'object',
            properties: {
              score: {
                anyOf: [
                  {
                    $schema: 'http://json-schema.org/draft-07/schema#',
                    type: 'number',
                    exclusiveMinimum: true,
                  },
                ],
              },
            },
          };
          schemaProvider.addSchema(SCHEMA_ID, schema);
          const failResult = await parseSetup('score: 0');
          expect(failResult).to.have.length(1);
          expect(failResult[0].message).to.include('is not valid:');
          expect(failResult[0].message).to.include(SCHEMA_ID);
          expect(failResult[0].message).to.include('/exclusiveMinimum : Incorrect type. Expected "number".');
        });
      });
    });
  });

  it('FileSchema', async function () {
    const service = new SchemaService.YAMLSchemaService(requestServiceMock, workspaceContext);

    service.setSchemaContributions({
      schemas: {
        main: {
          id: 'main',
          type: 'object',
          properties: {
            child: {
              type: 'object',
              properties: {
                grandchild: {
                  type: 'number',
                  description: 'Meaning of Life',
                },
              },
            },
          },
        },
      },
    });

    const fs = await service.getResolvedSchema('main');
    const section = fs.getSection(['child', 'grandchild']);
    assert.equal(section.description, 'Meaning of Life');
  });

  it('Array FileSchema', async function () {
    const service = new SchemaService.YAMLSchemaService(requestServiceMock, workspaceContext);

    service.setSchemaContributions({
      schemas: {
        main: {
          id: 'main',
          type: 'object',
          properties: {
            child: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  grandchild: {
                    type: 'number',
                    description: 'Meaning of Life',
                  },
                },
              },
            },
          },
        },
      },
    });

    const fs = await service.getResolvedSchema('main');
    const section = fs.getSection(['child', '0', 'grandchild']);
    assert.equal(section.description, 'Meaning of Life');
  });

  it('Missing subschema', async function () {
    const service = new SchemaService.YAMLSchemaService(requestServiceMock, workspaceContext);

    service.setSchemaContributions({
      schemas: {
        main: {
          id: 'main',
          type: 'object',
          properties: {
            child: {
              type: 'object',
            },
          },
        },
      },
    });

    const fs = await service.getResolvedSchema('main');
    const section = fs.getSection(['child', 'grandchild']);
    assert.strictEqual(section, undefined);
  });

  it('Preloaded Schema', async function () {
    const service = new SchemaService.YAMLSchemaService(requestServiceMock, workspaceContext);
    const id = 'https://myschemastore/test1';
    const schema: JsonSchema.JSONSchema = {
      type: 'object',
      properties: {
        child: {
          type: 'object',
          properties: {
            grandchild: {
              type: 'number',
              description: 'Meaning of Life',
            },
          },
        },
      },
    };

    service.registerExternalSchema(id, ['*.json'], schema);

    const fs = await service.getSchemaForResource('test.json', undefined);
    const section = fs.getSection(['child', 'grandchild']);
    assert.equal(section.description, 'Meaning of Life');
  });

  it('Schema has url', async () => {
    const service = new SchemaService.YAMLSchemaService(requestServiceMock, workspaceContext);
    const id = 'https://myschemastore/test1';
    const schema: JsonSchema.JSONSchema = {
      type: 'object',
      properties: {
        child: {
          type: 'object',
          properties: {
            grandchild: {
              type: 'number',
              description: 'Meaning of Life',
            },
          },
        },
      },
    };

    service.registerExternalSchema(id, ['*.json'], schema);

    const result = await service.getSchemaForResource('test.json', undefined);

    expect(result.schema.url).equal(id);
  });

  it('Null Schema', async function () {
    const service = new SchemaService.YAMLSchemaService(requestServiceMock, workspaceContext);

    const schema = await service.getSchemaForResource('test.json', undefined);
    assert.equal(schema, null);
  });

  it('Schema not found', async function () {
    const service = new SchemaService.YAMLSchemaService(requestServiceMock, workspaceContext);

    const schema = await service.loadSchema('test.json');
    assert.notEqual(schema.errors.length, 0);
  });

  it('Schema with non uri registers correctly', async function () {
    const service = new SchemaService.YAMLSchemaService(requestServiceMock, workspaceContext);
    const non_uri = 'non_uri';
    service.registerExternalSchema(non_uri, ['*.yml', '*.yaml'], {
      properties: {
        test_node: {
          description: 'my test_node description',
          enum: ['test 1', 'test 2'],
        },
      },
    });
    const schema = await service.getResolvedSchema(non_uri);
    assert.notEqual(schema, undefined);
  });
  it('Modifying schema', async () => {
    const service = new SchemaService.YAMLSchemaService(requestServiceMock, workspaceContext);
    service.setSchemaContributions({
      schemas: {
        'https://myschemastore/main/schema1.json': {
          type: 'object',
          properties: {
            apiVersion: {
              type: 'string',
              enum: ['v1'],
            },
            kind: {
              type: 'string',
              enum: ['Pod'],
            },
          },
        },
      },
    });

    await service.addContent({
      action: MODIFICATION_ACTIONS.add,
      path: 'properties/apiVersion',
      key: 'enum',
      content: ['v2', 'v3'],
      schema: 'https://myschemastore/main/schema1.json',
    });

    const fs = await service.getResolvedSchema('https://myschemastore/main/schema1.json');
    assert.deepEqual(fs.schema.properties['apiVersion'], {
      type: 'string',
      enum: ['v2', 'v3'],
      _sourceUri: 'https://myschemastore/main/schema1.json',
    });
    assert.deepEqual(fs.schema.properties['kind'], {
      type: 'string',
      enum: ['Pod'],
      _sourceUri: 'https://myschemastore/main/schema1.json',
    });
  });

  it('Deleting schema', async () => {
    const service = new SchemaService.YAMLSchemaService(requestServiceMock, workspaceContext);
    service.setSchemaContributions({
      schemas: {
        'https://myschemastore/main/schema1.json': {
          type: 'object',
          properties: {
            apiVersion: {
              type: 'string',
              enum: ['v1'],
            },
            kind: {
              type: 'string',
              enum: ['Pod'],
            },
          },
        },
      },
    });

    await service.deleteContent({
      action: MODIFICATION_ACTIONS.delete,
      path: 'properties',
      key: 'apiVersion',
      schema: 'https://myschemastore/main/schema1.json',
    } as SchemaDeletions);

    const fs = await service.getResolvedSchema('https://myschemastore/main/schema1.json');
    assert.notDeepEqual(fs.schema.properties['apiVersion'], {
      type: 'string',
      enum: ['v2', 'v3'],
    });
    assert.equal(fs.schema.properties['apiVersion'], undefined);
    assert.deepEqual(fs.schema.properties['kind'], {
      type: 'string',
      enum: ['Pod'],
      _sourceUri: 'https://myschemastore/main/schema1.json',
    });
  });

  it('Deleting schemas', async () => {
    const service = new SchemaService.YAMLSchemaService(requestServiceMock, workspaceContext);
    service.setSchemaContributions({
      schemas: {
        'https://myschemastore/main/schema1.json': {
          type: 'object',
        },
      },
    });
    await service.deleteSchemas({
      action: MODIFICATION_ACTIONS.deleteAll,
      schemas: ['https://myschemastore/main/schema1.json'],
    } as SchemaService.SchemaDeletionsAll);
    const fs = await service.getResolvedSchema('https://myschemastore/main/schema1.json');
    assert.equal(fs, undefined);
  });

  it('Modifying schema works with kubernetes resolution', async () => {
    const service = new SchemaService.YAMLSchemaService(schemaRequestServiceForURL, workspaceContext);
    service.registerExternalSchema(KUBERNETES_SCHEMA_URL);

    await service.addContent({
      action: MODIFICATION_ACTIONS.add,
      path: '/oneOf/1/properties',
      key: 'foobar',
      content: ['hello', 'world'],
      schema: KUBERNETES_SCHEMA_URL,
    });

    const fs = await service.getResolvedSchema(KUBERNETES_SCHEMA_URL);
    assert.deepEqual((fs.schema.oneOf[1] as JsonSchema.JSONSchema).properties['foobar'], ['hello', 'world']);
  });

  it('Deleting schema works with Kubernetes resolution', async () => {
    const service = new SchemaService.YAMLSchemaService(schemaRequestServiceForURL, workspaceContext);
    service.registerExternalSchema(KUBERNETES_SCHEMA_URL);

    await service.deleteContent({
      action: MODIFICATION_ACTIONS.delete,
      path: 'oneOf/1',
      key: 'properties',
      schema: KUBERNETES_SCHEMA_URL,
    });

    const fs = await service.getResolvedSchema(KUBERNETES_SCHEMA_URL);
    assert.equal((fs.schema.oneOf[1] as JsonSchema.JSONSchema).properties, undefined);
  });

  it('Adding a brand new schema', async () => {
    const service = new SchemaService.YAMLSchemaService(schemaRequestServiceForURL, workspaceContext);
    service.saveSchema('hello_world', {
      enum: ['test1', 'test2'],
    });

    const hello_world_schema = await service.getResolvedSchema('hello_world');
    assert.deepEqual(hello_world_schema.schema.enum, ['test1', 'test2']);
  });

  describe('Modifying a schema section that is pulled in through a $ref', () => {
    const schemaUri = 'https://schema.example/schema.json';
    const typeSchema = (): JsonSchema.JSONSchema => ({
      $schema: 'https://json-schema.org/draft/2020-12/schema',
      $id: schemaUri,
      $ref: '#/$defs/myobject',
      $defs: {
        myobject: {
          type: 'object',
          properties: {
            myType: { type: 'string' },
            myProperties: { type: 'object' },
          },
        },
      },
    });
    const allOf: JsonSchema.JSONSchema[] = [
      {
        if: { properties: { myType: { const: 'first' } } },
        then: { properties: { myProperties: { properties: { myFirstProperty: { type: 'string' } } } } },
      },
    ];

    it('adds a new keyword to the referenced definition', async () => {
      const service = new SchemaService.YAMLSchemaService(requestServiceMock, workspaceContext);
      service.saveSchema(schemaUri, typeSchema());
      // resolve once first: the edit must reach a schema that was already resolved
      await service.getResolvedSchema(schemaUri);

      await service.addContent({
        action: MODIFICATION_ACTIONS.add,
        schema: schemaUri,
        path: '$defs/myobject',
        key: 'allOf',
        content: allOf,
      });

      const resolved = await service.getResolvedSchema(schemaUri);
      assert.deepStrictEqual(resolved.schema.allOf?.length, 1);
      const then = (resolved.schema.allOf[0] as JsonSchema.JSONSchema).then as JsonSchema.JSONSchema;
      assert.ok((then.properties?.myProperties as JsonSchema.JSONSchema)?.properties?.myFirstProperty);
    });

    it('replaces the whole referenced definition', async () => {
      const service = new SchemaService.YAMLSchemaService(requestServiceMock, workspaceContext);
      service.saveSchema(schemaUri, typeSchema());
      await service.getResolvedSchema(schemaUri);

      await service.addContent({
        action: MODIFICATION_ACTIONS.add,
        schema: schemaUri,
        path: '$defs',
        key: 'myobject',
        content: {
          type: 'object',
          properties: {
            myType: { type: 'string', enum: ['first', 'second'] },
          },
          allOf,
        },
      });

      const resolved = await service.getResolvedSchema(schemaUri);
      assert.deepStrictEqual((resolved.schema.properties?.myType as JsonSchema.JSONSchema)?.enum, ['first', 'second']);
      assert.strictEqual(resolved.schema.properties?.myProperties, undefined);
      assert.strictEqual(resolved.schema.allOf?.length, 1);
    });

    it('can be applied several times in a row', async () => {
      const service = new SchemaService.YAMLSchemaService(requestServiceMock, workspaceContext);
      service.saveSchema(schemaUri, typeSchema());
      await service.getResolvedSchema(schemaUri);

      await service.addContent({
        action: MODIFICATION_ACTIONS.add,
        schema: schemaUri,
        path: '$defs/myobject/properties/myType',
        key: 'enum',
        content: ['first', 'second'],
      });
      await service.addContent({
        action: MODIFICATION_ACTIONS.add,
        schema: schemaUri,
        path: '$defs/myobject',
        key: 'allOf',
        content: allOf,
      });

      const resolved = await service.getResolvedSchema(schemaUri);
      assert.deepStrictEqual((resolved.schema.properties?.myType as JsonSchema.JSONSchema)?.enum, ['first', 'second']);
      assert.strictEqual(resolved.schema.allOf?.length, 1);
    });

    it('removes a keyword from the referenced definition', async () => {
      const service = new SchemaService.YAMLSchemaService(requestServiceMock, workspaceContext);
      const schema = typeSchema();
      schema.$defs.myobject.allOf = allOf;
      service.saveSchema(schemaUri, schema);
      await service.getResolvedSchema(schemaUri);

      await service.deleteContent({
        action: MODIFICATION_ACTIONS.delete,
        schema: schemaUri,
        path: '$defs/myobject',
        key: 'allOf',
      });

      const resolved = await service.getResolvedSchema(schemaUri);
      assert.strictEqual(resolved.schema.allOf, undefined);
    });

    it('reaches schemas that $ref the modified schema', async () => {
      const service = new SchemaService.YAMLSchemaService(requestServiceMock, workspaceContext);
      service.saveSchema(schemaUri, typeSchema());
      service.saveSchema('https://schema.example/wrapper.json', {
        properties: { item: { $ref: schemaUri } },
      });
      await service.getResolvedSchema('https://schema.example/wrapper.json');

      await service.addContent({
        action: MODIFICATION_ACTIONS.add,
        schema: schemaUri,
        path: '$defs/myobject/properties/myType',
        key: 'enum',
        content: ['first', 'second'],
      });

      const resolved = await service.getResolvedSchema('https://schema.example/wrapper.json');
      assert.deepStrictEqual(
        ((resolved.schema.properties?.item as JsonSchema.JSONSchema)?.properties?.myType as JsonSchema.JSONSchema)?.enum,
        ['first', 'second']
      );
    });

    it('is used for completion', async () => {
      languageService.configure(new ServiceSetup().withCompletion().languageSettings);
      languageService.addSchema(schemaUri, typeSchema());
      const content = `# yaml-language-server: $schema=${schemaUri}\nmyType: first\nmyProperties:\n  `;
      const document = setupTextDocument(content);
      // complete once so the schema is resolved before it is modified
      await languageService.doComplete(document, Position.create(3, 2), false);

      await languageService.modifySchemaContent({
        action: MODIFICATION_ACTIONS.add,
        schema: schemaUri,
        path: '$defs/myobject',
        key: 'allOf',
        content: allOf,
      });

      const result = await languageService.doComplete(document, Position.create(3, 2), false);
      assert.deepStrictEqual(
        result.items.map((item) => item.label),
        ['myFirstProperty']
      );
    });
  });

  it('Saving a schema replaces an existing one', async () => {
    const service = new SchemaService.YAMLSchemaService(requestServiceMock, workspaceContext);
    service.saveSchema('hello_world', { enum: ['test1', 'test2'] });
    await service.getResolvedSchema('hello_world');

    service.saveSchema('hello_world', { enum: ['test3'] });

    const hello_world_schema = await service.getResolvedSchema('hello_world');
    assert.deepStrictEqual(hello_world_schema.schema.enum, ['test3']);
  });

  it('Deleting an existing schema', async () => {
    const service = new SchemaService.YAMLSchemaService(schemaRequestServiceForURL, workspaceContext);
    service.saveSchema('hello_world', {
      enum: ['test1', 'test2'],
    });

    await service.deleteSchema('hello_world');

    const hello_world_schema = await service.getResolvedSchema('hello_world');
    assert.equal(hello_world_schema, null);
  });

  describe('Test schema priority', function () {
    const modelineSchemaUri = new URL('./fixtures/sample-modeline.json', import.meta.url).href;
    const dollarSchemaUri = new URL('./fixtures/sample-dollar-schema.json', import.meta.url).href;

    let languageSettingsSetup: ServiceSetup;

    beforeEach(() => {
      languageSettingsSetup = new ServiceSetup()
        .withCompletion()
        .withSchemaFileMatch({ uri: modelineSchemaUri, fileMatch: [], schema: schemaModelineSample })
        .withSchemaFileMatch({ uri: dollarSchemaUri, fileMatch: [], schema: schemaDollarSample });
    });

    for (const { description, uri } of [
      { description: 'encoded Windows drive colon', uri: 'file:///c%3A/Users/user1/schema.json' },
      { description: 'unencoded Windows drive colon', uri: 'file:///c:/Users/user1/schema.json' },
    ]) {
      it(`Preserves settings priority for ${description}`, async () => {
        languageSettingsSetup
          .withSchemaFileMatch({
            fileMatch: ['test.yaml'],
            uri: 'https://example.test/schema-store.json',
            priority: SchemaPriority.SchemaStore,
            schema: schemaStoreSample,
          })
          .withSchemaFileMatch({
            fileMatch: ['test.yaml'],
            uri,
            priority: SchemaPriority.Settings,
            schema: schemaSettingsSample,
          });
        languageService.configure(languageSettingsSetup.languageSettings);
        const document = setupTextDocument('');
        const result = await languageService.doComplete(document, Position.create(0, 0), false);
        assert.strictEqual(result.items.length, 1);
        assert.strictEqual(result.items[0].label, 'settings');
      });
    }

    it('Modeline Schema takes precendence over all other schema APIs', async () => {
      languageSettingsSetup
        .withSchemaFileMatch({
          fileMatch: ['test.yaml'],
          uri: TEST_URI,
          priority: SchemaPriority.SchemaStore,
          schema: schemaStoreSample,
        })
        .withSchemaFileMatch({
          fileMatch: ['test.yaml'],
          uri: TEST_URI,
          priority: SchemaPriority.SchemaAssociation,
          schema: schemaAssociationSample,
        })
        .withSchemaFileMatch({
          fileMatch: ['test.yaml'],
          uri: TEST_URI,
          priority: SchemaPriority.Settings,
          schema: schemaSettingsSample,
        })
        .withSchemaFileMatch({
          fileMatch: ['test.yaml'],
          uri: EMPTY_SCHEMA_URL,
          priority: SchemaPriority.SchemaDetectionDisabled,
          schema: true,
        });
      languageService.configure(languageSettingsSetup.languageSettings);
      languageService.registerCustomSchemaProvider((uri: string) => Promise.resolve(uri));
      const testTextDocument = setupTextDocument(
        `# yaml-language-server: $schema=${modelineSchemaUri}\n$schema: ${dollarSchemaUri}\n\n`
      );
      const result = await languageService.doComplete(testTextDocument, Position.create(1, 0), false);
      assert.strictEqual(result.items.length, 1);
      assert.strictEqual(result.items[0].label, 'modeline');
    });

    it('Explicit $schema takes precedence over all other lower priority schemas', async () => {
      languageSettingsSetup
        .withSchemaFileMatch({
          fileMatch: ['test.yaml'],
          uri: TEST_URI,
          priority: SchemaPriority.SchemaStore,
          schema: schemaStoreSample,
        })
        .withSchemaFileMatch({
          fileMatch: ['test.yaml'],
          uri: TEST_URI,
          priority: SchemaPriority.SchemaAssociation,
          schema: schemaAssociationSample,
        })
        .withSchemaFileMatch({
          fileMatch: ['test.yaml'],
          uri: TEST_URI,
          priority: SchemaPriority.Settings,
          schema: schemaSettingsSample,
        });
      languageService.configure(languageSettingsSetup.languageSettings);
      languageService.registerCustomSchemaProvider((uri: string) => Promise.resolve(uri));
      const testTextDocument = setupTextDocument(`$schema: ${dollarSchemaUri}\n\n`);
      const result = await languageService.doComplete(testTextDocument, Position.create(1, 0), false);
      assert.strictEqual(result.items.length, 1);
      assert.strictEqual(result.items[0].label, 'dollar-schema');
    });

    it('Manually setting schema takes precendence over all other lower priority schemas', async () => {
      languageSettingsSetup
        .withSchemaFileMatch({
          fileMatch: ['test.yaml'],
          uri: TEST_URI,
          priority: SchemaPriority.SchemaStore,
          schema: schemaStoreSample,
        })
        .withSchemaFileMatch({
          fileMatch: ['test.yaml'],
          uri: TEST_URI,
          priority: SchemaPriority.SchemaAssociation,
          schema: schemaAssociationSample,
        })
        .withSchemaFileMatch({
          fileMatch: ['test.yaml'],
          uri: TEST_URI,
          priority: SchemaPriority.Settings,
          schema: schemaSettingsSample,
        });
      languageService.configure(languageSettingsSetup.languageSettings);
      const testTextDocument = setupTextDocument('');
      const result = await languageService.doComplete(testTextDocument, Position.create(0, 0), false);
      assert.strictEqual(result.items.length, 1);
      assert.strictEqual(result.items[0].label, 'settings');
    });

    it('SchemaDetectionDisabled takes precedence over manually configured schemas', async () => {
      languageSettingsSetup
        .withSchemaFileMatch({
          fileMatch: ['test.yaml'],
          uri: TEST_URI,
          priority: SchemaPriority.Settings,
          schema: schemaSettingsSample,
        })
        .withSchemaFileMatch({
          fileMatch: ['test.yaml'],
          uri: EMPTY_SCHEMA_URL,
          priority: SchemaPriority.SchemaDetectionDisabled,
          schema: true,
        });
      languageService.configure(languageSettingsSetup.languageSettings);
      const testTextDocument = setupTextDocument('');
      const result = await languageService.doComplete(testTextDocument, Position.create(0, 0), false);
      assert.strictEqual(result.items.length, 0);
    });

    it('SchemaAssociation takes precendence over SchemaStore', async () => {
      languageSettingsSetup
        .withSchemaFileMatch({
          fileMatch: ['test.yaml'],
          uri: TEST_URI,
          priority: SchemaPriority.SchemaStore,
          schema: schemaStoreSample,
        })
        .withSchemaFileMatch({
          fileMatch: ['test.yaml'],
          uri: TEST_URI,
          priority: SchemaPriority.SchemaAssociation,
          schema: schemaAssociationSample,
        });
      languageService.configure(languageSettingsSetup.languageSettings);
      const testTextDocument = setupTextDocument('');
      const result = await languageService.doComplete(testTextDocument, Position.create(0, 0), false);
      assert.strictEqual(result.items.length, 1);
      assert.strictEqual(result.items[0].label, 'association');
    });

    it('SchemaDetectionDisabled takes precedence over SchemaAssociation', async () => {
      const schemaDetectionDisabledSetup = new ServiceSetup()
        .withCompletion()
        .withSchemaFileMatch({
          fileMatch: ['test.yaml'],
          uri: TEST_URI,
          priority: SchemaPriority.SchemaAssociation,
          schema: schemaAssociationSample,
        })
        .withSchemaFileMatch({
          fileMatch: ['test.yaml'],
          uri: EMPTY_SCHEMA_URL,
          priority: SchemaPriority.SchemaDetectionDisabled,
          schema: true,
        });

      languageService.configure(schemaDetectionDisabledSetup.languageSettings);
      const testTextDocument = setupTextDocument('');
      const result = await languageService.doComplete(testTextDocument, Position.create(0, 0), false);

      assert.strictEqual(result.items.length, 0);
    });

    it('SchemaDetectionDisabled takes precedence over SchemaStore', async () => {
      const schemaDetectionDisabledSetup = new ServiceSetup()
        .withCompletion()
        .withSchemaFileMatch({
          fileMatch: ['test.yaml'],
          uri: TEST_URI,
          priority: SchemaPriority.SchemaStore,
          schema: schemaStoreSample,
        })
        .withSchemaFileMatch({
          fileMatch: ['test.yaml'],
          uri: EMPTY_SCHEMA_URL,
          priority: SchemaPriority.SchemaDetectionDisabled,
          schema: true,
        });

      languageService.configure(schemaDetectionDisabledSetup.languageSettings);
      const testTextDocument = setupTextDocument('');
      const result = await languageService.doComplete(testTextDocument, Position.create(0, 0), false);

      assert.strictEqual(result.items.length, 0);
    });

    it('SchemaStore is highest priority if nothing else is available', async () => {
      languageSettingsSetup.withSchemaFileMatch({
        fileMatch: ['test.yaml'],
        uri: TEST_URI,
        priority: SchemaPriority.SchemaStore,
        schema: schemaStoreSample,
      });
      languageService.configure(languageSettingsSetup.languageSettings);
      const testTextDocument = setupTextDocument('');
      const result = await languageService.doComplete(testTextDocument, Position.create(0, 0), false);
      assert.strictEqual(result.items.length, 1);
      assert.strictEqual(result.items[0].label, 'schemastore');
    });

    it('Default snippet with description', async () => {
      languageSettingsSetup.withSchemaFileMatch({
        fileMatch: ['test.yaml'],
        uri: TEST_URI,
        priority: SchemaPriority.SchemaStore,
        schema: schemaDefaultSnippetSample,
      });
      languageService.configure(languageSettingsSetup.languageSettings);
      const testTextDocument = setupTextDocument('foo:  ');
      const result = await languageService.doComplete(testTextDocument, Position.create(0, 5), false);
      assert.strictEqual(result.items.length, 2);
      assert.notStrictEqual(result.items[0].documentation, undefined);
      assert.notStrictEqual(result.items[1].documentation, undefined);
      assert.strictEqual((result.items[0].documentation as MarkupContent).value, '# FooBar\n```Foo Bar```');
      assert.strictEqual((result.items[1].documentation as MarkupContent).value, '# FooBaz\n```Foo Baz```');
    });
  });

  describe('Test getGroupVersionKindFromDocument', function () {
    it('should resolve the implicit core group for builtin kubernetes resources', async () => {
      checkReturnGroupVersionKind('apiVersion: v1\nkind: Pod', false, 'core', 'v1', 'Pod');
    });

    it('builtin kubernetes resource with complex apiVersion should get resolved ', async () => {
      checkReturnGroupVersionKind(
        'apiVersion: admissionregistration.k8s.io/v1\nkind: MutatingWebhook',
        false,
        'admissionregistration.k8s.io',
        'v1',
        'MutatingWebhook'
      );
    });

    it('custom argo application CRD should get resolved', async () => {
      checkReturnGroupVersionKind(
        'apiVersion: argoproj.io/v1alpha1\nkind: Application',
        false,
        'argoproj.io',
        'v1alpha1',
        'Application'
      );
    });

    it('custom argo application CRD with whitespace should get resolved', async () => {
      checkReturnGroupVersionKind(
        'apiVersion: argoproj.io/v1alpha1\nkind: Application ',
        false,
        'argoproj.io',
        'v1alpha1',
        'Application'
      );
    });

    it('custom argo application CRD with other fields should get resolved', async () => {
      checkReturnGroupVersionKind(
        'someOtherVal: test\napiVersion: argoproj.io/v1alpha1\nkind: Application\nmetadata:\n  name: my-app',
        false,
        'argoproj.io',
        'v1alpha1',
        'Application'
      );
    });

    function checkReturnGroupVersionKind(
      content: string,
      error: boolean,
      expectedGroup: string,
      expectedVersion: string,
      expectedKind: string
    ): void {
      const yamlDoc = parser.parse(content);
      const res = getGroupVersionKindFromDocument(yamlDoc.documents[0]);
      if (error) {
        assert.strictEqual(res, undefined);
      } else {
        assert.strictEqual(res.group, expectedGroup);
        assert.strictEqual(res.version, expectedVersion);
        assert.strictEqual(res.kind, expectedKind);
      }
    }
  });

  describe('Test schema validation disabling via modeline', function () {
    it('should not validate when schema is disabled via modeline with $schema=none', async () => {
      const schema = {
        type: 'object',
        properties: {
          name: {
            type: 'string',
          },
          age: {
            type: 'number',
            minimum: 0,
          },
        },
        required: ['name'],
      };
      const languageSettingsSetup = new ServiceSetup().withValidate().withSchemaFileMatch({
        uri: 'http://test-schema.org/person',
        fileMatch: ['*.yml'],
        schema,
      });
      const { languageService: langService } = setupLanguageService(languageSettingsSetup.languageSettings);
      const content = '# yaml-language-server: $schema=none\nage: not-a-number';
      const testTextDocument = setupTextDocument(content);
      const result = await langService.doValidation(testTextDocument, false);
      expect(result).to.be.empty;
    });
  });

  describe('Test getSchemaFromModeline', function () {
    it('simple case', async () => {
      checkReturnSchemaUrl('# yaml-language-server: $schema=expectedUrl', 'expectedUrl');
    });

    it('simple $schema case', async () => {
      checkReturnSchemaUrl('# $schema: expectedUrl', 'expectedUrl');
    });

    it('with several spaces between # and yaml-language-server', async () => {
      checkReturnSchemaUrl('#    yaml-language-server: $schema=expectedUrl', 'expectedUrl');
    });

    it('with several spaces between yaml-language-server and :', async () => {
      checkReturnSchemaUrl('# yaml-language-server   : $schema=expectedUrl', 'expectedUrl');
    });

    it('with several spaces between : and $schema', async () => {
      checkReturnSchemaUrl('# yaml-language-server:    $schema=expectedUrl', 'expectedUrl');
    });

    it('with several spaces at the end', async () => {
      checkReturnSchemaUrl('# yaml-language-server: $schema=expectedUrl   ', 'expectedUrl');
    });

    it('with several spaces at several places', async () => {
      checkReturnSchemaUrl('#   yaml-language-server  :   $schema=expectedUrl   ', 'expectedUrl');
    });

    it('with several attributes', async () => {
      checkReturnSchemaUrl(
        '# yaml-language-server: anotherAttribute=test $schema=expectedUrl aSecondAttribtute=avalue',
        'expectedUrl'
      );
    });

    it('with tabs', async () => {
      checkReturnSchemaUrl('#\tyaml-language-server:\t$schema=expectedUrl', 'expectedUrl');
    });

    it('with several $schema - pick the first', async () => {
      checkReturnSchemaUrl('# yaml-language-server: $schema=url1 $schema=url2', 'url1');
    });

    it('no schema returned if not yaml-language-server', async () => {
      checkReturnSchemaUrl('# somethingelse: $schema=url1', undefined);
    });

    it('no schema returned if not $schema', async () => {
      checkReturnSchemaUrl('# yaml-language-server: $notschema=url1', undefined);
    });

    it('uses first modeline from initial comment block', async () => {
      const yamlDoc = parser.parse('# first comment\n# yaml-language-server: $schema=expectedUrl\nfoo: bar').documents[0];
      assert.strictEqual(getSchemaFromModeline(yamlDoc), 'expectedUrl');
    });

    it('uses first modeline when initial comment block has multiple modelines', async () => {
      const yamlDoc = parser.parse(
        '# first comment\n # second comment\n# yaml-language-server: $schema=expectedUrl\n# yaml-language-server: $schema=unexpectedUrl\nfoo: bar'
      ).documents[0];
      assert.strictEqual(getSchemaFromModeline(yamlDoc), 'expectedUrl');
    });

    it('no schema returned if modeline is in the middle of the file after yaml content', async () => {
      checkReturnSchemaUrl('foo: bar\n# yaml-language-server: $schema=unexpectedUrl', undefined);
    });

    it('no schema returned from commented out $schema block after yaml content', async () => {
      checkReturnSchemaUrl(
        ['- title: test', '  output:', '    scores:', '      $lte: 0.3', '     # $schema:', '     #   type: array'].join('\n'),
        undefined
      );
    });

    function checkReturnSchemaUrl(modeline: string, expectedResult: string, documentIndex?: number): void {
      const yamlDoc = parser.parse(modeline).documents[documentIndex ?? 0];
      assert.strictEqual(getSchemaFromModeline(yamlDoc), expectedResult);
    }
  });
});
