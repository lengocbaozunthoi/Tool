import { eventBus } from '../../core/event-bus/EventBus';
import { ModuleEnvelope } from '../../core/types';
import {
  CommandAckErrorPayload,
  createEnvelope,
  DownlinkMessageType,
  generateMessageId,
  HelpRequestedPayload,
  isCommandAckError,
  isPlainObject,
  LanAlertEvent,
  MessageEnvelope,
  normalizeCommandDispatchPayload,
  normalizeDisplaySyncPayload,
  resolveEffectiveSessionId,
  RuntimeErrorPayload,
} from './protocol';
import { LanClientSession } from './sessionRegistry';

export const LAN_BRIDGE_MODULE_ID = 'network-connector';
export const LAN_ALERT_EVENT_NAME = 'network.alert';
export const LAN_CLIENT_PRESENCE_EVENT = 'network.client_presence';
export const LAN_UI_STATE_CHANGED_EVENT = 'network.client_ui_state_changed';

const DIRECT_DOWNLINK_EVENTS: ReadonlyArray<DownlinkMessageType> = [
  'display.sync',
  'seat.self_selection_requested',
  'seat.self_selection_closed',
  'game.force_stop',
  'game.leaderboard_final',
  'command.dispatch',
  'help.resolved',
  'screen.stream_policy',
  'monitor.stream_quality',
  'capture.config',
  'remote.input',
  'input.mouse',
  'input.keyboard',
  'remote.stop',
  'screen.broadcast_client',
];

const COMMAND_DISPATCHER_EVENTS: ReadonlyArray<string> = [
  'control.command_dispatched',
  'machine_control_command',
  'MACHINE_CONTROL_COMMAND',
  'CLASS_MGMT_QUICK_CONTROL_EXECUTED',
  'QUICK_CONTROL_EXECUTED',
  'QUICK_CONTROL_LOCK_SCREEN',
  'QUICK_CONTROL_BLACK_SCREEN',
  'QUICK_CONTROL_LOCK_INPUT',
  'QUICK_CONTROL_TOGGLE_INTERNET',
  'QUICK_CONTROL_TOGGLE_MUTE',
  'QUICK_CONTROL_QUICK_LAUNCH',
  'QUICK_CONTROL_CLEANUP_APPS',
  'QUICK_CONTROL_REFRESH_STATE',
];

export type DownlinkSenderFn = (params: {
  envelope: MessageEnvelope;
  targetMachineIds?: string[];
}) => number;

export interface EventBusBridgeOptions {
  bus?: typeof eventBus;
  onSendDownlink: DownlinkSenderFn;
  onAlert?: (alert: LanAlertEvent) => void;
}

/**
 * Cầu nối 2 chiều giữa LAN WebSocket Bridge (`MessageEnvelope`) và `EventBus` hiện có.
 * Tuyệt đối không sửa đổi code nội bộ của `gradebook-tt27`, `class-monitor` hay `seating-map`.
 */
export class LanEventBusBridge {
  private readonly bus: typeof eventBus;
  private readonly onSendDownlink: DownlinkSenderFn;
  private readonly onAlert?: (alert: LanAlertEvent) => void;
  private readonly unsubscribers: Array<() => void> = [];
  private attached = false;

  constructor(options: EventBusBridgeOptions) {
    this.bus = options.bus ?? eventBus;
    this.onSendDownlink = options.onSendDownlink;
    this.onAlert = options.onAlert;
  }

  /** Gắn listener chiều xuống (EventBus -> Máy con qua WebSocket). */
  attach(): void {
    if (this.attached) return;
    this.attached = true;

    for (const eventName of DIRECT_DOWNLINK_EVENTS) {
      const off = this.bus.on(LAN_BRIDGE_MODULE_ID, eventName, (env) => {
        this.handleDownlinkFromBus(env);
      });
      this.unsubscribers.push(off);
    }

    for (const cmdEvent of COMMAND_DISPATCHER_EVENTS) {
      const off = this.bus.on(LAN_BRIDGE_MODULE_ID, cmdEvent, (env) => {
        this.handleCommandDispatcherEvent(env);
      });
      this.unsubscribers.push(off);
    }
  }

  detach(): void {
    while (this.unsubscribers.length > 0) {
      const off = this.unsubscribers.pop();
      off?.();
    }
    this.attached = false;
  }

