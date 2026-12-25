import { describe, expect, it } from 'vitest';
import { activeRules, compilePattern, purify } from '../src/purify.ts';
import preset from '../src/presets.json' with { type: 'json' };
import rules from '../src/jinghua.json' with { type: 'json' };
import { builtinSources } from '../src/source.ts';

describe('novel source pack', () => {
  it('keeps the four complete feeds separate from the checked built-in subset', () => {
    expect(preset.map((p) => p.id)).toEqual(['good', 'xiu2', 'yiove', 'yck']);
    const builtins = builtinSources().filter((s) => s.bookSourceGroup?.startsWith('Salvia ·'));
    expect(builtins.length).toBeGreaterThan(0);
    expect(builtins.every((s) => s.ruleSearch?.name && s.ruleToc?.chapterList && s.ruleContent?.content)).toBe(true);
    expect(JSON.stringify(builtins)).not.toMatch(/@js:|<js>|"jsLib"/i);
  });
  it('compiles all expressions and respects disabled rules', () => {
    for (const r of rules) expect(compilePattern(r.pattern)).toBeInstanceOf(RegExp);
    expect(activeRules).toBe(24);
  });
  it('keeps CJK prose and normalizes spacing and dots', () => {
    expect(purify('这是第一章。\n  这是第二行.....\n这里是第三行……')).toBe('这是第一章。\n这是第二行……\n这里是第三行……');
  });
});
