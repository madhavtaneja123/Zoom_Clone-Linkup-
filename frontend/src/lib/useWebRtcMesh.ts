"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Participant } from "@/lib/api";

interface SignalPayload {
  sdp?: RTCSessionDescriptionInit;
  candidate?: RTCIceCandidateInit;
}

const ICE_SERVERS: RTCIceServer[] = [
  { urls: "stun:stun.l.google.com:19302" },
  { urls: "stun:stun1.l.google.com:19302" },
];

const MAX_RTC_PEERS = 4;

export function useWebRtcMesh({
  wsRef,
  selfId,
  participants,
  localStream,
  enabled,
}: {
  wsRef: React.MutableRefObject<WebSocket | null>;
  selfId: number | null;
  participants: Participant[];
  localStream: MediaStream | null;
  enabled: boolean;
}) {
  const peersRef = useRef<Map<number, RTCPeerConnection>>(new Map());
  const [remoteStreams, setRemoteStreams] = useState<Record<number, MediaStream>>({});

  const sendSignal = useCallback(
    (targetId: number, signal: SignalPayload) => {
      const ws = wsRef.current;
      if (!ws || ws.readyState !== WebSocket.OPEN) return;
      ws.send(JSON.stringify({ type: "rtc_signal", target_id: targetId, signal }));
    },
    [wsRef]
  );

  const closePeer = useCallback((peerId: number) => {
    const pc = peersRef.current.get(peerId);
    if (pc) {
      pc.close();
      peersRef.current.delete(peerId);
    }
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

      const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });

      if (localStream) {
        localStream.getTracks().forEach((track) => {
          pc.addTrack(track, localStream);
        });
      }

      pc.onicecandidate = (event) => {
        if (event.candidate) {
          sendSignal(peerId, { candidate: event.candidate.toJSON() });
        }
      };

      pc.ontrack = (event) => {
        const incomingStream =
          event.streams[0] ?? new MediaStream([event.track]);
        setRemoteStreams((prev) => ({
          ...prev,
          [peerId]: new MediaStream(incomingStream.getTracks()),
        }));
      };

      pc.onconnectionstatechange = () => {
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
    [localStream, sendSignal, closePeer]
  );

  // Sync peer connections with active non-mock participants (capped at MAX_RTC_PEERS)
  useEffect(() => {
    if (!enabled || !selfId) return;

    const realPeers = participants
      .filter((p) => p.id !== selfId && !p.is_mock)
      .slice(0, MAX_RTC_PEERS);
    const activeIds = new Set(realPeers.map((p) => p.id));

    // Close peers that left
    for (const existingId of Array.from(peersRef.current.keys())) {
      if (!activeIds.has(existingId)) {
        closePeer(existingId);
      }
    }

    // Initiate offers deterministically when selfId < peerId
    realPeers.forEach((peer) => {
      if (selfId < peer.id && !peersRef.current.has(peer.id)) {
        const pc = getOrCreatePeer(peer.id);
        pc.createOffer()
          .then((offer) => pc.setLocalDescription(offer).then(() => offer))
          .then((offer) => sendSignal(peer.id, { sdp: offer }))
          .catch(() => {});
      }
    });
  }, [enabled, selfId, participants, getOrCreatePeer, sendSignal, closePeer]);

  // Update tracks on existing peer connections and renegotiate when localStream changes
  useEffect(() => {
    if (!enabled) return;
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
  }, [enabled, localStream, selfId, sendSignal]);

  const handleSignal = useCallback(
    async (fromId: number, signal: SignalPayload) => {
      if (!enabled || !selfId) return;
      const pc = getOrCreatePeer(fromId);

      try {
        if (signal.sdp) {
          if (signal.sdp.type === "offer" && pc.signalingState !== "stable") {
            // Polite peer (higher ID) rolls back local offer to accept remote offer
            if (selfId > fromId) {
              await pc.setLocalDescription({ type: "rollback" });
            } else {
              return;
            }
          }
          await pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));
          if (signal.sdp.type === "offer") {
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            sendSignal(fromId, { sdp: answer });
          }
        } else if (signal.candidate) {
          await pc.addIceCandidate(new RTCIceCandidate(signal.candidate));
        }
      } catch {
        // Ignore transient WebRTC negotiation races
      }
    },
    [enabled, selfId, getOrCreatePeer, sendSignal]
  );

  // Cleanup all peer connections on unmount
  useEffect(() => {
    const peers = peersRef.current;
    return () => {
      peers.forEach((pc) => pc.close());
      peers.clear();
    };
  }, []);

  return { remoteStreams, handleSignal };
}
