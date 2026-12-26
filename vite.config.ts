import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// base: './' ensures assets resolve cleanly on both GitHub Pages subpaths
// (https://<user>.github.io/<repo>/) and local dev servers.
export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss()],
});
