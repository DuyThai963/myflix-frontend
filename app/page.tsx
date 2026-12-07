"use client";

import dynamic from "next/dynamic";
import HeroBanner from "@/components/HeroBanner";
import MovieRow from "@/components/MovieRow";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import { HeroSkeleton, RowSkeleton } from "@/components/Skeletons";

const LoadingIntro = dynamic(() => import("@/components/LoadingIntro"), { ssr: false });

import { useHomeLogic } from "@/hooks/useHomeLogic";

export default function Home() {
  // Triệu hồi toàn bộ State và Action từ hòm logic ra dùng
  const {
    keyword, setKeyword,
    continueWatching,
    movies,
    mountIntro, isIntroLoading,
    isMoviesLoading,
    movieSections,
    handleRemoveHistory
  } = useHomeLogic();

  return (
    <>
      {mountIntro && <LoadingIntro isLoading={isIntroLoading} />}
      
      <main className="bg-black min-h-screen text-white">
        <Navbar keyword={keyword} setKeyword={setKeyword} />

        {isMoviesLoading ? (
          <>
            <HeroSkeleton />
            <div className="-mt-24 relative z-20">
              <RowSkeleton />
              <RowSkeleton />
              <RowSkeleton />
            </div>
          </>
        ) : (
          <>
            {movies.length > 0 && <HeroBanner movie={movies[0]} />}

            <div className="-mt-24 relative z-20">
              {continueWatching.length > 0 && (
                <MovieRow
                  title="Continue Watching"
                  movies={continueWatching}
                  onRemoveMovie={handleRemoveHistory}
                />
              )}

              {movieSections.map((section, index) => (
                <MovieRow
                  key={index}
                  title={section.title}
                  movies={section.movies}
                />
              ))}
            </div>
          </>
        )}

        <Footer />
      </main>
    </>
  );
}