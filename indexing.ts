/**
 * Page indexing (coverage) summary: indexed/not-indexed totals plus the
 * "Why pages aren't indexed" reason table.
 *
 * Totals come from the server-rendered daily series; the reason table is
 * localized client-side, so it is read from the rendered DOM.
 */
import { cli, Strategy } from '@jackwener/opencli/registry';
import { CommandExecutionError } from '@jackwener/opencli/errors';
import { evalInPage, gotoAndWait, isoDate, resolveProperty } from './_common.js';

cli({
  site: 'gsc',
  name: 'indexing',
  access: 'read',
  description: "Page indexing summary: totals and why pages aren't indexed",
  example: 'opencli gsc indexing',
  domain: 'search.google.com',
  strategy: Strategy.COOKIE,
  navigateBefore: 'https://search.google.com/search-console',
  args: [
    { name: 'property', help: 'Property (resource id or substring); default when only one exists' },
  ],
  columns: ['reason', 'source', 'validation', 'pages'],
  func: async (page, kwargs) => {
    const property = await resolveProperty(page, kwargs);
    const url = `https://search.google.com/search-console/index?resource_id=${encodeURIComponent(property)}`;
    await gotoAndWait(page, url, `document.querySelectorAll('table tr').length > 1`);

    const data = await evalInPage<{
      series: { ts: number; values: (number | null)[] }[] | null;
      tables: { heading: string | null; headers: string[]; rows: string[][] }[];
    }>(
      page,
      `const ds = __gscParseDs(document.documentElement.innerHTML);
       return { series: __gscDailySeries(ds, 3), tables: __gscDomTables(100) };`
    );

    const reasonTable = data.tables.find((t) => (t.headers[0] || '').startsWith('Reason'));
    if (!reasonTable) throw new CommandExecutionError('Reason table not found on the Page indexing report.');

    const rows: Record<string, unknown>[] = reasonTable.rows.map((r) => ({
      reason: r[0],
      source: r[1],
      validation: r[2],
      pages: Number(r[r.length - 1]) || r[r.length - 1],
    }));

    if (data.series?.length) {
      const last = data.series[data.series.length - 1];
      rows.unshift(
        { reason: '(total not indexed)', source: '', validation: `as of ${isoDate(last.ts)}`, pages: last.values[0] ?? 0 },
        { reason: '(total indexed)', source: '', validation: `as of ${isoDate(last.ts)}`, pages: last.values[1] ?? 0 }
      );
    }
    return rows;
  },
});
