import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { eventBus } from '../../../core/event-bus/EventBus';
import {
  browserLanBridgeClient,
  LAN_CURSOR_STATE_EVENT,
  LAN_SESSIONS_SYNCED_EVENT,
  LanCursorStateSnapshot,
} from '../../../network-connector/lan-bridge/browserLanBridgeClient';
import {
  AdaptiveRemoteCapturePlan,
  isSimulatedClientId,
  LAN_NETWORK_PROFILE_THRESHOLDS,
  LanLinkMetricsSnapshot,
  RemoteCssCursor,
  RemoteTuningMode,
} from '../../../network-connector/lan-bridge/protocol';
import { remoteControlSessionManager } from '../../../network-connector/lan-bridge/remoteControlSession';
import { LanClientSession } from '../../../network-connector/lan-bridge/sessionRegistry';
import {
  mapRemoteInputToLapClientEvent,
  REMOTE_QUALITY_PRESETS,
} from '../../logic/class-monitor/class-monitor.service';
import {
  MonitorMachineNode,
  RemoteInputEventPayload,
  RemoteQualityPreset,
} from '../../logic/class-monitor/types';
import { RemoteViewerModal } from './RemoteViewerModal';

function makeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

function postBridgeDownlink(
  baseUrl: string,
  body: Record<string, unknown>,
  keepalive = false
): void {
  const endpoint = `${baseUrl}/api/lan-bridge/send`;
  const json = JSON.stringify(body);
  if (keepalive && typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
    try {
      const blob = new Blob([json], { type: 'application/json' });
      if (navigator.sendBeacon(endpoint, blob)) {
        return;
      }
    } catch {
      // Rơi về fetch keepalive bên dưới
    }
  }
  void fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: json,
    keepalive,
  }).catch(() => {
    // Bỏ qua lỗi mạng thoáng qua khi đóng cửa sổ
  });
}

