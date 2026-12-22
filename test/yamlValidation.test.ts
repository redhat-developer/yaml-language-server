/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Red Hat. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, it, before, afterEach, mock } from 'node:test';
import type { Diagnostic } from 'vscode-languageserver-types';
import { DiagnosticSeverity } from 'vscode-languageserver-types';
import type { ValidationHandler } from '../src/languageserver/handlers/validationHandlers.js';
import type { SettingsState } from '../src/yamlSettings.js';
import { TextDocumentTestManager } from '../src/yamlSettings.js';
import { ServiceSetup } from './utils/serviceSetup.js';
import { setupLanguageService, setupSchemaIDTextDocument } from './utils/testHelper.js';
import { expect } from 'chai';
import { createExpectedError, createUnusedAnchorDiagnostic } from './utils/verifyError.js';

type ValidationHandlerWithConnection = {
  connection: {
    workspace: {
      getConfiguration: (item?: { section?: string }) => Promise<unknown>;
    };
  };
};

describe('YAML Validation Tests', () => {
  let languageSettingsSetup: ServiceSetup;
  let validationHandler: ValidationHandler;
  let yamlSettings: SettingsState;

  afterEach(() => {
    mock.reset();
  });

  before(() => {
    languageSettingsSetup = new ServiceSetup().withValidate();
    const { validationHandler: valHandler, yamlSettings: settings } = setupLanguageService(
      languageSettingsSetup.languageSettings
    );
    validationHandler = valHandler;
    yamlSettings = settings;
  });

  function parseSetup(content: string, customSchemaID?: string): Promise<Diagnostic[]> {
    const testTextDocument = setupSchemaIDTextDocument(content, customSchemaID);
    yamlSettings.documents = new TextDocumentTestManager();
    (yamlSettings.documents as TextDocumentTestManager).set(testTextDocument);
    return validationHandler.validateTextDocument(testTextDocument);
  }

  it('disables validation when language-overridable yaml.validate is false', async () => {
    const testTextDocument = setupSchemaIDTextDocument('foo:\n\t- bar');
    yamlSettings.documents = new TextDocumentTestManager();
    (yamlSettings.documents as TextDocumentTestManager).set(testTextDocument);
    const connection = (validationHandler as unknown as ValidationHandlerWithConnection).connection;
    mock.method(connection.workspace, 'getConfiguration', () => Promise.resolve({ 'yaml.validate': false }));
    yamlSettings.hasConfigurationCapability = true;
    const result = await validationHandler.validateTextDocument(testTextDocument);
    expect(result).to.be.empty;
  });

  describe('TAB Character diagnostics', () => {
    it('Should report if TAB character present', async () => {
      const yaml = 'foo:\n\t- bar';
      const result = await parseSetup(yaml);
      expect(result).is.not.empty;
      expect(result.length).to.be.equal(1);
      expect(result[0]).deep.equal(createExpectedError('Tabs are not allowed as indentation', 1, 0, 1, 6));
    });

    it('Should report one error for TAB character present in a row', async () => {
      const yaml = 'foo:\n\t\t- bar';
      const result = await parseSetup(yaml);
      expect(result).is.not.empty;
      expect(result.length).to.be.equal(1);
      expect(result[0]).deep.equal(createExpectedError('Tabs are not allowed as indentation', 1, 0, 1, 7));
    });

    it('Should report one error for TAB`s characters present in the middle of indentation', async () => {
      const yaml = 'foo:\n \t\t\t - bar';
      const result = await parseSetup(yaml);
      expect(result).is.not.empty;
      expect(result.length).to.be.equal(1);
      expect(result[0]).deep.equal(createExpectedError('Tabs are not allowed as indentation', 1, 1, 1, 10));
    });

    it('Should allow proper space indentation followed by tab', async () => {
      const yaml = 'foo:\n  bar';
      const result = await parseSetup(yaml);
      expect(result).to.be.empty;
    });
  });

  describe('Unused anchors diagnostics', () => {
    it('should report unused anchor', async () => {
      const yaml = 'foo: &bar bar\n';
      const result = await parseSetup(yaml);
      expect(result).is.not.empty;
      expect(result.length).to.be.equal(1);
      expect(result[0]).deep.equal(createUnusedAnchorDiagnostic('Unused anchor "&bar"', 0, 5, 0, 9));
    });

    it('should not report used anchor', async () => {
      const yaml = 'foo: &bar bar\nfff: *bar';
      const result = await parseSetup(yaml);
      expect(result).is.empty;
    });

    it('should report unused anchors in array ', async () => {
      const yaml = `foo: &bar   doe
aaa: some
dd: *ba
some: 
  &a ss: ss
&aa ff: 
  - s
  - &g o
  - &e m
  - e
ee: *g`;
      const result = await parseSetup(yaml);
      expect(result).is.not.empty;
      expect(result.length).to.be.equal(5);
      expect(result).to.include.deep.members([
        createUnusedAnchorDiagnostic('Unused anchor "&bar"', 0, 5, 0, 9),
        createUnusedAnchorDiagnostic('Unused anchor "&a"', 4, 2, 4, 4),
        createUnusedAnchorDiagnostic('Unused anchor "&aa"', 5, 0, 5, 3),
        createUnusedAnchorDiagnostic('Unused anchor "&e"', 8, 4, 8, 6),
      ]);
    });
  });

  describe('Anchor and alias resolution in diagnostics', () => {
    it('reports an anchor whose name is redefined before any alias uses it', async () => {
      const result = await parseSetup(`a: &x 1
b: &x 2
c: *x`);
      expect(result).to.deep.equal([createUnusedAnchorDiagnostic('Unused anchor "&x"', 0, 3, 0, 5)]);
    });

    it('does not resolve an alias to an anchor after it', async () => {
      const result = await parseSetup('a: *x\nb: &x 1');
      expect(result).to.have.deep.members([
        createUnusedAnchorDiagnostic('Unresolved alias "*x"', 0, 3, 0, 5),
        createUnusedAnchorDiagnostic('Unused anchor "&x"', 1, 3, 1, 5),
      ]);
    });
  });

  describe('Unresolved alias diagnostics', () => {
    it('should report unresolved alias', async () => {
      const yaml = 'foo: *bar';
      const result = await parseSetup(yaml);
      expect(result).is.not.empty;
      expect(result.length).to.be.equal(1);
      expect(result[0]).deep.equal(createUnusedAnchorDiagnostic('Unresolved alias "*bar"', 0, 5, 0, 9));
    });
  });

  describe(`YAML styles test`, () => {
    it('should not report flow style', async () => {
      const yaml = `host: phl-42  
datacenter:   
  location: canada  
  cab: 15  
animals:  
  - dog  
  - cat  
  - mouse`;
      const result = await parseSetup(yaml);
      expect(result).to.be.empty;
    });
    it('should report flow style', async () => {
      const yaml = `host: phl-42  
datacenter: {location: canada , cab: 15}  
animals: [dog , cat , mouse]  `;

      yamlSettings.style = {
        flowMapping: 'forbid',
        flowSequence: 'forbid',
      };
      languageSettingsSetup = new ServiceSetup().withValidate().withFlowMapping('forbid').withFlowSequence('forbid');
      const { validationHandler: valHandler, yamlSettings: settings } = setupLanguageService(
        languageSettingsSetup.languageSettings
      );
      validationHandler = valHandler;
      yamlSettings = settings;
      const result = await parseSetup(yaml);
      expect(result).not.to.be.empty;
      expect(result.length).to.be.equal(2);
      expect(result).to.include.deep.members([
        createExpectedError('Flow style mapping is forbidden', 1, 12, 1, 40, DiagnosticSeverity.Error, 'YAML', 'flowMap'),
        createExpectedError('Flow style sequence is forbidden', 2, 9, 2, 28, DiagnosticSeverity.Error, 'YAML', 'flowSeq'),
      ]);
    });

    it('should report only sequence when flow mapping is allow', async () => {
      const yaml = `host: phl-42  
datacenter: {location: canada , cab: 15}  
animals: [dog , cat , mouse]  `;

      yamlSettings.style = {
        flowMapping: 'forbid',
        flowSequence: 'forbid',
      };
      languageSettingsSetup = new ServiceSetup().withValidate().withFlowMapping('allow').withFlowSequence('forbid');
      const { validationHandler: valHandler, yamlSettings: settings } = setupLanguageService(
        languageSettingsSetup.languageSettings
      );
      validationHandler = valHandler;
      yamlSettings = settings;
      const result = await parseSetup(yaml);
      expect(result).not.to.be.empty;
      expect(result.length).to.be.equal(1);
      expect(result).to.include.deep.members([
        createExpectedError('Flow style sequence is forbidden', 2, 9, 2, 28, DiagnosticSeverity.Error, 'YAML', 'flowSeq'),
      ]);
    });
    it('should report flow error for empty map & sequence', async () => {
      const yaml = 'object: {} \nobject2: []';
      yamlSettings.style = {
        flowMapping: 'forbid',
        flowSequence: 'forbid',
      };
      languageSettingsSetup = new ServiceSetup().withValidate().withFlowMapping('forbid').withFlowSequence('forbid');
      const { validationHandler: valHandler, yamlSettings: settings } = setupLanguageService(
        languageSettingsSetup.languageSettings
      );
      validationHandler = valHandler;
      yamlSettings = settings;
      const result = await parseSetup(yaml);
      expect(result).not.to.be.empty;
      expect(result.length).to.be.equal(2);
      expect(result).to.include.deep.members([
        createExpectedError('Flow style mapping is forbidden', 0, 8, 0, 10, DiagnosticSeverity.Error, 'YAML', 'flowMap'),
        createExpectedError('Flow style sequence is forbidden', 1, 9, 1, 11, DiagnosticSeverity.Error, 'YAML', 'flowSeq'),
      ]);
    });
    it('should keep syntax errors when a flow collection is not closed', async () => {
      const yaml = 'datacenter: {location: canada\nanimals: [dog, cat]\nhosts: [phl-42';
      yamlSettings.style = {
        flowMapping: 'forbid',
        flowSequence: 'forbid',
      };
      languageSettingsSetup = new ServiceSetup().withValidate().withFlowMapping('forbid').withFlowSequence('forbid');
      const { validationHandler: valHandler, yamlSettings: settings } = setupLanguageService(
        languageSettingsSetup.languageSettings
      );
      validationHandler = valHandler;
      yamlSettings = settings;
      const result = await parseSetup(yaml);
      expect(result).to.deep.equal([
        createExpectedError('Flow map in block collection must be sufficiently indented and end with a }', 1, 0, 1, 20),
        createExpectedError('Flow sequence in block collection must be sufficiently indented and end with a ]', 2, 14, 2, 14),
        createExpectedError('Flow style sequence is forbidden', 1, 9, 1, 19, DiagnosticSeverity.Error, 'YAML', 'flowSeq'),
      ]);
    });
  });
  describe('Map keys order Tests', () => {
    it('should report the first key order error - test 1', async () => {
      const yaml = '- key 2: v\n  key 1: val\n  key 5: valu\n  key 3: ff';
      yamlSettings.keyOrdering = true;
      languageSettingsSetup = new ServiceSetup().withValidate().withKeyOrdering();
      const { validationHandler: valHandler, yamlSettings: settings } = setupLanguageService(
        languageSettingsSetup.languageSettings
      );
      validationHandler = valHandler;
      yamlSettings = settings;
      const result = await parseSetup(yaml);
      expect(result).not.to.be.empty;
      expect(result.length).to.be.equal(1);
      expect(result).to.include.deep.members([
        createExpectedError(
          'Wrong ordering of key "key 2" in mapping',
          0,
          2,
          0,
          7,
          DiagnosticSeverity.Error,
          'YAML',
          'mapKeyOrder'
        ),
      ]);
    });
    it('should report the first key order error - test 2', async () => {
      const yaml = `one:
  child: moo
two:
  child: moo
three:
  child: moo
alpha: 1`;
      yamlSettings.keyOrdering = true;
      languageSettingsSetup = new ServiceSetup().withValidate().withKeyOrdering();
      const { validationHandler: valHandler, yamlSettings: settings } = setupLanguageService(
        languageSettingsSetup.languageSettings
      );
      validationHandler = valHandler;
      yamlSettings = settings;
      const result = await parseSetup(yaml);
      expect(result).not.to.be.empty;
      expect(result.length).to.be.equal(1);
      expect(result).to.include.deep.members([
        createExpectedError(
          'Wrong ordering of key "two" in mapping',
          2,
          0,
          2,
          3,
          DiagnosticSeverity.Error,
          'YAML',
          'mapKeyOrder'
        ),
      ]);
    });
    it('should report key order error for flow style maps', async () => {
      const yaml = '- {b: 1, a: 2}';
      yamlSettings.keyOrdering = true;
      languageSettingsSetup = new ServiceSetup().withValidate().withKeyOrdering();
      const { validationHandler: valHandler, yamlSettings: settings } = setupLanguageService(
        languageSettingsSetup.languageSettings
      );
      validationHandler = valHandler;
      yamlSettings = settings;
      const result = await parseSetup(yaml);
      expect(result).not.to.be.empty;
      expect(result.length).to.be.equal(1);
      expect(result).to.include.deep.members([
        createExpectedError('Wrong ordering of key "b" in mapping', 0, 3, 0, 4, DiagnosticSeverity.Error, 'YAML', 'mapKeyOrder'),
      ]);
    });
    it('should report key order error for nested', async () => {
      const yaml = 'one:\n  child: moo\ntwo:\n  mild: meh\n  child: moo\nthree:\n  child: moo';
      yamlSettings.keyOrdering = true;
      languageSettingsSetup = new ServiceSetup().withValidate().withKeyOrdering();
      const { validationHandler: valHandler, yamlSettings: settings } = setupLanguageService(
        languageSettingsSetup.languageSettings
      );
      validationHandler = valHandler;
      yamlSettings = settings;
      const result = await parseSetup(yaml);
      expect(result).not.to.be.empty;
      expect(result.length).to.be.equal(2);
      expect(result).to.include.deep.members([
        createExpectedError(
          'Wrong ordering of key "two" in mapping',
          2,
          0,
          2,
          3,
          DiagnosticSeverity.Error,
          'YAML',
          'mapKeyOrder'
        ),
        createExpectedError(
          'Wrong ordering of key "mild" in mapping',
          3,
          2,
          3,
          6,
          DiagnosticSeverity.Error,
          'YAML',
          'mapKeyOrder'
        ),
      ]);
    });

    it('should NOT report any errors', async () => {
      const yaml = '- key 1: val\n  key 5: valu\n- {a: 1, c: 2}';
      yamlSettings.keyOrdering = true;
      languageSettingsSetup = new ServiceSetup().withValidate().withKeyOrdering();
      const { validationHandler: valHandler, yamlSettings: settings } = setupLanguageService(
        languageSettingsSetup.languageSettings
      );
      validationHandler = valHandler;
      yamlSettings = settings;
      const result = await parseSetup(yaml);
      expect(result).to.be.empty;
    });
  });

  describe('yaml-language-server-disable comment suppression', () => {
    it('should suppress all diagnostics on the next line when no specifiers given', async () => {
      const yaml = 'foo:\n# yaml-language-server-disable\n\t- bar';
      const result = await parseSetup(yaml);
      expect(result).to.be.empty;
    });

    it('should suppress only matching diagnostics when specifiers are given', async () => {
      const yaml = 'foo:\n# yaml-language-server-disable Tabs are not allowed\n\t- bar';
      const result = await parseSetup(yaml);
      expect(result).to.be.empty;
    });

    it('should keep diagnostics that do not match the specifier', async () => {
      const yaml = 'foo:\n# yaml-language-server-disable some other error\n\t- bar';
      const result = await parseSetup(yaml);
      expect(result).is.not.empty;
      expect(result.length).to.be.equal(1);
    });

    it('should not suppress diagnostics without a preceding disable comment', async () => {
      const yaml = 'foo:\n\t- bar';
      const result = await parseSetup(yaml);
      expect(result).is.not.empty;
    });

    it('should only suppress the immediately following line', async () => {
      const yaml = '# yaml-language-server-disable\nfoo:\n\t- bar';
      const result = await parseSetup(yaml);
      expect(result.length).to.be.equal(1);
      expect(result[0].range.start.line).to.equal(2);
    });

    it('should suppress unused anchor diagnostics', async () => {
      const yaml = '# yaml-language-server-disable\nfoo: &bar bar\n';
      const result = await parseSetup(yaml);
      expect(result).to.be.empty;
    });

    it('should handle indented disable comments', async () => {
      const yaml = 'foo:\n  # yaml-language-server-disable\n  \t- bar';
      const result = await parseSetup(yaml);
      expect(result).to.be.empty;
    });
  });

  describe('Map key duplication Tests', () => {
    it('should not report big integer key duplication error', async () => {
      const yaml = '123456789012345671: 1\n123456789012345672: 2';
      const result = await parseSetup(yaml);
      expect(result).to.be.empty;
    });

    it('should report duplication when bigint keys match across formats', async () => {
      const yaml = '123456789012345671: 1\n0x1b69b4ba630f347: 2';
      const result = await parseSetup(yaml);
      expect(result).not.to.be.empty;
      expect(result[0].message).to.include('Map keys must be unique');
    });
  });
});
