'use client';

import { useState, useEffect } from 'react';
import { TourProvider } from '@/components/ui/tour';
import { TourWelcomeDialog } from './tour-welcome-dialog';
import { homepageTourSteps, HOMEPAGE_TOUR_ID } from '@/lib/tour-config';
import { FloatingTourTrigger } from './floating-tour-trigger';
import { TerminalCard } from './terminal-card';
import { IntakeForm } from './intake-form';

const TOUR_SEEN_KEY = 'SEMANT_OS_has_seen_tour';

export function HomepageTourWrapper() {
  const [isDialogOpen, setIsDialogOpen] = useState(false);

  useEffect(() => {
    // Automatically trigger the tour welcome modal only on first visit
    try {
      const hasSeen = localStorage.getItem(TOUR_SEEN_KEY);
      if (!hasSeen) {
        setIsDialogOpen(true);
      }
    } catch {
      // Fallback if localStorage is restricted
      setIsDialogOpen(true);
    }
  }, []);

  const markTourAsSeen = () => {
    try {
      localStorage.setItem(TOUR_SEEN_KEY, 'true');
    } catch {
      // Ignore storage write errors
    }
  };

  const handleDialogOpenChange = (open: boolean) => {
    setIsDialogOpen(open);
    if (!open) {
      markTourAsSeen();
    }
  };

  return (
    <TourProvider
      tours={[
        {
          id: HOMEPAGE_TOUR_ID,
          steps: homepageTourSteps,
        },
      ]}
      onComplete={() => markTourAsSeen()}
      onSkip={() => markTourAsSeen()}
    >
      <TourWelcomeDialog isOpen={isDialogOpen} setIsOpen={handleDialogOpenChange} />
      <TerminalCard
        className="motion-opacity-in-0 motion-duration-500 motion-delay-500 motion-ease-spring-bouncy motion-preset-slide-up-sm relative z-10"
        title="/// INTAKE_PROTOCOL_INIT ///"
      >
        <IntakeForm />
      </TerminalCard>
      <FloatingTourTrigger />
    </TourProvider>
  );
}
