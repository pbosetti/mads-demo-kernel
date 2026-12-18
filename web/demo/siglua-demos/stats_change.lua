-- Statistics 2: has the level changed? Run it on a number (level).
-- sig.drift tests the recent samples against the long-run level: p is the
-- p-value, drifted is 1 when p < alpha (auto_reset rearms on the new level).
-- sig.cusum sums the deviations from the target it learns in the warmup;
-- alarm is +1 (up) or -1 (down) when a sum crosses h. k and h are in signal
-- units: k = half the shift to detect, h = 4 to 5 noise sigmas.
accepts = "number"

local dr = sig.drift{bufpow = 5, alpha = 0.01, auto_reset = true}
local cs = sig.cusum{k = 0.5, h = 4, warmup = 100}
local alarm = 0

function process(x, t)
  local p = dr:push(x)
  local a = cs:push(x)
  if a ~= 0 then alarm = a end           -- keep the last alarm's direction
  return { p = p, drifted = dr:drifted(), pos = cs:pos(), neg = -cs:neg(), alarm = alarm }
end
