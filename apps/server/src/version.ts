import packageJson from '../package.json';

/** Bundled into dist/server.mjs at build time. */
export const SERVER_VERSION: string = packageJson.version;