export const StandaloneRemoteViewer: React.FC = () => {
  const params = useMemo(() => {
    const sp = new URLSearchParams(window.location.search);
    return {
      clientId: (sp.get('clientId') ?? '').trim(),
      machineId: (sp.get('machineId') ?? sp.get('clientId') ?? '').trim(),
      machineName: (sp.get('machineName') ?? sp.get('clientId') ?? 'Máy con').trim(),
      campusId: (sp.get('campusId') ?? '').trim() || undefined,
      classId: (sp.get('classId') ?? '').trim() || undefined,
      sessionId: (sp.get('sessionId') ?? '').trim() || undefined,
    };
  }, []);

  const [sessions, setSessions] = useState<LanClientSession[]>(() =>
    browserLanBridgeClient.getSessions()
  );
  const [frameMeta, setFrameMeta] = useState<
    | {
        width?: number;
        height?: number;
        activeApp?: string;
        windowTitle?: string;
        lastFrameError?: string;
      }
    | undefined
  >(() => {
    const snap = params.clientId
      ? browserLanBridgeClient.getLatestScreenFrame(params.clientId)
      : undefined;
    if (!snap) return undefined;
    return {
      width: snap.width,
      height: snap.height,
      activeApp: snap.activeApp,
      windowTitle: snap.windowTitle,
      lastFrameError: snap.lastFrameError,
    };
  });
  const [mode, setMode] = useState<'view_only' | 'control'>('control');
  const [qualityPreset, setQualityPreset] = useState<RemoteQualityPreset>('auto');
  const [tuningMode, setTuningMode] = useState<RemoteTuningMode>('auto');
  const [soloStreamActive, setSoloStreamActive] = useState<boolean>(false);
  const [disconnectedNotice, setDisconnectedNotice] = useState<string | null>(null);
  const lastAdaptSentAtRef = useRef<number>(0);
  const lastAdaptPlanKeyRef = useRef<string>('');
  const [bridgeConnected, setBridgeConnected] = useState<boolean>(() =>
    browserLanBridgeClient.isConnected()
  );

  const soloStartedRef = useRef(false);
  const restoredRef = useRef(false);
  const sessionsRef = useRef<LanClientSession[]>(sessions);
  sessionsRef.current = sessions;
  const sessionEpochRef = useRef<number>(0);
  const controlLockedRef = useRef<boolean>(false);
  const lastMoveTxLogAtRef = useRef<number>(0);
  const frameTimestampsRef = useRef<number[]>([]);
  const lastFpsUpdateAtRef = useRef<number>(0);
  const [estimatedFps, setEstimatedFps] = useState<number | undefined>(undefined);
  const [controlDisabledNotice, setControlDisabledNotice] = useState<string | null>(null);
  const [cursorCss, setCursorCss] = useState<RemoteCssCursor>('default');
  const [cursorDpiScale, setCursorDpiScale] = useState<number | undefined>(undefined);

  useEffect(() => {
    document.title = `LapManager — Điều khiển: ${params.machineName}`;
  }, [params.machineName]);

  useEffect(() => {
    browserLanBridgeClient.start();
    const offSessions = eventBus.on<{ sessions?: LanClientSession[] }>(
      'standalone-remote-viewer',
      LAN_SESSIONS_SYNCED_EVENT,
      (env) => {
        setSessions(env.payload?.sessions ?? browserLanBridgeClient.getSessions());
        setBridgeConnected(browserLanBridgeClient.isConnected());
      }
    );
    const timer = window.setInterval(() => {
      setBridgeConnected(browserLanBridgeClient.isConnected());
      setSessions(browserLanBridgeClient.getSessions());
    }, 1000);
    return () => {
      window.clearInterval(timer);
      offSessions();
    };
  }, []);

  const targetSession = useMemo(() => {
    const cidLower = params.clientId.toLowerCase();
    return (
      sessions.find((s) => s.clientId.trim().toLowerCase() === cidLower) ??
      sessions.find(
        (s) => s.machineName?.trim().toLowerCase() === params.machineName.toLowerCase()
      )
    );
  }, [sessions, params.clientId, params.machineName]);

  const targetClientId = targetSession?.clientId || params.clientId;
  const isOnline = targetSession ? targetSession.status === 'online' : false;

  // Chỉ đo FPS theo luồng solo (tiết chế 1000ms), tuyệt đối không giữ imageBase64 vào React state
  useEffect(() => {
    if (!targetClientId || !isOnline) {
      frameTimestampsRef.current = [];
      setEstimatedFps(undefined);
      return;
    }
    const unsubSoloStats = browserLanBridgeClient.subscribeSoloFrames(
      targetClientId,
      (soloFrame) => {
        const now = Date.now();
        const next = [...frameTimestampsRef.current, now].filter((t) => now - t <= 3000);
        frameTimestampsRef.current = next;
        if (now - lastFpsUpdateAtRef.current >= 1000) {
          lastFpsUpdateAtRef.current = now;
          if (next.length >= 2) {
            const spanSec = Math.max(0.5, (next[next.length - 1] - next[0]) / 1000);
            setEstimatedFps(Math.round(((next.length - 1) / spanSec) * 10) / 10);
          }
          if (
            (typeof soloFrame.width === 'number' && soloFrame.width > 0) ||
            (typeof soloFrame.height === 'number' && soloFrame.height > 0) ||
            soloFrame.lastFrameError
          ) {
            setFrameMeta((prev) => {
              const nextW = soloFrame.width ?? prev?.width;
              const nextH = soloFrame.height ?? prev?.height;
              const nextErr = soloFrame.lastFrameError;
              if (
                prev &&
                prev.width === nextW &&
                prev.height === nextH &&
                prev.lastFrameError === nextErr
              ) {
                return prev;
              }
              return {
                ...prev,
                width: nextW,
                height: nextH,
                lastFrameError: nextErr,
              };
            });
          }
        }
      }
    );
    return () => {
      unsubSoloStats();
      frameTimestampsRef.current = [];
    };
  }, [targetClientId, isOnline]);

  const sessionMeta = useMemo(
    () => ({
      campusId: targetSession?.campusId || params.campusId,
      classId: targetSession?.classId || params.classId,
      sessionId: targetSession?.sessionId || params.sessionId,
    }),
    [targetSession, params.campusId, params.classId, params.sessionId]
  );

  const sendFocusConfig = useCallback(
    (cid: string, preset: RemoteQualityPreset, epoch: number, nextTuningMode: RemoteTuningMode = 'auto') => {
      if (!cid || isSimulatedClientId(cid)) return;
      const cfg = REMOTE_QUALITY_PRESETS[preset] ?? REMOTE_QUALITY_PRESETS.auto;
      const maxHeight =
        cfg.maxWidth >= 2400
          ? 1440
          : cfg.maxWidth >= 1800
          ? 1080
          : cfg.maxWidth >= 1100
          ? 720
          : 480;
      const corrId = makeId('solo_focus');
      postBridgeDownlink(browserLanBridgeClient.getActiveBaseUrl(), {
        type: 'capture.config',
        correlationId: corrId,
        requestId: corrId,
        targetMachineIds: [cid],
        session: sessionMeta,
        payload: {
          commandId: corrId,
          requestId: corrId,
          correlationId: corrId,
          clientId: cid,
          sessionEpoch: epoch,
          mode: 'remote_control',
          effectiveIntervalMs: cfg.effectiveIntervalMs,
          quality: cfg.quality,
          qualityHint: cfg.qualityHint,
          qualityPreset: preset,
          tuningMode: nextTuningMode,
          preferDirtyTiles: true,
          fps: cfg.fps,
          targetFps: cfg.fps,
          maxWidth: cfg.maxWidth,
          maxHeight,
          paused: false,
          priority: 'focused',
          forceKeyframe: true,
          keyframe: true,
          disableLocalIme: true,
          imeMode: 'neutral',
          imeAction: 'suspend',
          targetClientIds: [cid],
          scope: 'selected',
          reason: `Solo Stream popup (${cfg.label}) [epoch:${epoch}]`,
          ...sessionMeta,
        },
      });
    },
    [sessionMeta]
  );

  const handleSetImeDisabled = useCallback(
    (_machineId: string, disabled: boolean, reason?: string) => {
      if (!targetClientId || !isOnline || isSimulatedClientId(targetClientId)) return;
      const cfg = REMOTE_QUALITY_PRESETS[qualityPreset] ?? REMOTE_QUALITY_PRESETS.auto;
      const maxHeight =
        cfg.maxWidth >= 2400
          ? 1440
          : cfg.maxWidth >= 1800
          ? 1080
          : cfg.maxWidth >= 1100
          ? 720
          : 480;
      const corrId = makeId('ime_sync');
      postBridgeDownlink(browserLanBridgeClient.getActiveBaseUrl(), {
        type: 'capture.config',
        correlationId: corrId,
        requestId: corrId,
        targetMachineIds: [targetClientId],
        session: sessionMeta,
        payload: {
          commandId: corrId,
          requestId: corrId,
          correlationId: corrId,
          clientId: targetClientId,
          sessionEpoch: sessionEpochRef.current,
          mode: 'remote_control',
          effectiveIntervalMs: cfg.effectiveIntervalMs,
          quality: cfg.quality,
          qualityHint: cfg.qualityHint,
          qualityPreset,
          tuningMode,
          preferDirtyTiles: true,
          fps: cfg.fps,
          targetFps: cfg.fps,
          maxWidth: cfg.maxWidth,
          maxHeight,
          paused: false,
          priority: 'focused',
          disableLocalIme: disabled,
          imeMode: disabled ? 'neutral' : 'restore',
          imeAction: disabled ? 'suspend' : 'restore',
          targetClientIds: [targetClientId],
          scope: 'selected',
          reason:
            reason ||
            (disabled
              ? 'Tạm khóa bộ gõ máy con khi điều khiển từ xa'
              : 'Khôi phục bộ gõ máy con'),
          ...sessionMeta,
        },
      });
    },
    [targetClientId, isOnline, qualityPreset, tuningMode, sessionMeta]
  );

  const handleApplyAdaptiveCapture = useCallback(
    (
      plan: AdaptiveRemoteCapturePlan,
      _metrics: LanLinkMetricsSnapshot,
      opts?: { force?: boolean }
    ) => {
      if (!targetClientId || !isOnline || isSimulatedClientId(targetClientId)) return;
      const planKey = `${plan.profile}:${plan.tuningMode}:${plan.qualityPreset}:${plan.maxWidth}:${plan.targetFps}:${plan.quality}`;
      if (!opts?.force && planKey === lastAdaptPlanKeyRef.current) return;
      const now = Date.now();
      if (
        !opts?.force &&
        lastAdaptSentAtRef.current > 0 &&
        now - lastAdaptSentAtRef.current < LAN_NETWORK_PROFILE_THRESHOLDS.adaptiveCooldownMs
      ) {
        return;
      }
      lastAdaptSentAtRef.current = now;
      lastAdaptPlanKeyRef.current = planKey;
      const corrId = makeId('solo_adapt');
      postBridgeDownlink(browserLanBridgeClient.getActiveBaseUrl(), {
        type: 'capture.config',
        correlationId: corrId,
        requestId: corrId,
        targetMachineIds: [targetClientId],
        session: sessionMeta,
        payload: {
          commandId: corrId,
          requestId: corrId,
          correlationId: corrId,
          clientId: targetClientId,
          sessionEpoch: sessionEpochRef.current,
          mode: 'remote_control',
          profile: plan.profile,
          tuningMode: plan.tuningMode,
          qualityPreset: plan.qualityPreset,
          effectiveIntervalMs: plan.effectiveIntervalMs,
          quality: plan.quality,
          qualityHint: plan.qualityHint,
          preferDirtyTiles: plan.preferDirtyTiles,
          fps: plan.targetFps,
          targetFps: plan.targetFps,
          maxWidth: plan.maxWidth,
          maxHeight: plan.maxHeight,
          paused: false,
          priority: 'focused',
          disableLocalIme: true,
          imeMode: 'neutral',
          imeAction: 'suspend',
          targetClientIds: [targetClientId],
          scope: 'selected',
          reason: `Adaptive LAN popup (${plan.profile}/${plan.tuningMode} -> ${plan.summaryTag})`,
          ...sessionMeta,
        },
      });
    },
    [targetClientId, isOnline, sessionMeta]
  );

  const restoreClassThumbnails = useCallback(
    (opts?: { keepalive?: boolean; closeWindow?: boolean; notice?: string }) => {
      if (restoredRef.current) {
        if (opts?.closeWindow) window.close();
        return;
      }
      restoredRef.current = true;
      const baseUrl = browserLanBridgeClient.getActiveBaseUrl();
      const keepalive = Boolean(opts?.keepalive);

      try {
        setCursorCss('default');
        if (targetClientId) {
          browserLanBridgeClient.resetCursorState(targetClientId);
          browserLanBridgeClient.clearSoloRemoteBuffer(targetClientId);
        } else {
          browserLanBridgeClient.clearSoloRemoteBuffer();
        }
        frameTimestampsRef.current = [];
        const closedRc = remoteControlSessionManager.closeSession();
        const stopEpoch = closedRc?.sessionEpoch ?? sessionEpochRef.current;
        if (targetClientId && !isSimulatedClientId(targetClientId)) {
          const stopId = makeId('solo_stop');
          postBridgeDownlink(
            baseUrl,
            {
              type: 'remote.stop',
              correlationId: stopId,
              requestId: stopId,
              targetMachineIds: [targetClientId],
              session: sessionMeta,
              payload: {
                commandId: stopId,
                requestId: stopId,
                correlationId: stopId,
                clientId: targetClientId,
                sessionEpoch: stopEpoch,
                releaseMouseButtons: true,
                releaseModifiers: true,
                releaseKeys: true,
                releaseAll: true,
                disableLocalIme: false,
                imeMode: 'restore',
                imeAction: 'restore',
                reason: 'Đóng cửa sổ điều khiển từ xa (release_all)',
                timestamp: Date.now(),
                ...sessionMeta,
              },
            },
            keepalive
          );
        }

        const onlineClients = sessionsRef.current
          .filter((s) => s.status === 'online' && !isSimulatedClientId(s.clientId))
          .map((s) => s.clientId);
        const targets = Array.from(
          new Set(
            targetClientId && !isSimulatedClientId(targetClientId)
              ? [...onlineClients, targetClientId]
              : onlineClients
          )
        );
        for (const cid of targets) {
          const corrId = makeId('solo_restore');
          postBridgeDownlink(
            baseUrl,
            {
              type: 'capture.config',
              correlationId: corrId,
              requestId: corrId,
              targetMachineIds: [cid],
              session: sessionMeta,
              payload: {
                commandId: corrId,
                requestId: corrId,
                correlationId: corrId,
                clientId: cid,
                mode: 'thumbnail',
                effectiveIntervalMs: 500,
                quality: 'auto',
                qualityHint: 'auto',
                fps: 2,
                maxWidth: 720,
                paused: false,
                priority: 'background',
                targetClientIds: [cid],
                scope: 'all',
                reason: 'Khôi phục ảnh thu nhỏ toàn lớp sau khi thoát cửa sổ điều khiển',
                ...sessionMeta,
              },
            },
            keepalive
          );
        }
      } finally {
        setSoloStreamActive(false);
        if (opts?.notice) {
          setDisconnectedNotice(opts.notice);
          setMode('view_only');
        }
        if (opts?.closeWindow) {
          try {
            window.close();
          } catch {
            // Bỏ qua nếu tab không do script mở
          }
        }
      }
    },
    [targetClientId, sessionMeta]
  );

  // Bắt đầu Solo Stream ngay khi kết nối LAN Bridge & thấy máy đích online
  useEffect(() => {
    if (soloStartedRef.current || !bridgeConnected || !isOnline || !targetClientId) return;
    soloStartedRef.current = true;
    restoredRef.current = false;
    const baseUrl = browserLanBridgeClient.getActiveBaseUrl();

    const otherOnline = sessions.filter(
      (s) =>
        s.status === 'online' &&
        !isSimulatedClientId(s.clientId) &&
        s.clientId.toLowerCase() !== targetClientId.toLowerCase()
    );
    for (const s of otherOnline) {
      const pauseId = makeId('solo_pause');
      postBridgeDownlink(baseUrl, {
        type: 'capture.config',
        correlationId: pauseId,
        requestId: pauseId,
        targetMachineIds: [s.clientId],
        session: sessionMeta,
        payload: {
          commandId: pauseId,
          requestId: pauseId,
          correlationId: pauseId,
          clientId: s.clientId,
          mode: 'thumbnail',
          effectiveIntervalMs: 0,
          quality: 'low',
          qualityHint: 'low',
          fps: 0,
          maxWidth: 320,
          paused: true,
          priority: 'background',
          targetClientIds: [s.clientId],
          scope: 'selected',
          reason: 'Tạm dừng ảnh thu nhỏ khi đang Solo Stream máy khác',
          ...sessionMeta,
        },
      });
    }

    const rc = remoteControlSessionManager.openSession(
      targetClientId,
      sessionMeta.sessionId || 'default'
    );
    sessionEpochRef.current = rc.sessionEpoch;
    controlLockedRef.current = false;
    setControlDisabledNotice(null);
    setCursorCss('default');
    browserLanBridgeClient.resetCursorState(targetClientId);

    sendFocusConfig(targetClientId, qualityPreset, rc.sessionEpoch, tuningMode);
    browserLanBridgeClient.startSoloLinkProbe(targetClientId);
    setSoloStreamActive(true);
    setDisconnectedNotice(null);
  }, [bridgeConnected, isOnline, targetClientId, sessions, qualityPreset, tuningMode, sendFocusConfig, sessionMeta]);

  // Đồng bộ con trỏ chuột & dpiScale theo cursor.state từ máy con (bỏ qua nếu khác clientId hoặc mất kết nối)
  useEffect(() => {
    if (!targetClientId) {
      setCursorCss('default');
      setCursorDpiScale(undefined);
      return;
    }
    const existing = browserLanBridgeClient.getLatestCursorState(targetClientId);
    setCursorCss(isOnline && soloStreamActive && existing ? existing.cssCursor : 'default');
    setCursorDpiScale(isOnline && soloStreamActive && existing ? existing.dpiScale : undefined);
    const offCursor = eventBus.on<LanCursorStateSnapshot>(
      'standalone-remote-viewer-cursor',
      LAN_CURSOR_STATE_EVENT,
      (env) => {
        const snap = env.payload;
        if (!snap?.clientId) return;
        if (snap.clientId.trim().toLowerCase() !== targetClientId.toLowerCase()) return;
        setCursorCss(snap.cssCursor ?? 'default');
        setCursorDpiScale(typeof snap.dpiScale === 'number' ? snap.dpiScale : undefined);
      }
    );
    return () => offCursor();
  }, [targetClientId, isOnline, soloStreamActive]);

  // Lắng nghe command.ack để khóa điều khiển nếu máy con báo REMOTE_CONTROL_DISABLED / UNSUPPORTED_COMMAND
  useEffect(() => {
    const offAck = eventBus.on<Record<string, unknown>>(
      'standalone-remote-viewer-ack',
      'command.ack',
      (env) => {
        const p = env.payload ?? {};
        const data =
          typeof p.data === 'object' && p.data !== null && !Array.isArray(p.data)
            ? (p.data as Record<string, unknown>)
            : {};
        const ackClientId =
          (typeof p.clientId === 'string' && p.clientId.trim()) ||
          (typeof env.targetMachineIds?.[0] === 'string' && env.targetMachineIds[0].trim()) ||
          '';
        if (!ackClientId || ackClientId.toLowerCase() !== targetClientId.toLowerCase()) return;
        const rawStatus = String(data.status ?? p.status ?? '').toLowerCase();
        const errorCode = String(data.errorCode ?? p.errorCode ?? '').trim().toUpperCase();
        if (
          errorCode === 'REMOTE_CONTROL_DISABLED' ||
          errorCode === 'UNSUPPORTED_COMMAND' ||
          rawStatus === 'unsupported_command'
        ) {
          controlLockedRef.current = true;
          remoteControlSessionManager.setUnsupportedPermanently(
            targetClientId,
            sessionEpochRef.current,
            errorCode || 'UNSUPPORTED_COMMAND'
          );
          setMode('view_only');
          setControlDisabledNotice(
            errorCode === 'REMOTE_CONTROL_DISABLED'
              ? 'Máy con đang tắt quyền điều khiển từ xa (REMOTE_CONTROL_DISABLED) — đã khóa gửi thao tác.'
              : 'Máy con chưa hỗ trợ lệnh điều khiển từ xa (UNSUPPORTED_COMMAND) — đã chuyển về Chỉ xem.'
          );
        }
      }
    );
    return () => offAck();
  }, [targetClientId]);

  // Tự khôi phục toàn lớp nếu máy đích mất kết nối giữa phiên
  useEffect(() => {
    if (soloStartedRef.current && soloStreamActive && !isOnline) {
      restoreClassThumbnails({
        keepalive: false,
        closeWindow: false,
        notice: 'Mất kết nối tới máy con — đã thoát Solo Stream và khôi phục ảnh thu nhỏ cho toàn lớp.',
      });
    }
  }, [isOnline, soloStreamActive, restoreClassThumbnails]);

  // Bảo vệ đóng cửa sổ popup/tab qua beforeunload & pagehide
  useEffect(() => {
    const onUnload = () => {
      restoreClassThumbnails({ keepalive: true, closeWindow: false });
    };
    window.addEventListener('beforeunload', onUnload);
    window.addEventListener('pagehide', onUnload);
    return () => {
      window.removeEventListener('beforeunload', onUnload);
      window.removeEventListener('pagehide', onUnload);
    };
  }, [restoreClassThumbnails]);

  const handleSetQualityPreset = useCallback(
    (preset: RemoteQualityPreset) => {
      setQualityPreset(preset);
      lastAdaptSentAtRef.current = Date.now();
      lastAdaptPlanKeyRef.current = '';
      if (isOnline && targetClientId) {
        const epoch =
          sessionEpochRef.current > 0
            ? sessionEpochRef.current
            : remoteControlSessionManager.openSession(
                targetClientId,
                sessionMeta.sessionId || 'default'
              ).sessionEpoch;
        sessionEpochRef.current = epoch;
        sendFocusConfig(targetClientId, preset, epoch, tuningMode);
      }
    },
    [isOnline, targetClientId, tuningMode, sendFocusConfig, sessionMeta.sessionId]
  );

  const handleClose = useCallback(() => {
    restoreClassThumbnails({ keepalive: true, closeWindow: true });
  }, [restoreClassThumbnails]);

  const handleSendInput = useCallback(
    (_machineId: string, event: Omit<RemoteInputEventPayload, 'sentAt'>) => {
      const isReleaseAll = event.releaseAll === true;
      if (
        !isOnline ||
        !targetClientId ||
        (!isReleaseAll && mode !== 'control') ||
        controlLockedRef.current
      ) {
        return;
      }
      if (sessionEpochRef.current <= 0) {
        const rc = remoteControlSessionManager.openSession(
          targetClientId,
          sessionMeta.sessionId || 'default'
        );
        sessionEpochRef.current = rc.sessionEpoch;
      }
      const epoch = sessionEpochRef.current;
      const seq = remoteControlSessionManager.nextSeq(targetClientId, epoch, event.seq);
      if (seq === null) return;
      const ts = typeof event.timestamp === 'number' ? event.timestamp : Date.now();
      const { eventName, action } = mapRemoteInputToLapClientEvent(event.inputType);
      const rawX = typeof event.nx === 'number' ? event.nx : event.x;
      const rawY = typeof event.ny === 'number' ? event.ny : event.y;
      const nx =
        typeof rawX === 'number' && Number.isFinite(rawX)
          ? Math.min(1, Math.max(0, Number(rawX.toFixed(4))))
          : undefined;
      const ny =
        typeof rawY === 'number' && Number.isFinite(rawY)
          ? Math.min(1, Math.max(0, Number(rawY.toFixed(4))))
          : undefined;

      const isMove = event.inputType === 'mouse_move';
      const isKeyboard =
        event.inputType === 'key_down' ||
        event.inputType === 'key_up' ||
        event.inputType === 'key_press' ||
        event.inputType === 'text_input';
      const ctrl = Boolean(event.ctrl ?? event.ctrlKey);
      const alt = Boolean(event.alt ?? event.altKey);
      const shift = Boolean(event.shift ?? event.shiftKey);
      const meta = Boolean(event.meta ?? event.metaKey);
      const modTag = isKeyboard
        ? ` mod=${ctrl ? 'C' : ''}${alt ? 'A' : ''}${shift ? 'S' : ''}${meta ? 'M' : ''}`
        : '';
      const commandId = `rinput_${epoch}_${seq}_${ts}`;
      const nowMs = Date.now();
      if (!isMove || nowMs - lastMoveTxLogAtRef.current >= 500) {
        if (isMove) lastMoveTxLogAtRef.current = nowMs;
        console.info(
          `[TX] ${eventName} clientId=${targetClientId} epoch=${epoch} seq=${seq}` +
            (!isMove ? ` corrId=${commandId}` : '') +
            ` action=${action}` +
            (isKeyboard
              ? ` type=${event.type ?? event.inputType} key=${event.key ?? ''} code=${event.code ?? ''} keyCode=${event.keyCode ?? 0}` +
                (event.char ? ` char=${event.char}` : '') +
                (event.unicode ? ' unicode=true' : '') +
                (event.releaseAll ? ' releaseAll=true' : '') +
                (typeof event.disableLocalIme === 'boolean'
                  ? ` disableLocalIme=${event.disableLocalIme}`
                  : '') +
                (ctrl || alt || shift || meta ? modTag : '')
              : (nx !== undefined && ny !== undefined ? ` x=${nx} y=${ny} nx=${nx} ny=${ny}` : '') +
                (event.button ? ` button=${event.button}` : ''))
        );
      }

      postBridgeDownlink(browserLanBridgeClient.getActiveBaseUrl(), {
        type: eventName,
        correlationId: commandId,
        requestId: commandId,
        targetMachineIds: [targetClientId],
        session: sessionMeta,
        payload: {
          ...event,
          type: event.type ?? event.inputType,
          commandId,
          correlationId: commandId,
          x: nx,
          y: ny,
          nx,
          ny,
          ...(isKeyboard
            ? {
                ctrl,
                alt,
                shift,
                meta,
                ctrlKey: ctrl,
                altKey: alt,
                shiftKey: shift,
                metaKey: meta,
                ...(event.releaseAll === true
                  ? {
                      releaseAll: true,
                      releaseModifiers: true,
                      releaseKeys: true,
                      disableLocalIme:
                        typeof event.disableLocalIme === 'boolean'
                          ? event.disableLocalIme
                          : false,
                      imeMode: event.disableLocalIme === true ? 'neutral' : 'restore',
                      imeAction: event.disableLocalIme === true ? 'suspend' : 'restore',
                    }
                  : {}),
                ...(event.inputType === 'text_input'
                  ? (() => {
                      const rawText = event.text ?? event.char ?? event.key ?? '';
                      const normalizedText = rawText.normalize('NFC');
                      return {
                        key: normalizedText,
                        text: normalizedText,
                        char: normalizedText,
                        unicode: true,
                      };
                    })()
                  : {}),
              }
            : {}),
          action,
          clientId: targetClientId,
          sessionEpoch: epoch,
          seq,
          timestamp: ts,
          sentAt: new Date(ts).toISOString(),
        },
      });
    },
    [isOnline, targetClientId, mode, sessionMeta]
  );

  const machineNode: MonitorMachineNode = useMemo(() => {
    const displayName = targetSession?.machineName || params.machineName;
    const nowIso = new Date().toISOString();
    return {
      campusId: sessionMeta.campusId || 'default',
      topology: {
        machineId: params.machineId || targetClientId,
        machineName: displayName,
        accountOrHostName: `STUDENT-${displayName}`,
        ipAddress: targetSession?.ipAddress || 'unknown',
        connectionType: 'LAN',
        latencyMs: 5,
        seatCount: 1,
        seats: [],
        hardwareInfo: {
          cpu: '',
          ram: '',
          disk: '',
          os: 'Windows',
          macAddress: targetClientId,
        },
      },
      realtime: {
        clientId: targetClientId,
        machineId: params.machineId || targetClientId,
        isOnline,
        powerState: isOnline ? 'on' : 'off',
        lastHeartbeatAt: targetSession?.lastSeenAt || nowIso,
        fps: estimatedFps,
        screenshotFrame: {
          width: frameMeta?.width,
          height: frameMeta?.height,
          capturedAt: nowIso,
          lastFrameError: frameMeta?.lastFrameError,
          activeApp: frameMeta?.activeApp || (isOnline ? 'Màn hình nền' : 'Ngoại tuyến'),
          windowTitle: frameMeta?.windowTitle,
          openApps: [],
          cpuPct: 0,
          ramPct: 0,
        },
        helpRequest: { hasHelp: false },
        activeLocks: {
          screenLocked: false,
          lockMessage: '',
          screenCurtained: false,
          inputLocked: false,
          internetBlocked: false,
          lanConnected: isOnline,
          muted: false,
        },
      },
      hiddenFromGrid: false,
      appHistory: [],
    };
  }, [
    targetSession,
    params.machineName,
    params.machineId,
    targetClientId,
    sessionMeta.campusId,
    isOnline,
    estimatedFps,
    frameMeta,
  ]);

  if (!params.clientId) {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-slate-950 text-slate-300">
        Thiếu tham số <code className="mx-1 rounded bg-slate-800 px-1.5 py-0.5">clientId</code> để mở cửa sổ điều khiển.
      </div>
    );
  }

  return (
    <RemoteViewerModal
      machine={machineNode}
      mode={mode}
      qualityPreset={qualityPreset}
      tuningMode={tuningMode}
      soloStreamActive={soloStreamActive && isOnline}
      cursorCss={isOnline && soloStreamActive ? cursorCss : 'default'}
      dpiScale={isOnline && soloStreamActive ? cursorDpiScale : undefined}
      disconnectedNotice={
        controlDisabledNotice ??
        disconnectedNotice ??
        (!bridgeConnected
          ? 'Đang kết nối tới LAN Bridge...'
          : !isOnline
          ? 'Máy con đang ngoại tuyến — đang chờ kết nối lại.'
          : null)
      }
      onSetMode={(nextMode) => {
        const effective =
          nextMode === 'control' && (!isOnline || controlLockedRef.current)
            ? 'view_only'
            : nextMode;
        setMode(effective);
        if (isOnline && targetClientId && !controlLockedRef.current) {
          handleSetImeDisabled(
            targetClientId,
            effective === 'control',
            effective === 'control' ? 'mode_control' : 'mode_view_only'
          );
        }
      }}
      onSetImeDisabled={handleSetImeDisabled}
      onSetQualityPreset={handleSetQualityPreset}
      onSetTuningMode={(nextMode) => {
        lastAdaptPlanKeyRef.current = '';
        setTuningMode(nextMode);
      }}
      onApplyAdaptiveCapture={handleApplyAdaptiveCapture}
      onResetCursor={() => {
        setCursorCss('default');
        if (targetClientId) {
          browserLanBridgeClient.resetCursorState(targetClientId);
        }
      }}
      onSwitchToThumbnail={handleClose}
      onClose={handleClose}
      onSendInput={handleSendInput}
    />
  );
};
