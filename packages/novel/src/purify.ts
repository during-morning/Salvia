import rules from './jinghua.json' with { type: 'json' };

// Snapshot of https://raw.githubusercontent.com/shidahuilang/shuyuan-bak/main/jinghua.json
// The supplied Legado expressions use Java's inline flags and horizontal whitespace class.
export function compilePattern(pattern: string) {
  const flags = new Set(['g']);
  const body = pattern.replace(/\(\?([ims]+)\)/g, (_, letters: string) => {
    for (const letter of letters) flags.add(letter);
    return '';
  });
  let inClass = false;
  const translated = body.replace(/\\.|[\[\]]/g, (token) => {
    if (token === '[') inClass = true;
    if (token === ']') inClass = false;
    // Legado's Android engine treats CJK text as words. JS \w alone would remove
    // whole Chinese paragraphs as punctuation in rules 8 and 18.
    const word = '\\w\\u3040-\\u30ff\\u3400-\\u9fff\\uac00-\\ud7af\\uf900-\\ufaff\\uff10-\\uff19\\uff21-\\uff3a\\uff41-\\uff5a';
    if (token === '\\w') return inClass ? word : '[' + word + ']';
    if (token === '\\W' && !inClass) return '[^' + word + ']';
    if (token !== '\\h') return token;
    const space = '\\t \\u00a0\\u1680\\u180e\\u2000-\\u200a\\u202f\\u205f\\u3000';
    return inClass ? space : '[' + space + ']';
  });
  return new RegExp(translated, [...flags].join(''));
}

const compiled = rules.filter((rule) => rule.isEnabled && !rule.scope).sort((a, b) => a.order - b.order)
  .map((rule) => ({ match: rule.isRegex ? compilePattern(rule.pattern) : rule.pattern, replace: rule.replacement }));

export const activeRules = compiled.length;

/** Only used on export, never on disk cache. The original chapter remains available. */
export function purify(text: string): string {
  let out = text;
  for (const rule of compiled) out = out.replaceAll(rule.match, rule.replace);
  return out.trim() || text;
}
