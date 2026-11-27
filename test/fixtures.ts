export const note = (overrides: Record<string, unknown> = {}) => ({
  pagePath: '/products/abc', selector: 'main > section:nth-of-type(2) > h2', elementText: '  Prices   and  hours ',
  xRatio: 0.123456, yRatio: 0.5, viewportWidth: 390, viewportHeight: 844, author: ' Giulia ', body: 'Title too small',
  ...overrides,
});
