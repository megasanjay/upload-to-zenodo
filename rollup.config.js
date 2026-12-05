/**
 * Bundles the action and its dependencies into a single file, dist/index.js,
 * because the Actions runner does not install node_modules.
 */
import commonjs from '@rollup/plugin-commonjs';
import json from '@rollup/plugin-json';
import { nodeResolve } from '@rollup/plugin-node-resolve';

/** @type {import('rollup').RollupOptions} */
const config = {
  input: 'src/index.js',
  output: {
    file: 'dist/index.js',
    format: 'es',
    // Keep everything in one file so the runner needs nothing else.
    inlineDynamicImports: true,
  },
  plugins: [
    nodeResolve({ preferBuiltins: true, exportConditions: ['node'] }),
    commonjs(),
    json(),
  ],
  onwarn(warning, warn) {
    // Hide harmless warnings from third-party code (TypeScript's compiled
    // `this` helpers and circular imports inside @actions/core and semver).
    const fromDependency =
      warning.id?.includes('node_modules') ||
      warning.ids?.every((id) => id.includes('node_modules'));

    if (
      fromDependency &&
      ['THIS_IS_UNDEFINED', 'CIRCULAR_DEPENDENCY'].includes(warning.code)
    ) {
      return;
    }

    warn(warning);
  },
};

export default config;
