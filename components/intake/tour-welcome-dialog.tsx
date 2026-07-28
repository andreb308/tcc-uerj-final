'use client';

import React from 'react';
import { motion } from 'motion/react';
import { Torus } from 'lucide-react';

import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { useTour } from '@/components/ui/tour';

interface TourWelcomeDialogProps {
  isOpen: boolean;
  setIsOpen: (isOpen: boolean) => void;
}

export function TourWelcomeDialog({
  isOpen,
  setIsOpen,
}: TourWelcomeDialogProps) {
  const { startTour, isTourCompleted, currentStep } = useTour();

  if (isTourCompleted || currentStep > -1) {
    return null;
  }

  const handleStart = () => {
    setIsOpen(false);
    startTour();
  };

  const handleSkip = () => {
    setIsOpen(false);
  };

  return (
    <AlertDialog open={isOpen}>
      <AlertDialogContent className="max-w-md border border-border bg-background p-6">
        <AlertDialogHeader className="flex flex-col items-center justify-center">
          <div className="relative mb-4">
            <motion.div
              initial={{ scale: 0.7, filter: 'blur(10px)' }}
              animate={{
                scale: 1,
                filter: 'blur(0px)',
                y: [0, -8, 0],
                rotate: [42, 48, 42],
              }}
              transition={{
                duration: 0.4,
                ease: 'easeOut',
                y: {
                  duration: 2.5,
                  repeat: Infinity,
                  ease: 'easeInOut',
                },
                rotate: {
                  duration: 3,
                  repeat: Infinity,
                  ease: 'easeInOut',
                },
              }}
            >
              <Torus className="size-32 stroke-1 text-primary" />
            </motion.div>
          </div>
          <AlertDialogTitle className="font-display text-center text-xl font-bold uppercase tracking-tight">
            BEM-VINDO AO SEMANT_OS
          </AlertDialogTitle>
          <AlertDialogDescription className="text-muted-foreground font-mono mt-2 text-center text-sm leading-relaxed">
            O SEMANT_OS ajuda você a explorar o significado de músicas, traduzir letras e analisar a
            riqueza de qualquer canção. Faça o tour rápido para aprender como funciona.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <div className="font-mono mt-6 space-y-3">
          <Button
            onClick={handleStart}
            className="w-full font-bold uppercase tracking-wider cursor-pointer"
          >
            [ INICIAR TOUR ]
          </Button>
          <Button
            onClick={handleSkip}
            variant="ghost"
            className="text-muted-foreground hover:text-foreground w-full cursor-pointer text-xs uppercase"
          >
            [ PULAR TOUR ]
          </Button>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** Legacy export alias for backward compatibility if needed */
export const TourAlertDialog = TourWelcomeDialog;
