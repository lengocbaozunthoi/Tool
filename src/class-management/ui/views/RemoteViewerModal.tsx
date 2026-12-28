import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Eye,
  Grid,
  Keyboard,
  Lock,
  Maximize2,
  Minimize2,
  MonitorOff,
  MousePointer2,
  MousePointerClick,
  Radio,
  Unlock,
  X,
} from 'lucide-react';
import {
  MonitorMachineNode,
  RemoteInputEventPayload,
  RemoteQualityPreset,
} from '../../logic/class-monitor/types';
import {
  AdaptiveRemoteCapturePlan,
  buildAdaptiveRemoteCapturePlan,
  classifyLanNetworkProfile,
  describeImageSource,
  LAN_NETWORK_PROFILE_THRESHOLDS,
  LanLinkMetricsSnapshot,
  LanNetworkProfile,
  normalizeBase64ImageSrc,
  RemoteCssCursor,
  RemoteTuningMode,
} from '../../../network-connector/lan-bridge/protocol';
import {
  browserLanBridgeClient,
  LanDirtyTileInput,
  LanSoloFrameInput,
} from '../../../network-connector/lan-bridge/browserLanBridgeClient';

const CURSOR_CSS_CLASS_MAP: Record<RemoteCssCursor, string> = {
  default: 'cursor-default',
  none: 'cursor-none',
  text: 'cursor-text',
  pointer: 'cursor-pointer',
  wait: 'cursor-wait',
  progress: 'cursor-progress',
  crosshair: 'cursor-crosshair',
  move: 'cursor-move',
  'not-allowed': 'cursor-not-allowed',
  grab: 'cursor-grab',
  grabbing: 'cursor-grabbing',
  help: 'cursor-help',
  'ew-resize': 'cursor-ew-resize',
  'ns-resize': 'cursor-ns-resize',
  'nesw-resize': 'cursor-nesw-resize',
  'nwse-resize': 'cursor-nwse-resize',
  'col-resize': 'cursor-col-resize',
  'row-resize': 'cursor-row-resize',
  'zoom-in': 'cursor-zoom-in',
  'zoom-out': 'cursor-zoom-out',
};

const loggedViewerFrameDiag = new Set<string>();
const loggedViewerErrorDiag = new Set<string>();

const QUALITY_PRESET_OPTIONS: Array<{ value: RemoteQualityPreset; label: string }> = [
  { value: 'auto', label: 'Tự động' },
  { value: 'sd', label: 'SD' },
  { value: 'hd', label: 'HD' },
  { value: 'fhd', label: 'FHD' },
  { value: '2k', label: '2K' },
];

const TUNING_MODE_OPTIONS: Array<{
  value: RemoteTuningMode;
  label: string;
  title: string;
}> = [
  { value: 'auto', label: 'Tự động', title: 'Tự động thích ứng FPS/độ nét theo đường truyền LAN' },
  { value: 'smooth', label: 'Mượt', title: 'Ưu tiên mượt & độ trễ thấp (HD/20fps)' },
  { value: 'sharp', label: 'Nét', title: 'Ưu tiên rõ chữ & chi tiết (FHD/chất lượng cao)' },
];

const PROFILE_BADGE_MAP: Record<
  LanNetworkProfile,
  { label: string; toneClass: string }
> = {
  lan_fast: {
    label: 'LAN 1G',
    toneClass: 'border-emerald-500/35 bg-emerald-950/60 text-emerald-300',
  },
  lan_100m: {
    label: 'LAN 100M',
    toneClass: 'border-amber-500/35 bg-amber-950/60 text-amber-300',
  },
  wifi_or_routed: {
    label: 'Wi-Fi/Nghẽn',
    toneClass: 'border-rose-500/35 bg-rose-950/60 text-rose-300',
  },
};

const MOUSE_MOVE_THROTTLE_MS = 24;

function dataUrlToBlob(dataUrl: string): Blob | null {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx <= 0) return null;
  const header = dataUrl.slice(0, commaIdx);
  const b64 = dataUrl.slice(commaIdx + 1).replace(/\s+/g, '');
  if (!b64) return null;
  const mimeMatch = /^data:([^;]+)/i.exec(header);
  const mime = mimeMatch?.[1] || 'image/jpeg';
  try {
    const binStr = atob(b64);
    const len = binStr.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i += 1) {
      bytes[i] = binStr.charCodeAt(i);
    }
    return new Blob([bytes], { type: mime });
  } catch {
    return null;
  }
}

interface DecodedDrawable {
  source: ImageBitmap | HTMLImageElement;
  width: number;
  height: number;
  dispose: () => void;
}

async function blobFromFrameSource(input: {
  binary?: ArrayBuffer;
  blob?: Blob;
  imageData?: string;
  url?: string;
  mimeType?: string;
}): Promise<Blob | null> {
  if (input.binary instanceof ArrayBuffer && input.binary.byteLength > 0) {
    return new Blob([input.binary], { type: input.mimeType || 'image/jpeg' });
  }
  if (input.blob instanceof Blob && input.blob.size > 0) {
    return input.blob;
  }
  if (typeof input.imageData === 'string' && input.imageData) {
    const rawStr = input.imageData;
    if (rawStr.startsWith('data:')) {
      return dataUrlToBlob(rawStr);
    }
    if (
      rawStr.startsWith('http://') ||
      rawStr.startsWith('https://') ||
      rawStr.startsWith('/') ||
      rawStr.startsWith('blob:')
    ) {
      try {
        const resp = await fetch(rawStr, { cache: 'no-store' });
        if (resp.ok) return await resp.blob();
      } catch {
        return null;
      }
      return null;
    }
    const normalized = normalizeBase64ImageSrc(rawStr, input.mimeType);
    return normalized ? dataUrlToBlob(normalized) : null;
  }
  if (typeof input.url === 'string' && input.url) {
    const rawUrl = input.url;
    if (rawUrl.startsWith('data:')) {
      return dataUrlToBlob(rawUrl);
    }
    try {
      const resp = await fetch(rawUrl, { cache: 'no-store' });
      if (resp.ok) return await resp.blob();
    } catch {
      return null;
    }
  }
  return null;
}

async function decodeBlobToDrawable(blob: Blob): Promise<DecodedDrawable | null> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(blob);
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        dispose: () => {
          try {
            bitmap.close();
          } catch {
            // Bỏ qua nếu bitmap đã đóng
          }
        },
      };
    } catch {
      // Fallback sang ObjectURL + Image nếu createImageBitmap không hỗ trợ codec
    }
  }

  const objUrl = URL.createObjectURL(blob);
  return await new Promise<DecodedDrawable | null>((resolve) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      resolve({
        source: img,
        width: img.naturalWidth,
        height: img.naturalHeight,
        dispose: () => {
          img.onload = null;
          img.onerror = null;
          img.src = '';
          try {
            URL.revokeObjectURL(objUrl);
          } catch {
            // Bỏ qua
          }
        },
      });
    };
    img.onerror = () => {
      img.onload = null;
      img.onerror = null;
      img.src = '';
      try {
        URL.revokeObjectURL(objUrl);
      } catch {
        // Bỏ qua
      }
      resolve(null);
    };
    img.src = objUrl;
  });
}

export interface RemoteViewerModalProps {
  machine: MonitorMachineNode;
  mode: 'view_only' | 'control';
  qualityPreset?: RemoteQualityPreset;
  tuningMode?: RemoteTuningMode;
  soloStreamActive?: boolean;
  cursorCss?: RemoteCssCursor;
  dpiScale?: number;
  disconnectedNotice: string | null;
  onSetMode: (mode: 'view_only' | 'control') => void;
  onSetImeDisabled?: (machineId: string, disabled: boolean, reason?: string) => void;
  onSetQualityPreset?: (preset: RemoteQualityPreset) => void;
  onSetTuningMode?: (mode: RemoteTuningMode) => void;
  onApplyAdaptiveCapture?: (
    plan: AdaptiveRemoteCapturePlan,
    metrics: LanLinkMetricsSnapshot,
    opts?: { force?: boolean }
  ) => void;
  onResetCursor?: () => void;
  onSwitchToThumbnail?: () => void;
  onClose: () => void;
  onSendInput: (
    machineId: string,
    event: Omit<RemoteInputEventPayload, 'sentAt'>
  ) => void;
  onToggleLock?: (machineId: string, locked: boolean) => void;
  onNavigatePrev?: () => void;
  onNavigateNext?: () => void;
  positionLabel?: string;
}

interface ScaledCoords {
  x: number;
  y: number;
  nativeX: number;
  nativeY: number;
  sourceWidth: number;
  sourceHeight: number;
  dpiScale?: number;
}

/**
 * Tính tọa độ chuẩn hóa [0..1] và tọa độ pixel gốc (px, py) chính xác theo
 * vùng ảnh thật `object-contain` bên trong khung full-screen (bỏ phần viền đen letterbox/pillarbox)
 * và có tính đến `width × height` gốc cùng `dpiScale` của máy con.
 */
function computeScaledCoords(
  clientX: number,
  clientY: number,
  containerEl: HTMLDivElement | null,
  canvasEl: HTMLCanvasElement | null,
  frameWidth?: number,
  frameHeight?: number,
  dpiScale?: number
): ScaledCoords | null {
  if (!containerEl) return null;
  const rect = containerEl.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return null;

  const natW =
    canvasEl && canvasEl.width > 0
      ? canvasEl.width
      : typeof frameWidth === 'number' && frameWidth > 0
      ? frameWidth
      : rect.width;
  const natH =
    canvasEl && canvasEl.height > 0
      ? canvasEl.height
      : typeof frameHeight === 'number' && frameHeight > 0
      ? frameHeight
      : rect.height;

  const containerRatio = rect.width / rect.height;
  const imageRatio = natW / natH;

  let renderW = rect.width;
  let renderH = rect.height;
  let offsetX = 0;
  let offsetY = 0;

  if (imageRatio > containerRatio) {
    renderW = rect.width;
    renderH = rect.width / imageRatio;
    offsetY = (rect.height - renderH) / 2;
  } else {
    renderH = rect.height;
    renderW = rect.height * imageRatio;
    offsetX = (rect.width - renderW) / 2;
  }

  const localX = clientX - rect.left - offsetX;
  const localY = clientY - rect.top - offsetY;
  const x = Math.min(1, Math.max(0, localX / renderW));
  const y = Math.min(1, Math.max(0, localY / renderH));

  const sourceWidth = Math.round(
    typeof frameWidth === 'number' && frameWidth > 0 ? frameWidth : natW
  );
  const sourceHeight = Math.round(
    typeof frameHeight === 'number' && frameHeight > 0 ? frameHeight : natH
  );
  const safeDpi =
    typeof dpiScale === 'number' && Number.isFinite(dpiScale) && dpiScale > 0
      ? dpiScale
      : undefined;

  return {
    x,
    y,
    nativeX: Math.round(x * sourceWidth),
    nativeY: Math.round(y * sourceHeight),
    sourceWidth,
    sourceHeight,
    ...(safeDpi !== undefined ? { dpiScale: safeDpi } : {}),
  };
}

