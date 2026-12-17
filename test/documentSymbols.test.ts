/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Red Hat. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, it, before, afterEach } from 'node:test';
import { setupLanguageService, setupTextDocument, TEST_URI } from './utils/testHelper.js';
import {
  createExpectedSymbolInformation,
  createExpectedDocumentSymbol,
  createExpectedDocumentSymbolNoDetail,
} from './utils/verifyError.js';
import type { DocumentSymbol, SymbolInformation } from 'vscode-languageserver-types';
import { Range, SymbolKind } from 'vscode-languageserver-types';
import assert from 'assert';
import { ServiceSetup } from './utils/serviceSetup.js';
import type { SettingsState } from '../src/yamlSettings.js';
import { TextDocumentTestManager } from '../src/yamlSettings.js';
import type { LanguageHandlers } from '../src/languageserver/handlers/languageHandlers.js';

describe('Document Symbols Tests', () => {
  let languageHandler: LanguageHandlers;
  let yamlSettings: SettingsState;

  const limitContent = `
    a: [1, 2, 3]
    b: [4, 5, 6]
  `;

  before(() => {
    const languageSettingsSetup = new ServiceSetup();
    const { languageHandler: langHandler, yamlSettings: settings } = setupLanguageService(languageSettingsSetup.languageSettings);
    languageHandler = langHandler;
    yamlSettings = settings;
  });

  afterEach(() => {
    yamlSettings.maxItemsComputed = 5000;
  });

  function assertLimitWarning(): void {
    const warnings = languageHandler.pendingLimitExceededWarnings;
    assert.deepEqual(Object.keys(warnings), [TEST_URI]);
    assert.deepEqual(warnings[TEST_URI].features, { 'document symbols': 'document symbols' });
    assert(warnings[TEST_URI].timeout);
  }

  describe('Document Symbols Tests (Non Hierarchical)', function () {
    function parseNonHierarchicalSetup(content: string): SymbolInformation[] | DocumentSymbol[] {
      const testTextDocument = setupTextDocument(content);
      yamlSettings.documents = new TextDocumentTestManager();
      (yamlSettings.documents as TextDocumentTestManager).set(testTextDocument);
      return languageHandler.documentSymbolHandler({
        textDocument: testTextDocument,
      });
    }

    it('Document is empty', () => {
      const content = '';
      const symbols = parseNonHierarchicalSetup(content);
      assert.deepStrictEqual(symbols, []);
    });

    it('Simple document symbols', () => {
      const content = 'cwd: test';
      const symbols = parseNonHierarchicalSetup(content);
      assert.equal(symbols.length, 1);
      assert.deepEqual(symbols[0], createExpectedSymbolInformation('cwd', 15, '', TEST_URI, 0, 0, 0, 9));
    });

    it('Document Symbols with number', () => {
      const content = 'node1: 10000';
      const symbols = parseNonHierarchicalSetup(content);
      assert.equal(symbols.length, 1);
      assert.deepEqual(symbols[0], createExpectedSymbolInformation('node1', 16, '', TEST_URI, 0, 0, 0, 12));
    });

    it('Document Symbols with boolean', () => {
      const content = 'node1: False';
      const symbols = parseNonHierarchicalSetup(content);
      assert.equal(symbols.length, 1);
      assert.deepEqual(symbols[0], createExpectedSymbolInformation('node1', 17, '', TEST_URI, 0, 0, 0, 12));
    });

    it('Document Symbols with object', () => {
      const content = 'scripts:\n  node1: test\n  node2: test';
      const symbols = parseNonHierarchicalSetup(content);
      assert.equal(symbols.length, 3);
      assert.deepEqual(symbols[0], createExpectedSymbolInformation('scripts', 2, '', TEST_URI, 0, 0, 2, 13));
      assert.deepEqual(symbols[1], createExpectedSymbolInformation('node1', 15, 'scripts', TEST_URI, 1, 2, 1, 13));
      assert.deepEqual(symbols[2], createExpectedSymbolInformation('node2', 15, 'scripts', TEST_URI, 2, 2, 2, 13));
    });

    it('Document Symbols with null', () => {
      const content = 'apiVersion: null';
      const symbols = parseNonHierarchicalSetup(content);
      assert.equal(symbols.length, 1);
      assert.deepEqual(symbols[0], createExpectedSymbolInformation('apiVersion', SymbolKind.Variable, '', TEST_URI, 0, 0, 0, 16));
    });

    it('Document Symbols with array of strings', () => {
      const content = 'items:\n  - test\n  - test';
      const symbols = parseNonHierarchicalSetup(content);
      assert.equal(symbols.length, 1);
      assert.deepEqual(symbols[0], createExpectedSymbolInformation('items', SymbolKind.Array, '', TEST_URI, 0, 0, 2, 8));
    });

    it('Document Symbols with array', () => {
      const content = 'authors:\n  - name: Josh\n  - email: jp';
      const symbols = parseNonHierarchicalSetup(content);
      assert.equal(symbols.length, 3);
      assert.deepEqual(symbols[0], createExpectedSymbolInformation('authors', 18, '', TEST_URI, 0, 0, 2, 13));
      assert.deepEqual(symbols[1], createExpectedSymbolInformation('name', 15, 'authors', TEST_URI, 1, 4, 1, 14));
      assert.deepEqual(symbols[2], createExpectedSymbolInformation('email', 15, 'authors', TEST_URI, 2, 4, 2, 13));
    });

    it('Document Symbols with object and array', () => {
      const content = 'scripts:\n  node1: test\n  node2: test\nauthors:\n  - name: Josh\n  - email: jp';
      const symbols = parseNonHierarchicalSetup(content);
      assert.equal(symbols.length, 6);

      // Sort the items first so they have predictable order in the array
      symbols.sort((a, b) => {
        return a.name.localeCompare(b.name);
      });

      assert.deepEqual(symbols[0], createExpectedSymbolInformation('authors', 18, '', TEST_URI, 3, 0, 5, 13));
      assert.deepEqual(symbols[1], createExpectedSymbolInformation('email', 15, 'authors', TEST_URI, 5, 4, 5, 13));
      assert.deepEqual(symbols[2], createExpectedSymbolInformation('name', 15, 'authors', TEST_URI, 4, 4, 4, 14));
      assert.deepEqual(symbols[3], createExpectedSymbolInformation('node1', 15, 'scripts', TEST_URI, 1, 2, 1, 13));
      assert.deepEqual(symbols[4], createExpectedSymbolInformation('node2', 15, 'scripts', TEST_URI, 2, 2, 2, 13));
      assert.deepEqual(symbols[5], createExpectedSymbolInformation('scripts', 2, '', TEST_URI, 0, 0, 2, 13));
    });

    it('Document Symbols with multi documents', () => {
      const content = '---\nanalytics: true\n...\n---\njson: test\n...';
      const symbols = parseNonHierarchicalSetup(content);
      // Each document keeps its own entry, and its symbols name it as their container.
      assert.equal(symbols.length, 4);
      assert.deepEqual(symbols[0], createExpectedSymbolInformation('Document 0', SymbolKind.Module, '', TEST_URI, 1, 0, 1, 15));
      assert.deepEqual(symbols[1], createExpectedSymbolInformation('analytics', 17, 'Document 0', TEST_URI, 1, 0, 1, 15));
      assert.deepEqual(symbols[2], createExpectedSymbolInformation('Document 1', SymbolKind.Module, '', TEST_URI, 4, 0, 4, 10));
      assert.deepEqual(symbols[3], createExpectedSymbolInformation('json', 15, 'Document 1', TEST_URI, 4, 0, 4, 10));
    });

    it('Document symbols with a limit', () => {
      yamlSettings.maxItemsComputed = 1;

      const symbols = parseNonHierarchicalSetup(limitContent);
      assert.equal(symbols.length, 1);
      assert.deepEqual(symbols[0], createExpectedSymbolInformation('a', SymbolKind.Array, '', TEST_URI, 1, 4, 1, 16));

      assertLimitWarning();
    });
  });

  describe('Document Symbols Tests (Hierarchical)', function () {
    /** The entry a document in a stream is grouped under: no detail, and a range over the whole
     * document, which is what the symbol provider builds for it. */
    function documentSymbol(
      index: number,
      startLine: number,
      endLine: number,
      endCharacter: number,
      children: DocumentSymbol[]
    ): DocumentSymbol {
      const range = Range.create(startLine, 0, endLine, endCharacter);
      return {
        name: `Document ${index}`,
        kind: SymbolKind.Module,
        range,
        selectionRange: range,
        children,
      };
    }

    function parseHierarchicalSetup(content: string): DocumentSymbol[] | SymbolInformation[] {
      const testTextDocument = setupTextDocument(content);
      yamlSettings.hierarchicalDocumentSymbolSupport = true;
      yamlSettings.documents = new TextDocumentTestManager();
      (yamlSettings.documents as TextDocumentTestManager).set(testTextDocument);
      return languageHandler.documentSymbolHandler({
        textDocument: testTextDocument,
      });
    }

    it('Document is empty', () => {
      const content = '';
      const symbols = parseHierarchicalSetup(content);
      assert.deepStrictEqual(symbols, []);
    });

    it('Simple document symbols', () => {
      const content = 'cwd: test';
      const symbols = parseHierarchicalSetup(content);
      assert.equal(symbols.length, 1);
      assert.deepEqual(symbols[0], createExpectedDocumentSymbol('cwd', 15, 0, 0, 0, 9, 0, 0, 0, 3, [], 'test'));
    });

    it('Document Symbols with number', () => {
      const content = 'node1: 10000';
      const symbols = parseHierarchicalSetup(content);
      assert.equal(symbols.length, 1);
      assert.deepEqual(symbols[0], createExpectedDocumentSymbol('node1', 16, 0, 0, 0, 12, 0, 0, 0, 5, [], '10000'));
    });

    it('Document Symbols with boolean', () => {
      const content = 'node1: False';
      const symbols = parseHierarchicalSetup(content);
      assert.equal(symbols.length, 1);
      assert.deepEqual(symbols[0], createExpectedDocumentSymbol('node1', 17, 0, 0, 0, 12, 0, 0, 0, 5, [], 'false'));
    });

    it('Document Symbols with object', () => {
      const content = 'scripts:\n  node1: test\n  node2: test';
      const symbols = parseHierarchicalSetup(content);
      assert.equal(symbols.length, 1);
      const child1 = createExpectedDocumentSymbol('node1', SymbolKind.String, 1, 2, 1, 13, 1, 2, 1, 7, [], 'test');
      const child2 = createExpectedDocumentSymbol('node2', SymbolKind.String, 2, 2, 2, 13, 2, 2, 2, 7, [], 'test');
      const children = [child1, child2];
      assert.deepEqual(symbols[0], createExpectedDocumentSymbol('scripts', SymbolKind.Module, 0, 0, 2, 13, 0, 0, 0, 7, children));
    });

    it('Document Symbols with null', () => {
      const content = 'apiVersion: null';
      const symbols = parseHierarchicalSetup(content);
      assert.equal(symbols.length, 1);
      assert.deepEqual(
        symbols[0],
        createExpectedDocumentSymbol('apiVersion', SymbolKind.Variable, 0, 0, 0, 16, 0, 0, 0, 10, [], 'null')
      );
    });

    it('Document Symbols with array of strings', () => {
      const content = 'items:\n  - test\n  - test';
      const symbols = parseHierarchicalSetup(content);
      assert.equal(symbols.length, 1);
      const child1 = createExpectedDocumentSymbolNoDetail('0', SymbolKind.String, 1, 4, 1, 8, 1, 4, 1, 8);
      const child2 = createExpectedDocumentSymbolNoDetail('1', SymbolKind.String, 2, 4, 2, 8, 2, 4, 2, 8);
      const children = [child1, child2];
      assert.deepEqual(symbols[0], createExpectedDocumentSymbol('items', SymbolKind.Array, 0, 0, 2, 8, 0, 0, 0, 5, children));
    });

    it('Document Symbols with array', () => {
      const content = 'authors:\n  - name: Josh\n  - email: jp';
      const symbols = parseHierarchicalSetup(content);

      const object1 = createExpectedDocumentSymbol('name', SymbolKind.String, 1, 4, 1, 14, 1, 4, 1, 8, [], 'Josh');
      const arrayChild1 = createExpectedDocumentSymbolNoDetail('0', SymbolKind.Module, 1, 4, 1, 14, 1, 4, 1, 14, [object1]);

      const object2 = createExpectedDocumentSymbol('email', SymbolKind.String, 2, 4, 2, 13, 2, 4, 2, 9, [], 'jp');
      const arrayChild2 = createExpectedDocumentSymbolNoDetail('1', SymbolKind.Module, 2, 4, 2, 13, 2, 4, 2, 13, [object2]);
      const children = [arrayChild1, arrayChild2];
      assert.deepEqual(symbols[0], createExpectedDocumentSymbol('authors', SymbolKind.Array, 0, 0, 2, 13, 0, 0, 0, 7, children));
    });

    it('Document Symbols with object and array', () => {
      const content = 'scripts:\n  node1: test\n  node2: test\nauthors:\n  - name: Josh\n  - email: jp';
      const symbols = parseHierarchicalSetup(content);
      assert.equal(symbols.length, 2);

      const child1 = createExpectedDocumentSymbol('node1', SymbolKind.String, 1, 2, 1, 13, 1, 2, 1, 7, [], 'test');
      const child2 = createExpectedDocumentSymbol('node2', SymbolKind.String, 2, 2, 2, 13, 2, 2, 2, 7, [], 'test');
      const children = [child1, child2];
      assert.deepEqual(symbols[0], createExpectedDocumentSymbol('scripts', SymbolKind.Module, 0, 0, 2, 13, 0, 0, 0, 7, children));

      const object1 = createExpectedDocumentSymbol('name', SymbolKind.String, 4, 4, 4, 14, 4, 4, 4, 8, [], 'Josh');
      const arrayChild1 = createExpectedDocumentSymbolNoDetail('0', SymbolKind.Module, 4, 4, 4, 14, 4, 4, 4, 14, [object1]);

      const object2 = createExpectedDocumentSymbol('email', SymbolKind.String, 5, 4, 5, 13, 5, 4, 5, 9, [], 'jp');
      const arrayChild2 = createExpectedDocumentSymbolNoDetail('1', SymbolKind.Module, 5, 4, 5, 13, 5, 4, 5, 13, [object2]);
      const children2 = [arrayChild1, arrayChild2];

      assert.deepEqual(symbols[1], createExpectedDocumentSymbol('authors', SymbolKind.Array, 3, 0, 5, 13, 3, 0, 3, 7, children2));
    });

    it('Document Symbols with multi documents', () => {
      const content = '---\nanalytics: true\n...\n---\njson: test\n...';
      const symbols = parseHierarchicalSetup(content);
      // Each document keeps its own entry, and its symbols sit under it rather than beside it.
      assert.equal(symbols.length, 2);
      assert.deepEqual(
        symbols[0],
        documentSymbol(0, 1, 1, 15, [
          createExpectedDocumentSymbol('analytics', SymbolKind.Boolean, 1, 0, 1, 15, 1, 0, 1, 9, [], 'true'),
        ])
      );
      assert.deepEqual(
        symbols[1],
        documentSymbol(1, 4, 4, 10, [
          createExpectedDocumentSymbol('json', SymbolKind.String, 4, 0, 4, 10, 4, 0, 4, 4, [], 'test'),
        ])
      );
    });

    it('Document Symbols with a stream of documents keeps each document whole', () => {
      const content = 'name: first\nsettings:\n  enabled: true\n---\nname: second\nsettings:\n  enabled: false';
      const symbols = parseHierarchicalSetup(content);
      assert.equal(symbols.length, 2);
      assert.deepEqual(
        symbols.map((symbol) => symbol.name),
        ['Document 0', 'Document 1']
      );
      assert.deepEqual(
        symbols.map((symbol) => (symbol as DocumentSymbol).children.map((child) => child.name)),
        [
          ['name', 'settings'],
          ['name', 'settings'],
        ]
      );
      assert.deepEqual(
        (symbols[1] as DocumentSymbol).children[1].children.map((child) => child.name),
        ['enabled']
      );
    });

    it('Document Symbols with complex mapping and aliases', () => {
      const content = `
            version: 0.0.1
            structure:
              ? &root root
              :
                element: div
            conditions:
              ? *root
              :
                style:
                  height: 41`;

      const symbols = parseHierarchicalSetup(content);

      assert.equal(symbols.length, 3);
      assert.deepEqual(
        symbols[0],
        createExpectedDocumentSymbol('version', SymbolKind.String, 1, 12, 1, 26, 1, 12, 1, 19, [], '0.0.1')
      );

      const element = createExpectedDocumentSymbol('element', SymbolKind.String, 5, 16, 5, 28, 5, 16, 5, 23, [], 'div');
      const root1 = createExpectedDocumentSymbol('root', SymbolKind.Module, 3, 22, 5, 28, 3, 22, 3, 26, [element]);

      const height = createExpectedDocumentSymbol('height', SymbolKind.Number, 10, 18, 10, 28, 10, 18, 10, 24, [], '41');
      const style = createExpectedDocumentSymbol('style', SymbolKind.Module, 9, 16, 10, 28, 9, 16, 9, 21, [height]);
      const root2 = createExpectedDocumentSymbol('root', SymbolKind.Module, 7, 16, 10, 28, 7, 16, 7, 21, [style]);

      assert.deepEqual(
        symbols[1],
        createExpectedDocumentSymbol('structure', SymbolKind.Module, 2, 12, 5, 28, 2, 12, 2, 21, [root1])
      );

      assert.deepEqual(
        symbols[2],
        createExpectedDocumentSymbol('conditions', SymbolKind.Module, 6, 12, 10, 28, 6, 12, 6, 22, [root2])
      );
    });

    it('Document symbols with a limit', () => {
      yamlSettings.maxItemsComputed = 3;

      const symbols = parseHierarchicalSetup(limitContent) as DocumentSymbol[];
      assert.equal(symbols.length, 2);
      assert.equal(symbols[0].children.length, 1);
      assert.equal(symbols[1].children.length, 0);

      const el = createExpectedDocumentSymbolNoDetail('0', SymbolKind.Number, 1, 8, 1, 9, 1, 8, 1, 9, []);
      const root = createExpectedDocumentSymbol('a', SymbolKind.Array, 1, 4, 1, 16, 1, 4, 1, 5, [el]);

      assert.deepEqual(symbols[0], root);

      assertLimitWarning();
    });

    it('Document Symbols with numbers as keys', () => {
      const content = 'items:\n  1: test\n  2: test';
      const symbols = parseHierarchicalSetup(content);
      assert.equal(symbols.length, 1);
      const child1 = createExpectedDocumentSymbol('1', SymbolKind.String, 1, 2, 1, 9, 1, 2, 1, 3, undefined, 'test');
      const child2 = createExpectedDocumentSymbol('2', SymbolKind.String, 2, 2, 2, 9, 2, 2, 2, 3, undefined, 'test');
      const children = [child1, child2];
      assert.deepEqual(symbols[0], createExpectedDocumentSymbol('items', SymbolKind.Module, 0, 0, 2, 9, 0, 0, 0, 5, children));
    });

    it('Document Symbols with mapping as keys', () => {
      const content = '{foo: bar}: foo';
      const symbols = parseHierarchicalSetup(content);
      assert.equal(symbols.length, 1);
      assert.deepEqual(symbols[0], createExpectedDocumentSymbol('{}', SymbolKind.String, 0, 0, 0, 15, 0, 0, 0, 10, [], 'foo'));
    });
  });
});
