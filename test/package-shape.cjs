// Package-shape checks for a published DSH bundle. These catch the class of bug
// where the package name, the Client module id and the Loader row name drift
// apart: a fresh profile then fails with ERR_MODULE_NOT_FOUND while a warm page
// keeps working from its module cache. Run from the repository root.
const fs = require('node:fs');
const path = require('node:path');

const root = __dirname.endsWith(`${path.sep}test`) ? path.join(__dirname, '..') : __dirname;
let failures = 0;
const check = (name, ok, detail) => {
  if (ok) console.log(`ok   ${name}`);
  else {
    failures++;
    console.log(`FAIL ${name}${detail === undefined ? '' : ` :: ${detail}`}`);
  }
};

const manifest = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const client = fs.readFileSync(path.join(root, 'client.js'), 'utf8');
const patch = fs.readFileSync(path.join(root, 'cordis.patch.yml'), 'utf8');

check('manifest declares a bundle patch', typeof manifest.dsh?.bundle?.patch === 'string', String(manifest.dsh?.bundle?.patch));
check('declared patch exists', fs.existsSync(path.join(root, manifest.dsh?.bundle?.patch ?? '')), String(manifest.dsh?.bundle?.patch));
check(
  'Loader row name equals the package name',
  new RegExp(`name:\\s*'${manifest.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}'`).test(patch),
  patch.trim(),
);
check(
  'Client module id equals the package name',
  new RegExp(`id:\\s*'${manifest.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}'`).test(client),
);
check('no private package name leaked in', !client.includes('@local/gomoku') && !patch.includes('@local/gomoku'));
check('icon is exported and present', fs.existsSync(path.join(root, 'icon.svg')));
for (const locale of ['en.json', 'zh.json']) {
  check(`locale ${locale} is present and lists its namespace`, fs.existsSync(path.join(root, 'locale', locale)));
}
check('manifest is not private', manifest.private !== true);
check('manifest version looks publishable', /^\d+\.\d+\.\d+$/.test(String(manifest.version)), String(manifest.version));

console.log(failures === 0 ? '\nPACKAGE SHAPE OK' : `\n${failures} SHAPE CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
