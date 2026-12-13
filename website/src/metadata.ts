import { esc, trail, type Page } from './docs.ts';

export const domain = 'https://phaedra.nxkoo.dev';
export const github = 'https://github.com/Nxkoo/Phaedra';

const card = domain + '/assets/share.png';
const cardAlt =
  'Phaedra: One gateway for your AI models. The three layers represent clients, routing and providers.';

export function metadata(title: string, description: string, route: string, guide?: Page) {
  const head = `<title>${esc(title)}</title>
  <meta name="description" content="${esc(description)}">`;
  if (!route) return head + '\n  <meta name="robots" content="noindex">';

  const url = domain + route;
  const siteId = domain + '/#website';
  const data = {
    '@context': 'https://schema.org',
    url,
    inLanguage: 'en',
    description,
    ...(route === '/'
      ? {
          '@type': 'WebSite',
          '@id': siteId,
          name: 'Phaedra',
          about: {
            '@type': 'SoftwareSourceCode',
            name: 'Phaedra',
            codeRepository: github,
            license: github + '/blob/main/LICENSE',
          },
        }
      : {
          '@type': guide ? 'WebPage' : 'CollectionPage',
          name: guide?.headline ?? title,
          isPartOf: { '@id': siteId },
          breadcrumb: {
            '@type': 'BreadcrumbList',
            itemListElement: trail(guide).map(({ name, path }, index) => ({
              '@type': 'ListItem',
              position: index + 1,
              name,
              item: domain + path,
            })),
          },
        }),
  };
  // JSON-LD is raw text, not HTML: encode '<' so guide copy cannot end the script element.
  const json = JSON.stringify(data).replaceAll('<', '\\u003c');
  return `${head}
  <link rel="canonical" href="${esc(url)}">
  <meta property="og:type" content="${guide ? 'article' : 'website'}">
  <meta property="og:site_name" content="Phaedra">
  <meta property="og:locale" content="en_US">
  <meta property="og:title" content="${esc(title)}">
  <meta property="og:description" content="${esc(description)}">
  <meta property="og:url" content="${esc(url)}">
  <meta property="og:image" content="${card}">
  <meta property="og:image:type" content="image/png">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta property="og:image:alt" content="${esc(cardAlt)}">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${esc(title)}">
  <meta name="twitter:description" content="${esc(description)}">
  <meta name="twitter:image" content="${card}">
  <meta name="twitter:image:alt" content="${esc(cardAlt)}">
  <script type="application/ld+json">${json}</script>`;
}
