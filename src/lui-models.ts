// Experiment IDs match the exact model names reported by the gateway.
export const luiModels = ["deepseek-v4.1-flash", "swe-2.1"] as const;

export function isLuiModelExperiment(experimentId: string, model: string) {
  return luiModels.some(name => model === name && experimentId === "pilot/models/" + name);
}
