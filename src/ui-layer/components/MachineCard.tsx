import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Hand, Monitor } from 'lucide-react';
import { MachineRow } from '../../core/types';
import {
  computeFrameAspectRatio,
  describeImageSource,
  inspectBase64Payload,
  normalizeBase64ImageSrc,
} from '../../network-connector/lan-bridge/protocol';
import { useUiTheme } from '../themes/ThemeContext';

const loggedMachineCardFrameDiag = new Set<string>();
const loggedMachineCardErrorDiag = new Set<string>();

export interface MachineLiveFrameView {
  imageData?: string;
  url?: string;
  mimeType?: string;
  width?: number;
  height?: number;
  activeApp?: string;
  capturedAt?: string;
  lastFrameAt?: string;
  framesRxCount?: number;
  bytesRx?: number;
  lastFrameBytes?: number;
  lastFrameError?: string;
}

interface MachineCardProps {
  machine: MachineRow;
  isSelected: boolean;
  occupantNames: string[];
  isOnline?: boolean;
  isSampleOffline?: boolean;
  isUnassignedSeat?: boolean;
  isHoverPreview?: boolean;
  hoverPreviewReceivedHd?: boolean;
  hoverPreviewUnsupported?: boolean;
  helpRequested?: boolean;
  helpMessage?: string;
  liveFrame?: MachineLiveFrameView;
  effectiveIntervalMs?: number;
  capturePaused?: boolean;
  captureLabel?: string;
  captureTitle?: string;
  unsupportedWarning?: string;
  campusBadge?: string;
  onToggle: (e?: React.MouseEvent<HTMLDivElement>) => void;
  onDoubleClick?: (e: React.MouseEvent<HTMLDivElement>) => void;
  onContextMenu?: (e: React.MouseEvent<HTMLDivElement>) => void;
  onHoverStart?: () => void;
  onHoverEnd?: () => void;
}

