/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Red Hat, Inc. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, it, before } from 'node:test';
import assert from 'assert';
import { setupLanguageService, setupTextDocument, TEST_URI } from './utils/testHelper.js';
import { ServiceSetup } from './utils/serviceSetup.js';
import { TextDocumentTestManager } from '../src/yamlSettings.js';
import type { SettingsState } from '../src/yamlSettings.js';
import type { LanguageHandlers } from '../src/languageserver/handlers/languageHandlers.js';

describe('Folding Range Handler', () => {
  let languageHandler: LanguageHandlers;
  let yamlSettings: SettingsState;

  before(() => {
    const setup = new ServiceSetup();
    const result = setupLanguageService(setup.languageSettings);
    languageHandler = result.languageHandler;
    yamlSettings = result.yamlSettings;
  });

  function setDocument(content: string): void {
    const testTextDocument = setupTextDocument(content);
    yamlSettings.documents = new TextDocumentTestManager();
    (yamlSettings.documents as TextDocumentTestManager).set(testTextDocument);
  }

  it('returns folding ranges when the client advertises no textDocument capabilities', () => {
    // `capabilities` is required by the protocol but every field inside it is optional,
    // so a conforming client may send an empty object and still ask for folding ranges.
    yamlSettings.capabilities = {} as SettingsState['capabilities'];
    setDocument('foo:\n  bar: 1\n  baz: 2\n');

    const ranges = languageHandler.foldingRangeHandler({ textDocument: { uri: TEST_URI } });

    assert.ok(Array.isArray(ranges), 'expected folding ranges, got ' + String(ranges));
    assert.equal(ranges.length, 1);
  });
});
