/**
 * Search performance (clicks / impressions / CTR / position) broken down by
 * query, page, country, device, search appearance, or date.
 *
 * Data source: the report page's server-rendered ds blocks, fetched with the
 * session cookies — no UI interaction needed.
 */
import { cli, Strategy } from '@jackwener/opencli/registry';
import { CommandExecutionError } from '@jackwener/opencli/errors';
import { evalInPage, isoDate, pctOrNull, resolveProperty, round2 } from './_common.js';

const BREAKDOWNS: Record<string, { param: string | null; label: string }> = {
  query: { param: 'query', label: 'QUERIES' },
  page: { param: 'page', label: 'PAGES' },
  country: { param: 'country', label: 'COUNTRIES' },
  device: { param: 'device', label: 'DEVICES' },
  appearance: { param: 'search_appearance', label: 'SEARCH_APPEARANCE' },
};

cli({
  site: 'gsc',
  name: 'performance',
  access: 'read',
  description: 'Search performance: clicks, impressions, CTR, position',
  example: 'opencli gsc performance --by query --days 28',
  domain: 'search.google.com',
  strategy: Strategy.COOKIE,
  navigateBefore: 'https://search.google.com/search-console',
  args: [
    { name: 'property', help: 'Property (resource id or substring); default when only one exists' },
    { name: 'by', default: 'query', choices: ['query', 'page', 'country', 'device', 'appearance', 'date'], help: 'Dimension to break down by' },
    { name: 'days', type: 'int', default: 90, help: 'Look-back window in days' },
    { name: 'type', default: 'web', choices: ['web', 'image', 'video', 'news', 'discover', 'googlenews'], help: 'Search type' },
    { name: 'limit', type: 'int', default: 50, help: 'Max rows' },
  ],
  columns: ['key', 'clicks', 'impressions', 'ctr_pct', 'position'],
  func: async (page, kwargs) => {
    const property = await resolveProperty(page, kwargs);
    const by = String(kwargs.by);
    const days = Number(kwargs.days) || 90;
    const type = String(kwargs.type);
    const limit = Number(kwargs.limit) || 50;

    const params = new URLSearchParams({ resource_id: property, num_of_days: String(days) });
    if (type !== 'web') params.set('search_type', type);
    const breakdown = BREAKDOWNS[by];
    if (breakdown?.param) params.set('breakdown', breakdown.param);
    const path = `/search-console/performance/search-analytics?${params.toString()}`;

    if (by === 'date') {
      const series = await evalInPage<{ ts: number; values: (number | null)[] }[] | null>(
        page,
        `const r = await __gscFetchDs(${JSON.stringify(path)});
         return __gscDailySeries(r.ds, 4);`
      );
      if (!series) throw new CommandExecutionError('Could not locate the daily series in the report page.');
      return series.map((d) => ({
        key: isoDate(d.ts),
        clicks: d.values[0] ?? 0,
        impressions: d.values[1] ?? 0,
        ctr_pct: pctOrNull(d.values[2]),
        position: round2(d.values[3]),
      }));
    }

    const rows = await evalInPage<
      { key: string | null; clicks: number | null; impressions: number | null; ctr: number | null; position: number | null }[] | null
    >(
      page,
      `const r = await __gscFetchDs(${JSON.stringify(path)});
       const t = __gscFindTable(r.ds, ${JSON.stringify(breakdown.label)});
       return t ? __gscDecodeRows(t) : null;`
    );
    if (!rows) {
      throw new CommandExecutionError(
        `Could not locate the ${breakdown.label} table — the property may have no data for this window.`
      );
    }
    const DEVICE_NAMES: Record<string, string> = { '1': 'desktop', '2': 'mobile', '3': 'tablet' };
    return rows.slice(0, limit).map((r) => ({
      key:
        by === 'device'
          ? DEVICE_NAMES[String(r.key)] ?? r.key
          : by === 'appearance' && /^\d+$/.test(String(r.key))
            ? `appearance:${r.key}`
            : r.key,
      clicks: r.clicks ?? 0,
      impressions: r.impressions ?? 0,
      ctr_pct: pctOrNull(r.ctr),
      position: round2(r.position),
    }));
  },
});
