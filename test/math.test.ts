/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Red Hat. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { floatSafeRemainder } from '../src/languageservice/utils/math.js';

describe('Math Tests', () => {
  describe('floatSafeRemainder', () => {
    it('small multiple', () => {
      assert.equal(floatSafeRemainder(4e-8, 1e-8), 0);
    });

    it('large integer is a multiple of a small divisor', () => {
      assert.equal(floatSafeRemainder(123456789, 1e-8), 0);
    });

    it('much smaller instance is not a multiple of the divisor', () => {
      assert.notEqual(floatSafeRemainder(1e-20, 1), 0);
    });

    it('exponent notation', () => {
      assert.equal(floatSafeRemainder(1e21, 1e-7), 0);
    });

    it('decimal fractions', () => {
      assert.equal(floatSafeRemainder(0.3, 0.1), 0);
      assert.equal(floatSafeRemainder(4.5, 1.5), 0);
      assert.equal(floatSafeRemainder(-4.5, 1.5), 0);
      assert.notEqual(floatSafeRemainder(1.05, 0.1), 0);
    });

    it('not a multiple', () => {
      assert.notEqual(floatSafeRemainder(7, 2), 0);
    });

    it('non-finite values and a zero divisor', () => {
      assert.ok(Number.isNaN(floatSafeRemainder(Infinity, 2)));
      assert.ok(Number.isNaN(floatSafeRemainder(2, Infinity)));
      assert.ok(Number.isNaN(floatSafeRemainder(2, 0)));
    });
  });
});
