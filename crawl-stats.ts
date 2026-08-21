/**
 * Crawl stats (Settings → Crawl stats): request totals, host status, and
 * breakdown tables (by response, purpose, file type, Googlebot type).
 * UI-only data; requires owner permission on the property.
 */
import { cli, Strategy } from '@jackwener/opencli/registry';
import { EmptyResultError } from '@jackwener/opencli/errors';
import { evalInPage, gotoAndWait, resolveProperty } from './_common.js';

cli({
  site: 'gsc',
  name: 'crawl-stats',
  access: 'read',
  description: 'Crawl stats: totals and breakdowns by response, file type, purpose, bot',
  domain: 'search.google.com',
  strategy: Strategy.COOKIE,
  navigateBefore: 'https://search.google.com/search-console',
  args: [
    { name: 'property', help: 'Property (resource id or substring); default when only one exists' },
  ],
  columns: ['section', 'key', 'value', 'share'],
  func: async (page, kwargs) => {
    const property = await resolveProperty(page, kwargs);
    const url = `https://search.google.com/search-console/settings/crawl-stats?resource_id=${encodeURIComponent(property)}`;
    await gotoAndWait(
      page,
      url,
      `[...document.querySelectorAll('table')].some((t) => t.offsetParent && t.rows.length > 1)`
    );

    const data = await evalInPage<{ text: string; tables: { heading: string | null; headers: string[]; rows: string[][] }[] }>(
      page,
      `await __gscSleep(1000);
       return { text: document.body.innerText.replace(/\\s+/g, ' '), tables: __gscDomTables(50) };`
    );

    const out: Record<string, unknown>[] = [];
    const total = (re: RegExp) => data.text.match(re)?.[1] ?? '';
    out.push(
      { section: 'totals', key: 'total crawl requests', value: total(/Total crawl requests\s+([\d,.]+[KM]?)/i), share: '' },
      { section: 'totals', key: 'total download size (bytes)', value: total(/Total download size \(Bytes\)\s+([\d,.]+[KMG]?)/i), share: '' },
      { section: 'totals', key: 'avg response time (ms)', value: total(/Average response time \(ms\)\s+([\d,.]+)/i), share: '' }
    );
    const host = data.text.match(/Host status\s+(.{0,80}?)(?=\s+Crawl requests breakdown|$)/i);
    if (host) out.push({ section: 'host', key: 'host status', value: host[1].trim(), share: '' });

    // Four breakdown tables in fixed page order.
    const ORDER = ['by response', 'by purpose', 'by file type', 'by googlebot type'];
    const withRows = data.tables.filter((t) => t.rows.length);
    withRows.forEach((t, i) => {
      for (const r of t.rows) {
        if (r.length < 2) continue;
        out.push({ section: ORDER[i] ?? `breakdown ${i}`, key: r[0], value: '', share: r[1] });
      }
    });

    if (!out.some((r) => r.value || r.share)) {
      throw new EmptyResultError(
        'No crawl stats found — note this report needs owner permission on the property.'
      );
    }
    return out;
  },
});
