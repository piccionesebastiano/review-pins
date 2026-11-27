import { vi } from 'vitest';

/** jsdom has no layout: give elements a box and make hit-testing return what the test says is under the pointer. */
export function installLayout() {
  let under: Element[] = [];
  Object.defineProperty(document, 'elementsFromPoint', { configurable: true, value: vi.fn(() => under) });
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
  Element.prototype.scrollIntoView = vi.fn();
  // jsdom does not reflect `inert` to the attribute: emulate the browser so MutationObserver sees it.
  Object.defineProperty(HTMLElement.prototype, 'inert', {
    configurable: true,
    get() { return (this as HTMLElement).hasAttribute('inert'); },
    set(value: boolean) { if (value) (this as HTMLElement).setAttribute('inert', ''); else (this as HTMLElement).removeAttribute('inert'); },
  });
  Element.prototype.setPointerCapture = vi.fn();
  Element.prototype.releasePointerCapture = vi.fn();
  Element.prototype.hasPointerCapture = vi.fn(() => true);
  return {
    setUnder(elements: Element[]) { under = elements; },
    box(element: Element, rect: { left: number; top: number; width: number; height: number }) {
      element.getBoundingClientRect = () => ({ ...rect, x: rect.left, y: rect.top, right: rect.left + rect.width, bottom: rect.top + rect.height, toJSON: () => rect }) as DOMRect;
    },
  };
}
