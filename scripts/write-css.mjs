// Publishes the widget CSS as dist/styles.css (same source as the injected styles).
import { writeFileSync } from 'node:fs';
import { REVIEW_PINS_CSS } from '../dist/react.js';

writeFileSync(new URL('../dist/styles.css', import.meta.url), REVIEW_PINS_CSS);