  /**
   * Đẩy gói tin chiều lên (Máy con -> Máy chủ) vào `EventBus`.
   * Tự động phát sự kiện cảnh báo khi nhận `help.requested`, `command.ack` lỗi,
   * hoặc `agent.runtime_error`.
   */
  forwardUplinkToBus(envelope: MessageEnvelope, session: LanClientSession): LanAlertEvent | null {
    const channel =
      envelope.type === 'client.heartbeat' || envelope.type === 'screen.frame'
        ? 'telemetry'
        : envelope.type === 'agent.runtime_error'
        ? 'audit'
        : 'event';

    const resolvedRequestId =
      envelope.requestId ??
      (typeof envelope.payload.requestId === 'string' && envelope.payload.requestId.trim()
        ? envelope.payload.requestId.trim()
        : undefined) ??
      (typeof envelope.payload.helpId === 'string' && envelope.payload.helpId.trim()
        ? envelope.payload.helpId.trim()
        : undefined) ??
      envelope.correlationId;

    this.bus.emit({
      fromModule: LAN_BRIDGE_MODULE_ID,
      toModule: '*',
      channel,
      eventOrCommand: envelope.type,
      targetMachineIds: [session.clientId],
      correlationId: resolvedRequestId ?? envelope.messageId,
      payload: {
        messageId: envelope.messageId,
        timestamp: envelope.timestamp,
        clientId: session.clientId,
        machineName: session.machineName,
        ipAddress: session.ipAddress,
        ...(resolvedRequestId ? { requestId: resolvedRequestId } : {}),
        ...(typeof envelope.payload.helpId === 'string' && envelope.payload.helpId.trim()
          ? { helpId: envelope.payload.helpId.trim() }
          : {}),
        session: envelope.session,
        source: envelope.source,
        data: envelope.payload,
      },
    });

    if (envelope.type === 'help.requested') {
      const payload = envelope.payload as HelpRequestedPayload;
      const reason =
        typeof payload.reason === 'string' && payload.reason.trim()
          ? payload.reason.trim()
          : typeof payload.message === 'string' && payload.message.trim()
          ? payload.message.trim()
          : 'Học sinh yêu cầu hỗ trợ.';
      return this.emitAlert({
        alertId: generateMessageId('alt'),
        severity: payload.urgency === 'high' ? 'critical' : 'warning',
        alertType: 'help.requested',
        clientId: session.clientId,
        machineName: session.machineName,
        ipAddress: session.ipAddress,
        title: `Yêu cầu hỗ trợ từ ${session.machineName}`,
        message: reason,
        reason,
        correlationId: envelope.correlationId ?? envelope.messageId,
        timestamp: envelope.timestamp,
        rawPayload: envelope.payload,
      });
    }

    if (envelope.type === 'command.ack' && isCommandAckError(envelope.payload)) {
      const payload = envelope.payload as CommandAckErrorPayload;
      const errorCode =
        typeof payload.errorCode === 'string' && payload.errorCode.trim()
          ? payload.errorCode.trim()
          : 'COMMAND_FAILED';
      const reason =
        typeof payload.reason === 'string' && payload.reason.trim()
          ? payload.reason.trim()
          : typeof payload.detail === 'string' && payload.detail.trim()
          ? payload.detail.trim()
          : 'Máy con thực thi lệnh không thành công.';
      const suggestedFix =
        typeof payload.suggestedFix === 'string' && payload.suggestedFix.trim()
          ? payload.suggestedFix.trim()
          : 'Kiểm tra quyền thực thi của StudentAgent hoặc gửi lại lệnh.';

      return this.emitAlert({
        alertId: generateMessageId('alt'),
        severity: 'error',
        alertType: 'command.ack.error',
        clientId: session.clientId,
        machineName: session.machineName,
        ipAddress: session.ipAddress,
        title: `Lỗi thực thi lệnh tại ${session.machineName} (${errorCode})`,
        message: `${reason} — Gợi ý: ${suggestedFix}`,
        errorCode,
        reason,
        suggestedFix,
        correlationId: envelope.correlationId ?? envelope.messageId,
        timestamp: envelope.timestamp,
        rawPayload: envelope.payload,
      });
    }

    if (envelope.type === 'agent.runtime_error') {
      const payload = envelope.payload as RuntimeErrorPayload;
      const errorCode =
        typeof payload.errorCode === 'string' && payload.errorCode.trim()
          ? payload.errorCode.trim()
          : 'AGENT_RUNTIME_ERROR';
      const reason =
        typeof payload.reason === 'string' && payload.reason.trim()
          ? payload.reason.trim()
          : typeof payload.message === 'string' && payload.message.trim()
          ? payload.message.trim()
          : 'StudentAgent gặp lỗi khi chạy.';
      const suggestedFix =
        typeof payload.suggestedFix === 'string' && payload.suggestedFix.trim()
          ? payload.suggestedFix.trim()
          : 'Kiểm tra nhật ký StudentAgent hoặc khởi động lại dịch vụ máy con.';

      return this.emitAlert({
        alertId: generateMessageId('alt'),
        severity: payload.severity === 'critical' ? 'critical' : 'error',
        alertType: 'agent.runtime_error',
        clientId: session.clientId,
        machineName: session.machineName,
        ipAddress: session.ipAddress,
        title: `Lỗi StudentAgent tại ${session.machineName} (${errorCode})`,
        message: `${reason} — Gợi ý: ${suggestedFix}`,
        errorCode,
        reason,
        suggestedFix,
        correlationId: envelope.correlationId ?? envelope.messageId,
        timestamp: envelope.timestamp,
        rawPayload: envelope.payload,
      });
    }

    return null;
  }

