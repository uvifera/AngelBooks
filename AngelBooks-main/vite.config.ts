
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  base: '/AngelBooks/',
  plugins: [react()],
  server: { host: true },
});
