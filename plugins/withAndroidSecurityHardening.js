const fs = require('fs');
const path = require('path');
const { withAndroidManifest, withDangerousMod } = require('expo/config-plugins');

const NOVA_BACKUP_RULES_XML = `<?xml version="1.0" encoding="utf-8"?>
<full-backup-content>
  <exclude domain="root" path="."/>
  <exclude domain="file" path="."/>
  <exclude domain="database" path="."/>
  <exclude domain="sharedpref" path="."/>
  <exclude domain="external" path="."/>
</full-backup-content>
`;

const NOVA_DATA_EXTRACTION_RULES_XML = `<?xml version="1.0" encoding="utf-8"?>
<data-extraction-rules>
  <cloud-backup>
    <exclude domain="root" path="."/>
    <exclude domain="file" path="."/>
    <exclude domain="database" path="."/>
    <exclude domain="sharedpref" path="."/>
    <exclude domain="external" path="."/>
  </cloud-backup>
  <device-transfer>
    <exclude domain="root" path="."/>
    <exclude domain="file" path="."/>
    <exclude domain="database" path="."/>
    <exclude domain="sharedpref" path="."/>
    <exclude domain="external" path="."/>
  </device-transfer>
</data-extraction-rules>
`;

const RELEASE_MANIFEST_XML = `<manifest xmlns:android="http://schemas.android.com/apk/res/android"
    xmlns:tools="http://schemas.android.com/tools">

    <uses-permission android:name="android.permission.SYSTEM_ALERT_WINDOW" tools:node="remove"/>

</manifest>
`;

/**
 * Endurecimiento de AndroidManifest (M016 / D.S. 016-2024-JUS Art. 47 / Google Play):
 * - Deshabilita android:allowBackup y bloquea cloud-backup + device-transfer en todos los dominios.
 * - Retira SYSTEM_ALERT_WINDOW en main y lo elimina explícitamente en release (tools:node="remove").
 */
module.exports = function withAndroidSecurityHardening(config) {
  config = withDangerousMod(config, [
    'android',
    async (modConfig) => {
      const androidRoot = modConfig.modRequest.platformProjectRoot;
      const xmlDir = path.join(androidRoot, 'app', 'src', 'main', 'res', 'xml');
      const releaseDir = path.join(androidRoot, 'app', 'src', 'release');

      fs.mkdirSync(xmlDir, { recursive: true });
      fs.mkdirSync(releaseDir, { recursive: true });

      fs.writeFileSync(path.join(xmlDir, 'nova_backup_rules.xml'), NOVA_BACKUP_RULES_XML, 'utf8');
      fs.writeFileSync(
        path.join(xmlDir, 'nova_data_extraction_rules.xml'),
        NOVA_DATA_EXTRACTION_RULES_XML,
        'utf8',
      );
      fs.writeFileSync(path.join(releaseDir, 'AndroidManifest.xml'), RELEASE_MANIFEST_XML, 'utf8');

      return modConfig;
    },
  ]);

  return withAndroidManifest(config, (modConfig) => {
    const manifest = modConfig.modResults.manifest;

    if (!manifest.$) manifest.$ = {};
    if (!manifest.$['xmlns:tools']) {
      manifest.$['xmlns:tools'] = 'http://schemas.android.com/tools';
    }

    if (Array.isArray(manifest.application) && manifest.application[0]?.$) {
      const appAttrs = manifest.application[0].$;
      appAttrs['android:allowBackup'] = 'false';
      appAttrs['android:fullBackupContent'] = '@xml/nova_backup_rules';
      appAttrs['android:dataExtractionRules'] = '@xml/nova_data_extraction_rules';

      const existingReplace = String(appAttrs['tools:replace'] || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      for (const attr of [
        'android:allowBackup',
        'android:fullBackupContent',
        'android:dataExtractionRules',
      ]) {
        if (!existingReplace.includes(attr)) {
          existingReplace.push(attr);
        }
      }
      appAttrs['tools:replace'] = existingReplace.join(',');
    }

    if (Array.isArray(manifest['uses-permission'])) {
      manifest['uses-permission'] = manifest['uses-permission'].filter(
        (perm) => perm?.$?.['android:name'] !== 'android.permission.SYSTEM_ALERT_WINDOW',
      );
    }

    return modConfig;
  });
};
