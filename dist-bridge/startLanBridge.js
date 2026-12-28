// src/network-connector/server/startLanBridge.ts
import "dotenv/config";

// src/network-connector/server/lanBridgeServer.ts
import crypto from "node:crypto";
import http from "node:http";
import { URL as URL2 } from "node:url";
import { WebSocket as WebSocket2, WebSocketServer } from "ws";

// src/core/types.ts
var ENVELOPE_SCHEMA_VERSION = "1.0";

// src/core/event-bus/EventBus.ts
function generateId(prefix) {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}
var CoreEventBus = class {
  constructor() {
    this.subscriptions = [];
    this.history = [];
    this.historyListeners = /* @__PURE__ */ new Set();
    this.maxHistory = 120;
  }
  emit(params) {
    const envelope = {
      envelopeId: generateId("env"),
      correlationId: params.correlationId ?? generateId("cor"),
      schemaVersion: ENVELOPE_SCHEMA_VERSION,
      channel: params.channel ?? "event",
      fromModule: params.fromModule,
      toModule: params.toModule ?? "*",
      eventOrCommand: params.eventOrCommand,
      targetMachineIds: params.targetMachineIds ?? ["*"],
      timestamp: (/* @__PURE__ */ new Date()).toISOString(),
      payload: params.payload
    };
    this.history = [envelope, ...this.history].slice(0, this.maxHistory);
    for (const sub of this.subscriptions) {
      const eventMatches = sub.eventOrCommand === "*" || sub.eventOrCommand === envelope.eventOrCommand;
      const targetMatches = envelope.toModule === "*" || envelope.toModule === sub.moduleId || sub.moduleId === "*";
      if (eventMatches && targetMatches) {
        try {
          sub.handler(envelope);
        } catch (err) {
          console.error(
            `[EventBus] L\u1ED7i khi module "${sub.moduleId}" x\u1EED l\xFD "${envelope.eventOrCommand}":`,
            err
          );
        }
      }
    }
    this.notifyHistoryListeners();
    return envelope;
  }
  on(moduleId, eventOrCommand, handler) {
    const id = generateId("sub");
    this.subscriptions.push({
      id,
      moduleId,
      eventOrCommand,
      handler
    });
    return () => this.off(id);
  }
  off(subscriptionId) {
    this.subscriptions = this.subscriptions.filter((s) => s.id !== subscriptionId);
  }
  getHistory() {
    return this.history;
  }
  clearHistory() {
    this.history = [];
    this.notifyHistoryListeners();
  }
  subscribeHistory(listener) {
    this.historyListeners.add(listener);
    return () => {
      this.historyListeners.delete(listener);
    };
  }
  notifyHistoryListeners() {
    for (const listener of this.historyListeners) {
      listener();
    }
  }
};
var eventBus = new CoreEventBus();

// src/network-connector/lan-bridge/protocol.ts
var MESSAGE_PROTOCOL_VERSION = "1.0";
var UPLINK_MESSAGE_TYPES = [
  "client.register",
  "client.heartbeat",
  "client.ui_prefs_updated",
  "agent.hide_requested",
  "seat.self_selection_confirmed",
  "help.requested",
  "game.progress_updated",
  "activity.score_submitted",
  "command.ack",
  "agent.runtime_error",
  "screen.frame",
  "cursor.state"
];
var DOWNLINK_MESSAGE_TYPES = [
  "display.sync",
  "seat.self_selection_requested",
  "seat.self_selection_closed",
  "game.force_stop",
  "game.leaderboard_final",
  "command.dispatch",
  "help.resolved",
  "heartbeat.ack",
  "screen.stream_policy",
  "monitor.stream_quality",
  "capture.config",
  "remote.input",
  "input.mouse",
  "input.keyboard",
  "remote.stop",
  "screen.broadcast_client"
];
var CAPTURE_COMPAT_COMMANDS = [
  "capture.config",
  "screen.stream_policy",
  "monitor.stream_quality",
  "set_stream_quality"
];
var STUDENT_AGENT_UI_MODES = ["top_bar", "corner_widget", "hidden"];
var IMAGE_PLACEHOLDER_RE = /^\[(?:base64|binary|redacted|omitted)\b[^\]]*\]$|^<(?:redacted|base64|binary)>$/i;
var BASE64_BODY_RE = /^[A-Za-z0-9+/=_-]+$/;
var DATA_BASE64_PREFIX_RE = /^data:([^;,]+)?(?:;[^,]*)*;base64,/i;
function isImagePlaceholder(raw) {
  if (typeof raw !== "string") return false;
  const trimmed = raw.trim();
  if (!trimmed) return false;
  if (IMAGE_PLACEHOLDER_RE.test(trimmed)) return true;
  if (trimmed.toLowerCase().startsWith("[base64 ") && trimmed.endsWith("]")) return true;
  if (trimmed.toLowerCase().startsWith("[binary ") && trimmed.endsWith("]")) return true;
  return false;
}
function canonicalizeImageMime(rawMime) {
  const cleaned = typeof rawMime === "string" ? rawMime.trim().toLowerCase() : "";
  if (cleaned === "jpg" || cleaned === "jpeg" || cleaned === "image/jpg") {
    return "image/jpeg";
  }
  if (cleaned === "png") return "image/png";
  if (cleaned === "webp") return "image/webp";
  if (cleaned === "gif") return "image/gif";
  if (cleaned === "bmp") return "image/bmp";
  if (cleaned.startsWith("image/")) return cleaned;
  return "image/jpeg";
}
function sniffImageMimeFromBase64(b64) {
  if (b64.startsWith("/9j/")) return "image/jpeg";
  if (b64.startsWith("iVBORw0KGgo")) return "image/png";
  if (b64.startsWith("R0lGOD")) return "image/gif";
  if (b64.startsWith("UklGR")) return "image/webp";
  if (b64.startsWith("Qk")) return "image/bmp";
  return void 0;
}
function isImageUrlString(value) {
  const trimmed = value.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith("http://") || trimmed.startsWith("https://") || trimmed.startsWith("blob:")) {
    return true;
  }
  if (trimmed.startsWith("/")) {
    if (trimmed.startsWith("/9j/") || trimmed.startsWith("//") || trimmed.length > 1024 || trimmed.includes("==") || /\s/.test(trimmed)) {
      return false;
    }
    return /^\/[A-Za-z0-9._\-/]+(?:\?[A-Za-z0-9._\-=&%]+)?$/.test(trimmed) && (trimmed.startsWith("/api/") || trimmed.startsWith("/frames/") || trimmed.startsWith("/assets/") || trimmed.startsWith("/static/") || /\.(?:jpe?g|png|webp|gif|bmp|svg)(?:\?|$)/i.test(trimmed));
  }
  return false;
}
function inspectBase64Payload(raw) {
  if (typeof raw !== "string") {
    return {
      rawLen: 0,
      cleanLen: 0,
      endsWith20Chars: "",
      hasWhitespace: false,
      isValidBase64Chars: false,
      isTruncated: false,
      mod4: 0
    };
  }
  let body = raw.trim();
  const match = body.match(DATA_BASE64_PREFIX_RE);
  if (match) {
    body = body.slice(match[0].length);
  }
  const hasWhitespace = /[\r\n\t\s]/.test(body);
  const clean = body.replace(/[\r\n\t\s]+/g, "");
  const noPad = clean.replace(/=+$/, "");
  const isTruncated = clean.includes("...") || noPad.length % 4 === 1;
  const isValidBase64Chars = clean.length >= 32 && BASE64_BODY_RE.test(clean);
  return {
    rawLen: body.length,
    cleanLen: clean.length,
    endsWith20Chars: clean.slice(-20),
    hasWhitespace,
    isValidBase64Chars,
    isTruncated,
    mod4: noPad.length % 4
  };
}
function normalizeAndValidateBase64Body(rawBody) {
  let compact = rawBody.replace(/[\r\n\t\s]+/g, "");
  if (compact.includes("...")) return void 0;
  if (compact.length < 32 || !BASE64_BODY_RE.test(compact)) return void 0;
  compact = compact.replace(/-/g, "+").replace(/_/g, "/");
  const firstPad = compact.indexOf("=");
  if (firstPad >= 0) {
    const afterPad = compact.slice(firstPad);
    if (!/^=+$/.test(afterPad) || afterPad.length > 2) return void 0;
    compact = compact.slice(0, firstPad);
  }
  const mod = compact.length % 4;
  if (mod === 1) return void 0;
  if (mod === 2) compact += "==";
  else if (mod === 3) compact += "=";
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(compact)) return void 0;
  return compact;
}
function describeImageSource(src) {
  if (typeof src !== "string") {
    return {
      typeofImageSrc: typeof src,
      startsWithData: false,
      length: 0,
      first30Chars: ""
    };
  }
  return {
    typeofImageSrc: "string",
    startsWithData: src.startsWith("data:"),
    length: src.length,
    first30Chars: src.slice(0, 30)
  };
}
function normalizeBase64ImageSrc(rawImage, mimeType) {
  if (typeof rawImage !== "string") return void 0;
  let trimmed = rawImage.trim();
  if (trimmed.length >= 2 && (trimmed.startsWith('"') && trimmed.endsWith('"') || trimmed.startsWith("'") && trimmed.endsWith("'"))) {
    trimmed = trimmed.slice(1, -1).trim();
  }
  if (!trimmed || isImagePlaceholder(trimmed)) return void 0;
  if (isImageUrlString(trimmed)) {
    return trimmed;
  }
  let headerMime;
  let working = trimmed;
  let strippedPrefixCount = 0;
  while (strippedPrefixCount < 3) {
    const match = working.match(DATA_BASE64_PREFIX_RE);
    if (!match) break;
    if (!headerMime && match[1]) headerMime = match[1];
    working = working.slice(match[0].length).trim();
    strippedPrefixCount += 1;
  }
  if (strippedPrefixCount > 0) {
    if (!working || isImagePlaceholder(working)) return void 0;
    const validBody2 = normalizeAndValidateBase64Body(working);
    if (!validBody2) return void 0;
    const sniffedMime2 = sniffImageMimeFromBase64(validBody2);
    const resolvedMime2 = sniffedMime2 ?? canonicalizeImageMime(headerMime ?? mimeType);
    return `data:${resolvedMime2};base64,${validBody2}`;
  }
  if (trimmed.startsWith("data:")) {
    const commaIdx = trimmed.indexOf(",");
    if (commaIdx < 0) return void 0;
    const header = trimmed.slice(0, commaIdx).toLowerCase();
    const body = trimmed.slice(commaIdx + 1).trim();
    if (!body || isImagePlaceholder(body)) return void 0;
    if (header.includes("image/svg+xml")) return trimmed;
    const validBody2 = normalizeAndValidateBase64Body(body);
    if (validBody2) {
      const sniffedMime2 = sniffImageMimeFromBase64(validBody2);
      const headerPart = header.slice(5).split(";")[0];
      const resolvedMime2 = sniffedMime2 ?? canonicalizeImageMime(headerPart || mimeType);
      return `data:${resolvedMime2};base64,${validBody2}`;
    }
    return void 0;
  }
  const validBody = normalizeAndValidateBase64Body(working);
  if (!validBody) return void 0;
  const sniffedMime = sniffImageMimeFromBase64(validBody);
  const resolvedMime = sniffedMime ?? canonicalizeImageMime(mimeType);
  return `data:${resolvedMime};base64,${validBody}`;
}
var UPLINK_SET = new Set(UPLINK_MESSAGE_TYPES);
var DOWNLINK_SET = new Set(DOWNLINK_MESSAGE_TYPES);
function isUplinkMessageType(value) {
  return UPLINK_SET.has(value);
}
function isDownlinkMessageType(value) {
  return DOWNLINK_SET.has(value);
}
function isSimulatedClientId(clientId) {
  if (!clientId) return false;
  const lower = clientId.trim().toLowerCase();
  return lower.startsWith("sim-client-") || lower.startsWith("sim_");
}
function isSampleMachineId(machineId) {
  if (!machineId) return false;
  const lower = machineId.trim().toLowerCase();
  return lower.startsWith("sample_pc_") || lower.startsWith("sample-pc-");
}
function isPlaceholderCampusId(campusId, activeCampusId) {
  const lower = (campusId ?? "").trim().toLowerCase();
  if (!lower) return true;
  if (lower === "default" || lower === "default-campus" || lower === "campus-default" || lower === "unassigned") {
    return true;
  }
  if (lower === "campus_default") {
    const activeLower = (activeCampusId ?? "").trim().toLowerCase();
    return Boolean(activeLower && activeLower !== "campus_default");
  }
  return false;
}
function resolveEffectiveCampusId(incomingCampusId, defaultCampusId) {
  const inc = incomingCampusId?.trim();
  const def = defaultCampusId?.trim();
  if (inc && !isPlaceholderCampusId(inc, def)) {
    return inc;
  }
  if (def) return def;
  return inc && !isPlaceholderCampusId(inc) ? inc : void 0;
}
function isBackgroundStreamCommand(type, payload) {
  if (type === "capture.config" || type === "screen.stream_policy" || type === "monitor.stream_quality") {
    return true;
  }
  if (type === "command.dispatch" && payload) {
    const act = typeof payload.action === "string" ? payload.action : typeof payload.commandType === "string" ? payload.commandType : "";
    if (act === "set_stream_quality" || act === "monitor.stream_quality") {
      return true;
    }
  }
  return false;
}
var BLANK_CONTROL_TOKENS = /* @__PURE__ */ new Set([
  "screen_blanked",
  "blank",
  "dim",
  "curtain",
  "curtained",
  "curtain_screen",
  "black_screen",
  "screen_curtained"
]);
var LOCKED_CONTROL_TOKENS = /* @__PURE__ */ new Set([
  "locked",
  "lock",
  "lock_machine",
  "lock_screen"
]);
var NORMAL_CONTROL_TOKENS = /* @__PURE__ */ new Set([
  "normal",
  "unlocked",
  "unlock",
  "unlock_machine",
  "restore",
  "uncurtain",
  "uncurtain_screen",
  "clear"
]);
function normalizeAgentControlState(value, fallback = "normal") {
  const token = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (!token) {
    return { controlState: fallback };
  }
  if (BLANK_CONTROL_TOKENS.has(token)) {
    return { controlState: "locked", displayMode: "screen_blanked" };
  }
  if (LOCKED_CONTROL_TOKENS.has(token)) {
    return { controlState: "locked" };
  }
  if (NORMAL_CONTROL_TOKENS.has(token)) {
    return { controlState: "normal" };
  }
  return { controlState: fallback };
}
function normalizeCommandDispatchPayload(rawPayload, commandEventHint) {
  const rawCommandType = typeof rawPayload.commandType === "string" && rawPayload.commandType.trim() ? rawPayload.commandType.trim() : typeof rawPayload.action === "string" && rawPayload.action.trim() ? rawPayload.action.trim() : commandEventHint?.trim() || "";
  const cmdLower = rawCommandType.toLowerCase();
  const hasControlStateField = rawPayload.controlState !== void 0;
  const isControlIntent = hasControlStateField || rawPayload.action === "set_control" || cmdLower === "set_control" || cmdLower === "lock_machine" || cmdLower === "unlock_machine" || cmdLower === "curtain_screen" || cmdLower === "uncurtain_screen" || BLANK_CONTROL_TOKENS.has(cmdLower);
  if (!isControlIntent) {
    return { ...rawPayload };
  }
  const rawControlInput = hasControlStateField ? rawPayload.controlState : rawCommandType;
  const fallback = cmdLower === "lock_machine" || cmdLower === "curtain_screen" || BLANK_CONTROL_TOKENS.has(cmdLower) ? "locked" : "normal";
  const normalized = normalizeAgentControlState(rawControlInput, fallback);
  const nextCommandType = normalized.controlState === "locked" ? cmdLower === "lock_machine" || cmdLower === "curtain_screen" || BLANK_CONTROL_TOKENS.has(cmdLower) || !rawCommandType || cmdLower === "set_control" ? "lock_machine" : rawCommandType : cmdLower === "unlock_machine" || cmdLower === "uncurtain_screen" || !rawCommandType || cmdLower === "set_control" ? "unlock_machine" : rawCommandType;
  return {
    ...rawPayload,
    command: "machine_control_command",
    action: "set_control",
    commandType: nextCommandType,
    controlState: normalized.controlState,
    ...normalized.displayMode ? { displayMode: normalized.displayMode } : {}
  };
}
function isPlaceholderSessionId(sessionId) {
  const lower = (sessionId ?? "").trim().toLowerCase();
  return !lower || lower === "default" || lower === "ses-demo";
}
function resolveEffectiveSessionId(...candidates) {
  for (const cand of candidates) {
    const trimmed = cand?.trim();
    if (trimmed && !isPlaceholderSessionId(trimmed)) {
      return trimmed;
    }
  }
  for (const cand of candidates) {
    const trimmed = cand?.trim();
    if (trimmed) return trimmed;
  }
  return void 0;
}
function isPlainObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function generateMessageId(prefix = "msg") {
  const random = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now().toString(36)}_${random}`;
}
function readOptionalString(value) {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : void 0;
}
function sanitizeIdentifier(value, maxLen = 128) {
  if (typeof value !== "string") return void 0;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > maxLen) return void 0;
  if (/[\u0000-\u001F\u007F]/.test(trimmed)) return void 0;
  return trimmed;
}
function parseAndValidateEnvelope(rawData, options) {
  let jsonText;
  if (typeof rawData === "string") {
    jsonText = rawData;
  } else {
    try {
      const decoder = new TextDecoder("utf-8", { fatal: true });
      jsonText = decoder.decode(rawData);
    } catch {
      return {
        ok: false,
        errorCode: "INVALID_UTF8",
        reason: "G\xF3i tin kh\xF4ng ph\u1EA3i chu\u1ED7i UTF-8 h\u1EE3p l\u1EC7.",
        suggestedFix: "\u0110\u1EA3m b\u1EA3o StudentAgent m\xE3 h\xF3a JSON b\u1EB1ng Encoding.UTF8."
      };
    }
  }
  let parsed;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    return {
      ok: false,
      errorCode: "INVALID_JSON",
      reason: "Kh\xF4ng th\u1EC3 ph\xE2n t\xEDch c\xFA ph\xE1p JSON c\u1EE7a g\xF3i tin.",
      suggestedFix: "Ki\u1EC3m tra b\u1ED9 tu\u1EA7n t\u1EF1 h\xF3a JSON \u1EDF ph\xEDa StudentAgent."
    };
  }
  if (!isPlainObject(parsed)) {
    return {
      ok: false,
      errorCode: "INVALID_ENVELOPE",
      reason: "G\xF3i tin g\u1ED1c ph\u1EA3i l\xE0 m\u1ED9t JSON object.",
      suggestedFix: "G\u1EEDi g\xF3i tin theo \u0111\xFAng khung MessageEnvelope."
    };
  }
  const packetType = sanitizeIdentifier(parsed.type, 80);
  const type = packetType;
  if (!type) {
    return {
      ok: false,
      errorCode: "MISSING_TYPE",
      reason: "Thi\u1EBFu tr\u01B0\u1EDDng b\u1EAFt bu\u1ED9c type.",
      suggestedFix: "\u0110\u1EB7t type \u0111\xFAng danh m\u1EE5c s\u1EF1 ki\u1EC7n (VD: client.register, client.heartbeat, screen.frame)."
    };
  }
  const isScreenFrame = type === "screen.frame";
  const messageId = sanitizeIdentifier(parsed.messageId) ?? (isScreenFrame ? sanitizeIdentifier(parsed.id) ?? sanitizeIdentifier(parsed.frameId) ?? generateMessageId("frm") : void 0);
  if (!messageId) {
    return {
      ok: false,
      errorCode: "MISSING_MESSAGE_ID",
      reason: "Thi\u1EBFu tr\u01B0\u1EDDng b\u1EAFt bu\u1ED9c messageId.",
      suggestedFix: "Sinh GUID/chu\u1ED7i duy nh\u1EA5t cho messageId tr\u01B0\u1EDBc khi g\u1EEDi.",
      packetType
    };
  }
  if (!options?.allowUnknownTypes && !isUplinkMessageType(type) && !isDownlinkMessageType(type)) {
    return {
      ok: false,
      errorCode: "UNSUPPORTED_MESSAGE_TYPE",
      reason: `Lo\u1EA1i g\xF3i tin "${type}" ch\u01B0a \u0111\u01B0\u1EE3c LAN Bridge h\u1ED7 tr\u1EE3.`,
      suggestedFix: `S\u1EED d\u1EE5ng m\u1ED9t trong c\xE1c type chu\u1EA9n: ${UPLINK_MESSAGE_TYPES.join(", ")}.`,
      packetType: type
    };
  }
  let timestamp;
  if (typeof parsed.timestamp === "number" && Number.isFinite(parsed.timestamp)) {
    const ms = parsed.timestamp > 1e12 ? parsed.timestamp : parsed.timestamp * 1e3;
    timestamp = new Date(ms).toISOString();
  } else {
    const rawTs = readOptionalString(parsed.timestamp);
    if (!rawTs) {
      timestamp = (/* @__PURE__ */ new Date()).toISOString();
    } else if (Number.isNaN(Date.parse(rawTs))) {
      if (isScreenFrame) {
        timestamp = (/* @__PURE__ */ new Date()).toISOString();
      } else {
        return {
          ok: false,
          errorCode: "INVALID_TIMESTAMP",
          reason: "Tr\u01B0\u1EDDng timestamp kh\xF4ng \u0111\xFAng \u0111\u1ECBnh d\u1EA1ng ISO-8601.",
          suggestedFix: 'D\xF9ng DateTimeOffset.UtcNow.ToString("O") trong C#.',
          packetType: type
        };
      }
    } else {
      timestamp = rawTs;
    }
  }
  const sessionObj = isPlainObject(parsed.session) ? parsed.session : void 0;
  const sourceObj = isPlainObject(parsed.source) ? parsed.source : void 0;
  const payloadObj = isPlainObject(parsed.payload) ? parsed.payload : isPlainObject(parsed.data) ? parsed.data : isScreenFrame ? { ...parsed } : void 0;
  if (!payloadObj) {
    return {
      ok: false,
      errorCode: "INVALID_PAYLOAD",
      reason: "Tr\u01B0\u1EDDng payload ph\u1EA3i l\xE0 JSON object.",
      suggestedFix: "G\u1EEDi payload: {} n\u1EBFu g\xF3i tin kh\xF4ng c\xF3 d\u1EEF li\u1EC7u b\u1ED5 sung.",
      packetType: type
    };
  }
  const sessionClientId = sanitizeIdentifier(sessionObj?.clientId);
  const sourceClientId = sanitizeIdentifier(sourceObj?.clientId);
  const rootClientId = sanitizeIdentifier(parsed.clientId);
  const payloadClientId = sanitizeIdentifier(payloadObj.clientId);
  const socketFallbackClientId = sanitizeIdentifier(options?.fallbackClientId);
  const clientId = sessionClientId ?? sourceClientId ?? rootClientId ?? payloadClientId ?? socketFallbackClientId;
  const usedSourceClientIdFallback = !isScreenFrame && !sessionClientId && Boolean(sourceClientId);
  if (!clientId) {
    return {
      ok: false,
      errorCode: sessionObj ? "MISSING_CLIENT_ID" : "MISSING_SESSION",
      reason: sessionObj ? "Thi\u1EBFu session.clientId (v\xE0 kh\xF4ng c\xF3 source.clientId h\u1EE3p l\u1EC7)." : "Thi\u1EBFu object session (v\xE0 kh\xF4ng c\xF3 source.clientId h\u1EE3p l\u1EC7).",
      suggestedFix: "G\xE1n clientId b\u1EC1n v\u1EEFng (VD: machine GUID/hardware ID) trong session.clientId (ho\u1EB7c d\u1EF1 ph\xF2ng source.clientId).",
      packetType: type
    };
  }
  if (!sourceObj && !isScreenFrame) {
    return {
      ok: false,
      errorCode: "MISSING_SOURCE",
      reason: "Thi\u1EBFu object b\u1EAFt bu\u1ED9c source trong MessageEnvelope.",
      suggestedFix: "Truy\u1EC1n source: { role, id, machineName }.",
      packetType: type
    };
  }
  const rawRole = typeof sourceObj?.role === "string" ? sourceObj.role.trim().toLowerCase() : "";
  const sourceId = sanitizeIdentifier(sourceObj?.id) ?? clientId;
  const sourceRole = rawRole === "server" ? "server" : rawRole === "bridge" ? "bridge" : "student-agent";
  const correlationId = sanitizeIdentifier(parsed.correlationId);
  const requestId = sanitizeIdentifier(parsed.requestId);
  const envelope = {
    messageId,
    type,
    timestamp,
    session: {
      clientId,
      sessionId: sanitizeIdentifier(sessionObj?.sessionId),
      campusId: sanitizeIdentifier(sessionObj?.campusId),
      classId: sanitizeIdentifier(sessionObj?.classId),
      machineName: sanitizeIdentifier(sessionObj?.machineName, 100),
      seatId: sanitizeIdentifier(sessionObj?.seatId),
      studentId: sanitizeIdentifier(sessionObj?.studentId)
    },
    source: {
      role: sourceRole,
      id: sourceId,
      machineName: sanitizeIdentifier(sourceObj?.machineName, 100),
      ip: sanitizeIdentifier(sourceObj?.ip, 64) ?? options?.fallbackClientIp,
      version: sanitizeIdentifier(sourceObj?.version, 32)
    },
    ...correlationId ? { correlationId } : {},
    ...requestId ? { requestId } : {},
    payload: payloadObj
  };
  return {
    ok: true,
    envelope,
    ...usedSourceClientIdFallback ? { usedSourceClientIdFallback: true } : {}
  };
}
var DEFAULT_BRIDGE_SOURCE_ID = "lapmanager-lan-bridge";
function createEnvelope(params) {
  return {
    messageId: params.messageId ?? generateMessageId("msg"),
    type: params.type,
    timestamp: (/* @__PURE__ */ new Date()).toISOString(),
    session: { ...params.session },
    source: {
      role: params.source?.role ?? "server",
      id: params.source?.id ?? DEFAULT_BRIDGE_SOURCE_ID,
      machineName: params.source?.machineName ?? "SERVER",
      ip: params.source?.ip,
      version: params.source?.version ?? MESSAGE_PROTOCOL_VERSION
    },
    ...params.correlationId ? { correlationId: params.correlationId } : {},
    ...params.requestId ? { requestId: params.requestId } : {},
    payload: params.payload
  };
}
var UI_MODE_SET = new Set(STUDENT_AGENT_UI_MODES);
function isStudentAgentUiMode(value) {
  return typeof value === "string" && UI_MODE_SET.has(value.trim());
}
function normalizeUiMode(value, fallback = "top_bar") {
  if (typeof value !== "string") return fallback;
  const key = value.trim().toLowerCase();
  if (key === "top_bar" || key === "topbar" || key === "bar" || key === "normal" || key === "expanded") {
    return "top_bar";
  }
  if (key === "corner_widget" || key === "corner" || key === "widget" || key === "floating" || key === "compact" || key === "minimized") {
    return "corner_widget";
  }
  if (key === "hidden" || key === "hide" || key === "tray") {
    return "hidden";
  }
  return fallback;
}
function normalizeDisplaySyncPayload(raw, fallbackUiMode) {
  const unreadRaw = Number(raw.unreadFilesCount ?? 0);
  const hasExplicitUiMode = typeof raw.uiMode === "string" && raw.uiMode.trim().length > 0;
  const studentNames = Array.isArray(raw.studentNames) ? raw.studentNames.filter((n) => typeof n === "string").map((n) => n.trim()).filter(Boolean) : void 0;
  const studentName = typeof raw.studentName === "string" ? raw.studentName.trim() : studentNames ? studentNames.join(", ") : void 0;
  return {
    uiMode: hasExplicitUiMode ? normalizeUiMode(raw.uiMode, fallbackUiMode ?? "top_bar") : fallbackUiMode ?? "top_bar",
    lockState: typeof raw.lockState === "string" && raw.lockState.trim() ? raw.lockState.trim() : "unlocked",
    noticeText: typeof raw.noticeText === "string" ? raw.noticeText : "",
    unreadFilesCount: Number.isFinite(unreadRaw) && unreadRaw >= 0 ? Math.floor(unreadRaw) : 0,
    ...typeof raw.hasPendingHelp === "boolean" ? { hasPendingHelp: raw.hasPendingHelp } : {},
    ...typeof raw.helpResolved === "boolean" ? { helpResolved: raw.helpResolved } : {},
    ...typeof raw.className === "string" && raw.className.trim() ? { className: raw.className.trim() } : {},
    ...typeof raw.machineName === "string" && raw.machineName.trim() ? { machineName: raw.machineName.trim() } : {},
    ...studentName !== void 0 ? { studentName } : {},
    ...studentNames !== void 0 ? { studentNames } : {}
  };
}
function isCommandAckError(payload) {
  const status = typeof payload.status === "string" ? payload.status.toLowerCase() : "";
  if (status === "error" || status === "failed" || status === "timeout") {
    return true;
  }
  if (payload.ok === false || payload.success === false) {
    return true;
  }
  if (typeof payload.errorCode === "string" && payload.errorCode.trim().length > 0) {
    return true;
  }
  return false;
}
function mapCursorShapeToCssCursor(shape, visible = true) {
  if (!visible) return "none";
  if (typeof shape !== "string") return "default";
  const key = shape.trim().toLowerCase().replace(/[\s-]+/g, "_");
  switch (key) {
    case "ibeam":
    case "i_beam":
    case "text":
    case "caret":
      return "text";
    case "hand":
    case "pointer":
    case "link":
      return "pointer";
    case "wait":
    case "hourglass":
    case "busy":
      return "wait";
    case "appstarting":
    case "progress":
    case "wait_arrow":
      return "progress";
    case "cross":
    case "crosshair":
      return "crosshair";
    case "sizeall":
    case "size_all":
    case "move":
      return "move";
    case "no":
    case "not_allowed":
    case "forbidden":
      return "not-allowed";
    case "sizewe":
    case "size_we":
    case "ew_resize":
    case "horizontal_resize":
      return "ew-resize";
    case "sizens":
    case "size_ns":
    case "ns_resize":
    case "vertical_resize":
      return "ns-resize";
    case "sizenesw":
    case "size_nesw":
    case "nesw_resize":
      return "nesw-resize";
    case "sizenwse":
    case "size_nwse":
    case "nwse_resize":
      return "nwse-resize";
    case "col_resize":
    case "split_v":
      return "col-resize";
    case "row_resize":
    case "split_h":
      return "row-resize";
    case "help":
      return "help";
    case "grab":
      return "grab";
    case "grabbing":
      return "grabbing";
    case "zoom_in":
      return "zoom-in";
    case "zoom_out":
      return "zoom-out";
    case "hidden":
    case "none":
      return "none";
    case "arrow":
    case "default":
    case "normal":
    default:
      return "default";
  }
}
var LAN_NETWORK_PROFILE_THRESHOLDS = {
  /** RTT < 25ms, inFlight <= 1, không tụt FPS -> LAN 1G */
  lanFastMaxRttMs: 25,
  /** Hạ bậc Hysteresis: cần RTT <= 18ms để tự nâng lại từ lan_100m / wifi_or_routed lên lan_fast */
  lanFastRecoverRttMs: 18,
  /** 25ms <= RTT < 80ms hoặc inFlight = 2 hoặc tụt FPS nhẹ ở FHD/2K -> LAN 100M */
  lan100mMaxRttMs: 80,
  /** Cooldown tối thiểu giữa 2 lần tự điều chỉnh capture.config */
  adaptiveCooldownMs: 4e3,
  /** Chu kỳ thăm dò đường truyền 1-1 */
  probeIntervalMs: 6e3
};
function classifyLanNetworkProfile(params) {
  const rtt = typeof params.rttMs === "number" && Number.isFinite(params.rttMs) && params.rttMs >= 0 ? params.rttMs : void 0;
  const inFlight = Math.max(0, Math.round(params.inFlightFrames ?? 0));
  const bufferedBytes = Math.max(0, Math.round(params.viewerBufferedBytes ?? 0));
  const fps = typeof params.fps === "number" && Number.isFinite(params.fps) && params.fps > 0 ? params.fps : 0;
  const targetFps = typeof params.targetFps === "number" && Number.isFinite(params.targetFps) && params.targetFps > 0 ? params.targetFps : 0;
  if (rtt !== void 0 && rtt >= LAN_NETWORK_PROFILE_THRESHOLDS.lan100mMaxRttMs || inFlight >= 3 || bufferedBytes >= 512 * 1024 || fps > 0 && targetFps >= 12 && fps <= 6) {
    return "wifi_or_routed";
  }
  if (rtt !== void 0 && rtt >= LAN_NETWORK_PROFILE_THRESHOLDS.lanFastMaxRttMs || inFlight >= 2 || bufferedBytes >= 192 * 1024 || fps > 0 && targetFps >= 16 && fps < targetFps * 0.65) {
    return "lan_100m";
  }
  if (params.currentProfile && params.currentProfile !== "lan_fast" && rtt !== void 0 && rtt > LAN_NETWORK_PROFILE_THRESHOLDS.lanFastRecoverRttMs) {
    return "lan_100m";
  }
  return "lan_fast";
}

// src/network-connector/lan-bridge/sessionRegistry.ts
var LanSessionRegistry = class {
  constructor(options) {
    this.sessions = /* @__PURE__ */ new Map();
    this.heartbeatIntervalMs = Math.max(500, options?.heartbeatIntervalMs ?? 2e3);
    this.offlineTimeoutMs = Math.max(
      this.heartbeatIntervalMs * 2,
      options?.offlineTimeoutMs ?? this.heartbeatIntervalMs * 3
    );
  }
  upsertOnMessage(params) {
    const nowMs = params.nowMs ?? Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const existing = this.get(params.clientId);
    const fallbackCampusId = params.defaultCampusId?.trim() || void 0;
    const rawIncomingCampusId = params.campusId?.trim() || void 0;
    const incomingCampusId = rawIncomingCampusId && !isPlaceholderCampusId(rawIncomingCampusId, fallbackCampusId) ? rawIncomingCampusId : void 0;
    const incomingClassId = params.classId?.trim() || void 0;
    const fallbackClassId = params.defaultClassId?.trim() || void 0;
    const rawIncomingSessionId = params.sessionId?.trim() || void 0;
    const fallbackSessionId = params.defaultSessionId?.trim() || void 0;
    const isRealSessionId = (id) => Boolean(id && id.toLowerCase() !== "default" && id.toLowerCase() !== "ses-demo");
    if (!existing) {
      const resolvedCampusId = incomingCampusId ?? fallbackCampusId;
      const useActiveClass = Boolean(fallbackClassId) && (!fallbackCampusId || resolvedCampusId === fallbackCampusId);
      const created = {
        clientId: params.clientId,
        sessionId: isRealSessionId(rawIncomingSessionId) ? rawIncomingSessionId : isRealSessionId(fallbackSessionId) ? fallbackSessionId : rawIncomingSessionId ?? fallbackSessionId,
        machineName: params.machineName?.trim() || params.clientId,
        previousMachineNames: [],
        ipAddress: params.ipAddress,
        agentVersion: params.agentVersion,
        campusId: resolvedCampusId,
        campusAssignedBy: incomingCampusId ? "client" : resolvedCampusId ? "default" : void 0,
        classId: useActiveClass ? fallbackClassId : incomingClassId ?? fallbackClassId,
        seatId: params.seatId,
        studentId: params.studentId,
        status: "online",
        connectedAt: nowIso,
        lastSeenAt: nowIso,
        lastHeartbeatAt: nowMs,
        reconnectCount: 0,
        packetsIn: 1,
        packetsOut: 0,
        uiMode: "top_bar",
        hiddenByAgent: false,
        uiPrefs: {},
        supportedCommands: [],
        unsupportedCommands: []
      };
      this.sessions.set(params.clientId, created);
      return {
        session: created,
        isNew: true,
        reconnected: false,
        machineNameChanged: false,
        ipChanged: false
      };
    }
    const wasOffline = existing.status === "offline";
    let machineNameChanged = false;
    let previousMachineName;
    let ipChanged = false;
    let previousIpAddress;
    if (params.machineName && params.machineName.trim().length > 0 && params.machineName.trim() !== existing.machineName) {
      previousMachineName = existing.machineName;
      if (!existing.previousMachineNames.includes(existing.machineName)) {
        existing.previousMachineNames = [
          existing.machineName,
          ...existing.previousMachineNames
        ].slice(0, 10);
      }
      existing.machineName = params.machineName.trim();
      machineNameChanged = true;
    }
    const incomingIp = params.ipAddress?.trim();
    if (incomingIp && incomingIp !== "unknown" && existing.ipAddress && existing.ipAddress !== "unknown" && incomingIp !== existing.ipAddress) {
      ipChanged = true;
      previousIpAddress = existing.ipAddress;
    }
    existing.ipAddress = incomingIp || existing.ipAddress;
    if (isRealSessionId(rawIncomingSessionId)) {
      existing.sessionId = rawIncomingSessionId;
    } else if (!isRealSessionId(existing.sessionId) && isRealSessionId(fallbackSessionId)) {
      existing.sessionId = fallbackSessionId;
    } else if (!existing.sessionId && (rawIncomingSessionId || fallbackSessionId)) {
      existing.sessionId = rawIncomingSessionId ?? fallbackSessionId;
    }
    if (existing.campusAssignedBy !== "teacher") {
      if (incomingCampusId && !params.isHeartbeat) {
        existing.campusId = incomingCampusId;
        existing.campusAssignedBy = "client";
      } else if (fallbackCampusId && (!existing.campusId || existing.campusAssignedBy === "default" || isPlaceholderCampusId(existing.campusId, fallbackCampusId))) {
        existing.campusId = fallbackCampusId;
        existing.campusAssignedBy = "default";
      }
    }
    if (fallbackClassId && (!fallbackCampusId || !existing.campusId || existing.campusId === fallbackCampusId || existing.campusAssignedBy !== "teacher")) {
      existing.classId = fallbackClassId;
    } else if (!params.isHeartbeat && incomingClassId) {
      existing.classId = incomingClassId;
    } else if (!existing.classId && (incomingClassId || fallbackClassId)) {
      existing.classId = incomingClassId ?? fallbackClassId;
    }
    if (params.seatId) existing.seatId = params.seatId;
    if (params.studentId) existing.studentId = params.studentId;
    if (params.agentVersion) existing.agentVersion = params.agentVersion;
    existing.status = "online";
    existing.lastSeenAt = nowIso;
    existing.lastHeartbeatAt = nowMs;
    existing.packetsIn += 1;
    if (wasOffline) {
      existing.reconnectCount += 1;
    }
    return {
      session: existing,
      isNew: false,
      reconnected: wasOffline,
      machineNameChanged,
      previousMachineName,
      ipChanged,
      previousIpAddress
    };
  }
  recordOutboundPacket(clientId) {
    const session = this.get(clientId);
    if (session) {
      session.packetsOut += 1;
    }
  }
  recordScreenFrame(clientId, frameBytes, lastFrameAt) {
    const session = this.get(clientId);
    if (!session) return void 0;
    session.framesRxCount = (session.framesRxCount ?? 0) + 1;
    session.bytesRx = (session.bytesRx ?? 0) + Math.max(0, frameBytes);
    session.lastFrameAt = lastFrameAt;
    session.lastSeenAt = lastFrameAt;
    session.lastHeartbeatAt = Date.now();
    session.status = "online";
    return session;
  }
  setSessionCampus(clientId, campusId, classId) {
    const session = this.get(clientId);
    if (!session) return void 0;
    session.campusId = campusId.trim() || void 0;
    session.campusAssignedBy = "teacher";
    if (classId !== void 0) {
      session.classId = classId.trim() || void 0;
    }
    return session;
  }
  applyDefaultCampusToUnassigned(defaultCampusId, defaultClassId, defaultSessionId) {
    const nextCampus = defaultCampusId?.trim();
    const nextClass = defaultClassId?.trim();
    const nextSession = defaultSessionId?.trim();
    const hasRealSession = Boolean(nextSession && nextSession.toLowerCase() !== "default" && nextSession.toLowerCase() !== "ses-demo");
    if (!nextCampus && !nextClass) return [];
    const updated = [];
    for (const session of this.sessions.values()) {
      let changed = false;
      if (session.campusAssignedBy !== "teacher" && nextCampus) {
        const shouldUpdateCampus = !session.campusId || session.campusAssignedBy === "default" || isPlaceholderCampusId(session.campusId, nextCampus);
        if (shouldUpdateCampus && session.campusId !== nextCampus) {
          session.campusId = nextCampus;
          session.campusAssignedBy = "default";
          changed = true;
        }
      }
      const inTargetCampus = !nextCampus || !session.campusId || session.campusId === nextCampus || session.campusAssignedBy !== "teacher";
      if (nextClass && inTargetCampus && session.classId !== nextClass) {
        session.classId = nextClass;
        changed = true;
      }
      if (hasRealSession && inTargetCampus && (!session.sessionId || session.sessionId.toLowerCase() === "default")) {
        session.sessionId = nextSession;
        changed = true;
      }
      if (changed) {
        updated.push(session);
      }
    }
    return updated;
  }
  updateUiPrefs(clientId, prefs) {
    const session = this.sessions.get(clientId);
    if (!session) return void 0;
    const nowIso = (/* @__PURE__ */ new Date()).toISOString();
    const nestedUiPrefs = typeof prefs.uiPrefs === "object" && prefs.uiPrefs !== null && !Array.isArray(prefs.uiPrefs) ? prefs.uiPrefs : typeof prefs.prefs === "object" && prefs.prefs !== null && !Array.isArray(prefs.prefs) ? prefs.prefs : void 0;
    const mergedPrefs = {
      ...session.uiPrefs,
      ...nestedUiPrefs ?? {},
      ...prefs
    };
    const rawMode = prefs.uiMode ?? prefs.mode ?? nestedUiPrefs?.uiMode ?? nestedUiPrefs?.mode;
    if (rawMode !== void 0) {
      const nextMode = normalizeUiMode(rawMode, session.uiMode);
      mergedPrefs.uiMode = nextMode;
      session.uiMode = nextMode;
      if (nextMode === "hidden") {
        session.hiddenByAgent = true;
        if (typeof prefs.reason === "string" && prefs.reason.trim()) {
          session.hideReason = prefs.reason.trim();
        }
      } else {
        session.hiddenByAgent = false;
        session.hideReason = void 0;
      }
    }
    session.uiPrefs = mergedPrefs;
    session.lastUiPrefsUpdatedAt = nowIso;
    return session;
  }
  markAgentHidden(clientId, reason) {
    const session = this.sessions.get(clientId);
    if (!session) return void 0;
    const nowIso = (/* @__PURE__ */ new Date()).toISOString();
    session.uiMode = "hidden";
    session.hiddenByAgent = true;
    session.hideReason = reason?.trim() || "Ng\u01B0\u1EDDi d\xF9ng \u1EA9n giao di\u1EC7n t\u1EEB m\xE1y con";
    session.lastUiPrefsUpdatedAt = nowIso;
    return session;
  }
  setUiMode(clientId, uiMode) {
    const session = this.sessions.get(clientId);
    if (!session) return void 0;
    session.uiMode = uiMode;
    session.lastUiSyncAt = (/* @__PURE__ */ new Date()).toISOString();
    if (uiMode !== "hidden") {
      session.hiddenByAgent = false;
      session.hideReason = void 0;
    }
    return session;
  }
  updateSupportedCommands(clientId, commands) {
    const session = this.sessions.get(clientId);
    if (!session) return void 0;
    const normalized = Array.from(
      new Set(commands.map((c) => c.trim()).filter((c) => c.length > 0))
    );
    session.supportedCommands = normalized;
    return session;
  }
  clearUnsupportedCommands(clientId) {
    const session = this.sessions.get(clientId);
    if (!session) return void 0;
    session.unsupportedCommands = [];
    return session;
  }
  markUnsupportedCommand(clientId, command) {
    const session = this.sessions.get(clientId);
    const trimmed = command.trim();
    if (!session || !trimmed) return session;
    const list = session.unsupportedCommands ?? [];
    if (!list.includes(trimmed)) {
      session.unsupportedCommands = [...list, trimmed];
    }
    return session;
  }
  resolveCaptureCommand(clientId, preferred = "capture.config") {
    const session = this.sessions.get(clientId);
    if (!session) return preferred;
    const supported = session.supportedCommands ?? [];
    const unsupported = new Set(session.unsupportedCommands ?? []);
    if (supported.length > 0) {
      const supportedSet = new Set(supported);
      if (supportedSet.has(preferred) && !unsupported.has(preferred)) {
        return preferred;
      }
      for (const candidate of CAPTURE_COMPAT_COMMANDS) {
        if (supportedSet.has(candidate) && !unsupported.has(candidate)) {
          return candidate;
        }
      }
    }
    if (!unsupported.has(preferred)) return preferred;
    for (const candidate of CAPTURE_COMPAT_COMMANDS) {
      if (!unsupported.has(candidate)) {
        return candidate;
      }
    }
    return preferred;
  }
  recordClientError(clientId, error) {
    const session = this.sessions.get(clientId);
    if (session) {
      session.lastError = {
        ...error,
        at: (/* @__PURE__ */ new Date()).toISOString()
      };
    }
  }
  markOffline(clientId, nowMs = Date.now()) {
    const session = this.sessions.get(clientId);
    if (!session || session.status === "offline") {
      return null;
    }
    session.status = "offline";
    session.lastOfflineAt = new Date(nowMs).toISOString();
    return session;
  }
  /** Quét toàn bộ phiên đang `online` và đánh dấu `offline` nếu quá hạn heartbeat. */
  sweepTimedOut(nowMs = Date.now()) {
    const timedOut = [];
    for (const session of this.sessions.values()) {
      if (session.status === "online" && nowMs - session.lastHeartbeatAt > this.offlineTimeoutMs) {
        session.status = "offline";
        session.lastOfflineAt = new Date(nowMs).toISOString();
        timedOut.push(session);
      }
    }
    return timedOut;
  }
  get(clientId) {
    const direct = this.sessions.get(clientId);
    if (direct) return direct;
    const lower = clientId.trim().toLowerCase();
    if (!lower) return void 0;
    for (const sess of this.sessions.values()) {
      if (sess.clientId.toLowerCase() === lower) {
        return sess;
      }
    }
    return void 0;
  }
  getAll() {
    return Array.from(this.sessions.values()).map((s) => ({
      ...s,
      previousMachineNames: [...s.previousMachineNames],
      uiPrefs: { ...s.uiPrefs },
      supportedCommands: s.supportedCommands ? [...s.supportedCommands] : [],
      unsupportedCommands: s.unsupportedCommands ? [...s.unsupportedCommands] : [],
      lastError: s.lastError ? { ...s.lastError } : void 0
    }));
  }
  getOnlineCount() {
    let count = 0;
    for (const session of this.sessions.values()) {
      if (session.status === "online") count += 1;
    }
    return count;
  }
  getHiddenClientIds(onlineOnly = true) {
    const ids = [];
    for (const session of this.sessions.values()) {
      if (session.uiMode === "hidden" && (!onlineOnly || session.status === "online")) {
        ids.push(session.clientId);
      }
    }
    return ids;
  }
  resolveClientIdsByTargets(targets) {
    if (!targets || targets.length === 0 || targets.includes("*")) {
      return Array.from(this.sessions.keys());
    }
    const matched = [];
    const seen = /* @__PURE__ */ new Set();
    const addMatch = (clientId) => {
      if (!seen.has(clientId)) {
        seen.add(clientId);
        matched.push(clientId);
      }
    };
    const nameOnlyTargets = /* @__PURE__ */ new Set();
    for (const raw of targets) {
      const trimmed = raw.trim();
      if (!trimmed || trimmed === "*") continue;
      if (this.sessions.has(trimmed)) {
        addMatch(trimmed);
        continue;
      }
      const lower = trimmed.toLowerCase();
      let foundByLowerId = false;
      for (const session of this.sessions.values()) {
        if (session.clientId.toLowerCase() === lower) {
          addMatch(session.clientId);
          foundByLowerId = true;
        }
      }
      if (!foundByLowerId) {
        nameOnlyTargets.add(lower);
      }
    }
    if (nameOnlyTargets.size > 0) {
      for (const session of this.sessions.values()) {
        const nameMatch = nameOnlyTargets.has(session.machineName.toLowerCase());
        const oldNameMatch = session.previousMachineNames.some(
          (n) => nameOnlyTargets.has(n.toLowerCase())
        );
        if (nameMatch || oldNameMatch) {
          addMatch(session.clientId);
        }
      }
    }
    return matched;
  }
};

// src/network-connector/lan-bridge/logMonitor.ts
var LanBridgeLogMonitor = class {
  constructor(maxEntries = 200) {
    this.logs = [];
    this.counters = {
      packetsIn: 0,
      packetsOut: 0,
      droppedPackets: 0,
      alertsCount: 0,
      startedAt: (/* @__PURE__ */ new Date()).toISOString()
    };
    this.listeners = /* @__PURE__ */ new Set();
    this.maxEntries = Math.max(20, maxEntries);
  }
  record(entry) {
    const fullEntry = {
      id: `lblog_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
      timestamp: entry.timestamp ?? (/* @__PURE__ */ new Date()).toISOString(),
      level: entry.level,
      direction: entry.direction,
      clientId: entry.clientId,
      machineName: entry.machineName,
      ipAddress: entry.ipAddress,
      type: entry.type,
      summary: entry.summary
    };
    if (entry.direction === "in") {
      this.counters.packetsIn += 1;
    } else if (entry.direction === "out") {
      this.counters.packetsOut += 1;
    } else if (entry.direction === "alert") {
      this.counters.alertsCount += 1;
    }
    this.logs = [fullEntry, ...this.logs].slice(0, this.maxEntries);
    for (const listener of this.listeners) {
      listener();
    }
    return fullEntry;
  }
  recordDropped(params) {
    this.counters.droppedPackets += 1;
    return this.record({
      level: "warn",
      direction: "sys",
      ipAddress: params.ipAddress,
      clientId: params.clientId,
      type: `dropped:${params.errorCode}`,
      summary: params.reason
    });
  }
  getCounters() {
    return { ...this.counters };
  }
  getLogs(limit = 100) {
    return this.logs.slice(0, Math.max(1, limit));
  }
  subscribe(listener) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
};

// src/network-connector/lan-bridge/eventBusBridge.ts
var LAN_BRIDGE_MODULE_ID = "network-connector";
var LAN_ALERT_EVENT_NAME = "network.alert";
var LAN_CLIENT_PRESENCE_EVENT = "network.client_presence";
var LAN_UI_STATE_CHANGED_EVENT = "network.client_ui_state_changed";
var DIRECT_DOWNLINK_EVENTS = [
  "display.sync",
  "seat.self_selection_requested",
  "seat.self_selection_closed",
  "game.force_stop",
  "game.leaderboard_final",
  "command.dispatch",
  "help.resolved",
  "screen.stream_policy",
  "monitor.stream_quality",
  "capture.config",
  "remote.input",
  "input.mouse",
  "input.keyboard",
  "remote.stop",
  "screen.broadcast_client"
];
var COMMAND_DISPATCHER_EVENTS = [
  "control.command_dispatched",
  "machine_control_command",
  "MACHINE_CONTROL_COMMAND",
  "CLASS_MGMT_QUICK_CONTROL_EXECUTED",
  "QUICK_CONTROL_EXECUTED",
  "QUICK_CONTROL_LOCK_SCREEN",
  "QUICK_CONTROL_BLACK_SCREEN",
  "QUICK_CONTROL_LOCK_INPUT",
  "QUICK_CONTROL_TOGGLE_INTERNET",
  "QUICK_CONTROL_TOGGLE_MUTE",
  "QUICK_CONTROL_QUICK_LAUNCH",
  "QUICK_CONTROL_CLEANUP_APPS",
  "QUICK_CONTROL_REFRESH_STATE"
];
var LanEventBusBridge = class {
  constructor(options) {
    this.unsubscribers = [];
    this.attached = false;
    this.bus = options.bus ?? eventBus;
    this.onSendDownlink = options.onSendDownlink;
    this.onAlert = options.onAlert;
  }
  /** Gắn listener chiều xuống (EventBus -> Máy con qua WebSocket). */
  attach() {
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
  detach() {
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
  forwardUplinkToBus(envelope, session) {
    const channel = envelope.type === "client.heartbeat" || envelope.type === "screen.frame" ? "telemetry" : envelope.type === "agent.runtime_error" ? "audit" : "event";
    const resolvedRequestId = envelope.requestId ?? (typeof envelope.payload.requestId === "string" && envelope.payload.requestId.trim() ? envelope.payload.requestId.trim() : void 0) ?? (typeof envelope.payload.helpId === "string" && envelope.payload.helpId.trim() ? envelope.payload.helpId.trim() : void 0) ?? envelope.correlationId;
    this.bus.emit({
      fromModule: LAN_BRIDGE_MODULE_ID,
      toModule: "*",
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
        ...resolvedRequestId ? { requestId: resolvedRequestId } : {},
        ...typeof envelope.payload.helpId === "string" && envelope.payload.helpId.trim() ? { helpId: envelope.payload.helpId.trim() } : {},
        session: envelope.session,
        source: envelope.source,
        data: envelope.payload
      }
    });
    if (envelope.type === "help.requested") {
      const payload = envelope.payload;
      const reason = typeof payload.reason === "string" && payload.reason.trim() ? payload.reason.trim() : typeof payload.message === "string" && payload.message.trim() ? payload.message.trim() : "H\u1ECDc sinh y\xEAu c\u1EA7u h\u1ED7 tr\u1EE3.";
      return this.emitAlert({
        alertId: generateMessageId("alt"),
        severity: payload.urgency === "high" ? "critical" : "warning",
        alertType: "help.requested",
        clientId: session.clientId,
        machineName: session.machineName,
        ipAddress: session.ipAddress,
        title: `Y\xEAu c\u1EA7u h\u1ED7 tr\u1EE3 t\u1EEB ${session.machineName}`,
        message: reason,
        reason,
        correlationId: envelope.correlationId ?? envelope.messageId,
        timestamp: envelope.timestamp,
        rawPayload: envelope.payload
      });
    }
    if (envelope.type === "command.ack" && isCommandAckError(envelope.payload)) {
      const payload = envelope.payload;
      const errorCode = typeof payload.errorCode === "string" && payload.errorCode.trim() ? payload.errorCode.trim() : "COMMAND_FAILED";
      const reason = typeof payload.reason === "string" && payload.reason.trim() ? payload.reason.trim() : typeof payload.detail === "string" && payload.detail.trim() ? payload.detail.trim() : "M\xE1y con th\u1EF1c thi l\u1EC7nh kh\xF4ng th\xE0nh c\xF4ng.";
      const suggestedFix = typeof payload.suggestedFix === "string" && payload.suggestedFix.trim() ? payload.suggestedFix.trim() : "Ki\u1EC3m tra quy\u1EC1n th\u1EF1c thi c\u1EE7a StudentAgent ho\u1EB7c g\u1EEDi l\u1EA1i l\u1EC7nh.";
      return this.emitAlert({
        alertId: generateMessageId("alt"),
        severity: "error",
        alertType: "command.ack.error",
        clientId: session.clientId,
        machineName: session.machineName,
        ipAddress: session.ipAddress,
        title: `L\u1ED7i th\u1EF1c thi l\u1EC7nh t\u1EA1i ${session.machineName} (${errorCode})`,
        message: `${reason} \u2014 G\u1EE3i \xFD: ${suggestedFix}`,
        errorCode,
        reason,
        suggestedFix,
        correlationId: envelope.correlationId ?? envelope.messageId,
        timestamp: envelope.timestamp,
        rawPayload: envelope.payload
      });
    }
    if (envelope.type === "agent.runtime_error") {
      const payload = envelope.payload;
      const errorCode = typeof payload.errorCode === "string" && payload.errorCode.trim() ? payload.errorCode.trim() : "AGENT_RUNTIME_ERROR";
      const reason = typeof payload.reason === "string" && payload.reason.trim() ? payload.reason.trim() : typeof payload.message === "string" && payload.message.trim() ? payload.message.trim() : "StudentAgent g\u1EB7p l\u1ED7i khi ch\u1EA1y.";
      const suggestedFix = typeof payload.suggestedFix === "string" && payload.suggestedFix.trim() ? payload.suggestedFix.trim() : "Ki\u1EC3m tra nh\u1EADt k\xFD StudentAgent ho\u1EB7c kh\u1EDFi \u0111\u1ED9ng l\u1EA1i d\u1ECBch v\u1EE5 m\xE1y con.";
      return this.emitAlert({
        alertId: generateMessageId("alt"),
        severity: payload.severity === "critical" ? "critical" : "error",
        alertType: "agent.runtime_error",
        clientId: session.clientId,
        machineName: session.machineName,
        ipAddress: session.ipAddress,
        title: `L\u1ED7i StudentAgent t\u1EA1i ${session.machineName} (${errorCode})`,
        message: `${reason} \u2014 G\u1EE3i \xFD: ${suggestedFix}`,
        errorCode,
        reason,
        suggestedFix,
        correlationId: envelope.correlationId ?? envelope.messageId,
        timestamp: envelope.timestamp,
        rawPayload: envelope.payload
      });
    }
    return null;
  }
  emitClientPresence(session, status, reason) {
    this.bus.emit({
      fromModule: LAN_BRIDGE_MODULE_ID,
      toModule: "*",
      channel: "telemetry",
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
        isOnline: status === "online",
        reason,
        lastSeenAt: session.lastSeenAt
      }
    });
    if (status === "offline") {
      this.emitAlert({
        alertId: generateMessageId("alt"),
        severity: "warning",
        alertType: "client.offline",
        clientId: session.clientId,
        machineName: session.machineName,
        ipAddress: session.ipAddress,
        title: `M\u1EA5t k\u1EBFt n\u1ED1i m\xE1y con ${session.machineName}`,
        message: reason ?? "Kh\xF4ng nh\u1EADn \u0111\u01B0\u1EE3c heartbeat \u0111\xFAng h\u1EA1n.",
        reason: reason ?? "HEARTBEAT_TIMEOUT",
        suggestedFix: "Ki\u1EC3m tra k\u1EBFt n\u1ED1i LAN/Wi-Fi ho\u1EB7c tr\u1EA1ng th\xE1i ti\u1EBFn tr\xECnh StudentAgent.",
        timestamp: (/* @__PURE__ */ new Date()).toISOString(),
        rawPayload: { clientId: session.clientId, status }
      });
    }
  }
  emitClientUiStateChanged(session, trigger, reason) {
    this.bus.emit({
      fromModule: LAN_BRIDGE_MODULE_ID,
      toModule: "*",
      channel: "event",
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
        updatedAt: (/* @__PURE__ */ new Date()).toISOString()
      }
    });
  }
  emitAlert(alert) {
    this.bus.emit({
      fromModule: LAN_BRIDGE_MODULE_ID,
      toModule: "*",
      channel: "event",
      eventOrCommand: LAN_ALERT_EVENT_NAME,
      targetMachineIds: [alert.clientId],
      correlationId: alert.correlationId,
      payload: { ...alert }
    });
    this.onAlert?.(alert);
    return alert;
  }
  handleDownlinkFromBus(env) {
    if (env.fromModule === LAN_BRIDGE_MODULE_ID) return;
    const rawPayload = isPlainObject(env.payload) ? env.payload : {};
    const payload = env.eventOrCommand === "display.sync" ? normalizeDisplaySyncPayload(rawPayload) : rawPayload;
    const message = createEnvelope({
      type: env.eventOrCommand,
      correlationId: env.correlationId,
      requestId: typeof rawPayload.requestId === "string" && rawPayload.requestId.trim() ? rawPayload.requestId.trim() : env.correlationId,
      session: {
        clientId: env.targetMachineIds.length === 1 && env.targetMachineIds[0] !== "*" ? env.targetMachineIds[0] : "*",
        sessionId: typeof rawPayload.sessionId === "string" ? rawPayload.sessionId : void 0,
        campusId: typeof rawPayload.campusId === "string" ? rawPayload.campusId : void 0,
        classId: typeof rawPayload.classId === "string" ? rawPayload.classId : void 0,
        machineName: typeof rawPayload.machineName === "string" ? rawPayload.machineName : void 0
      },
      source: {
        role: "server",
        id: env.fromModule
      },
      payload
    });
    this.onSendDownlink({
      envelope: message,
      targetMachineIds: env.targetMachineIds
    });
  }
  handleCommandDispatcherEvent(env) {
    if (env.fromModule === LAN_BRIDGE_MODULE_ID) return;
    const rawPayload = isPlainObject(env.payload) ? env.payload : {};
    const rawCommandType = typeof rawPayload.commandType === "string" && rawPayload.commandType.trim() ? rawPayload.commandType.trim() : typeof rawPayload.action === "string" && rawPayload.action.trim() ? rawPayload.action.trim() : env.eventOrCommand;
    const normalizedPayload = normalizeCommandDispatchPayload(rawPayload, rawCommandType);
    const action = typeof normalizedPayload.action === "string" && normalizedPayload.action.trim() ? normalizedPayload.action.trim() : rawCommandType;
    const requestId = typeof rawPayload.requestId === "string" && rawPayload.requestId.trim() || typeof rawPayload.commandId === "string" && rawPayload.commandId.trim() || env.correlationId;
    const correlationId = env.correlationId ?? requestId;
    const singleClientId = env.targetMachineIds.length === 1 && env.targetMachineIds[0] !== "*" ? env.targetMachineIds[0] : typeof rawPayload.clientId === "string" && rawPayload.clientId.trim() ? rawPayload.clientId.trim() : void 0;
    const campusId = typeof rawPayload.campusId === "string" && rawPayload.campusId.trim() ? rawPayload.campusId.trim() : void 0;
    const classId = typeof rawPayload.classId === "string" && rawPayload.classId.trim() ? rawPayload.classId.trim() : void 0;
    const sessionId = resolveEffectiveSessionId(
      typeof rawPayload.sessionId === "string" ? rawPayload.sessionId : void 0
    );
    const message = createEnvelope({
      type: "command.dispatch",
      correlationId,
      requestId,
      session: {
        clientId: singleClientId ?? "*",
        sessionId,
        campusId,
        classId,
        machineName: typeof rawPayload.machineName === "string" ? rawPayload.machineName : void 0
      },
      source: {
        role: "server",
        id: env.fromModule
      },
      payload: {
        command: "machine_control_command",
        action,
        ...normalizedPayload,
        ...singleClientId ? { clientId: singleClientId } : {},
        ...campusId ? { campusId } : {},
        ...classId ? { classId } : {},
        ...sessionId ? { sessionId } : {},
        ...requestId ? { requestId } : {},
        ...correlationId ? { correlationId } : {}
      }
    });
    this.onSendDownlink({
      envelope: message,
      targetMachineIds: env.targetMachineIds
    });
  }
};

// src/network-connector/lan-bridge/browserLanBridgeClient.ts
var MAX_DEBUG_PACKETS = 500;
var EXPECTS_ACK_DOWNLINK_TYPES = /* @__PURE__ */ new Set([
  "help.resolved",
  "command.dispatch",
  "capture.config",
  "screen.stream_policy",
  "monitor.stream_quality",
  "seat.self_selection_requested",
  "seat.self_selection_closed",
  "game.force_stop",
  "game.leaderboard_final"
]);
function expectsAckForType(type) {
  return EXPECTS_ACK_DOWNLINK_TYPES.has(type);
}
function isValidTargetClientId(value) {
  if (typeof value !== "string") return false;
  const trimmed = value.trim();
  return trimmed.length > 0 && trimmed !== "*" && trimmed.toLowerCase() !== "(missing-clientid)";
}
var LAN_SESSIONS_SYNCED_EVENT = "network.lan_sessions_synced";
var LAN_COMMAND_TRANSPORT_EVENT = "network.command_transport_result";
var LAN_CURSOR_STATE_EVENT = "network.cursor_state";
var LAN_LINK_METRICS_EVENT = "network.lan_link_metrics";
var FRAME_UI_THROTTLE_MS = 180;
function estimateBase64PayloadBytes(b64) {
  const clean = b64.replace(/\s+/g, "");
  if (!clean) return 0;
  let pad = 0;
  if (clean.endsWith("==")) pad = 2;
  else if (clean.endsWith("=")) pad = 1;
  return Math.max(0, Math.floor(clean.length * 3 / 4) - pad);
}
function parseIncomingScreenFrame(raw, prev) {
  const nested = raw.data && typeof raw.data === "object" && !Array.isArray(raw.data) ? raw.data : raw.payload && typeof raw.payload === "object" && !Array.isArray(raw.payload) ? raw.payload : void 0;
  const src = nested ? { ...nested, ...raw } : raw;
  const sessObj = src.session && typeof src.session === "object" && !Array.isArray(src.session) ? src.session : void 0;
  const clientId = typeof src.clientId === "string" && src.clientId.trim() || typeof sessObj?.clientId === "string" && sessObj.clientId.trim() || "";
  if (!clientId) return null;
  const mimeType = typeof src.mimeType === "string" && src.mimeType.trim() ? src.mimeType.trim() : "image/jpeg";
  const declaredKind = typeof src.frameKind === "string" ? src.frameKind.trim().toLowerCase() : typeof src.kind === "string" ? src.kind.trim().toLowerCase() : typeof src.type === "string" ? src.type.trim().toLowerCase() : "";
  const rawTileList = Array.isArray(src.dirty_tiles) ? src.dirty_tiles : Array.isArray(src.dirtyTiles) ? src.dirtyTiles : Array.isArray(src.tiles) ? src.tiles : null;
  const binaryStreamActive = src.binaryStreamActive === true;
  const packetSeq = typeof src.seq === "number" && Number.isFinite(src.seq) ? Math.floor(src.seq) : typeof src.frameSeq === "number" && Number.isFinite(src.frameSeq) ? Math.floor(src.frameSeq) : void 0;
  const packetPrevSeq = typeof src.prevSeq === "number" && Number.isFinite(src.prevSeq) ? Math.floor(src.prevSeq) : typeof src.baseSeq === "number" && Number.isFinite(src.baseSeq) ? Math.floor(src.baseSeq) : void 0;
  if (declaredKind === "dirty_tiles" || rawTileList !== null) {
    const parsedTiles = [];
    let tileBytesTotal = 0;
    if (!binaryStreamActive && rawTileList) {
      for (const rawItem of rawTileList) {
        if (!rawItem || typeof rawItem !== "object" || Array.isArray(rawItem)) continue;
        const item = rawItem;
        const x = typeof item.x === "number" && Number.isFinite(item.x) ? Math.max(0, Math.round(item.x)) : 0;
        const y = typeof item.y === "number" && Number.isFinite(item.y) ? Math.max(0, Math.round(item.y)) : 0;
        const rawW = typeof item.w === "number" ? item.w : typeof item.width === "number" ? item.width : 0;
        const rawH = typeof item.h === "number" ? item.h : typeof item.height === "number" ? item.height : 0;
        const w = Math.round(rawW);
        const h = Math.round(rawH);
        if (w <= 0 || h <= 0) continue;
        const tileMime = typeof item.mimeType === "string" && item.mimeType.trim() ? item.mimeType.trim() : mimeType;
        const rawStr = typeof item.data === "string" ? item.data : typeof item.imageData === "string" ? item.imageData : typeof item.base64 === "string" ? item.base64 : typeof item.imageBase64 === "string" ? item.imageBase64 : void 0;
        const normalized = rawStr && !isImagePlaceholder(rawStr) ? normalizeBase64ImageSrc(rawStr, tileMime) : void 0;
        if (!normalized) continue;
        const commaIdx = normalized.indexOf(",");
        const byteLen = typeof item.byteLength === "number" && item.byteLength > 0 ? item.byteLength : commaIdx >= 0 ? estimateBase64PayloadBytes(normalized.slice(commaIdx + 1)) : normalized.length;
        tileBytesTotal += byteLen;
        parsedTiles.push({
          x,
          y,
          w,
          h,
          mimeType: tileMime,
          imageData: normalized,
          byteLength: byteLen
        });
      }
    }
    const framesRxCount2 = typeof src.framesRxCount === "number" && src.framesRxCount >= 0 ? src.framesRxCount : (prev?.framesRxCount ?? 0) + 1;
    const incomingBytes2 = typeof src.lastFrameBytes === "number" && src.lastFrameBytes >= 0 ? src.lastFrameBytes : tileBytesTotal;
    const bytesRx2 = typeof src.bytesRx === "number" && src.bytesRx >= 0 ? src.bytesRx : (prev?.bytesRx ?? 0) + incomingBytes2;
    const width2 = typeof src.width === "number" && src.width > 0 ? Math.round(src.width) : prev?.width;
    const height2 = typeof src.height === "number" && src.height > 0 ? Math.round(src.height) : prev?.height;
    const nowIso2 = (/* @__PURE__ */ new Date()).toISOString();
    return {
      clientId,
      frameKind: "dirty_tiles",
      ...packetSeq !== void 0 ? { seq: packetSeq } : {},
      ...packetPrevSeq !== void 0 ? { prevSeq: packetPrevSeq } : {},
      ...!binaryStreamActive ? { tiles: parsedTiles } : {},
      mimeType,
      ...width2 !== void 0 ? { width: width2 } : {},
      ...height2 !== void 0 ? { height: height2 } : {},
      unchanged: parsedTiles.length === 0 && src.unchanged === true,
      activeApp: typeof src.activeApp === "string" ? src.activeApp : prev?.activeApp,
      windowTitle: typeof src.windowTitle === "string" ? src.windowTitle : prev?.windowTitle,
      capturedAt: typeof src.capturedAt === "string" && src.capturedAt.trim() ? src.capturedAt : nowIso2,
      lastFrameAt: typeof src.lastFrameAt === "string" && src.lastFrameAt.trim() ? src.lastFrameAt : nowIso2,
      framesRxCount: framesRxCount2,
      bytesRx: bytesRx2,
      lastFrameBytes: incomingBytes2
    };
  }
  const candidates = [
    src.imageData,
    src.dataUrl,
    src.imageBase64,
    src.frameBase64,
    src.base64,
    src.frame,
    src.image,
    src.screenshot,
    src.thumbnail,
    src.imageUrl,
    src.frameUrl,
    src.url
  ];
  let imageData;
  let url;
  let computedBytes = 0;
  for (const cand of candidates) {
    if (typeof cand !== "string") continue;
    const trimmed = cand.trim();
    if (!trimmed || isImagePlaceholder(trimmed)) continue;
    if (isImageUrlString(trimmed)) {
      url = trimmed;
      imageData = trimmed;
      computedBytes = trimmed.length;
      break;
    }
    const normalized = normalizeBase64ImageSrc(trimmed, mimeType);
    if (normalized) {
      imageData = normalized;
      const commaIdx = normalized.indexOf(",");
      computedBytes = commaIdx >= 0 ? estimateBase64PayloadBytes(normalized.slice(commaIdx + 1)) : normalized.length;
      break;
    }
  }
  const unchanged = typeof src.unchanged === "boolean" ? src.unchanged : void 0;
  const prevValidImage = !binaryStreamActive && prev?.imageData && !isImagePlaceholder(prev.imageData) ? prev.imageData : void 0;
  const prevValidUrl = !binaryStreamActive && prev?.url && !isImagePlaceholder(prev.url) ? prev.url : void 0;
  const effectiveImageData = binaryStreamActive ? void 0 : imageData ?? prevValidImage;
  const effectiveUrl = binaryStreamActive ? void 0 : url ?? (imageData ? void 0 : prevValidUrl);
  const effectiveMimeType = imageData || !prev?.mimeType ? mimeType : prev.mimeType;
  const framesRxCount = typeof src.framesRxCount === "number" && src.framesRxCount >= 0 ? src.framesRxCount : (prev?.framesRxCount ?? 0) + 1;
  const incomingBytes = typeof src.lastFrameBytes === "number" && src.lastFrameBytes >= 0 ? src.lastFrameBytes : typeof src.sizeBytes === "number" && src.sizeBytes >= 0 ? src.sizeBytes : computedBytes;
  const lastFrameBytes = incomingBytes > 0 ? incomingBytes : unchanged || !imageData && prevValidImage ? prev?.lastFrameBytes ?? 0 : 0;
  const bytesRx = typeof src.bytesRx === "number" && src.bytesRx >= 0 ? src.bytesRx : (prev?.bytesRx ?? 0) + incomingBytes;
  const width = typeof src.width === "number" && src.width > 0 ? Math.round(src.width) : prev?.width;
  const height = typeof src.height === "number" && src.height > 0 ? Math.round(src.height) : prev?.height;
  const hash = typeof src.hash === "string" && src.hash.trim() ? src.hash.trim() : prev?.hash;
  const nowIso = (/* @__PURE__ */ new Date()).toISOString();
  const capturedAt = typeof src.capturedAt === "string" && src.capturedAt.trim() ? src.capturedAt : nowIso;
  const lastFrameAt = typeof src.lastFrameAt === "string" && src.lastFrameAt.trim() ? src.lastFrameAt : nowIso;
  const rawError = typeof src.lastFrameError === "string" && src.lastFrameError.trim() ? src.lastFrameError.trim() : void 0;
  const lastFrameError = effectiveImageData || binaryStreamActive ? rawError && !rawError.startsWith("FRAME_EMPTY_IMAGE") ? rawError : void 0 : rawError ?? "FRAME_EMPTY_IMAGE";
  return {
    clientId,
    frameKind: "full",
    ...packetSeq !== void 0 ? { seq: packetSeq } : {},
    ...effectiveImageData ? { imageData: effectiveImageData } : {},
    ...effectiveUrl ? { url: effectiveUrl } : {},
    mimeType: effectiveMimeType,
    ...width !== void 0 ? { width } : {},
    ...height !== void 0 ? { height } : {},
    ...hash ? { hash } : {},
    ...unchanged !== void 0 ? { unchanged } : {},
    activeApp: typeof src.activeApp === "string" ? src.activeApp : prev?.activeApp,
    windowTitle: typeof src.windowTitle === "string" ? src.windowTitle : prev?.windowTitle,
    openApps: Array.isArray(src.openApps) ? src.openApps : prev?.openApps,
    runningProcesses: Array.isArray(src.runningProcesses) ? src.runningProcesses : prev?.runningProcesses,
    cpuPct: typeof src.cpuPct === "number" ? src.cpuPct : prev?.cpuPct,
    ramPct: typeof src.ramPct === "number" ? src.ramPct : prev?.ramPct,
    capturedAt,
    lastFrameAt,
    framesRxCount,
    bytesRx,
    lastFrameBytes,
    ...lastFrameError ? { lastFrameError } : {}
  };
}
var BROWSER_DOWNLINK_TYPES = [
  "display.sync",
  "seat.self_selection_requested",
  "seat.self_selection_closed",
  "help.resolved",
  "game.force_stop",
  "game.leaderboard_final",
  "command.dispatch",
  "screen.stream_policy",
  "monitor.stream_quality",
  "capture.config",
  "remote.input",
  "input.mouse",
  "input.keyboard",
  "remote.stop",
  "screen.broadcast_client"
];
var BROWSER_COMMAND_EVENTS = [
  "control.command_dispatched",
  "machine_control_command",
  "CLASS_MGMT_QUICK_CONTROL_EXECUTED",
  "QUICK_CONTROL_EXECUTED",
  "MACHINE_CONTROL_COMMAND",
  "NETWORK_POLICY_UPDATED",
  "FILES_SENT_TO_STUDENTS",
  "ASSIGNMENTS_COLLECTED"
];
function getCandidateBaseUrls() {
  if (typeof window === "undefined") return [];
  const host = window.location.hostname || "127.0.0.1";
  const sameOrigin = "";
  const bridgeDirect = `http://${host}:8765`;
  return window.location.port === "8765" ? [sameOrigin] : [sameOrigin, bridgeDirect];
}
var BrowserLanBridgeClient = class {
  constructor() {
    this.started = false;
    this.eventSource = null;
    this.reconnectTimer = null;
    this.activeBaseUrl = "";
    this.baseIndex = 0;
    this.sessionsById = /* @__PURE__ */ new Map();
    this.unsubscribers = [];
    this.connected = false;
    this.debugEnabled = false;
    this.debugPackets = [];
    this.debugListeners = /* @__PURE__ */ new Set();
    this.pendingHelpResolutions = /* @__PURE__ */ new Map();
    /** Kênh ảnh tách biệt khỏi Tx/Rx lệnh: chỉ giữ DUY NHẤT frame mới nhất theo clientId trong RAM */
    this.latestFramesByClientId = /* @__PURE__ */ new Map();
    this.frameStatsByClientId = /* @__PURE__ */ new Map();
    this.loggedFirstFrameDiagByClientId = /* @__PURE__ */ new Set();
    this.pendingFrameBatch = /* @__PURE__ */ new Map();
    this.frameFlushRafId = null;
    this.frameFlushTimer = null;
    this.screenFrameListeners = /* @__PURE__ */ new Set();
    this.soloRemoteClientId = null;
    this.soloFrameListeners = /* @__PURE__ */ new Map();
    this.soloWs = null;
    this.soloWsClientKey = null;
    this.soloWsActive = false;
    this.soloWsReconnectTimer = null;
    this.lastKeyframeReqAtByClientId = /* @__PURE__ */ new Map();
    this.soloLinkMetricsByClientId = /* @__PURE__ */ new Map();
    this.soloLinkMetricsListeners = /* @__PURE__ */ new Map();
    this.soloProbeTimer = null;
    this.soloProbeInitialTimers = [];
    this.soloProbeSeq = 0;
    this.latestCursorByClientId = /* @__PURE__ */ new Map();
    this.lastCursorSeqByClientId = /* @__PURE__ */ new Map();
    this.unsupportedCommandsByClientId = /* @__PURE__ */ new Map();
    this.lastDisplaySyncSentByClientId = /* @__PURE__ */ new Map();
    this.activeContext = {};
  }
  start() {
    if (this.started || typeof window === "undefined") return;
    this.started = true;
    this.wireDownlinkForwarders();
    this.connectSse();
  }
  stop() {
    if (!this.started) return;
    this.started = false;
    this.connected = false;
    this.clearSoloRemoteBuffer();
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.frameFlushRafId !== null && typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(this.frameFlushRafId);
      this.frameFlushRafId = null;
    }
    if (this.frameFlushTimer) {
      clearTimeout(this.frameFlushTimer);
      this.frameFlushTimer = null;
    }
    if (this.eventSource) {
      this.eventSource.close();
      this.eventSource = null;
    }
    while (this.unsubscribers.length > 0) {
      this.unsubscribers.pop()?.();
    }
  }
  isConnected() {
    return this.connected;
  }
  getActiveBaseUrl() {
    return this.activeBaseUrl;
  }
  getSessions() {
    return Array.from(this.sessionsById.values());
  }
  getActiveContext() {
    return { ...this.activeContext };
  }
  getUnsupportedCommands(clientId) {
    const set = this.unsupportedCommandsByClientId.get(clientId);
    const sess = this.sessionsById.get(clientId);
    return Array.from(
      /* @__PURE__ */ new Set([...set ? Array.from(set) : [], ...sess?.unsupportedCommands ?? []])
    );
  }
  getPreferredCaptureCommand(clientId, preferred = "capture.config") {
    const sess = this.sessionsById.get(clientId);
    const unsupported = /* @__PURE__ */ new Set([
      ...this.unsupportedCommandsByClientId.get(clientId) ?? [],
      ...sess?.unsupportedCommands ?? []
    ]);
    const supported = sess?.supportedCommands ?? [];
    if (supported.length > 0) {
      const supportedSet = new Set(supported);
      if (supportedSet.has(preferred) && !unsupported.has(preferred)) {
        return preferred;
      }
      for (const candidate of CAPTURE_COMPAT_COMMANDS) {
        if (supportedSet.has(candidate) && !unsupported.has(candidate)) {
          return candidate;
        }
      }
    }
    if (!unsupported.has(preferred)) return preferred;
    for (const candidate of CAPTURE_COMPAT_COMMANDS) {
      if (!unsupported.has(candidate)) {
        return candidate;
      }
    }
    return preferred;
  }
  getLatestScreenFrame(clientId) {
    const clean = clientId.trim();
    if (!clean) return void 0;
    const direct = this.latestFramesByClientId.get(clean);
    if (direct) return direct;
    const lower = clean.toLowerCase();
    for (const [k, v] of this.latestFramesByClientId.entries()) {
      if (k.toLowerCase() === lower) return v;
    }
    return void 0;
  }
  getScreenFrameDiagnostics(clientId) {
    const clean = clientId.trim();
    if (!clean) return void 0;
    const direct = this.frameStatsByClientId.get(clean);
    if (direct) return direct;
    const lower = clean.toLowerCase();
    for (const [k, v] of this.frameStatsByClientId.entries()) {
      if (k.toLowerCase() === lower) return v;
    }
    return void 0;
  }
  getAllLatestScreenFrames() {
    return new Map(this.latestFramesByClientId);
  }
  subscribeScreenFrames(listener) {
    this.screenFrameListeners.add(listener);
    listener(new Map(this.latestFramesByClientId));
    return () => {
      this.screenFrameListeners.delete(listener);
    };
  }
  resolveViewerWsUrl(clientId) {
    if (typeof window === "undefined") return null;
    const base = this.activeBaseUrl || `http://${window.location.hostname || "127.0.0.1"}:8765`;
    try {
      const parsed = new URL(base, window.location.href);
      const wsProto = parsed.protocol === "https:" ? "wss:" : "ws:";
      return `${wsProto}//${parsed.host}/ws-viewer?clientId=${encodeURIComponent(clientId)}`;
    } catch {
      const host = window.location.hostname || "127.0.0.1";
      return `ws://${host}:8765/ws-viewer?clientId=${encodeURIComponent(clientId)}`;
    }
  }
  disconnectSoloViewerWs() {
    if (this.soloWsReconnectTimer) {
      clearTimeout(this.soloWsReconnectTimer);
      this.soloWsReconnectTimer = null;
    }
    this.soloWsActive = false;
    this.soloWsClientKey = null;
    if (this.soloWs) {
      const ws = this.soloWs;
      this.soloWs = null;
      ws.onopen = null;
      ws.onmessage = null;
      ws.onerror = null;
      ws.onclose = null;
      try {
        if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
          ws.close(1e3, "Solo stream stopped");
        }
      } catch {
      }
    }
  }
  decodeViewerBinaryPacket(buf) {
    if (!(buf instanceof ArrayBuffer) || buf.byteLength < 8) return null;
    const view = new DataView(buf);
    const bytes = new Uint8Array(buf);
    const metaLen = view.getUint32(0, false);
    if (metaLen > 1 && metaLen <= 512 * 1024 && 4 + metaLen <= buf.byteLength) {
      try {
        const metaText = new TextDecoder().decode(bytes.subarray(4, 4 + metaLen));
        const meta = JSON.parse(metaText);
        const cid = typeof meta.clientId === "string" ? meta.clientId.trim() : "";
        const defaultMime = typeof meta.mimeType === "string" && meta.mimeType.trim() ? meta.mimeType.trim() : "image/jpeg";
        const nowIso = (/* @__PURE__ */ new Date()).toISOString();
        const rawTiles = Array.isArray(meta.tiles) ? meta.tiles : Array.isArray(meta.dirtyTiles) ? meta.dirtyTiles : Array.isArray(meta.dirty_tiles) ? meta.dirty_tiles : null;
        const isDirty = meta.frameKind === "dirty_tiles" || meta.kind === "dirty_tiles" || rawTiles !== null;
        if (cid && isDirty) {
          const payloadStart = 4 + metaLen;
          let cursor = payloadStart;
          const tiles = [];
          for (const rawTile of rawTiles ?? []) {
            if (!rawTile || typeof rawTile !== "object" || Array.isArray(rawTile)) continue;
            const item = rawTile;
            const x = typeof item.x === "number" && Number.isFinite(item.x) ? Math.max(0, Math.round(item.x)) : 0;
            const y = typeof item.y === "number" && Number.isFinite(item.y) ? Math.max(0, Math.round(item.y)) : 0;
            const w = Math.round(
              typeof item.w === "number" ? item.w : typeof item.width === "number" ? item.width : 0
            );
            const h = Math.round(
              typeof item.h === "number" ? item.h : typeof item.height === "number" ? item.height : 0
            );
            if (w <= 0 || h <= 0) continue;
            const len = Math.floor(
              typeof item.byteLength === "number" ? item.byteLength : typeof item.size === "number" ? item.size : typeof item.length === "number" ? item.length : 0
            );
            if (len <= 0) continue;
            const start = typeof item.offset === "number" && item.offset >= 0 ? payloadStart + Math.floor(item.offset) : cursor;
            if (start + len > buf.byteLength) continue;
            const tileBin = buf.slice(start, start + len);
            if (typeof item.offset !== "number") {
              cursor = start + len;
            }
            tiles.push({
              x,
              y,
              w,
              h,
              mimeType: typeof item.mimeType === "string" && item.mimeType.trim() ? item.mimeType.trim() : defaultMime,
              binary: tileBin,
              byteLength: len
            });
          }
          return {
            clientId: cid,
            frameKind: "dirty_tiles",
            isKeyframe: false,
            mimeType: defaultMime,
            width: typeof meta.width === "number" ? meta.width : void 0,
            height: typeof meta.height === "number" ? meta.height : void 0,
            seq: typeof meta.seq === "number" ? meta.seq : void 0,
            prevSeq: typeof meta.prevSeq === "number" ? meta.prevSeq : void 0,
            tiles,
            framesRxCount: typeof meta.framesRxCount === "number" ? meta.framesRxCount : void 0,
            lastFrameBytes: typeof meta.lastFrameBytes === "number" ? meta.lastFrameBytes : Math.max(0, buf.byteLength - payloadStart),
            capturedAt: typeof meta.capturedAt === "string" ? meta.capturedAt : nowIso,
            lastFrameAt: typeof meta.lastFrameAt === "string" ? meta.lastFrameAt : nowIso
          };
        }
        const imageBuffer = buf.slice(4 + metaLen);
        if (cid && imageBuffer.byteLength > 0) {
          return {
            clientId: cid,
            frameKind: "full",
            isKeyframe: meta.isKeyframe !== false,
            binary: imageBuffer,
            mimeType: defaultMime,
            width: typeof meta.width === "number" ? meta.width : void 0,
            height: typeof meta.height === "number" ? meta.height : void 0,
            seq: typeof meta.seq === "number" ? meta.seq : void 0,
            framesRxCount: typeof meta.framesRxCount === "number" ? meta.framesRxCount : void 0,
            lastFrameBytes: typeof meta.lastFrameBytes === "number" ? meta.lastFrameBytes : imageBuffer.byteLength,
            capturedAt: typeof meta.capturedAt === "string" ? meta.capturedAt : nowIso,
            lastFrameAt: typeof meta.lastFrameAt === "string" ? meta.lastFrameAt : nowIso
          };
        }
      } catch {
      }
    }
    if (this.soloRemoteClientId && bytes.byteLength > 4) {
      let mimeType = null;
      if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) {
        mimeType = "image/jpeg";
      } else if (bytes[0] === 137 && bytes[1] === 80 && bytes[2] === 78 && bytes[3] === 71) {
        mimeType = "image/png";
      } else if (bytes.byteLength >= 12 && bytes[0] === 82 && bytes[1] === 73 && bytes[2] === 70 && bytes[3] === 70) {
        mimeType = "image/webp";
      }
      if (mimeType) {
        const nowIso = (/* @__PURE__ */ new Date()).toISOString();
        return {
          clientId: this.soloRemoteClientId,
          frameKind: "full",
          isKeyframe: true,
          binary: buf,
          mimeType,
          lastFrameBytes: buf.byteLength,
          capturedAt: nowIso,
          lastFrameAt: nowIso
        };
      }
    }
    return null;
  }
  emitSoloFrameToListeners(frame) {
    const key = frame.clientId.trim().toLowerCase();
    const listeners = this.soloFrameListeners.get(key);
    if (!listeners || listeners.size === 0) return;
    for (const listener of listeners) {
      listener(frame);
    }
  }
  connectSoloViewerWs(clientId) {
    if (typeof window === "undefined" || typeof WebSocket === "undefined") return;
    const clean = clientId.trim();
    const key = clean.toLowerCase();
    if (!clean) return;
    if (this.soloWs && this.soloWsClientKey === key && (this.soloWs.readyState === WebSocket.OPEN || this.soloWs.readyState === WebSocket.CONNECTING)) {
      return;
    }
    this.disconnectSoloViewerWs();
    const wsUrl = this.resolveViewerWsUrl(clean);
    if (!wsUrl) return;
    this.soloWsClientKey = key;
    try {
      const ws = new WebSocket(wsUrl);
      ws.binaryType = "arraybuffer";
      this.soloWs = ws;
      ws.onopen = () => {
        if (this.soloWs === ws && this.soloRemoteClientId?.toLowerCase() === key) {
          this.sendSoloLinkProbe(clean);
        }
      };
      ws.onmessage = (ev) => {
        if (this.soloWs !== ws || this.soloRemoteClientId?.toLowerCase() !== key) return;
        if (typeof ev.data === "string") {
          try {
            const msg = JSON.parse(ev.data);
            if (msg && msg.type === "probe.pong") {
              const viewerRttMs = typeof msg.clientSentAt === "number" && Number.isFinite(msg.clientSentAt) ? Math.max(1, Math.round(performance.now() - msg.clientSentAt)) : void 0;
              this.handleIncomingLinkTelemetry(clean, msg, viewerRttMs);
            } else if (msg && msg.type === "link.metrics") {
              this.handleIncomingLinkTelemetry(clean, msg);
            }
          } catch {
          }
          return;
        }
        if (!(ev.data instanceof ArrayBuffer)) return;
        const parsed = this.decodeViewerBinaryPacket(ev.data);
        if (!parsed) return;
        this.soloWsActive = true;
        const prevStats = this.frameStatsByClientId.get(parsed.clientId);
        const frameBytes = parsed.lastFrameBytes ?? parsed.binary?.byteLength ?? 0;
        this.frameStatsByClientId.set(parsed.clientId, {
          clientId: parsed.clientId,
          framesRxCount: parsed.framesRxCount ?? (prevStats?.framesRxCount ?? 0) + 1,
          bytesRx: (prevStats?.bytesRx ?? 0) + frameBytes,
          lastFrameBytes: frameBytes,
          lastFrameAt: parsed.lastFrameAt,
          ...parsed.width !== void 0 ? { width: parsed.width } : prevStats?.width !== void 0 ? { width: prevStats.width } : {},
          ...parsed.height !== void 0 ? { height: parsed.height } : prevStats?.height !== void 0 ? { height: prevStats.height } : {}
        });
        this.emitSoloFrameToListeners(parsed);
      };
      ws.onerror = () => {
        if (this.soloWs === ws) {
          this.soloWsActive = false;
        }
      };
      ws.onclose = () => {
        if (this.soloWs !== ws) return;
        this.soloWs = null;
        this.soloWsActive = false;
        if (this.started && this.soloRemoteClientId && this.soloRemoteClientId.toLowerCase() === key && !this.soloWsReconnectTimer) {
          this.soloWsReconnectTimer = setTimeout(() => {
            this.soloWsReconnectTimer = null;
            if (this.soloRemoteClientId?.toLowerCase() === key) {
              this.connectSoloViewerWs(clean);
            }
          }, 1500);
        }
      };
    } catch {
      this.soloWsActive = false;
    }
  }
  setSoloRemoteClient(clientId) {
    const clean = clientId?.trim() || null;
    if (!clean) {
      this.clearSoloRemoteBuffer();
      return;
    }
    const nextLower = clean.toLowerCase();
    if (this.soloRemoteClientId?.toLowerCase() !== nextLower) {
      this.soloRemoteClientId = clean;
      this.connectSoloViewerWs(clean);
    } else if (!this.soloWs) {
      this.connectSoloViewerWs(clean);
    }
  }
  subscribeSoloFrames(clientId, listener) {
    const clean = clientId.trim();
    const key = clean.toLowerCase();
    if (!key) return () => void 0;
    let set = this.soloFrameListeners.get(key);
    if (!set) {
      set = /* @__PURE__ */ new Set();
      this.soloFrameListeners.set(key, set);
    }
    set.add(listener);
    this.setSoloRemoteClient(clean);
    const initial = this.getLatestScreenFrame(clean);
    if (initial && (initial.imageData || initial.url)) {
      listener({
        clientId: initial.clientId,
        imageData: initial.imageData,
        url: initial.url,
        mimeType: initial.mimeType || "image/jpeg",
        width: initial.width,
        height: initial.height,
        seq: initial.framesRxCount,
        framesRxCount: initial.framesRxCount,
        lastFrameBytes: initial.lastFrameBytes,
        capturedAt: initial.capturedAt,
        lastFrameAt: initial.lastFrameAt,
        lastFrameError: initial.lastFrameError
      });
    }
    return () => {
      const group = this.soloFrameListeners.get(key);
      if (group) {
        group.delete(listener);
        if (group.size === 0) {
          this.soloFrameListeners.delete(key);
        }
      }
      if (this.soloFrameListeners.size === 0 && this.soloRemoteClientId?.toLowerCase() === key) {
        this.clearSoloRemoteBuffer(clean);
      }
    };
  }
  clearSoloRemoteBuffer(clientId) {
    const targetLower = clientId?.trim().toLowerCase() || this.soloRemoteClientId?.toLowerCase();
    this.stopSoloLinkProbe(clientId);
    this.disconnectSoloViewerWs();
    if (!clientId || !this.soloRemoteClientId || this.soloRemoteClientId.toLowerCase() === targetLower) {
      this.soloRemoteClientId = null;
    }
    if (targetLower) {
      this.lastKeyframeReqAtByClientId.delete(targetLower);
      for (const key of Array.from(this.pendingFrameBatch.keys())) {
        if (key.toLowerCase() === targetLower) {
          this.pendingFrameBatch.delete(key);
        }
      }
      for (const [key, snap] of this.latestFramesByClientId.entries()) {
        if (key.toLowerCase() === targetLower) {
          const { imageData: _omitImg, url: _omitUrl, tiles: _omitTiles, ...metaOnly } = snap;
          this.latestFramesByClientId.set(key, metaOnly);
        }
      }
    } else {
      this.lastKeyframeReqAtByClientId.clear();
    }
  }
  handleIncomingLinkTelemetry(clientId, raw, viewerRttSampleMs) {
    const clean = clientId.trim();
    const key = clean.toLowerCase();
    if (!key) return;
    const prev = this.soloLinkMetricsByClientId.get(key);
    const readNum = (v) => typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : void 0;
    const agentRttMs = readNum(raw.agentRttMs) ?? prev?.agentRttMs;
    const ackRttMs = readNum(raw.ackRttMs) ?? prev?.ackRttMs;
    const viewerRttMs = viewerRttSampleMs !== void 0 ? prev?.viewerRttMs !== void 0 ? Math.max(1, Math.round(prev.viewerRttMs * 0.35 + viewerRttSampleMs * 0.65)) : viewerRttSampleMs : readNum(raw.viewerRttMs) ?? prev?.viewerRttMs;
    const rttCandidates = [agentRttMs, ackRttMs, viewerRttMs].filter(
      (v) => typeof v === "number" && Number.isFinite(v) && v >= 0
    );
    const effectiveRttMs = rttCandidates.length > 0 ? Math.max(...rttCandidates) : void 0;
    const inFlightFrames = Math.max(
      0,
      Math.round(readNum(raw.inFlightFrames) ?? prev?.inFlightFrames ?? 0)
    );
    const viewerBufferedBytes = Math.max(
      0,
      Math.round(readNum(raw.viewerBufferedBytes) ?? prev?.viewerBufferedBytes ?? 0)
    );
    const fps = readNum(raw.fps) ?? prev?.fps ?? 0;
    const kbps = readNum(raw.kbps) ?? prev?.kbps ?? 0;
    const framesRxCount = readNum(raw.framesRxCount) ?? prev?.framesRxCount;
    const profile = classifyLanNetworkProfile({
      rttMs: effectiveRttMs,
      inFlightFrames,
      viewerBufferedBytes,
      fps,
      currentProfile: prev?.profile
    });
    const snap = {
      clientId: typeof raw.clientId === "string" && raw.clientId.trim() ? raw.clientId.trim() : clean,
      ...agentRttMs !== void 0 ? { agentRttMs } : {},
      ...viewerRttMs !== void 0 ? { viewerRttMs } : {},
      ...ackRttMs !== void 0 ? { ackRttMs } : {},
      ...effectiveRttMs !== void 0 ? { effectiveRttMs } : {},
      inFlightFrames,
      viewerBufferedBytes,
      fps,
      kbps,
      ...framesRxCount !== void 0 ? { framesRxCount } : {},
      profile,
      updatedAt: (/* @__PURE__ */ new Date()).toISOString()
    };
    this.soloLinkMetricsByClientId.set(key, snap);
    const listeners = this.soloLinkMetricsListeners.get(key);
    if (listeners && listeners.size > 0) {
      for (const listener of listeners) {
        listener(snap);
      }
    }
    eventBus.emit({
      fromModule: LAN_BRIDGE_MODULE_ID,
      toModule: "*",
      channel: "telemetry",
      eventOrCommand: LAN_LINK_METRICS_EVENT,
      targetMachineIds: [snap.clientId],
      payload: snap
    });
  }
  sendSoloLinkProbe(clientId) {
    const clean = clientId.trim();
    const key = clean.toLowerCase();
    if (!clean || isSimulatedClientId(clean)) return;
    if (this.soloRemoteClientId && this.soloRemoteClientId.toLowerCase() !== key) return;
    const seq = ++this.soloProbeSeq;
    const sentPerf = typeof performance !== "undefined" ? performance.now() : Date.now();
    if (this.soloWs && this.soloWs.readyState === WebSocket.OPEN && this.soloWsClientKey === key) {
      try {
        this.soloWs.send(
          JSON.stringify({
            type: "probe.ping",
            clientId: clean,
            seq,
            clientSentAt: sentPerf,
            wallAt: Date.now()
          })
        );
        return;
      } catch {
      }
    }
    if (typeof window === "undefined" || !this.connected) return;
    const base = this.activeBaseUrl || "";
    void fetch(`${base}/health`, { cache: "no-store" }).then((res) => {
      if (!res.ok) return;
      const nowPerf = typeof performance !== "undefined" ? performance.now() : Date.now();
      const rtt = Math.max(1, Math.round(nowPerf - sentPerf));
      this.handleIncomingLinkTelemetry(clean, { clientId: clean }, rtt);
    }).catch(() => {
    });
  }
  startSoloLinkProbe(clientId) {
    const clean = clientId.trim();
    if (!clean || typeof window === "undefined") return;
    this.stopSoloLinkProbe();
    this.setSoloRemoteClient(clean);
    const t1 = setTimeout(() => this.sendSoloLinkProbe(clean), 350);
    const t2 = setTimeout(() => this.sendSoloLinkProbe(clean), 1800);
    this.soloProbeInitialTimers.push(t1, t2);
    this.soloProbeTimer = setInterval(() => {
      this.sendSoloLinkProbe(clean);
    }, LAN_NETWORK_PROFILE_THRESHOLDS.probeIntervalMs);
  }
  stopSoloLinkProbe(clientId) {
    if (this.soloProbeTimer) {
      clearInterval(this.soloProbeTimer);
      this.soloProbeTimer = null;
    }
    while (this.soloProbeInitialTimers.length > 0) {
      const t = this.soloProbeInitialTimers.pop();
      if (t) clearTimeout(t);
    }
    if (clientId) {
      this.soloLinkMetricsByClientId.delete(clientId.trim().toLowerCase());
    } else {
      this.soloLinkMetricsByClientId.clear();
    }
  }
  getSoloLinkMetrics(clientId) {
    const clean = clientId.trim().toLowerCase();
    return clean ? this.soloLinkMetricsByClientId.get(clean) : void 0;
  }
  subscribeSoloLinkMetrics(clientId, listener) {
    const clean = clientId.trim();
    const key = clean.toLowerCase();
    if (!key) return () => void 0;
    let group = this.soloLinkMetricsListeners.get(key);
    if (!group) {
      group = /* @__PURE__ */ new Set();
      this.soloLinkMetricsListeners.set(key, group);
    }
    group.add(listener);
    const existing = this.soloLinkMetricsByClientId.get(key);
    if (existing) {
      listener(existing);
    }
    return () => {
      const cur = this.soloLinkMetricsListeners.get(key);
      if (cur) {
        cur.delete(listener);
        if (cur.size === 0) {
          this.soloLinkMetricsListeners.delete(key);
        }
      }
    };
  }
  requestSoloKeyframe(clientId, reason = "keyframe_sync") {
    const clean = clientId.trim();
    if (!clean || isSimulatedClientId(clean)) return;
    const key = clean.toLowerCase();
    const nowMs = Date.now();
    const prevAt = this.lastKeyframeReqAtByClientId.get(key) ?? 0;
    if (nowMs - prevAt < 400) return;
    this.lastKeyframeReqAtByClientId.set(key, nowMs);
    if (this.soloWs && this.soloWs.readyState === WebSocket.OPEN && this.soloWsClientKey === key) {
      try {
        this.soloWs.send(
          JSON.stringify({
            type: "keyframe.request",
            clientId: clean,
            reason,
            timestamp: nowMs
          })
        );
        return;
      } catch {
      }
    }
    if (typeof window === "undefined" || !this.connected) return;
    const cmdType = this.getPreferredCaptureCommand(clean, "capture.config");
    const reqId = `keyframe_${nowMs.toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const sess = this.sessionsById.get(clean);
    const sessionMeta = {
      campusId: sess?.campusId || this.activeContext.campusId,
      classId: sess?.classId || this.activeContext.classId,
      sessionId: sess?.sessionId || this.activeContext.sessionId
    };
    const payload = {
      commandId: reqId,
      requestId: reqId,
      correlationId: reqId,
      clientId: clean,
      mode: "remote_control",
      paused: false,
      priority: "focused",
      forceKeyframe: true,
      keyframe: true,
      fullFrame: true,
      targetClientIds: [clean],
      scope: "selected",
      reason: `Keyframe sync (${reason})`,
      ...sessionMeta
    };
    void fetch(`${this.activeBaseUrl}/api/lan-bridge/send`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        type: cmdType === "set_stream_quality" ? "command.dispatch" : cmdType,
        correlationId: reqId,
        requestId: reqId,
        targetMachineIds: [clean],
        session: sessionMeta,
        payload: cmdType === "set_stream_quality" ? {
          ...payload,
          command: "machine_control_command",
          action: "set_stream_quality",
          commandType: "set_stream_quality"
        } : payload
      })
    }).catch(() => {
    });
  }
  getLatestCursorState(clientId) {
    const clean = clientId.trim().toLowerCase();
    return this.latestCursorByClientId.get(clean);
  }
  resetCursorState(clientId) {
    const clean = clientId.trim().toLowerCase();
    if (!clean) return;
    this.lastCursorSeqByClientId.delete(clean);
    const resetSnap = {
      clientId: clientId.trim(),
      seq: 0,
      visible: true,
      shape: "arrow",
      cssCursor: "default",
      updatedAt: (/* @__PURE__ */ new Date()).toISOString(),
      reset: true
    };
    this.latestCursorByClientId.set(clean, resetSnap);
    eventBus.emit({
      fromModule: LAN_BRIDGE_MODULE_ID,
      toModule: "*",
      channel: "event",
      eventOrCommand: LAN_CURSOR_STATE_EVENT,
      targetMachineIds: [clientId.trim()],
      payload: resetSnap
    });
  }
  enqueueIncomingScreenFrame(frame) {
    const isSoloTarget = Boolean(this.soloRemoteClientId) && frame.clientId.toLowerCase() === this.soloRemoteClientId.toLowerCase();
    this.frameStatsByClientId.set(frame.clientId, {
      clientId: frame.clientId,
      framesRxCount: frame.framesRxCount,
      bytesRx: frame.bytesRx,
      lastFrameBytes: frame.lastFrameBytes,
      lastFrameAt: frame.lastFrameAt,
      ...frame.hash ? { lastFrameHash: frame.hash } : {},
      ...frame.unchanged !== void 0 ? { unchanged: frame.unchanged } : {},
      ...frame.width !== void 0 ? { width: frame.width } : {},
      ...frame.height !== void 0 ? { height: frame.height } : {},
      ...frame.lastFrameError ? { lastFrameError: frame.lastFrameError } : {}
    });
    if (isSoloTarget) {
      if (!this.soloWsActive) {
        if (frame.frameKind === "dirty_tiles" && Array.isArray(frame.tiles)) {
          this.emitSoloFrameToListeners({
            clientId: frame.clientId,
            frameKind: "dirty_tiles",
            isKeyframe: false,
            mimeType: frame.mimeType || "image/jpeg",
            width: frame.width,
            height: frame.height,
            seq: frame.seq,
            prevSeq: frame.prevSeq,
            tiles: frame.tiles,
            framesRxCount: frame.framesRxCount,
            lastFrameBytes: frame.lastFrameBytes,
            capturedAt: frame.capturedAt,
            lastFrameAt: frame.lastFrameAt,
            lastFrameError: frame.lastFrameError
          });
        } else if (frame.imageData || frame.url) {
          this.emitSoloFrameToListeners({
            clientId: frame.clientId,
            frameKind: "full",
            isKeyframe: true,
            imageData: frame.imageData,
            url: frame.url,
            mimeType: frame.mimeType || "image/jpeg",
            width: frame.width,
            height: frame.height,
            seq: frame.seq ?? frame.framesRxCount,
            framesRxCount: frame.framesRxCount,
            lastFrameBytes: frame.lastFrameBytes,
            capturedAt: frame.capturedAt,
            lastFrameAt: frame.lastFrameAt,
            lastFrameError: frame.lastFrameError
          });
        }
      }
      const { imageData: _omitImg, url: _omitUrl, tiles: _omitTiles, ...metaOnly } = frame;
      this.latestFramesByClientId.set(frame.clientId, metaOnly);
      this.pendingFrameBatch.set(frame.clientId, metaOnly);
    } else {
      const prevStoredLen = this.latestFramesByClientId.get(frame.clientId)?.imageData?.length ?? 0;
      this.latestFramesByClientId.set(frame.clientId, frame);
      this.pendingFrameBatch.set(frame.clientId, frame);
      const diagKey = frame.clientId.toLowerCase();
      if (!this.loggedFirstFrameDiagByClientId.has(diagKey)) {
        this.loggedFirstFrameDiagByClientId.add(diagKey);
        const desc = describeImageSource(frame.imageData || frame.url);
        const insp = inspectBase64Payload(frame.imageData || frame.url);
        console.info("[LAN-Bridge] UI_STORE first screen.frame", {
          clientId: frame.clientId,
          typeofImageSrc: desc.typeofImageSrc,
          startsWithData: desc.startsWithData,
          rawLen: insp.rawLen,
          cleanLen: insp.cleanLen,
          expectedB64Len: Math.floor(frame.lastFrameBytes * 4 / 3),
          hasWhitespace: insp.hasWhitespace,
          isValidBase64Chars: insp.isValidBase64Chars,
          isTruncated: insp.isTruncated,
          mod4: insp.mod4,
          first30Chars: desc.first30Chars,
          endsWith20Chars: insp.endsWith20Chars,
          mimeType: frame.mimeType,
          lastValidImageLength: prevStoredLen
        });
      }
    }
    if (frame.framesRxCount === 1 || frame.framesRxCount % 30 === 0 || frame.lastFrameError) {
      console.info(
        `[LAN-Bridge] screen.frame clientId=${frame.clientId} framesRxCount=${frame.framesRxCount} bytesRx=${frame.bytesRx} lastFrameBytes=${frame.lastFrameBytes} lastFrameAt=${frame.lastFrameAt}${frame.lastFrameError ? ` error=${frame.lastFrameError}` : ""}`
      );
    }
    if (this.frameFlushRafId !== null || this.frameFlushTimer) return;
    const flushBatch = () => {
      this.frameFlushRafId = null;
      this.frameFlushTimer = null;
      if (this.pendingFrameBatch.size === 0) return;
      const batch = Array.from(this.pendingFrameBatch.values());
      this.pendingFrameBatch.clear();
      if (!this.soloRemoteClientId) {
        const snapshot = new Map(this.latestFramesByClientId);
        for (const listener of this.screenFrameListeners) {
          listener(snapshot);
        }
      }
      for (const item of batch) {
        eventBus.emit({
          fromModule: LAN_BRIDGE_MODULE_ID,
          toModule: "class-monitor",
          channel: "telemetry",
          eventOrCommand: "screen.frame",
          targetMachineIds: [item.clientId],
          payload: item
        });
      }
    };
    if (typeof window !== "undefined" && typeof window.requestAnimationFrame === "function") {
      this.frameFlushRafId = window.requestAnimationFrame(flushBatch);
    } else {
      this.frameFlushTimer = setTimeout(flushBatch, Math.min(FRAME_UI_THROTTLE_MS, 16));
    }
  }
  isDebugEnabled() {
    return this.debugEnabled;
  }
  setDebugEnabled(enabled) {
    if (this.debugEnabled === enabled) return;
    this.debugEnabled = enabled;
    if (!enabled) {
      this.debugPackets = [];
      this.notifyDebugListeners();
    }
    if (this.started) {
      if (this.reconnectTimer) {
        clearTimeout(this.reconnectTimer);
        this.reconnectTimer = null;
      }
      const candidates = getCandidateBaseUrls();
      const knownIdx = this.activeBaseUrl ? candidates.indexOf(this.activeBaseUrl) : -1;
      this.baseIndex = knownIdx >= 0 ? knownIdx : 0;
      this.connectSse();
    }
  }
  getDebugPackets() {
    return this.debugEnabled ? this.debugPackets : [];
  }
  clearDebugPackets() {
    this.debugPackets = [];
    this.notifyDebugListeners();
  }
  subscribeDebugPackets(listener) {
    this.debugListeners.add(listener);
    listener(this.getDebugPackets());
    return () => {
      this.debugListeners.delete(listener);
    };
  }
  notifyDebugListeners() {
    const snapshot = this.debugEnabled ? [...this.debugPackets] : [];
    for (const listener of this.debugListeners) {
      listener(snapshot);
    }
  }
  updateTxAckState(params) {
    if (!this.debugEnabled) return false;
    const keys = [params.requestId, params.correlationId].filter(
      (k) => Boolean(k && k.trim())
    );
    const paramCidLower = params.clientId.toLowerCase();
    let changed = false;
    const next = this.debugPackets.map((row) => {
      if (row.direction !== "TX") return row;
      const idMatch = params.localId ? row.id === params.localId : false;
      const clientMatch = row.clientId.toLowerCase() === paramCidLower || params.clientId === "*" && row.clientId.length > 0;
      const keyMatch = keys.length > 0 && clientMatch && keys.some(
        (k) => row.requestId === k || row.correlationId === k || row.messageId === k
      );
      if (!idMatch && !keyMatch) return row;
      changed = true;
      return {
        ...row,
        ackStatus: params.ackStatus,
        ackDetail: params.ackDetail ?? row.ackDetail
      };
    });
    if (changed) {
      this.debugPackets = next;
      this.notifyDebugListeners();
    }
    return changed;
  }
  sanitizeDebugEntry(entry) {
    if (entry.type !== "screen.frame") return entry;
    const base64Keys = [
      "imageBase64",
      "imageData",
      "dataUrl",
      "frameBase64",
      "base64",
      "frame",
      "image",
      "screenshot",
      "thumbnail"
    ];
    const scrub = (value) => {
      if (Array.isArray(value)) return value.map((item) => scrub(item));
      if (!value || typeof value !== "object") return value;
      const out = {};
      for (const [key, val] of Object.entries(value)) {
        if (base64Keys.includes(key) && typeof val === "string" && val.length > 64 && !isImagePlaceholder(val)) {
          out[key] = `[base64 ${estimateBase64PayloadBytes(val)} bytes]`;
        } else {
          out[key] = scrub(val);
        }
      }
      return out;
    };
    const cleanPayload = scrub(entry.payload ?? {}) ?? {};
    const env = entry.envelope;
    const cleanEnv = env ? {
      ...env,
      payload: scrub(env.payload ?? {}) ?? {}
    } : env;
    return {
      ...entry,
      payload: cleanPayload,
      envelope: cleanEnv
    };
  }
  recordDebugPacket(rawEntry) {
    if (!this.debugEnabled) return;
    if (rawEntry.type === "remote.input" || rawEntry.type === "input.mouse" || rawEntry.type === "input.keyboard") {
      return;
    }
    const entry = this.sanitizeDebugEntry(rawEntry);
    let next = this.debugPackets;
    if (entry.id && next.some((row) => row.id === entry.id)) {
      return;
    }
    if (entry.direction === "TX") {
      const keys = [entry.requestId, entry.correlationId].filter(
        (k) => Boolean(k && k.trim())
      );
      const entryCidLower = entry.clientId.toLowerCase();
      const existingIdx = keys.length > 0 ? next.findIndex(
        (row) => row.direction === "TX" && row.id.startsWith("tx_local_") && row.clientId.toLowerCase() === entryCidLower && row.type === entry.type && keys.some((k) => row.requestId === k || row.correlationId === k)
      ) : -1;
      if (existingIdx >= 0) {
        const copy = [...next];
        const existingAck = copy[existingIdx].ackStatus;
        copy[existingIdx] = {
          ...copy[existingIdx],
          messageId: entry.messageId,
          envelope: entry.envelope,
          payload: entry.payload,
          machineName: entry.machineName ?? copy[existingIdx].machineName,
          ackStatus: existingAck === "ack_ok" || existingAck === "ack_error" ? existingAck : entry.ackStatus
        };
        this.debugPackets = copy;
        this.notifyDebugListeners();
        return;
      }
    }
    next = [...next, entry];
    if (entry.direction === "RX" && (entry.type === "command.ack" || entry.type === "transport.error")) {
      const keys = [entry.requestId, entry.correlationId].filter(
        (k) => Boolean(k && k.trim())
      );
      const entryCidLower = entry.clientId.toLowerCase();
      if (keys.length > 0) {
        next = next.map((row) => {
          if (row.direction !== "TX" || row.clientId.toLowerCase() !== entryCidLower) return row;
          const matches = keys.some(
            (k) => row.requestId === k || row.correlationId === k || row.messageId === k
          );
          if (!matches) return row;
          return {
            ...row,
            ackStatus: entry.ackStatus === "ack_error" ? "ack_error" : "ack_ok",
            ackDetail: entry.ackDetail
          };
        });
      }
    }
    if (next.length > MAX_DEBUG_PACKETS) {
      next = next.slice(next.length - MAX_DEBUG_PACKETS);
    }
    this.debugPackets = next;
    this.notifyDebugListeners();
  }
  emitTransportResult(result) {
    eventBus.emit({
      fromModule: LAN_BRIDGE_MODULE_ID,
      toModule: "*",
      channel: result.status === "error" ? "audit" : "telemetry",
      eventOrCommand: LAN_COMMAND_TRANSPORT_EVENT,
      targetMachineIds: result.clientId ? [result.clientId] : ["*"],
      correlationId: result.correlationId ?? result.requestId,
      payload: result
    });
  }
  emitSessionsSnapshot() {
    eventBus.emit({
      fromModule: LAN_BRIDGE_MODULE_ID,
      toModule: "*",
      channel: "telemetry",
      eventOrCommand: LAN_SESSIONS_SYNCED_EVENT,
      payload: {
        sessions: this.getSessions(),
        syncedAt: (/* @__PURE__ */ new Date()).toISOString()
      }
    });
  }
  scheduleReconnect(delayMs = 4e3) {
    if (!this.started || this.reconnectTimer) return;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connectSse();
    }, delayMs);
  }
  connectSse() {
    if (!this.started || typeof EventSource === "undefined") return;
    const candidates = getCandidateBaseUrls();
    if (candidates.length === 0) return;
    const base = candidates[this.baseIndex % candidates.length];
    this.baseIndex = (this.baseIndex + 1) % candidates.length;
    if (this.eventSource) {
      this.eventSource.close();
      this.eventSource = null;
    }
    try {
      const query = this.debugEnabled ? "?debug=1" : "";
      const es = new EventSource(`${base}/api/lan-bridge/events${query}`);
      this.eventSource = es;
      es.addEventListener("snapshot", (ev) => {
        try {
          const snap = JSON.parse(ev.data);
          this.connected = true;
          this.activeBaseUrl = base;
          if (snap.frameDiagnostics && typeof snap.frameDiagnostics === "object") {
            for (const [cid, diag] of Object.entries(snap.frameDiagnostics)) {
              if (diag && typeof diag.framesRxCount === "number") {
                this.frameStatsByClientId.set(cid, diag);
              }
            }
          }
          if (Array.isArray(snap.latestFrames) && snap.latestFrames.length > 0) {
            for (const rawFrame of snap.latestFrames) {
              if (!rawFrame || typeof rawFrame !== "object") continue;
              const cid = typeof rawFrame.clientId === "string" ? rawFrame.clientId.trim() : "";
              const parsed = parseIncomingScreenFrame(
                rawFrame,
                cid ? this.getLatestScreenFrame(cid) : void 0
              );
              if (parsed) {
                this.enqueueIncomingScreenFrame(parsed);
              }
            }
          }
          if (Array.isArray(snap.sessions)) {
            this.sessionsById.clear();
            const targetCampus = this.activeContext.campusId;
            const targetClass = this.activeContext.classId;
            for (const s of snap.sessions) {
              if (s && typeof s.clientId === "string") {
                const effCampusId = s.campusAssignedBy === "teacher" && s.campusId ? s.campusId : resolveEffectiveCampusId(s.campusId, targetCampus);
                const inTargetCampus = !targetCampus || !effCampusId || effCampusId === targetCampus || s.campusAssignedBy !== "teacher";
                const effClassId = targetClass && inTargetCampus ? targetClass : s.classId;
                const effSessionId = inTargetCampus ? resolveEffectiveSessionId(s.sessionId, this.activeContext.sessionId) : s.sessionId;
                const normalizedSession = {
                  ...s,
                  ...effCampusId ? { campusId: effCampusId } : {},
                  ...effClassId ? { classId: effClassId } : {},
                  ...effSessionId ? { sessionId: effSessionId } : {},
                  campusAssignedBy: s.campusAssignedBy ?? (effCampusId ? "default" : void 0)
                };
                this.sessionsById.set(s.clientId, normalizedSession);
                if (Array.isArray(s.unsupportedCommands) && s.unsupportedCommands.length > 0) {
                  const set = this.unsupportedCommandsByClientId.get(s.clientId) ?? /* @__PURE__ */ new Set();
                  s.unsupportedCommands.forEach((c) => set.add(c));
                  this.unsupportedCommandsByClientId.set(s.clientId, set);
                } else {
                  this.unsupportedCommandsByClientId.delete(s.clientId);
                }
              }
            }
            this.emitSessionsSnapshot();
          }
          this.flushPendingHelpResolutions();
          this.syncStoredRoomConfigToBeacon();
          if (this.activeContext.campusId || this.activeContext.classId) {
            void this.syncActiveContext(this.activeContext);
          }
        } catch {
        }
      });
      es.addEventListener("presence", (ev) => {
        try {
          const payload = JSON.parse(ev.data);
          let effectiveSession = payload.session;
          if (payload.session?.clientId) {
            const existing = this.sessionsById.get(payload.session.clientId);
            const targetCampus = this.activeContext.campusId;
            const effCampusId = payload.session.campusAssignedBy === "teacher" && payload.session.campusId ? payload.session.campusId : resolveEffectiveCampusId(
              payload.session.campusId,
              existing?.campusId ?? targetCampus
            );
            const inTargetCampus = !targetCampus || !effCampusId || effCampusId === targetCampus || payload.session.campusAssignedBy !== "teacher";
            const effClassId = this.activeContext.classId && inTargetCampus ? this.activeContext.classId : payload.session.classId ?? existing?.classId;
            const effSessionId = inTargetCampus ? resolveEffectiveSessionId(
              payload.session.sessionId,
              this.activeContext.sessionId,
              existing?.sessionId
            ) : payload.session.sessionId ?? existing?.sessionId;
            const incomingSession = {
              ...payload.session,
              ...effCampusId ? { campusId: effCampusId } : {},
              ...effClassId ? { classId: effClassId } : {},
              ...effSessionId ? { sessionId: effSessionId } : {},
              campusAssignedBy: payload.session.campusAssignedBy ?? (effCampusId ? "default" : void 0)
            };
            effectiveSession = incomingSession;
            this.sessionsById.set(incomingSession.clientId, incomingSession);
            if (Array.isArray(incomingSession.unsupportedCommands) && incomingSession.unsupportedCommands.length > 0) {
              const set = this.unsupportedCommandsByClientId.get(incomingSession.clientId) ?? /* @__PURE__ */ new Set();
              incomingSession.unsupportedCommands.forEach((c) => set.add(c));
              this.unsupportedCommandsByClientId.set(incomingSession.clientId, set);
            } else if (payload.reason === "REGISTERED" || payload.reason === "RECONNECTED") {
              this.unsupportedCommandsByClientId.delete(incomingSession.clientId);
            }
            this.emitSessionsSnapshot();
          }
          const resolvedStatus = payload.status ?? effectiveSession?.status ?? "online";
          eventBus.emit({
            fromModule: LAN_BRIDGE_MODULE_ID,
            toModule: "*",
            channel: "telemetry",
            eventOrCommand: LAN_CLIENT_PRESENCE_EVENT,
            targetMachineIds: payload.clientId ? [payload.clientId] : ["*"],
            payload: {
              ...payload,
              status: resolvedStatus,
              isOnline: typeof payload.isOnline === "boolean" ? payload.isOnline : resolvedStatus === "online",
              ...effectiveSession ? { session: effectiveSession, campusId: effectiveSession.campusId, campusAssignedBy: effectiveSession.campusAssignedBy } : {}
            }
          });
        } catch {
        }
      });
      es.addEventListener("ui_state", (ev) => {
        try {
          const payload = JSON.parse(ev.data);
          if (payload.session?.clientId) {
            this.sessionsById.set(payload.session.clientId, payload.session);
            this.emitSessionsSnapshot();
          }
          eventBus.emit({
            fromModule: LAN_BRIDGE_MODULE_ID,
            toModule: "*",
            channel: "event",
            eventOrCommand: LAN_UI_STATE_CHANGED_EVENT,
            targetMachineIds: payload.clientId ? [payload.clientId] : ["*"],
            payload
          });
        } catch {
        }
      });
      es.addEventListener("uplink", (ev) => {
        try {
          const packet = JSON.parse(ev.data);
          if (!packet.type) return;
          if (packet.type === "command.ack" && packet.clientId) {
            const rawAckData = packet.data ?? {};
            const ackError = isCommandAckError(rawAckData);
            const ackErrorCode = typeof rawAckData.errorCode === "string" ? rawAckData.errorCode.trim().toUpperCase() : "";
            if (ackError && ackErrorCode === "UNSUPPORTED_COMMAND") {
              const failedCmd = typeof rawAckData.failedCommand === "string" && rawAckData.failedCommand.trim() || typeof rawAckData.commandType === "string" && rawAckData.commandType.trim() || typeof rawAckData.command === "string" && rawAckData.command.trim() || "";
              if (failedCmd) {
                const set = this.unsupportedCommandsByClientId.get(packet.clientId) ?? /* @__PURE__ */ new Set();
                set.add(failedCmd);
                this.unsupportedCommandsByClientId.set(packet.clientId, set);
              }
            }
            const ackDetail = typeof rawAckData.reason === "string" && rawAckData.reason.trim() || typeof rawAckData.detail === "string" && rawAckData.detail.trim() || typeof rawAckData.errorCode === "string" && rawAckData.errorCode.trim() || (ackError ? "M\xE1y con tr\u1EA3 ACK l\u1ED7i" : "OK");
            this.updateTxAckState({
              clientId: packet.clientId,
              requestId: packet.requestId ?? (typeof rawAckData.requestId === "string" ? rawAckData.requestId : void 0),
              correlationId: packet.correlationId,
              ackStatus: ackError ? "ack_error" : "ack_ok",
              ackDetail
            });
          }
          eventBus.emit({
            fromModule: LAN_BRIDGE_MODULE_ID,
            toModule: "*",
            channel: packet.type === "agent.runtime_error" ? "audit" : "event",
            eventOrCommand: packet.type,
            targetMachineIds: packet.clientId ? [packet.clientId] : ["*"],
            correlationId: packet.requestId ?? packet.correlationId ?? packet.helpId ?? packet.messageId,
            payload: packet
          });
        } catch {
        }
      });
      es.addEventListener("screen_frame", (ev) => {
        try {
          const rawFrame = JSON.parse(ev.data);
          const cid = typeof rawFrame.clientId === "string" ? rawFrame.clientId.trim() : "";
          if (!cid) return;
          const parsed = parseIncomingScreenFrame(rawFrame, this.getLatestScreenFrame(cid));
          if (!parsed) return;
          this.enqueueIncomingScreenFrame(parsed);
        } catch (err) {
          console.error("[LAN-Bridge] L\u1ED7i x\u1EED l\xFD SSE screen_frame:", err);
        }
      });
      es.addEventListener("cursor_state", (ev) => {
        try {
          const raw = JSON.parse(ev.data);
          const cid = typeof raw.clientId === "string" ? raw.clientId.trim() : "";
          if (!cid) return;
          const key = cid.toLowerCase();
          const isReset = raw.reset === true;
          const seq = typeof raw.seq === "number" && Number.isFinite(raw.seq) ? Math.floor(raw.seq) : 0;
          if (!isReset) {
            const prevSeq = this.lastCursorSeqByClientId.get(key) ?? -1;
            if (seq <= prevSeq) return;
            this.lastCursorSeqByClientId.set(key, seq);
          } else {
            this.lastCursorSeqByClientId.delete(key);
          }
          const visible = raw.visible !== false;
          const shape = typeof raw.shape === "string" && raw.shape.trim() ? raw.shape.trim() : "arrow";
          const cssCursor = mapCursorShapeToCssCursor(shape, visible);
          const snap = {
            clientId: cid,
            seq,
            visible,
            shape,
            win32Id: typeof raw.win32Id === "string" || typeof raw.win32Id === "number" ? raw.win32Id : void 0,
            hotspot: raw.hotspot && typeof raw.hotspot === "object" ? raw.hotspot : void 0,
            dpiScale: typeof raw.dpiScale === "number" ? raw.dpiScale : void 0,
            cssCursor,
            updatedAt: (/* @__PURE__ */ new Date()).toISOString(),
            reset: isReset
          };
          this.latestCursorByClientId.set(key, snap);
          eventBus.emit({
            fromModule: LAN_BRIDGE_MODULE_ID,
            toModule: "*",
            channel: "event",
            eventOrCommand: LAN_CURSOR_STATE_EVENT,
            targetMachineIds: [cid],
            payload: snap
          });
        } catch (err) {
          console.error("[LAN-Bridge] L\u1ED7i x\u1EED l\xFD SSE cursor_state:", err);
        }
      });
      es.addEventListener("link_metrics", (ev) => {
        try {
          const raw = JSON.parse(ev.data);
          const cid = typeof raw.clientId === "string" ? raw.clientId.trim() : "";
          if (!cid) return;
          if (this.soloRemoteClientId && this.soloRemoteClientId.toLowerCase() === cid.toLowerCase()) {
            this.handleIncomingLinkTelemetry(cid, raw);
          }
        } catch {
        }
      });
      es.addEventListener("alert", (ev) => {
        try {
          const alert = JSON.parse(ev.data);
          eventBus.emit({
            fromModule: LAN_BRIDGE_MODULE_ID,
            toModule: "*",
            channel: "event",
            eventOrCommand: LAN_ALERT_EVENT_NAME,
            targetMachineIds: alert.clientId ? [alert.clientId] : ["*"],
            correlationId: alert.correlationId,
            payload: alert
          });
        } catch {
        }
      });
      es.addEventListener("packet_log", (ev) => {
        if (!this.debugEnabled) return;
        try {
          const entry = JSON.parse(ev.data);
          if (entry && entry.type && entry.direction) {
            this.recordDebugPacket(entry);
          }
        } catch {
        }
      });
      es.onerror = () => {
        const hadConnection = this.connected;
        this.connected = false;
        es.close();
        if (this.eventSource === es) {
          this.eventSource = null;
        }
        const delayMs = !hadConnection && candidates.length > 1 && this.baseIndex % candidates.length !== 0 ? 300 : 3e3;
        this.scheduleReconnect(delayMs);
      };
    } catch {
      this.connected = false;
      this.scheduleReconnect(3e3);
    }
  }
  wireDownlinkForwarders() {
    for (const type of BROWSER_DOWNLINK_TYPES) {
      const off = eventBus.on(
        `${LAN_BRIDGE_MODULE_ID}:browser`,
        type,
        (env) => {
          if (env.fromModule === LAN_BRIDGE_MODULE_ID) return;
          void this.postDownlink(type, env);
        }
      );
      this.unsubscribers.push(off);
    }
    for (const cmdEvent of BROWSER_COMMAND_EVENTS) {
      const off = eventBus.on(
        `${LAN_BRIDGE_MODULE_ID}:browser`,
        cmdEvent,
        (env) => {
          if (env.fromModule === LAN_BRIDGE_MODULE_ID) return;
          const raw = env.payload ?? {};
          const rawCommandType = typeof raw.commandType === "string" ? raw.commandType : typeof raw.action === "string" ? raw.action : cmdEvent;
          const normalizedPayload = normalizeCommandDispatchPayload(raw, rawCommandType);
          const action = typeof normalizedPayload.action === "string" && normalizedPayload.action.trim() ? normalizedPayload.action.trim() : rawCommandType;
          const requestId = typeof raw.requestId === "string" && raw.requestId.trim() || typeof raw.commandId === "string" && raw.commandId.trim() || env.correlationId;
          const correlationId = env.correlationId ?? requestId;
          void this.postDownlink("command.dispatch", {
            ...env,
            correlationId,
            payload: {
              command: "machine_control_command",
              action,
              ...normalizedPayload,
              ...requestId ? { requestId } : {},
              ...correlationId ? { correlationId } : {}
            }
          });
        }
      );
      this.unsubscribers.push(off);
    }
  }
  flushPendingHelpResolutions() {
    if (!this.connected || this.pendingHelpResolutions.size === 0) return;
    const entries = Array.from(this.pendingHelpResolutions.entries());
    this.pendingHelpResolutions.clear();
    for (const [, env] of entries) {
      void this.postDownlink("help.resolved", env);
    }
  }
  async postDownlink(type, env) {
    const raw = env.payload ?? {};
    const nowIso = (/* @__PURE__ */ new Date()).toISOString();
    const rawTargetList = Array.isArray(env.targetMachineIds) ? env.targetMachineIds : [];
    const hadWildcard = rawTargetList.some(
      (t) => typeof t === "string" && t.trim() === "*"
    );
    const rawTargets = rawTargetList.map((t) => typeof t === "string" ? t.trim() : "").filter((t) => isValidTargetClientId(t));
    const payloadClientId = isValidTargetClientId(raw.clientId) ? raw.clientId.trim() : void 0;
    const rawMachineId = isValidTargetClientId(raw.machineId) ? raw.machineId.trim() : void 0;
    let targets = rawTargets.length > 0 ? rawTargets : payloadClientId ? [payloadClientId] : rawMachineId ? [rawMachineId] : [];
    if (targets.length === 0 && (hadWildcard || type === "seat.self_selection_requested" || type === "seat.self_selection_closed")) {
      const targetClass = typeof raw.classId === "string" && raw.classId.trim() || this.activeContext.classId;
      const targetCampus = typeof raw.campusId === "string" && raw.campusId.trim() || this.activeContext.campusId;
      const onlineSessions = Array.from(this.sessionsById.values()).filter(
        (s) => s.status === "online" && isValidTargetClientId(s.clientId)
      );
      const classMatched = targetClass ? onlineSessions.filter((s) => s.classId === targetClass) : [];
      const campusMatched = classMatched.length > 0 ? classMatched : onlineSessions.filter(
        (s) => !targetCampus || s.campusId === targetCampus || s.campusAssignedBy !== "teacher" || isPlaceholderCampusId(s.campusId, targetCampus)
      );
      targets = (campusMatched.length > 0 ? campusMatched : onlineSessions).map(
        (s) => s.clientId
      );
    }
    const queueKey = payloadClientId || targets[0] || "*";
    const resolvedRequestId = typeof raw.requestId === "string" && raw.requestId.trim() || typeof raw.helpId === "string" && raw.helpId.trim() || typeof raw.commandId === "string" && raw.commandId.trim() || env.correlationId || generateMessageId("req");
    const resolvedCorrelationId = env.correlationId ?? resolvedRequestId;
    const isBackground = isBackgroundStreamCommand(type, raw);
    let effectiveTargets = targets;
    const preSkippedTargets = [];
    if (targets.length > 0) {
      const filtered = [];
      for (const cid of targets) {
        if (!isValidTargetClientId(cid)) continue;
        const matchedSess = this.sessionsById.get(cid) ?? Array.from(this.sessionsById.values()).find(
          (s) => s.clientId.toLowerCase() === cid.toLowerCase() || s.machineName.toLowerCase() === cid.toLowerCase()
        );
        if (isSimulatedClientId(cid) || isSampleMachineId(cid) && !matchedSess) {
          preSkippedTargets.push({
            clientId: cid,
            errorCode: isSampleMachineId(cid) ? "SAMPLE_MACHINE_SKIPPED" : "SIMULATED_CLIENT_SKIPPED",
            reason: isSampleMachineId(cid) ? `B\u1ECF qua m\xE1y m\u1EABu ch\u01B0a k\u1EBFt n\u1ED1i LAN (${cid})` : `B\u1ECF qua m\xE1y gi\u1EA3 l\u1EADp (${cid})`
          });
          continue;
        }
        if (isBackground && (this.connected || this.sessionsById.size > 0)) {
          if (!matchedSess) {
            preSkippedTargets.push({
              clientId: cid,
              errorCode: "CLIENT_NOT_REGISTERED",
              reason: `Ch\u01B0a \u0111\u0103ng k\xFD LAN (${cid})`
            });
            continue;
          }
          if (matchedSess.status !== "online") {
            preSkippedTargets.push({
              clientId: matchedSess.clientId,
              errorCode: "CLIENT_OFFLINE",
              reason: `M\xE1y \u0111ang ngo\u1EA1i tuy\u1EBFn (${matchedSess.machineName})`
            });
            continue;
          }
          filtered.push(matchedSess.clientId);
        } else {
          filtered.push(matchedSess?.clientId ?? cid);
        }
      }
      effectiveTargets = Array.from(new Set(filtered.filter((id) => isValidTargetClientId(id))));
      if (preSkippedTargets.length > 0 && effectiveTargets.length === 0) {
        const summaryReason = isBackground ? `\u0110\xE3 b\u1ECF qua ${preSkippedTargets.length} m\xE1y ch\u01B0a \u0111\u0103ng k\xFD LAN / gi\u1EA3 l\u1EADp cho ${type} (kh\xF4ng l\u1EB7p l\u1ED7i CLIENT_NOT_REGISTERED).` : `\u0110\xE3 b\u1ECF qua ${preSkippedTargets.length} m\xE1y m\u1EABu / gi\u1EA3 l\u1EADp ch\u01B0a k\u1EBFt n\u1ED1i LAN cho ${type}.`;
        this.emitTransportResult({
          status: "error",
          type,
          clientId: preSkippedTargets[0]?.clientId ?? "*",
          requestId: resolvedRequestId,
          correlationId: resolvedCorrelationId,
          sentCount: 0,
          skippedCount: preSkippedTargets.length,
          summaryOnly: true,
          errorCode: preSkippedTargets[0]?.errorCode ?? "SAMPLE_MACHINE_SKIPPED",
          reason: summaryReason,
          skippedTargets: preSkippedTargets,
          timestamp: nowIso
        });
        return;
      }
    }
    const firstMatchedSess = effectiveTargets.length > 0 ? this.sessionsById.get(effectiveTargets[0]) : void 0;
    const rawCampus = typeof raw.campusId === "string" && raw.campusId.trim() ? raw.campusId.trim() : void 0;
    const rawClass = typeof raw.classId === "string" && raw.classId.trim() ? raw.classId.trim() : void 0;
    const rawSession = typeof raw.sessionId === "string" && raw.sessionId.trim() ? raw.sessionId.trim() : void 0;
    const sessionRef = {
      campusId: firstMatchedSess?.campusAssignedBy === "teacher" && firstMatchedSess.campusId ? firstMatchedSess.campusId : resolveEffectiveCampusId(
        firstMatchedSess?.campusId,
        this.activeContext.campusId ?? rawCampus
      ) ?? resolveEffectiveCampusId(rawCampus, this.activeContext.campusId),
      classId: firstMatchedSess?.classId?.trim() || this.activeContext.classId?.trim() || rawClass,
      sessionId: resolveEffectiveSessionId(
        firstMatchedSess?.sessionId,
        this.activeContext.sessionId,
        rawSession
      )
    };
    const basePayload = type === "command.dispatch" ? normalizeCommandDispatchPayload(raw) : { ...raw };
    const shouldStampContextInPayload = type === "command.dispatch" || type === "capture.config" || type === "screen.stream_policy" || type === "monitor.stream_quality" || type === "seat.self_selection_requested" || type === "seat.self_selection_closed";
    const outboundPayload = {
      ...basePayload,
      ...shouldStampContextInPayload ? {
        ...effectiveTargets.length === 1 ? { clientId: effectiveTargets[0] } : {},
        ...sessionRef.campusId ? { campusId: sessionRef.campusId } : {},
        ...sessionRef.classId ? { classId: sessionRef.classId } : {},
        ...sessionRef.sessionId ? { sessionId: sessionRef.sessionId } : {},
        requestId: resolvedRequestId,
        correlationId: resolvedCorrelationId
      } : {}
    };
    if (type === "display.sync" && effectiveTargets.length > 0 && raw.explicitClear !== true && raw.forceClear !== true) {
      const rawNotice = typeof raw.noticeText === "string" ? raw.noticeText.trim() : "";
      const normalizedNotice = rawNotice.endsWith(": Ch\u01B0a g\xE1n h\u1ECDc sinh") ? "" : rawNotice;
      const fingerprint = JSON.stringify({
        uiMode: raw.uiMode ?? "",
        lockState: raw.lockState ?? "",
        noticeText: normalizedNotice,
        unreadFilesCount: raw.unreadFilesCount ?? 0,
        className: raw.className ?? "",
        machineName: raw.machineName ?? "",
        studentName: raw.studentName ?? "",
        studentNames: Array.isArray(raw.studentNames) ? raw.studentNames : [],
        hasPendingHelp: raw.hasPendingHelp ?? null,
        helpResolved: raw.helpResolved ?? null,
        campusId: sessionRef.campusId ?? "",
        classId: sessionRef.classId ?? "",
        sessionId: sessionRef.sessionId ?? ""
      });
      const nowMs = Date.now();
      const nonDupTargets = effectiveTargets.filter((cid) => {
        const prev = this.lastDisplaySyncSentByClientId.get(cid);
        return !(prev && prev.fingerprint === fingerprint && nowMs - prev.sentAtMs < 1500);
      });
      if (nonDupTargets.length === 0) {
        return;
      }
      effectiveTargets = nonDupTargets;
      for (const cid of effectiveTargets) {
        this.lastDisplaySyncSentByClientId.set(cid, { fingerprint, sentAtMs: nowMs });
      }
    }
    if (effectiveTargets.length === 0) {
      const reason = "Thi\u1EBFu clientId h\u1EE3p l\u1EC7 (m\xE1y con ch\u01B0a ch\u1ECDn ho\u1EB7c ch\u01B0a k\u1EBFt n\u1ED1i LAN) \u2014 \u0111\xE3 ch\u1EB7n g\u1EEDi \u1EDF t\u1EA7ng bridge.";
      this.emitTransportResult({
        status: "error",
        type,
        clientId: "",
        requestId: resolvedRequestId,
        correlationId: resolvedCorrelationId,
        sentCount: 0,
        skippedCount: preSkippedTargets.length || 1,
        summaryOnly: true,
        errorCode: "MISSING_CLIENT_ID",
        reason,
        ...preSkippedTargets.length > 0 ? { skippedTargets: preSkippedTargets } : {},
        timestamp: nowIso
      });
      return;
    }
    const txTargets = effectiveTargets;
    const localTxIds = /* @__PURE__ */ new Map();
    const txMessageIds = /* @__PURE__ */ new Map();
    const initialAckStatus = expectsAckForType(type) ? "pending" : "none";
    for (const cid of txTargets) {
      const localTxId = generateMessageId("tx_local");
      const localMsgId = generateMessageId("msg_cli");
      localTxIds.set(cid, localTxId);
      txMessageIds.set(cid, localMsgId);
      const sessForCid = this.sessionsById.get(cid);
      const cidCampus = sessForCid?.campusAssignedBy === "teacher" && sessForCid.campusId ? sessForCid.campusId : resolveEffectiveCampusId(sessForCid?.campusId, sessionRef.campusId) ?? sessionRef.campusId;
      const cidClass = sessForCid?.classId?.trim() || sessionRef.classId;
      const cidSession = resolveEffectiveSessionId(sessForCid?.sessionId, sessionRef.sessionId);
      const cidPayload = shouldStampContextInPayload ? {
        ...outboundPayload,
        clientId: cid,
        ...cidCampus ? { campusId: cidCampus } : {},
        ...cidClass ? { classId: cidClass } : {},
        ...cidSession ? { sessionId: cidSession } : {}
      } : outboundPayload;
      const localEnvelope = createEnvelope({
        messageId: localMsgId,
        type,
        correlationId: resolvedCorrelationId,
        requestId: resolvedRequestId,
        session: {
          clientId: cid,
          campusId: cidCampus,
          classId: cidClass,
          sessionId: cidSession,
          machineName: sessForCid?.machineName ?? (typeof raw.machineName === "string" ? raw.machineName : void 0)
        },
        source: { role: "server", id: env.fromModule || "class-monitor" },
        payload: cidPayload
      });
      if (type !== "remote.input" && type !== "input.mouse" && type !== "input.keyboard") {
        this.recordDebugPacket({
          id: localTxId,
          timestamp: nowIso,
          direction: "TX",
          clientId: cid,
          machineName: sessForCid?.machineName ?? (typeof raw.machineName === "string" ? raw.machineName : void 0),
          type,
          messageId: localMsgId,
          requestId: resolvedRequestId,
          correlationId: resolvedCorrelationId,
          ackStatus: initialAckStatus,
          payload: cidPayload,
          envelope: localEnvelope
        });
      }
    }
    const recordTransportError = (clientId, errorCode, reason) => {
      const localTxId = localTxIds.get(clientId);
      const errTime = (/* @__PURE__ */ new Date()).toISOString();
      this.updateTxAckState({
        clientId,
        requestId: resolvedRequestId,
        correlationId: resolvedCorrelationId,
        ackStatus: "ack_error",
        ackDetail: reason,
        localId: localTxId
      });
      const errEnvelope = createEnvelope({
        type: "transport.error",
        correlationId: resolvedCorrelationId,
        requestId: resolvedRequestId,
        session: {
          clientId,
          campusId: sessionRef.campusId,
          classId: sessionRef.classId,
          sessionId: sessionRef.sessionId
        },
        source: { role: "bridge", id: "browser-lan-bridge" },
        payload: {
          status: "error",
          errorCode,
          reason,
          forType: type,
          requestId: resolvedRequestId,
          correlationId: resolvedCorrelationId
        }
      });
      this.recordDebugPacket({
        id: generateMessageId("rx_err"),
        timestamp: errTime,
        direction: "RX",
        clientId,
        type: "transport.error",
        messageId: errEnvelope.messageId,
        requestId: resolvedRequestId,
        correlationId: resolvedCorrelationId,
        ackStatus: "ack_error",
        ackDetail: reason,
        payload: errEnvelope.payload,
        envelope: errEnvelope
      });
      this.emitTransportResult({
        status: "error",
        type,
        clientId,
        requestId: resolvedRequestId,
        correlationId: resolvedCorrelationId,
        sentCount: 0,
        errorCode,
        reason,
        timestamp: errTime
      });
    };
    if (!this.connected) {
      if (type === "help.resolved") {
        this.pendingHelpResolutions.set(queueKey, env);
      }
      const reason = "C\u1EA7u n\u1ED1i LAN-Bridge ch\u01B0a s\u1EB5n s\xE0ng (ch\u01B0a k\u1EBFt n\u1ED1i SSE /api/lan-bridge/events \u2014 ki\u1EC3m tra m\xE1y ch\u1EE7 \u0111ang ch\u1EA1y c\u1ED5ng 8765).";
      for (const cid of effectiveTargets) {
        recordTransportError(cid, "BRIDGE_NOT_CONNECTED", reason);
      }
      return;
    }
    try {
      const resp = await fetch(`${this.activeBaseUrl}/api/lan-bridge/send`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type,
          correlationId: resolvedCorrelationId,
          requestId: resolvedRequestId,
          targetMachineIds: effectiveTargets,
          session: sessionRef,
          payload: outboundPayload
        })
      });
      let body;
      try {
        body = await resp.json();
      } catch {
        body = void 0;
      }
      if (!resp.ok) {
        if (type === "help.resolved") {
          this.pendingHelpResolutions.set(queueKey, env);
        }
        const reason = body?.message || body?.reason || body?.error || `LAN-Bridge tr\u1EA3 l\u1ED7i HTTP ${resp.status}`;
        for (const cid of effectiveTargets) {
          recordTransportError(cid, body?.error || `HTTP_${resp.status}`, reason);
        }
        return;
      }
      const sentCount = typeof body?.sentCount === "number" ? body.sentCount : 0;
      const serverSkipped = Array.isArray(body?.skippedTargets) ? body.skippedTargets : [];
      const allSkipped = [...preSkippedTargets, ...serverSkipped];
      if (isBackground && allSkipped.length > 0) {
        for (const s of serverSkipped) {
          this.updateTxAckState({
            clientId: s.clientId,
            requestId: resolvedRequestId,
            correlationId: resolvedCorrelationId,
            ackStatus: "ack_error",
            ackDetail: s.reason,
            localId: localTxIds.get(s.clientId)
          });
        }
        this.emitTransportResult({
          status: sentCount > 0 ? "partial" : "error",
          type,
          clientId: effectiveTargets[0] ?? allSkipped[0]?.clientId ?? "*",
          requestId: resolvedRequestId,
          correlationId: resolvedCorrelationId,
          sentCount,
          skippedCount: allSkipped.length,
          summaryOnly: true,
          errorCode: serverSkipped[0]?.errorCode ?? preSkippedTargets[0]?.errorCode,
          reason: `L\u1EC7nh n\u1EC1n ${type}: \u0111\xE3 g\u1EEDi ${sentCount} m\xE1y, b\u1ECF qua ${allSkipped.length} m\xE1y ch\u01B0a \u0111\u0103ng k\xFD LAN / gi\u1EA3 l\u1EADp.`,
          skippedTargets: allSkipped,
          timestamp: (/* @__PURE__ */ new Date()).toISOString()
        });
      } else if (serverSkipped.length > 0) {
        const realErrors = serverSkipped.filter(
          (s) => s.errorCode !== "SAMPLE_MACHINE_SKIPPED" && s.errorCode !== "SIMULATED_CLIENT_SKIPPED"
        );
        for (const s of realErrors) {
          recordTransportError(s.clientId, s.errorCode, s.reason);
        }
        if (sentCount > 0) {
          this.emitTransportResult({
            status: realErrors.length > 0 ? "partial" : "sent",
            type,
            clientId: effectiveTargets[0],
            requestId: resolvedRequestId,
            correlationId: resolvedCorrelationId,
            sentCount,
            ...realErrors.length > 0 ? { skippedCount: realErrors.length, skippedTargets: realErrors } : {},
            timestamp: (/* @__PURE__ */ new Date()).toISOString()
          });
        }
      } else if (sentCount === 0) {
        const reason = body?.reason || body?.message || "Socket m\xE1y con ch\u01B0a m\u1EDF ho\u1EB7c clientId ch\u01B0a \u0111\u0103ng k\xFD v\u1EDBi LAN-Bridge (sentCount=0).";
        for (const cid of effectiveTargets) {
          recordTransportError(cid, "SOCKET_NOT_OPEN", reason);
        }
      } else {
        this.emitTransportResult({
          status: "sent",
          type,
          clientId: effectiveTargets[0],
          requestId: resolvedRequestId,
          correlationId: resolvedCorrelationId,
          sentCount,
          timestamp: (/* @__PURE__ */ new Date()).toISOString()
        });
      }
    } catch (err) {
      if (type === "help.resolved") {
        this.pendingHelpResolutions.set(queueKey, env);
      }
      const msg = err instanceof Error ? err.message : "L\u1ED7i m\u1EA1ng kh\xF4ng x\xE1c \u0111\u1ECBnh";
      const reason = `Kh\xF4ng g\u1EEDi \u0111\u01B0\u1EE3c t\u1EDBi LAN-Bridge (${this.activeBaseUrl || "same-origin"}/api/lan-bridge/send): ${msg}`;
      for (const cid of effectiveTargets) {
        recordTransportError(cid, "FETCH_FAILED", reason);
      }
    }
  }
  syncStoredRoomConfigToBeacon() {
    try {
      if (typeof window === "undefined" || !window.localStorage) return;
      const raw = window.localStorage.getItem("dclab_room_network_config_v2");
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (parsed.serverName || parsed.roomName || parsed.roomCode) {
        void this.syncBeaconConfig({
          serverName: parsed.serverName,
          roomName: parsed.roomName,
          roomCode: parsed.roomCode
        });
      }
    } catch {
    }
  }
  async syncBeaconConfig(config) {
    if (typeof window === "undefined") return;
    const candidates = this.activeBaseUrl ? [this.activeBaseUrl] : getCandidateBaseUrls();
    for (const base of candidates) {
      try {
        const res = await fetch(`${base}/api/lan-bridge/beacon-config`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(config)
        });
        if (res.ok) return;
      } catch {
      }
    }
  }
  async syncActiveContext(context) {
    this.activeContext = {
      ...this.activeContext,
      ...context.campusId !== void 0 && !isPlaceholderCampusId(context.campusId) ? { campusId: context.campusId } : {},
      ...context.classId !== void 0 ? { classId: context.classId } : {},
      ...context.className !== void 0 ? { className: context.className } : {},
      ...context.sessionId !== void 0 ? { sessionId: context.sessionId } : {}
    };
    if (this.activeContext.campusId || this.activeContext.classId) {
      let localUpdated = false;
      const targetCampus = this.activeContext.campusId;
      const targetClass = this.activeContext.classId;
      const targetSessionId = resolveEffectiveSessionId(this.activeContext.sessionId);
      for (const [cid, sess] of this.sessionsById.entries()) {
        let nextSess = sess;
        let sessChanged = false;
        if (targetCampus && sess.campusAssignedBy !== "teacher" && (!sess.campusId || sess.campusAssignedBy === "default" || isPlaceholderCampusId(sess.campusId, targetCampus)) && sess.campusId !== targetCampus) {
          nextSess = {
            ...nextSess,
            campusId: targetCampus,
            campusAssignedBy: "default"
          };
          sessChanged = true;
        }
        const inTargetCampus = !targetCampus || !nextSess.campusId || nextSess.campusId === targetCampus || nextSess.campusAssignedBy !== "teacher";
        if (targetClass && inTargetCampus && nextSess.classId !== targetClass) {
          nextSess = {
            ...nextSess,
            classId: targetClass
          };
          sessChanged = true;
        }
        if (targetSessionId && inTargetCampus && (!nextSess.sessionId || nextSess.sessionId.toLowerCase() === "default")) {
          nextSess = {
            ...nextSess,
            sessionId: targetSessionId
          };
          sessChanged = true;
        }
        if (sessChanged) {
          this.sessionsById.set(cid, nextSess);
          localUpdated = true;
        }
      }
      if (localUpdated) {
        this.emitSessionsSnapshot();
      }
    }
    if (typeof window === "undefined") return;
    const candidates = this.activeBaseUrl ? [this.activeBaseUrl] : getCandidateBaseUrls();
    for (const base of candidates) {
      try {
        const res = await fetch(`${base}/api/lan-bridge/active-context`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(this.activeContext)
        });
        if (res.ok) return;
      } catch {
      }
    }
  }
  async reassignClientCampus(clientId, campusId, classId) {
    const existing = this.sessionsById.get(clientId);
    if (existing) {
      this.sessionsById.set(clientId, {
        ...existing,
        campusId,
        campusAssignedBy: "teacher",
        ...classId !== void 0 ? { classId } : {}
      });
      this.emitSessionsSnapshot();
    }
    if (typeof window === "undefined") return;
    const candidates = this.activeBaseUrl ? [this.activeBaseUrl] : getCandidateBaseUrls();
    for (const base of candidates) {
      try {
        const res = await fetch(`${base}/api/lan-bridge/session-campus`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ clientId, campusId, classId })
        });
        if (res.ok) return;
      } catch {
      }
    }
  }
};
var browserLanBridgeClient = new BrowserLanBridgeClient();

// src/network-connector/server/udpBeacon.ts
import dgram from "node:dgram";
import os from "node:os";
var VIRTUAL_ADAPTER_REGEX = /vmware|virtualbox|vbox|vethernet|hyper-v|wsl|docker|virbr|br-|tun|tap|zerotier|hamachi|tailscale|bluetooth|loopback|npcap|km-test|pseudo|isatap|teredo/i;
function isApipaAddress(ip) {
  return ip.startsWith("169.254.");
}
function isLoopbackAddress(ip) {
  return ip.startsWith("127.");
}
function isPrivateLanIpv4(ip) {
  const parts = ip.split(".").map((p) => Number(p));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return false;
  }
  const [a, b] = parts;
  if (a === 192 && b === 168) return true;
  if (a === 10) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  return false;
}
function ipv4ToUint32(ip) {
  const parts = ip.split(".").map((n) => Number(n) & 255);
  return (parts[0] << 24 | parts[1] << 16 | parts[2] << 8 | parts[3]) >>> 0;
}
function uint32ToIpv4(val) {
  return [
    val >>> 24 & 255,
    val >>> 16 & 255,
    val >>> 8 & 255,
    val & 255
  ].join(".");
}
function computeSubnetBroadcast(ip, netmask) {
  try {
    const ipNum = ipv4ToUint32(ip);
    const maskNum = ipv4ToUint32(netmask);
    const broadcastNum = (ipNum | ~maskNum >>> 0) >>> 0;
    return uint32ToIpv4(broadcastNum);
  } catch {
    return "255.255.255.255";
  }
}
function discoverLanIpv4Candidates() {
  const nets = os.networkInterfaces();
  const candidates = [];
  for (const [name, addrs] of Object.entries(nets)) {
    if (!addrs) continue;
    if (VIRTUAL_ADAPTER_REGEX.test(name)) continue;
    for (const addr of addrs) {
      if (addr.internal) continue;
      if (addr.family !== "IPv4") continue;
      if (isLoopbackAddress(addr.address)) continue;
      if (isApipaAddress(addr.address)) continue;
      const isPrivate = isPrivateLanIpv4(addr.address);
      const isEthernetHint = /eth|enp|eno|ethernet|lan/i.test(name);
      const isWifiHint = /wi-?fi|wlan|wlp/i.test(name);
      let priority = 10;
      if (isPrivate) priority += 50;
      if (isEthernetHint) priority += 20;
      else if (isWifiHint) priority += 10;
      candidates.push({
        name,
        address: addr.address,
        netmask: addr.netmask,
        broadcast: computeSubnetBroadcast(addr.address, addr.netmask),
        priority
      });
    }
  }
  return candidates.sort((a, b) => b.priority - a.priority);
}
var UdpLanBeacon = class {
  constructor(options) {
    this.socket = null;
    this.adapterSockets = /* @__PURE__ */ new Map();
    this.adapterBindFailed = /* @__PURE__ */ new Set();
    this.syncingAdapters = false;
    this.timer = null;
    this.active = false;
    this.packetsSent = 0;
    this.lastSentAt = null;
    this.currentHost = "127.0.0.1";
    this.broadcastTargets = [];
    this.candidates = [];
    this.wsPort = options?.wsPort ?? 8765;
    const rawPath = options?.wsPath ?? "/ws";
    this.wsPath = rawPath.startsWith("/") ? rawPath : `/${rawPath}`;
    this.udpPort = options?.udpPort ?? 8766;
    const initialServer = options?.serverName?.trim();
    const initialRoom = options?.roomName?.trim();
    this.serverName = initialServer || "phongtinhoc";
    this.roomName = initialRoom || this.serverName || "phongtinhoc";
    this.roomCode = options?.roomCode?.trim() || "PTH01";
    this.intervalMs = Math.max(1e3, options?.intervalMs ?? 2e3);
    const override = options?.advertiseHost?.trim();
    this.advertiseHostOverride = override && !isApipaAddress(override) && !isLoopbackAddress(override) ? override : void 0;
    this.logToConsole = options?.logToConsole ?? true;
    this.refreshNetworkCandidates();
  }
  updateConfig(patch) {
    if (typeof patch.serverName === "string" && patch.serverName.trim()) {
      this.serverName = patch.serverName.trim();
    }
    if (typeof patch.roomName === "string" && patch.roomName.trim()) {
      this.roomName = patch.roomName.trim();
    }
    if (typeof patch.roomCode === "string" && patch.roomCode.trim()) {
      this.roomCode = patch.roomCode.trim();
    }
    if (this.logToConsole) {
      console.info(
        `[LAN-Beacon] C\u1EADp nh\u1EADt th\xF4ng tin ph\xF2ng qu\u1EA3ng b\xE1: serverName="${this.serverName}", roomName="${this.roomName}", roomCode="${this.roomCode}"`
      );
    }
    return this.getStatus();
  }
  refreshNetworkCandidates() {
    const previousHost = this.currentHost;
    const previousAddrs = this.candidates.map((c) => c.address).join(",");
    this.candidates = discoverLanIpv4Candidates();
    if (this.advertiseHostOverride) {
      this.currentHost = this.advertiseHostOverride;
    } else if (this.candidates.length > 0) {
      this.currentHost = this.candidates[0].address;
    } else {
      this.currentHost = "127.0.0.1";
    }
    const targets = /* @__PURE__ */ new Set();
    for (const c of this.candidates) {
      if (c.broadcast && !isApipaAddress(c.broadcast)) {
        targets.add(c.broadcast);
      }
    }
    targets.add("255.255.255.255");
    this.broadcastTargets = Array.from(targets);
    const nextAddrs = this.candidates.map((c) => c.address).join(",");
    const changed = previousHost !== this.currentHost || previousAddrs !== nextAddrs;
    if (changed) {
      this.adapterBindFailed.clear();
      if (this.active && previousHost !== this.currentHost && this.logToConsole) {
        console.info(
          `[LAN-Beacon] Ph\xE1t hi\u1EC7n thay \u0111\u1ED5i IPv4 LAN m\xE1y ch\u1EE7: ${previousHost} \u2192 ${this.currentHost} (targets=[${this.broadcastTargets.join(", ")}])`
        );
      }
    }
    return changed;
  }
  async syncAdapterSockets() {
    if (!this.active || this.syncingAdapters) return;
    this.syncingAdapters = true;
    try {
      const activeAddrs = new Set(this.candidates.map((c) => c.address));
      for (const [addr, sock] of this.adapterSockets.entries()) {
        if (!activeAddrs.has(addr)) {
          this.adapterSockets.delete(addr);
          try {
            sock.close();
          } catch {
          }
        }
      }
      for (const candidate of this.candidates) {
        if (!this.active) break;
        if (this.adapterSockets.has(candidate.address) || this.adapterBindFailed.has(candidate.address)) {
          continue;
        }
        const nicSock = dgram.createSocket({ type: "udp4", reuseAddr: true });
        try {
          await new Promise((resolve, reject) => {
            const onError = (err) => {
              nicSock.removeListener("listening", onListening);
              reject(err);
            };
            const onListening = () => {
              nicSock.removeListener("error", onError);
              try {
                nicSock.setBroadcast(true);
              } catch {
              }
              resolve();
            };
            nicSock.once("error", onError);
            nicSock.once("listening", onListening);
            nicSock.bind(0, candidate.address);
          });
          nicSock.on("error", () => {
            if (this.adapterSockets.get(candidate.address) === nicSock) {
              this.adapterSockets.delete(candidate.address);
            }
          });
          if (this.active) {
            this.adapterSockets.set(candidate.address, nicSock);
          } else {
            try {
              nicSock.close();
            } catch {
            }
          }
        } catch {
          this.adapterBindFailed.add(candidate.address);
          try {
            nicSock.close();
          } catch {
          }
        }
      }
    } finally {
      this.syncingAdapters = false;
    }
  }
  buildPayload(ipOverride) {
    const advertisedIp = ipOverride?.trim() || this.currentHost;
    return {
      service: "phongtinhoc",
      serverName: this.serverName,
      roomName: this.roomName,
      roomCode: this.roomCode,
      wsPort: this.wsPort,
      ip: advertisedIp,
      host: advertisedIp,
      port: this.wsPort,
      path: this.wsPath
    };
  }
  async start() {
    if (this.active) return;
    this.refreshNetworkCandidates();
    const socket = dgram.createSocket({ type: "udp4", reuseAddr: true });
    await new Promise((resolve, reject) => {
      const onError = (err) => {
        socket.removeListener("listening", onListening);
        reject(err);
      };
      const onListening = () => {
        socket.removeListener("error", onError);
        try {
          socket.setBroadcast(true);
        } catch {
        }
        resolve();
      };
      socket.once("error", onError);
      socket.once("listening", onListening);
      socket.bind(0, "0.0.0.0");
    });
    socket.on("error", (err) => {
      if (this.logToConsole) {
        console.warn(`[LAN-Beacon] L\u1ED7i UDP socket: ${err.message}`);
      }
    });
    this.socket = socket;
    this.active = true;
    await this.syncAdapterSockets();
    this.sendOnce();
    this.timer = setInterval(() => {
      const networkChanged = this.refreshNetworkCandidates();
      if (networkChanged) {
        void this.syncAdapterSockets();
      }
      this.sendOnce();
    }, this.intervalMs);
    if (this.logToConsole) {
      const adapterSummary = this.candidates.length > 0 ? this.candidates.map((c) => `${c.name}:${c.address}`).join(", ") : "none";
      console.info(
        `[LAN-Beacon] \u0110ang ph\xE1t UDP ${this.udpPort} m\u1ED7i ${this.intervalMs}ms \u2192 serverName="${this.serverName}", roomName="${this.roomName}", roomCode="${this.roomCode}", wsPort=${this.wsPort}, ip=${this.currentHost}, adapters=[${adapterSummary}], targets=[${this.broadcastTargets.join(", ")}]`
      );
    }
  }
  sendBufferToTarget(sock, buf, target) {
    sock.send(buf, 0, buf.length, this.udpPort, target, (err) => {
      if (err && this.logToConsole && this.packetsSent === 0) {
        console.warn(`[LAN-Beacon] Kh\xF4ng g\u1EEDi \u0111\u01B0\u1EE3c t\u1EDBi ${target}:${this.udpPort} (${err.message})`);
      }
    });
  }
  sendOnce() {
    if (!this.socket || !this.active) return;
    if (this.candidates.length === 0 && !this.advertiseHostOverride) {
      return;
    }
    if (this.candidates.length > 0) {
      const dispatchedTargetsByFallback = /* @__PURE__ */ new Set();
      for (const candidate of this.candidates) {
        const effectiveIp = this.advertiseHostOverride ?? candidate.address;
        const payload = this.buildPayload(effectiveIp);
        const buf = Buffer.from(JSON.stringify(payload), "utf8");
        const nicSock = this.adapterSockets.get(candidate.address);
        const perNicTargets = /* @__PURE__ */ new Set();
        if (candidate.broadcast && !isApipaAddress(candidate.broadcast)) {
          perNicTargets.add(candidate.broadcast);
        }
        perNicTargets.add("255.255.255.255");
        if (nicSock) {
          for (const target of perNicTargets) {
            this.sendBufferToTarget(nicSock, buf, target);
          }
        } else {
          for (const target of perNicTargets) {
            const dedupeKey = `${effectiveIp}::${target}`;
            if (dispatchedTargetsByFallback.has(dedupeKey)) continue;
            dispatchedTargetsByFallback.add(dedupeKey);
            this.sendBufferToTarget(this.socket, buf, target);
          }
        }
      }
    } else {
      const payload = this.buildPayload(this.advertiseHostOverride);
      const buf = Buffer.from(JSON.stringify(payload), "utf8");
      for (const target of this.broadcastTargets) {
        this.sendBufferToTarget(this.socket, buf, target);
      }
    }
    this.packetsSent += 1;
    this.lastSentAt = (/* @__PURE__ */ new Date()).toISOString();
  }
  async stop() {
    if (!this.active && !this.socket && this.adapterSockets.size === 0) return;
    this.active = false;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    const socketsToClose = [];
    if (this.socket) {
      socketsToClose.push(this.socket);
      this.socket = null;
    }
    for (const sock of this.adapterSockets.values()) {
      socketsToClose.push(sock);
    }
    this.adapterSockets.clear();
    await Promise.all(
      socketsToClose.map(
        (sock) => new Promise((resolve) => {
          try {
            sock.close(() => resolve());
          } catch {
            resolve();
          }
        })
      )
    );
    if (this.logToConsole) {
      console.info("[LAN-Beacon] \u0110\xE3 d\u1EEBng ph\xE1t UDP LAN Beacon.");
    }
  }
  getStatus() {
    return {
      active: this.active,
      service: "phongtinhoc",
      serverName: this.serverName,
      roomName: this.roomName,
      roomCode: this.roomCode,
      ip: this.currentHost,
      host: this.currentHost,
      wsPort: this.wsPort,
      wsPath: this.wsPath,
      udpPort: this.udpPort,
      intervalMs: this.intervalMs,
      broadcastTargets: [...this.broadcastTargets],
      candidates: this.candidates.map((c) => ({ ...c })),
      packetsSent: this.packetsSent,
      lastSentAt: this.lastSentAt
    };
  }
};

// src/network-connector/server/lanBridgeServer.ts
var DEFAULT_HOST = "0.0.0.0";
var DEFAULT_PORT = 8765;
var DEFAULT_WS_PATH = "/ws";
var DEFAULT_HEARTBEAT_MS = 2e3;
var DEFAULT_MAX_PAYLOAD_BYTES = 16 * 1024 * 1024;
var MAX_HTTP_BODY_BYTES = 128 * 1024;
function normalizeIp(raw) {
  if (!raw) return "unknown";
  return raw.startsWith("::ffff:") ? raw.slice(7) : raw;
}
function normalizeWsPath(raw) {
  const trimmed = raw.trim();
  if (!trimmed) return DEFAULT_WS_PATH;
  const withLeadingSlash = trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
  if (withLeadingSlash.length > 1 && withLeadingSlash.endsWith("/")) {
    return withLeadingSlash.replace(/\/+$/, "") || "/";
  }
  return withLeadingSlash;
}
function timingSafeTokenMatch(provided, expected) {
  const a = Buffer.from(provided, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}
function extractToken(req) {
  const headerToken = req.headers["x-lan-bridge-token"];
  if (typeof headerToken === "string" && headerToken.trim()) {
    return headerToken.trim();
  }
  const authHeader = req.headers.authorization;
  if (typeof authHeader === "string" && authHeader.toLowerCase().startsWith("bearer ")) {
    const bearer = authHeader.slice(7).trim();
    if (bearer) return bearer;
  }
  if (req.url) {
    try {
      const parsedUrl = new URL2(req.url, "http://localhost");
      const queryToken = parsedUrl.searchParams.get("token");
      if (queryToken && queryToken.trim()) return queryToken.trim();
    } catch {
    }
  }
  return void 0;
}
function rawDataToUint8Array(data) {
  if (Array.isArray(data)) {
    const merged = Buffer.concat(data);
    return new Uint8Array(merged.buffer, merged.byteOffset, merged.byteLength);
  }
  if (data instanceof ArrayBuffer) {
    return new Uint8Array(data);
  }
  return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
}
function detectImageMimeFromBuffer(buf) {
  if (buf.length < 4) return null;
  if (buf[0] === 255 && buf[1] === 216 && buf[2] === 255) {
    return "image/jpeg";
  }
  if (buf.length >= 8 && buf[0] === 137 && buf[1] === 80 && buf[2] === 78 && buf[3] === 71) {
    return "image/png";
  }
  if (buf.length >= 12 && buf.subarray(0, 4).toString("ascii") === "RIFF" && buf.subarray(8, 12).toString("ascii") === "WEBP") {
    return "image/webp";
  }
  if (buf.subarray(0, 4).toString("ascii") === "GIF8") {
    return "image/gif";
  }
  if (buf[0] === 66 && buf[1] === 77) {
    return "image/bmp";
  }
  return null;
}
function looksLikeJsonText(buf) {
  for (let i = 0; i < Math.min(buf.length, 32); i++) {
    const b = buf[i];
    if (b === 32 || b === 9 || b === 10 || b === 13) continue;
    return b === 123;
  }
  return false;
}
function parseBinaryDirtyTilesFromHeader(meta, rest) {
  const rawList = Array.isArray(meta.tiles) ? meta.tiles : Array.isArray(meta.dirtyTiles) ? meta.dirtyTiles : Array.isArray(meta.dirty_tiles) ? meta.dirty_tiles : null;
  const declaredKind = typeof meta.frameKind === "string" ? meta.frameKind.trim().toLowerCase() : typeof meta.kind === "string" ? meta.kind.trim().toLowerCase() : typeof meta.type === "string" ? meta.type.trim().toLowerCase() : "";
  if (declaredKind !== "dirty_tiles" && !rawList) {
    return null;
  }
  const defaultMime = normalizeImageMimeType(meta.mimeType ?? meta.contentType ?? meta.format);
  const tiles = [];
  let cursor = 0;
  let totalBytes = 0;
  for (const item of rawList ?? []) {
    if (!isPlainObject(item)) continue;
    const x = typeof item.x === "number" && Number.isFinite(item.x) ? Math.max(0, Math.round(item.x)) : 0;
    const y = typeof item.y === "number" && Number.isFinite(item.y) ? Math.max(0, Math.round(item.y)) : 0;
    const rawW = typeof item.w === "number" ? item.w : typeof item.width === "number" ? item.width : 0;
    const rawH = typeof item.h === "number" ? item.h : typeof item.height === "number" ? item.height : 0;
    const w = Math.round(rawW);
    const h = Math.round(rawH);
    if (w <= 0 || h <= 0) continue;
    let tileBuf = null;
    const explicitLen = typeof item.byteLength === "number" ? item.byteLength : typeof item.size === "number" ? item.size : typeof item.length === "number" ? item.length : typeof item.bytes === "number" ? item.bytes : void 0;
    if (typeof explicitLen === "number" && explicitLen > 0) {
      const len = Math.floor(explicitLen);
      const start = typeof item.offset === "number" && item.offset >= 0 ? Math.floor(item.offset) : cursor;
      if (start + len <= rest.length) {
        tileBuf = Buffer.from(rest.subarray(start, start + len));
        if (typeof item.offset !== "number") {
          cursor = start + len;
        }
      }
    } else {
      const strCand = typeof item.data === "string" ? item.data : typeof item.imageData === "string" ? item.imageData : typeof item.base64 === "string" ? item.base64 : typeof item.imageBase64 === "string" ? item.imageBase64 : void 0;
      if (strCand) {
        const commaIdx = strCand.indexOf(",");
        const b64 = (commaIdx >= 0 ? strCand.slice(commaIdx + 1) : strCand).replace(/\s+/g, "");
        if (b64) {
          try {
            const decoded = Buffer.from(b64, "base64");
            if (decoded.length > 0) tileBuf = decoded;
          } catch {
            tileBuf = null;
          }
        }
      }
    }
    if (!tileBuf || tileBuf.length === 0) continue;
    const tileMime = detectImageMimeFromBuffer(tileBuf) ?? normalizeImageMimeType(item.mimeType ?? defaultMime);
    totalBytes += tileBuf.length;
    tiles.push({
      x,
      y,
      w,
      h,
      mimeType: tileMime,
      buffer: tileBuf
    });
  }
  return {
    kind: "dirty_tiles",
    mimeType: defaultMime,
    tiles,
    meta,
    totalBytes
  };
}
function extractBinaryScreenFrame(bytes) {
  const buf = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (buf.length > 4 && buf[0] === 123) {
    const nlIdx = buf.indexOf(10);
    if (nlIdx > 1 && nlIdx < 512 * 1024) {
      let meta;
      try {
        const parsed = JSON.parse(buf.subarray(0, nlIdx).toString("utf8"));
        if (isPlainObject(parsed)) meta = parsed;
      } catch {
        meta = void 0;
      }
      if (meta) {
        const rest = buf.subarray(nlIdx + 1);
        const dirty = parseBinaryDirtyTilesFromHeader(meta, rest);
        if (dirty) return dirty;
        const mime = detectImageMimeFromBuffer(rest);
        if (mime) {
          return { kind: "full", mimeType: mime, imageBuffer: rest, meta };
        }
      }
    }
  }
  if (buf.length > 8) {
    const headerLen = buf.readUInt32BE(0);
    if (headerLen > 1 && headerLen <= 512 * 1024 && 4 + headerLen <= buf.length && buf[4] === 123) {
      let meta;
      try {
        const parsed = JSON.parse(buf.subarray(4, 4 + headerLen).toString("utf8"));
        if (isPlainObject(parsed)) meta = parsed;
      } catch {
        meta = void 0;
      }
      if (meta) {
        const rest = buf.subarray(4 + headerLen);
        const dirty = parseBinaryDirtyTilesFromHeader(meta, rest);
        if (dirty) return dirty;
        const mime = detectImageMimeFromBuffer(rest);
        if (mime) {
          return { kind: "full", mimeType: mime, imageBuffer: rest, meta };
        }
      }
    }
  }
  const directMime = detectImageMimeFromBuffer(buf);
  if (directMime) {
    return { kind: "full", mimeType: directMime, imageBuffer: buf };
  }
  return null;
}
function normalizeImageMimeType(rawMime) {
  if (typeof rawMime !== "string") return "image/jpeg";
  const trimmed = rawMime.trim().toLowerCase();
  if (!trimmed) return "image/jpeg";
  if (trimmed === "jpg" || trimmed === "jpeg") return "image/jpeg";
  if (trimmed === "png") return "image/png";
  if (trimmed === "webp") return "image/webp";
  if (trimmed === "gif") return "image/gif";
  if (trimmed.startsWith("image/")) return trimmed;
  return "image/jpeg";
}
function estimateBase64Bytes(b64) {
  const clean = b64.replace(/\s+/g, "");
  if (!clean) return 0;
  let pad = 0;
  if (clean.endsWith("==")) pad = 2;
  else if (clean.endsWith("=")) pad = 1;
  return Math.max(0, Math.floor(clean.length * 3 / 4) - pad);
}
function extractBufferLikeBytes(raw) {
  if (!raw) return null;
  if (Array.isArray(raw) && raw.every((n) => typeof n === "number")) {
    return Buffer.from(raw);
  }
  if (isPlainObject(raw) && raw.type === "Buffer" && Array.isArray(raw.data)) {
    return Buffer.from(raw.data);
  }
  return null;
}
function extractScreenFrameFromPayload(payload, fallbackTimestamp) {
  const nested = isPlainObject(payload.data) ? payload.data : void 0;
  const src = nested ? { ...nested, ...payload } : payload;
  const mimeType = normalizeImageMimeType(
    src.mimeType ?? src.contentType ?? src.format
  );
  const stringCandidates = [
    ["imageData", src.imageData],
    ["dataUrl", src.dataUrl],
    ["imageBase64", src.imageBase64],
    ["frameBase64", src.frameBase64],
    ["base64", src.base64],
    ["frame", src.frame],
    ["image", src.image],
    ["screenshot", src.screenshot],
    ["thumbnail", src.thumbnail],
    ["imageUrl", src.imageUrl],
    ["frameUrl", src.frameUrl],
    ["url", src.url]
  ];
  let imageData;
  let url;
  let frameBytes = 0;
  let hashSource;
  let sourceField;
  let first30Chars;
  let magicHex;
  let resolvedMime = mimeType;
  for (const [fieldName, cand] of stringCandidates) {
    if (typeof cand !== "string") continue;
    const raw = cand.trim();
    if (!raw || isImagePlaceholder(raw)) continue;
    if (isImageUrlString(raw)) {
      url = raw;
      imageData = raw;
      hashSource = raw;
      sourceField = fieldName;
      first30Chars = raw.slice(0, 30);
      frameBytes = typeof src.byteLength === "number" ? src.byteLength : typeof src.bytesLength === "number" ? src.bytesLength : typeof src.sizeBytes === "number" ? src.sizeBytes : Buffer.byteLength(raw, "utf8");
      break;
    }
    const normalized = normalizeBase64ImageSrc(raw, mimeType);
    if (!normalized) continue;
    imageData = normalized;
    sourceField = fieldName;
    first30Chars = normalized.slice(0, 30);
    const headerMatch = normalized.match(/^data:([^;,]+)/i);
    if (headerMatch?.[1]) resolvedMime = headerMatch[1].toLowerCase();
    const commaIdx = normalized.indexOf(",");
    const b64Part = commaIdx >= 0 ? normalized.slice(commaIdx + 1) : normalized;
    hashSource = b64Part;
    frameBytes = estimateBase64Bytes(b64Part);
    try {
      const headBuf = Buffer.from(b64Part.slice(0, 24), "base64");
      magicHex = headBuf.subarray(0, 8).toString("hex");
      const detectedMime = detectImageMimeFromBuffer(headBuf);
      if (detectedMime && detectedMime !== resolvedMime) {
        resolvedMime = detectedMime;
        imageData = `data:${detectedMime};base64,${b64Part}`;
        first30Chars = imageData.slice(0, 30);
      }
    } catch {
      magicHex = void 0;
    }
    break;
  }
  if (!imageData) {
    const buf = extractBufferLikeBytes(src.bytes) ?? extractBufferLikeBytes(src.buffer) ?? extractBufferLikeBytes(src.imageBytes);
    if (buf && buf.length > 0) {
      const detectedMime = detectImageMimeFromBuffer(buf) ?? mimeType;
      const b64 = buf.toString("base64");
      resolvedMime = detectedMime;
      imageData = `data:${detectedMime};base64,${b64}`;
      hashSource = b64;
      sourceField = "binary";
      first30Chars = imageData.slice(0, 30);
      magicHex = buf.subarray(0, 8).toString("hex");
      frameBytes = buf.length;
    }
  }
  if (frameBytes === 0 && typeof src.byteLength === "number" && src.byteLength > 0) {
    frameBytes = src.byteLength;
  } else if (frameBytes === 0 && typeof src.sizeBytes === "number" && src.sizeBytes > 0) {
    frameBytes = src.sizeBytes;
  }
  const width = typeof src.width === "number" && Number.isFinite(src.width) ? Math.round(src.width) : void 0;
  const height = typeof src.height === "number" && Number.isFinite(src.height) ? Math.round(src.height) : void 0;
  return {
    imageData,
    url,
    mimeType: resolvedMime,
    frameBytes,
    hashSource,
    sourceField,
    first30Chars,
    magicHex,
    width,
    height,
    activeApp: typeof src.activeApp === "string" ? src.activeApp : void 0,
    windowTitle: typeof src.windowTitle === "string" ? src.windowTitle : void 0,
    openApps: Array.isArray(src.openApps) ? src.openApps : void 0,
    runningProcesses: Array.isArray(src.runningProcesses) ? src.runningProcesses : void 0,
    cpuPct: typeof src.cpuPct === "number" ? src.cpuPct : void 0,
    ramPct: typeof src.ramPct === "number" ? src.ramPct : void 0,
    capturedAt: typeof src.capturedAt === "string" && src.capturedAt.trim() ? src.capturedAt : fallbackTimestamp
  };
}
var IMAGE_BASE64_LOG_KEYS = [
  "imageData",
  "dataUrl",
  "imageBase64",
  "frameBase64",
  "base64",
  "frame",
  "image",
  "screenshot",
  "thumbnail"
];
function cloneAndRedactPayloadForDebug(value, fallbackSizeBytes) {
  if (typeof value === "string") {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => cloneAndRedactPayloadForDebug(item, fallbackSizeBytes));
  }
  if (!isPlainObject(value)) {
    return value;
  }
  const cloned = {};
  for (const [k, v] of Object.entries(value)) {
    if (IMAGE_BASE64_LOG_KEYS.includes(k)) {
      if (typeof v === "string" && v.trim().length > 0) {
        if (isImagePlaceholder(v)) {
          cloned[k] = v.trim();
        } else {
          const approxBytes = v.startsWith("data:") ? estimateBase64Bytes(v.slice(v.indexOf(",") + 1)) : estimateBase64Bytes(v);
          cloned[k] = `[base64 ${approxBytes || fallbackSizeBytes} bytes]`;
        }
      }
      continue;
    }
    if (k === "bytes" || k === "buffer" || k === "imageBytes") {
      cloned[k] = `[binary ${fallbackSizeBytes} bytes]`;
      continue;
    }
    cloned[k] = cloneAndRedactPayloadForDebug(v, fallbackSizeBytes);
  }
  return cloned;
}
function sanitizeScreenFramePayloadForDebug(rawPayload, meta) {
  const sanitized = cloneAndRedactPayloadForDebug(
    rawPayload,
    meta.sizeBytes
  );
  return {
    ...sanitized,
    mimeType: meta.mimeType,
    sizeBytes: meta.sizeBytes,
    ...meta.width !== void 0 ? { width: meta.width } : {},
    ...meta.height !== void 0 ? { height: meta.height } : {},
    hash: meta.hash,
    unchanged: meta.unchanged,
    framesRxCount: meta.framesRxCount,
    bytesRx: meta.bytesRx
  };
}
function isAllowedLocalOrigin(origin) {
  if (!origin) return false;
  try {
    const parsed = new URL2(origin);
    const host = parsed.hostname.toLowerCase();
    if (host === "localhost" || host === "127.0.0.1" || host === "::1") return true;
    if (/^192\.168\.\d{1,3}\.\d{1,3}$/.test(host)) return true;
    if (/^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host)) return true;
    const m172 = host.match(/^172\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/);
    if (m172) {
      const second = Number(m172[1]);
      if (second >= 16 && second <= 31) return true;
    }
    return false;
  } catch {
    return false;
  }
}
function applyLocalCorsHeaders(req, res) {
  const origin = typeof req.headers.origin === "string" ? req.headers.origin : void 0;
  if (origin && isAllowedLocalOrigin(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, x-lan-bridge-token");
  }
}
function sendJson(res, statusCode, body) {
  const payload = JSON.stringify(body);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  });
  res.end(payload);
}
function readHttpJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let totalBytes = 0;
    req.on("data", (chunk) => {
      totalBytes += chunk.length;
      if (totalBytes > MAX_HTTP_BODY_BYTES) {
        reject(new Error("BODY_TOO_LARGE"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      try {
        const text = Buffer.concat(chunks).toString("utf8");
        resolve(text ? JSON.parse(text) : {});
      } catch {
        reject(new Error("INVALID_JSON"));
      }
    });
    req.on("error", () => reject(new Error("READ_ERROR")));
  });
}
var LanBridgeServer = class _LanBridgeServer {
  constructor(options) {
    this.socketsByClientId = /* @__PURE__ */ new Map();
    this.clientIdBySocket = /* @__PURE__ */ new WeakMap();
    this.socketIpMap = /* @__PURE__ */ new WeakMap();
    this.socketDiagMap = /* @__PURE__ */ new WeakMap();
    this.nextConnId = 0;
    this.sseClients = /* @__PURE__ */ new Set();
    this.debugSseClients = /* @__PURE__ */ new Set();
    this.openHelpByClientId = /* @__PURE__ */ new Map();
    this.pendingHelpResolutionsByClientId = /* @__PURE__ */ new Map();
    this.resolvedHelpClientIds = /* @__PURE__ */ new Set();
    this.lastDisplaySyncByContextClient = /* @__PURE__ */ new Map();
    this.lastSentDisplaySyncByClientId = /* @__PURE__ */ new Map();
    /** Chỉ giữ frame ảnh mới nhất của từng clientId trong RAM (không ghi xuống SQLite/disk) */
    this.latestScreenFrameByClientId = /* @__PURE__ */ new Map();
    this.latestBinaryFrameByClientId = /* @__PURE__ */ new Map();
    this.loggedFirstFrameDiagByClientId = /* @__PURE__ */ new Set();
    this.frameStatsByClientId = /* @__PURE__ */ new Map();
    this.initialStreamFallbackTriedByClientId = /* @__PURE__ */ new Map();
    this.activeCapturePolicy = {
      mode: "auto",
      effectiveIntervalMs: 1e3,
      qualityHint: "medium",
      fps: 2,
      maxWidth: 480
    };
    this.activeSeatContext = null;
    this.preserveUiModeEnvelopes = /* @__PURE__ */ new WeakSet();
    this.recentAlerts = [];
    this.recentDebugPackets = [];
    this.httpServer = null;
    this.wss = null;
    this.viewerWss = null;
    this.viewerSocketsByClientId = /* @__PURE__ */ new Map();
    this.viewerSendState = /* @__PURE__ */ new WeakMap();
    this.dirtySinceLastFullByClientId = /* @__PURE__ */ new Set();
    this.lastKeyframeRequestAtByClientId = /* @__PURE__ */ new Map();
    this.heartbeatTimer = null;
    this.running = false;
    this.lastRemoteInputLogAtMs = 0;
    this.remoteInputLogCountSinceLast = 0;
    this.lastCursorSeqByClientId = /* @__PURE__ */ new Map();
    this.activeImeDisabledClientIds = /* @__PURE__ */ new Set();
    this.pendingImeRestoreTimers = /* @__PURE__ */ new Map();
    this.clientLinkTelemetryByClientId = /* @__PURE__ */ new Map();
    this.outboundCmdSentAtByCorrKey = /* @__PURE__ */ new Map();
    this.rcCommandDedupCache = /* @__PURE__ */ new Map();
    this.host = options?.host ?? DEFAULT_HOST;
    this.port = options?.port ?? DEFAULT_PORT;
    this.wsPath = normalizeWsPath(options?.wsPath ?? DEFAULT_WS_PATH);
    const normalizedLegacy = (options?.legacyWsPaths ?? []).map((p) => normalizeWsPath(p)).filter((p) => p !== this.wsPath);
    this.legacyWsPaths = new Set(normalizedLegacy);
    this.maxPayloadBytes = options?.maxPayloadBytes ?? DEFAULT_MAX_PAYLOAD_BYTES;
    this.heartbeatAckMode = options?.heartbeatAckMode ?? "on_request";
    this.authToken = options?.authToken?.trim() || void 0;
    this.logToConsole = options?.logToConsole ?? true;
    this.firewallStatus = options?.firewallStatus ?? null;
    const heartbeatMs = options?.heartbeatIntervalMs ?? DEFAULT_HEARTBEAT_MS;
    const timeoutMs = options?.offlineTimeoutMs ?? heartbeatMs * 3;
    this.registry = new LanSessionRegistry({
      heartbeatIntervalMs: heartbeatMs,
      offlineTimeoutMs: timeoutMs
    });
    this.monitor = new LanBridgeLogMonitor(250);
    this.busBridge = new LanEventBusBridge({
      bus: options?.bus ?? eventBus,
      onSendDownlink: ({ envelope, targetMachineIds }) => this.sendToTargets(envelope, targetMachineIds),
      onAlert: (alert) => this.handleAlert(alert)
    });
    this.beacon = options?.enableBeacon ? new UdpLanBeacon({
      wsPort: this.port,
      wsPath: this.wsPath,
      udpPort: options.beaconPort ?? 8766,
      intervalMs: options.beaconIntervalMs ?? 2e3,
      serverName: options.serverName,
      roomName: options.roomName,
      roomCode: options.roomCode,
      advertiseHost: options.advertiseHost,
      logToConsole: this.logToConsole
    }) : null;
  }
  static {
    this.RC_DEDUP_TTL_MS = 250;
  }
  setFirewallStatus(status) {
    this.firewallStatus = status;
  }
  getBeaconStatus() {
    return this.beacon ? this.beacon.getStatus() : null;
  }
  updateBeaconConfig(patch) {
    if (!this.beacon) return null;
    const nextStatus = this.beacon.updateConfig(patch);
    this.broadcastSseEvent("snapshot", this.getStatusSnapshot());
    return nextStatus;
  }
  setActiveContext(context) {
    const nextCampusId = context.campusId !== void 0 && !isPlaceholderCampusId(context.campusId) ? context.campusId : this.activeSeatContext?.campusId ?? context.campusId;
    this.activeSeatContext = {
      ...this.activeSeatContext ?? {},
      ...nextCampusId !== void 0 ? { campusId: nextCampusId } : {},
      ...context.classId !== void 0 ? { classId: context.classId } : {},
      ...context.className !== void 0 ? { className: context.className } : {},
      ...context.sessionId !== void 0 ? { sessionId: context.sessionId } : {}
    };
    const updatedSessions = this.registry.applyDefaultCampusToUnassigned(
      this.activeSeatContext.campusId,
      this.activeSeatContext.classId,
      this.activeSeatContext.sessionId
    );
    for (const updated of updatedSessions) {
      this.busBridge.emitClientPresence(updated, updated.status, "CAMPUS_SOFT_SYNCED");
      this.broadcastSseEvent("presence", {
        clientId: updated.clientId,
        machineName: updated.machineName,
        ipAddress: updated.ipAddress,
        campusId: updated.campusId,
        classId: updated.classId,
        sessionId: updated.sessionId,
        status: updated.status,
        reason: "CAMPUS_SOFT_SYNCED",
        session: { ...updated }
      });
      if (updated.status === "online" && this.activeSeatContext?.classId && this.hasSocket(updated.clientId)) {
        this.lastSentDisplaySyncByClientId.delete(updated.clientId);
        this.replayCachedSeatDisplaySync(updated);
      }
    }
  }
  reassignClientCampus(clientId, campusId, classId) {
    const updated = this.registry.setSessionCampus(clientId, campusId, classId);
    if (!updated) return null;
    this.busBridge.emitClientPresence(updated, updated.status, "CAMPUS_REASSIGNED");
    this.broadcastSseEvent("presence", {
      clientId: updated.clientId,
      machineName: updated.machineName,
      ipAddress: updated.ipAddress,
      campusId: updated.campusId,
      status: updated.status,
      reason: "CAMPUS_REASSIGNED",
      session: { ...updated }
    });
    return updated;
  }
  getEndpointUrl() {
    return `ws://${this.host}:${this.port}${this.wsPath}`;
  }
  isAuthorized(req) {
    if (!this.authToken) return true;
    const provided = extractToken(req);
    if (!provided) return false;
    return timingSafeTokenMatch(provided, this.authToken);
  }
  printLog(level, direction, summary, meta) {
    const entry = this.monitor.record({
      level,
      direction,
      clientId: meta?.clientId,
      machineName: meta?.machineName,
      ipAddress: meta?.ipAddress,
      type: meta?.type ?? direction,
      summary
    });
    if (!this.logToConsole) return;
    const counters = this.monitor.getCounters();
    const online = this.registry.getOnlineCount();
    const cid = meta?.clientId ?? "-";
    const mname = meta?.machineName ?? "-";
    const ip = meta?.ipAddress ?? "-";
    const tag = direction.toUpperCase().padEnd(5, " ");
    const line = `[LAN-Bridge] ${entry.timestamp} | ${tag} | online=${online} in=${counters.packetsIn} out=${counters.packetsOut} | clientId=${cid} machineName=${mname} ip=${ip} | ${summary}`;
    if (level === "error") {
      console.error(line);
    } else if (level === "warn") {
      console.warn(line);
    } else {
      console.info(line);
    }
  }
  handleAlert(alert) {
    this.recentAlerts = [alert, ...this.recentAlerts].slice(0, 60);
    this.printLog(
      alert.severity === "warning" ? "warn" : "error",
      "alert",
      `${alert.alertType}: ${alert.message}`,
      {
        clientId: alert.clientId,
        machineName: alert.machineName,
        ipAddress: alert.ipAddress,
        type: alert.alertType
      }
    );
    this.broadcastSseEvent("alert", alert);
  }
  broadcastSseEvent(eventName, data) {
    if (this.sseClients.size === 0) return;
    const frame = `event: ${eventName}
data: ${JSON.stringify(data)}

`;
    for (const res of this.sseClients) {
      if (res.writableEnded || res.destroyed) {
        this.sseClients.delete(res);
        continue;
      }
      try {
        res.write(frame);
      } catch {
        this.sseClients.delete(res);
      }
    }
  }
  recordAndBroadcastDebugPacket(entry) {
    this.recentDebugPackets = [...this.recentDebugPackets, entry].slice(-200);
    this.broadcastDebugPacket(entry);
  }
  broadcastDebugPacket(entry) {
    if (this.debugSseClients.size === 0) return;
    const frame = `event: packet_log
data: ${JSON.stringify(entry)}

`;
    for (const res of this.debugSseClients) {
      if (res.writableEnded || res.destroyed) {
        this.debugSseClients.delete(res);
        continue;
      }
      try {
        res.write(frame);
      } catch {
        this.debugSseClients.delete(res);
      }
    }
  }
  /** Gắn kết nối SSE đẩy sự kiện LAN Bridge thời gian thực tới giao diện trình duyệt. */
  attachSseStream(req, res) {
    let debugEnabled = false;
    try {
      const parsed = new URL2(req.url ?? "/", `http://${req.headers.host ?? "127.0.0.1"}`);
      const dbg = parsed.searchParams.get("debug") ?? parsed.searchParams.get("debugConsole");
      debugEnabled = dbg === "1" || dbg === "true";
    } catch {
      debugEnabled = false;
    }
    res.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no"
    });
    res.write(`event: snapshot
data: ${JSON.stringify(this.getStatusSnapshot())}

`);
    this.sseClients.add(res);
    if (debugEnabled) {
      this.debugSseClients.add(res);
      for (const entry of this.recentDebugPackets) {
        try {
          res.write(`event: packet_log
data: ${JSON.stringify(entry)}

`);
        } catch {
          break;
        }
      }
    }
    const keepAlive = setInterval(() => {
      if (res.writableEnded || res.destroyed) {
        clearInterval(keepAlive);
        this.sseClients.delete(res);
        this.debugSseClients.delete(res);
        return;
      }
      try {
        res.write(": ping\n\n");
      } catch {
        clearInterval(keepAlive);
        this.sseClients.delete(res);
        this.debugSseClients.delete(res);
      }
    }, 15e3);
    const cleanup = () => {
      clearInterval(keepAlive);
      this.sseClients.delete(res);
      this.debugSseClients.delete(res);
    };
    req.on("close", cleanup);
    res.on("close", cleanup);
  }
  async start() {
    if (this.running) return;
    this.httpServer = http.createServer((req, res) => {
      void this.handleHttpRequest(req, res);
    });
    this.wss = new WebSocketServer({
      noServer: true,
      maxPayload: this.maxPayloadBytes
    });
    this.viewerWss = new WebSocketServer({
      noServer: true,
      maxPayload: this.maxPayloadBytes
    });
    this.viewerWss.on("connection", (viewerWs, req) => {
      this.handleViewerConnection(viewerWs, req);
    });
    this.httpServer.on("upgrade", (req, socket, head) => {
      const ipAddress = normalizeIp(req.socket.remoteAddress);
      let pathname = "/";
      try {
        pathname = new URL2(req.url ?? "/", "http://localhost").pathname;
      } catch {
        this.printLog("warn", "sys", "Handshake th\u1EA5t b\u1EA1i: URL n\xE2ng c\u1EA5p kh\xF4ng h\u1EE3p l\u1EC7 (HTTP 400)", {
          ipAddress,
          type: "ws.handshake_error"
        });
        socket.write("HTTP/1.1 400 Bad Request\r\n\r\n");
        socket.destroy();
        return;
      }
      if (pathname !== this.wsPath) {
        pathname = normalizeWsPath(pathname);
      }
      if (pathname === "/ws-viewer") {
        if (!this.isAuthorized(req)) {
          socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
          socket.destroy();
          return;
        }
        this.viewerWss?.handleUpgrade(req, socket, head, (viewerWs) => {
          this.viewerWss?.emit("connection", viewerWs, req);
        });
        return;
      }
      const isCanonicalPath = pathname === this.wsPath;
      const isLegacyPath = !isCanonicalPath && this.legacyWsPaths.has(pathname);
      if (!isCanonicalPath && !isLegacyPath) {
        const accepted = [this.wsPath, ...this.legacyWsPaths].join(", ");
        this.printLog(
          "warn",
          "sys",
          `Handshake th\u1EA5t b\u1EA1i: sai \u0111\u01B0\u1EDDng d\u1EABn "${pathname}" (ch\u1EA5p nh\u1EADn: ${accepted}, HTTP 404)`,
          { ipAddress, type: "ws.handshake_error" }
        );
        socket.write("HTTP/1.1 404 Not Found\r\n\r\n");
        socket.destroy();
        return;
      }
      if (isLegacyPath) {
        this.printLog(
          "warn",
          "sys",
          `C\u1EA3nh b\xE1o t\u01B0\u01A1ng th\xEDch ng\u01B0\u1EE3c: m\xE1y con k\u1EBFt n\u1ED1i b\u1EB1ng \u0111\u01B0\u1EDDng d\u1EABn c\u0169 "${pathname}" \u2014 khuy\u1EBFn ngh\u1ECB \u0111\u1ED5i sang "${this.wsPath}"`,
          { ipAddress, type: "ws.legacy_path" }
        );
      }
      if (!this.isAuthorized(req)) {
        this.printLog(
          "warn",
          "sys",
          "Handshake th\u1EA5t b\u1EA1i: thi\u1EBFu ho\u1EB7c sai LAN_BRIDGE_TOKEN (HTTP 401)",
          { ipAddress, type: "ws.handshake_error" }
        );
        socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
        socket.destroy();
        return;
      }
      socket.on("error", (err) => {
        this.printLog("error", "sys", `L\u1ED7i socket khi handshake: ${err.message}`, {
          ipAddress,
          type: "ws.handshake_error"
        });
      });
      this.wss?.handleUpgrade(req, socket, head, (ws) => {
        this.wss?.emit("connection", ws, req);
      });
    });
    this.wss.on("wsClientError", (err, socket) => {
      const ipAddress = normalizeIp(
        socket.remoteAddress
      );
      this.printLog("warn", "sys", `L\u1ED7i handshake WebSocket: ${err.message}`, {
        ipAddress,
        type: "ws.handshake_error"
      });
    });
    this.wss.on("connection", (ws, req) => {
      this.handleConnection(ws, req);
    });
    this.busBridge.attach();
    this.heartbeatTimer = setInterval(() => {
      this.runHeartbeatSweep();
    }, this.registry.heartbeatIntervalMs);
    await new Promise((resolve, reject) => {
      const onListenError = (err) => {
        if (err.code === "EADDRINUSE") {
          this.printLog(
            "error",
            "sys",
            `C\u1ED5ng ${this.host}:${this.port} \u0111ang b\u1ECB chi\u1EBFm (EADDRINUSE) \u2014 c\xF3 ti\u1EBFn tr\xECnh LAN-Bridge/Node kh\xE1c \u0111ang ch\u1EA1y ch\u1ED3ng! H\xE3y t\u1EAFt ti\u1EBFn tr\xECnh c\u0169 tr\u01B0\u1EDBc khi kh\u1EDFi \u0111\u1ED9ng l\u1EA1i.`,
            { type: "server.eaddrinuse" }
          );
        }
        reject(err);
      };
      this.httpServer?.once("error", onListenError);
      this.httpServer?.listen(this.port, this.host, () => {
        this.httpServer?.removeListener("error", onListenError);
        resolve();
      });
    });
    if (this.beacon) {
      try {
        await this.beacon.start();
      } catch (err) {
        this.printLog(
          "warn",
          "sys",
          `Kh\xF4ng th\u1EC3 kh\u1EDFi \u0111\u1ED9ng UDP LAN Beacon: ${err instanceof Error ? err.message : "unknown"}`
        );
      }
    }
    this.running = true;
    const legacyNote = this.legacyWsPaths.size > 0 ? `, legacy=[${Array.from(this.legacyWsPaths).join(", ")}]` : "";
    if (this.host === "127.0.0.1" || this.host === "localhost") {
      this.printLog(
        "warn",
        "sys",
        `LAN Bridge \u0111ang l\u1EAFng nghe tr\xEAn ${this.host}:${this.port} \u2014 m\xE1y con LAN kh\xE1c PC s\u1EBD kh\xF4ng k\u1EBFt n\u1ED1i \u0111\u01B0\u1EE3c; khuy\u1EBFn ngh\u1ECB d\xF9ng 0.0.0.0:${this.port}.`
      );
    }
    const beaconCandidates = this.beacon?.getStatus().candidates ?? [];
    const lanUrlsNote = beaconCandidates.length > 0 ? `, lanUrls=[${beaconCandidates.map((c) => `ws://${c.address}:${this.port}${this.wsPath}`).join(", ")}]` : "";
    this.printLog(
      "info",
      "sys",
      `\u0110\xE3 m\u1EDF LAN WebSocket Bridge t\u1EA1i ${this.getEndpointUrl()} (heartbeat=${this.registry.heartbeatIntervalMs}ms, timeout=${this.registry.offlineTimeoutMs}ms, beacon=${this.beacon ? "ON" : "OFF"}, auth=${this.authToken ? "TOKEN" : "OFF"}${legacyNote}${lanUrlsNote})`
    );
  }
  async stop() {
    if (!this.running && !this.httpServer) return;
    this.running = false;
    if (this.beacon) {
      await this.beacon.stop();
    }
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    this.busBridge.detach();
    for (const [key, socket] of this.socketsByClientId.entries()) {
      this.closeSocketGracefully(
        socket,
        1001,
        "LAN Bridge shutting down",
        "server_shutdown",
        this.clientIdBySocket.get(socket) ?? key
      );
    }
    this.socketsByClientId.clear();
    for (const viewerSet of this.viewerSocketsByClientId.values()) {
      for (const viewerWs of viewerSet) {
        try {
          viewerWs.close(1001, "LAN Bridge shutting down");
        } catch {
        }
      }
    }
    this.viewerSocketsByClientId.clear();
    this.latestBinaryFrameByClientId.clear();
    this.latestScreenFrameByClientId.clear();
    this.dirtySinceLastFullByClientId.clear();
    this.lastKeyframeRequestAtByClientId.clear();
    this.clientLinkTelemetryByClientId.clear();
    this.outboundCmdSentAtByCorrKey.clear();
    for (const timer of this.pendingImeRestoreTimers.values()) {
      clearTimeout(timer);
    }
    this.pendingImeRestoreTimers.clear();
    this.activeImeDisabledClientIds.clear();
    await new Promise((resolve) => {
      if (!this.viewerWss) {
        resolve();
        return;
      }
      this.viewerWss.close(() => resolve());
    });
    this.viewerWss = null;
    await new Promise((resolve) => {
      if (!this.wss) {
        resolve();
        return;
      }
      this.wss.close(() => resolve());
    });
    this.wss = null;
    await new Promise((resolve) => {
      if (!this.httpServer) {
        resolve();
        return;
      }
      this.httpServer.close(() => resolve());
    });
    this.httpServer = null;
    this.printLog("info", "sys", "\u0110\xE3 d\u1EEBng LAN WebSocket Bridge an to\xE0n.");
  }
  normalizeClientKey(clientId) {
    return clientId.trim().toLowerCase();
  }
  getSocket(clientId) {
    const key = this.normalizeClientKey(clientId);
    if (!key) return void 0;
    return this.socketsByClientId.get(key);
  }
  hasSocket(clientId) {
    return Boolean(this.getSocket(clientId));
  }
  setSocket(clientId, ws) {
    const key = this.normalizeClientKey(clientId);
    if (!key) return;
    this.socketsByClientId.set(key, ws);
  }
  deleteSocket(clientId) {
    const key = this.normalizeClientKey(clientId);
    if (!key) return;
    this.socketsByClientId.delete(key);
  }
  closeSocketGracefully(ws, code, reason, initiator, clientId, machineName) {
    const diag = this.socketDiagMap.get(ws);
    if (diag) {
      if (diag.closeTimer) {
        clearTimeout(diag.closeTimer);
        diag.closeTimer = void 0;
      }
      diag.closeInitiator = initiator;
      diag.closeReason = reason;
      diag.closeCode = code;
    }
    if (ws.readyState === WebSocket2.CLOSED) return;
    try {
      if (ws.readyState === WebSocket2.OPEN || ws.readyState === WebSocket2.CONNECTING) {
        ws.close(code, reason);
      }
    } catch (err) {
      this.printLog(
        "warn",
        "sys",
        `L\u1ED7i g\u1EEDi Close handshake (connId=#${diag?.connId ?? "?"}, code=${code}): ${err instanceof Error ? err.message : "unknown"}`,
        {
          clientId,
          machineName,
          ipAddress: diag?.ipAddress,
          type: "ws.close_error"
        }
      );
    }
    const timer = setTimeout(() => {
      if (ws.readyState === WebSocket2.CLOSED) return;
      this.printLog(
        "warn",
        "sys",
        `Bu\u1ED9c \u0111\xF3ng socket treo sau 5000ms kh\xF4ng ph\u1EA3n h\u1ED3i Close handshake (connId=#${diag?.connId ?? "?"}, initiator=${initiator}, state=${ws.readyState})`,
        {
          clientId,
          machineName,
          ipAddress: diag?.ipAddress,
          type: "ws.close_timeout"
        }
      );
      try {
        ws.terminate();
      } catch {
      }
    }, 5e3);
    if (typeof timer.unref === "function") {
      timer.unref();
    }
    if (diag) {
      diag.closeTimer = timer;
    }
  }
  handleConnection(ws, req) {
    const ipAddress = normalizeIp(req.socket.remoteAddress);
    const connId = ++this.nextConnId;
    this.socketIpMap.set(ws, ipAddress);
    this.socketDiagMap.set(ws, {
      connId,
      connectedAtMs: Date.now(),
      ipAddress
    });
    this.printLog("info", "sys", `K\u1EBFt n\u1ED1i WebSocket m\u1EDBi (connId=#${connId}), ch\u1EDD client.register`, {
      ipAddress,
      type: "ws.open"
    });
    ws.on("message", (data, isBinary) => {
      const bytes = rawDataToUint8Array(data);
      if (isBinary) {
        const rawBuf = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        if (looksLikeJsonText(rawBuf)) {
          this.handleIncomingFrame(ws, bytes, ipAddress);
          return;
        }
        const binaryFrame = extractBinaryScreenFrame(bytes);
        const registeredClientId = this.clientIdBySocket.get(ws);
        const registeredSession = registeredClientId ? this.registry.get(registeredClientId) : void 0;
        if (binaryFrame && registeredSession) {
          try {
            this.registry.upsertOnMessage({
              clientId: registeredSession.clientId,
              ipAddress: registeredSession.ipAddress || ipAddress,
              machineName: registeredSession.machineName,
              isHeartbeat: true
            });
            const nowIso = (/* @__PURE__ */ new Date()).toISOString();
            if (binaryFrame.kind === "dirty_tiles") {
              this.processDirtyTilesFrame(
                registeredSession,
                binaryFrame.meta,
                binaryFrame.tiles,
                nowIso,
                binaryFrame.totalBytes
              );
            } else {
              const viewerSubscribers = this.viewerSocketsByClientId.get(
                registeredSession.clientId.trim().toLowerCase()
              );
              const hasViewerSubscribers = Boolean(
                viewerSubscribers && viewerSubscribers.size > 0
              );
              const metaPayload = {
                ...binaryFrame.meta ?? {},
                ...hasViewerSubscribers ? {} : {
                  imageData: `data:${binaryFrame.mimeType};base64,${binaryFrame.imageBuffer.toString("base64")}`
                },
                mimeType: binaryFrame.mimeType,
                byteLength: binaryFrame.imageBuffer.length
              };
              this.processScreenFrame(
                registeredSession,
                metaPayload,
                nowIso,
                binaryFrame.imageBuffer.length,
                void 0,
                binaryFrame.imageBuffer
              );
            }
          } catch (err) {
            console.error("[LAN-Bridge] L\u1ED7i x\u1EED l\xFD screen.frame (binary):", err);
          }
          return;
        }
        this.sendProtocolError(
          ws,
          "BINARY_NOT_SUPPORTED",
          "LAN Bridge ch\u1EC9 h\u1ED7 tr\u1EE3 khung v\u0103n b\u1EA3n JSON UTF-8 ho\u1EB7c binary \u1EA3nh (JPEG/PNG/WebP) sau khi client.register.",
          "G\u1EEDi WebSocketMessageType.Text v\u1EDBi chu\u1ED7i JSON UTF-8 (ho\u1EB7c binary \u1EA3nh sau khi \u0111\u0103ng k\xFD)."
        );
        this.monitor.recordDropped({
          ipAddress,
          clientId: registeredClientId,
          errorCode: "BINARY_NOT_SUPPORTED",
          reason: "T\u1EEB ch\u1ED1i frame binary kh\xF4ng ph\u1EA3i JSON UTF-8 ho\u1EB7c \u1EA3nh h\u1EE3p l\u1EC7."
        });
        return;
      }
      this.handleIncomingFrame(ws, bytes, ipAddress);
    });
    ws.on("pong", (data) => {
      const pongClientId = this.clientIdBySocket.get(ws);
      if (!pongClientId) return;
      const nowMs = Date.now();
      const diag = this.socketDiagMap.get(ws);
      let sentAtMs = diag?.lastPingSentAtMs;
      if (Buffer.isBuffer(data) && data.length >= 8) {
        try {
          const decoded = data.readDoubleBE(0);
          if (Number.isFinite(decoded) && decoded > 0 && nowMs - decoded >= 0 && nowMs - decoded < 6e4) {
            sentAtMs = decoded;
          }
        } catch {
        }
      }
      if (typeof sentAtMs !== "number" || !Number.isFinite(sentAtMs)) return;
      const sampleRtt = Math.max(1, Math.round(nowMs - sentAtMs));
      if (sampleRtt > 6e4) return;
      const entry = this.getOrCreateClientLinkTelemetry(pongClientId);
      entry.agentRttMs = typeof entry.agentRttMs === "number" ? Math.max(1, Math.round(entry.agentRttMs * 0.35 + sampleRtt * 0.65)) : sampleRtt;
      entry.lastPongAtMs = nowMs;
      const key = this.normalizeClientKey(pongClientId);
      if (this.viewerSocketsByClientId.has(key)) {
        this.pushLinkMetricsToViewers(pongClientId);
      }
    });
    ws.on("close", (code, reasonBuf) => {
      const diag = this.socketDiagMap.get(ws);
      if (diag?.closeTimer) {
        clearTimeout(diag.closeTimer);
        diag.closeTimer = void 0;
      }
      const aliveMs = diag ? Math.max(0, Date.now() - diag.connectedAtMs) : -1;
      const initiator = diag?.closeInitiator ?? "client_or_network";
      const rawReason = reasonBuf.toString("utf8").trim();
      const reason = rawReason || diag?.closeReason || `WebSocket closed (code=${code})`;
      const clientId = this.clientIdBySocket.get(ws);
      const detail = `connId=#${diag?.connId ?? "?"} | code=${code} | initiator=${initiator} | aliveMs=${aliveMs} | lastIn=${diag?.lastInboundType ?? "none"} | lastOut=${diag?.lastOutboundType ?? "none"} | reason="${reason}"`;
      if (!clientId) {
        this.printLog("warn", "sys", `\u0110\xF3ng k\u1EBFt n\u1ED1i tr\u01B0\u1EDBc khi g\u1EEDi client.register (${detail})`, {
          ipAddress,
          type: "ws.close"
        });
        return;
      }
      const knownSession = this.registry.get(clientId);
      const currentSocket = this.getSocket(clientId);
      if (currentSocket !== ws) {
        this.printLog(
          "info",
          "sys",
          `\u0110\xF3ng socket c\u0169 (\u0111\xE3 thay th\u1EBF b\u1EDFi k\u1EBFt n\u1ED1i m\u1EDBi) (${detail})`,
          {
            clientId,
            machineName: knownSession?.machineName,
            ipAddress,
            type: "ws.close"
          }
        );
        return;
      }
      this.deleteSocket(clientId);
      this.latestBinaryFrameByClientId.delete(clientId);
      const clientKey = this.normalizeClientKey(clientId);
      this.clientLinkTelemetryByClientId.delete(clientKey);
      for (const corrKey of Array.from(this.outboundCmdSentAtByCorrKey.keys())) {
        if (corrKey.startsWith(`${clientKey}::`)) {
          this.outboundCmdSentAtByCorrKey.delete(corrKey);
        }
      }
      const offlineSession = this.registry.markOffline(clientId);
      const pendingImeTimer = this.pendingImeRestoreTimers.get(clientKey);
      if (pendingImeTimer) {
        clearTimeout(pendingImeTimer);
        this.pendingImeRestoreTimers.delete(clientKey);
      }
      this.activeImeDisabledClientIds.delete(clientKey);
      this.resetCursorStateForClient(clientId, "ws_close");
      if (offlineSession) {
        this.busBridge.emitClientPresence(offlineSession, "offline", reason);
        this.broadcastSseEvent("presence", {
          clientId: offlineSession.clientId,
          machineName: offlineSession.machineName,
          ipAddress: offlineSession.ipAddress,
          status: "offline",
          reason,
          session: { ...offlineSession }
        });
        this.printLog("warn", "sys", `Ng\u1EAFt k\u1EBFt n\u1ED1i WS (${detail})`, {
          clientId,
          machineName: offlineSession.machineName,
          ipAddress,
          type: "ws.close"
        });
      }
    });
    ws.on("error", (err) => {
      const diag = this.socketDiagMap.get(ws);
      const clientId = this.clientIdBySocket.get(ws);
      const knownSession = clientId ? this.registry.get(clientId) : void 0;
      const errCode = err.code ?? "unknown";
      const aliveMs = diag ? Math.max(0, Date.now() - diag.connectedAtMs) : -1;
      this.printLog(
        "error",
        "sys",
        `L\u1ED7i socket WS (connId=#${diag?.connId ?? "?"}, errCode=${errCode}, state=${ws.readyState}, aliveMs=${aliveMs}, lastIn=${diag?.lastInboundType ?? "none"}, lastOut=${diag?.lastOutboundType ?? "none"}): ${err.message}`,
        {
          clientId,
          machineName: knownSession?.machineName,
          ipAddress,
          type: "ws.error"
        }
      );
    });
  }
  handleIncomingFrame(ws, bytes, ipAddress) {
    const fallbackClientId = this.clientIdBySocket.get(ws);
    const parsed = parseAndValidateEnvelope(bytes, {
      fallbackClientIp: ipAddress,
      fallbackClientId
    });
    if (!parsed.ok) {
      const existingId = this.clientIdBySocket.get(ws);
      const existingSession = existingId ? this.registry.get(existingId) : void 0;
      const rejectedType = parsed.packetType ?? "unknown";
      this.monitor.recordDropped({
        ipAddress,
        clientId: existingId,
        errorCode: parsed.errorCode,
        reason: `[type=${rejectedType}] ${parsed.reason}`
      });
      this.printLog(
        "warn",
        "sys",
        `G\xF3i tin b\u1ECB t\u1EEB ch\u1ED1i (${parsed.errorCode}, type=${rejectedType}): ${parsed.reason}`,
        {
          clientId: existingId,
          machineName: existingSession?.machineName,
          ipAddress,
          type: `dropped:${parsed.errorCode}:${rejectedType}`
        }
      );
      this.sendProtocolError(ws, parsed.errorCode, parsed.reason, parsed.suggestedFix);
      return;
    }
    const envelope = parsed.envelope;
    const clientId = envelope.session.clientId;
    const reportedName = envelope.session.machineName ?? envelope.source.machineName;
    if (parsed.usedSourceClientIdFallback) {
      this.printLog(
        "warn",
        "sys",
        `\u0110\xE3 \u0111\u1ECDc d\u1EF1 ph\xF2ng clientId t\u1EEB source.clientId cho g\xF3i "${envelope.type}" (khuy\u1EBFn ngh\u1ECB g\u1EEDi trong session.clientId)`,
        {
          clientId,
          machineName: reportedName,
          ipAddress,
          type: envelope.type
        }
      );
    }
    const inboundDiag = this.socketDiagMap.get(ws);
    if (inboundDiag) {
      inboundDiag.lastInboundType = envelope.type;
      inboundDiag.lastInboundAtMs = Date.now();
    }
    const previousSocket = this.getSocket(clientId);
    if (previousSocket && previousSocket !== ws) {
      const prevDiag = this.socketDiagMap.get(previousSocket);
      const prevAliveMs = prevDiag ? Math.max(0, Date.now() - prevDiag.connectedAtMs) : -1;
      this.printLog(
        "warn",
        "sys",
        `Thay th\u1EBF socket tr\xF9ng clientId (oldConnId=#${prevDiag?.connId ?? "?"} [${prevDiag?.ipAddress ?? "?"}, state=${previousSocket.readyState}, aliveMs=${prevAliveMs}, lastIn=${prevDiag?.lastInboundType ?? "none"}, lastOut=${prevDiag?.lastOutboundType ?? "none"}] -> newConnId=#${inboundDiag?.connId ?? "?"} [${ipAddress}, msg=${envelope.type}])`,
        {
          clientId,
          machineName: reportedName,
          ipAddress,
          type: "ws.replace"
        }
      );
      this.closeSocketGracefully(
        previousSocket,
        1e3,
        "Replaced by newer connection with same clientId",
        "server_replace",
        clientId,
        reportedName
      );
    }
    this.setSocket(clientId, ws);
    this.clientIdBySocket.set(ws, clientId);
    const upsertResult = this.registry.upsertOnMessage({
      clientId,
      ipAddress: envelope.source.ip ?? ipAddress,
      machineName: reportedName,
      sessionId: envelope.session.sessionId,
      campusId: envelope.session.campusId,
      defaultCampusId: this.activeSeatContext?.campusId,
      classId: envelope.session.classId,
      defaultClassId: this.activeSeatContext?.classId,
      defaultSessionId: this.activeSeatContext?.sessionId,
      seatId: envelope.session.seatId,
      studentId: envelope.session.studentId,
      agentVersion: envelope.source.version,
      isHeartbeat: envelope.type === "client.heartbeat"
    });
    const session = upsertResult.session;
    if (session.campusId) envelope.session.campusId = session.campusId;
    if (session.classId) envelope.session.classId = session.classId;
    if (session.sessionId) envelope.session.sessionId = session.sessionId;
    if (upsertResult.machineNameChanged) {
      this.printLog(
        "info",
        "sys",
        `\u0110\u1ED5i t\xEAn m\xE1y kh\xF4ng ng\u1EAFt phi\xEAn: "${upsertResult.previousMachineName}" \u2192 "${session.machineName}" (clientId=${clientId})`,
        {
          clientId,
          machineName: session.machineName,
          ipAddress: session.ipAddress,
          type: "session.renamed"
        }
      );
    }
    if (upsertResult.ipChanged) {
      this.printLog(
        "info",
        "sys",
        `C\u1EADp nh\u1EADt IP DHCP m\xE1y con (gi\u1EEF nguy\xEAn \xE1nh x\u1EA1 theo clientId): ${upsertResult.previousIpAddress} \u2192 ${session.ipAddress}`,
        {
          clientId,
          machineName: session.machineName,
          ipAddress: session.ipAddress,
          type: "session.ip_changed"
        }
      );
    }
    if (envelope.type === "client.register") {
      this.registry.clearUnsupportedCommands(clientId);
      this.initialStreamFallbackTriedByClientId.delete(clientId);
      if (typeof envelope.payload.uiMode === "string") {
        const normalized = normalizeUiMode(envelope.payload.uiMode, session.uiMode);
        if (normalized !== session.uiMode) {
          const updated = this.registry.updateUiPrefs(clientId, { uiMode: normalized });
          if (updated) {
            session.uiMode = updated.uiMode;
          }
        }
      }
      const rawCaps = envelope.payload.supportedCommands ?? envelope.payload.capabilities ?? envelope.payload.commands;
      const capList = [];
      if (Array.isArray(rawCaps)) {
        for (const item of rawCaps) {
          if (typeof item === "string" && item.trim()) capList.push(item.trim());
        }
      } else if (isPlainObject(rawCaps)) {
        for (const [key, val] of Object.entries(rawCaps)) {
          if (val === true && key.trim()) capList.push(key.trim());
        }
      }
      if (capList.length > 0) {
        this.registry.updateSupportedCommands(clientId, capList);
      }
    }
    if (upsertResult.isNew || upsertResult.reconnected || upsertResult.machineNameChanged || upsertResult.ipChanged) {
      const presenceReason = upsertResult.reconnected ? "RECONNECTED" : upsertResult.ipChanged ? "IP_CHANGED" : upsertResult.machineNameChanged ? "RENAMED" : "REGISTERED";
      this.busBridge.emitClientPresence(session, "online", presenceReason);
      this.broadcastSseEvent("presence", {
        clientId: session.clientId,
        machineName: session.machineName,
        ipAddress: session.ipAddress,
        status: "online",
        reason: presenceReason,
        session: { ...session }
      });
    }
    if (envelope.type === "client.ui_prefs_updated") {
      const updated = this.registry.updateUiPrefs(clientId, envelope.payload);
      if (updated) {
        this.busBridge.emitClientUiStateChanged(updated, "client.ui_prefs_updated");
        this.broadcastSseEvent("ui_state", {
          clientId: updated.clientId,
          machineName: updated.machineName,
          uiMode: updated.uiMode,
          hiddenByAgent: updated.hiddenByAgent,
          trigger: "client.ui_prefs_updated",
          session: { ...updated }
        });
      }
    }
    if (envelope.type === "agent.hide_requested") {
      const reason = typeof envelope.payload.reason === "string" && envelope.payload.reason.trim() ? envelope.payload.reason.trim() : "H\u1ECDc sinh t\u1EA1m \u1EA9n giao di\u1EC7n m\xE1y con";
      const updated = this.registry.markAgentHidden(clientId, reason);
      if (updated) {
        this.busBridge.emitClientUiStateChanged(updated, "agent.hide_requested", reason);
        this.broadcastSseEvent("ui_state", {
          clientId: updated.clientId,
          machineName: updated.machineName,
          uiMode: updated.uiMode,
          hiddenByAgent: updated.hiddenByAgent,
          trigger: "agent.hide_requested",
          reason,
          session: { ...updated }
        });
      }
      this.printLog("info", "sys", `M\xE1y con y\xEAu c\u1EA7u \u1EA9n giao di\u1EC7n (uiMode=hidden): ${reason}`, {
        clientId,
        machineName: session.machineName,
        ipAddress: session.ipAddress,
        type: "agent.hide_requested"
      });
    }
    if (envelope.type === "screen.frame") {
      try {
        this.processScreenFrame(
          session,
          envelope.payload,
          envelope.timestamp,
          void 0,
          envelope
        );
      } catch (err) {
        console.error("[LAN-Bridge] L\u1ED7i x\u1EED l\xFD screen.frame:", err);
      }
      return;
    }
    if (envelope.type === "cursor.state") {
      try {
        this.processCursorState(session, envelope.payload, envelope.timestamp);
      } catch (err) {
        console.error("[LAN-Bridge] L\u1ED7i x\u1EED l\xFD cursor.state:", err);
      }
      return;
    }
    this.printLog("info", "in", `${envelope.type} (clientId=${clientId})`, {
      clientId,
      machineName: session.machineName,
      ipAddress: session.ipAddress,
      type: envelope.type
    });
    let activeHelpId;
    if (envelope.type === "help.requested") {
      const readStr = (v) => typeof v === "string" && v.trim().length > 0 ? v.trim() : void 0;
      activeHelpId = readStr(envelope.payload.helpId) ?? readStr(envelope.payload.requestId) ?? readStr(envelope.requestId) ?? readStr(envelope.correlationId) ?? generateMessageId("help");
      const reason = readStr(envelope.payload.reason) ?? readStr(envelope.payload.message) ?? "H\u1ECDc sinh y\xEAu c\u1EA7u h\u1ED7 tr\u1EE3.";
      const readRealSessionId = (v) => {
        const s = readStr(v);
        return s && s !== "default" ? s : void 0;
      };
      const helpSessionId = readRealSessionId(envelope.session.sessionId) ?? readRealSessionId(envelope.payload.sessionId) ?? readRealSessionId(session.sessionId) ?? "default";
      const helpClassId = readStr(envelope.session.classId) ?? readStr(envelope.payload.classId) ?? readStr(session.classId);
      this.pendingHelpResolutionsByClientId.delete(clientId);
      this.resolvedHelpClientIds.delete(clientId);
      this.openHelpByClientId.set(clientId, {
        helpId: activeHelpId,
        clientId,
        sessionId: helpSessionId,
        ...helpClassId ? { classId: helpClassId } : {},
        reason,
        requestedAt: envelope.timestamp
      });
      envelope.requestId = activeHelpId;
      envelope.correlationId = activeHelpId;
      envelope.session.sessionId = helpSessionId;
      if (helpClassId) envelope.session.classId = helpClassId;
      envelope.payload.helpId = activeHelpId;
      envelope.payload.requestId = activeHelpId;
      envelope.payload.sessionId = helpSessionId;
      if (helpClassId) envelope.payload.classId = helpClassId;
    }
    if (envelope.type === "command.ack") {
      const readAckIdStr = (v) => typeof v === "string" && v.trim().length > 0 ? v.trim() : void 0;
      const rttAckCorrId = readAckIdStr(envelope.requestId) ?? readAckIdStr(envelope.correlationId) ?? readAckIdStr(envelope.payload.requestId) ?? readAckIdStr(envelope.payload.commandId);
      if (rttAckCorrId) {
        const corrKey = `${this.normalizeClientKey(clientId)}::${rttAckCorrId}`;
        const sentAtMs = this.outboundCmdSentAtByCorrKey.get(corrKey);
        if (typeof sentAtMs === "number") {
          this.outboundCmdSentAtByCorrKey.delete(corrKey);
          const nowAckMs = Date.now();
          const ackSample = Math.max(1, Math.round(nowAckMs - sentAtMs));
          if (ackSample <= 3e4) {
            const entry = this.getOrCreateClientLinkTelemetry(clientId);
            entry.ackRttMs = typeof entry.ackRttMs === "number" ? Math.max(1, Math.round(entry.ackRttMs * 0.4 + ackSample * 0.6)) : ackSample;
            entry.lastAckAtMs = nowAckMs;
            if (this.viewerSocketsByClientId.has(this.normalizeClientKey(clientId))) {
              this.pushLinkMetricsToViewers(clientId);
            }
          }
        }
      }
      if (isCommandAckError(envelope.payload)) {
        const errCode = typeof envelope.payload.errorCode === "string" ? envelope.payload.errorCode.trim().toUpperCase() : "";
        if (errCode === "UNSUPPORTED_COMMAND") {
          const failedCmd = typeof envelope.payload.failedCommand === "string" && envelope.payload.failedCommand.trim() || typeof envelope.payload.commandType === "string" && envelope.payload.commandType.trim() || typeof envelope.payload.command === "string" && envelope.payload.command.trim() || "";
          if (failedCmd) {
            const updatedSession = this.registry.markUnsupportedCommand(clientId, failedCmd);
            if (updatedSession) {
              this.broadcastSseEvent("presence", {
                clientId: updatedSession.clientId,
                machineName: updatedSession.machineName,
                ipAddress: updatedSession.ipAddress,
                status: updatedSession.status,
                reason: "CAPABILITIES_UPDATED",
                session: { ...updatedSession }
              });
            }
          }
          const ackCorr = typeof envelope.requestId === "string" && envelope.requestId.trim() || typeof envelope.correlationId === "string" && envelope.correlationId.trim() || typeof envelope.payload.requestId === "string" && envelope.payload.requestId.trim() || "";
          if (ackCorr.startsWith("stream_init_")) {
            const tried = this.initialStreamFallbackTriedByClientId.get(clientId) ?? /* @__PURE__ */ new Set();
            if (failedCmd) tried.add(failedCmd);
            const nextCmd = CAPTURE_COMPAT_COMMANDS.find(
              (c) => !tried.has(c) && !(session.unsupportedCommands ?? []).includes(c)
            );
            if (nextCmd) {
              tried.add(nextCmd);
              this.initialStreamFallbackTriedByClientId.set(clientId, tried);
              this.sendInitialStreamConfig(session, ackCorr, nextCmd);
            }
          }
        }
      }
      const pendingHelp = this.pendingHelpResolutionsByClientId.get(clientId);
      if (pendingHelp) {
        const readStr = (v) => typeof v === "string" && v.trim().length > 0 ? v.trim() : void 0;
        const ackReqId = readStr(envelope.requestId) ?? readStr(envelope.correlationId) ?? readStr(envelope.payload.requestId) ?? readStr(envelope.payload.commandId) ?? readStr(envelope.payload.helpId);
        if (ackReqId && ackReqId === pendingHelp.helpId) {
          this.pendingHelpResolutionsByClientId.delete(clientId);
          if (isCommandAckError(envelope.payload)) {
            this.printLog(
              "warn",
              "sys",
              `ACK l\u1ED7i cho help.resolved (helpId=${pendingHelp.helpId}) \u2014 kh\xF4ng t\u1EF1 b\u1EADt l\u1EA1i c\u1EA7u c\u1EE9u`,
              {
                clientId,
                machineName: session.machineName,
                ipAddress: session.ipAddress,
                type: "help.resolved.ack_error"
              }
            );
          } else {
            this.printLog(
              "info",
              "sys",
              `\u0110\xE3 x\xE1c nh\u1EADn ACK help.resolved (helpId=${pendingHelp.helpId})`,
              {
                clientId,
                machineName: session.machineName,
                ipAddress: session.ipAddress,
                type: "help.resolved.ack_ok"
              }
            );
          }
        }
      }
    }
    {
      const readStr = (v) => typeof v === "string" && v.trim().length > 0 ? v.trim() : void 0;
      const rxReqId = activeHelpId ?? readStr(envelope.requestId) ?? readStr(envelope.payload.requestId) ?? readStr(envelope.payload.commandId) ?? readStr(envelope.payload.helpId) ?? readStr(envelope.correlationId);
      let ackStatus = "none";
      let ackDetail;
      if (envelope.type === "command.ack") {
        if (isCommandAckError(envelope.payload)) {
          ackStatus = "ack_error";
          ackDetail = readStr(envelope.payload.reason) ?? readStr(envelope.payload.detail) ?? readStr(envelope.payload.errorCode) ?? "ACK l\u1ED7i";
        } else {
          ackStatus = "ack_ok";
          ackDetail = readStr(envelope.payload.ackFor) ?? "OK";
        }
      }
      this.recordAndBroadcastDebugPacket({
        id: generateMessageId("rx"),
        timestamp: envelope.timestamp,
        direction: "RX",
        clientId: session.clientId,
        machineName: session.machineName,
        type: envelope.type,
        messageId: envelope.messageId,
        ...rxReqId ? { requestId: rxReqId } : {},
        ...envelope.correlationId ? { correlationId: envelope.correlationId } : {},
        ackStatus,
        ...ackDetail ? { ackDetail } : {},
        payload: envelope.payload,
        envelope
      });
    }
    const reasonText = typeof envelope.payload.reason === "string" ? envelope.payload.reason.toLowerCase() : "";
    const detailText = typeof envelope.payload.detail === "string" ? envelope.payload.detail.toLowerCase() : "";
    const isBenignHeartbeatAckMissing = envelope.type === "command.ack" && (envelope.payload.ackFor === "heartbeat.ack" || envelope.payload.commandType === "heartbeat.ack" || envelope.payload.command === "heartbeat.ack" || envelope.payload.messageType === "heartbeat.ack" || envelope.payload.type === "heartbeat.ack" || reasonText.includes("heartbeat.ack") || detailText.includes("heartbeat.ack"));
    if (!isBenignHeartbeatAckMissing) {
      const alert = this.busBridge.forwardUplinkToBus(envelope, session);
      if (alert && (alert.alertType === "command.ack.error" || alert.alertType === "agent.runtime_error")) {
        this.registry.recordClientError(clientId, {
          errorCode: alert.errorCode,
          reason: alert.reason ?? alert.message,
          suggestedFix: alert.suggestedFix
        });
      }
      if (envelope.type !== "client.heartbeat") {
        const effectiveRequestId = activeHelpId ?? envelope.requestId ?? envelope.correlationId ?? (typeof envelope.payload.requestId === "string" ? envelope.payload.requestId : void 0);
        this.broadcastSseEvent("uplink", {
          type: envelope.type,
          messageId: envelope.messageId,
          timestamp: envelope.timestamp,
          correlationId: effectiveRequestId ?? envelope.correlationId,
          ...effectiveRequestId ? { requestId: effectiveRequestId } : {},
          ...activeHelpId ? { helpId: activeHelpId } : {},
          clientId: session.clientId,
          machineName: session.machineName,
          ipAddress: session.ipAddress,
          session: envelope.session,
          source: envelope.source,
          data: envelope.payload
        });
      }
    }
    if ((upsertResult.reconnected || envelope.type === "client.register") && this.pendingHelpResolutionsByClientId.has(clientId)) {
      this.resendPendingHelpResolution(clientId, session);
    }
    if (envelope.type === "client.heartbeat") {
      const clientRequestedAck = envelope.payload.expectAck === true || envelope.payload.requireAck === true || envelope.payload.requestAck === true;
      const shouldSendHeartbeatAck = this.heartbeatAckMode === "always" || this.heartbeatAckMode === "on_request" && clientRequestedAck;
      if (shouldSendHeartbeatAck) {
        const ack = createEnvelope({
          type: "heartbeat.ack",
          correlationId: envelope.messageId,
          session: {
            clientId: session.clientId,
            sessionId: session.sessionId,
            machineName: session.machineName
          },
          payload: {
            status: "ok",
            serverTime: (/* @__PURE__ */ new Date()).toISOString()
          }
        });
        this.sendEnvelopeToClient(session.clientId, ack);
      }
      return;
    }
    if (envelope.type === "client.register" || envelope.type === "agent.hide_requested") {
      const ack = createEnvelope({
        type: "command.ack",
        correlationId: envelope.messageId,
        session: {
          clientId: session.clientId,
          sessionId: session.sessionId,
          machineName: session.machineName,
          campusId: session.campusId,
          classId: session.classId
        },
        payload: {
          status: "ok",
          ackFor: envelope.type,
          uiMode: session.uiMode,
          recallable: true,
          serverTime: (/* @__PURE__ */ new Date()).toISOString(),
          heartbeatIntervalMs: this.registry.heartbeatIntervalMs,
          offlineTimeoutMs: this.registry.offlineTimeoutMs
        }
      });
      this.sendEnvelopeToClient(session.clientId, ack);
      if (envelope.type === "agent.hide_requested") {
        const hasOpenHelp = this.openHelpByClientId.has(session.clientId);
        const alreadyResolved = !hasOpenHelp && this.resolvedHelpClientIds.has(session.clientId);
        const syncEnv = createEnvelope({
          type: "display.sync",
          correlationId: envelope.messageId,
          session: {
            clientId: session.clientId,
            sessionId: session.sessionId,
            machineName: session.machineName,
            campusId: session.campusId,
            classId: session.classId
          },
          payload: {
            uiMode: "hidden",
            lockState: "unlocked",
            noticeText: "",
            unreadFilesCount: 0,
            ...alreadyResolved ? { hasPendingHelp: false, helpResolved: true } : {}
          }
        });
        this.sendEnvelopeToClient(session.clientId, syncEnv);
      }
      if (envelope.type === "client.register") {
        this.lastSentDisplaySyncByClientId.delete(session.clientId);
        this.replayCachedSeatDisplaySync(session, envelope.messageId);
        this.sendInitialStreamConfig(session, `stream_init_${envelope.messageId}`);
      }
    } else if (upsertResult.reconnected || upsertResult.ipChanged) {
      this.lastSentDisplaySyncByClientId.delete(session.clientId);
      this.replayCachedSeatDisplaySync(session, envelope.messageId);
      if (upsertResult.reconnected) {
        this.sendInitialStreamConfig(session, `stream_init_${envelope.messageId}`);
      }
    }
  }
  buildViewerBinaryPacket(meta, payloadBuffer) {
    const headerBuf = Buffer.from(JSON.stringify(meta), "utf8");
    const out = Buffer.allocUnsafe(4 + headerBuf.length + payloadBuffer.length);
    out.writeUInt32BE(headerBuf.length, 0);
    headerBuf.copy(out, 4);
    payloadBuffer.copy(out, 4 + headerBuf.length);
    return out;
  }
  requestKeyframeFromClient(clientId, reason = "keyframe_sync") {
    const cleanCid = clientId.trim();
    if (!cleanCid) return false;
    const key = cleanCid.toLowerCase();
    const nowMs = Date.now();
    const prevReqAt = this.lastKeyframeRequestAtByClientId.get(key) ?? 0;
    if (nowMs - prevReqAt < 400) {
      return false;
    }
    this.lastKeyframeRequestAtByClientId.set(key, nowMs);
    const session = this.registry.get(cleanCid);
    if (!session || session.status !== "online" || !this.hasSocket(session.clientId)) {
      return false;
    }
    const compatCmd = this.registry.resolveCaptureCommand(session.clientId, "capture.config");
    const reqId = `keyframe_${nowMs.toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const basePayload = {
      commandId: reqId,
      requestId: reqId,
      correlationId: reqId,
      clientId: session.clientId,
      mode: "remote_control",
      paused: false,
      priority: "focused",
      forceKeyframe: true,
      keyframe: true,
      fullFrame: true,
      targetClientIds: [session.clientId],
      scope: "selected",
      reason: `Keyframe sync (${reason})`
    };
    const isDispatch = compatCmd === "set_stream_quality";
    const env = createEnvelope({
      type: isDispatch ? "command.dispatch" : compatCmd,
      correlationId: reqId,
      requestId: reqId,
      session: {
        clientId: session.clientId,
        sessionId: session.sessionId,
        campusId: session.campusId,
        classId: session.classId,
        machineName: session.machineName
      },
      payload: isDispatch ? {
        ...basePayload,
        command: "machine_control_command",
        action: "set_stream_quality",
        commandType: "set_stream_quality"
      } : basePayload
    });
    const ok = this.sendEnvelopeToClient(session.clientId, env);
    if (ok && this.logToConsole) {
      console.info(
        `[LAN-Bridge] TX keyframe.request | clientId=${session.clientId} | reason=${reason} | cmd=${compatCmd}`
      );
    }
    return ok;
  }
  getOrCreateViewerSendState(viewerWs) {
    let state = this.viewerSendState.get(viewerWs);
    if (!state) {
      state = { inFlight: false, pendingFull: null, pendingDirty: null };
      this.viewerSendState.set(viewerWs, state);
    }
    return state;
  }
  drainViewerSendState(viewerWs) {
    if (viewerWs.readyState !== WebSocket2.OPEN) return;
    const state = this.getOrCreateViewerSendState(viewerWs);
    if (state.inFlight || viewerWs.bufferedAmount > 0) return;
    let packet = null;
    if (state.pendingFull) {
      packet = state.pendingFull.packet;
      state.pendingFull = null;
    } else if (state.pendingDirty) {
      const pending = state.pendingDirty;
      state.pendingDirty = null;
      const tiles = Array.from(pending.tilesByRect.values());
      if (tiles.length > 0) {
        const packedBuf = Buffer.concat(tiles.map((t) => t.buffer));
        packet = this.buildViewerBinaryPacket(
          {
            clientId: pending.clientId,
            frameKind: "dirty_tiles",
            isKeyframe: false,
            mimeType: pending.mimeType,
            width: pending.width,
            height: pending.height,
            seq: pending.seq,
            ...pending.prevSeq !== void 0 ? { prevSeq: pending.prevSeq } : {},
            framesRxCount: pending.framesRxCount,
            lastFrameBytes: packedBuf.length,
            capturedAt: pending.capturedAt,
            lastFrameAt: pending.lastFrameAt,
            activeApp: pending.activeApp,
            windowTitle: pending.windowTitle,
            tiles: tiles.map((t) => ({
              x: t.x,
              y: t.y,
              w: t.w,
              h: t.h,
              byteLength: t.buffer.length,
              mimeType: t.mimeType
            }))
          },
          packedBuf
        );
      }
    }
    if (!packet) return;
    state.inFlight = true;
    viewerWs.send(packet, { binary: true }, (err) => {
      state.inFlight = false;
      if (err || viewerWs.readyState !== WebSocket2.OPEN) {
        state.pendingFull = null;
        state.pendingDirty = null;
        return;
      }
      if (state.pendingFull || state.pendingDirty) {
        this.drainViewerSendState(viewerWs);
      }
    });
  }
  sendViewerPacketLatestWins(viewerWs, packet, seq = 0) {
    if (viewerWs.readyState !== WebSocket2.OPEN) return;
    const state = this.getOrCreateViewerSendState(viewerWs);
    if (state.inFlight || viewerWs.bufferedAmount > 0) {
      state.pendingFull = { seq, packet };
      state.pendingDirty = null;
      return;
    }
    state.pendingFull = { seq, packet };
    state.pendingDirty = null;
    this.drainViewerSendState(viewerWs);
  }
  sendViewerDirtyTilesLatestWins(viewerWs, meta, tiles, packedBuffer) {
    if (viewerWs.readyState !== WebSocket2.OPEN) return;
    const state = this.getOrCreateViewerSendState(viewerWs);
    if (!state.inFlight && viewerWs.bufferedAmount === 0 && !state.pendingFull && !state.pendingDirty) {
      const packet = this.buildViewerBinaryPacket(
        {
          ...meta,
          frameKind: "dirty_tiles",
          isKeyframe: false,
          lastFrameBytes: packedBuffer.length,
          tiles: tiles.map((t) => ({
            x: t.x,
            y: t.y,
            w: t.w,
            h: t.h,
            byteLength: t.buffer.length,
            mimeType: t.mimeType
          }))
        },
        packedBuffer
      );
      state.inFlight = true;
      viewerWs.send(packet, { binary: true }, (err) => {
        state.inFlight = false;
        if (err || viewerWs.readyState !== WebSocket2.OPEN) {
          state.pendingFull = null;
          state.pendingDirty = null;
          return;
        }
        if (state.pendingFull || state.pendingDirty) {
          this.drainViewerSendState(viewerWs);
        }
      });
      return;
    }
    const existingDirty = state.pendingDirty;
    if (existingDirty && existingDirty.width === meta.width && existingDirty.height === meta.height && existingDirty.tilesByRect.size + tiles.length <= 160 && existingDirty.totalBytes + packedBuffer.length <= 4 * 1024 * 1024) {
      for (const t of tiles) {
        const rectKey = `${t.x}:${t.y}:${t.w}:${t.h}`;
        const prev = existingDirty.tilesByRect.get(rectKey);
        if (prev) {
          existingDirty.totalBytes -= prev.buffer.length;
        }
        existingDirty.tilesByRect.set(rectKey, t);
        existingDirty.totalBytes += t.buffer.length;
      }
      existingDirty.seq = meta.seq;
      existingDirty.framesRxCount = meta.framesRxCount;
      existingDirty.capturedAt = meta.capturedAt;
      existingDirty.lastFrameAt = meta.lastFrameAt;
      if (meta.activeApp) existingDirty.activeApp = meta.activeApp;
      if (meta.windowTitle) existingDirty.windowTitle = meta.windowTitle;
    } else {
      if (existingDirty) {
        this.requestKeyframeFromClient(meta.clientId, "viewer_delta_overflow");
      }
      const tilesByRect = /* @__PURE__ */ new Map();
      let totalBytes = 0;
      for (const t of tiles) {
        tilesByRect.set(`${t.x}:${t.y}:${t.w}:${t.h}`, t);
        totalBytes += t.buffer.length;
      }
      state.pendingDirty = {
        ...meta,
        tilesByRect,
        totalBytes
      };
    }
    if (!state.inFlight && viewerWs.bufferedAmount === 0) {
      this.drainViewerSendState(viewerWs);
    }
  }
  getOrCreateClientLinkTelemetry(clientId) {
    const key = this.normalizeClientKey(clientId);
    let entry = this.clientLinkTelemetryByClientId.get(key);
    if (!entry) {
      entry = {
        clientId: clientId.trim() || key,
        recentFps: 0,
        recentKbps: 0,
        sampleFrames: 0,
        sampleBytes: 0,
        sampleWindowStartMs: Date.now(),
        lastMetricsPushAtMs: 0,
        lastSsePushAtMs: 0
      };
      this.clientLinkTelemetryByClientId.set(key, entry);
    }
    return entry;
  }
  getViewerQueueStats(clientId) {
    const key = this.normalizeClientKey(clientId);
    const subscribers = this.viewerSocketsByClientId.get(key);
    if (!subscribers || subscribers.size === 0) {
      return { inFlightFrames: 0, viewerBufferedBytes: 0 };
    }
    let inFlightFrames = 0;
    let viewerBufferedBytes = 0;
    for (const viewerWs of subscribers) {
      if (viewerWs.readyState !== WebSocket2.OPEN) continue;
      const state = this.viewerSendState.get(viewerWs);
      if (state) {
        const queued = (state.inFlight ? 1 : 0) + (state.pendingFull ? 1 : 0) + (state.pendingDirty ? 1 : 0);
        if (queued > inFlightFrames) {
          inFlightFrames = queued;
        }
        const dirtyBytes = state.pendingDirty?.totalBytes ?? 0;
        const fullBytes = state.pendingFull?.packet.length ?? 0;
        const totalBuf = (viewerWs.bufferedAmount ?? 0) + dirtyBytes + fullBytes;
        if (totalBuf > viewerBufferedBytes) {
          viewerBufferedBytes = totalBuf;
        }
      }
    }
    return { inFlightFrames, viewerBufferedBytes };
  }
  buildClientLinkMetricsPayload(clientId) {
    const key = this.normalizeClientKey(clientId);
    const entry = this.clientLinkTelemetryByClientId.get(key);
    const { inFlightFrames, viewerBufferedBytes } = this.getViewerQueueStats(clientId);
    const frameStats = this.frameStatsByClientId.get(entry?.clientId ?? clientId);
    const agentRttMs = entry?.agentRttMs;
    const ackRttMs = entry?.ackRttMs;
    const rttCandidates = [agentRttMs, ackRttMs].filter(
      (v) => typeof v === "number" && Number.isFinite(v) && v >= 0
    );
    const effectiveRttMs = rttCandidates.length > 0 ? Math.max(...rttCandidates) : void 0;
    const fps = entry?.recentFps ?? 0;
    const kbps = entry?.recentKbps ?? 0;
    const profile = classifyLanNetworkProfile({
      rttMs: effectiveRttMs,
      inFlightFrames,
      viewerBufferedBytes,
      fps
    });
    return {
      clientId: entry?.clientId ?? clientId,
      ...agentRttMs !== void 0 ? { agentRttMs } : {},
      ...ackRttMs !== void 0 ? { ackRttMs } : {},
      ...effectiveRttMs !== void 0 ? { effectiveRttMs } : {},
      inFlightFrames,
      viewerBufferedBytes,
      fps,
      kbps,
      ...frameStats?.framesRxCount !== void 0 ? { framesRxCount: frameStats.framesRxCount } : {},
      profile,
      updatedAt: (/* @__PURE__ */ new Date()).toISOString()
    };
  }
  pushLinkMetricsToViewers(clientId, force = false) {
    const key = this.normalizeClientKey(clientId);
    const entry = this.getOrCreateClientLinkTelemetry(clientId);
    const nowMs = Date.now();
    const subscribers = this.viewerSocketsByClientId.get(key);
    const payload = this.buildClientLinkMetricsPayload(clientId);
    if (subscribers && subscribers.size > 0) {
      if (force || nowMs - entry.lastMetricsPushAtMs >= 1e3) {
        entry.lastMetricsPushAtMs = nowMs;
        const jsonMsg = JSON.stringify({
          type: "link.metrics",
          ...payload
        });
        for (const viewerWs of subscribers) {
          if (viewerWs.readyState === WebSocket2.OPEN) {
            try {
              viewerWs.send(jsonMsg);
            } catch {
            }
          }
        }
      }
    }
    if (nowMs - entry.lastSsePushAtMs >= 2500 && this.sseClients.size > 0 && subscribers && subscribers.size > 0) {
      entry.lastSsePushAtMs = nowMs;
      this.broadcastSseEvent("link_metrics", payload);
    }
  }
  recordFrameSampleForTelemetry(clientId, frameBytes) {
    const entry = this.getOrCreateClientLinkTelemetry(clientId);
    const nowMs = Date.now();
    entry.sampleFrames += 1;
    entry.sampleBytes += Math.max(0, frameBytes);
    const elapsedMs = nowMs - entry.sampleWindowStartMs;
    if (elapsedMs >= 1e3) {
      const elapsedSec = elapsedMs / 1e3;
      entry.recentFps = Math.round(entry.sampleFrames / elapsedSec * 10) / 10;
      entry.recentKbps = Math.round(entry.sampleBytes / 1024 / elapsedSec * 10) / 10;
      entry.sampleFrames = 0;
      entry.sampleBytes = 0;
      entry.sampleWindowStartMs = nowMs;
      if (this.viewerSocketsByClientId.has(this.normalizeClientKey(clientId))) {
        this.pushLinkMetricsToViewers(clientId);
      }
    }
  }
  pingClientSocketNow(clientId, minGapMs = 600) {
    const ws = this.getSocket(clientId);
    if (!ws || ws.readyState !== WebSocket2.OPEN) return;
    const nowMs = Date.now();
    const diag = this.socketDiagMap.get(ws);
    if (diag?.lastPingSentAtMs && nowMs - diag.lastPingSentAtMs < minGapMs) {
      return;
    }
    if (diag) {
      diag.lastPingSentAtMs = nowMs;
    }
    try {
      const buf = Buffer.allocUnsafe(8);
      buf.writeDoubleBE(nowMs, 0);
      ws.ping(buf);
    } catch {
    }
  }
  handleViewerConnection(viewerWs, req) {
    let clientId = "";
    try {
      const parsed = new URL2(req.url ?? "/", "http://localhost");
      clientId = (parsed.searchParams.get("clientId") ?? "").trim();
    } catch {
      clientId = "";
    }
    const key = clientId.toLowerCase();
    if (!key) {
      viewerWs.close(1008, "Missing clientId");
      return;
    }
    let set = this.viewerSocketsByClientId.get(key);
    if (!set) {
      set = /* @__PURE__ */ new Set();
      this.viewerSocketsByClientId.set(key, set);
    }
    set.add(viewerWs);
    const prevRestoreTimer = this.pendingImeRestoreTimers.get(key);
    if (prevRestoreTimer) {
      clearTimeout(prevRestoreTimer);
      this.pendingImeRestoreTimers.delete(key);
    }
    this.viewerSendState.set(viewerWs, {
      inFlight: false,
      pendingFull: null,
      pendingDirty: null
    });
    this.pingClientSocketNow(clientId, 200);
    const cleanup = () => {
      const state = this.viewerSendState.get(viewerWs);
      if (state) {
        state.pendingFull = null;
        state.pendingDirty = null;
      }
      const group = this.viewerSocketsByClientId.get(key);
      if (group) {
        group.delete(viewerWs);
        if (group.size === 0) {
          this.viewerSocketsByClientId.delete(key);
          if (this.activeImeDisabledClientIds.has(key) && this.running) {
            const existingTimer = this.pendingImeRestoreTimers.get(key);
            if (existingTimer) clearTimeout(existingTimer);
            const timer = setTimeout(() => {
              this.pendingImeRestoreTimers.delete(key);
              if (!this.running || this.viewerSocketsByClientId.has(key) || !this.activeImeDisabledClientIds.has(key)) {
                return;
              }
              this.activeImeDisabledClientIds.delete(key);
              const stopId = generateMessageId("ime_auto_stop");
              const sess = this.registry.get(clientId);
              this.dispatchDownlink({
                type: "remote.stop",
                correlationId: stopId,
                requestId: stopId,
                targetMachineIds: [clientId],
                session: {
                  sessionId: sess?.sessionId,
                  campusId: sess?.campusId,
                  classId: sess?.classId
                },
                payload: {
                  commandId: stopId,
                  requestId: stopId,
                  correlationId: stopId,
                  clientId,
                  releaseMouseButtons: true,
                  releaseModifiers: true,
                  releaseKeys: true,
                  releaseAll: true,
                  disableLocalIme: false,
                  imeMode: "restore",
                  imeAction: "restore",
                  reason: "M\u1EA5t k\u1EBFt n\u1ED1i c\u1EEDa s\u1ED5 \u0111i\u1EC1u khi\u1EC3n \u2014 t\u1EF1 nh\u1EA3 ph\xEDm & kh\xF4i ph\u1EE5c IME",
                  timestamp: Date.now()
                }
              });
            }, 1200);
            timer.unref?.();
            this.pendingImeRestoreTimers.set(key, timer);
          }
        }
      }
    };
    viewerWs.on("close", cleanup);
    viewerWs.on("error", cleanup);
    viewerWs.on("message", (raw) => {
      try {
        const text = rawDataToUint8Array(raw);
        const msg = JSON.parse(Buffer.from(text).toString("utf8"));
        if (msg && msg.type === "keyframe.request") {
          const reason = typeof msg.reason === "string" && msg.reason.trim() ? msg.reason.trim() : "viewer_request";
          this.requestKeyframeFromClient(clientId, reason);
        } else if (msg && msg.type === "probe.ping") {
          this.pingClientSocketNow(clientId, 450);
          if (viewerWs.readyState === WebSocket2.OPEN) {
            const snapshot = this.buildClientLinkMetricsPayload(clientId);
            viewerWs.send(
              JSON.stringify({
                type: "probe.pong",
                seq: typeof msg.seq === "number" ? msg.seq : 0,
                clientSentAt: typeof msg.clientSentAt === "number" ? msg.clientSentAt : void 0,
                ...snapshot
              })
            );
          }
        }
      } catch {
      }
    });
    const existing = this.resolveLatestBinaryFrame(clientId);
    if (existing) {
      const stats = this.frameStatsByClientId.get(existing.clientId);
      const packet = this.buildViewerBinaryPacket(
        {
          clientId: existing.clientId,
          frameKind: "full",
          isKeyframe: true,
          mimeType: existing.mimeType,
          width: existing.width,
          height: existing.height,
          seq: existing.seq,
          framesRxCount: stats?.framesRxCount ?? existing.seq,
          lastFrameBytes: existing.buffer.length,
          capturedAt: existing.capturedAt,
          lastFrameAt: existing.lastFrameAt,
          activeApp: existing.activeApp,
          windowTitle: existing.windowTitle
        },
        existing.buffer
      );
      this.sendViewerPacketLatestWins(viewerWs, packet, existing.seq);
      if (this.dirtySinceLastFullByClientId.has(key)) {
        this.requestKeyframeFromClient(existing.clientId, "viewer_connect_sync");
      }
    } else {
      this.requestKeyframeFromClient(clientId, "viewer_initial_frame");
    }
  }
  resolveLatestBinaryFrame(clientId) {
    const clean = clientId.trim();
    if (!clean) return null;
    const directBin = this.latestBinaryFrameByClientId.get(clean);
    if (directBin) {
      return { clientId: clean, ...directBin };
    }
    const lower = clean.toLowerCase();
    for (const [cid, entry] of this.latestBinaryFrameByClientId.entries()) {
      if (cid.toLowerCase() === lower) {
        return { clientId: cid, ...entry };
      }
    }
    let matchedCid = clean;
    let jsonFrame = this.latestScreenFrameByClientId.get(clean);
    if (!jsonFrame) {
      for (const [cid, rec] of this.latestScreenFrameByClientId.entries()) {
        if (cid.toLowerCase() === lower) {
          matchedCid = cid;
          jsonFrame = rec;
          break;
        }
      }
    }
    if (!jsonFrame || typeof jsonFrame.imageData !== "string") return null;
    const img = jsonFrame.imageData;
    if (!img.startsWith("data:")) return null;
    const commaIdx = img.indexOf(",");
    if (commaIdx < 0) return null;
    const header = img.slice(5, commaIdx);
    const mimeType = header.split(";")[0] || "image/jpeg";
    try {
      const buffer = Buffer.from(img.slice(commaIdx + 1), "base64");
      if (buffer.length === 0) return null;
      return {
        clientId: matchedCid,
        buffer,
        mimeType,
        seq: typeof jsonFrame.seq === "number" ? jsonFrame.seq : typeof jsonFrame.framesRxCount === "number" ? jsonFrame.framesRxCount : 1,
        width: typeof jsonFrame.width === "number" ? jsonFrame.width : void 0,
        height: typeof jsonFrame.height === "number" ? jsonFrame.height : void 0,
        capturedAt: typeof jsonFrame.capturedAt === "string" ? jsonFrame.capturedAt : (/* @__PURE__ */ new Date()).toISOString(),
        lastFrameAt: typeof jsonFrame.lastFrameAt === "string" ? jsonFrame.lastFrameAt : (/* @__PURE__ */ new Date()).toISOString(),
        activeApp: typeof jsonFrame.activeApp === "string" ? jsonFrame.activeApp : void 0,
        windowTitle: typeof jsonFrame.windowTitle === "string" ? jsonFrame.windowTitle : void 0
      };
    } catch {
      return null;
    }
  }
  pushBinaryFrameToViewers(clientId, meta, imageBuffer) {
    const subscribers = this.viewerSocketsByClientId.get(clientId.trim().toLowerCase());
    if (!subscribers || subscribers.size === 0) return;
    const packet = this.buildViewerBinaryPacket(
      {
        ...meta,
        frameKind: "full",
        isKeyframe: true
      },
      imageBuffer
    );
    for (const viewerWs of subscribers) {
      this.sendViewerPacketLatestWins(viewerWs, packet, meta.seq);
    }
  }
  processDirtyTilesFrame(session, rawPayload, tiles, fallbackTimestamp, totalBytes, sourceEnvelope) {
    const nested = isPlainObject(rawPayload.data) ? rawPayload.data : void 0;
    const src = nested ? { ...nested, ...rawPayload } : rawPayload;
    const prevFrame = this.latestScreenFrameByClientId.get(session.clientId);
    const prevStats = this.frameStatsByClientId.get(session.clientId);
    const framesRxCount = (prevStats?.framesRxCount ?? 0) + 1;
    const bytesRx = (prevStats?.bytesRx ?? 0) + Math.max(0, totalBytes);
    const lastFrameAt = (/* @__PURE__ */ new Date()).toISOString();
    const capturedAt = typeof src.capturedAt === "string" && src.capturedAt.trim() ? src.capturedAt : fallbackTimestamp;
    const seq = typeof src.seq === "number" && Number.isFinite(src.seq) ? Math.floor(src.seq) : typeof src.frameSeq === "number" && Number.isFinite(src.frameSeq) ? Math.floor(src.frameSeq) : framesRxCount;
    const prevSeq = typeof src.prevSeq === "number" && Number.isFinite(src.prevSeq) ? Math.floor(src.prevSeq) : typeof src.baseSeq === "number" && Number.isFinite(src.baseSeq) ? Math.floor(src.baseSeq) : void 0;
    const effectiveWidth = typeof src.width === "number" && Number.isFinite(src.width) && src.width > 0 ? Math.round(src.width) : typeof prevFrame?.width === "number" ? prevFrame.width : void 0;
    const effectiveHeight = typeof src.height === "number" && Number.isFinite(src.height) && src.height > 0 ? Math.round(src.height) : typeof prevFrame?.height === "number" ? prevFrame.height : void 0;
    const effectiveMimeType = normalizeImageMimeType(
      src.mimeType ?? src.contentType ?? src.format ?? prevFrame?.mimeType
    );
    const resolvedActiveApp = typeof src.activeApp === "string" ? src.activeApp : typeof prevFrame?.activeApp === "string" ? prevFrame.activeApp : void 0;
    const resolvedWindowTitle = typeof src.windowTitle === "string" ? src.windowTitle : typeof prevFrame?.windowTitle === "string" ? prevFrame.windowTitle : void 0;
    const hash = `dt_${seq}_${tiles.length}_${totalBytes}`;
    const stats = {
      clientId: session.clientId,
      framesRxCount,
      bytesRx,
      lastFrameBytes: totalBytes,
      lastFrameAt,
      lastFrameHash: hash,
      unchanged: tiles.length === 0,
      ...effectiveWidth !== void 0 ? { width: effectiveWidth } : {},
      ...effectiveHeight !== void 0 ? { height: effectiveHeight } : {}
    };
    this.frameStatsByClientId.set(session.clientId, stats);
    this.registry.recordScreenFrame(session.clientId, totalBytes, lastFrameAt);
    this.recordFrameSampleForTelemetry(session.clientId, totalBytes);
    this.dirtySinceLastFullByClientId.add(session.clientId.trim().toLowerCase());
    const viewerSubscribers = this.viewerSocketsByClientId.get(
      session.clientId.trim().toLowerCase()
    );
    const hasViewerSubscribers = Boolean(viewerSubscribers && viewerSubscribers.size > 0);
    if (hasViewerSubscribers && viewerSubscribers) {
      const packedBuffer = Buffer.concat(tiles.map((t) => t.buffer));
      const meta = {
        clientId: session.clientId,
        mimeType: effectiveMimeType,
        width: effectiveWidth,
        height: effectiveHeight,
        seq,
        ...prevSeq !== void 0 ? { prevSeq } : {},
        framesRxCount,
        capturedAt,
        lastFrameAt,
        activeApp: resolvedActiveApp,
        windowTitle: resolvedWindowTitle
      };
      for (const viewerWs of viewerSubscribers) {
        this.sendViewerDirtyTilesLatestWins(viewerWs, meta, tiles, packedBuffer);
      }
    }
    const prevImageData = typeof prevFrame?.imageData === "string" && !isImagePlaceholder(prevFrame.imageData) ? prevFrame.imageData : void 0;
    const prevUrl = typeof prevFrame?.url === "string" && !isImagePlaceholder(prevFrame.url) ? prevFrame.url : void 0;
    const frameRecord = {
      clientId: session.clientId,
      machineName: session.machineName,
      frameKind: "dirty_tiles",
      seq,
      ...prevSeq !== void 0 ? { prevSeq } : {},
      tileCount: tiles.length,
      ...prevImageData ? { imageData: prevImageData } : {},
      ...prevUrl ? { url: prevUrl } : {},
      mimeType: effectiveMimeType,
      framesRxCount,
      bytesRx,
      lastFrameBytes: totalBytes,
      lastFrameAt,
      hash,
      unchanged: tiles.length === 0,
      ...effectiveWidth !== void 0 ? { width: effectiveWidth } : {},
      ...effectiveHeight !== void 0 ? { height: effectiveHeight } : {},
      ...resolvedActiveApp ? { activeApp: resolvedActiveApp } : {},
      ...resolvedWindowTitle ? { windowTitle: resolvedWindowTitle } : {},
      capturedAt
    };
    this.latestScreenFrameByClientId.set(session.clientId, frameRecord);
    if (hasViewerSubscribers) {
      const { imageData: _omitImg, url: _omitUrl, ...metaOnlyRecord } = frameRecord;
      this.broadcastSseEvent("screen_frame", {
        ...metaOnlyRecord,
        binaryStreamActive: true
      });
    } else {
      this.broadcastSseEvent("screen_frame", {
        ...frameRecord,
        tiles: tiles.map((t) => ({
          x: t.x,
          y: t.y,
          w: t.w,
          h: t.h,
          mimeType: t.mimeType,
          data: `data:${t.mimeType};base64,${t.buffer.toString("base64")}`,
          byteLength: t.buffer.length
        }))
      });
    }
    if (this.logToConsole && (framesRxCount === 1 || framesRxCount % 30 === 0)) {
      console.info(
        `[LAN-Bridge] RX screen.frame (dirty_tiles) | clientId=${session.clientId} | seq=${seq} | tiles=${tiles.length} | sizeBytes=${totalBytes}`
      );
    }
    this.monitor.record({
      level: "info",
      direction: "in",
      clientId: session.clientId,
      machineName: session.machineName,
      ipAddress: session.ipAddress,
      type: "screen.frame",
      summary: `screen.frame dirty_tiles #${seq} (${tiles.length} tiles, ${totalBytes} B)`
    });
    const sanitizedPayload = {
      frameKind: "dirty_tiles",
      seq,
      ...prevSeq !== void 0 ? { prevSeq } : {},
      tileCount: tiles.length,
      mimeType: effectiveMimeType,
      sizeBytes: totalBytes,
      ...effectiveWidth !== void 0 ? { width: effectiveWidth } : {},
      ...effectiveHeight !== void 0 ? { height: effectiveHeight } : {},
      framesRxCount,
      bytesRx
    };
    const debugEnvelope = sourceEnvelope ? {
      ...sourceEnvelope,
      payload: sanitizedPayload
    } : createEnvelope({
      type: "screen.frame",
      session: {
        clientId: session.clientId,
        sessionId: session.sessionId,
        campusId: session.campusId,
        classId: session.classId,
        machineName: session.machineName
      },
      source: {
        role: "student-agent",
        id: session.clientId,
        machineName: session.machineName,
        ip: session.ipAddress
      },
      payload: sanitizedPayload
    });
    this.recordAndBroadcastDebugPacket({
      id: generateMessageId("rx_frm"),
      timestamp: lastFrameAt,
      direction: "RX",
      clientId: session.clientId,
      machineName: session.machineName,
      type: "screen.frame",
      messageId: debugEnvelope.messageId,
      ackStatus: "none",
      ackDetail: `dirty_tiles(${tiles.length}) \xB7 ${totalBytes} B`,
      payload: sanitizedPayload,
      envelope: debugEnvelope
    });
  }
  processScreenFrame(session, rawPayload, fallbackTimestamp, explicitBytes, sourceEnvelope, explicitBinaryBuffer) {
    try {
      const nestedRaw = isPlainObject(rawPayload.data) ? rawPayload.data : void 0;
      const mergedRaw = nestedRaw ? { ...nestedRaw, ...rawPayload } : rawPayload;
      const rawTileList = Array.isArray(mergedRaw.dirty_tiles) ? mergedRaw.dirty_tiles : Array.isArray(mergedRaw.dirtyTiles) ? mergedRaw.dirtyTiles : Array.isArray(mergedRaw.tiles) ? mergedRaw.tiles : null;
      const declaredKind = typeof mergedRaw.frameKind === "string" ? mergedRaw.frameKind.trim().toLowerCase() : typeof mergedRaw.kind === "string" ? mergedRaw.kind.trim().toLowerCase() : typeof mergedRaw.type === "string" ? mergedRaw.type.trim().toLowerCase() : "";
      if (declaredKind === "dirty_tiles" || rawTileList !== null) {
        const defaultMime = normalizeImageMimeType(
          mergedRaw.mimeType ?? mergedRaw.contentType ?? mergedRaw.format
        );
        const decodedTiles = [];
        let totalBytes = 0;
        for (const item of rawTileList ?? []) {
          if (!isPlainObject(item)) continue;
          const x = typeof item.x === "number" && Number.isFinite(item.x) ? Math.max(0, Math.round(item.x)) : 0;
          const y = typeof item.y === "number" && Number.isFinite(item.y) ? Math.max(0, Math.round(item.y)) : 0;
          const rawW = typeof item.w === "number" ? item.w : typeof item.width === "number" ? item.width : 0;
          const rawH = typeof item.h === "number" ? item.h : typeof item.height === "number" ? item.height : 0;
          const w = Math.round(rawW);
          const h = Math.round(rawH);
          if (w <= 0 || h <= 0) continue;
          let tileBuf = extractBufferLikeBytes(item.bytes ?? item.buffer ?? item.data);
          if (!tileBuf) {
            const rawStr = typeof item.data === "string" ? item.data : typeof item.imageData === "string" ? item.imageData : typeof item.dataUrl === "string" ? item.dataUrl : typeof item.base64 === "string" ? item.base64 : typeof item.imageBase64 === "string" ? item.imageBase64 : void 0;
            if (rawStr && !isImagePlaceholder(rawStr)) {
              const commaIdx = rawStr.indexOf(",");
              const b64 = (commaIdx >= 0 ? rawStr.slice(commaIdx + 1) : rawStr).replace(/\s+/g, "");
              if (b64) {
                try {
                  const decoded = Buffer.from(b64, "base64");
                  if (decoded.length > 0) tileBuf = decoded;
                } catch {
                  tileBuf = null;
                }
              }
            }
          }
          if (!tileBuf || tileBuf.length === 0) continue;
          const tileMime = detectImageMimeFromBuffer(tileBuf) ?? normalizeImageMimeType(item.mimeType ?? defaultMime);
          totalBytes += tileBuf.length;
          decodedTiles.push({
            x,
            y,
            w,
            h,
            mimeType: tileMime,
            buffer: tileBuf
          });
        }
        this.processDirtyTilesFrame(
          session,
          rawPayload,
          decodedTiles,
          fallbackTimestamp,
          explicitBytes ?? totalBytes,
          sourceEnvelope
        );
        return;
      }
      const extracted = extractScreenFrameFromPayload(rawPayload, fallbackTimestamp);
      const prevFrame = this.latestScreenFrameByClientId.get(session.clientId);
      const prevImageData = typeof prevFrame?.imageData === "string" && !isImagePlaceholder(prevFrame.imageData) ? prevFrame.imageData : void 0;
      const prevUrl = typeof prevFrame?.url === "string" && !isImagePlaceholder(prevFrame.url) ? prevFrame.url : void 0;
      const payloadUnchanged = rawPayload.unchanged === true || isPlainObject(rawPayload.data) && rawPayload.data.unchanged === true;
      const effectiveImageData = extracted.imageData ?? prevImageData;
      const effectiveUrl = extracted.url ?? (extracted.imageData ? void 0 : prevUrl);
      const effectiveMimeType = extracted.imageData || typeof prevFrame?.mimeType !== "string" ? extracted.mimeType : prevFrame.mimeType;
      const effectiveWidth = extracted.width ?? (typeof prevFrame?.width === "number" ? prevFrame.width : void 0);
      const effectiveHeight = extracted.height ?? (typeof prevFrame?.height === "number" ? prevFrame.height : void 0);
      const prevFrameBytes = typeof prevFrame?.lastFrameBytes === "number" ? prevFrame.lastFrameBytes : 0;
      const frameBytes = explicitBytes ?? (extracted.frameBytes > 0 ? extracted.frameBytes : payloadUnchanged || !extracted.imageData && prevImageData ? prevFrameBytes : 0);
      const prevStats = this.frameStatsByClientId.get(session.clientId);
      const framesRxCount = (prevStats?.framesRxCount ?? 0) + 1;
      const packetSeq = typeof mergedRaw.seq === "number" && Number.isFinite(mergedRaw.seq) ? Math.floor(mergedRaw.seq) : typeof mergedRaw.frameSeq === "number" && Number.isFinite(mergedRaw.frameSeq) ? Math.floor(mergedRaw.frameSeq) : framesRxCount;
      const bytesRx = (prevStats?.bytesRx ?? 0) + Math.max(0, explicitBytes ?? extracted.frameBytes);
      const lastFrameAt = (/* @__PURE__ */ new Date()).toISOString();
      const hashInput = extracted.hashSource ?? extracted.imageData ?? "";
      const hash = hashInput ? crypto.createHash("sha1").update(hashInput).digest("hex").slice(0, 12) : prevStats?.lastFrameHash ?? "empty";
      const unchanged = Boolean(
        payloadUnchanged || hashInput && prevStats?.lastFrameHash && prevStats.lastFrameHash === hash || !extracted.imageData && prevImageData
      );
      const lastFrameError = effectiveImageData || explicitBinaryBuffer ? void 0 : "FRAME_EMPTY_IMAGE (thi\u1EBFu imageBase64/imageData/url)";
      const stats = {
        clientId: session.clientId,
        framesRxCount,
        bytesRx,
        lastFrameBytes: frameBytes,
        lastFrameAt,
        lastFrameHash: hash,
        unchanged,
        ...effectiveWidth !== void 0 ? { width: effectiveWidth } : {},
        ...effectiveHeight !== void 0 ? { height: effectiveHeight } : {},
        ...lastFrameError ? { lastFrameError } : {}
      };
      this.frameStatsByClientId.set(session.clientId, stats);
      this.registry.recordScreenFrame(
        session.clientId,
        explicitBytes ?? extracted.frameBytes,
        lastFrameAt
      );
      this.recordFrameSampleForTelemetry(
        session.clientId,
        explicitBytes ?? (extracted.frameBytes > 0 ? extracted.frameBytes : frameBytes)
      );
      const resolvedActiveApp = extracted.activeApp ? extracted.activeApp : typeof prevFrame?.activeApp === "string" ? prevFrame.activeApp : void 0;
      const resolvedWindowTitle = extracted.windowTitle ? extracted.windowTitle : typeof prevFrame?.windowTitle === "string" ? prevFrame.windowTitle : void 0;
      const viewerSubscribers = this.viewerSocketsByClientId.get(
        session.clientId.trim().toLowerCase()
      );
      const hasViewerSubscribers = Boolean(viewerSubscribers && viewerSubscribers.size > 0);
      let rawBinaryToStore = explicitBinaryBuffer ? Buffer.from(explicitBinaryBuffer) : void 0;
      if (!rawBinaryToStore && !unchanged && extracted.imageData && extracted.imageData.startsWith("data:")) {
        const commaIdx = extracted.imageData.indexOf(",");
        if (commaIdx >= 0) {
          try {
            const decoded = Buffer.from(extracted.imageData.slice(commaIdx + 1), "base64");
            if (decoded.length > 0) {
              rawBinaryToStore = decoded;
            }
          } catch {
            rawBinaryToStore = void 0;
          }
        }
      }
      if (rawBinaryToStore && rawBinaryToStore.length > 0) {
        this.dirtySinceLastFullByClientId.delete(session.clientId.trim().toLowerCase());
        this.latestBinaryFrameByClientId.set(session.clientId, {
          buffer: rawBinaryToStore,
          mimeType: effectiveMimeType,
          seq: packetSeq,
          width: effectiveWidth,
          height: effectiveHeight,
          capturedAt: extracted.capturedAt,
          lastFrameAt,
          activeApp: resolvedActiveApp,
          windowTitle: resolvedWindowTitle
        });
        if (hasViewerSubscribers) {
          this.pushBinaryFrameToViewers(
            session.clientId,
            {
              clientId: session.clientId,
              mimeType: effectiveMimeType,
              width: effectiveWidth,
              height: effectiveHeight,
              seq: packetSeq,
              framesRxCount,
              lastFrameBytes: rawBinaryToStore.length,
              capturedAt: extracted.capturedAt,
              lastFrameAt,
              activeApp: resolvedActiveApp,
              windowTitle: resolvedWindowTitle
            },
            rawBinaryToStore
          );
        }
      }
      const frameRecord = {
        clientId: session.clientId,
        machineName: session.machineName,
        frameKind: "full",
        seq: packetSeq,
        ...effectiveImageData ? { imageData: effectiveImageData } : {},
        ...effectiveUrl ? { url: effectiveUrl } : {},
        mimeType: effectiveMimeType,
        framesRxCount,
        bytesRx,
        lastFrameBytes: frameBytes,
        lastFrameAt,
        hash,
        unchanged,
        ...effectiveWidth !== void 0 ? { width: effectiveWidth } : {},
        ...effectiveHeight !== void 0 ? { height: effectiveHeight } : {},
        ...lastFrameError ? { lastFrameError } : {},
        ...resolvedActiveApp ? { activeApp: resolvedActiveApp } : {},
        ...resolvedWindowTitle ? { windowTitle: resolvedWindowTitle } : {},
        ...extracted.openApps ? { openApps: extracted.openApps } : {},
        ...extracted.runningProcesses ? { runningProcesses: extracted.runningProcesses } : {},
        ...typeof extracted.cpuPct === "number" ? { cpuPct: extracted.cpuPct } : {},
        ...typeof extracted.ramPct === "number" ? { ramPct: extracted.ramPct } : {},
        capturedAt: extracted.capturedAt
      };
      this.latestScreenFrameByClientId.set(session.clientId, frameRecord);
      if (hasViewerSubscribers) {
        const { imageData: _omitImg, url: _omitUrl, ...metaOnlyRecord } = frameRecord;
        this.broadcastSseEvent("screen_frame", {
          ...metaOnlyRecord,
          binaryStreamActive: true
        });
      } else {
        this.broadcastSseEvent("screen_frame", frameRecord);
      }
      if (this.logToConsole) {
        if (!this.loggedFirstFrameDiagByClientId.has(session.clientId)) {
          this.loggedFirstFrameDiagByClientId.add(session.clientId);
          const desc = describeImageSource(effectiveImageData);
          const insp = inspectBase64Payload(effectiveImageData);
          const b64Body = typeof effectiveImageData === "string" && effectiveImageData.includes(",") ? effectiveImageData.slice(effectiveImageData.indexOf(",") + 1) : effectiveImageData ?? "";
          const decodedBytes = typeof b64Body === "string" && b64Body ? Buffer.byteLength(b64Body, "base64") : 0;
          const expectedB64Len = Math.floor(frameBytes * 4 / 3);
          console.info(
            `[LAN-Bridge] screen.frame FIRST_FRAME_DIAG | clientId=${session.clientId} | field=${extracted.sourceField ?? "none"} | typeof=${desc.typeofImageSrc} | startsWithData=${desc.startsWithData} | rawLen=${insp.rawLen} | cleanLen=${insp.cleanLen} | expectedB64Len=${expectedB64Len} | decodedBytes=${decodedBytes} | sizeBytes=${frameBytes} | hasWhitespace=${insp.hasWhitespace} | isValidBase64Chars=${insp.isValidBase64Chars} | isTruncated=${insp.isTruncated} | mod4=${insp.mod4} | first30Chars="${desc.first30Chars}" | endsWith20Chars="${insp.endsWith20Chars}" | mimeType=${effectiveMimeType} | magicHex=${extracted.magicHex ?? "none"}`
          );
        }
        if (framesRxCount === 1 || framesRxCount % 30 === 0 || lastFrameError) {
          console.info(
            `[LAN-Bridge] RX screen.frame | clientId=${session.clientId} | seq=${packetSeq} | sizeBytes=${frameBytes} | hash=${hash} | unchanged=${unchanged}`
          );
        }
      }
      this.monitor.record({
        level: lastFrameError ? "warn" : "info",
        direction: "in",
        clientId: session.clientId,
        machineName: session.machineName,
        ipAddress: session.ipAddress,
        type: "screen.frame",
        summary: lastFrameError ? `screen.frame #${framesRxCount} (${frameBytes} B): ${lastFrameError}` : `screen.frame #${framesRxCount} (${frameBytes} B, ${extracted.mimeType}, hash=${hash}, unchanged=${unchanged})`
      });
      const sanitizedPayload = sanitizeScreenFramePayloadForDebug(rawPayload, {
        sizeBytes: frameBytes,
        hash,
        unchanged,
        framesRxCount,
        bytesRx,
        mimeType: extracted.mimeType,
        width: extracted.width,
        height: extracted.height
      });
      const debugEnvelope = sourceEnvelope ? {
        ...sourceEnvelope,
        payload: sanitizedPayload
      } : createEnvelope({
        type: "screen.frame",
        session: {
          clientId: session.clientId,
          sessionId: session.sessionId,
          campusId: session.campusId,
          classId: session.classId,
          machineName: session.machineName
        },
        source: {
          role: "student-agent",
          id: session.clientId,
          machineName: session.machineName,
          ip: session.ipAddress
        },
        payload: sanitizedPayload
      });
      this.recordAndBroadcastDebugPacket({
        id: generateMessageId("rx_frm"),
        timestamp: lastFrameAt,
        direction: "RX",
        clientId: session.clientId,
        machineName: session.machineName,
        type: "screen.frame",
        messageId: debugEnvelope.messageId,
        ackStatus: lastFrameError ? "ack_error" : "none",
        ackDetail: lastFrameError ?? `${frameBytes} B \xB7 ${hash}`,
        payload: sanitizedPayload,
        envelope: debugEnvelope
      });
    } catch (err) {
      console.error("[LAN-Bridge] L\u1ED7i x\u1EED l\xFD screen.frame:", err);
    }
  }
  processCursorState(session, rawPayload, envelopeTimestamp) {
    const seq = typeof rawPayload.seq === "number" && Number.isFinite(rawPayload.seq) ? Math.floor(rawPayload.seq) : -1;
    if (seq < 0) return;
    const key = session.clientId.trim().toLowerCase();
    const prevSeq = this.lastCursorSeqByClientId.get(key) ?? -1;
    if (seq <= prevSeq) {
      return;
    }
    this.lastCursorSeqByClientId.set(key, seq);
    const visible = rawPayload.visible !== false;
    const shape = typeof rawPayload.shape === "string" && rawPayload.shape.trim().length > 0 ? rawPayload.shape.trim() : "arrow";
    const win32Id = typeof rawPayload.win32Id === "string" || typeof rawPayload.win32Id === "number" ? rawPayload.win32Id : void 0;
    const rawHotspot = rawPayload.hotspot;
    const hotspot = rawHotspot && typeof rawHotspot === "object" && !Array.isArray(rawHotspot) && typeof rawHotspot.x === "number" && typeof rawHotspot.y === "number" ? {
      x: rawHotspot.x,
      y: rawHotspot.y
    } : void 0;
    const dpiScale = typeof rawPayload.dpiScale === "number" && Number.isFinite(rawPayload.dpiScale) ? rawPayload.dpiScale : void 0;
    const cssCursor = mapCursorShapeToCssCursor(shape, visible);
    const updatedAt = (/* @__PURE__ */ new Date()).toISOString();
    this.broadcastSseEvent("cursor_state", {
      clientId: session.clientId,
      seq,
      visible,
      shape,
      ...win32Id !== void 0 ? { win32Id } : {},
      ...hotspot ? { hotspot } : {},
      ...dpiScale !== void 0 ? { dpiScale } : {},
      cssCursor,
      timestamp: rawPayload.timestamp ?? envelopeTimestamp ?? updatedAt,
      updatedAt,
      reset: false
    });
    console.log(
      `[RX] cursor.state clientId=${session.clientId} seq=${seq} visible=${visible} shape=${shape} css=${cssCursor}` + (win32Id !== void 0 ? ` win32Id=${win32Id}` : "") + (dpiScale !== void 0 ? ` dpiScale=${dpiScale}` : "")
    );
  }
  resetCursorStateForClient(clientId, reason) {
    const clean = clientId.trim();
    if (!clean) return;
    this.lastCursorSeqByClientId.delete(clean.toLowerCase());
    this.broadcastSseEvent("cursor_state", {
      clientId: clean,
      seq: 0,
      visible: true,
      shape: "arrow",
      cssCursor: "default",
      reset: true,
      ...reason ? { reason } : {},
      updatedAt: (/* @__PURE__ */ new Date()).toISOString()
    });
  }
  isDiscreteRemoteInput(type, payload) {
    if (payload.releaseAll === true) return false;
    if (type === "input.keyboard") return true;
    if (type !== "remote.input" && type !== "input.mouse") return false;
    const action = typeof payload.action === "string" ? payload.action.trim().toLowerCase() : "";
    const inputType = typeof payload.inputType === "string" ? payload.inputType.trim().toLowerCase() : "";
    if (action === "move" || inputType === "mouse_move") return false;
    return true;
  }
  pruneRcDedupCache(nowMs) {
    if (this.rcCommandDedupCache.size <= 128) return;
    for (const [k, v] of this.rcCommandDedupCache.entries()) {
      if (v.expiresAtMs <= nowMs) {
        this.rcCommandDedupCache.delete(k);
      }
    }
  }
  sendInitialStreamConfig(session, correlationBase, forcedCommand) {
    const compatCmd = forcedCommand ?? this.registry.resolveCaptureCommand(session.clientId, "capture.config");
    const tried = this.initialStreamFallbackTriedByClientId.get(session.clientId) ?? /* @__PURE__ */ new Set();
    tried.add(compatCmd);
    this.initialStreamFallbackTriedByClientId.set(session.clientId, tried);
    const policy = this.activeCapturePolicy;
    const reqId = correlationBase.startsWith("stream_init_") ? `${correlationBase}_${compatCmd.replace(/[^a-z0-9]/gi, "")}` : `stream_init_${Date.now().toString(36)}_${compatCmd.replace(/[^a-z0-9]/gi, "")}`;
    const effCampusId = session.campusAssignedBy === "teacher" && session.campusId ? session.campusId : resolveEffectiveCampusId(session.campusId, this.activeSeatContext?.campusId) ?? this.activeSeatContext?.campusId;
    const effClassId = session.classId?.trim() || this.activeSeatContext?.classId?.trim() || void 0;
    const effSessionId = resolveEffectiveSessionId(
      session.sessionId,
      this.activeSeatContext?.sessionId
    );
    const basePayload = {
      commandId: reqId,
      requestId: reqId,
      correlationId: reqId,
      clientId: session.clientId,
      ...effCampusId ? { campusId: effCampusId } : {},
      ...effClassId ? { classId: effClassId } : {},
      ...effSessionId ? { sessionId: effSessionId } : {},
      mode: policy.mode,
      effectiveIntervalMs: policy.effectiveIntervalMs,
      quality: policy.qualityHint,
      qualityHint: policy.qualityHint,
      fps: policy.fps,
      maxWidth: policy.maxWidth,
      paused: false,
      priority: "background",
      targetClientIds: [session.clientId],
      scope: "selected",
      reason: "Kh\u1EDFi \u0111\u1ED9ng lu\u1ED3ng \u1EA3nh m\xE0n h\xECnh t\u1EF1 \u0111\u1ED9ng sau client.register"
    };
    const isDispatch = compatCmd === "set_stream_quality";
    const env = createEnvelope({
      type: isDispatch ? "command.dispatch" : compatCmd,
      correlationId: reqId,
      requestId: reqId,
      session: {
        clientId: session.clientId,
        sessionId: effSessionId,
        campusId: effCampusId,
        classId: effClassId,
        machineName: session.machineName
      },
      payload: isDispatch ? {
        ...basePayload,
        command: "machine_control_command",
        action: "set_stream_quality",
        commandType: "set_stream_quality"
      } : basePayload
    });
    return this.sendEnvelopeToClient(session.clientId, env);
  }
  buildSeatCacheKey(campusId, classId) {
    return `${campusId?.trim() || "campus_default"}::${classId?.trim() || "no_class"}`;
  }
  replayCachedSeatDisplaySync(session, correlationId) {
    const ctx = this.activeSeatContext;
    if (!ctx?.classId) return false;
    const ctxKey = this.buildSeatCacheKey(ctx.campusId, ctx.classId);
    const cached = this.lastDisplaySyncByContextClient.get(`${ctxKey}::${session.clientId}`);
    const hasOpenHelp = this.openHelpByClientId.has(session.clientId);
    const alreadyResolved = !hasOpenHelp && this.resolvedHelpClientIds.has(session.clientId);
    const payload = cached ? {
      uiMode: session.uiMode,
      lockState: cached.lockState ?? "unlocked",
      noticeText: cached.noticeText ?? "",
      unreadFilesCount: cached.unreadFilesCount ?? 0,
      className: ctx.className ?? cached.className,
      machineName: session.machineName,
      studentName: cached.studentName ?? "",
      studentNames: cached.studentNames ?? [],
      ...alreadyResolved ? { hasPendingHelp: false, helpResolved: true } : {}
    } : {
      uiMode: session.uiMode,
      lockState: "unlocked",
      noticeText: `L\u1EDBp ${ctx.className ?? ctx.classId} \xB7 ${session.machineName}: Ch\u01B0a g\xE1n h\u1ECDc sinh`,
      unreadFilesCount: 0,
      className: ctx.className,
      machineName: session.machineName,
      studentName: "",
      studentNames: [],
      ...alreadyResolved ? { hasPendingHelp: false, helpResolved: true } : {}
    };
    const syncEnv = createEnvelope({
      type: "display.sync",
      correlationId,
      session: {
        clientId: session.clientId,
        sessionId: ctx.sessionId ?? session.sessionId,
        machineName: session.machineName,
        campusId: ctx.campusId ?? session.campusId,
        classId: ctx.classId
      },
      payload
    });
    return this.sendEnvelopeToClient(session.clientId, syncEnv);
  }
  runHeartbeatSweep() {
    const timedOut = this.registry.sweepTimedOut(Date.now());
    for (const session of timedOut) {
      const ws = this.getSocket(session.clientId);
      const diag = ws ? this.socketDiagMap.get(ws) : void 0;
      const lastMsgAgeMs = diag?.lastInboundAtMs !== void 0 ? Date.now() - diag.lastInboundAtMs : -1;
      if (ws) {
        this.deleteSocket(session.clientId);
        this.closeSocketGracefully(
          ws,
          1001,
          `Heartbeat timeout > ${this.registry.offlineTimeoutMs}ms`,
          "server_heartbeat_timeout",
          session.clientId,
          session.machineName
        );
      }
      const timedOutKey = this.normalizeClientKey(session.clientId);
      const pendingImeTimer = this.pendingImeRestoreTimers.get(timedOutKey);
      if (pendingImeTimer) {
        clearTimeout(pendingImeTimer);
        this.pendingImeRestoreTimers.delete(timedOutKey);
      }
      this.activeImeDisabledClientIds.delete(timedOutKey);
      this.resetCursorStateForClient(session.clientId, "heartbeat_timeout");
      this.busBridge.emitClientPresence(
        session,
        "offline",
        `Heartbeat timeout > ${this.registry.offlineTimeoutMs}ms`
      );
      this.broadcastSseEvent("presence", {
        clientId: session.clientId,
        machineName: session.machineName,
        ipAddress: session.ipAddress,
        status: "offline",
        reason: `Heartbeat timeout > ${this.registry.offlineTimeoutMs}ms`,
        session: { ...session }
      });
      this.printLog(
        "warn",
        "sys",
        `Ng\u1EAFt k\u1EBFt n\u1ED1i do qu\xE1 h\u1EA1n heartbeat (connId=#${diag?.connId ?? "?"}, timeout=${this.registry.offlineTimeoutMs}ms, lastMsgAgeMs=${lastMsgAgeMs}, lastIn=${diag?.lastInboundType ?? "none"}, lastOut=${diag?.lastOutboundType ?? "none"})`,
        {
          clientId: session.clientId,
          machineName: session.machineName,
          ipAddress: session.ipAddress,
          type: "heartbeat.timeout"
        }
      );
    }
    const nowPingMs = Date.now();
    const pingPayload = Buffer.allocUnsafe(8);
    pingPayload.writeDoubleBE(nowPingMs, 0);
    for (const ws of this.socketsByClientId.values()) {
      if (ws.readyState === WebSocket2.OPEN) {
        const diag = this.socketDiagMap.get(ws);
        if (diag) {
          diag.lastPingSentAtMs = nowPingMs;
        }
        try {
          ws.ping(pingPayload);
        } catch {
        }
      }
    }
  }
  sendProtocolError(ws, errorCode, reason, suggestedFix) {
    if (ws.readyState !== WebSocket2.OPEN) return;
    const errEnv = createEnvelope({
      type: "command.ack",
      session: { clientId: this.clientIdBySocket.get(ws) ?? "unknown" },
      source: { role: "bridge", id: "lapmanager-lan-bridge" },
      payload: {
        status: "error",
        errorCode,
        reason,
        suggestedFix
      }
    });
    try {
      ws.send(JSON.stringify(errEnv));
    } catch {
    }
  }
  sendEnvelopeToClient(clientId, envelope) {
    const trimmedClientId = typeof clientId === "string" ? clientId.trim() : "";
    if (!trimmedClientId || trimmedClientId === "*" || trimmedClientId.toLowerCase() === "(missing-clientid)") {
      return false;
    }
    const ws = this.getSocket(trimmedClientId);
    if (!ws || ws.readyState !== WebSocket2.OPEN) return false;
    const session = this.registry.get(trimmedClientId);
    const shouldStampHelpResolvedOnSync = envelope.type === "display.sync" && !this.openHelpByClientId.has(clientId) && this.resolvedHelpClientIds.has(clientId);
    const shouldPreserveClientUiMode = envelope.type === "display.sync" && (this.preserveUiModeEnvelopes.has(envelope) || !isStudentAgentUiMode(envelope.payload.uiMode));
    const effectiveUiMode = envelope.type === "display.sync" ? shouldPreserveClientUiMode ? session?.uiMode ?? "top_bar" : normalizeUiMode(envelope.payload.uiMode, session?.uiMode ?? "top_bar") : void 0;
    const isExplicitClear = envelope.type === "display.sync" && (envelope.payload.explicitClear === true || envelope.payload.forceClear === true);
    const outgoingCtxKey = envelope.type === "display.sync" && envelope.session.classId ? this.buildSeatCacheKey(envelope.session.campusId, envelope.session.classId) : void 0;
    const cachedSeatSync = outgoingCtxKey ? this.lastDisplaySyncByContextClient.get(`${outgoingCtxKey}::${clientId}`) : void 0;
    const outgoingStudentNames = Array.isArray(envelope.payload.studentNames) ? envelope.payload.studentNames.filter(
      (n) => typeof n === "string" && n.trim().length > 0
    ) : [];
    const outgoingStudentName = typeof envelope.payload.studentName === "string" ? envelope.payload.studentName.trim() : "";
    const hasCachedStudents = Boolean(cachedSeatSync) && (Array.isArray(cachedSeatSync?.studentNames) && cachedSeatSync.studentNames.length > 0 || typeof cachedSeatSync?.studentName === "string" && cachedSeatSync.studentName.trim().length > 0);
    const shouldPreserveCachedSeats = envelope.type === "display.sync" && !isExplicitClear && outgoingStudentNames.length === 0 && outgoingStudentName.length === 0 && hasCachedStudents;
    const basePayload = envelope.type === "command.dispatch" ? normalizeCommandDispatchPayload(envelope.payload) : { ...envelope.payload };
    const effectiveCampusId = session?.campusAssignedBy === "teacher" && session.campusId ? session.campusId : resolveEffectiveCampusId(
      session?.campusId,
      this.activeSeatContext?.campusId ?? envelope.session.campusId
    ) ?? resolveEffectiveCampusId(
      envelope.session.campusId,
      this.activeSeatContext?.campusId
    );
    const effectiveClassId = session?.classId?.trim() || this.activeSeatContext?.classId?.trim() || envelope.session.classId?.trim() || void 0;
    const effectiveSessionId = resolveEffectiveSessionId(
      session?.sessionId,
      this.activeSeatContext?.sessionId,
      envelope.session.sessionId
    );
    const isRemoteInputMsg = envelope.type === "remote.input" || envelope.type === "input.mouse" || envelope.type === "input.keyboard";
    const rawPl = isPlainObject(envelope.payload) ? envelope.payload : {};
    const nestedPl = isPlainObject(rawPl.payload) && !Array.isArray(rawPl.payload) ? rawPl.payload : isPlainObject(rawPl.data) && !Array.isArray(rawPl.data) ? rawPl.data : {};
    const mergedInputPayload = {
      ...nestedPl,
      ...rawPl
    };
    const readStr = (v) => typeof v === "string" && v.trim().length > 0 ? v.trim() : void 0;
    const resolvedClientId = readStr(mergedInputPayload.clientId) || readStr(envelope.session.clientId) || clientId;
    const shouldStampContextIntoPayload = envelope.type === "command.dispatch" || envelope.type === "capture.config" || envelope.type === "screen.stream_policy" || envelope.type === "monitor.stream_quality" || envelope.type === "seat.self_selection_requested" || envelope.type === "seat.self_selection_closed";
    const readUnitCoord = (a, b) => {
      const v = typeof a === "number" && Number.isFinite(a) ? a : typeof b === "number" && Number.isFinite(b) ? b : void 0;
      if (v === void 0) return void 0;
      return Math.min(1, Math.max(0, Number(v.toFixed(4))));
    };
    const normX = isRemoteInputMsg ? readUnitCoord(mergedInputPayload.nx, mergedInputPayload.x) : void 0;
    const normY = isRemoteInputMsg ? readUnitCoord(mergedInputPayload.ny, mergedInputPayload.y) : void 0;
    const readRawText = (v) => typeof v === "string" && v.length > 0 ? v.normalize("NFC") : void 0;
    const imeClientKey = this.normalizeClientKey(resolvedClientId);
    const isRemoteStopMsg = envelope.type === "remote.stop";
    const isCaptureConfigMsg = envelope.type === "capture.config";
    const shouldSuspendImeOnConfig = isCaptureConfigMsg && mergedInputPayload.mode === "remote_control" && mergedInputPayload.paused !== true && mergedInputPayload.disableLocalIme !== false && mergedInputPayload.imeAction !== "restore";
    const shouldRestoreImeOnConfig = isCaptureConfigMsg && (mergedInputPayload.disableLocalIme === false || mergedInputPayload.imeAction === "restore" || mergedInputPayload.mode === "thumbnail" && mergedInputPayload.paused !== true && this.activeImeDisabledClientIds.has(imeClientKey));
    const isKeyboardReleaseAll = envelope.type === "input.keyboard" && mergedInputPayload.releaseAll === true;
    if (shouldSuspendImeOnConfig) {
      this.activeImeDisabledClientIds.add(imeClientKey);
    } else if (isRemoteStopMsg || shouldRestoreImeOnConfig || isKeyboardReleaseAll && mergedInputPayload.disableLocalIme !== true) {
      this.activeImeDisabledClientIds.delete(imeClientKey);
    }
    const enrichedPayload = {
      ...mergedInputPayload,
      ...shouldPreserveCachedSeats && cachedSeatSync ? {
        studentNames: cachedSeatSync.studentNames ?? [],
        studentName: cachedSeatSync.studentName ?? (cachedSeatSync.studentNames ?? []).join(", ")
      } : {},
      ...envelope.type === "display.sync" && effectiveUiMode ? { uiMode: effectiveUiMode } : {},
      ...shouldStampHelpResolvedOnSync ? { hasPendingHelp: false, helpResolved: true } : {},
      ...shouldSuspendImeOnConfig ? {
        disableLocalIme: true,
        imeMode: "neutral",
        imeAction: "suspend"
      } : {},
      ...shouldRestoreImeOnConfig ? {
        disableLocalIme: false,
        imeMode: "restore",
        imeAction: "restore"
      } : {},
      ...isRemoteStopMsg ? {
        releaseAll: true,
        releaseModifiers: true,
        releaseKeys: true,
        releaseMouseButtons: true,
        disableLocalIme: false,
        imeMode: "restore",
        imeAction: "restore"
      } : {},
      ...isRemoteInputMsg ? {
        clientId: resolvedClientId,
        ...normX !== void 0 ? { x: normX, nx: normX } : {},
        ...normY !== void 0 ? { y: normY, ny: normY } : {},
        ...envelope.type === "input.keyboard" ? {
          type: readStr(mergedInputPayload.type) ?? readStr(mergedInputPayload.inputType) ?? (mergedInputPayload.action === "up" ? "key_up" : mergedInputPayload.action === "press" ? "key_press" : mergedInputPayload.action === "text" ? "text_input" : "key_down"),
          ctrl: Boolean(mergedInputPayload.ctrl ?? mergedInputPayload.ctrlKey),
          alt: Boolean(mergedInputPayload.alt ?? mergedInputPayload.altKey),
          shift: Boolean(mergedInputPayload.shift ?? mergedInputPayload.shiftKey),
          meta: Boolean(mergedInputPayload.meta ?? mergedInputPayload.metaKey),
          ctrlKey: Boolean(mergedInputPayload.ctrl ?? mergedInputPayload.ctrlKey),
          altKey: Boolean(mergedInputPayload.alt ?? mergedInputPayload.altKey),
          shiftKey: Boolean(mergedInputPayload.shift ?? mergedInputPayload.shiftKey),
          metaKey: Boolean(mergedInputPayload.meta ?? mergedInputPayload.metaKey),
          ...isKeyboardReleaseAll ? {
            releaseAll: true,
            releaseModifiers: true,
            releaseKeys: true,
            disableLocalIme: typeof mergedInputPayload.disableLocalIme === "boolean" ? mergedInputPayload.disableLocalIme : false,
            imeMode: mergedInputPayload.disableLocalIme === true ? "neutral" : "restore",
            imeAction: mergedInputPayload.disableLocalIme === true ? "suspend" : "restore"
          } : {},
          ...mergedInputPayload.type === "text_input" || mergedInputPayload.inputType === "text_input" || mergedInputPayload.action === "text" ? (() => {
            const normalizedText = readRawText(mergedInputPayload.text) ?? readRawText(mergedInputPayload.char) ?? readRawText(mergedInputPayload.key);
            return normalizedText !== void 0 ? {
              key: normalizedText,
              text: normalizedText,
              char: normalizedText,
              unicode: true
            } : { unicode: true };
          })() : {}
        } : {}
      } : {},
      ...shouldStampContextIntoPayload ? {
        clientId: resolvedClientId,
        ...effectiveCampusId ? { campusId: effectiveCampusId } : {},
        ...effectiveClassId ? { classId: effectiveClassId } : {},
        ...effectiveSessionId ? { sessionId: effectiveSessionId } : {}
      } : {}
    };
    const resolvedSessionKey = this.registry.resolveClientIdsByTargets([resolvedClientId])[0] || resolvedClientId;
    const sessionByResolved = this.registry.get(resolvedSessionKey) ?? session;
    const enrichedSession = {
      ...envelope.session,
      clientId: resolvedClientId,
      ...effectiveSessionId ? { sessionId: effectiveSessionId } : {},
      ...effectiveCampusId ? { campusId: effectiveCampusId } : {},
      ...effectiveClassId ? { classId: effectiveClassId } : {},
      machineName: sessionByResolved?.machineName ?? envelope.session.machineName
    };
    const enriched = {
      ...envelope,
      session: enrichedSession,
      payload: enrichedPayload
    };
    if (enriched.type === "display.sync" && !isExplicitClear) {
      const rawNotice = typeof enriched.payload.noticeText === "string" ? enriched.payload.noticeText.trim() : "";
      const normalizedNoticeForDedupe = rawNotice.endsWith(": Ch\u01B0a g\xE1n h\u1ECDc sinh") ? "" : rawNotice;
      const fingerprint = JSON.stringify({
        uiMode: enriched.payload.uiMode ?? "",
        lockState: enriched.payload.lockState ?? "",
        noticeText: normalizedNoticeForDedupe,
        unreadFilesCount: enriched.payload.unreadFilesCount ?? 0,
        className: enriched.payload.className ?? "",
        machineName: enriched.payload.machineName ?? "",
        studentName: enriched.payload.studentName ?? "",
        studentNames: Array.isArray(enriched.payload.studentNames) ? enriched.payload.studentNames : [],
        hasPendingHelp: enriched.payload.hasPendingHelp ?? null,
        helpResolved: enriched.payload.helpResolved ?? null,
        campusId: enriched.session.campusId ?? "",
        classId: enriched.session.classId ?? "",
        sessionId: enriched.session.sessionId ?? ""
      });
      const prevSync = this.lastSentDisplaySyncByClientId.get(clientId);
      const nowMs = Date.now();
      if (prevSync && prevSync.fingerprint === fingerprint && nowMs - prevSync.sentAtMs < 1500) {
        return true;
      }
      this.lastSentDisplaySyncByClientId.set(clientId, {
        fingerprint,
        sentAtMs: nowMs
      });
    }
    try {
      ws.send(JSON.stringify(enriched));
      const outDiag = this.socketDiagMap.get(ws);
      if (outDiag) {
        outDiag.lastOutboundType = enriched.type;
      }
      this.registry.recordOutboundPacket(clientId);
      {
        const readStr2 = (v) => typeof v === "string" && v.trim().length > 0 ? v.trim() : void 0;
        const txReqId = readStr2(enriched.requestId) ?? readStr2(enriched.payload.requestId) ?? readStr2(enriched.payload.helpId) ?? readStr2(enriched.correlationId);
        const expectsAck = enriched.type === "help.resolved" || enriched.type === "command.dispatch" || enriched.type === "capture.config" || enriched.type === "screen.stream_policy" || enriched.type === "monitor.stream_quality" || enriched.type === "seat.self_selection_requested" || enriched.type === "seat.self_selection_closed" || enriched.type === "game.force_stop" || enriched.type === "game.leaderboard_final";
        if (expectsAck && txReqId) {
          if (this.outboundCmdSentAtByCorrKey.size > 400) {
            const firstKey = this.outboundCmdSentAtByCorrKey.keys().next().value;
            if (firstKey) this.outboundCmdSentAtByCorrKey.delete(firstKey);
          }
          this.outboundCmdSentAtByCorrKey.set(
            `${this.normalizeClientKey(trimmedClientId)}::${txReqId}`,
            Date.now()
          );
        }
        if (!isRemoteInputMsg) {
          this.recordAndBroadcastDebugPacket({
            id: generateMessageId("tx"),
            timestamp: enriched.timestamp,
            direction: "TX",
            clientId,
            machineName: session?.machineName ?? enriched.session.machineName,
            type: enriched.type,
            messageId: enriched.messageId,
            ...txReqId ? { requestId: txReqId } : {},
            ...enriched.correlationId ? { correlationId: enriched.correlationId } : {},
            ackStatus: expectsAck ? "pending" : "none",
            payload: enriched.payload,
            envelope: enriched
          });
        } else {
          const actionToken = typeof enriched.payload.action === "string" ? enriched.payload.action : "";
          const isMoveOnly = enriched.type !== "input.keyboard" && (actionToken === "move" || enriched.payload.inputType === "mouse_move");
          const epochTag = typeof enriched.payload.sessionEpoch === "number" ? ` epoch=${enriched.payload.sessionEpoch}` : "";
          const seqTag = typeof enriched.payload.seq === "number" ? ` seq=${enriched.payload.seq}` : "";
          const corrTag = txReqId ? ` corrId=${txReqId}` : "";
          const px = typeof enriched.payload.nx === "number" ? enriched.payload.nx.toFixed(4) : typeof enriched.payload.x === "number" ? enriched.payload.x.toFixed(4) : "-";
          const py = typeof enriched.payload.ny === "number" ? enriched.payload.ny.toFixed(4) : typeof enriched.payload.y === "number" ? enriched.payload.y.toFixed(4) : "-";
          const btnTag = typeof enriched.payload.button === "string" ? ` button=${enriched.payload.button}` : "";
          const keyTypeTag = typeof enriched.payload.type === "string" && enriched.payload.type.trim() ? ` type=${enriched.payload.type.trim()}` : "";
          const keyCodeTag = typeof enriched.payload.keyCode === "number" && Number.isFinite(enriched.payload.keyCode) ? ` keyCode=${enriched.payload.keyCode}` : "";
          const charTag = typeof enriched.payload.char === "string" && enriched.payload.char.length > 0 ? ` char=${enriched.payload.char}` : "";
          const unicodeTag = enriched.payload.unicode === true ? " unicode=true" : "";
          const releaseTag = enriched.payload.releaseAll === true ? " releaseAll=true" : "";
          const imeTag = typeof enriched.payload.disableLocalIme === "boolean" ? ` disableLocalIme=${enriched.payload.disableLocalIme}` : "";
          const modStr = `${enriched.payload.ctrl || enriched.payload.ctrlKey ? "C" : ""}${enriched.payload.alt || enriched.payload.altKey ? "A" : ""}${enriched.payload.shift || enriched.payload.shiftKey ? "S" : ""}${enriched.payload.meta || enriched.payload.metaKey ? "M" : ""}`;
          const modTag = modStr ? ` mod=${modStr}` : "";
          const detail = enriched.type === "input.keyboard" ? `action=${actionToken || "-"}${keyTypeTag} key=${String(enriched.payload.key ?? "")} code=${String(enriched.payload.code ?? "")}${keyCodeTag}${charTag}${unicodeTag}${releaseTag}${imeTag}${modTag}` : `action=${actionToken || "-"} x=${px} y=${py} nx=${px} ny=${py}${btnTag}`;
          if (!isMoveOnly) {
            console.log(
              `[TX] ${enriched.type} clientId=${clientId}${epochTag}${seqTag}${corrTag} ${detail}`
            );
          } else {
            this.remoteInputLogCountSinceLast += 1;
            const nowLogMs = Date.now();
            if (nowLogMs - this.lastRemoteInputLogAtMs >= 500) {
              const count = this.remoteInputLogCountSinceLast;
              this.lastRemoteInputLogAtMs = nowLogMs;
              this.remoteInputLogCountSinceLast = 0;
              console.log(
                `[TX] ${enriched.type} clientId=${clientId}${epochTag}${seqTag} ${detail} [${count}/0.5s]`
              );
            }
          }
        }
      }
      if (enriched.type === "remote.stop") {
        this.resetCursorStateForClient(clientId, "remote.stop");
      } else if (enriched.type === "capture.config" && enriched.payload.mode === "thumbnail" && enriched.payload.paused !== true && this.lastCursorSeqByClientId.has(clientId.trim().toLowerCase())) {
        this.resetCursorStateForClient(clientId, "restore_thumbnail");
      }
      if (envelope.type === "display.sync") {
        const hasSeatPayload = Boolean(enriched.session.classId) || Boolean(enriched.payload.className) || Array.isArray(enriched.payload.studentNames) || typeof enriched.payload.studentName === "string";
        if (hasSeatPayload) {
          const cachedPayload = normalizeDisplaySyncPayload(
            enriched.payload,
            effectiveUiMode ?? session?.uiMode
          );
          const effCampusId = enriched.session.campusId;
          const effClassId = enriched.session.classId;
          if (effClassId) {
            this.activeSeatContext = {
              campusId: effCampusId,
              classId: effClassId,
              className: cachedPayload.className ?? this.activeSeatContext?.className,
              sessionId: enriched.session.sessionId
            };
            const ctxKey = this.buildSeatCacheKey(effCampusId, effClassId);
            const hasNames = Array.isArray(cachedPayload.studentNames) && cachedPayload.studentNames.length > 0 || Boolean(cachedPayload.studentName && cachedPayload.studentName.trim().length > 0);
            if (isExplicitClear || hasNames || !this.lastDisplaySyncByContextClient.has(`${ctxKey}::${clientId}`)) {
              this.lastDisplaySyncByContextClient.set(`${ctxKey}::${clientId}`, cachedPayload);
            }
          }
        }
        const nextMode = effectiveUiMode ?? session?.uiMode ?? "top_bar";
        const updated = this.registry.setUiMode(clientId, nextMode);
        if (updated) {
          this.busBridge.emitClientUiStateChanged(updated, "display.sync");
        }
      }
      if (envelope.type !== "heartbeat.ack") {
        this.printLog("info", "out", `${envelope.type} \u2192 ${clientId}`, {
          clientId,
          machineName: session?.machineName,
          ipAddress: session?.ipAddress ?? this.socketIpMap.get(ws),
          type: envelope.type
        });
      }
      return true;
    } catch (err) {
      this.printLog(
        "error",
        "sys",
        `G\u1EEDi g\xF3i tin th\u1EA5t b\u1EA1i (${err instanceof Error ? err.message : "unknown"})`,
        {
          clientId,
          machineName: session?.machineName,
          ipAddress: session?.ipAddress,
          type: "ws.send_error"
        }
      );
      return false;
    }
  }
  resendPendingHelpResolution(clientId, session) {
    const pending = this.pendingHelpResolutionsByClientId.get(clientId);
    if (!pending) return false;
    const envelope = createEnvelope({
      type: "help.resolved",
      correlationId: pending.helpId,
      requestId: pending.helpId,
      session: {
        clientId,
        sessionId: pending.sessionId,
        machineName: session?.machineName ?? this.registry.get(clientId)?.machineName
      },
      payload: {
        helpId: pending.helpId,
        clientId: pending.clientId,
        sessionId: pending.sessionId,
        resolvedBy: "teacher",
        hasPendingHelp: false,
        helpResolved: true
      }
    });
    const ok = this.sendEnvelopeToClient(clientId, envelope);
    if (ok) {
      this.printLog(
        "info",
        "sys",
        `\u0110\xE3 \u0111\u1ED3ng b\u1ED9 l\u1EA1i help.resolved sau reconnect (helpId=${pending.helpId})`,
        {
          clientId,
          machineName: session?.machineName ?? this.registry.get(clientId)?.machineName,
          ipAddress: session?.ipAddress ?? this.registry.get(clientId)?.ipAddress,
          type: "help.resolved.resync"
        }
      );
    }
    return ok;
  }
  getOpenHelpRecord(clientId) {
    return this.openHelpByClientId.get(clientId);
  }
  describeTargetFailure(clientId) {
    const trimmed = clientId.trim();
    if (!trimmed || trimmed === "*" || trimmed.toLowerCase() === "(missing-clientid)") {
      return {
        errorCode: "MISSING_CLIENT_ID",
        reason: "Thi\u1EBFu clientId h\u1EE3p l\u1EC7 \u2014 kh\xF4ng th\u1EC3 g\u1EEDi l\u1EC7nh."
      };
    }
    const session = this.registry.get(trimmed);
    const ws = this.getSocket(trimmed);
    if (!session) {
      return {
        errorCode: "CLIENT_NOT_REGISTERED",
        reason: `Kh\xF4ng t\xECm th\u1EA5y phi\xEAn LAN cho clientId="${trimmed}" (m\xE1y con ch\u01B0a k\u1EBFt n\u1ED1i ho\u1EB7c ch\u01B0a g\u1EEDi client.register).`
      };
    }
    if (!ws) {
      return {
        errorCode: "SOCKET_MISSING",
        reason: `M\xE1y con ${session.machineName} (${trimmed}) ch\u01B0a c\xF3 socket WebSocket \u0111ang m\u1EDF (status=${session.status}).`
      };
    }
    if (ws.readyState !== WebSocket2.OPEN) {
      return {
        errorCode: "SOCKET_NOT_OPEN",
        reason: `Socket c\u1EE7a ${session.machineName} (${trimmed}) ch\u01B0a s\u1EB5n s\xE0ng (readyState=${ws.readyState}, status=${session.status}).`
      };
    }
    return {
      errorCode: "SEND_FAILED",
      reason: `Kh\xF4ng th\u1EC3 g\u1EEDi khung WebSocket t\u1EDBi ${session.machineName} (${trimmed}).`
    };
  }
  dispatchDownlink(input) {
    if (input.type === "help.resolved") {
      const readStr = (v) => typeof v === "string" && v.trim().length > 0 ? v.trim() : void 0;
      const resolvedIds = new Set(
        this.registry.resolveClientIdsByTargets(input.targetMachineIds)
      );
      if (input.targetMachineIds && input.targetMachineIds.length > 0) {
        for (const rawId of input.targetMachineIds) {
          const id = rawId.trim();
          if (id && id !== "*") resolvedIds.add(id);
        }
      } else if (resolvedIds.size === 0) {
        for (const id of this.openHelpByClientId.keys()) resolvedIds.add(id);
      }
      let sentCount2 = 0;
      let lastMessageId = "";
      let lastHelpId = "";
      const skippedTargets2 = [];
      const now = (/* @__PURE__ */ new Date()).toISOString();
      for (const clientId of resolvedIds) {
        const openHelp = this.openHelpByClientId.get(clientId);
        const session = this.registry.get(clientId);
        const helpId = readStr(input.requestId) ?? readStr(input.payload.helpId) ?? readStr(input.payload.requestId) ?? readStr(input.correlationId) ?? openHelp?.helpId ?? generateMessageId("help");
        const readRealSessionId = (v) => {
          const s = readStr(v);
          return s && s !== "default" ? s : void 0;
        };
        const sessionId = readRealSessionId(input.payload.sessionId) ?? readRealSessionId(input.session?.sessionId) ?? readRealSessionId(openHelp?.sessionId) ?? readRealSessionId(session?.sessionId) ?? "default";
        this.openHelpByClientId.delete(clientId);
        this.resolvedHelpClientIds.add(clientId);
        this.pendingHelpResolutionsByClientId.set(clientId, {
          helpId,
          clientId,
          sessionId,
          resolvedBy: "teacher",
          resolvedAt: now
        });
        const envelope2 = createEnvelope({
          type: "help.resolved",
          correlationId: helpId,
          requestId: helpId,
          session: {
            clientId,
            sessionId,
            machineName: session?.machineName
          },
          payload: {
            helpId,
            clientId,
            sessionId,
            resolvedBy: "teacher",
            hasPendingHelp: false,
            helpResolved: true
          }
        });
        lastMessageId = envelope2.messageId;
        lastHelpId = helpId;
        if (this.sendEnvelopeToClient(clientId, envelope2)) {
          sentCount2 += 1;
        } else {
          skippedTargets2.push({ clientId, ...this.describeTargetFailure(clientId) });
        }
      }
      return {
        messageId: lastMessageId || generateMessageId("msg"),
        sentCount: sentCount2,
        ...lastHelpId ? { helpId: lastHelpId } : {},
        ...skippedTargets2.length > 0 ? { skippedTargets: skippedTargets2, reason: skippedTargets2.map((s) => s.reason).join(" | ") } : {}
      };
    }
    const hasExplicitUiMode = input.type === "display.sync" && isStudentAgentUiMode(input.payload.uiMode);
    const singleTargetSession = input.targetMachineIds?.length === 1 ? this.registry.get(input.targetMachineIds[0]) : void 0;
    const rawCampusId = typeof input.payload.campusId === "string" && input.payload.campusId.trim() ? input.payload.campusId.trim() : void 0;
    const rawClassId = typeof input.payload.classId === "string" && input.payload.classId.trim() ? input.payload.classId.trim() : void 0;
    const rawSessionId = typeof input.payload.sessionId === "string" && input.payload.sessionId.trim() ? input.payload.sessionId.trim() : void 0;
    const effCampusId = singleTargetSession?.campusAssignedBy === "teacher" && singleTargetSession.campusId ? singleTargetSession.campusId : resolveEffectiveCampusId(
      singleTargetSession?.campusId,
      this.activeSeatContext?.campusId ?? input.session?.campusId ?? rawCampusId
    ) ?? resolveEffectiveCampusId(
      input.session?.campusId ?? rawCampusId,
      this.activeSeatContext?.campusId
    );
    const effClassId = singleTargetSession?.classId?.trim() || this.activeSeatContext?.classId?.trim() || input.session?.classId?.trim() || rawClassId;
    const effSessionId = resolveEffectiveSessionId(
      singleTargetSession?.sessionId,
      this.activeSeatContext?.sessionId,
      input.session?.sessionId,
      rawSessionId
    );
    const payload = input.type === "display.sync" ? normalizeDisplaySyncPayload(input.payload, singleTargetSession?.uiMode) : input.type === "command.dispatch" ? normalizeCommandDispatchPayload(input.payload) : input.payload;
    if (input.type === "display.sync") {
      const ds = payload;
      if (effClassId) {
        this.activeSeatContext = {
          campusId: effCampusId,
          classId: effClassId,
          className: ds.className,
          sessionId: effSessionId
        };
      }
    }
    const envelope = createEnvelope({
      type: input.type,
      correlationId: input.correlationId ?? input.requestId,
      requestId: input.requestId,
      session: {
        clientId: input.targetMachineIds?.length === 1 ? input.targetMachineIds[0] : "*",
        sessionId: effSessionId,
        campusId: effCampusId,
        classId: effClassId
      },
      payload
    });
    if (input.type === "display.sync" && !hasExplicitUiMode) {
      this.preserveUiModeEnvelopes.add(envelope);
    }
    const rawInputTargets = input.targetMachineIds ?? [];
    const hasWildcardTarget = rawInputTargets.some(
      (t) => typeof t === "string" && t.trim() === "*"
    );
    const missingClientTargets = rawInputTargets.filter(
      (t) => typeof t === "string" && t.trim().toLowerCase() === "(missing-clientid)"
    );
    const rawTargets = rawInputTargets.map((t) => typeof t === "string" ? t.trim() : "").filter((t) => t.length > 0 && t !== "*" && t.toLowerCase() !== "(missing-clientid)");
    const isBackground = isBackgroundStreamCommand(input.type, payload);
    const isNonLanDemoTarget = (t) => isSimulatedClientId(t) || isSampleMachineId(t) && !this.registry.get(t);
    const simulatedIds = rawTargets.filter((t) => isNonLanDemoTarget(t));
    const explicitTargets = rawTargets.filter((t) => !isNonLanDemoTarget(t));
    const hadExplicitOnlyInvalidTargets = rawInputTargets.length > 0 && !hasWildcardTarget && rawTargets.length === 0;
    let resolvedClientIds = hadExplicitOnlyInvalidTargets ? [] : explicitTargets.length > 0 || rawTargets.length === 0 ? this.registry.resolveClientIdsByTargets(
      explicitTargets.length > 0 ? explicitTargets : void 0
    ) : [];
    if (isBackground && rawTargets.length === 0 && !hadExplicitOnlyInvalidTargets) {
      resolvedClientIds = resolvedClientIds.filter(
        (cid) => this.registry.get(cid)?.status === "online"
      );
    }
    const skippedTargets = [];
    for (const simId of simulatedIds) {
      skippedTargets.push({
        clientId: simId,
        errorCode: isSampleMachineId(simId) ? "SAMPLE_MACHINE_SKIPPED" : "SIMULATED_CLIENT_SKIPPED",
        reason: isSampleMachineId(simId) ? `B\u1ECF qua m\xE1y m\u1EABu ch\u01B0a k\u1EBFt n\u1ED1i LAN (${simId}).` : `B\u1ECF qua m\xE1y gi\u1EA3 l\u1EADp (${simId}) khi ph\xE1t l\u1EC7nh ${input.type}.`
      });
    }
    let sentCount = 0;
    const isCompatCaptureInput = CAPTURE_COMPAT_COMMANDS.includes(input.type) || input.type === "command.dispatch" && (payload.action === "set_stream_quality" || payload.commandType === "set_stream_quality");
    const isSoloOrRemoteCapture = isCompatCaptureInput && (payload.mode === "remote_control" || payload.paused === true || payload.priority === "focused");
    if (isCompatCaptureInput && !isSoloOrRemoteCapture) {
      const nextMode = payload.mode === "500ms" || payload.mode === "1000ms" || payload.mode === "auto" ? payload.mode : this.activeCapturePolicy.mode;
      const nextInterval = typeof payload.effectiveIntervalMs === "number" && payload.effectiveIntervalMs > 0 ? payload.effectiveIntervalMs : nextMode === "500ms" ? 500 : nextMode === "1000ms" ? 1e3 : this.activeCapturePolicy.effectiveIntervalMs;
      const nextQuality = payload.qualityHint === "auto" || payload.qualityHint === "low" || payload.qualityHint === "medium" || payload.qualityHint === "high" ? payload.qualityHint : payload.quality === "auto" || payload.quality === "low" || payload.quality === "medium" || payload.quality === "high" ? payload.quality : this.activeCapturePolicy.qualityHint;
      const nextFps = typeof payload.fps === "number" && payload.fps > 0 ? payload.fps : Math.max(0.5, Math.round(1e3 / Math.max(200, nextInterval) * 10) / 10);
      const nextMaxWidth = typeof payload.maxWidth === "number" && payload.maxWidth > 0 ? payload.maxWidth : this.activeCapturePolicy.maxWidth;
      this.activeCapturePolicy = {
        mode: nextMode,
        effectiveIntervalMs: nextInterval,
        qualityHint: nextQuality,
        fps: nextFps,
        maxWidth: nextMaxWidth
      };
    }
    const buildEnvelopeForClient = (clientId) => {
      if (!isCompatCaptureInput) return envelope;
      const requestedCmd = input.type === "command.dispatch" ? "set_stream_quality" : input.type;
      const compatCmd = this.registry.resolveCaptureCommand(clientId, requestedCmd);
      if (compatCmd === requestedCmd) return envelope;
      const clientSess = this.registry.get(clientId);
      const compatType = compatCmd === "set_stream_quality" ? "command.dispatch" : compatCmd;
      const compatPayload = compatCmd === "set_stream_quality" ? {
        ...payload,
        command: "machine_control_command",
        action: "set_stream_quality",
        commandType: "set_stream_quality",
        compatFrom: requestedCmd
      } : {
        ...payload,
        compatFrom: requestedCmd
      };
      return createEnvelope({
        type: compatType,
        correlationId: envelope.correlationId,
        requestId: envelope.requestId,
        session: {
          clientId,
          sessionId: resolveEffectiveSessionId(
            clientSess?.sessionId,
            this.activeSeatContext?.sessionId,
            effSessionId
          ),
          campusId: resolveEffectiveCampusId(
            clientSess?.campusId,
            this.activeSeatContext?.campusId ?? effCampusId
          ) ?? effCampusId,
          classId: clientSess?.classId ?? this.activeSeatContext?.classId ?? effClassId,
          machineName: clientSess?.machineName
        },
        payload: compatPayload
      });
    };
    if (hadExplicitOnlyInvalidTargets || missingClientTargets.length > 0) {
      skippedTargets.push({
        clientId: "(missing-clientId)",
        errorCode: "MISSING_CLIENT_ID",
        reason: "Thi\u1EBFu clientId h\u1EE3p l\u1EC7 \u2014 \u0111\xE3 ch\u1EB7n g\u1EEDi \u1EDF t\u1EA7ng LAN-Bridge."
      });
    }
    if (explicitTargets.length > 0 && resolvedClientIds.length === 0) {
      for (const rawId of explicitTargets) {
        const fail = this.describeTargetFailure(rawId);
        skippedTargets.push({ clientId: rawId, ...fail });
        if (!isBackground) {
          this.printLog("warn", "sys", `B\u1ECF qua l\u1EC7nh ${input.type}: ${fail.reason}`, {
            clientId: rawId,
            type: `tx_skipped:${fail.errorCode}`
          });
        }
      }
    } else if (resolvedClientIds.length === 0) {
      if (!isBackground && simulatedIds.length === 0 && !hadExplicitOnlyInvalidTargets) {
        const reason = "Ch\u01B0a c\xF3 m\xE1y con n\xE0o k\u1EBFt n\u1ED1i v\u1EDBi LAN-Bridge.";
        skippedTargets.push({ clientId: "*", errorCode: "NO_CONNECTED_CLIENTS", reason });
      }
    } else {
      let dedupedCount = 0;
      const isDiscreteRc = this.isDiscreteRemoteInput(input.type, payload);
      const nowDedupMs = isDiscreteRc ? Date.now() : 0;
      if (isDiscreteRc) {
        this.pruneRcDedupCache(nowDedupMs);
      }
      const readNonEmpty = (v) => typeof v === "string" && v.trim().length > 0 ? v.trim() : void 0;
      const rawCorrId = readNonEmpty(input.correlationId) ?? readNonEmpty(input.requestId) ?? readNonEmpty(payload.commandId) ?? readNonEmpty(payload.correlationId) ?? readNonEmpty(payload.requestId);
      const rawCommandId = readNonEmpty(payload.commandId) ?? rawCorrId;
      const rawEpoch = typeof payload.sessionEpoch === "number" && Number.isFinite(payload.sessionEpoch) ? payload.sessionEpoch : void 0;
      const rawSeq = typeof payload.seq === "number" && Number.isFinite(payload.seq) ? payload.seq : void 0;
      const isHoverPolicyEnvelope = isCompatCaptureInput && !isSoloOrRemoteCapture && (payload.hoverPreview === true || payload.priority === "hover" || typeof input.correlationId === "string" && input.correlationId.startsWith("stream_hover_") || typeof input.requestId === "string" && input.requestId.startsWith("stream_hover_"));
      for (const clientId of resolvedClientIds) {
        if (isHoverPolicyEnvelope && this.viewerSocketsByClientId.has(this.normalizeClientKey(clientId))) {
          continue;
        }
        const targetEnvelope = buildEnvelopeForClient(clientId);
        if (isDiscreteRc) {
          const idPart = rawCorrId ? `id:${rawCorrId}` : rawEpoch !== void 0 && rawSeq !== void 0 ? `es:${rawEpoch}:${rawSeq}` : void 0;
          const dedupKey = idPart ? `${clientId.trim().toLowerCase()}::${targetEnvelope.type}::${idPart}` : void 0;
          if (dedupKey) {
            const cached = this.rcCommandDedupCache.get(dedupKey);
            if (cached && cached.expiresAtMs > nowDedupMs) {
              dedupedCount += 1;
              console.log(
                `[TX] DEDUP_IGNORED ${targetEnvelope.type} clientId=${clientId}` + (rawEpoch !== void 0 ? ` epoch=${rawEpoch}` : "") + (rawSeq !== void 0 ? ` seq=${rawSeq}` : "") + (rawCorrId ? ` corrId=${rawCorrId}` : "") + ` ack=ignored reason=duplicate_within_${_LanBridgeServer.RC_DEDUP_TTL_MS}ms`
              );
              const cachedAck = {
                ...cached.ack,
                deduped: true,
                status: "ack_ok",
                ackStatus: "ignored",
                reason: "ignored (duplicate within TTL)",
                timestamp: new Date(nowDedupMs).toISOString()
              };
              const targetSess = this.registry.get(clientId);
              this.broadcastSseEvent("uplink", {
                type: "command.ack",
                clientId,
                machineName: targetSess?.machineName ?? clientId,
                ...rawCorrId ? { correlationId: rawCorrId } : {},
                ...rawCommandId ? { requestId: rawCommandId } : {},
                envelope: {
                  type: "command.ack",
                  messageId: generateMessageId("ack_dedup"),
                  ...rawCorrId ? { correlationId: rawCorrId } : {},
                  ...rawCommandId ? { requestId: rawCommandId } : {},
                  timestamp: new Date(nowDedupMs).toISOString(),
                  session: {
                    clientId,
                    sessionId: targetSess?.sessionId ?? effSessionId,
                    campusId: targetSess?.campusId ?? effCampusId,
                    classId: targetSess?.classId ?? effClassId,
                    machineName: targetSess?.machineName
                  },
                  payload: cachedAck
                }
              });
              continue;
            }
          }
          if (this.sendEnvelopeToClient(clientId, targetEnvelope)) {
            sentCount += 1;
            if (dedupKey) {
              this.rcCommandDedupCache.set(dedupKey, {
                expiresAtMs: nowDedupMs + _LanBridgeServer.RC_DEDUP_TTL_MS,
                messageId: targetEnvelope.messageId,
                clientId,
                correlationId: rawCorrId,
                commandId: rawCommandId,
                ack: {
                  clientId,
                  ...rawCorrId ? { correlationId: rawCorrId } : {},
                  ...rawCommandId ? { commandId: rawCommandId, requestId: rawCommandId } : {},
                  type: targetEnvelope.type,
                  action: payload.action,
                  status: "ack_ok"
                }
              });
            }
          } else {
            const fail = this.describeTargetFailure(clientId);
            skippedTargets.push({ clientId, ...fail });
            if (!isBackground) {
              this.printLog("warn", "sys", `Kh\xF4ng g\u1EEDi \u0111\u01B0\u1EE3c ${input.type}: ${fail.reason}`, {
                clientId,
                type: `tx_skipped:${fail.errorCode}`
              });
            }
          }
          continue;
        }
        if (this.sendEnvelopeToClient(clientId, targetEnvelope)) {
          sentCount += 1;
        } else {
          const fail = this.describeTargetFailure(clientId);
          skippedTargets.push({ clientId, ...fail });
          if (!isBackground) {
            this.printLog("warn", "sys", `Kh\xF4ng g\u1EEDi \u0111\u01B0\u1EE3c ${input.type}: ${fail.reason}`, {
              clientId,
              type: `tx_skipped:${fail.errorCode}`
            });
          }
        }
      }
      if (dedupedCount > 0 && sentCount === 0 && skippedTargets.length === 0) {
        return {
          messageId: envelope.messageId,
          sentCount: 0,
          deduped: true,
          dedupedCount,
          ackStatus: "ignored"
        };
      }
      if (explicitTargets.length > 0 && resolvedClientIds.length < explicitTargets.length) {
        for (const rawId of explicitTargets) {
          const lower = rawId.toLowerCase();
          const matched = resolvedClientIds.some((cid) => {
            if (cid === rawId || cid.toLowerCase() === lower) return true;
            const s = this.registry.get(cid);
            return Boolean(
              s && (s.machineName.toLowerCase() === lower || s.previousMachineNames.some((n) => n.toLowerCase() === lower))
            );
          });
          if (!matched) {
            const fail = this.describeTargetFailure(rawId);
            skippedTargets.push({ clientId: rawId, ...fail });
          }
        }
      }
    }
    if (isBackground && skippedTargets.length > 0) {
      this.printLog(
        "info",
        "sys",
        `L\u1EC7nh n\u1EC1n ${input.type}: \u0111\xE3 g\u1EEDi ${sentCount} m\xE1y LAN, b\u1ECF qua ${skippedTargets.length} m\xE1y ch\u01B0a \u0111\u0103ng k\xFD/m\xF4 ph\u1ECFng.`,
        { type: `bg_summary:${input.type}` }
      );
    }
    const summaryReason = isBackground && skippedTargets.length > 0 ? `B\u1ECF qua ${skippedTargets.length} m\xE1y ch\u01B0a \u0111\u0103ng k\xFD LAN / gi\u1EA3 l\u1EADp cho l\u1EC7nh n\u1EC1n ${input.type}.` : skippedTargets.map((s) => s.reason).join(" | ");
    return {
      messageId: envelope.messageId,
      sentCount,
      ...skippedTargets.length > 0 ? {
        skippedTargets,
        skippedCount: skippedTargets.length,
        background: isBackground,
        reason: summaryReason
      } : {}
    };
  }
  sendToTargets(envelope, targetMachineIds) {
    if (envelope.type === "help.resolved") {
      return this.dispatchDownlink({
        type: "help.resolved",
        payload: envelope.payload,
        targetMachineIds,
        correlationId: envelope.correlationId,
        requestId: envelope.requestId,
        session: {
          sessionId: envelope.session.sessionId,
          campusId: envelope.session.campusId,
          classId: envelope.session.classId
        }
      }).sentCount;
    }
    const rawList = targetMachineIds ?? [];
    const hasWildcard = rawList.some((t) => typeof t === "string" && t.trim() === "*");
    const cleanTargets = rawList.map((t) => typeof t === "string" ? t.trim() : "").filter((t) => t.length > 0 && t !== "*" && t.toLowerCase() !== "(missing-clientid)");
    if (rawList.length > 0 && !hasWildcard && cleanTargets.length === 0) {
      return 0;
    }
    const targetIds = this.registry.resolveClientIdsByTargets(
      cleanTargets.length > 0 ? cleanTargets : void 0
    );
    let sentCount = 0;
    for (const clientId of targetIds) {
      if (this.sendEnvelopeToClient(clientId, envelope)) {
        sentCount += 1;
      }
    }
    return sentCount;
  }
  sendDisplaySync(payload, targetMachineIds) {
    const normalized = normalizeDisplaySyncPayload(payload);
    const env = createEnvelope({
      type: "display.sync",
      session: { clientId: "*" },
      payload: normalized
    });
    return this.sendToTargets(env, targetMachineIds);
  }
  recallHiddenClients(targetUiMode = "top_bar", noticeText = "") {
    const mode = targetUiMode === "hidden" ? "top_bar" : targetUiMode;
    const hiddenIds = this.registry.getHiddenClientIds(true);
    if (hiddenIds.length === 0) {
      return { sentCount: 0, recalledClientIds: [] };
    }
    const sentCount = this.sendDisplaySync(
      {
        uiMode: mode,
        lockState: "unlocked",
        noticeText,
        unreadFilesCount: 0
      },
      hiddenIds
    );
    return { sentCount, recalledClientIds: hiddenIds };
  }
  getStatusSnapshot() {
    const sessions = this.registry.getAll();
    const hiddenCount = sessions.filter((s) => s.uiMode === "hidden" && s.status === "online").length;
    return {
      endpoint: this.getEndpointUrl(),
      host: this.host,
      port: this.port,
      wsPath: this.wsPath,
      legacyWsPaths: Array.from(this.legacyWsPaths),
      running: this.running,
      heartbeatIntervalMs: this.registry.heartbeatIntervalMs,
      offlineTimeoutMs: this.registry.offlineTimeoutMs,
      onlineCount: this.registry.getOnlineCount(),
      hiddenCount,
      totalSessions: sessions.length,
      beacon: this.getBeaconStatus(),
      firewall: this.firewallStatus,
      counters: this.monitor.getCounters(),
      sessions,
      recentAlerts: [...this.recentAlerts],
      latestFrames: Array.from(this.latestScreenFrameByClientId.values()),
      frameDiagnostics: Object.fromEntries(this.frameStatsByClientId.entries())
    };
  }
  async handleHttpRequest(req, res) {
    applyLocalCorsHeaders(req, res);
    const method = (req.method ?? "GET").toUpperCase();
    if (method === "OPTIONS") {
      res.writeHead(204);
      res.end();
      return;
    }
    let pathname = "/";
    let limit = 100;
    try {
      const parsedUrl = new URL2(req.url ?? "/", "http://localhost");
      pathname = parsedUrl.pathname;
      const limitParam = Number(parsedUrl.searchParams.get("limit"));
      if (Number.isFinite(limitParam) && limitParam > 0) {
        limit = Math.min(250, Math.floor(limitParam));
      }
    } catch {
      sendJson(res, 400, { ok: false, error: "INVALID_URL" });
      return;
    }
    if (method === "GET" && pathname === "/health") {
      const counters = this.monitor.getCounters();
      sendJson(res, 200, {
        ok: true,
        running: this.running,
        onlineCount: this.registry.getOnlineCount(),
        hiddenCount: this.registry.getHiddenClientIds(true).length,
        beaconActive: Boolean(this.beacon?.getStatus().active),
        beaconHost: this.beacon?.getStatus().host ?? null,
        packetsIn: counters.packetsIn,
        packetsOut: counters.packetsOut
      });
      return;
    }
    if (!this.isAuthorized(req)) {
      sendJson(res, 401, { ok: false, error: "UNAUTHORIZED" });
      return;
    }
    if (method === "GET" && pathname === "/api/lan-bridge/status") {
      sendJson(res, 200, this.getStatusSnapshot());
      return;
    }
    if (method === "GET" && pathname === "/api/lan-bridge/events") {
      this.attachSseStream(req, res);
      return;
    }
    if (method === "GET" && pathname === "/api/lan-bridge/frame") {
      let targetCid = "";
      try {
        const parsedUrl = new URL2(req.url ?? "/", "http://localhost");
        targetCid = (parsedUrl.searchParams.get("clientId") ?? "").trim();
      } catch {
        targetCid = "";
      }
      if (!targetCid) {
        sendJson(res, 400, { ok: false, error: "MISSING_CLIENT_ID" });
        return;
      }
      const binFrame = this.resolveLatestBinaryFrame(targetCid);
      if (!binFrame) {
        res.writeHead(204, { "Cache-Control": "no-store" });
        res.end();
        return;
      }
      res.writeHead(200, {
        "Content-Type": binFrame.mimeType,
        "Content-Length": String(binFrame.buffer.length),
        "Cache-Control": "no-store",
        "X-Frame-Client-Id": binFrame.clientId,
        "X-Frame-Seq": String(binFrame.seq),
        ...binFrame.width ? { "X-Frame-Width": String(binFrame.width) } : {},
        ...binFrame.height ? { "X-Frame-Height": String(binFrame.height) } : {},
        "X-Frame-Timestamp": binFrame.lastFrameAt
      });
      res.end(binFrame.buffer);
      return;
    }
    if (method === "GET" && pathname === "/api/lan-bridge/logs") {
      sendJson(res, 200, {
        counters: this.monitor.getCounters(),
        logs: this.monitor.getLogs(limit)
      });
      return;
    }
    if (method === "POST" && pathname === "/api/lan-bridge/ui-mode") {
      try {
        const body = await readHttpJsonBody(req);
        if (!isPlainObject(body)) {
          sendJson(res, 400, { ok: false, error: "BODY_MUST_BE_OBJECT" });
          return;
        }
        if (!isStudentAgentUiMode(body.uiMode)) {
          sendJson(res, 400, {
            ok: false,
            error: "INVALID_UI_MODE",
            message: 'uiMode ph\u1EA3i l\xE0 "top_bar", "corner_widget" ho\u1EB7c "hidden".'
          });
          return;
        }
        const targets = Array.isArray(body.targetMachineIds) ? body.targetMachineIds.filter((v) => typeof v === "string") : void 0;
        const payload = normalizeDisplaySyncPayload({
          uiMode: body.uiMode,
          lockState: body.lockState ?? "unlocked",
          noticeText: body.noticeText ?? "",
          unreadFilesCount: body.unreadFilesCount ?? 0
        });
        const sentCount = this.sendDisplaySync(payload, targets);
        sendJson(res, 200, { ok: true, uiMode: payload.uiMode, sentCount });
      } catch (err) {
        const code = err instanceof Error ? err.message : "BAD_REQUEST";
        sendJson(res, code === "BODY_TOO_LARGE" ? 413 : 400, { ok: false, error: code });
      }
      return;
    }
    if (method === "POST" && pathname === "/api/lan-bridge/recall-hidden") {
      try {
        const body = await readHttpJsonBody(req);
        const obj = isPlainObject(body) ? body : {};
        const requestedMode = isStudentAgentUiMode(obj.uiMode) ? obj.uiMode : "top_bar";
        const noticeText = typeof obj.noticeText === "string" ? obj.noticeText : "";
        const result = this.recallHiddenClients(requestedMode, noticeText);
        sendJson(res, 200, { ok: true, uiMode: requestedMode === "hidden" ? "top_bar" : requestedMode, ...result });
      } catch (err) {
        const code = err instanceof Error ? err.message : "BAD_REQUEST";
        sendJson(res, code === "BODY_TOO_LARGE" ? 413 : 400, { ok: false, error: code });
      }
      return;
    }
    if (method === "POST" && pathname === "/api/lan-bridge/beacon-config") {
      try {
        const body = await readHttpJsonBody(req);
        if (!isPlainObject(body)) {
          sendJson(res, 400, { ok: false, error: "BODY_MUST_BE_OBJECT" });
          return;
        }
        const beacon = this.updateBeaconConfig({
          serverName: typeof body.serverName === "string" ? body.serverName : void 0,
          roomName: typeof body.roomName === "string" ? body.roomName : void 0,
          roomCode: typeof body.roomCode === "string" ? body.roomCode : void 0
        });
        sendJson(res, 200, { ok: true, beacon });
      } catch (err) {
        const code = err instanceof Error ? err.message : "BAD_REQUEST";
        sendJson(res, code === "BODY_TOO_LARGE" ? 413 : 400, { ok: false, error: code });
      }
      return;
    }
    if (method === "POST" && pathname === "/api/lan-bridge/active-context") {
      try {
        const body = await readHttpJsonBody(req);
        if (!isPlainObject(body)) {
          sendJson(res, 400, { ok: false, error: "BODY_MUST_BE_OBJECT" });
          return;
        }
        this.setActiveContext({
          campusId: typeof body.campusId === "string" ? body.campusId : void 0,
          classId: typeof body.classId === "string" ? body.classId : void 0,
          className: typeof body.className === "string" ? body.className : void 0,
          sessionId: typeof body.sessionId === "string" ? body.sessionId : void 0
        });
        sendJson(res, 200, { ok: true });
      } catch (err) {
        const code = err instanceof Error ? err.message : "BAD_REQUEST";
        sendJson(res, code === "BODY_TOO_LARGE" ? 413 : 400, { ok: false, error: code });
      }
      return;
    }
    if (method === "POST" && pathname === "/api/lan-bridge/session-campus") {
      try {
        const body = await readHttpJsonBody(req);
        if (!isPlainObject(body) || typeof body.clientId !== "string" || typeof body.campusId !== "string") {
          sendJson(res, 400, { ok: false, error: "INVALID_CLIENT_OR_CAMPUS" });
          return;
        }
        const updated = this.reassignClientCampus(
          body.clientId,
          body.campusId,
          typeof body.classId === "string" ? body.classId : void 0
        );
        sendJson(res, 200, { ok: true, updated: Boolean(updated), session: updated });
      } catch (err) {
        const code = err instanceof Error ? err.message : "BAD_REQUEST";
        sendJson(res, code === "BODY_TOO_LARGE" ? 413 : 400, { ok: false, error: code });
      }
      return;
    }
    if (method === "POST" && pathname === "/api/lan-bridge/send") {
      try {
        const body = await readHttpJsonBody(req);
        if (!isPlainObject(body)) {
          sendJson(res, 400, { ok: false, error: "BODY_MUST_BE_OBJECT" });
          return;
        }
        const type = typeof body.type === "string" ? body.type.trim() : "";
        if (!isDownlinkMessageType(type) || type === "heartbeat.ack") {
          sendJson(res, 400, {
            ok: false,
            error: "UNSUPPORTED_DOWNLINK_TYPE",
            message: `Ch\u1EC9 ch\u1EA5p nh\u1EADn c\xE1c type chi\u1EC1u xu\u1ED1ng: display.sync, seat.self_selection_requested, seat.self_selection_closed, game.force_stop, game.leaderboard_final, command.dispatch, help.resolved, capture.config, screen.stream_policy, monitor.stream_quality, remote.input, input.mouse, input.keyboard, remote.stop, screen.broadcast_client.`
          });
          return;
        }
        const rawPayload = isPlainObject(body.payload) ? body.payload : {};
        const targets = Array.isArray(body.targetMachineIds) ? body.targetMachineIds.filter((v) => typeof v === "string") : void 0;
        const sessionObj = isPlainObject(body.session) ? body.session : {};
        const result = this.dispatchDownlink({
          type,
          payload: rawPayload,
          targetMachineIds: targets,
          correlationId: typeof body.correlationId === "string" ? body.correlationId : void 0,
          requestId: typeof body.requestId === "string" ? body.requestId : void 0,
          session: {
            sessionId: typeof sessionObj.sessionId === "string" ? sessionObj.sessionId : void 0,
            campusId: typeof sessionObj.campusId === "string" ? sessionObj.campusId : void 0,
            classId: typeof sessionObj.classId === "string" ? sessionObj.classId : void 0
          }
        });
        sendJson(res, 200, { ok: true, ...result });
      } catch (err) {
        const code = err instanceof Error ? err.message : "BAD_REQUEST";
        sendJson(res, code === "BODY_TOO_LARGE" ? 413 : 400, { ok: false, error: code });
      }
      return;
    }
    sendJson(res, 404, { ok: false, error: "NOT_FOUND" });
  }
};

// src/network-connector/server/windowsFirewall.ts
import { execFile } from "node:child_process";
function runExecFile(command, args, timeoutMs = 6e3) {
  return new Promise((resolve) => {
    execFile(command, args, { timeout: timeoutMs, windowsHide: true }, (error, stdout, stderr) => {
      if (error) {
        const numericCode = typeof error.code === "number" ? error.code ?? 1 : 1;
        resolve({
          ok: false,
          stdout: String(stdout ?? ""),
          stderr: String(stderr ?? error.message ?? ""),
          code: numericCode
        });
        return;
      }
      resolve({
        ok: true,
        stdout: String(stdout ?? ""),
        stderr: String(stderr ?? ""),
        code: 0
      });
    });
  });
}
function assertValidPort(port) {
  const safePort = Math.floor(Number(port));
  if (!Number.isInteger(safePort) || safePort < 1 || safePort > 65535) {
    return 8765;
  }
  return safePort;
}
async function ensureWindowsFirewallRule(port = 8765, ruleNameOverride, protocol = "TCP") {
  const safePort = assertValidPort(port);
  const safeProto = protocol === "UDP" ? "UDP" : "TCP";
  const ruleName = ruleNameOverride?.trim() || (safeProto === "UDP" ? `PhongTinHoc LAN Beacon UDP ${safePort}` : `PhongTinHoc LAN Bridge TCP ${safePort}`);
  const manualCommand = `netsh advfirewall firewall add rule name="${ruleName}" dir=in action=allow protocol=${safeProto} localport=${safePort} profile=Private enable=yes`;
  if (process.platform !== "win32") {
    return {
      status: "skipped_non_windows",
      ruleName,
      port: safePort,
      profile: "Private",
      message: `Kh\xF4ng ph\u1EA3i Windows (${process.platform}) \u2014 b\u1ECF qua c\u1EA5u h\xECnh Windows Firewall (${safeProto} ${safePort}).`,
      manualCommand
    };
  }
  const showResult = await runExecFile("netsh", [
    "advfirewall",
    "firewall",
    "show",
    "rule",
    `name=${ruleName}`
  ]);
  if (showResult.ok && showResult.stdout.toLowerCase().includes(ruleName.toLowerCase())) {
    return {
      status: "already_exists",
      ruleName,
      port: safePort,
      profile: "Private",
      message: `Windows Firewall rule "${ruleName}" (${safeProto} ${safePort}, Private) \u0111\xE3 t\u1ED3n t\u1EA1i.`,
      manualCommand
    };
  }
  const adminCheck = await runExecFile("net", ["session"]);
  if (!adminCheck.ok) {
    return {
      status: "needs_admin",
      ruleName,
      port: safePort,
      profile: "Private",
      message: `C\u1EA7n quy\u1EC1n Administrator \u0111\u1EC3 t\u1EA1o rule Windows Firewall inbound ${safeProto} ${safePort} (profile Private).`,
      manualCommand
    };
  }
  const addResult = await runExecFile("netsh", [
    "advfirewall",
    "firewall",
    "add",
    "rule",
    `name=${ruleName}`,
    "dir=in",
    "action=allow",
    `protocol=${safeProto}`,
    `localport=${safePort}`,
    "profile=Private",
    "enable=yes"
  ]);
  if (!addResult.ok) {
    return {
      status: "error",
      ruleName,
      port: safePort,
      profile: "Private",
      message: `Kh\xF4ng th\u1EC3 t\u1EA1o Windows Firewall rule: ${addResult.stderr.trim() || addResult.stdout.trim() || "L\u1ED7i kh\xF4ng x\xE1c \u0111\u1ECBnh"}`,
      manualCommand
    };
  }
  return {
    status: "created",
    ruleName,
    port: safePort,
    profile: "Private",
    message: `\u0110\xE3 t\u1EA1o Windows Firewall rule "${ruleName}" (${safeProto} ${safePort}, profile Private).`,
    manualCommand
  };
}

// src/network-connector/server/startLanBridge.ts
function readPositiveInt(envValue, fallback) {
  const num = Number(envValue);
  return Number.isFinite(num) && num > 0 ? Math.floor(num) : fallback;
}
function readLegacyWsPaths(envValue) {
  if (envValue === void 0) {
    return ["/ws/agent"];
  }
  const trimmed = envValue.trim();
  if (!trimmed || trimmed.toLowerCase() === "none" || trimmed.toLowerCase() === "off") {
    return [];
  }
  return trimmed.split(",").map((s) => s.trim()).filter(Boolean);
}
function readHeartbeatAckMode(envValue) {
  const normalized = envValue?.trim().toLowerCase();
  if (normalized === "always" || normalized === "off" || normalized === "on_request") {
    return normalized;
  }
  return "on_request";
}
var wsPort = readPositiveInt(process.env.LAN_BRIDGE_PORT, 8765);
var wsPath = process.env.LAN_BRIDGE_PATH?.trim() || "/ws";
var legacyWsPaths = readLegacyWsPaths(process.env.LAN_BRIDGE_LEGACY_PATHS);
var heartbeatAckMode = readHeartbeatAckMode(process.env.LAN_BRIDGE_HEARTBEAT_ACK);
var enableBeacon = process.env.LAN_BEACON_ENABLED !== "false";
var beaconPort = readPositiveInt(process.env.LAN_BEACON_PORT, 8766);
var serverName = process.env.LAN_SERVER_NAME?.trim() || "phongtinhoc";
var roomName = process.env.LAN_ROOM_NAME?.trim() || serverName;
var roomCode = process.env.LAN_ROOM_CODE?.trim() || "PTH01";
var server = new LanBridgeServer({
  host: process.env.LAN_BRIDGE_HOST?.trim() || "0.0.0.0",
  port: wsPort,
  wsPath,
  legacyWsPaths,
  heartbeatIntervalMs: readPositiveInt(process.env.LAN_BRIDGE_HEARTBEAT_MS, 2e3),
  offlineTimeoutMs: readPositiveInt(process.env.LAN_BRIDGE_TIMEOUT_MS, 6e3),
  heartbeatAckMode,
  maxPayloadBytes: Math.max(
    10 * 1024 * 1024,
    readPositiveInt(process.env.LAN_BRIDGE_MAX_PAYLOAD_BYTES, 16 * 1024 * 1024)
  ),
  authToken: process.env.LAN_BRIDGE_TOKEN?.trim() || void 0,
  enableBeacon,
  beaconPort,
  beaconIntervalMs: readPositiveInt(process.env.LAN_BEACON_INTERVAL_MS, 2e3),
  serverName,
  roomName,
  roomCode,
  advertiseHost: process.env.LAN_BEACON_ADVERTISE_HOST?.trim() || void 0,
  logToConsole: true
});
async function shutdown(signal) {
  console.info(`[LAN-Bridge] Nh\u1EADn t\xEDn hi\u1EC7u ${signal}, \u0111ang d\u1EEBng m\xE1y ch\u1EE7...`);
  await server.stop();
  process.exit(0);
}
process.on("SIGINT", () => {
  void shutdown("SIGINT");
});
process.on("SIGTERM", () => {
  void shutdown("SIGTERM");
});
async function main() {
  const fwTcp = await ensureWindowsFirewallRule(wsPort, void 0, "TCP");
  server.setFirewallStatus(fwTcp);
  console.info(`[LAN-Firewall] ${fwTcp.message}`);
  if (fwTcp.status === "needs_admin") {
    console.info(`[LAN-Firewall] Ch\u1EA1y l\u1EC7nh v\u1EDBi quy\u1EC1n Admin: ${fwTcp.manualCommand}`);
  }
  if (enableBeacon) {
    const fwUdp = await ensureWindowsFirewallRule(beaconPort, void 0, "UDP");
    console.info(`[LAN-Firewall] ${fwUdp.message}`);
    if (fwUdp.status === "needs_admin") {
      console.info(`[LAN-Firewall] Ch\u1EA1y l\u1EC7nh v\u1EDBi quy\u1EC1n Admin: ${fwUdp.manualCommand}`);
    }
  }
  await server.start();
}
main().catch((err) => {
  console.error("[LAN-Bridge] Kh\xF4ng th\u1EC3 kh\u1EDFi \u0111\u1ED9ng WebSocket Server:", err);
  process.exit(1);
});
