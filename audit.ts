/**
 * One-shot site health audit for AI agents: indexing problems, sitemap
 * status, and Core Web Vitals in a single JSON-friendly result.
 */
import { cli, Strategy } from '@jackwener/opencli/registry';
import { evalInPage, gotoAndWait, isoDate, resolveProperty } from './_common.js';

cli({
  site: 'gsc',
  name: 'audit',
  access: 'read',
  description: 'Site health audit: indexing issues, sitemaps, Core Web Vitals in one call',
  example: 'opencli gsc audit -f json',
  domain: 'search.google.com',
  strategy: Strategy.COOKIE,
  navigateBefore: 'https://search.google.com/search-console',
  defaultFormat: 'json',
  args: [
    { name: 'property', help: 'Property (resource id or substring); default when only one exists' },
  ],
  func: async (page, kwargs) => {
    const property = await resolveProperty(page, kwargs);
    const rid = encodeURIComponent(property);
    const findings: Record<string, unknown> = { property };

    // Indexing: totals + reasons (DOM) — the core error source.
    await gotoAndWait(
      page,
      `https://search.google.com/search-console/index?resource_id=${rid}`,
      `document.querySelectorAll('table tr').length > 1`
    );
    const indexing = await evalInPage<{
      series: { ts: number; values: (number | null)[] }[] | null;
      tables: { heading: string | null; headers: string[]; rows: string[][] }[];
    }>(
      page,
      `const ds = __gscParseDs(document.documentElement.innerHTML);
       return { series: __gscDailySeries(ds, 3), tables: __gscDomTables(50) };`
    );
    const last = indexing.series?.[indexing.series.length - 1];
    const reasonTable = indexing.tables.find((t) => (t.headers[0] || '').startsWith('Reason'));
    findings.indexing = {
      as_of: last ? isoDate(last.ts) : null,
      not_indexed: last?.values[0] ?? null,
      indexed: last?.values[1] ?? null,
      reasons: (reasonTable?.rows ?? []).map((r) => ({
        reason: r[0],
        source: r[1],
        validation: r[2],
        pages: Number(r[r.length - 1]) || r[r.length - 1],
      })),
    };

    // Sitemaps: any status other than "Success" is a finding.
    await gotoAndWait(
      page,
      `https://search.google.com/search-console/sitemaps?resource_id=${rid}`,
      `[...document.querySelectorAll('table')].some((t) => t.offsetParent && t.rows.length > 0)`
    );
    const sitemapTables = await evalInPage<{ heading: string | null; headers: string[]; rows: string[][] }[]>(
      page,
      `await __gscSleep(800); return __gscDomTables(100);`
    );
    const sitemapTable = sitemapTables.find((t) => t.rows.length);
    const smKeys = (sitemapTable?.headers ?? []).map(
      (h) => h.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '')
    );
    findings.sitemaps = (sitemapTable?.rows ?? []).map((r) =>
      Object.fromEntries(r.map((c, i) => [smKeys[i] || `col${i}`, c]).filter(([, v], i) => smKeys[i] || v))
    );

    // Core Web Vitals summary.
    await gotoAndWait(
      page,
      `https://search.google.com/search-console/core-web-vitals?resource_id=${rid}`,
      `document.body && document.body.innerText.includes('Core Web Vitals')`
    );
    const cwvText = await evalInPage<string>(
      page,
      `await __gscSleep(1500); return document.body.innerText.replace(/\\s+/g, ' ');`
    );
    const cwv: Record<string, unknown> = {};
    for (const device of ['Mobile', 'Desktop']) {
      const seg = cwvText.split(new RegExp(`\\b${device}\\b`)).slice(1).join(' ').slice(0, 400);
      const noData = /No data|Not enough (usage )?data/i.test(seg.slice(0, 120));
      cwv[device.toLowerCase()] = noData
        ? { status: 'not enough data' }
        : {
            poor: Number((seg.match(/(\d[\d,]*)\s+poor/i)?.[1] ?? '0').replace(/,/g, '')),
            needs_improvement: Number((seg.match(/(\d[\d,]*)\s+(?:URLs? )?need improvement/i)?.[1] ?? '0').replace(/,/g, '')),
            good: Number((seg.match(/(\d[\d,]*)\s+good/i)?.[1] ?? '0').replace(/,/g, '')),
          };
    }
    findings.core_web_vitals = cwv;

    return [findings];
  },
});
