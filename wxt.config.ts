import { defineConfig } from 'wxt';

export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  manifest: {
    name: 'Digital Discipline',
    description: 'Stay focused on your study or work goal.',
    version: '0.1.0',
    icons: {
      128: 'icon/128.png',
    },
    permissions: ['storage', 'alarms', 'tabs', 'idle', 'notifications'],
  },
});
