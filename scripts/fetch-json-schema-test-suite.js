/* --------------------------------------------------------------------------------------------
 * Copyright (c) Red Hat, Inc. All rights reserved.
 * Licensed under the MIT License. See License.txt in the project root for license information.
 * ------------------------------------------------------------------------------------------ */

// Fetches the JSON Schema Test Suite (https://github.com/json-schema-org/JSON-Schema-Test-Suite) at a pinned
// commit into test/JSON-Schema-Test-Suite, for test/jsonSchemaTestSuite.test.ts. Needs git.
// To move to a newer suite, change SUITE_COMMIT, run this script and then `UPDATE_KNOWN_FAILURES=1 npm test`.

/* eslint-disable no-undef */

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import * as path from 'node:path';

const SUITE_REPOSITORY = 'https://github.com/json-schema-org/JSON-Schema-Test-Suite.git';
const SUITE_COMMIT = 'c03f61e290a7f2d36f31ec16d2570c391c594797';
const SUITE_DIR = path.join(import.meta.dirname, '..', 'test', 'JSON-Schema-Test-Suite');

const git = (...args) =>
  execFileSync('git', args, { cwd: SUITE_DIR, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim();

if (existsSync(path.join(SUITE_DIR, '.git'))) {
  try {
    if (git('rev-parse', 'HEAD') === SUITE_COMMIT) {
      console.log(`JSON Schema Test Suite is already at ${SUITE_COMMIT}`);
      process.exit(0);
    }
  } catch {
    // not a usable checkout: fetch it again below
  }
}

rmSync(SUITE_DIR, { recursive: true, force: true });
mkdirSync(SUITE_DIR, { recursive: true });
git('init', '--quiet');
git('fetch', '--quiet', '--depth', '1', SUITE_REPOSITORY, SUITE_COMMIT);
git('-c', 'advice.detachedHead=false', 'checkout', '--quiet', 'FETCH_HEAD');
console.log(`Fetched the JSON Schema Test Suite at ${SUITE_COMMIT} into ${SUITE_DIR}`);
