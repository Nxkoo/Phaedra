import { writeFileSync } from 'node:fs';
import { openApiDocument } from '../../http/openapi.ts';
import { success } from '../output.ts';
import type { Command } from '../program.ts';

export const openapi: Command = {
  name: 'openapi',
  summary: 'Print the OpenAPI 3.1 document (served live at /openapi.json)',
  description: 'Useful for generating clients or importing into API tools without a running gateway.',
  flags: [{ name: 'out', short: 'o', value: '<file>', description: 'Write to a file instead of stdout' }],
  examples: ['phaedra openapi --out openapi.json'],
  async run({ flags }) {
    const text = JSON.stringify(openApiDocument(), null, 2) + '\n';
    if (typeof flags.out === 'string') {
      writeFileSync(flags.out, text);
      console.error(success('Wrote ' + flags.out));
    } else process.stdout.write(text);
  },
};
