"use client";

import { useEffect, useState } from "react";

/**
 * Singleton Wake Lock Manager (Chuẩn Native Screen Wake Lock API + User Gesture Priming)
 *
 * Vì sao bản cũ vẫn bị tắt màn hình trên iPhone / iPad khi xem Embed:
 * 1. Trên iOS 15–18+, WebKit bỏ qua `<video muted>` (không ngăn Auto-Lock) và cũng bỏ qua `AudioContext` (audio-only).
 * 2. Khi chuyển trang sang `/movie/[slug]` rồi mới gọi `navigator.wakeLock.request("screen")` trong `useEffect`,
 *    User Gesture từ cú chạm mở phim đã hết hạn; sau đó user chạm thẳng vào trong `<iframe>` Embed nên trang cha
 *    không nhận thêm gesture nào -> Safari không cấp hoặc nhả lock ngay lập tức.
 *
 * Giải pháp:
 * - Gọi `primeWakeLockFromGesture()` NGAY trong sự kiện `onClick` của `MovieCard` / `HeroBanner` (còn giữ User Gesture sống).
 *   Do Next.js App Router chuyển trang SPA không reload `window`, `WakeLockSentinel` được giữ nguyên xuyên suốt sang `/movie/[slug]`.
 * - Tự động xin lại (auto-reacquire) khi Safari/Chrome nhả lock (`release` / `blur` / `visibilitychange` / `fullscreenchange`) + Heartbeat 8s.
 * - Export `requestWakeLockNow()` và trạng thái `isWakeLockActive` để UI hiển thị trạng thái thực tế và cho phép kích hoạt lại bằng 1 chạm nếu OS chặn.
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

type StatusListener = (active: boolean) => void;
const statusListeners = new Set<StatusListener>();

const notifyStatus = () => {
  const active = Boolean(wakeLockSentinel && !wakeLockSentinel.released);
  statusListeners.forEach((fn) => {
    try {
      fn(active);
    } catch {}
  });
};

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
    notifyStatus();
    return true;
  }

  if (isRequestingLock) return false;
  isRequestingLock = true;

  try {
    const lock = await (navigator as any).wakeLock.request("screen");

    if (!shouldKeepAwake() || document.visibilityState !== "visible") {
      lock.release().catch(() => {});
      notifyStatus();
      return false;
    }

    wakeLockSentinel = lock;
    notifyStatus();

    lock.addEventListener("release", () => {
      if (wakeLockSentinel === lock) {
        wakeLockSentinel = null;
      }
      notifyStatus();

      // Tự động xin lại quyền nếu Safari/Chrome tự nhả lock khi user chạm vào iframe Embed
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
    notifyStatus();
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
  notifyStatus();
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
 * Giữ sống User Gesture trên iOS/iPadOS để xin `WakeLockSentinel` trước khi Next.js hoàn tất chuyển route.
 */
export function primeWakeLockFromGesture() {
  if (typeof window === "undefined") return;
  isDeactivating = false;
  isPrimed = true;

  if (primedTimeout) clearTimeout(primedTimeout);
  // Nếu sau 12s trang xem phim không mount (vd: user bấm hủy), tự giải phóng để không hao pin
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

/**
 * Cho phép người dùng bấm trực tiếp 1 chạm để xin lại quyền giữ sáng màn hình ngay trong User Gesture.
 */
export async function requestWakeLockNow(): Promise<boolean> {
  if (typeof window === "undefined") return false;
  isDeactivating = false;
  startHeartbeat();
  return requestNativeWakeLock();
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
    // Khi user chạm vào iframe Embed để Play / Tua / Fullscreen, trang cha nhận blur.
    // Chờ 600ms để focus ổn định rồi kiểm tra & xin lại lock nếu bị nhả.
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

export function useWakeLock(enabled: boolean = true): boolean {
  const [isActive, setIsActive] = useState<boolean>(() =>
    Boolean(typeof window !== "undefined" && wakeLockSentinel && !wakeLockSentinel.released)
  );

  useEffect(() => {
    const listener: StatusListener = (active) => setIsActive(active);
    statusListeners.add(listener);
    setIsActive(Boolean(wakeLockSentinel && !wakeLockSentinel.released));

    return () => {
      statusListeners.delete(listener);
    };
  }, []);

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

  return isActive;
}
