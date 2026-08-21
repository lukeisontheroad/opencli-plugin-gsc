/**
 * Submitted sitemaps with status and discovered-page counts.
 */
import { cli, Strategy } from '@jackwener/opencli/registry';
import { EmptyResultError } from '@jackwener/opencli/errors';
import { evalInPage, gotoAndWait, resolveProperty } from './_common.js';

cli({
  site: 'gsc',
  name: 'sitemaps',
  access: 'read',
  description: 'List submitted sitemaps: status, last read, discovered pages',
  domain: 'search.google.com',
  strategy: Strategy.COOKIE,
  navigateBefore: 'https://search.google.com/search-console',
  args: [
    { name: 'property', help: 'Property (resource id or substring); default when only one exists' },
  ],
  func: async (page, kwargs) => {
    const property = await resolveProperty(page, kwargs);
    const url = `https://search.google.com/search-console/sitemaps?resource_id=${encodeURIComponent(property)}`;
    await gotoAndWait(
      page,
      url,
      `[...document.querySelectorAll('table')].some((t) => t.offsetParent && t.rows.length > 0)`
    );

    const tables = await evalInPage<{ heading: string | null; headers: string[]; rows: string[][] }[]>(
      page,
      `return __gscDomTables(200);`
    );
    const table = tables.find((t) => t.rows.length) || tables[0];
    if (!table || !table.rows.length) throw new EmptyResultError('No sitemaps submitted for this property.');

    const keys = table.headers.map((h) => h.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, ''));
    // Drop cells whose column has no header and no value (trailing action cells).
    return table.rows.map((r) =>
      Object.fromEntries(r.map((c, i) => [keys[i] || `col${i}`, c]).filter(([, v], i) => keys[i] || v))
    );
  },
});
