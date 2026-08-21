/**
 * List all Search Console properties the logged-in account can access.
 */
import { cli, Strategy } from '@jackwener/opencli/registry';
import { listProperties } from './_common.js';

cli({
  site: 'gsc',
  name: 'sites',
  access: 'read',
  description: 'List your Search Console properties',
  domain: 'search.google.com',
  strategy: Strategy.COOKIE,
  navigateBefore: 'https://search.google.com/search-console',
  args: [],
  columns: ['property', 'name'],
  func: async (page) => listProperties(page),
});
