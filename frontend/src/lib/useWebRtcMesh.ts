"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Participant } from "@/lib/api";

interface SignalPayload {
  sdp?: RTCSessionDescriptionInit;
  candidate?: RTCIceCandidateInit;
}

const DEFAULT_ICE_SERVERS: RTCIceServer[] = [
  { urls: "stun:stun.cloudflare.com:3478" },
];

const MAX_RTC_PEERS = 4;

export function useWebRtcMesh({
  wsRef,
  wsConnected,
  selfId,
  participants,
  connectedIds,
  localStream,
  screenTrack,
  enabled,
}: {
  wsRef: React.MutableRefObject<WebSocket | null>;
  wsConnected: boolean;
  selfId: number | null;
  participants: Participant[];
  connectedIds: number[];
  localStream: MediaStream | null;
  screenTrack?: MediaStreamTrack | null;
  enabled: boolean;
}) {
  const peersRef = useRef<Map<number, RTCPeerConnection>>(new Map());
  const pendingCandidatesRef = useRef<Map<number, RTCIceCandidateInit[]>>(
    new Map()
  );
  const signalChainsRef = useRef<Map<number, Promise<void>>>(new Map());
  const iceServersRef = useRef<RTCIceServer[]>(DEFAULT_ICE_SERVERS);
  const localStreamRef = useRef<MediaStream | null>(localStream);
  const screenTrackRef = useRef<MediaStreamTrack | null>(screenTrack ?? null);
  const selfIdRef = useRef<number | null>(selfId);

  const [remoteStreams, setRemoteStreams] = useState<
    Record<number, MediaStream>
  >({});
  const [peerStates, setPeerStates] = useState<Record<number, string>>({});

  useEffect(() => {
    localStreamRef.current = localStream;
  }, [localStream]);

  useEffect(() => {
    screenTrackRef.current = screenTrack ?? null;
  }, [screenTrack]);

  useEffect(() => {
    selfIdRef.current = selfId;
  }, [selfId]);

  const setIceServers = useCallback((servers: RTCIceServer[]) => {
    iceServersRef.current =
      Array.isArray(servers) && servers.length > 0
        ? servers
        : DEFAULT_ICE_SERVERS;
  }, []);

  const sendSignal = useCallback(
    (targetId: number, signal: SignalPayload) => {
      const ws = wsRef.current;
      if (!ws || ws.readyState !== WebSocket.OPEN) return;
      ws.send(
        JSON.stringify({ type: "rtc_signal", target_id: targetId, signal })
      );
    },
    [wsRef]
  );

  const attachTracks = useCallback(
    async (pc: RTCPeerConnection, stream: MediaStream | null) => {
      const transceivers = pc.getTransceivers();
      await Promise.all(
        transceivers.map(async (transceiver) => {
          const kind = transceiver.receiver.track.kind;
          const track =
            kind === "video"
              ? (screenTrackRef.current ??
                stream?.getTracks().find((t) => t.kind === "video") ??
                null)
              : (stream?.getTracks().find((t) => t.kind === kind) ?? null);
          try {
            await transceiver.sender.replaceTrack(track);
          } catch {
            // Ignore replaceTrack errors on closing peers
          }
        })
      );
    },
    []
  );

  const enqueuePeerTask = useCallback(
    (peerId: number, task: () => Promise<void>) => {
      const prev = signalChainsRef.current.get(peerId) ?? Promise.resolve();
      const next = prev.then(task, task).catch(() => {});
      signalChainsRef.current.set(peerId, next);
      return next;
    },
    []
  );

  const closePeer = useCallback((peerId: number) => {
    const pc = peersRef.current.get(peerId);
    if (pc) {
      pc.close();
      peersRef.current.delete(peerId);
    }
    pendingCandidatesRef.current.delete(peerId);
    signalChainsRef.current.delete(peerId);
    setRemoteStreams((prev) => {
      if (!(peerId in prev)) return prev;
      const next = { ...prev };
      delete next[peerId];
      return next;
    });
    setPeerStates((prev) => {
      if (!(peerId in prev)) return prev;
      const next = { ...prev };
      delete next[peerId];
      return next;
    });
  }, []);

  const closeAllPeers = useCallback(() => {
    peersRef.current.forEach((pc) => pc.close());
    peersRef.current.clear();
    pendingCandidatesRef.current.clear();
    signalChainsRef.current.clear();
    setRemoteStreams({});
    setPeerStates({});
  }, []);

  const resetPeer = useCallback(
    (peerId: number) => {
      closePeer(peerId);
    },
    [closePeer]
  );

  const createPeer = useCallback(
    (peerId: number): RTCPeerConnection => {
      const pc = new RTCPeerConnection({ iceServers: iceServersRef.current });

      pc.onicecandidate = (event) => {
        if (peersRef.current.get(peerId) !== pc) return;
        if (event.candidate) {
          sendSignal(peerId, { candidate: event.candidate.toJSON() });
        }
      };

      pc.ontrack = () => {
        if (peersRef.current.get(peerId) !== pc) return;
        const tracks = pc
          .getReceivers()
          .map((r) => r.track)
          .filter((t): t is MediaStreamTrack => Boolean(t));
        setRemoteStreams((prev) => ({
          ...prev,
          [peerId]: new MediaStream(tracks),
        }));
      };

      pc.onconnectionstatechange = () => {
        if (peersRef.current.get(peerId) !== pc) return;
        const state = pc.connectionState;
        console.log(`[WebRTC] peer=${peerId} connectionState=${state}`);
        setPeerStates((prev) => ({ ...prev, [peerId]: state }));

        if (
          state === "failed" &&
          selfIdRef.current !== null &&
          selfIdRef.current < peerId
        ) {
          void enqueuePeerTask(peerId, async () => {
            if (peersRef.current.get(peerId) !== pc) return;
            if (pc.signalingState !== "stable") return;
            const offer = await pc.createOffer({ iceRestart: true });
            if (peersRef.current.get(peerId) !== pc) return;
            await pc.setLocalDescription(offer);
            if (peersRef.current.get(peerId) !== pc) return;
            sendSignal(peerId, { sdp: pc.localDescription ?? offer });
          });
        }
      };

      peersRef.current.set(peerId, pc);
      return pc;
    },
    [enqueuePeerTask, sendSignal]
  );

  // Sync peer connections with non-self, non-mock participants in connectedIds (max 4)
  useEffect(() => {
    if (!enabled || !wsConnected || !selfId) {
      const t = setTimeout(() => closeAllPeers(), 0);
      return () => clearTimeout(t);
    }

    const connectedSet = new Set(connectedIds);
    const realPeers = participants
      .filter((p) => p.id !== selfId && !p.is_mock && connectedSet.has(p.id))
      .slice(0, MAX_RTC_PEERS);
    const activeIds = new Set(realPeers.map((p) => p.id));

    for (const existingId of Array.from(peersRef.current.keys())) {
      if (!activeIds.has(existingId)) {
        closePeer(existingId);
      }
    }

    realPeers.forEach((peer) => {
      if (selfId < peer.id && !peersRef.current.has(peer.id)) {
        const pc = createPeer(peer.id);
        pc.addTransceiver("audio", { direction: "sendrecv" });
        pc.addTransceiver("video", { direction: "sendrecv" });

        void enqueuePeerTask(peer.id, async () => {
          if (peersRef.current.get(peer.id) !== pc) return;
          await attachTracks(pc, localStreamRef.current);
          if (peersRef.current.get(peer.id) !== pc) return;
          const offer = await pc.createOffer();
          if (peersRef.current.get(peer.id) !== pc) return;
          await pc.setLocalDescription(offer);
          if (peersRef.current.get(peer.id) !== pc) return;
          sendSignal(peer.id, { sdp: pc.localDescription ?? offer });
        });
      }
    });
  }, [
    enabled,
    wsConnected,
    selfId,
    participants,
    connectedIds,
    createPeer,
    attachTracks,
    enqueuePeerTask,
    sendSignal,
    closePeer,
    closeAllPeers,
  ]);

  // Replace tracks on existing peers when localStream or screenTrack changes (no addTrack, no renegotiation)
  useEffect(() => {
    if (!enabled || !wsConnected) return;
    peersRef.current.forEach((pc) => {
      void attachTracks(pc, localStream);
    });
  }, [enabled, wsConnected, localStream, screenTrack, attachTracks]);

  const handleSignal = useCallback(
    (fromId: number, signal: SignalPayload) => {
      if (!enabled || !wsConnected || !selfId) return;

      void enqueuePeerTask(fromId, async () => {
        try {
          if (signal.sdp) {
            if (signal.sdp.type === "offer") {
              if (selfId < fromId) return;

              const pc = peersRef.current.get(fromId) ?? createPeer(fromId);
              await pc.setRemoteDescription(
                new RTCSessionDescription(signal.sdp)
              );
              if (peersRef.current.get(fromId) !== pc) return;

              pc.getTransceivers().forEach((transceiver) => {
                transceiver.direction = "sendrecv";
              });
              await attachTracks(pc, localStreamRef.current);
              if (peersRef.current.get(fromId) !== pc) return;

              const queued = pendingCandidatesRef.current.get(fromId);
              if (queued && queued.length > 0) {
                pendingCandidatesRef.current.delete(fromId);
                for (const c of queued) {
                  if (peersRef.current.get(fromId) !== pc) return;
                  await pc
                    .addIceCandidate(new RTCIceCandidate(c))
                    .catch(() => {});
                }
              }

              const answer = await pc.createAnswer();
              if (peersRef.current.get(fromId) !== pc) return;
              await pc.setLocalDescription(answer);
              if (peersRef.current.get(fromId) !== pc) return;

              await attachTracks(pc, localStreamRef.current);
              if (peersRef.current.get(fromId) !== pc) return;

              sendSignal(fromId, { sdp: pc.localDescription ?? answer });
            } else if (signal.sdp.type === "answer") {
              const pc = peersRef.current.get(fromId);
              if (!pc || pc.signalingState !== "have-local-offer") return;

              await pc.setRemoteDescription(
                new RTCSessionDescription(signal.sdp)
              );
              if (peersRef.current.get(fromId) !== pc) return;

              const queued = pendingCandidatesRef.current.get(fromId);
              if (queued && queued.length > 0) {
                pendingCandidatesRef.current.delete(fromId);
                for (const c of queued) {
                  if (peersRef.current.get(fromId) !== pc) return;
                  await pc
                    .addIceCandidate(new RTCIceCandidate(c))
                    .catch(() => {});
                }
              }
            }
          } else if (signal.candidate) {
            const pc = peersRef.current.get(fromId);
            if (!pc || !pc.remoteDescription) {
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
      });
    },
    [
      enabled,
      wsConnected,
      selfId,
      enqueuePeerTask,
      createPeer,
      attachTracks,
      sendSignal,
    ]
  );

  useEffect(() => {
    const peers = peersRef.current;
    const pending = pendingCandidatesRef.current;
    const chains = signalChainsRef.current;
    return () => {
      peers.forEach((pc) => pc.close());
      peers.clear();
      pending.clear();
      chains.clear();
    };
  }, []);

  return {
    remoteStreams,
    peerStates,
    handleSignal,
    resetPeer,
    setIceServers,
  };
}
