import { defineConfig } from 'vite';

export default defineConfig({
  server: { port: 5190, strictPort: true },
  build: {
    // three.js on its own is ~660 kB (~165 kB gzipped) and cannot be split further usefully.
    chunkSizeWarningLimit: 700,
    rolldownOptions: {
      output: {
        // Libraries in their own files: smaller chunks, and they stay cached across game updates.
        codeSplitting: {
          groups: [
            { name: 'three', test: /node_modules[\\/]three[\\/]/ },
            { name: 'postprocessing', test: /node_modules[\\/]postprocessing[\\/]/ },
          ],
        },
      },
    },
  },
});
