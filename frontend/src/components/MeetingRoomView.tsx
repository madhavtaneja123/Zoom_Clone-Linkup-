"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { ChatPanel } from "@/components/ChatPanel";
import { CheckIcon, CopyIcon, UsersIcon } from "@/components/Icons";
import { ServerWakeupBanner } from "@/components/ServerWakeupBanner";
import { VideoTile } from "@/components/VideoTile";
import {
  WhiteboardPanel,
  type WhiteboardStroke,
} from "@/components/WhiteboardPanel";
import {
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
import { useWebRtcMesh } from "@/lib/useWebRtcMesh";

interface MeetingRoomViewProps {
  code: string;
}

function computeActingHostId(
  list: Participant[],
  hostUserId: number
): number | null {
  const mainHost = list.find(
    (p) => p.user_id === hostUserId && p.role === "host"
  );
  if (mainHost) return mainHost.id;
  const cohost = list.find((p) => p.role === "cohost");
  return cohost ? cohost.id : null;
}

export function MeetingRoomView({ code }: MeetingRoomViewProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialMic = searchParams.get("mic") !== "0";
  const initialVideo = searchParams.get("video") !== "0";

  const [meeting, setMeeting] = useState<MeetingDetail | null>(null);
  const [participants, setParticipants] = useState<Participant[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [chatEnabled, setChatEnabled] = useState(true);
  const [sidebarTab, setSidebarTab] = useState<"participants" | "chat">("participants");
  const [actingHostId, setActingHostId] = useState<number | null>(null);
  const [roomSession, setRoomSession] = useState<StoredRoomSession | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [endedNotice, setEndedNotice] = useState(false);
  const [removedNotice, setRemovedNotice] = useState(false);
  const [copied, setCopied] = useState(false);

  const [micOn, setMicOn] = useState(initialMic);
  const [videoOn, setVideoOn] = useState(initialVideo);
  const [wsConnected, setWsConnected] = useState(false);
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

  const wsRef = useRef<WebSocket | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const screenVideoRef = useRef<HTMLVideoElement | null>(null);

  const stopLocalScreenShare = useCallback((notifyServer = true) => {
    if (screenStreamRef.current) {
      screenStreamRef.current.getTracks().forEach((track) => {
        track.onended = null;
        track.stop();
      });
      screenStreamRef.current = null;
    }
    setScreenStream(null);
    if (notifyServer && wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: "share_stop" }));
    }
  }, []);

  const stopAllTracks = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    setLocalStream(null);
  }, []);

  const {
    remoteStreams,
    peerStates,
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
      try {
        const [detail, me] = await Promise.all([
          getMeetingDetails(code),
          getCurrentUser().catch(() => null),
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
          setActingHostId(
            computeActingHostId(
              hostSession.meeting.participants,
              hostSession.meeting.host_id
            )
          );
        } else if (!session) {
          router.replace(`/join/${detail.meeting_code}`);
          return;
        } else {
          setMeeting(detail);
          setParticipants(detail.participants);
          setMessages(detail.messages ?? []);
          setChatEnabled(detail.chat_enabled ?? true);
          setActingHostId(
            computeActingHostId(detail.participants, detail.host_id)
          );
        }

        setRoomSession(session);
        setError(null);
      } catch (err) {
        if (!active) return;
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

    ws.onopen = () => {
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
          setSharerId(nextSharerId);
          setAllowedSharerIds(
            Array.isArray(msg.allowed_sharer_ids) ? msg.allowed_sharer_ids : []
          );
          setPendingShareRequestIds(
            Array.isArray(msg.pending_request_ids)
              ? msg.pending_request_ids
              : []
          );
          if (screenStreamRef.current && nextSharerId !== participantId) {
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
          if (msg.acting_host_id !== undefined) {
            setActingHostId(msg.acting_host_id);
          }

          const self = msg.participants.find((p) => p.id === participantId);
          if (self) {
            setMicOn(!self.is_muted);
            if (self.is_video_on === false || self.can_video === false) {
              setVideoOn(false);
            }
            if (self.role !== roomRole) {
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
    stopAllTracks,
    stopLocalScreenShare,
  ]);

  // Sync mute state on existing audio track without tearing down video
  useEffect(() => {
    const stream = streamRef.current;
    if (!stream) return;
    stream.getAudioTracks().forEach((track) => {
      track.enabled = micOn;
    });
  }, [micOn]);

  // Request camera/mic via WebRTC getUserMedia (works on laptop, phone, and tablet)
  useEffect(() => {
    if (!meeting || endedNotice || removedNotice) return;
    if (!micOn && !videoOn) {
      const t = setTimeout(() => stopAllTracks(), 0);
      return () => clearTimeout(t);
    }

    // If we already have the needed tracks, just toggle enabled instead of reacquiring
    const existing = streamRef.current;
    if (existing) {
      const hasVideo = existing.getVideoTracks().length > 0;
      const hasAudio = existing.getAudioTracks().length > 0;
      if ((!videoOn || hasVideo) && (!micOn || hasAudio)) {
        existing.getVideoTracks().forEach((t) => {
          t.enabled = videoOn;
        });
        existing.getAudioTracks().forEach((t) => {
          t.enabled = micOn;
        });
        return;
      }
    }

    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      return;
    }

    let cancelled = false;
    navigator.mediaDevices
      .getUserMedia({
        audio: micOn,
        video: videoOn ? { facingMode: "user" } : false,
      })
      .catch((err) => {
        if (micOn && videoOn) {
          return navigator.mediaDevices
            .getUserMedia({ audio: true, video: false })
            .then((audioOnlyStream) => {
              if (!cancelled) {
                setMediaError(
                  "Camera unavailable; joined with microphone audio only."
                );
              }
              return audioOnlyStream;
            });
        }
        throw err;
      })
      .then((stream) => {
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        stopAllTracks();
        streamRef.current = stream;
        setLocalStream(stream);
        if (stream.getVideoTracks().length > 0 || !videoOn) {
          setMediaError(null);
        }
      })
      .catch(() => {
        if (cancelled) return;
        setMediaError(
          "Camera or microphone permission was denied or unavailable on this device."
        );
      });

    return () => {
      cancelled = true;
    };
  }, [meeting, endedNotice, removedNotice, micOn, videoOn, stopAllTracks]);

  useEffect(() => {
    return () => {
      stopAllTracks();
      stopLocalScreenShare(false);
    };
  }, [stopAllTracks, stopLocalScreenShare]);

  const sendShareControl = useCallback(
    (payload: Record<string, unknown>) => {
      const ws = wsRef.current;
      if (!ws || ws.readyState !== WebSocket.OPEN) return;
      ws.send(JSON.stringify(payload));
    },
    []
  );

  const handleStartScreenShare = async () => {
    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices?.getDisplayMedia
    ) {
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
        return;
      }
      stopLocalScreenShare(false);
      track.onended = () => {
        stopLocalScreenShare(true);
      };
      screenStreamRef.current = stream;
      setScreenStream(stream);
      sendShareControl({ type: "share_start" });
    } catch {
      // User cancelled screen picker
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

  const handleToggleParticipantMute = async (targetId: number) => {
    if (!meeting || !roomSession) return;
    setControlError(null);
    try {
      await toggleParticipantMute(
        meeting.meeting_code,
        targetId,
        roomSession.token
      );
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
  }, [sharerStream]);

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
  const hasHostControl =
    roomSession !== null &&
    (roomSession.participantId === actingHostId || isMainHost);
  const canEndForAll = hasHostControl && meeting.status === "live";
  const selfParticipant = participants.find(
    (p) => p.id === roomSession?.participantId
  );
  const selfCanChat = selfParticipant?.can_chat ?? true;
  const selfCanVideo = hasHostControl || (selfParticipant?.can_video ?? true);
  const canScreenShare =
    typeof navigator !== "undefined" &&
    Boolean(navigator.mediaDevices?.getDisplayMedia);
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
    <div className="flex min-h-screen flex-col justify-between bg-surface-meeting text-white">
      {/* Top Room Header */}
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 px-4 py-3.5 sm:px-6">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/20 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-300">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />
              {meeting.status.toUpperCase()}
            </span>
            <h1 className="truncate text-base font-semibold sm:text-lg">
              {meeting.title}
            </h1>
          </div>
          <p className="mt-0.5 text-xs text-white/65">
            Host:{" "}
            <span className="font-medium text-white">{meeting.host.name}</span>{" "}
            · ID:{" "}
            <span className="font-mono text-white/90">
              {formatMeetingCode(meeting.meeting_code)}
            </span>
            {meeting.description ? ` · Purpose: ${meeting.description}` : ""}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs text-white/80">
            <UsersIcon className="h-3.5 w-3.5" />
            {participants.length} in room
          </span>

          {canEndForAll ? (
            <button
              type="button"
              disabled={ending}
              onClick={handleEndForAll}
              className="rounded-lg bg-red-600 px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-red-700 disabled:opacity-60"
            >
              {ending ? "Ending..." : "End Meeting for All"}
            </button>
          ) : (
            <button
              type="button"
              onClick={handleLeave}
              className="rounded-lg bg-red-600 px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-red-700"
            >
              Leave
            </button>
          )}
        </div>
      </header>

      {/* Main Room Grid: Video Grid + Participants/Chat Sidebar */}
      <main className="mx-auto grid w-full max-w-7xl flex-1 grid-cols-1 gap-6 px-4 py-6 lg:grid-cols-12">
        {/* Left/Center Video Grid & Invite Bar */}
        <div className="flex flex-col justify-between gap-4 lg:col-span-7">
          <div className="space-y-4">
            {mediaError && (
              <div
                role="status"
                className="rounded-xl border border-amber-400/30 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200"
              >
                {mediaError}
              </div>
            )}
            {!selfCanVideo && (
              <div
                role="status"
                className="rounded-xl border border-red-400/30 bg-red-950/40 px-4 py-2.5 text-xs text-red-200"
              >
                Your camera has been blocked by the host.
              </div>
            )}
            {audioBlocked && (
              <div className="flex items-center justify-between gap-3 rounded-xl border border-brand-blue/40 bg-brand-blue/15 px-4 py-2.5 text-xs text-sky-100">
                <span>Browser blocked automatic audio playback.</span>
                <button
                  type="button"
                  onClick={() => {
                    document.querySelectorAll("audio").forEach((el) => {
                      el.play().catch(() => {});
                    });
                    setAudioBlocked(false);
                  }}
                  className="rounded-lg bg-brand-blue px-3 py-1 font-semibold text-white hover:bg-brand-blue-hover"
                >
                  Enable Audio
                </button>
              </div>
            )}

            {hasHostControl && pendingShareRequestIds.length > 0 && (
              <div className="space-y-2 rounded-xl border border-sky-400/30 bg-sky-950/30 px-4 py-3 text-xs text-sky-100">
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
              <div className="overflow-hidden rounded-2xl border border-white/15 bg-black/80">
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

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {participants.map((p) => {
                const isSelf = roomSession?.participantId === p.id;
                const roleLabel =
                  p.role === "host"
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
                          ? Boolean(videoOn && !mediaError && selfCanVideo)
                          : p.is_video_on ?? true
                    }
                    stream={tileStream}
                    isLocal={isSelf}
                    connectionState={isSelf ? undefined : peerStates[p.id]}
                    onAudioBlocked={() => setAudioBlocked(true)}
                  />
                );
              })}
            </div>
          </div>

          <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
            <label
              htmlFor="room-invite-link"
              className="block text-xs font-semibold uppercase tracking-wider text-white/60"
            >
              Invite Link
            </label>
            <div className="mt-2 flex flex-col gap-2 sm:flex-row">
              <input
                id="room-invite-link"
                type="text"
                readOnly
                value={inviteLink}
                className="min-w-0 flex-1 rounded-xl border border-white/15 bg-black/30 px-3.5 py-2 font-mono text-xs text-white/90 focus:outline-none"
              />
              <button
                type="button"
                onClick={handleCopyInvite}
                className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-brand-blue px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-brand-blue-hover"
              >
                {copied ? (
                  <>
                    <CheckIcon className="h-4 w-4" />
                    Copied
                  </>
                ) : (
                  <>
                    <CopyIcon className="h-4 w-4" />
                    Copy Invite Link
                  </>
                )}
              </button>
            </div>
          </div>
        </div>

        {/* Right: Live Participants & Chat Panel */}
        <aside
          aria-label="Room participants and chat"
          className="flex flex-col rounded-2xl border border-white/10 bg-white/5 p-5 lg:col-span-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
            <div className="flex items-center gap-1 rounded-xl bg-black/30 p-1">
              <button
                type="button"
                onClick={() => setSidebarTab("participants")}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                  sidebarTab === "participants"
                    ? "bg-brand-blue text-white"
                    : "text-white/70 hover:text-white"
                }`}
              >
                Participants ({participants.length})
              </button>
              <button
                type="button"
                onClick={() => setSidebarTab("chat")}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                  sidebarTab === "chat"
                    ? "bg-brand-blue text-white"
                    : "text-white/70 hover:text-white"
                }`}
              >
                Chat ({messages.length})
              </button>
            </div>

            {sidebarTab === "participants" && hasHostControl && (
              <button
                type="button"
                onClick={handleMuteAll}
                className="rounded-lg border border-white/20 bg-white/10 px-2.5 py-1 text-[11px] font-semibold text-white transition-colors hover:bg-white/20"
              >
                Mute All
              </button>
            )}
          </div>

          {controlError && (
            <p
              role="alert"
              className="mt-3 rounded-lg border border-red-400/30 bg-red-950/50 px-3 py-2 text-xs text-red-200"
            >
              {controlError}
            </p>
          )}

          {sidebarTab === "chat" ? (
            <ChatPanel
              messages={messages}
              chatEnabled={chatEnabled}
              selfCanChat={selfCanChat}
              hasHostControl={hasHostControl}
              onSendMessage={handleSendChatMessage}
              onToggleGlobalChat={handleToggleGlobalChat}
            />
          ) : (
            <ul className="mt-3 space-y-2.5 overflow-y-auto">
              {participants.map((p) => {
                const isSelf = roomSession?.participantId === p.id;
                const isParticipantHost = p.role === "host";
                const isParticipantCohost = p.role === "cohost";
                const isActingHost = p.id === actingHostId && isParticipantCohost;
                const pCanChat = p.can_chat ?? true;
                const pCanVideo = p.can_video ?? true;
                const pVideoOn = p.is_video_on ?? true;

                return (
                  <li
                    key={p.id}
                    className="flex flex-col gap-2 rounded-xl border border-white/10 bg-black/25 p-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-blue/80 text-xs font-bold text-white">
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
                              <span className="rounded bg-brand-blue/30 px-1.5 py-0.5 text-[10px] font-semibold text-sky-200">
                                {isActingHost ? "Acting Host (Co-Host)" : "Co-Host"}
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

                      {/* Mute/Unmute button: self always, or others only for host/acting-host */}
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

                    {/* Host-only actions per participant */}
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
      </main>

      {/* Bottom Meeting Controls Toolbar */}
      <footer className="border-t border-white/10 bg-black/30 px-4 py-3.5">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-center gap-3">
          {roomSession && (
            <button
              type="button"
              onClick={() => handleToggleParticipantMute(roomSession.participantId)}
              className={`rounded-full px-4 py-2 text-xs font-semibold transition-colors ${
                micOn
                  ? "bg-white/15 text-white hover:bg-white/25"
                  : "bg-red-500/25 text-red-200 hover:bg-red-500/35"
              }`}
            >
              {micOn ? "Mute Mic" : "Unmute Mic"}
            </button>
          )}

          <button
            type="button"
            disabled={!selfCanVideo}
            onClick={handleToggleSelfVideo}
            className={`rounded-full px-4 py-2 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
              videoOn
                ? "bg-white/15 text-white hover:bg-white/25"
                : "bg-red-500/25 text-red-200 hover:bg-red-500/35"
            }`}
          >
            {selfCanVideo
              ? videoOn
                ? "Stop Video"
                : "Start Video"
              : "Camera Blocked"}
          </button>

          {canScreenShare &&
            (selfIsSharing ? (
              <button
                type="button"
                onClick={() => stopLocalScreenShare(true)}
                className="rounded-full bg-brand-blue px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-brand-blue-hover"
              >
                Stop Sharing
              </button>
            ) : selfCanShare ? (
              <button
                type="button"
                onClick={handleStartScreenShare}
                className="rounded-full bg-white/15 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-white/25"
              >
                Share Screen
              </button>
            ) : (
              <button
                type="button"
                disabled={selfShareRequested}
                onClick={() => sendShareControl({ type: "share_request" })}
                className="rounded-full bg-white/15 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-white/25 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {selfShareRequested ? "Share Requested" : "Request to Share"}
              </button>
            ))}

          {hasHostControl && (
            <button
              type="button"
              onClick={() =>
                sendShareControl({
                  type: whiteboardOpen ? "wb_close" : "wb_open",
                })
              }
              className={`rounded-full px-4 py-2 text-xs font-semibold transition-colors ${
                whiteboardOpen
                  ? "bg-brand-blue text-white hover:bg-brand-blue-hover"
                  : "bg-white/15 text-white hover:bg-white/25"
              }`}
            >
              {whiteboardOpen ? "Close Whiteboard" : "Whiteboard"}
            </button>
          )}

          {canEndForAll ? (
            <button
              type="button"
              disabled={ending}
              onClick={handleEndForAll}
              className="rounded-full bg-red-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-red-700 disabled:opacity-60"
            >
              {ending ? "Ending..." : "End Meeting for All"}
            </button>
          ) : (
            <button
              type="button"
              onClick={handleLeave}
              className="rounded-full bg-red-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-red-700"
            >
              Leave
            </button>
          )}
        </div>
      </footer>
    </div>
  );
}
