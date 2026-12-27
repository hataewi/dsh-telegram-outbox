import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function readJson(relative) {
  return JSON.parse(readFileSync(path.join(root, relative), 'utf8'));
}

test('package manifest is publishable and pins the tested DSH line', () => {
  const pkg = readJson('package.json');
  assert.equal(pkg.name, 'dsh-telegram-outbox');
  assert.equal(pkg.license, 'MIT');
  assert.equal(pkg.private, undefined);
  assert.equal(pkg.engines.dsh, '^0.3.0-rc.4 || ^0.4.0-rc.1');
  assert.match(pkg.engines.node, />=22/);
  assert.equal(pkg.dsh.bundle.patch, './cordis.patch.yml');
  assert.equal(pkg.repository.url, 'git+https://github.com/hataewi/dsh-telegram-outbox.git');
  assert.equal(pkg.homepage, 'https://github.com/hataewi/dsh-telegram-outbox#readme');
  assert.equal(pkg.bugs.url, 'https://github.com/hataewi/dsh-telegram-outbox/issues');
  assert.ok(pkg.dependencies['@deepseek-ai/schemastery']);
  assert.equal(pkg.scripts.test, 'node --test');
  assert.ok(pkg.files.includes('lib'));
  assert.ok(pkg.files.includes('LICENSE'));
  for (const file of pkg.files) {
    if (file.includes('*')) continue;
    assert.ok(existsSync(path.join(root, file)), 'missing packaged file: ' + file);
  }
});

test('bundle patch carries no personal recipient or token bootstrap path', () => {
  const patch = readFileSync(path.join(root, 'cordis.patch.yml'), 'utf8');
  assert.match(patch, /name:\s*dsh-telegram-outbox/);
  assert.doesNotMatch(patch, /^\s*chatId\s*:/m);
  assert.doesNotMatch(patch, /tokenFile/);
  assert.doesNotMatch(patch, /C:\\Users\\/i);
});

test('plugin metadata exists in English and Russian', () => {
  for (const locale of ['en', 'ru']) {
    const meta = readJson('locale/' + locale + '.json').meta;
    assert.ok(meta.title.length > 0);
    assert.ok(meta.description.length > 0);
    assert.equal(meta.detail, undefined);
  }
});
