import { describe, it, expect } from 'vitest';
/**
 * Tests for parsers/toml.ts (TOML v1.0.0).
 *
 * Many cases are modeled on the official toml-test suite (valid + invalid).
 */

import { tomlParser } from '../parsers/toml.js';
import defaultExport from '../parsers/toml.js';
import { ParseError } from '../errors.js';

const parse = (src: string): Record<string, unknown> =>
  tomlParser.parse(src, 'test.toml') as Record<string, unknown>;

function parseError(src: string): ParseError {
  try {
    tomlParser.parse(src, 'test.toml');
  } catch (error) {
    expect(error).toBeInstanceOf(ParseError);
    return error as ParseError;
  }
  throw new Error(`Expected a ParseError for: ${JSON.stringify(src)}`);
}

const expectInvalid = (src: string, message?: RegExp): void => {
  const error = parseError(src);
  expect(error.file).toBe('test.toml');
  expect(typeof error.line).toBe('number');
  expect(typeof error.column).toBe('number');
  if (message) expect(error.message).toMatch(message);
};

describe('tomlParser', () => {
  describe('parser interface', () => {
    it('exposes format, extensions and priority', () => {
      expect(tomlParser.format).toBe('toml');
      expect(tomlParser.extensions).toEqual(['.toml']);
      expect(typeof tomlParser.priority).toBe('number');
      expect(defaultExport).toBe(tomlParser);
    });
  });

  describe('regression', () => {
    it('parses the mixed document that used to throw', () => {
      const src =
        '[a.b]\nc = 1\n[[arr]]\nx=1\n[[arr]]\nx=2\nd = 1979-05-27T07:32:00Z\ns = """\nml"""\n';
      const result = parse(src);
      expect(result).toEqual({
        a: { b: { c: 1 } },
        arr: [{ x: 1 }, { x: 2, d: new Date('1979-05-27T07:32:00Z'), s: 'ml' }],
      });
    });
  });

  describe('documents & comments', () => {
    it('handles empty, whitespace-only and comment-only content', () => {
      expect(parse('')).toEqual({});
      expect(parse('   \n\t\n')).toEqual({});
      expect(parse('a = 1\n  \t')).toEqual({ a: 1 });
      expect(parse('# just a comment')).toEqual({});
      expect(parse('# c1\n\n  # c2\n')).toEqual({});
    });

    it('allows comments after values and headers', () => {
      expect(parse('a = 1 # comment\n[t] # header comment\nb = "x#y" # c\n')).toEqual({
        a: 1,
        t: { b: 'x#y' },
      });
    });

    it('accepts CRLF line endings everywhere', () => {
      const src = 'a = 1\r\n# c\r\n[t]\r\nb = [\r\n  1,\r\n  2,\r\n]\r\ns = """\r\nx\r\ny"""\r\n';
      expect(parse(src)).toEqual({ a: 1, t: { b: [1, 2], s: 'x\ny' } });
    });

    it('skips a leading BOM', () => {
      expect(parse('\uFEFFa = 1')).toEqual({ a: 1 });
    });

    it('allows tabs and indentation', () => {
      expect(parse('\t[t]\n\t  a\t=\t1\t\n')).toEqual({ t: { a: 1 } });
    });

    it('rejects control characters and bare CR in comments', () => {
      expectInvalid('# bad \u0001 comment', /Control character in comment/);
      expectInvalid('# bad \u007f', /Control character/);
      expectInvalid('# bad \r more', /Bare carriage return/);
      expect(parse('# tab\tok\r\na = 1')).toEqual({ a: 1 });
    });

    it('rejects bare CR as line ending', () => {
      expectInvalid('a = 1\rb = 2', /Bare carriage return/);
    });

    it('rejects garbage after a value', () => {
      expectInvalid('a = 1 b = 2', /Expected newline/);
      expectInvalid('a = truex', /Expected newline/);
      expectInvalid('[t] x', /Expected newline/);
    });
  });

  describe('keys', () => {
    it('parses bare keys including digits and dashes', () => {
      expect(parse('key = 1\nbare_key = 2\nbare-key = 3\n1234 = 4\n-_- = 5')).toEqual({
        key: 1,
        bare_key: 2,
        'bare-key': 3,
        '1234': 4,
        '-_-': 5,
      });
    });

    it('parses quoted keys', () => {
      expect(
        parse(
          '"127.0.0.1" = 1\n"character encoding" = 2\n"ʎǝʞ" = 3\n\'key2\' = 4\n\'quoted "value"\' = 5\n"" = 6\n"a\\tb" = 7'
        )
      ).toEqual({
        '127.0.0.1': 1,
        'character encoding': 2,
        ʎǝʞ: 3,
        key2: 4,
        'quoted "value"': 5,
        '': 6,
        'a\tb': 7,
      });
    });

    it('parses dotted keys with whitespace and quotes', () => {
      expect(
        parse(
          'name = "Orange"\nphysical.color = "orange"\nsite."google.com" = true\n a . b . c = 1'
        )
      ).toEqual({
        name: 'Orange',
        physical: { color: 'orange' },
        site: { 'google.com': true },
        a: { b: { c: 1 } },
      });
    });

    it('treats numeric-looking dotted keys as keys', () => {
      expect(parse('3.14159 = "pi"')).toEqual({ '3': { '14159': 'pi' } });
    });

    it('allows extending dotted-key tables within the same table', () => {
      expect(parse('apple.type = "fruit"\norange.type = "fruit"\napple.skin = "thin"')).toEqual({
        apple: { type: 'fruit', skin: 'thin' },
        orange: { type: 'fruit' },
      });
    });

    it('rejects invalid keys', () => {
      expectInvalid('= 1', /Expected a key/);
      expectInvalid('a b = 1', /Expected '='/);
      expectInvalid('a.= 1', /Expected a key/);
      expectInvalid('.a = 1', /Expected a key/);
      expectInvalid('a', /Expected '='/);
      expectInvalid('"""key""" = 1', /Multi-line strings cannot be used as keys/);
      expectInvalid("'''key''' = 1", /Multi-line strings cannot be used as keys/);
      expectInvalid('"key = 1', /Unterminated string/);
      expectInvalid('a\n= 1', /Expected '='/);
      expectInvalid('a = ', /end of input/);
      expectInvalid('a =\nb = 1', /Unexpected character/);
    });

    it('rejects duplicate keys', () => {
      expectInvalid('a = 1\na = 2', /Duplicate key 'a'/);
      expectInvalid('a = 1\n"a" = 2', /Duplicate key/);
      expectInvalid('spelling = "favorite"\n"spelling" = "favourite"', /Duplicate key/);
      expectInvalid('a.b = 1\na.b = 2', /Duplicate key 'a.b'/);
      expectInvalid('a.b = 1\na = 2', /Duplicate key/);
    });

    it('rejects dotted keys through non-table values', () => {
      expectInvalid('a = false\na.b = true', /non-table value/);
      expectInvalid('a = [1]\na.b = 1', /non-table value/);
    });

    it('is safe against prototype pollution', () => {
      const result = parse(
        '__proto__ = 1\nconstructor.x = 2\n[__proto__x]\n[prototype]\npolluted = true'
      );
      expect(Object.prototype.hasOwnProperty.call(result, '__proto__')).toBe(true);
      expect(Object.getPrototypeOf(result)).toBe(Object.prototype);
      expect(({} as Record<string, unknown>).polluted).toBeUndefined();
      expect(({} as Record<string, unknown>).x).toBeUndefined();
      expect(result.constructor).toEqual({ x: 2 });
      expect(Object.keys(result)).toEqual(['__proto__', 'constructor', '__proto__x', 'prototype']);
    });

    it('does not pollute via [__proto__] headers or inline tables', () => {
      const result = parse('[__proto__]\npolluted = 1\n[a]\nb = { __proto__ = { polluted = 2 } }');
      expect(({} as Record<string, unknown>).polluted).toBeUndefined();
      expect(Object.getPrototypeOf(result)).toBe(Object.prototype);
      const desc = Object.getOwnPropertyDescriptor(result, '__proto__');
      expect(desc?.value).toEqual({ polluted: 1 });
    });

    it('treats inherited property names as absent', () => {
      expect(parse('toString = 1\n[hasOwnProperty]\nvalueOf = 2')).toEqual({
        toString: 1,
        hasOwnProperty: { valueOf: 2 },
      });
    });
  });

  describe('strings', () => {
    it('parses basic strings with all escapes', () => {
      const result = parse(
        'a = "I\'m a string. \\"You can quote me\\". Name\\tJos\\u00E9\\nLocation\\tSF."\n' +
          'b = "\\b\\f\\r\\\\"\n' +
          'c = "\\U0001F600 \\u00e9"\n' +
          'd = ""\n' +
          'e = "tab\there"'
      );
      expect(result).toEqual({
        a: 'I\'m a string. "You can quote me". Name\tJosé\nLocation\tSF.',
        b: '\b\f\r\\',
        c: '😀 é',
        d: '',
        e: 'tab\there',
      });
    });

    it('rejects invalid escapes and unicode values', () => {
      expectInvalid('a = "\\x41"', /Invalid escape sequence '\\x'/);
      expectInvalid('a = "\\e"', /Invalid escape/);
      expectInvalid('a = "\\ "', /Invalid escape/);
      expectInvalid('a = "\\', /Invalid escape|Unterminated/);
      expectInvalid('a = "\\u12"', /expected 4 hex digits/);
      expectInvalid('a = "\\u12G4"', /expected 4 hex digits/);
      expectInvalid('a = "\\U0000004"', /expected 8 hex digits/);
      expectInvalid('a = "\\uD800"', /not a Unicode scalar value/);
      expectInvalid('a = "\\uDFFF"', /not a Unicode scalar value/);
      expectInvalid('a = "\\U00110000"', /not a Unicode scalar value/);
      expect(parse('a = "\\U0010FFFF"').a).toBe('\u{10FFFF}');
    });

    it('rejects unterminated and multi-line basic strings', () => {
      expectInvalid('a = "abc', /Unterminated string/);
      expectInvalid('a = "abc\ndef"', /Unterminated string/);
      expectInvalid('a = "abc\r\n"', /Unterminated string/);
    });

    it('rejects control characters in strings', () => {
      expectInvalid('a = "nul\u0000"', /Control character U\+0000/);
      expectInvalid('a = "del\u007f"', /Control character U\+007F/);
      expectInvalid("a = 'x\u001fy'", /Control character U\+001F/);
      expectInvalid('a = """x\u0008y"""', /Control character/);
      expectInvalid("a = '''x\u0008y'''", /Control character/);
    });

    it('parses literal strings verbatim', () => {
      expect(
        parse(
          "winpath = 'C:\\Users\\nodejs\\templates'\nwinpath2 = '\\\\ServerX\\admin$\\system32\\'\nquoted = 'Tom \"Dubs\" Preston-Werner'\nregex = '<\\i\\c*\\s*>'\nempty = ''"
        )
      ).toEqual({
        winpath: 'C:\\Users\\nodejs\\templates',
        winpath2: '\\\\ServerX\\admin$\\system32\\',
        quoted: 'Tom "Dubs" Preston-Werner',
        regex: '<\\i\\c*\\s*>',
        empty: '',
      });
    });

    it('rejects unterminated literal strings', () => {
      expectInvalid("a = 'abc", /Unterminated string/);
      expectInvalid("a = 'abc\n'", /Unterminated string/);
    });

    it('parses multi-line basic strings', () => {
      expect(parse('str1 = """\nRoses are red\nViolets are blue"""').str1).toBe(
        'Roses are red\nViolets are blue'
      );
      expect(parse('s = """no leading newline"""').s).toBe('no leading newline');
      expect(parse('s = """\n\nkeeps second newline"""').s).toBe('\nkeeps second newline');
      expect(parse('s = """"""').s).toBe('');
      expect(parse('s = """a\\tb\\u00e9"""').s).toBe('a\tbé');
    });

    it('trims line-ending backslashes', () => {
      const src = [
        'str2 = """',
        'The quick brown \\',
        '',
        '',
        '  fox jumps over \\',
        '    the lazy dog."""',
        'str3 = """\\',
        '       The quick brown \\',
        '       fox jumps over \\',
        '       the lazy dog.\\',
        '       """',
        'ws = """a \\  \t ',
        '   b"""',
        'crlf = """a\\\r\n   b"""',
      ].join('\n');
      expect(parse(src)).toEqual({
        str2: 'The quick brown fox jumps over the lazy dog.',
        str3: 'The quick brown fox jumps over the lazy dog.',
        ws: 'a b',
        crlf: 'ab',
      });
    });

    it('handles quotes inside multi-line basic strings', () => {
      expect(parse('s = """Here are two quotation marks: "". Simple enough."""').s).toBe(
        'Here are two quotation marks: "". Simple enough.'
      );
      expect(parse('s = """Here are three quotation marks: ""\\"."""').s).toBe(
        'Here are three quotation marks: """.'
      );
      expect(parse('s = """"This," she said, "is just a pointless statement.""""').s).toBe(
        '"This," she said, "is just a pointless statement."'
      );
      expect(parse('s = """a"""""').s).toBe('a""');
      expectInvalid('s = """a""""""', /Too many consecutive/);
      expectInvalid('s = """a"""\nb"""', /Expected '='/);
    });

    it('rejects bad multi-line basic strings', () => {
      expectInvalid('s = """abc', /Unterminated multi-line string/);
      expectInvalid('s = """abc\rdef"""', /Bare carriage return in string/);
      expectInvalid('s = """\\q"""', /Invalid escape/);
      expectInvalid('s = """a \\ b"""', /Invalid escape/);
    });

    it('parses multi-line literal strings', () => {
      const src = [
        "regex2 = '''I [dw]on't need \\d{2} apples'''",
        "lines  = '''",
        'The first newline is',
        'trimmed in raw strings.',
        '   All other whitespace',
        '   is preserved.',
        "'''",
        'quot15 = \'\'\'Here are fifteen quotation marks: """""""""""""""\'\'\'',
        "apos15 = \"Here are fifteen apostrophes: '''''''''''''''\"",
        "str = ''''That,' she said, 'is still pointless.''''",
        "crlf = '''\r\na\r\nb'''",
        "bs = '''a\\\nb'''",
      ].join('\n');
      expect(parse(src)).toEqual({
        regex2: "I [dw]on't need \\d{2} apples",
        lines:
          'The first newline is\ntrimmed in raw strings.\n   All other whitespace\n   is preserved.\n',
        quot15: 'Here are fifteen quotation marks: """""""""""""""',
        apos15: "Here are fifteen apostrophes: '''''''''''''''",
        str: "'That,' she said, 'is still pointless.'",
        crlf: 'a\nb',
        bs: 'a\\\nb',
      });
    });

    it('rejects bad multi-line literal strings', () => {
      expectInvalid("s = '''abc", /Unterminated multi-line string/);
      expectInvalid("s = '''a''''''", /Too many consecutive/);
      expectInvalid("s = '''a\rb'''", /Bare carriage return/);
    });
  });

  describe('integers', () => {
    it('parses decimal integers', () => {
      expect(
        parse(
          'a = +99\nb = 42\nc = 0\nd = -17\ne = +0\nf = -0\ng = 1_000\nh = 5_349_221\ni = 1_2_3_4_5'
        )
      ).toEqual({
        a: 99,
        b: 42,
        c: 0,
        d: -17,
        e: 0,
        f: 0,
        g: 1000,
        h: 5349221,
        i: 12345,
      });
    });

    it('parses hex, octal and binary integers', () => {
      expect(
        parse(
          'a = 0xDEADBEEF\nb = 0xdeadbeef\nc = 0xdead_beef\nd = 0o01234567\ne = 0o755\nf = 0b11010110\ng = 0x0\nh = 0b1_0'
        )
      ).toEqual({
        a: 0xdeadbeef,
        b: 0xdeadbeef,
        c: 0xdeadbeef,
        d: 0o1234567,
        e: 0o755,
        f: 0b11010110,
        g: 0,
        h: 2,
      });
    });

    it('returns bigint for 64-bit integers beyond the safe range', () => {
      const result = parse(
        'max = 9223372036854775807\nmin = -9223372036854775808\nsafe = 9007199254740991\nunsafe = 9007199254740992\nhex = 0x7FFFFFFFFFFFFFFF'
      );
      expect(result.max).toBe(9223372036854775807n);
      expect(result.min).toBe(-9223372036854775808n);
      expect(result.safe).toBe(9007199254740991);
      expect(result.unsafe).toBe(9007199254740992n);
      expect(result.hex).toBe(9223372036854775807n);
    });

    it('rejects integers outside the 64-bit range', () => {
      expectInvalid('a = 9223372036854775808', /outside the signed 64-bit range/);
      expectInvalid('a = -9223372036854775809', /outside the signed 64-bit range/);
      expectInvalid('a = 0xFFFFFFFFFFFFFFFF', /outside the signed 64-bit range/);
    });

    it('rejects malformed integers', () => {
      for (const bad of [
        '01',
        '+01',
        '-01',
        '1__000',
        '_1',
        '1_',
        '0x',
        '0xG',
        '+0x1',
        '-0x1',
        '0X1F',
        '0o8',
        '0b2',
        '0x_1',
        '0b1__0',
        '0o',
        '1x',
        '++1',
        '1-1',
        '0_0',
      ]) {
        expectInvalid(`a = ${bad}`, /Invalid value/);
      }
    });
  });

  describe('floats', () => {
    it('parses fractional, exponent and underscore floats', () => {
      expect(
        parse(
          'a = +1.0\nb = 3.1415\nc = -0.01\nd = 5e+22\ne = 1e06\nf = -2E-2\ng = 6.626e-34\nh = 224_617.445_991_228\ni = 0.0\nj = 1e1_0\nk = 0e0\nl = 1E5'
        )
      ).toEqual({
        a: 1,
        b: 3.1415,
        c: -0.01,
        d: 5e22,
        e: 1e6,
        f: -0.02,
        g: 6.626e-34,
        h: 224617.445991228,
        i: 0,
        j: 1e10,
        k: 0,
        l: 1e5,
      });
    });

    it('parses signed zero and special floats', () => {
      const result = parse(
        'a = -0.0\nb = +0.0\nc = inf\nd = +inf\ne = -inf\nf = nan\ng = +nan\nh = -nan'
      );
      expect(Object.is(result.a, -0)).toBe(true);
      expect(Object.is(result.b, 0)).toBe(true);
      expect(result.c).toBe(Infinity);
      expect(result.d).toBe(Infinity);
      expect(result.e).toBe(-Infinity);
      expect(result.f).toBeNaN();
      expect(result.g).toBeNaN();
      expect(result.h).toBeNaN();
    });

    it('rejects malformed floats', () => {
      for (const bad of [
        '.7',
        '7.',
        '3.e+20',
        '1e',
        '1e+',
        '1.5e',
        '03.14',
        '1._5',
        '1_.5',
        '1.5_',
        '1e_5',
        '1e5_',
        'Inf',
        'NaN',
        'infinity',
        '1.2.3',
        '+-1.0',
        '1.0e1.0',
      ]) {
        expectInvalid(`a = ${bad}`, /Invalid value/);
      }
    });
  });

  describe('booleans', () => {
    it('parses true and false', () => {
      expect(parse('a = true\nb = false')).toEqual({ a: true, b: false });
    });

    it('rejects other spellings', () => {
      expectInvalid('a = tru', /booleans must be lowercase/);
      expectInvalid('a = fals', /booleans must be lowercase/);
      expectInvalid('a = True', /Invalid value/);
      expectInvalid('a = FALSE', /Invalid value/);
    });
  });

  describe('dates and times', () => {
    it('parses offset date-times as Date objects', () => {
      const result = parse(
        [
          'odt1 = 1979-05-27T07:32:00Z',
          'odt2 = 1979-05-27T00:32:00-07:00',
          'odt3 = 1979-05-27T00:32:00.999999-07:00',
          'odt4 = 1979-05-27 07:32:00Z',
          'odt5 = 1979-05-27t07:32:00z',
          'odt6 = 1979-05-27T07:32:00.5+05:30',
          'odt7 = 0001-01-01T00:00:00Z',
        ].join('\n')
      );
      expect(result.odt1).toEqual(new Date('1979-05-27T07:32:00Z'));
      expect(result.odt2).toEqual(new Date('1979-05-27T07:32:00Z'));
      expect(result.odt3).toEqual(new Date('1979-05-27T07:32:00.999Z'));
      expect(result.odt4).toEqual(new Date('1979-05-27T07:32:00Z'));
      expect(result.odt5).toEqual(new Date('1979-05-27T07:32:00Z'));
      expect(result.odt6).toEqual(new Date('1979-05-27T02:02:00.500Z'));
      expect((result.odt7 as Date).toISOString()).toBe('0001-01-01T00:00:00.000Z');
    });

    it('parses local date-times, dates and times as strings', () => {
      expect(
        parse(
          'ldt1 = 1979-05-27T07:32:00\nldt2 = 1979-05-27 00:32:00.999999\nld = 1979-05-27\nlt1 = 07:32:00\nlt2 = 00:32:00.999999\nleap = 2000-02-29\nls = 23:59:60'
        )
      ).toEqual({
        ldt1: '1979-05-27T07:32:00',
        ldt2: '1979-05-27 00:32:00.999999',
        ld: '1979-05-27',
        lt1: '07:32:00',
        lt2: '00:32:00.999999',
        leap: '2000-02-29',
        ls: '23:59:60',
      });
    });

    it('parses dates inside arrays and inline tables', () => {
      expect(
        parse('a = [1979-05-27, 07:32:00, 1979-05-27 07:32:00Z]\nb = { d = 2020-01-01 }')
      ).toEqual({
        a: ['1979-05-27', '07:32:00', new Date('1979-05-27T07:32:00Z')],
        b: { d: '2020-01-01' },
      });
    });

    it('does not join a date with a following non-time token', () => {
      expect(parse('d = 1979-05-27 # comment')).toEqual({ d: '1979-05-27' });
      expectInvalid('d = 1979-05-27 x', /Expected newline/);
    });

    it('rejects invalid dates and times', () => {
      for (const bad of [
        '1979-13-01',
        '1979-00-01',
        '1979-01-00',
        '1979-01-32',
        '1979-04-31',
        '2001-02-29',
        '1900-02-29',
        '1979-05-27T24:00:00Z',
        '1979-05-27T23:60:00Z',
        '1979-05-27T23:59:61Z',
        '1979-05-27T00:00:00+24:00',
        '1979-05-27T00:00:00+00:60',
        '24:00:00',
        '12:60:00',
      ]) {
        expectInvalid(`a = ${bad}`, /Invalid (date|time)/);
      }
    });

    it('rejects malformed date-time syntax', () => {
      for (const bad of [
        '1979-5-27',
        '79-05-27',
        '1979-05-27T07:32',
        '07:32',
        '1979-05-27T07:32:00.',
        '1979-05-27T07:32:00+0700',
        '1979-05-27T07:32:00+07',
        '1979-05-27_07:32:00',
        '1979-05-27T7:32:00',
      ]) {
        expectInvalid(`a = ${bad}`);
      }
    });
  });

  describe('arrays', () => {
    it('parses simple, nested and mixed arrays', () => {
      expect(
        parse(
          'integers = [ 1, 2, 3 ]\ncolors = [ "red", "yellow", "green" ]\nnested_arrays_of_ints = [ [ 1, 2 ], [3, 4, 5] ]\nnested_mixed_array = [ [ 1, 2 ], ["a", "b", "c"] ]\nstring_array = [ "all", \'strings\', """are the same""", \'\'\'type\'\'\' ]\nnumbers = [ 0.1, 0.2, 0.5, 1, 2, 5 ]\ncontributors = [\n  "Foo Bar <foo@example.com>",\n  { name = "Baz Qux", email = "bazqux@example.com", url = "https://example.com/bazqux" }\n]\nempty = []\nempty2 = [ ]'
        )
      ).toEqual({
        integers: [1, 2, 3],
        colors: ['red', 'yellow', 'green'],
        nested_arrays_of_ints: [
          [1, 2],
          [3, 4, 5],
        ],
        nested_mixed_array: [
          [1, 2],
          ['a', 'b', 'c'],
        ],
        string_array: ['all', 'strings', 'are the same', 'type'],
        numbers: [0.1, 0.2, 0.5, 1, 2, 5],
        contributors: [
          'Foo Bar <foo@example.com>',
          { name: 'Baz Qux', email: 'bazqux@example.com', url: 'https://example.com/bazqux' },
        ],
        empty: [],
        empty2: [],
      });
    });

    it('allows multi-line arrays with trailing commas and comments', () => {
      const src =
        'a = [ # start\n  1, # one\n  # standalone\n  2\n  , 3, # three\n\n] # end\nb = [\n]\nc = [1,]';
      expect(parse(src)).toEqual({ a: [1, 2, 3], b: [], c: [1] });
    });

    it('rejects malformed arrays', () => {
      expectInvalid('a = [1, 2', /end of input/);
      expectInvalid('a = [1 2]', /Expected ',' or ']'/);
      expectInvalid('a = [,]', /Unexpected character/);
      expectInvalid('a = [1,,2]', /Unexpected character/);
      expectInvalid('a = [1\n', /Expected ',' or ']' in array but found end of input/);
      expectInvalid('a = [1}', /Expected ',' or ']'/);
      expectInvalid('a = [\r1]', /Unexpected character/);
    });

    it('enforces a maximum nesting depth', () => {
      expectInvalid(`a = ${'['.repeat(600)}${']'.repeat(600)}`, /Maximum nesting depth/);
      expect(parse(`a = ${'['.repeat(100)}${']'.repeat(100)}`).a).toBeDefined();
    });
  });

  describe('inline tables', () => {
    it('parses inline tables', () => {
      expect(
        parse(
          'name = { first = "Tom", last = "Preston-Werner" }\npoint = { x = 1, y = 2 }\nanimal = { type.name = "pug" }\nempty = {}\nempty2 = {  }\nnested = { a = { b = { c = 1 } }, d = [ { e = 1 } ] }\ndotted = { a.b = 1, a.c = 2 }'
        )
      ).toEqual({
        name: { first: 'Tom', last: 'Preston-Werner' },
        point: { x: 1, y: 2 },
        animal: { type: { name: 'pug' } },
        empty: {},
        empty2: {},
        nested: { a: { b: { c: 1 } }, d: [{ e: 1 }] },
        dotted: { a: { b: 1, c: 2 } },
      });
    });

    it('rejects malformed inline tables', () => {
      expectInvalid('a = { b = 1, }', /Trailing comma/);
      expectInvalid('a = { b = 1\n}', /inline tables must be on one line/);
      expectInvalid('a = {\nb = 1 }', /Expected a key/);
      expectInvalid('a = { b = 1 c = 2 }', /Expected ',' or '}'/);
      expectInvalid('a = { b = 1', /Expected ',' or '}' in inline table but found end of input/);
      expectInvalid('a = { b = 1, b = 2 }', /Duplicate key/);
      expectInvalid('a = { b.c = 1, b = 2 }', /Duplicate key/);
      expectInvalid('a = { b = {}, b.c = 2 }', /inline table/);
      expectInvalid('a = { b = 1 # c\n}', /Expected ',' or '}'/);
      expectInvalid('a = { , }', /Expected a key/);
    });

    it('treats inline tables as immutable', () => {
      expectInvalid('a = {}\n[a]', /Cannot redefine \[a\]/);
      expectInvalid('a = { b = 1 }\na.c = 2', /Cannot add keys to inline table 'a'/);
      expectInvalid('a = { b = 1 }\n[a.c]', /Cannot extend inline table 'a'/);
      expectInvalid('a = { b = { c = 1 } }\n[a.b.d]', /Cannot extend inline table 'a'/);
      expectInvalid('a = {}\n[[a]]', /Cannot define array of tables/);
      expectInvalid(
        '[product]\ntype = { name = "Nail" }\ntype.edible = false',
        /inline table 'type'/
      );
      expectInvalid(
        '[product]\ntype.name = "Nail"\ntype = { edible = false }',
        /Duplicate key 'type'/
      );
    });
  });

  describe('tables', () => {
    it('parses standard and nested tables', () => {
      const src = [
        '[table-1]',
        'key1 = "some string"',
        'key2 = 123',
        '',
        '[table-2]',
        'key1 = "another string"',
        'key2 = 456',
        '',
        '[dog."tater.man"]',
        'type.name = "pug"',
        '',
        '[ j . "ʞ" . \'l\' ]',
        '[a.b.c]',
        '[ d.e.f ]',
        '[ g .  h  . i ]',
        '[empty]',
      ].join('\n');
      expect(parse(src)).toEqual({
        'table-1': { key1: 'some string', key2: 123 },
        'table-2': { key1: 'another string', key2: 456 },
        dog: { 'tater.man': { type: { name: 'pug' } } },
        j: { ʞ: { l: {} } },
        a: { b: { c: {} } },
        d: { e: { f: {} } },
        g: { h: { i: {} } },
        empty: {},
      });
    });

    it('allows defining super-tables after sub-tables', () => {
      expect(parse('[x.y.z.w]\n[x]\na = 1')).toEqual({ x: { y: { z: { w: {} } }, a: 1 } });
      expect(parse('[a.b.c]\nanswer = 42\n[a]\nbetter = 43')).toEqual({
        a: { b: { c: { answer: 42 } }, better: 43 },
      });
    });

    it('allows out-of-order tables', () => {
      expect(parse('[fruit.apple]\n[animal]\n[fruit.orange]')).toEqual({
        fruit: { apple: {}, orange: {} },
        animal: {},
      });
    });

    it('allows sub-tables under dotted-key tables', () => {
      const src =
        '[fruit]\napple.color = "red"\napple.taste.sweet = true\n[fruit.apple.texture]\nsmooth = true';
      expect(parse(src)).toEqual({
        fruit: { apple: { color: 'red', taste: { sweet: true }, texture: { smooth: true } } },
      });
    });

    it('rejects table redefinitions', () => {
      expectInvalid(
        '[fruit]\napple = "red"\n[fruit]\norange = "orange"',
        /Cannot redefine \[fruit\]/
      );
      expectInvalid(
        '[fruit]\napple = "red"\n[fruit.apple]\ntexture = "smooth"',
        /Cannot redefine \[fruit.apple\]/
      );
      expectInvalid('[a.b]\n[a]\n[a]', /Cannot redefine \[a\]/);
      expectInvalid('[a]\nb = 1\n[a.b]', /Cannot redefine/);
      expectInvalid('a = 1\n[a]', /Cannot redefine/);
      expectInvalid('a = 1\n[a.b]', /already defined as a non-table value/);
      expectInvalid('[a]\n[a.b]\n[a.b]', /Cannot redefine \[a.b\]/);
    });

    it('rejects headers that redefine dotted-key tables', () => {
      expectInvalid(
        '[fruit]\napple.color = "red"\n[fruit.apple]',
        /Cannot redefine \[fruit.apple\]/
      );
      expectInvalid('[fruit]\napple.taste.sweet = true\n[fruit.apple.taste]', /Cannot redefine/);
      expectInvalid('a.b = 1\n[a]', /Cannot redefine \[a\]/);
    });

    it('rejects dotted keys that extend header-defined tables', () => {
      expectInvalid(
        '[a.b.c]\nz = 9\n[a]\nb.c.t = "x"',
        /Cannot add keys to table 'b' using dotted keys/
      );
      expectInvalid('[a.b.c.d]\nz = 9\n[a]\nb.c.d.k.t = "x"', /using dotted keys/);
      expectInvalid('[a.b]\n[a]\nb.c = 1', /using dotted keys/);
    });

    it('rejects malformed headers', () => {
      expectInvalid('[]', /Expected a key/);
      expectInvalid('[a', /Expected '\]'/);
      expectInvalid('[a\n]', /Expected '\]'/);
      expectInvalid('[a.]', /Expected a key/);
      expectInvalid('[a b]', /Expected '\]'/);
      expectInvalid('[a]]', /Expected newline/);
      expectInvalid('[ [a]]', /Expected a key/);
      expectInvalid('[a] b = 1', /Expected newline/);
      expectInvalid('["""a"""]', /Multi-line strings cannot be used as keys/);
    });
  });

  describe('arrays of tables', () => {
    it('parses arrays of tables', () => {
      const src = [
        '[[products]]',
        'name = "Hammer"',
        'sku = 738594937',
        '',
        '[[products]]  # empty table within the array',
        '',
        '[[products]]',
        'name = "Nail"',
        'sku = 284758393',
        'color = "gray"',
      ].join('\n');
      expect(parse(src)).toEqual({
        products: [
          { name: 'Hammer', sku: 738594937 },
          {},
          { name: 'Nail', sku: 284758393, color: 'gray' },
        ],
      });
    });

    it('parses nested arrays of tables and sub-tables', () => {
      const src = [
        '[[fruits]]',
        'name = "apple"',
        '',
        '[fruits.physical]  # subtable',
        'color = "red"',
        'shape = "round"',
        '',
        '[[fruits.varieties]]  # nested array of tables',
        'name = "red delicious"',
        '',
        '[[fruits.varieties]]',
        'name = "granny smith"',
        '',
        '[[fruits]]',
        'name = "banana"',
        '',
        '[[fruits.varieties]]',
        'name = "plantain"',
        '',
        '[fruits.physical]',
        'color = "yellow"',
      ].join('\n');
      expect(parse(src)).toEqual({
        fruits: [
          {
            name: 'apple',
            physical: { color: 'red', shape: 'round' },
            varieties: [{ name: 'red delicious' }, { name: 'granny smith' }],
          },
          { name: 'banana', varieties: [{ name: 'plantain' }], physical: { color: 'yellow' } },
        ],
      });
    });

    it('parses [[a.b]] with implicit parents and later super-table', () => {
      expect(parse('[[a.b]]\nx = 1\n[a]\ny = 2')).toEqual({ a: { b: [{ x: 1 }], y: 2 } });
      expect(parse('[[a.b.c]]\n[[a.b.c]]\nn = 2\n[a.b.c.d]\ne = 1')).toEqual({
        a: { b: { c: [{}, { n: 2, d: { e: 1 } }] } },
      });
    });

    it('allows dotted keys inside array-of-tables elements', () => {
      expect(parse('[[a]]\nb.c = 1\n[[a]]\nb.c = 2')).toEqual({
        a: [{ b: { c: 1 } }, { b: { c: 2 } }],
      });
    });

    it('rejects array-of-tables conflicts', () => {
      expectInvalid('fruits = []\n[[fruits]]', /Cannot define array of tables \[\[fruits\]\]/);
      expectInvalid(
        '[[fruits]]\nname = "apple"\n[[fruits.varieties]]\nname = "red"\n[fruits.varieties]\nname = "granny"',
        /already an array of tables/
      );
      expectInvalid(
        '[fruit.physical]\ncolor = "red"\n[[fruit]]\nname = "apple"',
        /Cannot define array of tables/
      );
      expectInvalid('[[a]]\n[a]', /already an array of tables/);
      expectInvalid('[a]\n[[a]]', /Cannot define array of tables/);
      expectInvalid('a = [{ b = 1 }]\n[a.c]', /Cannot extend static array 'a'/);
      expectInvalid('a = [{ b = 1 }]\n[[a.c]]', /Cannot extend static array/);
      expectInvalid('[[a.b]]\n[a]\nb.y = 2', /non-table value/);
      expectInvalid(
        '[[a]]\nb = 1\n[[a.b]]',
        /already defined as a non-table value|Cannot define array/
      );
      expectInvalid('[[a]\n', /Expected '\]\]'/);
      expectInvalid('[[a] ]', /Expected '\]\]'/);
    });
  });

  describe('error reporting', () => {
    it('reports file, line and column', () => {
      const error = parseError('a = 1\nb = 2\n  c = @');
      expect(error.file).toBe('test.toml');
      expect(error.line).toBe(3);
      expect(error.column).toBe(7);
      expect(error.code).toBe('PARSE_ERROR');
      expect(error.message).toContain('line 3, column 7');
    });

    it('reports the key position for duplicate keys', () => {
      const error = parseError('a = 1\n\n  a = 2');
      expect(error.line).toBe(3);
      expect(error.column).toBe(3);
    });

    it('reports the header position for table redefinitions', () => {
      const error = parseError('[a]\n[b]\n[a]');
      expect(error.line).toBe(3);
      expect(error.column).toBe(1);
    });

    it('reports the opening position of unterminated strings', () => {
      const error = parseError('a = 1\nb = """\nabc\n');
      expect(error.line).toBe(2);
      expect(error.column).toBe(5);
    });

    it('describes end of input', () => {
      expect(parseError('a = [').message).toMatch(/end of input/);
    });
  });

  describe('full documents', () => {
    it('parses the TOML spec example', () => {
      const src = `# This is a TOML document

title = "TOML Example"

[owner]
name = "Tom Preston-Werner"
dob = 1979-05-27T07:32:00-08:00

[database]
enabled = true
ports = [ 8000, 8001, 8002 ]
data = [ ["delta", "phi"], [3.14] ]
temp_targets = { cpu = 79.5, case = 72.0 }

[servers]

[servers.alpha]
ip = "10.0.0.1"
role = "frontend"

[servers.beta]
ip = "10.0.0.2"
role = "backend"
`;
      expect(parse(src)).toEqual({
        title: 'TOML Example',
        owner: { name: 'Tom Preston-Werner', dob: new Date('1979-05-27T15:32:00Z') },
        database: {
          enabled: true,
          ports: [8000, 8001, 8002],
          data: [['delta', 'phi'], [3.14]],
          temp_targets: { cpu: 79.5, case: 72 },
        },
        servers: {
          alpha: { ip: '10.0.0.1', role: 'frontend' },
          beta: { ip: '10.0.0.2', role: 'backend' },
        },
      });
    });
  });

  describe('stringify', () => {
    const roundTrip = (data: Record<string, unknown>): unknown => parse(tomlParser.stringify(data));

    it('emits scalars first, then tables', () => {
      const out = tomlParser.stringify({
        db: { host: 'localhost', port: 5432 },
        name: 'app',
        debug: true,
      });
      expect(out).toBe('name = "app"\ndebug = true\n\n[db]\nhost = "localhost"\nport = 5432\n');
    });

    it('returns an empty string for an empty object', () => {
      expect(tomlParser.stringify({})).toBe('');
    });

    it('throws for non-object roots', () => {
      for (const bad of [null, undefined, 1, 'str', true, [1, 2], new Date()]) {
        expect(() => tomlParser.stringify(bad)).toThrow(TypeError);
      }
    });

    it('emits nested tables and skips headers for pure parent tables', () => {
      const data = { a: { b: { c: 1 } }, x: { y: 1, z: { w: 2 } }, e: {} };
      const out = tomlParser.stringify(data);
      expect(out).toBe('[a.b]\nc = 1\n\n[x]\ny = 1\n\n[x.z]\nw = 2\n\n[e]\n');
      expect(roundTrip(data)).toEqual(data);
    });

    it('emits arrays of tables', () => {
      const data = {
        title: 't',
        servers: [
          { name: 'a', tags: ['x'], meta: { region: 'eu' } },
          {},
          { name: 'c', ports: [{ p: 1 }, { p: 2 }] },
        ],
      };
      const out = tomlParser.stringify(data);
      expect(out).toContain('[[servers]]\nname = "a"');
      expect(out).toContain('[servers.meta]\nregion = "eu"');
      expect(out).toContain('[[servers.ports]]\np = 1');
      expect(roundTrip(data)).toEqual(data);
    });

    it('uses inline arrays/tables for mixed and nested arrays', () => {
      const data = {
        mixed: [1, 'two', { three: 3, skip: null }, [4], {}],
        empty: [],
        deep: [[{ a: 1 }]],
      };
      const out = tomlParser.stringify(data);
      expect(out).toContain('mixed = [1, "two", { three = 3 }, [4], {}]');
      expect(out).toContain('empty = []');
      expect(out).toContain('deep = [[{ a = 1 }]]');
      expect(roundTrip(data)).toEqual({ ...data, mixed: [1, 'two', { three: 3 }, [4], {}] });
    });

    it('quotes keys when needed', () => {
      const data = {
        'a.b': 1,
        'with space': 2,
        '': 3,
        ü: 4,
        bare_key: 5,
        'tab\tkey': 6,
        'q"uote': { 'x.y': { z: 1 } },
      };
      const out = tomlParser.stringify(data);
      expect(out).toContain('"a.b" = 1');
      expect(out).toContain('"with space" = 2');
      expect(out).toContain('"" = 3');
      expect(out).toContain('"ü" = 4');
      expect(out).toContain('bare_key = 5');
      expect(out).toContain('"tab\\tkey" = 6');
      expect(out).toContain('["q\\"uote"."x.y"]');
      expect(roundTrip(data)).toEqual(data);
    });

    it('escapes strings', () => {
      const data = { s: 'He said "hi"\\ \n\t\r\b\f \u0000 \u001f \u007f é 😀' };
      const out = tomlParser.stringify(data);
      expect(out).toBe('s = "He said \\"hi\\"\\\\ \\n\\t\\r\\b\\f \\u0000 \\u001F \\u007F é 😀"\n');
      expect(roundTrip(data)).toEqual(data);
    });

    it('serializes numbers, bigints, booleans and dates', () => {
      const date = new Date('2024-01-02T03:04:05.678Z');
      const data = {
        int: 42,
        neg: -7,
        float: 3.5,
        small: 1e-7,
        huge: 1e300,
        bigFloat: 2 ** 60,
        big: 9223372036854775807n,
        inf: Infinity,
        ninf: -Infinity,
        bool: false,
        date,
      };
      const out = tomlParser.stringify(data);
      expect(out).toContain('date = 2024-01-02T03:04:05.678Z');
      expect(out).toContain('bigFloat = 1152921504606847000.0');
      expect(out).toContain('inf = inf\nninf = -inf');
      expect(roundTrip(data)).toEqual(data);

      const special = roundTrip({ nan: NaN, negZero: -0 }) as Record<string, number>;
      expect(special.nan).toBeNaN();
      expect(Object.is(special.negZero, -0)).toBe(true);
    });

    it('rejects values TOML cannot represent', () => {
      expect(() => tomlParser.stringify({ a: [1, null] })).toThrow(/null inside a TOML array/);
      expect(() => tomlParser.stringify({ a: [undefined] })).toThrow(
        /undefined inside a TOML array/
      );
      expect(() => tomlParser.stringify({ a: [() => 1] })).toThrow(/function inside a TOML array/);
      expect(() => tomlParser.stringify({ a: 2n ** 63n })).toThrow(/64-bit/);
      expect(() => tomlParser.stringify({ a: -(2n ** 63n) - 1n })).toThrow(/64-bit/);
      expect(() => tomlParser.stringify({ a: new Date('nope') })).toThrow(/invalid Date/);
    });

    it('omits null, undefined, function and symbol properties', () => {
      const out = tomlParser.stringify({
        a: null,
        b: undefined,
        c: () => 1,
        d: Symbol('x'),
        e: 1,
        t: { n: null },
      });
      expect(out).toBe('e = 1\n\n[t]\n');
    });

    it('detects circular structures', () => {
      const obj: Record<string, unknown> = { a: 1 };
      obj.self = obj;
      expect(() => tomlParser.stringify(obj)).toThrow(/circular/);
      const arr: unknown[] = [];
      arr.push(arr);
      expect(() => tomlParser.stringify({ arr })).toThrow(/circular/);
      const inline: Record<string, unknown> = {};
      inline.me = inline;
      expect(() => tomlParser.stringify({ list: [1, inline] })).toThrow(/circular/);
    });

    it('allows shared (non-circular) references', () => {
      const shared = { v: 1 };
      expect(roundTrip({ a: shared, b: shared, c: [shared, 1] })).toEqual({
        a: shared,
        b: shared,
        c: [shared, 1],
      });
    });

    it('round-trips a realistic config', () => {
      const data = {
        name: 'service',
        version: '1.2.3',
        enabled: true,
        ratio: 0.75,
        tags: ['a', 'b'],
        matrix: [
          [1, 2],
          [3, 4],
        ],
        database: {
          host: 'db.local',
          port: 5432,
          options: { ssl: true, 'pool.size': 10 },
          replicas: [{ host: 'r1' }, { host: 'r2', weight: 2 }],
        },
        __proto__x: { safe: true },
      };
      expect(roundTrip(data)).toEqual(data);
    });

    it('round-trips an own __proto__ key without pollution', () => {
      const data = parse('[__proto__]\npolluted = true');
      const out = tomlParser.stringify(data);
      expect(out).toBe('[__proto__]\npolluted = true\n');
      expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    });
  });
});
