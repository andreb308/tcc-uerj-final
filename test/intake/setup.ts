import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { MotionGlobalConfig } from 'motion/react';
import { afterEach, beforeEach, vi } from 'vitest';
import { resetEdges } from './edges';

// The outside edges of Intake are the only fakes. Everything else in these tests is real.
vi.mock('@clerk/nextjs', async () => (await import('./edges')).clerkMock);
vi.mock('next/navigation', async () => (await import('./edges')).navigationMock);
vi.mock('@/app/actions/report', async () => (await import('./edges')).reportActionMock);

// Browser features jsdom doesn't have and the rendered components call.
class ResizeObserverStub implements ResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}
vi.stubGlobal('ResizeObserver', ResizeObserverStub);
window.matchMedia ??= (query: string) =>
  Object.assign(new EventTarget(), {
    matches: false,
    media: query,
    onchange: null,
    addListener() {},
    removeListener() {},
  }) as MediaQueryList;
Element.prototype.scrollIntoView ??= () => {};
Element.prototype.getAnimations ??= () => [];

// Dialogs and tour cards appear and leave at once instead of animating.
MotionGlobalConfig.skipAnimations = true;

beforeEach(() => {
  localStorage.clear();
  resetEdges();
});

afterEach(() => {
  cleanup();
});
