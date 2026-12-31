import commonjs from '@rollup/plugin-commonjs';
import resolve from '@rollup/plugin-node-resolve';
import typescript from 'rollup-plugin-typescript2';
import terser from '@rollup/plugin-terser';

// The plugin's default extglob no longer matches with recent picomatch versions.
const typescriptOptions = {
  tsconfig: 'tsconfig.json',
  include: ['**/*.ts', '**/*.tsx', '**/*.cts', '**/*.mts'],
};

export default [
  {
    input: 'src/index.ts',
    output: [
      {
        file: 'dist/index.esm.js',
        format: 'esm',
        sourcemap: true,
        inlineDynamicImports: true,
      },
    ],
    plugins: [
      typescript(typescriptOptions),
      resolve({
        browser: true,
      }),
      commonjs(),
      terser({
        compress: {
          toplevel: true,
        },
      }),
    ],
  },
  {
    input: 'src/iife-module.ts',
    output: [
      {
        file: 'dist/unpkg.js',
        format: 'iife',
        inlineDynamicImports: true,
      },
    ],
    plugins: [
      typescript(typescriptOptions),
      resolve({
        browser: true,
      }),
      commonjs(),
      terser({
        compress: {
          toplevel: true,
        },
      }),
    ],
  },
];
