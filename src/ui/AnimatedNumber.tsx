import React, { useEffect, useRef, useState } from 'react';
import { animate, useReducedMotion } from 'motion/react';

/** Counts smoothly from the previous value to the new one (e.g. a balance after a win). */
export const AnimatedNumber: React.FC<{ value: number; format: (n: number) => string; className?: string }> = ({
  value,
  format,
  className,
}) => {
  const [shown, setShown] = useState(value);
  const from = useRef(value);
  const reduce = useReducedMotion();

  useEffect(() => {
    if (reduce || from.current === value) {
      from.current = value;
      setShown(value);
      return;
    }
    const controls = animate(from.current, value, {
      duration: 0.8,
      ease: [0.22, 1, 0.36, 1],
      onUpdate: (v) => setShown(v),
    });
    from.current = value;
    return () => controls.stop();
  }, [value, reduce]);

  return <span className={className}>{format(shown)}</span>;
};
