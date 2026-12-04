import { useEffect, useId, useRef, useState } from 'react';

import { getLocale } from '../i18n';
import './hold-button.css';

const holdMs = 1000;

export function HoldButton({ label, reason, onConfirm, fullWidth = false }: {
  label: string;
  reason?: string;
  onConfirm: () => void;
  fullWidth?: boolean;
}) {
  const hint = useId();
  const turkish = getLocale() === 'tr';
  const [phase, setPhase] = useState<'idle' | 'holding' | 'ready'>('idle');
  const press = useRef<{ input: string; start: number; timer: number } | null>(null);

  function cancel() {
    window.clearTimeout(press.current?.timer);
    press.current = null;
    setPhase('idle');
  }

  useEffect(() => {
    window.addEventListener('blur', cancel);
    document.addEventListener('visibilitychange', cancel);
    return () => {
      window.clearTimeout(press.current?.timer);
      window.removeEventListener('blur', cancel);
      document.removeEventListener('visibilitychange', cancel);
    };
  }, []);

  function begin(input: string) {
    if (press.current) return;
    press.current = { input, start: performance.now(), timer: window.setTimeout(() => setPhase('ready'), holdMs) };
    setPhase('holding');
  }

  function release(input: string) {
    if (press.current?.input !== input) return;
    const complete = performance.now() - press.current.start >= holdMs;
    cancel();
    if (complete) onConfirm();
  }

  return <button type="button" className="call-hold" data-full={fullWidth} data-phase={phase}
    aria-label={label} aria-describedby={hint}
    onPointerDown={event => {
      if (!event.isPrimary || event.button !== 0) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      begin(String(event.pointerId));
    }}
    onPointerMove={event => {
      if (press.current?.input !== String(event.pointerId)) return;
      const box = event.currentTarget.getBoundingClientRect();
      if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) cancel();
    }}
    onPointerUp={event => release(String(event.pointerId))}
    onPointerCancel={cancel} onLostPointerCapture={cancel} onBlur={cancel}
    onContextMenu={event => event.preventDefault()}
    onKeyDown={event => {
      if (event.key === 'Escape') cancel();
      if (event.key !== ' ' && event.key !== 'Enter') return;
      event.preventDefault();
      if (!event.repeat) begin(event.key);
    }}
    onKeyUp={event => {
      if (event.key !== ' ' && event.key !== 'Enter') return;
      event.preventDefault();
      release(event.key);
    }}>
    <span>{label}</span>
    <small id={hint}>{reason && <>{reason} </>}{phase === 'ready' ? (turkish ? 'Onaylamak için bırak' : 'Release to confirm') : (turkish ? '1 sn basılı tut' : 'Hold for 1 second')}</small>
  </button>;
}
