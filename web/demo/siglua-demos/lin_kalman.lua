-- Linear algebra 1: a Kalman filter tracks a target. Run it on pos ([x, y], a
-- figure-of-eight measured at 50 Hz with 0.2 noise per axis). The model is
-- constant velocity, state (px, py, vx, vy), driven by a white acceleration
-- of spectral density q; R is the measurement variance. For 1.5 s in every
-- 10 s the sensor "drops out": push(nil) predicts only, so the estimate
-- coasts on a straight line and its uncertainty (sigma) grows until data
-- come back. nis, the normalised innovation squared averaged, stays near 2
-- (the number of measurements) when Q and R are right: set q = 0.05 and it
-- rises (the filter lags the turns), q = 50 and the track gets noisy.
accepts = "array"

local dt, q, r = 1 / 50, 1.0, 0.2 ^ 2
local a, b, c = q * dt ^ 3 / 3, q * dt ^ 2 / 2, q * dt
local kf = sig.kalman{
  F = {{1, 0, dt, 0}, {0, 1, 0, dt}, {0, 0, 1, 0}, {0, 0, 0, 1}},
  H = {{1, 0, 0, 0}, {0, 1, 0, 0}},
  Q = {{a, 0, b, 0}, {0, a, 0, b}, {b, 0, c, 0}, {0, b, 0, c}},
  R = {{r, 0}, {0, r}},
}
local nis = sig.ewma{alpha = 0.01}
local n = 0

function process(x, t)
  if #x < 2 then return nil end
  n = n + 1
  local dropout = n % 500 >= 425               -- samples, so 8.5 s on, 1.5 s off
  local s = kf:push(not dropout and {x[1], x[2]} or nil)
  local P = kf:cov()
  if not dropout then nis:push(kf:nis()) end
  return {
    x = s[1], y = s[2], vx = s[3], vy = s[4],
    sigma = math.sqrt(P[1][1] + P[2][2]),      -- position, both axes
    nis = nis:mean(), dropout = dropout and 1 or 0,
  }
end
