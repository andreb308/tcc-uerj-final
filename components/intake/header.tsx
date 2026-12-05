'use client';

import { FloppyDiskIcon } from '@phosphor-icons/react';
import { useLocalTime } from '@/hooks/use-local-time';
import { SignInButton, SignUpButton, Show, UserButton } from '@clerk/nextjs';
import { SidebarTrigger } from '@/components/ui/sidebar';

export function Header() {
  const localTimeString = useLocalTime();

  return (
    <header className="flex h-14 sm:h-16 shrink-0 items-center justify-between border-b border-border bg-background px-3 sm:px-6">
      <div className="flex items-center gap-2 min-w-0">
        <SidebarTrigger className="md:hidden shrink-0 cursor-pointer" />
        <FloppyDiskIcon className="size-4 shrink-0 text-foreground" weight="bold" />
        <h1 className="font-display text-sm sm:text-lg font-bold uppercase tracking-tight text-foreground truncate">
          SEMANT_OS [v.1.0]
        </h1>
      </div>

      <div className="flex items-center gap-2 sm:gap-4 shrink-0">
        {localTimeString && (
          <span className="hidden sm:inline-block text-xs sm:text-sm tracking-wider text-foreground font-mono" suppressHydrationWarning>
            {localTimeString}
          </span>
        )}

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
