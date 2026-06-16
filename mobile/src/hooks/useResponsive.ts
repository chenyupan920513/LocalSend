import { useEffect, useState } from 'react';
import { Dimensions, ScaledSize } from 'react-native';

// Breakpoints matching Tailwind defaults
const BREAKPOINTS = {
  sm: 640,
  md: 768,
  lg: 1024,
  xl: 1280,
  '2xl': 1536,
};

export interface ResponsiveState {
  // Screen dimensions
  width: number;
  height: number;

  // Breakpoint checks
  isMobile: boolean;      // < 768px
  isTablet: boolean;      // 768px - 1024px
  isDesktop: boolean;     // >= 1024px

  // Specific breakpoints
  isSm: boolean;          // >= 640px
  isMd: boolean;          // >= 768px
  isLg: boolean;          // >= 1024px
  isXl: boolean;          // >= 1280px
  is2Xl: boolean;         // >= 1536px

  // Orientation
  isPortrait: boolean;
  isLandscape: boolean;

  // Window size category
  size: 'xs' | 'sm' | 'md' | 'lg' | 'xl' | '2xl';
}

function getResponsiveState(window: ScaledSize): ResponsiveState {
  const { width, height } = window;

  return {
    width,
    height,

    isMobile: width < BREAKPOINTS.md,
    isTablet: width >= BREAKPOINTS.md && width < BREAKPOINTS.lg,
    isDesktop: width >= BREAKPOINTS.lg,

    isSm: width >= BREAKPOINTS.sm,
    isMd: width >= BREAKPOINTS.md,
    isLg: width >= BREAKPOINTS.lg,
    isXl: width >= BREAKPOINTS.xl,
    is2Xl: width >= BREAKPOINTS['2xl'],

    isPortrait: height > width,
    isLandscape: width > height,

    size: width >= BREAKPOINTS['2xl'] ? '2xl'
      : width >= BREAKPOINTS.xl ? 'xl'
      : width >= BREAKPOINTS.lg ? 'lg'
      : width >= BREAKPOINTS.md ? 'md'
      : width >= BREAKPOINTS.sm ? 'sm'
      : 'xs',
  };
}

export function useResponsive(): ResponsiveState {
  const [state, setState] = useState<ResponsiveState>(() =>
    getResponsiveState(Dimensions.get('window'))
  );

  useEffect(() => {
    const handleChange = ({ window }: { window: ScaledSize }) => {
      setState(getResponsiveState(window));
    };

    const subscription = Dimensions.addEventListener('change', handleChange);

    return () => {
      subscription.remove();
    };
  }, []);

  return state;
}

// Hook for responsive values based on screen size
export function useResponsiveValue<T>(values: {
  default: T;
  sm?: T;
  md?: T;
  lg?: T;
  xl?: T;
  '2xl'?: T;
}): T {
  const { size } = useResponsive();

  if (size === '2xl' && values['2xl'] !== undefined) return values['2xl'];
  if ((size === 'xl' || size === '2xl') && values.xl !== undefined) return values.xl;
  if ((size === 'lg' || size === 'xl' || size === '2xl') && values.lg !== undefined) return values.lg;
  if ((size === 'md' || size === 'lg' || size === 'xl' || size === '2xl') && values.md !== undefined) return values.md;
  if ((size === 'sm' || size === 'md' || size === 'lg' || size === 'xl' || size === '2xl') && values.sm !== undefined) return values.sm;

  return values.default;
}

// Hook for responsive styles
export function useResponsiveStyles<T>(styles: {
  mobile: T;
  tablet?: T;
  desktop?: T;
}): T {
  const { isTablet, isDesktop } = useResponsive();

  if (isDesktop && styles.desktop !== undefined) return styles.desktop;
  if ((isTablet || isDesktop) && styles.tablet !== undefined) return styles.tablet;

  return styles.mobile;
}
