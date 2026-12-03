import { useLayoutEffect, useRef } from 'react';

import { sliderFill } from '../../utils/sliderFill.ts';

interface Props {
  value: number;
  min?: number;
  max: number;
  step: number;
  label: string;
  id?: string;
  /** Greyed out and not operable (the reason goes in the element `describedBy` names). */
  disabled?: boolean;
  describedBy?: string;
  onInput: (value: number) => void;
  onCommit: (value: number) => void;
  onCancel: () => void;
}

/** A range input whose filled part follows the value (`onCommit` fires on release). */
export function RangeSlider({
  value,
  min = 0,
  max,
  step,
  label,
  id,
  disabled,
  describedBy,
  onInput,
  onCommit,
  onCancel,
}: Props) {
  const ref = useRef<HTMLInputElement>(null);

  // Set through the CSSOM: the page's CSP allows no inline style attributes.
  useLayoutEffect(() => {
    ref.current?.style.setProperty('--fill', sliderFill(value, min, max));
  }, [value, min, max]);

  useLayoutEffect(() => {
    const input = ref.current;
    if (!input) return;
    // Native change follows the final input event, including when a touch tap
    // produces that input after pointerup.
    const commit = () => onCommit(input.valueAsNumber);
    input.addEventListener('change', commit);
    return () => input.removeEventListener('change', commit);
  }, [onCommit]);

  return (
    <input
      ref={ref}
      id={id}
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      aria-label={label}
      disabled={disabled}
      aria-describedby={describedBy}
      onInput={(e) => onInput(e.currentTarget.valueAsNumber)}
      onPointerCancel={onCancel}
      onBlur={onCancel}
    />
  );
}
