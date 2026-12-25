const { withAndroidManifest } = require('expo/config-plugins');

/**
 * Endurecimiento de AndroidManifest (M016 / D.S. 016-2024-JUS Art. 47):
 * - Deshabilita android:allowBackup para evitar fuga de SQLite/cachés a copias cloud.
 * - Retira SYSTEM_ALERT_WINDOW en compilaciones generadas.
 */
module.exports = function withAndroidSecurityHardening(config) {
  return withAndroidManifest(config, (modConfig) => {
    const manifest = modConfig.modResults.manifest;

    if (Array.isArray(manifest.application) && manifest.application[0]?.$) {
      manifest.application[0].$['android:allowBackup'] = 'false';
    }

    if (Array.isArray(manifest['uses-permission'])) {
      manifest['uses-permission'] = manifest['uses-permission'].filter(
        (perm) => perm?.$?.['android:name'] !== 'android.permission.SYSTEM_ALERT_WINDOW',
      );
    }

    return modConfig;
  });
};
