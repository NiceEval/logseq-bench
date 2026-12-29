import { background, backgroundTags } from "./personal-v2.ts";
import { story, storyTags } from "./story.ts";

export const atlas = {
  id: "personal-v2",
  asOf: "2026-12-18",
  tags: [...new Set([...storyTags, ...backgroundTags])],
  pages: [...story, ...background],
};
