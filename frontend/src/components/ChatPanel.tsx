"use client";

import { useState } from "react";
import type { ChatMessage } from "@/lib/api";
import { formatTimeOnly } from "@/lib/format";

interface ChatPanelProps {
  messages: ChatMessage[];
  chatEnabled: boolean;
  selfCanChat: boolean;
  hasHostControl: boolean;
  onSendMessage: (content: string) => Promise<void>;
  onToggleGlobalChat: () => Promise<void>;
}

export function ChatPanel({
  messages,
  chatEnabled,
  selfCanChat,
  hasHostControl,
  onSendMessage,
  onToggleGlobalChat,
}: ChatPanelProps) {
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);

  const canSend = hasHostControl || (chatEnabled && selfCanChat);

  const disabledReason = !chatEnabled
    ? "Chat is disabled for everyone by the host."
    : !selfCanChat
      ? "Your chat permission was disabled by the host."
      : null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed || !canSend || sending) return;

    setSendError(null);
    setSending(true);
    try {
      await onSendMessage(trimmed);
      setDraft("");
    } catch (err) {
      setSendError(
        err instanceof Error ? err.message : "Failed to send message."
      );
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="flex flex-1 flex-col justify-between gap-3 pt-3">
      {/* Host-only global chat toggle */}
      {hasHostControl && (
        <div className="flex items-center justify-between rounded-xl border border-white/10 bg-black/25 px-3 py-2">
          <span className="text-[11px] text-white/80">
            Everyone chat:{" "}
            <strong className={chatEnabled ? "text-emerald-300" : "text-red-300"}>
              {chatEnabled ? "On" : "Off"}
            </strong>
          </span>
          <button
            type="button"
            onClick={onToggleGlobalChat}
            className="rounded-lg border border-white/20 bg-white/10 px-2.5 py-1 text-[10px] font-semibold text-white transition-colors hover:bg-white/20"
          >
            {chatEnabled ? "Turn Chat Off" : "Turn Chat On"}
          </button>
        </div>
      )}

      {/* Messages list (always readable even if guest cannot send) */}
      <div className="flex-1 space-y-2.5 overflow-y-auto pr-1 max-h-72">
        {messages.length === 0 ? (
          <p className="rounded-xl border border-dashed border-white/10 bg-black/20 px-3 py-6 text-center text-xs text-white/55">
            No messages yet.
          </p>
        ) : (
          messages.map((msg) => (
            <div
              key={msg.id}
              className="rounded-xl border border-white/10 bg-black/25 px-3 py-2"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-[11px] font-semibold text-white">
                  {msg.sender_name}
                  {msg.sender_role === "host" && (
                    <span className="rounded bg-brand-orange/25 px-1.5 py-0.5 text-[9px] text-orange-200">
                      Host
                    </span>
                  )}
                  {msg.sender_role === "cohost" && (
                    <span className="rounded bg-brand-blue/30 px-1.5 py-0.5 text-[9px] text-sky-200">
                      Co-Host
                    </span>
                  )}
                </span>
                <span className="text-[10px] text-white/50">
                  {formatTimeOnly(msg.created_at)}
                </span>
              </div>
              <p className="mt-1 text-xs leading-relaxed text-white/85 break-words">
                {msg.content}
              </p>
            </div>
          ))
        )}
      </div>

      {/* Send message form or disabled reason */}
      <div className="border-t border-white/10 pt-3">
        {!canSend && disabledReason && (
          <p
            role="status"
            className="mb-2 rounded-lg border border-amber-400/30 bg-amber-500/10 px-3 py-1.5 text-[11px] text-amber-200"
          >
            {disabledReason}
          </p>
        )}

        {sendError && (
          <p
            role="alert"
            className="mb-2 rounded-lg border border-red-400/30 bg-red-950/50 px-3 py-1.5 text-[11px] text-red-200"
          >
            {sendError}
          </p>
        )}

        <form onSubmit={handleSubmit} className="flex items-center gap-2">
          <input
            type="text"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            disabled={!canSend || sending}
            placeholder={
              canSend ? "Type a message..." : "Chat disabled by host"
            }
            aria-label="Chat message"
            className="min-w-0 flex-1 rounded-xl border border-white/15 bg-black/30 px-3 py-2 text-xs text-white placeholder:text-white/40 focus:border-brand-blue focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
          />
          <button
            type="submit"
            disabled={!canSend || sending || !draft.trim()}
            className="shrink-0 rounded-xl bg-brand-blue px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-brand-blue-hover disabled:cursor-not-allowed disabled:opacity-50"
          >
            Send
          </button>
        </form>
      </div>
    </div>
  );
}
