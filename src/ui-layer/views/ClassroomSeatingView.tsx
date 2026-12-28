import React from 'react';
import { SeatingMapModuleView } from '../../modules/seating-map/ui/SeatingMapModuleView';

/**
 * Cổng hiển thị cho mục điều hướng "Sơ đồ phòng máy" trên App Shell.
 * Kết nối trực tiếp tới module cô lập `src/modules/seating-map/`.
 */
export const ClassroomSeatingView: React.FC = () => {
  return <SeatingMapModuleView />;
};
