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
  type ApiSessionMaterialDto,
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
import {
  getTrackByGoalType,
  getTrackById,
  resolveUnlockedLevelIndex,
} from '@/lib/courseTracksCatalog';
import './classroom.css';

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
  const mm = String(Math.floor(elapsedSec / 60)).padStart(2, '0');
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
  const deckBeforePresentRef = useRef<boolean | null>(null);
  const [unreadChatCount, setUnreadChatCount] = useState(0);

  const [showLeaveConfirmModal, setShowLeaveConfirmModal] = useState(false);
  const [showEndConfirmModal, setShowEndConfirmModal] = useState(false);
  const [showEvaluationModal, setShowEvaluationModal] = useState(false);
  const [leaveAfterEvaluation, setLeaveAfterEvaluation] = useState(false);
  const [completingSession, setCompletingSession] = useState(false);

  const [kind, setKind] = useState<MistakeVocabEntry['kind']>('vocab');
  const [term, setTerm] = useState('');
  const [correction, setCorrection] = useState('');
  const [contextNote, setContextNote] = useState('');
  const [sessionMaterials, setSessionMaterials] = useState<ApiSessionMaterialDto[]>([]);
  const [newMatTitle, setNewMatTitle] = useState('');
  const [newMatUrl, setNewMatUrl] = useState('');
  const [newMatKind, setNewMatKind] = useState<'slide' | 'pdf' | 'audio' | 'link'>('slide');
  const [recordingUrlInput, setRecordingUrlInput] = useState('');
  const [recordingNoteInput, setRecordingNoteInput] = useState('');
  const [savingMediaMeta, setSavingMediaMeta] = useState(false);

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
      setSessionMaterials(sesRes.data.materials ?? []);
      setRecordingUrlInput(sesRes.data.recordingUrl ?? '');
      setRecordingNoteInput(sesRes.data.recordingNote ?? '');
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
        if (cancelled || (currentAuth?.id && evt.userId === currentAuth.id)) return;
        pushToast({
          tone: 'success',
          title: `${evt.role === 'teacher' ? 'Giảng viên' : 'Học viên'} ${evt.fullName} đã vào phòng`,
          description: 'Đã kết nối đồng bộ âm thanh, hình ảnh & bảng học tập.',
        });
      });

      socket.on(
        'classroom:participant-left',
        (evt: { userId: string; role: string; fullName: string }) => {
          if (cancelled || (currentAuth?.id && evt.userId === currentAuth.id)) return;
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
            setShowEvaluationModal(true);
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

  const handlePresentationChange = useCallback((presenting: boolean) => {
    if (presenting) {
      setDeckOpen((prev) => {
        if (deckBeforePresentRef.current === null) {
          deckBeforePresentRef.current = prev;
        }
        return false;
      });
    } else if (deckBeforePresentRef.current !== null) {
      const restore = deckBeforePresentRef.current;
      deckBeforePresentRef.current = null;
      setDeckOpen(restore);
    }
  }, []);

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

  const handleCompleteLiveSession = async (): Promise<boolean> => {
    if (!liveSession || !sessionId) return false;
    if (liveSession.status === 'completed') return true;
    const res = await apiJson<{ status: string }>(`/api/v1/sessions/${sessionId}/end`, {
      method: 'POST',
    });
    if (res.ok) {
      setLiveSession((prev) => (prev ? { ...prev, status: 'completed', isActive: false } : prev));
      pushToast({
        tone: 'success',
        title: 'Đã hoàn tất buổi học (completed)',
      });
      return true;
    } else {
      pushToast({
        tone: 'danger',
        title: 'Không thể kết thúc buổi học',
        description: res.message,
      });
      return false;
    }
  };

  const speakWord = (text: string) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'en-US';
    window.speechSynthesis.speak(utterance);
  };

  const activeTrack = useMemo(() => {
    const title = (liveSession?.title ?? '').toLowerCase();
    if (/toeic/i.test(title)) return getTrackById('toeic');
    if (/business|executive|công sở|công việc/i.test(title)) return getTrackById('business');
    if (/giao tiếp|everyday|communication/i.test(title)) return getTrackById('communication');
    if (/ielts/i.test(title)) return getTrackById('ielts');
    return getTrackByGoalType(livePath?.goalType) ?? getTrackById('ielts');
  }, [liveSession?.title, livePath?.goalType]);

  const activeLevelIndex = useMemo(() => {
    const idx = resolveUnlockedLevelIndex(
      activeTrack,
      livePath?.monitoring?.currentCefr ?? 'A1',
      true,
    );
    return Math.max(0, idx);
  }, [activeTrack, livePath?.monitoring?.currentCefr]);

  const activeLevel = activeTrack.levels[activeLevelIndex] ?? activeTrack.levels[0];
  const nextLevel = activeTrack.levels[activeLevelIndex + 1] ?? null;

  const activeTopicLesson = useMemo(() => {
    if (liveLessons.length === 0) return undefined;
    const trackPattern: Record<string, RegExp> = {
      ielts: /ielts/i,
      toeic: /toeic/i,
      business: /business|executive|briefing|stakeholder/i,
      communication: /communication|pronunciation|ipa|speaking/i,
    };
    const byTrack = liveLessons.find((lesson) =>
      trackPattern[activeTrack.id]?.test(
        `${lesson.title} ${lesson.description ?? ''} ${lesson.sourceName ?? ''}`,
      ),
    );
    if (byTrack) return byTrack;

    const sessionTitle = liveSession?.title ?? '';
    if (/speaking|pronunciation/i.test(sessionTitle)) {
      const bySkill = liveLessons.find((lesson) =>
        /speaking|pronunciation|ipa/i.test(`${lesson.title} ${lesson.description ?? ''}`),
      );
      if (bySkill) return bySkill;
    }
    return liveLessons[0];
  }, [liveLessons, activeTrack.id, liveSession?.title]);

  if (gateState !== 'authorized' || !liveSession) {
    const localWindow = liveSession?.startAt
      ? formatLocalDateTime(liveSession.startAt, authUser?.timezone ?? 'Asia/Ho_Chi_Minh', 'vi-VN')
      : null;
    return (
      <div id="classroom-gate-content" lang="vi-VN" className="cr-gate">
        <header className="cr-header">
          <div className="cr-header-left">
            <MascotSvg className="w-8 h-8 shrink-0" />
            <div className="min-w-0">
              <p className="cr-title">{liveSession?.title || 'Phòng học 1 kèm 1'}</p>
              <p className="cr-subtitle">
                {gateState === 'verifying'
                  ? 'Đang kiểm tra phiên học…'
                  : gateState === 'closed_window'
                    ? 'Phòng chờ trước giờ học'
                    : 'Kiểm tra quyền truy cập phòng học'}
              </p>
            </div>
          </div>
          <div className="cr-header-right">
            <span className="cr-readaloud">
              <ReadAloudButton compact contentId="classroom-gate-content" />
            </span>
            <Link to={backPath} className="cr-btn-leave-top">
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>Rời lớp</span>
            </Link>
          </div>
        </header>

        <div className="flex-1 flex flex-col items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-[12px] border border-[var(--border)] bg-[var(--surface)] p-6 space-y-5">
            <div className="flex items-center gap-3">
              <div
                className={`h-11 w-11 rounded-[8px] flex items-center justify-center shrink-0 border ${
                  gateState === 'forbidden'
                    ? 'bg-[var(--status-alert-bg)] text-[var(--status-alert-text)] border-[var(--status-alert-border)]'
                    : gateState === 'room_full'
                      ? 'bg-[var(--status-proposed-bg)] text-[var(--status-proposed-text)] border-[var(--status-proposed-border)]'
                      : 'bg-[var(--primary-subtle)] text-[var(--accent-text)] border-[var(--accent-border)]'
                }`}
              >
                {gateState === 'forbidden' ? (
                  <Lock className="h-5 w-5" aria-hidden="true" />
                ) : gateState === 'room_full' ? (
                  <Users className="h-5 w-5" aria-hidden="true" />
                ) : (
                  <Clock className="h-5 w-5" aria-hidden="true" />
                )}
              </div>
              <div className="min-w-0">
                <p className="text-[11px] font-mono uppercase tracking-wider text-[var(--text-muted)]">
                  Phòng học 1-1
                </p>
                <h1 className="text-base font-semibold text-[var(--text-primary)]">
                  {gateState === 'verifying'
                    ? 'Đang mở phòng học…'
                    : gateState === 'forbidden'
                      ? 'Không có quyền vào phòng học này'
                      : gateState === 'room_full'
                        ? 'Phòng học đã đủ người'
                        : 'Phòng chờ trước giờ học'}
                </h1>
              </div>
            </div>

            {liveSession && (
              <div className="cr-box space-y-1 text-xs">
                <p className="font-semibold text-[var(--text-primary)]">{liveSession.title}</p>
                <p className="text-[var(--text-secondary)]">
                  {activeRole === 'student' ? activeTeacherName : activeStudentName}
                </p>
                {localWindow && (
                  <p className="text-[var(--accent-text)] font-mono font-medium">
                    Lịch học: {localWindow.dateLabel} · {localWindow.timeLabel}
                  </p>
                )}
              </div>
            )}

            {gateState !== 'verifying' && (
              <p className="text-sm text-[var(--text-secondary)] leading-relaxed">{gateMessage}</p>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[var(--border)]">
              <Link to={backPath} className="cr-btn-leave-top">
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

  const teacherPresent =
    participants.some((p) => p.role === 'teacher') || Boolean(liveSession?.teacherJoinedAt);
  const studentPresent =
    participants.some((p) => p.role === 'student') || Boolean(liveSession?.studentJoinedAt);

  return (
    <div id="classroom-content" className={`cr-shell classroom-${activeRole}`}>
      {/* Slim Studio Header */}
      <header className="cr-header">
        <div className="cr-header-left">
          <MascotSvg className="w-8 h-8 shrink-0" />
          <div className="min-w-0">
            <h1 className="cr-title" title={activeTitle}>
              {activeTitle}
            </h1>
            <div className="cr-subtitle">
              <span>
                {activeRole === 'student'
                  ? `Học với ${activeTeacherName}`
                  : `Học viên: ${activeStudentName}`}
              </span>
              <span className="hidden md:inline-flex cr-presence">
                <span className="cr-presence-sep">·</span>
                <span className={`cr-dot ${teacherPresent ? 'cr-dot--online' : ''}`} />
                <span>GV: {activeTeacherName}</span>
                <span className="cr-presence-sep">↔</span>
                <span className={`cr-dot ${studentPresent ? 'cr-dot--online' : ''}`} />
                <span>HV: {activeStudentName}</span>
              </span>
            </div>
          </div>
        </div>

        <div className="cr-header-right">
          <div className="cr-clock" title="Thời lượng buổi học">
            <Clock className="h-3.5 w-3.5 text-[var(--accent-text)]" aria-hidden="true" />
            <span>{clockLabel}</span>
          </div>

          <span
            className={`cr-live-pill ${participants.length >= 2 ? 'cr-live-pill--full' : ''}`}
          >
            <span
              className={`cr-dot ${
                participants.length >= 2 ? 'cr-dot--online' : 'cr-dot--waiting'
              }`}
            />
            <span>
              {socketConnected
                ? participants.length >= 2
                  ? 'Live 2/2'
                  : 'Live 1/2'
                : 'Live 1-1'}
            </span>
          </span>

          <span className="cr-readaloud">
            <ReadAloudButton compact contentId="lesson-board-content" />
          </span>

          <button
            type="button"
            onClick={() => setShowLeaveConfirmModal(true)}
            className="cr-btn-leave-top"
            title="Rời phòng học (cần xác nhận)"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>Rời lớp</span>
          </button>
        </div>
      </header>

      {classroomError && (
        <div className="w-full px-4 pt-2 shrink-0">
          <div className="p-2.5 rounded-[8px] border border-[var(--status-alert-border)] bg-[var(--status-alert-bg)] text-xs text-[var(--status-alert-text)] flex flex-wrap items-center justify-between gap-2">
            <span>{classroomError}</span>
            {(activeRole === 'teacher' || authUser?.role === 'admin') && liveSession && (
              <Button variant="primary" size="sm" onClick={() => void handleStartLiveSession()}>
                Mở phòng học này ngay
              </Button>
            )}
          </div>
        </div>
      )}

      {/* Main 2-Column Editorial Studio: Video Stage (left) + Coaching Panel (right) */}
      <div className={`cr-body ${deckOpen ? '' : 'cr-body--collapsed'}`}>
        <ClassroomStage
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
          onPresentationChange={handlePresentationChange}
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

        {/* Right Coaching & Study Panel */}
        <aside
          aria-label="Công cụ học tập và tin nhắn"
          className={deckOpen ? 'cr-panel' : 'hidden'}
        >
          <div className="cr-tabs" role="tablist" aria-label="Công cụ buổi học">
            {(
              [
                { id: 'vocab', label: `Từ vựng (${displayedQuickNotes.length})` },
                { id: 'notes', label: 'Ghi chú' },
                { id: 'board', label: 'Bảng trắng' },
                { id: 'plan', label: 'Mục tiêu' },
                {
                  id: 'chat',
                  label: unreadChatCount > 0 ? `Chat (${unreadChatCount})` : 'Chat',
                },
              ] as const
            ).map((tItem) => (
              <button
                key={tItem.id}
                type="button"
                role="tab"
                aria-selected={activeTab === tItem.id}
                onClick={() => setActiveTab(tItem.id)}
                className={`cr-tab ${activeTab === tItem.id ? 'cr-tab--active' : ''}`}
              >
                {tItem.label}
              </button>
            ))}
          </div>

          <div id="lesson-board-content" lang="vi-VN" className="cr-panel-scroll">
            {activeTab === 'vocab' && (
              <>
                {activeRole === 'teacher' ? (
                  <form onSubmit={handleAddEntry} className="cr-box space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[var(--text-primary)]">
                        Gắn thẻ nhanh
                      </span>
                      <select
                        value={kind}
                        onChange={(e) => setKind(e.target.value as MistakeVocabEntry['kind'])}
                        aria-label="Loại thẻ"
                        className="cr-field !w-auto !py-1 !px-2 text-xs"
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
                      className="cr-field"
                    />
                    <input
                      type="text"
                      value={correction}
                      onChange={(e) => setCorrection(e.target.value)}
                      placeholder="Nghĩa chuẩn / Cách sửa đúng..."
                      aria-label="Nghĩa chuẩn hoặc cách sửa"
                      className="cr-field"
                    />
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={contextNote}
                        onChange={(e) => setContextNote(e.target.value)}
                        placeholder="Ví dụ ngữ cảnh (tuỳ chọn)"
                        aria-label="Câu ví dụ"
                        className="cr-field flex-1"
                      />
                      <Button type="submit" variant="primary" size="sm">
                        <Plus className="h-3.5 w-3.5" />
                        <span>Lưu</span>
                      </Button>
                    </div>
                  </form>
                ) : (
                  <div className="pb-2 border-b border-[var(--border)]">
                    <p className="text-xs font-semibold text-[var(--text-primary)]">
                      Sổ từ vựng &amp; Sửa lỗi trực tiếp
                    </p>
                    <p className="text-xs text-[var(--text-secondary)] mt-0.5 leading-relaxed">
                      Từ mới và lỗi phát âm do giảng viên ghi lại sẽ đồng bộ tức thời tại đây.
                    </p>
                  </div>
                )}

                <LessonBoard
                  words={displayedQuickNotes.filter((item) => item.kind === 'vocab')}
                  onRead={() => {
                    if (!micOn) {
                      setMicOn(true);
                      emitMediaState(true, camOn, false);
                    }
                  }}
                />

                {displayedQuickNotes.length > 0 ? (
                  <div className="cr-note-list">
                    {displayedQuickNotes.map((entry) => (
                      <div key={entry.id} className="cr-note-row">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="font-mono text-xs font-semibold text-[var(--text-primary)] truncate">
                              {entry.term}
                            </span>
                            <button
                              type="button"
                              onClick={() => speakWord(entry.term)}
                              aria-label={`Nghe phát âm ${entry.term}`}
                              className="p-1 rounded-[5px] text-[var(--text-muted)] hover:text-[var(--accent-text)] hover:bg-[var(--surface-hover)] cursor-pointer transition-colors"
                            >
                              <Volume2 className="h-3.5 w-3.5" />
                            </button>
                            {entry.kind === 'pronunciation' && (
                              <Link
                                to="/student/homework?tab=ipa"
                                target="_blank"
                                rel="noreferrer"
                                className="text-[11px] font-medium text-[var(--accent-text)] hover:underline shrink-0"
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
                        <p className="text-xs font-medium text-[var(--accent-text)]">
                          → {entry.correction}
                        </p>
                        {entry.contextNote && (
                          <p className="text-xs text-[var(--text-secondary)] italic">
                            {entry.contextNote}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="cr-empty">
                    <p className="cr-empty-title">Chưa có từ vựng trong buổi học</p>
                    <p>
                      Giảng viên có thể gắn từ mới, lỗi ngữ pháp hoặc phát âm trong lúc dạy để hiển thị tại đây.
                    </p>
                  </div>
                )}
              </>
            )}

            {activeTab === 'notes' && (
              <div className="flex flex-col h-full gap-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="space-y-0.5">
                    <span className="text-xs font-semibold text-[var(--text-primary)]">
                      Ghi chú chung buổi học
                    </span>
                    {partnerTypingTarget === 'notes' && (
                      <p className="text-[11px] font-mono text-[var(--accent-text)]">
                        {partnerTypingName} đang gõ...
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
                    <span className="text-xs font-mono text-[var(--text-muted)]">Đã đồng bộ</span>
                  )}
                </div>
                <textarea
                  aria-label="Ghi chú chung"
                  rows={14}
                  value={displayedSharedNotes}
                  onChange={(e) => handleSharedNotesChange(e.target.value)}
                  placeholder="Ghi chú nội dung trọng tâm buổi học..."
                  className="cr-field flex-1 min-h-[260px] leading-relaxed resize-none"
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
                <div>
                  <p className="font-semibold text-[var(--text-primary)] text-sm">
                    {activeTrack.title}
                  </p>
                  <p className="text-[11px] text-[var(--text-secondary)] mt-0.5 leading-relaxed">
                    {activeTrack.subtitle}
                  </p>
                </div>

                {activeLevel && (
                  <div className="cr-box space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-semibold text-[var(--text-primary)]">
                        Bậc đang học: {activeLevel.name}
                      </p>
                      <Badge tone="confirmed">{activeLevel.rangeLabel}</Badge>
                    </div>
                    <p className="text-[11px] font-mono text-[var(--text-muted)]">
                      {activeLevel.sessionsCount} buổi · {activeLevel.durationLabel} · Bậc{' '}
                      {activeLevelIndex + 1}/{activeTrack.levels.length}
                    </p>
                    <p className="text-[var(--text-secondary)] leading-relaxed">
                      {activeLevel.summary}
                    </p>
                    {nextLevel && (
                      <p className="text-[11px] text-[var(--text-muted)] pt-1 border-t border-[var(--border)]">
                        Bậc tiếp theo: <span className="text-[var(--text-secondary)]">{nextLevel.name}</span> ({nextLevel.rangeLabel})
                      </p>
                    )}
                  </div>
                )}

                {activeLevel && (
                  <div className="cr-note-list">
                    {activeLevel.stages.map((stage) => (
                      <div key={stage.title} className="cr-note-row">
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-start gap-2">
                            <CheckSquare className="h-3.5 w-3.5 text-[var(--accent-text)] shrink-0 mt-0.5" />
                            <div>
                              <p className="font-medium text-[var(--text-primary)]">{stage.title}</p>
                              <p className="text-[11px] text-[var(--text-secondary)] mt-0.5 leading-relaxed">
                                {stage.description}
                              </p>
                            </div>
                          </div>
                          <Badge tone="neutral">{stage.focus}</Badge>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <div className="space-y-2">
                  <p className="font-semibold text-[var(--text-primary)]">
                    Giáo trình &amp; Tài liệu buổi học
                    {activeTopicLesson?.cefrLevel ? ` (${activeTopicLesson.cefrLevel})` : ''}
                  </p>
                  {activeTopicLesson ? (
                    <div className="cr-box space-y-2">
                      <p className="font-semibold text-[var(--text-primary)]">
                        {activeTopicLesson.title}
                      </p>
                      <p className="text-[var(--text-secondary)] leading-relaxed">
                        {activeTopicLesson.description}
                      </p>
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                        {activeTopicLesson.sourceUrl && (
                          <a
                            href={activeTopicLesson.sourceUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-[var(--accent-text)] hover:underline"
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
                    <p className="text-xs text-[var(--text-secondary)]">
                      Chưa có giáo trình đính kèm riêng cho buổi học này.
                    </p>
                  )}
                </div>

                {/* Attached Session Materials & Replay Recording */}
                <div className="space-y-2 pt-3 border-t border-[var(--border)]">
                  <p className="font-semibold text-[var(--text-primary)]">
                    Tài liệu đính kèm trong buổi học ({sessionMaterials.length})
                  </p>
                  {sessionMaterials.length > 0 ? (
                    <div className="cr-note-list">
                      {sessionMaterials.map((mat) => (
                        <div key={mat.id} className="cr-note-row flex items-center justify-between gap-2">
                          <a
                            href={mat.url}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1.5 text-[var(--accent-text)] hover:underline truncate"
                          >
                            <span className="uppercase text-[10px] font-mono text-[var(--text-muted)]">
                              {mat.kind}
                            </span>
                            <span className="truncate">{mat.title}</span>
                            <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                          </a>
                          {activeRole === 'teacher' && liveSession && (
                            <button
                              type="button"
                              onClick={async () => {
                                const nextList = sessionMaterials.filter((item) => item.id !== mat.id);
                                setSavingMediaMeta(true);
                                const res = await apiJson<ApiSessionDto>(
                                  `/api/v1/sessions/${liveSession.id}/materials`,
                                  {
                                    method: 'PATCH',
                                    body: JSON.stringify({
                                      materials: nextList.map((m) => ({
                                        title: m.title,
                                        url: m.url,
                                        kind: m.kind,
                                      })),
                                    }),
                                  },
                                );
                                setSavingMediaMeta(false);
                                if (res.ok) {
                                  setSessionMaterials(res.data.materials ?? nextList);
                                  pushToast({ tone: 'success', title: 'Đã gỡ tài liệu khỏi buổi học' });
                                }
                              }}
                              className="text-[11px] text-[var(--text-muted)] hover:text-[var(--error)] cursor-pointer"
                            >
                              Xóa
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-[11px] text-[var(--text-secondary)]">
                      Chưa có slide/PDF/audio đính kèm cho buổi học này.
                    </p>
                  )}

                  {activeRole === 'teacher' && liveSession && (
                    <div className="space-y-1.5 pt-1">
                      <div className="flex gap-1.5">
                        <input
                          type="text"
                          value={newMatTitle}
                          onChange={(e) => setNewMatTitle(e.target.value)}
                          placeholder="Tên tài liệu (VD: Slide Unit 3)"
                          className="cr-field flex-1"
                        />
                        <select
                          value={newMatKind}
                          onChange={(e) =>
                            setNewMatKind(e.target.value as 'slide' | 'pdf' | 'audio' | 'link')
                          }
                          aria-label="Loại tài liệu"
                          className="cr-field w-24"
                        >
                          <option value="slide">Slide</option>
                          <option value="pdf">PDF</option>
                          <option value="audio">Audio</option>
                          <option value="link">Link</option>
                        </select>
                      </div>
                      <div className="flex gap-1.5">
                        <input
                          type="url"
                          value={newMatUrl}
                          onChange={(e) => setNewMatUrl(e.target.value)}
                          placeholder="https://..."
                          className="cr-field flex-1"
                        />
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          disabled={savingMediaMeta || !newMatTitle.trim() || !newMatUrl.trim()}
                          onClick={async () => {
                            const nextList = [
                              ...sessionMaterials.map((m) => ({
                                title: m.title,
                                url: m.url,
                                kind: m.kind,
                              })),
                              {
                                title: newMatTitle.trim(),
                                url: newMatUrl.trim(),
                                kind: newMatKind,
                              },
                            ];
                            setSavingMediaMeta(true);
                            const res = await apiJson<ApiSessionDto>(
                              `/api/v1/sessions/${liveSession.id}/materials`,
                              {
                                method: 'PATCH',
                                body: JSON.stringify({ materials: nextList }),
                              },
                            );
                            setSavingMediaMeta(false);
                            if (res.ok) {
                              setSessionMaterials(res.data.materials ?? []);
                              setNewMatTitle('');
                              setNewMatUrl('');
                              pushToast({ tone: 'success', title: 'Đã đính kèm tài liệu buổi học' });
                            } else {
                              pushToast({ tone: 'danger', title: 'Không lưu được tài liệu', description: res.message });
                            }
                          }}
                        >
                          Thêm
                        </Button>
                      </div>
                    </div>
                  )}
                </div>

                {/* Session Recording Replay Link */}
                <div className="space-y-2 pt-3 border-t border-[var(--border)]">
                  <p className="font-semibold text-[var(--text-primary)]">
                    Link bản ghi xem lại buổi học
                  </p>
                  {recordingUrlInput && activeRole === 'student' && (
                    <a
                      href={recordingUrlInput}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 text-[var(--accent-text)] hover:underline"
                    >
                      <span>Mở bản ghi buổi học</span>
                      <ExternalLink className="h-3 w-3" aria-hidden="true" />
                    </a>
                  )}
                  {!recordingUrlInput && activeRole === 'student' && (
                    <p className="text-[11px] text-[var(--text-secondary)]">
                      Giáo viên sẽ gắn link xem lại sau buổi học nếu buổi học được ghi hình.
                    </p>
                  )}
                  {activeRole === 'teacher' && liveSession && (
                    <div className="space-y-1.5">
                      <input
                        type="url"
                        value={recordingUrlInput}
                        onChange={(e) => setRecordingUrlInput(e.target.value)}
                        placeholder="https://drive.google.com/... hoặc link bản ghi video"
                        className="cr-field w-full"
                      />
                      <div className="flex gap-1.5">
                        <input
                          type="text"
                          value={recordingNoteInput}
                          onChange={(e) => setRecordingNoteInput(e.target.value)}
                          placeholder="Ghi chú mốc thời gian cần xem lại (tuỳ chọn)"
                          className="cr-field flex-1"
                        />
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          disabled={savingMediaMeta}
                          onClick={async () => {
                            setSavingMediaMeta(true);
                            const res = await apiJson<ApiSessionDto>(
                              `/api/v1/sessions/${liveSession.id}/recording`,
                              {
                                method: 'PATCH',
                                body: JSON.stringify({
                                  recordingUrl: recordingUrlInput.trim(),
                                  recordingNote: recordingNoteInput.trim() || undefined,
                                }),
                              },
                            );
                            setSavingMediaMeta(false);
                            if (res.ok) {
                              pushToast({
                                tone: 'success',
                                title: 'Đã lưu link bản ghi buổi học',
                                description: 'Học viên có thể xem lại ngay trong Lịch sử buổi học.',
                              });
                            } else {
                              pushToast({ tone: 'danger', title: 'Không lưu được bản ghi', description: res.message });
                            }
                          }}
                        >
                          Lưu link
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {activeTab === 'chat' && (
              <div className="flex flex-col h-full min-h-[260px] justify-between gap-3">
                <div className="flex-1 min-h-0 overflow-y-auto pr-1">
                  {messages.length === 0 ? (
                    <div className="cr-empty">
                      <p className="cr-empty-title">Chưa có tin nhắn</p>
                      <p>Nhắn tin nhanh với {activeRole === 'student' ? activeTeacherName : activeStudentName} trong buổi học.</p>
                    </div>
                  ) : (
                    <div className="cr-note-list">
                      {messages.map((m) => (
                        <div key={m.id} className="cr-note-row text-xs">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-semibold text-[var(--accent-text)]">
                              {m.sender}
                            </span>
                            <span className="font-mono text-[11px] text-[var(--text-muted)]">
                              {m.time}
                            </span>
                          </div>
                          <p className="text-[var(--text-primary)] leading-relaxed">{m.text}</p>
                        </div>
                      ))}
                    </div>
                  )}
                  {partnerTypingTarget === 'chat' && (
                    <p className="text-[11px] font-mono text-[var(--accent-text)] py-1.5">
                      {partnerTypingName} đang nhập tin nhắn...
                    </p>
                  )}
                  <div ref={chatEndRef} />
                </div>

                <form
                  onSubmit={handleSendChat}
                  className="flex gap-2 pt-3 border-t border-[var(--border)] shrink-0"
                >
                  <div className="relative flex-1">
                    <MessageSquare className="h-3.5 w-3.5 text-[var(--text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2" />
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
                      className="cr-field !pl-8"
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

      {/* CONFIRMATION MODAL: LEAVE ROOM */}
      {showLeaveConfirmModal && (
        <div className="cr-modal-backdrop" role="dialog" aria-modal="true">
          <div className="cr-modal">
            <div className="flex items-center gap-3">
              <div className="h-10 w-10 rounded-[8px] bg-[var(--status-proposed-bg)] border border-[var(--status-proposed-border)] text-[var(--status-proposed-text)] flex items-center justify-center shrink-0">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-base font-semibold text-[var(--text-primary)]">
                  Xác nhận rời phòng học?
                </h3>
                <p className="text-xs text-[var(--text-secondary)]">
                  Lớp học 1-1 vẫn đang trong thời lượng diễn ra
                </p>
              </div>
            </div>

            <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
              {activeRole === 'student'
                ? 'Trước khi rời phòng, bạn có thể gửi đánh giá 1-5 sao cho giảng viên để hệ thống theo dõi lộ trình học 1-1.'
                : 'Nếu buổi học đã xong, hãy kết thúc lớp để đánh giá học viên và cập nhật lộ trình. Nếu chỉ ra ngoài tạm thời, bạn có thể rời tạm.'}
            </p>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-3 border-t border-[var(--border)]">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setShowLeaveConfirmModal(false)}
              >
                <span>Ở lại lớp</span>
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setShowLeaveConfirmModal(false);
                  navigate(backPath);
                }}
              >
                <LogOut className="h-4 w-4" />
                <span>{activeRole === 'student' ? 'Rời ngay (đánh giá sau)' : 'Rời tạm (chưa kết thúc)'}</span>
              </Button>
              <Button
                variant="primary"
                size="sm"
                disabled={completingSession}
                onClick={async () => {
                  if (activeRole === 'student') {
                    setShowLeaveConfirmModal(false);
                    setLeaveAfterEvaluation(true);
                    setShowEvaluationModal(true);
                    return;
                  }
                  setCompletingSession(true);
                  try {
                    const ok = await handleCompleteLiveSession();
                    if (ok) {
                      setShowLeaveConfirmModal(false);
                      setLeaveAfterEvaluation(true);
                      setShowEvaluationModal(true);
                    }
                  } finally {
                    setCompletingSession(false);
                  }
                }}
              >
                <CheckCircle2 className="h-4 w-4" />
                <span>
                  {activeRole === 'student'
                    ? 'Đánh giá giảng viên & Rời lớp'
                    : completingSession
                      ? 'Đang kết thúc...'
                      : 'Kết thúc lớp & Đánh giá học viên'}
                </span>
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* CONFIRMATION MODAL: END LIVE SESSION */}
      {showEndConfirmModal && (
        <div className="cr-modal-backdrop" role="dialog" aria-modal="true">
          <div className="cr-modal">
            <div className="flex items-center gap-3">
              <div className="h-10 w-10 rounded-[8px] bg-[var(--primary-subtle)] border border-[var(--accent-border)] text-[var(--accent-text)] flex items-center justify-center shrink-0">
                <CheckCircle2 className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-base font-semibold text-[var(--text-primary)]">
                  Xác nhận kết thúc buổi học?
                </h3>
                <p className="text-xs text-[var(--text-secondary)]">
                  Hoàn tất buổi học &amp; Đánh giá 7 kỹ năng
                </p>
              </div>
            </div>

            <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
              Thời lượng buổi học sẽ được chốt trên sổ cái hệ thống. Bạn sẽ được chuyển trực tiếp sang bảng{' '}
              <strong className="text-[var(--text-primary)]">
                Đánh giá học viên &amp; Cập nhật tiến độ 7 kỹ năng
              </strong>
              .
            </p>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-[var(--border)]">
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
                disabled={completingSession}
                onClick={async () => {
                  setCompletingSession(true);
                  try {
                    const ok = await handleCompleteLiveSession();
                    if (ok) {
                      setShowEndConfirmModal(false);
                      setLeaveAfterEvaluation(true);
                      setShowEvaluationModal(true);
                    }
                  } finally {
                    setCompletingSession(false);
                  }
                }}
              >
                <CheckCircle2 className="h-4 w-4" />
                <span>{completingSession ? 'Đang kết thúc...' : 'Kết thúc & Đánh giá ngay'}</span>
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* POST-SESSION EVALUATION MODAL */}
      <PostSessionEvaluationModal
        open={showEvaluationModal}
        onClose={() => {
          setShowEvaluationModal(false);
          if (leaveAfterEvaluation) {
            setLeaveAfterEvaluation(false);
            navigate(backPath);
          }
        }}
        leaveAfterClose={leaveAfterEvaluation}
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
