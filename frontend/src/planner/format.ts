const rateFmt = new Intl.NumberFormat('en-US', { maximumFractionDigits: 3 })
const clockFmt = new Intl.NumberFormat('en-US', { maximumFractionDigits: 3 })
const powerFmt = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 })

/** Units per minute, up to 3 decimals ("1,234.5"). */
export const fmtRate = (n: number) => rateFmt.format(Math.abs(n) < 5e-4 ? 0 : n)
/** Clock speed in percent, up to 3 decimals. */
export const fmtClock = (n: number) => `${clockFmt.format(n)}%`
export const fmtPower = (mw: number) =>
  mw >= 1000 ? `${powerFmt.format(mw / 1000)} GW` : `${powerFmt.format(mw)} MW`
