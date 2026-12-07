"use client";

import { useEffect, useRef, useState } from "react";
import { socket } from "@/services/socket.service";
import { useWakeLock } from "@/hooks/useWakeLock";

type HookProps = {
  src: string;
  movieId: string | number;
  movieTitle: string;
  isSeries: boolean;
  onNext?: () => void;
  onProgress?: (currentTime: number) => void;
  onFullscreenChange?: (isFullscreen: boolean) => void;
  initialTime: number;
  movieData: any;
  isWatchParty: boolean;
  serverName?: string;
  isEmbed?: boolean;
};

export function useVideoPlayerLogic({
  src, movieId, movieTitle, isSeries, onNext, onProgress, onFullscreenChange, initialTime, movieData, isWatchParty, serverName, isEmbed
}: HookProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const playerContainerRef = useRef<HTMLDivElement>(null);
  const timelineRef = useRef<HTMLDivElement>(null);

  const [loading, setLoading] = useState(true);
  const [isPlaying, setIsPlaying] = useState(true);
  const [isMuted, setIsMuted] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showControls, setShowControls] = useState(true);
  const [showNextButton, setShowNextButton] = useState(false);
  const [showSkipIntroButton, setShowSkipIntroButton] = useState(false);

  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [isDragging, setIsDragging] = useState(false);

  const timeoutRef = useRef<NodeJS.Timeout | null>(null);
  const clickTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const leftRippleTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const rightRippleTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const pauseTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  const [showLeftRipple, setShowLeftRipple] = useState(false);
  const [showRightRipple, setShowRightRipple] = useState(false);

  const hasSyncedInitialTimeRef = useRef<string>("");
  const lastSavedTimeRef = useRef<number>(-1);
  const currentTimeRef = useRef(0);
  const isWatchPartyRef = useRef(isWatchParty);
  const prevMovieIdRef = useRef<string | null>(null);
  const onProgressRef = useRef(onProgress);
  const roomIdRef = useRef<string | null>(null);

  useEffect(() => { isWatchPartyRef.current = isWatchParty; }, [isWatchParty]);
  useEffect(() => { onProgressRef.current = onProgress; }, [onProgress]);
  useEffect(() => {
    currentTimeRef.current = currentTime;
    if (onProgressRef.current) onProgressRef.current(currentTime);
  }, [currentTime]);

  useEffect(() => {
    const urlParams = new URLSearchParams(window.location.search);
    roomIdRef.current = urlParams.get("room");
  }, []);

  const isEmbedPlayer = isEmbed !== undefined
    ? isEmbed
    : Boolean(src && !src.includes(".m3u8") && (src.includes("player.") || src.includes("/player/") || src.includes("embed") || src.includes("/share/")));
  useWakeLock(!isEmbedPlayer && isPlaying);

  const handleUserInteraction = () => {
    setShowControls(true);
    if (timeoutRef.current) clearTimeout(timeoutRef.current);
    if (isPlaying && !isDragging) {
      timeoutRef.current = setTimeout(() => setShowControls(false), 3000);
    }
  };

  const saveWatchingProgress = async (timeToSave: number, isEnding = false) => {
    if (timeToSave <= 0 && !isEnding) return;
    if (isWatchPartyRef.current === true || isWatchParty === true) return;

    if (isWatchPartyRef.current || isWatchParty) return; // 🛡️ CHỈ LƯU REDIS KHI XEM CHUNG, CẤM LƯU VÀO HISTORY DB / LOCALSTORAGE

    const token = localStorage.getItem("myflix_token");
    const userString = localStorage.getItem("myflix_user");

    // --- KHỐI NHẬN DIỆN THÔNG TIN TẬP PHIM SIÊU CHUẨN (FIXED: BÓC CHUẨN TỪ MOVIEID ĐANG PHÁT) ---
    const originalEpCurrent = movieData?.episode_current || "";
    const cleanMovieId = String(movieId).split('-')[0];

    const isActuallySeries = isSeries || originalEpCurrent.toLowerCase().includes("tập") || (movieData?.type && movieData.type !== 'single');

    let currentEpisodeSlug = "full";
    if (String(movieId).includes('-')) {
      currentEpisodeSlug = String(movieId).split('-').slice(1).join('-');
    }

    const currentEpisodeName = (isActuallySeries && currentEpisodeSlug !== "full")
      ? `Tập ${currentEpisodeSlug}`
      : (originalEpCurrent || "Full");

    const finalWatchId = (currentEpisodeSlug !== "full") ? `${cleanMovieId}-${currentEpisodeSlug}` : cleanMovieId;
    // -----------------------------------------------------

    const targetId = movieData?.id || movieData?._id || cleanMovieId;
    const targetPoster = movieData?.poster || movieData?.poster_url || movieData?.thumb_url || "";
    const targetThumb = movieData?.thumb_url || movieData?.poster_url || movieData?.poster || "";
    const targetTitle = movieData?.name || movieData?.title || movieTitle || "";

    const historyItem = {
      watchId: finalWatchId,
      episodeSlug: currentEpisodeSlug,
      episodeName: currentEpisodeName,
      currentTime: isEnding ? 0 : Math.floor(timeToSave),
      updatedAt: new Date().toISOString(),
      movie: {
        id: targetId,
        _id: targetId,
        slug: movieData?.slug || cleanMovieId,
        title: targetTitle,
        name: targetTitle,
        description: movieData?.description || movieData?.content || "",
        poster: targetPoster,
        poster_url: targetPoster,
        thumb_url: targetThumb,
        banner: movieData?.banner || targetPoster,
        year: movieData?.year || 2026,
        duration: movieData?.duration || movieData?.time || "",
        country: typeof movieData?.country === "string" ? movieData.country : (movieData?.country?.[0]?.name || ""),
        genre: typeof movieData?.genre === "string" ? movieData.genre : (movieData?.category?.[0]?.name || ""),
        episode_current: originalEpCurrent
      }
    };

    // 🌟 NHÁNH 1: ĐÃ ĐĂNG NHẬP ➔ CHỈ ĐẨY LÊN DATABASE, CẤM GHI VÀO LOCAL STORAGE
    if (token && userString) {
      const user = JSON.parse(userString);
      try {
        const res = await fetch(`${process.env.NEXT_PUBLIC_BACKEND_URL || "http://localhost:5000"}/api/history/sync`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ userId: user.id, localHistory: [historyItem] })
        });
        if (res.ok) {
          window.dispatchEvent(new Event("myflix_history_updated"));
        }
      } catch (err) {
        console.error("❌ Lỗi đẩy DB:", err);
      }
    }
    // 🌟 NHÁNH 2: CHƯA ĐĂNG NHẬP ➔ MỚI ĐƯỢC PHÉP GHI VÀO LOCAL STORAGE
    else {
      try {
        const localHist = localStorage.getItem("myflix_history");
        let historyArray = localHist ? JSON.parse(localHist) : [];

        // LỌC SẠCH BẤT KỲ TẬP CŨ NÀO CỦA PHIM NÀY TRƯỚC KHI CHÈN
        historyArray = historyArray.filter((item: any) => item.movie.id !== historyItem.movie.id);

        if (!isEnding) {
          historyArray.unshift(historyItem);
        }

        localStorage.setItem("myflix_history", JSON.stringify(historyArray.slice(0, 15)));
        window.dispatchEvent(new Event("myflix_history_updated"));
      } catch (e) { }
    }
  };

  // 🛡️ HÀM BẮN API TIME-ONLY: SIÊU NHẸ (TIẾT KIỆM BĂNG THÔNG & DB)
  const saveWatchingProgressTimeOnly = (timeToSave: number) => {
    if (timeToSave <= 0) return;

    // 🛡️ LỚP CHẮN 1: Chống spam kim giây (Tránh lưu liên tục nếu cách nhau < 2 giây)
    if (Math.abs(timeToSave - lastSavedTimeRef.current) < 2) return;
    lastSavedTimeRef.current = timeToSave;

    const token = localStorage.getItem("myflix_token");
    const userString = localStorage.getItem("myflix_user");

    const cleanMovieId = String(movieId).split('-')[0];
    let currentEpisodeSlug = "full";
    if (String(movieId).includes('-')) {
      currentEpisodeSlug = String(movieId).split('-').slice(1).join('-');
    }

    if (isWatchPartyRef.current === true || isWatchParty === true) {
      const roomId = roomIdRef.current;
      if (roomId) {
        socket.emit("host_update_room_state", {
          roomId,
          currentTime: Math.floor(timeToSave),
          isPlaying: false
        });
      }
      return;
    }

    const finalWatchId = (currentEpisodeSlug !== "full") ? `${cleanMovieId}-${currentEpisodeSlug}` : cleanMovieId;

    if (token && userString) {
      const user = JSON.parse(userString);
      fetch(`${process.env.NEXT_PUBLIC_BACKEND_URL || "http://localhost:5000"}/api/history/update-time`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId: user.id,
          movieId: finalWatchId,
          currentTime: Math.floor(timeToSave),
          serverName: serverName || "",
          isEmbed: isEmbed === true
        }),
        keepalive: true // 🛡️ Giữ request sống sót bay đi được kể cả khi trình duyệt đóng/unmount
      }).catch(() => { });
    } else {
      // Fallback: Đồng bộ nhanh vào Local Storage cho Guest
      try {
        const localHist = localStorage.getItem("myflix_history");
        if (localHist) {
          let historyArray = JSON.parse(localHist);
          const idx = historyArray.findIndex((item: any) => item.watchId === finalWatchId);
          if (idx !== -1) {
            historyArray[idx].currentTime = Math.floor(timeToSave);
            historyArray[idx].updatedAt = new Date().toISOString();
            localStorage.setItem("myflix_history", JSON.stringify(historyArray));
          }
        }
      } catch (e) { }
    }
  };

  const togglePlay = () => {
    if (!videoRef.current) return;
    if (isPlaying) {
      videoRef.current.pause();
      setIsPlaying(false);

      if (isWatchPartyRef.current === true || isWatchParty === true) {
        const roomId = roomIdRef.current;
        if (roomId) socket.emit("host_action_sync", { roomId, currentTime: videoRef.current.currentTime, isPlaying: false });
      }

      // 🛡️ LỚP CHẮN 2: Debounce nút Pause (Đợi 1000ms mới kích hoạt lưu)
      pauseTimeoutRef.current = setTimeout(() => {
        if (videoRef.current) saveWatchingProgressTimeOnly(videoRef.current.currentTime);
      }, 1000);
    } else {
      // Nếu người dùng bấm Play lại trong vòng 1 giây -> Lập tức hủy lệnh lưu của nút Pause vừa rồi
      if (pauseTimeoutRef.current) clearTimeout(pauseTimeoutRef.current);

      videoRef.current.play().catch(() => { });
      setIsPlaying(true);
      handleUserInteraction();

      if (isWatchPartyRef.current === true || isWatchParty === true) {
        const roomId = roomIdRef.current;
        if (roomId) socket.emit("host_action_sync", { roomId, currentTime: videoRef.current.currentTime, isPlaying: true });
      }
    }
  };

  const toggleMute = (e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    if (!videoRef.current) return;
    videoRef.current.muted = !isMuted;
    setIsMuted(!isMuted);
    handleUserInteraction();
  };

  const skipTime = (e?: React.MouseEvent | null, amount: number = 10) => {
    if (e) e.stopPropagation();
    if (!videoRef.current) return;
    const newTime = Math.max(0, Math.min(videoRef.current.duration, videoRef.current.currentTime + amount));
    videoRef.current.currentTime = newTime;
    setCurrentTime(newTime);
    handleUserInteraction();

    if (isWatchPartyRef.current === true || isWatchParty === true) {
      const roomId = roomIdRef.current;
      if (roomId) socket.emit("host_action_sync", { roomId, currentTime: newTime, isPlaying: !videoRef.current.paused });
    }
  };

  const handleSkipIntro = (e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    if (!videoRef.current) return;
    videoRef.current.currentTime = 90;
    setCurrentTime(90);
    setShowSkipIntroButton(false);
    handleUserInteraction();
  };

  const toggleFullscreen = (e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    const container = playerContainerRef.current;
    const video = videoRef.current;
    if (!container) return;

    const isIPhone = /iPhone|iPod/.test(navigator.userAgent);
    const isIPad = /iPad/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

    // 📱 Trên iPhone: Gọi trực tiếp webkitEnterFullscreen của iOS AVPlayer
    // Hệ điều hành Apple kích hoạt phiên toàn màn hình phần cứng, KHÔNG BAO GIỜ TẮT MÀN HÌNH (kể cả Tiết kiệm pin)
    if (isIPhone && video && typeof (video as any).webkitEnterFullscreen === "function") {
      try {
        (video as any).webkitEnterFullscreen();
        return;
      } catch (err) {}
    }

    if (isIPhone || isIPad) {
      if (!isFullscreen) {
        const maxEdge = Math.max(window.innerWidth, window.innerHeight);
        const minEdge = Math.min(window.innerWidth, window.innerHeight);
        container.style.position = "fixed"; container.style.zIndex = "999999"; container.style.backgroundColor = "#000000";
        if (isIPad) {
          container.style.top = "0"; container.style.left = "0"; container.style.width = "100vw"; container.style.height = "100vh"; container.style.transform = "none";
        } else {
          if (window.innerHeight > window.innerWidth) {
            container.style.top = "53%"; container.style.left = "50%"; container.style.width = `${maxEdge}px`; container.style.height = `${minEdge}px`; container.style.transform = "translate(-50%, -50%) rotate(90deg)";
          } else {
            container.style.top = "0"; container.style.left = "0"; container.style.width = "100vw"; container.style.height = "100vh"; container.style.transform = "none";
          }
        }
        document.body.style.overflow = "hidden"; container.style.touchAction = "none"; setIsFullscreen(true);
        if (onFullscreenChange) onFullscreenChange(true);
      } else {
        container.style.position = ""; container.style.top = ""; container.style.left = ""; container.style.width = ""; container.style.height = ""; container.style.transform = ""; container.style.zIndex = ""; container.style.backgroundColor = ""; container.style.touchAction = ""; document.body.style.overflow = ""; setIsFullscreen(false);
        if (onFullscreenChange) onFullscreenChange(false);
      }
    } else {
      if (!document.fullscreenElement) container.requestFullscreen().catch(() => { });
      else document.exitFullscreen().catch(() => { });
    }
    handleUserInteraction();
  };

  const handleTimelineUpdate = (clientX: number, clientY: number) => {
    const timeline = timelineRef.current;
    const video = videoRef.current;
    if (!timeline || !video || duration === 0) return;

    const rect = timeline.getBoundingClientRect();
    const isIPhone = /iPhone|iPod/.test(navigator.userAgent);
    const isIPhonePortraitFull = isIPhone && isFullscreen && (window.innerHeight > window.innerWidth);

    let percentage = 0;
    if (isIPhonePortraitFull) percentage = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
    else percentage = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));

    video.currentTime = percentage * duration;
    setCurrentTime(video.currentTime);
    handleUserInteraction();

    if (isWatchPartyRef.current === true || isWatchParty === true) {
      const roomId = roomIdRef.current;
      if (roomId) socket.emit("host_action_sync", { roomId, currentTime: video.currentTime, isPlaying: !video.paused });
    }
  };

  useEffect(() => {
    const handleFullscreenChangeGlobal = () => {
      const isFull = !!document.fullscreenElement || !!(document as any).webkitFullscreenElement;
      setIsFullscreen(isFull);
      if (onFullscreenChange) onFullscreenChange(isFull);
    };
    document.addEventListener("fullscreenchange", handleFullscreenChangeGlobal);
    document.addEventListener("webkitfullscreenchange", handleFullscreenChangeGlobal);
    return () => {
      document.removeEventListener("fullscreenchange", handleFullscreenChangeGlobal);
      document.removeEventListener("webkitfullscreenchange", handleFullscreenChangeGlobal);
    };
  }, [onFullscreenChange]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const activeEl = document.activeElement;
      if (activeEl?.tagName === "INPUT" || activeEl?.tagName === "TEXTAREA" || (activeEl as HTMLElement)?.isContentEditable) {
        return;
      }
      if (!videoRef.current) return;

      const key = e.key.toLowerCase();
      const isButtonOrLink = activeEl?.tagName === "BUTTON" || activeEl?.tagName === "A";

      // 🛡️ BẢO VỆ ĐIỀU HƯỚNG REMOTE ANDROID TV / MÁY CHIẾU:
      // Khi người dùng đang focus vào nút bấm trong Modal (Tập phim, Server, Đóng, Chế độ rạp chiếu),
      // TUYỆT ĐỐI KHÔNG chặn phím mũi tên và Space/Enter để remote TV tự do di chuyển giữa các nút!
      if (!isFullscreen && isButtonOrLink) {
        // Chỉ xử lý phím F (fullscreen) hoặc M (mute) nếu không phải phím điều hướng
        if (key === "f") {
          e.preventDefault();
          toggleFullscreen();
        } else if (key === "m") {
          e.preventDefault();
          toggleMute();
        }
        return;
      }

      const isSeekForward =
        key === "arrowright" ||
        key === ">" ||
        key === "." ||
        key === "l" ||
        e.keyCode === 228 ||
        e.key === "MediaFastForward" ||
        e.key === "MediaTrackNext";

      const isSeekBackward =
        key === "arrowleft" ||
        key === "<" ||
        key === "," ||
        key === "j" ||
        e.keyCode === 227 ||
        e.key === "MediaRewind" ||
        e.key === "MediaTrackPrevious";

      const isPlayPause =
        e.code === "Space" ||
        key === " " ||
        key === "k" ||
        key === "mediaplaypause" ||
        e.keyCode === 179 ||
        e.keyCode === 85;

      if (isPlayPause) {
        e.preventDefault();
        togglePlay();
      } else if (isSeekForward) {
        e.preventDefault();
        skipTime(null, 10);
      } else if (isSeekBackward) {
        e.preventDefault();
        skipTime(null, -10);
      } else if (key === "arrowup") {
        e.preventDefault();
        videoRef.current.volume = Math.min(1, Math.round((videoRef.current.volume + 0.1) * 10) / 10);
        if (videoRef.current.muted && videoRef.current.volume > 0) {
          videoRef.current.muted = false;
          setIsMuted(false);
        }
        handleUserInteraction();
      } else if (key === "arrowdown") {
        e.preventDefault();
        videoRef.current.volume = Math.max(0, Math.round((videoRef.current.volume - 0.1) * 10) / 10);
        if (videoRef.current.volume === 0) {
          videoRef.current.muted = true;
          setIsMuted(true);
        }
        handleUserInteraction();
      } else if (key === "m") {
        e.preventDefault();
        toggleMute();
      } else if (key === "f") {
        e.preventDefault();
        toggleFullscreen();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isPlaying, isMuted, isFullscreen, duration]);

  useEffect(() => {
    const handleSuddenClose = () => {
      let targetTime = currentTimeRef.current;
      if (videoRef.current && videoRef.current.readyState >= 1) {
        targetTime = videoRef.current.currentTime;
      }

      // 🛡️ Cho phép targetTime === 0 lọt qua để gửi lệnh dọn rác 0s xuống API /sync
      if (targetTime < 0) return;

      // 🎯 NẾU LÀ PHÒNG XEM CHUNG: BẮN LỆNH CHỐT SỔ CUỐI CÙNG TRƯỚC KHI RÚT LUI HOẶC CHUYỂN TẬP
      if (isWatchPartyRef.current === true || isWatchParty === true) {
        const roomId = roomIdRef.current;
        if (roomId) {
          socket.emit("host_update_room_state", {
            roomId,
            currentTime: Math.floor(targetTime),
            isPlaying: false
          });
        }
        return;
      }

      // --- KHỐI NHẬN DIỆN THÔNG TIN TẬP PHIM SIÊU CHUẨN (FIXED: BÓC CHUẨN TỪ MOVIEID ĐANG PHÁT) ---
      const originalEpCurrent = movieData?.episode_current || "";
      const cleanMovieId = String(movieId).split('-')[0];

      const isActuallySeries = isSeries || originalEpCurrent.toLowerCase().includes("tập") || (movieData?.type && movieData.type !== 'single');

      let currentEpisodeSlug = "full";
      if (String(movieId).includes('-')) {
        currentEpisodeSlug = String(movieId).split('-').slice(1).join('-');
      }

      const currentEpisodeName = (isActuallySeries && currentEpisodeSlug !== "full")
        ? `Tập ${currentEpisodeSlug}`
        : (originalEpCurrent || "Full");


      const finalWatchId = (currentEpisodeSlug !== "full") ? `${cleanMovieId}-${currentEpisodeSlug}` : cleanMovieId;
      // -----------------------------------------------------

      const token = localStorage.getItem("myflix_token");
      const userString = localStorage.getItem("myflix_user");

      const targetTitle = movieData?.name || movieData?.title || movieTitle || "";

      const historyItem = {
        watchId: finalWatchId,
        episodeSlug: currentEpisodeSlug,
        episodeName: currentEpisodeName,
        currentTime: Math.floor(targetTime),
        updatedAt: new Date().toISOString(),
        movie: {
          id: movieData?.id || cleanMovieId,
          _id: movieData?.id || cleanMovieId,
          slug: movieData?.slug || cleanMovieId,
          title: targetTitle,
          name: targetTitle,
          description: movieData?.description || movieData?.content || "",
          poster: movieData?.poster || movieData?.poster_url || movieData?.thumb_url || "",
          poster_url: movieData?.poster_url || movieData?.poster || movieData?.thumb_url || "",
          thumb_url: movieData?.thumb_url || movieData?.poster || "",
          banner: movieData?.banner || movieData?.thumb_url || movieData?.poster || "",
          year: movieData?.year || 2026,
          duration: movieData?.duration || movieData?.time || "",
          country: typeof movieData?.country === "string" ? movieData.country : (movieData?.country?.[0]?.name || ""),
          genre: typeof movieData?.genre === "string" ? movieData.genre : (movieData?.category?.[0]?.name || ""),
          episode_current: originalEpCurrent // Giữ nguyên "Tập 16" cho Card ngoài Home hiển thị
        }
      };

      if (token && userString) {
        const user = JSON.parse(userString);
        const url = `${process.env.NEXT_PUBLIC_BACKEND_URL || "http://localhost:5000"}/api/history/sync`;
        const payload = JSON.stringify({ userId: user.id, localHistory: [historyItem] });

        if (navigator.sendBeacon) {
          navigator.sendBeacon(url, new Blob([payload], { type: "application/json" }));
        } else {
          fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: payload, keepalive: true });
        }

        // 🔥 KHÓA CHẶT: Bắn xong lệnh lên DB thì return luôn, không cho code chạy xuống dòng xử lý mảng local dưới!
        return;
      }

      // CHỈ KHI CHƯA ĐĂNG NHẬP (GUEST MODE) THÌ MỚI LỌC VÀ LƯU VÀO LOCAL STORAGE
      try {
        const localHist = localStorage.getItem("myflix_history");
        let historyArray = localHist ? JSON.parse(localHist) : [];
        historyArray = historyArray.filter((item: any) => item.movie.id !== historyItem.movie.id);
        if (targetTime > 0) {
          historyArray.unshift(historyItem);
        }
        localStorage.setItem("myflix_history", JSON.stringify(historyArray.slice(0, 15)));
      } catch (e) { }
    };

    window.addEventListener("beforeunload", handleSuddenClose);
    window.addEventListener("pagehide", handleSuddenClose);
    return () => {
      window.removeEventListener("beforeunload", handleSuddenClose);
      window.removeEventListener("pagehide", handleSuddenClose);
      handleSuddenClose();
    };
  }, [movieId, movieTitle, isSeries, movieData, isWatchParty]);

  // 🎯 CORE HLS ENGINE KHỞI CHẠY & BẮT ĐÚNG SỐ GIÂY (PHÂN NHÁNH ĐỌC SẠCH NGUỒN DATA ĐẦU VÀO)
  useEffect(() => {
    if (!videoRef.current || !src) return;

    setLoading(true); setShowNextButton(false); setShowSkipIntroButton(false);
    setIsPlaying(true);

    setCurrentTime(0);
    setDuration(0);

    const video = videoRef.current;
    let savedTime = initialTime > 0 ? initialTime : 0; // 🎯 Ưu tiên số giây do Modal tiêm vào (Khi đổi Server)

    const token = localStorage.getItem("myflix_token");

    if (savedTime === 0) {
      if (token) {
        // 🎯 LUỒNG ĐÃ ĐĂNG NHẬP: ĐỐI CHIẾU THẲNG MÃ TẬP ĐANG PHÁT VỚI MÃ TẬP LƯU TRONG DB
        if (movieData) {
          const dbWatchId = movieData.watchId_db || (movieData as any).watchid || "";

          if (String(dbWatchId) === String(movieId) && typeof movieData.currentTime === "number") {
            savedTime = movieData.currentTime;
          } else {
            // Bổ sung: Tìm trong sessionStorage nếu click từ Trending
            try {
              const dbHist = sessionStorage.getItem("myflix_db_history");
              if (dbHist) {
                const histArr = JSON.parse(dbHist);
                const found = histArr.find((h: any) => String(h.watchId) === String(movieId));
                if (found && typeof found.currentTime === "number") {
                  savedTime = found.currentTime;
                }
              }
            } catch (e) { }
          }
        }
      } else {
        // LUỒNG GUEST CHƯA LOGIN: Đối chiếu trực tiếp mã tập với két Local Storage
        try {
          const historyData = localStorage.getItem("myflix_history");
          if (historyData) {
            const found = JSON.parse(historyData).find((h: any) => String(h.watchId) === String(movieId));
            if (found && typeof found.currentTime === "number") {
              savedTime = found.currentTime;
            }
          }
        } catch (e) { }
      }
    }

    video.currentTime = savedTime;
    currentTimeRef.current = savedTime;

    if (video.canPlayType("application/vnd.apple.mpegurl")) {
      video.src = src;

      const handleNativeBeginFull = () => {
        setIsFullscreen(true);
        if (onFullscreenChange) onFullscreenChange(true);
      };
      const handleNativeEndFull = () => {
        setIsFullscreen(false);
        if (onFullscreenChange) onFullscreenChange(false);
      };
      video.addEventListener("webkitbeginfullscreen", handleNativeBeginFull);
      video.addEventListener("webkitendfullscreen", handleNativeEndFull);

      video.addEventListener('loadedmetadata', () => {
        setDuration(video.duration);
        video.currentTime = savedTime;

        // 📡 BÁO CÁO HOÀN TẤT LOAD, XIN GIỜ CHUẨN TỪ HOST (Dành cho iOS/Safari - Server 2 M3U8)
        if (isWatchPartyRef.current === true || isWatchParty === true) {
          const roomId = roomIdRef.current;
          if (roomId) socket.emit("guest_ready_to_sync", { roomId });
        }

        video.play().catch(() => { });
        setLoading(false);
      }, { once: true });
      return () => {
        if (video) {
          video.removeEventListener("webkitbeginfullscreen", handleNativeBeginFull);
          video.removeEventListener("webkitendfullscreen", handleNativeEndFull);
          video.pause();
          video.removeAttribute('src');
          video.load();
        }
      }
    }
    else {
      // ⚡ Lazy-load hls.js (~150KB) chỉ khi thực sự phát M3U8 trên trình duyệt không hỗ trợ native HLS
      let isCancelled = false;
      let hlsInstance: any = null;

      import("hls.js")
        .then(({ default: Hls }) => {
          if (isCancelled || !Hls.isSupported() || !videoRef.current) return;
          const hls = new Hls();
          hlsInstance = hls;
          hls.loadSource(src);
          hls.attachMedia(video);
          hls.on(Hls.Events.MANIFEST_PARSED, () => {
            if (isCancelled) return;
            setDuration(video.duration);
            video.currentTime = savedTime;

            // 📡 BÁO CÁO HOÀN TẤT LOAD, XIN GIỜ CHUẨN TỪ HOST (Dành cho Chrome/PC - Server 2 M3U8)
            if (isWatchPartyRef.current === true || isWatchParty === true) {
              const roomId = roomIdRef.current;
              if (roomId) socket.emit("guest_ready_to_sync", { roomId });
            }

            video.play().catch(() => { });
          });

          // 🛡️ LÁ CHẮN BẢO HIỂM CUỐI: Khi mảnh buffer phân đoạn phim đầu tiên nạp vào thành công, ép dí kim video về 0s một lần nữa để tránh dính cache cũ
          hls.on(Hls.Events.FRAG_BUFFERED, () => {
            if (!isCancelled && savedTime === 0 && video.currentTime > 5) {
              video.currentTime = 0;
            }
          }, { once: true });
        })
        .catch(() => {});

      return () => {
        isCancelled = true;
        // 🛡️ DỌN DẸP PLAYER TRIỆT ĐỂ KHI UNMOUNT
        if (hlsInstance) {
          hlsInstance.destroy();
          hlsInstance = null;
        }
        if (video) {
          video.pause();
          video.removeAttribute('src');
          video.load();
        }
      };
    }
  }, [src, movieId, movieData]);

  // 🛡️ ĐỒNG BỘ LỊCH SỬ XEM VÀ WATCH PARTY KHI CHẠY Ở CHẾ ĐỘ PLAYER EMBED (SERVER 1)
  useEffect(() => {
    const isEmbedPlayer = isEmbed !== undefined
      ? isEmbed
      : Boolean(src && !src.includes(".m3u8") && (src.includes("player.") || src.includes("/player/") || src.includes("embed") || src.includes("/share/")));
    if (isEmbedPlayer) {
      setLoading(false);
      saveWatchingProgress(initialTime || 0);

      // 📡 BÁO CÁO HOÀN TẤT LOAD, XIN GIỜ CHUẨN TỪ HOST (Dành cho Server 1 EMBED)
      if (isWatchPartyRef.current === true || isWatchParty === true) {
        const roomId = roomIdRef.current;
        if (roomId) socket.emit("guest_ready_to_sync", { roomId });
      }
    }
  }, [src, movieId, isEmbed]);

  // Luồng Polling Sync phòng xem chung
  useEffect(() => {
    if (initialTime <= 0 || !src) return;
    const sessionKey = String(movieId);
    if (hasSyncedInitialTimeRef.current === sessionKey) return;
    hasSyncedInitialTimeRef.current = sessionKey;

    const video = videoRef.current;
    if (!video) return;

    let attempts = 0;
    const seekPolling = setInterval(() => {
      attempts++;
      if (video && video.readyState >= 1) {
        if (Math.abs(video.currentTime - initialTime) > 0.5 && attempts <= 20) {
          video.currentTime = initialTime;
          setCurrentTime(initialTime);
        } else {
          clearInterval(seekPolling);
        }
      } else if (attempts > 20) {
        clearInterval(seekPolling);
      }
    }, 400);

    return () => clearInterval(seekPolling);
  }, [src, movieId]);

  // 🎯 LUỒNG HARD SYNC: ACTION TỪ HOST (PLAY/PAUSE/SEEK) ĐỂ TRẢ LỜI NGAY TỨC THÌ (< 0.5s)
  useEffect(() => {
    if (isWatchPartyRef.current !== true && isWatchParty !== true) return;

    const handleSyncAction = ({ currentTime, isPlaying: hostPlaying }: { currentTime: number, isPlaying: boolean }) => {
      const video = videoRef.current;
      if (!video) return;

      // Kéo kim thật chặt (0.5s) khi Host thao tác tay
      if (Math.abs(video.currentTime - currentTime) > 0.5) {
        video.currentTime = currentTime;
        setCurrentTime(currentTime);
      }

      if (hostPlaying && video.paused) {
        video.play().then(() => setIsPlaying(true)).catch(() => {
          video.muted = true; setIsMuted(true);
          video.play().then(() => setIsPlaying(true));
        });
      } else if (!hostPlaying && !video.paused) {
        video.pause();
        setIsPlaying(false);
      }
    };

    socket.on("sync_action_from_host", handleSyncAction);
    return () => {
      socket.off("sync_action_from_host", handleSyncAction);
    };
  }, [isWatchParty]);

  // 🎯 LUỒNG SOFT SYNC: HEARTBEAT ĐỂ NẮN CHỈNH KHI BỊ TRÔI SAU VÀI GIÂY ỔN ĐỊNH
  useEffect(() => {
    if (isWatchPartyRef.current !== true && isWatchParty !== true) return;

    const handleSoftSync = ({ currentTime, isPlaying: hostPlaying }: { currentTime: number, isPlaying: boolean }) => {
      const video = videoRef.current;
      if (!video || video.paused) return; // Nếu Guest đang tự pause đi WC thì không ép

      // Bù ping 1.5s giống lúc vào phòng. Nếu lệch > 2s (VD: do lag mạng), kéo âm thầm về +1.5s!
      const diff = video.currentTime - currentTime;
      if (Math.abs(diff) > 2) {
        video.currentTime = currentTime + 1.5;
        setCurrentTime(video.currentTime);
      }
    };

    socket.on("soft_sync_from_host", handleSoftSync);
    return () => {
      socket.off("soft_sync_from_host", handleSoftSync);
    };
  }, [isWatchParty]);

  useEffect(() => {
    if (isPlaying) handleUserInteraction();
    return () => {
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
      if (clickTimeoutRef.current) clearTimeout(clickTimeoutRef.current);
      if (leftRippleTimeoutRef.current) clearTimeout(leftRippleTimeoutRef.current);
      if (rightRippleTimeoutRef.current) clearTimeout(rightRippleTimeoutRef.current);
      if (pauseTimeoutRef.current) clearTimeout(pauseTimeoutRef.current);
    };
  }, [isPlaying]);

  return {
    videoRef, playerContainerRef, timelineRef,
    loading, setLoading, isPlaying, setIsPlaying, isMuted, setIsMuted, isFullscreen,
    showControls, setShowControls, showNextButton, setShowNextButton, showSkipIntroButton, setShowSkipIntroButton,
    currentTime, setCurrentTime, duration, setDuration, isDragging, setIsDragging,
    showLeftRipple, setShowLeftRipple, showRightRipple, setShowRightRipple,
    clickTimeoutRef, leftRippleTimeoutRef, rightRippleTimeoutRef,
    handleUserInteraction, togglePlay, toggleMute, skipTime, handleSkipIntro, toggleFullscreen, handleTimelineUpdate, saveWatchingProgress
  };
}