'use client';

import { FloppyDiskIcon } from '@phosphor-icons/react';
import { useUtcTime } from '@/hooks/use-utc-time';
import { SignInButton, SignUpButton, Show, UserButton } from '@clerk/nextjs';
import { SidebarTrigger } from '@/components/ui/sidebar';

export function Header() {
  const localTimeString = useUtcTime();

  return (
    <header className="flex h-16 shrink-0 items-center justify-between border-b border-border bg-background px-3 sm:px-6">
      <div className="flex items-center gap-2">
        <SidebarTrigger className="cursor-pointer" />
        <FloppyDiskIcon className="size-4 text-foreground" weight="bold" />
        <h1 className="font-display text-sm sm:text-lg font-bold uppercase tracking-tight text-foreground">
          SEMANT_OS [v.1.0]
        </h1>
      </div>

      <div className="flex items-center gap-2 sm:gap-4">
        <span className="hidden md:inline-block text-xs sm:text-sm tracking-wider text-foreground font-mono" suppressHydrationWarning>
          {localTimeString}
        </span>

        <Show when="signed-out">
          <SignInButton mode="modal">
            <button className="cursor-pointer border border-border bg-card px-2.5 py-1.5 sm:px-3 sm:py-2 hover:bg-accent text-foreground hover:text-accent-foreground text-xs sm:text-sm font-mono uppercase tracking-wider transition-all duration-200">
              [ SIGN_IN ]
            </button>
          </SignInButton>
          <SignUpButton mode="modal">
            <button className="cursor-pointer bg-foreground px-2.5 py-1.5 sm:px-3 sm:py-2 hover:bg-foreground/80 text-background text-xs sm:text-sm font-mono uppercase tracking-wider transition-all duration-200">
              [ SIGN_UP ]
            </button>
          </SignUpButton>
        </Show>
        <Show when="signed-in">
          <UserButton />
        </Show>
      </div>
    </header>
  );
}
