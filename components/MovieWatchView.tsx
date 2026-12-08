"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Movie } from "@/types/movie";
import VideoPlayer from "./VideoPlayer";
import { useMovieModalLogic, formatEpName } from "@/hooks/useMovieModalLogic";
import { useWakeLock, requestWakeLockNow } from "@/hooks/useWakeLock";
import { socket } from "@/services/socket.service";
import { FaArrowLeft } from "react-icons/fa";

type Props = {
  movie: Movie;
  onBack?: () => void;
};

const safeText = (val: any) => {
  if (!val) return "";
  if (typeof val === "string") return val;
  if (typeof val === "number") return String(val);
  if (Array.isArray(val)) {
    return val
      .map((item: any) => (typeof item === "object" ? item?.name || item?.title || "" : String(item)))
      .filter(Boolean)
      .join(", ");
  }
  if (typeof val === "object") return val.name || val.title || "";
  return String(val);
};

// [Design Read] Family: Hyper-Minimalist Cinema | Variance: 7/10 | Motion: 4/10 | Density: 6/10 | Accent: Crimson Red
export default function MovieWatchView({ movie, onBack }: Props) {
  const router = useRouter();
  const isWakeLockActive = useWakeLock(true);

  const handleGoBack = () => {
    window.dispatchEvent(new Event("myflix_history_updated"));
    if (onBack) {
      onBack();
      return;
    }
    if (typeof window !== "undefined" && window.history.length > 1) {
      router.back();
    } else {
      router.push("/");
    }
  };

  const {
    streamUrl,
    setStreamUrl,
    loading,
    episodes,
    setEpisodes,
    episodeData,
    activeServer,
    setActiveServer,
    activeEpisode,
    setActiveEpisode,
    activeEpisodeName,
    setActiveEpisodeName,
    isInMyList,
    setIsPlayerFullscreen,
    fullMovieDetail,
    hasNextEpisode,
    isEmbedMode,
    setIsEmbedMode,
    isHost,
    toggleMyList,
    handleProgress,
    handleNextEpisode,
    latestTimeRef,
  } = useMovieModalLogic(movie, handleGoBack);

  const [isTheaterMode, setIsTheaterMode] = useState(false);
  const [showShareMenu, setShowShareMenu] = useState(false);
  const [copied, setCopied] = useState(false);
  const shareMenuRef = useRef<HTMLDivElement>(null);
  const watchContainerRef = useRef<HTMLDivElement>(null);

  // Đồng bộ lịch sử khi rời trang xem phim
  useEffect(() => {
    return () => {
      window.dispatchEvent(new Event("myflix_history_updated"));
    };
  }, []);

  // Đóng menu chia sẻ khi click bên ngoài
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (shareMenuRef.current && !shareMenuRef.current.contains(e.target as Node)) {
        setShowShareMenu(false);
      }
    };
    if (showShareMenu) {
      document.addEventListener("click", handleClickOutside);
    }
    return () => {
      document.removeEventListener("click", handleClickOutside);
    };
  }, [showShareMenu]);

  // Hỗ trợ Remote TV / Máy chiếu: phím Back để quay lại (khi không ở Fullscreen)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const activeEl = document.activeElement as HTMLElement | null;
      if (
        activeEl?.tagName === "INPUT" ||
        activeEl?.tagName === "TEXTAREA" ||
        activeEl?.isContentEditable
      ) {
        return;
      }

      if (document.fullscreenElement || (document as any).webkitFullscreenElement) {
        return;
      }

      if (showShareMenu && (e.key === "Escape" || e.keyCode === 27 || e.keyCode === 4)) {
        e.preventDefault();
        setShowShareMenu(false);
        return;
      }

      const isBackKey =
        e.key === "Escape" ||
        e.keyCode === 27 ||
        e.keyCode === 4 ||
        e.keyCode === 10009 ||
        e.keyCode === 461;

      if (isBackKey) {
        e.preventDefault();
        e.stopPropagation();
        handleGoBack();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [showShareMenu]);

  const handleCopyLink = () => {
    const shareUrl = `${window.location.origin}/movie/${movie.slug || movie.id}`;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard
        .writeText(shareUrl)
        .then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        })
        .catch(() => {
          prompt("Sao chép liên kết:", shareUrl);
        });
    } else {
      prompt("Sao chép liên kết:", shareUrl);
    }
  };

  const handleShareFacebook = () => {
    const shareUrl = `${window.location.origin}/movie/${movie.slug || movie.id}`;
    window.open(
      `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(shareUrl)}`,
      "_blank",
      "width=600,height=500,location=no,toolbar=no"
    );
  };

  const handleShareMessenger = () => {
    const shareUrl = `${window.location.origin}/movie/${movie.slug || movie.id}`;
    const isMobile =
      typeof navigator !== "undefined" && /iPhone|iPad|iPod|Android/i.test(navigator.userAgent);
    if (isMobile) {
      window.location.href = `fb-messenger://share?link=${encodeURIComponent(shareUrl)}`;
      setTimeout(() => {
        window.open(
          `https://www.facebook.com/dialog/send?link=${encodeURIComponent(shareUrl)}&app_id=291494419107518&redirect_uri=${encodeURIComponent(shareUrl)}`,
          "_blank"
        );
      }, 1000);
    } else {
      window.open(
        `https://www.facebook.com/dialog/send?link=${encodeURIComponent(shareUrl)}&app_id=291494419107518&redirect_uri=${encodeURIComponent(shareUrl)}`,
        "_blank",
        "width=600,height=500,location=no,toolbar=no"
      );
    }
  };

  const handleNativeShare = async () => {
    const shareUrl = `${window.location.origin}/movie/${movie.slug || movie.id}`;
    if (navigator.share) {
      try {
        await navigator.share({
          title: safeText(movie.title) || "MyFlix",
          text: `Xem phim ${safeText(movie.title)} trên MyFlix!`,
          url: shareUrl,
        });
        setShowShareMenu(false);
      } catch {}
    } else {
      handleCopyLink();
    }
  };

  const handleSelectServer = (server: any) => {
    if (latestTimeRef.current > 0) {
      movie.currentTime = latestTimeRef.current;
    }

    setActiveServer(server.server_name);
    setEpisodes(server.server_data);

    let targetEp = server.server_data.find((ep: any) => ep.slug === activeEpisode);
    if (!targetEp) {
      targetEp = server.server_data[0];
      movie.currentTime = 0;
    }

    const urlToPlay = isEmbedMode
      ? targetEp.link_embed || targetEp.link_m3u8
      : targetEp.link_m3u8 || targetEp.link_embed;
    setStreamUrl(urlToPlay);
    setActiveEpisode(targetEp.slug);
    setActiveEpisodeName(formatEpName(targetEp.name));

    const urlParamsCheck = new URLSearchParams(window.location.search);
    if (!urlParamsCheck.has("room")) {
      const tkn = localStorage.getItem("myflix_token");
      const usrStr = localStorage.getItem("myflix_user");
      if (tkn && usrStr) {
        const usr = JSON.parse(usrStr);
        fetch(
          `${process.env.NEXT_PUBLIC_BACKEND_URL || "http://localhost:5000"}/api/history/update-time`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              userId: usr.id,
              movieId: movie.id,
              currentTime: Math.floor(latestTimeRef.current || 0),
              serverName: server.server_name,
              isEmbed: isEmbedMode,
            }),
          }
        ).catch(() => {});
      }
    }

    const roomId = urlParamsCheck.get("room");
    if (roomId && isHost) {
      const userString = localStorage.getItem("myflix_user");
      const user = userString ? JSON.parse(userString) : null;
      socket.emit("host_update_room_state", {
        roomId,
        hostUserId: user?.id,
        currentTime: latestTimeRef.current > 0 ? Math.floor(latestTimeRef.current) : 0,
        isPlaying: true,
        episodeSlug: targetEp.slug,
        episodeName: formatEpName(targetEp.name),
        serverName: server.server_name,
        isEmbedMode,
      });
    }
  };

  const handleSwitchPlayerMode = (useEmbed: boolean) => {
    setIsEmbedMode(useEmbed);
    const currentEp = episodes.find((ep: any) => ep.slug === activeEpisode) || episodes[0];
    if (currentEp) {
      const nextUrl = useEmbed
        ? currentEp.link_embed || currentEp.link_m3u8
        : currentEp.link_m3u8 || currentEp.link_embed;
      if (nextUrl) setStreamUrl(nextUrl);
    }

    const urlParamsCheck = new URLSearchParams(window.location.search);
    if (!urlParamsCheck.has("room")) {
      const tkn = localStorage.getItem("myflix_token");
      const usrStr = localStorage.getItem("myflix_user");
      if (tkn && usrStr) {
        const usr = JSON.parse(usrStr);
        fetch(
          `${process.env.NEXT_PUBLIC_BACKEND_URL || "http://localhost:5000"}/api/history/update-time`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              userId: usr.id,
              movieId: movie.id,
              currentTime: Math.floor(latestTimeRef.current || 0),
              serverName: activeServer,
              isEmbed: useEmbed,
            }),
          }
        ).catch(() => {});
      }
    }

    const roomId = urlParamsCheck.get("room");
    if (roomId && isHost) {
      const userString = localStorage.getItem("myflix_user");
      const user = userString ? JSON.parse(userString) : null;
      socket.emit("host_update_room_state", {
        roomId,
        hostUserId: user?.id,
        currentTime: latestTimeRef.current,
        isPlaying: true,
        episodeSlug: activeEpisode,
        episodeName: activeEpisodeName,
        serverName: activeServer,
        isEmbedMode: useEmbed,
      });
    }
  };

  const displayTitle = safeText(fullMovieDetail?.title || fullMovieDetail?.name || movie.title);
  const displayOriginName = safeText(fullMovieDetail?.origin_name || movie.origin_name);
  const displayYear = safeText(fullMovieDetail?.year || movie.year);
  const displayDuration = safeText(fullMovieDetail?.time || fullMovieDetail?.duration || movie.duration);
  const displayGenre = safeText(fullMovieDetail?.category || fullMovieDetail?.genre || movie.genre);
  const displayCountry = safeText(fullMovieDetail?.country || movie.country);
  const displayDescription = (
    fullMovieDetail?.content ||
    fullMovieDetail?.description ||
    movie.description ||
    "Đang cập nhật nội dung cho bộ phim này..."
  )
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .trim();

  return (
    <div
      ref={watchContainerRef}
      className="w-full flex-1 flex flex-col bg-[#09090b] text-white"
      style={{
        paddingBottom: "max(2.5rem, env(safe-area-inset-bottom, 0px))",
      }}
    >
      {/* Thanh điều hướng phụ trên cùng: Nút Quay lại + Tên phim + Chế độ Rạp chiếu */}
      <div
        className={`w-full mx-auto px-3 sm:px-6 lg:px-10 pt-20 sm:pt-24 pb-3 flex items-center justify-between gap-3 ${
          isTheaterMode ? "max-w-none" : "max-w-[1600px]"
        }`}
      >
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            data-tv-back="true"
            onClick={handleGoBack}
            className="shrink-0 inline-flex items-center gap-2 min-h-[42px] px-3.5 sm:px-4 py-2 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 hover:border-zinc-600 text-zinc-200 hover:text-white text-xs sm:text-sm lg:text-base font-semibold transition cursor-pointer focus:outline-none focus-visible:ring-4 focus-visible:ring-red-600 focus-visible:scale-105 active:scale-95"
          >
            <FaArrowLeft className="text-xs sm:text-sm" />
            <span>Quay lại</span>
          </button>

          <div className="min-w-0 hidden sm:flex items-center gap-2.5 text-sm lg:text-base text-zinc-400">
            <span className="text-white font-bold truncate max-w-[40vw]">{displayTitle}</span>
            {activeEpisodeName && (
              <span className="shrink-0 px-2.5 py-0.5 rounded bg-red-600/20 border border-red-600/40 text-red-400 text-xs lg:text-sm font-bold">
                {activeEpisodeName}
              </span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {/* Nút trạng thái & kích hoạt nhanh Giữ Sáng Màn Hình (1 chạm ngay trong User Gesture cho iPhone/iPad) */}
          <button
            type="button"
            onClick={() => {
              requestWakeLockNow();
            }}
            className={`inline-flex items-center gap-1.5 min-h-[42px] px-3 sm:px-3.5 py-2 rounded-lg border text-xs lg:text-sm font-semibold transition cursor-pointer focus:outline-none focus-visible:ring-4 focus-visible:ring-red-600 active:scale-95 ${
              isWakeLockActive
                ? "bg-emerald-950/60 border-emerald-700/60 text-emerald-300"
                : "bg-amber-950/60 border-amber-700/60 text-amber-300 hover:bg-amber-900/60"
            }`}
            title={
              isWakeLockActive
                ? "Màn hình đang được giữ sáng liên tục"
                : "Chạm để kích hoạt giữ sáng màn hình trên điện thoại/iPad"
            }
          >
            <span
              className={`w-2 h-2 rounded-full ${
                isWakeLockActive ? "bg-emerald-400 animate-pulse" : "bg-amber-400"
              }`}
            />
            <span className="hidden xs:inline sm:inline">
              {isWakeLockActive ? "Đang giữ sáng" : "Bật giữ sáng"}
            </span>
          </button>

          {/* Nút Rạp Chiếu (Mở rộng khung phát cho Laptop, PC, Smart TV & Máy chiếu) */}
          <button
            type="button"
            onClick={() => setIsTheaterMode((prev) => !prev)}
            className="hidden md:inline-flex items-center gap-2 min-h-[42px] px-4 py-2 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 hover:border-zinc-600 text-zinc-200 hover:text-white text-xs lg:text-sm font-semibold transition cursor-pointer focus:outline-none focus-visible:ring-4 focus-visible:ring-red-600 focus-visible:scale-105 active:scale-95"
            title={isTheaterMode ? "Thu gọn khung xem" : "Mở rộng chế độ rạp chiếu"}
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="w-4 h-4"
            >
              {isTheaterMode ? (
                <>
                  <polyline points="4 14 10 14 10 20" />
                  <polyline points="20 10 14 10 14 4" />
                  <line x1="14" y1="10" x2="21" y2="3" />
                  <line x1="3" y1="21" x2="10" y2="14" />
                </>
              ) : (
                <>
                  <polyline points="15 3 21 3 21 9" />
                  <polyline points="9 21 3 21 3 15" />
                  <line x1="21" y1="3" x2="14" y2="10" />
                  <line x1="3" y1="21" x2="10" y2="14" />
                </>
              )}
            </svg>
            <span>{isTheaterMode ? "Thu gọn" : "Rạp chiếu"}</span>
          </button>
        </div>
      </div>

      {/* KHỐI SÂN KHẤU TRÌNH PHÁT (STAGE) - Tối ưu tỷ lệ 16:9 chuẩn trên Mobile, iPad, PC, TV & Máy chiếu */}
      <section
        className={`w-full bg-black border-y border-zinc-900 ${
          isTheaterMode ? "px-0" : "sm:px-6 lg:px-10"
        }`}
      >
        <div
          className={`w-full mx-auto bg-black overflow-hidden transition-all duration-300 ${
            isTheaterMode
              ? "max-w-none h-[56vw] max-h-[86vh] min-h-[300px]"
              : "max-w-[1520px] aspect-video max-h-[78vh] sm:rounded-xl sm:border sm:border-zinc-800/80 shadow-[0_20px_60px_rgba(0,0,0,0.85)]"
          }`}
        >
          {loading ? (
            <div className="w-full h-full flex flex-col items-center justify-center text-zinc-400 bg-black gap-3">
              <div className="w-11 h-11 border-4 border-zinc-800 border-t-red-600 rounded-full animate-spin" />
              <p className="text-xs sm:text-sm text-zinc-400 animate-pulse">
                Đang kết nối máy chủ phim...
              </p>
            </div>
          ) : streamUrl ? (
            <VideoPlayer
              key={`${movie.id}-${activeEpisode}-${activeServer}-${isEmbedMode ? "embed" : "hls"}`}
              src={streamUrl}
              movieId={`${movie.id}-${activeEpisode}`}
              movieTitle={displayTitle}
              onProgress={handleProgress}
              isSeries={hasNextEpisode}
              onNext={handleNextEpisode}
              initialTime={typeof movie.currentTime === "number" ? Math.floor(movie.currentTime) : 0}
              onFullscreenChange={(isFs) => setIsPlayerFullscreen(isFs)}
              movieData={fullMovieDetail || movie}
              isWatchParty={false}
              serverName={activeServer}
              isEmbed={isEmbedMode}
            />
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center text-zinc-400 bg-zinc-950 p-6 text-center">
              <span className="text-4xl mb-2">⚠️</span>
              <p className="text-sm sm:text-base font-semibold text-zinc-200 mb-1">
                Nguồn phát này hiện chưa khả dụng hoặc đang cập nhật
              </p>
              <p className="text-xs sm:text-sm text-zinc-500 max-w-md">
                Mẹo: Bạn có thể đổi sang Server khác trên thanh điều hướng hoặc chọn bản dịch khác bên dưới.
              </p>
            </div>
          )}
        </div>
      </section>

      {/* KHỐI THÔNG TIN & DANH SÁCH TẬP (Bố cục 2 cột bất đối xứng trên màn lớn, dọc gọn gàng trên Mobile/iPad) */}
      <section className="w-full max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-10 pt-5 sm:pt-7 lg:pt-8">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-10 items-start">
          {/* CỘT TRÁI: Tiêu đề, Bộ điều khiển nguồn/player, Thao tác & Mô tả */}
          <div className="lg:col-span-7 xl:col-span-8 space-y-5 sm:space-y-6">
            <div>
              <div className="flex flex-wrap items-center gap-2.5 mb-2">
                <h1 className="text-2xl sm:text-3xl lg:text-4xl 2xl:text-5xl font-black tracking-tight text-white leading-tight">
                  {displayTitle}
                </h1>
                {activeEpisodeName && (
                  <span className="sm:hidden px-2.5 py-0.5 rounded bg-red-600/20 border border-red-600/40 text-red-400 text-xs font-bold">
                    {activeEpisodeName}
                  </span>
                )}
              </div>

              {displayOriginName && (
                <p className="text-sm sm:text-base text-zinc-400 italic mb-3">
                  {displayOriginName} {displayYear ? `(${displayYear})` : ""}
                </p>
              )}

              <div className="flex flex-wrap items-center gap-2 sm:gap-3 text-xs sm:text-sm lg:text-base text-zinc-300 font-medium">
                {displayYear && <span className="text-green-500 font-bold">{displayYear}</span>}
                {displayDuration && (
                  <span className="bg-zinc-900 border border-zinc-800 text-zinc-200 px-2.5 py-0.5 rounded">
                    {displayDuration}
                  </span>
                )}
                {displayGenre && <span className="text-zinc-300">{displayGenre}</span>}
                {displayCountry && (
                  <span className="text-zinc-400 border-l border-zinc-800 pl-3">{displayCountry}</span>
                )}
              </div>
            </div>

            {/* Khối điều khiển Nguồn Dịch & Định dạng Trình phát */}
            <div className="p-4 sm:p-5 rounded-xl bg-[#121215] border border-zinc-800/80 space-y-4">
              {episodeData.length > 0 && (
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="text-xs sm:text-sm font-bold text-zinc-400 min-w-[72px] uppercase tracking-wider">
                    Bản dịch
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    {episodeData.map((server) => (
                      <button
                        key={server.server_name}
                        type="button"
                        onClick={() => handleSelectServer(server)}
                        className={`min-h-[40px] px-3.5 sm:px-4 py-2 text-xs sm:text-sm font-bold uppercase rounded-lg border transition cursor-pointer focus:outline-none focus-visible:ring-4 focus-visible:ring-white focus-visible:scale-105 active:scale-95 ${
                          activeServer === server.server_name
                            ? "bg-red-600 border-red-500 text-white shadow-md"
                            : "bg-zinc-900 border-zinc-700 text-zinc-300 hover:border-zinc-500 hover:text-white"
                        }`}
                      >
                        {server.server_name}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2.5">
                <span className="text-xs sm:text-sm font-bold text-zinc-400 min-w-[72px] uppercase tracking-wider">
                  Trình phát
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleSwitchPlayerMode(true)}
                    className={`min-h-[40px] px-4 py-2 text-xs sm:text-sm font-bold uppercase rounded-lg border transition cursor-pointer focus:outline-none focus-visible:ring-4 focus-visible:ring-white focus-visible:scale-105 active:scale-95 ${
                      isEmbedMode
                        ? "bg-amber-600 border-amber-500 text-white shadow-md"
                        : "bg-zinc-900 border-zinc-800 text-zinc-400 hover:border-zinc-600 hover:text-white"
                    }`}
                  >
                    EMBED (Ưu tiên)
                  </button>

                  <button
                    type="button"
                    onClick={() => handleSwitchPlayerMode(false)}
                    className={`min-h-[40px] px-4 py-2 text-xs sm:text-sm font-bold uppercase rounded-lg border transition cursor-pointer focus:outline-none focus-visible:ring-4 focus-visible:ring-white focus-visible:scale-105 active:scale-95 ${
                      !isEmbedMode
                        ? "bg-red-600 border-red-500 text-white shadow-md"
                        : "bg-zinc-900 border-zinc-800 text-zinc-400 hover:border-zinc-600 hover:text-white"
                    }`}
                  >
                    M3U8 HLS
                  </button>
                </div>
              </div>
            </div>

            {/* Nút Thao Tác: Danh sách của tôi & Chia sẻ */}
            <div className="flex flex-wrap items-center gap-3 relative">
              <button
                type="button"
                onClick={toggleMyList}
                className="min-h-[44px] flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-white text-sm lg:text-base font-bold transition border border-zinc-700 hover:border-white cursor-pointer focus:outline-none focus-visible:ring-4 focus-visible:ring-red-600 focus-visible:scale-105 active:scale-95"
              >
                {isInMyList ? (
                  <>
                    <span className="text-green-500 text-base">✓</span>
                    <span>Đã lưu vào danh sách</span>
                  </>
                ) : (
                  <>
                    <span className="text-lg">+</span>
                    <span>Thêm vào danh sách</span>
                  </>
                )}
              </button>

              <div className="relative" ref={shareMenuRef}>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setShowShareMenu((prev) => !prev);
                  }}
                  title="Chia sẻ phim"
                  className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-zinc-900 hover:bg-zinc-800 text-white text-sm lg:text-base font-semibold rounded-lg transition border border-zinc-700 hover:border-white cursor-pointer active:scale-95 focus:outline-none focus-visible:ring-4 focus-visible:ring-red-600 focus-visible:scale-105"
                >
                  <svg
                    className="w-4 h-4 text-zinc-200"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <circle cx="18" cy="5" r="3" />
                    <circle cx="6" cy="12" r="3" />
                    <circle cx="18" cy="19" r="3" />
                    <line x1="8.59" y1="13.51" x2="15.42" y2="17.49" />
                    <line x1="15.41" y1="6.51" x2="8.59" y2="10.49" />
                  </svg>
                  <span>Chia sẻ</span>
                </button>

                {showShareMenu && (
                  <div
                    onClick={(e) => e.stopPropagation()}
                    className="absolute left-0 top-full mt-2 w-60 bg-zinc-900 border border-zinc-700 rounded-xl shadow-[0_14px_40px_rgba(0,0,0,0.9)] p-2 z-50"
                  >
                    <div className="text-[11px] font-bold uppercase tracking-wider text-zinc-400 px-3 py-1.5 border-b border-zinc-800 mb-1">
                      Chia sẻ phim
                    </div>

                    <button
                      type="button"
                      onClick={handleCopyLink}
                      className="w-full min-h-[40px] flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-semibold text-zinc-200 hover:bg-zinc-800 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-red-600 transition text-left cursor-pointer"
                    >
                      {copied ? (
                        <>
                          <span className="text-green-500 font-bold">✓</span>
                          <span className="text-green-400 font-bold">Đã sao chép link!</span>
                        </>
                      ) : (
                        <>
                          <svg
                            className="w-4 h-4 text-zinc-400 shrink-0"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          >
                            <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
                            <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                          </svg>
                          <span>Sao chép liên kết</span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={handleShareFacebook}
                      className="w-full min-h-[40px] flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-semibold text-zinc-200 hover:bg-blue-600/20 hover:text-blue-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-600 transition text-left cursor-pointer"
                    >
                      <svg className="w-4 h-4 text-[#1877F2] fill-current shrink-0" viewBox="0 0 24 24">
                        <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z" />
                      </svg>
                      <span>Chia sẻ Facebook</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleShareMessenger}
                      className="w-full min-h-[40px] flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-semibold text-zinc-200 hover:bg-sky-600/20 hover:text-sky-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-600 transition text-left cursor-pointer"
                    >
                      <svg className="w-4 h-4 text-[#00B2FF] fill-current shrink-0" viewBox="0 0 24 24">
                        <path d="M12 0C5.373 0 0 4.974 0 11.111c0 3.498 1.744 6.614 4.469 8.654V24l4.088-2.242c1.093.303 2.252.464 3.443.464 6.627 0 12-4.974 12-11.111C24 4.974 18.627 0 12 0zm1.191 14.963l-3.055-3.26-5.963 3.26 6.559-6.963 3.13 3.259 5.889-3.259-6.56 6.963z" />
                      </svg>
                      <span>Gửi qua Messenger</span>
                    </button>

                    {typeof navigator !== "undefined" && typeof navigator.share === "function" && (
                      <button
                        type="button"
                        onClick={handleNativeShare}
                        className="w-full min-h-[40px] flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-semibold text-zinc-200 hover:bg-zinc-800 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-red-600 transition text-left cursor-pointer border-t border-zinc-800/80 mt-1"
                      >
                        <svg
                          className="w-4 h-4 text-zinc-400 shrink-0"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8" />
                          <polyline points="16 6 12 2 8 6" />
                          <line x1="12" y1="2" x2="12" y2="15" />
                        </svg>
                        <span>Chia sẻ khác...</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Nội dung tóm tắt phim */}
            <div className="pt-2 border-t border-zinc-800/80">
              <h2 className="text-sm sm:text-base lg:text-lg font-bold text-white uppercase tracking-wider mb-3 border-l-4 border-red-600 pl-3">
                Nội Dung Phim
              </h2>
              <div
                className="text-zinc-300 text-sm sm:text-base lg:text-lg leading-relaxed space-y-2.5"
                dangerouslySetInnerHTML={{ __html: displayDescription }}
              />
            </div>
          </div>

          {/* CỘT PHẢI: Danh sách tập phim (tối ưu cho Remote TV, Touch Mobile/iPad và PC) */}
          {episodes.length > 0 && (
            <aside className="lg:col-span-5 xl:col-span-4 w-full rounded-xl bg-[#121215] border border-zinc-800/80 p-4 sm:p-5">
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-sm sm:text-base font-bold text-white uppercase tracking-wider">
                  Danh sách tập ({episodes.length})
                </h3>
                {activeEpisodeName && (
                  <span className="text-xs font-semibold text-zinc-400">
                    Đang xem: <strong className="text-red-500">{activeEpisodeName}</strong>
                  </span>
                )}
              </div>

              <div
                className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-3 xl:grid-cols-4 gap-2.5 max-h-[340px] lg:max-h-[480px] overflow-y-auto pr-1.5 custom-scrollbar overscroll-contain"
                style={{ WebkitOverflowScrolling: "touch" }}
              >
                {episodes.map((ep, idx) => {
                  const urlToPlay = isEmbedMode
                    ? ep.link_embed || ep.link_m3u8
                    : ep.link_m3u8 || ep.link_embed;
                  const isPlayable = Boolean(urlToPlay);
                  const isActive = activeEpisode === ep.slug;

                  return (
                    <button
                      key={`${ep.slug}-${idx}`}
                      type="button"
                      disabled={!isPlayable}
                      data-episode-btn="true"
                      data-active-episode={isActive ? "true" : undefined}
                      onClick={() => {
                        if (urlToPlay) {
                          movie.watchId_db = `${movie.id}-${ep.slug}`;
                          movie.currentTime = 0;
                          setStreamUrl(urlToPlay);
                          setActiveEpisode(ep.slug);
                          setActiveEpisodeName(formatEpName(ep.name));
                          // Cuộn nhẹ lên đầu trình phát trên điện thoại/máy chiếu khi đổi tập
                          window.scrollTo({ top: 0, behavior: "smooth" });
                        } else {
                          alert("Tập này không có link stream!");
                        }
                      }}
                      onFocus={(e) => {
                        try {
                          e.currentTarget.scrollIntoView({ behavior: "smooth", block: "nearest" });
                        } catch {
                          e.currentTarget.scrollIntoView();
                        }
                      }}
                      className={`min-h-[42px] py-2.5 px-2 rounded-lg text-xs sm:text-sm font-bold transition truncate cursor-pointer focus:outline-none focus-visible:ring-4 focus-visible:ring-white focus-visible:scale-105 focus-visible:z-10 active:scale-95 ${
                        !isPlayable
                          ? "opacity-25 cursor-not-allowed bg-zinc-900 text-zinc-600"
                          : isActive
                          ? "bg-red-600 text-white ring-2 ring-red-400/60 shadow-lg"
                          : "bg-zinc-900 border border-zinc-800 text-zinc-300 hover:bg-zinc-800 hover:text-white hover:border-zinc-600"
                      }`}
                    >
                      {formatEpName(ep.name)}
                    </button>
                  );
                })}
              </div>
            </aside>
          )}
        </div>
      </section>
    </div>
  );
}
