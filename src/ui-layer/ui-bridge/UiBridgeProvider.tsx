import React, { createContext, useContext, useState } from 'react';
import { uiBridge, useUiBridgeContext } from './UiBridge';

interface UiBridgeContextValue extends ReturnType<typeof useUiBridgeContext> {
  lastActionNotice: string | null;
  notifyAction: (message: string) => void;
  clearNotice: () => void;
}

const SharedUiBridgeContext = createContext<UiBridgeContextValue | null>(null);

export const UiBridgeProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const bridgeState = useUiBridgeContext();
  const [lastActionNotice, setLastActionNotice] = useState<string | null>(null);

  const notifyAction = (message: string) => {
    setLastActionNotice(message);
    window.setTimeout(() => {
      setLastActionNotice((curr) => (curr === message ? null : curr));
    }, 3500);
  };

  return (
    <SharedUiBridgeContext.Provider
      value={{
        ...bridgeState,
        lastActionNotice,
        notifyAction,
        clearNotice: () => setLastActionNotice(null),
      }}
    >
      {children}
    </SharedUiBridgeContext.Provider>
  );
};

export function useSharedUiBridge(): UiBridgeContextValue {
  const ctx = useContext(SharedUiBridgeContext);
  if (!ctx) {
    throw new Error('useSharedUiBridge phải được dùng bên trong UiBridgeProvider');
  }
  return ctx;
}

export function useOptionalSharedUiBridge(): UiBridgeContextValue | null {
  return useContext(SharedUiBridgeContext);
}

export { uiBridge };
