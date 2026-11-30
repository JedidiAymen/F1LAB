const ease = [0.2, 0.72, 0.25, 1] as const
export const apexMotion = {
  ease,
  entrance: { duration: .48, ease },
  workspace: { duration: .22, ease },
  selection: { duration: .17, ease },
  position: { duration: .24, ease },
  strategy: { duration: .29, ease },
  feedback: { duration: .12, ease },
} as const
