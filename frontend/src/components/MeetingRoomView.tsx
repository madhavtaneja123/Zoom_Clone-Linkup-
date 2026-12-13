"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ChatPanel } from "@/components/ChatPanel";
import { CheckIcon, CopyIcon, UsersIcon } from "@/components/Icons";
import { ServerWakeupBanner } from "@/components/ServerWakeupBanner";
import { VideoTile } from "@/components/VideoTile";
import {
  WhiteboardPanel,
  type WhiteboardStroke,
} from "@/components/WhiteboardPanel";
import {
  ApiError,
  assignCohost,
  endMeetingForAll,
  getCurrentUser,
  getMeetingDetails,
  getMeetingWsUrl,
  hostTurnCameraOff,
  issueHostToken,
  leaveMeeting,
  muteAllParticipants,
  refreshRoomToken,
  removeParticipant,
  sendChatMessage,
  toggleMeetingChat,
  toggleParticipantChat,
  toggleParticipantMute,
  toggleParticipantVideo,
  toggleParticipantVideoPermission,
  type ChatMessage,
  type MeetingDetail,
  type Participant,
} from "@/lib/api";
import {
  buildInviteLink,
  clearRoomSession,
  formatMeetingCode,
  getInitials,
  getRoomSession,
  markRoomSessionRemoved,
  saveRoomSession,
  type StoredRoomSession,
} from "@/lib/format";
import { getAuthSession } from "@/lib/auth";
import { useWebRtcMesh } from "@/lib/useWebRtcMesh";

interface MeetingRoomViewProps {
  code: string;
}

function computeActingHostId(
  list: Participant[],
  hostUserId: string
): number | null {
  const mainHost = list.find((p) => p.user_id === hostUserId);
  return mainHost ? mainHost.id : null;
}

