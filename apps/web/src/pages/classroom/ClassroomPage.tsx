import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { io, type Socket } from 'socket.io-client';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  CheckSquare,
  Clock,
  ExternalLink,
  Lock,
  LogOut,
  MessageSquare,
  Plus,
  RefreshCw,
  Send,
  Sparkles,
  Users,
  Volume2,
} from 'lucide-react';
import {
  apiJson,
  computeSessionRoomState,
  ensureSessionAccessToken,
  getStoredAuthUser,
  type ApiLearningPathDto,
  type ApiLessonDto,
  type ApiSessionDto,
} from '@/lib/apiClient';
import { formatLocalDateTime } from '@/lib/utils';
import { useUIStore } from '@/stores/useUIStore';
import type { MistakeVocabEntry } from '@/types/domain';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import {
  ClassroomStage,
  type ClassroomParticipantInfo,
  type ClassroomReactionEvent,
  type P2PDataPayload,
  type ParticipantMediaStatus,
} from './ClassroomStage';
import { ClassroomWhiteboard, type WhiteboardStroke } from './ClassroomWhiteboard';
import { PostSessionEvaluationModal } from './PostSessionEvaluationModal';
import { LessonBoard } from './LessonBoard';
import { ReadAloudButton } from '@/components/ui/LearningKit';
import { MascotSvg } from '@/layout/PublicLayout';
import { getInitials } from '@/lib/utils';
import { Hand, Mic, Video } from 'lucide-react';

type DeckTab = 'vocab' | 'notes' | 'board' | 'plan' | 'chat';
type ClassroomGateState = 'verifying' | 'authorized' | 'forbidden' | 'closed_window' | 'room_full';

function formatElapsedClock(
  startIso?: string,
  durationMinutes = 45,
  serverOffsetMs = 0,
): string {
  const totalSec = durationMinutes * 60;
  let elapsedSec = 0;
  if (startIso) {
    const startMs = new Date(startIso).getTime();
    if (!Number.isNaN(startMs)) {
      const currentServerTime = Date.now() + serverOffsetMs;
      elapsedSec = Math.max(0, Math.floor((currentServerTime - startMs) / 1000));
    }
  }
  const mm = String(Math.min(99, Math.floor(elapsedSec / 60))).padStart(2, '0');
  const ss = String(elapsedSec % 60).padStart(2, '0');
  return `${mm}:${ss} / ${String(Math.floor(totalSec / 60)).padStart(2, '0')}:00`;
}

