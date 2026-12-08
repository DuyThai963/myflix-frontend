"use client";

import { useEffect } from "react";

/**
 * Singleton Wake Lock Manager (Đồng bộ 1 cơ chế Native Screen Wake Lock API sạch cho mọi thiết bị)
 *
 * - Kích hoạt ngay trong User Gesture lúc chọn phim (`primeWakeLockFromGesture` ở MovieCard / HeroBanner)
 *   để giữ sống quyền xuyên suốt quá trình chuyển trang SPA sang `/movie/[slug]`.
 * - Tự động xin lại (auto-reacquire) khi Safari/Chrome nhả lock (`release` / `blur` / `visibilitychange` / `fullscreenchange`)
 *   kết hợp Heartbeat 8s, và giải phóng triệt để khi rời trang xem phim hoặc ẩn tab để tiết kiệm pin.
 * - Không dùng AudioContext, không dùng dummy `<video>` ngầm -> 0% hao pin thừa, mượt đồng nhất trên mọi thiết bị.
 */

let activeSubscribers = 0;
let wakeLockSentinel: any = null;
let isRequestingLock = false;
let isDeactivating = false;
let isPrimed = false;
let primedTimeout: ReturnType<typeof setTimeout> | null = null;

let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
let reacquireTimer: ReturnType<typeof setTimeout> | null = null;
let blurTimer: ReturnType<typeof setTimeout> | null = null;

const clearTimers = () => {
  if (reacquireTimer) {
    clearTimeout(reacquireTimer);
    reacquireTimer = null;
  }
  if (blurTimer) {
    clearTimeout(blurTimer);
    blurTimer = null;
  }
};

const stopHeartbeat = () => {
  if (heartbeatTimer) {
    clearInterval(heartbeatTimer);
    heartbeatTimer = null;
  }
};

const shouldKeepAwake = () => activeSubscribers > 0 || isPrimed;

const requestNativeWakeLock = async (): Promise<boolean> => {
  if (typeof window === "undefined" || !shouldKeepAwake()) return false;
  if (document.visibilityState !== "visible") return false;
  if (!("wakeLock" in navigator)) return false;

  if (wakeLockSentinel && !wakeLockSentinel.released) {
    return true;
  }

  if (isRequestingLock) return false;
  isRequestingLock = true;

  try {
    const lock = await (navigator as any).wakeLock.request("screen");

    if (!shouldKeepAwake() || document.visibilityState !== "visible") {
      lock.release().catch(() => {});
      return false;
    }

    wakeLockSentinel = lock;

    lock.addEventListener("release", () => {
      if (wakeLockSentinel === lock) {
        wakeLockSentinel = null;
      }

      if (!isDeactivating && shouldKeepAwake() && document.visibilityState === "visible") {
        if (reacquireTimer) clearTimeout(reacquireTimer);
        reacquireTimer = setTimeout(() => {
          reacquireTimer = null;
          if (shouldKeepAwake() && document.visibilityState === "visible") {
            requestNativeWakeLock();
          }
        }, 600);
      }
    });

    return true;
  } catch {
    return false;
  } finally {
    isRequestingLock = false;
  }
};

const releaseNativeWakeLock = () => {
  if (wakeLockSentinel) {
    const sentinel = wakeLockSentinel;
    wakeLockSentinel = null;
    sentinel.release().catch(() => {});
  }
};

const startHeartbeat = () => {
  if (heartbeatTimer) return;
  heartbeatTimer = setInterval(() => {
    if (!shouldKeepAwake() || document.visibilityState !== "visible") return;
    if (!wakeLockSentinel || wakeLockSentinel.released) {
      requestNativeWakeLock();
    }
  }, 8000);
};

const activate = () => {
  if (typeof window === "undefined" || !shouldKeepAwake()) return;
  if (document.visibilityState !== "visible") return;

  isDeactivating = false;
  requestNativeWakeLock();
  startHeartbeat();
};

const deactivate = () => {
  isDeactivating = true;
  isPrimed = false;
  if (primedTimeout) {
    clearTimeout(primedTimeout);
    primedTimeout = null;
  }
  clearTimers();
  stopHeartbeat();
  releaseNativeWakeLock();
};

/**
 * Gọi đồng bộ ngay trong `onClick` của MovieCard / HeroBanner lúc người dùng bấm chọn phim.
 * Giữ sống User Gesture để xin `WakeLockSentinel` trước khi Next.js hoàn tất chuyển route SPA.
 */
export function primeWakeLockFromGesture() {
  if (typeof window === "undefined") return;
  isDeactivating = false;
  isPrimed = true;

  if (primedTimeout) clearTimeout(primedTimeout);
  primedTimeout = setTimeout(() => {
    isPrimed = false;
    primedTimeout = null;
    if (activeSubscribers === 0) {
      deactivate();
    }
  }, 12000);

  requestNativeWakeLock();
  startHeartbeat();
}

if (typeof window !== "undefined") {
  const onUserInteraction = () => {
    if (shouldKeepAwake() && document.visibilityState === "visible") {
      if (!wakeLockSentinel || wakeLockSentinel.released) {
        requestNativeWakeLock();
      }
    }
  };

  const onVisibilityChange = () => {
    if (document.visibilityState === "visible" && shouldKeepAwake()) {
      activate();
    } else if (document.visibilityState !== "visible") {
      clearTimers();
      stopHeartbeat();
      releaseNativeWakeLock();
    }
  };

  const onWindowBlur = () => {
    if (shouldKeepAwake() && document.visibilityState === "visible") {
      if (blurTimer) clearTimeout(blurTimer);
      blurTimer = setTimeout(() => {
        blurTimer = null;
        if (shouldKeepAwake() && document.visibilityState === "visible") {
          if (!wakeLockSentinel || wakeLockSentinel.released) {
            requestNativeWakeLock();
          }
        }
      }, 600);
    }
  };

  const onFullscreenChange = () => {
    if (shouldKeepAwake() && document.visibilityState === "visible") {
      setTimeout(() => {
        if (shouldKeepAwake() && document.visibilityState === "visible") {
          if (!wakeLockSentinel || wakeLockSentinel.released) {
            requestNativeWakeLock();
          }
        }
      }, 400);
    }
  };

  window.addEventListener("pointerdown", onUserInteraction, { capture: true, passive: true });
  window.addEventListener("touchstart", onUserInteraction, { capture: true, passive: true });
  window.addEventListener("click", onUserInteraction, { capture: true, passive: true });
  window.addEventListener("keydown", onUserInteraction, { capture: true, passive: true });
  window.addEventListener("focus", onUserInteraction);
  window.addEventListener("pageshow", onUserInteraction);
  window.addEventListener("blur", onWindowBlur);
  document.addEventListener("visibilitychange", onVisibilityChange);
  document.addEventListener("fullscreenchange", onFullscreenChange);
  document.addEventListener("webkitfullscreenchange", onFullscreenChange);
}

export function useWakeLock(enabled: boolean = true) {
  useEffect(() => {
    if (!enabled) return;

    activeSubscribers++;
    isPrimed = false;
    if (primedTimeout) {
      clearTimeout(primedTimeout);
      primedTimeout = null;
    }

    if (activeSubscribers === 1) {
      activate();
    } else if (document.visibilityState === "visible") {
      if (!wakeLockSentinel || wakeLockSentinel.released) {
        requestNativeWakeLock();
      }
    }

    return () => {
      activeSubscribers = Math.max(0, activeSubscribers - 1);
      if (activeSubscribers === 0 && !isPrimed) {
        deactivate();
      }
    };
  }, [enabled]);
}
