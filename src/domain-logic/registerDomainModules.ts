import { moduleRegistry } from '../core/module-registry/ModuleRegistry';
import { ModuleManifest } from '../core/types';
import classManagementManifestJson from '../class-management/manifest.json';
import { activitiesHubManifest } from './modules/activities-hub/logic/activitiesLogic';
import { classroomSeatingManifest } from './modules/classroom-seating/logic/seatingLogic';
import { fileExchangeManifest } from './modules/file-exchange/logic/fileExchangeLogic';
import { gradebookManifest } from './modules/gradebook-tt27/logic/gradebookLogic';
import { interactiveLessonManifest } from './modules/interactive-lesson/logic/lessonLogic';
import { labMonitorManifest } from './modules/lab-monitor-control/logic/monitorLogic';
import { quizExamManifest } from './modules/quiz-exam/logic/quizLogic';
import { screenBroadcastManifest } from './modules/screen-broadcast/logic/broadcastLogic';
import { techAiUpdaterManifest } from './modules/tech-ai-updater/logic/updaterLogic';
import { seatingMapManifest } from '../modules/seating-map/manifest';

let registered = false;

/**
 * Đăng ký toàn bộ manifest của các module vào ModuleRegistry trong tầng lõi.
 * Hoàn toàn không import thành phần UI — ui-layer sẽ ánh xạ `manifest.entry` khi hiển thị.
 */
export function registerDomainModules(): void {
  if (registered) return;
  registered = true;

  moduleRegistry.register({
    manifest: classManagementManifestJson as unknown as ModuleManifest,
  });
  moduleRegistry.register({ manifest: classroomSeatingManifest });
  moduleRegistry.register({ manifest: seatingMapManifest });
  moduleRegistry.register({ manifest: labMonitorManifest });
  moduleRegistry.register({ manifest: screenBroadcastManifest });
  moduleRegistry.register({ manifest: fileExchangeManifest });
  moduleRegistry.register({ manifest: gradebookManifest });
  moduleRegistry.register({ manifest: interactiveLessonManifest });
  moduleRegistry.register({ manifest: quizExamManifest });
  moduleRegistry.register({ manifest: activitiesHubManifest });
  moduleRegistry.register({ manifest: techAiUpdaterManifest });
}
