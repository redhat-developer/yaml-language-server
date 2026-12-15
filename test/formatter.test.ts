/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Red Hat. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, it, before, afterEach, mock } from 'node:test';
import assert from 'assert';
import { TextDocument } from 'vscode-languageserver-textdocument';
import type { FormattingOptions, TextEdit } from 'vscode-languageserver-types';
import type { CustomFormatterOptions } from '../src/index.js';
import type { LanguageHandlers } from '../src/languageserver/handlers/languageHandlers.js';
import type { SettingsState } from '../src/yamlSettings.js';
import { TextDocumentTestManager } from '../src/yamlSettings.js';
import { ServiceSetup } from './utils/serviceSetup.js';
import { setupLanguageService, setupTextDocument } from './utils/testHelper.js';

type LanguageHandlerWithConnection = {
  connection: {
    workspace: {
      getConfiguration: (
        item?: { section?: string; scopeUri?: string } | Array<{ section?: string; scopeUri?: string }>
      ) => Promise<unknown>;
    };
  };
};

describe('Formatter Tests', () => {
  let languageHandler: LanguageHandlers;
  let yamlSettings: SettingsState;

  afterEach(() => {
    mock.reset();
  });

  before(() => {
    const languageSettingsSetup = new ServiceSetup().withFormat();
    const { languageHandler: langHandler, yamlSettings: settings } = setupLanguageService(languageSettingsSetup.languageSettings);
    languageHandler = langHandler;
    yamlSettings = settings;
  });

  // Tests for formatter
  describe('Formatter', function () {
    describe('Test that formatter works with custom tags', function () {
      function parseSetup(
        content: string,
        options: Partial<FormattingOptions | CustomFormatterOptions> = {}
      ): Promise<TextEdit[]> {
        const testTextDocument = setupTextDocument(content);
        yamlSettings.documents = new TextDocumentTestManager();
        (yamlSettings.documents as TextDocumentTestManager).set(testTextDocument);
        yamlSettings.yamlFormatterSettings = options as CustomFormatterOptions;
        return languageHandler.formatterHandler({
          options: options as FormattingOptions,
          textDocument: testTextDocument,
        });
      }

      it('Formatting works without custom tags', async () => {
        const content = 'cwd: test';
        const edits = await parseSetup(content);
        console.dir({ edits });
        assert.notEqual(edits.length, 0);
        assert.equal(edits[0].newText, 'cwd: test\n');
      });

      it('Formatting can be disabled via language-overridable yaml.format.enable setting', async () => {
        const content = 'cwd: test\n    test: 2';
        const testTextDocument = setupTextDocument(content);
        yamlSettings.documents = new TextDocumentTestManager();
        (yamlSettings.documents as TextDocumentTestManager).set(testTextDocument);
        const connection = (languageHandler as unknown as LanguageHandlerWithConnection).connection;
        mock.method(connection.workspace, 'getConfiguration', () => Promise.resolve([{}, { 'yaml.format.enable': false }]));
        yamlSettings.hasConfigurationCapability = true;
        const edits = await languageHandler.formatterHandler({
          options: { tabSize: 2, insertSpaces: true },
          textDocument: testTextDocument,
        });
        assert.equal(edits.length, 0);
      });

      it('Formatting uses resource-scoped settings for each document', async () => {
        const content = 'root:\n  - child: "text"\n';
        const singleQuoteDocument = TextDocument.create('file:///workspace/single/test.yaml', 'yaml', 0, content);
        const doubleQuoteDocument = TextDocument.create('file:///workspace/double/test.yaml', 'yaml', 0, content);
        yamlSettings.documents = new TextDocumentTestManager();
        (yamlSettings.documents as TextDocumentTestManager).set(singleQuoteDocument);
        (yamlSettings.documents as TextDocumentTestManager).set(doubleQuoteDocument);
        yamlSettings.yamlFormatterSettings = { singleQuote: false, enable: true };
        yamlSettings.hasConfigurationCapability = true;

        const connection = (languageHandler as unknown as LanguageHandlerWithConnection).connection;
        const getConfiguration = mock.method(connection.workspace, 'getConfiguration', async (items) => {
          assert.ok(Array.isArray(items));
          assert.equal(items[0].section, 'yaml.format');
          assert.equal(items[1].section, '[yaml]');
          assert.equal(items[0].scopeUri, items[1].scopeUri);
          return [{ singleQuote: items[0].scopeUri?.includes('/single/') }, {}];
        });

        const singleQuoteEdits = await languageHandler.formatterHandler({
          options: { tabSize: 2, insertSpaces: true },
          textDocument: singleQuoteDocument,
        });
        const doubleQuoteEdits = await languageHandler.formatterHandler({
          options: { tabSize: 2, insertSpaces: true },
          textDocument: doubleQuoteDocument,
        });

        assert.equal(singleQuoteEdits[0].newText, "root:\n  - child: 'text'\n");
        assert.equal(doubleQuoteEdits.length, 0);
        assert.equal(getConfiguration.mock.callCount(), 2);
      });

      it('Formatting works with custom tags', async () => {
        const content = 'cwd:       !Test test';
        const edits = await parseSetup(content);
        assert.notEqual(edits.length, 0);
        assert.equal(edits[0].newText, 'cwd: !Test test\n');
      });

      it('Formatting wraps text', async () => {
        const content = `comments: >
                test test test test test test test test test test test test`;
        const edits = await parseSetup(content, {
          printWidth: 20,
          proseWrap: 'always',
        });
        assert.equal(edits[0].newText, 'comments: >\n  test test test\n  test test test\n  test test test\n  test test test\n');
      });

      it('Formatting handles trailing commas (enabled)', async () => {
        const content = `{
  key: 'value',
  food: 'raisins',
  airport: 'YYZ',
  lightened_bulb: 'illuminating',
}
`;
        const edits = await parseSetup(content, { singleQuote: true });
        assert.equal(edits.length, 0);
      });

      it('Formatting handles trailing commas (disabled)', async () => {
        const content = `{
  key: 'value',
  food: 'raisins',
  airport: 'YYZ',
  lightened_bulb: 'illuminating',
}
`;
        const edits = await parseSetup(content, {
          singleQuote: true,
          trailingComma: false,
        });
        assert.equal(
          edits[0].newText,
          `{
  key: 'value',
  food: 'raisins',
  airport: 'YYZ',
  lightened_bulb: 'illuminating'
}
`
        );
      });

      it('Formatting uses tabSize', async () => {
        const content = `map:
  k1: v1
  k2: v2
list:
  - item1
  - item2
`;

        const edits = await parseSetup(content, {
          tabSize: 5,
        });

        const expected = `map:
     k1: v1
     k2: v2
list:
     - item1
     - item2
`;
        assert.equal(edits[0].newText, expected);
      });

      it('Formatting uses tabWidth', async () => {
        const content = `map:
  k1: v1
  k2: v2
list:
  - item1
  - item2
`;

        const edits = await parseSetup(content, {
          tabWidth: 5,
        });

        const expected = `map:
     k1: v1
     k2: v2
list:
     - item1
     - item2
`;
        assert.equal(edits[0].newText, expected);
      });

      it('Formatting uses tabWidth over tabSize', async () => {
        const content = `map:
  k1: v1
  k2: v2
list:
  - item1
  - item2
`;

        const edits = await parseSetup(content, {
          tabSize: 3,
          tabWidth: 5,
        });

        const expected = `map:
     k1: v1
     k2: v2
list:
     - item1
     - item2
`;
        assert.equal(edits[0].newText, expected);
      });

      it("Formatting doesn't replace escaped newlines with real ones", async () => {
        const content = `- name: Example task
  set_fact:
    my_var: "{{ content | regex_replace('\\\\\\\\n', '\\n') }}"
`;

        const edits = await parseSetup(content, {
          tabSize: 1,
          tabWidth: 2,
        });

        assert.equal(edits.length, 0, `Edits: ${JSON.stringify(edits)}`);
      });
      it("Formatting doesn't strip trailing zeros of floats", async () => {
        const content = `value: 1.0e+4
`;

        const edits = await parseSetup(content, {
          tabSize: 1,
          tabWidth: 2,
        });

        assert.equal(edits.length, 0, `Edits: ${JSON.stringify(edits)}`);
      });
      it("Formatting doesn't convert long integers to floats", async () => {
        const content = `value: 12345678901234567890
`;

        const edits = await parseSetup(content, {
          tabSize: 1,
          tabWidth: 2,
        });

        assert.equal(edits.length, 0, `Edits: ${JSON.stringify(edits)}`);
      });
      it("Formatting respects 'no prose wrap' setting", async () => {
        const content = `value: aaaa aaaa aaaa aaaa aaaa aaaa aaaa aaaa aaaa aaaa aaaa aaaa aaaa aaaa aaaa aaaa aaaa aaaa aaaa aaaa aaaa aaaa aaaa
`;

        const edits = await parseSetup(content, {
          tabSize: 1,
          tabWidth: 2,
          proseWrap: 'never',
        });

        assert.equal(edits.length, 0, `Edits: ${JSON.stringify(edits)}`);

        const edits2 = await parseSetup(content, {
          tabSize: 1,
          tabWidth: 2,
          proseWrap: 'preserve',
        });

        assert.equal(edits2.length, 0, `Edits: ${JSON.stringify(edits)}`);
      });
      it('Formatting keeps comments on the same line', async () => {
        const content = `0002-https-from-avdpool-to-server: # Allow HTTPS access from AVD Pool 2 to Qlik server
  name: 0002-https-from-avdpool-to-server
  source_addresses:
    - 1.2.3.4/32
  protocols:
    - TCP
  destination_ports:
    - "443"
  destination_addresses:
    - 4.5.6.7/32
`;

        const edits = await parseSetup(content, {
          tabSize: 1,
          tabWidth: 2,
        });

        assert.equal(edits.length, 0, `Edits: ${JSON.stringify(edits)}`);
      });
      it('Formatting converts quotations', async () => {
        const content = `root:
  - it: "should include default selector"
`;
        const expected = `root:
  - it: 'should include default selector'
`;

        const edits = await parseSetup(content, {
          tabSize: 1,
          tabWidth: 2,
          singleQuote: true,
        });

        assert.equal(edits[0].newText, expected);
      });

      it('preserves mixed quote styles and escapes in keys and values while formatting', async () => {
        const content = String.raw`root:
    'single key':   "say \"hi\""
    "double key":   'don''t'
    shared:   !tag &item 'keep' # comment
    alias:    *item
    flow: [ 'one', "two",plain ]
`;
        const expected = String.raw`root:
  'single key': "say \"hi\""
  "double key": 'don''t'
  shared: !tag &item 'keep' # comment
  alias: *item
  flow: ['one', "two", plain]
`;

        for (const singleQuote of [false, true]) {
          const options = { tabSize: 2, quoteStyle: 'preserve' as const, singleQuote };
          assert.equal((await parseSetup(content, options))[0]?.newText, expected);
          assert.deepEqual(await parseSetup(expected, options), []);
        }
      });

      it('consistently uses the preferred quote even when the string contains quotes', async () => {
        const content = String.raw`a: "say \"hi\""
b: 'don''t'
c: 'C:\path "x"'
d: "tab\t'q'"
e: "plain"
`;
        const single = String.raw`a: 'say "hi"'
b: 'don''t'
c: 'C:\path "x"'
d: "tab\t'q'"
e: 'plain'
`;
        const double = String.raw`a: "say \"hi\""
b: "don't"
c: "C:\\path \"x\""
d: "tab\t'q'"
e: "plain"
`;

        assert.equal((await parseSetup(content, { quoteStyle: 'consistent', singleQuote: true }))[0]?.newText, single);
        assert.equal((await parseSetup(content, { quoteStyle: 'consistent', singleQuote: false }))[0]?.newText, double);
      });

      it('converts escaped backslashes and quotes to single quotes, keeping other escapes double-quoted', async () => {
        const content = String.raw`path: "C:\\Path\\to\\Documents\\myFile.txt"
mixed: "C:\\it's \"here\""
newline: "first line\nsecond line"
`;
        const expected = String.raw`path: 'C:\Path\to\Documents\myFile.txt'
mixed: 'C:\it''s "here"'
newline: "first line\nsecond line"
`;

        const options = { quoteStyle: 'consistent' as const, singleQuote: true };
        assert.equal((await parseSetup(content, options))[0]?.newText, expected);
        assert.deepEqual(await parseSetup(expected, options), []);
      });

      it('avoids escapes by default, preferring the singleQuote setting otherwise', async () => {
        const content = String.raw`a: "say \"hi\""
b: 'don''t'
c: "plain"
`;

        const preferDouble = String.raw`a: 'say "hi"'
b: "don't"
c: "plain"
`;
        const preferSingle = String.raw`a: 'say "hi"'
b: "don't"
c: 'plain'
`;

        // Prettier picks whichever quote needs fewer escapes; singleQuote only applies to the rest.
        assert.equal((await parseSetup(content, { quoteStyle: 'avoidEscapes' }))[0]?.newText, preferDouble);
        assert.equal((await parseSetup(content, { quoteStyle: 'avoidEscapes', singleQuote: true }))[0]?.newText, preferSingle);
        // Unset or invalid quoteStyle behaves like avoidEscapes.
        assert.equal((await parseSetup(content, {}))[0]?.newText, preferDouble);
        assert.equal((await parseSetup(content, { quoteStyle: null, singleQuote: true }))[0]?.newText, preferSingle);
      });

      it('keeps line wrapping when changing the quote style of long strings', async () => {
        const content = String.raw`single: 'don''t wrap this sentence it''s far too long for the width'
double: "say \"hi\" to everyone in this sentence that is far too long"
`;
        const options = { tabSize: 2, proseWrap: 'always', printWidth: 30 };

        assert.equal(
          (await parseSetup(content, { ...options, quoteStyle: 'consistent', singleQuote: true }))[0]?.newText,
          String.raw`single:
  'don''t wrap this sentence
  it''s far too long for the
  width'
double:
  'say "hi" to everyone in
  this sentence that is far
  too long'
`
        );
        assert.equal(
          (await parseSetup(content, { ...options, quoteStyle: 'consistent' }))[0]?.newText,
          String.raw`single:
  "don't wrap this sentence
  it's far too long for the
  width"
double:
  "say \"hi\" to everyone in
  this sentence that is far
  too long"
`
        );
      });

      it('preserves quote styles when reflowing multiline scalars', async () => {
        const content = String.raw`root:
    single: 'it''s a long
             example'
    double: "one\
             two"
`;
        const expected = String.raw`root:
  single: 'it''s a long example'
  double: "one\
    two"
`;

        const edits = await parseSetup(content, { tabSize: 2, quoteStyle: 'preserve', proseWrap: 'never' });
        assert.equal(edits[0]?.newText, expected);
      });

      it("Formatting empty doc doesn't do anything", async () => {
        const content = `
`;
        const expected = ``;

        const edits = await parseSetup(content, {
          tabSize: 1,
          tabWidth: 2,
          singleQuote: true,
        });

        assert.equal(edits[0].newText, expected);
      });

      it('Comments separated by blank lines do not inherit indentation of previous lines', async () => {
        const content = `# Section 1

variables:
  - "C"
  - 1
  - false
  # four: true

# Section 2

more_variables:
  - "A"
  - 2
`;

        const edits = await parseSetup(content, {
          tabSize: 1,
          tabWidth: 2,
        });

        assert.equal(edits.length, 0, `Edits: ${JSON.stringify(edits)}`);
      });
    });
  });
});
