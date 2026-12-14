import { defineConfig } from 'wxt';

export default defineConfig({
  srcDir: 'src',
  modules: ['@wxt-dev/module-react'],
  manifest: {
    name: 'Sidequest: stay on your main quest',
    description:
      'Stay on your main quest with gentle focus prompts, a daily break allowance, and browser-time reports.',
    version: '0.1.0',
    icons: {
      128: 'icon/128.png',
    },
    permissions: ['storage', 'alarms', 'tabs', 'idle', 'notifications', 'scripting'],
    optional_host_permissions: ['https://*/*', 'http://*/*'],
  },
});
