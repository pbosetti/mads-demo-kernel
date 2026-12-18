-- Statistics 1: three ways to follow a level. Run it on a number (level).
-- sig.stats never forgets (cumulative mean and std); sig.ewma forgets
-- exponentially; sig.mstats{n} keeps the last n samples, and its median
-- ignores outliers. Plot level with ewma, mmedian and the band mmean +/- 2 std.
accepts = "number"

local function num(v) if v == v then return v end end  -- NaN -> nothing

local cum = sig.stats()
local ew  = sig.ewma{alpha = 0.05}
local win = sig.mstats{n = 50}           -- the last second, at 50 Hz

function process(x, t)
  cum:push(x); ew:push(x); win:push(x)
  local m, s = win:mean(), num(win:std()) or 0
  return {
    ewma = ew:mean(), mmean = m, mmedian = win:median(),
    band_hi = m + 2 * s, band_lo = m - 2 * s,
    cum_mean = cum:mean(), cum_std = num(cum:std()),
  }
end
