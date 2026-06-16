import React, { createContext, useContext, useEffect, useMemo, useRef } from 'react';

import {
  MobileCore,
  defaultMobileCoreConfig,
  type MobileCoreConfig,
} from '@/features/core/MobileCore';

const MobileCoreContext = createContext<MobileCore | null>(null);

export interface MobileCoreProviderProps {
  config?: Partial<MobileCoreConfig>;
  children: React.ReactNode;
}

export function MobileCoreProvider({ config, children }: MobileCoreProviderProps) {
  const coreRef = useRef<MobileCore | null>(null);
  if (!coreRef.current) {
    coreRef.current = new MobileCore({ ...defaultMobileCoreConfig, ...config });
  }
  const core = coreRef.current;

  useEffect(() => {
    void core.start();
    return () => {
      void core.stop();
    };
  }, []);

  const value = useMemo(() => core, [core]);

  return <MobileCoreContext.Provider value={value}>{children}</MobileCoreContext.Provider>;
}

export function useMobileCore(): MobileCore {
  const value = useContext(MobileCoreContext);
  if (!value) {
    throw new Error('useMobileCore must be used within MobileCoreProvider');
  }
  return value;
}
