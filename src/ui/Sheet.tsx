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

/** Bottom sheet inside the phone column. */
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
            className="absolute inset-0 bg-black/65 backdrop-blur-[2px]"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            onClick={onClose}
          />
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label={typeof title === 'string' ? title : 'Dialog'}
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ type: 'spring', stiffness: 420, damping: 40 }}
            className="relative w-full max-w-[480px] overflow-hidden rounded-t-3xl bg-card pb-[env(safe-area-inset-bottom)]"
          >
            {header ?? (
              <div className="flex items-center justify-between border-b border-line px-4 py-3">
                <h3 className="font-display text-lg font-bold text-ink">{title}</h3>
                <button
                  onClick={onClose}
                  aria-label="Close"
                  className="grid h-10 w-10 place-items-center rounded-full text-ink-mute hover:bg-page"
                >
                  <X className="h-5 w-5" />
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
