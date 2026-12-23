export const M_TO_IN = 1 / 0.0254
export const factor = (unit) => (unit === 'm' ? 0.0254 : 1)
export const fmt = (n, unit) => String(+(n * factor(unit)).toFixed(unit === 'm' ? 4 : 2))
