'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { X } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { useSpotlightPosition } from './use-spotlight-position';

export interface TourStep {
  content: React.ReactNode;
  selectorId: string;
  width?: number;
  height?: number;
  padding?: number;
  showSkip?: boolean;
  closeable?: boolean;
  borderRadius?: number;
  onClickWithinArea?: () => void;
  position?: 'top' | 'bottom' | 'left' | 'right';
}

export interface TourDefinition {
  id: string;
  steps: TourStep[];
}

interface TourContextType {
  activeTourId: string | null;
  isTourCompleted: boolean;
  isActive: boolean;
  steps: TourStep[];
  totalSteps: number;
  currentStep: number;
  endTour: () => void;
  startTour: (tourId?: string) => void;
  setSteps: (steps: TourStep[]) => void;
  setIsTourCompleted: (completed: boolean) => void;
  previousStep: () => void;
  nextStep: () => void;
}

interface TourProviderProps {
  isTourCompleted?: boolean;
  children: React.ReactNode;
  tours?: TourDefinition[];
  closeable?: boolean;
  className?: string;
  onStart?: (tourId: string) => void;
  onComplete?: (tourId: string) => void;
  onSkip?: (tourId: string, step: number) => void;
  onStepChange?: (tourId: string, step: number) => void;
}

const TourContext = createContext<TourContextType | null>(null);

