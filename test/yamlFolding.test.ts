/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Red Hat, Inc. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, it } from 'node:test';

import { expect } from 'chai';
import { FoldingRange, FoldingRangeKind } from 'vscode-languageserver-types';
import { getFoldingRanges } from '../src/languageservice/services/yamlFolding.js';
import type { FoldingRangesContext } from '../src/languageservice/yamlTypes.js';
import { setupTextDocument, TEST_URI } from './utils/testHelper.js';

const context: FoldingRangesContext = { rangeLimit: 10_0000 };

describe('YAML Folding', () => {
  it('should return undefined if no document provided', () => {
    const ranges = getFoldingRanges(undefined, context);
    expect(ranges).to.be.undefined;
  });

  it('should return empty array for empty document', () => {
    const doc = setupTextDocument('');
    const ranges = getFoldingRanges(doc, context);
    expect(ranges).to.be.empty;
  });

  it('should provide folding ranges for object', () => {
    const yaml = `
    foo: bar
    aaa:
      bbb: ccc
    `;
    const doc = setupTextDocument(yaml);
    const ranges = getFoldingRanges(doc, context);
    expect(ranges.length).to.equal(1);
    expect(ranges[0]).to.be.eql(FoldingRange.create(2, 3, 4, 14));
  });

  it('should provide folding ranges for array', () => {
    const yaml = `
    foo: bar
    aaa:
      - bbb
    ccc: ddd
    `;
    const doc = setupTextDocument(yaml);
    const ranges = getFoldingRanges(doc, context);
    expect(ranges.length).to.equal(1);
    expect(ranges[0]).to.be.eql(FoldingRange.create(2, 3, 4, 11));
  });

  it('should provide folding ranges for multiple documents', () => {
    const yaml = `---\nname: jack\nage: 22\n---\ncwd: test\n`;
    const doc = setupTextDocument(yaml);
    const ranges = getFoldingRanges(doc, context);
    expect(ranges.length).to.equal(2);
    expect(ranges[0]).to.be.eql(FoldingRange.create(1, 2, 0, 7));
    expect(ranges[1]).to.be.eql(FoldingRange.create(4, 4, 0, 9));
  });

  it('should not include comments on folding ranges', () => {
    const yaml = `# a comment\nname: jack\n# age comment\nage:\n  - october`;
    const doc = setupTextDocument(yaml);
    const ranges = getFoldingRanges(doc, context);
    expect(ranges.length).to.equal(1);
    expect(ranges[0]).to.be.eql(FoldingRange.create(3, 4, 0, 11));
  });

  it('folds nested regions and keeps structural folds that fit inside them', () => {
    const yaml = [
      '\uFEFF#region Anchors',
      'first: &first red',
      'group:',
      '  # region Inner',
      '  second: &second blue',
      '  # endregion',
      'items:',
      '  - item',
      '#endregion',
    ].join('\r\n');

    expect(getFoldingRanges(setupTextDocument(yaml), context)).to.deep.equal([
      FoldingRange.create(0, 8, undefined, undefined, FoldingRangeKind.Region),
      FoldingRange.create(3, 5, undefined, undefined, FoldingRangeKind.Region),
      FoldingRange.create(6, 7, 0, 8),
    ]);
  });

  it('keeps an explicit region that ends inside a structural fold', () => {
    const yaml = '#region First item\nitems:\n  - first\n  #endregion\n  - second';

    expect(getFoldingRanges(setupTextDocument(yaml), context)).to.deep.equal([
      FoldingRange.create(0, 3, undefined, undefined, FoldingRangeKind.Region),
    ]);
  });

  it('ignores inline, unmatched, and string-embedded region markers', () => {
    const yaml = [
      '#endregion',
      'literal: |',
      '  #region string content',
      '  #endregion',
      'quoted: "text',
      '  #region more text',
      '  #endregion"',
      'name: value #region inline',
      '#endregion',
      '#regional',
      '#endregion',
      '#region unmatched',
    ].join('\n');

    const ranges = getFoldingRanges(setupTextDocument(yaml), context);
    expect(ranges.filter(({ kind }) => kind === FoldingRangeKind.Region)).to.be.empty;
  });

  it('prioritizes explicit regions within the folding range limit', () => {
    const yaml = '#region Items\nitems:\n  - one\n#endregion';
    expect(getFoldingRanges(setupTextDocument(yaml), { rangeLimit: 1 })).to.deep.equal([
      FoldingRange.create(0, 3, undefined, undefined, FoldingRangeKind.Region),
    ]);
  });

  it('should provide folding ranges for multiline string', () => {
    const yaml = `
    foo: 
          bar:
    aaa:
          bbb
          zzz
    `;
    const doc = setupTextDocument(yaml);
    const ranges = getFoldingRanges(doc, context);
    expect(ranges).to.deep.include.members([FoldingRange.create(1, 2, 4, 14), FoldingRange.create(3, 5, 4, 13)]);
  });

  it('should provide folding ranges for mapping in array', () => {
    const yaml = `
    foo: bar
    aaa:
      - bbb: "bbb"
        fff: "fff"
    ccc: ddd
    `;
    const doc = setupTextDocument(yaml);
    const ranges = getFoldingRanges(doc, context);
    expect(ranges).to.deep.include.members([FoldingRange.create(2, 4, 4, 18), FoldingRange.create(3, 4, 8, 18)]);
  });

  it('should provide folding ranges for mapping in mapping', () => {
    const yaml = `
    foo: bar
    aaa:
      bbb:
        fff: "fff"
    ccc: ddd
    `;
    const doc = setupTextDocument(yaml);
    const ranges = getFoldingRanges(doc, context);
    expect(ranges).to.deep.include.members([FoldingRange.create(2, 4, 4, 18), FoldingRange.create(3, 4, 6, 18)]);
  });

  it('should provide proper folding for map in map with array', () => {
    const yaml = `FirstDict:
  FirstDictFirstKey:
    SomeList:
      - foo
SecondDict:
  SecondDictFirstKey: foo`;

    const doc = setupTextDocument(yaml);
    const ranges = getFoldingRanges(doc, context);
    expect(ranges).to.deep.include.members([FoldingRange.create(1, 3, 2, 11)]);
  });

  it('should provide proper folding for map in map with array2', () => {
    const yaml = `top1:
  second11:
    name: one
    events:
      - element
  second12:
    name: two`;

    const doc = setupTextDocument(yaml);
    const ranges = getFoldingRanges(doc, context);
    expect(ranges).to.deep.include.members([FoldingRange.create(1, 4, 2, 15)]);
  });

  it('should respect range limits', () => {
    const yaml = `
      a:
        - 1
      b:
        - 2
    `;

    const warnings = [];

    const doc = setupTextDocument(yaml);

    const unlimitedRanges = getFoldingRanges(doc, {
      rangeLimit: 10,
      onRangeLimitExceeded: (uri) => warnings.push(uri),
    });
    expect(unlimitedRanges.length).to.equal(2);
    expect(warnings).to.be.empty;

    const limitedRanges = getFoldingRanges(doc, {
      rangeLimit: 1,
      onRangeLimitExceeded: (uri) => warnings.push(uri),
    });
    expect(limitedRanges.length).to.equal(1);
    expect(warnings).to.deep.equal([TEST_URI]);
  });
});
