-- Three-phase 2: instantaneous power (Akagi's p-q theory) of the voltages
-- and currents in vi. For balanced sines both are constant:
-- p = 3 V I cos(phi) = 0.79 and q = 3 V I sin(phi) = 0.43 here (V = 1/sqrt 2,
-- I = 0.6/sqrt 2, the currents lag by phi = 0.5 rad); the sag of phase b and
-- the 5th harmonic make them ripple.
accepts = "array"

function process(x, t)
  if #x < 6 then return nil end
  local p, q = sig.pq({x[1], x[2], x[3]}, {x[4], x[5], x[6]})
  return { p = p, q = q }
end
