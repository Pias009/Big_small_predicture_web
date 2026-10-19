import React, { useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { X } from 'lucide-react';

interface SheetProps {
  open: boolean;
  onClose: () => void;
  title?: React.ReactNode;
  /** Replaces the default white title row (e.g. a coloured bet header). */
  header?: React.ReactNode;
  children: React.ReactNode;
}

/** Antigravity spatial bottom sheet with frosted glass depth and spring physics. */
export const Sheet: React.FC<SheetProps> = ({ open, onClose, title, header, children }) => {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex items-end justify-center">
          <motion.div
            className="absolute inset-0 bg-black/75 backdrop-blur-md"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.25 }}
            onClick={onClose}
          />
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label={typeof title === 'string' ? title : 'Dialog'}
            initial={{ y: '100%', opacity: 0.8 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: '100%', opacity: 0.5 }}
            transition={{ type: 'spring', stiffness: 380, damping: 36, mass: 0.9 }}
            className="relative w-full max-w-[480px] overflow-hidden rounded-t-[32px] border-t border-x border-white/15 bg-[#140c33]/95 pb-[env(safe-area-inset-bottom)] shadow-[0_-20px_60px_-10px_rgba(0,0,0,0.85),0_0_35px_rgba(139,61,255,0.2)] backdrop-blur-2xl"
          >
            {/* Grabber indicator */}
            <div className="absolute top-2 left-1/2 -translate-x-1/2 h-1 w-10 rounded-full bg-white/20 hover:bg-white/40 transition-colors z-20 pointer-events-none" />

            {header ?? (
              <div className="flex items-center justify-between border-b border-white/10 px-5 pt-4 pb-3">
                <h3 className="font-display text-lg font-bold tracking-tight text-ink">{title}</h3>
                <button
                  onClick={onClose}
                  aria-label="Close"
                  className="grid h-9 w-9 place-items-center rounded-full border border-white/10 bg-white/5 text-ink-mute transition-all hover:bg-white/15 hover:text-white active:scale-95"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            )}
            {children}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};

