export interface OpenRemoteControlPopupParams {
  clientId: string;
  machineId?: string;
  machineName?: string;
  campusId?: string;
  classId?: string;
  sessionId?: string;
}

/**
 * Mở cửa sổ điều khiển từ xa riêng biệt tại route `/remote-viewer`.
 * Trả về `true` nếu mở popup thành công, `false` nếu trình duyệt chặn popup.
 */
export function openRemoteControlWindow(
  params: OpenRemoteControlPopupParams
): boolean {
  if (typeof window === 'undefined') return false;
  const query = new URLSearchParams();
  query.set('clientId', params.clientId);
  if (params.machineId) query.set('machineId', params.machineId);
  if (params.machineName) query.set('machineName', params.machineName);
  if (params.campusId) query.set('campusId', params.campusId);
  if (params.classId) query.set('classId', params.classId);
  if (params.sessionId) query.set('sessionId', params.sessionId);

  query.set('fullscreen', '1');

  const url = `${window.location.origin}/remote-viewer?${query.toString()}`;
  const width = window.screen?.availWidth ?? window.screen?.width ?? 1920;
  const height = window.screen?.availHeight ?? window.screen?.height ?? 1080;
  const windowName = `dclab_remote_${params.clientId.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
  const features = [
    `width=${width}`,
    `height=${height}`,
    'left=0',
    'top=0',
    'fullscreen=yes',
    'menubar=no',
    'toolbar=no',
    'location=no',
    'status=no',
    'directories=no',
    'resizable=yes',
    'scrollbars=no',
  ].join(',');

  const win = window.open(url, windowName, features);
  if (!win) return false;
  try {
    win.focus();
  } catch {
    // Bỏ qua nếu trình duyệt chặn focus cross-window
  }
  return true;
}
