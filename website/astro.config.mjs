import tailwind from '@astrojs/tailwind';
import { defineConfig } from 'astro/config';

export default defineConfig({
  site: 'https://sidequest.algoakshay.com',
  build: {
    format: 'file',
  },
  integrations: [tailwind()],
});
