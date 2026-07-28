'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { TourStep } from './tour';

const PADDING = 16;

export interface ElementPosition {
  top: number;
  left: number;
  width: number;
  height: number;
}

export interface ContentPosition {
  top: number;
  left: number;
}

function getElementPosition(element: HTMLElement): ElementPosition {
  const rect = element.getBoundingClientRect();
  return {
    top: rect.top,
    left: rect.left,
    width: rect.width,
    height: rect.height,
  };
}

export function calculateContentPosition(
  elementPos: ElementPosition,
  position: 'top' | 'bottom' | 'left' | 'right' = 'bottom',
  contentSize: { width: number; height: number }
): ContentPosition {
  if (typeof window === 'undefined') return { top: 0, left: 0 };

  const viewportWidth = window.innerWidth;
  const viewportHeight = window.innerHeight;
  const elementCenterX = elementPos.left + elementPos.width / 2;
  const elementInRightHalf = elementCenterX > viewportWidth / 2;

  let left: number = elementPos.left;
  let top: number = elementPos.top;

  switch (position) {
    case 'top':
      top = elementPos.top - PADDING - contentSize.height;
      left = elementInRightHalf
        ? elementPos.left + elementPos.width - contentSize.width
        : elementPos.left;
      break;
    case 'bottom':
      top = elementPos.top + elementPos.height + PADDING;
      left = elementInRightHalf
        ? elementPos.left + elementPos.width - contentSize.width
        : elementPos.left;
      break;
    case 'left':
      left = elementPos.left - PADDING - contentSize.width;
      top = elementPos.top + elementPos.height / 2 - contentSize.height / 2;
      break;
    case 'right':
      left = elementPos.left + elementPos.width + PADDING;
      top = elementPos.top + elementPos.height / 2 - contentSize.height / 2;
      break;
  }

  top = Math.max(PADDING, Math.min(top, viewportHeight - contentSize.height - PADDING));
  left = Math.max(PADDING, Math.min(left, viewportWidth - contentSize.width - PADDING));

  return { top, left };
}

export function useSpotlightPosition(
  currentStep: number,
  steps: TourStep[]
) {
  const [elementPosition, setElementPosition] = useState<ElementPosition | null>(null);
  const [contentSize, setContentSize] = useState({ width: 300, height: 200 });
  const [targetElement, setTargetElement] = useState<HTMLElement | null>(null);

  const contentRef = useRef<HTMLDivElement>(null);
  const contentTransitioning = useRef(false);
  const prevStepRef = useRef(-1);

  // Track step transitions to prevent content-size jitter during animation.
  useEffect(() => {
    if (currentStep >= 0 && prevStepRef.current >= 0) {
      contentTransitioning.current = true;
    }
    prevStepRef.current = currentStep;
  }, [currentStep]);

  // ResizeObserver for popover card content.
  useEffect(() => {
    if (!contentRef.current) return;
    const observer = new ResizeObserver(([entry]) => {
      if (contentTransitioning.current) return;
      setContentSize({
        width: entry.contentRect.width,
        height: entry.contentRect.height,
      });
    });
    observer.observe(contentRef.current);
    return () => observer.disconnect();
  }, [currentStep]);

  const updateElementPosition = useCallback(() => {
    if (currentStep >= 0 && currentStep < steps.length) {
      const selectorId = steps[currentStep]?.selectorId;
      if (!selectorId) {
        setTargetElement(null);
        return;
      }

      const element = document.getElementById(selectorId);
      if (element) {
        setTargetElement(element);
        const rect = element.getBoundingClientRect();
        if (rect.top < 0 || rect.bottom > window.innerHeight) {
          element.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
        setElementPosition(getElementPosition(element));
      } else {
        setTargetElement(null);
        setTimeout(() => {
          const retryEl = document.getElementById(selectorId);
          if (retryEl) {
            setTargetElement(retryEl);
            setElementPosition(getElementPosition(retryEl));
          }
        }, 50);
      }
    } else {
      setTargetElement(null);
      setElementPosition(null);
    }
  }, [currentStep, steps]);

  useEffect(() => {
    updateElementPosition();
    window.addEventListener('resize', updateElementPosition);
    window.addEventListener('scroll', updateElementPosition);

    if (currentStep < 0 || currentStep >= steps.length) return;
    const selectorId = steps[currentStep]?.selectorId;
    if (!selectorId) return;

    // Multi-stage re-measurement for entry animations & CSS layout shifts
    const t1 = setTimeout(updateElementPosition, 100);
    const t2 = setTimeout(updateElementPosition, 300);
    const t3 = setTimeout(updateElementPosition, 600);
    const t4 = setTimeout(updateElementPosition, 1000);

    const el = document.getElementById(selectorId);
    let observer: ResizeObserver | null = null;
    if (el) {
      observer = new ResizeObserver(() => {
        updateElementPosition();
      });
      observer.observe(el);
    }

    return () => {
      window.removeEventListener('resize', updateElementPosition);
      window.removeEventListener('scroll', updateElementPosition);
      clearTimeout(t1);
      clearTimeout(t2);
      clearTimeout(t3);
      clearTimeout(t4);
      observer?.disconnect();
    };
  }, [currentStep, steps, updateElementPosition]);

  const currentStepData = steps[currentStep];
  const contentPosition = elementPosition
    ? calculateContentPosition(elementPosition, currentStepData?.position, contentSize)
    : { top: 0, left: 0 };

  const handleAnimationComplete = useCallback(() => {
    contentTransitioning.current = false;
    if (contentRef.current) {
      const rect = contentRef.current.getBoundingClientRect();
      setContentSize({ width: rect.width, height: rect.height });
    }
  }, []);

  return {
    elementPosition,
    contentPosition,
    contentRef,
    targetElement,
    handleAnimationComplete,
  };
}
