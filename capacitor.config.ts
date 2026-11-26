import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.ringpop.game',
  appName: 'Ringpop',
  webDir: 'dist',
  backgroundColor: '#05060f',
  android: {
    backgroundColor: '#05060f',
  },
  server: {
    androidScheme: 'https',
  },
  plugins: {
    StatusBar: {
      style: 'LIGHT',
      backgroundColor: '#05060f',
      overlaysWebView: false,
    },
  },
};

export default config;
