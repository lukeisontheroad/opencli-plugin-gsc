/**
 * URL Inspection: index verdict, coverage, canonical and enhancement status
 * for a single URL. The inspection id in the result URL is an opaque token,
 * so the command drives the UI search box and reads the rendered result.
 */
import { cli, Strategy } from '@jackwener/opencli/registry';
import { ArgumentError, CommandExecutionError } from '@jackwener/opencli/errors';
import { evalInPage, gotoAndWait, resolveProperty } from './_common.js';

cli({
  site: 'gsc',
  name: 'inspect',
  access: 'read',
  description: 'Inspect one URL: index verdict, coverage, canonical, enhancements',
  example: 'opencli gsc inspect https://example.com/page',
  domain: 'search.google.com',
  strategy: Strategy.COOKIE,
  navigateBefore: 'https://search.google.com/search-console',
  siteSession: 'persistent',
  args: [
    { name: 'url', positional: true, required: true, help: 'Fully qualified URL inside the property' },
    { name: 'property', help: 'Property (resource id or substring); default when only one exists' },
  ],
  func: async (page, kwargs) => {
    const target = String(kwargs.url);
    if (!/^https?:\/\//.test(target)) throw new ArgumentError('URL must start with http(s)://');
    const property = await resolveProperty(page, kwargs);

    const home = `https://search.google.com/search-console/index?resource_id=${encodeURIComponent(property)}`;
    await gotoAndWait(page, home, `!!document.querySelector('input')`);

    const submitted = await evalInPage<boolean>(
      page,
      `const input = [...document.querySelectorAll('input')].find((i) =>
         ((i.getAttribute('aria-label') || '') + (i.placeholder || '')).toLowerCase().includes('inspect')
       );
       if (!input) return false;
       input.focus();
       const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
       setter.call(input, ${JSON.stringify(target)});
       input.dispatchEvent(new Event('input', { bubbles: true }));
       await __gscSleep(800);
       const opts = { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true, composed: true };
       input.dispatchEvent(new KeyboardEvent('keydown', opts));
       input.dispatchEvent(new KeyboardEvent('keypress', opts));
       input.dispatchEvent(new KeyboardEvent('keyup', opts));
       return true;`
    );
    if (!submitted) throw new CommandExecutionError('Could not find the URL inspection search box.');

    const text = await evalInPage<string | null>(
      page,
      `const deadline = Date.now() + 45000;
       while (Date.now() < deadline) {
         if (location.pathname.includes('/inspect')) {
           const t = document.body.innerText.replace(/\\s+/g, ' ');
           if (/URL is (on|not on) Google/.test(t)) return t;
         }
         await __gscSleep(500);
       }
       return null;`
    );
    if (!text) {
      throw new CommandExecutionError(
        'Inspection did not finish in time — the URL may not belong to this property, or the UI changed.'
      );
    }

    const start = text.indexOf('URL Inspection');
    const report = start >= 0 ? text.slice(start) : text;
    const verdict = report.match(/URL is (?:on|not on) Google(?:[^.]*)?/)?.[0] ?? 'unknown';
    const section = (name: string): string => {
      const m = report.match(new RegExp(`${name}\\s+(.{0,120}?)(?=\\s+[A-Z][a-z]+ [a-z]+|$)`));
      return m ? m[1].trim() : '';
    };
    return [
      {
        url: target,
        verdict,
        page_indexing: section('Page indexing'),
        https: section('HTTPS'),
        raw: report.slice(0, 1200),
      },
    ];
  },
});
