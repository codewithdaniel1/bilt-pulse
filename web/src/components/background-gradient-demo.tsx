"use client";
import React from "react";
import { BackgroundGradient } from "@/components/ui/background-gradient";


export default function BackgroundGradientDemo() {
  return (
    <div>
      <BackgroundGradient className="rounded-[22px] max-w-sm p-4 sm:p-10 bg-white">
        <img
          src={`/cat-espresso.webp`}
          alt="Espresso"
          height="400"
          width="400"
          className="object-contain"
        />
        <p className="text-base sm:text-xl text-black mt-4 mb-2">
          Nearby coffee offers
        </p>

        <p className="text-sm text-neutral-600">
          Explore nearby merchants and compare your Bilt rewards.
        </p>
        <button className="rounded-full pl-4 pr-1 py-1 text-white flex items-center space-x-1 bg-black mt-4 text-xs font-bold">
          <span>Explore offers </span>
          <span className="bg-zinc-700 rounded-full text-[0.6rem] px-2 py-0 text-white">
            Bilt
          </span>
        </button>
      </BackgroundGradient>
    </div>
  );
}
