import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.khelalive.app',
  appName: 'KhelaLive',
  webDir: 'dist',
  server: {
    url: 'https://khelalive24.vercel.app',
    androidScheme: 'https',
    allowNavigation: [
      'khelalive24.vercel.app',
      'accounts.google.com',
      '*.google.com',
      '*.googleusercontent.com',
    ],
  },
  plugins: {
    StatusBar: {
      style: 'DARK',
      backgroundColor: '#060a1a',
    },
  },
};

export default config;
