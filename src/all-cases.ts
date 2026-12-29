import { cases as baseCases, followUps as baseFollowUps, prompts as basePrompts, type Case as BaseCase } from "./cases.ts";
import { featureCases, featureFollowUps, featurePrompts, type FeatureCase } from "./feature-cases.ts";

export const allPrompts = {
  ...basePrompts,
  ...featurePrompts,
} as const;

export type AllCase = BaseCase | FeatureCase;

export const allFollowUps: Partial<Record<AllCase, readonly string[]>> = {
  ...baseFollowUps,
  ...featureFollowUps,
};

export const allCases: readonly AllCase[] = [...baseCases, ...featureCases];
