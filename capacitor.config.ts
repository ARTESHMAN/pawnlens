const config = {
  appId: 'com.arteshman.pawnlens',
  appName: 'PawnLens',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
    cleartext: false,
  },
  android: {
    backgroundColor: '#0e1116',
    allowMixedContent: false,
  },
  plugins: {
    StatusBar: {
      overlaysWebView: false,
      style: 'DARK',
      backgroundColor: '#12161f',
    },
  },
};

export default config;
