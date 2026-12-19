-- Linear algebra 2: least-squares polynomials. Run it on pos (the noisy
-- figure-of-eight). Every 5 samples sig.polyfit fits a parabola to the last
-- 1.5 s of each axis, with the time measured from the newest sample (fit on
-- small numbers: powers of large ones ruin the conditioning), and
-- sig.polyval evaluates it 0.5 s ahead: a look-ahead that cuts the turns.
-- Shorter windows or a higher degree follow the path closer and amplify the
-- noise more; the extrapolation is the first to suffer.
accepts = "array"

local fs, n, deg, ahead = 50, 75, 2, 0.5
local wx, wy = dash.window(n), dash.window(n)
local tau = {}
for i = 1, n do tau[i] = (i - n) / fs end    -- -1.48 s .. 0, oldest first

function process(x, t)
  if #x < 2 then return nil end
  wx:push(t, x[1]); wy:push(t, x[2])
  if not wx:full() or wx:count() % 5 ~= 0 then return nil end
  local cx = sig.polyfit(tau, wx:values(), deg)
  local cy = sig.polyfit(tau, wy:values(), deg)
  return {
    px = sig.polyval(cx, ahead), py = sig.polyval(cy, ahead),   -- 0.5 s ahead
    x = cx[1], y = cy[1],                                        -- the fit now
    vx = cx[2], vy = cy[2],                                      -- slope now
  }
end
