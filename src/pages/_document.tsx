import { Html, Head, Main, NextScript } from 'next/document';

export default function Document() {
  return (
    <Html lang="en">
      <Head>
        <meta name="color-scheme" content="dark" />
        <meta name="description" content="sdd — internal admin portal for CSV import + CRM sync" />
      </Head>
      <body>
        <Main />
        <NextScript />
      </body>
    </Html>
  );
}
