import { type Assessment, isComplete } from "./assessment";

export type VideoGroupId =
  | "general"
  | "cervical"
  | "thoracic"
  | "lumbar"
  | "core";

export type CuratedVideo = Readonly<{
  id: string;
  group: VideoGroupId;
  url: string;
  titleKey: string;
  isShort: boolean;
}>;

export type VideoGroup = Readonly<{
  id: VideoGroupId;
  titleKey: string;
  color: string;
  accent: string;
  videos: readonly CuratedVideo[];
}>;

export const videoGroups: readonly VideoGroup[] = [
  {
    id: "general",
    titleKey: "General",
    color: "#E3EAFE",
    accent: "#315EFB",
    videos: [
      {
        id: "tTOrG_uKpAA",
        group: "general",
        url: "https://www.youtube.com/shorts/tTOrG_uKpAA",
        titleKey: "5 Core Exercises: Scoliosis-Friendly Flow",
        isShort: true,
      },
    ],
  },
  {
    id: "cervical",
    titleKey: "Cervical",
    color: "#E6F4F1",
    accent: "#1F7A6B",
    videos: [
      {
        id: "a7Euem_ciWE",
        group: "cervical",
        url: "https://www.youtube.com/watch?v=a7Euem_ciWE",
        titleKey: "Neck (cervical spine) strengthening",
        isShort: false,
      },
    ],
  },
  {
    id: "thoracic",
    titleKey: "Thoracic",
    color: "#FFE8CF",
    accent: "#BF6A26",
    videos: [
      {
        id: "l3Ze_9iXL-M",
        group: "thoracic",
        url: "https://www.youtube.com/shorts/l3Ze_9iXL-M",
        titleKey: "All-4s thoracic spine rotations",
        isShort: true,
      },
      {
        id: "xzdvuM4iy4A",
        group: "thoracic",
        url: "https://www.youtube.com/shorts/xzdvuM4iy4A",
        titleKey: "Upper back mobility stretch",
        isShort: true,
      },
    ],
  },
  {
    id: "lumbar",
    titleKey: "Lumbar",
    color: "#F0E2FC",
    accent: "#8750AF",
    videos: [
      {
        id: "Ol8c0KXA6Rk",
        group: "lumbar",
        url: "https://www.youtube.com/shorts/Ol8c0KXA6Rk",
        titleKey: "Low back mobility & rehab exercises",
        isShort: true,
      },
      {
        id: "1pOMjt6gkiE",
        group: "lumbar",
        url: "https://www.youtube.com/shorts/1pOMjt6gkiE",
        titleKey: "3 simple lower-back strengthening exercises",
        isShort: true,
      },
      {
        id: "tixxCri4TBg",
        group: "lumbar",
        url: "https://www.youtube.com/shorts/tixxCri4TBg",
        titleKey: "4 gentle lumbar stretches",
        isShort: true,
      },
    ],
  },
  {
    id: "core",
    titleKey: "Core stabilization",
    color: "#DCEEF9",
    accent: "#2878A7",
    videos: [
      {
        id: "GO3AaSGao0I",
        group: "core",
        url: "https://www.youtube.com/shorts/GO3AaSGao0I",
        titleKey: "Quadruped core stability (5 steps)",
        isShort: true,
      },
      {
        id: "_Vb7-Lo8z_U",
        group: "core",
        url: "https://www.youtube.com/shorts/_Vb7-Lo8z_U",
        titleKey: "Cat-cow spine mobility stretch",
        isShort: true,
      },
      {
        id: "EiMNKM3XnH8",
        group: "core",
        url: "https://www.youtube.com/shorts/EiMNKM3XnH8",
        titleKey: "Single-leg balance & pelvic stability",
        isShort: true,
      },
      {
        id: "nJSD7VrlKu0",
        group: "core",
        url: "https://www.youtube.com/shorts/nJSD7VrlKu0",
        titleKey: "Pelvic tilt core stabilization",
        isShort: true,
      },
    ],
  },
];

export const curatedVideos: readonly CuratedVideo[] = videoGroups.flatMap(
  (group) => group.videos,
);

export const hasUnlockedVideos = (assessments: readonly Assessment[]) =>
  assessments.some(isComplete);
