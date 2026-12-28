import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  AppWindow,
  EyeOff,
  Globe,
  GlobeLock,
  Hand,
  Keyboard,
  Lock,
  MonitorOff,
  RotateCw,
  VolumeX,
  Wifi,
} from 'lucide-react';
import {
  MonitorGridSettings,
  MonitorMachineNode,
} from '../../logic/class-monitor/types';
import {
  computeFrameAspectRatio,
  describeImageSource,
  inspectBase64Payload,
  normalizeBase64ImageSrc,
} from '../../../network-connector/lan-bridge/protocol';

const loggedTileFrameDiag = new Set<string>();
const loggedTileErrorDiag = new Set<string>();

export interface ClassMonitorTileProps {
  machine: MonitorMachineNode;
  selected: boolean;
  isMarqueeHit: boolean;
  isPeeking: boolean;
  isHoverPreview?: boolean;
  hoverPreviewReceivedHd?: boolean;
  hoverPreviewUnsupported?: boolean;
  tileZoomPct: number;
  settings: MonitorGridSettings;
  onSelect: (machineId: string, ev: React.MouseEvent) => void;
  onDoubleClick: (machineId: string) => void;
  onContextMenu: (machine: MonitorMachineNode, ev: React.MouseEvent) => void;
  onPeekStart: (machineId: string) => void;
  onPeekEnd: (machineId: string) => void;
  onHoverStart?: (machineId: string) => void;
  onHoverEnd?: (machineId: string) => void;
  onRetryCommand?: (machineId: string) => void;
}

const LONG_PRESS_MS = 380;
const MOVE_CANCEL_PX = 6;

