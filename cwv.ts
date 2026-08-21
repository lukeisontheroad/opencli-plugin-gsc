/**
 * Core Web Vitals report: URL counts by status (poor / needs improvement /
 * good) for mobile and desktop, plus any issue tables.
 */
import { cli, Strategy } from '@jackwener/opencli/registry';
import { EmptyResultError } from '@jackwener/opencli/errors';
import { evalInPage, gotoAndWait, resolveProperty } from './_common.js';

cli({
  site: 'gsc',
  name: 'cwv',
  access: 'read',
  description: 'Core Web Vitals: URL counts by status for mobile and desktop',
  domain: 'search.google.com',
  strategy: Strategy.COOKIE,
  navigateBefore: 'https://search.google.com/search-console',
  args: [
    { name: 'property', help: 'Property (resource id or substring); default when only one exists' },
  ],
  func: async (page, kwargs) => {
    const property = await resolveProperty(page, kwargs);
    const url = `https://search.google.com/search-console/core-web-vitals?resource_id=${encodeURIComponent(property)}`;
    await gotoAndWait(page, url, `document.body && document.body.innerText.includes('Core Web Vitals')`);

    const data = await evalInPage<{ text: string; tables: { heading: string | null; headers: string[]; rows: string[][] }[] }>(
      page,
      `await __gscSleep(1500);
       return { text: document.body.innerText.replace(/\\s+/g, ' '), tables: __gscDomTables(50) };`
    );

    const out: Record<string, unknown>[] = [];
    // Summary cards: "Mobile ... N poor URLs, N URLs need improvement, N good URLs"
    for (const device of ['Mobile', 'Desktop']) {
      const seg = data.text.split(new RegExp(`\\b${device}\\b`)).slice(1).join(' ').slice(0, 400);
      const poor = seg.match(/(\d[\d,]*)\s+poor/i);
      const ni = seg.match(/(\d[\d,]*)\s+(?:URLs? )?need improvement/i);
      const good = seg.match(/(\d[\d,]*)\s+good/i);
      const noData = /No data|Not enough (usage )?data/i.test(seg.slice(0, 120));
      out.push({
        device: device.toLowerCase(),
        poor: poor ? Number(poor[1].replace(/,/g, '')) : noData ? null : 0,
        needs_improvement: ni ? Number(ni[1].replace(/,/g, '')) : noData ? null : 0,
        good: good ? Number(good[1].replace(/,/g, '')) : noData ? null : 0,
        note: noData ? 'not enough data' : '',
      });
    }
    for (const t of data.tables) {
      for (const r of t.rows) {
        out.push({ device: t.heading ?? 'issue', poor: r[r.length - 1], needs_improvement: '', good: '', note: r[0] });
      }
    }
    if (!out.length) throw new EmptyResultError('No Core Web Vitals data for this property.');
    return out;
  },
});
