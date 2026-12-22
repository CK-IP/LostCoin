import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'io.github.ckip.lostcoin',
  appName: 'LostCoin',
  webDir: 'dist',
  android: { backgroundColor: '#083B30' },
  plugins: {
    LocalNotifications: { smallIcon: 'ic_stat_coin', iconColor: '#083B30' },
  },
};

export default config;
