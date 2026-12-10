/** Terminal styling that degrades to plain text for pipes, NO_COLOR and --no-color. */
let colorEnabled = !process.env.NO_COLOR && process.stdout.isTTY === true;

export function setColor(enabled: boolean) {
  colorEnabled = enabled;
}

const paint = (code: number) => (text: string) => (colorEnabled ? `\x1b[${code}m${text}\x1b[0m` : text);
export const bold = paint(1);
export const dim = paint(2);
export const red = paint(31);
export const green = paint(32);
export const yellow = paint(33);
export const cyan = paint(36);

export const success = (text: string) => green('✓') + ' ' + text;
export const warning = (text: string) => yellow('!') + ' ' + text;
export const failure = (text: string) => red('✗') + ' ' + text;

const visible = (text: string) => text.replace(/\x1b\[\d+m/g, '').length;

/** Left-aligned columns; the header row is dimmed. */
export function table(header: string[], rows: string[][]): string {
  const all = [header.map(dim), ...rows];
  const widths = header.map((_, i) => Math.max(...all.map((row) => visible(row[i] ?? ''))));
  return all
    .map((row) =>
      row
        .map((cell, i) => (i === row.length - 1 ? cell : cell + ' '.repeat(widths[i] - visible(cell))))
        .join('  ')
        .trimEnd(),
    )
    .join('\n');
}

export const printJSON = (value: unknown) => console.log(JSON.stringify(value, null, 2));
