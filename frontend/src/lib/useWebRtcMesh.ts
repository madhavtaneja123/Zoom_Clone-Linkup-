"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Participant } from "@/lib/api";

interface SignalPayload {
  sdp?: RTCSessionDescriptionInit;
  candidate?: RTCIceCandidateInit;
}

export interface PeerDebugStats {
  peerId: number;
  signalingState: string;
  iceConnectionState: string;
  connectionState: string;
  hasTurnServer: boolean;
  bytesSent: number | null;
  bytesReceived: number | null;
  inboundAudioLevel: number | null;
  localMicLevel: number | null;
  remoteAudioTrack: string;
  transportType: "relay" | "direct" | "unknown";
  senderAudioTrack: string;
}

function extractDtlsFingerprint(sdp?: string): string | null {
  if (!sdp) return null;
  const match = sdp.match(/^a=fingerprint:([^\r\n]+)/m);
  return match ? match[1].trim() : null;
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
  debugMode = false,
  forceRelay = false,
}: {
  wsRef: React.MutableRefObject<WebSocket | null>;
  wsConnected: boolean;
  selfId: number | null;
  participants: Participant[];
  connectedIds: number[];
  localStream: MediaStream | null;
  screenTrack?: MediaStreamTrack | null;
  enabled: boolean;
  debugMode?: boolean;
  forceRelay?: boolean;
}) {
  const peersRef = useRef<Map<number, RTCPeerConnection>>(new Map());
  const pendingCandidatesRef = useRef<Map<number, RTCIceCandidateInit[]>>(
    new Map()
  );
  const signalChainsRef = useRef<Map<number, Promise<void>>>(new Map());
  const offerRetryTimersRef = useRef<Map<number, ReturnType<typeof setTimeout>>>(
    new Map()
  );
  const iceServersRef = useRef<RTCIceServer[]>(DEFAULT_ICE_SERVERS);
  const localStreamRef = useRef<MediaStream | null>(localStream);
  const screenTrackRef = useRef<MediaStreamTrack | null>(screenTrack ?? null);
  const selfIdRef = useRef<number | null>(selfId);

  const [remoteStreams, setRemoteStreams] = useState<
    Record<number, MediaStream>
  >({});
  const [peerStates, setPeerStates] = useState<Record<number, string>>({});
  const [debugStats, setDebugStats] = useState<Record<number, PeerDebugStats>>(
    {}
  );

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
      if (pc.signalingState === "closed") return;
      const transceivers = pc.getTransceivers();
      await Promise.all(
        transceivers.map(async (transceiver) => {
          const kind =
            transceiver.receiver.track?.kind ?? transceiver.sender.track?.kind;
          if (!kind) return;
          if (
            transceiver.direction === "recvonly" ||
            transceiver.direction === "inactive"
          ) {
            try {
              transceiver.direction = "sendrecv";
            } catch {
              // Ignore direction updates on closing transceivers
            }
          }
          const track =
            kind === "video"
              ? (screenTrackRef.current ??
                stream?.getVideoTracks().find((t) => t.readyState === "live") ??
                stream?.getVideoTracks()[0] ??
                null)
              : kind === "audio"
                ? (stream
                    ?.getAudioTracks()
                    .find((t) => t.readyState === "live") ??
                  stream?.getAudioTracks()[0] ??
                  null)
                : (stream?.getTracks().find((t) => t.kind === kind) ?? null);
          if (transceiver.sender.track === track) return;
          try {
            if (kind === "audio") {
              console.log("[AudioTest][Send] attachTracks audio", {
                trackId: track?.id ?? null,
                readyState: track?.readyState ?? null,
                enabled: track?.enabled ?? null,
              });
            }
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

  const clearOfferRetry = useCallback((peerId: number) => {
    const timer = offerRetryTimersRef.current.get(peerId);
    if (timer !== undefined) {
      clearTimeout(timer);
      offerRetryTimersRef.current.delete(peerId);
    }
  }, []);

  const scheduleOfferRetry = useCallback(
    (peerId: number, pc: RTCPeerConnection) => {
      clearOfferRetry(peerId);
      const arm = (attempt: number) => {
        if (attempt >= 3) return;
        const timer = setTimeout(() => {
          offerRetryTimersRef.current.delete(peerId);
          if (peersRef.current.get(peerId) !== pc) return;
          if (
            pc.signalingState !== "have-local-offer" ||
            !pc.localDescription
          ) {
            return;
          }
          sendSignal(peerId, { sdp: pc.localDescription });
          arm(attempt + 1);
        }, 5000);
        offerRetryTimersRef.current.set(peerId, timer);
      };
      arm(0);
    },
    [clearOfferRetry, sendSignal]
  );

  const closePeer = useCallback(
    (peerId: number) => {
      clearOfferRetry(peerId);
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
    },
    [clearOfferRetry]
  );

  const closeAllPeers = useCallback(() => {
    offerRetryTimersRef.current.forEach((timer) => clearTimeout(timer));
    offerRetryTimersRef.current.clear();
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
      const pc = new RTCPeerConnection({
        iceServers: iceServersRef.current,
        iceTransportPolicy: forceRelay ? "relay" : "all",
      });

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
        console.log(
          `[AudioTest][Recv] ontrack peer=${peerId}`,
          tracks.map((t) => ({
            kind: t.kind,
            id: t.id,
            readyState: t.readyState,
            muted: t.muted,
            enabled: t.enabled,
          }))
        );
        setRemoteStreams((prev) => {
          const existing = prev[peerId];
          if (existing) {
            const prevIds = existing.getTracks().map((t) => t.id).join(",");
            const nextIds = tracks.map((t) => t.id).join(",");
            if (prevIds === nextIds) return prev;
          }
          return {
            ...prev,
            [peerId]: new MediaStream(tracks),
          };
        });
      };

      pc.onconnectionstatechange = () => {
        if (peersRef.current.get(peerId) !== pc) return;
        const state = pc.connectionState;
        console.log(`[WebRTC] peer=${peerId} connectionState=${state}`);
        setPeerStates((prev) => ({ ...prev, [peerId]: state }));

        if (state === "connected") {
          void enqueuePeerTask(peerId, async () => {
            if (peersRef.current.get(peerId) !== pc) return;
            await attachTracks(pc, localStreamRef.current);
          });
        } else if (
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
            scheduleOfferRetry(peerId, pc);
          });
        }
      };

      peersRef.current.set(peerId, pc);
      return pc;
    },
    [attachTracks, enqueuePeerTask, forceRelay, scheduleOfferRetry, sendSignal]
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
          scheduleOfferRetry(peer.id, pc);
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
    scheduleOfferRetry,
    sendSignal,
    closePeer,
    closeAllPeers,
  ]);

  // Replace tracks on existing peers when localStream or screenTrack changes (serialized per peer, no renegotiation)
  useEffect(() => {
    localStreamRef.current = localStream;
    screenTrackRef.current = screenTrack ?? null;
    if (!enabled || !wsConnected) return;
    peersRef.current.forEach((pc, peerId) => {
      void enqueuePeerTask(peerId, async () => {
        if (peersRef.current.get(peerId) !== pc) return;
        await attachTracks(pc, localStream);
      });
    });
  }, [enabled, wsConnected, localStream, screenTrack, attachTracks, enqueuePeerTask]);

  const handleSignal = useCallback(
    (fromId: number, signal: SignalPayload) => {
      if (!enabled || wsRef.current?.readyState !== WebSocket.OPEN || !selfId) {
        return;
      }

      void enqueuePeerTask(fromId, async () => {
        try {
          if (signal.sdp) {
            if (signal.sdp.type === "offer") {
              if (selfId < fromId) return;

              let pc = peersRef.current.get(fromId);
              if (pc) {
                const currentRemoteFp = extractDtlsFingerprint(
                  pc.remoteDescription?.sdp
                );
                const incomingFp = extractDtlsFingerprint(signal.sdp.sdp);
                if (
                  currentRemoteFp &&
                  incomingFp &&
                  currentRemoteFp !== incomingFp
                ) {
                  const preservedCandidates =
                    pendingCandidatesRef.current.get(fromId);
                  pc.close();
                  peersRef.current.delete(fromId);
                  clearOfferRetry(fromId);
                  pc = createPeer(fromId);
                  if (preservedCandidates && preservedCandidates.length > 0) {
                    pendingCandidatesRef.current.set(
                      fromId,
                      preservedCandidates
                    );
                  }
                }
              } else {
                pc = createPeer(fromId);
              }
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
              clearOfferRetry(fromId);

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
        } catch (err) {
          console.warn(`[WebRTC] Signaling error with peer=${fromId}:`, err);
        }
      });
    },
    [
      enabled,
      wsRef,
      selfId,
      enqueuePeerTask,
      createPeer,
      clearOfferRetry,
      attachTracks,
      sendSignal,
    ]
  );

  useEffect(() => {
    const peers = peersRef.current;
    const pending = pendingCandidatesRef.current;
    const chains = signalChainsRef.current;
    const timers = offerRetryTimersRef.current;
    return () => {
      timers.forEach((timer) => clearTimeout(timer));
      timers.clear();
      peers.forEach((pc) => pc.close());
      peers.clear();
      pending.clear();
      chains.clear();
    };
  }, []);

  useEffect(() => {
    if (!debugMode || !enabled) {
      const t = setTimeout(() => setDebugStats({}), 0);
      return () => clearTimeout(t);
    }

    const pollStats = async () => {
      const next: Record<number, PeerDebugStats> = {};
      await Promise.all(
        Array.from(peersRef.current.entries()).map(async ([peerId, pc]) => {
          const audioSender = pc
            .getSenders()
            .find((s) => s.track?.kind === "audio" || s.dtmf !== null);
          const senderTrack = audioSender?.track ?? null;
          const senderAudioTrack = senderTrack
            ? `${senderTrack.readyState}/${senderTrack.enabled ? "enabled" : "disabled"}`
            : "null";
          const remoteTrack =
            pc.getReceivers().find((r) => r.track?.kind === "audio")?.track ??
            null;
          const remoteAudioTrack = remoteTrack
            ? `${remoteTrack.readyState}/${remoteTrack.muted ? "muted" : "unmuted"}`
            : "null";
          const hasTurnServer = iceServersRef.current.some((s) =>
            (Array.isArray(s.urls) ? s.urls : [s.urls]).some((u) =>
              /^turns?:/i.test(u)
            )
          );

          let bytesSent: number | null = null;
          let bytesReceived: number | null = null;
          let inboundAudioLevel: number | null = null;
          let localMicLevel: number | null = null;
          let transportType: "relay" | "direct" | "unknown" = "unknown";

          try {
            const report = await pc.getStats();
            const candidates = new Map<string, string>();
            let activePairLocalId: string | null = null;
            let activePairRemoteId: string | null = null;

            report.forEach((stat) => {
              if (
                stat.type === "outbound-rtp" &&
                stat.kind === "audio" &&
                typeof stat.bytesSent === "number"
              ) {
                bytesSent = stat.bytesSent;
              } else if (
                stat.type === "inbound-rtp" &&
                stat.kind === "audio"
              ) {
                if (typeof stat.bytesReceived === "number") {
                  bytesReceived = stat.bytesReceived;
                }
                if (typeof stat.audioLevel === "number") {
                  inboundAudioLevel = stat.audioLevel;
                }
              } else if (
                stat.type === "media-source" &&
                stat.kind === "audio" &&
                typeof stat.audioLevel === "number"
              ) {
                localMicLevel = stat.audioLevel;
              } else if (
                (stat.type === "local-candidate" ||
                  stat.type === "remote-candidate") &&
                typeof stat.candidateType === "string"
              ) {
                candidates.set(stat.id, stat.candidateType);
              } else if (
                stat.type === "candidate-pair" &&
                (stat.nominated === true || stat.state === "succeeded")
              ) {
                activePairLocalId = stat.localCandidateId ?? null;
                activePairRemoteId = stat.remoteCandidateId ?? null;
              }
            });

            if (activePairLocalId || activePairRemoteId) {
              const localType = activePairLocalId
                ? candidates.get(activePairLocalId)
                : undefined;
              const remoteType = activePairRemoteId
                ? candidates.get(activePairRemoteId)
                : undefined;
              if (localType === "relay" || remoteType === "relay") {
                transportType = "relay";
              } else if (localType || remoteType) {
                transportType = "direct";
              }
            }
          } catch {
            // Ignore getStats errors on closing peers
          }

          next[peerId] = {
            peerId,
            signalingState: pc.signalingState,
            iceConnectionState: pc.iceConnectionState,
            connectionState: pc.connectionState,
            hasTurnServer,
            bytesSent,
            bytesReceived,
            inboundAudioLevel,
            localMicLevel,
            remoteAudioTrack,
            transportType,
            senderAudioTrack,
          };
        })
      );
      setDebugStats(next);
    };

    void pollStats();
    const interval = setInterval(() => {
      void pollStats();
    }, 1000);
    return () => clearInterval(interval);
  }, [debugMode, enabled]);

  // Periodic console.log diagnostics for audio sending & receiving (works even without ?debug=1)
  useEffect(() => {
    if (!enabled) return;
    const logAudioStats = async () => {
      if (peersRef.current.size === 0) return;
      for (const [peerId, pc] of peersRef.current.entries()) {
        const audioSender = pc
          .getSenders()
          .find((s) => s.track?.kind === "audio" || s.dtmf !== null);
        const senderTrack = audioSender?.track ?? null;
        const remoteTrack =
          pc.getReceivers().find((r) => r.track?.kind === "audio")?.track ??
          null;
        let bytesSent: number | null = null;
        let bytesReceived: number | null = null;
        let localMicLevel: number | null = null;
        let inboundAudioLevel: number | null = null;
        try {
          const report = await pc.getStats();
          report.forEach((stat) => {
            if (stat.type === "outbound-rtp" && stat.kind === "audio") {
              bytesSent = stat.bytesSent ?? null;
            } else if (stat.type === "inbound-rtp" && stat.kind === "audio") {
              bytesReceived = stat.bytesReceived ?? null;
              if (typeof stat.audioLevel === "number") {
                inboundAudioLevel = stat.audioLevel;
              }
            } else if (
              stat.type === "media-source" &&
              stat.kind === "audio" &&
              typeof stat.audioLevel === "number"
            ) {
              localMicLevel = stat.audioLevel;
            }
          });
        } catch {
          // Ignore getStats errors
        }
        console.log(`[AudioTest][Stats] peer=${peerId}`, {
          state: pc.connectionState,
          ice: pc.iceConnectionState,
          sig: pc.signalingState,
          senderTrack: senderTrack
            ? `${senderTrack.readyState}/${senderTrack.enabled ? "enabled" : "disabled"}`
            : "null",
          remoteTrack: remoteTrack
            ? `${remoteTrack.readyState}/${remoteTrack.muted ? "muted" : "unmuted"}`
            : "null",
          bytesSent,
          bytesReceived,
          localMicLevel,
          inboundAudioLevel,
        });
      }
    };
    const interval = setInterval(() => {
      void logAudioStats();
    }, 4000);
    return () => clearInterval(interval);
  }, [enabled]);

  return {
    remoteStreams,
    peerStates,
    debugStats,
    handleSignal,
    resetPeer,
    setIceServers,
  };
}
