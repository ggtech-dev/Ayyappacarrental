import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

// Customer website + PWA. Shared code lives in ../shared (imported as @shared/...).
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const devPort = Number(env.VITE_DEV_PORT || 5177);
  const api = `http://localhost:${env.VITE_API_PORT || 5004}`;
  return {
    plugins: [react()],
    resolve: {
      alias: { '@shared': fileURLToPath(new URL('../shared', import.meta.url)) },
      dedupe: ['react', 'react-dom', 'react-router-dom'],   // shared/ has no node_modules of its own
    },
    server: {
      port: devPort,
      strictPort: true,              // never silently jump onto another project's port
      host: true,                    // reachable from phones on the same Wi-Fi
      proxy: { '/api': api, '/uploads': api },
      fs: { allow: ['..'] },
    },
    preview: { port: devPort, strictPort: true },
    build: { outDir: 'dist', sourcemap: false, chunkSizeWarningLimit: 900 },
  };
});
