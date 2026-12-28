import React from 'react';
import { GradebookModuleApp } from '../../domain-logic/modules/gradebook-tt27/ui/GradebookModuleApp';

/**
 * Cổng hiển thị module gradebook-tt27 trong Shell chính.
 * Toàn bộ logic, state và UI nội bộ được cô lập hoàn toàn trong domain-logic/modules/gradebook-tt27/.
 */
export const GradebookView: React.FC = () => {
  return <GradebookModuleApp />;
};
