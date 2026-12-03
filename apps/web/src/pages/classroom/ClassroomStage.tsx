import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  CheckCircle2,
  Copy,
  ExternalLink,
  GripVertical,
  Hand,
  Link2,
  LogOut,
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  Minus,
  MonitorOff,
  MonitorUp,
  Move,
  PanelRightClose,
  PanelRightOpen,
  Play,
  Settings2,
  ShieldCheck,
  Sparkles,
  Users,
  Video,
  VideoOff,
  Volume2,
  Wifi,
} from 'lucide-react';
import type { Socket } from 'socket.io-client';
import { apiJson } from '@/lib/apiClient';
import { getInitials } from '@/lib/utils';
import { useUIStore } from '@/stores/useUIStore';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import type { WhiteboardStroke } from './ClassroomWhiteboard';

export interface ClassroomParticipantInfo {
  userId: string;
  role: 'student' | 'teacher' | 'admin';
  fullName: string;
  micOn?: boolean;
  camOn?: boolean;
  sharingScreen?: boolean;
  handRaised?: boolean;
}

export interface ParticipantMediaStatus {
  userId: string;
  role?: 'student' | 'teacher' | 'admin';
  fullName: string;
  micOn: boolean;
  camOn: boolean;
  sharingScreen: boolean;
  handRaised?: boolean;
}

export interface ClassroomReactionEvent {
  id: string;
  userId: string;
  fullName: string;
  emoji?: string;
  handRaised?: boolean;
}

export type P2PDataPayload =
  | { type: 'wb-stroke'; stroke: WhiteboardStroke }
  | { type: 'wb-clear' };

interface RtcNetworkStats {
  rttMs: number | null;
  packetLossPct: number;
  bitrateKbps: number;
}

interface ClassroomStageProps {
  sessionId?: string;
  isLiveSession: boolean;
  sessionStatus: string;
  viewerUserId?: string;
  viewerRole: 'student' | 'teacher' | 'admin';
  viewerName: string;
  teacherName: string;
  studentName: string;
  providerMode: 'jitsi' | 'manual_link';
  activeRoomCode: string;
  activeJoinUrl: string;
  micOn: boolean;
  camOn: boolean;
  handRaised: boolean;
  participants: ClassroomParticipantInfo[];
  partnerMedia: ParticipantMediaStatus | null;
  reactions: ClassroomReactionEvent[];
  socketConnected: boolean;
  socket: Socket | null;
  iceServers: RTCIceServer[];
  rtcRole: 'caller' | 'callee';
  onP2PDataMessage?: (msg: P2PDataPayload) => void;
  onDataChannelReadyChange?: (ready: boolean, sendFn: (msg: P2PDataPayload) => boolean) => void;
  onToggleMic: () => void;
  onToggleCam: () => void;
  onToggleHand: () => void;
  onSendReaction: (emoji: string) => void;
  onScreenShareChange: (sharing: boolean) => void;
  onStartSession: () => void;
  onEndSession: () => void;
  deckOpen?: boolean;
  onToggleDeck?: () => void;
  onRequestLeave?: () => void;
  onRequestEndSession?: () => void;
  onOpenEvaluation?: () => void;
  onMeetingLinkUpdated: (
    nextProvider: 'jitsi' | 'manual_link',
    nextUrl: string,
    nextRoomCode: string,
  ) => void;
}

