'use client';
import { useEffect, useState } from 'react';
import { pinPosition, type PinPosition } from './element-anchor';
import type { ReviewComment } from '../core/types';
import type { ReviewMessages } from './messages';

interface ReviewPinsProps {
  comments: ReviewComment[];
  selected: string | null;
  onSelect: (comment: ReviewComment) => void;
  messages: ReviewMessages;
}

/** Numbered pins drawn over the commented elements; positions follow layout changes (fonts, images, resize). */
export function ReviewPins({ comments, selected, onSelect, messages }: ReviewPinsProps) {
  const [positions, setPositions] = useState<Record<string, PinPosition>>({});

  useEffect(() => {
    if (!comments.length) { setPositions({}); return; }
    let frame = 0;
    const measure = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => setPositions(Object.fromEntries(
        comments.map(comment => [comment.id, pinPosition(comment.selector, comment.xRatio, comment.yRatio)]))));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(document.body);
    window.addEventListener('resize', measure);
    // Capture: also scrolling inside panels (booking sheet, carousels) moves the pins.
    document.addEventListener('scroll', measure, { capture: true, passive: true });
    document.addEventListener('transitionend', measure, true);
    const timer = window.setInterval(measure, 1000);
    return () => {
      cancelAnimationFrame(frame); observer.disconnect(); window.clearInterval(timer);
      window.removeEventListener('resize', measure);
      document.removeEventListener('scroll', measure, true);
      document.removeEventListener('transitionend', measure, true);
    };
  }, [comments]);

  return <div className="rv-pins" aria-label={messages.pinsLabel}>
    {comments.map((comment, index) => {
      const position = positions[comment.id];
      if (!position?.visible) return null;
      return <button key={comment.id} type="button"
        className={`rv-pin rv-pin-${comment.device}${comment.status === 'DONE' ? ' rv-pin-done' : ''}${selected === comment.id ? ' rv-pin-selected' : ''}`}
        style={{ top: position.top, left: position.left }} onClick={() => onSelect(comment)}
        aria-label={messages.pinLabel(index + 1, comment.body.slice(0, 60))}>
        {index + 1}
      </button>;
    })}
  </div>;
}
