'use client';

import { useState } from 'react';
import { useTour } from '@/components/ui/tour';
import { Button } from '@/components/ui/button';
import { QuestionMarkIcon, PlayIcon, XIcon, TrashIcon } from '@phosphor-icons/react';
import { motion, AnimatePresence } from 'motion/react';
import { toast } from 'sonner';

export function FloatingTourTrigger() {
  const { startTour, isActive } = useTour();
  const [isOpen, setIsOpen] = useState(false);

  // Hide floating button while tour is actively running
  if (isActive) return null;

  const handleResetStorage = () => {
    try {
      localStorage.clear();
      toast.success('Local Storage resetado!');
      window.location.reload();
    } catch {
      toast.error('Falha ao limpar Local Storage');
    }
  };

  return (
    <div className="fixed bottom-10 right-6 z-40 font-mono flex flex-col items-end">
      <AnimatePresence>
        {isOpen && (
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 10 }}
            transition={{ duration: 0.2 }}
            className="mb-3 w-72 rounded-none border border-border bg-background p-4 shadow-[4px_4px_0px_0px_black]"
          >
            <div className="flex items-center justify-between border-b border-border pb-2 mb-3">
              <span className="text-xs font-bold uppercase tracking-wider text-foreground">
                /// GUIA_E_SUPORTE ///
              </span>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="text-muted-foreground hover:text-foreground cursor-pointer"
              >
                <XIcon className="size-4" />
              </button>
            </div>
            <p className="text-xs text-muted-foreground mb-4 leading-relaxed">
              Deseja rever o passo a passo sobre como selecionar artistas, faixas e extrair letras?
            </p>
            <div className="space-y-2">
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  setIsOpen(false);
                  startTour();
                }}
                className="w-full gap-2 rounded-none font-bold uppercase text-xs cursor-pointer"
              >
                <PlayIcon className="size-3" weight="bold" />[ REINICIAR TOUR ]
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleResetStorage}
                className="w-full gap-2 rounded-none font-mono text-[10px] uppercase cursor-pointer border-border hover:bg-destructive/10 hover:text-destructive text-muted-foreground"
              >
                <TrashIcon className="size-3" />[ DEV: RESET STORAGE ]
              </Button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <Button
        type="button"
        size="icon"
        onClick={() => setIsOpen((prev) => !prev)}
        className="size-12 rounded-none border border-border bg-background text-foreground shadow-[2px_2px_0px_0px_black] hover:bg-foreground hover:text-background transition-all duration-150 cursor-pointer flex items-center justify-center font-bold text-base"
        aria-label="Abrir guia interativo"
      >
        <QuestionMarkIcon className="size-6" weight="bold" />
      </Button>
    </div>
  );
}
