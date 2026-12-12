"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Participant } from "@/lib/api";

interface SignalPayload {
  sdp?: RTCSessionDescriptionInit;
  candidate?: RTCIceCandidateInit;
}

const DEFAULT_ICE_SERVERS: RTCIceServer[] = [
  { urls: "stun:stun.l.google.com:19302" },
  { urls: "stun:stun1.l.google.com:19302" },
  { urls: "stun:stun.cloudflare.com:3478" },
];

function getIceServers(): RTCIceServer[] {
  const raw = process.env.NEXT_PUBLIC_ICE_SERVERS;
  if (!raw) return DEFAULT_ICE_SERVERS;
  try {
    const parsed = JSON.parse(raw) as RTCIceServer[];
    return Array.isArray(parsed) && parsed.length > 0
      ? parsed
      : DEFAULT_ICE_SERVERS;
  } catch {
    return DEFAULT_ICE_SERVERS;
  }
}

const MAX_RTC_PEERS = 4;

export function useWebRtcMesh({
  wsRef,
  wsConnected,
  selfId,
  participants,
  localStream,
  enabled,
}: {
  wsRef: React.MutableRefObject<WebSocket | null>;
  wsConnected: boolean;
  selfId: number | null;
  participants: Participant[];
  localStream: MediaStream | null;
  enabled: boolean;
}) {
  const peersRef = useRef<Map<number, RTCPeerConnection>>(new Map());
  const pendingCandidatesRef = useRef<Map<number, RTCIceCandidateInit[]>>(
    new Map()
  );
  const outboundQueueRef = useRef<
    Array<{ targetId: number; signal: SignalPayload }>
  >([]);
  const localStreamRef = useRef<MediaStream | null>(localStream);
  const [remoteStreams, setRemoteStreams] = useState<
    Record<number, MediaStream>
  >({});
  const [peerStates, setPeerStates] = useState<Record<number, string>>({});

  useEffect(() => {
    localStreamRef.current = localStream;
  }, [localStream]);

  const sendSignal = useCallback(
    (targetId: number, signal: SignalPayload) => {
      const ws = wsRef.current;
      if (!ws || ws.readyState !== WebSocket.OPEN) {
        outboundQueueRef.current.push({ targetId, signal });
        return;
      }
      ws.send(
        JSON.stringify({ type: "rtc_signal", target_id: targetId, signal })
      );
    },
    [wsRef]
  );

  // Flush queued outbound signals as soon as WebSocket is OPEN
  useEffect(() => {
    if (!wsConnected) return;
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    const queued = outboundQueueRef.current.splice(0);
    for (const item of queued) {
      ws.send(
        JSON.stringify({
          type: "rtc_signal",
          target_id: item.targetId,
          signal: item.signal,
        })
      );
    }
  }, [wsConnected, wsRef]);

  const closePeer = useCallback((peerId: number) => {
    const pc = peersRef.current.get(peerId);
    if (pc) {
      pc.close();
      peersRef.current.delete(peerId);
    }
    pendingCandidatesRef.current.delete(peerId);
    setRemoteStreams((prev) => {
      if (!(peerId in prev)) return prev;
      const next = { ...prev };
      delete next[peerId];
      return next;
    });
  }, []);

  const getOrCreatePeer = useCallback(
    (peerId: number): RTCPeerConnection => {
      const existing = peersRef.current.get(peerId);
      if (existing) return existing;

      const pc = new RTCPeerConnection({ iceServers: getIceServers() });

      const currentStream = localStreamRef.current;
      if (currentStream) {
        currentStream.getTracks().forEach((track) => {
          pc.addTrack(track, currentStream);
        });
      }

      pc.onicecandidate = (event) => {
        if (event.candidate) {
          sendSignal(peerId, { candidate: event.candidate.toJSON() });
        }
      };

      pc.ontrack = (event) => {
        setRemoteStreams((prev) => {
          const prevStream = prev[peerId];
          const tracks = new Map<string, MediaStreamTrack>();
          if (prevStream) {
            prevStream.getTracks().forEach((t) => tracks.set(t.id, t));
          }
          if (event.streams[0]) {
            event.streams[0].getTracks().forEach((t) => tracks.set(t.id, t));
          } else if (event.track) {
            tracks.set(event.track.id, event.track);
          }
          return {
            ...prev,
            [peerId]: new MediaStream(Array.from(tracks.values())),
          };
        });
      };

      pc.onconnectionstatechange = () => {
        setPeerStates((prev) => ({ ...prev, [peerId]: pc.connectionState }));
        if (
          pc.connectionState === "failed" ||
          pc.connectionState === "closed"
        ) {
          closePeer(peerId);
        }
      };

      peersRef.current.set(peerId, pc);
      return pc;
    },
    [sendSignal, closePeer]
  );

  // Sync peer connections with active non-mock participants once WS is connected
  useEffect(() => {
    if (!enabled || !wsConnected || !selfId) return;

    const realPeers = participants
      .filter((p) => p.id !== selfId && !p.is_mock)
      .slice(0, MAX_RTC_PEERS);
    const activeIds = new Set(realPeers.map((p) => p.id));

    for (const existingId of Array.from(peersRef.current.keys())) {
      if (!activeIds.has(existingId)) {
        closePeer(existingId);
      }
    }

    realPeers.forEach((peer) => {
      if (selfId < peer.id && !peersRef.current.has(peer.id)) {
        const pc = getOrCreatePeer(peer.id);
        pc.createOffer()
          .then((offer) => pc.setLocalDescription(offer).then(() => offer))
          .then((offer) => sendSignal(peer.id, { sdp: offer }))
          .catch(() => {});
      }
    });
  }, [
    enabled,
    wsConnected,
    selfId,
    participants,
    getOrCreatePeer,
    sendSignal,
    closePeer,
  ]);

  // Update tracks on existing peer connections and renegotiate when localStream changes
  useEffect(() => {
    if (!enabled || !wsConnected) return;
    peersRef.current.forEach((pc, peerId) => {
      const senders = pc.getSenders();
      const tracks = localStream ? localStream.getTracks() : [];
      let needsRenegotiation = false;

      tracks.forEach((track) => {
        const existingSender = senders.find(
          (s) => s.track?.kind === track.kind
        );
        if (existingSender) {
          existingSender.replaceTrack(track).catch(() => {});
        } else if (localStream) {
          pc.addTrack(track, localStream);
          needsRenegotiation = true;
        }
      });

      if (
        (needsRenegotiation || (selfId && selfId < peerId)) &&
        pc.signalingState === "stable"
      ) {
        pc.createOffer()
          .then((offer) => pc.setLocalDescription(offer).then(() => offer))
          .then((offer) => sendSignal(peerId, { sdp: offer }))
          .catch(() => {});
      }
    });
  }, [enabled, wsConnected, localStream, selfId, sendSignal]);

  const handleSignal = useCallback(
    async (fromId: number, signal: SignalPayload) => {
      if (!enabled || !selfId) return;
      const pc = getOrCreatePeer(fromId);

      try {
        if (signal.sdp) {
          if (signal.sdp.type === "offer" && pc.signalingState !== "stable") {
            if (selfId > fromId) {
              await pc.setLocalDescription({ type: "rollback" });
            } else {
              return;
            }
          }
          await pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));

          const queued = pendingCandidatesRef.current.get(fromId);
          if (queued && queued.length > 0) {
            pendingCandidatesRef.current.delete(fromId);
            for (const c of queued) {
              await pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => {});
            }
          }

          if (signal.sdp.type === "offer") {
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            sendSignal(fromId, { sdp: answer });
          }
        } else if (signal.candidate) {
          if (!pc.remoteDescription) {
            const list = pendingCandidatesRef.current.get(fromId) ?? [];
            list.push(signal.candidate);
            pendingCandidatesRef.current.set(fromId, list);
          } else {
            await pc.addIceCandidate(new RTCIceCandidate(signal.candidate));
          }
        }
      } catch {
        // Ignore transient WebRTC negotiation races
      }
    },
    [enabled, selfId, getOrCreatePeer, sendSignal]
  );

  useEffect(() => {
    const peers = peersRef.current;
    return () => {
      peers.forEach((pc) => pc.close());
      peers.clear();
    };
  }, []);

  return { remoteStreams, peerStates, handleSignal };
}
