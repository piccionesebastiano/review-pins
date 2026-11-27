// @vitest-environment jsdom
import { beforeEach, expect, test } from 'vitest';
import { elementLabel, elementUnder, findAnchor, insideWidget, pinPosition, selectorFor } from '../src/react/element-anchor';
import { installLayout } from './setup-dom';

const layout = installLayout();
beforeEach(() => {
  document.body.innerHTML = `
    <main><section><h2>A</h2></section><section id="prices"><p>one</p><p aria-label="Second   paragraph">two</p></section>
    <section id=":r1:"><span>react id</span></section><div data-review-widget><button>w</button></div></main>`;
});

test('selectorFor stops at the nearest stable id and uses nth-of-type among siblings', () => {
  const second = document.querySelectorAll('#prices p')[1]!;
  expect(selectorFor(second)).toBe('#prices > p:nth-of-type(2)');
  expect(findAnchor(selectorFor(second))).toBe(second);
  const heading = document.querySelector('h2')!;
  expect(selectorFor(heading)).toBe('body > main > section:nth-of-type(1) > h2');
  const span = document.querySelector('span')!;
  expect(selectorFor(span)).toBe('body > main > section:nth-of-type(3) > span');
  expect(findAnchor(selectorFor(span))).toBe(span);
});

test('findAnchor tolerates invalid selectors', () => {
  expect(findAnchor('##')).toBeNull();
});

test('elementLabel prefers aria-label and collapses whitespace', () => {
  expect(elementLabel(document.querySelectorAll('#prices p')[1]!)).toBe('Second paragraph');
  const long = document.createElement('p');
  long.textContent = 'x'.repeat(300);
  expect(elementLabel(long)).toHaveLength(120);
});

test('the widget itself is never picked', () => {
  const button = document.querySelector('[data-review-widget] button')!;
  const heading = document.querySelector('h2')!;
  expect(insideWidget(button)).toBe(true);
  expect(insideWidget(null)).toBe(false);
  layout.setUnder([button, heading, document.body, document.documentElement]);
  expect(elementUnder(1, 1)).toBe(heading);
  layout.setUnder([document.body]);
  expect(elementUnder(1, 1)).toBeNull();
});

test('pinPosition: placed inside the element when visible, hidden otherwise', () => {
  const heading = document.querySelector('h2')!;
  const selector = selectorFor(heading);
  expect(pinPosition(selector, 0.5, 0.5).visible).toBe(false); // no layout box
  layout.box(heading, { left: 100, top: 50, width: 200, height: 40 });
  layout.setUnder([heading]);
  expect(pinPosition(selector, 0.25, 1)).toEqual({ left: 150, top: 90, visible: true });
  layout.setUnder([document.querySelector('#prices p')!]); // covered by something else
  expect(pinPosition(selector, 0.5, 0.5).visible).toBe(false);
  expect(pinPosition('#missing', 0.5, 0.5).visible).toBe(false);
});

test('deep trees still resolve to the picked element', () => {
  document.body.innerHTML = `${'<div>'.repeat(15)}<span>deep</span>${'</div>'.repeat(15)}`;
  const span = document.querySelector('span')!;
  const selector = selectorFor(span);
  expect(selector.startsWith('body > div')).toBe(true);
  expect(findAnchor(selector)).toBe(span);
});

test('very deep trees are cut to the API limit and still match', () => {
  const siblings = '<i></i>'.repeat(2);
  document.body.innerHTML = `${`<div>${siblings}<section>`.repeat(60)}<b>x</b>${'</section></div>'.repeat(60)}`;
  const target = document.querySelector('b')!;
  const selector = selectorFor(target);
  expect(selector.length).toBeLessThanOrEqual(600);
  expect(selector.startsWith('body')).toBe(false);
  expect(findAnchor(selector)).toBe(target);
});
