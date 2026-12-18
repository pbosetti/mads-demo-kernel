-- Events & time 1: the clock. Run it on a number (wave). sig.rate estimates
-- the sample rate and its jitter from the timestamps; sig.resample puts the
-- samples on a 5 Hz grid, returning nothing between grid points (so its
-- output is a decimated copy, timed at the input sample). Every time-aware
-- push also takes ISO 8601 strings, which sig.time converts to seconds.
accepts = "number"

local function num(v) if v == v then return v end end

local rate = sig.rate{alpha = 0.05}
local rs   = sig.resample{fs = 5, method = "linear"}

function process(x, t)
  local fs = rate:push(t)
  local r = rs:push(x, t)
  local out = { fs = num(fs), jitter_ms = num(1000 * (rate:jitter() or 0/0)) }
  if r then out.resampled = r.x[#r.x] end
  return out
end
