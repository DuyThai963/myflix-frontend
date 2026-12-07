"use client";

import { useEffect } from "react";
import { SILENT_WAKE_LOCK_MP4 } from "./wakeLockMedia";

/**
 * Singleton Wake Lock Manager (Dual-Layer chuẩn iOS / iPadOS / Android / PWA)
 *
 * Cơ chế hoạt động:
 * 1. Lớp 1 — Native Screen Wake Lock API (`navigator.wakeLock`):
 *    - Hỗ trợ chuẩn trên Chrome, Edge, Samsung Internet, Safari iOS/iPadOS 16.4+.
 *    - Tự động xin lại (auto-reacquire) khi trình duyệt nhả lock lúc user chạm vào iframe Embed hoặc bật/tắt Fullscreen.
 *    - Nhịp tim Heartbeat (mỗi 8s) kiểm tra & giành lại lock nếu hệ điều hành âm thầm giải phóng.
 * 2. Lớp 2 — Real H.264 Silent MP4 `<video>` (chuẩn NoSleep.js — bật song song trên iOS/iPadOS hoặc khi Wake Lock API bị từ chối):
 *    - Giải mã video H.264 thật ở tầng AVFoundation giúp iOS/iPadOS nhận diện phiên Video Playback đang hoạt động
 *      ngay cả khi xem iframe Embed inline hoặc mở qua PWA Add to Home Screen (nơi WebKit Bug #254545 làm hỏng `navigator.wakeLock`).
 *    - Thẻ `<video>` đặt `muted`, `volume = 0`, `playsInline`, `disablePictureInPicture` nên KHÔNG xung đột âm thanh với Embed,
 *      và đặt trong viewport (`1x1px`, `opacity: 0.001`, `pointer-events: none`) để iOS không throttle offscreen video.
 *    - Tuyệt đối KHÔNG dùng `AudioContext` (vốn không ngăn Auto-Lock trên iOS) hay `canvas.captureStream` (vốn bị WebKit bỏ qua).
 */

let activeSubscribers = 0;
let wakeLockSentinel: any = null;
let isRequestingLock = false;
let isDeactivating = false;
let consecutiveLockFailures = 0;

let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
let reacquireTimer: ReturnType<typeof setTimeout> | null = null;
let blurTimer: ReturnType<typeof setTimeout> | null = null;

// Real H.264 silent looping video element for iOS/iPadOS & fallback
let silentVideo: HTMLVideoElement | null = null;
let silentVideoTimeUpdateHandler: (() => void) | null = null;

const isIOSOrIPadOS = (): boolean => {
  if (typeof window === "undefined") return false;
  const nav = window.navigator as any;
  return (
    /iPad|iPhone|iPod/.test(nav.userAgent || "") ||
    (nav.platform === "MacIntel" && nav.maxTouchPoints > 1)
  );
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

const startSilentVideo = () => {
  if (typeof document === "undefined" || activeSubscribers <= 0) return;
  if (document.visibilityState !== "visible") return;

  try {
    if (!silentVideo) {
      const video = document.createElement("video");
      video.setAttribute("title", "No Sleep");
      video.setAttribute("playsinline", "");
      video.setAttribute("webkit-playsinline", "");
      video.setAttribute("muted", "");
      video.setAttribute("loop", "");
      video.setAttribute("aria-hidden", "true");
      video.playsInline = true;
      video.muted = true;
      video.defaultMuted = true;
      video.volume = 0;
      video.loop = true;
      video.autoplay = true;
      video.preload = "auto";
      (video as any).disablePictureInPicture = true;
      (video as any).disableRemotePlayback = true;
      video.tabIndex = -1;

      // Đặt trong viewport (1x1px, gần như trong suốt) để iOS Safari không tự pause video ngoài màn hình
      video.style.position = "fixed";
      video.style.bottom = "0";
      video.style.right = "0";
      video.style.width = "1px";
      video.style.height = "1px";
      video.style.opacity = "0.001";
      video.style.pointerEvents = "none";
      video.style.zIndex = "-1";

      const source = document.createElement("source");
      source.src = SILENT_WAKE_LOCK_MP4;
      source.type = "video/mp4";
      video.appendChild(source);

      // Giữ vòng lặp mượt trước khi chạm cuối file (chuẩn NoSleep.js cho iOS Safari)
      const handleTimeUpdate = () => {
        if (video.currentTime > 0.5) {
          video.currentTime = Math.random() * 0.2;
        }
      };
      video.addEventListener("timeupdate", handleTimeUpdate);
      silentVideoTimeUpdateHandler = handleTimeUpdate;

      document.body.appendChild(video);
      silentVideo = video;
    }

    if (silentVideo.paused) {
      const playPromise = silentVideo.play();
      if (playPromise && typeof playPromise.catch === "function") {
        playPromise.catch(() => {
          // Nếu bị chặn autoplay (vd: Low Power Mode), sẽ tự kích hoạt lại ở lần chạm màn hình tiếp theo
        });
      }
    }
  } catch {
    // Silent catch
  }
};

const stopSilentVideo = () => {
  try {
    if (silentVideo) {
      if (silentVideoTimeUpdateHandler) {
        silentVideo.removeEventListener("timeupdate", silentVideoTimeUpdateHandler);
        silentVideoTimeUpdateHandler = null;
      }
      silentVideo.pause();
      silentVideo.removeAttribute("src");
      silentVideo.innerHTML = "";
      silentVideo.load();
      if (silentVideo.parentNode) {
        silentVideo.parentNode.removeChild(silentVideo);
      }
      silentVideo = null;
    }
  } catch {
    // Silent catch
  }
};

const requestNativeWakeLock = async () => {
  if (typeof window === "undefined" || activeSubscribers <= 0) return;
  if (document.visibilityState !== "visible") return;

  if (!("wakeLock" in navigator)) {
    startSilentVideo();
    return;
  }

  if (wakeLockSentinel && !wakeLockSentinel.released) {
    return;
  }

  if (isRequestingLock) return;
  isRequestingLock = true;

  try {
    const lock = await (navigator as any).wakeLock.request("screen");

    // Nếu người dùng đã đóng modal hoặc ẩn tab trong lúc chờ promise
    if (activeSubscribers <= 0 || document.visibilityState !== "visible") {
      lock.release().catch(() => {});
      return;
    }

    wakeLockSentinel = lock;
    consecutiveLockFailures = 0;

    lock.addEventListener("release", () => {
      if (wakeLockSentinel === lock) {
        wakeLockSentinel = null;
      }

      // Tự động xin lại quyền nếu hệ thống/Safari tự nhả lock khi chạm vào iframe Embed
      if (!isDeactivating && activeSubscribers > 0 && document.visibilityState === "visible") {
        if (reacquireTimer) clearTimeout(reacquireTimer);
        const delayMs = consecutiveLockFailures > 0 ? 2000 : 600;
        reacquireTimer = setTimeout(() => {
          reacquireTimer = null;
          if (activeSubscribers > 0 && document.visibilityState === "visible") {
            requestNativeWakeLock();
          }
        }, delayMs);
      }
    });
  } catch {
    consecutiveLockFailures++;
    // Khi Native Wake Lock bị từ chối (Low Power Mode / PWA bug / trình duyệt cũ) -> đảm bảo lớp MP4 đang chạy
    startSilentVideo();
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
    if (activeSubscribers <= 0 || document.visibilityState !== "visible") return;

    if (!wakeLockSentinel || wakeLockSentinel.released) {
      requestNativeWakeLock();
    }

    if (silentVideo && silentVideo.paused) {
      silentVideo.play().catch(() => {});
    }
  }, 8000);
};

