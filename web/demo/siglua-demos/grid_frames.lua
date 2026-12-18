-- Three-phase 1: reference frames. Run it on vi (va, vb, vc, ia, ib, ic of a
-- 2 Hz "grid" sampled at 50 Hz, 25 samples per cycle). sig.pll locks to the
-- voltages: frequency, phase theta, positive and negative sequence amplitude.
-- sig.clarke maps va, vb, vc to the fixed alpha-beta plane: a circle in an
-- XY view. sig.park turns it by theta: d is the amplitude and q is about 0
-- while locked. The sag of phase b dents the circle and makes d and q ripple
-- at twice the grid frequency (a negative sequence).
accepts = "array"

local pll = sig.pll{fs = 50, f0 = 2, bw = 0.5}

function process(x, t)
  if #x < 3 then return nil end
  local v = {x[1], x[2], x[3]}
  local f = pll:push(v)
  local ab, dq = sig.clarke(v), sig.park(v, pll:theta())
  return { freq = f, theta = pll:theta(), amp = pll:amp(), amp_neg = pll:amp_neg(),
           alpha = ab[1], beta = ab[2], d = dq[1], q = dq[2] }
end
