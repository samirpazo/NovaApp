const {
  withAppBuildGradle,
  withEntitlementsPlist,
  withInfoPlist,
} = require('expo/config-plugins');

const DNIE_ISO7816_AIDS = [
  'A000000077030C60000000FE00000500', // RENIEC DNIe IAS
  'E828BD080FD25047656E65726963', // RENIEC DNIe PKI
  '3F00', // MF / CardAccess
];

/**
 * Configures both Android (BouncyCastle/PDFBox packaging) and iOS (CoreNFC
 * Info.plist usage description, ISO 7816 AIDs, and NFC TAG entitlement).
 */
module.exports = function withNfcSigner(config) {
  config = withAppBuildGradle(config, (mod) => {
    let contents = mod.modResults.contents;
    const marker = 'META-INF/versions/**/OSGI-INF/MANIFEST.MF';
    if (!contents.includes(marker)) {
      const packagingBlock = `
    packaging {
        resources {
            excludes += ['META-INF/versions/**/OSGI-INF/MANIFEST.MF', 'META-INF/DEPENDENCIES']
            merges += ['META-INF/LICENSE.md']
        }
    }
`;
      contents = contents.replace(
        /android\s*\{/,
        (match) => `${match}${packagingBlock}`,
      );
      mod.modResults.contents = contents;
    }
    return mod;
  });

  config = withInfoPlist(config, (mod) => {
    mod.modResults.NFCReaderUsageDescription =
      mod.modResults.NFCReaderUsageDescription ||
      'Nova usa NFC para leer y firmar documentos digitales con tu DNIe.';
    const existing = Array.isArray(
      mod.modResults['com.apple.developer.nfc.readersession.iso7816.select-identifiers'],
    )
      ? mod.modResults['com.apple.developer.nfc.readersession.iso7816.select-identifiers']
      : [];
    mod.modResults[
      'com.apple.developer.nfc.readersession.iso7816.select-identifiers'
    ] = Array.from(new Set([...existing, ...DNIE_ISO7816_AIDS]));
    return mod;
  });

  config = withEntitlementsPlist(config, (mod) => {
    const existing = Array.isArray(
      mod.modResults['com.apple.developer.nfc.readersession.formats'],
    )
      ? mod.modResults['com.apple.developer.nfc.readersession.formats']
      : [];
    mod.modResults['com.apple.developer.nfc.readersession.formats'] =
      Array.from(new Set([...existing, 'TAG']));
    return mod;
  });

  return config;
};
