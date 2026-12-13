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
  onAudioPlayError?: (error: string | null) => void;
  onAudioPausedChange?: (paused: boolean | null) => void;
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
  onAudioPlayError,
  onAudioPausedChange,
}: VideoTileProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const onAudioBlockedRef = useRef(onAudioBlocked);
  const onAudioPlayErrorRef = useRef(onAudioPlayError);
  const onAudioPausedChangeRef = useRef(onAudioPausedChange);

  useEffect(() => {
    onAudioBlockedRef.current = onAudioBlocked;
  }, [onAudioBlocked]);

  useEffect(() => {
    onAudioPlayErrorRef.current = onAudioPlayError;
  }, [onAudioPlayError]);

  useEffect(() => {
    onAudioPausedChangeRef.current = onAudioPausedChange;
  }, [onAudioPausedChange]);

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

  // Dedicated audio element for remote participants (audio tracks only)
  useEffect(() => {
    if (isLocal) return;
    const el = audioRef.current;
    if (!el || !stream) {
      onAudioPausedChangeRef.current?.(null);
      return;
    }
    const audioTracks = stream.getAudioTracks();
    if (audioTracks.length === 0) {
      el.srcObject = null;
      onAudioPausedChangeRef.current?.(null);
      return;
    }
    el.muted = false;
    el.volume = 1;
    const nextIds = audioTracks.map((t) => t.id).join(",");
    const prevIds =
      el.srcObject instanceof MediaStream
        ? el.srcObject.getAudioTracks().map((t) => t.id).join(",")
        : "";
    if (prevIds !== nextIds) {
      el.srcObject = new MediaStream(audioTracks);
      console.log("[AudioTest][Playback] attach remote audio", {
        name,
        tracks: audioTracks.map((t) => ({
          id: t.id,
          readyState: t.readyState,
          enabled: t.enabled,
          muted: t.muted,
        })),
      });
    }

    const syncPausedState = () => {
      onAudioPausedChangeRef.current?.(el.paused);
    };

    const reportPlayError = (err: unknown) => {
      syncPausedState();
      const msg =
        err instanceof DOMException
          ? `${err.name}: ${err.message}`
          : err instanceof Error
            ? err.message
            : "Audio play() failed";
      console.warn("[AudioTest][Playback] play() failed", { name, msg });
      onAudioPlayErrorRef.current?.(msg);
      if (err instanceof DOMException && err.name === "NotAllowedError") {
        onAudioBlockedRef.current?.();
      }
    };

    const resumeIfPaused = () => {
      if (!el.paused) return;
      el.play()
        .then(() => {
          syncPausedState();
          onAudioPlayErrorRef.current?.(null);
        })
        .catch(reportPlayError);
    };

    el.play()
      .then(() => {
        console.log("[AudioTest][Playback] play() ok", {
          name,
          paused: el.paused,
        });
        syncPausedState();
        onAudioPlayErrorRef.current?.(null);
      })
      .catch(reportPlayError);

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        resumeIfPaused();
      }
    };
    el.addEventListener("play", syncPausedState);
    el.addEventListener("pause", syncPausedState);
    el.addEventListener("ended", syncPausedState);
    window.addEventListener("pointerup", resumeIfPaused);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      el.removeEventListener("play", syncPausedState);
      el.removeEventListener("pause", syncPausedState);
      el.removeEventListener("ended", syncPausedState);
      window.removeEventListener("pointerup", resumeIfPaused);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [isLocal, stream]);

  return (
    <div className="relative flex h-full min-h-[190px] w-full items-center justify-center overflow-hidden rounded-xl border border-white/10 bg-[#1a1a1a]">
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
          <span className="flex h-20 w-20 items-center justify-center rounded-full bg-[#0B5CFF] text-xl font-bold text-white shadow-md">
            {getInitials(name)}
          </span>
          {!isLocal && connectionState && connectionState !== "connected" && (
            <span className="mt-2.5 text-[11px] text-white/60">
              Connecting ({connectionState})...
            </span>
          )}
        </div>
      )}

      {/* Zoom-style bottom-left name & mic status pill */}
      <div className="absolute bottom-2.5 left-2.5 flex max-w-[calc(100%-1.25rem)] items-center gap-1.5 rounded-md bg-black/65 px-2.5 py-1 text-xs font-medium text-white backdrop-blur-xs">
        {isMuted ? (
          <svg
            width="13"
            height="13"
            viewBox="0 0 24 24"
            fill="none"
            className="shrink-0 text-red-400"
            aria-hidden="true"
          >
            <path
              d="M12 14a3 3 0 0 0 3-3V5a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3Z"
              stroke="currentColor"
              strokeWidth="2"
            />
            <path
              d="M19 11a7 7 0 0 1-14 0M12 18v4M3 3l18 18"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            />
          </svg>
        ) : (
          <svg
            width="13"
            height="13"
            viewBox="0 0 24 24"
            fill="none"
            className="shrink-0 text-emerald-400"
            aria-hidden="true"
          >
            <path
              d="M12 14a3 3 0 0 0 3-3V5a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3Z"
              stroke="currentColor"
              strokeWidth="2"
            />
            <path
              d="M19 11a7 7 0 0 1-14 0M12 18v4"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            />
          </svg>
        )}
        <span className="truncate">
          {name}
          {roleLabel ? ` (${roleLabel})` : ""}
        </span>
      </div>
    </div>
  );
}
