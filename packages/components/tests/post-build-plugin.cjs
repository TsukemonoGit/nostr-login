const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { pathToFileURL } = require('node:url');

async function main() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nostr-login-css-'));
  const dist = path.join(root, 'dist');
  const components = path.join(dist, 'components');
  const packageFile = path.join(root, 'package.json');
  const files = ['a.js', 'b.js', 'c.js', 'css.js'].map(file => path.join(components, file));
  try {
    fs.mkdirSync(components, { recursive: true });
    fs.writeFileSync(packageFile, '{"type":"module"}');
    const base = '.shared{display:block}';
    const specific = '.banner:before{content:"a\\\\"b"}';
    const component = (name, css) => `const ${name}Css = ${JSON.stringify(css)};\nconst style = ${name}Css;\nexport { style };\n`;
    fs.writeFileSync(files[0], component('first', base));
    fs.writeFileSync(files[1], component('second', specific));
    fs.writeFileSync(files[2], component('third', specific));

    execFileSync(process.execPath, [path.join(__dirname, '..', 'post-build-plugin.js')], { cwd: root });
    const styles = await Promise.all(files.slice(0, 3).map(file => import(pathToFileURL(file).href)));
    assert.equal(styles[0].style, base);
    assert.equal(styles[1].style, `${base}\n${specific}`);
    assert.equal(styles[2].style, `${base}\n${specific}`);
    assert.equal(Object.keys(await import(pathToFileURL(files[3]).href)).length, 2);
    console.log('Component CSS deduplication passed.');
  } finally {
    for (const file of [...files, packageFile]) {
      if (fs.existsSync(file)) fs.unlinkSync(file);
    }
    if (fs.existsSync(components)) fs.rmdirSync(components);
    if (fs.existsSync(dist)) fs.rmdirSync(dist);
    fs.rmdirSync(root);
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
