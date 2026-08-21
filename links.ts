/**
 * Links report: top externally linked pages, top linking sites, top linking
 * text, and top internally linked pages. UI-only data (no official API).
 */
import { cli, Strategy } from '@jackwener/opencli/registry';
import { CommandExecutionError } from '@jackwener/opencli/errors';
import { evalInPage, gotoAndWait, resolveProperty } from './_common.js';

cli({
  site: 'gsc',
  name: 'links',
  access: 'read',
  description: 'Links report: external/internal top pages, linking sites, anchor text',
  example: 'opencli gsc links --section sites',
  domain: 'search.google.com',
  strategy: Strategy.COOKIE,
  navigateBefore: 'https://search.google.com/search-console',
  args: [
    { name: 'property', help: 'Property (resource id or substring); default when only one exists' },
    { name: 'section', default: 'all', choices: ['all', 'external', 'internal', 'sites', 'text'], help: 'Which section to return' },
    { name: 'limit', type: 'int', default: 25, help: 'Max rows per section' },
  ],
  func: async (page, kwargs) => {
    const property = await resolveProperty(page, kwargs);
    const section = String(kwargs.section);
    const limit = Number(kwargs.limit) || 25;

    const url = `https://search.google.com/search-console/links?resource_id=${encodeURIComponent(property)}`;
    await gotoAndWait(
      page,
      url,
      `[...document.querySelectorAll('table')].filter((t) => t.offsetParent && t.rows.length > 1).length >= 2`
    );

    const tables = await evalInPage<{ heading: string | null; headers: string[]; rows: string[][] }[]>(
      page,
      `return __gscDomTables(${limit});`
    );

    // The links page renders four tables in fixed order: external top linked
    // pages, top linking sites, top linking text, internal top linked pages.
    // Headings are not reliably reachable from the table DOM, so classify by
    // position among the non-empty tables.
    const ORDER = ['external', 'sites', 'text', 'internal'];
    const withRows = tables.filter((t) => t.rows.length);
    const out: Record<string, unknown>[] = [];
    withRows.forEach((t, i) => {
      const kind = ORDER[i] ?? `table${i}`;
      if (section !== 'all' && kind !== section) return;
      for (const r of t.rows.slice(0, limit)) {
        const count = r.length > 1 ? r[r.length - 1] : '';
        out.push({ section: kind, key: r[0], count });
      }
    });
    if (!out.length) throw new CommandExecutionError(`No link data for section "${section}".`);
    return out;
  },
});