function formatFrameBytes(bytes?: number): string {
  if (typeof bytes !== 'number' || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatEffectiveInterval(ms?: number, paused?: boolean, fallback?: string): string {
  if (paused || (typeof ms === 'number' && ms <= 0)) return 'Tạm dừng';
  if (typeof ms === 'number' && ms > 0) {
    if (ms < 1000) return `${ms}ms`;
    return `${(ms / 1000).toFixed(ms % 1000 === 0 ? 0 : 1)}s`;
  }
  return fallback || 'Auto';
}

export const MachineCard: React.FC<MachineCardProps> = ({
  machine,
  isSelected,
  occupantNames,
  isOnline,
  isSampleOffline,
  isUnassignedSeat,
  isHoverPreview = false,
  hoverPreviewReceivedHd = false,
  hoverPreviewUnsupported = false,
  helpRequested = false,
  helpMessage,
  liveFrame,
  effectiveIntervalMs,
  capturePaused,
  captureLabel,
  captureTitle,
  unsupportedWarning,
  campusBadge,
  onToggle,
  onDoubleClick,
  onContextMenu,
  onHoverStart,
  onHoverEnd,
}) => {
  const { accentStyle, settings } = useUiTheme();
  const cardRef = useRef<HTMLDivElement | null>(null);
  const effectiveOnline = isOnline ?? machine.powerState === 'online';
  const [lastValidImage, setLastValidImage] = useState<{
    machineId: string;
    src: string;
  } | null>(null);
  const [naturalSize, setNaturalSize] = useState<{
    machineId: string;
    width: number;
    height: number;
  } | null>(null);
  const [popoverStyle, setPopoverStyle] = useState<React.CSSProperties | null>(null);
  const machineKey = machine.id.trim().toLowerCase();
  const rawImageSrc = normalizeBase64ImageSrc(
    liveFrame?.imageData || liveFrame?.url,
    liveFrame?.mimeType
  );
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const [imgLoadError, setImgLoadError] = useState(false);

  useEffect(() => {
    if (!effectiveOnline) {
      setLastValidImage((prev) => (prev?.machineId === machineKey ? null : prev));
      setNaturalSize((prev) => (prev?.machineId === machineKey ? null : prev));
      setFailedSrc(null);
      setImgLoadError(false);
    }
  }, [effectiveOnline, machineKey]);

  const effectiveWidth =
    (naturalSize?.machineId === machineKey ? naturalSize.width : undefined) ??
    liveFrame?.width;
  const effectiveHeight =
    (naturalSize?.machineId === machineKey ? naturalSize.height : undefined) ??
    liveFrame?.height;
  const frameAspectRatio = computeFrameAspectRatio(effectiveWidth, effectiveHeight, '16 / 9');

  const lastValidForMachine =
    effectiveOnline && lastValidImage?.machineId === machineKey
      ? lastValidImage.src
      : undefined;
  const candidateSrc = rawImageSrc ?? lastValidForMachine;
  const imageSrc =
    candidateSrc && candidateSrc !== failedSrc ? candidateSrc : lastValidForMachine;

  useEffect(() => {
    if (!effectiveOnline || !candidateSrc) return;
    if (!loggedMachineCardFrameDiag.has(machineKey)) {
      loggedMachineCardFrameDiag.add(machineKey);
      const desc = describeImageSource(candidateSrc);
      const insp = inspectBase64Payload(liveFrame?.imageData || liveFrame?.url || candidateSrc);
      console.info('[MachineCard] first frame src', {
        clientId: machine.id,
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
        lastValidImageLength: lastValidForMachine?.length ?? 0,
      });
    }
  }, [
    effectiveOnline,
    candidateSrc,
    machineKey,
    machine.id,
    lastValidForMachine?.length,
    liveFrame?.imageData,
    liveFrame?.url,
  ]);

  useEffect(() => {
    if (imageSrc && imageSrc !== failedSrc) {
      setImgLoadError(false);
    }
  }, [imageSrc, failedSrc]);

  const hasLiveImage = effectiveOnline && Boolean(imageSrc) && !imgLoadError;
  const isHoverPopoverVisible = isHoverPreview && effectiveOnline && hasLiveImage;
  const hoverStatusLabel =
    hoverPreviewUnsupported || Boolean(unsupportedWarning)
      ? 'HD hover · cũ'
      : hoverPreviewReceivedHd
      ? effectiveWidth && effectiveHeight
        ? `HD hover · ${effectiveWidth}×${effectiveHeight}`
        : 'HD hover'
      : 'Đang tải ảnh nét...';

  useEffect(() => {
    if (!isHoverPopoverVisible || !cardRef.current) {
      setPopoverStyle(null);
      return;
    }
    const rect = cardRef.current.getBoundingClientRect();
    const ratioNum =
      effectiveWidth && effectiveHeight && effectiveHeight > 0
        ? Math.min(2.6, Math.max(0.6, effectiveWidth / effectiveHeight))
        : 16 / 9;
    const targetW = Math.min(440, Math.max(320, Math.round(rect.width * 1.55)), window.innerWidth - 24);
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

  const displayAppLabel = liveFrame?.activeApp || machine.activeApp;
  const framesRxCount = liveFrame?.framesRxCount ?? 0;
  const lastFrameBytes = liveFrame?.lastFrameBytes ?? 0;
  const bytesRx = liveFrame?.bytesRx ?? lastFrameBytes;
  const lastFrameAt = liveFrame?.lastFrameAt ?? liveFrame?.capturedAt;
  const intervalText = formatEffectiveInterval(
    effectiveIntervalMs,
    capturePaused,
    captureLabel
  );
  const srcDesc = describeImageSource(candidateSrc);
  const diagTitle = `framesRxCount=${framesRxCount}, bytesRx=${bytesRx}, lastFrameBytes=${lastFrameBytes}, srcLen=${srcDesc.length}, first30="${srcDesc.first30Chars}"${
    lastFrameAt ? `, lastFrameAt=${lastFrameAt}` : ''
  }`;
  const waitingReason = imgLoadError
    ? `Lỗi giải mã ảnh frame (${formatFrameBytes(lastFrameBytes)} · ${srcDesc.first30Chars || 'empty'})`
    : liveFrame?.lastFrameError
    ? `Frame lỗi: ${liveFrame.lastFrameError}`
    : unsupportedWarning
    ? 'Chưa hỗ trợ lệnh stream (UNSUPPORTED_COMMAND)'
    : capturePaused || (typeof effectiveIntervalMs === 'number' && effectiveIntervalMs <= 0)
    ? 'Luồng ảnh đang tạm dừng'
    : framesRxCount === 0
    ? `Đang chờ frame đầu (${intervalText})...`
    : `Frame chưa có dữ liệu ảnh (${framesRxCount} rx · ${formatFrameBytes(lastFrameBytes)})`;

  return (
    <div
      ref={cardRef}
      data-machine-card="true"
      data-machine-id={machine.id}
      onMouseEnter={() => {
        if (effectiveOnline && !isSampleOffline) onHoverStart?.();
      }}
      onMouseLeave={() => {
        onHoverEnd?.();
      }}
      onClick={(e) => onToggle(e)}
      onDoubleClick={(e) => onDoubleClick?.(e)}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onContextMenu?.(e);
      }}
      className={`relative select-none rounded-lg border p-3 cursor-pointer transition-[border-color,box-shadow] bg-white/95 dark:bg-slate-900/95 backdrop-blur-[1px] ${
        isSelected
          ? accentStyle.ring
          : isHoverPreview && effectiveOnline
          ? 'border-sky-500 ring-2 ring-sky-400/45 shadow-lg z-20'
          : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
      }`}
    >
      <div className="flex items-center justify-between gap-1 text-xs pb-2">
        <span className="flex items-center gap-1.5 font-mono font-semibold text-slate-900 dark:text-slate-100 min-w-0">
          <span className="truncate">{machine.code}</span>
          {campusBadge && (
            <span
              title={`Máy đang thuộc phân hiệu: ${campusBadge}`}
              className="rounded border border-indigo-200 dark:border-indigo-800 bg-indigo-50 dark:bg-indigo-950/50 px-1 py-0 text-[10px] font-medium text-indigo-700 dark:text-indigo-300 shrink-0"
            >
              {campusBadge}
            </span>
          )}
          {isSampleOffline && (
            <span
              title="Máy mẫu phòng lab (chưa kết nối LAN thật)"
              className="rounded border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 px-1 py-0 text-[10px] font-medium text-slate-600 dark:text-slate-300 shrink-0"
            >
              Mẫu / Chưa kết nối LAN
            </span>
          )}
          {!isSampleOffline && isUnassignedSeat && (
            <span
              title={`Máy LAN chưa gán ghế (clientId=${machine.id})`}
              className="rounded border border-sky-200 dark:border-sky-800 bg-sky-50 dark:bg-sky-950/50 px-1 py-0 text-[10px] font-medium text-sky-700 dark:text-sky-300 shrink-0"
            >
              Chưa gán ghế
            </span>
          )}
          {unsupportedWarning && (
            <span
              title={unsupportedWarning}
              className="inline-flex items-center text-amber-600 dark:text-amber-400 shrink-0"
            >
              <AlertTriangle className="h-3.5 w-3.5" />
            </span>
          )}
        </span>
        <span
          className={
            !effectiveOnline
              ? 'text-slate-500 dark:text-slate-400 shrink-0'
              : machine.controlState !== 'normal'
              ? 'text-amber-700 dark:text-amber-400 font-medium shrink-0'
              : 'text-emerald-700 dark:text-emerald-400 font-medium shrink-0'
          }
        >
          {!effectiveOnline
            ? 'Tắt nguồn'
            : machine.controlState === 'locked'
            ? 'Đang khóa'
            : machine.controlState === 'screen_blanked'
            ? 'Che màn'
            : 'Đang hoạt động'}
        </span>
      </div>

      <div
        className={`relative w-full overflow-hidden rounded border flex flex-col items-center justify-center text-center ${
          hasLiveImage
            ? 'bg-slate-950 border-slate-300 dark:border-slate-700 p-0'
            : !effectiveOnline
            ? 'bg-slate-900 border-slate-800 text-slate-400 p-3'
            : machine.controlState === 'locked'
            ? 'bg-amber-950 border-amber-900 text-amber-100 p-3'
            : machine.controlState === 'screen_blanked'
            ? 'bg-slate-950 border-slate-800 text-slate-300 p-3'
            : 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 p-3'
        }`}
        style={{ aspectRatio: frameAspectRatio }}
      >
        {hasLiveImage ? (
          <>
            <img
              src={imageSrc}
              alt={machine.code}
              draggable={false}
              onLoad={(ev) => {
                if (imageSrc) {
                  setLastValidImage({ machineId: machineKey, src: imageSrc });
                  setFailedSrc(null);
                  setImgLoadError(false);
                }
                const nw = ev.currentTarget.naturalWidth;
                const nh = ev.currentTarget.naturalHeight;
                if (nw >= 16 && nh >= 16) {
                  setNaturalSize((prev) =>
                    prev && prev.machineId === machineKey && prev.width === nw && prev.height === nh
                      ? prev
                      : { machineId: machineKey, width: nw, height: nh }
                  );
                }
              }}
              onError={() => {
                if (imageSrc) setFailedSrc(imageSrc);
                if (!lastValidForMachine) setImgLoadError(true);
                if (!loggedMachineCardErrorDiag.has(machineKey)) {
                  loggedMachineCardErrorDiag.add(machineKey);
                  const srcStr = typeof imageSrc === 'string' ? imageSrc : '';
                  console.warn('[MachineCard] img decode error', {
                    clientId: machine.id,
                    length: srcStr.length,
                    srcHead60: srcStr.slice(0, 60),
                    srcTail30: srcStr.slice(-30),
                    lastValidImageLength: lastValidForMachine?.length ?? 0,
                    lastFrameBytes,
                  });
                }
              }}
              className="h-full w-full object-contain"
            />
            <div
              title={diagTitle}
              className={`pointer-events-none absolute top-1.5 left-1.5 inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-mono font-semibold shadow-sm ${
                isHoverPreview
                  ? 'bg-sky-600/95 text-white'
                  : 'bg-slate-950/80 text-emerald-300'
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  isHoverPreview ? 'bg-sky-200' : 'bg-emerald-400'
                }`}
              />
              {isHoverPreview ? (
                <span>{hoverStatusLabel}</span>
              ) : (
                <>
                  <span>LIVE</span>
                  <span className="text-slate-300">· {intervalText}</span>
                </>
              )}
            </div>
            <div className="pointer-events-none absolute top-1.5 right-1.5 flex items-center gap-1">
              {helpRequested && (
                <span
                  title={helpMessage || 'Học sinh đang giơ tay cần hỗ trợ'}
                  aria-label="Yêu cầu trợ giúp đang chờ"
                  className="inline-flex items-center justify-center rounded-full border border-amber-300/90 bg-slate-950/85 p-1 text-amber-300 shadow-sm ring-1 ring-amber-400/50 animate-pulse"
                >
                  <Hand className="h-3.5 w-3.5" />
                </span>
              )}
              <div
                title={diagTitle}
                className="rounded bg-slate-950/75 px-1.5 py-0.5 text-[10px] font-mono tabular-nums text-slate-200"
              >
                #{framesRxCount} · {formatFrameBytes(lastFrameBytes)}
              </div>
            </div>
            {settings.showAppLabel && displayAppLabel && (
              <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-950/90 via-slate-950/60 to-transparent px-2 pt-3 pb-1 text-left">
                <span className="block truncate text-[11px] font-medium text-white">
                  {displayAppLabel}
                </span>
              </div>
            )}
          </>
        ) : (
          <>
            {effectiveOnline && (
              <div
                title={diagTitle}
                className="pointer-events-none absolute top-1.5 left-1.5 rounded bg-slate-900/15 dark:bg-slate-950/60 px-1.5 py-0.5 text-[10px] font-mono font-medium"
              >
                {intervalText} · RX {framesRxCount}
              </div>
            )}
            {effectiveOnline && helpRequested && (
              <span
                title={helpMessage || 'Học sinh đang giơ tay cần hỗ trợ'}
                aria-label="Yêu cầu trợ giúp đang chờ"
                className="pointer-events-none absolute top-1.5 right-1.5 inline-flex items-center justify-center rounded-full border border-amber-300/90 bg-slate-950/85 p-1 text-amber-300 shadow-sm ring-1 ring-amber-400/50 animate-pulse"
              >
                <Hand className="h-3.5 w-3.5" />
              </span>
            )}
            <Monitor className="h-5 w-5 mb-1 opacity-75" />
            {settings.showAppLabel && displayAppLabel && (
              <div className="text-xs font-medium truncate max-w-full">
                {displayAppLabel}
              </div>
            )}
            {effectiveOnline && (
              <div
                title={diagTitle}
                className="mt-1 text-[10px] leading-tight opacity-85 max-w-full truncate"
              >
                {waitingReason}
              </div>
            )}
          </>
        )}
      </div>

      <div className="mt-2.5 flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
        <span className="truncate">
          {!settings.showStudentName
            ? `IP ${machine.ipAddress}`
            : occupantNames.length > 0
            ? occupantNames.join(', ')
            : 'Chưa có HS ngồi'}
        </span>
        <span
          className="font-mono shrink-0"
          title={captureTitle ? `${captureTitle} · ${diagTitle}` : diagTitle}
        >
          {captureLabel ? `${captureLabel} · ` : ''}
          {machine.internetBlocked ? 'Chặn Net' : 'Net Mở'}
        </span>
      </div>
      {/* Popover xem trước Hover-Boost (pointer-events-none, KHÔNG mở modal) */}
      {isHoverPopoverVisible && popoverStyle && imageSrc && (
        <div
          className="pointer-events-none fixed z-50 overflow-hidden rounded-lg border border-sky-500/70 bg-slate-950 shadow-2xl"
          style={popoverStyle}
        >
          <div className="flex items-center justify-between gap-2 border-b border-slate-800 bg-slate-900 px-2.5 py-1.5 text-[11px] text-white">
            <span className="truncate font-mono font-semibold">{machine.code}</span>
            <span
              className={`shrink-0 rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                hoverPreviewUnsupported || Boolean(unsupportedWarning)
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
              alt={machine.code}
              draggable={false}
              className="h-full w-full object-contain"
            />
          </div>
        </div>
      )}
    </div>
  );
};