export default function ClassroomPage() {
  const { sessionId } = useParams();
  const navigate = useNavigate();
  const { lang, previewRole, pushToast } = useUIStore();

  const [authVersion, setAuthVersion] = useState(0);
  const authUser = getStoredAuthUser();
  const effectiveParticipantRole: 'student' | 'teacher' =
    authUser?.role === 'teacher' || (authUser?.role !== 'student' && previewRole === 'teacher')
      ? 'teacher'
      : 'student';
  const activeRole =
    authUser?.role === 'student' || authUser?.role === 'teacher'
      ? authUser.role
      : effectiveParticipantRole;

  const isLiveObjectId = typeof sessionId === 'string' && /^[a-f0-9]{24}$/i.test(sessionId);

  const socketRef = useRef<Socket | null>(null);
  const [socketInstance, setSocketInstance] = useState<Socket | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const typingTimerRef = useRef<number | null>(null);
  const p2pSenderRef = useRef<((msg: P2PDataPayload) => boolean) | null>(null);

  const [gateState, setGateState] = useState<ClassroomGateState>('verifying');
  const [gateMessage, setGateMessage] = useState<string>('');
  const [retryNonce, setRetryNonce] = useState(0);
  const [liveSession, setLiveSession] = useState<ApiSessionDto | null>(null);
  const [classroomError, setClassroomError] = useState<string | null>(null);
  const [liveQuickNotes, setLiveQuickNotes] = useState<MistakeVocabEntry[]>([]);
  const [liveSharedNotes, setLiveSharedNotes] = useState<string>('');
  const [socketConnected, setSocketConnected] = useState(false);
  const [p2pDataReady, setP2pDataReady] = useState(false);
  const [iceServers, setIceServers] = useState<RTCIceServer[]>([]);
  const [rtcRole, setRtcRole] = useState<'caller' | 'callee'>(
    effectiveParticipantRole === 'teacher' ? 'caller' : 'callee',
  );
  const [participants, setParticipants] = useState<ClassroomParticipantInfo[]>([]);
  const [partnerMedia, setPartnerMedia] = useState<ParticipantMediaStatus | null>(null);
  const [reactions, setReactions] = useState<ClassroomReactionEvent[]>([]);
  const [boardStrokes, setBoardStrokes] = useState<WhiteboardStroke[]>([]);
  const [partnerTypingTarget, setPartnerTypingTarget] = useState<'notes' | 'chat' | null>(null);
  const [partnerTypingName, setPartnerTypingName] = useState<string>('');
  const [livePath, setLivePath] = useState<ApiLearningPathDto | null>(null);
  const [liveLessons, setLiveLessons] = useState<ApiLessonDto[]>([]);
  const [serverTimeOffsetMs, setServerTimeOffsetMs] = useState(0);
  const [clockLabel, setClockLabel] = useState('00:00 / 45:00');

  const [providerMode, setProviderMode] = useState<'jitsi' | 'manual_link'>('jitsi');
  const [micOn, setMicOn] = useState(true);
  const [camOn, setCamOn] = useState(true);
  const [handRaised, setHandRaised] = useState(false);
  const [activeTab, setActiveTab] = useState<DeckTab>('vocab');
  const [deckOpen, setDeckOpen] = useState(true);
  const [unreadChatCount, setUnreadChatCount] = useState(0);

  const [showLeaveConfirmModal, setShowLeaveConfirmModal] = useState(false);
  const [showEndConfirmModal, setShowEndConfirmModal] = useState(false);
  const [showEvaluationModal, setShowEvaluationModal] = useState(false);

  const [kind, setKind] = useState<MistakeVocabEntry['kind']>('vocab');
  const [term, setTerm] = useState('');
  const [correction, setCorrection] = useState('');
  const [contextNote, setContextNote] = useState('');

  const [chatInput, setChatInput] = useState('');
  const [messages, setMessages] = useState<
    { id: string; sender: string; time: string; text: string }[]
  >([]);

  const pushReactionOverlay = useCallback((evt: ClassroomReactionEvent) => {
    setReactions((prev) => [...prev.slice(-4), evt]);
    window.setTimeout(() => {
      setReactions((prev) => prev.filter((item) => item.id !== evt.id));
    }, 3200);
  }, []);

  // Only auto-resolve non-ObjectId room URL if the current user has an actually OPEN live 1-1 room
  useEffect(() => {
    let cancelled = false;
    const resolveAndConnect = async () => {
      const token = await ensureSessionAccessToken();
      if (cancelled) return;
      if (!token) {
        navigate('/auth/login', { replace: true });
        return;
      }

      if (!isLiveObjectId) {
        setGateState('verifying');
        const listRes = await apiJson<{ items: ApiSessionDto[] }>('/api/v1/sessions?limit=25');
        if (cancelled) return;
        const openLive = listRes.ok
          ? listRes.data.items.find((s) => computeSessionRoomState(s).isOpen)
          : undefined;
        if (openLive?.id && /^[a-f0-9]{24}$/i.test(openLive.id)) {
          navigate(`/classroom/${openLive.id}`, { replace: true });
          return;
        }
        setGateState('forbidden');
        setGateMessage(
          'Phòng học không tồn tại hoặc tài khoản của bạn chưa có buổi học nào đang mở trong khung giờ hiện tại.',
        );
      }
    };
    void resolveAndConnect();
    return () => {
      cancelled = true;
    };
  }, [isLiveObjectId, navigate, authVersion]);

  useEffect(() => {
    let cancelled = false;

    const initLiveClassroom = async () => {
      if (!isLiveObjectId || !sessionId) return;
      setGateState('verifying');
      setClassroomError(null);

      const existingToken = getStoredAuthUser();
      const token = await ensureSessionAccessToken();
      if (cancelled) return;
      if (!token) {
        navigate('/auth/login', { replace: true });
        return;
      }
      if (!existingToken) {
        setAuthVersion((v) => v + 1);
      }

      const currentAuth = getStoredAuthUser();
      const [sesRes, lessonsRes] = await Promise.all([
        apiJson<ApiSessionDto>(`/api/v1/sessions/${sessionId}`),
        apiJson<ApiLessonDto[]>('/api/v1/curriculum/lessons'),
      ]);
      if (cancelled) return;

      if (lessonsRes.ok) {
        setLiveLessons(lessonsRes.data);
      }

      if (!sesRes.ok) {
        setLiveSession(null);
        setGateState('forbidden');
        setGateMessage(
          sesRes.status === 403
            ? 'Phòng học này chỉ dành riêng cho đúng giáo viên và học viên được phân công.'
            : 'Không tìm thấy buổi học 1-1 này hoặc bạn không có quyền truy cập.',
        );
        return;
      }

      setLiveSession(sesRes.data);
      setProviderMode(sesRes.data.meetingProvider);
      setLiveSharedNotes(sesRes.data.sharedNotes ?? '');
      setLiveQuickNotes(
        (sesRes.data.quickNotes ?? []).map((q) => ({
          id: q.id,
          kind: q.kind,
          term: q.term,
          correction: q.correction,
          contextNote: q.contextNote ?? '',
        })),
      );
      setMessages(
        (sesRes.data.chatMessages ?? []).map((m) => ({
          id: m.id,
          sender: m.senderName,
          time: formatLocalDateTime(
            m.sentAt,
            currentAuth?.timezone ?? 'Asia/Ho_Chi_Minh',
          ).timeLabel,
          text: m.text,
        })),
      );

      if (sesRes.data.studentId) {
        const pathRes = await apiJson<ApiLearningPathDto | null>(
          `/api/v1/learning-paths/student/${sesRes.data.studentId}`,
        );
        if (!cancelled && pathRes.ok && pathRes.data) {
          setLivePath(pathRes.data);
        }
      }

      const joinRes = await apiJson<Record<string, unknown>>(`/api/v1/sessions/${sessionId}/join`, {
        method: 'POST',
      });
      if (cancelled) return;

      if (!joinRes.ok) {
        if (
          joinRes.code === 'CLASSROOM_CLOSED' ||
          joinRes.code === 'CLASSROOM_INACTIVE' ||
          joinRes.status === 409
        ) {
          setGateState('closed_window');
          setGateMessage(
            joinRes.code === 'CLASSROOM_INACTIVE' ? 'Buổi học này đã kết thúc hoặc đã được hủy.' :
              joinRes.message || 'Phòng học đang đóng. Em hãy xem lại giờ học.',
          );
        } else {
          setGateState('forbidden');
          setGateMessage(
            joinRes.message ||
              'Phòng học chỉ dành riêng cho đúng 2 chủ thể: giáo viên và học viên của lớp này.',
          );
        }
        return;
      }

      const socket = io('/', {
        auth: { token },
        transports: ['websocket', 'polling'],
      });
      socketRef.current = socket;
      setSocketInstance(socket);

      const syncPartnerFromList = (list: ClassroomParticipantInfo[]) => {
        setParticipants(list);
        const partner = list.find((p) =>
          currentAuth?.id ? p.userId !== currentAuth.id : p.role !== effectiveParticipantRole,
        );
        if (partner) {
          setPartnerMedia((prev) => ({
            userId: partner.userId,
            role: partner.role,
            fullName: partner.fullName,
            micOn: partner.micOn ?? prev?.micOn ?? true,
            camOn: partner.camOn ?? prev?.camOn ?? true,
            sharingScreen: partner.sharingScreen ?? prev?.sharingScreen ?? false,
            handRaised: partner.handRaised ?? prev?.handRaised ?? false,
          }));
        }
      };

      socket.on('connect', () => {
        socket.emit(
          'classroom:ping',
          { clientTimestamp: performance.now() },
          (pong?: { clientTimestamp?: number; serverTimestamp?: number }) => {
            if (pong?.serverTimestamp) {
              setServerTimeOffsetMs(pong.serverTimestamp - Date.now());
            }
          },
        );
        socket.emit(
          'classroom:join',
          { sessionId, micOn: true, camOn: true },
          (ack: {
            ok?: boolean;
            code?: string;
            message?: string;
            state?: {
              status?: string;
              startedAt?: string;
              meetingProvider?: 'jitsi' | 'manual_link';
              joinUrl?: string;
              roomCode?: string;
              sharedNotes?: string;
              iceServers?: RTCIceServer[];
              rtcRole?: 'caller' | 'callee';
              participants?: ClassroomParticipantInfo[];
            };
          }) => {
            if (cancelled) return;
            if (ack?.ok) {
              setGateState('authorized');
              setSocketConnected(true);
              setClassroomError(null);
              if (ack.state?.iceServers) {
                setIceServers(ack.state.iceServers);
              }
              if (ack.state?.rtcRole) {
                setRtcRole(ack.state.rtcRole);
              }
              if (ack.state?.participants) {
                syncPartnerFromList(ack.state.participants);
              }
              if (ack.state?.status) {
                setLiveSession((prev) =>
                  prev
                    ? {
                        ...prev,
                        status: ack.state?.status ?? prev.status,
                        startedAt: ack.state?.startedAt ?? prev.startedAt,
                      }
                    : prev,
                );
              }
            } else if (ack?.code === 'ROOM_FULL') {
              setGateState('room_full');
              setGateMessage(ack.message ?? 'Phòng học 1-1 đã đủ 2/2 thành viên.');
            } else if (ack?.code === 'CLASSROOM_CLOSED' || ack?.code === 'CLASSROOM_INACTIVE') {
              setGateState('closed_window');
              setGateMessage(ack.message ?? 'Phòng học chưa đến giờ mở hoặc đã đóng.');
            } else {
              setGateState('forbidden');
              setGateMessage(
                ack?.message ?? 'Phòng học chưa đến giờ mở hoặc bạn không thuộc lớp này.',
              );
            }
          },
        );
      });

      socket.on(
        'classroom:participants',
        (evt: { participants?: ClassroomParticipantInfo[] }) => {
          if (!cancelled && evt.participants) {
            syncPartnerFromList(evt.participants);
          }
        },
      );

      socket.on('classroom:participant-joined', (evt: ClassroomParticipantInfo) => {
        if (cancelled) return;
        pushToast({
          tone: 'success',
          title: `${evt.role === 'teacher' ? 'Giảng viên' : 'Học viên'} ${evt.fullName} đã vào phòng`,
          description: 'Đã kết nối đồng bộ âm thanh, hình ảnh & bảng học tập.',
        });
      });

      socket.on(
        'classroom:participant-left',
        (evt: { userId: string; role: string; fullName: string }) => {
          if (cancelled) return;
          pushToast({
            tone: 'neutral',
            title: `${evt.fullName} vừa rời phòng học`,
          });
        },
      );

      socket.on('classroom:participant-media', (evt: ParticipantMediaStatus) => {
        if (!cancelled && evt.userId !== currentAuth?.id) {
          setPartnerMedia(evt);
        }
      });

      socket.on(
        'classroom:session:updated',
        (evt: {
          status?: string;
          startedAt?: string;
          endedAt?: string;
          teacherJoinedAt?: string;
          studentJoinedAt?: string;
        }) => {
          if (cancelled) return;
          setLiveSession((prev) =>
            prev
              ? {
                  ...prev,
                  status: evt.status ?? prev.status,
                  startedAt: evt.startedAt ?? prev.startedAt,
                  endedAt: evt.endedAt ?? prev.endedAt,
                  isActive: evt.status === 'completed' ? false : prev.isActive,
                }
              : prev,
          );
          if (evt.status === 'in_progress') {
            pushToast({
              tone: 'success',
              title: 'Buổi học 1-1 đang diễn ra trực tiếp',
              description: 'Đồng hồ buổi học đã đồng bộ cho cả Giảng viên và Học viên.',
            });
          } else if (evt.status === 'completed') {
            pushToast({
              tone: 'success',
              title: 'Buổi học 1-1 đã hoàn tất',
              description: 'Giảng viên có thể nộp báo cáo & học viên đánh giá buổi học.',
            });
          }
        },
      );

      socket.on(
        'classroom:meeting-link:updated',
        (evt: {
          meetingProvider: 'jitsi' | 'manual_link';
          joinUrl: string;
          roomCode: string;
        }) => {
          if (cancelled) return;
          setProviderMode(evt.meetingProvider);
          setLiveSession((prev) =>
            prev
              ? {
                  ...prev,
                  meetingProvider: evt.meetingProvider,
                  joinUrl: evt.joinUrl,
                  roomCode: evt.roomCode,
                }
              : prev,
          );
          pushToast({
            tone: 'success',
            title: 'Liên kết phòng họp đã được đồng bộ',
            description: evt.joinUrl,
          });
        },
      );

      socket.on(
        'classroom:provider-mode',
        (evt: {
          providerMode: 'jitsi' | 'manual_link';
          updatedBy?: string;
        }) => {
          if (cancelled) return;
          setProviderMode(evt.providerMode);
          pushToast({
            tone: 'neutral',
            title: `${evt.updatedBy ?? 'Giảng viên'} đã chuyển chế độ lớp học`,
            description:
              evt.providerMode === 'manual_link'
                ? 'Đang mở liên kết Google Meet / Zoom'
                : 'Đang dùng phòng Call 1-1 WebEnglish P2P',
          });
        },
      );

      socket.on('classroom:whiteboard:stroke', (evt: { stroke?: WhiteboardStroke }) => {
        if (!cancelled && evt.stroke) {
          setBoardStrokes((prev) => [...prev, evt.stroke!]);
        }
      });

      socket.on('classroom:whiteboard:clear', () => {
        if (!cancelled) {
          setBoardStrokes([]);
        }
      });

      socket.on('classroom:reaction', (evt: ClassroomReactionEvent) => {
        if (cancelled) return;
        pushReactionOverlay(evt);
      });

      socket.on(
        'classroom:typing',
        (evt: { userId: string; fullName: string; target: 'notes' | 'chat'; isTyping: boolean }) => {
          if (cancelled || evt.userId === currentAuth?.id) return;
          if (evt.isTyping) {
            setPartnerTypingTarget(evt.target);
            setPartnerTypingName(evt.fullName);
            if (typingTimerRef.current) window.clearTimeout(typingTimerRef.current);
            typingTimerRef.current = window.setTimeout(() => {
              setPartnerTypingTarget(null);
            }, 2500);
          } else {
            setPartnerTypingTarget(null);
          }
        },
      );

      socket.on('classroom:notes:updated', (evt: { sharedNotes: string; updatedBy?: string }) => {
        if (!cancelled && evt.updatedBy !== currentAuth?.id) {
          setLiveSharedNotes(evt.sharedNotes);
        }
      });

      socket.on(
        'classroom:quick-note:added',
        (evt: {
          note: {
            id: string;
            kind: MistakeVocabEntry['kind'];
            term: string;
            correction: string;
            contextNote?: string;
          };
        }) => {
          if (cancelled) return;
          setLiveQuickNotes((prev) => [
            {
              id: evt.note.id,
              kind: evt.note.kind,
              term: evt.note.term,
              correction: evt.note.correction,
              contextNote: evt.note.contextNote ?? '',
            },
            ...(prev ?? []),
          ]);
        },
      );

      socket.on(
        'classroom:chat:message',
        (evt: { message: { id: string; senderName: string; sentAt: string; text: string } }) => {
          if (cancelled) return;
          setMessages((prev) => [
            ...prev,
            {
              id: evt.message.id,
              sender: evt.message.senderName,
              time: formatLocalDateTime(
                String(evt.message.sentAt),
                currentAuth?.timezone ?? 'Asia/Ho_Chi_Minh',
              ).timeLabel,
              text: evt.message.text,
            },
          ]);
          setUnreadChatCount((c) => c + 1);
        },
      );
    };

    void initLiveClassroom();

    return () => {
      cancelled = true;
      if (typingTimerRef.current) window.clearTimeout(typingTimerRef.current);
      socketRef.current?.disconnect();
      socketRef.current = null;
      setSocketInstance(null);
      setSocketConnected(false);
    };
  }, [
    isLiveObjectId,
    sessionId,
    retryNonce,
    effectiveParticipantRole,
    authVersion,
    navigate,
    pushToast,
    pushReactionOverlay,
  ]);

  useEffect(() => {
    const startRef = liveSession?.startedAt ?? liveSession?.startAt;
    const dur = liveSession?.durationMinutes ?? 45;
    const update = () => {
      setClockLabel(formatElapsedClock(startRef, dur, serverTimeOffsetMs));
    };
    update();
    const timer = window.setInterval(update, 1000);
    return () => window.clearInterval(timer);
  }, [
    liveSession?.startedAt,
    liveSession?.startAt,
    liveSession?.durationMinutes,
    serverTimeOffsetMs,
  ]);

  useEffect(() => {
    if (activeTab === 'chat') {
      setUnreadChatCount(0);
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, activeTab]);

  const activeTitle = liveSession?.title ?? 'Lớp học tiếng Anh 1-1';
  const activeTeacherName = liveSession?.teacherName ?? 'Giảng viên 1-1';
  const activeStudentName = liveSession?.studentName ?? 'Học viên 1-1';
  const activeRoomCode = liveSession?.roomCode ?? '';
  const activeJoinUrl = liveSession?.joinUrl ?? '';
  const displayedQuickNotes = liveQuickNotes;
  const displayedSharedNotes = liveSharedNotes;

  const backPath = activeRole === 'teacher' ? '/teacher' : '/student/booking';
  const viewerDisplayName =
    authUser?.fullName ?? (activeRole === 'teacher' ? activeTeacherName : activeStudentName);

  const emitMediaState = (
    nextMic: boolean,
    nextCam: boolean,
    sharing: boolean,
    nextHand = handRaised,
  ) => {
    if (liveSession && sessionId && socketRef.current?.connected) {
      socketRef.current.emit('classroom:media-state', {
        sessionId,
        micOn: nextMic,
        camOn: nextCam,
        sharingScreen: sharing,
        handRaised: nextHand,
      });
    }
  };

  const handleToggleHand = () => {
    const next = !handRaised;
    setHandRaised(next);
    if (liveSession && sessionId && socketRef.current?.connected) {
      socketRef.current.emit('classroom:reaction', {
        sessionId,
        emoji: next ? '✋' : undefined,
        handRaised: next,
      });
    }
  };

  const handleSendReaction = (emoji: string) => {
    if (liveSession && sessionId && socketRef.current?.connected) {
      socketRef.current.emit('classroom:reaction', {
        sessionId,
        emoji,
        handRaised,
      });
    } else {
      pushReactionOverlay({
        id: `local-${Date.now()}`,
        userId: authUser?.id ?? 'me',
        fullName: viewerDisplayName,
        emoji,
      });
    }
  };

  const handlePeerDataMessage = useCallback((msg: P2PDataPayload) => {
    if (msg.type === 'wb-stroke') {
      setBoardStrokes((prev) => [...prev, msg.stroke]);
    } else if (msg.type === 'wb-clear') {
      setBoardStrokes([]);
    }
  }, []);

  const handleDataChannelReadyChange = useCallback(
    (ready: boolean, sendFn: (msg: P2PDataPayload) => boolean) => {
      setP2pDataReady(ready);
      p2pSenderRef.current = sendFn;
    },
    [],
  );

  const handleAddWhiteboardStroke = (stroke: WhiteboardStroke) => {
    setBoardStrokes((prev) => [...prev, stroke]);
    const sentOverP2P = p2pSenderRef.current?.({ type: 'wb-stroke', stroke }) ?? false;
    if (!sentOverP2P && liveSession && sessionId && socketRef.current?.connected) {
      socketRef.current.emit('classroom:whiteboard:stroke', { sessionId, stroke });
    }
  };

  const handleClearWhiteboard = () => {
    setBoardStrokes([]);
    const sentOverP2P = p2pSenderRef.current?.({ type: 'wb-clear' }) ?? false;
    if (!sentOverP2P && liveSession && sessionId && socketRef.current?.connected) {
      socketRef.current.emit('classroom:whiteboard:clear', { sessionId });
    }
  };

  const handleAddEntry = async (e: FormEvent) => {
    e.preventDefault();
    if (!term.trim() || !correction.trim()) return;

    if (!liveSession || !sessionId) return;
    const notePayload = {
      sessionId,
      kind,
      term: term.trim(),
      correction: correction.trim(),
      contextNote: contextNote.trim() || 'Ghi chú trực tiếp trong buổi học 1-1',
    };
    if (socketRef.current?.connected) {
      socketRef.current.emit('classroom:quick-note:add', notePayload);
    } else {
      await apiJson(`/api/v1/sessions/${sessionId}/quick-notes`, {
        method: 'POST',
        body: JSON.stringify(notePayload),
      });
    }

    setTerm('');
    setCorrection('');
    setContextNote('');
    pushToast({
      tone: 'success',
      title: lang === 'vi' ? 'Đã lưu & đồng bộ vào thẻ buổi học' : 'Captured to lesson log',
      description:
        lang === 'vi'
          ? 'Tự động đồng bộ tức thời sang màn hình đối phương qua Socket.IO.'
          : 'Synced via Socket.IO & session log.',
    });
  };

  const handleSharedNotesChange = (nextText: string) => {
    if (!liveSession || !sessionId) return;
    setLiveSharedNotes(nextText);
    if (socketRef.current?.connected) {
      socketRef.current.emit('classroom:typing', {
        sessionId,
        target: 'notes',
        isTyping: true,
      });
      socketRef.current.emit('classroom:notes:update', { sessionId, content: nextText });
    }
  };

  const handlePersistNotesRest = async () => {
    if (!liveSession || !sessionId) return;
    const res = await apiJson(`/api/v1/sessions/${sessionId}/notes`, {
      method: 'PUT',
      body: JSON.stringify({ content: displayedSharedNotes }),
    });
    if (res.ok) {
      pushToast({ tone: 'success', title: 'Đã lưu Ghi chú chung lên máy chủ' });
    }
  };

  const handleSendChat = (e: FormEvent) => {
    e.preventDefault();
    if (!chatInput.trim()) return;
    if (liveSession && sessionId && socketRef.current?.connected) {
      socketRef.current.emit('classroom:chat:send', { sessionId, text: chatInput.trim() });
      socketRef.current.emit('classroom:typing', {
        sessionId,
        target: 'chat',
        isTyping: false,
      });
      setChatInput('');
      return;
    }
    setMessages((prev) => [
      ...prev,
      {
        id: `c-${Date.now()}`,
        sender: viewerDisplayName,
        time: formatLocalDateTime(new Date().toISOString(), authUser?.timezone).timeLabel,
        text: chatInput.trim(),
      },
    ]);
    setChatInput('');
  };

  const handleStartLiveSession = async () => {
    if (!liveSession || !sessionId) return;
    const res = await apiJson<{ status: string; startedAt?: string }>(
      `/api/v1/sessions/${sessionId}/start`,
      { method: 'POST' },
    );
    if (res.ok) {
      setLiveSession((prev) =>
        prev
          ? {
              ...prev,
              status: 'in_progress',
              startedAt: res.data.startedAt ?? new Date().toISOString(),
            }
          : prev,
      );
      pushToast({ tone: 'success', title: 'Đã bắt đầu tính giờ & mở buổi học 1-1' });
    } else {
      pushToast({ tone: 'danger', title: 'Không thể bắt đầu buổi học', description: res.message });
    }
  };

  const handleCompleteLiveSession = async () => {
    if (!liveSession || !sessionId) return;
    const res = await apiJson<{ status: string }>(`/api/v1/sessions/${sessionId}/end`, {
      method: 'POST',
    });
    if (res.ok) {
      setLiveSession((prev) => (prev ? { ...prev, status: 'completed', isActive: false } : prev));
      pushToast({
        tone: 'success',
        title: 'Đã hoàn tất buổi học (completed)',
      });
    } else {
      pushToast({
        tone: 'danger',
        title: 'Không thể kết thúc buổi học',
        description: res.message,
      });
    }
  };

  const speakWord = (text: string) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'en-US';
    window.speechSynthesis.speak(utterance);
  };

  const activeMilestones = useMemo(() => {
    if (livePath && livePath.milestones.length > 0) {
      return livePath.milestones.filter((m) => m.status !== 'rejected');
    }
    return null;
  }, [livePath]);

  const activeTopicLesson = liveLessons[0];

  if (gateState !== 'authorized' || !liveSession) {
    const localWindow = liveSession?.startAt
      ? formatLocalDateTime(liveSession.startAt, authUser?.timezone ?? 'Asia/Ho_Chi_Minh', 'vi-VN')
      : null;
    return (
      <div id="classroom-gate-content" lang="vi-VN" className="classroom-gate min-h-dvh flex flex-col">
        <header className="classroom-learning-header flex flex-wrap items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <MascotSvg className="w-11 h-11 shrink-0" />
            <div className="min-w-0">
              <p
                className="text-[20px] sm:text-[24px] font-extrabold text-[#1F2A44] leading-tight truncate"
                style={{ fontFamily: 'var(--font-heading)' }}
              >
                {liveSession?.title || 'Phòng học 1 kèm 1'}
              </p>
              <p className="text-sm font-bold text-[#55607A]">
                {gateState === 'verifying'
                  ? 'Đang kiểm tra phiên học…'
                  : gateState === 'closed_window'
                    ? 'Phòng chờ trước giờ học'
                    : 'Kiểm tra quyền truy cập phòng học'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2.5 shrink-0">
            <ReadAloudButton compact contentId="classroom-gate-content" />
            <Link
              to={backPath}
              className="inline-flex items-center gap-2 h-12 px-5 rounded-2xl border-2 border-[#2A62E0] bg-white hover:bg-[#E3ECFF] text-base font-extrabold text-[#2A62E0] shrink-0 ui-transition"
            >
              <ArrowLeft className="h-5 w-5" aria-hidden="true" />
              <span>Rời lớp</span>
            </Link>
          </div>
        </header>

        <div className="flex-1 flex flex-col items-center justify-center p-4">
        <div className="w-full max-w-lg rounded-[var(--radius-card)] border-2 border-hairline bg-surface p-6 sm:p-8 space-y-5">
          <ReadAloudButton contentId="classroom-gate-content" />
          <div className="flex items-center gap-3">
            <div
              className={`h-12 w-12 rounded-2xl flex items-center justify-center shrink-0 ${
                gateState === 'forbidden'
                  ? 'bg-rose-500/15 text-rose-400 border border-rose-500/30'
                  : gateState === 'room_full'
                    ? 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
                    : 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
              }`}
            >
              {gateState === 'forbidden' ? (
                <Lock className="h-6 w-6" aria-hidden="true" />
              ) : gateState === 'room_full' ? (
                <Users className="h-6 w-6" aria-hidden="true" />
              ) : (
                <Clock className="h-6 w-6" aria-hidden="true" />
              )}
            </div>
            <div className="min-w-0">
              <p className="text-xs font-mono uppercase tracking-wider text-ink-muted">
                Phòng học của con
              </p>
              <h1 className="text-lg font-bold text-ink">
                {gateState === 'verifying'
                  ? 'Đang mở phòng học…'
                  : gateState === 'forbidden'
                    ? 'Không có quyền vào phòng học này'
                    : gateState === 'room_full'
                      ? 'Phòng học đã đủ người'
                      : 'Phòng chờ của lớp'}
              </h1>
            </div>
          </div>

          {liveSession && (
            <div className="p-3.5 rounded-xl bg-subtle border border-hairline space-y-1 text-xs">
              <p className="font-bold text-ink">{liveSession.title}</p>
              <p className="text-ink-secondary">{activeRole === 'student' ? activeTeacherName : activeStudentName}</p>
              {localWindow && (
                <p className="text-accent font-mono font-semibold">
                  Lịch học: {localWindow.dateLabel} · {localWindow.timeLabel}
                </p>
              )}
            </div>
          )}

          {gateState !== 'verifying' && <p className="text-sm text-ink-secondary leading-relaxed">
            {gateMessage}
          </p>}


          <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-hairline">
            <Link
              to={backPath}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-[var(--radius-sm)] bg-subtle hover:bg-hover border border-hairline-strong text-xs font-bold text-ink ui-transition"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>Quay về lịch học</span>
            </Link>

            {gateState === 'closed_window' && isLiveObjectId && (
              <Button
                variant="primary"
                size="sm"
                onClick={() => setRetryNonce((n) => n + 1)}
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Kiểm tra lại phòng</span>
              </Button>
            )}
          </div>
        </div>
        </div>
      </div>
    );
  }

  return (
    <div id="classroom-content" className={`classroom-learning classroom-${activeRole} min-h-dvh text-ink flex flex-col`}>
      {/* Classroom Header (english-app/public/classroom.html lines 17-30) */}
      <header className="classroom-learning-header flex flex-wrap items-center justify-between gap-4 shrink-0">
        <div className="flex items-center gap-3 min-w-0 flex-1">
          <MascotSvg className="w-11 h-11 shrink-0" />
          <div className="min-w-0">
            <p
              className="text-[20px] sm:text-[24px] font-extrabold text-[#1F2A44] leading-tight truncate"
              style={{ fontFamily: 'var(--font-heading)' }}
              title={activeTitle}
            >
              {activeTitle}
            </p>
            <div className="flex flex-wrap items-center gap-2 text-sm font-bold text-[#55607A]">
              <span>
                {activeRole === 'student'
                  ? `Học với ${activeTeacherName}`
                  : `Học viên: ${activeStudentName}`}
              </span>
              <span className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#F4F8FF] border border-[#C9D8FA] text-xs font-extrabold text-[#2A62E0]">
                <span
                  className={`h-2 w-2 rounded-full ${
                    participants.some((p) => p.role === 'teacher') || liveSession?.teacherJoinedAt
                      ? 'bg-emerald-500'
                      : 'bg-slate-400'
                  }`}
                />
                <span>GV: {activeTeacherName}</span>
                <span>⟷</span>
                <span
                  className={`h-2 w-2 rounded-full ${
                    participants.some((p) => p.role === 'student') || liveSession?.studentJoinedAt
                      ? 'bg-emerald-500'
                      : 'bg-slate-400'
                  }`}
                />
                <span>HV: {activeStudentName}</span>
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <div className="flex items-center gap-2 px-4 py-2 rounded-full bg-[#E3ECFF] text-[#2A62E0] text-base sm:text-lg font-extrabold shrink-0">
            <Clock className="h-5 w-5 text-[#2A62E0]" aria-hidden="true" />
            <span>{clockLabel}</span>
          </div>

          <span className="px-3 py-1.5 rounded-full bg-[#FFF1C2] text-[#1F2A44] text-xs sm:text-sm font-extrabold shrink-0">
            {socketConnected
              ? participants.length >= 2
                ? 'Live 2/2'
                : 'Live 1/2'
              : 'Live 1-1'}
          </span>

          <ReadAloudButton compact contentId="lesson-board-content" />

          <button
            type="button"
            onClick={() => setShowLeaveConfirmModal(true)}
            className="inline-flex items-center gap-2 h-12 px-5 rounded-2xl border-2 border-[#2A62E0] bg-white hover:bg-[#E3ECFF] text-base font-extrabold text-[#2A62E0] shrink-0 cursor-pointer ui-transition"
            title="Rời phòng học (cần xác nhận)"
          >
            <ArrowLeft className="h-5 w-5" aria-hidden="true" />
            <span>Rời lớp</span>
          </button>
        </div>
      </header>

      {classroomError && (
        <div className="w-full px-3 pt-2 shrink-0">
          <div className="p-2.5 rounded-lg border border-[var(--status-alert-border)] bg-[var(--status-alert-bg)] text-xs text-[var(--status-alert-text)] flex flex-wrap items-center justify-between gap-2">
            <span>{classroomError}</span>
            {(activeRole === 'teacher' || authUser?.role === 'admin') && liveSession && (
              <Button variant="primary" size="sm" onClick={() => void handleStartLiveSession()}>
                Mở phòng học này ngay
              </Button>
            )}
          </div>
        </div>
      )}

      {/* Full-Bleed Zoom Split Workspace */}
      <div className="classroom-learning-workspace">
        <div id="lesson-board-content" lang="vi-VN"><LessonBoard words={displayedQuickNotes.filter(item => item.kind === 'vocab')} onRead={() => { if (!micOn) { setMicOn(true); emitMediaState(true, camOn, false); } }} /></div>
        <div className="classroom-video-column"><ClassroomStage
          sessionId={sessionId}
          isLiveSession={Boolean(liveSession)}
          sessionStatus={liveSession.status}
          viewerUserId={authUser?.id}
          viewerRole={activeRole}
          viewerName={viewerDisplayName}
          teacherName={activeTeacherName}
          studentName={activeStudentName}
          providerMode={providerMode}
          activeRoomCode={activeRoomCode}
          activeJoinUrl={activeJoinUrl}
          micOn={micOn}
          camOn={camOn}
          handRaised={handRaised}
          participants={participants}
          partnerMedia={partnerMedia}
          reactions={reactions}
          socketConnected={socketConnected}
          socket={socketInstance}
          iceServers={iceServers}
          rtcRole={rtcRole}
          deckOpen={deckOpen}
          onToggleDeck={() => setDeckOpen((v) => !v)}
          onRequestLeave={() => setShowLeaveConfirmModal(true)}
          onRequestEndSession={() => setShowEndConfirmModal(true)}
          onOpenEvaluation={() => setShowEvaluationModal(true)}
          onP2PDataMessage={handlePeerDataMessage}
          onDataChannelReadyChange={handleDataChannelReadyChange}
          onToggleMic={() => {
            const next = !micOn;
            setMicOn(next);
            emitMediaState(next, camOn, false);
          }}
          onToggleCam={() => {
            const next = !camOn;
            setCamOn(next);
            emitMediaState(micOn, next, false);
          }}
          onToggleHand={handleToggleHand}
          onSendReaction={handleSendReaction}
          onScreenShareChange={(sharing) => emitMediaState(micOn, camOn, sharing)}
          onStartSession={() => void handleStartLiveSession()}
          onEndSession={() => void handleCompleteLiveSession()}
          onMeetingLinkUpdated={(nextProvider, nextUrl, nextCode) => {
            setProviderMode(nextProvider);
            setLiveSession((prev) =>
              prev
                ? { ...prev, meetingProvider: nextProvider, joinUrl: nextUrl, roomCode: nextCode }
                : prev,
            );
          }}
        />
        <section className="classroom-teacher-words">
          <div
            className="w-11 h-11 shrink-0 rounded-full bg-[#FFC93C] text-[#1F2A44] flex items-center justify-center font-extrabold text-xl"
            style={{ fontFamily: 'var(--font-heading)' }}
            aria-hidden="true"
          >
            {getInitials(activeTeacherName, 'L')}
          </div>
          <div className="flex-1 min-w-0">
            <h2>{activeTeacherName} nói</h2>
            <p className="text-[18px] font-bold text-[#1F2A44] leading-snug">
              {messages.filter((message) => message.sender === activeTeacherName).slice(-1)[0]?.text ||
                'Con nhìn tranh, bấm Nghe rồi đọc to cùng thầy cô nhé!'}
            </p>
          </div>
        </section></div>

        {/* Collapsible Coaching & Study Drawer (english-app warm white theme) */}
        <aside
          aria-label="Công cụ học tập và tin nhắn"
          className={`${
            deckOpen ? 'flex' : 'hidden'
          } classroom-study-tools w-full shrink-0 flex-col min-h-0 overflow-hidden`}
        >
          {/* Drawer Tab Headers */}
          <div className="flex items-center justify-between gap-1.5 px-3 py-2.5 border-b-2 border-[#EFE3CC] bg-[#FFF8EC] shrink-0 overflow-x-auto">
            {(
              [
                { id: 'vocab', label: `Lỗi & Từ vựng (${displayedQuickNotes.length})` },
                { id: 'notes', label: 'Ghi chú chung' },
                { id: 'board', label: 'Bảng trắng 1-1' },
                { id: 'plan', label: 'Mục tiêu buổi' },
                {
                  id: 'chat',
                  label: unreadChatCount > 0 ? `Chat (${unreadChatCount} mới)` : 'Chat',
                },
              ] as const
            ).map((tItem) => (
              <button
                key={tItem.id}
                type="button"
                onClick={() => setActiveTab(tItem.id)}
                className={`px-3.5 py-2 text-sm font-extrabold rounded-2xl whitespace-nowrap cursor-pointer ui-transition shrink-0 ${
                  activeTab === tItem.id
                    ? 'bg-[#E3ECFF] text-[#2A62E0]'
                    : 'text-[#55607A] hover:text-[#1F2A44] hover:bg-[#F3EDE0]'
                }`}
              >
                {tItem.label}
              </button>
            ))}
          </div>

          <div className="flex-1 min-h-0 p-3.5 sm:p-4 overflow-y-auto space-y-3.5">
            {activeTab === 'vocab' && (
              <>
                {activeRole === 'teacher' ? (
                  <form
                    onSubmit={handleAddEntry}
                    className="p-3.5 rounded-xl bg-[#1A1D27] border border-white/10 space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-white">
                        Gắn thẻ nhanh (Đồng bộ tức thời)
                      </span>
                      <select
                        value={kind}
                        onChange={(e) => setKind(e.target.value as MistakeVocabEntry['kind'])}
                        aria-label="Loại thẻ"
                        className="h-7 px-2 rounded-lg bg-[#0E1017] border border-white/15 text-xs text-white"
                      >
                        <option value="vocab">Từ vựng mới</option>
                        <option value="grammar">Lỗi ngữ pháp</option>
                        <option value="pronunciation">Lỗi phát âm</option>
                      </select>
                    </div>

                    <input
                      type="text"
                      value={term}
                      onChange={(e) => setTerm(e.target.value)}
                      placeholder="Cụm từ / Lỗi học viên vừa nói..."
                      aria-label="Từ hoặc lỗi cần luyện"
                      className="w-full h-8 px-2.5 rounded-lg bg-[#0E1017] border border-white/15 text-xs text-white placeholder-white/40"
                    />
                    <input
                      type="text"
                      value={correction}
                      onChange={(e) => setCorrection(e.target.value)}
                      placeholder="Nghĩa chuẩn / Cách sửa đúng..."
                      aria-label="Nghĩa chuẩn hoặc cách sửa"
                      className="w-full h-8 px-2.5 rounded-lg bg-[#0E1017] border border-white/15 text-xs text-white placeholder-white/40"
                    />
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={contextNote}
                        onChange={(e) => setContextNote(e.target.value)}
                        placeholder="Câu ví dụ ngữ cảnh (tuỳ chọn)"
                        aria-label="Câu ví dụ"
                        className="flex-1 h-8 px-2.5 rounded-lg bg-[#0E1017] border border-white/15 text-xs text-white placeholder-white/40"
                      />
                      <Button type="submit" variant="primary" size="sm">
                        <Plus className="h-3.5 w-3.5" />
                        <span>Lưu</span>
                      </Button>
                    </div>
                  </form>
                ) : (
                  <div className="p-3.5 rounded-xl bg-gradient-to-r from-emerald-950/60 to-teal-950/40 border border-emerald-500/40 text-xs flex items-start gap-2.5">
                    <Sparkles className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-bold text-emerald-300">Sổ từ vựng & Sửa lỗi buổi học</p>
                      <p className="text-white/80 mt-0.5 leading-relaxed">
                        Giảng viên đang đồng bộ từ vựng mới và sửa lỗi phát âm/ngữ pháp trực tiếp cho bạn trong phòng học.
                      </p>
                    </div>
                  </div>
                )}

                <div className="space-y-2.5">
                  {displayedQuickNotes.map((entry) => (
                    <div
                      key={entry.id}
                      className="p-3 rounded-xl bg-[#1A1D27] border border-white/10 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="font-mono text-xs font-bold text-white truncate">
                            {entry.term}
                          </span>
                          <button
                            type="button"
                            onClick={() => speakWord(entry.term)}
                            aria-label={`Nghe phát âm ${entry.term}`}
                            className="p-1 rounded text-white/50 hover:text-emerald-400 hover:bg-white/10 cursor-pointer ui-transition"
                          >
                            <Volume2 className="h-3.5 w-3.5" />
                          </button>
                          {entry.kind === 'pronunciation' && (
                            <Link
                              to="/student/homework?tab=ipa"
                              target="_blank"
                              rel="noreferrer"
                              className="text-[10px] font-semibold text-teal-400 hover:underline shrink-0"
                            >
                              IPA ↗
                            </Link>
                          )}
                        </div>
                        <Badge
                          tone={
                            entry.kind === 'vocab'
                              ? 'confirmed'
                              : entry.kind === 'grammar'
                                ? 'proposed'
                                : 'alert'
                          }
                        >
                          {entry.kind}
                        </Badge>
                      </div>
                      <p className="text-xs font-semibold text-emerald-400">
                        → {entry.correction}
                      </p>
                      {entry.contextNote && (
                        <p className="text-xs text-white/60 italic">{entry.contextNote}</p>
                      )}
                    </div>
                  ))}

                  {displayedQuickNotes.length === 0 && (
                    <div className="py-8 text-center text-xs text-white/45">
                      Chưa có từ vựng hoặc lỗi nào được gắn trong buổi học.
                    </div>
                  )}
                </div>
              </>
            )}

            {activeTab === 'notes' && (
              <div className="space-y-2 h-full flex flex-col">
                <div className="flex items-center justify-between gap-2">
                  <div className="space-y-0.5">
                    <span className="text-xs font-semibold text-white">
                      Ghi chú chung của buổi học
                    </span>
                    {partnerTypingTarget === 'notes' && (
                      <p className="text-[11px] font-mono text-emerald-400">
                        ✎ {partnerTypingName} đang gõ trên bảng ghi chú...
                      </p>
                    )}
                  </div>
                  {liveSession ? (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => void handlePersistNotesRest()}
                    >
                      Lưu ngay
                    </Button>
                  ) : (
                    <span className="text-xs font-mono text-white/50">Đã đồng bộ</span>
                  )}
                </div>
                <textarea
                  aria-label="Ghi chú chung"
                  rows={14}
                  value={displayedSharedNotes}
                  onChange={(e) => handleSharedNotesChange(e.target.value)}
                  placeholder="Ghi chú nội dung trọng tâm buổi học..."
                  className="w-full flex-1 p-3 rounded-xl bg-[#0E1017] border border-white/15 text-xs font-sans text-white leading-relaxed placeholder-white/40 focus:border-emerald-500"
                />
              </div>
            )}

            {activeTab === 'board' && (
              <ClassroomWhiteboard
                strokes={boardStrokes}
                onAddStroke={handleAddWhiteboardStroke}
                onClearBoard={handleClearWhiteboard}
                transportLabel={p2pDataReady ? 'P2P DataChannel Live' : 'Socket.IO Realtime'}
              />
            )}

            {activeTab === 'plan' && (
              <div className="space-y-4 text-xs">
                <p className="font-bold text-white text-sm">
                  {livePath?.title ?? 'Mục tiêu lộ trình buổi học 1-1'}
                </p>

                {activeMilestones ? (
                  <div className="space-y-2">
                    {activeMilestones.slice(0, 4).map((ms) => (
                      <div
                        key={ms.id}
                        className="p-3 rounded-xl bg-[#1A1D27] border border-white/10 flex items-start justify-between gap-2 text-white/80"
                      >
                        <div className="flex items-start gap-2">
                          <CheckSquare className="h-3.5 w-3.5 text-emerald-400 shrink-0 mt-0.5" />
                          <div>
                            <p className="font-semibold text-white">{ms.title}</p>
                            <p className="text-[11px] text-white/60">{ms.description}</p>
                          </div>
                        </div>
                        <Badge tone={ms.status === 'proposed' ? 'proposed' : 'neutral'}>
                          {ms.cefrTarget}
                        </Badge>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="space-y-2">
                    {[
                      'Khởi động 5 phút: Ôn nhanh lỗi phát âm buổi trước',
                      'Thực hành 20 phút: IELTS Speaking Part 3 có cấu trúc đối lập',
                      'Sửa trực tiếp 15 phút: Nâng cấp từ vựng Band 5.5 → 7.0',
                      'Chốt 10 phút: Giao bài tập về nhà cá nhân hoá',
                    ].map((step) => (
                      <div
                        key={step}
                        className="p-2.5 rounded-xl bg-[#1A1D27] border border-white/10 flex items-center gap-2 text-white/80"
                      >
                        <CheckSquare className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                        <span>{step}</span>
                      </div>
                    ))}
                  </div>
                )}

                <div className="pt-3 border-t border-white/10 space-y-2">
                  <p className="font-semibold text-white">
                    Giáo trình &amp; Tài liệu buổi học
                    {activeTopicLesson?.cefrLevel ? ` (${activeTopicLesson.cefrLevel})` : ''}
                  </p>
                  {activeTopicLesson ? (
                    <div className="p-3 rounded-xl bg-[#1A1D27] border border-white/10 space-y-2">
                      <p className="font-bold text-white">{activeTopicLesson.title}</p>
                      <p className="text-white/70">{activeTopicLesson.description}</p>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        {activeTopicLesson.sourceUrl && (
                          <a
                            href={activeTopicLesson.sourceUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-emerald-400 hover:underline"
                          >
                            <span>Nguồn: {activeTopicLesson.sourceName ?? 'Giáo trình'}</span>
                            <ExternalLink className="h-3 w-3" aria-hidden="true" />
                          </a>
                        )}
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => {
                            const snippet = `\n[Giáo trình] ${activeTopicLesson.title}: ${activeTopicLesson.description}`;
                            handleSharedNotesChange(`${displayedSharedNotes}${snippet}`);
                            setActiveTab('notes');
                          }}
                        >
                          Chèn vào Ghi chú chung
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <p className="text-xs text-white/50">
                      Chưa có giáo trình đính kèm riêng cho buổi học này.
                    </p>
                  )}
                </div>
              </div>
            )}

            {activeTab === 'chat' && (
              <div className="flex flex-col h-full min-h-[260px] justify-between gap-3">
                <div className="flex-1 min-h-0 space-y-2.5 overflow-y-auto pr-1">
                  {messages.map((m) => (
                    <div key={m.id} className="p-2.5 rounded-xl bg-[#1A1D27] border border-white/10 text-xs">
                      <div className="flex items-center justify-between text-xs text-white/50">
                        <span className="font-semibold text-emerald-400">{m.sender}</span>
                        <span className="font-mono text-white/40">{m.time}</span>
                      </div>
                      <p className="mt-1 text-white/90">{m.text}</p>
                    </div>
                  ))}
                  {partnerTypingTarget === 'chat' && (
                    <p className="text-[11px] font-mono text-emerald-400 px-1">
                      💬 {partnerTypingName} đang nhập tin nhắn...
                    </p>
                  )}
                  <div ref={chatEndRef} />
                </div>

                <form onSubmit={handleSendChat} className="flex gap-2 pt-2 border-t border-white/10">
                  <div className="relative flex-1">
                    <MessageSquare className="h-3.5 w-3.5 text-white/40 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={chatInput}
                      onChange={(e) => {
                        setChatInput(e.target.value);
                        if (liveSession && sessionId && socketRef.current?.connected) {
                          socketRef.current.emit('classroom:typing', {
                            sessionId,
                            target: 'chat',
                            isTyping: e.target.value.trim().length > 0,
                          });
                        }
                      }}
                      placeholder="Nhắn tin trong lớp học..."
                      aria-label="Tin nhắn lớp học"
                      className="w-full h-9 pl-8 pr-2.5 rounded-xl bg-[#0E1017] border border-white/15 text-xs text-white placeholder-white/40"
                    />
                  </div>
                  <Button type="submit" variant="primary" size="sm" aria-label="Gửi tin nhắn">
                    <Send className="h-3.5 w-3.5" />
                    <span>Gửi</span>
                  </Button>
                </form>
              </div>
            )}
          </div>
        </aside>
      </div>
      <footer className="classroom-child-controls" aria-label="Điều khiển lớp học">
        <button type="button" aria-pressed={micOn} onClick={() => { const next = !micOn; setMicOn(next); emitMediaState(next, camOn, false); }}><span className="control-orb"><Mic aria-hidden="true" /></span><span>Micro {micOn ? 'bật' : 'tắt'}</span></button>
        <button type="button" aria-pressed={camOn} onClick={() => { const next = !camOn; setCamOn(next); emitMediaState(micOn, next, false); }}><span className="control-orb"><Video aria-hidden="true" /></span><span>Camera {camOn ? 'bật' : 'tắt'}</span></button>
        <button type="button" className="hand-toggle" aria-pressed={handRaised} onClick={handleToggleHand}><span className="control-orb"><Hand aria-hidden="true" /></span><span>{handRaised ? 'Hạ tay' : 'Giơ tay'}</span></button>
      </footer>

      {/* CONFIRMATION MODAL: LEAVE ROOM */}
      {showLeaveConfirmModal && (
        <div
          className="fixed inset-0 z-50 bg-[#1F2A44]/45 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-[28px] bg-white border-2 border-[#EFE3CC] text-[#1F2A44] p-6 shadow-[0_20px_60px_rgba(31,42,68,0.3)] space-y-4">
            <div className="flex items-center gap-3">
              <div className="h-12 w-12 rounded-2xl bg-[#FFF1C2] text-[#B07A00] flex items-center justify-center shrink-0">
                <AlertTriangle className="h-6 w-6" />
              </div>
              <div>
                <h3 className="text-[22px] font-extrabold text-[#1F2A44]">Xác nhận rời phòng học?</h3>
                <p className="text-sm font-bold text-[#55607A]">Lớp học 1-1 vẫn đang trong thời lượng diễn ra</p>
              </div>
            </div>

            <p className="text-base font-bold text-[#55607A] leading-relaxed">
              Bạn có chắc chắn muốn rời khỏi phòng học? Bạn có thể quay lại phòng học bất kỳ lúc nào qua lịch học cá nhân khi buổi học chưa kết thúc.
            </p>

            <div className="flex items-center justify-end gap-2.5 pt-3 border-t-2 border-[#F3EADA]">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setShowLeaveConfirmModal(false)}
              >
                <span>Ở lại phòng học</span>
              </Button>
              <Button
                variant="danger"
                size="sm"
                onClick={() => {
                  setShowLeaveConfirmModal(false);
                  navigate(backPath);
                }}
              >
                <LogOut className="h-4 w-4" />
                <span>Xác nhận rời phòng</span>
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* CONFIRMATION MODAL: END LIVE SESSION */}
      {showEndConfirmModal && (
        <div
          className="fixed inset-0 z-50 bg-[#1F2A44]/45 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-[28px] bg-white border-2 border-[#EFE3CC] text-[#1F2A44] p-6 shadow-[0_20px_60px_rgba(31,42,68,0.3)] space-y-4">
            <div className="flex items-center gap-3">
              <div className="h-12 w-12 rounded-2xl bg-[#E3ECFF] text-[#2A62E0] flex items-center justify-center shrink-0">
                <CheckCircle2 className="h-6 w-6" />
              </div>
              <div>
                <h3 className="text-[22px] font-extrabold text-[#1F2A44]">Xác nhận kết thúc buổi học?</h3>
                <p className="text-sm font-bold text-[#55607A]">Hoàn tất buổi học &amp; Đánh giá 7 kỹ năng</p>
              </div>
            </div>

            <p className="text-base font-bold text-[#55607A] leading-relaxed">
              Thời lượng buổi học sẽ được chốt trên sổ cái hệ thống. Bạn sẽ được chuyển trực tiếp sang bảng <strong>Đánh giá học viên &amp; Cập nhật tiến độ 7 kỹ năng</strong>.
            </p>

            <div className="flex items-center justify-end gap-2.5 pt-3 border-t-2 border-[#F3EADA]">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setShowEndConfirmModal(false)}
              >
                <span>Tiếp tục học</span>
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={() => {
                  setShowEndConfirmModal(false);
                  void handleCompleteLiveSession();
                  setShowEvaluationModal(true);
                }}
              >
                <CheckCircle2 className="h-4 w-4" />
                <span>Kết thúc &amp; Đánh giá ngay</span>
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* POST-SESSION EVALUATION MODAL */}
      <PostSessionEvaluationModal
        open={showEvaluationModal}
        onClose={() => setShowEvaluationModal(false)}
        sessionId={sessionId ?? ''}
        sessionTitle={activeTitle}
        role={activeRole}
        teacherName={activeTeacherName}
        studentName={activeStudentName}
        studentId={liveSession?.studentId}
        quickNotes={displayedQuickNotes}
        learningPath={livePath}
        onSaved={() => {
          setLiveSession((prev) => (prev ? { ...prev, status: 'completed' } : prev));
        }}
      />
    </div>
  );
}
