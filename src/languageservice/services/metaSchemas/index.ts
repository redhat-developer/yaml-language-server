import type { JSONSchema } from '../../jsonSchema.js';

import * as Json from 'jsonc-parser';
import { TextDocument } from 'vscode-languageserver-textdocument';

import { SchemaDraft } from '../../jsonLanguageTypes.js';
import { parseJSONAST } from '../../parser/jsonParser.js';
import { getValidator } from '../../parser/schemaValidation/validatorFactory.js';
import { normalizeSchemaDraftUri } from '../../utils/schemaUrls.js';

// The JSON Schema meta-schemas below are copied unmodified from ajv
// draft-04: https://github.com/ajv-validator/ajv-draft-04/blob/v1.0.0/src/refs/json-schema-draft-04.json
// draft-07, 2019-09, 2020-12: https://github.com/ajv-validator/ajv/tree/v8.20.0/lib/refs
import draft04 from './draft-04.json' with { type: 'json' };
import draft07 from './draft-07.json' with { type: 'json' };
import draft2019 from './2019-09/schema.json' with { type: 'json' };
import draft2019Applicator from './2019-09/meta/applicator.json' with { type: 'json' };
import draft2019Content from './2019-09/meta/content.json' with { type: 'json' };
import draft2019Core from './2019-09/meta/core.json' with { type: 'json' };
import draft2019Format from './2019-09/meta/format.json' with { type: 'json' };
import draft2019Metadata from './2019-09/meta/meta-data.json' with { type: 'json' };
import draft2019Validation from './2019-09/meta/validation.json' with { type: 'json' };
import draft2020 from './2020-12/schema.json' with { type: 'json' };
import draft2020Applicator from './2020-12/meta/applicator.json' with { type: 'json' };
import draft2020Content from './2020-12/meta/content.json' with { type: 'json' };
import draft2020Core from './2020-12/meta/core.json' with { type: 'json' };
import draft2020FormatAnnotation from './2020-12/meta/format-annotation.json' with { type: 'json' };
import draft2020Metadata from './2020-12/meta/meta-data.json' with { type: 'json' };
import draft2020Unevaluated from './2020-12/meta/unevaluated.json' with { type: 'json' };
import draft2020Validation from './2020-12/meta/validation.json' with { type: 'json' };

export const metaSchemaUris = new Map([
  [SchemaDraft.v4, normalizeSchemaDraftUri(draft04)],
  [SchemaDraft.v7, normalizeSchemaDraftUri(draft07)],
  [SchemaDraft.v2019_09, normalizeSchemaDraftUri(draft2019)],
  [SchemaDraft.v2020_12, normalizeSchemaDraftUri(draft2020)],
]);

export const metaSchemaDrafts = new Map([...metaSchemaUris].map(([draft, uri]) => [uri, draft]));

export const bundledMetaSchemas = new Map(
  [
    draft04,
    draft07,
    draft2019,
    draft2019Applicator,
    draft2019Content,
    draft2019Core,
    draft2019Format,
    draft2019Metadata,
    draft2019Validation,
    draft2020,
    draft2020Applicator,
    draft2020Content,
    draft2020Core,
    draft2020FormatAnnotation,
    draft2020Metadata,
    draft2020Unevaluated,
    draft2020Validation,
  ].map((schema) => [normalizeSchemaDraftUri(schema), schema])
);

/** Whether a schema node is one of the bundled meta-schemas, identified by its `$id` (`id` in draft-04). */
export function isBundledMetaSchema(schema: JSONSchema): boolean {
  const id = schema.$id ?? schema.id;
  return typeof id === 'string' && bundledMetaSchemas.has(normalizeSchemaDraftUri(id));
}

const INTERNAL_SCHEMA_FIELDS = new Set(['_schemaDraft', '_baseUri', '_sourceUri', '_$ref']);

/** JSON.stringify replacer that drops the bookkeeping fields the schema service adds to schema objects. */
function omitInternalSchemaFields(key: string, value: unknown): unknown {
  return INTERNAL_SCHEMA_FIELDS.has(key) ? undefined : value;
}

function toJsonPointer(path: Json.JSONPath): string {
  return path.map((segment) => '/' + String(segment).replace(/~/g, '~0').replace(/\//g, '~1')).join('');
}

/**
 * Validates a schema against a resolved meta-schema.
 * @param schema the schema to check
 * @param metaSchema the resolved meta-schema of the schema's draft
 * @param uri the schema's URI
 * @returns one `<JSON pointer> : <message>` line per distinct problem; empty when the schema is valid
 * @throws TypeError when the schema is cyclic, for example through recursive YAML aliases, and cannot be serialized
 */
export function validateAgainstMetaSchema(schema: JSONSchema, metaSchema: JSONSchema, uri: string): string[] {
  const text = JSON.stringify(schema, omitInternalSchemaFields);
  const textDocument = TextDocument.create(uri, 'json', 0, text);
  const diagnostics = getValidator(metaSchema._schemaDraft).validateDocument(parseJSONAST(text), textDocument, metaSchema, {
    isKubernetes: false,
    disableAdditionalProperties: false,
    uri,
    // `format` is an annotation in the meta-schemas
    validateFormats: false,
    // JSON has no merge keys: a property named `<<` is a plain property
    mergeKeys: false,
    createValidator: getValidator,
  });
  const messages = diagnostics.map((diagnostic) => {
    const pointer = toJsonPointer(Json.getLocation(text, textDocument.offsetAt(diagnostic.range.start)).path);
    const message = typeof diagnostic.message === 'string' ? diagnostic.message : diagnostic.message.value;
    return `${pointer} : ${message}`;
  });
  // 2019-09 and later meta-schemas apply each vocabulary through allOf, which repeats the same error.
  return [...new Set(messages)];
}
