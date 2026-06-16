/**
 * 权限初始化 Hook
 * 用于在应用启动时检查并请求必要权限
 */

import { useState, useEffect, useCallback } from 'react';
import { AppState, AppStateStatus } from 'react-native';
import { usePermissions } from './usePermissions';
import AsyncStorage from '@react-native-async-storage/async-storage';

const PERMISSION_INIT_KEY = '@localsend:permission_initialized';
const PERMISSION_CHECK_INTERVAL = 5000; // 5秒检查一次权限变化

interface UsePermissionInitOptions {
  /** 是否自动请求权限 */
  autoRequest?: boolean;
  /** 首次启动时显示权限提示 */
  showOnFirstLaunch?: boolean;
  /** 权限被拒绝时的回调 */
  onPermissionDenied?: () => void;
  /** 所有必需权限获得时的回调 */
  onAllGranted?: () => void;
}

interface UsePermissionInitReturn {
  /** 是否正在初始化 */
  initializing: boolean;
  /** 是否已初始化 */
  initialized: boolean;
  /** 是否显示权限请求 */
  showRequest: boolean;
  /** 设置是否显示权限请求 */
  setShowRequest: (show: boolean) => void;
  /** 手动检查权限 */
  checkPermissions: () => Promise<void>;
  /** 权限状态 */
  isReady: boolean;
}

/**
 * 权限初始化 Hook
 *
 * 使用示例：
 * ```tsx
 * function App() {
 *   const { initializing, isReady, showRequest, setShowRequest } = usePermissionInit({
 *     autoRequest: true,
 *     onAllGranted: () => console.log('All permissions granted'),
 *   });
 *
 *   if (initializing) return <LoadingScreen />;
 *
 *   return (
 *     <>
 *       <MainApp />
 *       <PermissionRequest
 *         visible={showRequest}
 *         onComplete={(granted) => setShowRequest(false)}
 *       />
 *     </>
 *   );
 * }
 * ```
 */
export function usePermissionInit(
  options: UsePermissionInitOptions = {}
): UsePermissionInitReturn {
  const { autoRequest = true, showOnFirstLaunch = true, onPermissionDenied, onAllGranted } =
    options;

  const {
    permissions,
    loading,
    requestEssential,
    checkAll,
  } = usePermissions();

  const [initializing, setInitializing] = useState(true);
  const [initialized, setInitialized] = useState(false);
  const [showRequest, setShowRequest] = useState(false);
  const [isFirstLaunch, setIsFirstLaunch] = useState(false);

  // 检查是否是首次启动
  useEffect(() => {
    const checkFirstLaunch = async () => {
      try {
        const value = await AsyncStorage.getItem(PERMISSION_INIT_KEY);
        setIsFirstLaunch(value === null);
      } catch (error) {
        console.error('Failed to check first launch:', error);
        setIsFirstLaunch(true);
      }
    };
    checkFirstLaunch();
  }, []);

  // 初始化权限检查
  const initPermissions = useCallback(async () => {
    setInitializing(true);
    try {
      // 首先检查当前权限状态
      await checkAll();
    } finally {
      setInitializing(false);
      setInitialized(true);
    }
  }, [checkAll]);

  // 自动请求权限
  const autoRequestPermissions = useCallback(async () => {
    if (!autoRequest || !isFirstLaunch) return;

    // 延迟一点再请求，避免应用启动时立即弹出权限对话框
    setTimeout(async () => {
      if (!permissions.essentialGranted) {
        if (showOnFirstLaunch) {
          setShowRequest(true);
        } else {
          const granted = await requestEssential();
          if (!granted && onPermissionDenied) {
            onPermissionDenied();
          }
        }
      }

      // 标记已初始化
      try {
        await AsyncStorage.setItem(PERMISSION_INIT_KEY, 'true');
      } catch (error) {
        console.error('Failed to mark permission initialized:', error);
      }
    }, 1000);
  }, [
    autoRequest,
    isFirstLaunch,
    permissions.essentialGranted,
    showOnFirstLaunch,
    requestEssential,
    onPermissionDenied,
  ]);

  // 首次加载时初始化
  useEffect(() => {
    initPermissions();
  }, [initPermissions]);

  // 首次启动时自动请求权限
  useEffect(() => {
    if (initialized && !loading) {
      autoRequestPermissions();
    }
  }, [initialized, loading, autoRequestPermissions]);

  // 监听权限变化
  useEffect(() => {
    if (permissions.allGranted && onAllGranted) {
      onAllGranted();
    }
  }, [permissions.allGranted, onAllGranted]);

  // 监听应用状态变化（当用户从设置返回时刷新权限状态）
  useEffect(() => {
    let lastAppState: AppStateStatus = AppState.currentState;

    const subscription = AppState.addEventListener('change', (nextAppState) => {
      if (lastAppState.match(/inactive|background/) && nextAppState === 'active') {
        // 应用从后台返回前台，刷新权限状态
        checkAll();
      }
      lastAppState = nextAppState;
    });

    return () => {
      subscription.remove();
    };
  }, [checkAll]);

  // 定期检查权限状态（处理用户在系统设置中更改权限的情况）
  useEffect(() => {
    if (!initialized) return;

    const interval = setInterval(() => {
      checkAll();
    }, PERMISSION_CHECK_INTERVAL);

    return () => clearInterval(interval);
  }, [initialized, checkAll]);

  return {
    initializing: initializing || loading,
    initialized,
    showRequest,
    setShowRequest,
    checkPermissions: checkAll,
    isReady: permissions.essentialGranted,
  };
}

export default usePermissionInit;
