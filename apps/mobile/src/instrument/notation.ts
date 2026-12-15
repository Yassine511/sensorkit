/** Only the notation emitted by the designer. Preserve actual firmware names. */
export function plainSymbols(text: string) {
  return text
    .replace(/\bf_(?:[Cc]\b|\{[Cc]\})/g, 'fc')
    .replace(/\bf_0\b/g, 'f0')
    .replace(/\b([RVITP])_([a-zA-Z0-9]+)/g, '$1$2')
    .replace(/\b([A-Za-z])_\{([^{}]+)\}/g, '$1$2');
}

const powers: Record<string, string> = { '2': '²', '3': '³', '4': '⁴', '6': '⁶', '8': '⁸' };

export function formulaLines(text: string) {
  // Reduce the innermost group first, so fractions in roots work too.
  let line = plainSymbols(text)
    .replace(/\\sum_\{i=(\d+)\}\^\{(\d+)\}/g, '× Σ(i = $1…$2)')
    .replace(/\\sum/g, 'Σ');
  for (let depth = 0; depth < 12 && line.includes('{'); depth++) {
    const before = line;
    line = line
      .replace(/_\{([^{}]+)\}/g, (_, sub) => (sub.includes('=') ? '(' + sub + ')' : sub))
      .replace(/\^\{([^{}]+)\}/g, (_, power) => powers[power] ?? '^(' + power + ')')
      .replace(/\\sqrt\{([^{}]+)\}/g, '√($1)')
      .replace(/\\frac\{([^{}]+)\}\{([^{}]+)\}/g, (_, n, d) => {
        const group = (s: string) => (/[+\-−·×÷]/.test(s) ? '(' + s + ')' : s);
        return group(n) + ' ÷ ' + group(d);
      });
    if (line === before) break;
  }
  return line.replace(/\s*·\s*/g, ' × ').split(/;\s*|\s*→\s*/);
}