  emitClientPresence(
    session: LanClientSession,
    status: 'online' | 'offline',
    reason?: string
  ): void {
    this.bus.emit({
      fromModule: LAN_BRIDGE_MODULE_ID,
      toModule: '*',
      channel: 'telemetry',
      eventOrCommand: LAN_CLIENT_PRESENCE_EVENT,
      targetMachineIds: [session.clientId],
      payload: {
        clientId: session.clientId,
        machineName: session.machineName,
        ipAddress: session.ipAddress,
        campusId: session.campusId,
        campusAssignedBy: session.campusAssignedBy,
        classId: session.classId,
        status,
        isOnline: status === 'online',
        reason,
        lastSeenAt: session.lastSeenAt,
      },
    });

    if (status === 'offline') {
      this.emitAlert({
        alertId: generateMessageId('alt'),
        severity: 'warning',
        alertType: 'client.offline',
        clientId: session.clientId,
        machineName: session.machineName,
        ipAddress: session.ipAddress,
        title: `Mất kết nối máy con ${session.machineName}`,
        message: reason ?? 'Không nhận được heartbeat đúng hạn.',
        reason: reason ?? 'HEARTBEAT_TIMEOUT',
        suggestedFix: 'Kiểm tra kết nối LAN/Wi-Fi hoặc trạng thái tiến trình StudentAgent.',
        timestamp: new Date().toISOString(),
        rawPayload: { clientId: session.clientId, status },
      });
    }
  }

  emitClientUiStateChanged(
    session: LanClientSession,
    trigger: 'agent.hide_requested' | 'client.ui_prefs_updated' | 'display.sync',
    reason?: string
  ): void {
    this.bus.emit({
      fromModule: LAN_BRIDGE_MODULE_ID,
      toModule: '*',
      channel: 'event',
      eventOrCommand: LAN_UI_STATE_CHANGED_EVENT,
      targetMachineIds: [session.clientId],
      payload: {
        clientId: session.clientId,
        machineName: session.machineName,
        ipAddress: session.ipAddress,
        uiMode: session.uiMode,
        hiddenByAgent: session.hiddenByAgent,
        hideReason: session.hideReason,
        trigger,
        reason,
        uiPrefs: session.uiPrefs,
        updatedAt: new Date().toISOString(),
      },
    });
  }

  private emitAlert(alert: LanAlertEvent): LanAlertEvent {
    this.bus.emit({
      fromModule: LAN_BRIDGE_MODULE_ID,
      toModule: '*',
      channel: 'event',
      eventOrCommand: LAN_ALERT_EVENT_NAME,
      targetMachineIds: [alert.clientId],
      correlationId: alert.correlationId,
      payload: { ...alert },
    });
    this.onAlert?.(alert);
    return alert;
  }

