"use client";

import { use, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import MovieWatchView from "@/components/MovieWatchView";
import { Movie } from "@/types/movie";
import { movieService } from "@/services/movie.service";
import { useServer } from "@/context/ServerContext";

// [Design Read] Dedicated full-page streaming route optimized for PC, mobile, iPad, Smart TV, and projectors with zero modal confinement.
export default function MovieDetailPage({ params }: { params: Promise<{ slug: string }> }) {
  const resolvedParams = use(params);
  const { slug } = resolvedParams;
  const router = useRouter();
  const { currentServerId } = useServer();

  const [movie, setMovie] = useState<Movie | null>(null);
  const [loading, setLoading] = useState(true);
  const [keyword, setKeyword] = useState("");

  useEffect(() => {
    let isMounted = true;
    const fetchMovie = async () => {
      setLoading(true);
      try {
        const data = await movieService.getMovieDetail(slug, currentServerId);
        if (!isMounted) return;

        const movieItem = data?.movie || data?.item;
        if (movieItem) {
          const formattedMovie: Movie = {
            id: movieItem._id || movieItem.id || slug,
            slug: movieItem.slug || slug,
            title: movieItem.name || movieItem.title || "Phim",
            description: movieItem.content || movieItem.description || movieItem.origin_name || "",
            banner:
              movieItem.banner ||
              movieItem.tmdb_backdrop ||
              movieItem.thumb_url ||
              movieItem.poster_url ||
              "",
            poster: movieItem.poster || movieItem.poster_url || movieItem.thumb_url || "",
            stream: "",
            year: movieItem.year || new Date().getFullYear(),
            duration: movieItem.time || "",
            country: movieItem.country?.[0]?.name || "Đang cập nhật",
            genre: movieItem.category?.[0]?.name || "Phim",
            episode_current: movieItem.episode_current || "Full",
            episode_total: movieItem.episode_total || "",
            origin_name: movieItem.origin_name || "",
          };
          setMovie(formattedMovie);
        } else {
          setMovie(null);
        }
      } catch (error) {
        console.error("Lỗi tải thông tin phim:", error);
        if (isMounted) setMovie(null);
      } finally {
        if (!isMounted) return;
        setLoading(false);
      }
    };

    fetchMovie();
    return () => {
      isMounted = false;
    };
  }, [slug, currentServerId]);

  const handleGoBack = () => {
    if (typeof window !== "undefined" && window.history.length > 1) {
      router.back();
    } else {
      router.push("/");
    }
  };

  return (
    <main className="bg-[#09090b] min-h-screen text-white flex flex-col">
      <Navbar keyword={keyword} setKeyword={setKeyword} />

      {loading ? (
        <div className="flex-1 flex flex-col items-center justify-center min-h-[70vh] pt-20 gap-4">
          <div className="w-12 h-12 border-4 border-zinc-800 border-t-red-600 rounded-full animate-spin" />
          <p className="text-zinc-400 font-medium text-sm sm:text-base animate-pulse">
            Đang tải trình phát phim...
          </p>
        </div>
      ) : movie ? (
        <MovieWatchView movie={movie} onBack={handleGoBack} />
      ) : (
        <div className="flex-1 flex flex-col items-center justify-center min-h-[65vh] pt-24 text-center px-4">
          <h2 className="text-2xl sm:text-3xl font-bold mb-2">Không tìm thấy phim</h2>
          <p className="text-zinc-400 mb-6 text-sm sm:text-base max-w-md">
            Phim bạn tìm kiếm có thể đã bị xóa, chưa có trên máy chủ hiện tại hoặc đường dẫn không đúng.
          </p>
          <button
            type="button"
            onClick={() => router.push("/")}
            className="min-h-[44px] bg-red-600 text-white font-bold px-6 py-2.5 rounded-lg hover:bg-red-700 transition cursor-pointer focus:outline-none focus-visible:ring-4 focus-visible:ring-white focus-visible:scale-105 active:scale-95"
          >
            Về trang chủ
          </button>
        </div>
      )}

      <Footer />
    </main>
  );
}
