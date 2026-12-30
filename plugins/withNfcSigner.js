const { withAppBuildGradle } = require('expo/config-plugins');

/**
 * Adds packaging resource exclusions required by BouncyCastle + PDFBox Android
 * so release and debug APKs merge cleanly without duplicate META-INF entries.
 */
module.exports = function withNfcSigner(config) {
  return withAppBuildGradle(config, (mod) => {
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
};
