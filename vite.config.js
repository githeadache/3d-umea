import { defineConfig } from 'vite';
import basicSsl from '@vitejs/plugin-basic-ssl';

// HTTPS krävs för WebXR när Quest ansluter över nätverket.
export default defineConfig({
  base: './',
  // NOSSL=1 ger vanlig http (räcker för localhost på datorn)
  plugins: process.env.NOSSL ? [] : [basicSsl()],
  server: { host: true },
  preview: { host: true },
});
