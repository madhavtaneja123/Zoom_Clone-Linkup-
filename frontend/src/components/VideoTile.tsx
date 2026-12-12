"use client";

import { useEffect, useRef } from "react";
import { getInitials } from "@/lib/format";

interface VideoTileProps {
  name: string;
  roleLabel?: string;
  isMuted: boolean;
  isVideoOn: boolean;
  stream: MediaStream | null;
  isLocal?: boolean;
  connectionState?: string;
  onAudioBlocked?: () => void;
}

export function VideoTile({
  name,
  roleLabel,
  isMuted,
  isVideoOn,
  stream,
  isLocal = false,
  connectionState,
  onAudioBlocked,
}: VideoTileProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const onAudioBlockedRef = useRef(onAudioBlocked);

  useEffect(() => {
    onAudioBlockedRef.current = onAudioBlocked;
  }, [onAudioBlocked]);

  const hasVideo = Boolean(
    isVideoOn && stream && stream.getVideoTracks().length > 0
  );

  // Video element is always muted so browsers never block video autoplay
  useEffect(() => {
    const el = videoRef.current;
    if (!el || !stream) return;
    if (el.srcObject !== stream) {
      el.srcObject = stream;
    }
    el.play().catch(() => {});
  }, [stream, hasVideo]);

  // Dedicated audio element for remote participants
  useEffect(() => {
    if (isLocal) return;
    const el = audioRef.current;
    if (!el || !stream) return;
    if (el.srcObject !== stream) {
      el.srcObject = stream;
    }
    el.play().catch((err: unknown) => {
      if (err instanceof DOMException && err.name === "NotAllowedError") {
        onAudioBlockedRef.current?.();
      }
    });
  }, [isLocal, stream]);

  return (
    <div className="relative flex h-52 w-full items-center justify-center overflow-hidden rounded-2xl border border-white/15 bg-black/60">
      {/* Always mount remote audio when stream exists, independent of camera state */}
      {!isLocal && stream && <audio ref={audioRef} autoPlay playsInline />}

      {hasVideo ? (
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          className="h-full w-full object-cover"
        />
      ) : (
        <div className="flex flex-col items-center">
          <span className="flex h-16 w-16 items-center justify-center rounded-full bg-brand-blue text-lg font-bold text-white shadow-md">
            {getInitials(name)}
          </span>
          <span className="mt-2 text-[11px] text-white/65">
            {!isLocal && connectionState && connectionState !== "connected"
              ? `Connecting (${connectionState})...`
              : "Camera off"}
          </span>
        </div>
      )}

      <div className="absolute bottom-2.5 left-2.5 right-2.5 flex items-center justify-between gap-2">
        <span className="truncate rounded-md bg-black/65 px-2.5 py-1 text-[11px] font-medium text-white">
          {name}
          {roleLabel ? ` · ${roleLabel}` : ""}
        </span>
        <span
          className={`shrink-0 rounded-md px-2 py-0.5 text-[10px] font-semibold ${
            isMuted
              ? "bg-red-600/85 text-white"
              : "bg-emerald-600/85 text-white"
          }`}
        >
          {isMuted ? "Muted" : "Mic On"}
        </span>
      </div>
    </div>
  );
}
