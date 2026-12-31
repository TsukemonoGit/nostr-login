const fs = require('fs');
const path = require('path');

const folderPath = './dist/components';
const cssFilePath = path.join(folderPath, 'css.js');
const cssDeclaration = /const\s+(\w+Css)\s*=\s*("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`)\s*;/g;
const styles = new Map();
const files = fs
  .readdirSync(folderPath)
  .filter(file => file.endsWith('.js') && file !== 'css.js')
  .sort();

for (const file of files) {
  const filePath = path.join(folderPath, file);
  const content = fs.readFileSync(filePath, 'utf8');
  const imports = new Set();
  const updatedContent = content.replace(cssDeclaration, (_match, variable, css) => {
    if (!styles.has(css)) {
      styles.set(css, `sharedCss${styles.size}`);
    }

    const name = styles.get(css);
    imports.add('sharedCss0');
    imports.add(name);
    // Keep the shared utilities used by non-shadow child components.
    return `const ${variable} = ${name === 'sharedCss0' ? name : `sharedCss0 + '\\n' + ${name}`};`;
  });

  if (imports.size > 0) {
    fs.writeFileSync(filePath, `import { ${[...imports].join(', ')} } from './css.js';\n${updatedContent}`, 'utf8');
  }
}

if (styles.size === 0) {
  throw new Error('No component CSS declarations found; run the Stencil build before post-processing.');
}

fs.writeFileSync(cssFilePath, [...styles.entries()].map(([css, name]) => `export const ${name} = ${css};`).join('\n') + '\n', 'utf8');
console.log(`Shared ${styles.size} distinct component styles without discarding component-specific CSS.`);
