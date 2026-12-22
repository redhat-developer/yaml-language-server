import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { FilePatternAssociation } from '../src/languageservice/services/yamlSchemaService.js';

function matches(patterns: string[], uri: string, folderUri?: string): boolean {
  return new FilePatternAssociation(patterns, folderUri, []).matchesPattern(uri);
}

describe('FilePatternAssociation', () => {
  it('matches a file name in any folder', () => {
    assert.equal(matches(['test.yaml'], 'file:///home/user/test.yaml'), true);
    assert.equal(matches(['test.yaml'], 'file:///home/user/repo/config/test.yaml'), true);
    assert.equal(matches(['test.yaml'], 'file:///home/user/mytest.yaml'), false);
    assert.equal(matches(['test.yaml'], 'file:///home/user/test.yaml.bak'), false);
  });

  it('ignores a leading slash in the pattern', () => {
    assert.equal(matches(['/test.yaml'], 'file:///home/user/repo/test.yaml'), true);
  });

  it('matches a path pattern only at a folder boundary', () => {
    assert.equal(matches(['config/test.yaml'], 'file:///home/user/config/test.yaml'), true);
    assert.equal(matches(['config/test.yaml'], 'file:///home/user/myconfig/test.yaml'), false);
  });

  it('matches if any of several patterns matches', () => {
    assert.equal(matches(['*.yml', '*.yaml'], 'file:///home/user/a.yml'), true);
    assert.equal(matches(['*.yml', '*.yaml'], 'file:///home/user/a.yaml'), true);
    assert.equal(matches(['*.yml', '*.yaml'], 'file:///home/user/a.json'), false);
  });

  it('supports glob syntax', () => {
    assert.equal(matches(['*.{yml,yaml}'], 'file:///home/user/a.yml'), true);
    assert.equal(matches(['*.{yml,yaml}'], 'file:///home/user/a.json'), false);
    assert.equal(matches(['te?t.yaml'], 'file:///home/user/text.yaml'), true);
    assert.equal(matches(['[ab].yaml'], 'file:///home/user/b.yaml'), true);
    assert.equal(matches(['[ab].yaml'], 'file:///home/user/c.yaml'), false);
  });

  it('matches nested folders with ** but not with *', () => {
    assert.equal(matches(['k8s/**/*.yaml'], 'file:///home/user/k8s/deployment.yaml'), true);
    assert.equal(matches(['k8s/**/*.yaml'], 'file:///home/user/k8s/apps/web/deployment.yaml'), true);
    assert.equal(matches(['k8s/*.yaml'], 'file:///home/user/k8s/apps/deployment.yaml'), false);
  });

  it('excludes files matching a negated pattern', () => {
    assert.equal(matches(['*.yaml', '!secret.yaml'], 'file:///home/user/public.yaml'), true);
    assert.equal(matches(['*.yaml', '!secret.yaml'], 'file:///home/user/secret.yaml'), false);
    assert.equal(matches(['*.yaml', '!/secret.yaml'], 'file:///home/user/repo/secret.yaml'), false);
  });

  it('matches nothing without a positive pattern', () => {
    assert.equal(matches([], 'file:///home/user/a.yaml'), false);
    assert.equal(matches(['!secret.yaml'], 'file:///home/user/a.yaml'), false);
    assert.equal(matches(['!'], 'file:///home/user/a.yaml'), false);
  });

  it('only matches files inside the folder URI', () => {
    assert.equal(matches(['*.yaml'], 'file:///home/user/app/a.yaml', 'file:///home/user/app'), true);
    assert.equal(matches(['*.yaml'], 'file:///home/user/app/sub/a.yaml', 'file:///home/user/app'), true);
    assert.equal(matches(['*.yaml'], 'file:///home/user/app-other/a.yaml', 'file:///home/user/app'), false);
  });

  it('normalizes the folder URI like resource URIs', () => {
    assert.equal(matches(['*.yaml'], 'file:///c:/Users/user/app/a.yaml', 'file:///C:/Users/user/app'), true);
    assert.equal(matches(['*.yaml'], 'file:///home/user/my app/a.yaml', 'file:///home/user/my%20app/'), true);
  });

  it('returns the associated schema URIs', () => {
    const uris = ['https://example.test/a.json', 'https://example.test/b.json'];
    assert.deepEqual(new FilePatternAssociation(['*.yaml'], undefined, uris).getURIs(), uris);
  });
});
