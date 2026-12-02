import { describe, it, expect, afterEach } from 'vitest';
/**
 * Tests for parsers/yaml.ts
 */

import yamlParserDefault, { yamlParser } from '../parsers/yaml.js';
import { ParseError } from '../errors.js';

const parse = (src: string): any => yamlParser.parse(src, 'test.yaml');

/** Parses `src`, expecting a ParseError, and returns it. */
function parseError(src: string): ParseError {
  try {
    parse(src);
  } catch (error) {
    expect(error).toBeInstanceOf(ParseError);
    return error as ParseError;
  }
  throw new Error(`expected a ParseError for ${JSON.stringify(src)}`);
}

const roundTrip = (data: unknown): unknown => parse(yamlParser.stringify(data));

const U2028 = String.fromCharCode(0x2028);
const NBSP = String.fromCharCode(0xa0);
const BOM = String.fromCharCode(0xfeff);

describe('yamlParser', () => {
  describe('parser interface', () => {
    it('exposes format, extensions and priority', () => {
      expect(yamlParser.format).toBe('yaml');
      expect(yamlParser.extensions).toEqual(['.yaml', '.yml']);
      expect(typeof yamlParser.priority).toBe('number');
    });

    it('default export is the same parser', () => {
      expect(yamlParserDefault).toBe(yamlParser);
    });
  });

  describe('block mappings', () => {
    it('parses sibling keys into one object (regression)', () => {
      expect(parse('port: 3000\ndb:\n  host: x\n')).toEqual({ port: 3000, db: { host: 'x' } });
    });

    it('parses deeply nested mappings', () => {
      const src = 'a:\n  b:\n    c:\n      d: 1\n    e: 2\n  f: 3\ng: 4\n';
      expect(parse(src)).toEqual({ a: { b: { c: { d: 1 }, e: 2 }, f: 3 }, g: 4 });
    });

    it('treats a missing value as null', () => {
      expect(parse('key:')).toEqual({ key: null });
      expect(parse('a:\nb: 1\nc:   # comment\n')).toEqual({ a: null, b: 1, c: null });
    });

    it('supports keys containing spaces and quoted keys', () => {
      expect(
        parse("my key: 1\n\"quoted: key\": 2\n'single # key': 3\n\"esc\\\"aped\": 4\n'it''s': 5\n")
      ).toEqual({
        'my key': 1,
        'quoted: key': 2,
        'single # key': 3,
        'esc"aped': 4,
        "it's": 5,
      });
    });

    it('keeps plain keys as their literal text', () => {
      expect(parse('1: a\n~: b\ntrue: c\nnull: d\n0x10: e\n')).toEqual({
        '1': 'a',
        '~': 'b',
        true: 'c',
        null: 'd',
        '0x10': 'e',
      });
    });

    it('allows extra spaces before the colon and tabs after it', () => {
      expect(parse('a   : 1\nb:\t2\n')).toEqual({ a: 1, b: 2 });
    });

    it('accepts values containing colons that are not indicators', () => {
      expect(
        parse('url: http://localhost:3000/path\nimage: nginx:latest\ntime: 12:30\nkey:value: x\n')
      ).toEqual({
        url: 'http://localhost:3000/path',
        image: 'nginx:latest',
        time: '12:30',
        'key:value': 'x',
      });
    });

    it('accepts a root mapping that is indented', () => {
      expect(parse('  a: 1\n  b:\n    c: 2\n')).toEqual({ a: 1, b: { c: 2 } });
    });

    it('ignores blank lines and comments at any indentation', () => {
      const src = '# header\na:\n\n# column-zero comment\n  b: 1\n      # deep comment\n\n  c: 2\n';
      expect(parse(src)).toEqual({ a: { b: 1, c: 2 } });
    });

    it('handles CRLF and CR line endings and a BOM', () => {
      expect(parse('a: 1\r\nb:\r\n  c: 2\r\n')).toEqual({ a: 1, b: { c: 2 } });
      expect(parse('a: 1\rb: 2')).toEqual({ a: 1, b: 2 });
      expect(parse(`${BOM}a: 1\n`)).toEqual({ a: 1 });
    });

    it('handles content without a trailing newline', () => {
      expect(parse('a:\n  b: 1')).toEqual({ a: { b: 1 } });
    });
  });

  describe('block sequences', () => {
    it('parses maps inside sequences (regression)', () => {
      expect(parse('a:\n  - x: 1\n    y: 2\n  - z\n')).toEqual({ a: [{ x: 1, y: 2 }, 'z'] });
    });

    it('parses a root sequence', () => {
      expect(parse('- 1\n- two\n- true\n')).toEqual([1, 'two', true]);
    });

    it('allows sequences at the same indentation as their key', () => {
      expect(parse('a:\n- 1\n- 2\nb:\n- x: 1\n  y: 2\nc: 3\n')).toEqual({
        a: [1, 2],
        b: [{ x: 1, y: 2 }],
        c: 3,
      });
    });

    it('allows same-indent sequences inside compact mappings', () => {
      const src = '- name: a\n  ports:\n  - 80\n  - 443\n  tls: true\n- name: b\n';
      expect(parse(src)).toEqual([{ name: 'a', ports: [80, 443], tls: true }, { name: 'b' }]);
    });

    it('parses compact nested sequences', () => {
      expect(parse('- - a\n  - b\n- - - c\n- d\n')).toEqual([['a', 'b'], [['c']], 'd']);
    });

    it('parses empty entries as null', () => {
      expect(parse('-\n- \n- # comment\n-')).toEqual([null, null, null, null]);
    });

    it('parses entries whose content starts on the next line', () => {
      expect(parse('-\n  a: 1\n  b: 2\n-\n  - x\n-\n  plain\n')).toEqual([
        { a: 1, b: 2 },
        ['x'],
        'plain',
      ]);
    });

    it('supports tabs as separators after the dash', () => {
      expect(parse('-\tvalue\n')).toEqual(['value']);
    });

    it('parses an empty item followed by a dedent', () => {
      expect(parse('- a:\n- b\n')).toEqual([{ a: null }, 'b']);
    });
  });

  describe('flow collections', () => {
    it('parses nested flow collections', () => {
      expect(parse('a: [1, [2, 3], {b: c, d: [e]}]\nf: {}\ng: []\n')).toEqual({
        a: [1, [2, 3], { b: 'c', d: ['e'] }],
        f: {},
        g: [],
      });
    });

    it('parses multi-line flow collections with comments and trailing commas', () => {
      const src =
        'list: [\n  one,   # first\n  two,\n  # standalone\n  three,\n]\nmap: {\n  a: 1,\n  b: 2,\n}\n';
      expect(parse(src)).toEqual({ list: ['one', 'two', 'three'], map: { a: 1, b: 2 } });
    });

    it('parses JSON documents', () => {
      const json =
        '{"name": "app", "port": 8080, "debug": false, "tags": ["a", "b"], "nested": {"x": null, "y": -1.5e2}}';
      expect(parse(json)).toEqual(JSON.parse(json));
      expect(parse('{"a":1,"b":"\\/x"}')).toEqual({ a: 1, b: '/x' });
    });

    it('treats a colon without following space as part of a plain scalar', () => {
      expect(parse('[a:1, http://x.com/a:b]')).toEqual(['a:1', 'http://x.com/a:b']);
      expect(parse('{url: http://x.com:80}')).toEqual({ url: 'http://x.com:80' });
    });

    it('parses single-pair mappings inside flow sequences', () => {
      expect(parse('[a: 1, b, "c": 2, d:]')).toEqual([{ a: 1 }, 'b', { c: 2 }, { d: null }]);
    });

    it('parses mapping entries without values', () => {
      expect(parse('{a, b: , c: 1}')).toEqual({ a: null, b: null, c: 1 });
    });

    it('folds multi-line plain scalars in flow context', () => {
      expect(parse('[a\n  b, c\n, d]')).toEqual(['a b', 'c', 'd']);
    });

    it('supports quoted scalars and plain scalars with spaces', () => {
      expect(parse('[hello world, \'x, y\', "z]"]')).toEqual(['hello world', 'x, y', 'z]']);
    });

    it('rejects malformed flow collections', () => {
      expect(() => parse('a: [1, 2')).toThrow(/unterminated flow collection/);
      expect(() => parse('a: {a: 1 b: 2}')).toThrow(/expected "," or "}"/);
      expect(() => parse('a: [[1] 2]')).toThrow(/expected "," or "]"/);
      expect(() => parse('[,]')).toThrow(/unexpected character ","/);
      expect(() => parse('{[a]: 1}')).toThrow(/complex mapping keys/);
      expect(() => parse('[[a]: 1]')).toThrow(/complex mapping keys/);
      expect(() => parse('{a: 1, a: 2}')).toThrow(/duplicate mapping key "a"/);
      expect(() => parse('[a] extra')).toThrow(/unexpected content "e"/);
      expect(() => parse('[a]#comment')).toThrow(/comment must be separated/);
      expect(() => parse('["a"#comment\n]')).toThrow(/comment must be separated/);
      expect(() => parse('[- a]')).toThrow(/block sequence entries are not allowed/);
    });
  });

  describe('scalar resolution (YAML 1.2 core schema)', () => {
    it.each([
      ['~', null],
      ['null', null],
      ['Null', null],
      ['NULL', null],
      ['true', true],
      ['True', true],
      ['TRUE', true],
      ['false', false],
      ['False', false],
      ['FALSE', false],
      ['0', 0],
      ['42', 42],
      ['-17', -17],
      ['+5', 5],
      ['007', 7],
      ['0x1F', 31],
      ['0xff', 255],
      ['0o17', 15],
      ['1.5', 1.5],
      ['-0.25', -0.25],
      ['.5', 0.5],
      ['1.', 1],
      ['1e3', 1000],
      ['-1.5E-3', -0.0015],
      ['+1.5e+2', 150],
      ['.inf', Infinity],
      ['+.Inf', Infinity],
      ['-.INF', -Infinity],
      ['.nan', NaN],
      ['.NaN', NaN],
      ['.NAN', NaN],
      ['yes', 'yes'],
      ['No', 'No'],
      ['on', 'on'],
      ['off', 'off'],
      ['y', 'y'],
      ['1_000', '1_000'],
      ['0b101', '0b101'],
      ['0x', '0x'],
      ['0o8', '0o8'],
      ['-0x1F', '-0x1F'],
      ['1.2.3', '1.2.3'],
      ['2024-01-01', '2024-01-01'],
      ['nULL', 'nULL'],
      ['tRUE', 'tRUE'],
      ['.inF', '.inF'],
      ['hello world', 'hello world'],
    ])('resolves %p', (raw, expected) => {
      expect(parse(`v: ${raw}`)).toEqual({ v: expected });
    });

    it('keeps negative zero', () => {
      expect(Object.is(parse('v: -0').v, -0)).toBe(true);
    });

    it('never resolves quoted scalars', () => {
      expect(parse('a: "true"\nb: \'123\'\nc: "~"\nd: ""\ne: \'\'')).toEqual({
        a: 'true',
        b: '123',
        c: '~',
        d: '',
        e: '',
      });
    });
  });

  describe('plain scalars', () => {
    it('folds multi-line plain scalars', () => {
      expect(parse('key: this is\n  a long\n\n  value\nnext: 1\n')).toEqual({
        key: 'this is a long\nvalue',
        next: 1,
      });
      expect(parse('- one\n  two\n- three\n')).toEqual(['one two', 'three']);
      expect(parse('plain\n  multi\n\n\n  line\n')).toBe('plain multi\n\nline');
    });

    it('does not look for a key colon inside a comment', () => {
      expect(parse('- foo # a: b\n')).toEqual(['foo']);
    });

    it('skips tabs after the indentation of continuation lines', () => {
      expect(parse('a: x\n  \ty\n')).toEqual({ a: 'x y' });
    });

    it('stops a multi-line plain scalar at a comment line', () => {
      expect(parse('a: one\n# comment\nb: two\n')).toEqual({ a: 'one', b: 'two' });
      expect(() => parse('a: one\n  # comment\n  two\n')).toThrow(/bad indentation/);
    });

    it('stops at a document marker', () => {
      expect(parse('text\n---\n')).toBe('text');
    });

    it('handles comments', () => {
      expect(
        parse(
          'a: value # comment\nb: value#not-comment\nc: "quoted # not comment" # comment\nd: \'#\'\n'
        )
      ).toEqual({
        a: 'value',
        b: 'value#not-comment',
        c: 'quoted # not comment',
        d: '#',
      });
    });

    it('allows indicators inside plain scalars', () => {
      expect(parse('a: -1x\nb: ?x\nc: :x\nd: a,b[c]{d}\ne: ${{ matrix.os }}\nf: a - b\n')).toEqual({
        a: '-1x',
        b: '?x',
        c: ':x',
        d: 'a,b[c]{d}',
        e: '${{ matrix.os }}',
        f: 'a - b',
      });
    });

    it('rejects reserved and misplaced indicators', () => {
      expect(() => parse('a: @x')).toThrow(/unexpected character "@"/);
      expect(() => parse('a: `x`')).toThrow(/unexpected character "`"/);
      expect(() => parse('a: %Y')).toThrow(/unexpected character "%"/);
      expect(() => parse('a: - b')).toThrow(/block sequence entries are not allowed/);
      expect(() => parse('? a\n: b')).toThrow(/explicit mapping keys/);
      expect(() => parse('a: b: c')).toThrow(/mapping values are not allowed/);
      expect(() => parse('a: ]')).toThrow(/unexpected character "]"/);
    });
  });

  describe('quoted scalars', () => {
    it('decodes double-quoted escapes', () => {
      const src =
        'v: "\\0\\a\\b\\t\\\t\\n\\v\\f\\r\\e\\ \\"\\/\\\\\\N\\_\\L\\P\\x41\\u00e9\\U0001F600"';
      expect(parse(src).v).toBe(
        '\0\x07\b\t\t\n\v\f\r\x1b "/\\' +
          String.fromCharCode(0x85, 0xa0, 0x2028, 0x2029) +
          'A' +
          String.fromCharCode(0xe9) +
          String.fromCodePoint(0x1f600)
      );
    });

    it('decodes surrogate pairs written as \\u escapes', () => {
      expect(parse('v: "\\ud83d\\ude00"').v).toBe(String.fromCodePoint(0x1f600));
    });

    it('rejects invalid escapes', () => {
      expect(() => parse('v: "\\q"')).toThrow(/invalid escape sequence "\\q"/);
      expect(() => parse('v: "\\x4"')).toThrow(/invalid escape sequence/);
      expect(() => parse('v: "\\uZZZZ"')).toThrow(/invalid escape sequence/);
      expect(() => parse('v: "\\U00110000"')).toThrow(/invalid Unicode code point/);
    });

    it('keeps backslashes and handles doubled quotes in single-quoted scalars', () => {
      expect(parse("v: 'C:\\path\\n ''quoted'' # x'")).toEqual({ v: "C:\\path\\n 'quoted' # x" });
    });

    it('folds multi-line quoted scalars', () => {
      expect(parse('v: "first   \n   second\n\n   third"')).toEqual({ v: 'first second\nthird' });
      expect(parse("v: 'a\n  b\n\n\n  c'")).toEqual({ v: 'a b\n\nc' });
      expect(parse('v: "keep\\t\n  tab"')).toEqual({ v: 'keep\t tab' });
      expect(parse('v: "no \\\n    space"')).toEqual({ v: 'no space' });
      expect(parse('v: "ab\\\n  cd"')).toEqual({ v: 'abcd' });
      expect(parse('v: "ab\\\n\n  \n  cd"')).toEqual({ v: 'ab\n\ncd' });
    });

    it('allows a quoted mapping key with escapes in a sequence', () => {
      expect(parse('- "a\\"b": 1\n- \'c\'\'d\': 2\n- "spaced"  : 3\n')).toEqual([
        { 'a"b': 1 },
        { "c'd": 2 },
        { spaced: 3 },
      ]);
    });

    it('does not treat a quoted scalar continued on the next line as a key', () => {
      expect(parse('- "a\\\n  b"\n')).toEqual(['ab']);
    });

    it('rejects broken quoted scalars', () => {
      expect(() => parse('a: "unterminated')).toThrow(/unterminated double-quoted string/);
      expect(() => parse("a: 'unterminated\n")).toThrow(/unterminated single-quoted string/);
      expect(() => parse('a: "x\n---\n"')).toThrow(/document marker inside a quoted scalar/);
      expect(() => parse('a: "x" y')).toThrow(/unexpected content "y"/);
      expect(() => parse('a: "x"#c')).toThrow(/comment must be separated/);
      expect(() => parse('- "a\n  b": 1')).toThrow(/mapping values are not allowed/);
    });
  });

  describe('block scalars', () => {
    it('parses literal scalars without a leading newline', () => {
      expect(parse('a: |\n  line1\n  line2\nb: 1\n')).toEqual({ a: 'line1\nline2\n', b: 1 });
    });

    it('supports chomping indicators', () => {
      const src = 'clip: |\n  x\n\nstrip: |-\n  x\n\nkeep: |+\n  x\n\nlast: 1\n';
      expect(parse(src)).toEqual({ clip: 'x\n', strip: 'x', keep: 'x\n\n', last: 1 });
    });

    it('keeps trailing lines at the end of the input', () => {
      expect(parse('a: |+\n  x\n\n\n')).toEqual({ a: 'x\n\n\n' });
      expect(parse('a: |\n  x')).toEqual({ a: 'x\n' });
    });

    it('preserves leading empty lines and indentation inside literals', () => {
      expect(parse('a: |\n\n  first\n    indented\n  \tafter tab\n     \n  last\n')).toEqual({
        a: '\nfirst\n  indented\n\tafter tab\n   \nlast\n',
      });
    });

    it('folds folded scalars (spec example 8.10)', () => {
      const src =
        '>\n\n folded\n line\n\n next\n line\n   * bullet\n\n   * list\n   * lines\n\n last\n line\n\n# Comment\n';
      expect(parse(src)).toBe(
        '\nfolded line\nnext line\n  * bullet\n\n  * list\n  * lines\n\nlast line\n'
      );
    });

    it('supports folded scalars with chomping', () => {
      expect(parse('a: >-\n  one\n  two\n\n  three\nb: >+\n  x\n\n')).toEqual({
        a: 'one two\nthree',
        b: 'x\n\n',
      });
    });

    it('supports explicit indentation indicators in either order', () => {
      expect(parse('a: |2\n    indented\n  normal\n')).toEqual({ a: '  indented\nnormal\n' });
      expect(parse('a: |-1\n  x\n')).toEqual({ a: ' x' });
      expect(parse('a: |1-\n  x\n')).toEqual({ a: ' x' });
      expect(parse('- |1\n  x\n')).toEqual([' x\n']);
    });

    it('handles empty block scalars', () => {
      expect(parse('a: |\nb: 1\n')).toEqual({ a: '', b: 1 });
      expect(parse('a: |+\n\n\nb: 1\n')).toEqual({ a: '\n\n', b: 1 });
      expect(parse('a: >-\n')).toEqual({ a: '' });
    });

    it('treats whitespace-only lines with tabs as empty while detecting indentation', () => {
      expect(parse('a: |\n \t\n  x\n')).toEqual({ a: '\nx\n' });
    });

    it('accepts a comment after the header', () => {
      expect(parse('a: | # comment\n  text\n')).toEqual({ a: 'text\n' });
    });

    it('treats indented hash signs as content', () => {
      expect(parse('a: |\n  # not a comment\n# real comment\nb: 1\n')).toEqual({
        a: '# not a comment\n',
        b: 1,
      });
    });

    it('parses block scalars in sequences and compact mappings', () => {
      expect(parse('- |\n  one\n- >\n  two\n  lines\n- k: |\n    nested\n  j: 1\n')).toEqual([
        'one\n',
        'two lines\n',
        { k: 'nested\n', j: 1 },
      ]);
    });

    it('parses a block scalar at the root and stops at document markers', () => {
      expect(parse('--- |\ntext at column zero\n---\n')).toBe('text at column zero\n');
      expect(parse('|\n  root\n...\n')).toBe('root\n');
    });

    it('parses a block scalar whose content starts on the next line', () => {
      expect(parse('a:\n  |\n   text\n')).toEqual({ a: 'text\n' });
    });

    it('rejects invalid headers', () => {
      expect(() => parse('a: |x\n  t\n')).toThrow(/invalid block scalar header/);
      expect(() => parse('a: |0\n  t\n')).toThrow(/invalid block scalar header/);
      expect(() => parse('a: |--\n  t\n')).toThrow(/invalid block scalar header/);
      expect(() => parse('a: | text\n')).toThrow(/unexpected content after block scalar header/);
    });
  });

  describe('anchors, aliases and merge keys', () => {
    it('resolves aliases to scalars and collections', () => {
      const src =
        'a: &x 1\nb: *x\nc: &list [1, 2]\nd: *list\ne: &map\n  k: v\nf: *map\ng:\n  - *x\n  - *map\n';
      expect(parse(src)).toEqual({
        a: 1,
        b: 1,
        c: [1, 2],
        d: [1, 2],
        e: { k: 'v' },
        f: { k: 'v' },
        g: [1, { k: 'v' }],
      });
    });

    it('returns independent copies for aliases', () => {
      const result = parse('a: &x\n  list: [1]\nb: *x\n');
      result.b.list.push(2);
      expect(result.a.list).toEqual([1]);
    });

    it('supports anchors on sequences at the same indentation and on empty nodes', () => {
      expect(parse('a: &s\n- 1\nb: *s\nc: &n\nd: *n\n')).toEqual({
        a: [1],
        b: [1],
        c: null,
        d: null,
      });
    });

    it('supports anchors on compact mappings and in flow collections', () => {
      expect(parse('- &m a: 1\n- *m\n- [&v 5, *v, {k: *v}]\n')).toEqual([
        { a: 1 },
        { a: 1 },
        [5, 5, { k: 5 }],
      ]);
    });

    it('allows anchors to be redefined', () => {
      expect(parse('a: &x 1\nb: &x 2\nc: *x\n')).toEqual({ a: 1, b: 2, c: 2 });
    });

    it('merges a single mapping; explicit keys win regardless of position', () => {
      const src = 'base: &b\n  x: 1\n  y: 2\n  z: 3\nd:\n  y: 20\n  <<: *b\n  z: 30\n';
      const result = parse(src);
      expect(result.d).toEqual({ x: 1, y: 20, z: 30 });
    });

    it('merges a list of mappings with earlier ones taking precedence', () => {
      const src =
        'a: &a {x: 1, y: 1}\nb: &b {y: 2, z: 2}\nc:\n  <<: [*a, *b]\n  w: 0\nd:\n  <<:\n    - *b\n    - *a\n';
      const result = parse(src);
      expect(result.c).toEqual({ x: 1, y: 1, z: 2, w: 0 });
      expect(result.d).toEqual({ y: 2, z: 2, x: 1 });
    });

    it('supports merge keys in flow mappings and inline mappings', () => {
      expect(parse('a: &a {x: 1}\nb: {<<: *a, y: 2}\nc:\n  <<: {z: 3}\n')).toEqual({
        a: { x: 1 },
        b: { x: 1, y: 2 },
        c: { z: 3 },
      });
    });

    it('treats a quoted << as an ordinary key', () => {
      expect(parse('"<<": 1\n')).toEqual({ '<<': 1 });
    });

    it('rejects invalid anchors, aliases and merges', () => {
      expect(() => parse('a: *missing')).toThrow(/unknown alias "\*missing"/);
      expect(() => parse('a: & x')).toThrow(/anchor name must not be empty/);
      expect(() => parse('a: &x &y 1')).toThrow(/only one anchor/);
      expect(() => parse('a: !!str !!int 1')).toThrow(/only one tag/);
      expect(() => parse('a:\n  <<: 1\n')).toThrow(/merge key "<<" requires a mapping/);
      expect(() => parse('a:\n  <<: [1]\n')).toThrow(/merge key "<<" requires a mapping/);
      expect(() => parse('m: &m {a: 1}\na:\n  <<: *m\n  <<: *m\n')).toThrow(/duplicate merge key/);
      expect(() => parse('a: &x [*x]')).toThrow(/unknown alias/);
    });

    it('stops "billion laughs" alias expansion', () => {
      const lines = ['a: &a ["lol","lol","lol","lol","lol","lol","lol","lol","lol"]'];
      const names = 'abcdefghi';
      for (let i = 1; i < names.length; i++) {
        const prev = names[i - 1];
        lines.push(`${names[i]}: &${names[i]} [${Array(9).fill(`*${prev}`).join(',')}]`);
      }
      const error = parseError(lines.join('\n'));
      expect(error.message).toMatch(/billion laughs/);
      expect(error.line).toBe(6);
    });
  });

  describe('tags', () => {
    it('applies standard tags', () => {
      const src =
        'a: !!str 123\nb: ! true\nc: !!int "42"\nd: !!float 1\ne: !!bool "false"\nf: !!null ~\ng: !!str\nh: !!float .inf\n';
      expect(parse(src)).toEqual({
        a: '123',
        b: 'true',
        c: 42,
        d: 1,
        e: false,
        f: null,
        g: '',
        h: Infinity,
      });
    });

    it('accepts the long tag form for strings and ignores unknown tags', () => {
      expect(
        parse(
          'a: !Ref MyBucket\nb: !Sub "x-${y}"\nc: !custom 12\nd: !!map {k: v}\ne: !!seq\n  - 1\n'
        )
      ).toEqual({
        a: 'MyBucket',
        b: 'x-${y}',
        c: 12,
        d: { k: 'v' },
        e: [1],
      });
    });

    it('applies tags inside flow collections', () => {
      expect(parse('[!!str 1, !!int "2", &a !!str true, *a]')).toEqual(['1', 2, 'true', 'true']);
    });

    it('rejects values that do not match the tag', () => {
      expect(() => parse('a: !!int 1.5')).toThrow(/cannot resolve "1.5" as !!int/);
      expect(() => parse('a: !!float abc')).toThrow(/as !!float/);
      expect(() => parse('a: !!bool yes')).toThrow(/as !!bool/);
      expect(() => parse('a: !!null x')).toThrow(/as !!null/);
    });
  });

  describe('documents', () => {
    it('returns {} for empty documents', () => {
      for (const src of [
        '',
        '\n\n',
        '# only a comment\n',
        '---',
        '---\n',
        '--- # comment\n',
        '---\n...\n',
        '...\n',
        '---\n---\n',
      ]) {
        expect(parse(src)).toEqual({});
      }
    });

    it('supports explicit start and end markers', () => {
      expect(parse('---\na: 1\n...\n')).toEqual({ a: 1 });
      expect(parse('--- # start\na: 1\n... # end\n\n')).toEqual({ a: 1 });
      expect(parse('a: 1\n...\n---\n')).toEqual({ a: 1 });
    });

    it('supports content on the --- line', () => {
      expect(parse('--- {a: 1}\n')).toEqual({ a: 1 });
      expect(parse('--- text\n')).toBe('text');
      expect(parse('--- &r\na: 1\n')).toEqual({ a: 1 });
    });

    it('skips directives', () => {
      expect(parse('%YAML 1.2\n%TAG ! tag:example.com,2000:\n---\na: 1\n')).toEqual({ a: 1 });
    });

    it('allows a trailing empty document but rejects multiple documents', () => {
      expect(parse('a: 1\n---\n# nothing here\n')).toEqual({ a: 1 });
      const error = parseError('a: 1\n---\nb: 2\n');
      expect(error.message).toMatch(/multiple documents/);
      expect(error.line).toBe(2);
    });

    it('returns root scalars and sequences as-is', () => {
      expect(parse('hello')).toBe('hello');
      expect(parse('42')).toBe(42);
      expect(parse('~')).toBeNull();
      expect(parse('"quoted"')).toBe('quoted');
      expect(parse('[1, 2]')).toEqual([1, 2]);
    });

    it('rejects content after the root node or a document end marker', () => {
      expect(() => parse('- a\nb: 1\n')).toThrow(
        /unexpected content after the end of the root node/
      );
      expect(() => parse('  a: 1\nb: 2\n')).toThrow(
        /unexpected content after the end of the root node/
      );
      expect(() => parse('a: 1\n...\nb: 2\n')).toThrow(
        /unexpected content after the end of the root node/
      );
      expect(() => parse('a: 1\n... junk\n')).toThrow(/unexpected content "j"/);
    });
  });

  describe('errors', () => {
    it('throws ParseError with file, line and column', () => {
      const error = parseError('a: 1\nb: 2\na: 3\n');
      expect(error.file).toBe('test.yaml');
      expect(error.line).toBe(3);
      expect(error.column).toBe(1);
      expect(error.code).toBe('PARSE_ERROR');
      expect(error.message).toBe('YAML parse error: duplicate mapping key "a" (line 3, column 1)');
    });

    it('rejects tab indentation', () => {
      const error = parseError('a:\n\tb: 1\n');
      expect(error.message).toMatch(/tabs are not allowed/);
      expect([error.line, error.column]).toEqual([2, 1]);
      expect(() => parse('\tkey: v')).toThrow(/tabs are not allowed/);
      expect(() => parse('a:\n  \tb: 1\n')).toThrow(/tabs are not allowed/);
    });

    it('reports bad indentation', () => {
      const mapping = parseError('a:\n  b: "1"\n    c: 2\n');
      expect(mapping.message).toMatch(/bad indentation of a mapping entry/);
      expect([mapping.line, mapping.column]).toEqual([3, 5]);
      expect(() => parse('- "a"\n  - b\n')).toThrow(/bad indentation of a sequence entry/);
      expect(() => parse('a: b\n  : c\n')).toThrow(/bad indentation of a mapping entry/);
    });

    it('reports malformed mapping entries', () => {
      expect(() => parse('a: 1\nfoo\n')).toThrow(/expected a mapping entry/);
      expect(() => parse('a: 1\n- b\n')).toThrow(/unexpected sequence entry inside a mapping/);
      expect(() => parse('a:\n  b: 1\n  "c"\n')).toThrow(/expected a mapping entry/);
    });

    it('reports the column of errors in the middle of a line', () => {
      const error = parseError('key: value: other\n');
      expect([error.line, error.column]).toEqual([1, 11]);
    });

    it('limits nesting depth', () => {
      expect(() => parse('['.repeat(600) + ']'.repeat(600))).toThrow(/maximum nesting depth/);
      expect(() => parse(`${'- '.repeat(600)}x`)).toThrow(/maximum nesting depth/);
      expect(parse('['.repeat(100) + ']'.repeat(100))).toBeDefined();
    });
  });

  describe('prototype pollution safety', () => {
    afterEach(() => {
      delete (Object.prototype as any).polluted;
    });

    it('stores __proto__ as an own property without touching prototypes', () => {
      const result = parse(
        '__proto__:\n  polluted: yes\nconstructor:\n  prototype:\n    polluted: yes\n'
      );
      expect(({} as any).polluted).toBeUndefined();
      expect(Object.getPrototypeOf(result)).toBe(Object.prototype);
      expect(Object.keys(result)).toEqual(['__proto__', 'constructor']);
      expect(Object.getOwnPropertyDescriptor(result, '__proto__')?.value).toEqual({
        polluted: 'yes',
      });
    });

    it('is safe for flow mappings, merges and aliases', () => {
      const result = parse('a: &a {__proto__: {polluted: 1}}\nb:\n  <<: *a\nc: *a\n');
      expect(({} as any).polluted).toBeUndefined();
      expect(Object.getPrototypeOf(result.b)).toBe(Object.prototype);
      expect(Object.keys(result.b)).toEqual(['__proto__']);
      expect(Object.keys(result.c)).toEqual(['__proto__']);
      expect(result.c.polluted).toBeUndefined();
    });
  });

  describe('realistic configuration files', () => {
    it('parses a docker-compose file', () => {
      const src = `version: "3.8"

x-common: &common
  restart: unless-stopped
  logging:
    driver: json-file
    options:
      max-size: "10m"

services:
  web:
    <<: *common
    image: nginx:1.25-alpine
    ports:
      - "80:80"
      - "443:443"
    volumes:
      - ./nginx.conf:/etc/nginx/nginx.conf:ro
    depends_on: [api]
    environment:
      - NODE_ENV=production
  api:
    <<: *common
    restart: always
    build:
      context: ./api
      args:
        VERSION: 1.2.3
    command: ["node", "server.js", "--port", "3000"]
    healthcheck:
      test: ["CMD", "curl", "-f", "http://localhost:3000/health"]
      interval: 30s
      retries: 3
    environment:
      DATABASE_URL: postgres://user:pass@db:5432/app # inline comment
      DEBUG: "false"
      EMPTY:
volumes:
  db-data: {}
`;
      const logging = { driver: 'json-file', options: { 'max-size': '10m' } };
      expect(parse(src)).toEqual({
        version: '3.8',
        'x-common': { restart: 'unless-stopped', logging },
        services: {
          web: {
            restart: 'unless-stopped',
            logging,
            image: 'nginx:1.25-alpine',
            ports: ['80:80', '443:443'],
            volumes: ['./nginx.conf:/etc/nginx/nginx.conf:ro'],
            depends_on: ['api'],
            environment: ['NODE_ENV=production'],
          },
          api: {
            restart: 'always',
            logging,
            build: { context: './api', args: { VERSION: '1.2.3' } },
            command: ['node', 'server.js', '--port', '3000'],
            healthcheck: {
              test: ['CMD', 'curl', '-f', 'http://localhost:3000/health'],
              interval: '30s',
              retries: 3,
            },
            environment: {
              DATABASE_URL: 'postgres://user:pass@db:5432/app',
              DEBUG: 'false',
              EMPTY: null,
            },
          },
        },
        volumes: { 'db-data': {} },
      });
    });

    it('parses a Kubernetes manifest', () => {
      const src = `---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: my-app
  labels:
    app: my-app
    tier: "backend"
  annotations:
    deployment.kubernetes.io/revision: "3"
spec:
  replicas: 3
  selector:
    matchLabels:
      app: my-app
  template:
    metadata:
      labels:
        app: my-app
    spec:
      containers:
      - name: app
        image: registry.example.com/my-app:v1.2.3
        args: ["--verbose", "--port=8080"]
        ports:
        - containerPort: 8080
          protocol: TCP
        env:
        - name: LOG_LEVEL
          value: info
        - name: CONFIG
          value: |
            server:
              port: 8080
        resources:
          limits: {cpu: 500m, memory: 128Mi}
        livenessProbe:
          httpGet:
            path: /healthz
            port: 8080
          initialDelaySeconds: 3
      nodeSelector: {}
      tolerations: []
`;
      expect(parse(src)).toEqual({
        apiVersion: 'apps/v1',
        kind: 'Deployment',
        metadata: {
          name: 'my-app',
          labels: { app: 'my-app', tier: 'backend' },
          annotations: { 'deployment.kubernetes.io/revision': '3' },
        },
        spec: {
          replicas: 3,
          selector: { matchLabels: { app: 'my-app' } },
          template: {
            metadata: { labels: { app: 'my-app' } },
            spec: {
              containers: [
                {
                  name: 'app',
                  image: 'registry.example.com/my-app:v1.2.3',
                  args: ['--verbose', '--port=8080'],
                  ports: [{ containerPort: 8080, protocol: 'TCP' }],
                  env: [
                    { name: 'LOG_LEVEL', value: 'info' },
                    { name: 'CONFIG', value: 'server:\n  port: 8080\n' },
                  ],
                  resources: { limits: { cpu: '500m', memory: '128Mi' } },
                  livenessProbe: {
                    httpGet: { path: '/healthz', port: 8080 },
                    initialDelaySeconds: 3,
                  },
                },
              ],
              nodeSelector: {},
              tolerations: [],
            },
          },
        },
      });
    });

    it('parses a GitHub Actions workflow', () => {
      const src = `name: CI
on:
  push:
    branches: [main, 'release/**']
  pull_request:
env:
  FORCE_COLOR: 1
jobs:
  test:
    runs-on: \${{ matrix.os }}
    strategy:
      fail-fast: false
      matrix:
        os: [ubuntu-latest, windows-latest]
        node: [18, 20, 22]
    steps:
      - uses: actions/checkout@v4
      - name: Setup Node
        uses: actions/setup-node@v4
        with:
          node-version: \${{ matrix.node }}
          cache: npm
      - run: npm ci
      - name: Test
        run: |
          npm test -- --coverage
          echo "done" # not a comment
        if: github.event_name == 'push'
`;
      expect(parse(src)).toEqual({
        name: 'CI',
        on: { push: { branches: ['main', 'release/**'] }, pull_request: null },
        env: { FORCE_COLOR: 1 },
        jobs: {
          test: {
            'runs-on': '${{ matrix.os }}',
            strategy: {
              'fail-fast': false,
              matrix: { os: ['ubuntu-latest', 'windows-latest'], node: [18, 20, 22] },
            },
            steps: [
              { uses: 'actions/checkout@v4' },
              {
                name: 'Setup Node',
                uses: 'actions/setup-node@v4',
                with: { 'node-version': '${{ matrix.node }}', cache: 'npm' },
              },
              { run: 'npm ci' },
              {
                name: 'Test',
                run: 'npm test -- --coverage\necho "done" # not a comment\n',
                if: "github.event_name == 'push'",
              },
            ],
          },
        },
      });
    });

    it('parses an application config with environment overrides', () => {
      const src = `defaults: &defaults
  server:
    host: 0.0.0.0
    port: 8080
  features: [auth, metrics]
  timeout: 1.5

development:
  <<: *defaults
  debug: true

production:
  <<: *defaults
  server:
    host: example.com
    port: 443
  debug: false
  secret: ~
  motd: >
    Welcome to
    production.
`;
      const result = parse(src);
      expect(result.development).toEqual({
        server: { host: '0.0.0.0', port: 8080 },
        features: ['auth', 'metrics'],
        timeout: 1.5,
        debug: true,
      });
      expect(result.production).toEqual({
        server: { host: 'example.com', port: 443 },
        features: ['auth', 'metrics'],
        timeout: 1.5,
        debug: false,
        secret: null,
        motd: 'Welcome to production.\n',
      });
    });
  });

  describe('stringify', () => {
    const stringify = (data: unknown): string => yamlParser.stringify(data);

    it('stringifies mappings, nested mappings and sequences', () => {
      expect(stringify({ name: 'test', value: 42 })).toBe('name: test\nvalue: 42\n');
      expect(stringify({ database: { host: 'localhost', port: 5432 } })).toBe(
        'database:\n  host: localhost\n  port: 5432\n'
      );
      expect(stringify({ items: [1, 2, 3] })).toBe('items:\n  - 1\n  - 2\n  - 3\n');
    });

    it('uses compact notation for collections inside sequences', () => {
      expect(stringify({ users: [{ name: 'a', roles: ['x'] }, { name: 'b' }] })).toBe(
        'users:\n  - name: a\n    roles:\n      - x\n  - name: b\n'
      );
      expect(stringify([[1, 2], [3], []])).toBe('- - 1\n  - 2\n- - 3\n- []\n');
    });

    it('stringifies scalars', () => {
      expect(stringify({ t: true, f: false, nil: null, i: -3, x: 3.14, e: 1e21 })).toBe(
        't: true\nf: false\nnil: null\ni: -3\nx: 3.14\ne: 1e+21\n'
      );
      expect(stringify([NaN, Infinity, -Infinity, -0, BigInt(12)])).toBe(
        '- .nan\n- .inf\n- -.inf\n- -0\n- 12\n'
      );
    });

    it('stringifies root values and empty collections', () => {
      expect(stringify(null)).toBe('null\n');
      expect(stringify(undefined)).toBe('null\n');
      expect(stringify('plain')).toBe('plain\n');
      expect(stringify({})).toBe('{}\n');
      expect(stringify([])).toBe('[]\n');
      expect(stringify({ a: {}, b: [] })).toBe('a: {}\nb: []\n');
    });

    it('quotes strings that would not round-trip as plain scalars', () => {
      const values = [
        '',
        'true',
        'False',
        'null',
        '~',
        '123',
        '1.5',
        '0x1F',
        '.inf',
        'yes',
        'off',
        '1_000',
        '12:30',
        '2024-01-01',
        ' lead',
        'trail ',
        'a: b',
        'ends with:',
        'has #comment',
        '- dash',
        '-x',
        '?',
        '[x]',
        '{x}',
        '#x',
        '&a',
        '*a',
        '!tag',
        '|',
        '>',
        "'q'",
        '"q"',
        '%x',
        '@x',
        '`x`',
        '...',
        '--- x',
        'tab\there',
        'cr\rhere',
        `nbsp${NBSP}`,
      ];
      for (const value of values) {
        const out = stringify({ v: value });
        expect(out).toMatch(/^v: "/);
        expect(parse(out)).toEqual({ v: value });
      }
    });

    it('leaves safe strings plain', () => {
      for (const value of [
        'hello world',
        'a:b',
        'a#b',
        'http://x:80/#f',
        'nginx:latest',
        'é',
        '1.2.3',
        '<<',
        'a,b',
      ]) {
        expect(stringify({ v: value })).toBe(`v: ${value}\n`);
      }
    });

    it('escapes non-printable characters', () => {
      expect(stringify(`a${U2028}b`)).toBe('"a\\u2028b"\n');
      expect(stringify('\x7f')).toBe('"\\u007f"\n');
      expect(stringify('\x00')).toBe('"\\u0000"\n');
    });

    it('quotes keys that YAML 1.1 parsers would not read as strings', () => {
      expect(stringify({ x: 1, y: 2, n: 3, on: 4 })).toBe('x: 1\n"y": 2\n"n": 3\n"on": 4\n');
    });

    it('quotes keys when needed', () => {
      expect(stringify({ '<<': 1, 'a b': 2, 'a: b': 3, '': 4, '1': 5, 'multi\nline': 6 })).toBe(
        '"1": 5\n"<<": 1\na b: 2\n"a: b": 3\n"": 4\n"multi\\nline": 6\n'
      );
    });

    it('uses literal block scalars for multi-line strings', () => {
      expect(stringify({ text: 'line1\nline2\n' })).toBe('text: |\n  line1\n  line2\n');
      expect(stringify({ text: 'line1\n\nline2' })).toBe('text: |-\n  line1\n\n  line2\n');
      expect(stringify({ text: 'a\n\n' })).toBe('text: |+\n  a\n\n');
      expect(stringify(['a\n  b'])).toBe('- |-\n  a\n    b\n');
      expect(stringify('root\ntext')).toBe('|-\n  root\n  text\n');
      expect(stringify('---\n...')).toBe('|-\n  ---\n  ...\n');
      expect(parse(stringify('---\n...'))).toBe('---\n...');
    });

    it('falls back to double quotes for multi-line strings that cannot be literal blocks', () => {
      expect(stringify({ v: ' leading\nspace' })).toBe('v: " leading\\nspace"\n');
      expect(stringify({ v: '\nleading newline' })).toBe('v: "\\nleading newline"\n');
      expect(stringify({ v: 'a\n   \nb' })).toBe('v: "a\\n   \\nb"\n');
      expect(stringify({ v: 'a\r\nb' })).toBe('v: "a\\r\\nb"\n');
    });

    it('omits unsupported values like JSON.stringify', () => {
      const sym = Symbol('s');
      expect(stringify({ a: undefined, b: () => 1, c: sym, d: 1 })).toBe('d: 1\n');
      expect(stringify([undefined, () => 1, sym])).toBe('- null\n- null\n- null\n');
      expect(stringify({ a: undefined })).toBe('{}\n');
    });

    it('uses toJSON when available', () => {
      const date = new Date('2024-01-02T03:04:05.000Z');
      const out = stringify({ date });
      expect(out).toBe('date: "2024-01-02T03:04:05.000Z"\n');
      expect(parse(out)).toEqual({ date: '2024-01-02T03:04:05.000Z' });
    });

    it('throws on circular structures but allows shared references', () => {
      const circular: any = { a: 1 };
      circular.self = circular;
      expect(() => stringify(circular)).toThrow(TypeError);
      const list: any[] = [];
      list.push(list);
      expect(() => stringify(list)).toThrow(/circular/);
      const shared = { x: 1 };
      expect(parse(stringify({ a: shared, b: [shared] }))).toEqual({ a: { x: 1 }, b: [{ x: 1 }] });
    });
  });

  describe('round trip', () => {
    const corpus: unknown[] = [
      {},
      [],
      null,
      'string',
      42,
      { a: 1, b: 'two', c: [true, false, null], d: { e: { f: [] } } },
      { list: [{ a: 1, b: [1, 2, { c: 'd' }] }, [], {}, [[]], [[1, [2, [3]]]], 'end'] },
      {
        strings: [
          '',
          ' ',
          'a b',
          'true',
          'null',
          '0',
          '-1',
          '1e3',
          '.5',
          '0o7',
          '#',
          ': ',
          ' #',
          '- ',
          '<<',
          '&a',
          '*a',
        ],
      },
      {
        multi: [
          'a\nb',
          'a\nb\n',
          'a\nb\n\n\n',
          '\n',
          '\n\n',
          'x\n  y\n    z',
          'trailing  \nspaces  ',
          'a\n\n\nb',
          'tab\n\tindent',
        ],
      },
      {
        unicode: [
          'é',
          '日本語',
          String.fromCodePoint(0x1f600),
          `x${U2028}y`,
          `${NBSP}nbsp`,
          String.fromCharCode(0x85),
        ],
      },
      { quotes: ['"', "'", '"\'"', '\\', '\\n', 'a\\"b'] },
      {
        numbers: [0, -0, 1.5, -2.25, 1e-7, 1e21, Number.MAX_SAFE_INTEGER, NaN, Infinity, -Infinity],
      },
      {
        'weird keys': {
          '': 1,
          ' ': 2,
          'a: b': 3,
          '#': 4,
          '- x': 5,
          'multi\nline': 6,
          '"': 7,
          '<<': 8,
          null: 9,
        },
      },
      {
        nested: {
          block: 'line1\nline2\n',
          list: ['block\nin list\n', { k: 'block\nin map in list' }],
        },
      },
      [[['deep\nblock']]],
    ];

    it.each(corpus.map((value, index) => [index, value]))(
      'round-trips corpus entry %i',
      (_index, value) => {
        expect(roundTrip(value)).toEqual(value);
      }
    );

    it('round-trips randomly generated data', () => {
      // Deterministic PRNG (mulberry32) so failures are reproducible.
      let seed = 0x5eed;
      const random = (): number => {
        seed = (seed + 0x6d2b79f5) | 0;
        let t = seed;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
      const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)] as T;
      const alphabet = [
        'a',
        'b',
        'z',
        'A',
        '0',
        '1',
        '9',
        ' ',
        ' ',
        ':',
        '#',
        '-',
        '?',
        ',',
        '[',
        ']',
        '{',
        '}',
        '&',
        '*',
        '!',
        '|',
        '>',
        "'",
        '"',
        '%',
        '@',
        '`',
        '\\',
        '\n',
        '\n',
        '\t',
        '.',
        '~',
        'é',
        '\u00e9',
        String.fromCodePoint(0x1f600),
      ];
      const specials = [
        '',
        'true',
        'no',
        'null',
        '~',
        '0',
        '-1.5',
        '.inf',
        '<<',
        '---',
        '...',
        ' ',
        '\n',
        'a: b',
        '- x',
      ];
      const randomString = (): string => {
        if (random() < 0.2) return pick(specials);
        let s = '';
        const length = Math.floor(random() * 12);
        for (let i = 0; i < length; i++) s += pick(alphabet);
        return s;
      };
      const randomValue = (depth: number): unknown => {
        const roll = random();
        if (depth < 4 && roll < 0.2) {
          return Array.from({ length: Math.floor(random() * 4) }, () => randomValue(depth + 1));
        }
        if (depth < 4 && roll < 0.4) {
          const obj: Record<string, unknown> = {};
          const size = Math.floor(random() * 4);
          for (let i = 0; i < size; i++) obj[randomString()] = randomValue(depth + 1);
          return obj;
        }
        if (roll < 0.55) return randomString();
        if (roll < 0.65) return Math.floor(random() * 2000) - 1000;
        if (roll < 0.75) return (random() - 0.5) * 10 ** Math.floor(random() * 10 - 5);
        if (roll < 0.85) return random() < 0.5;
        if (roll < 0.9) return null;
        return randomString();
      };

      for (let i = 0; i < 300; i++) {
        const value = randomValue(0);
        const yaml = yamlParser.stringify(value);
        let parsed: unknown;
        try {
          parsed = parse(yaml);
        } catch (error) {
          throw new Error(`iteration ${i}: failed to parse\n${yaml}\n${String(error)}`, {
            cause: error,
          });
        }
        expect(parsed).toEqual(value);
      }
    });
  });
});
