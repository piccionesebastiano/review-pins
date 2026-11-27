'use client';
import { useEffect, useState } from 'react';

/** Like many modal sheets, it makes every other child of <body> inert while open. */
export function Sheet() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const others = Array.from(document.body.children).filter(element => !element.querySelector('.sheet'));
    others.forEach(element => element.setAttribute('inert', ''));
    return () => others.forEach(element => element.removeAttribute('inert'));
  }, [open]);
  return <>
    <button type="button" onClick={() => setOpen(true)}>Open sheet</button>
    {open && <div className="sheet" role="dialog" aria-label="Booking"><h2>Your booking</h2>
      <button type="button" onClick={() => setOpen(false)}>Close sheet</button></div>}
  </>;
}
