import React, { useState } from 'react';
import {
  Armchair,
  Cast,
  ChevronDown,
  ChevronUp,
  FileText,
  Gamepad2,
  HelpCircle,
  Lock,
  Monitor,
  Presentation,
  Send,
  ShieldAlert,
} from 'lucide-react';
import { useClientAgentAdapter } from '../../domain-logic/client-agent/useClientAgentLogic';
import { ActionButton } from '../components/ActionButton';
import { useUiTheme } from '../themes/ThemeContext';

export const ClientAgentView: React.FC = () => {
  const { viewModel, actions } = useClientAgentAdapter();
  const { cardPadding, sectionGap } = useUiTheme();
  const [helpText, setHelpText] = useState('');

  const {
    machines,
    machine,
    seatingDisplayPackage,
    seatingStudents,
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
    puzzlePieces,
    puzzleTitle,
    puzzleScoreNotice,
  } = viewModel;

  const [pendingSeatPick, setPendingSeatPick] = useState<{
    seatNumber: number;
    studentId: string;
  }>({ seatNumber: 1, studentId: '' });

  const handleSendHelp = (e: React.FormEvent) => {
    e.preventDefault();
    if (!helpText.trim()) return;
    actions.sendHelpRequest(helpText);
    setHelpText('');
  };

  const isBlackScreen =
    seatingDisplayPackage?.lockState.blackScreen ||
    quickControlState?.blackScreen ||
    machine?.controlState === 'screen_blanked';
  const isLockedScreen =
    seatingDisplayPackage?.lockState.screenLocked ||
    quickControlState?.screenLocked ||
    machine?.controlState === 'locked';
  const isInputLocked = Boolean(
    seatingDisplayPackage?.lockState.inputLocked || quickControlState?.inputLocked
  );
  const isConnectedToServer = seatingDisplayPackage
    ? seatingDisplayPackage.isConnectedToServer
    : machine?.powerState === 'online';
  const displayMachineName =
    seatingDisplayPackage?.machineName ?? machine?.code ?? 'Chưa gắn máy';
  const displayClassName =
    seatingDisplayPackage?.className ?? activeClass?.name ?? 'Chưa chọn lớp';
  const displayStudentNames =
    seatingDisplayPackage && seatingDisplayPackage.assignedSeats.length > 0
      ? seatingDisplayPackage.assignedSeats.map((s) => s.studentName).join(', ')
      : primaryStudent?.fullName ?? 'Chưa chọn chỗ';
  const isMuted = quickControlState?.muted ?? machine?.muted ?? false;

  return (
    <div className={sectionGap}>
      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <div className="font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <Monitor className="h-4 w-4 text-blue-600 dark:text-blue-400" />
            Khung giả lập Máy con (Client Agent Preview)
          </div>
          <select
            value={machine?.id ?? ''}
            onChange={(e) => actions.selectMachine(e.target.value)}
            className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 font-mono font-medium"
          >
            {machines.map((m) => (
              <option key={m.id} value={m.id}>
                {m.code} ({m.ipAddress})
              </option>
            ))}
          </select>
        </div>

        <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
          <input
            type="checkbox"
            checked={overlayVisible}
            onChange={(e) => actions.setOverlayVisible(e.target.checked)}
            className="h-4 w-4 rounded border-slate-300 text-blue-600"
          />
          Hiển thị lớp phủ trạng thái máy con
        </label>
      </div>

      <div className="relative rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-900/60 min-h-[540px] p-5 flex flex-col justify-between overflow-hidden">
        {overlayVisible && (
          <div className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white/95 dark:bg-slate-900/95 backdrop-blur px-4 py-2.5 shadow-sm flex flex-wrap items-center justify-between gap-3 mb-4">
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
                {displayMachineName}
              </span>
              <span aria-hidden="true">·</span>
              <span
                className={
                  isConnectedToServer
                    ? 'text-emerald-700 dark:text-emerald-400 font-medium'
                    : 'text-red-700 dark:text-red-400 font-medium'
                }
              >
                {isConnectedToServer
                  ? 'Đã kết nối với máy chủ'
                  : 'Chưa kết nối với máy chủ'}
              </span>
              {!overlayMinimized && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-slate-700 dark:text-slate-300">
                    HS: <strong>{displayStudentNames}</strong>
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="text-slate-600 dark:text-slate-400">
                    Lớp {displayClassName}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono text-slate-600 dark:text-slate-300">
                    {isMuted
                      ? 'Âm lượng: 0% (Đã tắt tiếng)'
                      : `Âm lượng: ${quickControlState?.volumeLevel ?? 75}%`}
                  </span>
                  <span aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={() => actions.setActiveMode('files')}
                    className="text-blue-700 dark:text-blue-400 font-medium hover:underline"
                  >
                    Tệp nhận ({receivedFiles.length})
                  </button>
                </>
              )}
            </div>

            <button
              type="button"
              onClick={() => actions.setOverlayMinimized(!overlayMinimized)}
              className="inline-flex items-center gap-1 rounded border border-slate-200 dark:border-slate-700 px-2 py-1 text-[11px] text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              {overlayMinimized ? (
                <>
                  <ChevronDown className="h-3 w-3" /> Mở rộng
                </>
              ) : (
                <>
                  <ChevronUp className="h-3 w-3" /> Thu gọn
                </>
              )}
            </button>
          </div>
        )}

        {isBlackScreen ? (
          <div className="flex-1 rounded-lg bg-black text-white flex flex-col items-center justify-center p-8 text-center space-y-3">
            <Monitor className="h-10 w-10 text-slate-500" />
            <h2 className="text-lg font-semibold">
              Màn hình đang được Giáo viên che tạm thời
            </h2>
            <p className="text-xs text-slate-400 max-w-md">
              Lớp phủ màn hình đen đang bật trên {machine?.code}. Bấm lại nút Che màn
              trên máy chủ để khôi phục hiển thị.
            </p>
          </div>
        ) : isLockedScreen ? (
          <div className="flex-1 rounded-lg bg-slate-950 text-white flex flex-col items-center justify-center p-8 text-center space-y-3">
            <div className="h-12 w-12 rounded-full bg-amber-500/20 border border-amber-400/50 flex items-center justify-center">
              <Lock className="h-6 w-6 text-amber-400" />
            </div>
            <h2 className="text-lg font-semibold">
              Máy trạm đang bị khóa bởi Giáo viên
            </h2>
            <p className="text-xs text-slate-100 bg-slate-900 border border-slate-700 rounded-md px-4 py-2.5 max-w-md">
              &ldquo;
              {quickControlState?.lockMessage ??
                'Máy của bạn đang bị giáo viên khóa, bạn hãy chú ý nghe giảng'}
              &rdquo;
            </p>
            {isInputLocked && (
              <div className="text-xs text-amber-300">
                Bàn phím và chuột cũng đang bị vô hiệu hóa.
              </div>
            )}
          </div>
        ) : isReceivingBroadcast ? (
          <div className="flex-1 rounded-lg bg-blue-950 text-white flex flex-col items-center justify-center p-8 text-center space-y-3">
            <Cast className="h-10 w-10 text-blue-300" />
            <h2 className="text-lg font-semibold">
              Đang trình chiếu trực tiếp: {broadcastConfig.sourceLabel}
            </h2>
            <p className="text-xs text-blue-200">
              Luồng {broadcastConfig.fps} FPS · Chất lượng{' '}
              {broadcastConfig.quality.toUpperCase()} · Dọn ứng dụng:{' '}
              {broadcastConfig.cleanupMode}
            </p>
          </div>
        ) : (
          <div className="flex-1 space-y-4">
            {isInputLocked && (
              <div className="rounded-md border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/60 px-4 py-2.5 text-xs text-amber-900 dark:text-amber-200 font-medium">
                Bàn phím và chuột đang bị giáo viên khóa — các thao tác nhập liệu tạm
                thời bị vô hiệu hóa.
              </div>
            )}

            {quickControlState && (
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="text-slate-700 dark:text-slate-200">
                  <span className="font-semibold">Ứng dụng / Web đang mở: </span>
                  {quickControlState.openApps.length > 0
                    ? quickControlState.openApps.join(', ')
                    : 'Desktop đã trống'}
                </div>
                {quickControlState.lastCleanupResult && (
                  <span className="text-[11px] text-emerald-700 dark:text-emerald-400">
                    Đã dọn {quickControlState.lastCleanupResult.closedCount} ứng
                    dụng lúc{' '}
                    {new Date(
                      quickControlState.lastCleanupResult.cleanedAt
                    ).toLocaleTimeString('vi-VN')}
                  </span>
                )}
              </div>
            )}
            <div className="flex flex-wrap items-center gap-2">
              {(
                [
                  ['seat', 'Chọn chỗ ngồi', Armchair],
                  ['lesson', 'Bài giảng tương tác', Presentation],
                  ['quiz', 'Phòng thi trắc nghiệm', FileText],
                  ['jigsaw', 'Trò chơi ghép hình', Gamepad2],
                  ['files', 'Tệp nhận & Nộp bài', Send],
                ] as const
              ).map(([mode, label, Icon]) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => actions.setActiveMode(mode)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium ${
                    activeMode === mode
                      ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                      : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {label}
                </button>
              ))}
            </div>

            {activeMode === 'seat' && machine && (
              <div
                className={`rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 ${cardPadding} space-y-4`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Thông tin chỗ ngồi trên máy {displayMachineName} · Lớp {displayClassName}
                  </h3>
                  <span className="text-xs text-slate-500 dark:text-slate-400">
                    {seatingDisplayPackage?.selfSelectRequested
                      ? 'Máy chủ đang yêu cầu học sinh tự chọn & xác nhận'
                      : 'Đồng bộ từ sơ đồ phòng máy'}
                  </span>
                </div>

                {seatingDisplayPackage && seatingDisplayPackage.serverMessages.length > 0 && (
                  <div className="rounded border border-blue-200 dark:border-blue-900 bg-blue-50/70 dark:bg-blue-950/30 p-3 space-y-1 text-xs">
                    <div className="font-semibold text-blue-900 dark:text-blue-200">
                      Thông báo mới từ máy chủ:
                    </div>
                    <div className="text-blue-800 dark:text-blue-300">
                      {seatingDisplayPackage.serverMessages[0].text}
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {Array.from(
                    { length: seatingDisplayPackage?.seatCount ?? machine.seatCount },
                    (_, i) => i + 1
                  ).map((seatNum) => {
                    const assignedFromSeating = seatingDisplayPackage?.assignedSeats.find(
                      (s) => s.seatIndex === seatNum
                    );
                    const assignedLegacy = machineSeats.find(
                      (s) => s.seatNumber === seatNum
                    );
                    const currentStudentId =
                      assignedFromSeating?.studentId ?? assignedLegacy?.studentId ?? '';
                    const rosterList =
                      seatingStudents.length > 0
                        ? seatingStudents.map((s) => ({
                            id: s.studentId,
                            fullName: s.fullName,
                            studentCode: s.studentCode,
                          }))
                        : classStudents;

                    return (
                      <div
                        key={seatNum}
                        className="rounded border border-slate-200 dark:border-slate-700 p-3 text-xs space-y-2"
                      >
                        <div className="flex items-center justify-between font-mono font-semibold text-slate-700 dark:text-slate-300">
                          <span>Ghế số {seatNum}</span>
                          {assignedFromSeating && (
                            <span className="text-[11px] font-sans font-normal text-emerald-700 dark:text-emerald-400">
                              {assignedFromSeating.studentName}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5">
                          <select
                            value={
                              pendingSeatPick.seatNumber === seatNum &&
                              pendingSeatPick.studentId
                                ? pendingSeatPick.studentId
                                : currentStudentId
                            }
                            onChange={(e) =>
                              setPendingSeatPick({
                                seatNumber: seatNum,
                                studentId: e.target.value,
                              })
                            }
                            className="flex-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5"
                          >
                            <option value="">-- Chọn tên của em --</option>
                            {rosterList.map((st) => (
                              <option key={st.id} value={st.id}>
                                {st.fullName} ({st.studentCode})
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            onClick={() => {
                              const chosenId =
                                (pendingSeatPick.seatNumber === seatNum
                                  ? pendingSeatPick.studentId
                                  : '') || currentStudentId;
                              if (chosenId) actions.pickSeat(seatNum, chosenId);
                            }}
                            className="rounded bg-blue-700 hover:bg-blue-800 px-2.5 py-1.5 text-xs font-semibold text-white whitespace-nowrap shrink-0"
                          >
                            Xác nhận
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {seatConfirmFeedback && (
                  <div
                    className={`rounded border px-3 py-2 text-xs ${
                      seatConfirmFeedback.ok
                        ? 'border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-200'
                        : 'border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/50 text-red-700 dark:text-red-300'
                    }`}
                  >
                    {seatConfirmFeedback.message}
                  </div>
                )}
              </div>
            )}

            {activeMode === 'lesson' && (
              <div
                className={`rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 ${cardPadding} space-y-4`}
              >
                <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                  <span>
                    {lessonState.isPresenting
                      ? 'Đang chiếu đồng bộ từ Giáo viên'
                      : 'Xem trước bài giảng'}
                  </span>
                  <span className="font-mono">
                    Slide {lessonState.activeSlideIndex + 1}/{lessonState.slides.length}
                  </span>
                </div>
                {lessonState.slides[lessonState.activeSlideIndex] && (
                  <div className="space-y-3">
                    <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                      {lessonState.slides[lessonState.activeSlideIndex].title}
                    </h3>
                    <p className="text-xs text-slate-600 dark:text-slate-300">
                      {lessonState.slides[lessonState.activeSlideIndex].content}
                    </p>
                    {lessonState.slides[lessonState.activeSlideIndex].question && (
                      <div className="rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 p-4 space-y-2">
                        <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                          {
                            lessonState.slides[lessonState.activeSlideIndex].question!
                              .prompt
                          }
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          {lessonState.slides[
                            lessonState.activeSlideIndex
                          ].question!.options.map((opt, idx) => (
                            <button
                              key={opt}
                              type="button"
                              onClick={() => actions.submitSlideAnswer(idx)}
                              className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-left text-xs hover:bg-blue-50 dark:hover:bg-blue-950/40"
                            >
                              {String.fromCharCode(65 + idx)}. {opt}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                    <div className="flex items-center gap-2 pt-1 text-xs">
                      <span className="text-slate-500 dark:text-slate-400">
                        Gửi cảm xúc:
                      </span>
                      {['Hiểu bài', 'Thích thú', 'Cần giảng lại'].map((react) => (
                        <button
                          key={react}
                          type="button"
                          onClick={() => actions.sendReaction(react)}
                          className="rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1 hover:bg-slate-100 dark:hover:bg-slate-700"
                        >
                          {react}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {activeMode === 'quiz' && (
              <div
                className={`rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 ${cardPadding} space-y-4`}
              >
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {quizState.examTitle}
                  </h3>
                  <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                    {quizState.examRoomOpen ? 'Phòng thi đang mở' : 'Chế độ làm thử'}
                  </span>
                </div>
                <div className="space-y-3">
                  {quizState.questions.map((q, qIdx) => (
                    <div
                      key={q.id}
                      className="rounded border border-slate-200 dark:border-slate-700 p-3 text-xs space-y-2"
                    >
                      <div className="font-medium text-slate-900 dark:text-slate-100">
                        Câu {qIdx + 1}: {q.prompt}
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                        {q.options.map((opt, oIdx) => (
                          <label
                            key={opt}
                            className="flex items-center gap-2 cursor-pointer rounded px-2 py-1 hover:bg-slate-50 dark:hover:bg-slate-800"
                          >
                            <input
                              type="radio"
                              name={`q_${q.id}`}
                              checked={quizAnswers[qIdx] === oIdx}
                              onChange={() => actions.selectQuizAnswer(qIdx, oIdx)}
                            />
                            <span>{opt}</span>
                          </label>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
                {quizScoreNotice && (
                  <div className="rounded border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/50 px-3 py-2 text-xs text-emerald-800 dark:text-emerald-200">
                    {quizScoreNotice}
                  </div>
                )}
                <ActionButton variant="primary" onClick={actions.submitQuiz}>
                  Nộp bài kiểm tra
                </ActionButton>
              </div>
            )}

            {activeMode === 'jigsaw' && (
              <div
                className={`rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 ${cardPadding} space-y-4`}
              >
                {hubState.emergencyStopped ? (
                  <div className="rounded border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 p-4 text-xs text-red-800 dark:text-red-200 flex items-center gap-2">
                    <ShieldAlert className="h-4 w-4 shrink-0" />
                    Trò chơi đã tạm dừng theo lệnh Dừng khẩn cấp từ Giáo viên.
                  </div>
                ) : (
                  <>
                    <div>
                      <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {puzzleTitle}
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Bấm vào mảnh ghép để xoay vị trí sắp xếp đúng thứ tự 1 → 4.
                      </p>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      {puzzleOrder.map((pieceId, idx) => {
                        const piece = puzzlePieces.find((p) => p.id === pieceId);
                        const isRightSpot = pieceId === idx + 1;
                        return (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => actions.swapPuzzlePiece(idx)}
                            className={`rounded-lg border p-4 text-left text-xs transition-colors ${
                              isRightSpot
                                ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-200'
                                : 'border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 text-slate-800 dark:text-slate-200'
                            }`}
                          >
                            <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                              Ô số {idx + 1} (Đang giữ mảnh #{pieceId})
                            </div>
                            <div className="mt-1 font-semibold">{piece?.label}</div>
                          </button>
                        );
                      })}
                    </div>
                    {puzzleScoreNotice && (
                      <div className="rounded border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/50 px-3 py-2 text-xs text-emerald-800 dark:text-emerald-200">
                        {puzzleScoreNotice}
                      </div>
                    )}
                    <ActionButton variant="primary" onClick={actions.submitPuzzle}>
                      Hoàn thành & Gửi điểm về Sổ điểm TT27
                    </ActionButton>
                  </>
                )}
              </div>
            )}

            {activeMode === 'files' && (
              <div
                className={`rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 ${cardPadding} space-y-3`}
              >
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Lối tắt tệp Giáo viên đã gửi tới {machine?.code}
                </h3>
                <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                  {receivedFiles.map((f) => (
                    <div key={f.id} className="py-2 flex items-center justify-between">
                      <div>
                        <div className="font-medium text-slate-900 dark:text-slate-100">
                          {f.jobName}
                        </div>
                        <div className="font-mono text-slate-500 dark:text-slate-400">
                          {f.targetPath}
                        </div>
                      </div>
                      <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                        Đã sẵn sàng
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        <form
          onSubmit={handleSendHelp}
          className="mt-4 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-3 flex flex-wrap items-center gap-2"
        >
          <HelpCircle className="h-4 w-4 text-blue-600 dark:text-blue-400 shrink-0" />
          <input
            type="text"
            value={helpText}
            onChange={(e) => setHelpText(e.target.value)}
            disabled={isInputLocked}
            placeholder={
              isInputLocked
                ? 'Bàn phím đang bị giáo viên khóa...'
                : 'Nhập câu hỏi cần cô/thầy hỗ trợ...'
            }
            className="flex-1 min-w-[200px] rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs disabled:opacity-50"
          />
          <ActionButton type="submit" variant="primary" disabled={isInputLocked}>
            Gửi yêu cầu trợ giúp
          </ActionButton>
          {helpSentNotice && (
            <span className="text-xs text-emerald-700 dark:text-emerald-400 w-full">
              {helpSentNotice}
            </span>
          )}
        </form>
      </div>
    </div>
  );
};
