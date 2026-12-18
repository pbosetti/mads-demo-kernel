-- Events & time 2: a pulse train in noise. Run it on a number (pulses: 0.3 Hz,
-- 20% duty). sig.schmitt goes high above hi and low again below lo, so noise
-- around a single threshold makes no false edges; the edge times, which it
-- interpolates between samples, give the frequency and the duty cycle.
accepts = "number"

local function num(v) if v == v then return v end end

local s = sig.schmitt{lo = 0.3, hi = 0.7}
local rise, high, duty

function process(x, t)
  local state = s:push(x, t)
  local e = s:edge()
  if e == -1 and rise then high = s:t() - rise end
  if e == 1 then
    if rise and high then duty = high / (s:t() - rise) end
    rise = s:t()
  end
  return { state = state, edges = s:count(), freq = num(s:freq()), duty = duty }
end
