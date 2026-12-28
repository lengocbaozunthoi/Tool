import { useEffect, useState } from 'react';
import { eventBus } from '../../core/event-bus/EventBus';
import { useSqliteData } from '../../core/hooks/useCoreStore';
import { sqliteStorage } from '../../core/storage-sqlite/SqliteStorage';
import { UiModuleAdapter } from '../adapters/types';
import { classManagementStore } from '../../class-management/logic/state-store';
import { seatingSyncService } from '../../class-management/logic/seating-map/seating-sync.service';
import { SeatIndex } from '../../class-management/logic/seating-map/types';
import { activitiesDomainService } from '../modules/activities-hub/logic/activitiesLogic';
import { jigsawPuzzlePlugin } from '../modules/activities-hub/submodules/JigsawPuzzleGame';
import { seatingDomainService } from '../modules/classroom-seating/logic/seatingLogic';
import { lessonDomainService } from '../modules/interactive-lesson/logic/lessonLogic';
import { quizDomainService } from '../modules/quiz-exam/logic/quizLogic';
import { broadcastDomainService } from '../modules/screen-broadcast/logic/broadcastLogic';

export function useClientAgentAdapter() {
  const db = useSqliteData();
  const [selectedMachineId, setSelectedMachineId] = useState<string>(
    db.machines[0]?.id ?? 'm_01'
  );
  const [overlayVisible, setOverlayVisible] = useState(true);
  const [overlayMinimized, setOverlayMinimized] = useState(false);
  const [activeMode, setActiveMode] = useState<
    'seat' | 'lesson' | 'quiz' | 'jigsaw' | 'files'
  >('seat');
  const [helpSentNotice, setHelpSentNotice] = useState('');
  const [seatConfirmFeedback, setSeatConfirmFeedback] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);
  const [quizAnswers, setQuizAnswers] = useState<Record<number, number>>({});
  const [quizScoreNotice, setQuizScoreNotice] = useState('');
  const [puzzleOrder, setPuzzleOrder] = useState<number[]>([3, 1, 4, 2]);
  const [puzzleScoreNotice, setPuzzleScoreNotice] = useState('');

  const [broadcastConfig, setBroadcastConfig] = useState(() =>
    broadcastDomainService.getConfig()
  );
  const [lessonState, setLessonState] = useState(() => lessonDomainService.getState());
  const [quizState, setQuizState] = useState(() => quizDomainService.getState());
  const [hubState, setHubState] = useState(() => activitiesDomainService.getState());
  const [cmState, setCmState] = useState(() => classManagementStore.getState());
  const [seatingState, setSeatingState] = useState(() =>
    seatingSyncService.getState()
  );

  useEffect(() => {
    const u1 = broadcastDomainService.subscribe(() =>
      setBroadcastConfig({ ...broadcastDomainService.getConfig() })
    );
    const u2 = lessonDomainService.subscribe(() =>
      setLessonState({ ...lessonDomainService.getState() })
    );
    const u3 = quizDomainService.subscribe(() =>
      setQuizState({ ...quizDomainService.getState() })
    );
    const u4 = activitiesDomainService.subscribe(() =>
      setHubState({ ...activitiesDomainService.getState() })
    );
    const u5 = classManagementStore.subscribe(() =>
      setCmState(classManagementStore.getState())
    );
    const u6 = seatingSyncService.subscribe(() =>
      setSeatingState(seatingSyncService.getState())
    );
    return () => {
      u1();
      u2();
      u3();
      u4();
      u5();
      u6();
    };
  }, []);

  const machine = db.machines.find((m) => m.id === selectedMachineId) ?? db.machines[0];
  const cmMatchedMachine = cmState.tables.machines.find(
    (m) => m.code === machine?.code || m.id === machine?.id
  );
  const seatingMatchedMachine =
    seatingState.machines.find(
      (m) =>
        m.machineCode === machine?.code ||
        m.machineAccountName === machine?.code ||
        m.machineId === cmMatchedMachine?.id
    ) ?? seatingState.machines[0];
  const seatingDisplayPackage = seatingMatchedMachine
    ? seatingSyncService.getClientDisplayPackage(seatingMatchedMachine.machineId)
    : null;
  const quickControlState = cmMatchedMachine
    ? cmState.machineStates[cmMatchedMachine.id]
    : undefined;
  const activeClass = db.classes.find((c) => c.isActiveSession) ?? db.classes[0];
  const classStudents = db.students.filter((s) => s.classId === activeClass?.id);
  const machineSeats = db.seat_assignments.filter(
    (s) => s.machineId === machine?.id && s.classId === activeClass?.id
  );
  const primaryStudent = machineSeats[0]
    ? db.students.find((st) => st.id === machineSeats[0].studentId)
    : classStudents[0];

  const receivedFiles = db.file_transfer_jobs.filter(
    (j) =>
      j.direction === 'send' &&
      (j.targetMachineIds.includes('*') || j.targetMachineIds.includes(machine?.id ?? ''))
  );

  const isReceivingBroadcast =
    broadcastConfig.active &&
    (broadcastConfig.targetMode === 'all' ||
      broadcastConfig.targetMachineIds.includes(machine?.id ?? ''));

  const viewModel = {
    machines: db.machines,
    machine,
    seatingDisplayPackage,
    seatingStudents: seatingState.students,
    seatConfirmFeedback,
    quickControlState,
    activeClass,
    classStudents,
    machineSeats,
    primaryStudent,
    receivedFiles,
    isReceivingBroadcast,
    broadcastConfig,
    lessonState,
    quizState,
    hubState,
    overlayVisible,
    overlayMinimized,
    activeMode,
    helpSentNotice,
    quizAnswers,
    quizScoreNotice,
    puzzleOrder,
    puzzlePieces: jigsawPuzzlePlugin.getPuzzlePieces(),
    puzzleTitle: jigsawPuzzlePlugin.manifest.title,
    puzzleScoreNotice,
  };

  const actions = {
    selectMachine: (id: string) => {
      setSelectedMachineId(id);
      setSeatConfirmFeedback(null);
    },
    setOverlayVisible,
    setOverlayMinimized,
    setActiveMode,
    pickSeat: (seatNumber: number, studentId: string) => {
      if (!machine || !activeClass || !studentId) return;
      if (seatingMatchedMachine) {
        const res = seatingSyncService.confirmClientSelfSelection({
          machineId: seatingMatchedMachine.machineId,
          machineName: seatingMatchedMachine.machineAccountName,
          seatIndex: Math.max(1, Math.min(5, seatNumber)) as SeatIndex,
          studentId,
          sessionId: seatingState.context.sessionId,
        });
        setSeatConfirmFeedback(res);
        if (!res.ok) return;
      } else {
        seatingDomainService.assignStudentToSeat({
          campusId: machine.campusId,
          classId: activeClass.id,
          machineId: machine.id,
          seatNumber,
          studentId,
          assignedBy: 'student',
        });
        eventBus.emit({
          fromModule: 'client-agent',
          toModule: 'classroom-seating',
          channel: 'event',
          eventOrCommand: 'SEAT_SELECTED_BY_STUDENT',
          targetMachineIds: [machine.id],
          payload: { machineId: machine.id, seatNumber, studentId },
        });
      }
    },
    submitSlideAnswer: (optionIndex: number) => {
      lessonDomainService.submitStudentAnswer(
        primaryStudent?.fullName ?? 'Học sinh',
        optionIndex
      );
    },
    sendReaction: (type: string) => {
      lessonDomainService.sendStudentReaction(
        primaryStudent?.fullName ?? 'Học sinh',
        type
      );
    },
    selectQuizAnswer: (questionIdx: number, optionIdx: number) => {
      setQuizAnswers((prev) => ({ ...prev, [questionIdx]: optionIdx }));
    },
    submitQuiz: () => {
      if (!machine || !activeClass || !primaryStudent) return;
      const answersArr = quizState.questions.map((_, i) => quizAnswers[i] ?? -1);
      const score = quizDomainService.submitFromStudent({
        studentId: primaryStudent.id,
        studentName: primaryStudent.fullName,
        classId: activeClass.id,
        machineId: machine.id,
        answers: answersArr,
      });
      setQuizScoreNotice(`Đã nộp bài! Điểm đạt được: ${score}/10 (đã gửi về Bước 4).`);
    },
    swapPuzzlePiece: (idx: number) => {
      const nextIdx = (idx + 1) % puzzleOrder.length;
      const copy = [...puzzleOrder];
      [copy[idx], copy[nextIdx]] = [copy[nextIdx], copy[idx]];
      setPuzzleOrder(copy);
    },
    submitPuzzle: () => {
      if (!machine || !activeClass || !primaryStudent) return;
      const correctCount = puzzleOrder.filter((val, idx) => val === idx + 1).length;
      const score = correctCount * 25;
      jigsawPuzzlePlugin.submitScore({
        studentId: primaryStudent.id,
        classId: activeClass.id,
        machineId: machine.id,
        score,
        durationSec: 45,
      });
      setPuzzleScoreNotice(
        `Đã hoàn thành Trò chơi ghép hình: ${score}/100 điểm (tự động gửi về Sổ điểm TT27).`
      );
    },
    sendHelpRequest: (message: string) => {
      if (!machine || !message.trim()) return;
      const req = {
        id: `help_${Date.now().toString(36)}`,
        machineId: machine.id,
        machineCode: machine.code,
        studentId: primaryStudent?.id ?? 'unknown',
        studentName: primaryStudent?.fullName ?? 'Học sinh máy con',
        classId: activeClass?.id ?? '',
        message: message.trim(),
        status: 'pending' as const,
        createdAt: new Date().toISOString(),
      };
      sqliteStorage.insert('help_requests', req);
      eventBus.emit({
        fromModule: 'client-agent',
        toModule: 'lab-monitor-control',
        channel: 'event',
        eventOrCommand: 'HELP_REQUEST_CREATED',
        targetMachineIds: [machine.id],
        payload: req,
      });
      setHelpSentNotice('Đã gửi yêu cầu trợ giúp tới máy chủ Giáo viên.');
    },
  };

  return { viewModel, actions } satisfies UiModuleAdapter<typeof viewModel, typeof actions>;
}