  private handleDownlinkFromBus(env: ModuleEnvelope<Record<string, unknown>>): void {
    // Ngăn vòng lặp vô hạn nếu chính network-connector phát ra
    if (env.fromModule === LAN_BRIDGE_MODULE_ID) return;

    const rawPayload = isPlainObject(env.payload) ? env.payload : {};
    const payload =
      env.eventOrCommand === 'display.sync'
        ? normalizeDisplaySyncPayload(rawPayload)
        : rawPayload;

    const message = createEnvelope({
      type: env.eventOrCommand,
      correlationId: env.correlationId,
      requestId:
        typeof rawPayload.requestId === 'string' && rawPayload.requestId.trim()
          ? rawPayload.requestId.trim()
          : env.correlationId,
      session: {
        clientId:
          env.targetMachineIds.length === 1 && env.targetMachineIds[0] !== '*'
            ? env.targetMachineIds[0]
            : '*',
        sessionId:
          typeof rawPayload.sessionId === 'string' ? rawPayload.sessionId : undefined,
        campusId:
          typeof rawPayload.campusId === 'string' ? rawPayload.campusId : undefined,
        classId:
          typeof rawPayload.classId === 'string' ? rawPayload.classId : undefined,
        machineName:
          typeof rawPayload.machineName === 'string' ? rawPayload.machineName : undefined,
      },
      source: {
        role: 'server',
        id: env.fromModule,
      },
      payload,
    });

    this.onSendDownlink({
      envelope: message,
      targetMachineIds: env.targetMachineIds,
    });
  }

  private handleCommandDispatcherEvent(env: ModuleEnvelope<Record<string, unknown>>): void {
    if (env.fromModule === LAN_BRIDGE_MODULE_ID) return;
    const rawPayload = isPlainObject(env.payload) ? env.payload : {};

    const rawCommandType =
      typeof rawPayload.commandType === 'string' && rawPayload.commandType.trim()
        ? rawPayload.commandType.trim()
        : typeof rawPayload.action === 'string' && rawPayload.action.trim()
        ? rawPayload.action.trim()
        : env.eventOrCommand;

    const normalizedPayload = normalizeCommandDispatchPayload(rawPayload, rawCommandType);
    const action =
      typeof normalizedPayload.action === 'string' && normalizedPayload.action.trim()
        ? normalizedPayload.action.trim()
        : rawCommandType;

    const requestId =
      (typeof rawPayload.requestId === 'string' && rawPayload.requestId.trim()) ||
      (typeof rawPayload.commandId === 'string' && rawPayload.commandId.trim()) ||
      env.correlationId;
    const correlationId = env.correlationId ?? requestId;
    const singleClientId =
      env.targetMachineIds.length === 1 && env.targetMachineIds[0] !== '*'
        ? env.targetMachineIds[0]
        : typeof rawPayload.clientId === 'string' && rawPayload.clientId.trim()
        ? rawPayload.clientId.trim()
        : undefined;
    const campusId =
      typeof rawPayload.campusId === 'string' && rawPayload.campusId.trim()
        ? rawPayload.campusId.trim()
        : undefined;
    const classId =
      typeof rawPayload.classId === 'string' && rawPayload.classId.trim()
        ? rawPayload.classId.trim()
        : undefined;
    const sessionId = resolveEffectiveSessionId(
      typeof rawPayload.sessionId === 'string' ? rawPayload.sessionId : undefined
    );

    const message = createEnvelope({
      type: 'command.dispatch',
      correlationId,
      requestId,
      session: {
        clientId: singleClientId ?? '*',
        sessionId,
        campusId,
        classId,
        machineName:
          typeof rawPayload.machineName === 'string' ? rawPayload.machineName : undefined,
      },
      source: {
        role: 'server',
        id: env.fromModule,
      },
      payload: {
        command: 'machine_control_command',
        action,
        ...normalizedPayload,
        ...(singleClientId ? { clientId: singleClientId } : {}),
        ...(campusId ? { campusId } : {}),
        ...(classId ? { classId } : {}),
        ...(sessionId ? { sessionId } : {}),
        ...(requestId ? { requestId } : {}),
        ...(correlationId ? { correlationId } : {}),
      },
    });

    this.onSendDownlink({
      envelope: message,
      targetMachineIds: env.targetMachineIds,
    });
  }
}
