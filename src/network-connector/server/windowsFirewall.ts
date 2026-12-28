/// <reference types="node" />
import { execFile } from 'node:child_process';

export type FirewallCheckStatus =
  | 'skipped_non_windows'
  | 'already_exists'
  | 'created'
  | 'needs_admin'
  | 'error';

export interface FirewallRuleResult {
  status: FirewallCheckStatus;
  ruleName: string;
  port: number;
  profile: 'Private';
  message: string;
  manualCommand: string;
}

function runExecFile(
  command: string,
  args: string[],
  timeoutMs = 6000
): Promise<{ ok: boolean; stdout: string; stderr: string; code: number | null }> {
  return new Promise((resolve) => {
    execFile(command, args, { timeout: timeoutMs, windowsHide: true }, (error, stdout, stderr) => {
      if (error) {
        const numericCode =
          typeof (error as NodeJS.ErrnoException & { code?: number | string }).code === 'number'
            ? ((error as NodeJS.ErrnoException & { code?: number }).code ?? 1)
            : 1;
        resolve({
          ok: false,
          stdout: String(stdout ?? ''),
          stderr: String(stderr ?? error.message ?? ''),
          code: numericCode,
        });
        return;
      }
      resolve({
        ok: true,
        stdout: String(stdout ?? ''),
        stderr: String(stderr ?? ''),
        code: 0,
      });
    });
  });
}

function assertValidPort(port: number): number {
  const safePort = Math.floor(Number(port));
  if (!Number.isInteger(safePort) || safePort < 1 || safePort > 65535) {
    return 8765;
  }
  return safePort;
}

/**
 * Kiểm tra & tự động tạo rule Windows Firewall Inbound `<protocol> <port>` (profile `Private`)
 * khi chạy trên Windows với quyền Administrator.
 * Sử dụng `execFile` với mảng tham số cố định để tuyệt đối an toàn trước lỗi command injection.
 */
export async function ensureWindowsFirewallRule(
  port = 8765,
  ruleNameOverride?: string,
  protocol: 'TCP' | 'UDP' = 'TCP'
): Promise<FirewallRuleResult> {
  const safePort = assertValidPort(port);
  const safeProto = protocol === 'UDP' ? 'UDP' : 'TCP';
  const ruleName =
    ruleNameOverride?.trim() ||
    (safeProto === 'UDP'
      ? `PhongTinHoc LAN Beacon UDP ${safePort}`
      : `PhongTinHoc LAN Bridge TCP ${safePort}`);
  const manualCommand = `netsh advfirewall firewall add rule name="${ruleName}" dir=in action=allow protocol=${safeProto} localport=${safePort} profile=Private enable=yes`;

  if (process.platform !== 'win32') {
    return {
      status: 'skipped_non_windows',
      ruleName,
      port: safePort,
      profile: 'Private',
      message: `Không phải Windows (${process.platform}) — bỏ qua cấu hình Windows Firewall (${safeProto} ${safePort}).`,
      manualCommand,
    };
  }

  // 1. Kiểm tra rule đã tồn tại chưa
  const showResult = await runExecFile('netsh', [
    'advfirewall',
    'firewall',
    'show',
    'rule',
    `name=${ruleName}`,
  ]);

  if (showResult.ok && showResult.stdout.toLowerCase().includes(ruleName.toLowerCase())) {
    return {
      status: 'already_exists',
      ruleName,
      port: safePort,
      profile: 'Private',
      message: `Windows Firewall rule "${ruleName}" (${safeProto} ${safePort}, Private) đã tồn tại.`,
      manualCommand,
    };
  }

  // 2. Kiểm tra quyền Administrator bằng `net session` (không thay đổi hệ thống)
  const adminCheck = await runExecFile('net', ['session']);
  if (!adminCheck.ok) {
    return {
      status: 'needs_admin',
      ruleName,
      port: safePort,
      profile: 'Private',
      message: `Cần quyền Administrator để tạo rule Windows Firewall inbound ${safeProto} ${safePort} (profile Private).`,
      manualCommand,
    };
  }

  // 3. Tạo rule inbound <safeProto> <safePort> profile Private
  const addResult = await runExecFile('netsh', [
    'advfirewall',
    'firewall',
    'add',
    'rule',
    `name=${ruleName}`,
    'dir=in',
    'action=allow',
    `protocol=${safeProto}`,
    `localport=${safePort}`,
    'profile=Private',
    'enable=yes',
  ]);

  if (!addResult.ok) {
    return {
      status: 'error',
      ruleName,
      port: safePort,
      profile: 'Private',
      message: `Không thể tạo Windows Firewall rule: ${addResult.stderr.trim() || addResult.stdout.trim() || 'Lỗi không xác định'}`,
      manualCommand,
    };
  }

  return {
    status: 'created',
    ruleName,
    port: safePort,
    profile: 'Private',
    message: `Đã tạo Windows Firewall rule "${ruleName}" (${safeProto} ${safePort}, profile Private).`,
    manualCommand,
  };
}
