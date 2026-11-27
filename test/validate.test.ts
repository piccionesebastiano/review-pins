import { describe, expect, test } from 'vitest';
import { deviceFor, parseNewComment, parsePagePath, parseStatusChange, ReviewValidationError } from '../src/core/validate';
import { note } from './fixtures';

describe('parseNewComment', () => {
  test('normalises text, rounds ratios and derives the device', () => {
    const parsed = parseNewComment(note());
    expect(parsed).toMatchObject({ elementText: 'Prices and hours', author: 'Giulia', xRatio: 0.1235, device: 'mobile', body: 'Title too small' });
  });

  test('optional fields default to empty strings', () => {
    const { elementText, author, ...rest } = note();
    void elementText; void author;
    expect(parseNewComment(rest)).toMatchObject({ elementText: '', author: '' });
  });

  test.each([
    ['blank body', { body: '   ' }, 'body'],
    ['too long body', { body: 'x'.repeat(2001) }, 'body'],
    ['absolute URL as path', { pagePath: 'https://evil.example/' }, 'pagePath'],
    ['path with query', { pagePath: '/a?b=1' }, 'pagePath'],
    ['ratio above 1', { xRatio: 2 }, 'xRatio'],
    ['NaN ratio', { yRatio: Number.NaN }, 'yRatio'],
    ['tiny viewport', { viewportWidth: 50 }, 'viewportWidth'],
    ['fractional viewport', { viewportHeight: 800.5 }, 'viewportHeight'],
    ['unknown field', { extra: 'x' }, 'extra'],
    ['selector as number', { selector: 3 }, 'selector'],
    ['empty selector', { selector: '  ' }, 'selector'],
    ['selector too long', { selector: 'a'.repeat(601) }, 'selector'],
    ['author as number', { author: 1 }, 'author'],
  ])('refuses %s', (_label, overrides, field) => {
    expect(() => parseNewComment(note(overrides))).toThrow(ReviewValidationError);
    try { parseNewComment(note(overrides)); } catch (error) { expect((error as ReviewValidationError).field).toBe(field); }
  });

  test.each([null, 'text', [1], 3])('refuses a non-object body (%s)', value => {
    expect(() => parseNewComment(value)).toThrow(ReviewValidationError);
  });
});

test('deviceFor follows the viewport width', () => {
  expect(deviceFor(390)).toBe('mobile');
  expect(deviceFor(767)).toBe('mobile');
  expect(deviceFor(768)).toBe('tablet');
  expect(deviceFor(1023)).toBe('tablet');
  expect(deviceFor(1440)).toBe('desktop');
});

test('parsePagePath accepts only site paths', () => {
  expect(parsePagePath('/a/b')).toBe('/a/b');
  expect(() => parsePagePath('')).toThrow();
  expect(() => parsePagePath('/' + 'a'.repeat(300))).toThrow();
  expect(() => parsePagePath(42)).toThrow();
});

test('parseStatusChange validates id and status', () => {
  const id = '0F8FAD5B-D9CB-469F-A165-70867728950E';
  expect(parseStatusChange({ id, status: 'DONE' })).toEqual({ id: id.toLowerCase(), status: 'DONE' });
  expect(() => parseStatusChange({ id: 'nope', status: 'DONE' })).toThrow(/id/);
  expect(() => parseStatusChange({ id, status: 'CLOSED' })).toThrow(/status/);
  expect(() => parseStatusChange({ id, status: 'DONE', more: 1 })).toThrow(/more/);
});

test('control characters (terminal escapes) are removed; tabs and newlines kept in the body', () => {
  const parsed = parseNewComment(note({ body: 'a\u001b]0;pwn\u0007b\tc\nd', author: 'Gi\u009bulia', elementText: 'x\u0000y', selector: 'h1\u001b' }));
  expect(parsed.body).toBe('a]0;pwnb\tc\nd');
  expect(parsed.author).toBe('Giulia');
  expect(parsed.elementText).toBe('xy');
  expect(parsed.selector).toBe('h1');
  expect(() => parseNewComment(note({ body: '\u001b\u0007' }))).toThrow(/body/);
});

test('long single-line fields are cut by code point, never inside an emoji', () => {
  const parsed = parseNewComment(note({ author: `${'a'.repeat(59)}😀😀` }));
  expect(Array.from(parsed.author)).toHaveLength(60);
  expect(parsed.author.endsWith('😀')).toBe(true);
});
