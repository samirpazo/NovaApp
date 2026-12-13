// Learn more https://docs.expo.dev/router/reference/static-rendering/#root-html

import { ScrollViewStyleReset } from 'expo-router/html';
import { installationBranding } from '@/lib/installationBranding';

// This file is web-only and used to configure the root HTML for every
// web page during static rendering.
// The contents of this function only run in Node.js environments and
// do not have access to the DOM or browser APIs.
export default function Root({ children }: { children: React.ReactNode }) {
  const title = installationBranding.appName;
  const description =
    'App de campo para visitas técnicas y operaciones agrícolas.';
  const ogImage = `${installationBranding.url}/og-image.png`;

  return (
    <html lang="es">
      <head>
        <meta charSet="utf-8" />
        <meta httpEquiv="X-UA-Compatible" content="IE=edge" />
        <meta name="viewport" content="width=device-width, initial-scale=1, shrink-to-fit=no" />
        <meta name="theme-color" content={installationBranding.primaryColor} />

        <ScrollViewStyleReset />

        <title>{title}</title>
        <meta name="description" content={description} />
        <link rel="canonical" href={installationBranding.url} />

        <meta property="og:type" content="website" />
        <meta property="og:site_name" content={installationBranding.name} />
        <meta property="og:locale" content="es_PE" />
        <meta property="og:url" content={installationBranding.url} />
        <meta property="og:title" content={title} />
        <meta property="og:description" content={description} />
        <meta property="og:image" content={ogImage} />
        <meta property="og:image:width" content="1200" />
        <meta property="og:image:height" content="630" />
        <meta property="og:image:alt" content={title} />

        <meta name="twitter:card" content="summary_large_image" />
        <meta name="twitter:title" content={title} />
        <meta name="twitter:description" content={description} />
        <meta name="twitter:image" content={ogImage} />

        <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
        <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
      </head>
      <body>{children}</body>
    </html>
  );
}

