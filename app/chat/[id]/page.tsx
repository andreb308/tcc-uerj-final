'use client';

import { useParams } from 'next/navigation';
import { useSuspenseQuery } from '@tanstack/react-query';
import { useChat } from '@ai-sdk/react';
import type { UIMessage } from 'ai';
import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '@clerk/nextjs';
import { ScrollIcon } from '@phosphor-icons/react';

import type { ReportRecord } from '@/lib/schemas/report';
import { saveChatHistoryAction, getChatSessionAction } from '@/app/actions/report';

import { EvidencePane } from '@/components/chat/evidence-pane';
import { InterrogationPane } from '@/components/chat/interrogation-pane';
import {
  Drawer,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
  DrawerTrigger,
} from '@/components/ui/drawer';

// ---------------------------------------------------------------------------
// Main Page
// ---------------------------------------------------------------------------

export default function ChatPage() {
  const { id } = useParams<{ id: string }>();
  const { isLoaded, userId: clientUserId } = useAuth();
  const [activeLine, setActiveLine] = useState<number | null>(null);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);

  // The drawer's popup is portaled outside the md:hidden wrapper, so hiding the
  // trigger does not hide an open drawer. Close it when the viewport reaches md.
  useEffect(() => {
    const desktop = window.matchMedia('(min-width: 768px)');
    const onChange = (event: MediaQueryListEvent) => {
      if (event.matches) setIsDrawerOpen(false);
    };
    desktop.addEventListener('change', onChange);
    return () => desktop.removeEventListener('change', onChange);
  }, []);

  const [sessionStartTime] = useState(() =>
    new Date().toLocaleTimeString(undefined, {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    })
  );

  // Fetch report data (secure chat session). Its own query key: the report page caches the
  // shared view (no chat history) under ['report', id], which must not stand in for this one.
  const { data: report } = useSuspenseQuery<ReportRecord>({
    // Scoped to the signed-in Clerk user, so a cached session never outlives an account switch.
    queryKey: ['chat-session', id, clientUserId ?? null],
    queryFn: async () => {
      // If client auth is loaded and we have no user, throw instant error
      if (isLoaded && !clientUserId) {
        throw new Error(
          'Unauthorized: This record does not belong to your active session credentials or the record is missing.'
        );
      }

      const data = await getChatSessionAction(id);
      if (!data) {
        throw new Error('Report not found');
      }
      return data;
    },
    refetchOnWindowFocus: false,
  });

  if (!report || !report.reportData) {
    throw new Error('Report analysis data is incomplete or missing.');
  }

  // Parse initial messages from chat history
  const initialMessages: UIMessage[] =
    report.chatHistory && Array.isArray(report.chatHistory) && report.chatHistory.length > 0
      ? (report.chatHistory as UIMessage[])
      : [
          {
            id: 'msg-init-01',
            role: 'assistant',
            parts: [
              {
                type: 'text',
                text: 'WELCOME TO THE DECONSTRUCTION SESSION.\n\nI HAVE MOUNTED THE ARTIFACT IN THE EVIDENCE PANE ON THE LEFT. CLICK ON ANY LYRIC LINE TO BIND IT AS EVIDENCE, OR ENTER YOUR OWN DIRECT INTERROGATION BELOW TO COMMENCE SEMANTIC ANATOMIZATION.',
                state: 'done',
              },
            ],
          },
        ];

  const [input, setInput] = useState('');

  const { messages, status, sendMessage } = useChat({
    // Per signed-in user too, so in-memory messages are dropped when the account changes.
    id: `chat-${id}-${clientUserId ?? 'anon'}`,
    messages: initialMessages,
    // Save the messages the chat finished with, the latest reply included. The `messages`
    // returned above still hold the previous render's list inside this callback.
    onFinish: ({ messages: finished }) => {
      void saveChatHistoryAction(id, finished);
    },
  });

  const handleSubmit = (e?: React.SubmitEvent) => {
    e?.preventDefault();
    if (!input.trim()) return;
    sendMessage({ text: input }, { body: { reportId: id } });
    setInput('');
  };

  // Auto-save on beforeunload
  useEffect(() => {
    const handleBeforeUnload = () => {
      if (messages.length > 0) {
        saveChatHistoryAction(id, messages);
      }
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [id, messages]);

  // Handle line click: set active + insert into input
  const handleLineClick = useCallback(
    (lineIndex: number, lineText: string) => {
      setActiveLine(lineIndex);
      setInput((prev) => prev + (prev.trim() ? ' ' : '') + lineText);
      setIsDrawerOpen(false);

      // Auto-focus the textarea
      setTimeout(() => {
        const textarea = document.querySelector('textarea');
        if (textarea) {
          textarea.focus();
        }
      }, 50);
    },
    [setInput]
  );

  return (
    <div className="flex grow overflow-hidden flex-col md:flex-row">
      {/* Desktop Evidence Pane */}
      <div className="hidden md:flex w-[35%] border-r border-ink shrink-0 h-full">
        <EvidencePane
          report={report}
          activeLine={activeLine}
          onLineClick={handleLineClick}
        />
      </div>

      {/* Mobile Drawer Trigger Header */}
      <div className="md:hidden border-b border-ink bg-paper-dim shrink-0">
        <Drawer open={isDrawerOpen} onOpenChange={setIsDrawerOpen}>
          <DrawerTrigger
            className="w-full flex items-center justify-between px-4 py-3 font-mono text-xs uppercase font-bold text-foreground cursor-pointer hover:bg-black/5 transition-colors"
          >
            <div className="flex items-center gap-2">
              <ScrollIcon className="size-4 text-alert" />
              <span>Evidence & Lyrics</span>
            </div>
            <span className="text-[10px] text-alert border border-alert/30 px-2 py-0.5 rounded-xs bg-alert/10">
              [ OPEN DRAWER ]
            </span>
          </DrawerTrigger>
          <DrawerContent className="h-[80vh]">
            <DrawerHeader className="border-b border-ink py-3">
              <DrawerTitle className="text-sm font-bold uppercase tracking-wider">
                Evidence & Lyric Viewer
              </DrawerTitle>
            </DrawerHeader>
            <div className="flex-1 min-h-0 overflow-hidden">
              <EvidencePane
                report={report}
                activeLine={activeLine}
                onLineClick={handleLineClick}
              />
            </div>
          </DrawerContent>
        </Drawer>
      </div>

      {/* Interrogation Pane (Chat Stream & Input) */}
      <InterrogationPane
        messages={messages}
        input={input}
        setInput={setInput}
        handleSubmit={handleSubmit}
        status={status}
        sessionStartTime={sessionStartTime}
      />
    </div>
  );
}