export function TourProvider({
  isTourCompleted = false,
  closeable = false,
  className,
  children,
  tours,
  onStart,
  onSkip,
  onComplete,
  onStepChange,
}: TourProviderProps) {
  const [steps, setSteps] = useState<TourStep[]>(() => tours?.[0]?.steps ?? []);
  const [currentStep, setCurrentStep] = useState(-1);
  const [activeTourId, setActiveTourId] = useState<string | null>(() => tours?.[0]?.id ?? null);
  const [isCompleted, setIsCompleted] = useState(isTourCompleted);

  const {
    elementPosition,
    contentPosition,
    contentRef,
    targetElement,
    handleAnimationComplete,
  } = useSpotlightPosition(currentStep, steps);

  useEffect(() => {
    if (tours && tours.length > 0 && steps.length === 0) {
      setSteps(tours[0].steps);
      setActiveTourId(tours[0].id);
    }
  }, [tours, steps.length]);

  const nextStep = useCallback(async () => {
    setCurrentStep((prev) => {
      const isLast = prev >= steps.length - 1;
      if (isLast) {
        setIsCompleted(true);
        onComplete?.(activeTourId ?? 'default');
        return -1;
      }
      const next = prev + 1;
      onStepChange?.(activeTourId ?? 'default', next);
      return next;
    });
  }, [steps.length, onComplete, onStepChange, activeTourId]);

  const previousStep = useCallback(() => {
    setCurrentStep((prev) => {
      if (prev <= 0) return prev;
      const next = prev - 1;
      onStepChange?.(activeTourId ?? 'default', next);
      return next;
    });
  }, [onStepChange, activeTourId]);

  const endTour = useCallback(() => {
    onSkip?.(activeTourId ?? 'default', currentStep);
    setCurrentStep(-1);
  }, [onSkip, activeTourId, currentStep]);

  const startTour = useCallback(
    (tourId?: string) => {
      setIsCompleted(false);

      let targetSteps: TourStep[] = steps;
      let targetId = tourId ?? activeTourId ?? tours?.[0]?.id ?? 'default';

      if (tours && tours.length > 0) {
        const tour = tourId ? tours.find((t) => t.id === tourId) : tours[0];
        if (tour) {
          targetId = tour.id;
          targetSteps = tour.steps;
        }
      }

      setActiveTourId(targetId);
      setSteps(targetSteps);
      setCurrentStep(0);
      onStart?.(targetId);
    },
    [tours, steps, onStart, activeTourId]
  );

  // Keyboard navigation (Arrow keys & Escape)
  useEffect(() => {
    if (currentStep < 0) return;
    const handler = (e: KeyboardEvent) => {
      switch (e.key) {
        case 'ArrowRight':
          nextStep();
          break;
        case 'ArrowLeft':
          previousStep();
          break;
        case 'Escape':
          endTour();
          break;
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [currentStep, nextStep, previousStep, endTour]);

  // Click interception via DOM node containment (Candidate 3)
  const handleClick = useCallback(
    (e: MouseEvent) => {
      if (
        currentStep >= 0 &&
        targetElement &&
        steps[currentStep]?.onClickWithinArea
      ) {
        const isWithinBounds = targetElement.contains(e.target as Node);
        if (isWithinBounds) {
          steps[currentStep].onClickWithinArea?.();
        }
      }
    },
    [currentStep, targetElement, steps]
  );

  useEffect(() => {
    window.addEventListener('click', handleClick);
    return () => window.removeEventListener('click', handleClick);
  }, [handleClick]);

  const setIsTourCompleted = useCallback((completed: boolean) => {
    setIsCompleted(completed);
  }, []);

  const currentStepData = steps[currentStep];
  const spotlightPadding = currentStepData?.padding ?? 8;
  const spotlightBorderRadius = currentStepData?.borderRadius ?? 8;
  const isCloseable = currentStepData?.closeable ?? closeable;
  const isLastStep = currentStep === steps.length - 1;
  const showSkip = !isLastStep && currentStepData?.showSkip !== false;
  const spotlightWidth = currentStepData?.width || elementPosition?.width || 0;
  const spotlightHeight = currentStepData?.height || elementPosition?.height || 0;

  return (
    <TourContext.Provider
      value={{
        activeTourId,
        currentStep,
        steps,
        totalSteps: steps.length,
        isActive: currentStep >= 0,
        isTourCompleted: isCompleted,
        startTour,
        endTour,
        setSteps,
        setIsTourCompleted,
        previousStep,
        nextStep,
      }}
    >
      {children}
      <AnimatePresence>
        {currentStep >= 0 && elementPosition && (
          <>
            <motion.svg
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="pointer-events-auto fixed inset-0 z-50 h-full w-full"
            >
              <defs>
                <mask id="tour-mask">
                  <rect width="100%" height="100%" fill="white" />
                  <rect
                    x={elementPosition.left - spotlightPadding}
                    y={elementPosition.top - spotlightPadding}
                    width={spotlightWidth + spotlightPadding * 2}
                    height={spotlightHeight + spotlightPadding * 2}
                    rx={spotlightBorderRadius}
                    ry={spotlightBorderRadius}
                    fill="black"
                  />
                </mask>
              </defs>
              <rect width="100%" height="100%" fill="rgba(0,0,0,0.65)" mask="url(#tour-mask)" />
            </motion.svg>
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              style={{
                position: 'fixed',
                top: elementPosition.top,
                left: elementPosition.left,
                width: spotlightWidth,
                height: spotlightHeight,
                borderRadius: spotlightBorderRadius,
              }}
              className={cn(
                'border-primary z-[100] border-2 shadow-[0_0_15px_rgba(255,255,255,0.2)]',
                className
              )}
            />

            <motion.div
              ref={contentRef}
              initial={{ opacity: 0, y: 10 }}
              animate={{
                opacity: 1,
                y: 0,
                top: contentPosition.top,
                left: contentPosition.left,
              }}
              transition={{
                duration: 0.8,
                ease: [0.16, 1, 0.3, 1],
                opacity: { duration: 0.4 },
              }}
              exit={{ opacity: 0, y: 10 }}
              style={{
                position: 'fixed',
                maxWidth: 400,
                minWidth: 300,
              }}
              className="bg-background/95 border-border relative z-[100] rounded-lg border p-4 font-mono shadow-xl backdrop-blur"
            >
              <div className="absolute right-4 top-4 z-10 flex items-center gap-2">
                <span className="text-muted-foreground font-mono text-xs uppercase tracking-wider">
                  {currentStep + 1} / {steps.length}
                </span>
                {isCloseable && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      endTour();
                    }}
                    className="ring-offset-background focus:ring-ring inline-flex h-6 w-6 items-center justify-center rounded-sm opacity-70 transition-opacity hover:opacity-100 focus:outline-none focus:ring-2 focus:ring-offset-2"
                  >
                    <X className="h-4 w-4" />
                    <span className="sr-only">Fechar</span>
                  </button>
                )}
              </div>
              <AnimatePresence mode="wait">
                <div>
                  <motion.div
                    key={`tour-content-${currentStep}`}
                    initial={{ opacity: 0, scale: 0.95, filter: 'blur(4px)' }}
                    animate={{ opacity: 1, scale: 1, filter: 'blur(0px)' }}
                    exit={{ opacity: 0, scale: 0.95, filter: 'blur(4px)' }}
                    className="overflow-hidden"
                    transition={{
                      duration: 0.2,
                      height: { duration: 0.4 },
                    }}
                    onAnimationComplete={handleAnimationComplete}
                  >
                    {steps[currentStep]?.content}
                  </motion.div>
                  <div className="mt-4 flex items-center justify-between">
                    {showSkip ? (
                      <button
                        onClick={endTour}
                        className="text-muted-foreground hover:text-foreground font-mono cursor-pointer text-xs uppercase tracking-wider"
                      >
                        Pular tour
                      </button>
                    ) : (
                      <div />
                    )}
                    <div className="flex gap-2">
                      {currentStep > 0 && (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={previousStep}
                          className="font-mono cursor-pointer text-xs uppercase"
                        >
                          Anterior
                        </Button>
                      )}
                      <Button
                        size="sm"
                        onClick={nextStep}
                        className="font-mono cursor-pointer text-xs font-bold uppercase"
                      >
                        {currentStep === steps.length - 1 ? 'Concluir' : 'Próximo'}
                      </Button>
                    </div>
                  </div>
                </div>
              </AnimatePresence>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </TourContext.Provider>
  );
}

export function useTour() {
  const context = useContext(TourContext);
  if (!context) {
    throw new Error('useTour must be used within a TourProvider');
  }
  return context;
}
