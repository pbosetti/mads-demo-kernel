-- Filters 2: spikes. Run it on a number (spiky: a sine with 2-sample spikes).
-- median{n} drops any spike shorter than n/2 samples, but clips the peaks of
-- the sine a little; hampel{n, k} replaces only the samples that lie more
-- than k (scaled) MADs from the window median, and counts them. savgol then
-- smooths the cleaned signal without flattening it, as a moving average would.
accepts = "number"

local med = sig.median{n = 7}
local ham = sig.hampel{n = 9, k = 3}
local sg  = sig.savgol{n = 11, order = 2, fs = 50}

function process(x, t)
  local h = ham:push(x)
  return { median = med:push(x), hampel = h, savgol = sg:push(h), outliers = ham:outliers() }
end