function formatTileBytes(bytes?: number): string {
  if (typeof bytes !== 'number' || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

const ClassMonitorTileInner: React.FC<ClassMonitorTileProps> = ({
  machine,
  selected,
  isMarqueeHit,
  isPeeking,
  isHoverPreview = false,
  hoverPreviewReceivedHd = false,
  hoverPreviewUnsupported = false,
  tileZoomPct,
  settings,
  onSelect,
  onDoubleClick,
  onContextMenu,
  onPeekStart,
  onPeekEnd,
  onHoverStart,
  onHoverEnd,
  onRetryCommand,
}) => {
  const tileRef = useRef<HTMLDivElement | null>(null);
  const pressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const startPosRef = useRef<{ x: number; y: number } | null>(null);
  const didPeekRef = useRef(false);
  const [imgLoadError, setImgLoadError] = useState(false);
  const [naturalSize, setNaturalSize] = useState<{
    clientId: string;
    width: number;
    height: number;
  } | null>(null);
  const [popoverStyle, setPopoverStyle] = useState<React.CSSProperties | null>(null);

  const clearPressTimer = () => {
    if (pressTimerRef.current) {
      clearTimeout(pressTimerRef.current);
      pressTimerRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      clearPressTimer();
    };
  }, []);

  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const [lastValidImage, setLastValidImage] = useState<{
    clientId: string;
    src: string;
  } | null>(null);
  const { topology, realtime } = machine;
  const { activeLocks, helpRequest, screenshotFrame, isOnline } = realtime;
  const clientKey = (realtime.clientId || topology.machineId).toLowerCase();
  const rawImageSrc = normalizeBase64ImageSrc(
    screenshotFrame.imageData || screenshotFrame.url,
    screenshotFrame.mimeType
  );

  useEffect(() => {
    if (!isOnline) {
      setLastValidImage((prev) => (prev?.clientId === clientKey ? null : prev));
      setNaturalSize((prev) => (prev?.clientId === clientKey ? null : prev));
      setFailedSrc(null);
      setImgLoadError(false);
    }
  }, [isOnline, clientKey]);

  const effectiveWidth =
    (naturalSize?.clientId === clientKey ? naturalSize.width : undefined) ??
    screenshotFrame.width;
  const effectiveHeight =
    (naturalSize?.clientId === clientKey ? naturalSize.height : undefined) ??
    screenshotFrame.height;
  const frameAspectRatio = computeFrameAspectRatio(effectiveWidth, effectiveHeight, '16 / 9');

  const lastValidForClient =
    isOnline && lastValidImage?.clientId === clientKey
      ? lastValidImage.src
      : undefined;
  const candidateSrc = rawImageSrc ?? lastValidForClient;
  const imageSrc =
    candidateSrc && candidateSrc !== failedSrc ? candidateSrc : lastValidForClient;

  useEffect(() => {
    if (!isOnline || !candidateSrc) return;
    if (!loggedTileFrameDiag.has(clientKey)) {
      loggedTileFrameDiag.add(clientKey);
      const desc = describeImageSource(candidateSrc);
      const insp = inspectBase64Payload(
        screenshotFrame.imageData || screenshotFrame.url || candidateSrc
      );
      console.info('[ClassMonitorTile] first frame src', {
        clientId: realtime.clientId || topology.machineId,
        typeofImageSrc: desc.typeofImageSrc,
        startsWithData: desc.startsWithData,
        rawLen: insp.rawLen,
        cleanLen: insp.cleanLen,
        endsWith20Chars: insp.endsWith20Chars,
        hasWhitespace: insp.hasWhitespace,
        isValidBase64Chars: insp.isValidBase64Chars,
        isTruncated: insp.isTruncated,
        mod4: insp.mod4,
        first30Chars: desc.first30Chars,
        lastValidImageLength: lastValidForClient?.length ?? 0,
      });
    }
  }, [
    isOnline,
    candidateSrc,
    clientKey,
    realtime.clientId,
    topology.machineId,
    lastValidForClient?.length,
    screenshotFrame.imageData,
    screenshotFrame.url,
  ]);

  useEffect(() => {
    if (imageSrc && imageSrc !== failedSrc) {
      setImgLoadError(false);
    }
  }, [imageSrc, failedSrc]);

  const hasLiveImage = isOnline && Boolean(imageSrc) && !imgLoadError;
  const framesRxCount = screenshotFrame.framesRxCount ?? 0;
  const lastFrameBytes = screenshotFrame.lastFrameBytes ?? 0;
  const bytesRx = screenshotFrame.bytesRx ?? lastFrameBytes;
  const lastFrameAt = screenshotFrame.lastFrameAt ?? screenshotFrame.capturedAt;
  const cap = realtime.captureInterval;
  const effectiveIntervalMs = cap?.effectiveIntervalMs;
  const intervalLabel = cap
    ? cap.effectiveIntervalMs <= 0
      ? 'Tạm dừng'
      : cap.effectiveIntervalMs < 1000
      ? `${cap.effectiveIntervalMs}ms`
      : `${(cap.effectiveIntervalMs / 1000).toFixed(cap.effectiveIntervalMs % 1000 === 0 ? 0 : 1)}s`
    : '1s';
  const srcDesc = describeImageSource(candidateSrc);
  const diagTitle = `framesRxCount=${framesRxCount}, bytesRx=${bytesRx}, lastFrameBytes=${lastFrameBytes}, srcLen=${srcDesc.length}, first30="${srcDesc.first30Chars}"${
    lastFrameAt ? `, lastFrameAt=${lastFrameAt}` : ''
  }`;
  const waitingReason = imgLoadError
    ? `Lỗi ảnh frame (${formatTileBytes(lastFrameBytes)} · ${srcDesc.first30Chars || 'empty'})`
    : screenshotFrame.lastFrameError
    ? `Frame lỗi: ${screenshotFrame.lastFrameError}`
    : cap?.unsupportedNotice
    ? 'Chưa hỗ trợ lệnh stream'
    : cap && cap.effectiveIntervalMs <= 0
    ? 'Luồng ảnh đang tạm dừng'
    : framesRxCount === 0
    ? `Đang chờ frame đầu (${intervalLabel})...`
    : `Frame chưa có ảnh (${framesRxCount} rx)`;
  const hasPendingHelp = helpRequest.hasHelp && helpRequest.helpStatus === 'pending';
  const isLocked = activeLocks.screenLocked;
  const isCurtained = activeLocks.screenCurtained;
  const isInputLocked = activeLocks.inputLocked;
  const isNetBlocked = activeLocks.internetBlocked;
  const isMuted = activeLocks.muted;
  const isIdentifying = Boolean(
    machine.identifyingUntil && machine.identifyingUntil > Date.now()
  );
  const isHoverPopoverVisible =
    isHoverPreview && isOnline && hasLiveImage && !isPeeking && !isIdentifying;

  useEffect(() => {
    if (!isHoverPopoverVisible || !tileRef.current) {
      setPopoverStyle(null);
      return;
    }
    const rect = tileRef.current.getBoundingClientRect();
    const ratioNum =
      effectiveWidth && effectiveHeight && effectiveHeight > 0
        ? Math.min(2.6, Math.max(0.6, effectiveWidth / effectiveHeight))
        : 16 / 9;
    const targetW = Math.min(440, Math.max(320, Math.round(rect.width * 1.65)), window.innerWidth - 24);
    const estH = Math.round(targetW / ratioNum) + 34;
    const left = Math.max(
      12,
      Math.min(window.innerWidth - targetW - 12, Math.round(rect.left + rect.width / 2 - targetW / 2))
    );
    const canPlaceAbove = rect.top - estH - 10 >= 8;
    const top = canPlaceAbove
      ? Math.round(rect.top - estH - 10)
      : Math.min(window.innerHeight - estH - 12, Math.max(8, Math.round(rect.bottom + 10)));
    setPopoverStyle({ width: targetW, left, top });
  }, [isHoverPopoverVisible, effectiveWidth, effectiveHeight]);
  const ackError =
    realtime.lastCommandAck?.status === 'error' ? realtime.lastCommandAck : null;

  // Chỉ hiện tên học sinh và thông số mạng/âm thanh khi kéo zoom lớn (>= 105%)
  const showDetails = tileZoomPct >= 105;
  const showStudents = showDetails && settings.showStudentNames;
  const showNetAudio = showDetails && settings.showNetworkIndicators;

  // TUYỆT ĐỐI KHÔNG hiển thị số ghế ở giao diện giám sát máy con / học sinh
  const studentNames = topology.seats
    .map((s) => s.student?.studentName)
    .filter((name): name is string => Boolean(name));

  const handlePointerDown = (ev: React.PointerEvent<HTMLDivElement>) => {
    if (ev.button !== 0) return;
    didPeekRef.current = false;
    startPosRef.current = { x: ev.clientX, y: ev.clientY };
    clearPressTimer();
    pressTimerRef.current = setTimeout(() => {
      didPeekRef.current = true;
      onPeekStart(topology.machineId);
    }, LONG_PRESS_MS);
  };

  const handlePointerMove = (ev: React.PointerEvent<HTMLDivElement>) => {
    if (!startPosRef.current || !pressTimerRef.current) return;
    const dx = Math.abs(ev.clientX - startPosRef.current.x);
    const dy = Math.abs(ev.clientY - startPosRef.current.y);
    if (dx > MOVE_CANCEL_PX || dy > MOVE_CANCEL_PX) {
      clearPressTimer();
    }
  };

  const handlePointerFinish = () => {
    clearPressTimer();
    startPosRef.current = null;
    if (isPeeking) {
      onPeekEnd(topology.machineId);
    }
  };

  const handleClick = (ev: React.MouseEvent<HTMLDivElement>) => {
    ev.stopPropagation();
    if (didPeekRef.current) {
      didPeekRef.current = false;
      return;
    }
    onSelect(topology.machineId, ev);
  };

  const handleDoubleClick = (ev: React.MouseEvent<HTMLDivElement>) => {
    ev.stopPropagation();
    clearPressTimer();
    if (isPeeking) onPeekEnd(topology.machineId);
    onDoubleClick(topology.machineId);
  };

  const handleContextMenu = (ev: React.MouseEvent<HTMLDivElement>) => {
    ev.preventDefault();
    ev.stopPropagation();
    clearPressTimer();
    if (isPeeking) onPeekEnd(topology.machineId);
    onContextMenu(machine, ev);
  };

  const borderClass =
    selected || isMarqueeHit
      ? 'border-sky-600 ring-2 ring-sky-500/35 dark:border-sky-400'
      : hasPendingHelp
      ? 'border-amber-500/80'
      : isOnline
      ? 'border-slate-200 hover:border-slate-300 dark:border-slate-700/80 dark:hover:border-slate-600'
      : 'border-slate-200/70 opacity-75 hover:opacity-100 dark:border-slate-800';

  const peekClass = isPeeking
    ? 'z-40 scale-[1.4] shadow-2xl ring-2 ring-sky-500/50'
    : 'z-0 scale-100 shadow-xs';

  const activeAppLabel = screenshotFrame.windowTitle || screenshotFrame.activeApp || 'Màn hình nền';
  const isWebActive = /chrome|edge|firefox|cốc cốc|coc coc|safari|opera|http:\/\/|https:\/\/|olm\.vn|browser/i.test(
    activeAppLabel
  );

  const hoverRingClass =
    isHoverPreview && isOnline && !selected && !isMarqueeHit
      ? 'z-20 border-sky-500 ring-2 ring-sky-400/45 shadow-lg'
      : '';
  const hoverStatusLabel =
    hoverPreviewUnsupported || cap?.unsupportedNotice
      ? 'HD hover · cũ'
      : hoverPreviewReceivedHd
      ? effectiveWidth && effectiveHeight
        ? `HD hover · ${effectiveWidth}×${effectiveHeight}`
        : 'HD hover'
      : 'Đang tải ảnh nét...';

  return (
    <div
      ref={tileRef}
      data-machine-tile="true"
      data-machine-id={topology.machineId}
      onMouseEnter={() => {
        if (isOnline && !isPeeking) onHoverStart?.(topology.machineId);
      }}
      onMouseLeave={() => {
        onHoverEnd?.(topology.machineId);
      }}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerFinish}
      onPointerLeave={handlePointerFinish}
      onPointerCancel={handlePointerFinish}
      onClick={handleClick}
      onDoubleClick={handleDoubleClick}
      onContextMenu={handleContextMenu}
      className={`group relative select-none rounded-lg border bg-white transition-[transform,box-shadow,border-color] duration-150 dark:bg-slate-900 ${borderClass} ${hoverRingClass} ${peekClass}`}
      style={{ transformOrigin: 'center center' }}
    >
      {/* Vùng ảnh xem trước theo đúng tỷ lệ thực của frame (fallback 16:9) */}
      <div
        className="relative w-full overflow-hidden rounded-t-[7px] bg-slate-950"
        style={{ aspectRatio: frameAspectRatio }}
      >
        {isOnline ? (
          hasLiveImage ? (
            <img
              src={imageSrc}
              alt={topology.machineName}
              draggable={false}
              onLoad={(ev) => {
                if (imageSrc) {
                  setLastValidImage({ clientId: clientKey, src: imageSrc });
                  setFailedSrc(null);
                  setImgLoadError(false);
                }
                const nw = ev.currentTarget.naturalWidth;
                const nh = ev.currentTarget.naturalHeight;
                if (nw >= 16 && nh >= 16) {
                  setNaturalSize((prev) =>
                    prev && prev.clientId === clientKey && prev.width === nw && prev.height === nh
                      ? prev
                      : { clientId: clientKey, width: nw, height: nh }
                  );
                }
              }}
              onError={() => {
                if (imageSrc) setFailedSrc(imageSrc);
                if (!lastValidForClient) setImgLoadError(true);
                if (!loggedTileErrorDiag.has(clientKey)) {
                  loggedTileErrorDiag.add(clientKey);
                  const srcStr = typeof imageSrc === 'string' ? imageSrc : '';
                  console.warn('[ClassMonitorTile] img decode error', {
                    clientId: realtime.clientId || topology.machineId,
                    length: srcStr.length,
                    srcHead60: srcStr.slice(0, 60),
                    srcTail30: srcStr.slice(-30),
                    lastValidImageLength: lastValidForClient?.length ?? 0,
                    lastFrameBytes,
                  });
                }
              }}
              className="h-full w-full object-contain"
            />
          ) : (
            <div className="flex h-full w-full flex-col justify-between bg-gradient-to-br from-slate-800 via-slate-900 to-slate-950 p-2.5 text-slate-300">
              <div className="flex items-center justify-between gap-1.5 opacity-80">
                <div className="flex items-center gap-1.5 opacity-60">
                  <span className="h-1.5 w-1.5 rounded-full bg-slate-500" />
                  <span className="h-1.5 w-1.5 rounded-full bg-slate-500" />
                  <span className="h-1.5 w-1.5 rounded-full bg-slate-500" />
                </div>
                <span
                  title={diagTitle}
                  className="font-mono text-[10px] text-slate-400"
                >
                  {intervalLabel} · RX {framesRxCount}
                </span>
              </div>
              <div className="flex flex-1 flex-col items-center justify-center gap-1 text-center opacity-85">
                <AppWindow className="h-5 w-5 text-sky-400/80" />
                <span className="max-w-full truncate px-2 text-[11px] font-medium text-slate-200">
                  {activeAppLabel}
                </span>
                <span
                  title={diagTitle}
                  className="max-w-full truncate px-2 text-[10px] text-amber-300/90"
                >
                  {waitingReason}
                </span>
              </div>
            </div>
          )
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center gap-1 bg-slate-100 text-slate-400 dark:bg-slate-950 dark:text-slate-600">
            <MonitorOff className="h-6 w-6" />
            <span className="text-[11px] font-medium">Ngoại tuyến</span>
          </div>
        )}

        {/* Lớp che màn hình đen / khóa máy */}
        {isOnline && isCurtained && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 bg-slate-950/92 text-slate-200">
            <EyeOff className="h-5 w-5" />
            <span className="text-[10px] font-medium uppercase tracking-wider">Đang che màn</span>
          </div>
        )}

        {isOnline && isLocked && !isCurtained && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 bg-slate-950/75 text-amber-200 backdrop-blur-[1px]">
            <Lock className="h-5 w-5" />
            <span className="text-[10px] font-medium uppercase tracking-wider">Đã khóa</span>
          </div>
        )}

        {/* Đang nhận diện máy */}
        {isIdentifying && (
          <div className="absolute inset-0 flex items-center justify-center bg-sky-600/85 text-white">
            <span className="font-mono text-2xl font-bold tracking-tight">
              {topology.machineName}
            </span>
          </div>
        )}

        {/* Huy hiệu góc trên — CHỈ hiển thị khi trạng thái đang bật */}
        {isOnline &&
          (hasPendingHelp || isWebActive || isLocked || isInputLocked || isNetBlocked || isMuted) && (
            <div className="pointer-events-none absolute top-1.5 right-1.5 left-1.5 flex items-center justify-between gap-1">
              <div className="flex items-center gap-1">
                {isWebActive && !isNetBlocked && (
                  <span
                    title={`Đang mở trình duyệt: ${activeAppLabel}`}
                    className="inline-flex items-center gap-0.5 rounded bg-slate-900/80 px-1 py-0.5 text-[10px] font-medium text-sky-300"
                  >
                    <Globe className="h-3 w-3" />
                    {!settings.compactBadges && 'Web'}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1">
                {isNetBlocked && (
                  <span
                    title="Đã chặn Internet (vẫn giữ LAN)"
                    className="inline-flex items-center gap-0.5 rounded bg-slate-900/80 px-1 py-0.5 text-[10px] font-medium text-rose-300"
                  >
                    <GlobeLock className="h-3 w-3" />
                    {!settings.compactBadges && 'Net'}
                  </span>
                )}
                {isInputLocked && (
                  <span
                    title="Đã khóa chuột & bàn phím"
                    className="inline-flex items-center rounded bg-slate-900/80 p-0.5 text-amber-300"
                  >
                    <Keyboard className="h-3 w-3" />
                  </span>
                )}
                {isMuted && (
                  <span
                    title="Đã tắt tiếng"
                    className="inline-flex items-center rounded bg-slate-900/80 p-0.5 text-slate-300"
                  >
                    <VolumeX className="h-3 w-3" />
                  </span>
                )}
                {hasPendingHelp && (
                  <span
                    title={helpRequest.helpMessage || 'Học sinh đang giơ tay cần hỗ trợ'}
                    aria-label="Yêu cầu trợ giúp đang chờ"
                    className="inline-flex items-center justify-center rounded-full border border-amber-300/90 bg-slate-950/85 p-1 text-amber-300 shadow-sm ring-1 ring-amber-400/50 animate-pulse"
                  >
                    <Hand className="h-3.5 w-3.5" />
                  </span>
                )}
              </div>
            </div>
          )}

        {/* Thanh mờ đáy trong khung hình: ứng dụng / cửa sổ đang mở + badge LIVE */}
        {isOnline && (settings.showAppBar || hasLiveImage) && (
          <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-between gap-1.5 bg-gradient-to-t from-slate-950/85 via-slate-950/60 to-transparent px-2 pt-3 pb-1.5 text-white">
            {settings.showAppBar ? (
              <div className="flex min-w-0 items-center gap-1.5">
                <AppWindow className="h-3 w-3 shrink-0 text-sky-300" />
                <span className="truncate text-[11px] font-medium leading-none">
                  {activeAppLabel}
                </span>
              </div>
            ) : (
              <span />
            )}
            {isHoverPreview && hasLiveImage ? (
              <span
                title={diagTitle}
                className="inline-flex shrink-0 items-center gap-1 rounded bg-sky-600/95 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-white shadow-sm"
              >
                <span className="h-1.5 w-1.5 rounded-full bg-sky-200" />
                {hoverStatusLabel}
              </span>
            ) : hasLiveImage ? (
              <span
                title={diagTitle}
                className="inline-flex shrink-0 items-center gap-1 rounded bg-slate-950/85 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-emerald-300"
              >
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                LIVE · {typeof effectiveIntervalMs === 'number' ? intervalLabel : 'Auto'}
              </span>
            ) : null}
          </div>
        )}
      </div>

      {/* Chân thẻ 1 dòng gọn */}
      <div className="flex items-center justify-between gap-2 px-2 py-1.5">
        <div className="flex min-w-0 items-center gap-1.5">
          <span
            className={`h-2 w-2 shrink-0 rounded-full ${
              isOnline ? 'bg-emerald-500' : 'bg-slate-400 dark:bg-slate-600'
            }`}
          />
          <span className="truncate font-medium text-[12px] text-slate-900 dark:text-slate-100">
            {topology.machineName}
          </span>
          {machine.nameChangedWarning && (
            <span
              title={`Đã đổi tên hiển thị (trước đó: ${machine.previousMachineName || 'không rõ'})`}
              className="shrink-0 text-amber-500"
            >
              <AlertTriangle className="h-3 w-3" />
            </span>
          )}
          {ackError && (
            <span
              title={`Lỗi phản hồi lệnh: ${ackError.detail || 'Máy con báo lỗi'}`}
              className="inline-flex shrink-0 items-center gap-0.5 text-rose-600 dark:text-rose-400"
            >
              <AlertCircle className="h-3 w-3" />
              {onRetryCommand && ackError.commandType && (
                <button
                  type="button"
                  title="Gửi lại lệnh vừa lỗi"
                  onClick={(ev) => {
                    ev.stopPropagation();
                    onRetryCommand(topology.machineId);
                  }}
                  className="rounded p-0.5 text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/60"
                >
                  <RotateCw className="h-2.5 w-2.5" />
                </button>
              )}
            </span>
          )}
          {realtime.captureInterval?.unsupportedNotice && (
            <span
              title={realtime.captureInterval.unsupportedNotice}
              className="shrink-0 text-amber-500"
            >
              <AlertTriangle className="h-3 w-3" />
            </span>
          )}
          {showStudents && studentNames.length > 0 && (
            <span className="truncate text-[11px] text-slate-500 dark:text-slate-400">
              · {studentNames.join(', ')}
            </span>
          )}
        </div>

        {showNetAudio && isOnline && (() => {
          const capTitle = cap
            ? `Chu kỳ ảnh: ${intervalLabel} · ${diagTitle}`
            : `Độ trễ: ${topology.latencyMs}ms · ${diagTitle}`;
          return (
            <div
              title={capTitle}
              className="flex shrink-0 items-center gap-1.5 text-[10px] font-mono text-slate-500 dark:text-slate-400"
            >
              <span className="text-[10px] text-slate-400 dark:text-slate-500">
                {intervalLabel} · #{framesRxCount}
              </span>
              <span className="inline-flex items-center gap-0.5">
                <Wifi className="h-2.5 w-2.5 text-emerald-600 dark:text-emerald-400" />
                {topology.latencyMs}ms
              </span>
            </div>
          );
        })()}
      </div>
      {/* Popover xem trước Hover-Boost (pointer-events-none, KHÔNG mở modal) */}
      {isHoverPopoverVisible && popoverStyle && imageSrc && (
        <div
          className="pointer-events-none fixed z-50 overflow-hidden rounded-lg border border-sky-500/70 bg-slate-950 shadow-2xl"
          style={popoverStyle}
        >
          <div className="flex items-center justify-between gap-2 border-b border-slate-800 bg-slate-900 px-2.5 py-1.5 text-[11px] text-white">
            <span className="truncate font-semibold">{topology.machineName}</span>
            <span
              className={`shrink-0 rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                hoverPreviewUnsupported || cap?.unsupportedNotice
                  ? 'bg-amber-500/20 text-amber-300'
                  : hoverPreviewReceivedHd
                  ? 'bg-sky-500/25 text-sky-200'
                  : 'bg-slate-800 text-slate-300'
              }`}
            >
              {hoverStatusLabel}
            </span>
          </div>
          <div className="w-full bg-slate-950" style={{ aspectRatio: frameAspectRatio }}>
            <img
              src={imageSrc}
              alt={topology.machineName}
              draggable={false}
              className="h-full w-full object-contain"
            />
          </div>
        </div>
      )}
    </div>
  );
};

export const ClassMonitorTile = React.memo(ClassMonitorTileInner, (prev, next) => {
  return (
    prev.machine === next.machine &&
    prev.selected === next.selected &&
    prev.isMarqueeHit === next.isMarqueeHit &&
    prev.isPeeking === next.isPeeking &&
    prev.isHoverPreview === next.isHoverPreview &&
    prev.hoverPreviewReceivedHd === next.hoverPreviewReceivedHd &&
    prev.hoverPreviewUnsupported === next.hoverPreviewUnsupported &&
    prev.tileZoomPct === next.tileZoomPct &&
    prev.settings === next.settings &&
    prev.onHoverStart === next.onHoverStart &&
    prev.onHoverEnd === next.onHoverEnd
  );
});