export function MeetingRoomView({ code }: MeetingRoomViewProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialMic = searchParams.get("mic") !== "0";
  const initialVideo = searchParams.get("video") !== "0";
  const debugMode = searchParams.get("debug") === "1";
  const forceRelay = searchParams.get("relay") === "1";

  const [meeting, setMeeting] = useState<MeetingDetail | null>(null);
  const [participants, setParticipants] = useState<Participant[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [chatEnabled, setChatEnabled] = useState(true);
  const [activePanel, setActivePanel] = useState<"participants" | "chat" | null>(
    null
  );
  const [infoOpen, setInfoOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [roomSession, setRoomSession] = useState<StoredRoomSession | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [endedNotice, setEndedNotice] = useState(false);
  const [removedNotice, setRemovedNotice] = useState(false);
  const [copied, setCopied] = useState(false);

  const [micOn, setMicOn] = useState(initialMic);
  const [videoOn, setVideoOn] = useState(initialVideo);
  const [wsConnected, setWsConnected] = useState(false);
  const [wsReconnectTick, setWsReconnectTick] = useState(0);
  const wsReconnectAttemptRef = useRef(0);
  const [connectedIds, setConnectedIds] = useState<number[]>([]);
  const [audioBlocked, setAudioBlocked] = useState(false);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [screenStream, setScreenStream] = useState<MediaStream | null>(null);
  const [sharerId, setSharerId] = useState<number | null>(null);
  const [allowedSharerIds, setAllowedSharerIds] = useState<number[]>([]);
  const [pendingShareRequestIds, setPendingShareRequestIds] = useState<
    number[]
  >([]);
  const [whiteboardOpen, setWhiteboardOpen] = useState(false);
  const [whiteboardStrokes, setWhiteboardStrokes] = useState<
    WhiteboardStroke[]
  >([]);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [controlError, setControlError] = useState<string | null>(null);
  const [ending, setEnding] = useState(false);
  const [mediaRetryTick, setMediaRetryTick] = useState(0);
  const [micPermissionState, setMicPermissionState] = useState<string>("unknown");
  const [playErrors, setPlayErrors] = useState<Record<number, string>>({});
  const [audioPausedByPeer, setAudioPausedByPeer] = useState<
    Record<number, boolean | null>
  >({});

  const wsRef = useRef<WebSocket | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioTrackRef = useRef<MediaStreamTrack | null>(null);
  const videoTrackRef = useRef<MediaStreamTrack | null>(null);
  const micOnRef = useRef(micOn);
  const videoOnRef = useRef(videoOn);
  const lastServerMutedRef = useRef<boolean | null>(null);
  const selfMuteInFlightRef = useRef(false);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const shareConfirmedByServerRef = useRef(false);
  const shareRequestPendingRef = useRef(false);
  const screenVideoRef = useRef<HTMLVideoElement | null>(null);
  const canScreenShare = useSyncExternalStore(
    () => () => {},
    () =>
      typeof navigator !== "undefined" &&
      Boolean(navigator.mediaDevices?.getDisplayMedia),
    () => true
  );

  useEffect(() => {
    micOnRef.current = micOn;
  }, [micOn]);

  useEffect(() => {
    videoOnRef.current = videoOn;
  }, [videoOn]);

  const syncLocalStream = useCallback(() => {
    const tracks: MediaStreamTrack[] = [];
    if (audioTrackRef.current && audioTrackRef.current.readyState === "live") {
      tracks.push(audioTrackRef.current);
    } else {
      audioTrackRef.current = null;
    }
    if (videoTrackRef.current && videoTrackRef.current.readyState === "live") {
      tracks.push(videoTrackRef.current);
    } else {
      videoTrackRef.current = null;
    }
    const nextStream = tracks.length > 0 ? new MediaStream(tracks) : null;
    streamRef.current = nextStream;
    setLocalStream(nextStream);
  }, []);

  const stopLocalScreenShare = useCallback((notifyServer = true) => {
    shareConfirmedByServerRef.current = false;
    const hadLocalShare = Boolean(screenStreamRef.current);
    if (screenStreamRef.current) {
      screenStreamRef.current.getTracks().forEach((track) => {
        track.onended = null;
        track.stop();
      });
      screenStreamRef.current = null;
    }
    setScreenStream(null);
    if (
      notifyServer &&
      hadLocalShare &&
      wsRef.current?.readyState === WebSocket.OPEN
    ) {
      wsRef.current.send(JSON.stringify({ type: "share_stop" }));
    }
  }, []);

  const stopAllTracks = useCallback(() => {
    if (audioTrackRef.current) {
      audioTrackRef.current.onended = null;
      audioTrackRef.current.stop();
      audioTrackRef.current = null;
    }
    if (videoTrackRef.current) {
      videoTrackRef.current.onended = null;
      videoTrackRef.current.stop();
      videoTrackRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    setLocalStream(null);
  }, []);

  const {
    remoteStreams,
    peerStates,
    debugStats,
    handleSignal,
    resetPeer,
    setIceServers,
  } = useWebRtcMesh({
    wsRef,
    wsConnected,
    selfId: roomSession?.participantId ?? null,
    participants,
    connectedIds,
    localStream,
    screenTrack: screenStream?.getVideoTracks()[0] ?? null,
    enabled: Boolean(meeting && roomSession && !endedNotice && !removedNotice),
    debugMode,
    forceRelay,
  });

  const handleSignalRef = useRef(handleSignal);
  useEffect(() => {
    handleSignalRef.current = handleSignal;
  }, [handleSignal]);

  const resetPeerRef = useRef(resetPeer);
  useEffect(() => {
    resetPeerRef.current = resetPeer;
  }, [resetPeer]);

  const setIceServersRef = useRef(setIceServers);
  useEffect(() => {
    setIceServersRef.current = setIceServers;
  }, [setIceServers]);

  // Load meeting details, verify or issue room token, and avoid duplicates on refresh
  useEffect(() => {
    let active = true;

    async function initRoom() {
      if (!getAuthSession()) {
        router.replace(`/login?next=${encodeURIComponent(`/meeting/${code}`)}`);
        return;
      }

      try {
        const [detail, me] = await Promise.all([
          getMeetingDetails(code),
          getCurrentUser(),
        ]);
        if (!active) return;

        if (detail.status === "ended") {
          setMeeting(detail);
          setParticipants(detail.participants);
          setEndedNotice(true);
          setLoading(false);
          return;
        }

        let session = getRoomSession(detail.meeting_code);

        if (session?.removed) {
          setMeeting(detail);
          setParticipants(detail.participants);
          setRemovedNotice(true);
          setLoading(false);
          return;
        }

        if (!session && me && me.id === detail.host_id) {
          const hostSession = await issueHostToken(detail.meeting_code);
          if (!active) return;
          session = {
            token: hostSession.token,
            participantId: hostSession.participant.id,
            displayName: hostSession.participant.display_name,
            role: hostSession.participant.role,
          };
          saveRoomSession(detail.meeting_code, session);
          setMeeting(hostSession.meeting);
          setParticipants(hostSession.meeting.participants);
          setMessages(hostSession.meeting.messages ?? []);
          setChatEnabled(hostSession.meeting.chat_enabled ?? true);
        } else if (!session) {
          router.replace(`/join/${detail.meeting_code}`);
          return;
        } else {
          setMeeting(detail);
          setParticipants(detail.participants);
          setMessages(detail.messages ?? []);
          setChatEnabled(detail.chat_enabled ?? true);
        }

        setRoomSession(session);
        setError(null);
      } catch (err) {
        if (!active) return;
        if (err instanceof ApiError && err.status === 401) {
          router.replace(`/login?next=${encodeURIComponent(`/meeting/${code}`)}`);
          return;
        }
        setError(
          err instanceof Error ? err.message : "Unable to load meeting room."
        );
      } finally {
        if (active) setLoading(false);
      }
    }

    initRoom();
    return () => {
      active = false;
    };
  }, [code, router]);

  const meetingCode = meeting?.meeting_code ?? null;
  const participantId = roomSession?.participantId ?? null;
  const roomToken = roomSession?.token ?? null;
  const roomRole = roomSession?.role ?? null;
  const roomDisplayName = roomSession?.displayName ?? "";

  // WebSocket connection for live participants, chat, camera permissions, and WebRTC signals
  useEffect(() => {
    if (
      !meetingCode ||
      !participantId ||
      !roomToken ||
      endedNotice ||
      removedNotice
    ) {
      return;
    }

    const wsUrl = getMeetingWsUrl(meetingCode, roomToken);
    const ws = new WebSocket(wsUrl);
    wsRef.current = ws;
    let intentionalClose = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

    ws.onopen = () => {
      wsReconnectAttemptRef.current = 0;
      shareRequestPendingRef.current = false;
      setWsConnected(true);
    };

    ws.onclose = (event) => {
      if (wsRef.current === ws) {
        wsRef.current = null;
        setWsConnected(false);
        setConnectedIds([]);
        setSharerId(null);
        setAllowedSharerIds([]);
        setPendingShareRequestIds([]);
        setWhiteboardOpen(false);
        setWhiteboardStrokes([]);
        stopLocalScreenShare(false);
      }
      if (event.code === 4003) {
        stopAllTracks();
        stopLocalScreenShare(false);
        markRoomSessionRemoved(meetingCode);
        setRemovedNotice(true);
        return;
      }
      if (!intentionalClose && event.code !== 4001) {
        const delayMs = Math.min(
          10_000,
          1000 * 2 ** wsReconnectAttemptRef.current
        );
        wsReconnectAttemptRef.current += 1;
        reconnectTimer = setTimeout(() => {
          setWsReconnectTick((t) => t + 1);
        }, delayMs);
      }
    };

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data) as {
          type: string;
          participants?: Participant[];
          connected_ids?: number[];
          acting_host_id?: number | null;
          participant_id?: number;
          message?: ChatMessage;
          chat_enabled?: boolean;
          ice_servers?: RTCIceServer[];
          sharer_id?: number | null;
          allowed_sharer_ids?: number[];
          pending_request_ids?: number[];
          open?: boolean;
          strokes?: WhiteboardStroke[];
          detail?: string;
          from_id?: number;
          signal?: { sdp?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit };
        };

        if (msg.type === "ice_servers" && Array.isArray(msg.ice_servers)) {
          setIceServersRef.current(msg.ice_servers);
        } else if (
          msg.type === "peer_reset" &&
          typeof msg.participant_id === "number"
        ) {
          resetPeerRef.current(msg.participant_id);
        } else if (msg.type === "share_state") {
          const nextSharerId =
            typeof msg.sharer_id === "number" ? msg.sharer_id : null;
          const nextAllowedIds = Array.isArray(msg.allowed_sharer_ids)
            ? msg.allowed_sharer_ids
            : [];
          const nextPendingIds = Array.isArray(msg.pending_request_ids)
            ? msg.pending_request_ids
            : [];
          const isNowPending = nextPendingIds.includes(participantId);
          const isNowAllowed = nextAllowedIds.includes(participantId);
          if (shareRequestPendingRef.current && !isNowPending && !isNowAllowed) {
            setControlError("The host declined your screen share request.");
          }
          shareRequestPendingRef.current = isNowPending;
          setSharerId(nextSharerId);
          setAllowedSharerIds(nextAllowedIds);
          setPendingShareRequestIds(nextPendingIds);
          if (nextSharerId === participantId) {
            shareConfirmedByServerRef.current = true;
          } else if (
            screenStreamRef.current &&
            (nextSharerId !== null || shareConfirmedByServerRef.current)
          ) {
            stopLocalScreenShare(false);
          }
        } else if (msg.type === "share_error") {
          stopLocalScreenShare(false);
          if (msg.detail) setControlError(msg.detail);
        } else if (msg.type === "whiteboard_state") {
          setWhiteboardOpen(Boolean(msg.open));
          setWhiteboardStrokes(
            Array.isArray(msg.strokes) ? msg.strokes : []
          );
        } else if (
          msg.type === "wb_visibility" &&
          typeof msg.open === "boolean"
        ) {
          setWhiteboardOpen(msg.open);
        } else if (msg.type === "wb_strokes" && Array.isArray(msg.strokes)) {
          const incoming = msg.strokes;
          setWhiteboardStrokes((prev) => {
            const next = [...prev];
            const indexById = new Map<string, number>();
            next.forEach((s, idx) => indexById.set(s.id, idx));
            for (const item of incoming) {
              const idx = indexById.get(item.id);
              if (idx !== undefined) {
                next[idx] = {
                  ...next[idx],
                  points: [...next[idx].points, ...item.points],
                };
              } else {
                indexById.set(item.id, next.length);
                next.push(item);
              }
            }
            return next;
          });
        } else if (msg.type === "whiteboard_error") {
          if (msg.detail) setControlError(msg.detail);
        } else if (msg.type === "participants_update" && msg.participants) {
          setParticipants(msg.participants);
          if (Array.isArray(msg.connected_ids)) {
            setConnectedIds(msg.connected_ids);
          }

          const self = msg.participants.find((p) => p.id === participantId);
          if (self) {
            if (lastServerMutedRef.current === null) {
              lastServerMutedRef.current = self.is_muted;
              if (!(initialMic === false && !self.is_muted)) {
                setMicOn(!self.is_muted);
              }
            } else if (self.is_muted !== lastServerMutedRef.current) {
              lastServerMutedRef.current = self.is_muted;
              setMicOn(!self.is_muted);
            }
            if (self.is_video_on === false || self.can_video === false) {
              setVideoOn(false);
            }
            const effectiveRole = self.is_host ? "host" : self.role;
            if (effectiveRole !== roomRole) {
              refreshRoomToken(meetingCode, roomToken)
                .then((res) => {
                  const updated: StoredRoomSession = {
                    participantId,
                    displayName: roomDisplayName,
                    token: res.token,
                    role: res.role,
                  };
                  saveRoomSession(meetingCode, updated);
                  setRoomSession(updated);
                })
                .catch(() => {});
            }
          }
        } else if (msg.type === "chat_message" && msg.message) {
          const incoming = msg.message;
          setMessages((prev) =>
            prev.some((m) => m.id === incoming.id) ? prev : [...prev, incoming]
          );
        } else if (
          msg.type === "chat_settings_update" &&
          typeof msg.chat_enabled === "boolean"
        ) {
          setChatEnabled(msg.chat_enabled);
        } else if (
          msg.type === "rtc_signal" &&
          typeof msg.from_id === "number" &&
          msg.signal
        ) {
          handleSignalRef.current(msg.from_id, msg.signal);
        } else if (
          msg.type === "participant_removed" &&
          msg.participant_id === participantId
        ) {
          stopAllTracks();
          stopLocalScreenShare(false);
          markRoomSessionRemoved(meetingCode);
          setRemovedNotice(true);
        } else if (msg.type === "meeting_ended") {
          stopAllTracks();
          stopLocalScreenShare(false);
          clearRoomSession(meetingCode);
          setEndedNotice(true);
        }
      } catch {
        // Ignore malformed WS payloads
      }
    };

    return () => {
      intentionalClose = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      setWsConnected(false);
      setConnectedIds([]);
      setSharerId(null);
      setAllowedSharerIds([]);
      setPendingShareRequestIds([]);
      setWhiteboardOpen(false);
      setWhiteboardStrokes([]);
      stopLocalScreenShare(false);
      ws.close();
      if (wsRef.current === ws) wsRef.current = null;
    };
  }, [
    meetingCode,
    participantId,
    roomToken,
    roomRole,
    roomDisplayName,
    endedNotice,
    removedNotice,
    wsReconnectTick,
    initialMic,
    stopAllTracks,
    stopLocalScreenShare,
  ]);

  // Watch microphone permission changes so late permission grants acquire the mic automatically
  useEffect(() => {
    if (typeof navigator === "undefined" || !navigator.permissions?.query) {
      return;
    }
    let statusRef: PermissionStatus | null = null;
    let active = true;
    navigator.permissions
      .query({ name: "microphone" as PermissionName })
      .then((status) => {
        if (!active) return;
        statusRef = status;
        setMicPermissionState(status.state);
        status.onchange = () => {
          setMicPermissionState(status.state);
          if (
            status.state === "granted" &&
            (!audioTrackRef.current || audioTrackRef.current.readyState !== "live")
          ) {
            setMediaRetryTick((t) => t + 1);
          }
        };
      })
      .catch(() => {});
    return () => {
      active = false;
      if (statusRef) statusRef.onchange = null;
    };
  }, []);

  // Acquire and manage microphone track independently (never stopped on mute, camera toggle, or screen share)
  useEffect(() => {
    if (!meeting || endedNotice || removedNotice) return;

    const existingAudio = audioTrackRef.current;
    if (existingAudio && existingAudio.readyState === "live") {
      existingAudio.enabled = micOn;
      return;
    }

    if (!micOn) return;
    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices?.getUserMedia
    ) {
      return;
    }

    let cancelled = false;
    navigator.mediaDevices
      .getUserMedia({ audio: true, video: false })
      .then((stream) => {
        const track = stream.getAudioTracks()[0];
        if (cancelled || !track) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        stream.getTracks().forEach((t) => {
          if (t !== track) t.stop();
        });
        track.enabled = micOnRef.current;
        track.onended = () => {
          if (audioTrackRef.current === track) {
            audioTrackRef.current = null;
            syncLocalStream();
          }
        };
        audioTrackRef.current = track;
        console.log("[AudioTest][Mic] acquired", {
          id: track.id,
          label: track.label,
          readyState: track.readyState,
          enabled: track.enabled,
          muted: track.muted,
        });
        syncLocalStream();
        setMediaError((prev) =>
          prev && prev.toLowerCase().includes("microphone") ? null : prev
        );
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        console.warn("[AudioTest][Mic] getUserMedia failed", err);
        const detail =
          err instanceof DOMException
            ? `${err.name}: ${err.message}`
            : err instanceof Error
              ? err.message
              : "Permission denied or unavailable";
        setMediaError(`Microphone unavailable (${detail}).`);
      });

    return () => {
      cancelled = true;
    };
  }, [
    meeting,
    endedNotice,
    removedNotice,
    micOn,
    mediaRetryTick,
    syncLocalStream,
  ]);

  // Acquire and manage camera track independently (never stops or restarts the mic track)
  useEffect(() => {
    if (!meeting || endedNotice || removedNotice) return;

    if (!videoOn) {
      if (videoTrackRef.current) {
        videoTrackRef.current.onended = null;
        videoTrackRef.current.stop();
        videoTrackRef.current = null;
        syncLocalStream();
      }
      return;
    }

    const existingVideo = videoTrackRef.current;
    if (existingVideo && existingVideo.readyState === "live") {
      existingVideo.enabled = true;
      return;
    }

    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices?.getUserMedia
    ) {
      return;
    }

    let cancelled = false;
    navigator.mediaDevices
      .getUserMedia({ audio: false, video: { facingMode: "user" } })
      .then((stream) => {
        const track = stream.getVideoTracks()[0];
        if (cancelled || !videoOnRef.current || !track) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        stream.getTracks().forEach((t) => {
          if (t !== track) t.stop();
        });
        track.onended = () => {
          if (videoTrackRef.current === track) {
            videoTrackRef.current = null;
            syncLocalStream();
          }
        };
        videoTrackRef.current = track;
        syncLocalStream();
        setMediaError((prev) =>
          prev && prev.toLowerCase().includes("camera") ? null : prev
        );
      })
      .catch(() => {
        if (cancelled) return;
        setMediaError(
          "Camera unavailable; continuing with microphone audio only."
        );
      });

    return () => {
      cancelled = true;
    };
  }, [meeting, endedNotice, removedNotice, videoOn, mediaRetryTick, syncLocalStream]);

  useEffect(() => {
    return () => {
      stopAllTracks();
      stopLocalScreenShare(false);
    };
  }, [stopAllTracks, stopLocalScreenShare]);

  const sendShareControl = useCallback(
    (payload: Record<string, unknown>) => {
      const ws = wsRef.current;
      if (!ws || ws.readyState !== WebSocket.OPEN) {
        setControlError("Not connected to the meeting yet. Please try again.");
        return;
      }
      setControlError(null);
      ws.send(JSON.stringify(payload));
    },
    []
  );

  const handleStartScreenShare = async () => {
    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices?.getDisplayMedia
    ) {
      setControlError(
        "Screen sharing is not supported on this browser (e.g. mobile/phone browsers). You can still view shared screens."
      );
      return;
    }
    if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
      setControlError(
        "Cannot start screen share while disconnected from the meeting room."
      );
      return;
    }
    setControlError(null);
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: false,
      });
      const track = stream.getVideoTracks()[0];
      if (!track) {
        stream.getTracks().forEach((t) => t.stop());
        setControlError("No video track returned by the screen share picker.");
        return;
      }
      stopLocalScreenShare(false);
      track.onended = () => {
        stopLocalScreenShare(true);
      };
      shareConfirmedByServerRef.current = false;
      screenStreamRef.current = stream;
      setScreenStream(stream);
      sendShareControl({ type: "share_start" });
    } catch (err: unknown) {
      const detail =
        err instanceof DOMException
          ? `${err.name}: ${err.message}`
          : err instanceof Error
            ? err.message
            : "Screen share cancelled or blocked";
      setControlError(`Screen share failed (${detail}).`);
    }
  };

  const handleCopyInvite = async () => {
    if (!meeting) return;
    try {
      await navigator.clipboard.writeText(buildInviteLink(meeting.meeting_code));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  const handleLeave = async () => {
    stopAllTracks();
    stopLocalScreenShare(true);
    if (meeting && roomSession) {
      try {
        await leaveMeeting(meeting.meeting_code, roomSession.token);
      } catch {
        // Ignore leave network errors on exit
      }
      clearRoomSession(meeting.meeting_code);
    }
    router.push("/");
  };

  const handleEndForAll = async () => {
    if (!meeting || !roomSession) return;
    setEnding(true);
    setControlError(null);
    try {
      await endMeetingForAll(meeting.meeting_code, roomSession.token);
      stopAllTracks();
      clearRoomSession(meeting.meeting_code);
      router.push("/meetings");
    } catch (err) {
      setControlError(
        err instanceof Error ? err.message : "Unable to end meeting."
      );
      setEnding(false);
    }
  };

  const handleToggleSelfMute = async () => {
    if (!meeting || !roomSession || selfMuteInFlightRef.current) return;
    setControlError(null);
    const nextMicOn = !micOn;
    micOnRef.current = nextMicOn;
    setMicOn(nextMicOn);
    if (audioTrackRef.current) {
      audioTrackRef.current.enabled = nextMicOn;
    }
    if (
      nextMicOn &&
      (!audioTrackRef.current || audioTrackRef.current.readyState !== "live")
    ) {
      setMediaRetryTick((t) => t + 1);
    }
    const serverMuted = lastServerMutedRef.current;
    if (serverMuted !== !nextMicOn) {
      selfMuteInFlightRef.current = true;
      try {
        const updated = await toggleParticipantMute(
          meeting.meeting_code,
          roomSession.participantId,
          roomSession.token
        );
        lastServerMutedRef.current = updated.is_muted;
      } catch (err) {
        setControlError(
          err instanceof Error ? err.message : "Unable to toggle mute."
        );
      } finally {
        selfMuteInFlightRef.current = false;
      }
    }
  };

  const handleToggleParticipantMute = async (targetId: number) => {
    if (!meeting || !roomSession) return;
    setControlError(null);
    try {
      const updated = await toggleParticipantMute(
        meeting.meeting_code,
        targetId,
        roomSession.token
      );
      if (targetId === roomSession.participantId) {
        lastServerMutedRef.current = updated.is_muted;
        setMicOn(!updated.is_muted);
        if (
          !updated.is_muted &&
          (!audioTrackRef.current || audioTrackRef.current.readyState !== "live")
        ) {
          setMediaRetryTick((t) => t + 1);
        }
      }
    } catch (err) {
      setControlError(
        err instanceof Error ? err.message : "Unable to toggle mute."
      );
    }
  };

  const handleToggleSelfVideo = async () => {
    if (!meeting || !roomSession) return;
    setControlError(null);
    try {
      const updated = await toggleParticipantVideo(
        meeting.meeting_code,
        roomSession.participantId,
        roomSession.token
      );
      setVideoOn(updated.is_video_on ?? false);
    } catch (err) {
      setControlError(
        err instanceof Error ? err.message : "Unable to toggle camera."
      );
    }
  };

  const handleTurnCamOff = async (targetId: number) => {
    if (!meeting || !roomSession) return;
    setControlError(null);
    try {
      await hostTurnCameraOff(
        meeting.meeting_code,
        targetId,
        roomSession.token
      );
    } catch (err) {
      setControlError(
        err instanceof Error ? err.message : "Unable to turn camera off."
      );
    }
  };

  const handleToggleCamPermission = async (targetId: number) => {
    if (!meeting || !roomSession) return;
    setControlError(null);
    try {
      await toggleParticipantVideoPermission(
        meeting.meeting_code,
        targetId,
        roomSession.token
      );
    } catch (err) {
      setControlError(
        err instanceof Error ? err.message : "Unable to update camera permission."
      );
    }
  };

  const handleMuteAll = async () => {
    if (!meeting || !roomSession) return;
    setControlError(null);
    try {
      await muteAllParticipants(meeting.meeting_code, roomSession.token);
    } catch (err) {
      setControlError(
        err instanceof Error ? err.message : "Unable to mute all participants."
      );
    }
  };

  const handleRemoveParticipant = async (targetId: number) => {
    if (!meeting || !roomSession) return;
    setControlError(null);
    try {
      await removeParticipant(
        meeting.meeting_code,
        targetId,
        roomSession.token
      );
    } catch (err) {
      setControlError(
        err instanceof Error ? err.message : "Unable to remove participant."
      );
    }
  };

  const handleAssignCohost = async (targetId: number) => {
    if (!meeting || !roomSession) return;
    setControlError(null);
    try {
      await assignCohost(meeting.meeting_code, targetId, roomSession.token);
    } catch (err) {
      setControlError(
        err instanceof Error ? err.message : "Unable to assign co-host."
      );
    }
  };

  const handleToggleParticipantChat = async (targetId: number) => {
    if (!meeting || !roomSession) return;
    setControlError(null);
    try {
      await toggleParticipantChat(
        meeting.meeting_code,
        targetId,
        roomSession.token
      );
    } catch (err) {
      setControlError(
        err instanceof Error ? err.message : "Unable to update chat permission."
      );
    }
  };

  const handleToggleGlobalChat = async () => {
    if (!meeting || !roomSession) return;
    setControlError(null);
    try {
      const res = await toggleMeetingChat(
        meeting.meeting_code,
        roomSession.token
      );
      setChatEnabled(res.chat_enabled);
    } catch (err) {
      setControlError(
        err instanceof Error ? err.message : "Unable to toggle meeting chat."
      );
    }
  };

  const handleSendChatMessage = async (content: string) => {
    if (!meeting || !roomSession) return;
    const created = await sendChatMessage(
      meeting.meeting_code,
      content,
      roomSession.token
    );
    setMessages((prev) =>
      prev.some((m) => m.id === created.id) ? prev : [...prev, created]
    );
  };

  const activeSharer =
    sharerId !== null
      ? participants.find((p) => p.id === sharerId) ?? null
      : null;
  const sharerStream = activeSharer
    ? activeSharer.id === roomSession?.participantId
      ? screenStream
      : remoteStreams[activeSharer.id] ?? null
    : null;

  useEffect(() => {
    const el = screenVideoRef.current;
    if (!el || !sharerStream) return;
    if (el.srcObject !== sharerStream) {
      el.srcObject = sharerStream;
    }
    el.play().catch(() => {});
  }, [sharerStream, activeSharer?.id]);

  if (loading) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-surface-meeting px-4 text-white">
        <div className="w-full max-w-md">
          <ServerWakeupBanner loading={loading} dark />
        </div>
        <p className="text-sm text-white/75">Joining meeting room...</p>
      </div>
    );
  }

  if (error || !meeting) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-surface-meeting px-4 text-center text-white">
        <div className="max-w-md rounded-2xl border border-white/15 bg-white/5 p-6">
          <h1 className="text-xl font-bold">Meeting Not Found</h1>
          <p className="mt-2 text-sm text-white/70">
            {error ?? "This meeting ID does not exist."}
          </p>
          <Link
            href="/"
            className="mt-5 inline-flex rounded-xl bg-brand-blue px-4 py-2 text-xs font-semibold text-white hover:bg-brand-blue-hover"
          >
            Back to Home
          </Link>
        </div>
      </div>
    );
  }

  if (removedNotice) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-surface-meeting px-4 text-center text-white">
        <div className="max-w-md rounded-2xl border border-red-400/30 bg-red-950/30 p-6">
          <h1 className="text-xl font-bold text-red-200">
            Removed from Meeting
          </h1>
          <p className="mt-2 text-sm text-white/80">
            You were removed from {meeting.title} by the host and cannot
            reconnect with this session token.
          </p>
          <Link
            href="/"
            className="mt-5 inline-flex rounded-xl bg-brand-blue px-4 py-2 text-xs font-semibold text-white hover:bg-brand-blue-hover"
          >
            Back to Home
          </Link>
        </div>
      </div>
    );
  }

  if (endedNotice) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-surface-meeting px-4 text-center text-white">
        <div className="max-w-md rounded-2xl border border-white/15 bg-white/5 p-6">
          <h1 className="text-xl font-bold">Meeting Ended</h1>
          <p className="mt-2 text-sm text-white/75">
            {meeting.title} has ended.
          </p>
          <div className="mt-5 flex justify-center gap-3">
            <Link
              href="/meetings"
              className="rounded-xl bg-brand-blue px-4 py-2 text-xs font-semibold text-white hover:bg-brand-blue-hover"
            >
              View History
            </Link>
            <Link
              href="/"
              className="rounded-xl border border-white/20 px-4 py-2 text-xs font-semibold text-white hover:bg-white/10"
            >
              Back to Home
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const inviteLink = buildInviteLink(meeting.meeting_code);
  const isMainHost = roomSession?.role === "host";
  const hasHostControl = isMainHost || roomSession?.role === "cohost";
  const canEndForAll = isMainHost && meeting.status === "live";
  const selfParticipant = participants.find(
    (p) => p.id === roomSession?.participantId
  );
  const selfCanChat = selfParticipant?.can_chat ?? true;
  const selfCanVideo = hasHostControl || (selfParticipant?.can_video ?? true);
  const selfIsSharing =
    roomSession !== null && sharerId === roomSession.participantId;
  const selfCanShare =
    hasHostControl ||
    (roomSession !== null &&
      allowedSharerIds.includes(roomSession.participantId));
  const selfShareRequested =
    roomSession !== null &&
    pendingShareRequestIds.includes(roomSession.participantId);

  return (
    <div className="flex h-screen flex-col justify-between overflow-hidden bg-black text-white">
      {/* Zoom-style Compact Top Bar */}
      <header className="relative z-30 flex items-center justify-between border-b border-white/10 bg-[#111111] px-3 py-2 sm:px-4">
        <div className="relative flex min-w-0 items-center gap-2.5">
          <button
            type="button"
            onClick={() => setInfoOpen((prev) => !prev)}
            aria-label="Meeting details"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#242424] text-white/85 transition-colors hover:bg-[#333333]"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path
                d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>

          <button
            type="button"
            onClick={() => setInfoOpen((prev) => !prev)}
            className="flex min-w-0 items-center gap-1.5 rounded-lg px-2 py-1 text-left transition-colors hover:bg-white/10"
          >
            <span className="truncate text-sm font-semibold text-white sm:text-base">
              {meeting.title}
            </span>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" className="shrink-0 text-white/70" aria-hidden="true">
              <path d="M6 9l6 6 6-6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>

          {infoOpen && (
            <div className="absolute left-0 top-12 z-40 w-80 rounded-2xl border border-white/15 bg-[#1b1b1b] p-4 shadow-2xl">
              <div className="flex items-center justify-between border-b border-white/10 pb-2.5">
                <span className="text-xs font-semibold uppercase tracking-wider text-white/60">
                  Meeting Info
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                  {meeting.status.toUpperCase()}
                </span>
              </div>
              <div className="mt-3 space-y-2 text-xs">
                <p className="text-white/70">
                  Host: <span className="font-medium text-white">{meeting.host.name}</span>
                </p>
                <p className="text-white/70">
                  Meeting ID:{" "}
                  <span className="font-mono text-white">{formatMeetingCode(meeting.meeting_code)}</span>
                </p>
                {meeting.description && (
                  <p className="text-white/70">{meeting.description}</p>
                )}
              </div>
              <div className="mt-3 flex items-center gap-2 border-t border-white/10 pt-3">
                <input
                  type="text"
                  readOnly
                  value={inviteLink}
                  className="min-w-0 flex-1 rounded-lg border border-white/15 bg-black/40 px-2.5 py-1.5 font-mono text-[11px] text-white/85 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={handleCopyInvite}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[#0B5CFF] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#004AE0]"
                >
                  {copied ? (
                    <>
                      <CheckIcon className="h-3.5 w-3.5" />
                      Copied
                    </>
                  ) : (
                    <>
                      <CopyIcon className="h-3.5 w-3.5" />
                      Copy
                    </>
                  )}
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Right circular Zoom header buttons */}
        <div className="flex items-center gap-2">
          {hasHostControl && (
            <button
              type="button"
              onClick={() =>
                sendShareControl({
                  type: whiteboardOpen ? "wb_close" : "wb_open",
                })
              }
              aria-label="Toggle whiteboard"
              title="Whiteboard"
              className={`flex h-9 w-9 items-center justify-center rounded-full transition-colors ${
                whiteboardOpen
                  ? "bg-[#0B5CFF] text-white"
                  : "bg-[#242424] text-white/85 hover:bg-[#333333]"
              }`}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path
                  d="M12 20h9M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5Z"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              document.querySelectorAll("audio").forEach((el) => {
                el.play().catch(() => {});
              });
              setAudioBlocked(false);
            }}
            aria-label="Speaker audio"
            title={audioBlocked ? "Click to enable audio" : "Audio active"}
            className={`flex h-9 w-9 items-center justify-center rounded-full transition-colors ${
              audioBlocked
                ? "animate-pulse bg-[#0B5CFF] text-white"
                : "bg-[#242424] text-white/85 hover:bg-[#333333]"
            }`}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path
                d="M11 5L6 9H2v6h4l5 4V5ZM15.54 8.46a5 5 0 0 1 0 7.07M19.07 4.93a10 10 0 0 1 0 14.14"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>

          <button
            type="button"
            onClick={() =>
              setActivePanel((p) => (p === "participants" ? null : "participants"))
            }
            aria-label="Toggle participants"
            title={`Participants (${participants.length})`}
            className={`flex h-9 items-center gap-1.5 rounded-full px-3 text-xs font-semibold transition-colors ${
              activePanel === "participants"
                ? "bg-[#0B5CFF] text-white"
                : "bg-[#242424] text-white/85 hover:bg-[#333333]"
            }`}
          >
            <UsersIcon className="h-4 w-4" />
            <span>{participants.length}</span>
          </button>
        </div>
      </header>

      {/* Main Zoom Video Stage + Optional Slide-Over Panel */}
      <main className="relative flex flex-1 overflow-hidden bg-black">
        {/* Top-left floating security & mute badges (Zoom mobile/desktop look) */}
        <div className="pointer-events-none absolute left-3 top-3 z-20 flex items-center gap-1.5">
          <span
            title="Authenticated meeting room"
            className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#242424]/90 text-emerald-400"
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path
                d="M12 2l7 4v6c0 5-3.5 9-7 10-3.5-1-7-5-7-10V6l7-4Z"
                stroke="currentColor"
                strokeWidth="2"
              />
              <path
                d="M9 12l2 2 4-4"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </span>
          {!micOn && (
            <span
              title="Microphone muted"
              className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#242424]/90 text-red-400"
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden="true">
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
            </span>
          )}
        </div>

        {/* Center Video / Share / Whiteboard Area */}
        <div className="flex flex-1 flex-col gap-3 overflow-y-auto p-2 sm:p-4">
          {mediaError && (
            <div
              role="status"
              className="mx-auto flex w-full max-w-2xl items-center justify-between gap-2 rounded-xl border border-amber-400/30 bg-amber-500/15 px-4 py-2 text-xs text-amber-200"
            >
              <span>{mediaError}</span>
              <button
                type="button"
                onClick={() => setMediaRetryTick((t) => t + 1)}
                className="shrink-0 rounded-lg bg-amber-500/30 px-2.5 py-1 font-semibold text-amber-100 hover:bg-amber-500/45"
              >
                Retry
              </button>
            </div>
          )}
          {!selfCanVideo && (
            <div
              role="status"
              className="mx-auto w-full max-w-2xl rounded-xl border border-red-400/30 bg-red-950/50 px-4 py-2 text-xs text-red-200"
            >
              Your camera has been blocked by the host.
            </div>
          )}
          {controlError && (
            <div
              role="alert"
              className="mx-auto w-full max-w-2xl rounded-xl border border-red-400/30 bg-red-950/60 px-4 py-2 text-xs text-red-200"
            >
              {controlError}
            </div>
          )}
          {audioBlocked && (
            <div className="mx-auto flex w-full max-w-2xl items-center justify-between gap-3 rounded-xl border border-[#0B5CFF]/50 bg-[#0B5CFF]/20 px-4 py-2 text-xs text-sky-100">
              <span>Browser blocked automatic audio playback.</span>
              <button
                type="button"
                onClick={() => {
                  const els = Array.from(document.querySelectorAll("audio"));
                  Promise.all(els.map((el) => el.play()))
                    .then(() => {
                      setAudioBlocked(false);
                      setPlayErrors({});
                    })
                    .catch((err: unknown) => {
                      const msg =
                        err instanceof DOMException
                          ? `${err.name}: ${err.message}`
                          : err instanceof Error
                            ? err.message
                            : "Audio play() failed";
                      setControlError(`Unable to start audio: ${msg}`);
                    });
                }}
                className="rounded-lg bg-[#0B5CFF] px-3 py-1 font-semibold text-white hover:bg-[#004AE0]"
              >
                Enable Audio
              </button>
            </div>
          )}

          {debugMode && (
            <div
              data-testid="webrtc-debug-panel"
              className="mx-auto w-full max-w-4xl rounded-xl border border-emerald-400/30 bg-slate-950/95 p-3 font-mono text-[11px] text-emerald-200"
            >
              <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-1 text-xs font-semibold text-emerald-300">
                <span>WebRTC Audio Debug (?debug=1)</span>
                <span>
                  ws={wsConnected ? "open" : "closed"} · micOn={String(micOn)} ·
                  perm={micPermissionState} · localAudio=
                  {(() => {
                    const t = localStream?.getAudioTracks()[0] ?? null;
                    return t
                      ? `${t.readyState}/${t.enabled ? "enabled" : "disabled"}`
                      : "null";
                  })()}
                </span>
              </div>
              <div className="space-y-1">
                {participants
                  .filter(
                    (p) => p.id !== roomSession?.participantId && !p.is_mock
                  )
                  .map((p) => {
                    const st = debugStats[p.id];
                    const playErr = playErrors[p.id];
                    return (
                      <div
                        key={p.id}
                        className="flex flex-wrap items-center gap-x-3 gap-y-0.5 rounded bg-white/5 px-2 py-1"
                      >
                        <span className="font-semibold text-white">
                          Peer #{p.id} ({p.display_name})
                        </span>
                        <span>
                          sig={st?.signalingState ?? "n/a"}
                        </span>
                        <span>
                          ice={st?.iceConnectionState ?? "n/a"}
                        </span>
                        <span>
                          state={st?.connectionState ?? peerStates[p.id] ?? "none"}
                        </span>
                        <span>
                          turn={st ? (st.hasTurnServer ? "yes" : "no") : "n/a"}
                        </span>
                        <span>sender={st?.senderAudioTrack ?? "n/a"}</span>
                        <span>remoteTrack={st?.remoteAudioTrack ?? "n/a"}</span>
                        <span>
                          sent={st?.bytesSent ?? "n/a"}B recv=
                          {st?.bytesReceived ?? "n/a"}B
                        </span>
                        <span>
                          inLvl=
                          {st?.inboundAudioLevel !== null &&
                          st?.inboundAudioLevel !== undefined
                            ? st.inboundAudioLevel.toFixed(4)
                            : "n/a"}
                        </span>
                        <span>
                          micLvl=
                          {st?.localMicLevel !== null &&
                          st?.localMicLevel !== undefined
                            ? st.localMicLevel.toFixed(4)
                            : "n/a"}
                        </span>
                        <span>path={st?.transportType ?? "unknown"}</span>
                        <span>
                          audioPaused={String(audioPausedByPeer[p.id] ?? "n/a")}
                        </span>
                        <span className={playErr ? "text-red-300" : ""}>
                          playErr={playErr ?? "none"}
                        </span>
                      </div>
                    );
                  })}
              </div>
            </div>
          )}

          {!hasHostControl && selfCanShare && !selfIsSharing && canScreenShare && (
            <div
              role="status"
              className="mx-auto w-full max-w-2xl rounded-xl border border-emerald-400/30 bg-emerald-950/50 px-4 py-2 text-xs text-emerald-200"
            >
              Screen share approved — click <strong>Share</strong> below to
              open the screen picker.
            </div>
          )}

          {hasHostControl && pendingShareRequestIds.length > 0 && (
            <div className="mx-auto w-full max-w-2xl space-y-2 rounded-xl border border-sky-400/30 bg-sky-950/40 px-4 py-3 text-xs text-sky-100">
              {pendingShareRequestIds.map((reqId) => {
                const requester = participants.find((p) => p.id === reqId);
                if (!requester) return null;
                return (
                  <div
                    key={reqId}
                    className="flex flex-wrap items-center justify-between gap-2"
                  >
                    <span>
                      <strong className="font-semibold text-white">
                        {requester.display_name}
                      </strong>{" "}
                      requested to share their screen.
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          sendShareControl({
                            type: "share_approve",
                            target_id: reqId,
                          })
                        }
                        className="rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700"
                      >
                        Approve
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          sendShareControl({
                            type: "share_deny",
                            target_id: reqId,
                          })
                        }
                        className="rounded-lg bg-white/15 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-white/25"
                      >
                        Deny
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {whiteboardOpen && (
            <WhiteboardPanel
              strokes={whiteboardStrokes}
              canEdit={hasHostControl}
              onSendStrokes={(strokes) =>
                sendShareControl({ type: "wb_strokes", strokes })
              }
              onUndo={() => sendShareControl({ type: "wb_undo" })}
              onClear={() => sendShareControl({ type: "wb_clear" })}
              onClose={() => sendShareControl({ type: "wb_close" })}
            />
          )}

          {activeSharer && (
            <div className="shrink-0 overflow-hidden rounded-2xl border border-white/15 bg-[#111111]">
              <div className="flex items-center justify-between gap-2 border-b border-white/10 px-4 py-2 text-xs">
                <span className="font-semibold text-sky-200">
                  {activeSharer.id === roomSession?.participantId
                    ? "You are sharing your screen"
                    : `${activeSharer.display_name} is sharing their screen`}
                </span>
                {(activeSharer.id === roomSession?.participantId ||
                  hasHostControl) && (
                  <button
                    type="button"
                    onClick={() => {
                      if (activeSharer.id === roomSession?.participantId) {
                        stopLocalScreenShare(true);
                      } else {
                        sendShareControl({
                          type: "share_revoke",
                          target_id: activeSharer.id,
                        });
                      }
                    }}
                    className="rounded-lg bg-red-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-red-700"
                  >
                    Stop Sharing
                  </button>
                )}
              </div>
              <div className="flex h-80 w-full items-center justify-center bg-black sm:h-[420px]">
                {sharerStream && sharerStream.getVideoTracks().length > 0 ? (
                  <video
                    ref={screenVideoRef}
                    autoPlay
                    playsInline
                    muted
                    className="h-full w-full object-contain"
                  />
                ) : (
                  <span className="text-xs text-white/60">
                    Connecting screen share...
                  </span>
                )}
              </div>
            </div>
          )}

          <div
            className={`grid flex-1 gap-2 sm:gap-3 ${
              participants.length <= 1
                ? "grid-cols-1"
                : participants.length <= 4
                  ? "grid-cols-1 sm:grid-cols-2"
                  : "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3"
            }`}
          >
            {participants.map((p) => {
              const isSelf = roomSession?.participantId === p.id;
              const isPMainHost = p.is_host || p.user_id === meeting.host_id;
              const roleLabel = isPMainHost
                ? "Host"
                : p.role === "cohost"
                  ? "Co-Host"
                  : undefined;
              const tileStream = isSelf
                ? localStream
                : remoteStreams[p.id] ?? null;
              const isSharing = sharerId === p.id;

              return (
                <VideoTile
                  key={p.id}
                  name={isSelf ? `${p.display_name} (You)` : p.display_name}
                  roleLabel={roleLabel}
                  isMuted={p.is_muted}
                  isVideoOn={
                    isSharing
                      ? false
                      : isSelf
                        ? Boolean(videoOn && selfCanVideo)
                        : p.is_video_on ?? true
                  }
                  stream={tileStream}
                  isLocal={isSelf}
                  connectionState={isSelf ? undefined : peerStates[p.id]}
                  onAudioBlocked={() => setAudioBlocked(true)}
                  onAudioPlayError={(err) => {
                    setPlayErrors((prev) => {
                      if (!err) {
                        if (!(p.id in prev)) return prev;
                        const next = { ...prev };
                        delete next[p.id];
                        return next;
                      }
                      if (prev[p.id] === err) return prev;
                      return { ...prev, [p.id]: err };
                    });
                  }}
                  onAudioPausedChange={
                    isSelf
                      ? undefined
                      : (paused) => {
                          setAudioPausedByPeer((prev) => {
                            if (prev[p.id] === paused) return prev;
                            return { ...prev, [p.id]: paused };
                          });
                        }
                  }
                />
              );
            })}
          </div>
        </div>

        {/* Slide-over Participants / Chat Panel */}
        {activePanel !== null && (
          <aside
            aria-label="Room participants and chat"
            className="flex w-full shrink-0 flex-col border-l border-white/10 bg-[#141414] p-4 sm:w-80 md:w-96"
          >
            <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-3">
              <div className="flex items-center gap-1 rounded-xl bg-black/40 p-1">
                <button
                  type="button"
                  onClick={() => setActivePanel("participants")}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                    activePanel === "participants"
                      ? "bg-[#0B5CFF] text-white"
                      : "text-white/70 hover:text-white"
                  }`}
                >
                  Participants ({participants.length})
                </button>
                <button
                  type="button"
                  onClick={() => setActivePanel("chat")}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                    activePanel === "chat"
                      ? "bg-[#0B5CFF] text-white"
                      : "text-white/70 hover:text-white"
                  }`}
                >
                  Chat ({messages.length})
                </button>
              </div>

              <button
                type="button"
                onClick={() => setActivePanel(null)}
                aria-label="Close panel"
                className="rounded-lg px-2 py-1 text-xs text-white/65 hover:bg-white/10 hover:text-white"
              >
                ✕
              </button>
            </div>

            {activePanel === "participants" && hasHostControl && (
              <div className="mt-3 flex justify-end">
                <button
                  type="button"
                  onClick={handleMuteAll}
                  className="rounded-lg border border-white/15 bg-white/10 px-2.5 py-1 text-[11px] font-semibold text-white transition-colors hover:bg-white/20"
                >
                  Mute All
                </button>
              </div>
            )}

            {activePanel === "chat" ? (
              <ChatPanel
                messages={messages}
                chatEnabled={chatEnabled}
                selfCanChat={selfCanChat}
                hasHostControl={hasHostControl}
                onSendMessage={handleSendChatMessage}
                onToggleGlobalChat={handleToggleGlobalChat}
              />
            ) : (
              <ul className="mt-3 flex-1 space-y-2.5 overflow-y-auto">
                {participants.map((p) => {
                  const isSelf = roomSession?.participantId === p.id;
                  const isParticipantHost =
                    p.is_host || p.user_id === meeting.host_id;
                  const isParticipantCohost =
                    !isParticipantHost && p.role === "cohost";
                  const pCanChat = p.can_chat ?? true;
                  const pCanVideo = p.can_video ?? true;
                  const pVideoOn = p.is_video_on ?? true;

                  return (
                    <li
                      key={p.id}
                      className="flex flex-col gap-2 rounded-xl border border-white/10 bg-black/35 p-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#0B5CFF] text-xs font-bold text-white">
                            {getInitials(p.display_name)}
                          </span>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <p className="truncate text-xs font-semibold text-white">
                                {p.display_name}
                                {isSelf ? " (You)" : ""}
                              </p>
                              {isParticipantHost && (
                                <span className="rounded bg-brand-orange/25 px-1.5 py-0.5 text-[10px] font-semibold text-orange-200">
                                  Host
                                </span>
                              )}
                              {isParticipantCohost && (
                                <span className="rounded bg-[#0B5CFF]/30 px-1.5 py-0.5 text-[10px] font-semibold text-sky-200">
                                  Co-Host
                                </span>
                              )}
                              {!pCanChat && (
                                <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-medium text-amber-200">
                                  Chat Off
                                </span>
                              )}
                              {!pCanVideo && (
                                <span className="rounded bg-red-500/20 px-1.5 py-0.5 text-[10px] font-medium text-red-200">
                                  Cam Blocked
                                </span>
                              )}
                            </div>
                            <p className="text-[10px] text-white/55">
                              {p.is_muted ? "Muted" : "Unmuted"} ·{" "}
                              {pVideoOn ? "Cam On" : "Cam Off"}
                            </p>
                          </div>
                        </div>

                        {(isSelf || (hasHostControl && !isParticipantHost)) && (
                          <button
                            type="button"
                            onClick={() => handleToggleParticipantMute(p.id)}
                            className={`shrink-0 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                              p.is_muted
                                ? "bg-red-500/20 text-red-200 hover:bg-red-500/35"
                                : "bg-emerald-500/20 text-emerald-200 hover:bg-emerald-500/35"
                            }`}
                          >
                            {p.is_muted ? "Unmute" : "Mute"}
                          </button>
                        )}
                      </div>

                      {hasHostControl && !isParticipantHost && !isSelf && (
                        <div className="flex flex-wrap items-center justify-end gap-1.5 border-t border-white/10 pt-2">
                          {pVideoOn && (
                            <button
                              type="button"
                              onClick={() => handleTurnCamOff(p.id)}
                              className="rounded-lg border border-white/15 bg-white/8 px-2 py-1 text-[10px] font-semibold text-white/85 hover:bg-white/15"
                            >
                              Turn Cam Off
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleToggleCamPermission(p.id)}
                            className="rounded-lg border border-white/15 bg-white/8 px-2 py-1 text-[10px] font-semibold text-red-200 hover:bg-white/15"
                          >
                            {pCanVideo ? "Block Cam" : "Allow Cam"}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleToggleParticipantChat(p.id)}
                            className="rounded-lg border border-white/15 bg-white/8 px-2 py-1 text-[10px] font-semibold text-amber-200 hover:bg-white/15"
                          >
                            {pCanChat ? "Disable chat" : "Enable chat"}
                          </button>
                          {isMainHost && !isParticipantCohost && (
                            <button
                              type="button"
                              onClick={() => handleAssignCohost(p.id)}
                              className="rounded-lg border border-white/15 bg-white/8 px-2 py-1 text-[10px] font-semibold text-sky-200 hover:bg-white/15"
                            >
                              Make Co-Host
                            </button>
                          )}
                          {(sharerId === p.id ||
                            allowedSharerIds.includes(p.id)) && (
                            <button
                              type="button"
                              onClick={() =>
                                sendShareControl({
                                  type: "share_revoke",
                                  target_id: p.id,
                                })
                              }
                              className="rounded-lg border border-white/15 bg-white/8 px-2 py-1 text-[10px] font-semibold text-sky-200 hover:bg-white/15"
                            >
                              {sharerId === p.id ? "Stop Share" : "Revoke Share"}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleRemoveParticipant(p.id)}
                            className="rounded-lg bg-red-600/80 px-2 py-1 text-[10px] font-semibold text-white hover:bg-red-600"
                          >
                            Remove
                          </button>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </aside>
        )}
      </main>

      {/* Zoom-style Bottom Control Bar (icon above label) */}
      <footer className="relative z-30 border-t border-white/10 bg-[#111111] px-2 py-2 sm:px-4">
        <div className="mx-auto flex max-w-3xl items-center justify-around gap-1 sm:justify-center sm:gap-5">
          {roomSession && (
            <button
              type="button"
              onClick={handleToggleSelfMute}
              className="flex flex-col items-center gap-1 rounded-xl px-2.5 py-1.5 text-[11px] font-medium text-white/85 transition-colors hover:bg-white/10"
            >
              {micOn ? (
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  <path d="M12 14a3 3 0 0 0 3-3V5a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3Z" stroke="currentColor" strokeWidth="1.8" />
                  <path d="M19 11a7 7 0 0 1-14 0M12 18v4M8 22h8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                </svg>
              ) : (
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" className="text-red-500" aria-hidden="true">
                  <path d="M12 14a3 3 0 0 0 3-3V5a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3Z" stroke="currentColor" strokeWidth="1.8" />
                  <path d="M19 11a7 7 0 0 1-14 0M12 18v4M3 3l18 18" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                </svg>
              )}
              <span className={!micOn ? "text-red-400" : ""}>
                {micOn ? "Mute" : "Unmute"}
              </span>
            </button>
          )}

          <button
            type="button"
            disabled={!selfCanVideo}
            onClick={handleToggleSelfVideo}
            className="flex flex-col items-center gap-1 rounded-xl px-2.5 py-1.5 text-[11px] font-medium text-white/85 transition-colors hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {videoOn ? (
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <rect x="2" y="6" width="14" height="12" rx="2.5" stroke="currentColor" strokeWidth="1.8" />
                <path d="M16 10l6-3.5v11L16 14v-4Z" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
              </svg>
            ) : (
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" className="text-red-500" aria-hidden="true">
                <rect x="2" y="6" width="14" height="12" rx="2.5" stroke="currentColor" strokeWidth="1.8" />
                <path d="M16 10l6-3.5v11L16 14v-4ZM3 3l18 18" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            )}
            <span className={!videoOn ? "text-red-400" : ""}>
              {selfCanVideo
                ? videoOn
                  ? "Stop video"
                  : "Start video"
                : "Cam blocked"}
            </span>
          </button>

          <button
            type="button"
            onClick={() =>
              setActivePanel((p) => (p === "chat" ? null : "chat"))
            }
            className={`flex flex-col items-center gap-1 rounded-xl px-2.5 py-1.5 text-[11px] font-medium transition-colors hover:bg-white/10 ${
              activePanel === "chat" ? "text-[#38bdf8]" : "text-white/85"
            }`}
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path
                d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v10Z"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinejoin="round"
              />
            </svg>
            <span>Chat</span>
          </button>

          {!canScreenShare ? (
            <button
              type="button"
              onClick={() =>
                setControlError(
                  "Screen sharing is not supported on this browser (common on phone browsers). You can still view shared screens."
                )
              }
              title="Screen sharing not supported on this browser — you can still view"
              className="flex flex-col items-center gap-1 rounded-xl px-2.5 py-1.5 text-[11px] font-medium text-white/45 transition-colors hover:bg-white/10"
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <rect x="2" y="3" width="20" height="14" rx="2" stroke="currentColor" strokeWidth="1.8" />
                <path d="M8 21h8M12 17v4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
              </svg>
              <span>Share</span>
            </button>
          ) : selfIsSharing ? (
            <button
              type="button"
              onClick={() => stopLocalScreenShare(true)}
              className="flex flex-col items-center gap-1 rounded-xl px-2.5 py-1.5 text-[11px] font-medium text-emerald-400 transition-colors hover:bg-white/10"
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <rect x="2" y="3" width="20" height="14" rx="2" stroke="currentColor" strokeWidth="1.8" />
                <path d="M8 21h8M12 17v4M12 13V7m0 0l-3 3m3-3l3 3" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <span>Stop share</span>
            </button>
          ) : selfCanShare ? (
            <button
              type="button"
              onClick={handleStartScreenShare}
              className="flex flex-col items-center gap-1 rounded-xl px-2.5 py-1.5 text-[11px] font-medium text-emerald-400 transition-colors hover:bg-white/10"
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <rect x="2" y="3" width="20" height="14" rx="2" stroke="currentColor" strokeWidth="1.8" />
                <path d="M8 21h8M12 17v4M12 13V7m0 0l-3 3m3-3l3 3" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <span>Share</span>
            </button>
          ) : (
            <button
              type="button"
              disabled={selfShareRequested}
              onClick={() => sendShareControl({ type: "share_request" })}
              className="flex flex-col items-center gap-1 rounded-xl px-2.5 py-1.5 text-[11px] font-medium text-white/85 transition-colors hover:bg-white/10 disabled:opacity-50"
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <rect x="2" y="3" width="20" height="14" rx="2" stroke="currentColor" strokeWidth="1.8" />
                <path d="M8 21h8M12 17v4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
              </svg>
              <span>{selfShareRequested ? "Requested" : "Share"}</span>
            </button>
          )}

          <div className="relative">
            <button
              type="button"
              onClick={() => setMoreOpen((m) => !m)}
              className="flex flex-col items-center gap-1 rounded-xl px-2.5 py-1.5 text-[11px] font-medium text-white/85 transition-colors hover:bg-white/10"
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <circle cx="5" cy="12" r="2" />
                <circle cx="12" cy="12" r="2" />
                <circle cx="19" cy="12" r="2" />
              </svg>
              <span>More</span>
            </button>

            {moreOpen && (
              <div className="absolute bottom-14 right-0 z-40 w-52 rounded-xl border border-white/15 bg-[#1b1b1b] p-1.5 text-xs shadow-2xl">
                <button
                  type="button"
                  onClick={() => {
                    setActivePanel((p) =>
                      p === "participants" ? null : "participants"
                    );
                    setMoreOpen(false);
                  }}
                  className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-white/90 hover:bg-white/10"
                >
                  <span>Participants</span>
                  <span className="text-white/55">{participants.length}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    handleCopyInvite();
                    setMoreOpen(false);
                  }}
                  className="flex w-full rounded-lg px-3 py-2 text-left text-white/90 hover:bg-white/10"
                >
                  {copied ? "Invite Link Copied" : "Copy Invite Link"}
                </button>
                {hasHostControl && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        sendShareControl({
                          type: whiteboardOpen ? "wb_close" : "wb_open",
                        });
                        setMoreOpen(false);
                      }}
                      className="flex w-full rounded-lg px-3 py-2 text-left text-white/90 hover:bg-white/10"
                    >
                      {whiteboardOpen ? "Close Whiteboard" : "Open Whiteboard"}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        handleMuteAll();
                        setMoreOpen(false);
                      }}
                      className="flex w-full rounded-lg px-3 py-2 text-left text-white/90 hover:bg-white/10"
                    >
                      Mute All
                    </button>
                  </>
                )}
              </div>
            )}
          </div>

          {canEndForAll ? (
            <button
              type="button"
              disabled={ending}
              onClick={handleEndForAll}
              className="flex flex-col items-center gap-1 rounded-xl px-2.5 py-1.5 text-[11px] font-medium text-white/90 transition-colors hover:bg-white/10 disabled:opacity-60"
            >
              <span className="flex h-6 w-8 items-center justify-center rounded-lg border-2 border-red-500 text-red-500">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
                </svg>
              </span>
              <span className="text-red-400">{ending ? "Ending" : "End"}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={handleLeave}
              className="flex flex-col items-center gap-1 rounded-xl px-2.5 py-1.5 text-[11px] font-medium text-white/90 transition-colors hover:bg-white/10"
            >
              <span className="flex h-6 w-8 items-center justify-center rounded-lg border-2 border-red-500 text-red-500">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
                </svg>
              </span>
              <span className="text-red-400">Leave</span>
            </button>
          )}
        </div>
      </footer>
    </div>
  );
}