const DEFAULT_ICE_SERVERS: RTCIceServer[] = [
  { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
];

function isBlankVideoFrame(video: HTMLVideoElement): boolean {
  if (video.videoWidth === 0 || video.videoHeight === 0 || typeof document === 'undefined') {
    return true;
  }
  try {
    const probe = document.createElement('canvas');
    probe.width = 12;
    probe.height = 12;
    const ctx = probe.getContext('2d');
    if (!ctx) return false;
    ctx.drawImage(video, 0, 0, 12, 12);
    const { data } = ctx.getImageData(0, 0, 12, 12);
    let maxLuminance = 0;
    for (let i = 0; i < data.length; i += 4) {
      const lum = Math.max(data[i], data[i + 1], data[i + 2]);
      if (lum > maxLuminance) maxLuminance = lum;
      if (maxLuminance >= 8) return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function ClassroomStage({
  sessionId,
  isLiveSession,
  sessionStatus,
  viewerUserId,
  viewerRole,
  viewerName,
  teacherName,
  studentName,
  providerMode,
  activeRoomCode,
  activeJoinUrl,
  micOn,
  camOn,
  handRaised,
  participants,
  partnerMedia,
  reactions,
  socketConnected,
  socket,
  iceServers,
  rtcRole,
  onP2PDataMessage,
  onDataChannelReadyChange,
  onToggleMic,
  onToggleCam,
  onToggleHand,
  onSendReaction,
  onScreenShareChange,
  onStartSession,
  onEndSession,
  deckOpen = true,
  onToggleDeck,
  onRequestLeave,
  onRequestEndSession,
  onOpenEvaluation,
  onMeetingLinkUpdated,
}: ClassroomStageProps) {
  const { pushToast } = useUIStore();
  const [realLatencyMs, setRealLatencyMs] = useState<number | null>(null);
  const [meetingSubMode, setMeetingSubMode] = useState<'p2p' | 'jaas'>('p2p');
  const [jaasLoading, setJaasLoading] = useState(false);
  const [jaasData, setJaasData] = useState<{
    token: string;
    appId: string;
    roomName: string;
    domain: string;
    isModerator: boolean;
  } | null>(null);
  const [swappedSpotlight, setSwappedSpotlight] = useState(false);
  // Floating overlay & Picture-in-Picture controls (Zoom & Google Meet Standard)
  const [layoutMode, setLayoutMode] = useState<'overlay' | 'split'>('split');
  const [floatingCorner, setFloatingCorner] = useState<'bottom-right' | 'bottom-left' | 'top-right' | 'top-left'>('bottom-right');
  const [floatingSize, setFloatingSize] = useState<'sm' | 'md' | 'lg'>('md');
  const [isFloatingCollapsed, setIsFloatingCollapsed] = useState(false);
  const [floatingOffset, setFloatingOffset] = useState<{ x: number; y: number } | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const dragTrackerRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null);

  const cycleFloatingCorner = () => {
    setFloatingOffset(null);
    setFloatingCorner((prev) => {
      switch (prev) {
        case 'bottom-right': return 'bottom-left';
        case 'bottom-left': return 'top-left';
        case 'top-left': return 'top-right';
        case 'top-right': return 'bottom-right';
      }
    });
  };

  const cycleFloatingSize = () => {
    setFloatingSize((prev) => (prev === 'sm' ? 'md' : prev === 'md' ? 'lg' : 'sm'));
  };

  const handleDragPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const stage = stageRef.current;
    if (!stage) return;
    const tile = (e.currentTarget.closest('[data-floating-tile]') || e.currentTarget) as HTMLElement;
    if (!tile) return;

    e.preventDefault();
    (e.target as HTMLElement).setPointerCapture(e.pointerId);

    const tileRect = tile.getBoundingClientRect();
    const stageRect = stage.getBoundingClientRect();

    dragTrackerRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origX: tileRect.left - stageRect.left,
      origY: tileRect.top - stageRect.top,
    };
    setIsDragging(true);
  };

  const handleDragPointerMove = (e: React.PointerEvent) => {
    if (!isDragging || !dragTrackerRef.current || !stageRef.current) return;
    const stageRect = stageRef.current.getBoundingClientRect();
    const deltaX = e.clientX - dragTrackerRef.current.startX;
    const deltaY = e.clientY - dragTrackerRef.current.startY;

    const newX = Math.max(8, Math.min(stageRect.width - 240, dragTrackerRef.current.origX + deltaX));
    const newY = Math.max(8, Math.min(stageRect.height - 150, dragTrackerRef.current.origY + deltaY));

    setFloatingOffset({ x: newX, y: newY });
  };

  const handleDragPointerUp = (e: React.PointerEvent) => {
    if (isDragging) {
      setIsDragging(false);
      try {
        (e.target as HTMLElement).releasePointerCapture(e.pointerId);
      } catch {
        // Pointer capture may already have been released by the browser.
      }
      dragTrackerRef.current = null;
    }
  };
  const [localMediaEnabled, setLocalMediaEnabled] = useState(false);
  const [usingSyntheticCam, setUsingSyntheticCam] = useState(false);
  const [sharingScreen, setSharingScreen] = useState(false);
  const [remoteHasVideo, setRemoteHasVideo] = useState(false);
  const [remoteHasScreen, setRemoteHasScreen] = useState(false);
  const [remoteAudioBlocked, setRemoteAudioBlocked] = useState(false);
  const [rtcStatus, setRtcStatus] = useState<'idle' | 'connecting' | 'connected'>('idle');
  const [rtcStats, setRtcStats] = useState<RtcNetworkStats | null>(null);
  const [selfSpeaking, setSelfSpeaking] = useState(false);
  const [remoteSpeaking, setRemoteSpeaking] = useState(false);
  const [devicesOpen, setDevicesOpen] = useState(false);
  const [audioInputs, setAudioInputs] = useState<MediaDeviceInfo[]>([]);
  const [videoInputs, setVideoInputs] = useState<MediaDeviceInfo[]>([]);
  const [selectedAudioId, setSelectedAudioId] = useState<string>('');
  const [selectedVideoId, setSelectedVideoId] = useState<string>('');
  const [manualUrlDraft, setManualUrlDraft] = useState(activeJoinUrl);
  const [savingLink, setSavingLink] = useState(false);

  const localStreamRef = useRef<MediaStream | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const remoteScreenStreamRef = useRef<MediaStream | null>(null);
  const screenSenderRef = useRef<RTCRtpSender | null>(null);
  const audioTransceiverRef = useRef<RTCRtpTransceiver | null>(null);
  const videoTransceiverRef = useRef<RTCRtpTransceiver | null>(null);
  const dataChannelRef = useRef<RTCDataChannel | null>(null);
  const peerRef = useRef<RTCPeerConnection | null>(null);
  const synthTimerRef = useRef<number | null>(null);
  const statsTimerRef = useRef<number | null>(null);
  const prevBytesRef = useRef<{ bytes: number; ts: number } | null>(null);
  const makingOfferRef = useRef(false);
  const ignoreOfferRef = useRef(false);
  const autoStartedRef = useRef(false);
  const pendingCandidatesRef = useRef<(RTCIceCandidateInit | null)[]>([]);

  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteScreenVideoRef = useRef<HTMLVideoElement | null>(null);
  const screenVideoRef = useRef<HTMLVideoElement | null>(null);

  const partnerParticipant = participants.find(
    (p) => (viewerUserId ? p.userId !== viewerUserId : p.role !== viewerRole),
  );
  const partnerOnline =
    socketConnected && (Boolean(partnerParticipant) || participants.length >= 2);
  const isPolitePeer =
    viewerUserId && partnerParticipant?.userId
      ? viewerUserId.localeCompare(partnerParticipant.userId) > 0
      : rtcRole === 'callee';

  useEffect(() => {
    setManualUrlDraft(activeJoinUrl);
  }, [activeJoinUrl]);

  const loadJaasToken = useCallback(async () => {
    if (!sessionId || !isLiveSession) return;
    setJaasLoading(true);
    try {
      const res = await apiJson<{
        token: string;
        appId: string;
        roomName: string;
        domain: string;
        isModerator: boolean;
      }>(`/api/v1/sessions/${sessionId}/jaas-token`);
      if (res.ok && res.data) {
        setJaasData(res.data);
      }
    } catch {
      // offline / mock fallback
    } finally {
      setJaasLoading(false);
    }
  }, [sessionId, isLiveSession]);

  useEffect(() => {
    if (meetingSubMode === 'jaas' && !jaasData && !jaasLoading) {
      void loadJaasToken();
    }
  }, [meetingSubMode, jaasData, jaasLoading, loadJaasToken]);

  // Real continuous RTT ping-pong over Socket.IO (replaces static latency)
  useEffect(() => {
    if (!socket?.connected) return;
    const interval = window.setInterval(() => {
      const clientTs = performance.now();
      socket.emit(
        'classroom:ping',
        { clientTimestamp: clientTs },
        (res?: { clientTimestamp?: number; serverTimestamp?: number }) => {
          if (res?.clientTimestamp) {
            const rtt = Math.max(1, Math.round(performance.now() - res.clientTimestamp));
            setRealLatencyMs(rtt);
          }
        },
      );
    }, 2500);
    return () => window.clearInterval(interval);
  }, [socket, socketConnected]);

  useEffect(() => {
    if (localVideoRef.current && localStreamRef.current) {
      localVideoRef.current.srcObject = localStreamRef.current;
      void localVideoRef.current.play().catch(() => undefined);
    }
  }, [localMediaEnabled, camOn, layoutMode, sharingScreen, remoteHasScreen]);

  useEffect(() => {
    if (screenVideoRef.current && screenStreamRef.current) {
      screenVideoRef.current.srcObject = screenStreamRef.current;
    }
  }, [sharingScreen]);

  useEffect(() => {
    if (remoteScreenVideoRef.current && remoteScreenStreamRef.current) {
      remoteScreenVideoRef.current.srcObject = remoteScreenStreamRef.current;
    }
  }, [remoteHasScreen]);

  useEffect(() => {
    if (
      peerRef.current &&
      iceServers.length > 0 &&
      typeof peerRef.current.setConfiguration === 'function'
    ) {
      try {
        peerRef.current.setConfiguration({ iceServers });
      } catch {
        // ignore if browser restricts setConfiguration in current state
      }
    }
  }, [iceServers]);

  const sendP2PMessage = useCallback((msg: P2PDataPayload): boolean => {
    const dc = dataChannelRef.current;
    if (!dc || dc.readyState !== 'open') return false;
    try {
      dc.send(JSON.stringify(msg));
      return true;
    } catch {
      return false;
    }
  }, []);

  const refreshDeviceList = useCallback(async () => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) return;
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      setAudioInputs(devices.filter((d) => d.kind === 'audioinput'));
      setVideoInputs(devices.filter((d) => d.kind === 'videoinput'));
    } catch {
      // ignore device enumeration denial
    }
  }, []);

  const attachAudioLevelMonitor = useCallback(
    (stream: MediaStream | null, onSpeakingChange: (speaking: boolean) => void) => {
      if (
        typeof window === 'undefined' ||
        typeof AudioContext === 'undefined' ||
        !stream ||
        stream.getAudioTracks().length === 0
      ) {
        onSpeakingChange(false);
        return () => undefined;
      }
      let ctx: AudioContext | null = null;
      let timer: number | null = null;
      try {
        ctx = new AudioContext();
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        source.connect(analyser);
        const data = new Uint8Array(analyser.frequencyBinCount);
        timer = window.setInterval(() => {
          analyser.getByteFrequencyData(data);
          let sum = 0;
          for (let i = 0; i < data.length; i += 1) sum += data[i];
          onSpeakingChange(sum / data.length > 14);
        }, 180);
      } catch {
        onSpeakingChange(false);
      }
      return () => {
        if (timer !== null) window.clearInterval(timer);
        if (ctx && ctx.state !== 'closed') {
          void ctx.close().catch(() => undefined);
        }
        onSpeakingChange(false);
      };
    },
    [],
  );

  useEffect(() => {
    if (!localMediaEnabled || !micOn) {
      setSelfSpeaking(false);
      return;
    }
    return attachAudioLevelMonitor(localStreamRef.current, setSelfSpeaking);
  }, [localMediaEnabled, micOn, attachAudioLevelMonitor]);

  useEffect(() => {
    if (!remoteHasVideo) {
      setRemoteSpeaking(false);
      return;
    }
    return attachAudioLevelMonitor(remoteStreamRef.current, setRemoteSpeaking);
  }, [remoteHasVideo, attachAudioLevelMonitor]);

  const stopSyntheticTimer = () => {
    if (synthTimerRef.current !== null) {
      window.clearInterval(synthTimerRef.current);
      synthTimerRef.current = null;
    }
  };

  const stopStatsPolling = () => {
    if (statsTimerRef.current !== null) {
      window.clearInterval(statsTimerRef.current);
      statsTimerRef.current = null;
    }
    prevBytesRef.current = null;
    setRtcStats(null);
  };

  const startStatsPolling = useCallback((pc: RTCPeerConnection) => {
    if (statsTimerRef.current !== null) return;
    statsTimerRef.current = window.setInterval(async () => {
      const active =
        pc.connectionState === 'connected' ||
        pc.iceConnectionState === 'connected' ||
        pc.iceConnectionState === 'completed';
      if (!active) return;
      try {
        const stats = await pc.getStats();
        let rttMs: number | null = null;
        let packetsLost = 0;
        let packetsReceived = 0;
        let bytesReceived = 0;

        stats.forEach((report) => {
          if (report.type === 'candidate-pair' && report.state === 'succeeded' && report.nominated) {
            if (typeof report.currentRoundTripTime === 'number') {
              rttMs = Math.round(report.currentRoundTripTime * 1000);
            }
          }
          if (report.type === 'inbound-rtp' && !report.isRemote) {
            packetsLost += typeof report.packetsLost === 'number' ? report.packetsLost : 0;
            packetsReceived += typeof report.packetsReceived === 'number' ? report.packetsReceived : 0;
            bytesReceived += typeof report.bytesReceived === 'number' ? report.bytesReceived : 0;
          }
        });

        const totalPackets = packetsLost + packetsReceived;
        const packetLossPct =
          totalPackets > 0 ? Math.round((packetsLost / totalPackets) * 1000) / 10 : 0;

        let bitrateKbps = 0;
        const now = Date.now();
        if (prevBytesRef.current && bytesReceived >= prevBytesRef.current.bytes) {
          const deltaSec = Math.max(0.5, (now - prevBytesRef.current.ts) / 1000);
          bitrateKbps = Math.round(
            ((bytesReceived - prevBytesRef.current.bytes) * 8) / deltaSec / 1000,
          );
        }
        prevBytesRef.current = { bytes: bytesReceived, ts: now };

        setRtcStats({ rttMs, packetLossPct, bitrateKbps });
      } catch {
        // ignore transient stats error
      }
    }, 2000);
  }, []);

  const createSyntheticCameraStream = useCallback(
    (displayName: string, roleLabel: string): MediaStream | null => {
      if (typeof document === 'undefined') return null;
      const canvas = document.createElement('canvas');
      canvas.width = 640;
      canvas.height = 360;
      const ctx = canvas.getContext('2d');
      if (!ctx || typeof canvas.captureStream !== 'function') return null;

      let frame = 0;
      const draw = () => {
        frame += 1;
        const grad = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
        grad.addColorStop(0, viewerRole === 'teacher' ? '#0f2922' : '#132238');
        grad.addColorStop(1, '#141517');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        const radius = 56 + Math.sin(frame * 0.15) * 8;
        ctx.beginPath();
        ctx.arc(canvas.width / 2, canvas.height / 2 - 16, radius + 14, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(16, 185, 129, 0.35)';
        ctx.lineWidth = 3;
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(canvas.width / 2, canvas.height / 2 - 16, 52, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
        ctx.fill();

        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 30px monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(getInitials(displayName, 'WE'), canvas.width / 2, canvas.height / 2 - 16);

        ctx.font = 'bold 18px sans-serif';
        ctx.fillText(displayName, canvas.width / 2, canvas.height / 2 + 62);

        ctx.fillStyle = '#6ee7b7';
        ctx.font = '13px monospace';
        const clock = new Date().toLocaleTimeString('vi-VN');
        ctx.fillText(
          `● LIVE ${roleLabel.toUpperCase()} · ${clock}`,
          canvas.width / 2,
          canvas.height / 2 + 90,
        );
      };

      draw();
      stopSyntheticTimer();
      synthTimerRef.current = window.setInterval(draw, 100);
      return canvas.captureStream(15);
    },
    [viewerRole],
  );

  const sendSignal = useCallback(
    (signal: Record<string, unknown>) => {
      if (!socket?.connected || !sessionId) return;
      socket.emit('classroom:webrtc:signal', { sessionId, signal });
    },
    [socket, sessionId],
  );

  const bindDataChannel = useCallback(
    (dc: RTCDataChannel) => {
      dataChannelRef.current = dc;
      dc.onopen = () => {
        onDataChannelReadyChange?.(true, sendP2PMessage);
      };
      dc.onclose = () => {
        onDataChannelReadyChange?.(false, sendP2PMessage);
      };
      dc.onmessage = (evt) => {
        try {
          const parsed = JSON.parse(String(evt.data)) as P2PDataPayload;
          onP2PDataMessage?.(parsed);
        } catch {
          // ignore malformed data channel payload
        }
      };
    },
    [onDataChannelReadyChange, onP2PDataMessage, sendP2PMessage],
  );

  const resetPeerConnection = useCallback(() => {
    stopStatsPolling();
    if (dataChannelRef.current) {
      dataChannelRef.current.close();
      dataChannelRef.current = null;
    }
    onDataChannelReadyChange?.(false, sendP2PMessage);
    if (peerRef.current) {
      peerRef.current.close();
      peerRef.current = null;
    }
    audioTransceiverRef.current = null;
    videoTransceiverRef.current = null;
    screenSenderRef.current = null;
    remoteStreamRef.current = null;
    remoteScreenStreamRef.current = null;
    pendingCandidatesRef.current = [];
    makingOfferRef.current = false;
    ignoreOfferRef.current = false;
    if (remoteVideoRef.current) {
      remoteVideoRef.current.srcObject = null;
    }
    if (remoteScreenVideoRef.current) {
      remoteScreenVideoRef.current.srcObject = null;
    }
    setRemoteHasVideo(false);
    setRemoteHasScreen(false);
    setRemoteAudioBlocked(false);
    setRtcStatus('idle');
  }, [onDataChannelReadyChange, sendP2PMessage]);

  const attachLocalTracksToPeer = useCallback(async (pc: RTCPeerConnection) => {
    // A participant can leave while replaceTrack is awaiting browser media work.
    // Only attach to the connection that still owns the current classroom stream.
    const isCurrentPeer = () => peerRef.current === pc && pc.signalingState !== 'closed';
    if (!localStreamRef.current || !isCurrentPeer()) return;
    const camStream = localStreamRef.current;
    const audioTrack = camStream.getAudioTracks()[0];
    const videoTrack = camStream.getVideoTracks()[0];

    if (audioTrack) {
      if (audioTransceiverRef.current) {
        await audioTransceiverRef.current.sender.replaceTrack(audioTrack).catch(() => undefined);
      } else {
        const existing = pc.getSenders().find((s) => s.track?.kind === 'audio');
        if (existing) {
          await existing.replaceTrack(audioTrack).catch(() => undefined);
        } else {
          pc.addTrack(audioTrack, camStream);
        }
      }
    }
    if (videoTrack && isCurrentPeer()) {
      if (videoTransceiverRef.current) {
        await videoTransceiverRef.current.sender.replaceTrack(videoTrack).catch(() => undefined);
      } else {
        const existing = pc
          .getSenders()
          .find((s) => s !== screenSenderRef.current && s.track?.kind === 'video');
        if (existing) {
          await existing.replaceTrack(videoTrack).catch(() => undefined);
        } else {
          pc.addTrack(videoTrack, camStream);
        }
      }
    }
  }, []);

  const ensurePeerConnection = useCallback(() => {
    if (typeof RTCPeerConnection === 'undefined') return null;
    if (peerRef.current && peerRef.current.signalingState !== 'closed') return peerRef.current;

    const pc = new RTCPeerConnection({
      iceServers: iceServers.length > 0 ? iceServers : DEFAULT_ICE_SERVERS,
    });
    peerRef.current = pc;
    setRtcStatus('connecting');

    // Create bidirectional transceivers & DataChannel immediately so ICE+DTLS connects
    // right when both participants enter, even before camera/mic are turned on.
    if (typeof pc.addTransceiver === 'function') {
      audioTransceiverRef.current = pc.addTransceiver('audio', { direction: 'sendrecv' });
      videoTransceiverRef.current = pc.addTransceiver('video', { direction: 'sendrecv' });
    }
    if (!isPolitePeer && typeof pc.createDataChannel === 'function') {
      bindDataChannel(pc.createDataChannel('webenglish-p2p', { ordered: true }));
    }
    pc.ondatachannel = (event) => {
      bindDataChannel(event.channel);
    };

    pc.onicecandidate = ({ candidate }) => {
      sendSignal({ type: 'ice', candidate: candidate ? candidate.toJSON() : null });
    };

    pc.onnegotiationneeded = async () => {
      try {
        makingOfferRef.current = true;
        const offer = await pc.createOffer();
        if (pc.signalingState !== 'stable') return;
        await pc.setLocalDescription(offer);
        if (pc.localDescription) {
          sendSignal({ type: 'offer', sdp: pc.localDescription });
        }
      } catch {
        // ignore transient negotiation overlap
      } finally {
        makingOfferRef.current = false;
      }
    };

    pc.ontrack = (event) => {
      const [incomingStream] = event.streams;
      if (
        incomingStream &&
        remoteStreamRef.current &&
        incomingStream.id !== remoteStreamRef.current.id &&
        event.track.kind === 'video'
      ) {
        remoteScreenStreamRef.current = incomingStream;
        if (remoteScreenVideoRef.current) {
          remoteScreenVideoRef.current.srcObject = incomingStream;
          void remoteScreenVideoRef.current.play().catch(() => undefined);
        }
        setRemoteHasScreen(true);
        event.track.onended = () => {
          remoteScreenStreamRef.current = null;
          setRemoteHasScreen(false);
        };
        return;
      }

      if (incomingStream) {
        remoteStreamRef.current = incomingStream;
      } else {
        if (!remoteStreamRef.current) {
          remoteStreamRef.current = new MediaStream();
        }
        remoteStreamRef.current.addTrack(event.track);
      }

      if (remoteVideoRef.current && remoteStreamRef.current) {
        remoteVideoRef.current.srcObject = remoteStreamRef.current;
        void remoteVideoRef.current.play().catch(() => {
          setRemoteAudioBlocked(true);
        });
      }
      if (event.track.kind === 'video') {
        setRemoteHasVideo(true);
      }
    };

    const updateConnectionHealth = () => {
      const connected =
        pc.connectionState === 'connected' ||
        pc.iceConnectionState === 'connected' ||
        pc.iceConnectionState === 'completed';
      if (connected) {
        setRtcStatus('connected');
        startStatsPolling(pc);
      } else if (
        pc.connectionState === 'connecting' ||
        pc.iceConnectionState === 'checking'
      ) {
        setRtcStatus('connecting');
      } else if (pc.connectionState === 'failed' || pc.iceConnectionState === 'failed') {
        setRtcStatus('connecting');
        if (typeof pc.restartIce === 'function') {
          pc.restartIce();
        }
      } else if (pc.connectionState === 'disconnected' || pc.connectionState === 'closed') {
        stopStatsPolling();
        setRtcStatus('idle');
        setRemoteHasVideo(false);
        setRemoteHasScreen(false);
      }
    };

    pc.onconnectionstatechange = updateConnectionHealth;
    pc.oniceconnectionstatechange = updateConnectionHealth;

    void attachLocalTracksToPeer(pc);
    if (screenStreamRef.current) {
      const scrTrack = screenStreamRef.current.getVideoTracks()[0];
      if (scrTrack) {
        screenSenderRef.current = pc.addTrack(scrTrack, screenStreamRef.current);
      }
    }

    return pc;
  }, [
    iceServers,
    isPolitePeer,
    bindDataChannel,
    sendSignal,
    startStatsPolling,
    attachLocalTracksToPeer,
  ]);

  const syncOffer = useCallback(async () => {
    const pc = ensurePeerConnection();
    if (!pc) return;
    await attachLocalTracksToPeer(pc);
    if (pc.signalingState !== 'stable') return;
    try {
      makingOfferRef.current = true;
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      if (pc.localDescription) {
        sendSignal({ type: 'offer', sdp: pc.localDescription });
      }
    } catch {
      // ignore negotiation race
    } finally {
      makingOfferRef.current = false;
    }
  }, [ensurePeerConnection, attachLocalTracksToPeer, sendSignal]);

  // WebRTC Perfect Negotiation signaling over Socket.IO
  useEffect(() => {
    if (!socket || !sessionId) return;

    const handleWebRtcSignal = async (evt: {
      fromUserId: string;
      signal: {
        type: 'offer' | 'answer' | 'ice' | 'renegotiate';
        sdp?: RTCSessionDescriptionInit;
        candidate?: RTCIceCandidateInit | null;
      };
    }) => {
      if (typeof RTCPeerConnection === 'undefined') return;
      const pc = ensurePeerConnection();
      if (!pc) return;

      const { signal } = evt;
      try {
        if (signal.type === 'offer' && signal.sdp) {
          const offerCollision =
            makingOfferRef.current || pc.signalingState !== 'stable';
          ignoreOfferRef.current = !isPolitePeer && offerCollision;
          if (ignoreOfferRef.current) return;

          if (offerCollision) {
            await Promise.all([
              pc.setLocalDescription({ type: 'rollback' } as RTCSessionDescriptionInit),
              pc.setRemoteDescription(new RTCSessionDescription(signal.sdp)),
            ]).catch(async () => {
              await pc.setRemoteDescription(new RTCSessionDescription(signal.sdp!));
            });
          } else {
            await pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));
          }

          await attachLocalTracksToPeer(pc);
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          if (pc.localDescription) {
            sendSignal({ type: 'answer', sdp: pc.localDescription });
          }

          while (pendingCandidatesRef.current.length > 0) {
            const cand = pendingCandidatesRef.current.shift();
            await pc
              .addIceCandidate(cand ? new RTCIceCandidate(cand) : null)
              .catch(() => undefined);
          }
        } else if (signal.type === 'answer' && signal.sdp) {
          if (pc.signalingState === 'have-local-offer') {
            await pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));
            while (pendingCandidatesRef.current.length > 0) {
              const cand = pendingCandidatesRef.current.shift();
              await pc
                .addIceCandidate(cand ? new RTCIceCandidate(cand) : null)
                .catch(() => undefined);
            }
          }
        } else if (signal.type === 'ice') {
          if (pc.remoteDescription) {
            await pc
              .addIceCandidate(signal.candidate ? new RTCIceCandidate(signal.candidate) : null)
              .catch((err) => {
                if (!ignoreOfferRef.current) console.warn('ICE error', err);
              });
          } else {
            pendingCandidatesRef.current.push(signal.candidate ?? null);
          }
        } else if (signal.type === 'renegotiate') {
          await syncOffer();
        }
      } catch {
        // non-blocking signaling recovery
      }
    };

    const handlePartnerJoined = () => {
      if (!isPolitePeer) {
        void syncOffer();
      } else {
        ensurePeerConnection();
        sendSignal({ type: 'renegotiate' });
      }
    };

    const handlePartnerLeftOrBye = () => {
      resetPeerConnection();
    };

    socket.on('classroom:webrtc:signal', handleWebRtcSignal);
    socket.on('classroom:participant-joined', handlePartnerJoined);
    socket.on('classroom:participant-left', handlePartnerLeftOrBye);
    socket.on('classroom:webrtc:bye', handlePartnerLeftOrBye);

    return () => {
      socket.off('classroom:webrtc:signal', handleWebRtcSignal);
      socket.off('classroom:participant-joined', handlePartnerJoined);
      socket.off('classroom:participant-left', handlePartnerLeftOrBye);
      socket.off('classroom:webrtc:bye', handlePartnerLeftOrBye);
    };
  }, [
    socket,
    sessionId,
    isPolitePeer,
    ensurePeerConnection,
    attachLocalTracksToPeer,
    sendSignal,
    syncOffer,
    resetPeerConnection,
  ]);

  // Cleanup all local media tracks & peer connection when leaving classroom (turns off camera LED)
  useEffect(() => {
    return () => {
      stopSyntheticTimer();
      stopStatsPolling();
      if (socket?.connected && sessionId) {
        socket.emit('classroom:webrtc:bye', { sessionId });
      }
      localStreamRef.current?.getTracks().forEach((t) => t.stop());
      screenStreamRef.current?.getTracks().forEach((t) => t.stop());
      dataChannelRef.current?.close();
      peerRef.current?.close();
      peerRef.current = null;
    };
  }, [socket, sessionId]);

  // Mute / Cam toggle uses track.enabled (never removes tracks so no SDP renegotiation needed)
  useEffect(() => {
    const stream = localStreamRef.current;
    if (!stream) return;
    stream.getAudioTracks().forEach((t) => {
      t.enabled = micOn;
    });
    stream.getVideoTracks().forEach((t) => {
      t.enabled = camOn;
    });
  }, [micOn, camOn]);

  const startLocalPreview = useCallback(
    async (opts?: { silent?: boolean; audioDeviceId?: string; videoDeviceId?: string }) => {
      let stream: MediaStream | null = null;
      let synthetic = false;

      const audioId = opts?.audioDeviceId ?? selectedAudioId;
      const videoId = opts?.videoDeviceId ?? selectedVideoId;

      const audioConstraints: MediaTrackConstraints = {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
        ...(audioId ? { deviceId: { exact: audioId } } : {}),
      };
      const videoConstraints: MediaTrackConstraints = {
        width: { ideal: 1280 },
        height: { ideal: 720 },
        frameRate: { ideal: 30 },
        ...(videoId ? { deviceId: { exact: videoId } } : {}),
      };

      if (typeof navigator !== 'undefined' && navigator.mediaDevices?.getUserMedia) {
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: videoConstraints,
            audio: audioConstraints,
          });
        } catch {
          const canvasStream = createSyntheticCameraStream(
            viewerName,
            viewerRole === 'teacher' ? 'Giảng viên' : 'Học viên',
          );
          try {
            const audioStream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints });
            if (canvasStream) {
              audioStream.getAudioTracks().forEach((t) => canvasStream.addTrack(t));
              stream = canvasStream;
            } else {
              stream = audioStream;
            }
          } catch {
            stream = canvasStream;
          }
          synthetic = true;
        }
      }

      if (!stream) {
        stream = createSyntheticCameraStream(
          viewerName,
          viewerRole === 'teacher' ? 'Giảng viên' : 'Học viên',
        );
        synthetic = true;
      }

      if (!stream) {
        if (!opts?.silent) {
          pushToast({
            tone: 'danger',
            title: 'Không thể khởi tạo luồng video',
          });
        }
        return;
      }

      localStreamRef.current?.getTracks().forEach((t) => t.stop());
      localStreamRef.current = stream;
      stream.getAudioTracks().forEach((t) => {
        t.enabled = micOn;
      });
      stream.getVideoTracks().forEach((t) => {
        t.enabled = camOn;
      });
      setUsingSyntheticCam(synthetic);
      setLocalMediaEnabled(true);
      if (localVideoRef.current) {
        localVideoRef.current.srcObject = stream;
        void localVideoRef.current.play().catch(() => undefined);
      }

      if (!synthetic) {
        const hardwareVideoTrack = stream.getVideoTracks()[0];
        if (hardwareVideoTrack && typeof window !== 'undefined') {
          window.setTimeout(() => {
            if (
              localStreamRef.current === stream &&
              (hardwareVideoTrack.readyState === 'ended' ||
                (localVideoRef.current && isBlankVideoFrame(localVideoRef.current)))
            ) {
              const fallbackCanvas = createSyntheticCameraStream(
                viewerName,
                viewerRole === 'teacher' ? 'Giảng viên' : 'Học viên',
              );
              if (fallbackCanvas) {
                stream.getAudioTracks().forEach((at) => fallbackCanvas.addTrack(at));
                hardwareVideoTrack.stop();
                localStreamRef.current = fallbackCanvas;
                setUsingSyntheticCam(true);
                if (localVideoRef.current) {
                  localVideoRef.current.srcObject = fallbackCanvas;
                  void localVideoRef.current.play().catch(() => undefined);
                }
                if (peerRef.current) {
                  void attachLocalTracksToPeer(peerRef.current);
                }
              }
            }
          }, 1600);
        }
      }

      void refreshDeviceList();

      if (peerRef.current) {
        await attachLocalTracksToPeer(peerRef.current);
      } else if (socketConnected && partnerOnline && !isPolitePeer) {
        await syncOffer();
      }

      if (!opts?.silent) {
        pushToast({
          tone: 'success',
          title: synthetic
            ? 'Đã bật Luồng Video + Mic đồng bộ WebRTC 1-1'
            : 'Đã bật Camera HD & Micro (AEC/NS/AGC) đồng bộ WebRTC 1-1',
        });
      }
    },
    [
      selectedAudioId,
      selectedVideoId,
      createSyntheticCameraStream,
      viewerName,
      viewerRole,
      micOn,
      camOn,
      refreshDeviceList,
      socketConnected,
      partnerOnline,
      isPolitePeer,
      attachLocalTracksToPeer,
      syncOffer,
      pushToast,
    ],
  );

  // Auto-start local media cleanly when entering live room
  useEffect(() => {
    if (
      !socketConnected ||
      !isLiveSession ||
      providerMode !== 'jitsi' ||
      autoStartedRef.current ||
      typeof RTCPeerConnection === 'undefined'
    ) {
      return;
    }
    autoStartedRef.current = true;
    void startLocalPreview({ silent: true });
  }, [socketConnected, isLiveSession, providerMode, startLocalPreview]);

  // Deterministic P2P handshake + recovery watchdog when both peers are in room
  useEffect(() => {
    if (
      !socketConnected ||
      !isLiveSession ||
      providerMode !== 'jitsi' ||
      !partnerOnline ||
      rtcStatus === 'connected' ||
      typeof RTCPeerConnection === 'undefined'
    ) {
      return;
    }

    const triggerHandshake = () => {
      const pc = ensurePeerConnection();
      if (!pc) return;
      if (!isPolitePeer && pc.signalingState === 'stable') {
        void syncOffer();
      } else if (isPolitePeer) {
        sendSignal({ type: 'renegotiate' });
      }
    };

    const initTimer = window.setTimeout(triggerHandshake, 200);
    const retryTimer = window.setInterval(triggerHandshake, 3500);
    return () => {
      window.clearTimeout(initTimer);
      window.clearInterval(retryTimer);
    };
  }, [
    socketConnected,
    isLiveSession,
    providerMode,
    partnerOnline,
    rtcStatus,
    isPolitePeer,
    ensurePeerConnection,
    syncOffer,
    sendSignal,
  ]);

  const stopScreenShareInternal = useCallback(() => {
    screenStreamRef.current?.getTracks().forEach((t) => t.stop());
    screenStreamRef.current = null;
    if (screenVideoRef.current) screenVideoRef.current.srcObject = null;
    if (peerRef.current && screenSenderRef.current) {
      try {
        peerRef.current.removeTrack(screenSenderRef.current);
      } catch {
        // ignore if peer closed
      }
      screenSenderRef.current = null;
    }
    setSharingScreen(false);
    onScreenShareChange(false);
  }, [onScreenShareChange]);

  const handleToggleScreenShare = async () => {
    if (sharingScreen) {
      stopScreenShareInternal();
      return;
    }
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getDisplayMedia) {
      pushToast({
        tone: 'neutral',
        title: 'Trình duyệt không hỗ trợ chia sẻ màn hình trực tiếp',
      });
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
      screenStreamRef.current = stream;
      setSharingScreen(true);
      onScreenShareChange(true);
      if (screenVideoRef.current) {
        screenVideoRef.current.srcObject = stream;
      }
      const pc = ensurePeerConnection();
      const [videoTrack] = stream.getVideoTracks();
      if (pc && videoTrack) {
        screenSenderRef.current = pc.addTrack(videoTrack, stream);
      }
      if (videoTrack) {
        videoTrack.onended = () => {
          stopScreenShareInternal();
        };
      }
    } catch {
      pushToast({ tone: 'neutral', title: 'Đã huỷ chia sẻ màn hình' });
    }
  };

  const handleUnlockRemoteAudio = () => {
    if (remoteVideoRef.current) {
      remoteVideoRef.current.muted = false;
      void remoteVideoRef.current
        .play()
        .then(() => setRemoteAudioBlocked(false))
        .catch(() => undefined);
    }
  };

  const handleOpenExternalMeeting = () => {
    if (typeof window !== 'undefined') {
      window.open(activeJoinUrl, '_blank', 'noopener,noreferrer');
    }
    pushToast({
      tone: 'success',
      title: 'Đã mở phòng họp ngoài',
      description: activeJoinUrl,
    });
  };

  const handleCopyMeetingLink = async () => {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(activeJoinUrl).catch(() => undefined);
    }
    pushToast({ tone: 'success', title: 'Đã sao chép liên kết phòng học' });
  };

  const handleSaveManualLink = async () => {
    if (!sessionId || !isLiveSession || !manualUrlDraft.trim()) return;
    setSavingLink(true);
    const res = await apiJson<{
      meetingProvider: 'jitsi' | 'manual_link';
      joinUrl: string;
      roomCode: string;
    }>(`/api/v1/sessions/${sessionId}/meeting-link`, {
      method: 'PATCH',
      body: JSON.stringify({
        meetingProvider: 'manual_link',
        joinUrl: manualUrlDraft.trim(),
      }),
    });
    setSavingLink(false);
    if (!res.ok) {
      pushToast({ tone: 'danger', title: 'Cập nhật liên kết thất bại', description: res.message });
      return;
    }
    onMeetingLinkUpdated(res.data.meetingProvider, res.data.joinUrl, res.data.roomCode);
    pushToast({
      tone: 'success',
      title: 'Đã lưu & đồng bộ liên kết Google Meet / Zoom cho cả phòng',
    });
  };

  const partnerRoleLabel = viewerRole === 'teacher' ? 'Học viên' : 'Giảng viên';
  const selfRoleLabel = viewerRole === 'teacher' ? 'Giảng viên' : 'Học viên';
  const partnerName = viewerRole === 'teacher' ? studentName : teacherName;
  const partnerInitials = getInitials(partnerName, 'PT');
  const selfInitials = getInitials(viewerName, 'ME');

  const effectivePartnerMic = partnerMedia?.micOn ?? partnerParticipant?.micOn ?? true;
  const effectivePartnerCam = partnerMedia?.camOn ?? partnerParticipant?.camOn ?? true;
  const effectivePartnerHand =
    partnerMedia?.handRaised ?? partnerParticipant?.handRaised ?? false;

  const canManageSession = isLiveSession && (viewerRole === 'teacher' || viewerRole === 'admin');

  return (
    <div data-connection-state={rtcStatus} data-partner-mic={effectivePartnerMic} data-partner-hand={effectivePartnerHand} className="classroom-media-stage flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden relative">
      <p className="classroom-partner-status">{partnerName} · Micro {effectivePartnerMic ? 'bật' : 'tắt'} · Camera {effectivePartnerCam ? 'bật' : 'tắt'}{effectivePartnerHand ? ' · Đang giơ tay' : ''}</p>
      {/* Floating Live Reactions Overlay */}
      {reactions.length > 0 && (
        <div className="pointer-events-none absolute top-3 right-4 z-20 flex flex-col items-end gap-1.5">
          {reactions.map((r) => (
            <div
              key={r.id}
              className="px-3 py-1.5 rounded-full bg-black/80 border border-white/20 text-xs font-semibold flex items-center gap-1.5 shadow-md animate-bounce"
            >
              <Hand className="h-5 w-5" aria-hidden="true" />
              <span>{r.fullName}</span>
            </div>
          ))}
        </div>
      )}

      {/* Main Edge-to-Edge Zoom Video Canvas */}
      <div
        ref={stageRef}
        onPointerMove={handleDragPointerMove}
        onPointerUp={handleDragPointerUp}
        className="flex-1 min-h-0 p-2 sm:p-2.5 flex flex-col gap-2 relative overflow-hidden select-none"
      >
        {providerMode === 'jitsi' ? (
          <>
            {meetingSubMode === 'jaas' ? (
              <div className="flex-1 min-h-[360px] rounded-xl overflow-hidden border border-white/15 bg-black relative flex flex-col items-center justify-center">
                {jaasLoading ? (
                  <div className="flex flex-col items-center gap-2 text-white/80">
                    <div className="h-6 w-6 border-2 border-emerald-400 border-t-transparent rounded-full animate-spin" />
                    <p className="text-xs">Đang cấp mã chứng thực JaaS JWT bảo mật cho lớp học 1-1...</p>
                  </div>
                ) : jaasData?.token ? (
                  <iframe
                    src={`https://${jaasData.domain}/${jaasData.appId}/${jaasData.roomName}?jwt=${jaasData.token}`}
                    allow="camera; microphone; fullscreen; display-capture; autoplay"
                    title="8x8 JaaS Classroom"
                    className="w-full h-full border-0 rounded-xl"
                  />
                ) : (
                  <div className="text-center p-6 space-y-3">
                    <p className="text-sm font-bold text-white">Chưa thể tải 8x8 JaaS trực tuyến</p>
                    <p className="text-xs text-white/70 max-w-sm mx-auto">
                      Để trải nghiệm gọi video mượt mà không cần tài khoản 8x8 ngoài, hãy dùng WebEnglish-P2P chuẩn Zoom tích hợp sẵn.
                    </p>
                    <Button variant="accent" size="sm" onClick={() => setMeetingSubMode('p2p')}>
                      Chuyển sang Call 1-1 WebEnglish-P2P
                    </Button>
                  </div>
                )}
              </div>
            ) : layoutMode === 'overlay' ? (
              /* TRUE ZOOM & GOOGLE MEET OVERLAY MODE (Full-Bleed Stage + Draggable Floating PiP) */
              <div className="relative flex-1 min-h-0 w-full h-full rounded-2xl overflow-hidden bg-[#0A0C10] border border-white/10 flex items-center justify-center">
                {/* 1. PRIMARY STAGE BACKGROUND (Full-Bleed 100%) */}
                <div className="absolute inset-0 w-full h-full overflow-hidden flex items-center justify-center bg-[#0D0F14]">
                  {/* Screen Share takes highest priority on primary stage */}
                  {remoteHasScreen ? (
                    <div className="w-full h-full relative flex items-center justify-center bg-black">
                      <video
                        ref={remoteScreenVideoRef}
                        autoPlay
                        playsInline
                        className="w-full h-full object-contain"
                      />
                      <div className="absolute top-3 left-3 z-10">
                        <Badge tone="confirmed" className="font-mono shadow-md backdrop-blur-md">
                          {partnerName} đang chia sẻ màn hình
                        </Badge>
                      </div>
                    </div>
                  ) : sharingScreen ? (
                    <div className="w-full h-full relative flex items-center justify-center bg-black">
                      <video
                        ref={screenVideoRef}
                        autoPlay
                        playsInline
                        muted
                        className="w-full h-full object-contain"
                      />
                      <div className="absolute top-3 left-3 z-10">
                        <Badge tone="completed" className="font-mono shadow-md backdrop-blur-md">
                          Bạn đang trình chiếu màn hình cho {partnerName}
                        </Badge>
                      </div>
                    </div>
                  ) : !swappedSpotlight ? (
                    /* Partner is Full-Bleed Background */
                    <div className="w-full h-full relative overflow-hidden bg-zinc-950 flex items-center justify-center">
                      <video
                        ref={remoteVideoRef}
                        autoPlay
                        playsInline
                        className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-300 ${
                          remoteHasVideo && effectivePartnerCam
                            ? 'opacity-100'
                            : 'opacity-0 pointer-events-none'
                        }`}
                      />

                      {/* Top Badges for Primary Stage Partner */}
                      <div className="absolute top-3 left-3 z-10 flex flex-wrap items-center gap-1.5 pointer-events-none">
                        <span className="px-2.5 py-1 rounded-lg bg-black/75 backdrop-blur-md text-[11px] font-bold text-white border border-white/10 shadow-sm">
                          {partnerRoleLabel}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-lg text-[11px] font-mono font-bold ${
                            partnerOnline
                              ? 'bg-emerald-500/25 text-emerald-300 border border-emerald-500/40'
                              : 'bg-amber-500/25 text-amber-200 border border-amber-500/35'
                          }`}
                        >
                          {partnerOnline ? '● Đang trong phòng' : '○ Chờ vào phòng'}
                        </span>
                        {remoteSpeaking && (
                          <span className="px-2.5 py-0.5 rounded-lg bg-emerald-400 text-black text-[11px] font-extrabold animate-pulse">
                            Đang nói
                          </span>
                        )}
                        {effectivePartnerHand && (
                          <span className="px-2 py-0.5 rounded-lg bg-amber-400 text-black text-[11px] font-bold">
                            Giơ tay
                          </span>
                        )}
                      </div>

                      {/* Partner Camera Off: Ambient Center Tile (Mathematically Centered) */}
                      {(!remoteHasVideo || !effectivePartnerCam) && (
                        <div className="absolute inset-0 z-10 flex flex-col items-center justify-center text-center p-6 space-y-3 pointer-events-none">
                          <div
                            className={`rounded-full flex items-center justify-center font-mono font-bold border-2 transition-all h-28 w-28 sm:h-32 sm:w-32 text-4xl sm:text-5xl shadow-2xl pointer-events-auto ${
                              remoteSpeaking
                                ? 'bg-gradient-to-br from-emerald-600/50 to-teal-900 border-emerald-400 text-white ring-8 ring-emerald-500/30 scale-105 shadow-[0_0_40px_rgba(52,211,153,0.4)]'
                                : partnerOnline
                                  ? 'bg-gradient-to-br from-zinc-700/60 to-zinc-950 border-white/20 text-white'
                                  : 'bg-white/5 border-white/10 text-white/50'
                            }`}
                          >
                            {partnerInitials}
                          </div>
                          <div className="space-y-1 pointer-events-auto">
                            <p className="text-base sm:text-lg font-bold text-white flex items-center justify-center gap-2">
                              <span>{partnerName}</span>
                              <span
                                className={`inline-block h-2.5 w-2.5 rounded-full ${
                                  partnerOnline ? 'bg-emerald-400' : 'bg-amber-400'
                                }`}
                              />
                            </p>
                            <p className="text-xs text-white/60 font-medium">
                              {partnerOnline
                                ? `${effectivePartnerCam ? 'Camera HD đang bật' : 'Camera đối phương đang tắt'} · ${
                                    effectivePartnerMic ? 'Micro đang bật' : 'Đã tắt micro'
                                  }`
                                : `Đang chờ ${partnerRoleLabel.toLowerCase()} tham gia phòng...`}
                            </p>
                          </div>
                          {remoteAudioBlocked && (
                            <button
                              type="button"
                              onClick={handleUnlockRemoteAudio}
                              className="mt-2 px-3.5 py-1.5 rounded-full bg-amber-500 hover:bg-amber-400 text-black text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-lg ui-transition pointer-events-auto"
                            >
                              <Volume2 className="h-4 w-4" aria-hidden="true" />
                              <span>Bật âm thanh đối phương</span>
                            </button>
                          )}
                        </div>
                      )}

                      {/* Bottom-Left Name Pill */}
                      <div className="absolute bottom-3.5 left-3.5 z-10 flex items-center gap-2 pointer-events-none">
                        <span className="px-3 py-1.5 rounded-xl bg-black/80 backdrop-blur-md text-xs font-semibold text-white flex items-center gap-2 shadow-md border border-white/15">
                          <span className={effectivePartnerMic ? 'text-emerald-400' : 'text-red-400'}>
                            {effectivePartnerMic ? <Mic className="h-3.5 w-3.5" /> : <MicOff className="h-3.5 w-3.5" />}
                          </span>
                          <span>{partnerName}</span>
                        </span>
                      </div>
                    </div>
                  ) : (
                    /* Self is Full-Bleed Background (When user swapped spotlight) */
                    <div className="w-full h-full relative overflow-hidden bg-zinc-950 flex items-center justify-center">
                      <video
                        ref={localVideoRef}
                        autoPlay
                        muted
                        playsInline
                        className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-300 ${
                          localMediaEnabled && camOn ? 'opacity-100' : 'opacity-0 pointer-events-none'
                        }`}
                      />

                      {/* Top Badges for Primary Stage Self */}
                      <div className="absolute top-3 left-3 z-10 flex flex-wrap items-center gap-1.5 pointer-events-none">
                        <span className="px-2.5 py-1 rounded-lg bg-black/75 backdrop-blur-md text-[11px] font-bold text-teal-300 border border-teal-500/30 shadow-sm">
                          Bạn · {selfRoleLabel}
                        </span>
                        {usingSyntheticCam && (
                          <span className="px-1.5 py-0.5 rounded bg-black/60 text-[10px] text-emerald-300 font-mono">
                            Live
                          </span>
                        )}
                        {selfSpeaking && (
                          <span className="px-2.5 py-0.5 rounded-lg bg-emerald-400 text-black text-[11px] font-extrabold animate-pulse">
                            Đang nói
                          </span>
                        )}
                        {handRaised && (
                          <span className="px-2 py-0.5 rounded-lg bg-amber-400 text-black text-[11px] font-bold">
                            Đang giơ tay
                          </span>
                        )}
                      </div>

                      {/* Self Camera Off: Ambient Center Tile (Mathematically Centered) */}
                      {(!localMediaEnabled || !camOn) && (
                        <div className="absolute inset-0 z-10 flex flex-col items-center justify-center text-center p-6 space-y-3 pointer-events-none">
                          <div
                            className={`rounded-full flex items-center justify-center font-mono font-bold border-2 transition-all h-28 w-28 sm:h-32 sm:w-32 text-4xl sm:text-5xl shadow-2xl pointer-events-auto ${
                              selfSpeaking
                                ? 'bg-gradient-to-br from-emerald-600/50 to-teal-900 border-emerald-400 text-white ring-8 ring-emerald-500/30 scale-105 shadow-[0_0_40px_rgba(52,211,153,0.4)]'
                                : micOn
                                  ? 'bg-gradient-to-br from-zinc-700/60 to-zinc-950 border-white/20 text-white'
                                  : 'bg-white/5 border-white/10 text-white/50'
                            }`}
                          >
                            {selfInitials}
                          </div>
                          <div className="space-y-1 pointer-events-auto">
                            <p className="text-base sm:text-lg font-bold text-white">
                              {viewerName} <span className="text-emerald-400 font-normal">(Bạn)</span>
                            </p>
                            <p className="text-xs text-white/60 font-medium">
                              {camOn ? 'Camera HD sẵn sàng' : 'Camera đang tắt'} ·{' '}
                              {micOn ? 'Micro đang bật' : 'Micro đang tắt'}
                            </p>
                          </div>
                          {!localMediaEnabled && (
                            <button
                              type="button"
                              onClick={() => void startLocalPreview()}
                              className="px-4 py-2 rounded-full bg-emerald-500 hover:bg-emerald-400 text-black text-xs font-bold flex items-center gap-1.5 shadow-lg cursor-pointer ui-transition pointer-events-auto"
                            >
                              <Video className="h-4 w-4" />
                              <span>Bật Camera HD</span>
                            </button>
                          )}
                        </div>
                      )}

                      {/* Bottom-Left Name Pill */}
                      <div className="absolute bottom-3.5 left-3.5 z-10 flex items-center gap-2 pointer-events-none">
                        <span className="px-3 py-1.5 rounded-xl bg-black/80 backdrop-blur-md text-xs font-semibold text-white flex items-center gap-2 shadow-md border border-white/15">
                          <span className={micOn ? 'text-teal-300' : 'text-red-400'}>
                            {micOn ? <Mic className="h-3.5 w-3.5" /> : <MicOff className="h-3.5 w-3.5" />}
                          </span>
                          <span>{viewerName} (Bạn)</span>
                        </span>
                      </div>
                    </div>
                  )}
                </div>

                {/* 2. FLOATING DRAGGABLE VIDEO TILE (Picture-in-Picture) */}
                {isFloatingCollapsed ? (
                  /* Collapsed Docked Side Pill */
                  <div
                    className={`absolute z-30 flex items-center gap-2 px-3 py-1.5 rounded-full bg-black/90 backdrop-blur-md border border-white/25 shadow-2xl text-xs text-white ${
                      floatingCorner === 'bottom-right'
                        ? 'bottom-4 right-4'
                        : floatingCorner === 'bottom-left'
                        ? 'bottom-4 left-4'
                        : floatingCorner === 'top-right'
                        ? 'top-4 right-4'
                        : 'top-4 left-4'
                    }`}
                  >
                    <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
                    <span className="font-semibold text-xs truncate max-w-[120px]">
                      {swappedSpotlight ? partnerName : `${viewerName} (Bạn)`}
                    </span>
                    <span className={(swappedSpotlight ? effectivePartnerMic : micOn) ? 'text-emerald-400' : 'text-red-400'}>
                      {(swappedSpotlight ? effectivePartnerMic : micOn) ? <Mic className="h-3.5 w-3.5" /> : <MicOff className="h-3.5 w-3.5" />}
                    </span>
                    <button
                      type="button"
                      onClick={() => setIsFloatingCollapsed(false)}
                      className="ml-1 p-1 rounded-md bg-white/15 hover:bg-white/30 text-white cursor-pointer ui-transition"
                      title="Mở lại khung hình camera nổi"
                    >
                      <Maximize2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ) : (
                  /* Full Floating Draggable Video Card */
                  <div
                    data-floating-tile="true"
                    style={
                      floatingOffset
                        ? { left: `${floatingOffset.x}px`, top: `${floatingOffset.y}px` }
                        : undefined
                    }
                    className={`absolute z-30 transition-shadow duration-150 rounded-2xl overflow-hidden shadow-2xl border-2 bg-[#12151D] group backdrop-blur-md flex flex-col ${
                      !floatingOffset
                        ? floatingCorner === 'bottom-right'
                          ? 'bottom-4 right-4'
                          : floatingCorner === 'bottom-left'
                          ? 'bottom-4 left-4'
                          : floatingCorner === 'top-right'
                          ? 'top-4 right-4'
                          : 'top-4 left-4'
                        : ''
                    } ${
                      floatingSize === 'sm'
                        ? 'w-44 h-28'
                        : floatingSize === 'lg'
                        ? 'w-72 sm:w-80 h-44 sm:h-48'
                        : 'w-56 sm:w-64 h-36 sm:h-40'
                    } ${
                      (swappedSpotlight ? remoteSpeaking : selfSpeaking)
                        ? 'border-emerald-400 ring-2 ring-emerald-400/40 shadow-[0_0_20px_rgba(52,211,153,0.35)]'
                        : 'border-white/20 hover:border-white/40'
                    }`}
                  >
                    {/* Header Controls Overlay */}
                    <div className="absolute top-1.5 inset-x-2 z-20 flex items-center justify-between pointer-events-auto opacity-90 group-hover:opacity-100 ui-transition">
                      {/* Drag Handle */}
                      <div
                        onPointerDown={handleDragPointerDown}
                        className="px-2 py-0.5 rounded-md bg-black/70 backdrop-blur-md text-white/80 hover:text-white cursor-move flex items-center gap-1 text-[10px] font-semibold border border-white/15 shadow-sm active:bg-black/90 select-none"
                        title="Kéo thả để di chuyển khung hình tự do"
                      >
                        <GripVertical className="h-3 w-3 text-emerald-400" />
                        <span className="hidden sm:inline">Di chuyển</span>
                      </div>

                      {/* Action buttons: Corner cycle, Swap spotlight, Resize, Collapse */}
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={cycleFloatingCorner}
                          className="p-1 rounded-md bg-black/70 hover:bg-black/90 text-white/85 hover:text-white border border-white/15 cursor-pointer ui-transition shadow-sm"
                          title="Chuyển góc (Dưới-Phải → Dưới-Trái → Trên-Trái → Trên-Phải)"
                        >
                          <Move className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setSwappedSpotlight((v) => !v)}
                          className="p-1 rounded-md bg-black/70 hover:bg-black/90 text-white/85 hover:text-white border border-white/15 cursor-pointer ui-transition shadow-sm"
                          title="Hoán đổi màn hình chính và màn hình nổi"
                        >
                          <ArrowLeftRight className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={cycleFloatingSize}
                          className="p-1 rounded-md bg-black/70 hover:bg-black/90 text-white/85 hover:text-white border border-white/15 cursor-pointer ui-transition shadow-sm"
                          title="Đổi kích thước (Nhỏ / Vừa / Lớn)"
                        >
                          <Maximize2 className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setIsFloatingCollapsed(true)}
                          className="p-1 rounded-md bg-black/70 hover:bg-red-500/80 text-white/85 hover:text-white border border-white/15 cursor-pointer ui-transition shadow-sm"
                          title="Thu gọn sang 1 bên"
                        >
                          <Minus className="h-3 w-3" />
                        </button>
                      </div>
                    </div>

                    {/* Video inside Floating Card */}
                    <div className="relative w-full h-full flex items-center justify-center bg-[#0F1117] overflow-hidden">
                      {!swappedSpotlight ? (
                        /* Self in Floating Card */
                        <>
                          <video
                            ref={localVideoRef}
                            autoPlay
                            muted
                            playsInline
                            className={`w-full h-full object-cover ${
                              localMediaEnabled && camOn ? 'opacity-100' : 'opacity-0 pointer-events-none'
                            }`}
                          />
                          {(!localMediaEnabled || !camOn) && (
                            <div className="flex flex-col items-center justify-center p-2 text-center space-y-1">
                              <div className="h-12 w-12 rounded-full bg-gradient-to-br from-zinc-700/60 to-zinc-950 border border-white/20 flex items-center justify-center font-mono font-bold text-white text-base">
                                {selfInitials}
                              </div>
                              <p className="text-[11px] font-bold text-white truncate max-w-[130px]">
                                {viewerName}
                              </p>
                              {!localMediaEnabled && (
                                <button
                                  type="button"
                                  onClick={() => void startLocalPreview()}
                                  className="px-2 py-0.5 rounded-full bg-emerald-500 text-black text-[10px] font-bold"
                                >
                                  Bật Cam
                                </button>
                              )}
                            </div>
                          )}
                          {/* Bottom Label */}
                          <div className="absolute bottom-1.5 left-2 z-10 flex items-center gap-1.5 pointer-events-none">
                            <span className="px-2 py-0.5 rounded-md bg-black/80 backdrop-blur-md text-[10px] font-semibold text-white flex items-center gap-1 border border-white/10 shadow-xs">
                              <span className={micOn ? 'text-teal-300' : 'text-red-400'}>
                                {micOn ? <Mic className="h-2.5 w-2.5" /> : <MicOff className="h-2.5 w-2.5" />}
                              </span>
                              <span>{viewerName} (Bạn)</span>
                            </span>
                          </div>
                        </>
                      ) : (
                        /* Partner in Floating Card */
                        <>
                          <video
                            ref={remoteVideoRef}
                            autoPlay
                            playsInline
                            className={`w-full h-full object-cover ${
                              remoteHasVideo && effectivePartnerCam
                                ? 'opacity-100'
                                : 'opacity-0 pointer-events-none'
                            }`}
                          />
                          {(!remoteHasVideo || !effectivePartnerCam) && (
                            <div className="flex flex-col items-center justify-center p-2 text-center space-y-1">
                              <div className="h-12 w-12 rounded-full bg-gradient-to-br from-zinc-700/60 to-zinc-950 border border-white/20 flex items-center justify-center font-mono font-bold text-white text-base">
                                {partnerInitials}
                              </div>
                              <p className="text-[11px] font-bold text-white truncate max-w-[130px]">
                                {partnerName}
                              </p>
                            </div>
                          )}
                          {/* Bottom Label */}
                          <div className="absolute bottom-1.5 left-2 z-10 flex items-center gap-1.5 pointer-events-none">
                            <span className="px-2 py-0.5 rounded-md bg-black/80 backdrop-blur-md text-[10px] font-semibold text-white flex items-center gap-1 border border-white/10 shadow-xs">
                              <span className={effectivePartnerMic ? 'text-emerald-400' : 'text-red-400'}>
                                {effectivePartnerMic ? <Mic className="h-2.5 w-2.5" /> : <MicOff className="h-2.5 w-2.5" />}
                              </span>
                              <span>{partnerName}</span>
                            </span>
                          </div>
                        </>
                      )}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              /* CLASSIC SPLIT 50/50 GALLERY MODE */
              <div className="classroom-participant-grid relative flex-1 min-h-0 w-full grid grid-cols-1 md:grid-cols-2 gap-3">
                {/* Tile 1: Partner */}
                <div
                  className={`relative rounded-2xl overflow-hidden border bg-[#15171C] flex flex-col items-center justify-center p-3 transition-all w-full h-full min-h-[220px] ${
                    remoteSpeaking
                      ? 'border-2 border-emerald-400 ring-4 ring-emerald-400/25 shadow-[0_0_20px_rgba(52,211,153,0.3)]'
                      : partnerOnline
                        ? 'border-white/15'
                        : 'border-dashed border-white/10 opacity-90'
                  }`}
                >
                  <video
                    ref={remoteVideoRef}
                    autoPlay
                    playsInline
                    className={`absolute inset-0 w-full h-full object-cover ${
                      remoteHasVideo && effectivePartnerCam
                        ? 'opacity-100'
                        : 'opacity-0 pointer-events-none'
                    }`}
                  />
                  <div className="absolute top-3 left-3 z-10 flex flex-wrap items-center gap-1.5">
                    <span className="px-2 py-0.5 rounded-md bg-black/70 backdrop-blur-md text-[11px] font-semibold text-white border border-white/10">
                      {partnerRoleLabel}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-md text-[11px] font-mono font-semibold ${
                        partnerOnline
                          ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/35'
                          : 'bg-amber-500/20 text-amber-200 border border-amber-500/30'
                      }`}
                    >
                      {partnerOnline ? '● Đang trong phòng' : '○ Chờ vào phòng'}
                    </span>
                    {remoteSpeaking && (
                      <span className="px-2 py-0.5 rounded-md bg-emerald-400 text-black text-[11px] font-bold">
                        Đang nói
                      </span>
                    )}
                  </div>
                  {(!remoteHasVideo || !effectivePartnerCam) && (
                    <div className="relative z-10 flex flex-col items-center justify-center text-center p-4 space-y-2.5">
                      <div className="h-24 w-24 rounded-full flex items-center justify-center font-mono font-bold border-2 border-white/20 bg-gradient-to-br from-zinc-700/50 to-zinc-900 text-white text-3xl">
                        {partnerInitials}
                      </div>
                      <p className="text-sm font-bold text-white">{partnerName}</p>
                    </div>
                  )}
                  <div className="absolute bottom-3 left-3 z-10 flex items-center gap-2">
                    <span className="px-2.5 py-1 rounded-md bg-black/75 backdrop-blur-md text-xs font-semibold text-white flex items-center gap-1.5 shadow-sm border border-white/10">
                      <span className={effectivePartnerMic ? 'text-emerald-400' : 'text-red-400'}>
                        {effectivePartnerMic ? <Mic className="h-3.5 w-3.5" /> : <MicOff className="h-3.5 w-3.5" />}
                      </span>
                      <span>{partnerName}</span>
                    </span>
                  </div>
                </div>

                {/* Tile 2: Self */}
                <div
                  className={`relative rounded-2xl overflow-hidden border bg-[#15171C] flex flex-col items-center justify-center p-3 transition-all w-full h-full min-h-[220px] ${
                    selfSpeaking
                      ? 'border-2 border-emerald-400 ring-4 ring-emerald-400/25 shadow-[0_0_20px_rgba(52,211,153,0.3)]'
                      : 'border-white/15'
                  }`}
                >
                  <video
                    ref={localVideoRef}
                    autoPlay
                    muted
                    playsInline
                    className={`absolute inset-0 w-full h-full object-cover ${
                      localMediaEnabled && camOn ? 'opacity-100' : 'opacity-0 pointer-events-none'
                    }`}
                  />
                  <div className="absolute top-3 left-3 z-10 flex flex-wrap items-center gap-1.5">
                    <span className="px-2 py-0.5 rounded-md bg-black/70 backdrop-blur-md text-[11px] font-semibold text-teal-300 border border-teal-500/30">
                      Bạn · {selfRoleLabel}
                    </span>
                    {selfSpeaking && (
                      <span className="px-2 py-0.5 rounded-md bg-emerald-400 text-black text-[11px] font-bold">
                        Đang nói
                      </span>
                    )}
                  </div>
                  {(!localMediaEnabled || !camOn) && (
                    <div className="relative z-10 flex flex-col items-center justify-center text-center p-4 space-y-2.5">
                      <div className="h-24 w-24 rounded-full flex items-center justify-center font-mono font-bold border-2 border-white/20 bg-gradient-to-br from-zinc-700/50 to-zinc-900 text-white text-3xl">
                        {selfInitials}
                      </div>
                      <p className="text-sm font-bold text-white">{viewerName} (Bạn)</p>
                      {!localMediaEnabled && (
                        <button
                          type="button"
                          onClick={() => void startLocalPreview()}
                          className="px-4 py-1.5 rounded-full bg-emerald-500 text-black text-xs font-bold"
                        >
                          Bật Camera HD
                        </button>
                      )}
                    </div>
                  )}
                  <div className="absolute bottom-3 left-3 z-10 flex items-center gap-2">
                    <span className="px-2.5 py-1 rounded-md bg-black/75 backdrop-blur-md text-xs font-semibold text-white flex items-center gap-1.5 shadow-sm border border-white/10">
                      <span className={micOn ? 'text-teal-300' : 'text-red-400'}>
                        {micOn ? <Mic className="h-3.5 w-3.5" /> : <MicOff className="h-3.5 w-3.5" />}
                      </span>
                      <span>{viewerName} (Bạn)</span>
                    </span>
                  </div>
                </div>
              </div>
            )}

            {/* Optional Device Picker Popover above Zoom bar */}
            {devicesOpen && (
              <div className="p-3 rounded-xl bg-[#181A20] border border-white/15 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs shrink-0">
                <div className="space-y-1">
                  <label className="block text-white/75 font-semibold">Micro thu âm (AEC/NS/AGC)</label>
                  <select
                    value={selectedAudioId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setSelectedAudioId(nextId);
                      void startLocalPreview({ audioDeviceId: nextId, videoDeviceId: selectedVideoId });
                    }}
                    className="w-full h-8 px-2 rounded bg-[#0F1115] border border-white/20 text-white"
                  >
                    <option value="">Mặc định hệ thống</option>
                    {audioInputs.map((d, idx) => (
                      <option key={d.deviceId || idx} value={d.deviceId}>
                        {d.label || `Microphone ${idx + 1}`}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="block text-white/75 font-semibold">Camera HD (720p)</label>
                  <select
                    value={selectedVideoId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setSelectedVideoId(nextId);
                      void startLocalPreview({ audioDeviceId: selectedAudioId, videoDeviceId: nextId });
                    }}
                    className="w-full h-8 px-2 rounded bg-[#0F1115] border border-white/20 text-white"
                  >
                    <option value="">Mặc định hệ thống</option>
                    {videoInputs.map((d, idx) => (
                      <option key={d.deviceId || idx} value={d.deviceId}>
                        {d.label || `Camera ${idx + 1}`}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}
          </>
        ) : (
          <div className="my-auto w-full max-w-md mx-auto p-5 rounded-xl bg-white/10 border border-white/15 text-center space-y-3">
            <p className="text-sm font-bold">Chế độ dự phòng: Google Meet / Zoom Link</p>
            <p className="text-xs text-white/75">
              Liên kết dưới đây được đồng bộ tức thời cho cả Giảng viên và Học viên.
            </p>
            <div className="font-mono text-xs px-3 py-2 rounded bg-black/30 truncate">
              {activeJoinUrl}
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <Button variant="accent" size="sm" onClick={handleOpenExternalMeeting}>
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Mở phòng họp ngoài</span>
              </Button>
              <Button variant="secondary" size="sm" onClick={() => void handleCopyMeetingLink()}>
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Sao chép link</span>
              </Button>
            </div>
            {canManageSession && (
              <div className="pt-3 border-t border-white/10 flex gap-2">
                <input
                  type="url"
                  value={manualUrlDraft}
                  onChange={(e) => setManualUrlDraft(e.target.value)}
                  placeholder="https://meet.google.com/..."
                  className="flex-1 h-8 px-2.5 rounded bg-black/30 border border-white/20 text-xs text-white"
                />
                <Button
                  variant="primary"
                  size="sm"
                  disabled={savingLink}
                  onClick={() => void handleSaveManualLink()}
                >
                  <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{savingLink ? 'Đang lưu...' : 'Đồng bộ link'}</span>
                </Button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Sleek Zoom / Google Meet Consolidated Bottom Dock (Single Row, Non-Clipping) */}
      <details className="classroom-media-tools"><summary>Công cụ video</summary>
      <footer className="bg-[#12151D] border-t border-white/10 px-3 sm:px-5 py-2 shrink-0 flex items-center justify-between gap-2 sm:gap-4">
        {/* Left: Meeting Status & Room Health */}
        <div
          className="flex items-center gap-2 sm:gap-3 min-w-0 max-w-[200px] sm:max-w-[260px]"
          title={activeRoomCode ? `Phòng: ${activeRoomCode}` : undefined}
        >
          <span
            className={`h-2.5 w-2.5 rounded-full shrink-0 ${
              partnerOnline ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400'
            }`}
          />
          <div className="min-w-0">
            <p className="text-xs font-semibold text-white truncate">
              {partnerOnline ? partnerName : `Chờ ${partnerRoleLabel.toLowerCase()}...`}
            </p>
            <p
              className="text-[10px] font-mono text-white/50 truncate flex items-center gap-1"
              title={rtcStats ? `RTT: ${rtcStats.rttMs ?? 0}ms · Loss: ${rtcStats.packetLossPct ?? 0}%` : undefined}
            >
              <Users className="h-3 w-3 text-white/40" />
              <span>{participants.length}/2</span>
              <span>·</span>
              <ShieldCheck className="h-3 w-3 text-emerald-400/90" />
              <span className="text-emerald-400/90 font-medium">P2P</span>
              {(realLatencyMs !== null || rtcStats?.rttMs !== undefined) && (
                <>
                  <span>·</span>
                  <Wifi className="h-3 w-3 text-white/40" />
                  <span>{realLatencyMs ?? rtcStats?.rttMs ?? '—'}ms</span>
                </>
              )}
            </p>
          </div>
        </div>

        {/* Center: Meeting Action Cluster (Compact, Sleek, No-Scrollbar, Never Clipped) */}
        <div className="flex items-center justify-center gap-1.5 sm:gap-2 flex-nowrap">
          {/* Mic */}
          <button
            type="button"
            onClick={onToggleMic}
            aria-label={micOn ? 'Tắt micro' : 'Bật micro'}
            className={`h-10 px-3 sm:px-3.5 rounded-full text-xs font-semibold flex items-center gap-1.5 cursor-pointer ui-transition shadow-sm shrink-0 ${
              micOn
                ? 'bg-zinc-800 hover:bg-zinc-700 text-white'
                : 'bg-red-600 hover:bg-red-500 text-white ring-2 ring-red-500/40'
            }`}
            title={micOn ? 'Micro đang bật (bấm để tắt)' : 'Micro đã tắt (bấm để bật)'}
          >
            {micOn ? <Mic className="h-4 w-4 text-emerald-400" /> : <MicOff className="h-4 w-4" />}
            <span className="hidden sm:inline">{micOn ? 'Mic Bật' : 'Muted'}</span>
          </button>

          {/* Cam */}
          <button
            type="button"
            onClick={onToggleCam}
            aria-label={camOn ? 'Tắt camera' : 'Bật camera'}
            className={`h-10 px-3 sm:px-3.5 rounded-full text-xs font-semibold flex items-center gap-1.5 cursor-pointer ui-transition shadow-sm shrink-0 ${
              camOn
                ? 'bg-zinc-800 hover:bg-zinc-700 text-white'
                : 'bg-red-600 hover:bg-red-500 text-white ring-2 ring-red-500/40'
            }`}
            title={camOn ? 'Camera đang bật (bấm để tắt)' : 'Camera đã tắt (bấm để bật)'}
          >
            {camOn ? <Video className="h-4 w-4 text-emerald-400" /> : <VideoOff className="h-4 w-4" />}
            <span className="hidden sm:inline">{camOn ? 'Cam Bật' : 'Cam Tắt'}</span>
          </button>

          {/* Screen Share */}
          <button
            type="button"
            onClick={() => void handleToggleScreenShare()}
            className={`h-10 w-10 sm:w-auto sm:px-3.5 rounded-full text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer ui-transition shadow-sm shrink-0 ${
              sharingScreen
                ? 'bg-emerald-500 text-black font-bold ring-2 ring-emerald-400/40'
                : 'bg-zinc-800 hover:bg-zinc-700 text-white'
            }`}
            title={sharingScreen ? 'Dừng chia sẻ màn hình' : 'Chia sẻ màn hình'}
          >
            {sharingScreen ? <MonitorOff className="h-4 w-4" /> : <MonitorUp className="h-4 w-4 text-teal-300" />}
            <span className="hidden md:inline">{sharingScreen ? 'Dừng Share' : 'Trình chiếu'}</span>
          </button>

          {/* Raise Hand */}
          <button
            type="button"
            onClick={onToggleHand}
            className={`h-10 w-10 rounded-full text-xs font-semibold flex items-center justify-center cursor-pointer ui-transition shadow-sm shrink-0 ${
              handRaised
                ? 'bg-amber-400 text-black font-bold ring-2 ring-amber-400/40'
                : 'bg-zinc-800 hover:bg-zinc-700 text-white'
            }`}
            title={handRaised ? 'Hạ tay phát biểu' : 'Giơ tay phát biểu'}
          >
            <Hand className="h-4 w-4" />
          </button>

          {/* Zoom PiP / Split Layout Toggle */}
          <button
            type="button"
            onClick={() => setLayoutMode((m) => (m === 'overlay' ? 'split' : 'overlay'))}
            className={`h-10 w-10 rounded-full text-xs font-semibold flex items-center justify-center cursor-pointer ui-transition shadow-sm shrink-0 ${
              layoutMode === 'overlay'
                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                : 'bg-zinc-800 hover:bg-zinc-700 text-white'
            }`}
            title={layoutMode === 'overlay' ? 'Chế độ hiện tại: Zoom PiP nổi (Bấm chuyển Chia đôi 1-1)' : 'Chế độ hiện tại: Chia đôi 1-1 (Bấm chuyển Zoom PiP)'}
          >
            {layoutMode === 'overlay' ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
          </button>

          {/* Reactions */}
          <div className="hidden lg:flex items-center gap-0.5 bg-zinc-800/80 rounded-full px-2 py-1 border border-white/10 shrink-0">
            {['👍', '👏', '❤️', '🎯'].map((emoji) => (
              <button
                key={emoji}
                type="button"
                onClick={() => onSendReaction(emoji)}
                title="Gửi lời khích lệ"
                aria-label="Gửi lời khích lệ"
                className="px-1.5 py-0.5 rounded-full hover:bg-white/20 text-sm cursor-pointer hover:scale-110 ui-transition"
              >
                <span>Giỏi lắm!</span>
              </button>
            ))}
          </div>

          {/* Device Settings */}
          <button
            type="button"
            onClick={() => {
              void refreshDeviceList();
              setDevicesOpen((v) => !v);
            }}
            aria-label="Cài đặt Mic và Camera"
            className={`h-10 w-10 rounded-full text-xs font-semibold flex items-center justify-center cursor-pointer ui-transition shadow-sm shrink-0 ${
              devicesOpen ? 'bg-white/25 text-white' : 'bg-zinc-800 hover:bg-zinc-700 text-white'
            }`}
            title="Cài đặt thiết bị thu âm & hình ảnh"
          >
            <Settings2 className="h-4 w-4" />
          </button>

          {/* Toggle Study Deck Drawer */}
          {onToggleDeck && (
            <button
              type="button"
              onClick={onToggleDeck}
              aria-label={deckOpen ? 'Thu gọn bảng' : 'Bảng học tập'}
              className={`h-10 px-3 sm:px-3.5 rounded-full text-xs font-semibold flex items-center gap-1.5 cursor-pointer ui-transition shadow-sm shrink-0 ${
                deckOpen
                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                  : 'bg-zinc-800 hover:bg-zinc-700 text-white'
              }`}
              title={deckOpen ? 'Thu gọn bảng học tập' : 'Mở bảng từ vựng & ghi chú'}
            >
              {deckOpen ? <PanelRightClose className="h-4 w-4" /> : <PanelRightOpen className="h-4 w-4 text-emerald-400" />}
              <span className="hidden sm:inline">Bảng học tập</span>
            </button>
          )}
        </div>

        {/* Right: Leave / End Meeting Button */}
        <div className="flex items-center gap-2 shrink-0">
          {sessionStatus === 'completed' && onOpenEvaluation && (
            <button
              type="button"
              onClick={onOpenEvaluation}
              className="h-10 px-3.5 rounded-full bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/40 text-xs font-semibold flex items-center gap-1.5 cursor-pointer ui-transition shadow-sm shrink-0"
              title="Xem tiến độ 7 kỹ năng & Đánh giá buổi học"
            >
              <Sparkles className="h-4 w-4 text-emerald-400" />
              <span className="hidden sm:inline">Tiến độ & Đánh giá</span>
            </button>
          )}

          {canManageSession && sessionStatus === 'scheduled' && (
            <Button variant="secondary" size="sm" onClick={onStartSession} className="hidden sm:flex">
              <Play className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Bắt đầu</span>
            </Button>
          )}

          {viewerRole === 'teacher' || viewerRole === 'admin' ? (
            <button
              type="button"
              onClick={onRequestEndSession || onEndSession}
              className={`h-10 px-3.5 sm:px-4 rounded-full text-xs font-bold flex items-center gap-1.5 cursor-pointer ui-transition shadow-md shrink-0 ${
                sessionStatus === 'completed'
                  ? 'bg-white/15 text-white/60 hover:bg-white/20 cursor-default'
                  : 'bg-red-600 hover:bg-red-500 text-white ring-2 ring-red-600/30'
              }`}
              title="Kết thúc buổi học"
            >
              <CheckCircle2 className="h-4 w-4" />
              <span className="hidden sm:inline">
                {sessionStatus === 'completed' ? 'Đã hoàn tất' : 'Kết thúc buổi học'}
              </span>
              <span className="sm:hidden">Kết thúc</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onRequestLeave}
              className="h-10 px-3.5 sm:px-4 rounded-full bg-red-600 hover:bg-red-500 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer ui-transition shadow-md ring-2 ring-red-600/30 shrink-0"
              title="Rời phòng học (cần xác nhận)"
            >
              <LogOut className="h-4 w-4" />
              <span className="hidden sm:inline">Rời phòng học</span>
              <span className="sm:hidden">Rời phòng</span>
            </button>
          )}
        </div>
      </footer></details>
    </div>
  );
}
