import { describe, it, expect } from 'vitest';
/**
 * Property-style round-trip tests: parse(stringify(x)) deep-equals x for
 * generated objects with tricky strings. A fixed seed range keeps runs
 * deterministic; a failure message names the seed.
 */

import { iniParser } from '../parsers/ini.js';
import { envParser } from '../parsers/env.js';
import { jsonParser } from '../parsers/json.js';
import { yamlParser } from '../parsers/yaml.js';
import { tomlParser } from '../parsers/toml.js';

type Random = () => number;

/** mulberry32: small deterministic PRNG. */
function random(seed: number): Random {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const PIECES = [
  ';',
  '#',
  '"',
  "'",
  '=',
  ' ',
  '  ',
  '\t',
  '\n',
  '\\',
  '$',
  '$HOME',
  '${X}',
  '${X:-d}',
  ' # c',
  ' ; c',
  ':',
  ': ',
  '- ',
  '[',
  ']',
  '{',
  '}',
  ',',
  '&',
  '*',
  '!',
  '|',
  '>',
  '%',
  '@',
  '`',
  'a',
  'x y',
  'ü',
  'Ω',
  '日本',
  '😀',
  ' ',
  'true',
  'null',
  '~',
  '0x1',
  '1e3',
  '.5',
];

/** Strings the INI and .env parsers coerce to numbers/booleans by design. */
const COERCIBLE = /^\s*(-?\d+|-?\d*\.\d+|true|false|yes|no|on|off)\s*$/i;

function text(rand: Random, allow: (piece: string) => boolean): string {
  let result = '';
  const count = Math.floor(rand() * 7);
  for (let i = 0; i < count; i++) {
    const piece = PIECES[Math.floor(rand() * PIECES.length)]!;
    if (allow(piece)) result += piece;
  }
  return result;
}

function scalar(rand: Random, allow: (piece: string) => boolean, arrays: boolean): unknown {
  const kind = rand();
  if (kind < 0.55) {
    const value = text(rand, allow);
    return COERCIBLE.test(value) ? `${value}z` : value;
  }
  if (kind < 0.65) return Math.floor(rand() * 2e6) - 1e6;
  if (kind < 0.75) return Math.round(rand() * 1e4) / 100 - 50;
  if (kind < 0.85) return rand() < 0.5;
  if (arrays) return Array.from({ length: Math.floor(rand() * 4) }, () => text(rand, allow));
  return 'plain';
}

function tree(
  rand: Random,
  depth: number,
  leaf: (rand: Random) => unknown,
  key: (rand: Random) => string,
  maxDepth: number
): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  const count = Math.floor(rand() * 5);
  for (let i = 0; i < count; i++) {
    const name = `${key(rand)}${i}`;
    result[name] =
      depth < maxDepth && rand() < 0.3 ? tree(rand, depth + 1, leaf, key, maxDepth) : leaf(rand);
  }
  return result;
}

function checkRoundTrip(
  parse: (content: string) => unknown,
  stringify: (data: unknown) => string,
  generate: (rand: Random) => Record<string, unknown>
): void {
  for (let seed = 1; seed <= 500; seed++) {
    const data = generate(random(seed));
    const serialized = stringify(data);
    expect(parse(serialized), `seed ${seed}: ${JSON.stringify(serialized)}`).toEqual(data);
  }
}

const anything = (): boolean => true;
const sectionKey = (rand: Random): string =>
  `k${text(rand, (piece) => /^[a-züΩ日本😀-]+$/u.test(piece))}`;

describe('parse(stringify(x)) round-trip', () => {
  it('INI: nested sections, comment characters, quotes, padding and unicode', () => {
    // INI has no representation for arrays or for newlines inside a value.
    const allow = (piece: string): boolean => !piece.includes('\n') && piece !== ' ';
    checkRoundTrip(
      (content) => iniParser.parse(content, 'config.ini'),
      (data) => iniParser.stringify(data),
      (rand) => tree(rand, 0, (r) => scalar(r, allow, false), sectionKey, 3)
    );
  });

  it('.env: flat keys with quotes, $ references, backslashes, newlines and padding', () => {
    checkRoundTrip(
      (content) => envParser.parse(content, '.env', { HOME: '/home/user', X: 'x' }),
      (data) => envParser.stringify(data),
      (rand) => {
        const result: Record<string, unknown> = {};
        const count = Math.floor(rand() * 6);
        for (let i = 0; i < count; i++) result[`KEY_${i}`] = scalar(rand, anything, false);
        return result;
      }
    );
  });

  it('JSON, YAML and TOML: nested objects, arrays and arbitrary keys', () => {
    const generate = (rand: Random): Record<string, unknown> =>
      tree(
        rand,
        0,
        (r) => scalar(r, anything, true),
        (r) => text(r, anything),
        3
      );
    checkRoundTrip(
      (content) => jsonParser.parse(content, 'config.json'),
      (data) => jsonParser.stringify(data),
      generate
    );
    checkRoundTrip(
      (content) => yamlParser.parse(content, 'config.yaml'),
      (data) => yamlParser.stringify(data),
      generate
    );
    checkRoundTrip(
      (content) => tomlParser.parse(content, 'config.toml'),
      (data) => tomlParser.stringify(data),
      generate
    );
  });
});