function mapButton(btn: number): 'left' | 'right' | 'middle' {
  if (btn === 2) return 'right';
  if (btn === 1) return 'middle';
  return 'left';
}

export const RemoteViewerModal: React.FC<RemoteViewerModalProps> = ({
  machine,
  mode,
  qualityPreset = 'auto',
  tuningMode,
  soloStreamActive = false,
  cursorCss = 'default',
  dpiScale,
  disconnectedNotice,
  onSetMode,
  onSetImeDisabled,
  onSetQualityPreset,
  onSetTuningMode,
  onApplyAdaptiveCapture,
  onResetCursor,
  onSwitchToThumbnail,
  onClose,
  onSendInput,
  onToggleLock,
  onNavigatePrev,
  onNavigateNext,
  positionLabel,
}) => {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const surfaceRef = useRef<HTMLDivElement | null>(null);
  const imeInputRef = useRef<HTMLTextAreaElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const isComposingRef = useRef<boolean>(false);
  const lastCompositionEventAtRef = useRef<number>(0);
  const compositionWatchdogRef = useRef<number | null>(null);
  const lastUnicodeEmitRef = useRef<{ text: string; at: number } | null>(null);
  const imeSuspendedOnFocusRef = useRef<boolean>(false);
  const releaseFeedbackTimerRef = useRef<number | null>(null);
  const lastMoveSentRef = useRef<number>(0);
  const pendingMoveRef = useRef<{ clientX: number; clientY: number } | null>(null);
  const moveTimerRef = useRef<number | null>(null);
  const inputSeqRef = useRef<number>(0);
  const pressedModifiersRef = useRef<Map<string, { key: string; code: string; keyCode: number }>>(
    new Map()
  );
  const manualFullscreenExitRef = useRef(false);
  const enteredFullscreenRef = useRef(false);
  const closingRef = useRef(false);

  // Offscreen backBuffer + latest-frame-wins rAF presentation refs (không giữ imageBase64 trong React state)
  const backBufferCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const backBufferDirtyRef = useRef<boolean>(false);
  const hasValidBaseFrameRef = useRef<boolean>(false);
  const lastAppliedSeqRef = useRef<number | null>(null);
  const pendingCompositeQueueRef = useRef<LanSoloFrameInput[]>([]);
  const isCompositingRef = useRef<boolean>(false);
  const presentRafIdRef = useRef<number | null>(null);
  const decodeAbortGenRef = useRef<number>(0);
  const hasRenderedFrameRef = useRef<boolean>(false);
  const lastPropFrameKeyRef = useRef<string>('');
  const latestFrameSizeRef = useRef<{ width?: number; height?: number }>({});
  const statsFramesRef = useRef<number>(0);
  const statsBytesRef = useRef<number>(0);
  const lastStatsTickRef = useRef<number>(0);

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const releaseModifiersRef = useRef<() => void>(() => undefined);
  const onApplyAdaptiveCaptureRef = useRef(onApplyAdaptiveCapture);
  onApplyAdaptiveCaptureRef.current = onApplyAdaptiveCapture;

  const [surfaceFocused, setSurfaceFocused] = useState(false);
  const [hasFrame, setHasFrame] = useState(false);
  const [imgLoadError, setImgLoadError] = useState(false);
  const [resolutionDisplay, setResolutionDisplay] = useState<{
    width: number;
    height: number;
  } | null>(null);
  const [streamStats, setStreamStats] = useState<{ fps: number; kbps: number } | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [releaseFeedbackActive, setReleaseFeedbackActive] = useState(false);
  const [localTuningMode, setLocalTuningMode] = useState<RemoteTuningMode>(tuningMode ?? 'auto');
  const [linkMetrics, setLinkMetrics] = useState<LanLinkMetricsSnapshot | null>(null);
  const [effectiveProfile, setEffectiveProfile] = useState<LanNetworkProfile>('lan_fast');
  const effectiveProfileRef = useRef<LanNetworkProfile>('lan_fast');
  const lastAdaptSentAtRef = useRef<number>(Date.now());
  const lastAdaptPlanKeyRef = useRef<string>('');
  const lastSentTargetFpsRef = useRef<number>(24);
  const forceNextAdaptRef = useRef<boolean>(false);
  const streamStatsRef = useRef<{ fps: number; kbps: number } | null>(null);
  streamStatsRef.current = streamStats;
  const effectiveTuningMode: RemoteTuningMode = tuningMode ?? localTuningMode;

  useEffect(() => {
    if (tuningMode) {
      setLocalTuningMode(tuningMode);
    }
  }, [tuningMode]);

  const isOnline = machine.realtime.isOnline;
  const isOnlineRef = useRef(isOnline);
  isOnlineRef.current = isOnline;
  const isControl = mode === 'control' && isOnline;
  const frame = machine.realtime.screenshotFrame;
  const isLocked = machine.realtime.activeLocks.screenLocked;
  const clientId = machine.realtime.clientId || machine.topology.machineId;
  const clientKey = clientId.toLowerCase();
  const clientIdRef = useRef(clientId);
  clientIdRef.current = clientId;

  if (typeof frame.width === 'number' && frame.width > 0) {
    latestFrameSizeRef.current.width = frame.width;
  }
  if (typeof frame.height === 'number' && frame.height > 0) {
    latestFrameSizeRef.current.height = frame.height;
  }

  const getOrCreateBackBuffer = useCallback((): HTMLCanvasElement => {
    if (!backBufferCanvasRef.current) {
      backBufferCanvasRef.current = document.createElement('canvas');
    }
    return backBufferCanvasRef.current;
  }, []);

  const cleanupRenderPipeline = useCallback(() => {
    decodeAbortGenRef.current += 1;
    if (presentRafIdRef.current !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(presentRafIdRef.current);
      presentRafIdRef.current = null;
    }
    pendingCompositeQueueRef.current = [];
    isCompositingRef.current = false;
    backBufferDirtyRef.current = false;
    hasValidBaseFrameRef.current = false;
    lastAppliedSeqRef.current = null;
    statsFramesRef.current = 0;
    statsBytesRef.current = 0;
    lastStatsTickRef.current = 0;

    if (backBufferCanvasRef.current) {
      backBufferCanvasRef.current.width = 0;
      backBufferCanvasRef.current.height = 0;
    }
    const canvas = canvasRef.current;
    if (canvas) {
      canvas.width = 0;
      canvas.height = 0;
    }
    hasRenderedFrameRef.current = false;
    lastPropFrameKeyRef.current = '';
    latestFrameSizeRef.current = {};
    setHasFrame(false);
    setImgLoadError(false);
    setResolutionDisplay(null);
    setStreamStats(null);
  }, []);

  const exitBrowserFullscreen = useCallback(() => {
    if (typeof document === 'undefined' || !document.fullscreenElement) return;
    manualFullscreenExitRef.current = true;
    try {
      const p = document.exitFullscreen?.();
      if (p && typeof p.catch === 'function') {
        void p.catch(() => undefined);
      }
    } catch {
      // Bỏ qua nếu môi trường không cho phép thoát fullscreen bằng script
    }
  }, []);

  const requestClose = useCallback(
    (customAction?: () => void) => {
      if (closingRef.current) return;
      closingRef.current = true;
      cleanupRenderPipeline();
      browserLanBridgeClient.clearSoloRemoteBuffer(clientIdRef.current);
      releaseModifiersRef.current();
      exitBrowserFullscreen();
      if (customAction) {
        customAction();
      } else {
        onCloseRef.current();
      }
    },
    [cleanupRenderPipeline, exitBrowserFullscreen]
  );

  const toggleFullscreen = useCallback(() => {
    const el = rootRef.current;
    if (!el || typeof document === 'undefined') return;
    if (document.fullscreenElement) {
      manualFullscreenExitRef.current = true;
      void document.exitFullscreen?.().catch(() => undefined);
    } else if (typeof el.requestFullscreen === 'function') {
      manualFullscreenExitRef.current = false;
      void el.requestFullscreen({ navigationUI: 'hide' }).catch(() => undefined);
    }
    surfaceRef.current?.focus({ preventScroll: true });
  }, []);

  // Tự mở fullscreen (ẩn thanh địa chỉ localhost & tab trình duyệt) và khóa cuộn body
  useEffect(() => {
    closingRef.current = false;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const el = rootRef.current;
    if (el && typeof el.requestFullscreen === 'function' && !document.fullscreenElement) {
      try {
        const res = el.requestFullscreen({ navigationUI: 'hide' });
        if (res && typeof res.catch === 'function') {
          void res
            .then(() => {
              enteredFullscreenRef.current = true;
              setIsFullscreen(true);
            })
            .catch(() => {
              // Trình duyệt có thể chặn nếu mở không qua user gesture trực tiếp — vẫn phủ 100vw x 100vh
            });
        }
      } catch {
        // Fallback 100vw x 100vh
      }
    } else if (document.fullscreenElement) {
      enteredFullscreenRef.current = true;
      setIsFullscreen(true);
    }

    const onFullscreenChange = () => {
      const active = Boolean(document.fullscreenElement);
      setIsFullscreen(active);
      if (active) {
        enteredFullscreenRef.current = true;
        manualFullscreenExitRef.current = false;
        return;
      }
      // Khi người dùng nhấn phím ESC thoát browser fullscreen (trình duyệt có thể nuốt keydown ESC)
      if (
        enteredFullscreenRef.current &&
        !manualFullscreenExitRef.current &&
        !closingRef.current
      ) {
        enteredFullscreenRef.current = false;
        closingRef.current = true;
        cleanupRenderPipeline();
        browserLanBridgeClient.clearSoloRemoteBuffer(clientIdRef.current);
        releaseModifiersRef.current();
        onCloseRef.current();
      }
      manualFullscreenExitRef.current = false;
    };

    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () => {
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      document.body.style.overflow = prevOverflow;
      if (document.fullscreenElement === el) {
        manualFullscreenExitRef.current = true;
        try {
          void document.exitFullscreen?.().catch(() => undefined);
        } catch {
          // Bỏ qua
        }
      }
    };
  }, [cleanupRenderPipeline]);

  const recordStreamStats = useCallback((frameBytes: number) => {
    const now = performance.now();
    if (lastStatsTickRef.current === 0) {
      lastStatsTickRef.current = now;
    }
    statsFramesRef.current += 1;
    statsBytesRef.current += Math.max(0, frameBytes);
    const elapsedMs = now - lastStatsTickRef.current;
    if (elapsedMs >= 1000) {
      const sec = elapsedMs / 1000;
      const fps = Math.round((statsFramesRef.current / sec) * 10) / 10;
      const kbps = Math.round(statsBytesRef.current / 1024 / sec);
      statsFramesRef.current = 0;
      statsBytesRef.current = 0;
      lastStatsTickRef.current = now;
      setStreamStats({ fps, kbps });
    }
  }, []);

  // Latest-frame-wins trên kênh hiển thị: chỉ copy backBuffer -> <canvas> tối đa 1 lần mỗi tick rAF
  const presentBackBufferToCanvas = useCallback(() => {
    presentRafIdRef.current = null;
    if (closingRef.current || !isOnlineRef.current) return;
    if (!backBufferDirtyRef.current) return;
    const backBuffer = backBufferCanvasRef.current;
    const targetCanvas = canvasRef.current;
    if (!backBuffer || !targetCanvas || backBuffer.width <= 0 || backBuffer.height <= 0) return;

    if (
      targetCanvas.width !== backBuffer.width ||
      targetCanvas.height !== backBuffer.height
    ) {
      targetCanvas.width = backBuffer.width;
      targetCanvas.height = backBuffer.height;
    }
    const ctx =
      targetCanvas.getContext('2d', { alpha: false, desynchronized: true }) ??
      targetCanvas.getContext('2d');
    if (!ctx) return;

    ctx.drawImage(backBuffer, 0, 0);
    backBufferDirtyRef.current = false;

    if (!hasRenderedFrameRef.current) {
      hasRenderedFrameRef.current = true;
      setHasFrame(true);
    }
    setImgLoadError(false);
  }, []);

  const schedulePresent = useCallback(() => {
    if (presentRafIdRef.current !== null || closingRef.current || !isOnlineRef.current) return;
    if (typeof requestAnimationFrame === 'function') {
      presentRafIdRef.current = requestAnimationFrame(presentBackBufferToCanvas);
    } else {
      presentBackBufferToCanvas();
    }
  }, [presentBackBufferToCanvas]);

  const compositeFrameToBackBuffer = useCallback(
    async (next: LanSoloFrameInput): Promise<void> => {
      const myGen = decodeAbortGenRef.current;
      if (closingRef.current || !isOnlineRef.current) return;
      const cid = (next.clientId || clientIdRef.current).trim();
      const nextClientKey = cid.toLowerCase();
      const backBuffer = getOrCreateBackBuffer();

      if (!loggedViewerFrameDiag.has(nextClientKey)) {
        loggedViewerFrameDiag.add(nextClientKey);
        const desc = describeImageSource(next.imageData || next.url);
        console.info('[RemoteViewerModal] first solo frame', {
          clientId: cid,
          frameKind: next.frameKind ?? 'full',
          tileCount: next.tiles?.length ?? 0,
          transport:
            next.binary || next.tiles?.some((t) => t.binary)
              ? 'ws-binary'
              : next.blob
              ? 'blob'
              : 'sse-fallback',
          bytes: next.binary?.byteLength ?? next.lastFrameBytes ?? 0,
          mimeType: next.mimeType,
          width: next.width,
          height: next.height,
          typeofImageSrc: desc.typeofImageSrc,
        });
      }

      // Nhánh 1: Gói Dirty-Rect / Tile — chỉ giải mã & vẽ các ô thay đổi lên offscreen backBuffer
      if (next.frameKind === 'dirty_tiles') {
        if (!hasValidBaseFrameRef.current || backBuffer.width <= 0 || backBuffer.height <= 0) {
          browserLanBridgeClient.requestSoloKeyframe(cid, 'no_base_frame');
          return;
        }
        if (typeof next.seq !== 'number' || !Number.isFinite(next.seq)) {
          hasValidBaseFrameRef.current = false;
          lastAppliedSeqRef.current = null;
          browserLanBridgeClient.requestSoloKeyframe(cid, 'missing_seq');
          return;
        }
        const seq = Math.floor(next.seq);
        if (lastAppliedSeqRef.current !== null) {
          if (seq <= lastAppliedSeqRef.current) {
            if (seq < lastAppliedSeqRef.current - 5) {
              hasValidBaseFrameRef.current = false;
              lastAppliedSeqRef.current = null;
              browserLanBridgeClient.requestSoloKeyframe(cid, 'seq_reset');
            }
            return;
          }
          const expectedPrev = lastAppliedSeqRef.current;
          if (
            (typeof next.prevSeq === 'number' && Math.floor(next.prevSeq) !== expectedPrev) ||
            (next.prevSeq === undefined && seq !== expectedPrev + 1)
          ) {
            hasValidBaseFrameRef.current = false;
            lastAppliedSeqRef.current = null;
            browserLanBridgeClient.requestSoloKeyframe(cid, 'seq_gap');
            return;
          }
        }
        if (
          (typeof next.width === 'number' &&
            next.width > 0 &&
            Math.round(next.width) !== backBuffer.width) ||
          (typeof next.height === 'number' &&
            next.height > 0 &&
            Math.round(next.height) !== backBuffer.height)
        ) {
          hasValidBaseFrameRef.current = false;
          lastAppliedSeqRef.current = null;
          browserLanBridgeClient.requestSoloKeyframe(cid, 'dimension_mismatch');
          return;
        }

        const tiles = next.tiles ?? [];
        if (tiles.length === 0) {
          lastAppliedSeqRef.current = seq;
          recordStreamStats(next.lastFrameBytes ?? 0);
          return;
        }

        for (const tile of tiles) {
          if (
            tile.w <= 0 ||
            tile.h <= 0 ||
            tile.x < 0 ||
            tile.y < 0 ||
            tile.x + tile.w > backBuffer.width + 2 ||
            tile.y + tile.h > backBuffer.height + 2
          ) {
            hasValidBaseFrameRef.current = false;
            lastAppliedSeqRef.current = null;
            browserLanBridgeClient.requestSoloKeyframe(cid, 'tile_out_of_bounds');
            return;
          }
        }

        const backCtx =
          backBuffer.getContext('2d', { alpha: false }) ?? backBuffer.getContext('2d');
        if (!backCtx) return;

        let failedTile = false;
        let tileByteSum = 0;
        const decodedTiles: Array<{
          tile: LanDirtyTileInput;
          drawable: DecodedDrawable | null;
        }> = await Promise.all(
          tiles.map(async (tile) => {
            const rawLen =
              tile.byteLength ??
              tile.binary?.byteLength ??
              tile.blob?.size ??
              tile.imageData?.length ??
              0;
            tileByteSum += rawLen;
            const blob = await blobFromFrameSource({
              binary: tile.binary,
              blob: tile.blob,
              imageData: tile.imageData,
              mimeType: tile.mimeType || next.mimeType || 'image/jpeg',
            });
            tile.binary = undefined;
            tile.blob = undefined;
            tile.imageData = undefined;
            if (!blob || blob.size === 0) {
              failedTile = true;
              return { tile, drawable: null };
            }
            if (myGen !== decodeAbortGenRef.current || closingRef.current || !isOnlineRef.current) {
              return { tile, drawable: null };
            }
            const drawable = await decodeBlobToDrawable(blob);
            if (!drawable) {
              failedTile = true;
            }
            return { tile, drawable };
          })
        );

        try {
          if (
            myGen !== decodeAbortGenRef.current ||
            closingRef.current ||
            !isOnlineRef.current
          ) {
            return;
          }
          if (failedTile) {
            hasValidBaseFrameRef.current = false;
            lastAppliedSeqRef.current = null;
            browserLanBridgeClient.requestSoloKeyframe(cid, 'tile_decode_failed');
            return;
          }
          for (const entry of decodedTiles) {
            if (!entry.drawable) continue;
            const drawW = Math.min(
              entry.tile.w,
              Math.max(0, backBuffer.width - entry.tile.x)
            );
            const drawH = Math.min(
              entry.tile.h,
              Math.max(0, backBuffer.height - entry.tile.y)
            );
            if (drawW > 0 && drawH > 0) {
              backCtx.drawImage(
                entry.drawable.source,
                0,
                0,
                entry.drawable.width,
                entry.drawable.height,
                entry.tile.x,
                entry.tile.y,
                drawW,
                drawH
              );
            }
          }
        } finally {
          for (const entry of decodedTiles) {
            entry.drawable?.dispose();
          }
        }

        lastAppliedSeqRef.current = seq;
        backBufferDirtyRef.current = true;
        recordStreamStats(next.lastFrameBytes ?? tileByteSum);
        schedulePresent();
        return;
      }

      // Nhánh 2: Khung đầy đủ (Full frame / Keyframe)
      const fullBytes =
        next.lastFrameBytes ??
        next.binary?.byteLength ??
        next.blob?.size ??
        next.imageData?.length ??
        0;
      const blob = await blobFromFrameSource({
        binary: next.binary,
        blob: next.blob,
        imageData: next.imageData,
        url: next.url,
        mimeType: next.mimeType,
      });
      next.binary = undefined;
      next.blob = undefined;
      next.imageData = undefined;
      next.url = undefined;

      if (
        !blob ||
        blob.size === 0 ||
        myGen !== decodeAbortGenRef.current ||
        closingRef.current ||
        !isOnlineRef.current
      ) {
        return;
      }

      const drawable = await decodeBlobToDrawable(blob);
      if (!drawable) {
        if (myGen === decodeAbortGenRef.current && !closingRef.current && isOnlineRef.current) {
          if (!hasRenderedFrameRef.current) {
            setImgLoadError(true);
          }
          if (!loggedViewerErrorDiag.has(nextClientKey)) {
            loggedViewerErrorDiag.add(nextClientKey);
            console.warn('[RemoteViewerModal] solo frame decode error', {
              clientId: cid,
              mimeType: next.mimeType,
              blobSize: blob.size,
            });
          }
        }
        return;
      }

      try {
        if (myGen !== decodeAbortGenRef.current || closingRef.current || !isOnlineRef.current) {
          return;
        }
        const targetW = drawable.width > 0 ? drawable.width : Math.round(next.width || 0);
        const targetH = drawable.height > 0 ? drawable.height : Math.round(next.height || 0);
        if (targetW <= 0 || targetH <= 0) return;

        if (backBuffer.width !== targetW || backBuffer.height !== targetH) {
          backBuffer.width = targetW;
          backBuffer.height = targetH;
        }
        const backCtx =
          backBuffer.getContext('2d', { alpha: false }) ?? backBuffer.getContext('2d');
        if (!backCtx) return;

        backCtx.drawImage(drawable.source, 0, 0, targetW, targetH);

        const logicW =
          typeof next.width === 'number' && next.width > 0 ? Math.round(next.width) : targetW;
        const logicH =
          typeof next.height === 'number' && next.height > 0 ? Math.round(next.height) : targetH;
        latestFrameSizeRef.current = { width: logicW, height: logicH };
        hasValidBaseFrameRef.current = true;
        lastAppliedSeqRef.current =
          typeof next.seq === 'number' && Number.isFinite(next.seq)
            ? Math.floor(next.seq)
            : null;
        backBufferDirtyRef.current = true;

        setResolutionDisplay((prev) =>
          prev && prev.width === logicW && prev.height === logicH
            ? prev
            : { width: logicW, height: logicH }
        );
        recordStreamStats(fullBytes > 0 ? fullBytes : blob.size);
        schedulePresent();
      } finally {
        drawable.dispose();
      }
    },
    [getOrCreateBackBuffer, recordStreamStats, schedulePresent]
  );

  const drainCompositeQueue = useCallback(() => {
    if (isCompositingRef.current || closingRef.current || !isOnlineRef.current) return;
    isCompositingRef.current = true;
    void (async () => {
      try {
        while (
          pendingCompositeQueueRef.current.length > 0 &&
          !closingRef.current &&
          isOnlineRef.current
        ) {
          const next = pendingCompositeQueueRef.current.shift();
          if (!next) break;
          await compositeFrameToBackBuffer(next);
        }
      } finally {
        isCompositingRef.current = false;
        if (
          pendingCompositeQueueRef.current.length > 0 &&
          !closingRef.current &&
          isOnlineRef.current
        ) {
          drainCompositeQueue();
        }
      }
    })();
  }, [compositeFrameToBackBuffer]);

  const enqueueSoloFrame = useCallback(
    (incoming: LanSoloFrameInput) => {
      if (closingRef.current || !isOnlineRef.current) return;
      if (typeof incoming.width === 'number' && incoming.width > 0) {
        latestFrameSizeRef.current.width = incoming.width;
      }
      if (typeof incoming.height === 'number' && incoming.height > 0) {
        latestFrameSizeRef.current.height = incoming.height;
      }

      const cid = (incoming.clientId || clientIdRef.current).trim();
      if (incoming.frameKind === 'dirty_tiles') {
        if (!hasValidBaseFrameRef.current && pendingCompositeQueueRef.current.length === 0) {
          browserLanBridgeClient.requestSoloKeyframe(cid, 'no_base_frame');
          return;
        }
        if (pendingCompositeQueueRef.current.length >= 16) {
          pendingCompositeQueueRef.current = [];
          hasValidBaseFrameRef.current = false;
          lastAppliedSeqRef.current = null;
          browserLanBridgeClient.requestSoloKeyframe(cid, 'delta_queue_overflow');
          return;
        }
        pendingCompositeQueueRef.current.push(incoming);
      } else {
        // Khung đầy đủ (keyframe): thay thế toàn bộ các frame cũ chưa kịp giải mã (latest-frame-wins)
        pendingCompositeQueueRef.current = [incoming];
      }

      drainCompositeQueue();
    },
    [drainCompositeQueue]
  );

  // Đăng ký kênh solo nhị phân (/ws-viewer, fallback SSE) + đo chất lượng đường truyền & giải phóng sạch khi thoát
  useEffect(() => {
    if (!isOnline || !clientId) {
      cleanupRenderPipeline();
      setLinkMetrics(null);
      effectiveProfileRef.current = 'lan_fast';
      setEffectiveProfile('lan_fast');
      if (clientId) {
        browserLanBridgeClient.clearSoloRemoteBuffer(clientId);
      }
      return;
    }
    lastAdaptSentAtRef.current = Date.now();
    lastAdaptPlanKeyRef.current = '';
    effectiveProfileRef.current = 'lan_fast';
    setEffectiveProfile('lan_fast');
    browserLanBridgeClient.startSoloLinkProbe(clientId);
    const unsubFrames = browserLanBridgeClient.subscribeSoloFrames(clientId, enqueueSoloFrame);
    const unsubMetrics = browserLanBridgeClient.subscribeSoloLinkMetrics(clientId, (snap) => {
      setLinkMetrics(snap);
    });
    return () => {
      unsubMetrics();
      unsubFrames();
      browserLanBridgeClient.stopSoloLinkProbe(clientId);
      cleanupRenderPipeline();
    };
  }, [clientKey, clientId, isOnline, enqueueSoloFrame, cleanupRenderPipeline]);

  // Phân loại đường truyền LAN/Wi-Fi & tự động điều chỉnh capture.config theo cooldown 4s (trừ khi user bấm Mượt/Nét)
  useEffect(() => {
    if (!isOnline || !clientId) return;

    const evaluateAndAdapt = () => {
      if (closingRef.current || !isOnlineRef.current) return;
      const metrics = linkMetrics ?? browserLanBridgeClient.getSoloLinkMetrics(clientId);
      const localStats = streamStatsRef.current;
      const measuredFps = localStats?.fps ?? metrics?.fps ?? 0;
      const measuredKbps = localStats?.kbps ?? metrics?.kbps ?? 0;
      const effectiveInFlight = Math.max(
        metrics?.inFlightFrames ?? 0,
        pendingCompositeQueueRef.current.length
      );
      const effectiveRttMs = metrics?.effectiveRttMs;
      const hasTelemetry =
        effectiveRttMs !== undefined ||
        measuredFps > 0 ||
        effectiveInFlight > 0 ||
        (metrics?.viewerBufferedBytes ?? 0) > 0;

      const nextProfile = hasTelemetry
        ? classifyLanNetworkProfile({
            rttMs: effectiveRttMs,
            inFlightFrames: effectiveInFlight,
            viewerBufferedBytes: metrics?.viewerBufferedBytes ?? 0,
            fps: measuredFps,
            targetFps: lastSentTargetFpsRef.current,
            currentProfile: effectiveProfileRef.current,
          })
        : effectiveProfileRef.current;

      if (nextProfile !== effectiveProfileRef.current) {
        effectiveProfileRef.current = nextProfile;
        setEffectiveProfile(nextProfile);
      }

      if (!soloStreamActive) return;
      if (!hasTelemetry && !forceNextAdaptRef.current) return;

      const plan = buildAdaptiveRemoteCapturePlan(
        nextProfile,
        effectiveTuningMode,
        qualityPreset
      );
      const planKey = `${plan.profile}:${plan.tuningMode}:${plan.qualityPreset}:${plan.maxWidth}:${plan.targetFps}:${plan.quality}`;
      const now = Date.now();
      const isForced = forceNextAdaptRef.current;

      if (!isForced && planKey === lastAdaptPlanKeyRef.current) {
        return;
      }
      if (
        !isForced &&
        now - lastAdaptSentAtRef.current < LAN_NETWORK_PROFILE_THRESHOLDS.adaptiveCooldownMs
      ) {
        return;
      }

      forceNextAdaptRef.current = false;
      lastAdaptSentAtRef.current = now;
      lastAdaptPlanKeyRef.current = planKey;
      lastSentTargetFpsRef.current = plan.targetFps;

      const mergedSnapshot: LanLinkMetricsSnapshot = {
        clientId,
        ...(metrics?.agentRttMs !== undefined ? { agentRttMs: metrics.agentRttMs } : {}),
        ...(metrics?.viewerRttMs !== undefined ? { viewerRttMs: metrics.viewerRttMs } : {}),
        ...(metrics?.ackRttMs !== undefined ? { ackRttMs: metrics.ackRttMs } : {}),
        ...(effectiveRttMs !== undefined ? { effectiveRttMs } : {}),
        inFlightFrames: effectiveInFlight,
        viewerBufferedBytes: metrics?.viewerBufferedBytes ?? 0,
        fps: measuredFps,
        kbps: measuredKbps,
        ...(metrics?.framesRxCount !== undefined ? { framesRxCount: metrics.framesRxCount } : {}),
        profile: nextProfile,
        updatedAt: new Date().toISOString(),
      };

      onApplyAdaptiveCaptureRef.current?.(plan, mergedSnapshot, { force: isForced });
    };

    evaluateAndAdapt();
    const timer = window.setInterval(evaluateAndAdapt, 1000);
    return () => window.clearInterval(timer);
  }, [isOnline, soloStreamActive, clientId, clientKey, linkMetrics, effectiveTuningMode, qualityPreset]);

  // Hỗ trợ nhận frame seed từ prop (khi chưa có /ws-viewer hoặc chạy mock offline) mà không lưu state base64
  useEffect(() => {
    if (!isOnline) return;
    const rawCandidate = frame.imageData || frame.url;
    if (!rawCandidate) return;
    const dedupKey = `${frame.framesRxCount ?? 0}:${frame.lastFrameAt ?? ''}:${rawCandidate.length}`;
    if (lastPropFrameKeyRef.current === dedupKey) return;
    lastPropFrameKeyRef.current = dedupKey;
    const nowIso = new Date().toISOString();
    enqueueSoloFrame({
      clientId,
      ...(frame.imageData ? { imageData: frame.imageData } : {}),
      ...(frame.url ? { url: frame.url } : {}),
      mimeType: frame.mimeType || 'image/jpeg',
      width: frame.width,
      height: frame.height,
      framesRxCount: frame.framesRxCount,
      lastFrameBytes: frame.lastFrameBytes,
      capturedAt: frame.capturedAt || nowIso,
      lastFrameAt: frame.lastFrameAt || nowIso,
    });
  }, [
    isOnline,
    clientId,
    clientKey,
    frame.imageData,
    frame.url,
    frame.mimeType,
    frame.width,
    frame.height,
    frame.framesRxCount,
    frame.lastFrameAt,
    frame.lastFrameBytes,
    frame.capturedAt,
    enqueueSoloFrame,
  ]);

  const emitInput = useCallback(
    (event: Omit<RemoteInputEventPayload, 'sentAt' | 'clientId' | 'seq' | 'timestamp'>) => {
      if (!isControl) return;
      inputSeqRef.current += 1;
      onSendInput(machine.topology.machineId, {
        ...event,
        clientId,
        seq: inputSeqRef.current,
        timestamp: Date.now(),
      });
    },
    [isControl, clientId, machine.topology.machineId, onSendInput]
  );

  const clearCompositionWatchdog = useCallback(() => {
    if (compositionWatchdogRef.current !== null) {
      window.clearTimeout(compositionWatchdogRef.current);
      compositionWatchdogRef.current = null;
    }
  }, []);

  const resetCompositionState = useCallback(() => {
    clearCompositionWatchdog();
    isComposingRef.current = false;
    if (imeInputRef.current) {
      imeInputRef.current.value = '';
    }
  }, [clearCompositionWatchdog]);

  const releaseModifierEntriesOnly = useCallback(() => {
    if (pressedModifiersRef.current.size === 0) return;
    const held = Array.from(pressedModifiersRef.current.values());
    pressedModifiersRef.current.clear();
    if (!isControl) return;
    for (const mod of held) {
      inputSeqRef.current += 1;
      onSendInput(machine.topology.machineId, {
        inputType: 'key_up',
        type: 'key_up',
        clientId,
        seq: inputSeqRef.current,
        timestamp: Date.now(),
        key: mod.key,
        code: mod.code,
        keyCode: mod.keyCode,
        ctrl: false,
        alt: false,
        shift: false,
        meta: false,
        ctrlKey: false,
        altKey: false,
        shiftKey: false,
        metaKey: false,
      });
    }
  }, [isControl, clientId, machine.topology.machineId, onSendInput]);

  const sendReleaseAll = useCallback(
    (opts?: {
      restoreIme?: boolean;
      reason?: string;
      showFeedback?: boolean;
      force?: boolean;
    }) => {
      const restoreIme = opts?.restoreIme ?? true;
      resetCompositionState();
      const held = Array.from(pressedModifiersRef.current.values());
      pressedModifiersRef.current.clear();

      if (isOnline && (opts?.force || isControl || imeSuspendedOnFocusRef.current)) {
        for (const mod of held) {
          inputSeqRef.current += 1;
          onSendInput(machine.topology.machineId, {
            inputType: 'key_up',
            type: 'key_up',
            clientId,
            seq: inputSeqRef.current,
            timestamp: Date.now(),
            key: mod.key,
            code: mod.code,
            keyCode: mod.keyCode,
            ctrl: false,
            alt: false,
            shift: false,
            meta: false,
            ctrlKey: false,
            altKey: false,
            shiftKey: false,
            metaKey: false,
          });
        }
        inputSeqRef.current += 1;
        onSendInput(machine.topology.machineId, {
          inputType: 'key_up',
          type: 'key_up',
          clientId,
          seq: inputSeqRef.current,
          timestamp: Date.now(),
          key: '',
          code: '',
          keyCode: 0,
          ctrl: false,
          alt: false,
          shift: false,
          meta: false,
          ctrlKey: false,
          altKey: false,
          shiftKey: false,
          metaKey: false,
          releaseAll: true,
          releaseModifiers: true,
          releaseKeys: true,
          disableLocalIme: restoreIme ? false : undefined,
          imeMode: restoreIme ? 'restore' : undefined,
          imeAction: restoreIme ? 'restore' : undefined,
          reason: opts?.reason ?? 'release_all',
        });
        if (restoreIme) {
          imeSuspendedOnFocusRef.current = false;
          onSetImeDisabled?.(machine.topology.machineId, false, opts?.reason ?? 'release_all');
        }
      }

      if (opts?.showFeedback) {
        setReleaseFeedbackActive(true);
        if (releaseFeedbackTimerRef.current !== null) {
          window.clearTimeout(releaseFeedbackTimerRef.current);
        }
        releaseFeedbackTimerRef.current = window.setTimeout(() => {
          releaseFeedbackTimerRef.current = null;
          setReleaseFeedbackActive(false);
        }, 1500);
      }
    },
    [isOnline, isControl, clientId, machine.topology.machineId, onSendInput, onSetImeDisabled, resetCompositionState]
  );

  const releasePressedModifiers = useCallback(() => {
    sendReleaseAll({ restoreIme: true, reason: 'blur_or_exit' });
  }, [sendReleaseAll]);
  releaseModifiersRef.current = releasePressedModifiers;

  const armCompositionWatchdog = useCallback(() => {
    clearCompositionWatchdog();
    compositionWatchdogRef.current = window.setTimeout(() => {
      compositionWatchdogRef.current = null;
      if (isComposingRef.current) {
        isComposingRef.current = false;
        if (imeInputRef.current) {
          imeInputRef.current.value = '';
        }
        releaseModifierEntriesOnly();
      }
    }, 2500);
  }, [clearCompositionWatchdog, releaseModifierEntriesOnly]);

  useEffect(() => {
    inputSeqRef.current = 0;
    pressedModifiersRef.current.clear();
    resetCompositionState();
    lastUnicodeEmitRef.current = null;
    imeSuspendedOnFocusRef.current = isControl && isOnline;
  }, [clientKey, isControl, isOnline, resetCompositionState]);

  useEffect(() => {
    if (!isOnline) {
      pressedModifiersRef.current.clear();
      resetCompositionState();
      imeSuspendedOnFocusRef.current = false;
    }
  }, [isOnline, clientKey, resetCompositionState]);

  // Nhả toàn bộ phím/modifier & khôi phục IME máy con khi mất focus hoặc ẩn tab; tạm khóa lại khi quay lại cửa sổ
  useEffect(() => {
    const onWinBlur = () => {
      sendReleaseAll({ restoreIme: true, reason: 'window_blur' });
    };
    const onWinFocus = () => {
      resetCompositionState();
      if (isControl && isOnline && !imeSuspendedOnFocusRef.current) {
        imeSuspendedOnFocusRef.current = true;
        onSetImeDisabled?.(machine.topology.machineId, true, 'window_focus');
      }
    };
    const onVisibility = () => {
      if (document.hidden) {
        sendReleaseAll({ restoreIme: true, reason: 'visibility_hidden' });
      } else if (isControl && isOnline && !imeSuspendedOnFocusRef.current) {
        resetCompositionState();
        imeSuspendedOnFocusRef.current = true;
        onSetImeDisabled?.(machine.topology.machineId, true, 'visibility_visible');
      }
    };
    window.addEventListener('blur', onWinBlur);
    window.addEventListener('focus', onWinFocus);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('blur', onWinBlur);
      window.removeEventListener('focus', onWinFocus);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [isControl, isOnline, machine.topology.machineId, onSetImeDisabled, resetCompositionState, sendReleaseAll]);

  useEffect(() => {
    return () => {
      clearCompositionWatchdog();
      if (releaseFeedbackTimerRef.current !== null) {
        window.clearTimeout(releaseFeedbackTimerRef.current);
        releaseFeedbackTimerRef.current = null;
      }
    };
  }, [clearCompositionWatchdog]);

  const focusInputSurface = useCallback(() => {
    if (isControl && imeInputRef.current) {
      imeInputRef.current.focus({ preventScroll: true });
      return;
    }
    surfaceRef.current?.focus({ preventScroll: true });
  }, [isControl]);

  // Tự focus khung điều khiển khi mở ở chế độ control (kèm rAF cho popup window mới mở)
  useEffect(() => {
    if (!isControl) return;
    focusInputSurface();
    const raf = requestAnimationFrame(() => {
      focusInputSurface();
    });
    return () => cancelAnimationFrame(raf);
  }, [isControl, clientKey, focusInputSurface]);

  // Bảo vệ khôi phục thumbnail toàn lớp & giải phóng buffer khi reload/đóng tab/popup
  useEffect(() => {
    const handleUnload = () => {
      if (!closingRef.current) {
        closingRef.current = true;
        cleanupRenderPipeline();
        browserLanBridgeClient.clearSoloRemoteBuffer(clientIdRef.current);
        onCloseRef.current();
      }
    };
    window.addEventListener('beforeunload', handleUnload);
    window.addEventListener('pagehide', handleUnload);
    return () => {
      window.removeEventListener('beforeunload', handleUnload);
      window.removeEventListener('pagehide', handleUnload);
      if (moveTimerRef.current !== null) {
        window.clearTimeout(moveTimerRef.current);
        moveTimerRef.current = null;
      }
      cleanupRenderPipeline();
    };
  }, [cleanupRenderPipeline]);

  // Esc luôn thoát modal & khôi phục thumbnail cho cả lớp; ArrowLeft/Right khi không focus điều khiển
  useEffect(() => {
    const handleGlobalKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        ev.stopPropagation();
        requestClose();
        return;
      }
      if (!surfaceFocused || !isControl) {
        if (ev.key === 'ArrowLeft' && onNavigatePrev) {
          ev.preventDefault();
          onNavigatePrev();
        } else if (ev.key === 'ArrowRight' && onNavigateNext) {
          ev.preventDefault();
          onNavigateNext();
        }
      }
    };

    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, [surfaceFocused, isControl, onNavigatePrev, onNavigateNext, requestClose]);

  const isSurfaceActive = () =>
    surfaceFocused ||
    (surfaceRef.current !== null && document.activeElement === surfaceRef.current) ||
    (imeInputRef.current !== null && document.activeElement === imeInputRef.current);

  const emitUnicodeText = useCallback(
    (rawText: string) => {
      if (!isControl || !rawText) return;
      const normalized = rawText.normalize('NFC');
      if (!normalized) return;
      const now = performance.now();
      const prev = lastUnicodeEmitRef.current;
      if (prev && prev.text === normalized && now - prev.at < 30) {
        return;
      }
      lastUnicodeEmitRef.current = { text: normalized, at: now };
      emitInput({
        inputType: 'text_input',
        type: 'text_input',
        key: normalized,
        char: normalized,
        text: normalized,
        unicode: true,
        ctrl: false,
        alt: false,
        shift: false,
        meta: false,
        ctrlKey: false,
        altKey: false,
        shiftKey: false,
        metaKey: false,
      });
    },
    [isControl, emitInput]
  );

  const handleCompositionStart = () => {
    isComposingRef.current = true;
    lastCompositionEventAtRef.current = performance.now();
    armCompositionWatchdog();
  };

  const handleCompositionUpdate = () => {
    isComposingRef.current = true;
    lastCompositionEventAtRef.current = performance.now();
    armCompositionWatchdog();
  };

  const handleCompositionEnd = (ev: React.CompositionEvent<HTMLTextAreaElement>) => {
    clearCompositionWatchdog();
    isComposingRef.current = false;
    lastCompositionEventAtRef.current = performance.now();
    const committed = ev.data || imeInputRef.current?.value || '';
    if (imeInputRef.current) {
      imeInputRef.current.value = '';
    }
    // Giải phóng mọi modifier còn sót sau compositionend để không kẹt Shift/Ctrl/Alt
    releaseModifierEntriesOnly();
    if (!isControl || !committed) return;
    emitUnicodeText(committed);
  };

  const handleImePaste = (ev: React.ClipboardEvent<HTMLTextAreaElement>) => {
    if (!isControl) return;
    ev.preventDefault();
    const pasted = ev.clipboardData?.getData('text') ?? '';
    if (pasted) emitUnicodeText(pasted);
  };

  const buildKeyboardEventPayload = (
    ev: React.KeyboardEvent<HTMLDivElement>,
    inputType: 'key_down' | 'key_up'
  ): Omit<RemoteInputEventPayload, 'sentAt' | 'clientId' | 'seq' | 'timestamp'> => {
    const keyCode = ev.keyCode || ev.which || 0;
    const isModifierOnly =
      ev.key === 'Control' || ev.key === 'Alt' || ev.key === 'Shift' || ev.key === 'Meta';
    const isPrintable =
      !isModifierOnly &&
      ev.key.length === 1 &&
      !ev.ctrlKey &&
      !ev.altKey &&
      !ev.metaKey;
    return {
      inputType,
      type: inputType,
      key: ev.key,
      code: ev.code,
      keyCode,
      ...(isPrintable ? { char: ev.key } : {}),
      ctrl: ev.ctrlKey,
      alt: ev.altKey,
      shift: ev.shiftKey,
      meta: ev.metaKey,
      ctrlKey: ev.ctrlKey,
      altKey: ev.altKey,
      shiftKey: ev.shiftKey,
      metaKey: ev.metaKey,
      repeat: ev.repeat,
    };
  };

  // Nguồn phát bàn phím duy nhất là key_down / key_up cho phím thường và text_input Unicode sạch cho IME tiếng Việt
  const handleSurfaceKeyDown = (ev: React.KeyboardEvent<HTMLDivElement>) => {
    if (ev.key === 'Escape') {
      ev.preventDefault();
      ev.stopPropagation();
      sendReleaseAll({ restoreIme: true, reason: 'escape' });
      requestClose();
      return;
    }
    if (!isControl || !isSurfaceActive()) return;
    const now = performance.now();
    // Tự phục hồi nếu compositionend bị bộ gõ/OS nuốt khiến isComposingRef kẹt true
    if (
      isComposingRef.current &&
      !ev.nativeEvent.isComposing &&
      ev.key !== 'Process' &&
      ev.keyCode !== 229 &&
      now - lastCompositionEventAtRef.current >= 300
    ) {
      resetCompositionState();
    }
    // Đang tổ hợp tiếng Việt qua bộ gõ máy chủ (IME composition): không bắn Process/Backspace lặp hay sửa dấu
    if (
      ev.nativeEvent.isComposing ||
      isComposingRef.current ||
      ev.key === 'Process' ||
      ev.keyCode === 229
    ) {
      return;
    }
    // Chặn Backspace lặp sinh ra ngay sát phiên composition để tránh vòng lặp xóa chữ
    if (
      ev.key === 'Backspace' &&
      ev.repeat &&
      now - lastCompositionEventAtRef.current < 150
    ) {
      ev.preventDefault();
      return;
    }
    // Ký tự Unicode tiếng Việt gửi trực tiếp từ bộ gõ OS (không kèm modifier): bắn 1 gói text_input Unicode sạch
    if (
      ev.key.length === 1 &&
      ev.key.charCodeAt(0) > 127 &&
      !ev.ctrlKey &&
      !ev.altKey &&
      !ev.metaKey
    ) {
      ev.preventDefault();
      emitUnicodeText(ev.key);
      return;
    }
    ev.preventDefault();
    if (
      ev.key === 'Control' ||
      ev.key === 'Alt' ||
      ev.key === 'Shift' ||
      ev.key === 'Meta'
    ) {
      const modKey = ev.code || ev.key;
      pressedModifiersRef.current.set(modKey, {
        key: ev.key,
        code: ev.code,
        keyCode: ev.keyCode || ev.which || 0,
      });
    }
    emitInput(buildKeyboardEventPayload(ev, 'key_down'));
  };

  const handleSurfaceKeyUp = (ev: React.KeyboardEvent<HTMLDivElement>) => {
    if (ev.key === 'Escape') return;
    const isMod =
      ev.key === 'Control' ||
      ev.key === 'Alt' ||
      ev.key === 'Shift' ||
      ev.key === 'Meta';
    if (isMod) {
      pressedModifiersRef.current.delete(ev.code || ev.key);
    }
    if (
      !isMod &&
      (ev.nativeEvent.isComposing ||
        isComposingRef.current ||
        ev.key === 'Process' ||
        ev.keyCode === 229)
    ) {
      return;
    }
    if (
      ev.key.length === 1 &&
      ev.key.charCodeAt(0) > 127 &&
      !ev.ctrlKey &&
      !ev.altKey &&
      !ev.metaKey
    ) {
      return;
    }
    if (!isControl || !isSurfaceActive()) return;
    ev.preventDefault();
    emitInput(buildKeyboardEventPayload(ev, 'key_up'));
  };

  const sendHotkey = (combo: {
    key: string;
    code: string;
    keyCode: number;
    ctrlKey?: boolean;
    altKey?: boolean;
  }) => {
    if (!isControl) return;
    const mods: Array<{ key: string; code: string; keyCode: number }> = [];
    if (combo.ctrlKey) mods.push({ key: 'Control', code: 'ControlLeft', keyCode: 17 });
    if (combo.altKey) mods.push({ key: 'Alt', code: 'AltLeft', keyCode: 18 });

    for (const m of mods) {
      emitInput({
        inputType: 'key_down',
        type: 'key_down',
        key: m.key,
        code: m.code,
        keyCode: m.keyCode,
        ctrl: Boolean(combo.ctrlKey && m.key === 'Control'),
        alt: Boolean(combo.altKey && m.key === 'Alt'),
        shift: false,
        meta: false,
        ctrlKey: Boolean(combo.ctrlKey && m.key === 'Control'),
        altKey: Boolean(combo.altKey && m.key === 'Alt'),
        shiftKey: false,
        metaKey: false,
      });
    }
    emitInput({
      inputType: 'key_down',
      type: 'key_down',
      key: combo.key,
      code: combo.code,
      keyCode: combo.keyCode,
      ctrl: Boolean(combo.ctrlKey),
      alt: Boolean(combo.altKey),
      shift: false,
      meta: combo.key === 'Meta',
      ctrlKey: Boolean(combo.ctrlKey),
      altKey: Boolean(combo.altKey),
      shiftKey: false,
      metaKey: combo.key === 'Meta',
    });
    emitInput({
      inputType: 'key_up',
      type: 'key_up',
      key: combo.key,
      code: combo.code,
      keyCode: combo.keyCode,
      ctrl: Boolean(combo.ctrlKey),
      alt: Boolean(combo.altKey),
      shift: false,
      meta: false,
      ctrlKey: Boolean(combo.ctrlKey),
      altKey: Boolean(combo.altKey),
      shiftKey: false,
      metaKey: false,
    });
    for (const m of [...mods].reverse()) {
      emitInput({
        inputType: 'key_up',
        type: 'key_up',
        key: m.key,
        code: m.code,
        keyCode: m.keyCode,
        ctrl: false,
        alt: false,
        shift: false,
        meta: false,
        ctrlKey: false,
        altKey: false,
        shiftKey: false,
        metaKey: false,
      });
    }
    focusInputSurface();
  };

  const flushMouseMove = useCallback(
    (clientX: number, clientY: number) => {
      const coords = computeScaledCoords(
        clientX,
        clientY,
        surfaceRef.current,
        canvasRef.current,
        latestFrameSizeRef.current.width ?? frame.width,
        latestFrameSizeRef.current.height ?? frame.height,
        dpiScale
      );
      if (!coords) return;
      const nx = Number(coords.x.toFixed(4));
      const ny = Number(coords.y.toFixed(4));
      emitInput({
        inputType: 'mouse_move',
        x: nx,
        y: ny,
        nx,
        ny,
        nativeX: coords.nativeX,
        nativeY: coords.nativeY,
        sourceWidth: coords.sourceWidth,
        sourceHeight: coords.sourceHeight,
        ...(coords.dpiScale !== undefined ? { dpiScale: coords.dpiScale } : {}),
      });
    },
    [emitInput, frame.width, frame.height, dpiScale]
  );

  const handleMouseMove = (ev: React.MouseEvent<HTMLDivElement>) => {
    if (!isControl) return;
    const now = performance.now();
    const elapsed = now - lastMoveSentRef.current;
    if (elapsed >= MOUSE_MOVE_THROTTLE_MS) {
      if (moveTimerRef.current !== null) {
        window.clearTimeout(moveTimerRef.current);
        moveTimerRef.current = null;
      }
      lastMoveSentRef.current = now;
      pendingMoveRef.current = null;
      flushMouseMove(ev.clientX, ev.clientY);
      return;
    }
    pendingMoveRef.current = { clientX: ev.clientX, clientY: ev.clientY };
    if (moveTimerRef.current === null) {
      const delay = Math.max(4, Math.ceil(MOUSE_MOVE_THROTTLE_MS - elapsed));
      moveTimerRef.current = window.setTimeout(() => {
        moveTimerRef.current = null;
        const pending = pendingMoveRef.current;
        if (!pending) return;
        lastMoveSentRef.current = performance.now();
        pendingMoveRef.current = null;
        flushMouseMove(pending.clientX, pending.clientY);
      }, delay);
    }
  };

  const handleMouseDown = (ev: React.MouseEvent<HTMLDivElement>) => {
    if (!isControl) return;
    ev.stopPropagation();
    ev.preventDefault();
    focusInputSurface();
    const coords = computeScaledCoords(
      ev.clientX,
      ev.clientY,
      surfaceRef.current,
      canvasRef.current,
      latestFrameSizeRef.current.width ?? frame.width,
      latestFrameSizeRef.current.height ?? frame.height,
      dpiScale
    );
    if (!coords) return;
    const nx = Number(coords.x.toFixed(4));
    const ny = Number(coords.y.toFixed(4));
    emitInput({
      inputType: 'mouse_down',
      x: nx,
      y: ny,
      nx,
      ny,
      nativeX: coords.nativeX,
      nativeY: coords.nativeY,
      sourceWidth: coords.sourceWidth,
      sourceHeight: coords.sourceHeight,
      ...(coords.dpiScale !== undefined ? { dpiScale: coords.dpiScale } : {}),
      button: mapButton(ev.button),
    });
  };

  const handleMouseUp = (ev: React.MouseEvent<HTMLDivElement>) => {
    if (!isControl) return;
    ev.stopPropagation();
    ev.preventDefault();
    const coords = computeScaledCoords(
      ev.clientX,
      ev.clientY,
      surfaceRef.current,
      canvasRef.current,
      latestFrameSizeRef.current.width ?? frame.width,
      latestFrameSizeRef.current.height ?? frame.height,
      dpiScale
    );
    if (!coords) return;
    const nx = Number(coords.x.toFixed(4));
    const ny = Number(coords.y.toFixed(4));
    emitInput({
      inputType: 'mouse_up',
      x: nx,
      y: ny,
      nx,
      ny,
      nativeX: coords.nativeX,
      nativeY: coords.nativeY,
      sourceWidth: coords.sourceWidth,
      sourceHeight: coords.sourceHeight,
      ...(coords.dpiScale !== undefined ? { dpiScale: coords.dpiScale } : {}),
      button: mapButton(ev.button),
    });
  };

  // Nguồn phát nút chuột duy nhất là mouse_down / mouse_up — tránh gửi chồng mouse_click/mouse_dblclick gây double-click.
  const handleClick = (ev: React.MouseEvent<HTMLDivElement>) => {
    if (!isControl) return;
    ev.stopPropagation();
    focusInputSurface();
  };

  const handleDoubleClick = (ev: React.MouseEvent<HTMLDivElement>) => {
    if (!isControl) return;
    ev.stopPropagation();
    ev.preventDefault();
    focusInputSurface();
  };

  const handleWheel = (ev: React.WheelEvent<HTMLDivElement>) => {
    if (!isControl) return;
    const coords = computeScaledCoords(
      ev.clientX,
      ev.clientY,
      surfaceRef.current,
      canvasRef.current,
      latestFrameSizeRef.current.width ?? frame.width,
      latestFrameSizeRef.current.height ?? frame.height,
      dpiScale
    );
    const nx = coords ? Number(coords.x.toFixed(4)) : undefined;
    const ny = coords ? Number(coords.y.toFixed(4)) : undefined;
    emitInput({
      inputType: 'mouse_wheel',
      x: nx,
      y: ny,
      nx,
      ny,
      nativeX: coords?.nativeX,
      nativeY: coords?.nativeY,
      sourceWidth: coords?.sourceWidth,
      sourceHeight: coords?.sourceHeight,
      ...(coords?.dpiScale !== undefined ? { dpiScale: coords.dpiScale } : {}),
      deltaY: ev.deltaY,
    });
  };

  const effectiveCursorClass = isControl
    ? CURSOR_CSS_CLASS_MAP[cursorCss] ?? 'cursor-default'
    : 'cursor-default';

  const resolutionLabel = resolutionDisplay
    ? `${resolutionDisplay.width}×${resolutionDisplay.height}`
    : typeof frame.width === 'number' &&
      frame.width > 0 &&
      typeof frame.height === 'number' &&
      frame.height > 0
    ? `${Math.round(frame.width)}×${Math.round(frame.height)}`
    : null;

  return (
    <div
      ref={rootRef}
      className="fixed inset-0 z-[100] flex h-screen w-screen flex-col overflow-hidden bg-neutral-950 text-slate-100 select-none"
    >
      {/* Thanh trạng thái & điều khiển cố định hàng trên (không đè lên màn hình máy con, luôn hiển thị 100%) */}
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-slate-900 px-3 py-1.5">
        {/* Thông tin máy ngắn gọn & chuyển máy */}
        <div className="flex shrink-0 items-center gap-1.5 pr-1">
          {(onNavigatePrev || onNavigateNext) && (
            <div className="flex items-center gap-0.5 rounded-md border border-slate-700/80 bg-slate-950/70 p-0.5">
              <button
                type="button"
                title="Máy trước (←)"
                disabled={!onNavigatePrev}
                onClick={onNavigatePrev}
                className="inline-flex h-6 w-6 items-center justify-center rounded text-slate-300 hover:bg-slate-800 hover:text-white disabled:opacity-35"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              {positionLabel && (
                <span className="px-1 font-mono text-[10px] text-slate-400">
                  {positionLabel}
                </span>
              )}
              <button
                type="button"
                title="Máy tiếp theo (→)"
                disabled={!onNavigateNext}
                onClick={onNavigateNext}
                className="inline-flex h-6 w-6 items-center justify-center rounded text-slate-300 hover:bg-slate-800 hover:text-white disabled:opacity-35"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
          <span
            className={`h-2 w-2 shrink-0 rounded-full ${
              isOnline ? 'bg-emerald-400' : 'bg-slate-500'
            }`}
            title={isOnline ? 'Đang kết nối' : 'Ngoại tuyến'}
          />
          <span className="max-w-36 truncate font-mono text-xs font-semibold text-white">
            {machine.topology.machineName}
          </span>
          {resolutionLabel && (
            <span className="hidden font-mono text-[10px] text-slate-400 md:inline">
              {resolutionLabel}
            </span>
          )}
          {streamStats && isOnline && (
            <span className="hidden font-mono text-[10px] text-slate-400 xl:inline">
              {streamStats.fps} fps · {streamStats.kbps} KB/s
            </span>
          )}
          {isOnline && (() => {
            const activePlan = buildAdaptiveRemoteCapturePlan(
              effectiveProfile,
              effectiveTuningMode,
              qualityPreset
            );
            const badge = PROFILE_BADGE_MAP[effectiveProfile];
            const displayRtt = linkMetrics?.effectiveRttMs;
            const displayFps = streamStats?.fps ?? linkMetrics?.fps;
            const rttText = displayRtt !== undefined ? `${displayRtt}ms` : '--ms';
            const fpsText =
              typeof displayFps === 'number' && displayFps > 0 ? `${displayFps}fps` : `${activePlan.targetFps}fps`;
            const detailTitle = [
              `Hồ sơ: ${badge.label}`,
              displayRtt !== undefined ? `RTT tổng: ${displayRtt}ms` : null,
              linkMetrics?.agentRttMs !== undefined ? `Agent WS: ${linkMetrics.agentRttMs}ms` : null,
              linkMetrics?.viewerRttMs !== undefined ? `Viewer: ${linkMetrics.viewerRttMs}ms` : null,
              linkMetrics?.ackRttMs !== undefined ? `ACK: ${linkMetrics.ackRttMs}ms` : null,
              `inFlight: ${linkMetrics?.inFlightFrames ?? 0}`,
              streamStats ? `${streamStats.kbps} KB/s` : null,
              `Mục tiêu: ${activePlan.summaryTag}`,
            ]
              .filter(Boolean)
              .join(' · ');
            return (
              <span
                title={detailTitle}
                className={`inline-flex shrink-0 items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[10px] font-medium ${badge.toneClass}`}
              >
                <span>{badge.label}</span>
                <span>·</span>
                <span>{rttText}</span>
                <span>·</span>
                <span>{activePlan.downshifted ? activePlan.summaryTag : fpsText}</span>
              </span>
            );
          })()}
          {soloStreamActive && isOnline && (
            <Radio
              className="h-3 w-3 shrink-0 animate-pulse text-amber-400"
              aria-label="Solo Stream"
            />
          )}
        </div>

        <span className="hidden h-4 w-px bg-slate-700/80 sm:inline-block" />

        {/* Bộ chọn độ nét nhỏ gọn */}
        {onSetQualityPreset && (
          <div
            role="group"
            aria-label="Chất lượng hình ảnh"
            className="inline-flex shrink-0 items-center rounded-md border border-slate-700/80 bg-slate-950/70 p-0.5"
          >
            {QUALITY_PRESET_OPTIONS.map((opt) => {
              const active = qualityPreset === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  disabled={!isOnline}
                  onClick={() => {
                    lastAdaptSentAtRef.current = Date.now();
                    lastAdaptPlanKeyRef.current = '';
                    onSetQualityPreset(opt.value);
                    surfaceRef.current?.focus({ preventScroll: true });
                  }}
                  className={`whitespace-nowrap rounded px-2 py-0.5 text-[11px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                    active
                      ? 'bg-amber-500 text-slate-950'
                      : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        )}

        {/* Chế độ thích ứng mạng thủ công: Tự động / Mượt / Nét */}
        <div
          role="group"
          aria-label="Chế độ thích ứng đường truyền"
          className="inline-flex shrink-0 items-center rounded-md border border-slate-700/80 bg-slate-950/70 p-0.5"
        >
          {TUNING_MODE_OPTIONS.map((opt) => {
            const active = effectiveTuningMode === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                disabled={!isOnline}
                title={opt.title}
                onClick={() => {
                  forceNextAdaptRef.current = true;
                  lastAdaptPlanKeyRef.current = '';
                  setLocalTuningMode(opt.value);
                  onSetTuningMode?.(opt.value);
                  surfaceRef.current?.focus({ preventScroll: true });
                }}
                className={`whitespace-nowrap rounded px-2 py-0.5 text-[11px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                  active
                    ? 'bg-emerald-500 text-slate-950'
                    : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        {/* Chế độ Chỉ xem / Điều khiển */}
        <div className="inline-flex shrink-0 rounded-md border border-slate-700/80 bg-slate-950/70 p-0.5">
          <button
            type="button"
            onClick={() => {
              onSetMode('view_only');
              surfaceRef.current?.focus({ preventScroll: true });
            }}
            className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium transition-colors ${
              mode === 'view_only'
                ? 'bg-slate-700 text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Eye className="h-3 w-3" />
            Xem
          </button>
          <button
            type="button"
            disabled={!isOnline}
            onClick={() => {
              onSetMode('control');
              setTimeout(() => surfaceRef.current?.focus({ preventScroll: true }), 0);
            }}
            className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
              mode === 'control'
                ? 'bg-sky-600 text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <MousePointerClick className="h-3 w-3" />
            Điều khiển
          </button>
        </div>

        {/* Phím tắt nhanh */}
        {isControl && (
          <div className="hidden shrink-0 items-center gap-1 lg:inline-flex">
            <button
              type="button"
              onClick={() => sendHotkey({ key: 'Tab', code: 'Tab', keyCode: 9, altKey: true })}
              className="rounded border border-slate-700/80 bg-slate-800/80 px-1.5 py-0.5 font-mono text-[10px] text-slate-200 hover:bg-slate-700"
            >
              Alt+Tab
            </button>
            <button
              type="button"
              onClick={() => sendHotkey({ key: 'Meta', code: 'MetaLeft', keyCode: 91 })}
              className="rounded border border-slate-700/80 bg-slate-800/80 px-1.5 py-0.5 font-mono text-[10px] text-slate-200 hover:bg-slate-700"
            >
              Win
            </button>
            <button
              type="button"
              onClick={() =>
                sendHotkey({ key: 'Delete', code: 'Delete', keyCode: 46, ctrlKey: true, altKey: true })
              }
              className="rounded border border-slate-700/80 bg-slate-800/80 px-1.5 py-0.5 font-mono text-[10px] text-slate-200 hover:bg-slate-700"
            >
              Ctrl+Alt+Del
            </button>
          </div>
        )}

        <span className="hidden h-4 w-px bg-slate-700/80 sm:inline-block" />

        {/* Cứu hộ nhả toàn bộ phím/modifier & khôi phục IME máy con */}
        <button
          type="button"
          disabled={!isOnline}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            sendReleaseAll({
              restoreIme: true,
              reason: 'manual_release_all',
              showFeedback: true,
              force: true,
            });
            setTimeout(() => focusInputSurface(), 0);
          }}
          title="Cứu hộ bàn phím: nhả toàn bộ phím/modifier & khôi phục IME (release_all)"
          className={`inline-flex shrink-0 items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
            releaseFeedbackActive
              ? 'border-emerald-500/50 bg-emerald-900/70 text-emerald-200'
              : 'border-slate-700/80 bg-slate-800/80 text-slate-200 hover:bg-slate-700'
          }`}
        >
          <Keyboard className="h-3 w-3" />
          {releaseFeedbackActive ? 'Đã nhả' : 'Nhả phím'}
        </button>

        {/* Đổi cursor mặc định (default) */}
        <button
          type="button"
          onClick={() => {
            onResetCursor?.();
            focusInputSurface();
          }}
          title="Đưa con trỏ chuột về mũi tên mặc định (default)"
          className="inline-flex shrink-0 items-center gap-1 rounded-md border border-slate-700/80 bg-slate-800/80 px-2 py-1 text-[11px] font-medium text-slate-200 hover:bg-slate-700"
        >
          <MousePointer2 className="h-3 w-3" />
          Cursor default
        </button>

        {/* Chế độ thu nhỏ (thumbnail) & khôi phục lưới lớp */}
        <button
          type="button"
          onClick={() => requestClose(onSwitchToThumbnail)}
          title="Chuyển về chế độ thu nhỏ (thumbnail) cho lưới lớp"
          className="inline-flex shrink-0 items-center gap-1 rounded-md border border-slate-700/80 bg-slate-800/80 px-2 py-1 text-[11px] font-medium text-slate-200 hover:bg-slate-700"
        >
          <Grid className="h-3 w-3" />
          Thu nhỏ
        </button>

        {onToggleLock && isOnline && (
          <button
            type="button"
            onClick={() => {
              onToggleLock(machine.topology.machineId, !isLocked);
              surfaceRef.current?.focus({ preventScroll: true });
            }}
            title={isLocked ? 'Mở khóa máy' : 'Khóa máy'}
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-slate-700/80 bg-slate-800/80 text-slate-200 hover:bg-slate-700"
          >
            {isLocked ? (
              <Unlock className="h-3.5 w-3.5 text-emerald-400" />
            ) : (
              <Lock className="h-3.5 w-3.5 text-amber-400" />
            )}
          </button>
        )}

        {/* Toàn màn hình trình duyệt */}
        <button
          type="button"
          onClick={toggleFullscreen}
          title={isFullscreen ? 'Thu gọn khỏi toàn màn hình' : 'Phóng toàn màn hình (ẩn thanh trình duyệt)'}
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-slate-700/80 bg-slate-800/80 text-slate-200 hover:bg-slate-700"
        >
          {isFullscreen ? (
            <Minimize2 className="h-3.5 w-3.5" />
          ) : (
            <Maximize2 className="h-3.5 w-3.5" />
          )}
        </button>

        {/* Thoát / Dừng điều khiển (ESC / remote.stop) */}
        <button
          type="button"
          onClick={() => requestClose()}
          aria-label="Thoát và dừng điều khiển từ xa"
          title="Dừng điều khiển (remote.stop) & khôi phục lưới lớp (ESC)"
          className="inline-flex shrink-0 items-center gap-1 rounded-md bg-rose-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-rose-500"
        >
          <X className="h-3.5 w-3.5" />
          Thoát (ESC)
        </button>
      </header>

      {/* Cảnh báo cố định phía trên khung ảnh (không đè lên màn hình máy con) */}
      {disconnectedNotice && (
        <div className="flex shrink-0 items-center justify-center gap-2 border-b border-amber-500/30 bg-amber-950/90 px-3 py-1 text-xs text-amber-200">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">{disconnectedNotice}</span>
        </div>
      )}

      {/* Khung screen.frame chỉ chiếm phần bên dưới thanh trên (flex-1 min-h-0), tính (px, py) trực tiếp theo rect vùng này */}
      <div
        ref={surfaceRef}
        tabIndex={0}
        onFocus={() => setSurfaceFocused(true)}
        onBlur={(e) => {
          const next = e.relatedTarget as Node | null;
          if (
            next &&
            (next === imeInputRef.current || next === surfaceRef.current)
          ) {
            return;
          }
          setSurfaceFocused(false);
          sendReleaseAll({ restoreIme: true, reason: 'surface_blur' });
        }}
        onKeyDown={handleSurfaceKeyDown}
        onKeyUp={handleSurfaceKeyUp}
        onMouseMove={handleMouseMove}
        onMouseDown={(e) => {
          handleMouseDown(e);
          if (isControl) focusInputSurface();
        }}
        onMouseUp={handleMouseUp}
        onClick={(e) => {
          handleClick(e);
          if (isControl) focusInputSurface();
        }}
        onDoubleClick={handleDoubleClick}
        onWheel={handleWheel}
        onContextMenu={(e) => {
          if (isControl) {
            e.preventDefault();
            e.stopPropagation();
          }
        }}
        className={`flex min-h-0 w-full flex-1 items-center justify-center overflow-hidden bg-neutral-950 outline-none ${effectiveCursorClass}`}
      >
        {/* Vùng nhận IME tiếng Việt ẩn ngoài luồng layout để bắt compositionend/paste Unicode sạch */}
        <textarea
          ref={imeInputRef}
          aria-hidden="true"
          tabIndex={-1}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
          onCompositionStart={handleCompositionStart}
          onCompositionUpdate={handleCompositionUpdate}
          onCompositionEnd={handleCompositionEnd}
          onPaste={handleImePaste}
          onChange={(e) => {
            if (!isComposingRef.current && e.target.value) {
              e.target.value = '';
            }
          }}
          className="pointer-events-none fixed -left-[9999px] top-0 h-px w-px opacity-0"
        />
        <canvas
          ref={canvasRef}
          aria-label={machine.topology.machineName}
          className={
            isOnline && hasFrame && !imgLoadError
              ? 'h-full w-full object-contain'
              : 'hidden'
          }
        />
        {isOnline && (!hasFrame || imgLoadError) ? (
          <div className="flex flex-col items-center gap-2 px-6 py-10 text-center text-slate-400">
            <Eye className="h-10 w-10 text-slate-600" />
            <p className="text-sm font-medium text-slate-300">
              {imgLoadError || frame.lastFrameError
                ? `Lỗi giải mã khung hình từ ${machine.topology.machineName}`
                : `Đang chờ khung hình chất lượng cao từ ${machine.topology.machineName}`}
            </p>
          </div>
        ) : !isOnline ? (
          <div className="flex flex-col items-center gap-2 px-6 py-10 text-center text-slate-500">
            <MonitorOff className="h-10 w-10" />
            <p className="text-sm">Máy trạm đang ngoại tuyến</p>
          </div>
        ) : null}
      </div>
    </div>
  );
};
