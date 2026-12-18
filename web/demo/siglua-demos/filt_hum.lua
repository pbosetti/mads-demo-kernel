-- Filters 1: a slow 0.4 Hz signal with a 10 Hz hum, sampled at 50 Hz. Run it
-- on a number (hum) and compare the outputs: the notch removes the hum and
-- nothing else; the low-passes also remove it, but delay the signal: the
-- 4th-order Butterworth by a little, the 31-tap FIR by (31-1)/2 = 15 samples
-- (0.3 s, the same at every frequency), while the first-order RC lets much
-- of the hum through.
accepts = "number"

local fs = 50
local notch  = sig.notch{f0 = 10, q = 5, fs = fs}       -- -3 dB width f0/q = 2 Hz
local butter = sig.butter{type = "lp", order = 4, fc = 2, fs = fs}
local fir    = sig.fir{type = "lp", n = 31, fc = 2, fs = fs, window = "hamming"}
local rc     = sig.lowpass{fc = 2, fs = fs}

function process(x, t)
  return { notch = notch:push(x), butter = butter:push(x), fir = fir:push(x), rc = rc:push(x) }
end
