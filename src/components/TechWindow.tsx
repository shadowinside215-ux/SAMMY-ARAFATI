import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { prefersReducedMotion } from '../three/webglUtils';

interface TechWindowProps {
  children: React.ReactNode;
  className?: string;
  delay?: number;
}

/**
 * Bidirectional advanced technological window pop-up.
 * Observes a static outer wrapper so 3D transforms never cause edge flicker,
 * unfolds smoothly with 3D perspective + blur-to-sharp lock-in + directional
 * crimson optical scan sweep both when scrolling down and scrolling back up.
 */
export const TechWindow: React.FC<TechWindowProps> = ({
  children,
  className = '',
  delay = 0,
}) => {
  const outerRef = useRef<HTMLDivElement>(null);
  const [reduced] = useState(() => prefersReducedMotion());
  const [visible, setVisible] = useState(() => reduced);
  const [entryDirection, setEntryDirection] = useState<'down' | 'up'>('down');
  const [scanId, setScanId] = useState(0);

  useEffect(() => {
    if (reduced) {
      setVisible(true);
      return;
    }

    const el = outerRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;

        if (entry.isIntersecting) {
          setVisible((prev) => {
            if (!prev) {
              setScanId((id) => id + 1);
            }
            return true;
          });
        } else {
          // Position off-screen 3D hinge offset based on which edge the window exited
          const exitedAbove = entry.boundingClientRect.top < 0;
          setEntryDirection(exitedAbove ? 'up' : 'down');
          setVisible(false);
        }
      },
      {
        threshold: 0.03,
        rootMargin: '-24px 0px -24px 0px',
      }
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, [reduced]);

  if (reduced) {
    return <div className={className}>{children}</div>;
  }

  const hiddenY = entryDirection === 'up' ? -46 : 46;
  const hiddenRotateX = entryDirection === 'up' ? -11 : 11;
  const transformOrigin = entryDirection === 'up' ? '50% 100%' : '50% 0%';

  return (
    <div
      ref={outerRef}
      style={{ perspective: '1300px' }}
      className={className}
    >
      <motion.div
        initial={false}
        animate={
          visible
            ? {
                opacity: 1,
                y: 0,
                scale: 1,
                rotateX: 0,
                filter: 'blur(0px)',
              }
            : {
                opacity: 0,
                y: hiddenY,
                scale: 0.91,
                rotateX: hiddenRotateX,
                filter: 'blur(4px)',
              }
        }
        transition={{
          duration: visible ? 0.62 : 0.28,
          delay: visible ? delay : 0,
          ease: [0.16, 1, 0.3, 1],
        }}
        style={{ transformOrigin }}
        className="h-full relative will-change-transform"
      >
        {children}

        {/* Directional Crimson Laser Scan-In Sweep on every smooth technological pop-up */}
        {visible && scanId > 0 && (
          <motion.div
            key={scanId}
            aria-hidden="true"
            initial={{
              top: entryDirection === 'up' ? '100%' : '0%',
              opacity: 0.95,
            }}
            animate={{
              top: entryDirection === 'up' ? '0%' : '100%',
              opacity: 0,
            }}
            transition={{
              duration: 0.68,
              delay: delay,
              ease: [0.16, 1, 0.3, 1],
            }}
            className="pointer-events-none absolute inset-x-0 z-20 h-[2px] bg-gradient-to-r from-transparent via-[#FF2020] to-transparent shadow-[0_0_16px_rgba(255,32,32,0.95)]"
          />
        )}
      </motion.div>
    </div>
  );
};
