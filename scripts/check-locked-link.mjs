// The link https://twistyyb.github.io/itty-cleanimatics/#arms was submitted on the course form.
// The build fails, and so nothing is published, if that address or its section would break.
import { readFileSync } from 'node:fs';
import config from '../astro.config.mjs';

const html = readFileSync(new URL('../dist/index.html', import.meta.url), 'utf8');
const problems = [];
if (config.base !== '/itty-cleanimatics') problems.push(`base is "${config.base}", must be "/itty-cleanimatics"`);
if (config.site !== 'https://twistyyb.github.io') problems.push(`site is "${config.site}", must be "https://twistyyb.github.io"`);
if (!/<section[^>]*\sid="arms"/.test(html)) problems.push('the page has no section with id="arms"');
if (problems.length) {
  console.error(`Submitted link would break:\n- ${problems.join('\n- ')}`);
  process.exit(1);
}
