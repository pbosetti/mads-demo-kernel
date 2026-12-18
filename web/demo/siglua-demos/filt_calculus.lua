-- Filters 3: calculus. Run it on a number (ramp: a 0.2 Hz triangle of
-- amplitude 1, whose slope is +/- 0.8 per second). deriv differentiates
-- sample by sample (with the real time step) and amplifies the noise by fs;
-- the Savitzky-Golay derivative fits a parabola to 15 samples: smooth, but
-- 7 samples late. integ integrates with the trapezoid rule, and a highpass
-- removes the slow offset that integration accumulates.
accepts = "number"

local fs = 50
local d   = sig.deriv{fs = fs}
local sgd = sig.savgol{n = 15, order = 2, deriv = 1, fs = fs}
local i   = sig.integ{fs = fs}
local hp  = sig.highpass{fc = 0.02, fs = fs}

function process(x, t)
  return { deriv = d:push(x, t), sg_deriv = sgd:push(x), integ = hp:push(i:push(x, t), t) }
end
