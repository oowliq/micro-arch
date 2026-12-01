import { defineConfig } from 'micro-arch';
export default defineConfig({
  app: { name: 'remote' },
  server: { host: '127.0.0.1', port: 3001 },
  federation: { exposes: { './mount': './src/mount.ts' } },
  rsbuild: {
    configure(config) {
      config.server!.cors = { origin: ['http://127.0.0.1:3000'] };
    },
  },
});