const activate = () => {
  if (typeof window === "undefined" || activeSubscribers <= 0) return;
  if (document.visibilityState !== "visible") return;

  isDeactivating = false;
  requestNativeWakeLock();

  // Trên mọi thiết bị iPhone / iPad, bật song song Silent H.264 MP4 để đảm bảo giữ sáng tuyệt đối
  // kể cả khi xem Embed inline hoặc chạy dưới dạng PWA Home Screen
  if (isIOSOrIPadOS()) {
    startSilentVideo();
  }

  startHeartbeat();
};

const deactivate = () => {
  isDeactivating = true;
  clearTimers();
  stopHeartbeat();
  releaseNativeWakeLock();
  stopSilentVideo();
  consecutiveLockFailures = 0;
};

if (typeof window !== "undefined") {
  const onUserInteraction = () => {
    if (activeSubscribers > 0 && document.visibilityState === "visible") {
      if (!wakeLockSentinel || wakeLockSentinel.released) {
        requestNativeWakeLock();
      }
      if (silentVideo && silentVideo.paused) {
        silentVideo.play().catch(() => {});
      } else if (isIOSOrIPadOS() && !silentVideo) {
        startSilentVideo();
      }
    }
  };

  const onVisibilityChange = () => {
    if (document.visibilityState === "visible" && activeSubscribers > 0) {
      activate();
    } else if (document.visibilityState !== "visible") {
      deactivate();
    }
  };

  const onWindowBlur = () => {
    // Khi user chạm vào iframe Embed để Play / Tua / Fullscreen, trang cha nhận sự kiện blur.
    // Chờ 600ms để focus ổn định rồi kiểm tra & giành lại Wake Lock nếu bị Safari/Chrome nhả mất.
    if (activeSubscribers > 0 && document.visibilityState === "visible") {
      if (blurTimer) clearTimeout(blurTimer);
      blurTimer = setTimeout(() => {
        blurTimer = null;
        if (activeSubscribers > 0 && document.visibilityState === "visible") {
          if (!wakeLockSentinel || wakeLockSentinel.released) {
            requestNativeWakeLock();
          }
          if (silentVideo && silentVideo.paused) {
            silentVideo.play().catch(() => {});
          }
        }
      }, 600);
    }
  };

  const onFullscreenChange = () => {
    if (activeSubscribers > 0 && document.visibilityState === "visible") {
      setTimeout(() => {
        if (activeSubscribers > 0 && document.visibilityState === "visible") {
          if (!wakeLockSentinel || wakeLockSentinel.released) {
            requestNativeWakeLock();
          }
          if (silentVideo && silentVideo.paused) {
            silentVideo.play().catch(() => {});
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
    if (activeSubscribers === 1) {
      activate();
    } else if (document.visibilityState === "visible") {
      if (!wakeLockSentinel || wakeLockSentinel.released) {
        requestNativeWakeLock();
      }
      if (isIOSOrIPadOS()) {
        startSilentVideo();
      }
    }

    return () => {
      activeSubscribers = Math.max(0, activeSubscribers - 1);
      if (activeSubscribers === 0) {
        deactivate();
      }
    };
  }, [enabled]);
}
